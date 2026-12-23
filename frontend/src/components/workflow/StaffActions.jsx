import { useState } from 'react';
import { Button, Input } from 'antd';
import { CalendarClock, FlagTriangleRight, LogIn, LogOut, ReceiptText, ShieldOff, Undo2 } from 'lucide-react';
import './StaffActions.css';

const icons = { extension: CalendarClock, report: FlagTriangleRight, checkin: LogIn, checkout: LogOut,
  void: Undo2, revoke: ShieldOff, mess: ReceiptText };
const nowInIndia = () => new Date(Date.now() + 19800000).toISOString().slice(0, 16);

// What the server says can be done now, split into work that is waiting and corrections to the record.
export default function StaffActions({ actions, busy, onSubmit }) {
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState({});
  const waiting = actions.filter(action => action.pending);
  const fixes = actions.filter(action => !action.pending);
  const start = (action, decision) => {
    setOpen({ kind: action.kind, decision });
    setForm({ note: '', time: action.time ? nowInIndia() : undefined, category: '' });
  };

  const card = action => {
    const Icon = icons[action.kind] || FlagTriangleRight;
    const active = open?.kind === action.kind;
    const chosen = active && action.buttons.find(([value]) => value === open.decision);
    const incomplete = active && (action.note === 'required' && !form.note.trim() || action.options && !form.category);
    return <article key={action.kind} className="sa-item" data-open={active || undefined} data-danger={action.danger || undefined}>
      <span className="sa-icon" aria-hidden="true"><Icon size={18}/></span>
      <div className="sa-copy"><strong>{action.title}</strong><p>{action.detail}</p></div>
      {!active && <div className="sa-buttons">{action.buttons.map(([decision, label], index) =>
        <Button key={decision} disabled={busy} danger={action.danger || decision === 'reject'}
          type={action.pending && index === 0 && decision === 'approve' ? 'primary' : 'default'}
          onClick={() => start(action, decision)}>{action.pending ? label : label.split(' ')[0]}</Button>)}</div>}
      {chosen && <form className="sa-form" onSubmit={async event => {
        event.preventDefault();
        if (await onSubmit({ kind: action.kind, decision: open.decision, ...form })) setOpen(null);
      }}>
        {action.time && <label>When it happened (IST)
          <input type="datetime-local" required value={form.time} max={nowInIndia()}
            onChange={event => setForm({ ...form, time: event.target.value })}/></label>}
        {action.options && <label>Reduction category
          <select required value={form.category} onChange={event => setForm({ ...form, category: event.target.value })}>
            <option value="">Choose one</option>
            {action.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>}
        <label className="sa-wide">{action.note === 'required' ? 'Reason' : 'Note (optional)'}
          <Input.TextArea rows={2} maxLength={1000} autoFocus value={form.note}
            placeholder="Saved in the request timeline with your name."
            onChange={event => setForm({ ...form, note: event.target.value })}/></label>
        <div className="sa-buttons sa-wide">
          <Button type="primary" danger={action.danger || open.decision === 'reject'} htmlType="submit" loading={busy}
            disabled={incomplete}>Confirm · {chosen[1]}</Button>
          <Button disabled={busy} onClick={() => setOpen(null)}>Cancel</Button>
        </div>
      </form>}
    </article>;
  };

  return <>
    {waiting.length > 0 && <section className="ap-card sa sa-waiting" aria-label="Waiting for you">
      <h3>Waiting for you <b>{waiting.length}</b></h3>
      {waiting.map(card)}
    </section>}
    {fixes.length > 0 && <section className="ap-card sa" aria-label="Correct the record">
      <div><h3>Correct the record</h3><p className="sa-hint">For missed scans and mistakes. Each change needs a reason.</p></div>
      <div className="sa-list">{fixes.map(card)}</div>
    </section>}
  </>;
}
