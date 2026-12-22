import React from 'react';
import { InputNumber, Select } from 'antd';
import { Plus, Trash2, TriangleAlert } from 'lucide-react';
import { PermissionButton as Button } from '../common/PermissionControls';
import './Consumption.css';

const amount = value => Number(Number(value).toFixed(2)).toLocaleString('en-IN');
const unitOf = item => item?.UOM?.abbreviation || item?.unit || '';

// One ledger for both daily and monthly totals: what is in stock, what was used, what will remain.
export default function ConsumptionRegister({ rows, items, rowKey, disabled, onChange, onAdd, onRemove, summary, action }) {
  const byId = new Map(items.map(item => [item.id, item]));
  return (
    <div className="consumption-register">
      {rows.length > 0 && <div className="consumption-row consumption-head" aria-hidden="true">
        <span>Item</span><span>In stock</span><span>Quantity used</span><span>Stock after</span><span />
      </div>}
      {rows.length === 0 && <p className="consumption-empty">Add the items used in this period.</p>}
      {rows.map((row, index) => {
        const key = row[rowKey];
        const item = byId.get(row.item_id);
        const unit = unitOf(item);
        const stock = item?.current_stock == null ? null : Number(item.current_stock);
        const left = stock == null ? null : stock - Number(row.quantity || 0);
        const short = left != null && left < 0;
        const low = !short && left != null && item.minimum_stock != null && left <= Number(item.minimum_stock);
        return (
          <div key={key} className={`consumption-row${short ? ' consumption-row-short' : ''}`}>
            <Select id={`consumption-item-${key}`} className="consumption-item" aria-label={`Item ${index + 1}`} showSearch optionFilterProp="label"
              placeholder="Select an item" value={row.item_id ?? undefined} disabled={disabled}
              options={items.map(option => ({ value: option.id, label: option.name,
                disabled: rows.some(other => other[rowKey] !== key && other.item_id === option.id) }))}
              optionRender={option => {
                const choice = byId.get(option.value);
                return <span className="consumption-option"><span>{option.label}</span>
                  {choice?.current_stock != null && <span>{amount(choice.current_stock)} {unitOf(choice)}</span>}</span>;
              }}
              onChange={value => onChange(key, 'item_id', value)} />
            <div className="consumption-figure" data-label="In stock">{stock == null ? '–' : `${amount(stock)} ${unit}`}</div>
            <InputNumber id={`consumption-quantity-${key}`} className="consumption-quantity" aria-label={`Quantity ${index + 1}`}
              placeholder="Quantity" min={0} max={99999999.99} precision={2} suffix={unit || undefined} value={row.quantity || null}
              disabled={disabled} onChange={value => onChange(key, 'quantity', value)} />
            <div className="consumption-figure consumption-after" data-label="Stock after">
              {left == null || !row.quantity ? '–' : short
                ? <span className="consumption-danger"><TriangleAlert size={14} aria-hidden="true" />Short by {amount(-left)} {unit}</span>
                : <><span>{amount(left)} {unit}</span>{low && <span className="consumption-warning">Low stock</span>}</>}
            </div>
            <Button className="consumption-remove" type="text" aria-label="Remove item" title="Remove item"
              icon={<Trash2 size={16} />} disabled={disabled} onClick={() => onRemove(key)} />
          </div>
        );
      })}
      <div className="consumption-footer">
        <Button permissionAction="create" icon={<Plus size={16} />} disabled={disabled} onClick={onAdd}>Add item</Button>
        <div className="consumption-submit">
          {summary && <span>{summary}</span>}
          {action}
        </div>
      </div>
    </div>
  );
}
