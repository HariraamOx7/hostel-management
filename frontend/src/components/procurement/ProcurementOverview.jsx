import React, { useEffect, useState } from 'react';
import { Button } from 'antd';
import { Link } from 'react-router-dom';
import api from '../../services/api';
import EmptyState from '../ui/EmptyState';
import Panel from '../ui/Panel';
import { errorText, istDate, istDateTime } from './procurementFormat';
import { timeLeft } from './procurementStatus';
import { LoadingPanel, LoadProblem } from './ProcurementPage';

const SHOWN = 5;
// The order work should be done in, and where each queue's full list lives.
const ORDER = ['requests', 'receiving', 'rounds', 'matching', 'delayed', 'dispatch', 'due', 'suppliers', 'periods', 'payments', 'low-stock'];
const rank = queue => { const index = ORDER.indexOf(queue.key); return index < 0 ? ORDER.length : index; };

// The API writes details as "Closes 23/12/2026", "INR 1,592" and "2 quotation(s)".
export function queueDetail(text = '') {
  return String(text)
    .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (_, day, month, year) => istDate(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T12:00:00+05:30`))
    .replace(/\bINR\s+/g, '₹')
    .replace(/\b(\d+) quotation\(s\)/g, (_, count) => `${count} ${count === '1' ? 'quotation' : 'quotations'}`)
    .replace(/\s*\|\s*Minimum/g, ', minimum');
}

function Queue({ queue }) {
  const [all, setAll] = useState(false);
  const rows = all ? queue.rows : queue.rows.slice(0, SHOWN);
  return <div id={'queue-' + queue.key} className="proc-anchor"><Panel title={queue.label} count={queue.count}
    extra={queue.rows.length > SHOWN && <Button type="link" onClick={() => setAll(value => !value)}>{all ? 'Show fewer' : 'View all'}</Button>}>
    <ul className="proc-queue">{rows.map(row => <li key={row.id}>
      <Link to={row.path}>{row.label}</Link><span>{queue.key === 'rounds' && row.closes_at ? `${timeLeft(row.closes_at, Date.now())}, ${istDateTime(row.closes_at)}` : queueDetail(row.detail)}</span>
    </li>)}</ul>
  </Panel></div>;
}

export default function ProcurementOverview({ inventoryId, role }) {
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
  const waiting = queues.filter(queue => queue.count > 0);
  return <div className="proc-overview">
    <div className="proc-stack">
      {waiting.map(queue => <Queue key={queue.key} queue={queue}/>)}
      {!waiting.length && <Panel title="Nothing waiting"><EmptyState title="You are up to date" reason={role === 'supplier' ? 'New quotation requests, orders and payments appear here when they need you.' : 'New requirements, orders and invoices appear here when they need you.'}/></Panel>}
    </div>
    {queues.length > 0 && <nav className="proc-index" aria-label="All work queues"><h2>All queues</h2>
      <ul>{queues.map(queue => <li key={queue.key}>
        {queue.count > 0 ? <a href={'#queue-' + queue.key}>{queue.label}</a> : <span>{queue.label}</span>}<strong>{queue.count}</strong>
      </li>)}</ul>
    </nav>}
  </div>;
}
