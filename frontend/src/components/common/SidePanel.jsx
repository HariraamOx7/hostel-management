import React from 'react';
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
}) {
  const close = onClose || onCancel;
  const canClose = closable && !confirmLoading;
  const actions = footer === undefined ? (
    <>
      <Button onClick={close} disabled={confirmLoading} {...cancelButtonProps}>{cancelText}</Button>
      <Button type="primary" onClick={onOk} loading={confirmLoading} {...okButtonProps}>{okText}</Button>
    </>
  ) : footer;
  const panelFooter = actions == null ? null : <div className="workspace-side-panel-actions">{actions}</div>;
  if (embedded) return (open ?? visible) ? <section className={`workspace-side-panel-embedded ${className}`}>
    <h3>{title}</h3><div className="workspace-side-panel-embedded-body">{children}</div>{panelFooter}
  </section> : null;
  const panelSize = size || (typeof width === 'number' ? `min(100%, ${width}px)` : `min(100%, ${width})`);
  return <Drawer placement="right" open={open ?? visible} title={title} extra={extra}
    size={panelSize} className={`workspace-side-panel ${className}`}
    onClose={canClose ? close : undefined} closable={canClose}
    keyboard={canClose && keyboard}
    mask={typeof mask === 'boolean' ? mask : { ...mask, closable: canClose && Boolean(mask?.closable ?? maskClosable ?? false) }}
    footer={panelFooter} destroyOnHidden={destroyOnHidden} forceRender={forceRender}
    afterOpenChange={value => { if (!value) afterClose?.(); }}
    styles={styles} zIndex={zIndex} getContainer={getContainer}>
    {children}
  </Drawer>;
}
