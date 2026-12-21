import React, { useEffect, useRef, useState } from 'react';
import { App, Button, Card, Collapse, Empty, Input, InputNumber, Modal, Radio, Select, Space, Steps, Table, Tabs } from 'antd';
import Alert from '../common/WorkspaceAlert';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { usePermissions } from '../../context/PermissionContext';
import StatusBadge from '../ui/StatusBadge';
import WorkspaceContextHeader from '../common/WorkspaceContextHeader';
import ActionFooter from './ActionFooter';
import { currency, errorText } from './procurementFormat';
import { statusOf } from './procurementStatus';

const base = '/procurement';
const deadline = value => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const utcTime = value => new Date(value + ':00+05:30').toISOString();
const isOpen = round => round.status === 'published' && +new Date(round.closes_at) > Date.now();
const roundStatus = round => round.status === 'published' ? isOpen(round) ? 'open' : 'closed' : round.status;
function Badge({ round }) {
  const state = statusOf('round', roundStatus(round));
  return <StatusBadge dot tone={state.tone}>{state.label}</StatusBadge>;
}
function useFetch(path) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setData(null); setError('');
    api.get(base + path, { signal: controller.signal }).then(res => { if (!controller.signal.aborted) setData(res.data.data); })
      .catch(err => { if (!controller.signal.aborted) setError(errorText(err)); });
    return () => controller.abort();
  }, [path, version]);
  return { data, error, refresh: () => setVersion(n => n + 1) };
}
function usePage() {
  const navigate = useNavigate(), location = useLocation();
  return path => navigate({ pathname: base + path, search: location.search });
}
function AllocationLines({ lines }) {
  return <Table size="small" rowKey={row => row.id || row.key} pagination={false} dataSource={lines} scroll={{ x: 550 }}
    expandable={{ expandedRowRender: row => <ul className="m-0 list-none p-0">{row.allocations.map((a, i) => <li key={a.id || i}
      className="flex justify-between gap-2 py-1"><span>{a.inventory_name} {a.request_code && ' · ' + a.request_code + ' v' + a.revision}</span><strong>{Number(a.quantity)} {row.unit}</strong></li>)}</ul> }}
    columns={[{ title: 'Item', dataIndex: 'item_name' }, { title: 'Specification', dataIndex: 'specification' },
      { title: 'Required', render: (_, row) => Number(row.quantity) + ' ' + row.unit }, { title: 'Destinations', render: (_, row) => new Set(row.allocations.map(a => a.inventory_name)).size }]}/>;
}
function RoundsList({ supplier, quotesOnly }) {
  const { data, error, refresh } = useFetch(supplier ? '/supplier/opportunities' : '/rounds');
  const [tab, setTab] = useState('open');
  const go = usePage();
  const eligible = useFetch(supplier ? null : '/rounds/eligible-requests');
  const rounds = (data || []).filter(row => !quotesOnly || Number(row.quote_count) || Number(row.draft_count));
  const listed = supplier ? rounds.filter(row => tab === 'open' ? isOpen(row) : !isOpen(row)) : rounds;
  return <Space orientation="vertical" className="w-full">
    {error && <Alert type="error" title={error}/>}
    {!supplier && <Card title="Approved requirements waiting" extra={<Button type="primary" onClick={() => go('/rounds/new')} disabled={!eligible.data?.length}>Create round</Button>}>
      <strong>{eligible.data?.length || 0} requirements</strong>
    </Card>}
    {supplier && <Tabs activeKey={tab} onChange={setTab} items={[{ key: 'open', label: 'Open' }, { key: 'closed', label: 'Closed' }]}/>}
    {supplier ? (listed.length ? listed.map(row => <Card key={row.id} title={row.code} extra={<Badge round={row}/>}>
      <p>{row.item_count} items · {row.inventory_count} destinations</p><p>Closes {deadline(row.closes_at)} IST</p>
      <Button type="primary" onClick={() => go('/opportunities/' + row.id)}>{!isOpen(row) ? 'View quote' : Number(row.draft_count) ? 'Continue draft' : Number(row.quote_count) ? 'View quote' : 'Enter rates'}</Button>
    </Card>) : <Empty description={data ? 'No requirements in this view' : 'Loading requirements'}/>) :
      <Table rowKey="id" loading={!data && !error} dataSource={listed} scroll={{ x: 900 }} columns={[
        { title: 'Round', dataIndex: 'code', render: (code, row) => <Button type="link" onClick={() => go('/rounds/' + row.id)}>{code}</Button> },
        { title: 'Month', dataIndex: 'target_month' }, { title: 'Items', dataIndex: 'item_count' }, { title: 'Inventories', dataIndex: 'inventory_count' },
        { title: 'Quotes', render: (_, row) => row.quote_count + ' / ' + row.invited_count },
        { title: 'Deadline', render: (_, row) => deadline(row.closes_at) }, { title: 'Status', render: (_, row) => <Badge round={row}/> },
      ]}/>}
    <Button onClick={refresh}>Refresh</Button>
  </Space>;
}

