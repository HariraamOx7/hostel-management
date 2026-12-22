import React, { useCallback, useEffect, useState } from 'react';
import { Button, Checkbox, Input, Modal, Select, Skeleton } from 'antd';
import { Check, Circle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../../../services/api';
import Alert from '../../common/WorkspaceAlert';
import SidePanel from '../../common/SidePanel';
import WorkspaceContextHeader from '../../common/WorkspaceContextHeader';
import FactList from '../../ui/FactList';
import Panel from '../../ui/Panel';
import StatusBadge from '../../ui/StatusBadge';
import { statusOf } from '../procurementStatus';
import { errorText } from '../procurementFormat';
import { ADMIN_FIELDS, suppliersPath } from './supplierFields';
import SupplierForm from './SupplierForm';
import './suppliers.css';

const EVENT_LABELS = {
  created: 'Added by the college', profile_created: 'Profile created', edited: 'Details edited',
  profile_updated: 'Supplier updated its profile', submitted: 'Submitted for verification', returned: 'Returned for changes',
  seller_linked: 'Seller record linked', inventories_assigned: 'Inventories assigned', activated: 'Activated', deactivated: 'Deactivated',
  bank_viewed: 'Bank details viewed', account_created: 'Account created by the college',
};
const when = value => new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function SupplierRecord({ supplierId, inventories = [] }) {
  const navigate = useNavigate();
  const [supplier, setSupplier] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState(null); // 'edit' | 'seller' | 'inventories' | 'return' | 'deactivate'
  const [bank, setBank] = useState(null);

  const load = useCallback(async () => {
    try { setSupplier((await api.get(`/procurement/suppliers/${supplierId}`)).data.data); setProblem(''); }
    catch (failure) { setProblem(errorText(failure)); }
  }, [supplierId]);
  useEffect(() => { load(); }, [load]);

  const run = async (work, success) => {
    setBusy(true); setProblem('');
    try { await work(); await load(); return true; }
    catch (failure) { setProblem(errorText(failure)); return false; }
    finally { setBusy(false); }
  };
  const post = (path, body) => api.post(`/procurement/suppliers/${supplierId}/${path}`, body);

  if (!supplier) return problem ? <Alert persistent type="error" showIcon title={problem} action={<Button onClick={load}>Retry</Button>} /> : <Skeleton active />;
  const state = statusOf('supplier', supplier.status);
  const blockers = supplier.checklist.filter(item => !item.ok);
  const canActivate = ['to_verify', 'inactive'].includes(supplier.status);
  const remove = () => Modal.confirm({
    title: 'Remove this supplier?', content: 'This only works for a supplier with no orders, bills or accounts. Otherwise deactivate it.',
    okText: 'Remove supplier', okButtonProps: { danger: true },
    onOk: async () => { if (await run(() => api.delete(`/procurement/suppliers/${supplierId}`))) navigate(suppliersPath); },
  });

  return <div className="supplier-page">
    <WorkspaceContextHeader title={supplier.name} description={supplier.code} backTo={suppliersPath} backLabel="Suppliers"
      actions={<StatusBadge dot tone={state.tone}>{state.label}</StatusBadge>} />
    {problem && <Alert persistent type="error" showIcon title={problem} />}
    {supplier.review_note && supplier.status !== 'active' && <Alert persistent type="warning" showIcon title={supplier.review_note} />}

    <Panel title={canActivate && !blockers.length ? 'Ready to activate' : 'Before this supplier can quote'}>
      <ul id="supplier-activation-blockers" className="supplier-checklist">
        {supplier.checklist.map(item => <li key={item.key} className={item.ok ? 'ok' : 'todo'}>
          {item.ok ? <Check size={16} aria-label="Done" /> : <Circle size={16} aria-label="Not done" />}{item.label}
        </li>)}
      </ul>
      <div className="supplier-actions" style={{ marginTop: 12 }}>
        {supplier.legacy && <Button type="primary" loading={busy} onClick={() => run(() => api.post('/procurement/suppliers', { supplier_id: supplier.supplier_id }))}>Create profile</Button>}
        {canActivate && <Button type="primary" loading={busy} disabled={blockers.length > 0}
          aria-describedby={blockers.length > 0 ? 'supplier-activation-blockers' : undefined}
          onClick={() => run(() => post('activate'))}>{supplier.status === 'inactive' ? 'Reactivate supplier' : 'Activate supplier'}</Button>}
        {supplier.status === 'to_verify' && <Button onClick={() => setPanel('return')}>Return for changes</Button>}
        {supplier.status === 'active' && <Button danger onClick={() => setPanel('deactivate')}>Deactivate</Button>}
        <Button danger type="text" onClick={remove}>Remove supplier</Button>
      </div>
    </Panel>

    <Panel title="Business" extra={<Button onClick={() => setPanel('edit')}>Edit</Button>}>
      <FactList items={[
        { label: 'Business name', value: supplier.fields.legal_name || supplier.name }, { label: 'Contact person', value: supplier.fields.owner_name },
        { label: 'Mobile number', value: supplier.fields.contact_phone }, { label: 'Email', value: supplier.contact_email },
        { label: 'GST number', value: supplier.fields.gst }, { label: 'PAN', value: supplier.fields.pan },
        { label: 'Address', value: [supplier.fields.address_line1, supplier.fields.city, supplier.fields.state, supplier.fields.pin].filter(Boolean).join(', ') },
        { label: 'Delivery area', value: supplier.fields.delivery_area }, { label: 'Payment terms', value: supplier.fields.payment_terms },
      ]} />
    </Panel>

    <Panel title="Seller record" extra={!supplier.seller && !supplier.legacy && <Button type="primary" onClick={() => setPanel('seller')}>Link seller</Button>}>
      {supplier.seller ? <FactList items={[{ label: 'Seller', value: supplier.seller.name }, { label: 'Address', value: supplier.seller.address },
        { label: 'Phone', value: supplier.seller.contact_number }]} /> : <p>Not linked. Purchases and stock use this record, so link it before activating.</p>}
    </Panel>

    <Panel title="Inventories" count={supplier.inventories.length} extra={supplier.seller && <Button onClick={() => setPanel('inventories')}>Assign</Button>}>
      {supplier.inventories.length ? <ul>{supplier.inventories.map(row => <li key={row.id}>{row.name}</li>)}</ul>
        : <p>None assigned. A supplier only sees requirements for the inventories assigned here.</p>}
    </Panel>

    <Panel title="Accounts" count={supplier.accounts.length}>
      {supplier.accounts.length ? <ul>{supplier.accounts.map(row => <li key={row.user_id}>{row.name} · {row.email}</li>)}</ul>
        : <p>No account yet. Create one so the supplier can sign in and complete its profile.</p>}
      {!supplier.accounts.length && !supplier.legacy && <Button onClick={() => setPanel('account')}>Create account</Button>}
    </Panel>

    <Panel title="Bank details">
      <p>{supplier.bank.account_masked ? `${supplier.bank.bank_name || 'Bank'} · ${supplier.bank.account_masked}` : 'Not provided.'}</p>
      {supplier.bank.account_masked && !bank && <Button loading={busy} onClick={() => run(async () => setBank((await api.get(`/procurement/suppliers/${supplierId}/bank`)).data.data))}>
        View full details</Button>}
      {bank && <FactList items={[{ label: 'Holder', value: bank.holder }, { label: 'Account number', value: bank.account_number },
        { label: 'IFSC', value: bank.ifsc }, { label: 'UPI', value: bank.upi }]} />}
      {supplier.bank.account_masked && <small>Viewing is recorded in the history.</small>}
    </Panel>

    <Panel title="History" empty={supplier.events.length ? undefined : { title: 'No history yet' }}>
      <ul className="supplier-history">{supplier.events.map(event => <li key={event.id}>
        <time dateTime={event.at}>{when(event.at)}</time>{EVENT_LABELS[event.action] || event.action}{event.actor ? ` · ${event.actor}` : ''}
        {event.detail?.reason ? ` — ${event.detail.reason}` : ''}
      </li>)}</ul>
    </Panel>

    <EditPanel open={panel === 'edit'} supplier={supplier} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); load(); }} id={supplierId} />
    <SellerPanel open={panel === 'seller'} supplierId={supplierId} supplier={supplier} onClose={() => setPanel(null)} onLinked={() => { setPanel(null); load(); }} />
    <InventoryPanel open={panel === 'inventories'} supplier={supplier} options={inventories} supplierId={supplierId} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); load(); }} />
    <AccountPanel open={panel === 'account'} supplierId={supplierId} onClose={() => setPanel(null)} onDone={load} />
    <ReasonPanel open={panel === 'return'} title="Return for changes" label="What needs to change?" okText="Return to supplier"
      onClose={() => setPanel(null)} onSubmit={reason => post('return', { reason })} onDone={() => { setPanel(null); load(); }} />
    <ReasonPanel open={panel === 'deactivate'} title="Deactivate supplier" label="Reason" okText="Deactivate"
      note="The supplier loses access on its next request. Existing orders and history stay."
      onClose={() => setPanel(null)} onSubmit={reason => post('deactivate', { reason })} onDone={() => { setPanel(null); load(); }} />
  </div>;
}

