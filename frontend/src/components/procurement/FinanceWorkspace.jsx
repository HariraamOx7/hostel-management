import React, { useEffect, useRef, useState } from 'react';
import { App, Button, Card, Input, InputNumber, Select, Space, Table, Tag } from 'antd';
import Alert from '../common/WorkspaceAlert';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import WorkspaceContextHeader from '../common/WorkspaceContextHeader';
import SidePanel from '../common/SidePanel';
import { usePermissions } from '../../context/PermissionContext';
import { currency, errorText } from './procurementFormat';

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
function Badge({invoice}){
  const text=invoice.status==='approved'?(invoice.balance<0?'Supplier credit':invoice.balance===0?'Settled':'Payment due'):invoice.status==='held'?'On hold':invoice.status==='voided'?'Voided':'To match';
  return <Tag color={invoice.status==='held'?'orange':invoice.balance===0?'green':invoice.status==='approved'?'blue':'default'}>{text}</Tag>;
}
function Totals({invoices}){
  const totals=['total','paid','credited','refunded','balance'].map(field=>invoices.reduce((sum,row)=>sum+(row.status==='voided'||field==='balance'&&row.status!=='approved'?0:cents(row[field])),0)/100);
  return <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
    {['Invoiced','Paid','Credits','Refunds','Payable balance'].map((label,index)=><Card size="small" key={label}><small>{label}</small><div className="text-xl font-semibold mt-1">{currency(totals[index])}</div></Card>)}
  </div>;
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
  const blocker=!number.trim()?'Enter the supplier invoice number to continue.'
    :!buyerName.trim()?'Enter the buyer name to continue.'
    :!address.trim()?'Enter the buyer billing address to continue.'
    :!selected.length?'Enter a quantity greater than 0 for at least one accepted receipt line.'
    :selected.some(line=>values[line.id].quantity>line.available)?'One or more quantities exceed the available accepted quantity.'
    :selected.some(line=>values[line.id].invoice_rate==null||values[line.id].tax_rate==null)?'Enter rate before tax and tax % for each selected line.'
    :total<=0?'Invoice total must be greater than zero.':'';
  const patch=(line,field,value)=>setValues(old=>({...old,[line.id]:{invoice_rate:line.order_rate,...old[line.id],[field]:value}}));
  const subtotal=selected.reduce((sum,line)=>sum+amount(values[line.id].quantity,values[line.id].invoice_rate),0);
  const lineTax=selected.reduce((sum,line)=>sum+tax(amount(values[line.id].quantity,values[line.id].invoice_rate),values[line.id].tax_rate),0);
  const total=subtotal+lineTax+Number(freight||0)+tax(freight,freightTax)+Number(rounding||0);
  async function save(){
    setBusy(true);
    try{
      const body={invoice_number:number,invoice_date:documentDate,buyer_name:buyerName,buyer_address:address,buyer_tax_id:taxId,freight:freight||0,freight_tax_rate:freightTax||0,rounding:rounding||0,
        lines:selected.map(line=>({receipt_line_id:line.id,...values[line.id]}))};
      const response=await api.post(base+'/orders/'+orderId+'/invoices',submission(body));
      message.success('Invoice recorded');onSaved(response.data.data.id);
    }catch(failure){message.error(errorText(failure));}finally{setBusy(false);}
  }
  return <SidePanel open title="Record supplier invoice" onClose={onClose} onOk={save} okText="Record for matching" confirmLoading={busy} okButtonProps={{disabled:!valid||total<=0}}>
    <div className="space-y-3">
      <label className="block">Purchase order<Select className="w-full" value={orderId} onChange={setOrderId} options={orders.map(order=>({value:order.id,label:order.code+' | '+order.supplier_name}))}/></label>
      <label className="block">Supplier invoice number<Input value={number} maxLength={100} onChange={event=>setNumber(event.target.value)}/></label>
      <label className="block">Invoice date<Input type="date" value={documentDate} max={today()} onChange={event=>setDate(event.target.value)}/></label>
      <label className="block">Buyer name<Input value={buyerName} maxLength={255} onChange={event=>setBuyerName(event.target.value)}/></label>
      <label className="block">Buyer billing address<Input.TextArea value={address} maxLength={1000} onChange={event=>setAddress(event.target.value)}/></label>
      <label className="block">Buyer tax ID (optional)<Input value={taxId} maxLength={50} onChange={event=>setTaxId(event.target.value)}/></label>
      {error&&<Alert type="error" title={error}/>}
      {match&&!lines.length&&<Alert type="info" title="No accepted quantities available to invoice"/>}
      {lines.map(line=><Card size="small" key={line.id} title={line.item_name} extra={line.receipt_code}>
        <p>{line.available} {line.unit} available | Order rate {currency(line.order_rate)}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <label>Quantity<InputNumber className="w-full" min={0} max={line.available} precision={2} value={values[line.id]?.quantity} onChange={value=>patch(line,'quantity',value)}/></label>
          <label>Rate before tax<InputNumber className="w-full" min={0} precision={2} value={values[line.id]?.invoice_rate??line.order_rate} onChange={value=>patch(line,'invoice_rate',value)}/></label>
          <label>Tax %<InputNumber className="w-full" min={0} max={100} precision={2} value={values[line.id]?.tax_rate} onChange={value=>patch(line,'tax_rate',value)}/></label>
        </div>
      </Card>)}
      <div className="grid grid-cols-2 gap-2">
        <label>Freight<InputNumber className="w-full" min={0} precision={2} value={freight} onChange={setFreight}/></label>
        <label>Freight tax %<InputNumber className="w-full" min={0} max={100} precision={2} value={freightTax} onChange={setFreightTax}/></label>
        <label>Rounding adjustment<InputNumber className="w-full" min={-1} max={1} precision={2} value={rounding} onChange={setRounding}/></label>
      </div>
      <Card size="small"><p>Goods {currency(subtotal)} | Tax {currency(lineTax+tax(freight,freightTax))}</p><strong>Total {currency(total)}</strong></Card>
      {blocker&&<p role="status" className="m-0 text-sm text-slate-700">{blocker}</p>}
    </div>
  </SidePanel>;
}
function PaymentEditor({orders,invoices,initialInvoice,initialOrder,refund=false,onClose,onSaved}){
  const {message}=App.useApp(),submission=useSubmission();
  const [orderId,setOrder]=useState(initialInvoice?.order_id||initialOrder||null),[invoiceId,setInvoice]=useState(initialInvoice?.id||null);
  const [value,setValue]=useState(null),[date,setDate]=useState(today()),[mode,setMode]=useState('bank_transfer'),[reference,setReference]=useState(''),[remarks,setRemarks]=useState(''),[busy,setBusy]=useState(false);
  const invoice=invoices.find(row=>row.id===invoiceId);
  const maximum=invoice?(refund?-invoice.balance:invoice.balance):undefined;
  const blocker=!orderId?'Select a purchase order to continue.'
    :!(value>0)?'Enter a payment amount greater than zero.'
    :invoice&&value>maximum?`Amount cannot exceed ${currency(maximum)}.`
    :!reference.trim()?'Enter a payment reference to continue.':'';
  async function save(){
    setBusy(true);
    try{await api.post(base+'/payments',submission({order_id:orderId,invoice_id:invoiceId,amount:value,payment_date:date,mode,reference,remarks,kind:refund?'refund':'payment'}));message.success(refund?'Refund recorded':'Payment recorded');onSaved();}
    catch(error){message.error(errorText(error));}finally{setBusy(false);}
  }
  return <SidePanel open title={refund?"Record supplier refund":"Record payment"} onClose={onClose} onOk={save} confirmLoading={busy} okText={refund?"Record refund":"Record payment"}
    okButtonProps={{disabled:Boolean(blocker)}}>
    <div className="space-y-3">
      <label className="block">Purchase order<Select disabled={refund} className="w-full" value={orderId} onChange={id=>{setOrder(id);setInvoice(null);setValue(null);}} options={orders.map(order=>({value:order.id,label:order.code+' | '+order.supplier_name}))}/></label>
      <label className="block">Allocate to<Select disabled={refund} className="w-full" value={invoiceId??'advance'} onChange={id=>{setInvoice(id==='advance'?null:id);setValue(null);}}
        options={[{value:'advance',label:'Order advance'},...invoices.filter(row=>row.order_id===orderId&&row.status==='approved'&&(refund?row.balance<0:row.balance>0)).map(row=>({value:row.id,label:row.invoice_number+' | '+currency(row.balance)}))]}/></label>
      {invoice?<Card size="small"><p>Invoice total {currency(invoice.total)}</p><p>Paid {currency(invoice.paid)} | Credits {currency(invoice.credited)}</p><strong>Balance {currency(invoice.balance)}</strong>
        <Space wrap className="mt-2"><Button onClick={()=>setValue(maximum)}>Full {refund?'credit':'balance'}</Button>{!refund&&[50,30].map(percent=><Button key={percent} onClick={()=>setValue(Math.min(invoice.balance,Math.round(cents(invoice.total)*percent/100)/100))}>{percent}% of invoice</Button>)}</Space>
      </Card>:<Tag>Order advance</Tag>}
      <label className="block">Payment amount<InputNumber className="w-full" min={0.01} max={maximum} precision={2} value={value} onChange={setValue}/></label>
      {invoice&&<p>Balance after payment <strong>{currency(invoice.balance+(refund?1:-1)*Number(value||0))}</strong></p>}
      <label className="block">Payment date<Input type="date" max={today()} value={date} onChange={event=>setDate(event.target.value)}/></label>
      <label className="block">Mode<Select className="w-full" value={mode} onChange={setMode} options={modes}/></label>
      <label className="block">Payment reference<Input value={reference} maxLength={150} onChange={event=>setReference(event.target.value)}/></label>
      <label className="block">Remarks<Input.TextArea value={remarks} maxLength={2000} onChange={event=>setRemarks(event.target.value)}/></label>
      {blocker&&<p role="status" className="m-0 text-sm text-slate-700">{blocker}</p>}
    </div>
  </SidePanel>;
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
  return <SidePanel open title={reverse?'Reverse payment':'Allocate advance'} onClose={onClose} onOk={save} confirmLoading={busy}
    okText={reverse?'Reverse payment':'Allocate'} okButtonProps={{disabled:Boolean(blocker)}}>
    <Card size="small"><strong>{payment.code}</strong><p>{currency(payment.amount)} | {payment.reference}</p>{!reverse&&<p>Unallocated {currency(payment.unallocated)}</p>}</Card>
    {reverse?<>{(payment.allocations||[]).map(allocation=>{const row=invoices.find(invoice=>invoice.id===allocation.invoice_id);return row&&<p key={allocation.id} className="mt-2">{row.invoice_number} | {currency(row.balance)} to {currency(row.balance+(payment.kind==='refund'?-1:1)*allocation.amount)}</p>;})}<label className="block mt-3">Reason<Input.TextArea value={reason} onChange={event=>setReason(event.target.value)}/></label></>:<>
      <label className="block mt-3">Invoice<Select className="w-full" value={invoiceId} onChange={id=>{setInvoice(id);setAmount(null);}} options={eligible.map(row=>({value:row.id,label:row.invoice_number+' | '+currency(row.balance)}))}/></label>
      <label className="block mt-3">Allocation amount<InputNumber className="w-full" min={0.01} max={maximum} precision={2} value={amountValue} onChange={setAmount}/></label>
    </>}
    {blocker&&<p role="status" className="mt-3 mb-0 text-sm text-slate-700">{blocker}</p>}
  </SidePanel>;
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
  return <SidePanel open title="Record supplier credit" onClose={onClose} onOk={save} okText="Record credit" confirmLoading={busy}
    okButtonProps={{disabled:Boolean(blocker)}}>
    {options.error&&<Alert type="error" title={options.error}/>}
    <label className="block">Receipt adjustment<Select className="w-full" value={choice} onChange={setChoice} options={(options.data||[]).map(item=>({value:item.id+':'+item.invoice_line_id,label:item.item_name+' | '+item.quantity+' | '+item.reason}))}/></label>
    <label className="block mt-3">Credit quantity<InputNumber className="w-full" min={0.01} max={row?.quantity} precision={2} value={quantity} onChange={setQuantity}/></label>
    <label className="block mt-3">Credit note number<Input value={number} onChange={event=>setNumber(event.target.value)}/></label>
    <label className="block mt-3">Date<Input type="date" max={today()} value={date} onChange={event=>setDate(event.target.value)}/></label>
    <label className="block mt-3">Reason<Input.TextArea value={reason} onChange={event=>setReason(event.target.value)}/></label>
    {blocker&&<p role="status" className="mt-3 mb-0 text-sm text-slate-700">{blocker}</p>}
  </SidePanel>;
}
async function downloadDocument(resource,id,filename){
  const response=await api.get(base+'/'+resource+'/'+id+'/pdf',{responseType:'blob'});
  const url=URL.createObjectURL(response.data);const link=document.createElement('a');link.href=url;link.download=filename+'.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function InvoiceRecord({id,role}){
  const {message}=App.useApp(),{can}=usePermissions(),{data:invoice,error,refresh}=useFinance('/invoices/'+id);
  const [panel,setPanel]=useState(null),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
  const approve=role!=='supplier'&&can('procurement-finance','approve');
  const create=role!=='supplier'&&can('procurement-finance','create');
  if(error)return <Alert type="error" title={error} action={<Button onClick={refresh}>Retry</Button>}/>;
  if(!invoice)return <Card loading/>;
  const difference=invoice.lines.some(line=>cents(line.invoice_rate)!==cents(line.order_rate));
  async function decide(){
    setBusy(true);
    try{await api.post(base+'/invoices/'+id+'/'+panel,{note});message.success(panel==='approve'?'Invoice approved':panel==='void'?'Invoice voided':'Invoice placed on hold');setPanel(null);refresh();}
    catch(error){message.error(errorText(error));}finally{setBusy(false);}
  }
  const openDecision=kind=>{setNote('');setPanel(kind);};
  return <Space orientation="vertical" className="w-full">
    <Card title={invoice.invoice_number} extra={<Badge invoice={invoice}/>}><p>{invoice.order_code} | {invoice.supplier_name} | {invoice.inventory_name} | {invoice.invoice_date}</p>
      <Space wrap>{approve&&['to_match','held'].includes(invoice.status)&&<><Button onClick={()=>openDecision('hold')}>Hold with note</Button><Button danger onClick={()=>openDecision('void')}>Void invoice</Button><Button type="primary" onClick={()=>openDecision('approve')}>Approve invoice</Button></>}
      {create&&invoice.status==='approved'&&invoice.balance>0&&<Button type="primary" onClick={()=>setPanel('payment')}>Record payment</Button>}
      {approve&&invoice.status==='approved'&&<Button onClick={()=>setPanel('credit')}>Record credit</Button>}
      {create&&invoice.status==='approved'&&invoice.balance<0&&<Button onClick={()=>setPanel('refund')}>Record refund</Button>}
      {can(role==='supplier'?'supplier-finance':'procurement-finance','export')&&<Button onClick={()=>downloadDocument('invoices',invoice.id,'invoice-'+invoice.id).catch(error=>message.error(errorText(error)))}>Download PDF</Button>}</Space>
    </Card>
    <Totals invoices={[invoice]}/>
    <Card title="Invoice matching"><Table rowKey="id" pagination={false} scroll={{x:700}} dataSource={invoice.lines} columns={[
      {title:'Item',dataIndex:'item_name'},{title:'Accepted',render:(_,line)=>line.accepted+' '+line.unit},{title:'Already invoiced',dataIndex:'already_invoiced'},{title:'This invoice',render:(_,line)=>line.quantity+' '+line.unit},{title:'Order rate',render:(_,line)=>currency(line.order_rate)},
      {title:'Invoice rate',render:(_,line)=><span>{currency(line.invoice_rate)} {cents(line.order_rate)!==cents(line.invoice_rate)&&<Tag color="orange">{currency(amount(line.quantity,line.invoice_rate)-amount(line.quantity,line.order_rate))} difference</Tag>}</span>},
      {title:'Tax %',dataIndex:'tax_rate'},{title:'Line total',render:(_,line)=>currency(line.total)}]}/>
      <p className="mt-3">Goods {currency(invoice.subtotal)} | Tax {currency(invoice.tax)} | Freight {currency(invoice.freight)} | Freight tax {currency(invoice.freight_tax)} | Rounding {currency(invoice.rounding)}</p>
      <strong>Invoice total {currency(invoice.total)}</strong>
      {invoice.hold_note&&<p>Hold note: {invoice.hold_note}</p>}{invoice.decision_note&&<p>Decision: {invoice.decision_note}</p>}
    </Card>
    {invoice.decisions?.length>0&&<Card title="Review history"><Table rowKey="id" size="small" pagination={false} dataSource={invoice.decisions}
      columns={[{title:'Decision',render:(_,row)=>row.to_status.replaceAll('_',' ')},{title:'Date',render:(_,row)=>new Date(row.decided_at).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})},{title:'Note',dataIndex:'note'}]}/></Card>}
    <Card title="Payments"><Table rowKey="id" pagination={false} dataSource={invoice.allocations||[]} columns={[{title:'Payment',render:(_,row)=>row.payment?.code},{title:'Date',render:(_,row)=>row.payment?.payment_date},{title:'Allocated',render:(_,row)=>currency(row.amount)},{title:'Status',render:(_,row)=>row.payment?.reversed_at?'Reversed':'Posted'}]}/></Card>
    {invoice.credits?.length>0&&<Card title="Credits"><Table rowKey="id" pagination={false} dataSource={invoice.credits} columns={[{title:'Credit note',dataIndex:'document_number'},{title:'Date',dataIndex:'document_date'},{title:'Amount',render:(_,row)=>currency(row.amount)},{title:'Reason',dataIndex:'reason'}]}/></Card>}
    {['approve','hold','void'].includes(panel)&&<SidePanel open title={panel==='approve'?'Approve invoice':panel==='void'?'Void invoice':'Hold invoice'} onClose={()=>setPanel(null)} onOk={decide} confirmLoading={busy}
      okText={panel==='approve'?'Approve invoice':panel==='void'?'Void invoice':'Hold invoice'} okButtonProps={{disabled:(panel!=='approve'||difference)&&!note.trim()}}>
      <p>{invoice.invoice_number} | {currency(invoice.total)}</p><label>Decision note<Input.TextArea value={note} onChange={event=>setNote(event.target.value)}/></label>
    </SidePanel>}
    {['payment','refund'].includes(panel)&&<PaymentEditor refund={panel==='refund'} orders={[{id:invoice.order_id,code:invoice.order_code,supplier_name:invoice.supplier_name}]} invoices={[invoice]} initialInvoice={invoice} onClose={()=>setPanel(null)} onSaved={()=>{setPanel(null);refresh();}}/>}
    {panel==='credit'&&<CreditEditor invoice={invoice} onClose={()=>setPanel(null)} onSaved={()=>{setPanel(null);refresh();}}/>}
  </Space>;
}
export default function FinanceWorkspace({page,id,role}){
  const location=useLocation(),navigate=useNavigate(),{can}=usePermissions(),{message}=App.useApp();
  const orderId=Number(new URLSearchParams(location.search).get('order_id'))||null;
  const [filter,setFilter]=useState(role==='supplier'?'all':'to_match'),[panel,setPanel]=useState(null),[selected,setSelected]=useState(null);
  const {data,error,refresh}=useFinance(page==='invoices/detail'?null:'/invoices'+(orderId?'?order_id='+orderId:''));
  const title=page==='invoices/detail'?'Invoice match':page==='payments'?'Payments':'Invoices';
  const goInvoice=invoiceId=>navigate({pathname:'/procurement/invoices/'+invoiceId,search:location.search});
  const create=role!=='supplier'&&can('procurement-finance','create'),approve=role!=='supplier'&&can('procurement-finance','approve');
  if(!can(role==='supplier'?'supplier-finance':'procurement-finance'))return <Alert type="warning" title="Finance access unavailable"/>;
  return <section className="p-4 md:p-6"><WorkspaceContextHeader title={title} backTo={page==='invoices/detail'?{pathname:'/procurement/invoices',search:location.search}:undefined} backLabel="Invoices"/>
    {page==='invoices/detail'?<InvoiceRecord key={id} id={id} role={role}/>:error?<Alert type="error" title={error} action={<Button onClick={refresh}>Retry</Button>}/>:!data?<Card loading/>:<>
      <Totals invoices={data.invoices}/>
      {page==='payments'&&<Card size="small" className="mb-3">Unallocated advances <strong>{currency(data.payments.reduce((sum,row)=>sum+row.unallocated,0))}</strong></Card>}
      <Card extra={create&&<Button type="primary" onClick={()=>setPanel(page==='payments'?'payment':'invoice')}>{page==='payments'?'Record payment':'Record invoice'}</Button>}>
        {page==='invoices'?<>
          <Select className="mb-3" value={filter} onChange={setFilter} options={[{value:'all',label:'All invoices'},{value:'to_match',label:'To match'},{value:'held',label:'On hold'},{value:'due',label:'Payment due'},{value:'settled',label:'Settled'},{value:'voided',label:'Voided'}]}/>
          <Table rowKey="id" scroll={{x:850}} dataSource={data.invoices.filter(row=>filter==='all'||filter===row.status||filter==='due'&&row.status==='approved'&&row.balance>0||filter==='settled'&&row.status==='approved'&&row.balance===0)} columns={[
            {title:'Invoice',render:(_,row)=><Button type="link" onClick={()=>goInvoice(row.id)}>{row.invoice_number}</Button>},{title:'Order',dataIndex:'order_code'},{title:'Supplier',dataIndex:'supplier_name'},
            {title:'Status',render:(_,row)=><Badge invoice={row}/>},...['total','paid','credited','refunded','balance'].map(field=>({title:{total:'Invoiced',paid:'Paid',credited:'Credits',refunded:'Refunds',balance:'Balance'}[field],render:(_,row)=>field==='balance'&&row.status!=='approved'?'—':currency(row[field])}))]}/>
        </>:<Table rowKey="id" scroll={{x:850}} dataSource={data.payments} columns={[
          {title:'Payment',dataIndex:'code'},{title:'Order',dataIndex:'order_code'},{title:'Date',dataIndex:'payment_date'},{title:'Reference',dataIndex:'reference'},
          {title:'Amount',render:(_,row)=>currency(row.amount)},{title:'Unallocated',render:(_,row)=>currency(row.unallocated)},
          {title:'Status',render:(_,row)=>row.reversed_at?'Reversed':row.kind==='refund'?'Refund':row.unallocated>0?'Advance':'Allocated'},
          {title:'Actions',render:(_,row)=><Space>{can(role==='supplier'?'supplier-finance':'procurement-finance','export')&&<Button onClick={()=>downloadDocument('payments',row.id,row.code).catch(error=>message.error(errorText(error)))}>PDF</Button>}{create&&!row.reversed_at&&row.unallocated>0&&<Button onClick={()=>{setSelected(row);setPanel('allocate');}}>Allocate</Button>}{approve&&!row.reversed_at&&<Button danger onClick={()=>{setSelected(row);setPanel('reverse');}}>Reverse</Button>}</Space>} ]}/>}
      </Card>
      {panel==='invoice'&&<InvoiceEditor orders={data.orders} initialOrder={orderId} onClose={()=>setPanel(null)} onSaved={invoiceId=>{setPanel(null);goInvoice(invoiceId);}}/>}
      {panel==='payment'&&<PaymentEditor orders={data.orders} invoices={data.invoices} initialOrder={orderId} onClose={()=>setPanel(null)} onSaved={()=>{setPanel(null);refresh();}}/>}
      {['allocate','reverse'].includes(panel)&&<PaymentAction payment={selected} invoices={data.invoices} kind={panel} onClose={()=>setPanel(null)} onSaved={()=>{setPanel(null);refresh();}}/>}
    </>}
  </section>;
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
  return <Card title="Invoices and payments" extra={permitted&&<Link to={{pathname:'/procurement/invoices',search:search.toString()}}>Open invoices</Link>}>
    {error?<Alert type="error" title={error} action={<Button onClick={refresh}>Retry</Button>}/>:data?<>
      <Totals invoices={data.invoices||[]}/>
      {(data.invoices||[]).map(invoice=><p key={invoice.id}>{permitted?<Link to={{pathname:'/procurement/invoices/'+invoice.id,search:search.toString()}}>{invoice.invoice_number}</Link>:<strong>{invoice.invoice_number}</strong>} | <Badge invoice={invoice}/></p>)}
      {!data.invoices?.length&&<p>No invoices recorded</p>}
      {permitted&&<Link to={{pathname:'/procurement/payments',search:search.toString()}}>View payments</Link>}
    </>:<Card loading/>}
  </Card>;
}