function consolidate(rows) {
  const groups = new Map();
  for (const request of rows) for (const line of request.lines) {
    const key = JSON.stringify([line.item_id, line.unit_id, line.item_name, line.specification]);
    if (!groups.has(key)) groups.set(key, { ...line, key, quantity: 0, allocations: [] });
    const group = groups.get(key);
    group.quantity = Math.round((group.quantity + Number(line.remaining)) * 100) / 100;
    group.allocations.push({ inventory_name: request.inventory_name, request_code: request.code, revision: request.revision, quantity: line.remaining });
  }
  return [...groups.values()];
}
function RoundBuilder() {
  const { data, error, refresh } = useFetch('/rounds/eligible-requests');
  const { message } = App.useApp();
  const go = usePage();
  const [step, setStep] = useState(0), [selected, setSelected] = useState([]), [suppliers, setSuppliers] = useState([]);
  const [invited, setInvited] = useState([]), [closes, setCloses] = useState(''), [instructions, setInstructions] = useState(''), [busy, setBusy] = useState(false);
  const [createdId, setCreatedId] = useState(null);
  const rows = (data || []).filter(row => selected.includes(row.id));
  const lines = consolidate(rows);
  const destinations = [...new Set(rows.map(row => row.inventory_id))];
  const sameMonth = new Set(rows.map(row => row.target_month)).size <= 1;
  const next = async () => {
    if (step === 1) {
      setBusy(true);
      try { const res = await api.post(base + '/rounds/supplier-candidates', { inventory_ids: destinations });
        setSuppliers(res.data.data); setInvited(old => old.filter(id => res.data.data.some(row => row.id === id && Number(row.covered) === destinations.length))); setStep(2); }
      catch (err) { message.error(errorText(err)); } finally { setBusy(false); }
    } else setStep(step + 1);
  };
  async function publish() {
    setBusy(true);
    let id = createdId;
    try {
      if (!id) { const result = await api.post(base + '/rounds', { request_ids: selected, supplier_ids: invited, closes_at: utcTime(closes), instructions }); id = result.data.data.id; setCreatedId(id); }
      await api.post(base + '/rounds/' + id + '/publish');
      message.success('Round published'); go('/rounds/' + id);
    } catch (err) {
      message.error(errorText(err));
      if (id) go('/rounds/' + id);
      else { refresh(); setStep(0); }
    } finally { setBusy(false); }
  }
  return <>
    <Steps current={step} items={['Choose requirements','Check quantities','Choose suppliers','Deadline and publish'].map(title => ({ title }))} className="mb-5"/>
    {error && <Alert type="error" title={error}/>}
    {step === 0 && <Card><Table rowKey="id" dataSource={data || []} loading={!data && !error} rowSelection={{ selectedRowKeys: selected, onChange: setSelected }}
      columns={[{title:'Request',render:(_,r)=>r.code+' · v'+r.revision},{title:'Inventory',dataIndex:'inventory_name'},{title:'Month',dataIndex:'target_month'},{title:'Items',render:(_,r)=>r.lines.length}]} scroll={{x:650}}/></Card>}
    {step === 1 && <Card title="Consolidated items"><AllocationLines lines={lines}/></Card>}
    {step === 2 && <Card title="Eligible suppliers"><Table rowKey="id" dataSource={suppliers} rowSelection={{ selectedRowKeys: invited, onChange: setInvited, getCheckboxProps: row => ({ disabled:Number(row.covered)!==destinations.length }) }}
      columns={[{title:'Supplier',dataIndex:'name'},{title:'Code',dataIndex:'code'},{title:'Destination coverage',render:(_,r)=>r.covered+' / '+destinations.length},{title:'Eligibility', render:(_,r)=> Number(r.covered)===destinations.length?'Eligible':'Missing inventory assignment'}]}/></Card>}
    {step === 3 && <Space orientation="vertical" className="w-full"><Card title="Deadline and instructions"><label>Closing time (IST)<Input type="datetime-local" value={closes} onChange={e=>setCloses(e.target.value)}/></label>
      <label>Instructions<Input.TextArea value={instructions} onChange={e=>setInstructions(e.target.value)}/></label></Card>
      <Card title="Round summary"><p>{rows.length} requirements · {destinations.length} inventories · {invited.length} suppliers</p><AllocationLines lines={lines}/></Card></Space>}
    <ActionFooter summary={selected.length+' requirements selected'} problem={!sameMonth?'Choose requirements for the same month.':undefined}>
      {step > 0 && <Button disabled={busy||!!createdId} onClick={()=>setStep(step-1)}>Back</Button>}
      {step < 3 ? <Button type="primary" loading={busy} disabled={!rows.length||!sameMonth||(step===2&&!invited.length)} onClick={next}>Continue</Button>
        : <Button type="primary" loading={busy} disabled={!closes||+new Date(utcTime(closes))<=Date.now()} onClick={publish}>Publish round</Button>}
    </ActionFooter>
  </>;
}
function RoundRecord({ id }) {
  const go = usePage();
  const { data, error, refresh } = useFetch('/rounds/'+id);
  const { message } = App.useApp();
  const [action,setAction]=useState(''), [value,setValue]=useState(''), [choices,setChoices]=useState([]), [chosen,setChosen]=useState([]), [busy,setBusy]=useState(false);
  if (error) return <Alert type="error" title={error}/>;
  if (!data) return <Card loading/>;
  const editable=['draft','published'].includes(data.status);
  const change=async()=>{
    setBusy(true);
    try {
      if(action==='deadline') await api.patch(base+'/rounds/'+id+'/deadline',{closes_at:utcTime(value)});
      else await api.post(base+'/rounds/'+id+'/'+action,action==='cancel'?{reason:value}:action==='invitations'?{supplier_ids:chosen}:{});
      message.success('Round updated');setAction('');refresh();
    } catch(err){message.error(errorText(err));} finally{setBusy(false);}
  };
  async function inviteMore(){
    try {const destinations=[...new Set(data.lines.flatMap(line=>line.allocations.map(a=>a.inventory_id)))];
      const res=await api.post(base+'/rounds/supplier-candidates',{inventory_ids:destinations});
      setChoices(res.data.data.filter(r=>Number(r.covered)===destinations.length&&!data.invitations.some(a=>a.supplier_id===r.id)));setChosen([]);setAction('invitations');
    }catch(err){message.error(errorText(err));}
  }
  return <Space orientation="vertical" className="w-full">
    <Card title={data.code} extra={<Badge round={data}/>}><p>Closes {deadline(data.closes_at)} IST</p><p>{data.instructions}</p>
      <Space wrap>{data.status==='draft'&&<Button type="primary" onClick={()=>setAction('publish')}>Publish</Button>}
        {data.quotes.length>0&&<Button type="primary" onClick={()=>go('/rounds/'+id+'/compare')}>Compare quotations</Button>}
        {editable&&<><Button onClick={()=>{setValue('');setAction('deadline');}}>Extend deadline</Button><Button onClick={inviteMore}>Invite more suppliers</Button><Button danger onClick={()=>{setValue('');setAction('cancel');}}>Cancel round</Button></>}
        <Button onClick={()=>window.print()}>Print indent</Button></Space>
    </Card>
    <Card title="Consolidated items"><AllocationLines lines={data.lines}/></Card>
    <Card title="Supplier responses"><Table rowKey="supplier_id" dataSource={data.invitations} pagination={false} columns={[
      {title:'Supplier',dataIndex:'name'},{title:'Response',render:(_,row)=>data.quotes.some(q=>q.supplier_id===row.supplier_id)?'Submitted':row.sent_at?'Invited':'Pending publication'},
      {title:'Quoted revisions',render:(_,row)=>data.quotes.filter(q=>q.supplier_id===row.supplier_id).length}]}/></Card>
    <Card title="Submitted quotations"><Collapse items={data.quotes.map(q=>({key:q.id,label:(data.invitations.find(r=>r.supplier_id===q.supplier_id)?.name||q.code)+' · v'+q.revision,children:<>
      <p>Delivery {q.delivery_days} days · Freight {currency(q.freight)} ({q.freight_basis})</p>
      {q.lines.map(line=><p key={line.id}>{data.lines.find(r=>r.id===line.round_line_id)?.item_name} · {line.availability} · {line.quantity} · {line.unit_rate==null?'—':currency(line.unit_rate)}</p>)}</>}))}/></Card>
    <Modal open={!!action} title={action==='deadline'?'Extend deadline':action==='invitations'?'Invite suppliers':action==='cancel'?'Cancel round':'Publish round'} onCancel={()=>setAction('')} confirmLoading={busy}
      onOk={change} okButtonProps={{disabled:action==='cancel'&&!value.trim()||action==='deadline'&&!value||action==='invitations'&&!chosen.length}}>
      {action==='deadline'&&<Input type="datetime-local" aria-label="New deadline IST" value={value} onChange={e=>setValue(e.target.value)}/>}
      {action==='cancel'&&<Input.TextArea placeholder="Reason" value={value} onChange={e=>setValue(e.target.value)}/>}
      {action==='invitations'&&<Select mode="multiple" style={{width:'100%'}} value={chosen} onChange={setChosen} options={choices.map(r=>({value:r.id,label:r.name}))}/>}
    </Modal>
  </Space>;
}

