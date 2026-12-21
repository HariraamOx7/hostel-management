import React, { useCallback, useEffect, useState } from 'react';
import { Button, Skeleton } from 'antd';
import { Check, Circle } from 'lucide-react';
import api from '../../../services/api';
import { usePermissions } from '../../../context/PermissionContext';
import Alert from '../../common/WorkspaceAlert';
import WorkspaceContextHeader from '../../common/WorkspaceContextHeader';
import Panel from '../../ui/Panel';
import StatusBadge from '../../ui/StatusBadge';
import ActionFooter from '../ActionFooter';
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
    setSaving(section.key); setProblem(''); setSaved(''); setErrors({});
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

  return <div className="supplier-page">
    <WorkspaceContextHeader title="Profile & settings" description={`${profile.code} · ${STATUS_LINE[profile.status]}`}
      actions={<StatusBadge dot tone={state.tone}>{state.label}</StatusBadge>} />
    {profile.review_note && profile.status !== 'active' && <Alert persistent type="warning" showIcon title={profile.review_note} />}
    {problem && <Alert persistent type="error" showIcon title={problem} />}
    {saved && <Alert persistent type="success" showIcon title={saved} />}

    {SECTIONS.map(section => {
      const info = done(section.key);
      return <Panel key={section.key} title={<span className="supplier-section-head">{section.label}
        <StatusBadge tone={info?.complete ? 'success' : 'warning'}>{info?.complete ? <><Check size={12} aria-hidden="true" /> Complete</> : <><Circle size={12} aria-hidden="true" /> Needs details</>}</StatusBadge></span>}>
        <SupplierForm idPrefix={`profile-${section.key}`} fields={section.fields} values={sectionValues(section)} errors={errors}
          disabled={!editable || saving === section.key}
          locked={profile.status === 'active' ? profile.restricted : []}
          placeholders={section.bank && profile.bank.account_masked ? { account_number: `${profile.bank.account_masked} (leave blank to keep)` } : {}}
          onChange={(name, value) => setDrafts(current => ({ ...current, [`${section.key}.${name}`]: value }))} />
        {editable && <div style={{ marginTop: 12 }}><Button loading={saving === section.key} onClick={() => save(section)}>Save {section.label.toLowerCase()}</Button></div>}
      </Panel>;
    })}

    {canSubmit && <ActionFooter summary={profile.complete ? 'Ready to submit' : `${profile.sections.filter(item => item.complete).length} of ${profile.sections.length} sections complete`}
      problem={profile.complete ? undefined : `${firstMissing.label}: ${firstMissing.missing.join(', ')}`}>
      <Button key="submit" type="primary" disabled={!profile.complete} loading={saving === 'submit'} onClick={submit}>Submit for verification</Button>
    </ActionFooter>}
  </div>;
}
