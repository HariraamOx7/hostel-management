import ProcurementPilotFeedback from './ProcurementPilotFeedback';
import ProcurementReports from './ProcurementReports';
import { ProcurementPreferences, ProcurementReminders } from './ProcurementNotifications';
import FinanceWorkspace from './FinanceWorkspace';
import React, { useState } from 'react';
import { Select, Skeleton } from 'antd';
import EmptyState from '../ui/EmptyState';
import ProcurementOverview from './ProcurementOverview';
import ProcurementPage from './ProcurementPage';
import { Navigate, useLocation } from 'react-router-dom';
import { requirementsPath } from './procurementRoutes';
import RequirementWorkspace from './RequirementWorkspace';
import RequestEditorPage from './RequestEditorPage';
import SupplierDirectory from './suppliers/SupplierDirectory';
import SupplierRecord from './suppliers/SupplierRecord';
import SupplierProfilePage from './suppliers/SupplierProfilePage';
import BiddingWorkspace from './BiddingWorkspace';
import ManagedOrdersWorkspace from './ManagedOrdersWorkspace';
import './procurement.css';

const titles = { requirements: 'Requirements', 'requirements/new': 'New requirement', 'requirements/revise': 'Revise requirement' };
const describe = (page, role) => page === 'requirements'
  ? role === 'admin' ? 'Open a period, then review what each inventory asks for.' : 'Raise requirements while a period is open, and follow each decision.'
  : page === '' ? role === 'supplier' ? 'Quotations to send, orders to dispatch and money due, most urgent first.' : 'What needs you next, most urgent first.' : undefined;

function InventoryPage({ inventoryId, role, page, requestId }) {
  if (page === 'requirements/new' || page === 'requirements/revise') return <RequestEditorPage inventoryId={inventoryId} requestId={requestId}/>;
  if (page === 'requirements') return <RequirementWorkspace inventoryId={inventoryId} role={role}/>;
  return <ProcurementOverview inventoryId={inventoryId} role={role}/>;
}

function ProcurementWorkspaceContent({ inventories, role, selectedId, page = '', requestId = null }) {
  const location = useLocation();
  const [choice, setChoice] = useState(()=>Number(new URLSearchParams(location.search).get('inventory_id'))||null);
  if (!inventories) return <Skeleton active/>;
  if (page === 'notifications') return <ProcurementPage title="Notification preferences" description="Choose which procurement events reach you, and how."><ProcurementPreferences/></ProcurementPage>;
  if (page === 'reminders') return <ProcurementPage title="Reminders and delivery log" description="When reminders go out, and whether each one arrived."><ProcurementReminders/></ProcurementPage>;

  // Supplier pages need no inventory, so a supplier who is still being verified can use them.
  if (page === 'profile' && role === 'supplier') return <section className="proc-page"><SupplierProfilePage/></section>;
  if (page === 'suppliers' && role === 'admin') return <SupplierDirectory inventories={inventories}/>;
  if (page === 'suppliers/detail' && role === 'admin') return <section className="proc-page"><SupplierRecord key={requestId} supplierId={requestId} inventories={inventories}/></section>;
  if (role === 'supplier' && !inventories.length && page === '') return <Navigate to={{ pathname: '/procurement/profile', search: location.search }} replace/>;
  const scoped = selectedId == null ? inventories : inventories.filter(row => row.id === selectedId);
  if (!scoped.length) return <EmptyState title="Procurement is not available in this workspace" reason="Ask an administrator to assign an inventory to you."/>;
  if (page === 'reports') return <ProcurementPage title="Procurement reports" description="Filter a report, check it on screen, then export it."><ProcurementReports inventories={scoped}/></ProcurementPage>;

  // Admin and finance lists cover every permitted inventory, whatever inventory is selected elsewhere.
  const scope = inventories.length === 1 ? inventories[0].name : 'All inventories';
  if (['invoices', 'invoices/new', 'invoices/detail', 'payments'].includes(page)) return <FinanceWorkspace key={page + ':' + requestId + ':' + scoped[0].id} page={page} id={requestId} role={role} scope={scope}/>;
  if (['rounds/compare', 'orders', 'orders/detail'].includes(page)) {
    // Mess staff see one inventory's orders at a time, so the scope names that inventory.
    return <ManagedOrdersWorkspace key={page + ':' + requestId + ':' + scoped[0].id} page={page} id={requestId} role={role} inventoryId={scoped[0].id} scope={role === 'mess' ? scoped[0].name : scope}/>;
  }
  if (['rounds', 'rounds/new', 'rounds/detail', 'opportunities', 'opportunities/detail', 'quotes'].includes(page)) {
    return <BiddingWorkspace key={page + ':' + requestId} page={page} id={requestId} role={role}/>;
  }
  const current = scoped.find(row => row.id === choice) || scoped[0];
  const editing = page.startsWith('requirements/');
  return <ProcurementPage title={titles[page] || (role === 'supplier' ? 'Supplier overview' : 'Procurement')} description={describe(page, role)}
    backTo={editing ? { pathname: requirementsPath, search: location.search } : undefined}
    backLabel={editing ? 'Requirements' : undefined}
    scope={scoped.length === 1 || editing ? current.name : undefined}
    actions={scoped.length > 1 && !editing && <Select aria-label="Procurement inventory" value={current.id}
      style={{ minWidth: 220, maxWidth: '100%' }} onChange={setChoice}
      options={scoped.map(row => ({ value: row.id, label: row.name }))}/>}>
    <InventoryPage key={current.id} inventoryId={current.id} role={role} page={page} requestId={requestId}/>
  </ProcurementPage>;
}

export default function ProcurementWorkspace(props){
  return <div className="proc-area"><ProcurementWorkspaceContent {...props}/>{props.inventories?.length>0&&<ProcurementPilotFeedback role={props.role} overview={!props.page}/>}</div>;
}
