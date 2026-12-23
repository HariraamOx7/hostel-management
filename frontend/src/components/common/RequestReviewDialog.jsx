import React from 'react';
import { Button } from 'antd';
import SidePanel from './SidePanel';
import './RequestReviewDialog.css';

export default function RequestReviewDialog({ title, status, open, onClose, busy, resident, hostel, person, details = [], actions, children }) {
  const close = () => { if (!busy) onClose(); };

  return <SidePanel className="request-review" open={open} width={720}
    title={<><div className="request-review-heading">{title}</div>{status && <div className="request-review-status">{status}</div>}</>}
    onCancel={close} closable={!busy} keyboard={!busy} mask={{ closable: !busy }}
    footer={<div className="request-review-actions">
      <Button disabled={busy} onClick={close}>Close</Button>
      {actions}
    </div>}>
    {person && <div className="request-review-person">{person}{hostel && <span className="request-review-place">{hostel}</span>}</div>}
    {!person && (resident || hostel) &&<dl className="request-review-identity">
      {resident && <div><dt>Resident</dt><dd><strong>{resident}</strong></dd></div>}
      {hostel && <div className="request-review-hostel"><dt>Hostel</dt><dd>{hostel}</dd></div>}
    </dl>}
    {details.length > 0 && <dl className="request-review-details">
      {details.map(([label, value], index) => <div key={`${label}-${index}`}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
    </dl>}
    {children}
  </SidePanel>;
}
