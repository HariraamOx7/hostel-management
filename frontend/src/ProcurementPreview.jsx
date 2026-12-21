import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App, Button, ConfigProvider, Empty, Input, InputNumber, Select } from 'antd';
import { ChevronRight, Search, LayoutDashboard, Truck, FileText, ArrowLeft } from 'lucide-react';
import { ArrowRight, Check, ClipboardList, Columns3, PackageCheck, ReceiptText, RotateCcw, Store, Warehouse } from 'lucide-react';
import './index.css';
import './theme/tokens.css';
import { applyDesignTokens } from './theme/tokens';
import workspaceTheme from './theme/workspaceTheme';
import WorkspaceContextHeader from './components/common/WorkspaceContextHeader';
import SidePanel from './components/common/SidePanel';
import StatusBadge from './components/ui/StatusBadge';
import './procurement.css';
import ProcurementFlow from './ProcurementFlow';

const suppliers = ['Kaveri Traders', 'Sri Foods', 'Delta Agencies'];
const goods = [
  { name: 'Ponni rice', unit: 'kg', stock: 15, qty: 100, prices: [52, 50, 54] },
  { name: 'Toor dal', unit: 'kg', stock: 8, qty: 20, prices: [100, null, 105] },
  { name: 'Sunflower oil', unit: 'L', stock: 12, qty: 30, prices: [144, 142, 138] },
  { name: 'Sugar', unit: 'kg', stock: 10, qty: 25, prices: [44, 46, 45] },
  { name: 'Wheat flour', unit: 'kg', stock: 22, qty: 40, prices: [38, 37, 40] },
];
const pages = [
  ['Requirements', ClipboardList], ['Compare quotations', Columns3],
  ['Purchase orders', PackageCheck], ['Invoices & payments', ReceiptText], ['Stock', Warehouse],
];
const money = value => '₹' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const sum = values => values.reduce((total, value) => total + value, 0);
const lowest = item => Math.min(...item.prices.filter(price => price !== null));
const best = items => items.map(item => item.prices.indexOf(lowest(item)));
const amount = rows => sum(rows.map(row => row.qty * row.rate));
const options = labels => labels.map((label, value) => ({ label, value }));
const preview = new URLSearchParams(window.location.search).get('view');
const minimums = [25, 10, 10, 15, 20];
const quantity = value => value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const orderNumber = index => 'PO-' + (101 + index);

function groupOrders(items, selection) {
  return suppliers.map((name, index) => ({
    name, paid: 0,
    lines: items.flatMap((item, id) => selection[id] === index
      ? [{ ...item, id, rate: item.prices[index], received: 0 }] : []),
  })).filter(group => group.lines.length);
}

function initialOrders() {
  if (!['orders', 'stock'].includes(preview)) return [];
  const sample = groupOrders(goods, best(goods));
  sample[1].lines[0].received = 60;
  sample[1].lines[1].received = 40;
  sample[2].lines[0].received = 30;
  return sample;
}

function Register({ rows, filters, placeholder, children }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const matches = rows.filter(row => row.search.toLowerCase().includes(query.trim().toLowerCase()));
  const visible = label => matches.filter(row => label === 'All' || row.status === label);
  return <section className="proc-card proc-register">
    <div className="proc-tools">
      <div className="proc-filters">{['All', ...filters].map(label =>
        <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>
          {label} <span>{visible(label).length}</span>
        </button>)}</div>
      <Input allowClear prefix={<Search size={16}/>} value={query} placeholder={placeholder}
        aria-label={placeholder} onChange={event => setQuery(event.target.value)}/>
    </div>
    {visible(filter).length ? children(visible(filter)) : <div className="proc-empty">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No matching records"/>
      <Button onClick={() => { setQuery(''); setFilter('All'); }}>Clear filters</Button>
    </div>}
  </section>;
}

