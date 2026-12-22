import React, { useCallback, useEffect, useState } from 'react';
import { Button, Skeleton, Switch, Tag } from 'antd';
import { Link } from 'react-router-dom';
import SidePanel from '../common/SidePanel';
import Alert from '../common/WorkspaceAlert';
import { message } from '../common/workspaceFeedback';
import { inventoryAPI } from '../../services/api';
import { usePermissions } from '../../context/PermissionContext';

const STEPS = [
  { key: 'hostel', label: 'A hostel is assigned', help: 'Use Edit / assign hostels on this inventory.' },
  { key: 'permissions', label: 'Mess role can raise requirements', help: 'Allow Procurement workspace (view) and Inventory requirements (view, create).', to: '/screen-permissions', action: 'Open Screen Permissions' },
  { key: 'staff', label: 'A Mess staff account is assigned to one of these hostels', help: 'Create or assign an active Mess user.', to: '/create-user', action: 'Open users' },
  { key: 'supplier', label: 'A supplier with a sign-in serves this inventory', help: 'Link the seller record, create the account and select this inventory.', to: '/procurement/suppliers', action: 'Open suppliers', needsOn: true },
  { key: 'period', label: 'A requirement period is open', help: 'Set the dates and allowed items.', to: '/procurement/requirements', action: 'Open requirements', needsOn: true },
];

export default function InventoryProcurementPanel({ inventory, onClose, onChanged }) {
  const { refresh } = usePermissions();
  const [setup, setSetup] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const id = inventory?.id;
  const load = useCallback(async () => {
    setError('');
    try { setSetup((await inventoryAPI.procurement(id)).data.data); }
    catch (error) { setError(error.response?.data?.message || 'Unable to load the procurement setup.'); }
  }, [id]);
  useEffect(() => { setSetup(null); if (id) load(); }, [id, load]);

  const toggle = async enabled => {
    setSaving(true); setError('');
    try {
      setSetup((await inventoryAPI.setProcurement(id, enabled)).data.data);
      message.success(`Procurement turned ${enabled ? 'on' : 'off'} for ${inventory.name}.`);
      refresh(); onChanged();
    } catch (error) { setError(error.response?.data?.message || 'Unable to save the procurement setting.'); }
    finally { setSaving(false); }
  };
  const missing = setup ? STEPS.filter(step => !setup.steps[step.key]).length : 0;

  return <SidePanel title={inventory ? `Procurement: ${inventory.name}` : 'Procurement'} open={Boolean(inventory)} onCancel={onClose} footer={null}>
    {error && <Alert type="error" showIcon title={error} action={!setup && <Button onClick={load}>Retry</Button>} style={{ marginBottom: 16 }} />}
    {!setup && !error && <Skeleton active />}
    {setup && <>
      <label style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
        <Switch aria-label="Enable procurement" checked={setup.enabled} loading={saving} onChange={toggle} />
        <strong>{setup.enabled ? 'Procurement is on' : 'Procurement is off'}</strong>
      </label>
      <p>Turning it off hides procurement for this inventory. Saved requests, orders and payments are kept.</p>
      <h4 style={{ marginTop: 24 }}>Setup checklist</h4>
      <p>{missing ? `${missing} of ${STEPS.length} steps still to do.` : 'All steps are done.'}</p>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {STEPS.map(step => <li key={step.key} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 0' }}>
          <Tag color={setup.steps[step.key] ? 'green' : 'orange'}>{setup.steps[step.key] ? 'Done' : 'To do'}</Tag>
          <div>
            <div>{step.label}</div>
            {!setup.steps[step.key] && <div>{step.help}</div>}
            {!setup.steps[step.key] && step.to && (step.needsOn && !setup.enabled
              ? <div>Turn procurement on first.</div>
              : <Link to={step.to}>{step.action}</Link>)}
          </div>
        </li>)}
      </ul>
    </>}
  </SidePanel>;
}
