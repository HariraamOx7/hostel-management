import React, { useEffect, useRef, useState } from 'react';
import { App, Button, Input, InputNumber, Select } from 'antd';
import Alert from '../common/WorkspaceAlert';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import ProcPanel from './ProcPanel';
import ActionFooter from './ActionFooter';
import { useScopeDraft } from '../common/WorkspaceScope';
import RecordHero, { Lanes } from './RecordHero';
import { usePermissions } from '../../context/PermissionContext';
import DataTable from '../ui/DataTable';
import FactList from '../ui/FactList';
import Panel from '../ui/Panel';
import StatusBadge from '../ui/StatusBadge';
import ProcurementPage, { LedgerSummary, LineList, LoadingPanel, LoadProblem, PagedTable } from './ProcurementPage';
import { currency, errorText, istDate, istDateTime } from './procurementFormat';
import TableFilters from '../common/table/TableFilters';
import useTableView from '../common/table/useTableView';
import ExpandDetail from '../common/table/ExpandDetail';

const base='/procurement';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const cents=value=>Math.round(Number(value||0)*100);
const amount=(quantity,rate)=>Math.round(cents(quantity)*cents(rate)/100)/100;
const tax=(amountValue,rate)=>Math.round(cents(amountValue)*cents(rate)/10000)/100;
const modes=[['bank_transfer','Bank transfer'],['upi','UPI'],['cheque','Cheque'],['cash','Cash']].map(([value,label])=>({value,label}));
function useFinance(path){
  const [data,setData]=useState(null),[error,setError]=useState(''),[version,setVersion]=useState(0);
  useEffect(()=>{
    if(!path)return;
    const controller=new AbortController();setData(null);setError('');
    api.get(base+path,{signal:controller.signal}).then(response=>{if(!controller.signal.aborted)setData(response.data.data);})
      .catch(failure=>{if(!controller.signal.aborted)setError(errorText(failure));});
    return ()=>controller.abort();
  },[path,version]);
  return {data,error,refresh:()=>setVersion(value=>value+1)};
}
function useSubmission(){
  const ref=useRef(null);
  return body=>{
    const fingerprint=JSON.stringify(body);
    if(ref.current?.fingerprint!==fingerprint)ref.current={fingerprint,key:crypto.randomUUID()};
    return {...body,submission_key:ref.current.key};
  };
}
// Document dates arrive as YYYY-MM-DD. Noon IST keeps them on the same day.
const docDate=value=>value?istDate(String(value).length===10?value+'T12:00:00+05:30':value):'—';
const orderOption=order=>({value:order.id,label:order.code+' from '+order.supplier_name});
const modeLabel=value=>modes.find(row=>row.value===value)?.label||value;
const invoiceState=invoice=>invoice.status==='approved'?(invoice.balance<0?['Supplier credit','info']:invoice.balance===0?['Settled','success']:['Payment due','info'])
  :invoice.status==='held'?['On hold','warning']:invoice.status==='voided'?['Voided','neutral']:['To match','neutral'];
