import { OrderFinanceCard } from './FinanceWorkspace';
import React, { useEffect, useRef, useState } from 'react';
import { App, Button, Card, Input, InputNumber, Select, Space, Table } from 'antd';
import Alert from '../common/WorkspaceAlert';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import WorkspaceContextHeader from '../common/WorkspaceContextHeader';
import SidePanel from '../common/SidePanel';
import StatusBadge from '../ui/StatusBadge';
import Stepper from '../ui/Stepper';
import DataTable from '../ui/DataTable';
import { usePermissions } from '../../context/PermissionContext';
import { currency, errorText } from './procurementFormat';

const base='/procurement';
const showDate=value=>value?new Date(value).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}):'—';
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
  if(error)return <Alert type="error" title={error} action={<Button onClick={refresh}>Retry</Button>}/>;
  return data?<ComparisonForm key={data.round.publication_version+':'+data.round.status} data={data} refresh={refresh}/>:<Card loading/>;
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
  useEffect(()=>{
    const c=new AbortController();setUpdating(true);setIssueError('');
    if(!selection.length){setPreview(null);setUpdating(false);return;}
    const timer=setTimeout(()=>api.post(base+'/rounds/'+data.round.id+'/comparison/preview',{selection},{signal:c.signal})
      .then(r=>{if(!c.signal.aborted)setPreview(r.data.data);})
      .catch(e=>{if(!c.signal.aborted){setIssueError(errorText(e));setPreview(null);}})
      .finally(()=>{if(!c.signal.aborted)setUpdating(false);}),150);
    return()=>{clearTimeout(timer);c.abort();};
  },[data.round.id,selection]);
  const optionFor=line=>data.offers.filter(q=>q.eligible&&q.lines.some(row=>row.round_line_id===line.id&&Number(row.quantity)>0&&row.unit_rate!=null));
  const change=(index,patch)=>setSelection(rows=>rows.map((row,i)=>i===index?{...row,...patch}:row));
  const shortfall=line=>Math.round((Number(line.quantity)-selection.filter(row=>row.round_line_id===line.id).reduce((sum,row)=>sum+Number(row.quantity||0),0))*100)/100;
  async function confirm(){
    const payload={selection,fingerprint:preview.fingerprint,rationale:rationale||null};
    const fingerprint=JSON.stringify(payload);if(submission.current?.fingerprint!==fingerprint)submission.current={fingerprint,key:crypto.randomUUID()};
    setBusy(true);
    try{await api.post(base+'/rounds/'+data.round.id+'/award',{...payload,submission_key:submission.current.key});message.success('Purchase orders issued');go('/orders');}
    catch(e){message.error(errorText(e));}finally{setBusy(false);}
  }
  async function rejectOffer(){setBusy(true);try{await api.post(base+'/quotes/'+reject.id+'/reject',{reason:rejectReason});setReject(null);message.success('Quotation rejected');refresh();}catch(e){message.error(errorText(e));}finally{setBusy(false);}}
  return <Space orientation="vertical" className="w-full">
    <div className="grid gap-3 md:grid-cols-2">
      {data.full.map(option=><Card key={option.fingerprint} title={'Full order · '+option.orders[0].supplier_name} extra={<Button disabled={!open} onClick={()=>setSelection(option.selection)}>Select</Button>}><strong>{currency(option.total)}</strong><p>{option.orders.length} orders</p></Card>)}
      {data.split&&<Card title="Item-wise split" extra={<Button disabled={!open} onClick={()=>setSelection(data.split.selection)}>Select</Button>}><strong>{currency(data.split.total)}</strong><p>{data.split.orders.length} orders</p></Card>}
    </div>
    {data.recommended&&<Card title="Recommended delivered option"><strong>{currency(data.recommended.total)}</strong><p>{data.recommended.orders.length} orders · one quoted freight charge per destination order</p></Card>}
    <Card title="Supplier quotations"><Table rowKey="id" dataSource={data.offers} pagination={false} scroll={{x:650}} columns={[
      {title:'Supplier',dataIndex:'supplier_name'},{title:'Revision',dataIndex:'revision'},{title:'Coverage',render:(_,q)=>q.lines.filter(l=>Number(l.quantity)>0).length+' / '+data.lines.length},
      {title:'Freight',render:(_,q)=>currency(q.freight)+' · '+q.freight_basis},{title:'Delivery',render:(_,q)=>q.delivery_days+' days'},
      {title:'Status',render:(_,q)=>q.rejection?'Rejected':q.eligible?'Eligible':'Unavailable'},{title:'Action',render:(_,q)=>open&&q.eligible&&<Button danger type="text" onClick={()=>{setReject(q);setRejectReason('');}}>Reject</Button>},
    ]}/></Card>
    <Card title="Item-wise comparison"><Table rowKey="id" dataSource={data.lines} pagination={false} scroll={{x:700}} columns={[
      {title:'Item',dataIndex:'item_name'},{title:'Required',render:(_,l)=>l.quantity+' '+l.unit},
      ...data.offers.map(q=>({title:q.supplier_name,key:q.id,render:(_,l)=>{const offer=q.lines.find(row=>row.round_line_id===l.id);return q.eligible&&offer?.unit_rate!=null?<>{currency(offer.unit_rate)}<small className="block">{offer.quantity} {l.unit}</small></>:'—';}}))
    ]}/></Card>
    <Card title="Award quantities">{data.lines.map(line=><div key={line.id} className="border-b border-slate-200 py-3">
      <div className="flex flex-wrap justify-between"><strong>{line.item_name} · {line.quantity} {line.unit}</strong><span>{shortfall(line)===0?'Allocated':shortfall(line)+' '+line.unit+' remaining'}</span></div>
      {selection.map((row,index)=>row.round_line_id===line.id&&<Space key={index} wrap className="mt-2">
        <Select aria-label={'Supplier for '+line.item_name} disabled={!open} value={row.quote_id} style={{minWidth:180}} onChange={quote_id=>change(index,{quote_id})} options={optionFor(line).map(q=>({value:q.id,label:q.supplier_name}))}/>
        <InputNumber aria-label={'Quantity for '+line.item_name} disabled={!open} min={0.01} precision={2} value={row.quantity} onChange={quantity=>change(index,{quantity})}/>
        <Button disabled={!open} onClick={()=>setSelection(old=>old.filter((_,i)=>i!==index))}>Remove</Button>
      </Space>)}
      {open&&optionFor(line).some(q=>!selection.some(r=>r.round_line_id===line.id&&r.quote_id===q.id))&&<Button type="link" onClick={()=>{const q=optionFor(line).find(q=>!selection.some(r=>r.round_line_id===line.id&&r.quote_id===q.id));setSelection(old=>[...old,{round_line_id:line.id,quote_id:q.id,quantity:Math.max(0,shortfall(line))}]);}}>Split this item</Button>}
    </div>)}</Card>
    <Card title="Selection total"><p>{updating?'Updating…':preview?currency(preview.total):'—'}</p>
      {!updating&&preview&&data.recommended&&preview.total>data.recommended.total&&<p>{currency(preview.total-data.recommended.total)} above the recommendation</p>}
      {issueError&&<Alert type="warning" title={issueError}/>}
      <Button type="primary" disabled={!open||!closed||updating||!preview||!!issueError} onClick={()=>{setReview(true);setRationale('');}}>Review award</Button>{open&&!closed&&<span className="ml-3">Award after the quotation deadline.</span>}</Card>
    {review&&preview&&<SidePanel open title="Review award" onClose={()=>setReview(false)} confirmLoading={busy}
      onOk={confirm} okText={'Issue '+preview.orders.length+' orders · '+currency(preview.total)}
      okButtonProps={{disabled:preview.total>Number(data.recommended?.total??preview.total)&&!rationale.trim()}}>
      {preview.orders.map(order=><Card key={order.inventory_id+':'+order.supplier_id} size="small" title={order.supplier_name+' · '+order.inventory_name} className="mb-3">
        {order.lines.map((line,i)=><p key={i}>{line.item_name} · {line.quantity} {line.unit} · {currency(line.amount)}</p>)}
        <p>Freight {currency(order.freight)} · Total <strong>{currency(order.total)}</strong></p></Card>)}
      <Input.TextArea placeholder="Award reason" value={rationale} onChange={e=>setRationale(e.target.value)}/>
    </SidePanel>}
    {reject&&<SidePanel open title={'Reject '+reject.supplier_name} onClose={()=>setReject(null)} confirmLoading={busy} onOk={rejectOffer} okText="Reject quotation" okButtonProps={{disabled:!rejectReason.trim()}}>
      <Input.TextArea placeholder="Reason" value={rejectReason} onChange={e=>setRejectReason(e.target.value)}/>
    </SidePanel>}
  </Space>;
}
function OrderList({role,inventoryId}){
  const {data,error,refresh}=useData(role==='supplier'?'/supplier/orders':role==='mess'?'/inventories/'+inventoryId+'/orders':'/orders');
  const go=useGo();const [search,setSearch]=useState(''),[status,setStatus]=useState('all'),[inventory,setInventory]=useState(null);
  const rows=(data||[]).filter(r=>(!inventory||r.inventory_id===inventory)&&(status==='all'||r.status===status)&&[r.code,r.inventory_name,r.supplier_name].join(' ').toLowerCase().includes(search.toLowerCase()));
  if(error)return <Alert type="error" title={error} action={<Button onClick={refresh}>Retry</Button>}/>;
  return <Card loading={!data}>
    <Space wrap className="mb-3"><Input.Search placeholder="Search orders" onChange={e=>setSearch(e.target.value)}/>
      <Select value={status} onChange={setStatus} options={[{value:'all',label:'All statuses'},...Object.entries(stages).map(([value,[label]])=>({value,label}))]}/>
      {role==='admin'&&<Select allowClear placeholder="Inventory" value={inventory} onChange={setInventory} options={[...new Map((data||[]).map(row=>[row.inventory_id,{value:row.inventory_id,label:row.inventory_name}])).values()]}/>}
    </Space>
    <div className="overflow-x-auto"><DataTable label="Purchase orders" rows={rows} columns={[
      {key:'code',label:'Order',render:row=><Button type="link" onClick={()=>go('/orders/'+row.id)}>{row.code}</Button>},
      {key:'party',label:role==='supplier'?'Destination':'Supplier',render:row=>role==='supplier'?row.inventory_name:row.supplier_name},
      {key:'inventory',label:'Inventory',render:row=>row.inventory_name},{key:'items',label:'Items',render:row=>row.lines.length},
      {key:'expected',label:'Expected delivery',render:row=>showDate(row.expected_at)},
      {key:'status',label:'Status',render:row=><Badge status={row.status}/>},{key:'value',label:'Order value',numeric:true,render:row=>currency(row.total)},
      {key:'action',label:'Next step',render:row=><Button type={role==='supplier'&&['to_dispatch','part_dispatched'].includes(row.status)?'primary':'default'} onClick={()=>go('/orders/'+row.id)}>{role==='supplier'&&['to_dispatch','part_dispatched'].includes(row.status)?'Dispatch':'View order'}</Button>},
    ]}/></div><p className="mt-3 text-right">Order value {currency(rows.reduce((sum,row)=>sum+Number(row.total),0))}</p>
  </Card>;
}
function OrderRecord({id,role}){
  const {data,error,refresh}=useData('/orders/'+id);
  if(error)return <Alert type="error" title={error} action={<Button onClick={refresh}>Retry</Button>}/>;
  return data?<OrderDetails key={data.dispatches.length+':'+(data.receipts?.length||0)+':'+data.cancelled_at} order={data} role={role} refresh={refresh}/>:<Card loading/>;
}
function OrderDetails({order,role,refresh}){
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
    if(panel==='receive'){setPanel('review');return;}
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
  return <Space orientation="vertical" className="w-full">
    <Card title={order.code} extra={<Badge status={order.status}/>}><strong>{order.supplier_name} · {order.inventory_name}</strong>
      <p>Expected {showDate(order.expected_at)} IST · {currency(order.total)}</p>
      <Stepper current={order.status==='received'?3:order.status==='dispatched'||order.status==='part_received'?2:1} steps={['Ordered','Dispatched','Received','Paid'].map(label=>({key:label,label}))}/>
      <Space wrap className="mt-3">{allowed&&open&&<Button type="primary" onClick={start}>Dispatch</Button>}
        {receiveAllowed&&order.lines.some(line=>inTransit(line)>0)&&<Button type="primary" onClick={startReceive}>Receive goods</Button>}
        {role==='admin'&&open&&<Button danger onClick={()=>setPanel('cancel')}>Cancel outstanding</Button>}
        {(role==='admin'||can(role==='supplier'?'supplier-orders':'procurement-orders','export'))&&<Button onClick={download}>Download PDF</Button>}</Space>
    </Card>
    <Card title="Items"><Table rowKey="id" dataSource={order.lines} pagination={false} scroll={{x:700}} columns={[
      {title:'Item',dataIndex:'item_name'},{title:'Ordered',render:(_,l)=>l.quantity+' '+l.unit},{title:'Dispatched',dataIndex:'dispatched_quantity'},
      {title:'Accepted',dataIndex:'accepted_quantity'},{title:'Cancelled',dataIndex:'cancelled_quantity'},{title:'Awaiting dispatch',render:(_,l)=>remaining(l)},
      {title:'Rate',render:(_,l)=>currency(l.unit_rate)}]}/><p>Goods {currency(order.goods_total)} · Freight {currency(order.freight)} ({order.freight_basis})</p></Card>
    <Card title="Deliveries">{order.dispatches.length?order.dispatches.map(row=><p key={row.id}>{row.reference} · {row.vehicle||'—'} · Expected {showDate(row.expected_at)} IST</p>):'No dispatches recorded'}</Card>
    {order.receipts?.length>0&&<Card title="Receipts">{order.receipts.map(receipt=><div key={receipt.id} className="border-b py-3">
      <strong>{receipt.code}</strong><p>{showDate(receipt.received_at)} · {receipt.rating?receipt.rating+'/5':'Unrated'}</p>
      {receipt.lines.map(entry=>{
        const line=order.lines.find(row=>row.id===entry.order_line_id);
        const adjusted=(entry.adjustments||[]).reduce((sum,row)=>sum+Number(row.quantity),0);
        const maximum=Math.min(Number(entry.accepted_quantity)-adjusted,Number(entry.remaining_stock||0));
        const begin=kind=>{setAdjustment({receipt,line:entry,kind,maximum});setAdjustQuantity(null);setReason('');};
        return <div key={entry.id} className="py-2">
          <p>{line?.item_name} | {entry.accepted_quantity} {line?.unit} accepted | {entry.refused_quantity} refused {entry.refusal_reason}</p>{Number(entry.shortage_quantity)>0&&<p>{entry.shortage_quantity} {line?.unit} confirmed shortage | {entry.shortage_reason}</p>}
          {adjusted>0&&<p>{adjusted} {line?.unit} adjusted</p>}
          {role==='admin'&&maximum>0&&<Space wrap><Button size="small" onClick={()=>begin('return')}>Return goods</Button><Button size="small" onClick={()=>begin('correction')}>Correct receipt</Button></Space>}
          {(entry.adjustments||[]).map(row=><p key={row.id}>{row.kind==='return'?'Return':'Correction'} | {row.quantity} | {row.reason}</p>)}
        </div>;
      })}
      {receipt.remarks&&<p>{receipt.remarks}</p>}
      {role!=='supplier'&&(role==='admin'||can('procurement-receipts','export'))&&<Button onClick={()=>downloadFile(receipt,{id:'pdf',filename:receipt.code+'.pdf'})}>Print receipt</Button>}
      {role!=='supplier'&&(receipt.attachments||[]).map(file=><Button key={file.id} type="link" onClick={()=>downloadFile(receipt,file)}>{file.filename}</Button>)}
      {receiveAllowed&&<label className="block mt-2">Delivery note or photo<input className="block mt-1" type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={event=>{const file=event.target.files?.[0];event.target.value='';uploadFile(receipt,file);}}/></label>}
      </div>)}</Card>}
    {order.cancellation_reason&&<Card title="Cancellation"><p>{order.cancellation_reason}</p></Card>}
    <OrderFinanceCard order={order} role={role}/>
    {adjustment&&<SidePanel open title={adjustment.kind==='return'?'Return goods':'Correct receipt'} onClose={()=>setAdjustment(null)}
      onOk={save} confirmLoading={busy} okText="Confirm adjustment" okButtonProps={{disabled:!adjustQuantity||adjustQuantity>adjustment.maximum||!reason.trim()}}>
      <p>{adjustment.receipt.code} | {adjustment.line.accepted_quantity} accepted</p>
      <label className="block">Quantity to remove<InputNumber className="block w-full" min={0.01} max={adjustment.maximum} precision={2} value={adjustQuantity} onChange={setAdjustQuantity}/></label>
      <label className="block mt-3">Reason<Input.TextArea value={reason} maxLength={2000} onChange={e=>setReason(e.target.value)}/></label>
    </SidePanel>}
    {receiving&&<SidePanel open title={panel==='review'?'Review receipt':'Receive goods'} onClose={()=>setPanel('')}
      confirmLoading={busy} onOk={save} okText={panel==='review'?'Confirm receipt':'Review receipt'} okButtonProps={{disabled:!validReceipt}}>
      {panel==='receive'&&<Button onClick={()=>{setShortage({});setShortageReasons({});setCounts(Object.fromEntries(order.lines.map(line=>[line.id,inTransit(line)])));}}>Fill from dispatch</Button>}
      {order.lines.filter(line=>inTransit(line)>0).map(line=><Card key={line.id} size="small" className="mt-3" title={line.item_name}>
        <p>{inTransit(line)} {line.unit} in transit · {line.accepted_quantity} received</p>
        {panel==='receive'&&<><label className="block">Delivered now<InputNumber className="block w-full" min={0} max={inTransit(line)} precision={2} value={counts[line.id]} onChange={value=>setCounts(old=>({...old,[line.id]:value}))}/></label>
        <label className="block mt-2">Refused<InputNumber className="block w-full" min={0} max={counts[line.id]||0} precision={2} value={refused[line.id]} onChange={value=>setRefused(old=>({...old,[line.id]:value}))}/></label>
        {refused[line.id]>0&&<Select className="w-full mt-2" placeholder="Refusal reason" value={refusalReasons[line.id]} options={['Damaged','Wrong item','Poor quality','Other'].map(value=>({value,label:value}))} onChange={value=>setRefusalReasons(old=>({...old,[line.id]:value}))}/>}<label className="block mt-2">Confirmed shortage<InputNumber className="block w-full" min={0} max={Math.max(0,inTransit(line)-(counts[line.id]||0))} precision={2} value={shortage[line.id]} onChange={value=>setShortage(old=>({...old,[line.id]:value}))}/></label>
        {shortage[line.id]>0&&<Input className="mt-2" placeholder="Shortage reason" value={shortageReasons[line.id]||''} maxLength={255} onChange={e=>setShortageReasons(old=>({...old,[line.id]:e.target.value}))}/>}
        </>}
        <p className="mt-2"><strong>{Math.max(0,(counts[line.id]||0)-(refused[line.id]||0))} {line.unit} accepted</strong>{line.current_stock!=null&&<> | Stock {line.current_stock} to {Number((line.current_stock+Math.max(0,(counts[line.id]||0)-(refused[line.id]||0))).toFixed(2))} {line.unit}</>}{panel==='review'&&' | '+(refused[line.id]||0)+' refused | '+(shortage[line.id]||0)+' missing'}</p>
      </Card>)}
      {panel==='receive'?<><label className="block mt-3">Delivery notes<Input.TextArea value={reason} maxLength={2000} onChange={e=>setReason(e.target.value)}/></label>
      <label className="block mt-3">Delivery rating (optional)<Select className="w-full" allowClear value={rating} onChange={value=>setRating(value??null)} options={[1,2,3,4,5].map(value=>({value,label:value+' / 5'}))}/></label></>:<><p className="mt-3">Accepted quantities will be added to {order.inventory_name} stock.</p><Button onClick={()=>setPanel('receive')}>Edit receipt</Button></>}
    </SidePanel>}
    {panel&&!receiving&&<SidePanel open title={panel==='dispatch'?'Dispatch goods':'Cancel outstanding'} onClose={()=>setPanel('')} confirmLoading={busy}
      onOk={save} okText={panel==='dispatch'?'Confirm dispatch':'Cancel outstanding'} okButtonProps={{disabled:panel==='cancel'?!reason.trim():!reference.trim()||!arrival||!Object.values(counts).some(q=>q>0)}}>
      {panel==='dispatch'?<>
        {order.lines.map(line=><label key={line.id} className="block mb-3">{line.item_name} · {remaining(line)} {line.unit} remaining
          <InputNumber className="block" min={0} max={remaining(line)} precision={2} value={counts[line.id]} onChange={quantity=>setCounts(old=>({...old,[line.id]:quantity}))}/></label>)}
        <label>Shipment reference<Input value={reference} onChange={e=>setReference(e.target.value)}/></label>
        <label>Vehicle<Input value={vehicle} onChange={e=>setVehicle(e.target.value)}/></label>
        <label>Expected arrival (IST)<Input type="datetime-local" value={arrival} onChange={e=>setArrival(e.target.value)}/></label>
      </>:<>{order.lines.filter(line=>remaining(line)>0).map(line=><p key={line.id}>{line.item_name} · {remaining(line)} {line.unit} to cancel</p>)}<Input.TextArea placeholder="Reason" value={reason} onChange={e=>setReason(e.target.value)}/></>}
    </SidePanel>}
  </Space>;
}
export default function ManagedOrdersWorkspace({page,id,role,inventoryId}){
  const location=useLocation();
  const backTo=page==='rounds/compare'?'/procurement/rounds/'+id:page==='orders/detail'?'/procurement/orders':null;
  return <section className="p-4 md:p-6"><WorkspaceContextHeader title={page==='rounds/compare'?'Compare quotations':page==='orders/detail'?'Purchase order':'Purchase orders'}
    backTo={backTo?{pathname:backTo,search:location.search}:undefined} backLabel={page==='rounds/compare'?'Bidding round':'Purchase orders'}/>
    {page==='rounds/compare'?<Comparison id={id}/>:page==='orders/detail'?<OrderRecord id={id} role={role}/>:<OrderList role={role} inventoryId={inventoryId}/>}
  </section>;
}
