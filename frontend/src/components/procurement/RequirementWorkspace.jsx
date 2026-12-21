import React, { useEffect, useRef, useState } from 'react';
import { Button, Card, Checkbox, Form, Input, InputNumber, Modal, Select, Space, Table } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePermissions } from '../../context/PermissionContext';
import api from '../../services/api';
import SidePanel from '../common/SidePanel';
import { currency, errorText } from './procurementFormat';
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
  return <SidePanel open title={period ? 'Edit requirement period' : 'Create requirement period'} onClose={close}
    onOk={() => save({ ...value, target_month: value.target_month + '-01', opens_at: utcTime(value.opens_at), closes_at: utcTime(value.closes_at) }, period?.id)}
    okText="Save period" confirmLoading={busy} okButtonProps={{ disabled: !value.name.trim() || !value.target_month || !value.opens_at || !value.closes_at || value.opens_at >= value.closes_at }}>
    <Form layout="vertical">
      <Form.Item label="Campaign name"><Input value={value.name} onChange={e => change({ name: e.target.value })}/></Form.Item>
      <Form.Item label="Target month"><Input type="month" value={value.target_month} onChange={e => change({ target_month: e.target.value })}/></Form.Item>
      <Form.Item label="Opening time (IST)"><Input type="datetime-local" value={value.opens_at} onChange={e => change({ opens_at: e.target.value })}/></Form.Item>
      <Form.Item label="Closing time (IST)"><Input type="datetime-local" value={value.closes_at} onChange={e => change({ closes_at: e.target.value })}/></Form.Item>
      <Space className="mb-3"><InputNumber aria-label="Deadline extension hours" min={1} precision={0} value={extension} onChange={setExtension}/>
        <Button disabled={!value.closes_at || !extension} onClick={() => change({ closes_at: localTime(+new Date(utcTime(value.closes_at)) + extension * 3600000) })}>Extend deadline (hours)</Button></Space>
      <Form.Item label="Instructions"><Input.TextArea value={value.instructions} onChange={e => change({ instructions: e.target.value })}/></Form.Item>
      <Checkbox checked={value.enabled} onChange={e => change({ enabled: e.target.checked })}>Accept requirements</Checkbox>
      <div className="mt-5"><strong>Authorised catalogue ({value.item_ids.length})</strong></div>
      <Space wrap className="my-3"><Input placeholder="Search catalogue" value={query} onChange={e => setQuery(e.target.value)}/>
        <Select allowClear placeholder="Category" value={category} onChange={setCategory} options={[...new Set(catalogue.map(item => item.category))].map(value => ({ value, label: value }))}/>
        <Button onClick={() => change({ item_ids: catalogue.map(item => item.id) })}>Select all</Button>
        <Button onClick={() => change({ item_ids: [] })}>Clear</Button></Space>
      <div className="grid gap-2">{visible.map(item => <Checkbox key={item.id} checked={value.item_ids.includes(item.id)}
        onChange={e => change({ item_ids: e.target.checked ? [...value.item_ids, item.id] : value.item_ids.filter(id => id !== item.id) })}>
        {item.name} · {item.category} · {item.unit}
      </Checkbox>)}</div>
    </Form>
  </SidePanel>;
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
  return <Space direction="vertical" className="w-full">
    {error && <Alert persistent type="error" showIcon title={error} closable onClose={() => setError('')}/>}
    <Card title="Requirement periods" extra={<Space><Button onClick={() => reload().catch(e => setError(errorText(e)))}>Refresh</Button>{admin && <Button type="primary" onClick={() => setEditor({ type: 'period' })}>Create period</Button>}</Space>} loading={!data && !error}>
      {periodRows.map(period => <div key={period.id} className="flex flex-wrap justify-between items-center gap-2 py-3 border-b border-slate-200">
        <div><strong>{period.name}</strong> <StatusBadge dot tone={statusOf('window', windowState(period, now)).tone}>{statusOf('window', windowState(period, now)).label}</StatusBadge>
          <p>{period.target_month.slice(0, 7)} · {period.item_ids.length} authorised items · Closes {localTime(period.closes_at).replace('T', ' ')} IST</p>
          {openPeriod(period, now) && <small>{timeLeft(period.closes_at, now)}</small>}</div>
        <Space>{admin && <Button onClick={() => setEditor({ type: 'period', period })}>Edit</Button>}
          {canCreate && openPeriod(period, now) && <Button type="primary" onClick={() => openEditor(newRequirementPath, { period: period.id })}>New requirement</Button>}</Space>
      </div>)}
      {data && !periodRows.length && <p>No requirement periods for this inventory.</p>}
    </Card>
    <Card title="Requirement history"><Space wrap className="mb-3"><Input.Search aria-label="Search requirements" placeholder="Reference or item" onChange={e => setFilter(e.target.value)}/>
      <Select aria-label="Status" value={status} onChange={setStatus}
        options={[{ value: 'all', label: 'All statuses' }, ...requestStatuses.filter(value => value !== 'draft').map(value => ({ value, label: statusOf('request', value).label }))]}/></Space>
      <Table rowKey="id" dataSource={visible} scroll={{ x: 760 }} columns={[
        { title: 'Reference', render: (_, row) => row.code.slice(0, 12) + ' · v' + row.revision },
        { title: 'Period', render: (_, row) => periodFor(row)?.name || 'Period' },
        { title: 'Items', render: (_, row) => row.lines.length },
        { title: 'Estimated value', render: (_, row) => currency(row.lines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.estimated_unit_price || 0), 0)) },
        { title: 'Status', render: (_, row) => <StatusBadge dot tone={statusOf('request', row.status).tone}>{statusOf('request', row.status).label}</StatusBadge> },
        { title: 'Action', render: (_, row) => <Button onClick={() => { setInspecting(row); setReason(''); }}>Details</Button> },
      ]}/>
    </Card>
      {editor?.type === 'period' && <PeriodEditor catalogue={data?.catalogue || []} period={editor.period} busy={busy} close={() => setEditor(null)}
      save={(payload, id) => mutate(() => id ? api.put(base + '/periods/' + id, payload) : api.post(base + '/periods', payload))}/>}
    {inspecting && <SidePanel open title="Requirement details" onClose={() => setInspecting(null)} footer={null}>
      {rows.filter(row => row.code === inspecting.code).map(row => <Card key={row.id} size="small" title={'Revision ' + row.revision + ' · ' + statusOf('request', row.status).label} className="mb-3">
        <p>{row.remarks}</p><p>Submitted by #{row.requested_by} · {localTime(row.submitted_at)}</p>
        {row.lines.map(line => <p key={line.id}>{line.item_name} · {line.quantity} {line.unit} · {currency(Number(line.estimated_unit_price || 0) * Number(line.quantity))} {line.remarks && ' · ' + line.remarks}</p>)}
        {row.decision && <Alert persistent title={row.decision.decision + ' by #' + row.decision.decided_by} description={row.decision.remarks}/>}
      </Card>)}
      {inspecting.status === 'submitted' && admin && <Space direction="vertical" className="w-full"><label htmlFor="decision-reason">Reason (required to return or reject)</label><Input.TextArea id="decision-reason" placeholder="Decision reason" value={reason} onChange={e => setReason(e.target.value)}/>
        <Space wrap>{['approved','returned','rejected'].map(decision => <Button key={decision} disabled={busy || (decision !== 'approved' && !reason.trim())}
          type={decision === 'approved' ? 'primary' : 'default'} onClick={() => mutate(() => api.post(base + '/requests/' + inspecting.id + '/decision', { decision, remarks: reason }))}>{decision === 'approved' ? 'Approve' : decision === 'returned' ? 'Return' : 'Reject'}</Button>)}</Space></Space>}
      {inspecting.status === 'submitted' && can('procurement-requests', 'delete') && <Button danger disabled={busy} onClick={() => Modal.confirm({ title: 'Withdraw this requirement?', onOk: () => mutate(() => api.post(base + '/requests/' + inspecting.id + '/withdraw')) })}>Withdraw</Button>}
      {['returned','rejected'].includes(inspecting.status) && canEdit && periodFor(inspecting) && openPeriod(periodFor(inspecting), now) && <Button type="primary" onClick={() => openEditor(reviseRequirementPath(inspecting.id))}>Revise and resubmit</Button>}
    </SidePanel>}
  </Space>;
}
