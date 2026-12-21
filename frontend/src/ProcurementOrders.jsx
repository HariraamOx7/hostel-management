import React, { useState } from 'react';
import { Button, Input, InputNumber, Rate, Select, Tabs } from 'antd';
import { Printer, Search, X } from 'lucide-react';
import SidePanel from './components/common/SidePanel';
import InfoNotice from './components/common/InfoNotice';
import EmptyState from './components/ui/EmptyState';
import FactList from './components/ui/FactList';
import StatusBadge from './components/ui/StatusBadge';
import Stepper from './components/ui/Stepper';
import { billed, dateLabel, due, invoiceId, money, orderTotal, paid, remaining, round, status, sum, today, total } from './procurementData';
import './components/common/OccupancyDrillFilters.css';
import './procurementOrders.css';

// One vocabulary for the whole flow: order, dispatch, receive, pay.
const ORDER_STAGES = { 'To dispatch': 'neutral', Dispatched: 'info', 'Part received': 'warning', Received: 'success' };
const INVOICE_STAGES = { 'Payment due': 'warning', 'Part paid': 'info', Paid: 'success' };
const PAYMENT_MODES = ['NEFT', 'RTGS', 'UPI', 'Cheque / DD'];
const STEPS = [['order', 'Order'], ['dispatch', 'Dispatch'], ['receive', 'Receive'], ['pay', 'Pay']].map(([key, label]) => ({ key, label }));

export function orderStage(order) {
  const state = status(order);
  if (state === 'Open') return order.dispatched ? 'Dispatched' : 'To dispatch';
  return state === 'Partial' ? 'Part received' : state;
}
export const invoiceStage = order => !due(order) ? 'Paid' : paid(order) ? 'Part paid' : 'Payment due';

export function StageBadge({ children }) {
  return <StatusBadge dot tone={ORDER_STAGES[children] || INVOICE_STAGES[children]}>{children}</StatusBadge>;
}

function currentStep(order) {
  const stage = orderStage(order);
  if (stage === 'To dispatch') return 1;
  if (stage !== 'Received') return 2;
  return due(order) ? 3 : 4;
}

// The single most useful thing this role can do with the order now.
function nextAction(order, role) {
  const open = status(order) !== 'Received';
  if (open && role === 'Supplier' && !order.dispatched) return { action: 'Dispatch', label: 'Dispatch', strong: true };
  if (open && role !== 'Supplier') return { action: 'Receive goods', label: 'Receive goods', strong: currentStep(order) > 1 };
  if (role === 'Admin' && due(order) > 0) return { action: 'Record payment', label: 'Record payment', strong: true };
  return billed(order) ? { action: 'Invoice', label: 'View invoice' } : { action: 'Order details', label: 'View order' };
}

function ActionButton({ next, order, reference, inspect }) {
  return <Button className="po-action" {...(next.strong ? { color: 'primary', variant: 'outlined' } : {})}
    aria-label={next.label + ' ' + reference} onClick={() => inspect(next.action, order)}>{next.label}</Button>;
}

function ReferenceCell({ reference, note, label, onOpen }) {
  return <><button type="button" className="po-link" aria-label={label + ' ' + reference} onClick={onOpen}>{reference}</button><small>{note}</small></>;
}

function Delivery({ order }) {
  const done = order.lines.filter(line => !remaining(line)).length;
  return <div className="po-delivery">
    <span className="po-clip" title={order.lines.map(line => line.name).join(', ')}>{order.lines.map(line => line.name).join(', ')}</span>
    <small><progress aria-label={'Delivery progress for ' + order.id} max={order.lines.length}
      value={sum(order.lines.map(line => line.received / line.qty))}/>{done} of {order.lines.length} received</small>
  </div>;
}

/** Real table on laptops, one compact card per record on phones (see procurementOrders.css). */
function RecordTable({ label, className, columns, rows, totals }) {
  const cell = column => [column.numeric && 'ui-numeric', 'po-cell-' + column.key].filter(Boolean).join(' ');
  return <table className={'ui-table po-table ' + className} aria-label={label} role="table">
    <thead role="rowgroup"><tr role="row">{columns.map(column =>
      <th key={column.key} role="columnheader" scope="col" className={cell(column)}>{column.label}</th>)}</tr></thead>
    <tbody role="rowgroup">{rows.map(row => <tr key={row.key || row.id} role="row">{columns.map(column =>
      <td key={column.key} role="cell" className={cell(column)} data-label={column.numeric ? column.label : undefined}>{column.render(row)}</td>)}</tr>)}</tbody>
    <tfoot role="rowgroup"><tr role="row">{columns.map((column, index) =>
      <td key={column.key} role="cell" className={cell(column)} data-label={column.numeric ? column.label : undefined}>{index ? totals[column.key] : 'Total'}</td>)}</tr></tfoot>
  </table>;
}

