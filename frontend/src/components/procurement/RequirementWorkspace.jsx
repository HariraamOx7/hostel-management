import React, { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Form, Input, InputNumber, Select, Skeleton, Space } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePermissions } from '../../context/PermissionContext';
import api from '../../services/api';
import ProcPanel from './ProcPanel';
import confirmAction from '../common/confirmAction';
import EmptyState from '../ui/EmptyState';
import Panel from '../ui/Panel';
import { LoadProblem, PagedTable } from './ProcurementPage';
import RequirementDetail, { estimate } from './RequirementDetail';
import { currency, errorText, istDateTime, istMonth } from './procurementFormat';
import { newRequirementPath, reviseRequirementPath } from './procurementRoutes';
import Alert from '../common/WorkspaceAlert';
import StatusBadge from '../ui/StatusBadge';
import { refreshDelay, requestStatuses, statusOf, timeLeft, windowState } from './procurementStatus';

const localTime = value => value ? new Date(+new Date(value) + 330 * 60000).toISOString().slice(0, 16) : '';
const utcTime = value => new Date(value + ':00+05:30').toISOString();
const blankPeriod = { name: '', target_month: '', opens_at: '', closes_at: '', instructions: '', enabled: false, item_ids: [] };
const openPeriod = (period, now) => ['open', 'closing'].includes(windowState(period, now));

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
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('all');
  const [now, setNow] = useState(Date.now());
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
  const visible = latest.filter(row => (status === 'all' || row.status === status) && [row.code, row.remarks, ...row.lines.map(item => item.item_name)].join(' ').toLowerCase().includes(filter.toLowerCase()));
  function openEditor(pathname, params = {}) {
    const search = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(params)) search.set(key, value);
    navigate({ pathname, search: search.toString() });
  }
  const periodFor = row => periodRows.find(period => period.id === row.period_id);
  const canCreate = can('procurement-requests', 'create');
  const canEdit = can('procurement-requests', 'edit');
  const retry = () => { setError(''); reload().catch(e => setError(errorText(e))); };
  const filtered = Boolean(filter) || status !== 'all';
  const deciding = inspecting?.status === 'submitted' && admin;
  const canWithdraw = inspecting?.status === 'submitted' && can('procurement-requests', 'delete');
  const canRevise = inspecting && ['returned', 'rejected'].includes(inspecting.status) && canEdit && periodFor(inspecting) && openPeriod(periodFor(inspecting), now);
  const decide = decision => mutate(() => api.post(base + '/requests/' + inspecting.id + '/decision', { decision, remarks: reason }));
  const columns = [
    { key: 'code', label: 'Reference', render: row => <span className="proc-code">{row.code} v{row.revision}</span> },
    { key: 'period', label: 'Period', render: row => periodFor(row)?.name || 'Period' },
    { key: 'items', label: 'Items', numeric: true, render: row => row.lines.length },
    { key: 'value', label: 'Estimated value', numeric: true, render: row => currency(estimate(row)) },
    { key: 'status', label: 'Status', render: row => <StatusBadge dot tone={statusOf('request', row.status).tone}>{statusOf('request', row.status).label}</StatusBadge> },
    { key: 'action', label: admin ? 'Review' : 'Record', render: row => <Button type={admin && row.status === 'submitted' ? 'primary' : 'default'} onClick={() => { setInspecting(row); setReason(''); }}>Details</Button> },
  ];
  return <>
    {error && (data ? <Alert persistent type="error" showIcon title={error} closable onClose={() => setError('')}/> : <LoadProblem error={error} onRetry={retry}/>)}
    <Panel title="Requirement periods" extra={<Space wrap><Button onClick={retry}>Refresh</Button>{admin && <Button type="primary" onClick={() => setEditor({ type: 'period' })}>Create period</Button>}</Space>}>
      {!data && !error && <Skeleton active title={false}/>}
      {periodRows.length > 0 && <ul className="proc-records">{periodRows.map(period => { const state = statusOf('window', windowState(period, now)); return <li key={period.id}>
        <div className="proc-record-main">
          <h3>{period.name} <StatusBadge dot tone={state.tone}>{state.label}</StatusBadge></h3>
          <p>For {istMonth(period.target_month)}, {period.item_ids.length} authorised items</p>
          <p>{openPeriod(period, now) && <><strong>{timeLeft(period.closes_at, now)}</strong> </>}<time dateTime={period.closes_at}>{istDateTime(period.closes_at)} IST</time></p>
        </div>
        <div className="proc-record-actions">{admin && <Button onClick={() => setEditor({ type: 'period', period })}>Edit</Button>}
          {canCreate && openPeriod(period, now) && <Button type={admin ? 'default' : 'primary'} onClick={() => openEditor(newRequirementPath, { period: period.id })}>New requirement</Button>}</div>
      </li>; })}</ul>}
      {data && !periodRows.length && <EmptyState title="No requirement periods yet" reason={admin ? 'Create a period to let mess staff ask for stock.' : 'An administrator opens a period when requirements are due.'}/>}
    </Panel>
    <Panel title="Requirement history" count={data ? visible.length : undefined}>
      <div className="proc-toolbar">
        <label>Search<Input.Search aria-label="Search requirements" allowClear placeholder="Reference or item" onChange={e => setFilter(e.target.value)}/></label>
        <label>Status<Select aria-label="Status" value={status} onChange={setStatus}
          options={[{ value: 'all', label: 'All statuses' }, ...requestStatuses.filter(value => value !== 'draft').map(value => ({ value, label: statusOf('request', value).label }))]}/></label>
      </div>
      {data && <PagedTable label="Requirement history" rows={visible} columns={columns}
        empty={filtered ? 'No matching requirements' : 'No requirements yet'}
        emptyReason={filtered ? 'Clear the search or choose all statuses.' : admin ? 'Requirements appear here once mess staff submit them.' : 'Requirements you submit appear here with each decision.'}/>}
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
  </>;
}
