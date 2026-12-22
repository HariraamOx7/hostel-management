import React, { useEffect, useState } from 'react';
import { App, Button, Collapse, Input, Select, Steps, Table } from 'antd';
import { QuoteEditor, SupplierRounds } from './SupplierQuoting';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import StatusBadge from '../ui/StatusBadge';
import DataTable from '../ui/DataTable';
import EmptyState from '../ui/EmptyState';
import FactList from '../ui/FactList';
import Panel from '../ui/Panel';
import ProcPanel from './ProcPanel';
import ProcurementPage, { LoadingPanel, LoadProblem, PagedTable, ProcurementTrail } from './ProcurementPage';
import ActionFooter from './ActionFooter';
import { currency, errorText, istDateTime, istMonth } from './procurementFormat';
import { statusOf, timeLeft } from './procurementStatus';

const base = '/procurement';
const deadline = istDateTime;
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
const plural = (count, word) => `${count} ${word}${Number(count) === 1 ? '' : 's'}`;
function AllocationLines({ lines }) {
  return <DataTable label="Consolidated items" rows={lines} columns={[
    { key: 'item', label: 'Item', render: row => <><strong>{row.item_name}</strong>{row.specification && <><br/><small className="proc-wrap">{row.specification}</small></>}</> },
    { key: 'required', label: 'Required', numeric: true, render: row => Number(row.quantity) + ' ' + row.unit },
    { key: 'destinations', label: 'Going to', render: row => <details className="proc-details"><summary>{(count => count === 1 ? '1 inventory' : count + ' inventories')(new Set(row.allocations.map(a => a.inventory_name)).size)}</summary>
      <ul className="proc-split">{row.allocations.map((a, i) => <li key={a.id || i}><span>{a.inventory_name}{a.request_code && ` (${a.request_code} v${a.revision})`}</span><strong>{Number(a.quantity)} {row.unit}</strong></li>)}</ul></details> },
  ]}/>;
}
function AdminRounds() {
  const { data, error, refresh } = useFetch('/rounds');
  const eligible = useFetch('/rounds/eligible-requests');
  const go = usePage(), location = useLocation();
  const waiting = eligible.data?.length || 0;
  return <>
    <div className="proc-danger-row">
      <p>{eligible.error ? eligible.error : !eligible.data ? 'Checking approved requirements…' : waiting
        ? <><strong>{plural(waiting, 'approved requirement')} ready for quotations.</strong> Group them into a round and invite suppliers.</>
        : <><strong>No approved requirements are waiting.</strong> Approve a requirement first, then create a round from it.</>}</p>
      <div className="proc-actions">{eligible.data && !waiting && <Button onClick={() => go('/requirements')}>Open requirements</Button>}
        <Button type="primary" onClick={() => go('/rounds/new')} disabled={!waiting}>Create round</Button></div>
    </div>
    {error && <LoadProblem error={error} onRetry={refresh}/>}
    {!data && !error && <LoadingPanel label="Rounds"/>}
    {data && <Panel title="Rounds" count={data.length} extra={<Button onClick={() => { refresh(); eligible.refresh(); }}>Refresh</Button>}>
      <PagedTable label="Bidding rounds" rows={data} rowHref={row => ({ pathname: base + '/rounds/' + row.id, search: location.search })}
        empty="No bidding rounds yet" emptyReason="A round asks suppliers to quote for approved requirements." columns={[
          { key: 'code', label: 'Round' },
          { key: 'month', label: 'Month', render: row => istMonth(row.target_month) },
          { key: 'items', label: 'Items', numeric: true, render: row => row.item_count },
          { key: 'inventories', label: 'Inventories', numeric: true, render: row => row.inventory_count },
          { key: 'quotes', label: 'Quotes in', numeric: true, render: row => `${row.quote_count} of ${row.invited_count}` },
          { key: 'deadline', label: 'Deadline', render: row => deadline(row.closes_at) },
          { key: 'status', label: 'Status', render: row => <Badge round={row}/> },
        ]}/>
    </Panel>}
  </>;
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
  const problem = !rows.length ? 'Choose at least one requirement.' : !sameMonth ? 'Choose requirements for the same month.'
    : step === 2 && !invited.length ? 'Choose at least one supplier.'
    : step === 3 && !closes ? 'Set a closing time.' : step === 3 && +new Date(utcTime(closes)) <= Date.now() ? 'The closing time must be in the future.' : undefined;
  return <>
    <Steps size="small" current={step} items={['Choose requirements','Check quantities','Choose suppliers','Deadline and publish'].map(title => ({ title }))}/>
    {error && <LoadProblem error={error} onRetry={refresh}/>}
    {step === 0 && <Panel title="Approved requirements" count={data?.length}><Table rowKey="id" size="middle" dataSource={data || []} loading={!data && !error} pagination={{ hideOnSinglePage: true }}
      locale={{ emptyText: <EmptyState title="No approved requirements are waiting" reason="Approve a requirement first, then come back to create a round."/> }}
      rowSelection={{ selectedRowKeys: selected, onChange: setSelected, getCheckboxProps: row => ({ 'aria-label': 'Choose ' + row.code }) }}
      columns={[{title:'Request',render:(_,r)=>r.code+' v'+r.revision},{title:'Inventory',dataIndex:'inventory_name'},{title:'Month',render:(_,r)=>istMonth(r.target_month)},{title:'Items',align:'right',render:(_,r)=>r.lines.length}]} scroll={{x:560}}/></Panel>}
    {step === 1 && <Panel title="Consolidated items" count={lines.length}><AllocationLines lines={lines}/></Panel>}
    {step === 2 && <Panel title="Suppliers to invite" count={suppliers.length}><Table rowKey="id" size="middle" dataSource={suppliers} pagination={{ hideOnSinglePage: true }}
      locale={{ emptyText: <EmptyState title="No active suppliers found" reason="Activate a supplier and assign it to these inventories."/> }}
      rowSelection={{ selectedRowKeys: invited, onChange: setInvited, getCheckboxProps: row => ({ disabled:Number(row.covered)!==destinations.length, 'aria-label': 'Invite ' + row.name }) }}
      columns={[{title:'Supplier',dataIndex:'name'},{title:'Code',dataIndex:'code'},{title:'Inventories covered',render:(_,r)=>r.covered+' of '+destinations.length},{title:'Can quote', render:(_,r)=> Number(r.covered)===destinations.length?<StatusBadge tone="success">Yes</StatusBadge>:<StatusBadge tone="warning">Not assigned to every inventory</StatusBadge>}]} scroll={{x:560}}/></Panel>}
    {step === 3 && <><Panel title="Deadline and instructions"><div className="proc-form proc-form-narrow"><label>Closing time (IST)<Input type="datetime-local" value={closes} onChange={e=>setCloses(e.target.value)}/><small>Suppliers can revise a quotation until this time.</small></label>
      <label>Instructions<Input.TextArea rows={3} value={instructions} onChange={e=>setInstructions(e.target.value)}/><small>Optional. Every invited supplier sees this.</small></label></div></Panel>
      <Panel title="Round summary"><div className="proc-panel-body"><FactList items={[{label:'Requirements',value:rows.length},{label:'Inventories',value:destinations.length},{label:'Suppliers invited',value:invited.length}]}/><AllocationLines lines={lines}/></div></Panel></>}
    <ActionFooter summary={plural(selected.length, 'requirement') + ' selected'} problem={problem}>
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
  const location=useLocation();
  if (error) return <LoadProblem error={error} onRetry={refresh}/>;
  if (!data) return <LoadingPanel label="Bidding round"/>;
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
  const requests=[...new Set(data.lines.flatMap(line=>line.allocations.map(a=>a.request_code)).filter(Boolean))];
  const supplierName=q=>data.invitations.find(row=>row.supplier_id===q.supplier_id)?.name||q.code;
  const quoted=new Set(data.quotes.map(q=>q.supplier_id)).size;
  const open=title=>{setValue('');setAction(title);};
  const actionTitle={deadline:'Extend deadline',invitations:'Invite suppliers',cancel:'Cancel round',publish:'Publish round'}[action];
  return <>
    <Panel title={data.code} extra={<Badge round={data}/>}><div className="proc-panel-body">
      <ProcurementTrail steps={[
        {label:'Requirements',value:requests.length?requests.length>2?requests.length+' requirements':requests.join(', '):'Not recorded',to:requests.length?{pathname:base+'/requirements',search:location.search}:undefined},
        {label:'Quote round',value:data.code,current:true},
        {label:'Purchase orders',value:data.status==='awarded'?'Open purchase orders':undefined,to:data.status==='awarded'?{pathname:base+'/orders',search:location.search}:undefined},
      ]}/>
      <FactList items={[{label:'Closes',value:deadline(data.closes_at)+' IST'},{label:'Time left',value:isOpen(data)?timeLeft(data.closes_at,Date.now()):'Closed'},
        {label:'Quotes in',value:quoted+' of '+data.invitations.length},{label:'Items',value:data.lines.length}]}/>
      {data.instructions&&<p className="proc-muted">{data.instructions}</p>}
      <div className="proc-actions">{data.status==='draft'&&<Button type="primary" onClick={()=>open('publish')}>Publish</Button>}
        {data.quotes.length>0&&<Button type="primary" onClick={()=>go('/rounds/'+id+'/compare')}>Compare quotations</Button>}
        {editable&&<><Button onClick={()=>open('deadline')}>Extend deadline</Button><Button onClick={inviteMore}>Invite more suppliers</Button></>}
        <Button onClick={()=>window.print()}>Print indent</Button></div>
    </div></Panel>
    <Panel title="Supplier responses" count={data.invitations.length}><DataTable label="Supplier responses" rows={data.invitations.map(row=>({...row,key:row.supplier_id}))} empty="No suppliers invited yet" columns={[
      {key:'name',label:'Supplier'},
      {key:'response',label:'Response',render:row=>data.quotes.some(q=>q.supplier_id===row.supplier_id)?<StatusBadge dot tone="success">Submitted</StatusBadge>:row.sent_at?<StatusBadge dot tone="info">Invited</StatusBadge>:<StatusBadge dot tone="neutral">Sent on publishing</StatusBadge>},
      {key:'revisions',label:'Versions submitted',numeric:true,render:row=>data.quotes.filter(q=>q.supplier_id===row.supplier_id).length}]}/></Panel>
    <Panel title="Submitted quotations" count={data.quotes.length}>{data.quotes.length?<Collapse ghost items={data.quotes.map(q=>({key:q.id,label:supplierName(q)+' v'+q.revision,children:<div className="proc-panel-body">
      <FactList items={[{label:'Delivery',value:plural(q.delivery_days,'day')},{label:'Freight',value:currency(q.freight)+(q.freight_basis==='per_delivery'?' per delivery':' per order')}]}/>
      <DataTable label={'Quotation from '+supplierName(q)} rows={q.lines} columns={[
        {key:'item',label:'Item',render:line=>data.lines.find(row=>row.id===line.round_line_id)?.item_name},
        {key:'availability',label:'Can supply',render:line=>({available:'In full',partial:'In part',unavailable:'No'})[line.availability]||line.availability},
        {key:'quantity',label:'Quantity',numeric:true,render:line=>Number(line.quantity)},
        {key:'rate',label:'Rate',numeric:true,render:line=>line.unit_rate==null?'—':currency(line.unit_rate)}]}/></div>}))}/>
      :<EmptyState title="No quotations yet" reason={isOpen(data)?'Suppliers can submit until the deadline.':'No supplier quoted before the deadline.'}/>}</Panel>
    <Panel title="Consolidated items" count={data.lines.length}><AllocationLines lines={data.lines}/></Panel>
    {editable&&<div className="proc-danger-row"><p><strong>Cancel this round.</strong> Suppliers can no longer quote, and no orders are issued from it.</p><Button danger onClick={()=>open('cancel')}>Cancel round</Button></div>}
    {action&&<ProcPanel open title={actionTitle} subtitle={data.code} onClose={()=>setAction('')} confirmLoading={busy} onOk={change} okText={action==='invitations'?'Send invitations':actionTitle} cancelText="Back"
      okButtonProps={{danger:action==='cancel',disabled:action==='cancel'&&!value.trim()||action==='deadline'&&!value||action==='invitations'&&!chosen.length}}>
      <div className="proc-form">
        {action==='publish'&&<p>Invited suppliers are told straight away and can quote until {deadline(data.closes_at)} IST.</p>}
        {action==='deadline'&&<label>New deadline (IST)<Input type="datetime-local" value={value} onChange={e=>setValue(e.target.value)}/><small>Now closes {deadline(data.closes_at)}.</small></label>}
        {action==='cancel'&&<label>Reason<Input.TextArea rows={4} value={value} onChange={e=>setValue(e.target.value)}/></label>}
        {action==='invitations'&&(choices.length?<label>Suppliers<Select mode="multiple" aria-label="Suppliers" value={chosen} onChange={setChosen} options={choices.map(r=>({value:r.id,label:r.name}))}/></label>:<p>Every supplier who covers these inventories is already invited.</p>)}
      </div></ProcPanel>}
  </>;
}