function usePanelSave(onClose) {
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState(''); const [errors, setErrors] = useState({});
  const run = async (work, done) => {
    setBusy(true); setProblem(''); setErrors({});
    try { await work(); done(); } catch (failure) { setErrors(failure.response?.data?.errors || {}); setProblem(errorText(failure)); }
    finally { setBusy(false); }
  };
  return { busy, problem, errors, run, close: () => { setProblem(''); setErrors({}); onClose(); } };
}

function AccountPanel({ open, supplierId, onClose, onDone }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [result, setResult] = useState(null);
  const save = usePanelSave(onClose);
  useEffect(() => { if (open) { setEmail(''); setPassword(''); setResult(null); } }, [open]);
  const close = () => { if (result) onDone(); save.close(); };
  return <SidePanel open={open} title="Create supplier account" onClose={save.busy ? undefined : close} confirmLoading={save.busy}
    okText="Create account" okButtonProps={{ disabled: !email.trim() || password.length < 8 }}
    footer={result ? <Button type="primary" onClick={close}>Done</Button> : undefined}
    onOk={() => save.run(async () => {
      const { data } = await api.post(`/procurement/suppliers/${supplierId}/accounts`, { email: email.trim(), password });
      setPassword('');
      setResult(data.data);
    }, () => {})}>
    {save.problem && <Alert persistent type="error" showIcon title={save.problem} />}
    {!result && <>
      <p>The supplier must change the password at first sign-in.</p>
      <SupplierForm idPrefix="account" fields={[{ name: 'email', label: 'Supplier email address', inputMode: 'email' }]}
        values={{ email }} errors={save.errors} onChange={(_, value) => setEmail(value)} />
      <div className="supplier-field" style={{ marginTop: 14 }}>
        <label htmlFor="account-password">Default password</label>
        <Input.Password id="account-password" autoComplete="new-password" value={password} status={save.errors.password ? 'error' : undefined}
          onChange={event => setPassword(event.target.value)} />
        <small className={save.errors.password ? 'supplier-error' : undefined}>{save.errors.password || 'At least 8 characters. Share it with the supplier directly; it is not emailed.'}</small>
      </div>
    </>}
    {result?.emailed && <Alert persistent type="success" showIcon title={`Account created. Tell the supplier to sign in with ${result.email} and the default password. A notice was emailed too.`} />}
    {result && !result.emailed && <Alert persistent type="warning" showIcon
      title={`The account was created but the notice email could not be sent. Tell the supplier to sign in with ${result.email} and the default password.`} />}
  </SidePanel>;
}

