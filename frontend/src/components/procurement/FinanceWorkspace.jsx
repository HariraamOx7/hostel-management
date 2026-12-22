import React, { useEffect, useRef, useState } from 'react';
import { App, Button, Input, InputNumber, Select } from 'antd';
import Alert from '../common/WorkspaceAlert';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import ProcPanel from './ProcPanel';
import { usePermissions } from '../../context/PermissionContext';
import DataTable from '../ui/DataTable';
import FactList from '../ui/FactList';
import Panel from '../ui/Panel';
import StatusBadge from '../ui/StatusBadge';
import ProcurementPage, { LedgerSummary, LineList, LoadingPanel, LoadProblem, PagedTable, ProcurementTrail } from './ProcurementPage';
import { currency, errorText, istDate, istDateTime } from './procurementFormat';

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
function Badge({invoice}){
  const [text,tone]=invoice.status==='approved'?(invoice.balance<0?['Supplier credit','info']:invoice.balance===0?['Settled','success']:['Payment due','info'])
    :invoice.status==='held'?['On hold','warning']:invoice.status==='voided'?['Voided','neutral']:['To match','neutral'];
  return <StatusBadge dot tone={tone}>{text}</StatusBadge>;
}
function Totals({invoices,advances}){
  const totals=['total','paid','credited','refunded','balance'].map(field=>invoices.reduce((sum,row)=>sum+(row.status==='voided'||field==='balance'&&row.status!=='approved'?0:cents(row[field])),0)/100);
  return <LedgerSummary label="Invoice totals" items={[...['Invoiced','Paid','Credits','Refunds'].map((label,index)=>({label,value:currency(totals[index])})),
    ...(advances==null?[]:[{label:'Unallocated advances',value:currency(advances)}]),{label:'Payable balance',value:currency(totals[4]),lead:true}]}/>;
}
function InvoiceEditor({orders,initialOrder,onClose,onSaved}){
  const {message}=App.useApp();
  const [orderId,setOrderId]=useState(initialOrder||null),[number,setNumber]=useState(''),[documentDate,setDate]=useState(today());
  const [buyerName,setBuyerName]=useState(''),[address,setAddress]=useState(''),[taxId,setTaxId]=useState(''),[freight,setFreight]=useState(0),[freightTax,setFreightTax]=useState(0),[rounding,setRounding]=useState(0);
  const [values,setValues]=useState({}),[busy,setBusy]=useState(false),[match,setMatch]=useState(null),[error,setError]=useState('');
  const submission=useSubmission();
  useEffect(()=>{
    if(!orderId)return;
    const controller=new AbortController();setMatch(null);setError('');setValues({});
    api.get(base+'/orders/'+orderId+'/invoice-match',{signal:controller.signal}).then(response=>{if(!controller.signal.aborted)setMatch(response.data.data);})
      .catch(failure=>{if(!controller.signal.aborted)setError(errorText(failure));});
    return ()=>controller.abort();
  },[orderId]);
  const lines=(match?.lines||[]).filter(line=>line.available>0);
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
  return <ProcPanel open title="Record supplier invoice" subtitle="Enter the bill as the supplier wrote it. It is matched against accepted receipts." width={720} onClose={onClose} onOk={save} okText="Record for matching" confirmLoading={busy} okButtonProps={{disabled:!valid||total<=0}}>
    <div className="proc-form">
      <label>Purchase order<Select aria-label="Purchase order" placeholder="Choose an order" value={orderId} onChange={setOrderId} options={orders.map(orderOption)}/></label>
      <div className="proc-fields"><label>Supplier invoice number<Input value={number} maxLength={100} onChange={event=>setNumber(event.target.value)}/></label>
        <label>Invoice date<Input type="date" value={documentDate} max={today()} onChange={event=>setDate(event.target.value)}/></label></div>
      <label>Buyer name<Input value={buyerName} maxLength={255} onChange={event=>setBuyerName(event.target.value)}/></label>
      <label>Buyer billing address<Input.TextArea rows={2} value={address} maxLength={1000} onChange={event=>setAddress(event.target.value)}/></label>
      <label>Buyer tax ID (optional)<Input value={taxId} maxLength={50} onChange={event=>setTaxId(event.target.value)}/></label>
      {error&&<Alert persistent type="error" title={error}/>}
      {match&&!lines.length&&<Alert persistent type="info" title="Nothing left to invoice on this order" description="Receive goods first, or check that they are not already invoiced."/>}
      {lines.map(line=><section key={line.id} className="proc-section">
        <div className="proc-section-head"><h3>{line.item_name}</h3><span>{line.receipt_code}</span></div>
        <p>{line.available} {line.unit} accepted and not yet invoiced, ordered at {currency(line.order_rate)}.</p>
        <div className="proc-fields">
          <label>Quantity<InputNumber min={0} max={line.available} precision={2} value={values[line.id]?.quantity} onChange={value=>patch(line,'quantity',value)}/></label>
          <label>Rate before tax<InputNumber min={0} precision={2} value={values[line.id]?.invoice_rate??line.order_rate} onChange={value=>patch(line,'invoice_rate',value)}/></label>
          <label>Tax %<InputNumber min={0} max={100} precision={2} value={values[line.id]?.tax_rate} onChange={value=>patch(line,'tax_rate',value)}/></label>
        </div>
      </section>)}
      <section className="proc-section"><h3>Freight and rounding</h3><div className="proc-fields">
        <label>Freight<InputNumber min={0} precision={2} value={freight} onChange={setFreight}/></label>
        <label>Freight tax %<InputNumber min={0} max={100} precision={2} value={freightTax} onChange={setFreightTax}/></label>
        <label>Rounding adjustment<InputNumber min={-1} max={1} precision={2} value={rounding} onChange={setRounding}/></label>
      </div></section>
      <LineList lines={[{key:'goods',name:'Goods',amount:currency(subtotal)},{key:'freight',name:'Freight',amount:currency(freight||0)},{key:'tax',name:'Tax',amount:currency(lineTax+tax(freight,freightTax))},...(Number(rounding)?[{key:'rounding',name:'Rounding',amount:currency(rounding)}]:[])]} total={{label:'Invoice total',amount:currency(total)}}/>
      {blocker&&<p role="status" className="proc-blocker">{blocker}</p>}
    </div>
  </ProcPanel>;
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
  return <>
    {role==='supplier'&&<Totals invoices={[invoice]}/>}
    <Panel title={invoice.invoice_number} extra={<Badge invoice={invoice}/>}><div className="proc-panel-body">
      <ProcurementTrail steps={[{label:'Purchase order',value:invoice.order_code,to:seesOrders?{pathname:base+'/orders/'+invoice.order_id,search:location.search}:undefined},{label:'Invoice',value:invoice.invoice_number,current:true},
        {label:'Payment',value:allocations.length?'Open payments':undefined,to:allocations.length?{pathname:base+'/payments',search:orderSearch.toString()}:undefined}]}/>
      <FactList items={[{label:'Supplier',value:invoice.supplier_name},{label:'Inventory',value:invoice.inventory_name},{label:'Invoice date',value:docDate(invoice.invoice_date)}]}/>
      {invoice.hold_note&&<p className="proc-muted">Hold note: {invoice.hold_note}</p>}{invoice.decision_note&&<p className="proc-muted">Decision note: {invoice.decision_note}</p>}
      <div className="proc-actions">{deciding&&<><Button type="primary" onClick={()=>openDecision('approve')}>Approve invoice</Button><Button onClick={()=>openDecision('hold')}>Hold with note</Button></>}
        {create&&invoice.status==='approved'&&invoice.balance>0&&<Button type="primary" onClick={()=>setPanel('payment')}>Record payment</Button>}
        {approve&&invoice.status==='approved'&&<Button onClick={()=>setPanel('credit')}>Record credit</Button>}
        {create&&invoice.status==='approved'&&invoice.balance<0&&<Button onClick={()=>setPanel('refund')}>Record refund</Button>}
        {can(role==='supplier'?'supplier-finance':'procurement-finance','export')&&<Button onClick={()=>downloadDocument('invoices',invoice.id,'invoice-'+invoice.id).catch(error=>message.error(errorText(error)))}>Download PDF</Button>}</div>
    </div></Panel>
    {role!=='supplier'&&<Totals invoices={[invoice]}/>}
    <div className={role==='supplier'?'proc-record-columns':'proc-stack'}><div className="proc-stack">
    <Panel title={role==='supplier'?'Invoice items':'Invoice matching'} extra={difference?<StatusBadge tone="warning">Rates differ from the order</StatusBadge>:<StatusBadge tone="success">Rates match the order</StatusBadge>}><div className="proc-panel-body">
      <DataTable label="Invoice matching" rows={invoice.lines} columns={[

        {key:'item',label:'Item',render:line=><strong>{line.item_name}</strong>},{key:'accepted',label:'Accepted',numeric:true,render:line=>line.accepted+' '+line.unit},{key:'already',label:'Invoiced before',numeric:true,render:line=>line.already_invoiced},{key:'quantity',label:'This invoice',numeric:true,render:line=>line.quantity+' '+line.unit},
        {key:'order_rate',label:'Order rate',numeric:true,render:line=>currency(line.order_rate)},
        {key:'invoice_rate',label:'Invoice rate',numeric:true,render:line=><>{currency(line.invoice_rate)}{differs(line)&&<><br/><small className="proc-late">{currency(amount(line.quantity,line.invoice_rate)-amount(line.quantity,line.order_rate))} difference</small></>}</>},
        {key:'tax',label:'Tax %',numeric:true,render:line=>line.tax_rate},{key:'total',label:'Line total',numeric:true,render:line=>currency(line.total)}].filter(column=>role!=='supplier'||!['accepted','already'].includes(column.key))}/>
      <div className="proc-foot"><LineList lines={[{key:'goods',name:'Goods',amount:currency(invoice.subtotal)},{key:'tax',name:'Tax',amount:currency(invoice.tax)},{key:'freight',name:'Freight',amount:currency(invoice.freight)},{key:'freight_tax',name:'Freight tax',amount:currency(invoice.freight_tax)},{key:'rounding',name:'Rounding',amount:currency(invoice.rounding)}]} total={{label:'Invoice total',amount:currency(invoice.total)}}/></div>
    </div></Panel>
    </div><div className="proc-stack">
    <Panel title="Payments" count={allocations.length}><DataTable label="Payments" rows={allocations} empty="No payments yet" emptyReason={invoice.status==='approved'?undefined:'Payments can be recorded once the invoice is approved.'} columns={[{key:'payment',label:'Payment',render:row=>row.payment?.code},{key:'date',label:'Date',render:row=>docDate(row.payment?.payment_date)},{key:'amount',label:'Allocated',numeric:true,render:row=>currency(row.amount)},{key:'status',label:'Status',render:row=>row.payment?.reversed_at?<StatusBadge dot tone="danger">Reversed</StatusBadge>:<StatusBadge dot tone="success">Posted</StatusBadge>}]}/></Panel>
    {invoice.credits?.length>0&&<Panel title="Credits" count={invoice.credits.length}><DataTable label="Credits" rows={invoice.credits} columns={[{key:'document_number',label:'Credit note'},{key:'date',label:'Date',render:row=>docDate(row.document_date)},{key:'reason',label:'Reason'},{key:'amount',label:'Amount',numeric:true,render:row=>currency(row.amount)}]}/></Panel>}
    {invoice.decisions?.length>0&&<Panel title="Review history"><DataTable label="Review history" rows={invoice.decisions}
      columns={[{key:'decision',label:'Decision',render:row=>({to_match:'To match',held:'On hold',approved:'Approved',voided:'Voided'})[row.to_status]||row.to_status},{key:'date',label:'Date',render:row=>istDateTime(row.decided_at)},{key:'note',label:'Note'}]}/></Panel>}
    </div></div>
    {deciding&&<div className="proc-danger-row"><p><strong>Void this invoice.</strong> Use this when it was recorded by mistake. Its quantities can then be invoiced again.</p><Button danger onClick={()=>openDecision('void')}>Void invoice</Button></div>}
    {['approve','hold','void'].includes(panel)&&<ProcPanel open title={decisionTitle} subtitle={invoice.supplier_name} onClose={()=>setPanel(null)} onOk={decide} confirmLoading={busy}
      okText={decisionTitle} okButtonProps={{danger:panel==='void',disabled:(panel!=='approve'||difference)&&!note.trim()}}><div className="proc-form">
      <FactList items={[{label:'Invoice',value:invoice.invoice_number},{label:'Total',value:currency(invoice.total)}]}/><label>Decision note<Input.TextArea rows={4} value={note} onChange={event=>setNote(event.target.value)}/><small>{panel!=='approve'?'Required.':difference?'Required, because the rates differ from the order.':'Optional.'}</small></label>
    </div></ProcPanel>}
    {['payment','refund'].includes(panel)&&<PaymentEditor refund={panel==='refund'} orders={[{id:invoice.order_id,code:invoice.order_code,supplier_name:invoice.supplier_name}]} invoices={[invoice]} initialInvoice={invoice} onClose={()=>setPanel(null)} onSaved={()=>{setPanel(null);refresh();}}/>}
    {panel==='credit'&&<CreditEditor invoice={invoice} onClose={()=>setPanel(null)} onSaved={()=>{setPanel(null);refresh();}}/>}
  </>;
}
const FILTERS=[['all','All invoices'],['to_match','To match'],['held','On hold'],['due','Payment due'],['settled','Settled'],['voided','Voided']];
const inFilter=(row,filter)=>filter==='all'||filter===row.status||filter==='due'&&row.status==='approved'&&row.balance>0||filter==='settled'&&row.status==='approved'&&row.balance===0;
export default function FinanceWorkspace({page,id,role,scope}){
  const location=useLocation(),navigate=useNavigate(),{can}=usePermissions(),{message}=App.useApp();
  const orderId=Number(new URLSearchParams(location.search).get('order_id'))||null;
  const [filter,setFilter]=useState(role==='supplier'?'all':'to_match'),[panel,setPanel]=useState(null),[selected,setSelected]=useState(null);
  const {data,error,refresh}=useFinance(page==='invoices/detail'?null:'/invoices'+(orderId?'?order_id='+orderId:''));
  const goInvoice=invoiceId=>navigate({pathname:'/procurement/invoices/'+invoiceId,search:location.search});
  const create=role!=='supplier'&&can('procurement-finance','create'),approve=role!=='supplier'&&can('procurement-finance','approve');
  if(!can(role==='supplier'?'supplier-finance':'procurement-finance'))return <Alert persistent type="warning" title="Finance access unavailable"/>;
  const payments=page==='payments',detail=page==='invoices/detail';
  const shown=(data?.invoices||[]).filter(row=>inFilter(row,filter));
  const anyCredit=shown.some(row=>row.credited||row.refunded);
  const allOrders=new URLSearchParams(location.search);allOrders.delete('order_id');
  const orderCode=orderId&&(data?.orders.find(row=>row.id===orderId)?.code||'one order');
  const exportable=can(role==='supplier'?'supplier-finance':'procurement-finance','export');
  const money=(key,label)=>({key,label,numeric:true,render:row=>currency(row[key])});
  return <ProcurementPage title={detail?'Invoice':payments?'Payments':'Invoices'} scope={detail?undefined:scope}
    description={detail?undefined:role==='supplier'?payments?'Payments and advances the college has recorded for you.':'Your invoices, what has been paid and what is still due.':payments?'Every payment, advance and refund recorded against an order.':'Match each supplier invoice to what was ordered and accepted, then pay it.'}
    actions={data&&create&&<Button type="primary" onClick={()=>setPanel(payments?'payment':'invoice')}>{payments?'Record payment':'Record invoice'}</Button>}
    backTo={detail?{pathname:'/procurement/invoices',search:location.search}:undefined} backLabel="Invoices">
    {detail?<InvoiceRecord key={id} id={id} role={role}/>:error?<LoadProblem error={error} onRetry={refresh}/>:!data?<LoadingPanel label={payments?'Payments':'Invoices'}/>:<>
      {orderId&&<div className="proc-danger-row"><p>Showing {orderCode} only.</p><Link to={{pathname:location.pathname,search:allOrders.toString()}}>Show every order</Link></div>}
      <Totals invoices={data.invoices} advances={payments?data.payments.reduce((sum,row)=>sum+row.unallocated,0):undefined}/>
      {payments?<Panel title="Payments" count={data.payments.length}><PagedTable label="Payments" rows={data.payments} empty="No payments recorded" emptyReason={create?'Record a payment against an approved invoice, or as an advance on an order.':undefined} columns={[
          {key:'code',label:'Payment',render:row=><><strong className="proc-code">{row.code}</strong><br/><small className="proc-wrap">{docDate(row.payment_date)}{row.mode&&', '+modeLabel(row.mode)}</small></>},{key:'reference',label:'Reference',render:row=><>{row.reference||'—'}<br/><small>{row.order_code}</small></>},
          money('amount','Amount'),money('unallocated','Unallocated'),
          {key:'status',label:'Status',render:row=>row.reversed_at?<StatusBadge dot tone="danger">Reversed</StatusBadge>:row.kind==='refund'?<StatusBadge dot tone="info">Refund</StatusBadge>:row.unallocated>0?<StatusBadge dot tone="warning">Advance</StatusBadge>:<StatusBadge dot tone="success">Allocated</StatusBadge>},
          {key:'actions',label:'Actions',render:row=><div className="proc-actions">{create&&!row.reversed_at&&row.unallocated>0&&<Button aria-label={'Allocate '+row.code} onClick={()=>{setSelected(row);setPanel('allocate');}}>Allocate</Button>}{exportable&&<Button aria-label={'Download PDF of '+row.code} onClick={()=>downloadDocument('payments',row.id,row.code).catch(error=>message.error(errorText(error)))}>PDF</Button>}{approve&&!row.reversed_at&&<Button danger type="text" aria-label={'Reverse '+row.code} onClick={()=>{setSelected(row);setPanel('reverse');}}>Reverse</Button>}</div>} ]}/></Panel>
      :<Panel title="Invoices" count={shown.length}>
          <div className="proc-toolbar"><label>Show<Select aria-label="Show invoices" value={filter} onChange={setFilter} options={FILTERS.map(([value,label])=>({value,label:`${label} (${data.invoices.filter(row=>inFilter(row,value)).length})`}))}/></label></div>
          <PagedTable label="Invoices" rows={shown} rowHref={row=>({pathname:'/procurement/invoices/'+row.id,search:location.search})}
            empty={filter==='all'?'No invoices recorded':'No invoices in this group'} emptyReason={filter==='all'?create?'Record the supplier invoice once goods are accepted.':undefined:'Choose another group to see the rest.'} columns={[
            {key:'invoice_number',label:'Invoice'},{key:'supplier',label:'Supplier',render:row=><>{row.supplier_name}<br/><small>{row.order_code}</small></>},
            {key:'status',label:'Status',render:row=><Badge invoice={row}/>},money('total','Invoiced'),money('paid','Paid'),...(anyCredit?[money('credited','Credits'),money('refunded','Refunds')]:[]),
            {key:'balance',label:'Balance',numeric:true,render:row=>row.status!=='approved'?'—':<strong>{currency(row.balance)}</strong>}]}/>
        </Panel>}
      {panel==='invoice'&&<InvoiceEditor orders={data.orders} initialOrder={orderId} onClose={()=>setPanel(null)} onSaved={invoiceId=>{setPanel(null);goInvoice(invoiceId);}}/>}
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
