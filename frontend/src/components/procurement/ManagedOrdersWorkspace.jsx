import { OrderFinanceCard } from './FinanceWorkspace';
import React, { useEffect, useRef, useState } from 'react';
import { App, Button, Input, InputNumber, Select } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import ProcPanel from './ProcPanel';
import StatusBadge from '../ui/StatusBadge';
import Stepper from '../ui/Stepper';
import DataTable from '../ui/DataTable';
import FactList from '../ui/FactList';
import Panel from '../ui/Panel';
import QuoteComparisonGrid, { leftToAllocate } from './QuoteComparisonGrid';
import ActionFooter from './ActionFooter';
import ProcurementPage, { LedgerSummary, LineList, LoadingPanel, LoadProblem, PagedTable, ProcurementTrail } from './ProcurementPage';
import { usePermissions } from '../../context/PermissionContext';
import { currency, errorText, istDateTime } from './procurementFormat';

const base='/procurement';
const showDate=istDateTime;
const stages={to_dispatch:['To dispatch','neutral'],part_received:['Part received','warning'],received:['Received','success'],part_dispatched:['Part dispatched','warning'],dispatched:['Dispatched','info'],cancelled:['Cancelled','danger']};
function Badge({status}){const [label,tone]=stages[status]||[status,'neutral'];return <StatusBadge dot tone={tone}>{label}</StatusBadge>;}
function useData(path){
  const [data,setData]=useState(null),[error,setError]=useState(''),[revision,setRevision]=useState(0);
  useEffect(()=>{const c=new AbortController();setError('');setData(null);
    api.get(base+path,{signal:c.signal}).then(r=>{if(!c.signal.aborted)setData(r.data.data);}).catch(e=>{if(!c.signal.aborted)setError(errorText(e));});
    return()=>c.abort();
  },[path,revision]);
  return {data,error,refresh:()=>setRevision(n=>n+1)};
}
function useGo(){const navigate=useNavigate(),location=useLocation();return path=>navigate({pathname:base+path,search:location.search});}
function Comparison({id}){
  const {data,error,refresh}=useData('/rounds/'+id+'/comparison');
  if(error)return <LoadProblem error={error} onRetry={refresh}/>;
  return data?<ComparisonForm key={data.round.publication_version+':'+data.round.status} data={data} refresh={refresh}/>:<LoadingPanel/>;
}
function ComparisonForm({data,refresh}){
  const {message}=App.useApp();const go=useGo();
  const [selection,setSelection]=useState(data.recommended?.selection||[]);
  const [preview,setPreview]=useState(null),[updating,setUpdating]=useState(false),[issueError,setIssueError]=useState('');
  const [review,setReview]=useState(false),[rationale,setRationale]=useState(''),[busy,setBusy]=useState(false);
  const [reject,setReject]=useState(null),[rejectReason,setRejectReason]=useState('');
  const submission=useRef(null);
  const open= data.round.status==='published';
  const closed=+new Date(data.round.closes_at)<=Date.now();
  const short=data.lines.find(line=>leftToAllocate(line,selection)!==0);
  const incomplete=!selection.length?'Choose a rate for each item.':short?(()=>{const left=leftToAllocate(short,selection);
    return left>0?`${short.item_name}: ${left} ${short.unit} still to choose.`:`${short.item_name}: ${-left} ${short.unit} too many.`;})():'';
  useEffect(()=>{
    const c=new AbortController();setUpdating(true);setIssueError('');
    if(incomplete){setPreview(null);setUpdating(false);return;}
    const timer=setTimeout(()=>api.post(base+'/rounds/'+data.round.id+'/comparison/preview',{selection},{signal:c.signal})
      .then(r=>{if(!c.signal.aborted)setPreview(r.data.data);})
      .catch(e=>{if(!c.signal.aborted){setIssueError(errorText(e));setPreview(null);}})
      .finally(()=>{if(!c.signal.aborted)setUpdating(false);}),150);
    return()=>{clearTimeout(timer);c.abort();};
  },[data.round.id,selection,incomplete]);
  async function confirm(){
    const payload={selection,fingerprint:preview.fingerprint,rationale:rationale||null};
    const fingerprint=JSON.stringify(payload);if(submission.current?.fingerprint!==fingerprint)submission.current={fingerprint,key:crypto.randomUUID()};
    setBusy(true);
    try{await api.post(base+'/rounds/'+data.round.id+'/award',{...payload,submission_key:submission.current.key});message.success('Purchase orders issued');go('/orders');}
    catch(e){message.error(errorText(e));}finally{setBusy(false);}
  }
  async function rejectOffer(){setBusy(true);try{await api.post(base+'/quotes/'+reject.id+'/reject',{reason:rejectReason});setReject(null);message.success('Quotation rejected');refresh();}catch(e){message.error(errorText(e));}finally{setBusy(false);}}
  const above=preview&&data.recommended?preview.total-data.recommended.total:0;
  const blocker=!open?'This round is no longer open for an award.':!closed?'You can award after the deadline, '+showDate(data.round.closes_at)+' IST.':issueError||incomplete;
  const same=option=>option&&JSON.stringify(option.selection)===JSON.stringify(selection);
  const mixed=data.recommended&&data.recommended.fingerprint!==data.split?.fingerprint;
  return <>
    <section className="proc-grid-head" aria-label="Round status">
      <p><StatusBadge dot tone={open?closed?'info':'warning':'neutral'}>{open?closed?'Closed':'Open':'Finished'}</StatusBadge>
        {' '}{closed?'Deadline passed':'Deadline'} {showDate(data.round.closes_at)} IST. {data.offers.length} {data.offers.length===1?'quotation':'quotations'} in.</p>
      {open&&<div className="proc-actions">
        {mixed&&<Button disabled={same(data.recommended)} onClick={()=>setSelection(data.recommended.selection)}>Use recommended, {currency(data.recommended.total)}</Button>}
        {data.split&&<Button disabled={same(data.split)} onClick={()=>setSelection(data.split.selection)}>Select lowest rates</Button>}
      </div>}
    </section>
    {data.offers.length?<QuoteComparisonGrid data={data} selection={selection} setSelection={setSelection} open={open} onReject={q=>{setReject(q);setRejectReason('');}}/>
      :<Panel title="Quotations"><p className="proc-muted">No quotations submitted yet. Invite more suppliers or wait for the deadline.</p></Panel>}
    <ActionFooter summary={updating?'Updating the total…':preview?`${preview.orders.length} ${preview.orders.length===1?'order':'orders'}, freight included: ${currency(preview.total)}${above>0?`, ${currency(above)} above the recommendation`:''}`:'No selection total yet'} problem={blocker||undefined}>
      <Button type="primary" disabled={!open||!closed||updating||!preview||!!issueError} onClick={()=>{setReview(true);setRationale('');}}>Review award</Button>
    </ActionFooter>
    {review&&preview&&<ProcPanel open title="Review award" subtitle="Check each order before it is issued." width={720} onClose={()=>setReview(false)} confirmLoading={busy}
      onOk={confirm} okText={'Issue '+preview.orders.length+(preview.orders.length===1?' order':' orders')+' for '+currency(preview.total)}
      okButtonProps={{disabled:preview.total>Number(data.recommended?.total??preview.total)&&!rationale.trim()}}><div className="proc-form">
      {preview.orders.map(order=><section key={order.inventory_id+':'+order.supplier_id} className="proc-section"><div className="proc-section-head"><h3>{order.supplier_name}</h3><span>For {order.inventory_name}</span></div>
        <LineList lines={[...order.lines.map((line,i)=>({key:i,name:line.item_name,quantity:line.quantity+' '+line.unit,amount:currency(line.amount)})),{key:'freight',name:'Freight',amount:currency(order.freight)}]} total={{label:'Order total',amount:currency(order.total)}}/></section>)}
      <label>Award reason<Input.TextArea rows={3} value={rationale} onChange={e=>setRationale(e.target.value)}/><small>{above>0?'Needed because this costs more than the recommendation.':'Optional.'}</small></label>
    </div></ProcPanel>}
    {reject&&<ProcPanel open title={'Reject '+reject.supplier_name} subtitle="Quotation" onClose={()=>setReject(null)} confirmLoading={busy} onOk={rejectOffer} okText="Reject quotation" okButtonProps={{danger:true,disabled:!rejectReason.trim()}}>
      <div className="proc-form"><p>This quotation leaves the comparison and cannot be awarded.</p><label>Reason<Input.TextArea rows={4} value={rejectReason} onChange={e=>setRejectReason(e.target.value)}/></label></div>
    </ProcPanel>}
  </>;
}
// What each side does next. Nothing is shown when the order is finished.
const nextStep=(row,role)=>{
  if(row.status==='cancelled'||row.status==='received')return null;
  const dispatching=['to_dispatch','part_dispatched'].includes(row.status);
  if(role==='supplier')return dispatching?'Dispatch goods':'Waiting for receipt';
  return dispatching?'Waiting for supplier':'Receive goods';
};
function OrderList({role,inventoryId}){
  const {data,error,refresh}=useData(role==='supplier'?'/supplier/orders':role==='mess'?'/inventories/'+inventoryId+'/orders':'/orders');
  const location=useLocation();const [search,setSearch]=useState(''),[status,setStatus]=useState('all'),[inventory,setInventory]=useState(null);
  if(error)return <LoadProblem error={error} onRetry={refresh}/>;
  if(!data)return <LoadingPanel label="Orders"/>;
  const matching=data.filter(r=>(!inventory||r.inventory_id===inventory)&&(status==='all'||r.status===status)&&[r.code,r.inventory_name,r.supplier_name].join(' ').toLowerCase().includes(search.toLowerCase()));
  // A supplier sees what is waiting on them first.
  const rows=role==='supplier'?[...matching].sort((a,b)=>(nextStep(b,role)==='Dispatch goods')-(nextStep(a,role)==='Dispatch goods')):matching;
  const filtered=Boolean(search||inventory)||status!=='all';
  const late=row=>nextStep(row,role)&&row.expected_at&&+new Date(row.expected_at)<Date.now();
  return <>
    <LedgerSummary label="Orders in this list" items={[{label:filtered?'Matching orders':'Orders',value:rows.length},{label:'Past expected delivery',value:rows.filter(late).length},
      {label:'Order value',value:currency(rows.reduce((sum,row)=>sum+Number(row.total),0)),lead:true}]}/>
    <Panel title="Orders" count={rows.length} extra={<Button onClick={refresh}>Refresh</Button>}>
      <div className="proc-toolbar">
        <label>Search<Input.Search allowClear aria-label="Search orders" placeholder="Order, supplier or inventory" onChange={e=>setSearch(e.target.value)}/></label>
        <label>Status<Select aria-label="Status" value={status} onChange={setStatus} options={[{value:'all',label:'All statuses'},...Object.entries(stages).map(([value,[label]])=>({value,label}))]}/></label>
        {role==='admin'&&<label>Inventory<Select aria-label="Inventory" allowClear placeholder="All inventories" value={inventory} onChange={setInventory} options={[...new Map(data.map(row=>[row.inventory_id,{value:row.inventory_id,label:row.inventory_name}])).values()]}/></label>}
      </div>
      <PagedTable label="Purchase orders" rows={rows} rowHref={row=>({pathname:base+'/orders/'+row.id,search:location.search})}
        empty={filtered?'No matching orders':'No purchase orders yet'} emptyReason={filtered?'Clear the search or the filters.':role==='supplier'?'Orders appear here when a quotation is awarded.':'Orders appear here when a bidding round is awarded.'} columns={[
        {key:'code',label:'Order'},
        {key:'party',label:role==='supplier'?'Deliver to':'Supplier',render:row=>role==='supplier'?row.inventory_name:<>{row.supplier_name}<br/><small className="proc-wrap">For {row.inventory_name}</small></>},
        {key:'items',label:'Items',numeric:true,render:row=>row.lines.length},
        {key:'expected',label:'Expected',render:row=><>{showDate(row.expected_at)}{late(row)&&<><br/><small className="proc-late">Past due</small></>}</>},
        {key:'status',label:'Status',render:row=><Badge status={row.status}/>},{key:'value',label:'Order value',numeric:true,render:row=>currency(row.total)},
        {key:'next',label:'Next step',render:row=>{const step=nextStep(row,role);return !step?<span className="proc-muted">No action</span>:step==='Dispatch goods'?<strong>{step}</strong>:step;}},
      ]}/>
    </Panel>
  </>;
}
function OrderRecord({id,role}){
  const {data,error,refresh}=useData('/orders/'+id);
  if(error)return <LoadProblem error={error} onRetry={refresh}/>;
  return data?<OrderDetails key={data.dispatches.length+':'+(data.receipts?.length||0)+':'+data.cancelled_at} order={data} role={role} refresh={refresh}/>:<LoadingPanel/>;
}
function OrderDetails({order,role,refresh}){
  const location=useLocation();
  const {message}=App.useApp(),{can}=usePermissions();
  const [panel,setPanel]=useState(''),[counts,setCounts]=useState({}),[reference,setReference]=useState(''),[vehicle,setVehicle]=useState(''),[arrival,setArrival]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
  const keyRef=useRef(null);
  const remaining=line=>Math.round((Number(line.quantity)-Number(line.cancelled_quantity)-Number(line.dispatched_quantity)+Number(line.refused_quantity||0)+Number(line.shortage_quantity||0))*100)/100;
  const [adjustment,setAdjustment]=useState(null),[adjustQuantity,setAdjustQuantity]=useState(null);
  const [shortage,setShortage]=useState({}),[shortageReasons,setShortageReasons]=useState({});
  const [refused,setRefused]=useState({}),[refusalReasons,setRefusalReasons]=useState({}),[rating,setRating]=useState(null);
  const inTransit=line=>Math.max(0,Math.round((Number(line.dispatched_quantity)-Number(line.delivered_quantity||0)-Number(line.shortage_quantity||0))*100)/100);
  const receiveAllowed=role!=='supplier'&&(role==='admin'||can('procurement-receipts','create'));
  const receiving=panel==='receive'||panel==='review';
  const receiveLines=order.lines.map(line=>({order_line_id:line.id,delivered_quantity:counts[line.id]||0,
    refused_quantity:refused[line.id]||0,refusal_reason:refusalReasons[line.id]||'',
    ...(shortage[line.id]?{shortage_quantity:shortage[line.id],shortage_reason:shortageReasons[line.id]||''}:{})}));
  const validReceipt=receiveLines.some(line=>line.delivered_quantity>0||line.shortage_quantity>0)&&receiveLines.every((entry,index)=>
    entry.delivered_quantity+(entry.shortage_quantity||0)<=inTransit(order.lines[index])&&entry.refused_quantity<=entry.delivered_quantity&&
    (!entry.refused_quantity||entry.refusal_reason)&&(!entry.shortage_quantity||entry.shortage_reason));
  const startReceive=()=>{setCounts({});setRefused({});setRefusalReasons({});setShortage({});setShortageReasons({});setReason('');setRating(null);setPanel('receive');};
  const start=()=>{setCounts(Object.fromEntries(order.lines.map(line=>[line.id,remaining(line)])));setPanel('dispatch');};
  const open=order.lines.some(line=>remaining(line)>0);
  const allowed=role==='supplier'&&can('supplier-orders','edit');
  async function save(){
    setBusy(true);
    try{
      if(adjustment){
        const body={receipt_line_id:adjustment.line.id,quantity:adjustQuantity,reason};
        const fingerprint=JSON.stringify(body);if(keyRef.current?.fingerprint!==fingerprint)keyRef.current={fingerprint,key:crypto.randomUUID()};
        await api.post(base+'/receipts/'+adjustment.receipt.id+'/'+(adjustment.kind==='return'?'returns':'corrections'),{...body,submission_key:keyRef.current.key});
        message.success('Stock adjustment recorded');setAdjustment(null);refresh();return;
      }
      if(panel==='review'){
        const body={lines:receiveLines,remarks:reason,rating};
        const fingerprint=JSON.stringify(body);if(keyRef.current?.fingerprint!==fingerprint)keyRef.current={fingerprint,key:crypto.randomUUID()};
        const response=await api.post(base+'/orders/'+order.id+'/receipts',{...body,submission_key:keyRef.current.key});
        message.success('Receipt '+response.data.data.code+' recorded');setPanel('');refresh();return;
      }
      if(panel==='cancel')await api.post(base+'/orders/'+order.id+'/cancel',{reason});
      else{
        const body={reference,vehicle,expected_at:new Date(arrival+':00+05:30').toISOString(),lines:order.lines.map(line=>({order_line_id:line.id,quantity:counts[line.id]||0}))};
        const fingerprint=JSON.stringify(body);if(keyRef.current?.fingerprint!==fingerprint)keyRef.current={fingerprint,key:crypto.randomUUID()};
        await api.post(base+'/orders/'+order.id+'/dispatch',{...body,submission_key:keyRef.current.key});
      }
      message.success(panel==='cancel'?'Outstanding quantities cancelled':'Dispatch recorded');setPanel('');refresh();
    }catch(e){message.error(errorText(e));}finally{setBusy(false);}
  }
  async function uploadFile(receipt,file){
    if(!file)return;
    if(file.size>5*1024*1024){message.error('Maximum file size is 5 MB');return;}
    const data=new FormData();data.append('attachment',file);
    try{await api.post(base+'/receipts/'+receipt.id+'/attachments',data,{headers:{'Content-Type':'multipart/form-data'}});message.success('Attachment added');refresh();}
    catch(e){message.error(errorText(e));}
  }
  async function downloadFile(receipt,file){
    try{
      const response=await api.get(base+'/receipts/'+receipt.id+(file.id==='pdf'?'/pdf':'/attachments/'+file.id),{responseType:'blob'});
      const url=URL.createObjectURL(response.data);const link=document.createElement('a');link.href=url;link.download=file.filename;link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){message.error(errorText(e));}
  }
  async function download(){
    try{const response=await api.get(base+'/orders/'+order.id+'/pdf',{responseType:'blob'});const url=URL.createObjectURL(response.data);const link=document.createElement('a');link.href=url;link.download=order.code+'.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    catch(e){message.error(errorText(e));}
  }
  const financeSearch=new URLSearchParams(location.search);financeSearch.set('order_id',order.id);
  const finance=can(role==='supplier'?'supplier-finance':'procurement-finance')?path=>({pathname:base+path,search:financeSearch.toString()}):null;
  const canReceive=receiveAllowed&&order.lines.some(line=>inTransit(line)>0);
  return <>
    <Panel title={order.code} extra={<Badge status={order.status}/>}><div className="proc-panel-body">
      {role==='supplier'&&nextStep(order,role)&&<p className="proc-next"><strong>{allowed&&open?'Next: dispatch what is still to send.':'Waiting for the college to receive the goods.'}</strong> Expected {showDate(order.expected_at)} IST.</p>}
      <ProcurementTrail steps={[{label:'Purchase order',value:order.code,current:true},...(finance?[{label:'Invoices',value:'Open invoices',to:finance('/invoices')},{label:'Payments',value:'Open payments',to:finance('/payments')}]:[])]}/>
      {order.status==='cancelled'?<p><strong>This order was cancelled.</strong> {order.cancellation_reason}</p>
        :<Stepper label="Delivery progress" current={order.status==='received'?3:order.status==='dispatched'||order.status==='part_received'?2:1} steps={['Ordered','Dispatched','Received'].map(label=>({key:label,label}))}/>}
      <FactList items={[{label:'Supplier',value:order.supplier_name},{label:'Deliver to',value:order.inventory_name},{label:'Expected',value:showDate(order.expected_at)+' IST'},{label:'Order total',value:<strong>{currency(order.total)}</strong>}]}/>
      <div className="proc-actions">{allowed&&open&&<Button type="primary" onClick={start}>Dispatch</Button>}
        {canReceive&&<Button type="primary" onClick={startReceive}>Receive goods</Button>}
        {(role==='admin'||can(role==='supplier'?'supplier-orders':'procurement-orders','export'))&&<Button onClick={download}>Download PDF</Button>}</div>
    </div></Panel>
    <div className={role==='supplier'?'proc-record-columns':'proc-stack'}><div className="proc-stack">
    <Panel title="Items" count={order.lines.length}><DataTable label="Order items" rows={order.lines} columns={[
      {key:'item',label:'Item',render:l=><strong>{l.item_name}</strong>},{key:'ordered',label:'Ordered',numeric:true,render:l=>Number(l.quantity)+' '+l.unit},{key:'dispatched',label:'Dispatched',numeric:true,render:l=>Number(l.dispatched_quantity)},
      {key:'accepted',label:'Accepted',numeric:true,render:l=>Number(l.accepted_quantity)},...(order.lines.some(l=>Number(l.cancelled_quantity)>0)?[{key:'cancelled',label:'Cancelled',numeric:true,render:l=>Number(l.cancelled_quantity)}]:[]),
      {key:'awaiting',label:'To dispatch',numeric:true,render:l=>remaining(l)},{key:'rate',label:'Rate',numeric:true,render:l=>currency(l.unit_rate)}]}/>
      <p className="proc-muted proc-table-note">Goods {currency(order.goods_total)}, plus freight {currency(order.freight)} {order.freight_basis==='per_delivery'?'for each delivery':'for the order'}.</p></Panel>
    <Panel title="Dispatches" count={order.dispatches.length}><DataTable label="Dispatches" rows={order.dispatches} empty="Nothing dispatched yet" emptyReason="Each shipment appears here when the supplier sends it." columns={[
      {key:'reference',label:'Shipment'},{key:'vehicle',label:'Vehicle',render:row=>row.vehicle||'—'},{key:'expected',label:'Expected arrival',render:row=>showDate(row.expected_at)+' IST'}]}/></Panel>
    {order.receipts?.length>0&&<Panel title="Receipts" count={order.receipts.length}><ul className="proc-records">{order.receipts.map(receipt=><li key={receipt.id} className="proc-receipt">
      <div className="proc-record-main"><h3>{receipt.code}</h3><p>{showDate(receipt.received_at)} IST. {receipt.rating?'Delivery rated '+receipt.rating+' of 5.':'Delivery not rated.'}</p>{receipt.remarks&&<p>{receipt.remarks}</p>}</div>
      <ul className="proc-receipt-lines">{receipt.lines.map(entry=>{
        const line=order.lines.find(row=>row.id===entry.order_line_id);
        const adjusted=(entry.adjustments||[]).reduce((sum,row)=>sum+Number(row.quantity),0);
        const maximum=Math.min(Number(entry.accepted_quantity)-adjusted,Number(entry.remaining_stock||0));
        const begin=kind=>{setAdjustment({receipt,line:entry,kind,maximum});setAdjustQuantity(null);setReason('');};
        return <li key={entry.id}>
          <div><strong>{line?.item_name}</strong><p>{Number(entry.accepted_quantity)} {line?.unit} accepted</p>
            {Number(entry.refused_quantity)>0&&<p>{Number(entry.refused_quantity)} {line?.unit} refused: {entry.refusal_reason}</p>}
            {Number(entry.shortage_quantity)>0&&<p>{Number(entry.shortage_quantity)} {line?.unit} short: {entry.shortage_reason}</p>}
            {(entry.adjustments||[]).map(row=><p key={row.id}>{Number(row.quantity)} {line?.unit} {row.kind==='return'?'returned':'corrected'}: {row.reason}</p>)}</div>
          {role==='admin'&&maximum>0&&<div className="proc-actions"><Button size="small" onClick={()=>begin('return')}>Return goods</Button><Button size="small" onClick={()=>begin('correction')}>Correct receipt</Button></div>}
        </li>;
      })}</ul>
      {role!=='supplier'&&<div className="proc-actions proc-files">
        {(role==='admin'||can('procurement-receipts','export'))&&<Button onClick={()=>downloadFile(receipt,{id:'pdf',filename:receipt.code+'.pdf'})}>Print receipt</Button>}
        {(receipt.attachments||[]).map(file=><Button key={file.id} type="link" onClick={()=>downloadFile(receipt,file)}>{file.filename}</Button>)}
        {receiveAllowed&&<label>Add a delivery note or photo<input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={event=>{const file=event.target.files?.[0];event.target.value='';uploadFile(receipt,file);}}/><small>PDF, PNG or JPG, up to 5 MB</small></label>}
      </div>}
    </li>)}</ul></Panel>}
    {order.status!=='cancelled'&&order.cancellation_reason&&<Panel title="Cancelled quantities"><p className="proc-muted">{order.cancellation_reason}</p></Panel>}
    </div><div className="proc-stack"><OrderFinanceCard order={order} role={role}/></div></div>
    {role==='admin'&&open&&<div className="proc-danger-row"><p><strong>Cancel what has not been dispatched.</strong> Goods already sent or received stay on the order.</p><Button danger onClick={()=>{setReason('');setPanel('cancel');}}>Cancel outstanding</Button></div>}
    {adjustment&&<ProcPanel open title={adjustment.kind==='return'?'Return goods':'Correct receipt'} subtitle={adjustment.line.item_name} onClose={()=>setAdjustment(null)}
      onOk={save} confirmLoading={busy} okText="Confirm adjustment" okButtonProps={{disabled:!adjustQuantity||adjustQuantity>adjustment.maximum||!reason.trim()}}><div className="proc-form">
      <p>{adjustment.receipt.code}: {Number(adjustment.line.accepted_quantity)} accepted. This takes the quantity out of stock.</p>
      <label>Quantity to remove<InputNumber min={0.01} max={adjustment.maximum} precision={2} value={adjustQuantity} onChange={setAdjustQuantity}/><small>Up to {adjustment.maximum}</small></label>
      <label>Reason<Input.TextArea rows={4} value={reason} maxLength={2000} onChange={e=>setReason(e.target.value)}/></label>
    </div></ProcPanel>}
    {receiving&&<ProcPanel open title={panel==='review'?'Review receipt':'Receive goods'} subtitle={order.code} width={720} onClose={()=>setPanel('')}
      confirmLoading={busy} onOk={panel==='review'?save:()=>setPanel('review')} okText={panel==='review'?'Confirm receipt':'Review receipt'} okButtonProps={{disabled:!validReceipt}}><div className="proc-form">
      {panel==='receive'?<div className="proc-section-head"><p>Count what arrived for each item.</p><Button onClick={()=>{setShortage({});setShortageReasons({});setCounts(Object.fromEntries(order.lines.map(line=>[line.id,inTransit(line)])));}}>Fill from dispatch</Button></div>
        :<p>Accepted quantities are added to {order.inventory_name} stock when you confirm.</p>}
      {order.lines.filter(line=>inTransit(line)>0).map(line=>{const accepted=Math.max(0,(counts[line.id]||0)-(refused[line.id]||0));return <section key={line.id} className="proc-section">
        <div className="proc-section-head"><h3>{line.item_name}</h3><span>{inTransit(line)} {line.unit} in transit</span></div>
        {panel==='receive'&&<><div className="proc-fields">
          <label>Delivered now<InputNumber min={0} max={inTransit(line)} precision={2} value={counts[line.id]} onChange={value=>setCounts(old=>({...old,[line.id]:value}))}/></label>
          <label>Refused<InputNumber min={0} max={counts[line.id]||0} precision={2} value={refused[line.id]} onChange={value=>setRefused(old=>({...old,[line.id]:value}))}/></label>
          <label>Confirmed shortage<InputNumber min={0} max={Math.max(0,inTransit(line)-(counts[line.id]||0))} precision={2} value={shortage[line.id]} onChange={value=>setShortage(old=>({...old,[line.id]:value}))}/></label></div>
          {refused[line.id]>0&&<label>Refusal reason<Select aria-label={'Refusal reason for '+line.item_name} placeholder="Choose a reason" value={refusalReasons[line.id]} options={['Damaged','Wrong item','Poor quality','Other'].map(value=>({value,label:value}))} onChange={value=>setRefusalReasons(old=>({...old,[line.id]:value}))}/></label>}
          {shortage[line.id]>0&&<label>Shortage reason<Input value={shortageReasons[line.id]||''} maxLength={255} onChange={e=>setShortageReasons(old=>({...old,[line.id]:e.target.value}))}/></label>}
        </>}
        {panel==='review'&&<FactList items={[{label:'Accepted',value:accepted+' '+line.unit},{label:'Refused',value:(refused[line.id]||0)+' '+line.unit},{label:'Short',value:(shortage[line.id]||0)+' '+line.unit}]}/>}
        <p>{panel==='receive'&&<><strong>{accepted} {line.unit} accepted.</strong> </>}{line.current_stock!=null&&<>Stock goes from {line.current_stock} to {Number((line.current_stock+accepted).toFixed(2))} {line.unit}.</>}</p>
      </section>;})}
      {panel==='receive'?<><label>Delivery notes<Input.TextArea rows={3} value={reason} maxLength={2000} onChange={e=>setReason(e.target.value)}/><small>Optional</small></label>
      <label>Delivery rating<Select aria-label="Delivery rating" allowClear placeholder="Not rated" value={rating} onChange={value=>setRating(value??null)} options={[1,2,3,4,5].map(value=>({value,label:value+' of 5'}))}/><small>Optional</small></label></>:<div><Button onClick={()=>setPanel('receive')}>Edit receipt</Button></div>}
    </div></ProcPanel>}
    {panel&&!receiving&&<ProcPanel open title={panel==='dispatch'?'Dispatch goods':'Cancel outstanding'} subtitle={order.code} onClose={()=>setPanel('')} confirmLoading={busy} cancelText={panel==='cancel'?'Keep order':undefined}
      onOk={save} okText={panel==='dispatch'?'Confirm dispatch':'Cancel outstanding'} okButtonProps={{danger:panel==='cancel',disabled:panel==='cancel'?!reason.trim():!reference.trim()||!arrival||!Object.values(counts).some(q=>q>0)}}><div className="proc-form">
      {panel==='dispatch'?<>
        {order.lines.map(line=><label key={line.id}>{line.item_name}
          <InputNumber min={0} max={remaining(line)} precision={2} suffix={line.unit} value={counts[line.id]} onChange={quantity=>setCounts(old=>({...old,[line.id]:quantity}))}/><small>{remaining(line)} {line.unit} left to dispatch</small></label>)}
        <label>Shipment reference<Input value={reference} onChange={e=>setReference(e.target.value)}/></label>
        <label>Vehicle<Input value={vehicle} onChange={e=>setVehicle(e.target.value)}/></label>
        <label>Expected arrival (IST)<Input type="datetime-local" value={arrival} onChange={e=>setArrival(e.target.value)}/></label>
      </>:<><p>These quantities will not be delivered:</p><LineList lines={order.lines.filter(line=>remaining(line)>0).map(line=>({key:line.id,name:line.item_name,quantity:remaining(line)+' '+line.unit}))}/>
        <label>Reason<Input.TextArea rows={4} value={reason} onChange={e=>setReason(e.target.value)}/></label></>}
    </div></ProcPanel>}
  </>;
}
const PAGES={'rounds/compare':['Compare quotations','Weigh delivered totals and item rates, then award the round.'],'orders/detail':['Purchase order'],orders:['Purchase orders','Follow each order from issue to delivery.']};
const SUPPLIER_ORDERS='Dispatch what the college ordered and follow each delivery.';
export default function ManagedOrdersWorkspace({page,id,role,inventoryId,scope}){
  const location=useLocation();
  const [title,text]=PAGES[page];
  const description=page==='orders'&&role==='supplier'?SUPPLIER_ORDERS:text;
  const parent=page==='rounds/compare'?['/rounds/'+id,'Bidding round']:page==='orders/detail'?['/orders','Purchase orders']:null;
  return <ProcurementPage title={title} description={description} scope={page==='orders'?scope:undefined}
    backTo={parent?{pathname:base+parent[0],search:location.search}:undefined} backLabel={parent?.[1]}>
    {page==='rounds/compare'?<Comparison id={id}/>:page==='orders/detail'?<OrderRecord id={id} role={role}/>:<OrderList role={role} inventoryId={inventoryId}/>}
  </ProcurementPage>;
}
