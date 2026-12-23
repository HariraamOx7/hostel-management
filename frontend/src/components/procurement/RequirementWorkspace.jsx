import React, { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Form, Input, InputNumber, Select, Skeleton, Space } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePermissions } from '../../context/PermissionContext';
import api from '../../services/api';
import ProcPanel from './ProcPanel';
import confirmAction from '../common/confirmAction';
import EmptyState from '../ui/EmptyState';
import Panel from '../ui/Panel';
import { LineList, LoadProblem, PagedTable } from './ProcurementPage';
import { Lanes } from './RecordHero';
import './RequirementWorkspace.css';
import RequirementDetail, { estimate } from './RequirementDetail';
import { currency, errorText, istDate, istDateTime, istMonth } from './procurementFormat';
import { newRequirementPath, reviseRequirementPath } from './procurementRoutes';
import Alert from '../common/WorkspaceAlert';
import StatusBadge from '../ui/StatusBadge';
import { refreshDelay, statusOf, timeLeft, windowState } from './procurementStatus';
import TableFilters from '../common/table/TableFilters';
import useTableView from '../common/table/useTableView';
import ExpandDetail from '../common/table/ExpandDetail';
import EditButton from '../common/EditButton';

const localTime = value => value ? new Date(+new Date(value) + 330 * 60000).toISOString().slice(0, 16) : '';
const utcTime = value => new Date(value + ':00+05:30').toISOString();
const blankPeriod = { name: '', target_month: '', opens_at: '', closes_at: '', instructions: '', enabled: false, item_ids: [] };
const openPeriod = (period, now) => ['open', 'closing'].includes(windowState(period, now));

// Open windows first, then what is coming, then what is over.
const WINDOW_ORDER = { closing: 0, open: 1, scheduled: 2, paused: 3, closed: 4 };

// One window as a span of time: when it opened, when it closes and how much of it is gone.
function WindowRow({ period, now, actions }) {
  const key = windowState(period, now);
  const state = statusOf('window', key);
  const [from, to] = [+new Date(period.opens_at), +new Date(period.closes_at)];
  const gone = key === 'closed' ? 1 : openPeriod(period, now) && to > from ? Math.min(1, Math.max(0.02, (now - from) / (to - from))) : 0;
  const count = period.item_ids.length;
  return <li className={'rq-window is-' + key}>
    <div className="rq-window-name">
      <h3>{period.name}</h3>
      <StatusBadge dot tone={state.tone}>{state.label}</StatusBadge>
      <p>For {istMonth(period.target_month)}, {count} authorised {count === 1 ? 'item' : 'items'}</p>
    </div>
    <div className="rq-window-time">
      <p>{openPeriod(period, now) ? <strong>{timeLeft(period.closes_at, now)}</strong> : <span>{key === 'scheduled' ? 'Opens ' + istDate(period.opens_at) : key === 'paused' ? 'Not accepting requirements' : 'Window is over'}</span>}</p>
      <span className="rq-track" aria-hidden="true"><i style={{ width: gone * 100 + '%' }}/></span>
      <p className="rq-ends"><time dateTime={period.opens_at}>{istDate(period.opens_at)}</time><time dateTime={period.closes_at}>{istDateTime(period.closes_at)} IST</time></p>
    </div>
    <div className="rq-window-actions">{actions}</div>
  </li>;
}

