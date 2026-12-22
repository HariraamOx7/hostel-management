import React, { useEffect, useState } from 'react';
import { Button, Pagination, Skeleton } from 'antd';
import { Link } from 'react-router-dom';
import Alert from '../common/WorkspaceAlert';
import WorkspaceContextHeader from '../common/WorkspaceContextHeader';
import DataTable from '../ui/DataTable';
import Panel from '../ui/Panel';

// The one shell every procurement page uses: title, what the page is for, inventory scope, main action.
export default function ProcurementPage({ children, ...header }) {
  return <section className="proc-page">
    <WorkspaceContextHeader headingAs="h1" {...header}/>
    {children}
  </section>;
}

export function LoadProblem({ error, onRetry }) {
  return <Alert persistent type="error" showIcon title={error} action={onRetry && <Button onClick={onRetry}>Retry</Button>}/>;
}

export function LoadingPanel({ label = 'Loading' }) {
  return <Panel title={label}><div aria-busy="true"><Skeleton active title={false} paragraph={{ rows: 4 }}/></div></Panel>;
}

// A single row of figures. `lead` marks the figure that needs action.
export function LedgerSummary({ label, items }) {
  return <dl className="proc-summary" aria-label={label}>
    {items.map(item => <div key={item.label} className={item.lead ? 'is-lead' : undefined}>
      <dt>{item.label}</dt><dd>{item.value}</dd>
    </div>)}
  </dl>;
}

// DataTable with pages, for lists that grow.
export function PagedTable({ rows, pageSize = 10, ...table }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages);
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);
  return <>
    <DataTable {...table} rows={rows.slice((current - 1) * pageSize, current * pageSize)}/>
    {rows.length > pageSize && <Pagination className="proc-pagination" current={current} pageSize={pageSize} total={rows.length}
      showSizeChanger={false} onChange={setPage} showTotal={(total, [from, to]) => `${from} to ${to} of ${total}`}/>}
  </>;
}

// Where a record sits in the purchase chain. A step is a link, the current record, or not reached yet.
export function ProcurementTrail({ steps }) {
  return <nav aria-label="Procurement trail"><ol className="proc-trail">
    {steps.map(step => <li key={step.label} aria-current={step.current ? 'step' : undefined}>
      <span>{step.label}</span>
      {step.current ? <strong>{step.value}</strong> : step.to ? <Link to={step.to}>{step.value}</Link> : <em>{step.value || 'Not yet'}</em>}
    </li>)}
  </ol></nav>;
}

// Item lines inside a side panel: name, quantity, amount.
export function LineList({ lines, total }) {
  return <ul className="proc-lines">
    {lines.map(line => <li key={line.key}>
      <span>{line.name}{line.note && <small>{line.note}</small>}</span><span>{line.quantity}</span><span>{line.amount}</span>
    </li>)}
    {total && <li className="proc-lines-total"><span>{total.label}</span><span/><span>{total.amount}</span></li>}
  </ul>;
}
