import React, { useEffect, useEffectEvent, useState } from 'react';
import { Alert } from 'antd';
import { X } from 'lucide-react';
import { NOTIFICATION_DURATION_MS } from '../../../../shared/notificationPolicy';
import './InfoNotice.css';

function textKey(value) {
  return typeof value === 'string' || typeof value === 'number' ? value : '';
}

export default function WorkspaceAlert(props) {
  const { type, banner, title, message, description } = props;
  const contentKey = JSON.stringify([type, banner, textKey(title), textKey(message), textKey(description)]);
  return <TimedAlert key={contentKey} {...props} />;
}

function TimedAlert({
  action,
  closable,
  onClose,
  onDismiss,
  persistent = Boolean(action),
  className = '',
  closeLabel = 'Dismiss notification',
  ...props
}) {
  const [visible, setVisible] = useState(true);

  const expire = useEffectEvent(() => {
    setVisible(false);
    onDismiss?.();
  });

  useEffect(() => {
    if (persistent) return;
    const timer = setTimeout(expire, NOTIFICATION_DURATION_MS);
    return () => clearTimeout(timer);
  }, [persistent]);

  if (!visible) return action || null;

  const customClosable = typeof closable === 'object' && closable !== null ? closable : {};
  const closeConfig = {
    closeIcon: <X size={15} aria-hidden="true" />,
    'aria-label': closeLabel,
    ...customClosable,
    ...(customClosable.closeIcon === true ? { closeIcon: <X size={15} aria-hidden="true" /> } : {}),
  };

  return (
    <Alert
      {...props}
      className={['workspace-alert', className].filter(Boolean).join(' ')}
      action={action}
      closable={closeConfig}
      onClose={event => {
        setVisible(false);
        onDismiss?.();
        onClose?.(event);
      }}
    />
  );
}
