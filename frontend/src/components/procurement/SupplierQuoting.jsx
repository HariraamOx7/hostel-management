import React, { useEffect, useRef, useState } from 'react';
import { App, Button, Input, InputNumber, Radio, Select, Tabs } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { usePermissions } from '../../context/PermissionContext';
import StatusBadge from '../ui/StatusBadge';
import DataTable from '../ui/DataTable';
import EmptyState from '../ui/EmptyState';
import FactList from '../ui/FactList';
import Panel from '../ui/Panel';
import ActionFooter from './ActionFooter';
import { LineList, LoadingPanel, LoadProblem } from './ProcurementPage';
import { currency, errorText, istDateTime } from './procurementFormat';
import { timeLeft } from './procurementStatus';

const base = '/procurement';
const isOpen = round => round.status === 'published' && +new Date(round.closes_at) > Date.now();
const plural = (count, word) => `${count} ${word}${Number(count) === 1 ? '' : 's'}`;
const basisLabel = value => value === 'per_delivery' ? 'per delivery' : 'per order';
const outcome = round => isOpen(round) ? ['Taking quotations', 'info'] : round.status === 'awarded' ? ['Awarded', 'success']
  : round.status === 'cancelled' ? ['Cancelled', 'danger'] : ['Awaiting award', 'neutral'];

function quoteState(row) {
  if (Number(row.draft_count)) return Number(row.quote_count) ? ['Unsent changes', 'warning'] : ['Draft', 'warning'];
  return Number(row.quote_count) ? ['Submitted', 'success'] : ['Not quoted', 'neutral'];
}

export function SupplierRounds({ quotesOnly }) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [version, setVersion] = useState(0);
  const [tab, setTab] = useState('open');
  const navigate = useNavigate(), location = useLocation();
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api.get(base + '/supplier/opportunities', { signal: controller.signal }).then(res => { if (!controller.signal.aborted) setData(res.data.data); })
      .catch(err => { if (!controller.signal.aborted) setError(errorText(err)); });
    return () => controller.abort();
  }, [version]);
  if (error) return <LoadProblem error={error} onRetry={() => setVersion(n => n + 1)}/>;
  if (!data) return <LoadingPanel label={quotesOnly ? 'Quotations' : 'Requirements'}/>;
  const rows = data.filter(row => !quotesOnly || Number(row.quote_count) || Number(row.draft_count));
  const open = rows.filter(isOpen), closed = rows.filter(row => !isOpen(row)).reverse();
  const to = row => ({ pathname: base + '/opportunities/' + row.id, search: location.search });
  const action = row => {
    const label = !isOpen(row) ? 'View' : Number(row.draft_count) ? 'Continue draft' : Number(row.quote_count) ? 'Revise' : 'Enter rates';
    return <Button type={isOpen(row) && !Number(row.quote_count) ? 'primary' : 'default'} aria-label={label + ' ' + row.code} onClick={() => navigate(to(row))}>{label}</Button>;
  };
  const closes = { key: 'closes', label: 'Closes', render: row => <>{istDateTime(row.closes_at)}
    {isOpen(row) && <><br/><small className={+new Date(row.closes_at) - Date.now() < 86400000 ? 'proc-late' : 'proc-muted'}>{timeLeft(row.closes_at, Date.now())}</small></>}</> };
  const state = { key: 'state', label: 'Your quotation', render: row => { const [label, tone] = quoteState(row); return <StatusBadge dot tone={tone}>{label}</StatusBadge>; } };
  const actions = { key: 'action', label: 'Action', render: action };
  const columns = quotesOnly ? [
    { key: 'code', label: 'Round' },
    { key: 'quote_version', label: 'Version', numeric: true, render: row => row.quote_version || '—' },
    state, closes,
    { key: 'outcome', label: 'Round result', render: row => { const [label, tone] = outcome(row); return <StatusBadge tone={tone}>{label}</StatusBadge>; } },
    actions,
  ] : [
    { key: 'code', label: 'Round' },
    { key: 'item_count', label: 'Items', numeric: true },
    { key: 'inventory_count', label: 'Destinations', numeric: true },
    closes, state, actions,
  ];
  const listed = tab === 'open' ? open : closed;
  return <Panel title={quotesOnly ? 'Quotations' : 'Requirements'} extra={<Button onClick={() => setVersion(n => n + 1)}>Refresh</Button>}>
    <Tabs activeKey={tab} onChange={setTab} items={[{ key: 'open', label: `Open (${open.length})` }, { key: 'closed', label: `Closed (${closed.length})` }]}/>
    <DataTable label={quotesOnly ? 'My quotations' : 'Open requirements'} rows={listed} rowHref={to}
      empty={tab === 'closed' ? 'Nothing has closed yet' : quotesOnly ? 'No open quotations' : 'No open requirements'}
      emptyReason={tab === 'closed' ? undefined : quotesOnly ? 'Quotations you save or submit appear here.' : 'You are told when you are invited to quote.'}
      columns={columns}/>
  </Panel>;
}