const noFilters = { search: '', party: 'all', state: 'all' };
function useFilters(rows) {
  const [filters, setFilters] = useState(noFilters);
  const query = filters.search.trim().toLowerCase();
  return {
    filters,
    filtered: query !== '' || filters.party !== 'all' || filters.state !== 'all',
    change: patch => setFilters({ ...filters, ...patch }),
    clear: () => setFilters(noFilters),
    visible: rows.filter(row => row.search.toLowerCase().includes(query)
      && (filters.party === 'all' || row.partyId === filters.party)
      && (filters.state === 'all' || row.state === filters.state)),
  };
}

function Filters({ view, rows, names, partyLabel, stateLabel, states, placeholder, summary }) {
  const { filters, change, clear, filtered } = view;
  const parties = [...new Set(rows.map(row => row.partyId))];
  return <div className="drill-filters po-filters" role="search" aria-label="Filter records">
    <div className="drill-filters-fields">
      <div className="drill-filter drill-filter-search"><span aria-hidden="true">Search</span>
        <Input allowClear aria-label={'Search by ' + placeholder.toLowerCase()} placeholder={placeholder} value={filters.search}
          prefix={<Search size={14} aria-hidden="true"/>} onChange={event => change({ search: event.target.value })}/></div>
      <div className="drill-filter"><span aria-hidden="true">{partyLabel}</span>
        <Select aria-label={partyLabel} value={filters.party} onChange={party => change({ party })}
          options={[{ value: 'all', label: 'All ' + partyLabel.toLowerCase() + 's' }, ...parties.map(id => ({ value: id, label: names[id] }))]}/></div>
      <div className="drill-filter"><span aria-hidden="true">{stateLabel}</span>
        <Select aria-label={stateLabel} value={filters.state} onChange={state => change({ state })}
          options={[{ value: 'all', label: 'All' }, ...states.map(state => ({ value: state, label: state + ' (' + rows.filter(row => row.state === state).length + ')' }))]}/></div>
    </div>
    <div className="drill-filters-summary"><span role="status">{summary}</span>
      {filtered && <Button type="link" size="small" icon={<X size={14} aria-hidden="true"/>} onClick={clear}>Clear filters</Button>}</div>
  </div>;
}

const NoMatches = ({ clear }) => <EmptyState title="No matching records" reason="Try another search or filter."
  action={<Button onClick={clear}>Show all records</Button>}/>;
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
const partyOf = (order, role) => role === 'Supplier' ? order.store : order.vendor;
const partyColumn = (names, role) => ({ key: 'party', label: role === 'Supplier' ? 'Store' : 'Supplier', render: order => <>
  <span className="po-clip" title={names[partyOf(order, role)]}>{names[partyOf(order, role)]}</span>
  {role === 'Admin' && <small className="po-clip" title={names[order.store]}>{names[order.store]}</small>}</> });

