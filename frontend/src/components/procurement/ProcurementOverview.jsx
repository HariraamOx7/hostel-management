import React, { useEffect, useState } from 'react';
import { Button } from 'antd';
import { CalendarClock, ChevronRight, ClipboardList, Clock, Gavel, IndianRupee, ReceiptText, Store, Truck } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import api from '../../services/api';
import EmptyState from '../ui/EmptyState';
import { errorText, istDate, istDateTime } from './procurementFormat';
import { timeLeft } from './procurementStatus';
import { LoadingPanel, LoadProblem } from './ProcurementPage';
import './ProcurementOverview.css';

const SHOWN = 5;
// The order work should be done in.
const ORDER = ['requests', 'receiving', 'rounds', 'matching', 'delayed', 'dispatch', 'due', 'suppliers'];
const rank = queue => { const index = ORDER.indexOf(queue.key); return index < 0 ? ORDER.length : index; };
// Worth knowing, but not a task: these sit beside the work.
const ASIDE = ['periods', 'low-stock', 'payments'];
// The buying cycle in the order it happens. A stage shows only if the reader has one of its queues.
const STAGES = [
  { label: 'Requirements', keys: ['requests'], to: '/procurement/requirements', icon: ClipboardList },
  { label: 'Quotations', keys: ['rounds'], to: '/procurement/rounds', supplierTo: '/procurement/opportunities', icon: Gavel },
  { label: 'Deliveries', keys: ['receiving', 'dispatch', 'delayed'], to: '/procurement/orders', icon: Truck },
  { label: 'Invoices', keys: ['matching'], to: '/procurement/invoices', icon: ReceiptText },
  { label: 'Payments', keys: ['due'], to: '/procurement/invoices', icon: IndianRupee },
];
const ICONS = { requests: ClipboardList, rounds: Gavel, receiving: Truck, dispatch: Truck, delayed: Clock, matching: ReceiptText, due: IndianRupee, suppliers: Store };

