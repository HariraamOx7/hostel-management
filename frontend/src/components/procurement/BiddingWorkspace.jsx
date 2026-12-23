import React, { useEffect, useState } from 'react';
import { App, Button, Input, Select, Steps, Table } from 'antd';
import { QuoteEditor, SupplierRounds } from './SupplierQuoting';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import StatusBadge from '../ui/StatusBadge';
import DataTable from '../ui/DataTable';
import EmptyState from '../ui/EmptyState';
import RecordHero, { Lanes } from './RecordHero';
import FactList from '../ui/FactList';
import Panel from '../ui/Panel';
import ProcPanel from './ProcPanel';
import ProcurementPage, { LoadingPanel, LoadProblem, PagedTable } from './ProcurementPage';
import ActionFooter from './ActionFooter';
import { currency, errorText, istDateTime, istMonth } from './procurementFormat';
import { statusOf, timeLeft } from './procurementStatus';
import TableFilters from '../common/table/TableFilters';
import useTableView from '../common/table/useTableView';
import ExpandDetail from '../common/table/ExpandDetail';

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
    { key: 'destinations', label: 'Going to', render: row => (count => count === 1 ? '1 inventory' : count + ' inventories')(new Set(row.allocations.map(a => a.inventory_name)).size) },
  ]} detail={row => <ExpandDetail title={row.item_name} meta={[{ label: 'Required', value: Number(row.quantity) + ' ' + row.unit }]}>
    <ul className="proc-split">{row.allocations.map((a, i) => <li key={a.id || i}><span>{a.inventory_name}{a.request_code && ` (${a.request_code} v${a.revision})`}</span><strong>{Number(a.quantity)} {row.unit}</strong></li>)}</ul>
  </ExpandDetail>}/>;
}
const ROUND_GROUPS = [
  { key: 'open', label: 'Open', has: row => roundStatus(row) === 'open' },
  { key: 'closed', label: 'Ready to award', has: row => roundStatus(row) === 'closed', urgent: true },
  { key: 'awarded', label: 'Awarded', has: row => row.status === 'awarded' },
  { key: 'draft', label: 'Draft', has: row => row.status === 'draft' },
  { key: 'cancelled', label: 'Cancelled', has: row => row.status === 'cancelled' },
  { key: 'all', label: 'All', has: () => true },
];
function AdminRounds() {
  const { data, error, refresh } = useFetch('/rounds');
  const eligible = useFetch('/rounds/eligible-requests');
  const go = usePage(), location = useLocation();
  const [tab, setTab] = useState(null);
  const view = useTableView(data || [], [
    { key: 'code', label: 'Round', type: 'text' },
    { key: 'month', label: 'Month', type: 'choice', get: row => istMonth(row.target_month) },
    { key: 'deadline', label: 'Deadline', type: 'date', get: row => row.closes_at },
    { key: 'quotes', label: 'Quotes in', type: 'number', get: row => row.quote_count },
    { key: 'items', label: 'Items', type: 'number', get: row => row.item_count },
    { key: 'inventories', label: 'Inventories', type: 'number', get: row => row.inventory_count },
  ], { searchText: row => `${row.code} ${istMonth(row.target_month)}` });
  const waiting = eligible.data?.length || 0;
  const matching = view.rows;
  // Open on what needs an award, then what is collecting quotes.
  const group = ROUND_GROUPS.find(entry => entry.key === tab)
    || [ROUND_GROUPS[1], ROUND_GROUPS[0]].find(entry => (data || []).some(entry.has)) || ROUND_GROUPS.at(-1);
  const rows = matching.filter(group.has);
  const create = <Button type="primary" onClick={() => go('/rounds/new')}>Create round</Button>;
  return <>
    {eligible.error && <LoadProblem error={eligible.error} onRetry={eligible.refresh}/>}
    {waiting > 0 && <RecordHero tinted label="Requirements waiting" tone="info" status="Waiting for a round" figure={waiting}
      figureNote={waiting === 1 ? 'approved requirement' : 'approved requirements'} title="Ready for quotations." meta="Group them into a round and invite suppliers." actions={create}/>}
    {error && <LoadProblem error={error} onRetry={refresh}/>}
    {!data && !error && <LoadingPanel label="Rounds"/>}
    {data && <Lanes label="Round status" value={group.key} onChange={setTab} tabs={ROUND_GROUPS.map(entry => {
      const inLane = matching.filter(entry.has);
      const next = entry.key === 'open' && inLane.map(row => row.closes_at).sort()[0];
      return { key: entry.key, label: entry.label, urgent: entry.urgent, count: inLane.length, caption: next ? timeLeft(next, Date.now()) : '' };
    })}/>}
    {data && <Panel title={group.key === 'all' ? 'All rounds' : group.label} count={rows.length} extra={<Button onClick={() => { refresh(); eligible.refresh(); }}>Refresh</Button>}>
      <TableFilters view={view} searchLabel="Search rounds" searchPlaceholder="Round or month"/>
      <PagedTable key={group.key} label="Bidding rounds" rows={rows} rowHref={row => ({ pathname: base + '/rounds/' + row.id, search: location.search })}
        empty={view.filtering ? 'No matching rounds' : data.length ? 'No rounds in this group' : 'No bidding rounds yet'}
        emptyReason={view.filtering ? 'Clear the filters.' : data.length ? 'Choose another group to see the rest.' : 'A round asks suppliers to quote for approved requirements. Approve a requirement to begin.'} columns={[
          { key: 'code', label: 'Round' },
          { key: 'month', label: 'Month', render: row => istMonth(row.target_month) },
          { key: 'items', label: 'Items', numeric: true, render: row => row.item_count },
          { key: 'inventories', label: 'Inventories', numeric: true, render: row => row.inventory_count },
          { key: 'quotes', label: 'Quotes in', render: row => <div className="proc-meter">
            <span>{row.quote_count} of {row.invited_count}</span>
            <span className="proc-meter-track" aria-hidden="true"><i style={{ width: Math.min(100, Number(row.quote_count) / (Number(row.invited_count) || 1) * 100) + '%' }}/></span>
          </div> },
          { key: 'deadline', label: 'Deadline', render: row => <>{deadline(row.closes_at)}{isOpen(row) && <><br/><small className="proc-muted">{timeLeft(row.closes_at, Date.now())}</small></>}</> },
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
    <ActionFooter summary={plural(selected.length, 'requirement') + ' selected' + (rows.length && sameMonth ? ' for ' + istMonth(rows[0].target_month) : '')} problem={problem}>
      {step > 0 && <Button disabled={busy||!!createdId} onClick={()=>setStep(step-1)}>Back</Button>}
      {step < 3 ? <Button type="primary" loading={busy} disabled={!rows.length||!sameMonth||(step===2&&!invited.length)} onClick={next}>Continue</Button>
        : <Button type="primary" loading={busy} disabled={!closes||+new Date(utcTime(closes))<=Date.now()} onClick={publish}>Publish round</Button>}
    </ActionFooter>
  </>;
}
// Items down the side, one column for each invited supplier: their latest rate, the lowest marked.
function QuoteBoard({ round }) {
  const suppliers = round.invitations.map(invite => ({ ...invite,
    quote: round.quotes.filter(q => q.supplier_id === invite.supplier_id).sort((a, b) => Number(b.revision) - Number(a.revision))[0] }));
  if (!suppliers.length) return <EmptyState title="No suppliers invited yet" reason="Invite suppliers so they can quote."/>;
  const offerFor = (supplier, line) => supplier.quote?.lines.find(row => row.round_line_id === line.id);
  const rateOf = offer => offer && offer.availability !== 'unavailable' && offer.unit_rate != null ? Number(offer.unit_rate) : null;
  return <div className="proc-board-scroll"><table className="proc-board">
    <thead><tr><th scope="col">Item</th>{suppliers.map(supplier => <th scope="col" key={supplier.supplier_id}>
      <strong>{supplier.name}</strong>
      <span>{supplier.quote ? `${plural(supplier.quote.delivery_days, 'day')} to deliver, version ${supplier.quote.revision}` : supplier.sent_at ? 'No quote yet' : 'Sent on publishing'}</span>
    </th>)}</tr></thead>
    <tbody>{round.lines.map(line => {
      const rates = suppliers.map(supplier => rateOf(offerFor(supplier, line))).filter(rate => rate !== null);
      const lowest = rates.length > 1 ? Math.min(...rates) : null;
      return <tr key={line.id}><th scope="row"><strong>{line.item_name}</strong><span>{Number(line.quantity)} {line.unit} for {plural(new Set(line.allocations.map(a => a.inventory_name)).size, 'inventory').replace('inventorys', 'inventories')}</span></th>
        {suppliers.map(supplier => { const offer = offerFor(supplier, line), rate = rateOf(offer);
          return <td key={supplier.supplier_id} className={rate !== null && rate === lowest ? 'is-lowest' : undefined}>
            {rate === null ? <span>{offer ? 'Cannot supply' : '—'}</span> : <><strong>{currency(rate)}</strong>
              <span>{rate === lowest ? 'Lowest rate' : offer.availability === 'partial' ? `Only ${Number(offer.quantity)} ${line.unit}` : 'per ' + line.unit}</span></>}
          </td>; })}
      </tr>;
    })}</tbody>
    <tfoot><tr><th scope="row">Freight</th>{suppliers.map(supplier => <td key={supplier.supplier_id}>{supplier.quote
      ? <><strong>{currency(supplier.quote.freight)}</strong><span>{supplier.quote.freight_basis === 'per_delivery' ? 'per delivery' : 'per order'}</span></> : <span>—</span>}</td>)}</tr></tfoot>
  </table></div>;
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
  const quoted=new Set(data.quotes.map(q=>q.supplier_id)).size;
  const open=title=>{setValue('');setAction(title);};
  const state=statusOf('round',roundStatus(data));
  const headline=data.status==='draft'?'Not published yet. Suppliers cannot see it.'
    :data.status==='cancelled'?'This round was cancelled.'
    :data.status==='awarded'?'Awarded. Purchase orders have been issued.'
    :isOpen(data)?`${quoted} of ${data.invitations.length} suppliers have quoted.`
    :quoted?`Quoting has closed with ${plural(quoted,'quotation')}. Compare and award.`:'Quoting has closed and no supplier quoted.';
  const actionTitle={deadline:'Extend deadline',invitations:'Invite suppliers',cancel:'Cancel round',publish:'Publish round'}[action];
  return <>
    <RecordHero label="Round status" tone={state.tone} status={state.label}
      figure={`${quoted} of ${data.invitations.length}`} figureNote="suppliers quoted"
      title={headline} meta={`${data.code}, ${isOpen(data)?timeLeft(data.closes_at,Date.now()).toLowerCase()+', ':''}closing ${deadline(data.closes_at)} IST`}
      actions={<>{data.status==='draft'&&<Button type="primary" onClick={()=>open('publish')}>Publish</Button>}
        {data.quotes.length>0&&<Button type="primary" onClick={()=>go('/rounds/'+id+'/compare')}>Compare quotations</Button>}
        {editable&&<><Button onClick={()=>open('deadline')}>Extend deadline</Button><Button onClick={inviteMore}>Invite more suppliers</Button></>}
        <Button onClick={()=>window.print()}>Print indent</Button></>}
      journey={[
        {label:'Requirements',state:'done',value:requests.length?requests.length>2?requests.length+' requirements':requests.join(', '):'Not recorded',to:requests.length?{pathname:base+'/requirements',search:location.search}:undefined},
        {label:'Quotes',state:data.status==='awarded'?'done':'current',value:data.code},
        {label:'Purchase orders',state:data.status==='awarded'?'current':'todo',value:data.status==='awarded'?'Open purchase orders':undefined,to:data.status==='awarded'?{pathname:base+'/orders',search:location.search}:undefined},
        {label:'Delivery',state:'todo'},
        {label:'Payment',state:'todo'},
      ]}/>
    {data.instructions&&<div className="proc-note"><p><strong>Instructions to suppliers.</strong> {data.instructions}</p></div>}
    <Panel title="Quote board" count={data.lines.length}><QuoteBoard round={data}/></Panel>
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