function OrderList({ orders, onReceive, onReview }) {
  const rows = orders.map((order, index) => {
    const complete = order.lines.every(line => line.received === line.qty);
    const partial = order.lines.some(line => line.received > 0);
    return { ...order, index, status: complete ? 'Received' : partial ? 'Partial' : 'Open',
      search: [orderNumber(index), order.name, ...order.lines.map(line => line.name)].join(' ') };
  });
  if (!orders.length) return <div className="proc-card proc-empty">
    <Empty description="Review your supplier selection to issue purchase orders."/>
    <Button type="primary" onClick={onReview}>Review award</Button>
  </div>;
  return <Register rows={rows} filters={['Open', 'Partial', 'Received']} placeholder="Order, supplier or item">
    {visible => visible.map(order => <article className="proc-order" key={order.name}>
      <header>
        <div><small>{orderNumber(order.index)}{order.dispatched && order.status !== 'Received' ? ' · Dispatched' : ''}</small><strong>{order.name}</strong></div>
        <StatusBadge dot tone={{ Open: 'info', Partial: 'warning', Received: 'success' }[order.status]}>{order.status}</StatusBadge>
        <strong className="proc-total">{money(amount(order.lines))}</strong>
        {order.status !== 'Received' && <Button onClick={() => onReceive(order.index)}>Receive goods</Button>}
      </header>
      {order.lines.map(line => <div key={line.id} className="proc-line">
        <div><b>{line.name}</b><small>{money(line.rate)} / {line.unit}</small></div>
        <div>{quantity(line.received)} / {line.qty} {line.unit} received
          <progress aria-label={line.name + ' received'} value={line.received} max={line.qty}/>
        </div>
        <span>{line.received === line.qty ? 'Complete' : quantity(line.qty - line.received) + ' ' + line.unit + ' due'}</span>
      </div>)}
    </article>)}
  </Register>;
}

function StockList({ items, orders, onReceive }) {
  const [selected, setSelected] = useState(null);
  const rows = items.map((item, id) => {
    const index = orders.findIndex(order => order.lines.some(line => line.id === id));
    const order = orders[index];
    const line = order?.lines.find(entry => entry.id === id);
    const incoming = line?.received || 0;
    const balance = item.stock + incoming;
    return { ...item, id, index, order, incoming, balance, due: line ? line.qty - incoming : 0,
      search: [item.name, order?.name, order && orderNumber(index)].join(' '),
      status: balance < minimums[id] ? 'Low stock' : 'In stock' };
  });
  const item = rows[selected];
  return <>
    <Register rows={rows} filters={['Low stock', 'In stock']} placeholder="Item, supplier or order">
      {visible => <>
        <div className="proc-stock-grid proc-labels"><span>Item</span><span>Opening</span><span>Received</span><span>On order</span><span>On hand</span><span>Status</span></div>
        {visible.map(row => <button key={row.id} className="proc-stock-grid" onClick={() => setSelected(row.id)}>
          <div><b>{row.name}</b><small>Min. {minimums[row.id]} {row.unit}</small></div>
          <span data-label="Opening">{row.stock} {row.unit}</span>
          <span data-label="Received">{quantity(row.incoming)} {row.unit}</span>
          <span data-label="On order">{quantity(row.due)} {row.unit}</span>
          <strong data-label="On hand">{quantity(row.balance)} {row.unit}</strong>
          <div><StatusBadge dot tone={row.status === 'Low stock' ? 'warning' : 'success'}>{row.status}</StatusBadge><ChevronRight size={16}/></div>
        </button>)}
      </>}
    </Register>
    <SidePanel open={!!item} title={item?.name} onClose={() => setSelected(null)}
      footer={item?.due ? <Button type="primary" onClick={() => { setSelected(null); onReceive(item.index); }}>Receive goods</Button> : null}>
      {item && <div className="proc-detail">
        <h3>Boys Hostel Inventory · {quantity(item.balance)} {item.unit} on hand</h3>
        <div className="proc-row">Opening stock<b>{item.stock} {item.unit}</b></div>
        <div className="proc-row">Minimum stock<b>{minimums[item.id]} {item.unit}</b></div>
        {item.order && <>
          <h3>{orderNumber(item.index)} · {item.order.name}</h3>
          <div className="proc-row">Received<b>{quantity(item.incoming)} {item.unit}</b></div>
          <div className="proc-row">Awaiting delivery<b>{quantity(item.due)} {item.unit}</b></div>
        </>}
      </div>}
    </SidePanel>
  </>;
}

const supplierPages = [
  ['Overview', LayoutDashboard], ['Quotations', FileText],
  ['Purchase orders', PackageCheck], ['Invoices & payments', ReceiptText],
];

