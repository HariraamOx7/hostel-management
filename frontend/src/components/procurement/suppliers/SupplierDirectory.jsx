import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Input } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../../services/api';
import Panel from '../../ui/Panel';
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
  const [query, setQuery] = useState('');
  const [applied, setApplied] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    setError('');
    return api.get('/procurement/suppliers', { params: applied ? { q: applied } : {} })
      .then(response => setData(response.data.data))
      .catch(failure => setError(errorText(failure)));
  }, [applied]);
  useEffect(() => { load(); }, [load]);

  const counts = data?.counts || {};
  // Open on To verify when it has work, otherwise on Active.
  const current = tab || (counts.to_verify ? 'to_verify' : 'active');
  const rows = useMemo(() => (data?.suppliers || []).filter(row => row.status === current), [data, current]);
  const total = Object.values(counts).reduce((sum, count) => sum + Number(count || 0), 0);
  const columns = [
    { key: 'name', label: 'Business', render: row => <><strong>{row.name}</strong><br/><small>{row.code}</small></> },
    { key: 'contact', label: 'Contact', render: row => <>{row.owner || '—'}<br/><small className="proc-wrap">{row.phone || row.email || ''}</small></> },
    { key: 'gst', label: 'GST number', render: row => <span className="supplier-code">{row.gst || '—'}</span> },
    { key: 'inventories', label: 'Inventories', numeric: true },
    { key: 'next', label: 'Next step', render: row => nextStep(row) || <span className="proc-muted">No action</span> },
  ];

  return <ProcurementPage title="Suppliers" description={data ? `Add suppliers, check their details and choose who can quote. ${total} ${applied ? 'matching' : 'in total'}.` : 'Add suppliers, check their details and choose who can quote.'}
    actions={<Button type="primary" onClick={() => setAdding(true)}>Add supplier</Button>}>
    {error && <LoadProblem error={error} onRetry={load}/>}
    {!data && !error && <LoadingPanel label="Suppliers"/>}
    {data && <Panel title={SUPPLIER_TABS.find(([key]) => key === current)[1]} count={rows.length}>
      <div className="supplier-tools">
        <div className="supplier-tabs" role="tablist" aria-label="Supplier status">
          {SUPPLIER_TABS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={key === current} onClick={() => setTab(key)}
            className={!counts[key] ? 'is-empty' : key === 'to_verify' ? 'needs-work' : undefined}>{label} ({counts[key] || 0})</button>)}
        </div>
        <Input.Search aria-label="Search suppliers" placeholder="Business, owner or GST" allowClear value={query}
          onChange={event => setQuery(event.target.value)} onSearch={value => setApplied(value.trim())}/>
      </div>
      <PagedTable key={current} label="Suppliers" columns={columns} rows={rows} rowHref={row => ({ pathname: supplierPath(row.id), search: location.search })}
        empty={applied ? 'No matching suppliers' : 'No suppliers in this group'}
        emptyReason={applied ? 'Clear the search to see every supplier.' : undefined}/>
    </Panel>}
    <SupplierCreatePanel open={adding} inventories={inventories} onClose={() => setAdding(false)} onCreated={id => { setAdding(false); navigate({ pathname: supplierPath(id), search: location.search }); }}/>
  </ProcurementPage>;
}