function EditPanel({ open, supplier, id, onClose, onSaved }) {
  const [values, setValues] = useState({});
  const save = usePanelSave(onClose);
  useEffect(() => { if (open) setValues(supplier.fields); }, [open, supplier]);
  return <SidePanel open={open} title="Edit business details" width={720} onClose={save.busy ? undefined : save.close} confirmLoading={save.busy}
    okText="Save changes" onOk={() => save.run(() => api.patch(`/procurement/suppliers/${id}`, { fields: Object.fromEntries(ADMIN_FIELDS.map(({ name }) => [name, values[name] ?? ''])) }), onSaved)}>
    {save.problem && <Alert persistent type="error" showIcon title={save.problem} />}
    <SupplierForm idPrefix="edit" fields={ADMIN_FIELDS} values={values} errors={save.errors} onChange={(name, value) => setValues(current => ({ ...current, [name]: value }))} />
  </SidePanel>;
}

function SellerPanel({ open, supplierId, supplier, onClose, onLinked }) {
  const [candidates, setCandidates] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [choice, setChoice] = useState(null);
  const [same, setSame] = useState(false);
  const save = usePanelSave(onClose);
  const loadCandidates = useCallback(() => {
    setCandidates(null); setLoadError(''); setChoice(null); setSame(false);
    api.get(`/procurement/suppliers/${supplierId}/seller-candidates`)
      .then(response => setCandidates(response.data.data || []))
      .catch(failure => { setLoadError(errorText(failure)); setCandidates([]); });
  }, [supplierId]);
  useEffect(() => {
    if (!open) return undefined;
    loadCandidates();
    return undefined;
  }, [open, loadCandidates]);
  const link = body => save.run(() => api.post(`/procurement/suppliers/${supplierId}/seller-link`, body), onLinked);
  return <SidePanel open={open} title="Link seller record" width={720} onClose={save.busy ? undefined : save.close} confirmLoading={save.busy}
    okText="Link seller" okButtonProps={{ disabled: !choice || !same }} onOk={() => link({ store_id: choice, confirmed: true })}
    footer={undefined}>
    {save.problem && <Alert persistent type="error" showIcon title={save.problem} />}
    {loadError && <Alert persistent type="error" showIcon title={loadError} action={<Button onClick={loadCandidates}>Retry</Button>} />}
    <p>Compare this supplier with an existing seller record. Nothing is matched automatically.</p>
    <div className="supplier-compare">
      <FactList items={[{ label: 'This supplier', value: supplier.name }, { label: 'Phone', value: supplier.fields.contact_phone },
        { label: 'Address', value: [supplier.fields.address_line1, supplier.fields.city].filter(Boolean).join(', ') }]} />
    </div>
    {!candidates && !loadError && <Skeleton active />}
    {candidates && !loadError && !candidates.length && <p>No similar seller records found.</p>}
    {!loadError && candidates?.map(row => <label key={row.id} className={`supplier-candidate${choice === row.id ? ' selected' : ''}`}>
      <span><input type="radio" name="seller" checked={choice === row.id} onChange={() => { setChoice(row.id); setSame(false); }} /> <strong>{row.name}</strong></span>
      <span>{row.contact_number || 'No phone'}{row.same_phone ? ' · same phone number' : ''} · {row.address || 'No address'}</span>
      <span>{row.purchases} past purchase {row.purchases === 1 ? 'entry' : 'entries'}</span>
    </label>)}
    {choice && <Checkbox checked={same} onChange={event => setSame(event.target.checked)}>These are the same business</Checkbox>}
    <div style={{ marginTop: 16 }}><Button disabled={save.busy} onClick={() => link({ create: true })}>None match — create a new seller record</Button></div>
  </SidePanel>;
}