function SupplierWorkspace({ name, items, locked, order, history, updateHistory, onSubmit, onDispatch, onBack }) {
  const [page, setPage] = useState(0);
  const [panel, setPanel] = useState('');
  const [rates, setRates] = useState(items.map(item => item.rate));
  const [selected, setSelected] = useState(null);
  const { message } = App.useApp();
  const total = sum(items.map((item, index) => item.qty * (rates[index] || 0)));
  const coverage = rates.filter(rate => rate > 0).length;
  const valid = coverage > 0 && rates.every(rate => rate === null || rate > 0);
  const records = order ? [order, ...history] : history;
  const invoices = records.filter(record => record.lines.some(line => line.received));
  const billed = record => sum(record.lines.map(line => line.rate * line.received));
  const balance = sum(invoices.map(record => billed(record) - record.paid));
  const remaining = record => record.lines.some(line => line.qty > line.received);
  const ready = records.filter(record => !record.dispatched && remaining(record));
  const openRecord = (record, type) => {
    setSelected(record);
    setPanel(type);
  };
  const quoteStatus = locked ? 'Closed' : items.every((item, index) => item.rate === rates[index]) ? 'Submitted' : 'Draft';
  const quote = <section className="proc-card">
    <div className="proc-row">
      <div><strong>Monthly groceries</strong><small>REQ-0248 · Boys Hostel Inventory</small></div>
      <StatusBadge tone={quoteStatus === 'Submitted' ? 'success' : 'info'}>{quoteStatus}</StatusBadge>
    </div>
    <div className="proc-row">
      <div><small>{locked ? 'Quotation closed' : 'Revise by 22 Dec 2026 · 5 PM'}</small>
        <b>{coverage} of {items.length} items · {money(total)}</b></div>
      <Button type="primary" onClick={() => setPanel('Quotation')}>{locked ? 'View quote' : 'Review rates'}<ArrowRight size={15}/></Button>
    </div>
  </section>;
  const orderList = <section className="proc-card">
    <div className="proc-row"><strong>Purchase orders</strong><small>{ready.length} awaiting dispatch</small></div>
    {records.map(record => <div className="proc-row supplier-record" key={record.id}>
      <div><b>{record.id}</b><small>{record.lines.map(line => line.name).join(', ')}</small></div>
      <StatusBadge tone={!remaining(record) ? 'success' : record.dispatched ? 'info' : 'warning'}>
        {!remaining(record) ? 'Delivered' : record.dispatched ? 'Dispatched' : 'To dispatch'}
      </StatusBadge>
      <b>{money(amount(record.lines))}</b>
      <Button onClick={() => openRecord(record, 'Purchase order')}>{ready.includes(record) ? 'Dispatch' : 'Details'}</Button>
    </div>)}
  </section>;
  const invoiceList = <section className="proc-card">
    <div className="proc-row"><strong>Invoices & payments</strong><b>{money(balance)} outstanding</b></div>
    {invoices.map(record => <div className="proc-row supplier-record" key={record.id}>
      <div><b>{record.id.replace('PO', 'INV')}</b><small>{record.id} · {money(billed(record))} billed</small></div>
      <StatusBadge tone={billed(record) > record.paid ? 'warning' : 'success'}>
        {billed(record) === record.paid ? 'Paid' : record.paid ? 'Part paid' : 'Payment due'}
      </StatusBadge>
      <b>{money(billed(record) - record.paid)} due</b>
      <Button onClick={() => openRecord(record, 'Invoice')}>View invoice</Button>
    </div>)}
  </section>;
  function confirm() {
    if (panel === 'Quotation') {
      onSubmit(rates);
      message.success('Rates submitted for REQ-0248');
    } else {
      if (selected.id === order?.id) onDispatch();
      else updateHistory(selected.id);
      message.success(selected.id + ' marked as dispatched');
    }
    setPanel('');
  }
  const canDispatch = panel === 'Purchase order' && selected && remaining(selected) && !selected.dispatched;
  const canEdit = panel === 'Quotation' && !locked;
  return <div className="proc supplier-view">
    <header className="proc-top">
      <img src="/nec-logo.png" alt="" width="40"/>
      <strong>Hostel Management</strong><span>Supplier workspace</span>
      <small>Prototype · Sample data</small>
      <Button href="?view=admin">All modules</Button>
      <Button icon={<ArrowLeft size={15}/>} onClick={onBack}>Mess preview</Button>
    </header>
    <div className="proc-layout">
      <aside>
        <h3>Supplier workspace</h3>
        <nav>{supplierPages.map(([label, Icon], index) =>
          <button key={label} aria-current={page === index ? 'page' : undefined} onClick={() => setPage(index)}>
            <Icon size={18}/>{label}
          </button>)}</nav>
      </aside>
      <main>
        <WorkspaceContextHeader headingAs="h1" title={page ? supplierPages[page][0] : name}
          description={page ? name : 'Supplier overview · December 2026'} scope="Boys Hostel Inventory"/>
        {page === 0 && <section className="proc-card supplier-summary">
          {[[FileText, 'Open quotations', locked ? 0 : 1], [Truck, 'To dispatch', ready.length], [ReceiptText, 'Outstanding', money(balance)]].map(([Icon, label, value], index) =>
            <button key={label} onClick={() => setPage(index + 1)}>
              <Icon size={20}/><span><small>{label}</small><strong>{value}</strong></span><ChevronRight size={16}/>
            </button>)}
        </section>}
        {(page === 0 || page === 1) && quote}
        {(page === 0 || page === 2) && orderList}
        {(page === 0 || page === 3) && invoiceList}
      </main>
    </div>
    <SidePanel open={!!panel} title={panel} onClose={() => setPanel('')} onOk={confirm}
      footer={canEdit || canDispatch ? undefined : null} okText={canEdit ? 'Submit rates' : 'Confirm dispatch'}
      okButtonProps={{ disabled: canEdit && !valid }}>
      <div className="proc-detail">
        {panel === 'Quotation' ? <>
          <h3>REQ-0248 · Monthly groceries</h3>
          <p>Include tax and delivery in each unit rate. Leave unavailable items blank.</p>
          {items.map((item, index) => <div key={item.name} className="proc-row">
            <div><b>{item.name}</b><small>{item.qty} {item.unit} requested</small></div>
            <InputNumber aria-label={item.name + ' unit rate'} prefix="₹" suffix={'/ ' + item.unit}
              min={0.01} precision={2} placeholder="No bid" disabled={locked} value={rates[index]}
              onChange={rate => setRates(rates.map((old, i) => i === index ? rate : old))}/>
            <b>{rates[index] ? money(item.qty * rates[index]) : 'No bid'}</b>
          </div>)}
          <div className="proc-row"><strong>{coverage} of {items.length} quoted</strong><strong>{money(total)}</strong></div>
        </> : selected && <>
          <h3>{panel === 'Invoice' ? selected.id.replace('PO', 'INV') : selected.id} · Boys Hostel Inventory</h3>
          {selected.lines.map(line => {
            const count = panel === 'Invoice' ? line.received : canDispatch ? line.qty - line.received : line.qty;
            return count > 0 && <div className="proc-row" key={line.name}>
              <div><b>{line.name}</b><small>{quantity(count)} {line.unit} × {money(line.rate)}</small></div>
              <b>{money(count * line.rate)}</b>
            </div>;
          })}
          {panel === 'Invoice' ? <>
            <div className="proc-row">Paid<b>{money(selected.paid)}</b></div>
            <div className="proc-row"><strong>Balance due</strong><strong>{money(billed(selected) - selected.paid)}</strong></div>
          </> : <div className="proc-row"><strong>{canDispatch ? 'Dispatch value' : 'Order total'}</strong>
            <strong>{money(amount(selected.lines) - (canDispatch ? billed(selected) : 0))}</strong></div>}
        </>}
      </div>
    </SidePanel>
  </div>;
}