export function PurchaseOrders({ orders, names, role, inspect, go }) {
  const rows = orders.map(order => ({ ...order, state: orderStage(order), partyId: partyOf(order, role),
    search: [order.id, order.request, names[order.vendor], names[order.store], ...order.lines.map(line => line.name)].join(' ') }));
  const view = useFilters(rows);
  const { visible } = view;
  if (!rows.length) return <section className="proc-card po-screen"><EmptyState title="No purchase orders yet"
    reason={role === 'Supplier' ? 'Orders appear here when one of your quotations is awarded.' : 'Orders are issued when a quotation round is awarded.'}
    action={role === 'Admin' && <Button type="primary" onClick={() => go('Compare quotations')}>Compare quotations</Button>}/></section>;
  const value = round(sum(visible.map(orderTotal)));
  const pending = round(sum(visible.map(order => sum(order.lines.map(line => remaining(line) * line.rate)))));
  return <section className="proc-card po-screen">
    <Filters view={view} rows={rows} names={names} partyLabel={role === 'Supplier' ? 'Store' : 'Supplier'} stateLabel="Order status"
      states={Object.keys(ORDER_STAGES)} placeholder="Order, request or item"
      summary={<><strong>{plural(visible.length, 'order')}</strong> · {money(pending)} of goods still to {role === 'Supplier' ? 'deliver' : 'receive'}</>}/>
    {visible.length ? <RecordTable label="Purchase orders" className="po-orders" rows={visible} totals={{ amount: money(value) }} columns={[
      { key: 'reference', label: 'Order', render: order => <ReferenceCell reference={order.id} note={dateLabel(order.date)} label="Open order" onOpen={() => inspect('Order details', order)}/> },
      partyColumn(names, role),
      { key: 'items', label: 'Items', render: order => <Delivery order={order}/> },
      { key: 'state', label: 'Status', render: order => <StageBadge>{order.state}</StageBadge> },
      { key: 'amount', label: 'Order value', numeric: true, render: order => <b>{money(orderTotal(order))}</b> },
      { key: 'action', label: 'Next step', render: order => <ActionButton next={nextAction(order, role)} order={order} reference={order.id} inspect={inspect}/> },
    ]}/> : <NoMatches clear={view.clear}/>}
  </section>;
}

function InvoiceList({ orders, names, role, inspect, go }) {
  const rows = orders.filter(billed).map(order => ({ ...order, state: invoiceStage(order), partyId: partyOf(order, role),
    search: [order.id, invoiceId(order), order.request, names[order.vendor], names[order.store], ...order.lines.map(line => line.name), ...order.payments.map(entry => entry.ref)].join(' ') }));
  const view = useFilters(rows);
  const { visible } = view;
  if (!rows.length) return <EmptyState title="No invoices yet" reason="An invoice is created when goods from a purchase order are received."
    action={<Button type="primary" onClick={() => go('Purchase orders')}>Open purchase orders</Button>}/>;
  const add = metric => money(sum(visible.map(metric)));
  const unpaid = visible.filter(due).length;
  return <>
    <Filters view={view} rows={rows} names={names} partyLabel={role === 'Supplier' ? 'Store' : 'Supplier'} stateLabel="Payment status"
      states={Object.keys(INVOICE_STAGES)} placeholder="Invoice, order or item"
      summary={<><strong>{plural(visible.length, 'invoice')}</strong> · {unpaid ? unpaid + ' awaiting payment' : 'nothing to pay'}</>}/>
    {visible.length ? <RecordTable label="Invoices" className="po-invoices" rows={visible}
      totals={{ billed: add(billed), paid: add(paid), amount: add(due) }} columns={[
        { key: 'reference', label: 'Invoice', render: order => <ReferenceCell reference={invoiceId(order)} note={order.id} label="Open invoice" onOpen={() => inspect('Invoice', order)}/> },
        partyColumn(names, role),
        { key: 'state', label: 'Status', render: order => <StageBadge>{order.state}</StageBadge> },
        { key: 'billed', label: 'Invoiced', numeric: true, render: order => money(billed(order)) },
        { key: 'paid', label: 'Paid', numeric: true, render: order => money(paid(order)) },
        { key: 'amount', label: 'Balance', numeric: true, render: order => <b>{money(due(order))}</b> },
        { key: 'action', label: 'Next step', render: order => <ActionButton order={order} reference={invoiceId(order)} inspect={inspect}
          next={role === 'Admin' && due(order) > 0 ? { action: 'Record payment', label: 'Record payment', strong: true } : { action: 'Invoice', label: 'View invoice' }}/> },
      ]}/> : <NoMatches clear={view.clear}/>}
  </>;
}

