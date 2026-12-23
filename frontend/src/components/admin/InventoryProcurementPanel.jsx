import React, { useCallback, useEffect, useState } from 'react';
import { Button, Skeleton, Switch } from 'antd';
import { ArrowRight, Check, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import SidePanel from '../common/SidePanel';
import Alert from '../common/WorkspaceAlert';
import { message } from '../common/workspaceFeedback';
import { inventoryAPI } from '../../services/api';
import { usePermissions } from '../../context/PermissionContext';
import './InventoryProcurementPanel.css';

const STEPS = [
  { key: 'hostel', label: 'A hostel is assigned', help: 'Use Assign hostels on this inventory.' },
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
  const locked = step => step.needsOn && !setup.enabled;
  // The first step that can be acted on now carries the only filled button.
  const next = setup && STEPS.find(step => !setup.steps[step.key] && !locked(step));

  return <SidePanel title={inventory ? `Procurement: ${inventory.name}` : 'Procurement'} open={Boolean(inventory)} onCancel={onClose} footer={null}>
    {error && <Alert type="error" showIcon title={error} action={!setup && <Button onClick={load}>Retry</Button>} style={{ marginBottom: 16 }} />}
    {!setup && !error && <Skeleton active />}
    {setup && <div className="procurement-setup">
      <label className={`setup-switch${setup.enabled ? ' is-on' : ''}`}>
        <span>
          <strong>{setup.enabled ? 'Procurement is on' : 'Procurement is off'}</strong>
          <span>{setup.enabled ? 'Turning it off hides procurement for this inventory. Saved requests, orders and payments are kept.'
            : 'Turn it on to let Mess staff raise requirements and suppliers quote.'}</span>
        </span>
        <Switch aria-label="Enable procurement" checked={setup.enabled} loading={saving} onChange={toggle} />
      </label>

      <div className="setup-progress">
        <h4>Setup checklist</h4>
        <p>{missing ? `${missing} of ${STEPS.length} steps still to do.` : 'All steps are done.'}</p>
        <div aria-hidden="true">{STEPS.map(step => <i key={step.key} className={setup.steps[step.key] ? 'done' : ''} />)}</div>
      </div>

      <ol>
        {STEPS.map((step, index) => {
          const done = setup.steps[step.key];
          const state = done ? 'done' : locked(step) ? 'locked' : step === next ? 'next' : 'open';
          return <li key={step.key} className={`is-${state}`} aria-current={state === 'next' ? 'step' : undefined}>
            <span className="setup-mark" aria-hidden="true">{done ? <Check size={14} /> : state === 'locked' ? <Lock size={12} /> : index + 1}</span>
            <div>
              <span className="setup-label">{step.label}<span className="setup-sr">{done ? ', done' : ', to do'}</span></span>
              {!done && <p>{step.help}</p>}
              {state === 'locked' && <p>Opens once procurement is on.</p>}
              {!done && step.to && state !== 'locked' && <Link className="setup-action" to={step.to}>{step.action}<ArrowRight size={14} aria-hidden="true" /></Link>}
            </div>
          </li>;
        })}
      </ol>
    </div>}
  </SidePanel>;
}