function Procurement() {
  const { message } = App.useApp();
  const [page, setPage] = useState(preview === 'orders' ? 2 : preview === 'stock' ? 4 : 1);
  const [items, setItems] = useState(goods);
  const [selection, setSelection] = useState(best(goods));
  const [orders, setOrders] = useState(initialOrders);
  const [panel, setPanel] = useState('');
  const [active, setActive] = useState(0);
  const [draft, setDraft] = useState([]);
  const [payment, setPayment] = useState(0);
  const [supplier, setSupplier] = useState(0);
  const [portal, setPortal] = useState(preview === 'supplier');
  const [history, setHistory] = useState(() => suppliers.map((name, index) => [
    { id: 'PO-' + (94 + index), dispatched: false, paid: 0,
      lines: [{ name: 'Ponni rice', qty: 80, unit: 'kg', rate: 50, received: 0 }] },
    { id: 'PO-' + (87 + index), dispatched: true, paid: 1500,
      lines: [{ name: 'Sunflower oil', qty: 30, unit: 'L', rate: 140, received: 30 }] },
    { id: 'PO-' + (72 + index), dispatched: true, paid: 2000,
      lines: [{ name: 'Toor dal', qty: 20, unit: 'kg', rate: 100, received: 20 }] },
  ]));
  const locked = orders.length > 0;
  const current = orders[active];
  const groups = groupOrders(items, selection);
  const receive = index => {
    setActive(index);
    setDraft(orders[index].lines.map(line => Number((line.qty - line.received).toFixed(2))));
    setPanel('Receive goods');
  };
  const total = sum(groups.map(group => amount(group.lines)));
  const invoiced = order => sum(order.lines.map(line => line.received * line.rate));
  const outstanding = order => invoiced(order) - order.paid;
  const received = id => orders.flatMap(order => order.lines).find(line => line.id === id)?.received || 0;
  const go = next => { setPage(next); setPanel(''); };
  const updateDraft = (index, value) => setDraft(draft.map((old, i) => i === index ? value : old));
  const updateOrder = patch => setOrders(orders.map((order, i) => i === active ? { ...order, ...patch } : order));
  const editQuote = index => {
    setSupplier(index);
    setDraft(items.map(item => item.prices[index]));
    setPanel('Supplier quotation');
  };
  function save() {
    if (panel === 'Review award') {
      setOrders(groups);
      go(2);
      message.success('Purchase orders created');
    } else if (panel === 'Receive goods') {
      updateOrder({ lines: current.lines.map((line, i) => ({ ...line, received: Number((line.received + draft[i]).toFixed(2)) })) });
      message.success('Stock and invoice updated');
    } else if (panel === 'Record payment') {
      updateOrder({ paid: current.paid + payment });
      message.success('Payment recorded');
    } else {
      const updated = items.map((item, i) => panel === 'Edit requirement'
        ? { ...item, qty: draft[i] }
        : { ...item, prices: item.prices.map((price, j) => j === supplier ? draft[i] : price) });
      setItems(updated);
      setSelection(best(updated));
      go(1);
      message.success('Comparison updated using lowest available rates');
    }
    setPanel('');
  }
  const invalid = {
    'Receive goods': () => !draft.some(Boolean) || draft.some((qty, i) => qty == null || qty < 0 || qty > Number((current.lines[i].qty - current.lines[i].received).toFixed(2))),
    'Record payment': () => !payment || payment < 0 || payment > outstanding(current),
    'Edit requirement': () => draft.some(qty => !qty || qty < 0),
    'Supplier quotation': () => draft.some(rate => rate !== null && rate <= 0),
  };
  const actions = { 'Review award': 'Issue orders', 'Receive goods': 'Confirm receipt', 'Record payment': 'Save payment', 'Supplier quotation': 'Submit quote', 'Edit requirement': 'Update requirement' };
  if (portal) {
    const index = orders.findIndex(order => order.name === suppliers[supplier]);
    return <SupplierWorkspace name={suppliers[supplier]} locked={locked} history={history[supplier]}
      items={items.map(({ name, unit, qty, prices }) => ({ name, unit, qty, rate: prices[supplier] }))}
      order={index < 0 ? null : { ...orders[index], id: orderNumber(index) }}
      onBack={() => setPortal(false)}
      onSubmit={rates => {
        const revised = items.map((item, i) => ({ ...item, prices: item.prices.map((rate, j) => j === supplier ? rates[i] : rate) }));
        setItems(revised);
        setSelection(best(revised));
      }}
      onDispatch={() => setOrders(orders.map((order, i) => i === index ? { ...order, dispatched: true } : order))}
      updateHistory={id => setHistory(history.map((records, i) => i === supplier
        ? records.map(record => record.id === id ? { ...record, dispatched: true } : record) : records))}/>;
  }
  return <div className="proc">
    <header className="proc-top">
      <img src="/nec-logo.png" alt="" width="40" />
      <strong>Hostel Management</strong><span>Mess workspace</span>
      <small>Prototype · Sample data</small>
      <Button href="?view=admin">All modules</Button>
      <Button icon={<RotateCcw size={15}/>} onClick={() => window.location.reload()}>Reset</Button>
    </header>
    <div className="proc-layout">
      <aside>
        <h3>Procurement</h3>
        <nav>{pages.map(([label, Icon], index) =>
          <button key={label} aria-current={page === index ? 'page' : undefined} onClick={() => go(index)}>
            <Icon size={18}/>{label}
          </button>)}</nav>
        <div className="proc-preview">
          <h3>Supplier preview</h3>
          <Select aria-label="Supplier" options={options(suppliers)} value={supplier} onChange={setSupplier}/>
          <Button type="primary" onClick={() => setPortal(true)}>Supplier workspace</Button>
          <Button icon={<Store size={16}/>} onClick={() => editQuote(supplier)}>{locked ? 'View quote' : 'Edit quote'}</Button>
        </div>
      </aside>
      <main>
        <WorkspaceContextHeader headingAs="h1" title={pages[page][0]} scope="Boys Hostel Inventory"
          description="REQ-0248 · December 2026 · Monthly groceries"/>
        {page === 1 && <>
          <div className="proc-card">
            <div className="proc-row"><strong>Supplier rates</strong>
              <Button disabled={locked} onClick={() => setSelection(best(items))}>Select lowest rates</Button>
            </div>
            <div className="proc-matrix proc-heading"><b>Item / quantity</b>
              {suppliers.map((name, j) => <div key={name}><b>{name}</b>
                <small>{items.filter(item => item.prices[j]).length} of {items.length} quoted</small></div>)}
            </div>
            {items.map((item, id) => <div key={item.name} className="proc-matrix">
              <div><b>{item.name}</b><small>{item.qty} {item.unit}</small></div>
              {item.prices.map((price, j) => <button key={j} disabled={!price || locked}
                aria-label={item.name + ' · ' + suppliers[j] + ' · ' + price} aria-pressed={selection[id] === j}
                onClick={() => setSelection(selection.map((old, i) => i === id ? j : old))}>
                <span>{suppliers[j]}</span>
                {price ? <><b>{money(price)} / {item.unit}</b>
                  <small>{price === lowest(item) ? 'Lowest · ' : ''}{money(item.qty * price)}</small></> : 'Unavailable'}
                {selection[id] === j && <Check size={16}/>}
              </button>)}
            </div>)}
            <div className="proc-matrix proc-heading"><b>Full order</b>
              {suppliers.map((name, j) => {
                const complete = items.every(item => item.prices[j]);
                return <Button key={name} disabled={!complete || locked} onClick={() => setSelection(items.map(() => j))}>
                  <span className="proc-mobile-seller">{name}</span>
                  {complete ? money(sum(items.map(item => item.qty * item.prices[j]))) : 'Incomplete'}
                </Button>;
              })}
            </div>
          </div>
          <div className="proc-row proc-summary">
            <div><small>{groups.length} purchase order{groups.length > 1 ? 's' : ''} · {items.length} items</small><strong>{money(total)}</strong></div>
            <Button type="primary" onClick={() => locked ? go(2) : setPanel('Review award')}>{locked ? 'View orders' : 'Review award'}<ArrowRight size={16}/></Button>
          </div>
        </>}
        {page === 0 && <div className="proc-card">
          <div className="proc-row"><strong>Requested items</strong>
            {page === 0 && <Button disabled={locked} onClick={() => { setDraft(items.map(item => item.qty)); setPanel('Edit requirement'); }}>Edit requirement</Button>}</div>
          {items.map((item, i) => <div className="proc-row" key={item.name}>
            <div><b>{item.name}</b><small>Opening {item.stock} · Received {received(i)}</small></div>
            <b>{item.qty} {item.unit}</b>
          </div>)}
          {page === 0 && <div className="proc-row"><Button type="primary" onClick={() => go(1)}>Compare quotations</Button></div>}
        </div>}
        {page === 2 && <OrderList orders={orders} onReceive={receive} onReview={() => setPanel('Review award')}/>}
        {page === 4 && <StockList items={items} orders={orders} onReceive={receive}/>}
        {page === 3 && <>
          {!orders.some(order => invoiced(order)) && <div className="proc-card proc-empty">
            <Empty description={locked ? 'Receive goods to create the first invoice' : 'Issue orders from the quotation comparison'} />
            <Button onClick={() => go(locked ? 2 : 1)}>{locked ? 'Open orders' : 'Compare quotations'}</Button>
          </div>}
          {orders.map((order, index) => {
            const balance = outstanding(order);
            if (!invoiced(order)) return null;
            return <section key={order.name} className="proc-card">
              <div className="proc-row"><strong>INV-10{index + 1} · {order.name}</strong>
                <StatusBadge tone="info">{balance ? 'Payment due' : 'Paid'}</StatusBadge></div>
              <div className="proc-row">Invoiced {money(invoiced(order))}<span>Paid {money(order.paid)}</span></div>
              <div className="proc-row"><b>Due {money(balance)}</b>
                {<Button disabled={!balance} onClick={() => {
                  setActive(index); setPayment(balance); setPanel('Record payment');
                }}>Record payment</Button>}
              </div>
            </section>;
          })}
        </>}
      </main>
    </div>
    <SidePanel open={!!panel} title={panel} onClose={() => setPanel('')} onOk={save}
      footer={locked && panel === 'Supplier quotation' ? null : undefined}
      okText={actions[panel]} okButtonProps={{ disabled: invalid[panel]?.() }}>
      <div className="proc-detail">
        {panel === 'Review award' && <>
          {groups.map(group => <section key={group.name}><h3>{group.name} · {money(amount(group.lines))}</h3>
            {group.lines.map(line => <div className="proc-row" key={line.id}>{line.name} · {line.qty} {line.unit}<b>{money(line.qty * line.rate)}</b></div>)}
          </section>)}
          <div className="proc-row"><strong>Total</strong><strong>{money(total)}</strong></div>
          <p>Issue {groups.length} order(s) for Boys Hostel Inventory. Rates include delivery and taxes. This locks the selected quotes.</p>
        </>}
        {panel === 'Receive goods' && <>
          <h3>{current.name} · Boys Hostel Inventory</h3>
          {current.lines.map((line, i) => <div className="proc-row" key={line.id}>
            <div><b>{line.name} · {quantity(line.qty - line.received)} {line.unit} due</b>
              <small>Stock {quantity(line.stock + line.received)} → {quantity(line.stock + line.received + (draft[i] || 0))} {line.unit}</small></div>
            <InputNumber aria-label={line.name} min={0} max={Number((line.qty - line.received).toFixed(2))} disabled={line.qty === line.received} precision={2} value={draft[i]} onChange={value => updateDraft(i, value)}/>
          </div>)}
          <p>Enter the quantity accepted today. The balance stays open.</p>
        </>}
        {panel === 'Record payment' && <><h3>{current.name} · Due {money(outstanding(current))}</h3>
          <InputNumber aria-label="Payment" prefix="₹" min={0} max={outstanding(current)} precision={2} value={payment} onChange={setPayment}/>
          <p>Remaining balance {money(outstanding(current) - payment)}</p></>}
        {(panel === 'Edit requirement' || panel === 'Supplier quotation') && <>
          <h3>{panel === 'Edit requirement' ? 'Requested quantity' : suppliers[supplier] + ' · Unit rates in ₹'}</h3>
          {items.map((item, i) => <div className="proc-row" key={item.name}>
            <div><b>{item.name} / {item.unit}</b><small>{panel === 'Edit requirement' ? 'In stock ' + item.stock : 'Requested ' + item.qty}</small></div>
            <InputNumber aria-label={item.name} disabled={locked} min={0.01} precision={2} placeholder="No bid" value={draft[i]} onChange={value => updateDraft(i, value)}/>
          </div>)}
          {!locked && <p>Saving refreshes the selection with the lowest available rates.</p>}
        </>}
      </div>
    </SidePanel>
  </div>;
}

applyDesignTokens(document.documentElement);
const quickDemo = new URLSearchParams(location.search).has('demo');
createRoot(document.getElementById('root')).render(
  <ConfigProvider theme={workspaceTheme}>
    <App>{quickDemo ? <Procurement/> : <ProcurementFlow Register={Register}/>}</App>
  </ConfigProvider>
);
