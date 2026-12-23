import React, { useCallback, useEffect, useState } from 'react';
import { Button } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../../services/api';
import StatusTabs from '../../ui/StatusTabs';
import TableFilters from '../../common/table/TableFilters';
import useTableView from '../../common/table/useTableView';
import { errorText } from '../procurementFormat';
import ProcurementPage, { LoadingPanel, LoadProblem, PagedTable } from '../ProcurementPage';
import { SUPPLIER_TABS, supplierPath } from './supplierFields';
import SupplierCreatePanel from './SupplierCreatePanel';
import './suppliers.css';

// Only a step someone still has to take. Active and inactive suppliers need nothing.
const nextStep = row => ({
  to_verify: 'Review details', pending_profile: row.legacy ? 'Create profile' : 'Waiting for supplier', needs_changes: 'Waiting for supplier',
})[row.status];

export default function SupplierDirectory({ inventories = [] }) {
  const navigate = useNavigate(), location = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    setError('');
    return api.get('/procurement/suppliers')
      .then(response => setData(response.data.data))
      .catch(failure => setError(errorText(failure)));
  }, []);
  useEffect(() => { load(); }, [load]);

  const view = useTableView(data?.suppliers || [], [
    { key: 'name', label: 'Business', type: 'text' },
    { key: 'next', label: 'Next step', type: 'choice', get: row => nextStep(row) || 'No action' },
    { key: 'gst', label: 'GST number', type: 'choice', sortable: false, get: row => row.gst ? 'Provided' : 'Missing' },
    { key: 'inventories', label: 'Inventories', type: 'number' },
  ], { searchText: row => [row.name, row.code, row.owner, row.gst, row.phone, row.email].join(' ') });
  const inTab = key => view.rows.filter(row => row.status === key);
  const counts = data?.counts || {};
  // Open on To verify when it has work, otherwise on Active.
  const current = tab || (counts.to_verify ? 'to_verify' : 'active');
  // By name until the reader picks their own sorting.
  const rows = view.sort.field ? inTab(current) : inTab(current).sort((a, b) => a.name.localeCompare(b.name));
  const total = (data?.suppliers || []).length;
  const columns = [
    { key: 'name', label: 'Business', render: row => <><strong>{row.name}</strong><br/><small>{row.code}</small></> },
    { key: 'contact', label: 'Contact', render: row => <>{row.owner || '—'}<br/><small className="proc-wrap">{row.phone || row.email || ''}</small></> },
    { key: 'gst', label: 'GST number', render: row => <span className="supplier-code">{row.gst || '—'}</span> },
    { key: 'inventories', label: 'Inventories', numeric: true },
    { key: 'next', label: 'Next step', render: row => nextStep(row) || <span className="proc-muted">No action</span> },
  ];

  return <ProcurementPage title="Suppliers" description={data ? `Add suppliers, check their details and choose who can quote. ${total} in total.` : 'Add suppliers, check their details and choose who can quote.'}
    actions={<Button type="primary" onClick={() => setAdding(true)}>Add supplier</Button>}>
    {error && <LoadProblem error={error} onRetry={load}/>}
    {!data && !error && <LoadingPanel label="Suppliers"/>}
    {data && <section className="supplier-directory" aria-label={SUPPLIER_TABS.find(([key]) => key === current)[1]}>
      <StatusTabs label="Supplier status" value={current} onChange={setTab}
        tabs={SUPPLIER_TABS.map(([key, label]) => ({ key, label, count: inTab(key).length, urgent: key === 'to_verify' }))}/>
      <TableFilters view={view} searchLabel="Search suppliers" searchPlaceholder="Business, owner or GST"/>
      <PagedTable key={current} label="Suppliers" columns={columns} rows={rows} rowHref={row => ({ pathname: supplierPath(row.id), search: location.search })}
        empty={view.filtering ? 'No matching suppliers' : 'No suppliers in this group'}
        emptyReason={view.filtering ? 'Clear the filters to see every supplier.' : undefined}/>
    </section>}
    <SupplierCreatePanel open={adding} inventories={inventories} onClose={() => setAdding(false)} onCreated={id => { setAdding(false); navigate({ pathname: supplierPath(id), search: location.search }); }}/>
  </ProcurementPage>;
}
