import React from 'react';
import { CircleCheck, CircleSlash, CircleX, Clock, Undo2 } from 'lucide-react';
import StatusBadge from '../ui/StatusBadge';
import { currency, istDate, istDateTime } from './procurementFormat';
import { statusOf } from './procurementStatus';

const ICONS = { submitted: Clock, approved: CircleCheck, returned: Undo2, rejected: CircleX, withdrawn: CircleSlash };
const HEADLINE = { submitted: 'Waiting for a decision', approved: 'Approved', returned: 'Returned for changes', rejected: 'Rejected', withdrawn: 'Withdrawn' };
const person = (name, id) => name || (id ? `user ${id}` : '');
export const estimate = row => row.lines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.estimated_unit_price || 0), 0);

// Where the requirement stands, and what was said about it. Read first.
function Outcome({ row }) {
  const Icon = ICONS[row.status] || Clock;
  const { tone } = statusOf('request', row.status);
  const by = row.decision && person(row.decision.decided_by_name, row.decision.decided_by);
  return <div className={`proc-outcome ui-tone-${tone}`}>
    <Icon size={20} aria-hidden="true"/>
    <div>
      <strong>{HEADLINE[row.status] || statusOf('request', row.status).label}</strong>
      {by && <span>by {by}{row.decision.createdAt ? ` on ${istDate(row.decision.createdAt)}` : ''}</span>}
      {row.decision?.remarks && <p>{row.decision.remarks}</p>}
    </div>
  </div>;
}

function Items({ row }) {
  return <table className="proc-items" aria-label={`Items in revision ${row.revision}`}>
    <thead><tr><th scope="col">Item</th><th scope="col">Quantity</th><th scope="col">Rate</th><th scope="col">Amount</th></tr></thead>
    <tbody>{row.lines.map(line => <tr key={line.id}>
      <th scope="row">{line.item_name}{line.remarks && <small>{line.remarks}</small>}</th>
      <td data-label="Quantity">{Number(line.quantity).toLocaleString('en-IN')} {line.unit}</td>
      <td data-label="Rate">{line.estimated_unit_price == null ? 'Not set' : currency(line.estimated_unit_price)}</td>
      <td data-label="Amount">{currency(Number(line.estimated_unit_price || 0) * Number(line.quantity))}</td>
    </tr>)}</tbody>
    <tfoot><tr><th scope="row" colSpan={3}>Estimated total</th><td>{currency(estimate(row))}</td></tr></tfoot>
  </table>;
}

// The newest revision is shown in full. Earlier ones fold away until asked for.
export default function RequirementDetail({ revisions }) {
  const [current, ...earlier] = revisions;
  if (!current) return null;
  return <>
    <Outcome row={current}/>
    <dl className="proc-keyfacts">
      <div className="is-lead"><dt>Estimated total</dt><dd>{currency(estimate(current))}</dd></div>
      <div><dt>Items</dt><dd>{current.lines.length}</dd></div>
      <div><dt>Submitted by</dt><dd>{person(current.requested_by_name, current.requested_by)}</dd></div>
      <div><dt>Submitted on</dt><dd>{istDateTime(current.submitted_at)}</dd></div>
    </dl>
    {current.remarks && <section className="proc-section"><h3>Note from the requester</h3><p className="proc-note">{current.remarks}</p></section>}
    <section className="proc-section">
      <div className="proc-section-head"><h3>Items requested</h3><span>Revision {current.revision}</span></div>
      <Items row={current}/>
    </section>
    {earlier.length > 0 && <section className="proc-section"><h3>Earlier revisions</h3>
      {earlier.map(row => <details key={row.id} className="proc-revision">
        <summary><span>Revision {row.revision}</span><StatusBadge dot tone={statusOf('request', row.status).tone}>{statusOf('request', row.status).label}</StatusBadge><strong>{currency(estimate(row))}</strong></summary>
        <div>
          <p>Submitted by {person(row.requested_by_name, row.requested_by)} on {istDateTime(row.submitted_at)} IST</p>
          {row.remarks && <p className="proc-note">{row.remarks}</p>}
          {row.decision && <Outcome row={row}/>}
          <Items row={row}/>
        </div>
      </details>)}
    </section>}
  </>;
}