// The API writes details as "Closes 23/12/2026", "INR 1,592" and "2 quotation(s)".
export function queueDetail(text = '') {
  const tidy = String(text)
    .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (_, day, month, year) => istDate(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T12:00:00+05:30`))
    .replace(/\bINR\s+/g, '₹')
    .replace(/(₹[\d,]+\.\d)(?!\d)/g, '$10')
    .replace(/\b(\d+) quotation\(s\)/g, (_, count) => `${count} ${count === '1' ? 'quotation' : 'quotations'}`)
    .replace(/\s*\|\s*Minimum/g, ', minimum')
    .replaceAll('_', ' ');
  return tidy.charAt(0).toUpperCase() + tidy.slice(1);
}

function useShown(rows) {
  const [all, setAll] = useState(false);
  const toggle = rows.length > SHOWN && <Button type="link" className="po-more" onClick={() => setAll(value => !value)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</Button>;
  return [all ? rows : rows.slice(0, SHOWN), toggle];
}

function Queue({ queue }) {
  const [rows, toggle] = useShown(queue.rows);
  const Icon = ICONS[queue.key] || ClipboardList;
  return <section id={'queue-' + queue.key} className={'po-queue' + (queue.key === 'delayed' ? ' is-late' : '')}>
    <header><span className="po-icon" aria-hidden="true"><Icon size={18}/></span><h2>{queue.label} ({queue.count})</h2></header>
    <ul>{rows.map(row => <li key={row.id}>
      <Link to={row.path}>
        <span className="po-name">{row.label}</span>
        <span className="po-detail">{queue.key === 'rounds' && row.closes_at ? `${timeLeft(row.closes_at, Date.now())}, ${istDateTime(row.closes_at)}` : queueDetail(row.detail)}</span>
        <ChevronRight size={16} aria-hidden="true"/>
      </Link>
    </li>)}</ul>
    {toggle}
  </section>;
}

// Stock shows how far each item is below its minimum, not just two numbers.
function Aside({ queue }) {
  const [rows, toggle] = useShown(queue.rows);
  return <section className="po-aside-block">
    <h2>{queue.label} ({queue.count})</h2>
    <ul>{rows.map(row => {
      const stock = queue.key === 'low-stock' && /^([\d.]+) on hand \| Minimum ([\d.]+)/.exec(row.detail);
      const [held, minimum] = stock ? [Number(stock[1]), Number(stock[2])] : [];
      return <li key={row.id}>
        <Link to={row.path}>{row.label}</Link>
        {stock ? <>
          {minimum > 0 && <span className={'po-gauge' + (held === 0 ? ' is-out' : '')} aria-hidden="true"><i style={{ width: Math.min(100, held / minimum * 100) + '%' }}/></span>}
          <small><span>{held === 0 ? <strong>Out of stock</strong> : `${held} left`}{minimum > 0 && `, minimum ${minimum}`}</span></small>
        </> : <small>{queue.key === 'periods' && <CalendarClock size={13} aria-hidden="true"/>}{queueDetail(row.detail)}</small>}
      </li>;
    })}</ul>
    {toggle}
  </section>;
}

export default function ProcurementOverview({ inventoryId, role }) {
  const location = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api.get(`/procurement/inventories/${inventoryId}/overview`, { signal: controller.signal })
      .then(response => { if (!controller.signal.aborted) setData(response.data.data); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  }, [inventoryId, attempt]);
  if (error) return <LoadProblem error={error} onRetry={() => { setError(''); setAttempt(value => value + 1); }}/>;
  if (!data) return <LoadingPanel label="Loading your work"/>;

  const all = data.queues || [];
  // "Orders on the way" repeats "Deliveries to receive" row for row, so only one is shown.
  const queues = all.filter(queue => !(queue.key === 'inbound' && all.some(other => other.key === 'receiving')))
    .sort((a, b) => rank(a) - rank(b));
  const tasks = queues.filter(queue => !ASIDE.includes(queue.key) && queue.count > 0);
  const aside = queues.filter(queue => ASIDE.includes(queue.key) && queue.count > 0);
  // A late order can also be waiting for receipt, so records are counted once.
  const distinct = list => new Set(list.flatMap(queue => queue.rows.map(row => (queue.key === 'delayed' || queue.key === 'receiving' || queue.key === 'dispatch' ? 'order' : queue.key) + ':' + row.id))).size;
  const total = distinct(tasks);
  const stages = STAGES.map(stage => {
    const own = queues.filter(queue => stage.keys.includes(queue.key));
    const first = own.find(queue => queue.count > 0);
    return own.length > 0 && { ...stage, count: distinct(own), target: first?.key, late: own.some(queue => queue.key === 'delayed' && queue.count > 0) };
  }).filter(Boolean);
  const next = tasks[0];

  return <div className="po">
    <section className="po-cycle" aria-label="Buying cycle">
      <div className="po-headline">
        <div>
          <h2>{total ? `${total} ${total === 1 ? 'thing needs' : 'things need'} you` : 'You are up to date'}</h2>
          <p>{next ? `Start with ${next.label.toLowerCase()}.` : role === 'supplier' ? 'New quotation requests, orders and payments appear here when they need you.' : 'New requirements, orders and invoices appear here when they need you.'}</p>
        </div>
        {next && <Link className="po-start" to={next.rows[0].path}>Open {next.rows[0].label}<ChevronRight size={16} aria-hidden="true"/></Link>}
      </div>
      {stages.length > 0 && <ol className="po-stages">{stages.map(stage => {
        const Icon = stage.icon;
        const body = <>
          <span className="po-node" aria-hidden="true"><Icon size={18}/></span>
          <strong>{stage.count}</strong>
          <span className="po-stage-name">{stage.label}</span>
          <small>{stage.late ? 'Includes late orders' : stage.count ? 'Waiting on you' : 'Clear'}</small>
        </>;
        return <li key={stage.label} className={(stage.count ? 'is-waiting' : '') + (stage.late ? ' is-late' : '')}>
          {stage.count ? <a href={'#queue-' + stage.target}>{body}</a>
            : <Link to={{ pathname: (role === 'supplier' && stage.supplierTo) || stage.to, search: location.search }}>{body}</Link>}
        </li>;
      })}</ol>}
    </section>
    {(tasks.length > 0 || aside.length > 0) && <div className="po-body">
      <div className="po-work">
        {tasks.map(queue => <Queue key={queue.key} queue={queue}/>)}
        {!tasks.length && <div className="po-queue"><EmptyState title="Nothing waiting" reason="Your queues are clear."/></div>}
      </div>
      {aside.length > 0 && <aside className="po-aside">{aside.map(queue => <Aside key={queue.key} queue={queue}/>)}</aside>}
    </div>}
  </div>;
}