function PeriodEditor({ catalogue, period, close, save, busy }) {
  const [value, setValue] = useState(period ? { ...period, target_month: period.target_month.slice(0, 7),
    opens_at: localTime(period.opens_at), closes_at: localTime(period.closes_at) } : blankPeriod);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(null);
  const [extension, setExtension] = useState(1);
  const change = patch => setValue(old => ({ ...old, ...patch }));
  const visible = catalogue.filter(item => (!category || item.category === category) && [item.name, item.category, item.id].join(' ').toLowerCase().includes(query.toLowerCase()));
  return <ProcPanel open title={period ? 'Edit requirement period' : 'Create requirement period'} subtitle="Set when mess staff can ask, and for which items." width={720} onClose={close}
    onOk={() => save({ ...value, target_month: value.target_month + '-01', opens_at: utcTime(value.opens_at), closes_at: utcTime(value.closes_at) }, period?.id)}
    okText="Save period" confirmLoading={busy} okButtonProps={{ disabled: !value.name.trim() || !value.target_month || !value.opens_at || !value.closes_at || value.opens_at >= value.closes_at }}>
    <Form layout="vertical">
      <h3 className="proc-form-heading">Period</h3>
      <div className="proc-pair">
        <Form.Item label="Period name"><Input value={value.name} onChange={e => change({ name: e.target.value })}/></Form.Item>
        <Form.Item label="Target month"><Input type="month" value={value.target_month} onChange={e => change({ target_month: e.target.value })}/></Form.Item>
        <Form.Item label="Opening time (IST)"><Input type="datetime-local" value={value.opens_at} onChange={e => change({ opens_at: e.target.value })}/></Form.Item>
        <Form.Item label="Closing time (IST)"><Input type="datetime-local" value={value.closes_at} onChange={e => change({ closes_at: e.target.value })}/></Form.Item>
      </div>
      <div className="proc-inline"><InputNumber aria-label="Deadline extension hours" min={1} precision={0} value={extension} onChange={setExtension}/>
        <Button disabled={!value.closes_at || !extension} onClick={() => change({ closes_at: localTime(+new Date(utcTime(value.closes_at)) + extension * 3600000) })}>Extend deadline (hours)</Button></div>
      <Form.Item label="Instructions"><Input.TextArea rows={2} value={value.instructions} onChange={e => change({ instructions: e.target.value })}/></Form.Item>
      <Checkbox checked={value.enabled} onChange={e => change({ enabled: e.target.checked })}>Accept requirements</Checkbox>
      <section className="proc-picker">
        <h3 className="proc-form-heading">Authorised items ({value.item_ids.length})</h3>
        <div className="proc-inline"><Input aria-label="Search catalogue" placeholder="Search catalogue" value={query} onChange={e => setQuery(e.target.value)}/>
          <Select allowClear aria-label="Category" placeholder="Category" value={category} onChange={setCategory} options={[...new Set(catalogue.map(item => item.category))].map(value => ({ value, label: value }))}/>
          <Button onClick={() => change({ item_ids: catalogue.map(item => item.id) })}>Select all</Button>
          <Button onClick={() => change({ item_ids: [] })}>Clear</Button></div>
        <div className="proc-picker-list">{!visible.length && <p>No items match.</p>}{visible.map(item => <Checkbox key={item.id} checked={value.item_ids.includes(item.id)}
          onChange={e => change({ item_ids: e.target.checked ? [...value.item_ids, item.id] : value.item_ids.filter(id => id !== item.id) })}>
          <span>{item.name}<small>{item.category}, {item.unit}</small></span>
        </Checkbox>)}</div>
      </section>
    </Form>
  </ProcPanel>;
}