function QuoteEditor({ round, refresh }) {
  const { message }=App.useApp();
  const { can }=usePermissions();
  const latest=round.quotes[0];
  const [lines,setLines]=useState(()=>Object.fromEntries((latest?.lines||[]).map(row=>[row.round_line_id,{...row,quantity:Number(row.quantity),unit_rate:row.unit_rate==null?null:Number(row.unit_rate)}])));
  const [terms,setTerms]=useState({delivery_days:latest?.delivery_days||null,freight:latest?.freight==null?0:Number(latest.freight),freight_basis:latest?.freight_basis||'per_order',terms:latest?.terms||''});
  const [review,setReview]=useState(false),[busy,setBusy]=useState(false);
  const key=useRef(null);
  const writable=isOpen(round)&&can('supplier-quotations',latest?.status==='submitted'?'create':'edit');
  const patch=(line,values)=>setLines(old=>({...old,[line.id]:{...old[line.id],round_line_id:line.id,...values}}));
  const valid=round.lines.every(line=>{
    const row=lines[line.id];
    return row&& (row.availability==='unavailable'||(row.quantity>0&&row.quantity<=Number(line.quantity)&&row.unit_rate>0));
  })&&terms.delivery_days>0&&terms.freight>=0;
  const total=Object.values(lines).reduce((s,row)=>s+Number(row.quantity||0)*Number(row.unit_rate||0),0)+Number(terms.freight||0);
  async function save(submit) {
    const body={...terms,base_revision:latest?.revision||0,publication_version:round.publication_version,
      lines:Object.values(lines)};
    const fingerprint=JSON.stringify(body);
    if(key.current?.fingerprint!==fingerprint) key.current={fingerprint,key:crypto.randomUUID()};
    setBusy(true);
    try {
      if(submit) await api.post(base+'/rounds/'+round.id+'/quotes',{...body,submission_key:key.current.key});
      else await api.put(base+'/supplier/opportunities/'+round.id+'/draft',body);
      message.success(submit?'Quotation submitted':'Draft saved'); refresh();
    } catch(err){message.error(errorText(err));} finally{setBusy(false);}
  }
  return <Space orientation="vertical" className="w-full">
    <Card title={round.code} extra={<Badge round={round}/>}><p>Closes {deadline(round.closes_at)} IST</p>{round.instructions&&<p>{round.instructions}</p>}
      {latest?.status==='submitted'&&<StatusBadge tone="success">Submitted · v{latest.revision}</StatusBadge>}</Card>
    {round.lines.map(line=>{
      const value=lines[line.id]||{};
      return <Card key={line.id} title={line.item_name} extra={Number(line.quantity)+' '+line.unit}>
        <p>{line.specification}</p><details><summary>{new Set(line.allocations.map(a=>a.inventory_name)).size} destinations</summary>{line.allocations.map((a,i)=><p key={i}>{a.inventory_name} · {a.quantity} {line.unit}</p>)}</details>
        <Radio.Group disabled={!writable||review} value={value.availability} onChange={e=>patch(line,{availability:e.target.value,quantity:e.target.value==='available'?Number(line.quantity):e.target.value==='unavailable'?0:null})}
          options={[{label:'Can supply',value:'available'},{label:'Part',value:'partial'},{label:'No',value:'unavailable'}]}/>
        {value.availability==='partial'&&<label className="block mt-2">Offered quantity<InputNumber disabled={!writable||review} min={0.01} max={Number(line.quantity)-0.01} value={value.quantity} onChange={quantity=>patch(line,{quantity})}/></label>}
        {value.availability&&value.availability!=='unavailable'&&<label className="block mt-2">Rate ₹ / {line.unit}<InputNumber disabled={!writable||review} min={0.01} precision={2} value={value.unit_rate} onChange={unit_rate=>patch(line,{unit_rate})}/></label>}
        <p className="text-right font-semibold">{currency(Number(value.quantity||0)*Number(value.unit_rate||0))}</p>
      </Card>;
    })}
    <Card title="Delivery and terms"><Space wrap>
      <label>Freight ₹<InputNumber disabled={!writable||review} min={0} precision={2} value={terms.freight} onChange={freight=>setTerms(old=>({...old,freight}))}/></label>
      <label>Freight basis<Select disabled={!writable||review} value={terms.freight_basis} onChange={freight_basis=>setTerms(old=>({...old,freight_basis}))} options={[{value:'per_order',label:'Per order'},{value:'per_delivery',label:'Per delivery'}]}/></label>
      <label>Delivery days<InputNumber disabled={!writable||review} min={1} max={365} precision={0} value={terms.delivery_days} onChange={delivery_days=>setTerms(old=>({...old,delivery_days}))}/></label>
      </Space><Input.TextArea disabled={!writable||review} placeholder="Commercial terms" value={terms.terms} onChange={e=>setTerms(old=>({...old,terms:e.target.value}))}/></Card>
    {writable&&<ActionFooter summary={Object.keys(lines).length+' of '+round.lines.length+' items · '+currency(total)+' incl. one freight charge'} problem={!valid?'Complete each item and delivery terms.':undefined}>
      {review?<><Button onClick={()=>setReview(false)}>Back</Button><Button type="primary" loading={busy} disabled={!valid} onClick={()=>save(true)}>Submit quotation</Button></>:
        <><Button loading={busy} disabled={!can('supplier-quotations','edit')} onClick={()=>save(false)}>Save draft</Button><Button type="primary" disabled={!valid||!can('supplier-quotations','create')} onClick={()=>setReview(true)}>Review</Button></>}
    </ActionFooter>}
    {round.quotes.length>0&&<Card title="Quotation history">{round.quotes.map(row=><p key={row.id}>{row.code} · v{row.revision} · {row.status}</p>)}</Card>}
  </Space>;
}
function Opportunity({ id }) {
  const {data,error,refresh}=useFetch('/supplier/opportunities/'+id);
  if(error)return <Alert type="error" title={error}/>;
  return data?<QuoteEditor key={data.quotes[0]?.updatedAt||data.id} round={data} refresh={refresh}/>:<Card loading/>;
}
export default function BiddingWorkspace({ page, id, role }) {
  const titles={'rounds':'Bidding rounds','rounds/new':'Create round','rounds/detail':'Bidding round','opportunities':'Open requirements','opportunities/detail':'Quotation','quotes':'My quotations'};
  return <section className="p-4 md:p-6"><WorkspaceContextHeader title={titles[page]}/>
    {page==='rounds/new'?<RoundBuilder/>:page==='rounds/detail'?<RoundRecord id={id}/>:page==='opportunities/detail'?<Opportunity id={id}/>:<RoundsList supplier={role==='supplier'} quotesOnly={page==='quotes'}/>}
  </section>;
}
