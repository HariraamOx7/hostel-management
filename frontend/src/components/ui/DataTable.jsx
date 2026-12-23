import { Fragment, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import EmptyState from './EmptyState';
import './ui.css';
import '../common/table/ExpandDetail.css';

export default function DataTable({ label, columns, rows, loading, emptyAction, empty = 'No records for this selection.', emptyReason, sort, onSort, rowHref, detail, canExpand }) {
  const [openKeys, setOpenKeys] = useState([]);
  const toggle = key => setOpenKeys(current => current.includes(key) ? current.filter(entry => entry !== key) : [...current, key]);
  if (loading) return <div role="status">Loading {label}…</div>;
  if (!rows?.length) return <EmptyState action={emptyAction} title={empty} reason={emptyReason} />;
  return <table className={onSort ? 'ui-table ui-table-sortable' : 'ui-table'} aria-label={label} role="table">
    <thead role="rowgroup"><tr role="row">{columns.map(column => {
      const sortable = onSort && column.sortable !== false;
      const direction = sortable && sort?.key === column.key ? sort.direction : undefined;
      const Indicator = direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ArrowUpDown;
      return <th role="columnheader" key={column.key} scope="col" aria-sort={direction} className={column.numeric ? 'ui-numeric' : undefined}>
        {sortable ? <button type="button" className="ui-sort-button" onClick={() => onSort(column.key)}>
          <span>{column.label}</span><Indicator size={14} aria-hidden="true" />
        </button> : column.label}
      </th>;
    })}{detail && <th role="columnheader" scope="col" className="ui-toggle-cell"><span className="sr-only">Details</span></th>}</tr></thead>
    <tbody role="rowgroup">{rows.map(row => {
      const href = rowHref?.(row);
      const key = row.key ?? row.id;
      const open = openKeys.includes(key);
      // A linked row already opens its page, so only the chevron expands it.
      const expandable = detail && (!canExpand || canExpand(row));
      const rowToggles = expandable && !href;
      return <Fragment key={key}><tr role="row" className={href ? 'ui-table-linked-row' : rowToggles ? 'ui-table-toggle-row' : undefined}
        onClick={rowToggles ? event => { if (!event.target.closest('a, button, input, select, textarea, label, summary') && !window.getSelection?.()?.toString()) toggle(key); } : undefined}>
        {columns.map((column, index) => {
          const content = column.render ? column.render(row) : (row[column.key] ?? '—');
          return <td role="cell" key={column.key} data-label={index ? column.label : undefined} className={column.numeric ? 'ui-numeric' : undefined}>
            {href && !index ? <Link className="ui-table-row-link" to={href}>{content}</Link> : content}
          </td>;
        })}
        {detail && <td role="cell" className="ui-toggle-cell">{expandable && <button type="button" className="expand-detail-toggle" aria-expanded={open}
          aria-label={open ? 'Collapse row' : 'Expand row'} onClick={() => toggle(key)}>
          {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        </button>}</td>}
      </tr>
      {expandable && open && <tr role="row" className="ui-table-detail-row"><td role="cell" colSpan={columns.length + 1}>{detail(row)}</td></tr>}
      </Fragment>;
    })}</tbody>
  </table>;
}