export default function RequirementWorkspace({ inventoryId, role, onChanged }) {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const location = useLocation();
  const admin = role === 'admin';
  const [data, setData] = useState(null);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState(null);
  const [inspecting, setInspecting] = useState(null);
  const [reason, setReason] = useState('');
  const [now, setNow] = useState(Date.now());
  const [lane, setLane] = useState(null);
  const base = '/procurement/inventories/' + inventoryId;
  async function reload() {
    const [p, r] = await Promise.all([api.get(base + '/periods'), api.get(base + '/requests')]);
    setData(p.data.data); setRows(r.data.data); setNow(Date.now());
  }
  useEffect(() => { reload().catch(e => setError(errorText(e))); }, [base]);
  const linkedRequestId=Number(new URLSearchParams(location.search).get('request_id'));
  const openedRequest=useRef(null);
  useEffect(()=>{
    if(!linkedRequestId||!rows.length||openedRequest.current===linkedRequestId)return;
    const requested=rows.find(row=>row.id===linkedRequestId);
    if(requested){openedRequest.current=linkedRequestId;setInspecting(requested);}
  },[linkedRequestId,rows]);

  // Once a minute, and every second only while a window is in its last ten minutes.
  const nextClose = (data?.periods || []).filter(period => openPeriod(period, now)).map(period => period.closes_at).sort()[0];
  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), nextClose ? refreshDelay(nextClose, now) : 60000);
    return () => clearTimeout(timer);
  }, [now, nextClose]);
  async function mutate(fn) {
    setBusy(true); setError('');
    try { await fn(); setEditor(null); setInspecting(null); await reload(); onChanged?.(); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  const periodRows = data?.periods || [];
  const latest = rows.filter(row => !rows.some(other => other.code === row.code && other.revision > row.revision));
  const periodOf = row => periodRows.find(period => period.id === row.period_id);
  const view = useTableView(latest, [
    { key: 'code', label: 'Reference', type: 'text' },
    { key: 'status', label: 'Status', type: 'choice', get: row => statusOf('request', row.status).label },
    { key: 'period', label: 'Period', type: 'choice', get: row => periodOf(row)?.name },
    { key: 'month', label: 'Month', type: 'choice', get: row => periodOf(row) && istMonth(periodOf(row).target_month) },
    { key: 'item', label: 'Item', type: 'choice', sortable: false, get: row => row.lines.map(line => line.item_name) },
    { key: 'items', label: 'Number of items', type: 'number', get: row => row.lines.length },
    { key: 'value', label: 'Estimated value', type: 'number', get: row => estimate(row) },
  ], { searchText: row => [row.code, row.remarks, ...row.lines.map(line => line.item_name)].join(' ') });
  // Opens on the reader's own turn: the admin decides, mess staff fix what came back.
  const groups = [
    { key: 'submitted', label: admin ? 'To review' : 'With admin', urgent: admin, has: row => row.status === 'submitted' },
    { key: 'returned', label: 'Returned', urgent: !admin, has: row => row.status === 'returned' },
    { key: 'approved', label: 'Approved', has: row => row.status === 'approved' },
    { key: 'all', label: 'All', has: () => true },
  ];
  const mine = groups[admin ? 0 : 1];
  const group = groups.find(entry => entry.key === lane) || (latest.some(mine.has) ? mine : groups[3]);
  const visible = view.rows.filter(group.has);
  const windows = [...periodRows].sort((a, b) => WINDOW_ORDER[windowState(a, now)] - WINDOW_ORDER[windowState(b, now)]);
  function openEditor(pathname, params = {}) {
    const search = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(params)) search.set(key, value);
    navigate({ pathname, search: search.toString() });
  }
  const periodFor = row => periodRows.find(period => period.id === row.period_id);
  const canCreate = can('procurement-requests', 'create');
  const canEdit = can('procurement-requests', 'edit');
  const retry = () => { setError(''); reload().catch(e => setError(errorText(e))); };
  const filtered = view.filtering;
  const deciding = inspecting?.status === 'submitted' && admin;
  const canWithdraw = inspecting?.status === 'submitted' && can('procurement-requests', 'delete');
  const canRevise = inspecting && ['returned', 'rejected'].includes(inspecting.status) && canEdit && periodFor(inspecting) && openPeriod(periodFor(inspecting), now);
  const decide = decision => mutate(() => api.post(base + '/requests/' + inspecting.id + '/decision', { decision, remarks: reason }));
  const columns = [
    { key: 'code', label: 'Reference', render: row => <span className="proc-code">{row.code} v{row.revision}</span> },
    { key: 'period', label: 'Period', render: row => periodFor(row)?.name || 'Period' },
    { key: 'items', label: 'Items', render: row => <>{row.lines.slice(0, 2).map(line => line.item_name).join(', ')}{row.lines.length > 2 && <><br/><small className="proc-muted">and {row.lines.length - 2} more</small></>}</> },
    { key: 'value', label: 'Estimated value', numeric: true, render: row => currency(estimate(row)) },
    { key: 'status', label: 'Status', render: row => <StatusBadge dot tone={statusOf('request', row.status).tone}>{statusOf('request', row.status).label}</StatusBadge> },
    { key: 'action', label: admin ? 'Review' : 'Record', render: row => <Button type={admin && row.status === 'submitted' ? 'primary' : 'default'} onClick={() => { setInspecting(row); setReason(''); }}>Details</Button> },
  ];
  return <div className="rq">
    {error && (data ? <Alert persistent type="error" showIcon title={error} closable onClose={() => setError('')}/> : <LoadProblem error={error} onRetry={retry}/>)}
    <Panel title="Requirement periods" extra={<Space wrap><Button onClick={retry}>Refresh</Button>{admin && <Button type="primary" onClick={() => setEditor({ type: 'period' })}>Create period</Button>}</Space>}>
      {!data && !error && <Skeleton active title={false}/>}
      {periodRows.length > 0 && <ul className="rq-windows">{windows.map(period => <WindowRow key={period.id} period={period} now={now} actions={<>
        {admin && <EditButton onClick={() => setEditor({ type: 'period', period })} />}
        {canCreate && openPeriod(period, now) && <Button type="primary" onClick={() => openEditor(newRequirementPath, { period: period.id })}>New requirement</Button>}
      </>}/>)}</ul>}
      {data && !periodRows.length && <EmptyState title="No requirement periods yet" reason={admin ? 'Create a period to let mess staff ask for stock.' : 'An administrator opens a period when requirements are due.'}/>}
    </Panel>
    {data && <Lanes label="Requirement status" value={group.key} onChange={setLane} tabs={groups.map(entry => {
      const inLane = view.rows.filter(entry.has);
      return { key: entry.key, label: entry.label, urgent: entry.urgent, count: inLane.length, caption: inLane.length ? currency(inLane.reduce((sum, row) => sum + estimate(row), 0)) : '' };
    })}/>}
    <Panel title={group.key === 'all' ? 'Requirement history' : group.label} count={data ? visible.length : undefined}>
      <TableFilters view={view} searchLabel="Search requirements" searchPlaceholder="Reference or item"/>
      {data && <PagedTable key={group.key} label="Requirement history" rows={visible} columns={columns}
        detail={row => <ExpandDetail title={`${row.code} v${row.revision}`}><LineList lines={row.lines.map((line, i) => ({ key: line.id ?? i, name: line.item_name, quantity: [line.quantity, line.unit].filter(Boolean).join(' ') }))}/></ExpandDetail>}
        empty={filtered ? 'No matching requirements' : latest.length ? 'No requirements in this group' : 'No requirements yet'}
        emptyReason={filtered ? 'Clear the filters to see the rest.' : latest.length ? 'Choose another group to see the rest.' : admin ? 'Requirements appear here once mess staff submit them.' : 'Requirements you submit appear here with each decision.'}/>}
    </Panel>
    {editor?.type === 'period' && <PeriodEditor catalogue={data?.catalogue || []} period={editor.period} busy={busy} close={() => setEditor(null)}
      save={(payload, id) => mutate(() => id ? api.put(base + '/periods/' + id, payload) : api.post(base + '/periods', payload))}/>}
    {inspecting && <ProcPanel open title={inspecting.code} subtitle={[periodFor(inspecting)?.name, istMonth(periodFor(inspecting)?.target_month)].filter(Boolean).join(', ') || 'Requirement'} width={720} onClose={() => setInspecting(null)}
      footer={deciding || canWithdraw || canRevise ? <div className="proc-panel-actions">
        {canWithdraw && <Button danger type="text" disabled={busy} onClick={() => confirmAction({ action: 'Withdraw', record: inspecting.code, danger: true, confirmLabel: 'Withdraw', className: 'proc-confirm',
          consequence: 'The requirement leaves the approval queue.', onConfirm: () => mutate(() => api.post(base + '/requests/' + inspecting.id + '/withdraw')) })}>Withdraw</Button>}
        {deciding && <><Button danger disabled={busy || !reason.trim()} onClick={() => decide('rejected')}>Reject</Button>
          <Button disabled={busy || !reason.trim()} onClick={() => decide('returned')}>Return</Button>
          <Button type="primary" disabled={busy} onClick={() => decide('approved')}>Approve</Button></>}
        {canRevise && <Button type="primary" onClick={() => openEditor(reviseRequirementPath(inspecting.id))}>Revise and resubmit</Button>}
      </div> : null}>
      <div className="proc-form">
        {error && <Alert persistent type="error" showIcon title={error}/>}
        <RequirementDetail revisions={rows.filter(row => row.code === inspecting.code).sort((a, b) => b.revision - a.revision)}/>
        {deciding && <label htmlFor="decision-reason">Reason
          <Input.TextArea id="decision-reason" rows={3} value={reason} onChange={e => setReason(e.target.value)}/><small>Needed to return or reject. Optional when you approve.</small></label>}
      </div>
    </ProcPanel>}
  </div>;
}
