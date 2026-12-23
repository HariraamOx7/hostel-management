import React from 'react';
import { Button, Dropdown } from 'antd';
import { MoreHorizontal } from 'lucide-react';
import EditButton from './EditButton';
import './RowActions.css';

/*
 * One row, one verb: the likeliest next step stays visible, everything else sits
 * in a menu with destructive choices last.
 * items: { key, label, onClick, danger?, disabled?, hint?, icon? }; `hint` says why an item is disabled.
 */
export default function RowActions({ primary, items = [], label = 'More actions' }) {
  const entries = items.filter(Boolean);
  const toEntry = ({ key, label: text, danger, disabled, hint, icon }) => ({ key, danger, disabled, icon,
    label: <span className="row-menu-item">{text}{disabled && hint && <small>{hint}</small>}</span> });
  const safe = entries.filter(item => !item.danger), risky = entries.filter(item => item.danger);
  const menu = {
    items: [...safe.map(toEntry), ...(safe.length && risky.length ? [{ type: 'divider' }] : []), ...risky.map(toEntry)],
    onClick: ({ key, domEvent }) => { domEvent?.stopPropagation(); entries.find(item => item.key === key)?.onClick(); },
  };
  const { label: primaryLabel, ariaLabel, ...primaryProps } = primary || {};
  const Primary = primaryLabel === 'Edit' ? EditButton : Button;
  return <span className="row-actions">
    {primary && <Primary size="small" aria-label={ariaLabel} {...primaryProps}>{primaryLabel}</Primary>}
    {entries.length > 0 && <Dropdown menu={menu} trigger={['click']} placement="bottomRight">
      <Button size="small" type="text" className="row-actions-more" aria-label={label} icon={<MoreHorizontal size={18} aria-hidden="true" />} />
    </Dropdown>}
  </span>;
}
