import { useMemo, useState } from 'react';
import moment from 'moment';
import { reportText, reportView } from '../../../utils/reportView';

/*
 * Search, filters and sort for a list of records held in the browser. A page only
 * describes its fields:
 *
 *   { key, label, type: 'date' | 'number' | 'choice' | 'text', get: row => value,
 *     sortLabel?, sortable?: false, filter?: false, allLabel?, options? }
 *
 * `get` may return an array for a choice field (a purchase has many items).
 * `text` fields are searched and sorted but have no filter.
 */
const emptyFilter = value => value == null || value === '' || (Array.isArray(value) && !value.length);

function read(field, row) {
  const value = field.get ? field.get(row) : row[field.key];
  if (value == null || value === '') return value;
  if (field.type === 'date') return moment(value).format('YYYY-MM-DD');
  if (field.type === 'number') return Number(value);
  return value;
}

export default function useTableView(rows = [], fields = [], { searchText, initialSearch = '' } = {}) {
  const [search, setSearch] = useState(initialSearch);
  // { field: { value } | { from, to } | { min, max } }
  const [filters, setFilters] = useState({});
  const [sort, setSort] = useState({ field: undefined, order: 'ascend' });

  const records = rows.map(row => ({ row, data: Object.fromEntries(fields.map(field => [field.key, read(field, row)])) }));
  const query = search.trim().toLowerCase();
  const found = records.filter(({ row, data }) => !query
    || (searchText ? String(searchText(row)) : Object.values(data).map(reportText).join(' ')).toLowerCase().includes(query));
  const source = new Map(found.map(record => [record.data, record.row]));
  const applied = Object.fromEntries(Object.entries(filters).map(([key, filter]) => [key, {
    ...filter, values: emptyFilter(filter.value) ? [] : [reportText(filter.value)],
  }]));
  const visible = reportView(found.map(record => record.data), { filters: applied, sort }).map(data => source.get(data));

  const options = useMemo(() => Object.fromEntries(fields.filter(field => field.type === 'choice').map(field => [field.key,
    field.options || [...new Set(rows.flatMap(row => [].concat(read(field, row))).filter(value => value != null && value !== '').map(reportText))]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(value => ({ value, label: value })),
  // Field lists are rebuilt every render; only the rows change the options.
  ])), [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeCount = Object.values(filters).reduce((count, filter) => count + Object.values(filter).filter(value => !emptyFilter(value)).length, 0)
    + (sort.field ? 1 : 0);
  const invalid = fields.map(field => ({ field, filter: filters[field.key] || {} })).find(({ filter: { from, to, min, max } }) =>
    (from && to && from > to) || (!emptyFilter(min) && !emptyFilter(max) && Number(min) > Number(max)));

  return {
    fields, search, setSearch, filters, sort, setSort, options, activeCount,
    rows: visible,
    total: rows.length,
    filtering: Boolean(query) || activeCount > 0,
    rangeError: !invalid ? '' : invalid.filter.from ? 'End date must be on or after the start date.' : 'Maximum value must be at least the minimum.',
    setFilter: (key, changes) => setFilters(current => ({ ...current, [key]: { ...current[key], ...changes } })),
    clear: () => { setSearch(''); setFilters({}); setSort({ field: undefined, order: 'ascend' }); },
  };
}
