import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, InputNumber, Select, Skeleton } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePermissions } from '../../context/PermissionContext';
import api from '../../services/api';
import Alert from '../common/WorkspaceAlert';
import DataTable from '../ui/DataTable';
import EmptyState from '../ui/EmptyState';
import FactList from '../ui/FactList';
import ActionFooter from './ActionFooter';
import './RequestEditorPage.css';
import { currency, errorText } from './procurementFormat';
import { requirementsPath, suggestedItems } from './procurementRoutes';
import { timeLeft, windowState } from './procurementStatus';

const draftKey = (inventoryId, periodId) => `procurement-request-draft:${inventoryId}:${periodId}`;
const readDraft = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const writeDraft = (key, value) => { try { value ? localStorage.setItem(key, JSON.stringify(value)) : localStorage.removeItem(key); } catch { /* Storage may be unavailable. */ } };

// Suggestion = expected usage less usable stock and confirmed inbound. Needs both inputs.
export function suggestedQuantity(item, inputs = {}) {
  const inbound = item.inbound ?? inputs.inbound;
  if (inputs.expected == null || inbound == null) return null;
  return Math.max(0, Math.round((Number(inputs.expected) - Number(item.stock) - Number(inbound)) * 100) / 100);
}

/** Full-page editor for a new requirement or the revision of a returned or rejected one. */
export default function RequestEditorPage({ inventoryId, requestId, onSaved }) {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const location = useLocation();
  const revising = requestId != null;
  const base = '/procurement/inventories/' + inventoryId;
  const periodParam = Number(new URLSearchParams(location.search).get('period'));
  const [data, setData] = useState(null);
  const [revision, setRevision] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [lines, setLines] = useState([]);
  const [remarks, setRemarks] = useState('');
  const [forecast, setForecast] = useState({});
  const [review, setReview] = useState(false);
  const [category, setCategory] = useState(null);
  const [restored, setRestored] = useState(false);
  const [prefill, setPrefill] = useState(null);
  const submission = useRef(null);
  const loaded = useRef(false);

  useEffect(() => {
    let live = true;
    Promise.all([api.get(base + '/periods'), api.get(base + '/requests')]).then(([p, r]) => {
      if (!live) return;
      setData(p.data.data);
      if (revising) setRevision(r.data.data.find(row => row.id === requestId) || null);
      setNow(Date.now());
    }).catch(failure => live && setLoadError(errorText(failure)));
    return () => { live = false; };
  }, [base, requestId, revising]);

  const suggested = useMemo(() => suggestedItems(location.search), [location.search]);
  const period = useMemo(() => {
    if (revising || periodParam) return data?.periods.find(row => row.id === (revising ? revision?.period_id : periodParam));
    if (!suggested.size) return undefined;
    // Coming from stock suggestions: take the open period that allows most of those items.
    const allowed = row => row.item_ids.filter(id => suggested.has(id)).length;
    return data?.periods.filter(row => ['open', 'closing'].includes(windowState(row, Date.now()))).sort((a, b) => allowed(b) - allowed(a))[0];
  }, [data, revising, revision, periodParam, suggested]);
  const available = useMemo(() => period ? data.catalogue.filter(item => period.item_ids.includes(item.id)) : [], [data, period]);
  const key = period && !revising ? draftKey(inventoryId, period.id) : null;
  const missing = revising && revision?.lines.some(line => !available.some(item => item.id === line.item_id && item.unit_id === line.unit_id));

  // Start from the revision being revised, or from an unsent draft kept on this device.
  useEffect(() => {
    if (!period || loaded.current) return;
    if (revising && !revision) return;
    loaded.current = true;
    if (revising) {
      setLines(revision.lines.filter(line => available.some(item => item.id === line.item_id && item.unit_id === line.unit_id))
        .map(line => ({ item_id: line.item_id, unit_id: line.unit_id, quantity: Number(line.quantity), remarks: line.remarks || '' })));
      setRemarks(revision.remarks || '');
      return;
    }
    const saved = readDraft(key);
    const usable = (saved?.lines || []).filter(line => available.some(item => item.id === line.item_id && item.unit_id === line.unit_id));
    const next = [...usable];
    if (suggested.size) {
      const result = { added: 0, onTheWay: 0, notAllowed: 0, kept: 0 };
      for (const [id, wanted] of suggested) {
        const item = available.find(row => row.id === id);
        if (!item) { result.notAllowed += 1; continue; }
        if (next.some(line => line.item_id === id)) { result.kept += 1; continue; }
        const quantity = Math.round((wanted - Number(item.inbound || 0)) * 100) / 100;
        if (quantity <= 0) { result.onTheWay += 1; continue; }
        next.push({ item_id: id, unit_id: item.unit_id, quantity, remarks: '' });
        result.added += 1;
      }
      setPrefill(result);
    }
    if (next.length) { setLines(next); setRemarks(saved?.remarks || ''); }
    if (usable.length) setRestored(true);
  }, [period, revision, revising, available, key, suggested]);

  useEffect(() => {
    if (!key || !loaded.current) return;
    writeDraft(key, lines.length || remarks ? { lines, remarks } : null);
  }, [key, lines, remarks]);

  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), 60000);
    return () => clearTimeout(timer);
  }, [now]);

  const leave = () => {
    const next = new URLSearchParams(location.search);
    next.delete('period');
    next.delete('items');
    navigate({ pathname: requirementsPath, search: next.toString() });
  };
  const itemOf = id => available.find(item => item.id === id);
  const change = (id, patch) => { submission.current = null; setLines(old => old.map(line => line.item_id === id ? { ...line, ...patch } : line)); };
  const choose = ids => { submission.current = null; setLines(old => ids.map(id => old.find(line => line.item_id === id) ||
    { item_id: id, unit_id: itemOf(id).unit_id, quantity: null, remarks: '' })); };
  const total = lines.reduce((sum, line) => sum + Number(itemOf(line.item_id)?.unit_price || 0) * Number(line.quantity || 0), 0);
  const problem = !lines.length ? 'Add at least one item.' : lines.some(line => !(line.quantity > 0)) ? 'Enter a quantity for every item.' : '';
  const payload = { period_id: period?.id, remarks, lines: lines.map(({ item_id, unit_id, quantity, remarks: note }) => ({ item_id, unit_id, quantity, remarks: note })) };

  async function submit() {
    const fingerprint = JSON.stringify(payload);
    if (submission.current?.fingerprint !== fingerprint) submission.current = { fingerprint, key: crypto.randomUUID() };
    setBusy(true); setError('');
    try {
      await api.post(base + '/requests' + (revising ? '/' + requestId + '/revise' : ''), { ...payload, submission_key: submission.current.key });
      if (key) writeDraft(key, null);
      loaded.current = false;
      onSaved?.();
      leave();
    } catch (failure) { setError(errorText(failure)); setReview(false); }
    finally { setBusy(false); }
  }

  if (!can('procurement-requests', revising ? 'edit' : 'create')) {
    return <EmptyState title="You cannot raise requirements" reason="Ask an administrator for requirement access on this inventory."/>;
  }
  if (loadError) return <EmptyState title={loadError} action={<Button onClick={() => window.location.reload()}>Retry</Button>}/>;
  if (!data) return <Skeleton active/>;
  if (revising && !revision) return <EmptyState title="This requirement was not found" action={<Button onClick={leave}>Back to requirements</Button>}/>;
  if (!period) return <EmptyState title={suggested.size && !periodParam ? 'No requirement period is open' : 'Choose an open requirement period'}
    reason={suggested.size && !periodParam ? 'Ask an administrator to open one, then request these items again.' : undefined} action={<Button onClick={leave}>Back to requirements</Button>}/>;
  const state = windowState(period, now);
  if (!['open', 'closing'].includes(state)) {
    return <EmptyState title={`${period.name} is not accepting requirements`}
      reason="The window has closed or is not open yet. Ask an administrator to extend it." action={<Button onClick={leave}>Back to requirements</Button>}/>;
  }
  if (revising && !['returned', 'rejected'].includes(revision.status)) {
    return <EmptyState title="This requirement can no longer be revised" action={<Button onClick={leave}>Back to requirements</Button>}/>;
  }

  const categories = [...new Set(available.map(item => item.category))];
  const options = available.filter(item => !category || item.category === category)
    .map(item => ({ value: item.id, label: `${item.name} (${item.unit})` }));
  const reviewColumns = [
    { key: 'name', label: 'Item', render: row => <><strong>{row.item.name}</strong><br/><small>{row.item.category}</small></> },
    { key: 'quantity', label: 'Quantity', numeric: true, render: row => `${row.quantity} ${row.item.unit}` },
    { key: 'estimate', label: 'Estimated', numeric: true, render: row => row.item.unit_price == null ? 'Unavailable' : currency(row.item.unit_price * row.quantity) },
    { key: 'remarks', label: 'Remarks', render: row => row.remarks || '—' },
  ];
  const rows = lines.map(line => ({ ...line, id: line.item_id, item: itemOf(line.item_id) }));
  const editColumns = [
    { key: 'name', label: 'Item', render: row => <><strong>{row.item.name}</strong><br/><small>{row.item.category}, {row.item.unit_price == null ? 'Estimate unavailable' : `${currency(row.item.unit_price)} / ${row.item.unit}`}</small></> },
    { key: 'stock', label: 'In stock', numeric: true, render: row => `${Number(row.item.stock)} ${row.item.unit}` },
    { key: 'usage', label: 'Expected usage', numeric: true, render: row => <InputNumber aria-label={`${row.item.name} expected usage`} min={0} placeholder="Optional" value={forecast[row.id]?.expected}
      onChange={expected => setForecast(old => ({ ...old, [row.id]: { ...old[row.id], expected } }))}/> },
    { key: 'inbound', label: 'On the way', numeric: true, render: row => row.item.inbound != null ? `${row.item.inbound} ${row.item.unit}` : <InputNumber aria-label={`${row.item.name} confirmed inbound`} min={0} placeholder="Optional" value={forecast[row.id]?.inbound}
      onChange={inbound => setForecast(old => ({ ...old, [row.id]: { ...old[row.id], inbound } }))}/> },
    { key: 'quantity', label: 'Required', numeric: true, render: row => {
      const suggestion = suggestedQuantity(row.item, forecast[row.id]);
      return <div className="proc-editor-qty"><InputNumber aria-label={`${row.item.name} required (${row.item.unit})`} min={0.01} precision={2} suffix={row.item.unit}
        status={row.quantity > 0 ? undefined : 'error'} value={row.quantity} onChange={quantity => change(row.id, { quantity })}/>
        {suggestion != null && <Button size="small" type="link" onClick={() => change(row.id, { quantity: suggestion || null })}>Use {suggestion}</Button>}</div>;
    } },
    { key: 'remarks', label: 'Remarks', render: row => <Input aria-label={`${row.item.name} remarks`} placeholder="Optional" value={row.remarks} onChange={event => change(row.id, { remarks: event.target.value })}/> },
    { key: 'remove', label: 'Remove', render: row => <Button type="text" danger aria-label={`Remove ${row.item.name}`} onClick={() => choose(lines.filter(line => line.item_id !== row.id).map(line => line.item_id))}>Remove</Button> },
  ];

  return <div className="proc-editor">
    {error && <Alert persistent type="error" showIcon title={error} closable onClose={() => setError('')}/>}
    <Alert persistent type="info" showIcon title={`${period.name}. ${timeLeft(period.closes_at, now)}`}
      description={period.instructions || 'Choose authorised items for this requirement.'}/>
    {restored && !review && <Alert persistent type="info" showIcon title="Restored your unsent draft from this device."
      action={<Button size="small" onClick={() => { setLines([]); setRemarks(''); setRestored(false); submission.current = null; }}>Discard draft</Button>}/>}
    {prefill && !review && <Alert persistent type={prefill.added ? 'success' : 'warning'} showIcon
      title={prefill.added ? `${prefill.added} suggested ${prefill.added === 1 ? 'item' : 'items'} added. Check the quantities before submitting.` : 'No suggested items were added.'}
      description={[prefill.added && 'Quantities already on the way are subtracted.',
        prefill.kept && `${prefill.kept} already in your draft kept as entered.`,
        prefill.onTheWay && `${prefill.onTheWay} left out: enough is on the way.`,
        prefill.notAllowed && `${prefill.notAllowed} left out: not allowed in this period.`].filter(Boolean).join(' ')}/>}
    {missing && <Alert persistent type="warning" showIcon title="Some previous items or units changed and were removed. Review the current catalogue before submitting."/>}
    {review ? <>
      <h2>Review before submitting</h2>
      <FactList items={[{ label: 'Period', value: period.name }, { label: 'Items', value: lines.length },
        { label: 'Estimated total', value: currency(total) }, { label: 'Justification', value: remarks || '—' }]}/>
      <DataTable label="Requirement items" columns={reviewColumns} rows={rows}/>
    </> : <>
      <div className="proc-editor-tools" role="group" aria-label="Add items">
        <Select aria-label="Category" allowClear placeholder="All categories" value={category} onChange={setCategory}
          options={categories.map(value => ({ value, label: value }))} style={{ minWidth: 180 }}/>
        <Select mode="multiple" showSearch optionFilterProp="label" aria-label="Search and add items" placeholder="Search and add items"
          style={{ flex: '1 1 260px', minWidth: 220 }} maxTagCount="responsive" value={lines.map(line => line.item_id)}
          onChange={choose} options={options}/>
        <Button onClick={() => choose(available.map(item => item.id))}>Add all</Button>
        {lines.length > 0 && <Button onClick={() => choose([])}>Clear</Button>}
      </div>
      {lines.length ? <DataTable label="Requirement items" columns={editColumns} rows={rows}/>
        : <EmptyState title="No items added yet" reason="Search above, or add every authorised item and remove the ones you do not need."/>}
      <label className="proc-editor-note" htmlFor="request-justification">Justification (optional)</label>
      <Input.TextArea id="request-justification" autoSize={{ minRows: 2, maxRows: 6 }} value={remarks}
        placeholder="Why this quantity is needed" onChange={event => { submission.current = null; setRemarks(event.target.value); }}/>
    </>}
    <ActionFooter summary={`${lines.length} ${lines.length === 1 ? 'item' : 'items'}, estimated ${currency(total)}`} problem={problem}>
      {review
        ? <><Button disabled={busy} onClick={() => setReview(false)}>Back to editing</Button>
          <Button key="submit" type="primary" loading={busy} onClick={submit}>Submit requirement</Button></>
        : <><Button onClick={leave}>Cancel</Button>
          <Button key="review" type="primary" disabled={Boolean(problem)} onClick={() => setReview(true)}>Review request</Button></>}
    </ActionFooter>
  </div>;
}
