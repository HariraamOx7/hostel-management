import React, { useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import './InfoNotice.css';

const TONE_ICONS = {
  info: Info,
  warning: AlertTriangle,
  success: CheckCircle2,
  danger: AlertCircle,
  neutral: Info,
};

function readDismissed(storageKey) {
  if (!storageKey) return false;
  try {
    return localStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

function writeDismissed(storageKey) {
  if (!storageKey) return;
  try {
    localStorage.setItem(storageKey, '1');
  } catch {
    /* storage unavailable */
  }
}

export default function InfoNotice({
  tone = 'info',
  size = 'default',
  title,
  children,
  icon,
  action,
  storageKey,
  open,
  onClose,
  onDismiss,
  closeLabel = 'Dismiss info',
  role,
  className = '',
  style,
  'aria-label': ariaLabel,
  'aria-live': ariaLive,
  id,
}) {
  const [internalOpen, setInternalOpen] = useState(() => !readDismissed(storageKey));
  const isControlled = open !== undefined;
  const visible = isControlled ? open : internalOpen;

  if (!visible) return null;

  const resolvedTone = TONE_ICONS[tone] ? tone : 'info';
  const DefaultIcon = TONE_ICONS[resolvedTone];
  const showIcon = icon !== false;
  const iconSize = size === 'default' ? 16 : 14;
  const closeIconSize = size === 'default' ? 15 : 13;

  const handleDismiss = event => {
    if (!isControlled) setInternalOpen(false);
    writeDismissed(storageKey);
    onDismiss?.(event);
    onClose?.(event);
  };

  const classes = [
    'info-notice',
    `info-notice-${resolvedTone}`,
    size !== 'default' ? `info-notice-${size}` : '',
    className,
  ].filter(Boolean).join(' ');

  return (
    <div
      id={id}
      className={classes}
      style={style}
      role={role || (resolvedTone === 'danger' ? 'alert' : 'note')}
      aria-label={ariaLabel}
      aria-live={ariaLive}
    >
      {showIcon && (
        <span className="info-notice-icon" aria-hidden="true">
          {icon ?? <DefaultIcon size={iconSize} />}
        </span>
      )}
      <div className="info-notice-content">
        {title && <div className="info-notice-title">{title}</div>}
        {children && <div className="info-notice-body">{children}</div>}
        {action && <div className="info-notice-action">{action}</div>}
      </div>
      <button
        type="button"
        className="info-notice-close"
        aria-label={closeLabel}
        onClick={handleDismiss}
      >
        <X size={closeIconSize} aria-hidden="true" />
      </button>
    </div>
  );
}
