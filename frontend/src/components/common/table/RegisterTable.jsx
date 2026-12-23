import React, { useState } from 'react';
import { Table } from 'antd';
import Alert from '../WorkspaceAlert';
import { expandDetail } from './ExpandDetail';
import './RegisterTable.css';

const controls = 'a, button, input, select, textarea, label, summary, [role="button"], [role="switch"], [role="checkbox"], .ant-select, .ant-picker, .ant-table-selection-column';

/** A click that was meant for the row itself: not a control, a portal popup or a text selection. */
export function isRowClick(event) {
  const row = event.currentTarget;
  const { target } = event;
  if (!row.contains(target)) return false;
  const control = target.closest?.(controls);
  if (control && row.contains(control)) return false;
  return !window.getSelection?.()?.toString();
}

/*
 * The shared record list. Accepts every Ant Design Table prop, plus:
 *   detail       row => node. Adds the chevron and opens the row on click.
 *   canExpand    row => boolean.
 *   onRowClick   row => void, for rows that open a page or side panel instead.
 *   emptyText / noMatchText / filtering
 *   error        message shown above the table.
 */
export default function RegisterTable({ detail, canExpand, onRowClick, onRow, rowKey = 'key', rowClassName, emptyText, noMatchText = 'Nothing matches these filters.', filtering, error, locale, expandable, className, ...props }) {
  const [openKeys, setOpenKeys] = useState([]);
  const keyOf = (record, index) => typeof rowKey === 'function' ? rowKey(record, index) : record[rowKey];
  const clickable = record => Boolean(onRowClick) || Boolean(detail && (!canExpand || canExpand(record)));
  // A page may hold the open rows itself through `expandable`.
  const keys = expandable?.expandedRowKeys ?? openKeys;
  const setKeys = next => { setOpenKeys(next); expandable?.onExpandedRowsChange?.(next); };
  const config = detail ? expandDetail(detail, {
    ...(canExpand ? { rowExpandable: canExpand } : {}),
    ...expandable,
    expandedRowKeys: keys,
    onExpandedRowsChange: next => setKeys([...next]),
  }) : expandable;
  const emptyMessage = filtering ? noMatchText : emptyText;
  return (
    <>
      {error && <Alert showIcon type="error" title={error} />}
      <Table
        {...props}
        className={['register-table', className].filter(Boolean).join(' ')}
        rowKey={rowKey}
        expandable={config}
        locale={emptyMessage ? { ...locale, emptyText: <div className="register-empty">{emptyMessage}</div> } : locale}
        rowClassName={(record, index, indent) => [
          typeof rowClassName === 'function' ? rowClassName(record, index, indent) : rowClassName,
          clickable(record) && 'register-row-clickable',
        ].filter(Boolean).join(' ')}
        onRow={(record, index) => {
          const own = onRow?.(record, index) || {};
          if (!clickable(record)) return own;
          return {
            ...own,
            onClick: event => {
              own.onClick?.(event);
              if (event.defaultPrevented || !isRowClick(event)) return;
              if (onRowClick) return onRowClick(record);
              const key = keyOf(record, index);
              setKeys(keys.includes(key) ? keys.filter(entry => entry !== key) : [...keys, key]);
            },
          };
        }}
      />
    </>
  );
}