function Badge({invoice}){
  const [text,tone]=invoiceState(invoice);
  return <StatusBadge dot tone={tone}>{text}</StatusBadge>;
}
function Totals({invoices,advances}){
  const totals=['total','paid','credited','refunded','balance'].map(field=>invoices.reduce((sum,row)=>sum+(row.status==='voided'||field==='balance'&&row.status!=='approved'?0:cents(row[field])),0)/100);
  return <LedgerSummary label="Invoice totals" items={[...['Invoiced','Paid','Credits','Refunds'].map((label,index)=>({label,value:currency(totals[index])})),
    ...(advances==null?[]:[{label:'Unallocated advances',value:currency(advances)}]),{label:'Payable balance',value:currency(totals[4]),lead:true}]}/>;
}
function InvoiceEditor({orders,initialOrder,onCancel,onSaved}){
  const {message}=App.useApp();
  const [orderId,setOrderId]=useState(initialOrder||null),[number,setNumber]=useState(''),[documentDate,setDate]=useState(today());
  const [buyerName,setBuyerName]=useState(''),[address,setAddress]=useState(''),[taxId,setTaxId]=useState(''),[freight,setFreight]=useState(0),[freightTax,setFreightTax]=useState(0),[rounding,setRounding]=useState(0);
  const [values,setValues]=useState({}),[busy,setBusy]=useState(false),[match,setMatch]=useState(null),[error,setError]=useState('');
  const submission=useSubmission();
  useScopeDraft(Boolean(number.trim()||buyerName.trim()||Object.keys(values).length),busy);
  useEffect(()=>{
    if(!orderId)return;
    const controller=new AbortController();setMatch(null);setError('');setValues({});
    api.get(base+'/orders/'+orderId+'/invoice-match',{signal:controller.signal}).then(response=>{if(!controller.signal.aborted)setMatch(response.data.data);})
      .catch(failure=>{if(!controller.signal.aborted)setError(errorText(failure));});
    return ()=>controller.abort();
  },[orderId]);
  const lines=(match?.lines||[]).filter(line=>line.available>0).map(line=>({...line,key:line.id}));
  const selected=lines.filter(line=>Number(values[line.id]?.quantity)>0);
  const valid=number.trim()&&buyerName.trim()&&address.trim()&&selected.length&&selected.every(line=>{
    const value=values[line.id];return value.quantity<=line.available&&value.invoice_rate!=null&&value.tax_rate!=null;
  });
  const patch=(line,field,value)=>setValues(old=>({...old,[line.id]:{invoice_rate:line.order_rate,...old[line.id],[field]:value}}));
  const subtotal=selected.reduce((sum,line)=>sum+amount(values[line.id].quantity,values[line.id].invoice_rate),0);
  const lineTax=selected.reduce((sum,line)=>sum+tax(amount(values[line.id].quantity,values[line.id].invoice_rate),values[line.id].tax_rate),0);
  const total=subtotal+lineTax+Number(freight||0)+tax(freight,freightTax)+Number(rounding||0);
  const blocker=!number.trim()?'Enter the supplier invoice number to continue.'
    :!buyerName.trim()?'Enter the buyer name to continue.'
    :!address.trim()?'Enter the buyer billing address to continue.'
    :!selected.length?'Enter a quantity greater than 0 for at least one accepted receipt line.'
    :selected.some(line=>values[line.id].quantity>line.available)?'One or more quantities exceed the available accepted quantity.'
    :selected.some(line=>values[line.id].invoice_rate==null||values[line.id].tax_rate==null)?'Enter rate before tax and tax % for each selected line.'
    :total<=0?'Invoice total must be greater than zero.':'';
  async function save(){
    setBusy(true);
    try{
      const body={invoice_number:number,invoice_date:documentDate,buyer_name:buyerName,buyer_address:address,buyer_tax_id:taxId,freight:freight||0,freight_tax_rate:freightTax||0,rounding:rounding||0,
        lines:selected.map(line=>({receipt_line_id:line.id,...values[line.id]}))};
      const response=await api.post(base+'/orders/'+orderId+'/invoices',submission(body));
      message.success('Invoice recorded');onSaved(response.data.data.id);
    }catch(failure){message.error(errorText(failure));}finally{setBusy(false);}
  }
  const input=(line,field,label,extra)=><InputNumber aria-label={label+' for '+line.item_name} min={0} precision={2} value={values[line.id]?.[field]} onChange={value=>patch(line,field,value)} {...extra}/>;
  return <>
    <Panel title="Order and supplier bill"><div className="proc-form">
      <div className="proc-fields"><label>Purchase order<Select aria-label="Purchase order" placeholder="Choose an order" value={orderId} onChange={setOrderId} options={orders.map(orderOption)}/></label>
        <label>Supplier invoice number<Input value={number} maxLength={100} onChange={event=>setNumber(event.target.value)}/></label>
        <label>Invoice date<Input type="date" value={documentDate} max={today()} onChange={event=>setDate(event.target.value)}/></label></div>
      <div className="proc-fields"><label>Buyer name<Input value={buyerName} maxLength={255} onChange={event=>setBuyerName(event.target.value)}/></label>
        <label>Buyer tax ID (optional)<Input value={taxId} maxLength={50} onChange={event=>setTaxId(event.target.value)}/></label></div>
      <label>Buyer billing address<Input.TextArea rows={2} value={address} maxLength={1000} onChange={event=>setAddress(event.target.value)}/></label>
    </div></Panel>
    <Panel title="Accepted goods to bill">
      {error?<Alert persistent type="error" title={error}/>
        :!orderId?<p className="proc-muted">Choose a purchase order to see what has been accepted.</p>
        :!match?<div aria-busy="true">Loading accepted goods…</div>
        :!lines.length?<Alert persistent type="info" title="Nothing left to invoice on this order" description="Receive goods first, or check that they are not already invoiced."/>
        :<div className="proc-form"><DataTable label="Accepted goods" rows={lines} columns={[
          {key:'item',label:'Item',render:line=><><strong>{line.item_name}</strong><br/><small>{line.receipt_code}</small></>},
          {key:'available',label:'Not yet billed',numeric:true,render:line=>line.available+' '+line.unit},
          {key:'order_rate',label:'Order rate',numeric:true,render:line=>currency(line.order_rate)},
          {key:'quantity',label:'Quantity',render:line=>input(line,'quantity','Quantity',{max:line.available})},
          {key:'invoice_rate',label:'Rate before tax',render:line=>input(line,'invoice_rate','Rate before tax',{value:values[line.id]?.invoice_rate??line.order_rate})},
          {key:'tax_rate',label:'Tax %',render:line=>input(line,'tax_rate','Tax %',{max:100})},
          {key:'total',label:'Line total',numeric:true,render:line=>{const value=values[line.id];if(!value?.quantity)return '—';const net=amount(value.quantity,value.invoice_rate);return currency(net+tax(net,value.tax_rate));}},
        ]}/></div>}
    </Panel>
    <Panel title="Freight and total"><div className="proc-form">
      <div className="proc-fields">
        <label>Freight<InputNumber min={0} precision={2} value={freight} onChange={setFreight}/></label>
        <label>Freight tax %<InputNumber min={0} max={100} precision={2} value={freightTax} onChange={setFreightTax}/></label>
        <label>Rounding adjustment<InputNumber min={-1} max={1} precision={2} value={rounding} onChange={setRounding}/></label>
      </div>
      <div className="proc-foot"><LineList lines={[{key:'goods',name:'Goods',amount:currency(subtotal)},{key:'freight',name:'Freight',amount:currency(freight||0)},{key:'tax',name:'Tax',amount:currency(lineTax+tax(freight,freightTax))},...(Number(rounding)?[{key:'rounding',name:'Rounding',amount:currency(rounding)}]:[])]} total={{label:'Invoice total',amount:currency(total)}}/></div>
    </div></Panel>
    <ActionFooter summary={'Invoice total '+currency(total)} problem={blocker||undefined}>
      <Button disabled={busy} onClick={onCancel}>Cancel</Button>
      <Button type="primary" loading={busy} disabled={!valid||total<=0} onClick={save}>Record for matching</Button>
    </ActionFooter>
  </>;
}
function PaymentEditor({orders,invoices,initialInvoice,initialOrder,refund=false,onClose,onSaved}){
  const {message}=App.useApp(),submission=useSubmission();
  const [orderId,setOrder]=useState(initialInvoice?.order_id||initialOrder||null),[invoiceId,setInvoice]=useState(initialInvoice?.id||null);
  const [value,setValue]=useState(null),[date,setDate]=useState(today()),[mode,setMode]=useState('bank_transfer'),[reference,setReference]=useState(''),[remarks,setRemarks]=useState(''),[busy,setBusy]=useState(false);
  const invoice=invoices.find(row=>row.id===invoiceId);
  const maximum=invoice?(refund?-invoice.balance:invoice.balance):undefined;
  const blocker=!orderId?'Select a purchase order to continue.'
    :!(value>0)?`Enter a ${refund?'refund':'payment'} amount greater than zero.`
    :invoice&&value>maximum?`Amount cannot exceed ${currency(maximum)}.`
    :!reference.trim()?`Enter a ${refund?'refund':'payment'} reference to continue.`:'';
  async function save(){
    setBusy(true);
    try{await api.post(base+'/payments',submission({order_id:orderId,invoice_id:invoiceId,amount:value,payment_date:date,mode,reference,remarks,kind:refund?'refund':'payment'}));message.success(refund?'Refund recorded':'Payment recorded');onSaved();}
    catch(error){message.error(errorText(error));}finally{setBusy(false);}
  }
  return <ProcPanel open title={refund?"Record supplier refund":"Record payment"} subtitle={refund?"Money the supplier has returned to you.":"Money already sent to the supplier."} onClose={onClose} onOk={save} confirmLoading={busy} okText={refund?"Record refund":"Record payment"}
    okButtonProps={{disabled:Boolean(blocker)}}>
    <div className="proc-form">
      <label>Purchase order<Select aria-label="Purchase order" placeholder="Choose an order" disabled={refund} value={orderId} onChange={id=>{setOrder(id);setInvoice(null);setValue(null);}} options={orders.map(orderOption)}/></label>
      <label>Allocate to<Select aria-label="Allocate to" disabled={refund} value={invoiceId??'advance'} onChange={id=>{setInvoice(id==='advance'?null:id);setValue(null);}}
        options={[{value:'advance',label:'Advance on the order'},...invoices.filter(row=>row.order_id===orderId&&row.status==='approved'&&(refund?row.balance<0:row.balance>0)).map(row=>({value:row.id,label:`${row.invoice_number}, balance ${currency(row.balance)}`}))]}/></label>
      {invoice?<section className="proc-section"><FactList items={[{label:'Invoice total',value:currency(invoice.total)},{label:'Paid',value:currency(invoice.paid)},{label:'Credits',value:currency(invoice.credited)},{label:'Balance',value:<strong>{currency(invoice.balance)}</strong>}]}/>
        <div className="proc-actions"><Button onClick={()=>setValue(maximum)}>Full {refund?'credit':'balance'}</Button>{!refund&&[50,30].map(percent=><Button key={percent} onClick={()=>setValue(Math.min(invoice.balance,Math.round(cents(invoice.total)*percent/100)/100))}>{percent}% of invoice</Button>)}</div>
      </section>:<p>An advance stays unallocated until you match it to an approved invoice.</p>}
      <label>{refund?'Refund amount':'Payment amount'}<InputNumber min={0.01} max={maximum} precision={2} value={value} onChange={setValue}/></label>
      {invoice&&<p>Balance after {refund?'refund':'payment'} <strong>{currency(invoice.balance+(refund?1:-1)*Number(value||0))}</strong></p>}
      <div className="proc-fields"><label>{refund?'Refund date':'Payment date'}<Input type="date" max={today()} value={date} onChange={event=>setDate(event.target.value)}/></label>
        <label>Mode<Select aria-label="Mode" value={mode} onChange={setMode} options={modes}/></label></div>
      <label>{refund?'Refund reference':'Payment reference'}<Input value={reference} maxLength={150} onChange={event=>setReference(event.target.value)}/></label>
      <label>Remarks<Input.TextArea rows={2} value={remarks} maxLength={2000} onChange={event=>setRemarks(event.target.value)}/></label>
      {blocker&&<p role="status" className="proc-blocker">{blocker}</p>}
    </div>
  </ProcPanel>;
}
function PaymentAction({payment,invoices,kind,onClose,onSaved}){
  const {message}=App.useApp(),submission=useSubmission();
  const eligible=invoices.filter(row=>row.order_id===payment.order_id&&row.status==='approved'&&row.balance>0);
  const [invoiceId,setInvoice]=useState(null),[amountValue,setAmount]=useState(null),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
  const chosen=eligible.find(row=>row.id===invoiceId),maximum=Math.min(payment.unallocated,chosen?.balance||0);
  const reverse=kind==='reverse';
  const blocker=reverse?(!reason.trim()?'Enter a reason to reverse this payment.':''):(!chosen?'Select an approved invoice to allocate to.':!(amountValue>0)?'Enter an allocation amount greater than zero.':amountValue>maximum?`Amount cannot exceed ${currency(maximum)}.`:'');
  async function save(){
    setBusy(true);
    try{await api.post(base+'/payments/'+payment.id+'/'+kind,reverse?{reason}:submission({invoice_id:invoiceId,amount:amountValue}));message.success(reverse?'Payment reversed':'Advance allocated');onSaved();}
    catch(error){message.error(errorText(error));}finally{setBusy(false);}
  }
  return <ProcPanel open title={reverse?'Reverse payment':'Allocate advance'} subtitle={payment.code} onClose={onClose} onOk={save} confirmLoading={busy}
    okText={reverse?'Reverse payment':'Allocate'} okButtonProps={{danger:reverse,disabled:Boolean(blocker)}}>
    <div className="proc-form">
      <FactList items={[{label:'Payment',value:payment.code},{label:'Amount',value:currency(payment.amount)},{label:'Reference',value:payment.reference},...(reverse?[]:[{label:'Unallocated',value:currency(payment.unallocated)}])]}/>
      {reverse?<>
        <p>The payment stays on record, marked as reversed.</p>
        {(payment.allocations||[]).map(allocation=>{const row=invoices.find(invoice=>invoice.id===allocation.invoice_id);return row&&<p key={allocation.id}>Balance on {row.invoice_number} goes from {currency(row.balance)} to <strong>{currency(row.balance+(payment.kind==='refund'?-1:1)*allocation.amount)}</strong>.</p>;})}
        <label>Reason<Input.TextArea rows={4} value={reason} onChange={event=>setReason(event.target.value)}/></label></>:<>
        <label>Invoice<Select aria-label="Invoice" placeholder="Choose an approved invoice" value={invoiceId} onChange={id=>{setInvoice(id);setAmount(null);}} options={eligible.map(row=>({value:row.id,label:`${row.invoice_number}, balance ${currency(row.balance)}`}))}/></label>
        <label>Allocation amount<InputNumber min={0.01} max={maximum} precision={2} value={amountValue} onChange={setAmount}/></label></>}
      {blocker&&<p role="status" className="proc-blocker">{blocker}</p>}
    </div>
  </ProcPanel>;
}
function CreditEditor({invoice,onClose,onSaved}){
  const {message}=App.useApp(),submission=useSubmission();
  const options=useFinance('/invoices/'+invoice.id+'/credit-options');
  const [choice,setChoice]=useState(null),[quantity,setQuantity]=useState(null),[number,setNumber]=useState(''),[date,setDate]=useState(today()),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
  const row=options.data?.find(item=>item.id+':'+item.invoice_line_id===choice);
  const blocker=!row?'Select a receipt adjustment to credit.'
    :!(quantity>0)?'Enter a credit quantity greater than zero.'
    :quantity>row.quantity?`Credit quantity cannot exceed ${row.quantity}.`
    :!number.trim()?'Enter a credit note number to continue.'
    :!reason.trim()?'Enter a reason for this credit.':'';
  async function save(){
    setBusy(true);
    try{await api.post(base+'/invoices/'+invoice.id+'/credits',submission({invoice_line_id:row.invoice_line_id,adjustment_id:row.id,quantity,document_number:number,document_date:date,reason}));message.success('Credit recorded');onSaved();}
    catch(error){message.error(errorText(error));}finally{setBusy(false);}
  }
  return <ProcPanel open title="Record supplier credit" subtitle={'Against invoice '+invoice.invoice_number} onClose={onClose} onOk={save} okText="Record credit" confirmLoading={busy}
    okButtonProps={{disabled:Boolean(blocker)}}>
    <div className="proc-form">
      {options.error&&<Alert persistent type="error" title={options.error}/>}
      {options.data&&!options.data.length&&<Alert persistent type="info" title="Nothing to credit on this invoice" description="Return goods or correct a receipt on the purchase order first."/>}
      <label>Receipt adjustment<Select aria-label="Receipt adjustment" placeholder="Choose what was returned or corrected" value={choice} onChange={setChoice} options={(options.data||[]).map(item=>({value:item.id+':'+item.invoice_line_id,label:`${item.item_name}, ${item.quantity} (${item.reason})`}))}/></label>
      <label>Credit quantity<InputNumber min={0.01} max={row?.quantity} precision={2} value={quantity} onChange={setQuantity}/></label>
      <div className="proc-fields"><label>Credit note number<Input value={number} onChange={event=>setNumber(event.target.value)}/></label>
        <label>Date<Input type="date" max={today()} value={date} onChange={event=>setDate(event.target.value)}/></label></div>
      <label>Reason<Input.TextArea rows={3} value={reason} onChange={event=>setReason(event.target.value)}/></label>
      {blocker&&<p role="status" className="proc-blocker">{blocker}</p>}
    </div>
  </ProcPanel>;
}
async function downloadDocument(resource,id,filename){
  const response=await api.get(base+'/'+resource+'/'+id+'/pdf',{responseType:'blob'});
  const url=URL.createObjectURL(response.data);const link=document.createElement('a');link.href=url;link.download=filename+'.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
// Where the money stands, as one bar with its own key.
function MoneyBar({parts}){
  const whole=parts.reduce((total,[,,value])=>total+Math.max(0,Number(value||0)),0)||1;
  return <div className="proc-money">
    <div className="proc-money-track" aria-hidden="true">{parts.map(([key,,value])=><i key={key} className={'is-'+key} style={{flexGrow:Math.max(0,Number(value||0))/whole}}/>)}</div>
    <ul>{parts.map(([key,label,value])=><li key={key} className={'is-'+key}><span>{label}</span><strong>{currency(value)}</strong></li>)}</ul>
  </div>;
}
// How far a line bills past what was accepted and not already billed.
const overBilled=line=>line.accepted==null?0:Math.max(0,(cents(line.quantity)-cents(line.accepted)+cents(line.already_invoiced))/100);
const paymentState=row=>row.reversed_at?['Reversed','danger']:row.kind==='refund'?['Refund','info']:row.unallocated>0?['Advance','warning']:['Allocated','success'];
function InvoiceRecord({id,role}){
  const location=useLocation();
  const {message}=App.useApp(),{can}=usePermissions(),{data:invoice,error,refresh}=useFinance('/invoices/'+id);
  const [panel,setPanel]=useState(null),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
  const approve=role!=='supplier'&&can('procurement-finance','approve');
  const create=role!=='supplier'&&can('procurement-finance','create');
  if(error)return <LoadProblem error={error} onRetry={refresh}/>;
  if(!invoice)return <LoadingPanel label="Invoice"/>;
  const difference=invoice.lines.some(line=>cents(line.invoice_rate)!==cents(line.order_rate));
  async function decide(){
    setBusy(true);
    try{await api.post(base+'/invoices/'+id+'/'+panel,{note});message.success(panel==='approve'?'Invoice approved':panel==='void'?'Invoice voided':'Invoice placed on hold');setPanel(null);refresh();}
    catch(error){message.error(errorText(error));}finally{setBusy(false);}
  }
  const openDecision=kind=>{setNote('');setPanel(kind);};
  const deciding=approve&&['to_match','held'].includes(invoice.status);
  const allocations=invoice.allocations||[];
  const orderSearch=new URLSearchParams(location.search);orderSearch.set('order_id',invoice.order_id);
  const seesOrders=can(role==='supplier'?'supplier-orders':'procurement-orders');
  const differs=line=>cents(line.order_rate)!==cents(line.invoice_rate);
  const decisionTitle=panel==='approve'?'Approve invoice':panel==='void'?'Void invoice':'Hold invoice';
  const [stateLabel,stateTone]=invoiceState(invoice);
  // Decisions, payments and credits read as one dated story.
  const history=[
    ...(invoice.decisions||[]).map(row=>({key:'d'+row.id,at:row.decided_at,tone:row.to_status,title:({to_match:'Sent for matching',held:'Put on hold',approved:'Approved',voided:'Voided'})[row.to_status]||row.to_status,detail:[istDateTime(row.decided_at),row.note].filter(Boolean).join('. ')})),
    ...allocations.map(row=>({key:'p'+row.id,at:row.payment?.payment_date,tone:row.payment?.reversed_at?'voided':'paid',title:row.payment?.reversed_at?'Payment reversed':'Payment',detail:`${row.payment?.code||''}, ${docDate(row.payment?.payment_date)}`,amount:row.amount})),
    ...(invoice.credits||[]).map(row=>({key:'c'+row.id,at:row.document_date,tone:'credit',title:'Credit note '+row.document_number,detail:[docDate(row.document_date),row.reason].filter(Boolean).join('. '),amount:row.amount})),
  ].sort((a,b)=>+new Date(a.at)-+new Date(b.at));
  const standing=invoice.status==='voided'?'It no longer counts towards what is payable.'
    :invoice.status==='held'?'Held until the difference is settled.'
    :invoice.status!=='approved'?`${currency(invoice.total)} to match against the order and receipts.`
    :invoice.balance>0?`${currency(invoice.balance)} still to pay of ${currency(invoice.total)}.`
    :invoice.balance<0?`The supplier owes ${currency(-invoice.balance)} back.`:'Paid in full.';
  return <>
    <RecordHero label="Invoice status" tone={stateTone} status={stateLabel}
      figure={currency(invoice.status==='approved'?Math.abs(invoice.balance):invoice.total)}
      figureNote={invoice.status!=='approved'?'invoice total':invoice.balance>0?'left to pay':invoice.balance<0?'owed back':'balance'}
      title={standing} meta={`${invoice.invoice_number} from ${invoice.supplier_name}, dated ${docDate(invoice.invoice_date)}`}
      actions={<>{deciding&&<><Button type="primary" onClick={()=>openDecision('approve')}>Approve invoice</Button><Button onClick={()=>openDecision('hold')}>Hold with note</Button></>}
        {create&&invoice.status==='approved'&&invoice.balance>0&&<Button type="primary" onClick={()=>setPanel('payment')}>Record payment</Button>}
        {create&&invoice.status==='approved'&&invoice.balance<0&&<Button type="primary" onClick={()=>setPanel('refund')}>Record refund</Button>}
        {approve&&invoice.status==='approved'&&<Button onClick={()=>setPanel('credit')}>Record credit</Button>}
        {can(role==='supplier'?'supplier-finance':'procurement-finance','export')&&<Button onClick={()=>downloadDocument('invoices',invoice.id,'invoice-'+invoice.id).catch(error=>message.error(errorText(error)))}>Download PDF</Button>}</>}
      journey={[
        {label:'Order',state:'done',value:invoice.order_code,to:seesOrders?{pathname:base+'/orders/'+invoice.order_id,search:location.search}:undefined},
        {label:'Goods',state:'done',value:'Accepted'},
        {label:'Invoice',state:invoice.status==='approved'?'done':'current',value:invoice.invoice_number},
        {label:'Payment',state:invoice.status!=='approved'?'todo':invoice.balance===0?'done':'current',value:allocations.length?'Open payments':undefined,to:allocations.length?{pathname:base+'/payments',search:orderSearch.toString()}:undefined},
      ]}/>
    {(invoice.hold_note||invoice.decision_note)&&<div className="proc-note">{invoice.hold_note&&<p><strong>Hold note.</strong> {invoice.hold_note}</p>}{invoice.decision_note&&<p><strong>Decision note.</strong> {invoice.decision_note}</p>}</div>}
    <article className="proc-bill" aria-label={'Bill '+invoice.invoice_number}>
      <header>
        <div><span>From</span><strong>{invoice.supplier_name}</strong></div>
        <div><span>Billed to</span><strong>{invoice.inventory_name}</strong></div>
        <div className="proc-bill-number"><h2>{invoice.invoice_number}</h2><span>{docDate(invoice.invoice_date)}</span></div>
      </header>
      <div className="proc-bill-check">{difference?<StatusBadge tone="warning">Rates differ from the order</StatusBadge>:<StatusBadge tone="success">Rates match the order</StatusBadge>}
        {role!=='supplier'&&invoice.lines.some(line=>overBilled(line)>0)&&<StatusBadge tone="warning">Billed more than was accepted</StatusBadge>}</div>
      <DataTable label="Invoice matching" rows={invoice.lines} columns={[
        {key:'item',label:'Item',render:line=><div className="proc-cell"><strong>{line.item_name}</strong>{role!=='supplier'&&<small>{Number(line.accepted)} {line.unit} accepted{Number(line.already_invoiced)>0?`, ${Number(line.already_invoiced)} billed earlier`:''}</small>}</div>},
        {key:'quantity',label:'Billed',numeric:true,render:line=><div className="proc-cell"><span>{Number(line.quantity)} {line.unit}</span>{role!=='supplier'&&overBilled(line)>0&&<small className="proc-late">{overBilled(line)} more than accepted</small>}</div>},
        {key:'invoice_rate',label:'Rate',numeric:true,render:line=><div className="proc-cell"><span>{currency(line.invoice_rate)}</span><small className={differs(line)?'proc-late':undefined}>{differs(line)?`ordered at ${currency(line.order_rate)}`:'as ordered'}</small></div>},
        {key:'tax',label:'Tax',numeric:true,render:line=>Number(line.tax_rate)+'%'},
        {key:'total',label:'Amount',numeric:true,render:line=><strong>{currency(line.total)}</strong>}]}/>
      <div className="proc-foot"><LineList lines={[['goods','Goods',invoice.subtotal],['tax','Tax',invoice.tax],['freight','Freight',invoice.freight],['freight_tax','Freight tax',invoice.freight_tax],['rounding','Rounding',invoice.rounding]]
        .filter(([key,,value])=>key==='goods'||cents(value)!==0).map(([key,name,value])=>({key,name,amount:currency(value)}))} total={{label:'Invoice total',amount:currency(invoice.total)}}/></div>
    </article>
    <div className="proc-settlement">
      <Panel title="Money">
        {invoice.status==='approved'&&invoice.total>0&&<MoneyBar parts={[['paid','Paid',invoice.paid],['credit','Credited',invoice.credited],['due','Left to pay',Math.max(0,invoice.balance)]]}/>}
        <LineList lines={[['total','Invoiced',invoice.total],['paid','Paid',invoice.paid],['credited','Credits',invoice.credited],['refunded','Refunds',invoice.refunded]].map(([key,name,value])=>({key,name,amount:currency(value)}))}
          total={{label:'Balance',amount:invoice.status==='approved'?currency(invoice.balance):invoice.status==='voided'?'Voided':'After approval'}}/>
      </Panel>
      <Panel title="History">{!history.length?<p className="proc-muted">{invoice.status==='approved'?'No payments or credits yet.':'Nothing yet. Payments can be recorded once the invoice is approved.'}</p>
        :<ol className="proc-history">{history.map(event=><li key={event.key} className={'is-'+event.tone}>
          <div><strong>{event.title}</strong><span>{event.detail}</span></div>
          {event.amount!=null&&<b>{currency(event.amount)}</b>}
        </li>)}</ol>}</Panel>
    </div>
    {deciding&&<div className="proc-danger-row"><p><strong>Void this invoice.</strong> Use this when it was recorded by mistake. Its quantities can then be invoiced again.</p><Button danger onClick={()=>openDecision('void')}>Void invoice</Button></div>}
    {['approve','hold','void'].includes(panel)&&<ProcPanel open title={decisionTitle} subtitle={invoice.supplier_name} onClose={()=>setPanel(null)} onOk={decide} confirmLoading={busy}
      okText={decisionTitle} okButtonProps={{danger:panel==='void',disabled:(panel!=='approve'||difference)&&!note.trim()}}><div className="proc-form">
      <FactList items={[{label:'Invoice',value:invoice.invoice_number},{label:'Total',value:currency(invoice.total)}]}/><label>Decision note<Input.TextArea rows={4} value={note} onChange={event=>setNote(event.target.value)}/><small>{panel!=='approve'?'Required.':difference?'Required, because the rates differ from the order.':'Optional.'}</small></label>
    </div></ProcPanel>}
    {['payment','refund'].includes(panel)&&<PaymentEditor refund={panel==='refund'} orders={[{id:invoice.order_id,code:invoice.order_code,supplier_name:invoice.supplier_name}]} invoices={[invoice]} initialInvoice={invoice} onClose={()=>setPanel(null)} onSaved={()=>{setPanel(null);refresh();}}/>}
    {panel==='credit'&&<CreditEditor invoice={invoice} onClose={()=>setPanel(null)} onSaved={()=>{setPanel(null);refresh();}}/>}
  </>;
}
const FILTERS=[['to_match','To match'],['held','On hold'],['due','Payment due'],['settled','Settled'],['voided','Voided'],['all','All']];
const inFilter=(row,filter)=>filter==='all'||filter===row.status||filter==='due'&&row.status==='approved'&&row.balance>0||filter==='settled'&&row.status==='approved'&&row.balance===0;
export default function FinanceWorkspace({page,id,role,scope}){
  const location=useLocation(),navigate=useNavigate(),{can}=usePermissions(),{message}=App.useApp();
  const orderId=Number(new URLSearchParams(location.search).get('order_id'))||null;
  const [filter,setFilter]=useState(null),[panel,setPanel]=useState(null),[selected,setSelected]=useState(null);
  const {data,error,refresh}=useFinance(page==='invoices/detail'?null:'/invoices'+(orderId?'?order_id='+orderId:''));
  const goInvoice=invoiceId=>navigate({pathname:'/procurement/invoices/'+invoiceId,search:location.search});
  const invoiceView=useTableView(data?.invoices||[],[
    {key:'number',label:'Invoice',type:'text',get:row=>row.invoice_number},
    ...(role==='supplier'?[]:[{key:'supplier',label:'Supplier',type:'choice',get:row=>row.supplier_name}]),
    {key:'order',label:'Purchase order',type:'choice',get:row=>row.order_code},
    {key:'date',label:'Invoice date',type:'date',get:row=>row.invoice_date},
    {key:'total',label:'Invoiced amount',type:'number',get:row=>row.total},
    {key:'balance',label:'Balance',type:'number',get:row=>row.status==='approved'?row.balance:null},
  ],{searchText:row=>[row.invoice_number,row.supplier_name,row.order_code].join(' ')});
  const paymentView=useTableView(data?.payments||[],[
    {key:'code',label:'Payment',type:'text'},
    {key:'status',label:'Status',type:'choice',get:row=>paymentState(row)[0]},
    {key:'mode',label:'Method',type:'choice',get:row=>row.mode&&modeLabel(row.mode)},
    {key:'order',label:'Purchase order',type:'choice',get:row=>row.order_code},
    {key:'date',label:'Payment date',type:'date',get:row=>row.payment_date},
    {key:'amount',label:'Amount',type:'number',get:row=>row.amount},
    {key:'unallocated',label:'Unallocated',type:'number',get:row=>row.unallocated},
  ],{searchText:row=>[row.code,row.reference,row.order_code].join(' ')});
  const create=role!=='supplier'&&can('procurement-finance','create'),approve=role!=='supplier'&&can('procurement-finance','approve');
  if(!can(role==='supplier'?'supplier-finance':'procurement-finance'))return <Alert persistent type="warning" title="Finance access unavailable"/>;
  const payments=page==='payments',detail=page==='invoices/detail',adding=page==='invoices/new';
  // Staff open on invoices waiting to be matched, when there are any.
  const group=filter||(role!=='supplier'&&data?.invoices.some(row=>row.status==='to_match')?'to_match':'all');
  const shown=invoiceView.rows.filter(row=>inFilter(row,group));
  const payable=(data?.invoices||[]).filter(row=>row.status!=='voided');
  const sum=(field,rows=payable)=>rows.reduce((total,row)=>total+cents(row[field]),0)/100;
  const listPath={pathname:'/procurement/invoices',search:location.search};
  const anyCredit=shown.some(row=>row.credited||row.refunded);
  const allOrders=new URLSearchParams(location.search);allOrders.delete('order_id');
  const orderCode=orderId&&(data?.orders.find(row=>row.id===orderId)?.code||'one order');
  const exportable=can(role==='supplier'?'supplier-finance':'procurement-finance','export');
  const money=(key,label)=>({key,label,numeric:true,render:row=>currency(row[key])});
  return <ProcurementPage title={adding?'Record invoice':detail?'Invoice':payments?'Payments':'Invoices'} scope={detail||adding?undefined:scope}
    description={adding?'Enter the bill as the supplier wrote it. It is matched against accepted receipts.':detail?undefined:role==='supplier'?payments?'Payments and advances the college has recorded for you.':'Your invoices, what has been paid and what is still due.':payments?'Every payment, advance and refund recorded against an order.':'Match each supplier invoice to what was ordered and accepted, then pay it.'}
    actions={data&&create&&!adding&&<Button type="primary" onClick={()=>payments?setPanel('payment'):navigate({pathname:'/procurement/invoices/new',search:location.search})}>{payments?'Record payment':'Record invoice'}</Button>}
    backTo={detail||adding?listPath:undefined} backLabel="Invoices">
    {detail?<InvoiceRecord key={id} id={id} role={role}/>:error?<LoadProblem error={error} onRetry={refresh}/>:!data?<LoadingPanel label={payments?'Payments':'Invoices'}/>
    :adding?create?<InvoiceEditor orders={data.orders} initialOrder={orderId} onCancel={()=>navigate(listPath)} onSaved={goInvoice}/>:<Alert persistent type="warning" title="You cannot record invoices"/>:<>
      {orderId&&<div className="proc-danger-row"><p>Showing {orderCode} only.</p><Link to={{pathname:location.pathname,search:allOrders.toString()}}>Show every order</Link></div>}
      {payments?<Totals invoices={data.invoices} advances={data.payments.reduce((sum,row)=>sum+row.unallocated,0)}/>
        :<>
          <section className="proc-money-overview" aria-label="Invoice totals" role="group">
            <p><span>Payable balance</span><strong>{currency(sum('balance',payable.filter(row=>row.status==='approved')))}</strong></p>
            <MoneyBar parts={[['paid','Paid',sum('paid')],['credit','Credited',sum('credited')],['due','Payable',sum('balance',payable.filter(row=>row.status==='approved'&&row.balance>0))],['pending','Not yet approved',sum('total',payable.filter(row=>row.status!=='approved'))]]}/>
          </section>
          <Lanes label="Invoice status" value={group} onChange={setFilter}
            tabs={FILTERS.map(([key,label])=>{const rows=invoiceView.rows.filter(row=>inFilter(row,key));
              return {key,label,count:rows.length,urgent:key==='to_match'&&role!=='supplier',caption:rows.length?currency(sum(key==='due'?'balance':'total',rows)):''};})}/>
        </>}
      {payments?<Panel title="Payments" count={paymentView.rows.length}><TableFilters view={paymentView} searchLabel="Search payments" searchPlaceholder="Payment, reference or order"/><PagedTable label="Payments" rows={paymentView.rows} empty={paymentView.filtering?'No matching payments':'No payments recorded'} emptyReason={paymentView.filtering?'Clear the filters to see the rest.':create?'Record a payment against an approved invoice, or as an advance on an order.':undefined} columns={[
          {key:'code',label:'Payment',render:row=><><strong className="proc-code">{row.code}</strong><br/><small className="proc-wrap">{docDate(row.payment_date)}{row.mode&&', '+modeLabel(row.mode)}</small></>},{key:'reference',label:'Reference',render:row=><>{row.reference||'—'}<br/><small>{row.order_code}</small></>},
          money('amount','Amount'),money('unallocated','Unallocated'),
          {key:'status',label:'Status',render:row=><StatusBadge dot tone={paymentState(row)[1]}>{paymentState(row)[0]}</StatusBadge>},
          {key:'actions',label:'Actions',render:row=><div className="proc-actions">{create&&!row.reversed_at&&row.unallocated>0&&<Button aria-label={'Allocate '+row.code} onClick={()=>{setSelected(row);setPanel('allocate');}}>Allocate</Button>}{exportable&&<Button aria-label={'Download PDF of '+row.code} onClick={()=>downloadDocument('payments',row.id,row.code).catch(error=>message.error(errorText(error)))}>PDF</Button>}{approve&&!row.reversed_at&&<Button danger type="text" aria-label={'Reverse '+row.code} onClick={()=>{setSelected(row);setPanel('reverse');}}>Reverse</Button>}</div>} ]}/></Panel>
      :<Panel title="Invoices" count={shown.length}>
          <TableFilters view={invoiceView} searchLabel="Search invoices" searchPlaceholder="Invoice, supplier or order"/>
          <PagedTable label="Invoices" rows={shown} canExpand={row=>Boolean(row.lines?.length)}
            detail={row=><ExpandDetail title={row.invoice_number}><LineList lines={row.lines.map((line,i)=>({key:line.id??i,name:line.item_name||'Item',quantity:[line.quantity,line.unit].filter(value=>value!=null).join(' '),amount:line.total!=null?currency(line.total):''}))}/></ExpandDetail>} rowHref={row=>({pathname:'/procurement/invoices/'+row.id,search:location.search})}
            empty={invoiceView.filtering?'No matching invoices':group==='all'?'No invoices recorded':'No invoices in this group'} emptyReason={invoiceView.filtering?'Clear the filters to see the rest.':group==='all'?create?'Record the supplier invoice once goods are accepted.':undefined:'Choose another group to see the rest.'} columns={[
            {key:'invoice_number',label:'Invoice'},{key:'supplier',label:'Supplier',render:row=><>{row.supplier_name}<br/><small>{row.order_code}</small></>},
            {key:'status',label:'Status',render:row=><Badge invoice={row}/>},money('total','Invoiced'),money('paid','Paid'),...(anyCredit?[money('credited','Credits'),money('refunded','Refunds')]:[]),
            {key:'balance',label:'Balance',numeric:true,render:row=>row.status!=='approved'?'—':<strong>{currency(row.balance)}</strong>}]}/>
        </Panel>}
      {panel==='payment'&&<PaymentEditor orders={data.orders} invoices={data.invoices} initialOrder={orderId} onClose={()=>setPanel(null)} onSaved={()=>{setPanel(null);refresh();}}/>}
      {['allocate','reverse'].includes(panel)&&<PaymentAction payment={selected} invoices={data.invoices} kind={panel} onClose={()=>setPanel(null)} onSaved={()=>{setPanel(null);refresh();}}/>}
    </>}
  </ProcurementPage>;
}
export function OrderFinanceCard({order,role}){
  const {can}=usePermissions(),location=useLocation();
  const permitted=can(role==='supplier'?'supplier-finance':'procurement-finance');
  if(!permitted&&!(role==='mess'&&can('procurement-orders')))return null;
  return <OrderFinanceContent order={order} location={location} permitted={permitted}/>;
}
function OrderFinanceContent({order,location,permitted}){
  const {data,error,refresh}=useFinance('/orders/'+order.id+'/invoices');
  const search=new URLSearchParams(location.search);search.set('order_id',order.id);
  const invoices=data?.invoices||[];
  return <Panel title="Invoices and payments" count={data?invoices.length:undefined} extra={permitted&&<Link to={{pathname:'/procurement/payments',search:search.toString()}}>View payments</Link>}>
    {error?<LoadProblem error={error} onRetry={refresh}/>:data?<div className="proc-panel-body">
      {invoices.length>0&&<Totals invoices={invoices}/>}
      <DataTable label="Order invoices" rows={invoices} rowHref={permitted?invoice=>({pathname:'/procurement/invoices/'+invoice.id,search:search.toString()}):undefined}
        empty="No invoices recorded" emptyReason="The supplier's invoice is recorded once goods are accepted." columns={[{key:'invoice_number',label:'Invoice'},{key:'status',label:'Status',render:invoice=><Badge invoice={invoice}/>},{key:'total',label:'Invoiced',numeric:true,render:invoice=>currency(invoice.total)}]}/>
    </div>:<div aria-busy="true">Loading invoices…</div>}
  </Panel>;
}