function Opportunity({ id }) {
  const {data,error,refresh}=useFetch('/supplier/opportunities/'+id);
  if(error)return <LoadProblem error={error} onRetry={refresh}/>;
  return data?<QuoteEditor key={data.quotes[0]?.updatedAt||data.id} round={data} refresh={refresh}/>:<LoadingPanel label="Quotation"/>;
}
const PAGES = {
  rounds: ['Bidding rounds', 'Ask suppliers to quote for approved requirements, then compare what they offer.'],
  'rounds/new': ['Create round', 'Combine approved requirements and invite suppliers to quote.'],
  'rounds/detail': ['Bidding round'],
  opportunities: ['Open requirements'], 'opportunities/detail': ['Quotation'], quotes: ['My quotations'],
};
export default function BiddingWorkspace({ page, id, role }) {
  const location = useLocation();
  const [title, description] = PAGES[page];
  const parent = page.startsWith('rounds/') ? ['/rounds', 'Bidding rounds'] : page === 'opportunities/detail' ? ['/opportunities', 'Open requirements'] : null;
  return <ProcurementPage title={title} description={description}
    backTo={parent ? { pathname: base + parent[0], search: location.search } : undefined} backLabel={parent?.[1]}>
    {page==='rounds/new'?<RoundBuilder/>:page==='rounds/detail'?<RoundRecord id={id}/>:page==='opportunities/detail'?<Opportunity id={id}/>
      :role==='supplier'?<SupplierRounds quotesOnly={page==='quotes'}/>:<AdminRounds/>}
  </ProcurementPage>;
}
