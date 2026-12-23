import React from 'react';
import { Input, Select } from 'antd';
import { RotateCcw, Search } from 'lucide-react';
import { PermissionButton as Button } from '../PermissionControls';
import WorkspaceToolbar from '../WorkspaceToolbar';
import FilterPanel from './FilterPanel';
import './RegisterTable.css';

const bounds = { date: [['from', 'From'], ['to', 'To']], number: [['min', 'Minimum'], ['max', 'Maximum']] };
const directions = [{ value: 'ascend', label: 'Ascending' }, { value: 'descend', label: 'Descending' }];

/* Search box, summary and filter panel for a `useTableView` result. */
export default function TableFilters({ view, searchPlaceholder = 'Search', searchLabel = searchPlaceholder, sortAriaLabel = 'Sort by', summary, actions, className }) {
  const { fields, filters, sort, setSort, setFilter } = view;
  const sortOptions = fields.filter(field => field.sortable !== false).map(field => ({ value: field.key, label: field.sortLabel || field.label }));
  return (
    <div className="table-filters">
      <WorkspaceToolbar className={className}>
        <Input className="table-search" prefix={<Search size={16} aria-hidden="true" />} allowClear aria-label={searchLabel}
          placeholder={searchPlaceholder} value={view.search} onChange={event => view.setSearch(event.target.value)} />
        {actions}
        {summary && <p className="table-summary" role="status">{summary}</p>}
      </WorkspaceToolbar>
      <div className="report-preview">
        <FilterPanel activeCount={view.activeCount}>
          <div className="report-sort-controls">
            <div className="report-sort-field"><span>Sort by</span><Select allowClear aria-label={sortAriaLabel} placeholder="Original order" options={sortOptions}
              value={sort.field} onChange={field => setSort(current => ({ ...current, field }))} /></div>
            <div className="report-sort-field report-sort-direction"><span>Order</span><Select aria-label="Sort direction" value={sort.order} options={directions}
              onChange={order => setSort(current => ({ ...current, order: order || 'ascend' }))} /></div>
            <Button className="report-reset" icon={<RotateCcw size={14} />} onClick={view.clear}>Clear filters and sorting</Button>
          </div>
          <div className="report-filter-grid">
            {fields.filter(field => field.filter !== false && field.type !== 'text').map(field => (
              <div key={field.key} className="report-filter-field"><strong className="table-filter-label">{field.label}</strong>
                {field.type === 'choice'
                  ? <div className="report-filter-select"><Select allowClear showSearch optionFilterProp="label" style={{ width: '100%' }}
                    aria-label={`Filter by ${field.label.toLowerCase()}`} placeholder={field.allLabel || 'All'} options={view.options[field.key]}
                    value={filters[field.key]?.value} onChange={value => setFilter(field.key, { value })} /></div>
                  : <div className="report-filter-range">{bounds[field.type].map(([key, label]) => (
                    <label key={key}>{label}<input type={field.type} step="any" aria-label={`${field.label} ${label.toLowerCase()}`}
                      value={filters[field.key]?.[key] ?? ''} onChange={event => setFilter(field.key, { [key]: event.target.value })} /></label>
                  ))}</div>}
              </div>
            ))}
          </div>
        </FilterPanel>
        {view.rangeError && <p role="alert">{view.rangeError}</p>}
      </div>
    </div>
  );
}
