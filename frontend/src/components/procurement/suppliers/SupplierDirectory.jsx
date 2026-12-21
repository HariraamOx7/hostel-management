import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Input, Skeleton } from 'antd';
import { useNavigate } from 'react-router-dom';
import api from '../../../services/api';
import Alert from '../../common/WorkspaceAlert';
import DataTable from '../../ui/DataTable';
import Panel from '../../ui/Panel';
import StatusBadge from '../../ui/StatusBadge';
import { statusOf } from '../procurementStatus';
import { errorText } from '../procurementFormat';
import { SUPPLIER_TABS, supplierPath } from './supplierFields';
import SupplierCreatePanel from './SupplierCreatePanel';
import './suppliers.css';

const nextStep = row => ({
  to_verify: 'Review details', pending_profile: row.legacy ? 'Create profile' : 'Waiting for supplier',
  needs_changes: 'Waiting for supplier', active: 'View', inactive: 'View',
})[row.status] || 'View';

export default function SupplierDirectory() {
  const navigate = useNavigate();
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
  const columns = [
    { key: 'name', label: 'Business', render: row => <span><strong>{row.name}</strong><br /><small>{row.code}</small></span> },
    { key: 'contact', label: 'Contact', render: row => <span>{row.owner || '—'}<br /><small>{row.phone || row.email || ''}</small></span> },
    { key: 'gst', label: 'GST number', render: row => row.gst || '—' },
    { key: 'inventories', label: 'Inventories', numeric: true },
    { key: 'status', label: 'Status', render: row => <StatusBadge dot tone={statusOf('supplier', row.status).tone}>{statusOf('supplier', row.status).label}</StatusBadge> },
    { key: 'next', label: 'Next step', render: nextStep },
  ];

  return <div className="supplier-page">
    <div className="supplier-toolbar">
      <Input.Search aria-label="Search suppliers" placeholder="Search by business, owner or GST" allowClear value={query}
        onChange={event => setQuery(event.target.value)} onSearch={value => setApplied(value.trim())} />
      <Button type="primary" onClick={() => setAdding(true)}>Add supplier</Button>
    </div>
    {error && <Alert persistent type="error" showIcon title={error} action={<Button onClick={load}>Retry</Button>} />}
    {!data && !error && <Skeleton active />}
    {data && <Panel title={SUPPLIER_TABS.find(([key]) => key === current)[1]} count={rows.length}
      extra={<div className="supplier-tabs" role="tablist" aria-label="Supplier status">
        {SUPPLIER_TABS.map(([key, label]) => <Button key={key} role="tab" aria-selected={key === current}
          type={key === current ? 'primary' : 'default'} onClick={() => setTab(key)}>{label} ({counts[key] || 0})</Button>)}
      </div>}>
      <DataTable label="Suppliers" columns={columns} rows={rows} rowHref={row => supplierPath(row.id)}
        empty={applied ? 'No matching suppliers' : 'No suppliers in this group'}
        emptyReason={applied ? 'Clear the search to see every supplier.' : undefined} />
    </Panel>}
    <SupplierCreatePanel open={adding} onClose={() => setAdding(false)} onCreated={id => { setAdding(false); navigate(supplierPath(id)); }} />
  </div>;
}
