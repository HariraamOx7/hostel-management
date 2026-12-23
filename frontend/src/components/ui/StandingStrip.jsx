import StatusBadge from './StatusBadge';
import './StandingStrip.css';

/* Where a record stands: its status, one plain sentence and the next action. */
export default function StandingStrip({ label = 'Status', tone, status, children, actions }) {
  return <section className="standing-strip" aria-label={label}>
    <StatusBadge dot tone={tone}>{status}</StatusBadge>
    <div className="standing-strip-text">{children}</div>
    {actions && <div className="standing-strip-actions">{actions}</div>}
  </section>;
}