function PaymentList({ orders, names, role, inspect }) {
  const rows = orders.flatMap(order => order.payments.map(entry => ({ ...entry, order, vendor: order.vendor, store: order.store,
    key: order.id + entry.ref, state: entry.mode, partyId: partyOf(order, role),
    search: [entry.ref, entry.notes, order.id, invoiceId(order), names[order.vendor], names[order.store]].join(' ') })))
    .sort((a, b) => b.date.localeCompare(a.date));
  const view = useFilters(rows);
  const { visible } = view;
  if (!rows.length) return <EmptyState title="No payments yet" reason={role === 'Admin' ? 'Record a payment from an invoice to see it here.' : 'Payments appear here once the administrator records them.'}/>;
  return <>
    <Filters view={view} rows={rows} names={names} partyLabel={role === 'Supplier' ? 'Store' : 'Supplier'} stateLabel="Payment mode"
      states={PAYMENT_MODES} placeholder="Reference or invoice" summary={<strong>{plural(visible.length, 'payment')}</strong>}/>
    {visible.length ? <RecordTable label="Payments" className="po-payments" rows={visible} totals={{ amount: money(sum(visible.map(entry => entry.amount))) }} columns={[
      { key: 'reference', label: 'Reference', render: entry => <><b className="po-clip" title={entry.ref}>{entry.ref}</b><small>{dateLabel(entry.date)}</small></> },
      partyColumn(names, role),
      { key: 'state', label: 'Mode', render: entry => entry.mode },
      { key: 'invoice', label: 'Invoice', render: entry => <button type="button" className="po-link" aria-label={'Open invoice ' + invoiceId(entry.order)}
        onClick={() => inspect('Invoice', entry.order)}>{invoiceId(entry.order)}</button> },
      { key: 'amount', label: 'Amount paid', numeric: true, render: entry => <b>{money(entry.amount)}</b> },
    ]}/> : <NoMatches clear={view.clear}/>}
  </>;
}

export function InvoicesAndPayments(props) {
  return <section className="proc-card po-screen"><Tabs items={[
    { key: 'invoices', label: 'Invoices', children: <InvoiceList {...props}/> },
    { key: 'payments', label: 'Payments', children: <PaymentList {...props}/> },
  ]}/></section>;
}

/** Line items with right-aligned money and the running totals underneath. */
function LineTable({ label, lines, totals }) {
  return <table className="po-lines" aria-label={label}>
    <thead><tr><th scope="col">Item</th><th scope="col">Quantity</th><th scope="col">Amount</th></tr></thead>
    <tbody>{lines.map(line => <tr key={line.id}>
      <td><b>{line.name}</b><small>{money(line.rate)} / {line.unit}</small></td>
      <td>{line.shown} {line.unit}{line.hint && <small>{line.hint}</small>}</td>
      <td>{money(line.shown * line.rate)}</td></tr>)}</tbody>
    <tfoot>{totals.map(([name, value, strong]) => <tr key={name} className={strong ? 'is-strong' : undefined}>
      <th scope="row" colSpan={2}>{name}</th><td>{value}</td></tr>)}</tfoot>
  </table>;
}

function History({ title, empty, children }) {
  return <section className="po-history"><h3>{title}</h3>{children.length ? <ul>{children}</ul> : <p>{empty}</p>}</section>;
}