export function QuoteEditor({ round, refresh }) {
  const { message } = App.useApp();
  const { can } = usePermissions();
  const latest = round.quotes[0];
  const [lines, setLines] = useState(() => Object.fromEntries((latest?.lines || []).map(row => [row.round_line_id, { ...row, quantity: Number(row.quantity), unit_rate: row.unit_rate == null ? null : Number(row.unit_rate) }])));
  const [terms, setTerms] = useState({ delivery_days: latest?.delivery_days || null, freight: latest?.freight == null ? 0 : Number(latest.freight), freight_basis: latest?.freight_basis || 'per_order', terms: latest?.terms || '' });
  const [review, setReview] = useState(false), [busy, setBusy] = useState(false);
  const key = useRef(null), table = useRef(null);
  const writable = isOpen(round) && can('supplier-quotations', latest?.status === 'submitted' ? 'create' : 'edit');
  const patch = (line, values) => setLines(old => ({ ...old, [line.id]: { ...old[line.id], round_line_id: line.id, ...values } }));
  const done = line => {
    const row = lines[line.id];
    return !!row?.availability && (row.availability === 'unavailable' || (row.quantity > 0 && row.quantity <= Number(line.quantity) && row.unit_rate > 0));
  };
  const remaining = round.lines.filter(line => !done(line)).length;
  const valid = !remaining && terms.delivery_days > 0 && terms.freight >= 0;
  const goods = Object.values(lines).reduce((sum, row) => sum + Number(row.quantity || 0) * Number(row.unit_rate || 0), 0);
  const total = goods + Number(terms.freight || 0);
  const problem = remaining ? `${plural(remaining, 'item')} still to fill in.` : !(terms.delivery_days > 0) ? 'Enter delivery days.' : !(terms.freight >= 0) ? 'Enter the freight, or 0.' : undefined;

  // Enter moves down the rate column, like a spreadsheet.
  function nextRate(event) {
    const inputs = [...table.current.querySelectorAll('input[data-rate]:not(:disabled)')];
    const next = inputs[inputs.indexOf(event.target) + 1];
    if (next) { event.preventDefault(); next.focus(); next.select(); }
  }
  async function save(submit) {
    const body = { ...terms, base_revision: latest?.revision || 0, publication_version: round.publication_version, lines: Object.values(lines) };
    const fingerprint = JSON.stringify(body);
    if (key.current?.fingerprint !== fingerprint) key.current = { fingerprint, key: crypto.randomUUID() };
    setBusy(true);
    try {
      if (submit) await api.post(base + '/rounds/' + round.id + '/quotes', { ...body, submission_key: key.current.key });
      else await api.put(base + '/supplier/opportunities/' + round.id + '/draft', body);
      message.success(submit ? 'Quotation submitted' : 'Draft saved'); refresh();
    } catch (err) { message.error(errorText(err)); } finally { setBusy(false); }
  }

  const submitted = round.quotes.find(row => row.status === 'submitted');
  const strip = !isOpen(round) ? [outcome(round)[0], outcome(round)[1], 'Quotations closed ' + istDateTime(round.closes_at) + ' IST.']
    : [latest?.status === 'draft' ? 'Draft' : submitted ? 'Submitted' : 'Open', latest?.status === 'draft' ? 'warning' : submitted ? 'success' : 'info',
      `${timeLeft(round.closes_at, Date.now())}, on ${istDateTime(round.closes_at)} IST.${submitted ? ` Version ${submitted.revision} is with the admin; you can revise it until then.` : ''}`];
  const showSummary = review || !writable;

  const summary = <>
    <Panel title={review ? 'Check before you submit' : 'Your quotation'}>
      <LineList lines={[...round.lines.map(line => { const row = lines[line.id]; return { key: line.id, name: line.item_name,
        quantity: !row?.availability ? 'Not filled' : row.availability === 'unavailable' ? 'Not supplying' : `${row.quantity} ${line.unit} × ${currency(row.unit_rate)}`,
        amount: currency(Number(row?.quantity || 0) * Number(row?.unit_rate || 0)) }; }), { key: 'freight', name: 'Freight, ' + basisLabel(terms.freight_basis), amount: currency(terms.freight) }]}
        total={{ label: 'Total with one freight charge', amount: currency(total) }}/>
    </Panel>
    <Panel title="Delivery and terms"><FactList items={[{ label: 'Delivery', value: terms.delivery_days ? plural(terms.delivery_days, 'day') : 'Not filled' },
      { label: 'Freight', value: currency(terms.freight) + ' ' + basisLabel(terms.freight_basis) }, { label: 'Terms', value: terms.terms || 'None' }]}/></Panel>
  </>;

  return <div className="proc-stack">
    <div className="proc-danger-row"><p><StatusBadge dot tone={strip[1]}>{strip[0]}</StatusBadge> {strip[2]}{round.instructions && <><br/><strong>Instructions:</strong> {round.instructions}</>}</p></div>
    {!writable && !latest ? <Panel title={round.code}><EmptyState title="No quotation from you" reason={isOpen(round) ? 'Your account cannot send quotations for this round.' : 'The deadline passed before a quotation was sent.'}/></Panel>
      : showSummary ? summary : <>
      <Panel title={round.code} count={round.lines.length}>
        <div className="proc-grid-scroll proc-quote-scroll" ref={table}>
          <table className="proc-grid proc-quote">
            <thead><tr><th scope="col" className="proc-grid-item">Item</th><th scope="col">Needed</th><th scope="col">Can you supply?</th><th scope="col">Quantity</th><th scope="col">Rate (₹)</th><th scope="col" className="proc-quote-amount">Amount</th></tr></thead>
            <tbody>{round.lines.map(line => {
              const value = lines[line.id] || {}, destinations = new Set(line.allocations.map(a => a.inventory_name)).size;
              const supplying = value.availability && value.availability !== 'unavailable';
              return <tr key={line.id}>
                <th scope="row" className="proc-grid-item"><strong>{line.item_name}</strong>{line.specification && <span>{line.specification}</span>}
                  <details className="proc-details"><summary>{plural(destinations, 'destination')}</summary>{line.allocations.map((a, i) => <span key={i}>{a.inventory_name}, {Number(a.quantity)} {line.unit}</span>)}</details></th>
                <td data-label="Needed">{Number(line.quantity)} {line.unit}</td>
                <td data-label="Can you supply?"><Radio.Group optionType="button" aria-label={'Availability of ' + line.item_name} value={value.availability}
                  onChange={e => patch(line, { availability: e.target.value, quantity: e.target.value === 'available' ? Number(line.quantity) : e.target.value === 'unavailable' ? 0 : null })}
                  options={[{ label: 'Can supply', value: 'available' }, { label: 'Part', value: 'partial' }, { label: 'No', value: 'unavailable' }]}/></td>
                <td data-label="Quantity">{value.availability === 'partial'
                  ? <InputNumber aria-label={'Quantity of ' + line.item_name} min={0.01} max={Number(line.quantity) - 0.01} suffix={line.unit} value={value.quantity} onChange={quantity => patch(line, { quantity })}/>
                  : supplying ? `${Number(line.quantity)} ${line.unit}` : '—'}</td>
                <td data-label="Rate (₹)"><InputNumber data-rate aria-label={'Rate for ' + line.item_name} min={0.01} precision={2} suffix={'/ ' + line.unit} controls={false}
                  disabled={!supplying} value={value.unit_rate} onChange={unit_rate => patch(line, { unit_rate })} onPressEnter={nextRate}/></td>
                <td data-label="Amount" className="proc-quote-amount">{supplying && value.unit_rate ? currency(Number(value.quantity || 0) * Number(value.unit_rate)) : '—'}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <p className="proc-muted proc-table-note">Choose “Can supply” to type a rate. Tab moves across a row, Enter moves to the next item’s rate.</p>
      </Panel>
      <Panel title="Delivery and terms"><div className="proc-form proc-quote-terms">
        <label>Freight ₹<InputNumber min={0} precision={2} value={terms.freight} onChange={freight => setTerms(old => ({ ...old, freight }))}/></label>
        <label>Freight basis<Select aria-label="Freight basis" value={terms.freight_basis} onChange={freight_basis => setTerms(old => ({ ...old, freight_basis }))} options={[{ value: 'per_order', label: 'Per order' }, { value: 'per_delivery', label: 'Per delivery' }]}/></label>
        <label>Delivery days<InputNumber min={1} max={365} precision={0} value={terms.delivery_days} onChange={delivery_days => setTerms(old => ({ ...old, delivery_days }))}/></label>
        <label>Commercial terms<Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} placeholder="Payment terms, validity and so on" value={terms.terms} onChange={e => setTerms(old => ({ ...old, terms: e.target.value }))}/></label>
      </div></Panel>
    </>}
    {writable && <ActionFooter summary={`${round.lines.length - remaining} of ${plural(round.lines.length, 'item')} filled, ${currency(total)} with one freight charge`} problem={problem}>
      {review ? <><Button onClick={() => setReview(false)}>Back</Button><Button type="primary" loading={busy} disabled={!valid} onClick={() => save(true)}>Submit quotation</Button></>
        : <><Button loading={busy} disabled={!can('supplier-quotations', 'edit')} onClick={() => save(false)}>Save draft</Button><Button type="primary" disabled={!valid || !can('supplier-quotations', 'create')} onClick={() => setReview(true)}>Review</Button></>}
    </ActionFooter>}
    {round.quotes.length > 0 && <Panel title="Quotation history"><DataTable label="Quotation history" rows={round.quotes} columns={[
      { key: 'revision', label: 'Version' }, { key: 'code', label: 'Reference' },
      { key: 'status', label: 'Status', render: row => <StatusBadge tone={row.status === 'submitted' ? 'success' : 'warning'}>{row.status === 'submitted' ? 'Submitted' : 'Draft'}</StatusBadge> },
    ]}/></Panel>}
  </div>;
}
