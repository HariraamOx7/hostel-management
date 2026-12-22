import React, { useCallback, useEffect, useState } from 'react';
import { Button, Skeleton } from 'antd';
import { Check, Circle, Pencil } from 'lucide-react';
import api from '../../../services/api';
import { usePermissions } from '../../../context/PermissionContext';
import Alert from '../../common/WorkspaceAlert';
import WorkspaceContextHeader from '../../common/WorkspaceContextHeader';
import Panel from '../../ui/Panel';
import StatusBadge from '../../ui/StatusBadge';
import { statusOf } from '../procurementStatus';
import { errorText } from '../procurementFormat';
import { SECTIONS } from './supplierFields';
import SupplierForm from './SupplierForm';
import './suppliers.css';

const STATUS_LINE = {
  pending_profile: 'Complete each section, then submit your details for verification.',
  to_verify: 'Waiting for the college to verify your details. You can edit again if changes are requested.',
  needs_changes: 'The college asked for changes. Update the details and submit again.',
  active: 'Your supplier account is active.',
  inactive: 'This supplier account is inactive. Contact the college.',
};

export default function SupplierProfilePage() {
  const { refresh } = usePermissions();
  const [profile, setProfile] = useState(null);
  const [problem, setProblem] = useState('');
  const [drafts, setDrafts] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState('');
  const [saved, setSaved] = useState('');
  const [chosen, setChosen] = useState('');

  const load = useCallback(async () => {
    try { setProfile((await api.get('/procurement/supplier/profile')).data.data); setProblem(''); }
    catch (failure) { setProblem(errorText(failure)); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!profile) return problem ? <Alert persistent type="error" showIcon title={problem} action={<Button onClick={load}>Retry</Button>} /> : <Skeleton active />;
  const editable = ['pending_profile', 'needs_changes', 'active'].includes(profile.status);
  const state = statusOf('supplier', profile.status);
  const valueOf = (section, name) => {
    const key = `${section.key}.${name}`;
    if (Object.hasOwn(drafts, key)) return drafts[key];
    return section.bank ? (name === 'account_number' ? '' : profile.bank[name]) : profile.fields[name];
  };
  const sectionValues = section => Object.fromEntries(section.fields.map(({ name }) => [name, valueOf(section, name)]));
  const done = key => profile.sections.find(item => item.key === key);

  const save = async section => {
    setSaving(section.key); setChosen(section.key); setProblem(''); setSaved(''); setErrors({});
    const values = Object.fromEntries(section.fields.map(({ name }) => [name, valueOf(section, name) ?? '']));
    // An empty account number means "keep the saved one".
    if (section.bank && !values.account_number) delete values.account_number;
    try {
      const response = await api.patch('/procurement/supplier/profile', section.bank ? { bank: values } : { fields: values });
      setProfile(response.data.data);
      setDrafts(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(section.key + '.'))));
      setSaved(`${section.label} saved.`);
    } catch (failure) { setErrors(failure.response?.data?.errors || {}); setProblem(errorText(failure)); }
    finally { setSaving(''); }
  };
  const submit = async () => {
    setSaving('submit'); setProblem(''); setSaved('');
    try { setProfile((await api.post('/procurement/supplier/profile/submit')).data.data); await refresh?.(); setSaved('Submitted. The college will verify your details.'); }
    catch (failure) { setProblem(errorText(failure)); }
    finally { setSaving(''); }
  };
  const canSubmit = ['pending_profile', 'needs_changes'].includes(profile.status);
  const firstMissing = profile.sections.find(item => !item.complete);
  const current = SECTIONS.find(section => section.key === chosen) || SECTIONS.find(section => section.key === firstMissing?.key) || SECTIONS[0];
  // Submitting sends only what was saved, so typed-but-unsaved changes hold it back.
  const unsaved = SECTIONS.filter(section => section.fields.some(({ name }) => {
    const key = `${section.key}.${name}`;
    return Object.hasOwn(drafts, key) && drafts[key] !== String((section.bank ? (name === 'account_number' ? '' : profile.bank[name]) : profile.fields[name]) ?? '');
  }));
  const open = key => { setChosen(key); setSaved(''); setProblem(''); };
  const mark = section => unsaved.includes(section) ? ['Unsaved', 'info', Pencil] : done(section.key)?.complete ? ['Complete', 'success', Check] : ['Needs details', 'warning', Circle];
  const currentInfo = done(current.key);

  return <div className="supplier-page">
    <WorkspaceContextHeader title="Profile & settings" description={profile.code} />
    <div className="supplier-standing">
      <StatusBadge dot tone={state.tone}>{state.label}</StatusBadge>
      <div className="supplier-standing-text">
        <p>{STATUS_LINE[profile.status]}</p>
        {canSubmit && <small>{profile.complete ? 'Ready to submit' : `${profile.sections.filter(item => item.complete).length} of ${profile.sections.length} sections complete`}</small>}
        {canSubmit && !profile.complete && <small className="supplier-todo">{`${firstMissing.label}: ${firstMissing.missing.join(', ')}`}</small>}
        {canSubmit && unsaved.length > 0 && <small className="supplier-todo" role="status">{`Save ${unsaved.map(section => section.label.toLowerCase()).join(', ')} before submitting.`}</small>}
      </div>
      {canSubmit && <div className="supplier-actions">
        {firstMissing && current.key !== firstMissing.key && <Button onClick={() => open(firstMissing.key)}>Go to {firstMissing.label.toLowerCase()}</Button>}
        <Button type="primary" disabled={!profile.complete || unsaved.length > 0} loading={saving === 'submit'} onClick={submit}>Submit for verification</Button>
      </div>}
    </div>
    {profile.review_note && profile.status !== 'active' && <Alert persistent type="warning" showIcon title={profile.review_note} />}

    <div className="supplier-profile">
      <nav className="supplier-sections" aria-label="Profile sections">
        {SECTIONS.map(section => {
          const [label, tone, Icon] = mark(section);
          return <button type="button" key={section.key} aria-current={section === current ? 'true' : undefined} onClick={() => open(section.key)}>
            <span>{section.label}</span><small className={`is-${tone}`}><Icon size={12} aria-hidden="true" /> {label}</small>
          </button>;
        })}
      </nav>
      <Panel key={current.key} title={current.label}>
        {currentInfo && !currentInfo.complete && <p className="supplier-missing">Still needed: {currentInfo.missing.join(', ')}</p>}
        <form onSubmit={event => { event.preventDefault(); if (editable && !saving) save(current); }}>
          <SupplierForm idPrefix={`profile-${current.key}`} fields={current.fields} values={sectionValues(current)} errors={errors}
            disabled={!editable || saving === current.key}
            locked={profile.status === 'active' ? profile.restricted : []}
            placeholders={current.bank && profile.bank.account_masked ? { account_number: `${profile.bank.account_masked} (leave blank to keep)` } : {}}
            onChange={(name, value) => { setSaved(''); setDrafts(old => ({ ...old, [`${current.key}.${name}`]: value })); }} />
          {editable && <div className="supplier-save">
            {problem && <span className="supplier-error" role="alert">{problem}</span>}
            {saved && <span className="supplier-saved" role="status">{saved}</span>}
            <Button type="primary" htmlType="submit" loading={saving === current.key}>Save {current.label.toLowerCase()}</Button>
          </div>}
        </form>
        {!editable && problem && <Alert persistent type="error" showIcon title={problem} />}
      </Panel>
    </div>
  </div>;
}