function InventoryPanel({ open, supplier, supplierId, options, onClose, onSaved }) {
  const [ids, setIds] = useState([]);
  const save = usePanelSave(onClose);
  useEffect(() => { if (open) setIds(supplier.inventories.map(row => row.id)); }, [open, supplier]);
  return <SidePanel open={open} title="Assign inventories" onClose={save.busy ? undefined : save.close} confirmLoading={save.busy} okText="Save assignment"
    onOk={() => save.run(() => api.put(`/procurement/suppliers/${supplierId}/inventories`, { inventory_ids: ids }), onSaved)}>
    {save.problem && <Alert persistent type="error" showIcon title={save.problem} />}
    <label htmlFor="supplier-inventories" className="block mb-1.5 font-medium">Inventories this supplier can serve</label>
    <Select id="supplier-inventories" mode="multiple" style={{ width: '100%' }} value={ids} onChange={setIds} optionFilterProp="label"
      options={options.map(row => ({ value: row.id, label: row.name }))} />
    <p className="mt-2">Removing an inventory takes effect on the supplier's next request.</p>
  </SidePanel>;
}

function ReasonPanel({ open, title, label, okText, note, onClose, onSubmit, onDone }) {
  const [reason, setReason] = useState('');
  const save = usePanelSave(onClose);
  useEffect(() => { if (open) setReason(''); }, [open]);
  return <SidePanel open={open} title={title} onClose={save.busy ? undefined : save.close} confirmLoading={save.busy} okText={okText}
    okButtonProps={{ disabled: !reason.trim() }} onOk={() => save.run(() => onSubmit(reason.trim()), onDone)}>
    {save.problem && <Alert persistent type="error" showIcon title={save.problem} />}
    {note && <p>{note}</p>}
    <label htmlFor="supplier-reason">{label}</label>
    <Input.TextArea id="supplier-reason" rows={4} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} />
  </SidePanel>;
}