export function OrderPanel({ action, order, names, role, close, save, inspect }) {
  const [counts, setCounts] = useState(order.lines.map(remaining));
  const [note, setNote] = useState('');
  const [rating, setRating] = useState(0);
  const balance = due(order);
  const [payment, setPayment] = useState({ amount: balance, date: today, mode: 'NEFT', ref: '', notes: '' });
  const receiving = action === 'Receive goods';
  const paying = action === 'Record payment';
  const invoice = action === 'Invoice';
  const dispatch = action === 'Dispatch';
  const details = action === 'Order details';
  const reference = payment.ref.trim();
  const duplicate = order.payments.some(entry => entry.ref === reference);
  const wrongAmount = !(payment.amount > 0) || payment.amount > balance;
  const badCount = (qty, index) => qty == null || qty < 0 || qty > remaining(order.lines[index]);
  // First thing that still blocks the confirm button, in plain words.
  const problem = receiving ? counts.some(badCount) ? 'Enter a quantity for every item, or 0 if none arrived.' : !counts.some(Boolean) && 'Enter at least one accepted quantity.'
    : paying && (wrongAmount ? 'Enter an amount up to ' + money(balance) + '.' : !payment.date ? 'Choose the payment date.'
      : !reference ? 'Enter the payment reference to continue.' : duplicate && 'Use a reference that is not already on this invoice.');
  const received = () => order.lines.map((line, index) => ({ ...line, received: round(line.received + (counts[index] || 0)) }));
  const changePayment = patch => setPayment({ ...payment, ...patch });

  function confirm() {
    if (paying) save({ ...order, payments: [...order.payments, { ...payment, ref: reference }] });
    if (dispatch) save({ ...order, dispatched: true });
    if (receiving) save({ ...order, lines: received(), receipts: [...order.receipts, { counts, note, rating, date: today }] });
  }

  const next = nextAction(order, role);
  const canPay = role === 'Admin' && balance > 0;
  const viewing = details
    ? <>{billed(order) > 0 && next.action !== 'Invoice' && <Button onClick={() => inspect('Invoice', order)}>View invoice</Button>}
      {next.action !== 'Order details' && <Button type={next.strong ? 'primary' : 'default'} onClick={() => inspect(next.action, order)}>{next.label}</Button>}</>
    : <><Button onClick={() => inspect('Order details', order)}>View order</Button>
      {canPay && <Button type="primary" onClick={() => inspect('Record payment', order)}>Record payment</Button>}</>;
  const footer = details || invoice ? viewing : <>
    {problem && <span className="po-problem" role="status">{problem}</span>}
    <Button onClick={close}>Cancel</Button>
    <Button type="primary" disabled={Boolean(problem)} onClick={confirm}>{paying ? 'Save payment' : dispatch ? 'Confirm dispatch' : 'Confirm receipt'}</Button>
  </>;
  const heading = details ? 'Purchase order ' + order.id : invoice ? 'Invoice ' + invoiceId(order)
    : action + ' · ' + (paying ? invoiceId(order) : order.id);
  const invoiced = order.lines.filter(line => line.received).map(line => ({ ...line, shown: line.received }));
  const freight = ['Freight', money(order.freight)];

  return <SidePanel open title={heading} onClose={close} footer={footer}
    extra={(details || invoice) && <Button icon={<Printer size={16} aria-hidden="true"/>} onClick={() => window.print()}>Print / Save PDF</Button>}>
    <div className="po-panel">
      <Stepper steps={STEPS} current={currentStep(order)} label="Order progress"/>
      {(details || invoice) && <div className="po-state"><StageBadge>{invoice ? invoiceStage(order) : orderStage(order)}</StageBadge></div>}
      <FactList items={[
        { label: 'Supplier', value: names[order.vendor] }, { label: 'Deliver to', value: names[order.store] },
        ...(details || invoice ? [{ label: invoice ? 'Purchase order' : 'Request', value: invoice ? order.id : order.request },
          { label: 'Order date', value: dateLabel(order.date) }, { label: 'Terms', value: order.terms || '—' },
          ...(order.days ? [{ label: 'Delivery time', value: plural(order.days, 'day') }] : [])] : []),
      ]}/>

      {details && <>
        <LineTable label="Ordered items" lines={order.lines.map(line => ({ ...line, shown: line.qty, hint: line.received + ' received' }))}
          totals={[['Items', money(total(order.lines))], freight, ['Order total', money(orderTotal(order)), true]]}/>
        <History title="Receipts" empty={billed(order) ? 'No receipt notes were recorded for the quantities above.' : 'No goods received yet.'}>{order.receipts.map((receipt, index) => <li key={index}>
          <div><b>Receipt {index + 1}</b><small>{dateLabel(receipt.date)}{receipt.rating ? ' · Rated ' + receipt.rating + ' / 5' : ''}</small>{receipt.note && <small>{receipt.note}</small>}</div>
          <span>{receipt.counts.map((qty, i) => qty ? order.lines[i].name + ' ' + qty + ' ' + order.lines[i].unit : '').filter(Boolean).join(', ')}</span></li>)}</History>
      </>}

      {invoice && <>
        <LineTable label="Invoiced items" lines={invoiced} totals={[['Items', money(total(invoiced.map(line => ({ ...line, qty: line.received }))))], freight,
          ['Invoice total', money(billed(order))], ['Paid', money(paid(order))], ['Balance due', money(balance), true]]}/>
        {status(order) !== 'Received' && <InfoNotice size="compact" closeLabel="Dismiss invoice note">This invoice covers goods received so far. It grows as the rest of {order.id} arrives.</InfoNotice>}
        <History title="Payments" empty="No payments recorded yet.">{order.payments.map(entry => <li key={entry.ref}>
          <div><b>{entry.ref}</b><small>{dateLabel(entry.date)} · {entry.mode}</small>{entry.notes && <small>{entry.notes}</small>}</div><b>{money(entry.amount)}</b></li>)}</History>
      </>}

      {dispatch && <>
        <LineTable label="Items to dispatch" lines={order.lines.filter(remaining).map(line => ({ ...line, shown: remaining(line) }))}
          totals={[['Dispatch value', money(sum(order.lines.map(line => remaining(line) * line.rate))), true]]}/>
        <InfoNotice size="compact" closeLabel="Dismiss dispatch note">The store is notified that these goods are on the way.</InfoNotice>
      </>}

      {receiving && <>
        <div className="po-box"><table className="po-lines po-receive" aria-label="Goods to receive">
          <thead><tr><th scope="col">Item</th><th scope="col">Still due</th><th scope="col">Accepted now</th><th scope="col" className="po-wide-only">Amount</th></tr></thead>
          <tbody>{order.lines.map((line, index) => <tr key={line.id}>
            <td><b>{line.name}</b><small>{line.received} of {line.qty} {line.unit} received</small></td>
            <td>{remaining(line) ? remaining(line) + ' ' + line.unit : '—'}</td>
            <td>{remaining(line) > 0 ? <InputNumber aria-label={line.name + ' accepted now'} suffix={line.unit} min={0} max={remaining(line)} precision={2}
              formatter={(value, { userTyping, input }) => userTyping ? input : String(value ?? '').replace(/\.00$/, '')}
              status={badCount(counts[index], index) ? 'error' : undefined} value={counts[index]}
              onChange={value => setCounts(counts.map((old, i) => i === index ? value : old))}/> : 'Complete'}</td>
            <td className="po-wide-only">{money((counts[index] || 0) * line.rate)}</td></tr>)}</tbody>
        </table>
        <div className="po-box-total"><div><b>Added to invoice</b><small>Only accepted quantities enter stock. The rest stays due.</small></div>
          <strong>{money(billed({ ...order, lines: received() }) - billed(order))}</strong></div></div>
        <div className="po-box po-feedback">
          <div className="po-rating"><span id="po-rating">Supplier rating <small>Optional</small></span><Rate aria-labelledby="po-rating" value={rating} onChange={setRating}/></div>
          <label className="po-field"><span>Delivery notes or discrepancies</span><Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }}
            placeholder="Short, damaged or wrong items" value={note} onChange={event => setNote(event.target.value)}/></label>
        </div>
      </>}

      {paying && <>
        <dl className="po-balance"><div><dt>Invoice total</dt><dd>{money(billed(order))}</dd></div>
          <div><dt>Already paid</dt><dd>{money(paid(order))}</dd></div>
          <div className="is-strong"><dt>Balance due</dt><dd>{money(balance)}</dd></div></dl>
        <div className="po-form">
          <div className="po-field is-wide"><label htmlFor="po-amount">Amount to pay *</label>
            <div className="po-amount"><InputNumber id="po-amount" prefix="₹" min={0} precision={2} value={payment.amount} status={wrongAmount ? 'error' : undefined}
              onChange={amount => changePayment({ amount })}/>
              <div role="group" aria-label="Share of balance">{[30, 50, 70, 100].map(percent => {
                const share = round(balance * percent / 100);
                return <Button key={percent} aria-pressed={payment.amount === share} onClick={() => changePayment({ amount: share })}>{percent === 100 ? 'Full' : percent + '%'}</Button>;
              })}</div></div>
            <small>{wrongAmount ? 'Enter an amount up to ' + money(balance) + '.' : <>Balance after payment <b>{money(balance - payment.amount)}</b></>}</small></div>
          <label className="po-field"><span>Payment date *</span><Input type="date" value={payment.date} onChange={event => changePayment({ date: event.target.value })}/></label>
          <div className="po-field"><span aria-hidden="true">Payment mode</span><Select aria-label="Payment mode" value={payment.mode}
            options={PAYMENT_MODES.map(value => ({ value, label: value }))} onChange={mode => changePayment({ mode })}/></div>
          <div className="po-field is-wide"><label htmlFor="po-ref">Payment reference *</label>
            <Input id="po-ref" placeholder="Bank, UPI or cheque number" aria-describedby="po-ref-help" aria-invalid={duplicate} status={duplicate ? 'error' : undefined}
              value={payment.ref} onChange={event => changePayment({ ref: event.target.value })}/>
            <small id="po-ref-help">{duplicate ? 'This reference is already recorded on this invoice.' : 'Must be unique for this invoice.'}</small></div>
          <label className="po-field is-wide"><span>Remarks (optional)</span><Input value={payment.notes} onChange={event => changePayment({ notes: event.target.value })}/></label>
        </div>
      </>}
    </div>
  </SidePanel>;
}
