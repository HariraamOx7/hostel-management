import { OrderFinanceCard } from './FinanceWorkspace';
import React, { useEffect, useRef, useState } from 'react';
import { App, Button, Input, InputNumber, Select } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import ProcPanel from './ProcPanel';
import StatusBadge from '../ui/StatusBadge';
import RecordHero, { Lanes } from './RecordHero';
import FactList from '../ui/FactList';
import Panel from '../ui/Panel';
import QuoteComparisonGrid, { leftToAllocate } from './QuoteComparisonGrid';
import ActionFooter from './ActionFooter';
import ProcurementPage, { LineList, LoadingPanel, LoadProblem, PagedTable } from './ProcurementPage';
import { usePermissions } from '../../context/PermissionContext';
import { currency, errorText, istDateTime } from './procurementFormat';
import TableFilters from '../common/table/TableFilters';
import useTableView from '../common/table/useTableView';
import ExpandDetail from '../common/table/ExpandDetail';
import EditButton from '../common/EditButton';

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
  const location=useLocation();const [tab,setTab]=useState(null);
  const late=row=>nextStep(row,role)&&row.expected_at&&+new Date(row.expected_at)<Date.now();
  const view=useTableView(data||[],[
    {key:'code',label:'Order',type:'text'},
    ...(role==='supplier'?[]:[{key:'supplier',label:'Supplier',type:'choice',get:row=>row.supplier_name}]),
    ...(role==='mess'?[]:[{key:'inventory',label:'Inventory',type:'choice',get:row=>row.inventory_name}]),
    {key:'status',label:'Status',type:'choice',get:row=>stages[row.status]?.[0]||row.status},
    {key:'late',label:'Past due',type:'choice',get:row=>late(row)?'Past due':'On time'},
    {key:'expected',label:'Expected date',type:'date',get:row=>row.expected_at},
    {key:'value',label:'Order value',type:'number',get:row=>row.total},
  ],{searchText:row=>[row.code,row.inventory_name,row.supplier_name].join(' ')});
  if(error)return <LoadProblem error={error} onRetry={refresh}/>;
  if(!data)return <LoadingPanel label="Orders"/>;
  const mine=role==='supplier'?'Dispatch goods':'Receive goods';
  const theirs=role==='supplier'?'Waiting for receipt':'Waiting for supplier';
  const groups=[
    {key:'mine',label:role==='supplier'?'To dispatch':'To receive',has:row=>nextStep(row,role)===mine,urgent:true},
    {key:'theirs',label:role==='supplier'?'Waiting for receipt':'With supplier',has:row=>nextStep(row,role)===theirs},
    {key:'done',label:'Finished',has:row=>!nextStep(row,role)},
    {key:'all',label:'All',has:()=>true},
  ];
  // Open on the reader's own turn, when there is one.
  const group=groups.find(entry=>entry.key===tab)||(data.some(groups[0].has)?groups[0]:groups[3]);
  const matching=view.rows;
  // Late orders come first until the reader picks their own sorting.
  const rows=view.sort.field?matching.filter(group.has):matching.filter(group.has).sort((a,b)=>Boolean(late(b))-Boolean(late(a)));
  const filtered=view.filtering;
  return <>
  <Lanes label="Order group" value={group.key} onChange={setTab} tabs={groups.map(entry=>{const inLane=matching.filter(entry.has);
    return {key:entry.key,label:entry.label,urgent:entry.urgent,count:inLane.length,caption:inLane.length?currency(inLane.reduce((sum,row)=>sum+Number(row.total),0)):''};})}/>
  <Panel title={group.key==='all'?'All orders':group.label} count={rows.length} extra={<Button onClick={refresh}>Refresh</Button>}>
    <TableFilters view={view} searchLabel="Search orders" searchPlaceholder="Order, supplier or inventory"/>
    <PagedTable key={group.key} label="Purchase orders" rows={rows} detail={row=><ExpandDetail title={'Items ordered'}><LineList lines={row.lines.map((line,i)=>({key:line.id??i,name:line.item_name,quantity:line.quantity+' '+line.unit}))}/></ExpandDetail>} rowHref={row=>({pathname:base+'/orders/'+row.id,search:location.search})}
      empty={filtered?'No matching orders':!data.length?'No purchase orders yet':'No orders in this group'} emptyReason={filtered?'Clear the filters to see the rest.':!data.length?role==='supplier'?'Orders appear here when a quotation is awarded.':'Orders appear here when a bidding round is awarded.':'Choose another group to see the rest.'} columns={[
      {key:'code',label:'Order'},
      {key:'party',label:role==='supplier'?'Deliver to':'Supplier',render:row=>role==='supplier'?row.inventory_name:<>{row.supplier_name}<br/><small className="proc-wrap">For {row.inventory_name}</small></>},
      {key:'items',label:'Delivered',render:row=>{const [ordered,accepted]=row.lines.reduce((sum,line)=>[sum[0]+Number(line.quantity||0),sum[1]+Number(line.accepted_quantity||0)],[0,0]);
        return <div className="proc-meter"><span>{row.lines.length} {row.lines.length===1?'item':'items'}</span><span className="proc-meter-track" aria-hidden="true"><i style={{width:Math.min(100,accepted/(ordered||1)*100)+'%'}}/></span></div>;}},
      {key:'expected',label:'Expected',render:row=><>{showDate(row.expected_at)}{late(row)&&<><br/><small className="proc-late">Past due</small></>}</>},
      {key:'status',label:'Status',render:row=><Badge status={row.status}/>},{key:'value',label:'Order value',numeric:true,render:row=>currency(row.total)},
      {key:'next',label:'Next step',render:row=>{const step=nextStep(row,role);return !step?<span className="proc-muted">No action</span>:step===mine?<strong>{step}</strong>:step;}},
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
  const [problems,setProblems]=useState({});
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
  const startReceive=()=>{setCounts({});setRefused({});setRefusalReasons({});setShortage({});setShortageReasons({});setReason('');setRating(null);setProblems({});setPanel('receive');};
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
  const [stateLabel,stateTone]=stages[order.status]||[order.status,'neutral'];
  const transit=order.lines.filter(line=>inTransit(line)>0).length;
  const headline=order.status==='cancelled'?'This order was cancelled.'
    :role==='supplier'?open?'Next: dispatch what is still to send.':transit?'Waiting for the college to receive the goods.':'Everything on this order is delivered.'
    :canReceive?`${transit} ${transit===1?'item is':'items are'} in transit and can be received.`:open?'Waiting for the supplier to dispatch.':transit?'Goods are on the way.':'Everything on this order is received.';
  // Shipments and receipts read as one story, oldest first.
  const deliveries=[
    ...order.dispatches.map(row=>({key:'d'+row.id+row.reference,at:row.createdAt||row.expected_at,shipment:row})),
    ...(order.receipts||[]).map(receipt=>({key:'r'+receipt.id,at:receipt.received_at,receipt})),
  ].sort((a,b)=>+new Date(a.at)-+new Date(b.at));
  return <>
    <RecordHero label="Order status" tone={stateTone} status={stateLabel}
      figure={currency(order.total)} figureNote="order total"
      title={headline} meta={order.status==='cancelled'?order.cancellation_reason:`${order.code}, ${order.supplier_name} to ${order.inventory_name}, expected ${showDate(order.expected_at)} IST`}
      actions={<>{allowed&&open&&<Button type="primary" onClick={start}>Dispatch</Button>}{canReceive&&<Button type="primary" onClick={startReceive}>Receive goods</Button>}
        {(role==='admin'||can(role==='supplier'?'supplier-orders':'procurement-orders','export'))&&<Button onClick={download}>Download PDF</Button>}</>}
      journey={[
        {label:'Order',state:'done',value:order.code},
        {label:'Dispatch',state:order.dispatches.length?open?'current':'done':order.status==='cancelled'?'todo':'current',value:order.dispatches.length?`${order.dispatches.length} ${order.dispatches.length===1?'shipment':'shipments'}`:undefined},
        {label:'Receipt',state:order.status==='received'?'done':order.receipts?.length||transit?'current':'todo',value:order.receipts?.length?`${order.receipts.length} ${order.receipts.length===1?'receipt':'receipts'}`:undefined},
        {label:'Invoice',state:order.status==='received'?'current':'todo',value:finance?'Open invoices':undefined,to:finance?finance('/invoices'):undefined},
        {label:'Payment',state:'todo',value:finance?'Open payments':undefined,to:finance?finance('/payments'):undefined},
      ]}/>
    <div className={role==='supplier'?'proc-record-columns':'proc-stack'}><div className="proc-stack">
    <Panel title="Items" count={order.lines.length}><ul className="proc-tracks">{order.lines.map(line=>{
      const total=Number(line.quantity)||1,share=value=>Math.min(100,Number(value||0)/total*100)+'%';
      return <li key={line.id}>
        <div className="proc-track-head"><strong>{line.item_name}</strong><span>{Number(line.accepted_quantity)} of {Number(line.quantity)} {line.unit} accepted</span></div>
        <span className="proc-progress-track" aria-hidden="true"><i style={{width:share(line.dispatched_quantity)}}/><b style={{width:share(line.accepted_quantity)}}/></span>
        <p>{Number(line.dispatched_quantity)} {line.unit} dispatched, {remaining(line)} still to send{Number(line.cancelled_quantity)>0?`, ${Number(line.cancelled_quantity)} cancelled`:''}<span>{currency(line.unit_rate)} a {line.unit}</span></p>
      </li>;
    })}</ul>
      <p className="proc-muted proc-table-note">Goods {currency(order.goods_total)}, plus freight {currency(order.freight)} {order.freight_basis==='per_delivery'?'for each delivery':'for the order'}.</p></Panel>
    <Panel title="Deliveries" count={deliveries.length}>{!deliveries.length?<p className="proc-muted">Nothing dispatched yet. Each shipment and receipt appears here.</p>
      :<ol className="proc-timeline">{deliveries.map(({key,shipment,receipt})=>shipment?<li key={key}>
        <div className="proc-event"><h3>Shipment {shipment.reference}</h3><span>Sent by supplier</span></div>
        <p className="proc-muted">Expected {showDate(shipment.expected_at)} IST. {shipment.vehicle?'Vehicle '+shipment.vehicle+'.':'No vehicle given.'}</p></li>
      :<li key={key} className="is-received">
        <div className="proc-event"><h3>{receipt.code}</h3><span>{showDate(receipt.received_at)} IST</span>
          {receipt.rating?<span className="proc-rating" role="img" aria-label={`Delivery rated ${receipt.rating} of 5`}>{'★'.repeat(receipt.rating)}<i>{'★'.repeat(5-receipt.rating)}</i></span>:<span>Not rated</span>}</div>
        {receipt.remarks&&<p className="proc-remark">{receipt.remarks}</p>}
        <ul className="proc-outcomes">{receipt.lines.map(entry=>{
          const line=order.lines.find(row=>row.id===entry.order_line_id);
          const adjustments=entry.adjustments||[];
          const adjusted=adjustments.reduce((sum,row)=>sum+Number(row.quantity),0);
          const maximum=Math.min(Number(entry.accepted_quantity)-adjusted,Number(entry.remaining_stock||0));
          const begin=kind=>{setAdjustment({receipt,line:entry,kind,maximum});setAdjustQuantity(null);setReason('');};
          const outcomes=[
            {key:'accepted',tone:'accepted',label:'Accepted',quantity:Number(entry.accepted_quantity)},
            {key:'refused',tone:'refused',label:'Refused',quantity:Number(entry.refused_quantity),reason:entry.refusal_reason},
            {key:'short',tone:'short',label:'Short',quantity:Number(entry.shortage_quantity),reason:entry.shortage_reason},
            ...adjustments.map(row=>({key:'a'+row.id,tone:'returned',label:row.kind==='return'?'Returned':'Corrected',quantity:Number(row.quantity),reason:row.reason})),
          ].filter(outcome=>outcome.key==='accepted'||outcome.quantity>0);
          return <li key={entry.id}>
            <div className="proc-outcome-head"><strong>{line?.item_name}</strong>
              {role==='admin'&&maximum>0&&<span className="proc-actions"><Button size="small" onClick={()=>begin('return')}>Return goods</Button><Button size="small" onClick={()=>begin('correction')}>Correct receipt</Button></span>}</div>
            <dl>{outcomes.map(outcome=><div key={outcome.key} className={'is-'+outcome.tone}><dt>{outcome.label}</dt><dd>{outcome.quantity} <small>{line?.unit}</small></dd>{outcome.reason&&<dd className="proc-outcome-reason">{outcome.reason}</dd>}</div>)}</dl>
          </li>;
        })}</ul>
        {role!=='supplier'&&<div className="proc-attachments">
          {(role==='admin'||can('procurement-receipts','export'))&&<Button onClick={()=>downloadFile(receipt,{id:'pdf',filename:receipt.code+'.pdf'})}>Print receipt</Button>}
          {(receipt.attachments||[]).map(file=><Button key={file.id} type="link" onClick={()=>downloadFile(receipt,file)}>{file.filename}</Button>)}
          {receiveAllowed&&<label className="proc-upload"><span>Add delivery note or photo</span><input type="file" accept=".pdf,.png,.jpg,.jpeg" aria-label="Add a delivery note or photo" onChange={event=>{const file=event.target.files?.[0];event.target.value='';uploadFile(receipt,file);}}/></label>}
          {receiveAllowed&&<small className="proc-muted">PDF, PNG or JPG, up to 5 MB</small>}
        </div>}
      </li>)}</ol>}</Panel>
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
        {panel==='receive'&&(()=>{const wrong=problems[line.id]||refused[line.id]>0||shortage[line.id]>0;return <><div className="proc-fields">
          <label>Delivered now<InputNumber min={0} max={inTransit(line)} precision={2} value={counts[line.id]} onChange={value=>setCounts(old=>({...old,[line.id]:value}))}/></label>
          {wrong&&<><label>Refused<InputNumber min={0} max={counts[line.id]||0} precision={2} value={refused[line.id]} onChange={value=>setRefused(old=>({...old,[line.id]:value}))}/></label>
          <label>Confirmed shortage<InputNumber min={0} max={Math.max(0,inTransit(line)-(counts[line.id]||0))} precision={2} value={shortage[line.id]} onChange={value=>setShortage(old=>({...old,[line.id]:value}))}/></label></>}</div>
          {!wrong&&<div><Button type="link" style={{paddingInline:0}} aria-label={'Something wrong with '+line.item_name+'?'} onClick={()=>setProblems(old=>({...old,[line.id]:true}))}>Something wrong?</Button></div>}
          {refused[line.id]>0&&<label>Refusal reason<Select aria-label={'Refusal reason for '+line.item_name} placeholder="Choose a reason" value={refusalReasons[line.id]} options={['Damaged','Wrong item','Poor quality','Other'].map(value=>({value,label:value}))} onChange={value=>setRefusalReasons(old=>({...old,[line.id]:value}))}/></label>}
          {shortage[line.id]>0&&<label>Shortage reason<Input value={shortageReasons[line.id]||''} maxLength={255} onChange={e=>setShortageReasons(old=>({...old,[line.id]:e.target.value}))}/></label>}
        </>;})()}
        {panel==='review'&&<FactList items={[{label:'Accepted',value:accepted+' '+line.unit},{label:'Refused',value:(refused[line.id]||0)+' '+line.unit},{label:'Short',value:(shortage[line.id]||0)+' '+line.unit}]}/>}
        <p>{panel==='receive'&&<><strong>{accepted} {line.unit} accepted.</strong> </>}{line.current_stock!=null&&<>Stock goes from {line.current_stock} to {Number((line.current_stock+accepted).toFixed(2))} {line.unit}.</>}</p>
      </section>;})}
      {panel==='receive'?<><label>Delivery notes<Input.TextArea rows={3} value={reason} maxLength={2000} onChange={e=>setReason(e.target.value)}/><small>Optional</small></label>
      <label>Delivery rating<Select aria-label="Delivery rating" allowClear placeholder="Not rated" value={rating} onChange={value=>setRating(value??null)} options={[1,2,3,4,5].map(value=>({value,label:value+' of 5'}))}/><small>Optional</small></label></>:<div><EditButton onClick={()=>setPanel('receive')}>Edit receipt</EditButton></div>}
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
