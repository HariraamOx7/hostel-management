import { Modal } from 'antd';
import { CircleHelp, TriangleAlert } from 'lucide-react';
import './confirmAction.css';

// One confirmation pattern for consequential actions. The title names the action
// and the record ("Remove supplier Kumar Traders?"), the confirm button repeats the
// action verb, and Cancel or Escape never writes. Destructive confirmations start
// focus on "Keep" so a stray Enter cannot remove anything; Ant Design returns focus
// to the opener when the dialog closes.
export default function confirmAction({ action, record, consequence, confirmLabel, keepLabel = 'Keep', danger = false, onConfirm, className = '' }) {
  const verb = String(action || '').trim();
  const title = record ? `${verb} ${record}?` : `${verb}?`;
  return Modal.confirm({
    title,
    icon: danger
      ? <TriangleAlert className="workspace-confirm-icon is-danger" size={22} aria-hidden="true" />
      : <CircleHelp className="workspace-confirm-icon" size={22} aria-hidden="true" />,
    content: consequence,
    okText: confirmLabel || verb,
    cancelText: keepLabel,
    okButtonProps: danger ? { danger: true } : undefined,
    focusable: { autoFocusButton: danger ? 'cancel' : 'ok' },
    closable: true,
    mask: { closable: false },
    className: `workspace-confirm ${className}`.trim(),
    onOk: onConfirm,
  });
}
