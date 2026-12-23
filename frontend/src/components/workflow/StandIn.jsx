import { useState } from 'react';
import { Button, Input } from 'antd';
import { Check, Clock3, ShieldCheck, UserRoundX } from 'lucide-react';
import './StandIn.css';

const icons = { done: Check, missing: UserRoundX, waiting: Clock3, you: ShieldCheck };
const captions = { done: 'Approved', missing: 'Not on record', waiting: 'Waiting', you: 'You, last' };

// Shown only when a parent or tutor does not exist, so the warden can cover that step.
export default function StandIn({ standIn, busy, onSubmit }) {
  const [role, setRole] = useState('');
  const [note, setNote] = useState('');
  const close = () => { setRole(''); setNote(''); };
  return <section className="ap-card standin" aria-label="Missing approver">
    <div className="standin-head">
      <h3>The approval chain has a gap</h3>
      <p>No {standIn.roles.map(entry => entry.role.toLowerCase()).join(' or ')} is on record, so this request cannot move on its own.</p>
    </div>
    <ol className="standin-chain">
      {standIn.chain.map(step => {
        const state = step.role === 'Warden' && step.state === 'waiting' ? 'you' : step.state;
        const Icon = icons[state];
        return <li key={step.role} data-state={state}>
          <span aria-hidden="true"><Icon size={18}/></span>
          <strong>{step.role}</strong><small>{captions[state]}</small>
        </li>;
      })}
    </ol>
    {!role ? <div className="standin-choices">
      {standIn.roles.map(entry => <Button key={entry.role} type="primary" onClick={() => setRole(entry.role)}>
        Stand in for {entry.role.toLowerCase()}</Button>)}
    </div> : <div className="standin-form">
      <p>Approving {standIn.roles.find(entry => entry.role === role)?.items.join(', ')} for the {role.toLowerCase()}. Your name and reason are saved in the timeline.</p>
      <Input.TextArea aria-label="Reason for standing in" placeholder="How did you confirm this? For example, spoke to the father by phone."
        rows={3} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} autoFocus/>
      <div className="standin-choices">
        <Button type="primary" loading={busy} disabled={!note.trim()}
          onClick={async () => { if (await onSubmit(role, note.trim())) close(); }}>Approve for {role.toLowerCase()}</Button>
        <Button disabled={busy} onClick={close}>Cancel</Button>
      </div>
    </div>}
  </section>;
}
