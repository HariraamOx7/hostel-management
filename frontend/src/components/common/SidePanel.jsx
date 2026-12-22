import React, { useRef, useState } from 'react';
import { Button, Drawer } from 'antd';
import './SidePanel.css';

// Common right-hand review and editing surface. Existing form handlers and
// custom footers can be supplied unchanged by callers.
export default function SidePanel({
  open, visible, title, onCancel, onClose, onOk, width = 640, size,
  footer, okText = 'Save changes', cancelText = 'Cancel', confirmLoading = false,
  okButtonProps, cancelButtonProps, closable = true, keyboard = true,
  mask, maskClosable, className = '', styles, destroyOnHidden, forceRender,
  afterClose, extra, children, embedded = false, zIndex, getContainer,
  subtitle, closePlacement,
}) {
  const close = onClose || onCancel;
  const pending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const busy = confirmLoading || submitting;
  const canClose = closable && !busy;
  const submit = event => {
    if (pending.current || busy) return;
    const result = (okButtonProps?.onClick || onOk)?.(event);
    if (!result?.then) return;
    pending.current = true;
    setSubmitting(true);
    return Promise.resolve(result).finally(() => {
      pending.current = false;
      setSubmitting(false);
    });
  };
  const actions = footer === undefined ? (
    <>
      <Button onClick={close} {...cancelButtonProps} disabled={busy || cancelButtonProps?.disabled}>{cancelText}</Button>
      <Button type="primary" {...okButtonProps} onClick={submit} loading={busy || okButtonProps?.loading}>{okText}</Button>
    </>
  ) : footer;
  const panelFooter = actions == null ? null : <div className="workspace-side-panel-actions" aria-busy={busy} inert={busy || undefined}>{actions}</div>;
  if (embedded) return (open ?? visible) ? <section className={`workspace-side-panel-embedded ${className}`}>
    <h3>{title}</h3><div className="workspace-side-panel-embedded-body">{children}</div>{panelFooter}
  </section> : null;
  const panelSize = size || (typeof width === 'number' ? `min(100%, ${width}px)` : `min(100%, ${width})`);
  return <Drawer placement="right" open={open ?? visible} extra={extra}
    title={subtitle ? <>{title}<span className="workspace-side-panel-subtitle">{subtitle}</span></> : title}
    size={panelSize} className={`workspace-side-panel ${className}`}
    onClose={canClose ? close : undefined} closable={canClose && closePlacement ? { placement: closePlacement } : canClose}
    keyboard={canClose && keyboard}
    mask={typeof mask === 'boolean' ? mask : { ...mask, closable: canClose && Boolean(mask?.closable ?? maskClosable ?? false) }}
    footer={panelFooter} destroyOnHidden={destroyOnHidden} forceRender={forceRender}
    afterOpenChange={value => { if (!value) afterClose?.(); }}
    styles={styles} zIndex={zIndex} getContainer={getContainer}>
    {children}
  </Drawer>;
}
