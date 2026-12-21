import ProcurementPilotFeedback from './ProcurementPilotFeedback';
import ProcurementReports from './ProcurementReports';
import { ProcurementPreferences, ProcurementReminders } from './ProcurementNotifications';
import FinanceWorkspace from './FinanceWorkspace';
import React, { useEffect, useState } from 'react';
import { Button, Card, Empty, List, Result, Select, Skeleton } from 'antd';
import WorkspaceContextHeader from '../common/WorkspaceContextHeader';
import api from '../../services/api';
import { Navigate, useLocation, Link } from 'react-router-dom';
import { requirementsPath } from './procurementRoutes';
import RequirementWorkspace from './RequirementWorkspace';
import RequestEditorPage from './RequestEditorPage';
import SupplierDirectory from './suppliers/SupplierDirectory';
import SupplierRecord from './suppliers/SupplierRecord';
import SupplierProfilePage from './suppliers/SupplierProfilePage';
import BiddingWorkspace from './BiddingWorkspace';
import ManagedOrdersWorkspace from './ManagedOrdersWorkspace';

function InventoryOverview({ inventoryId, role, page, requestId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    if(page!=='')return;
    api.get(`/procurement/inventories/${inventoryId}/overview`, { signal: controller.signal })
      .then(response => {
        if (!controller.signal.aborted) setData(response.data.data);
      })
      .catch(failure => {
        if (!controller.signal.aborted) setError(failure.response?.data?.message || 'Unable to load procurement.');
      });
    return () => controller.abort();
  }, [inventoryId, attempt, page]);
  if (page === 'requirements/new' || page === 'requirements/revise') return <RequestEditorPage inventoryId={inventoryId} requestId={requestId} onSaved={()=>setAttempt(value=>value+1)}/>;
  if (page === 'requirements') return <RequirementWorkspace inventoryId={inventoryId} role={role} onChanged={()=>setAttempt(value=>value+1)}/>;
  if (error) return <Result title={error} status="warning" extra={
    <Button onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry</Button>
  }/>;
  if (!data) return <Skeleton active/>;
  const queues=data.queues||[];
  return <div className="space-y-4">
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">{queues.map(queue=><a key={queue.key} href={'#queue-'+queue.key}><Card size="small"><div>{queue.label}</div><strong className="text-2xl">{queue.count}</strong></Card></a>)}</div>
    {!queues.some(queue=>queue.count>0)&&<Card><Empty description="All clear" image={Empty.PRESENTED_IMAGE_SIMPLE}/></Card>}
    {queues.filter(queue=>queue.count>0).map(queue=><Card id={'queue-'+queue.key} key={queue.key} title={queue.label} size="small">
      <List dataSource={queue.rows} renderItem={row=><List.Item><Link to={row.path}>{row.label}</Link><span>{row.detail}</span></List.Item>}/>
    </Card>)}
  </div>;

}

const titles = { suppliers: 'Suppliers', 'suppliers/detail': 'Supplier', profile: 'Profile & settings', requirements: 'Requirements', 'requirements/new': 'New requirement', 'requirements/revise': 'Revise requirement' };

function ProcurementWorkspaceContent({ inventories, role, selectedId, page = '', requestId = null }) {
  const location = useLocation();
  const [choice, setChoice] = useState(()=>Number(new URLSearchParams(location.search).get('inventory_id'))||null);
  if (!inventories) return <Skeleton active/>;
  if (page==='notifications'||page==='reminders') return <section className="p-4 md:p-6"><WorkspaceContextHeader title={page==='notifications'?'Notification preferences':'Reminders and delivery log'}/>{page==='notifications'?<ProcurementPreferences/>:<ProcurementReminders/>}</section>;

  // Supplier pages need no inventory, so a supplier who is still being verified can use them.
  if (page === 'profile' && role === 'supplier') return <section className="p-4 md:p-6"><SupplierProfilePage/></section>;
  if (page === 'suppliers' && role === 'admin') return <section className="p-4 md:p-6">
    <WorkspaceContextHeader title="Suppliers" description="Verify suppliers, link seller records and assign inventories."/>
    <SupplierDirectory/>
  </section>;
  if (page === 'suppliers/detail' && role === 'admin') return <section className="p-4 md:p-6"><SupplierRecord key={requestId} supplierId={requestId} inventories={inventories}/></section>;
  if (role === 'supplier' && !inventories.length && page === '') return <Navigate to={{ pathname: '/procurement/profile', search: location.search }} replace/>;
  const scoped = selectedId == null ? inventories : inventories.filter(row => row.id === selectedId);
  if (!scoped.length) return <Result status="403" title="Procurement unavailable for this workspace"/>;
  if(page==='reports')return <section className="p-4 md:p-6"><WorkspaceContextHeader title="Procurement reports"/><ProcurementReports inventories={scoped}/></section>;

  if (['invoices','invoices/detail','payments'].includes(page)) return <FinanceWorkspace key={page+':'+requestId+':'+scoped[0].id} page={page} id={requestId} role={role}/>;
  if (['rounds/compare','orders','orders/detail'].includes(page)) {
    return <ManagedOrdersWorkspace key={page+':'+requestId+':'+scoped[0].id} page={page} id={requestId} role={role} inventoryId={scoped[0].id}/>;
  }
  if (['rounds','rounds/new','rounds/detail','opportunities','opportunities/detail','quotes'].includes(page)) {
    return <BiddingWorkspace key={page + ':' + requestId} page={page} id={requestId} role={role}/>;
  }
  const current = scoped.find(row => row.id === choice) || scoped[0];
  const editing = page.startsWith('requirements/');
  return <section className="p-4 md:p-6">
    <WorkspaceContextHeader title={titles[page] || (role === 'supplier' ? 'Supplier overview' : 'Procurement')}
      backTo={editing ? { pathname: requirementsPath, search: location.search } : undefined}
      backLabel={editing ? 'Requirements' : undefined}
      scope={scoped.length === 1 || editing ? current.name : undefined}
      actions={scoped.length > 1 && !editing && <Select aria-label="Procurement inventory" value={current.id}
        style={{ minWidth: 220, maxWidth: '100%' }} onChange={setChoice}
        options={scoped.map(row => ({ value: row.id, label: row.name }))}/>}/>
    <InventoryOverview key={current.id} inventoryId={current.id} role={role} page={page} requestId={requestId}/>
  </section>;
}

export default function ProcurementWorkspace(props){
  return <>{props.inventories?.length>0&&<ProcurementPilotFeedback role={props.role} overview={!props.page}/>}<ProcurementWorkspaceContent {...props}/></>;
}
