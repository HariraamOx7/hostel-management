import React, { useCallback, useEffect, useState } from 'react';
import { Button, Checkbox, Input, Select, Skeleton } from 'antd';
import { Check, Circle } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../../services/api';
import Alert from '../../common/WorkspaceAlert';
import ProcPanel from '../ProcPanel';
import confirmAction from '../../common/confirmAction';
import EmptyState from '../../ui/EmptyState';
import WorkspaceContextHeader from '../../common/WorkspaceContextHeader';
import FactList from '../../ui/FactList';
import Panel from '../../ui/Panel';
import StatusBadge from '../../ui/StatusBadge';
import { statusOf } from '../procurementStatus';
import { currency, errorText, istDateTime } from '../procurementFormat';
import { ADMIN_FIELDS, SECTIONS, suppliersPath } from './supplierFields';
import SupplierForm from './SupplierForm';
import { SignInDetails, SignInFields, temporaryPassword, usePrecheck, usernameFrom } from './SupplierSignIn';
import './suppliers.css';

const EVENT_LABELS = {
  created: 'Added by the college', profile_created: 'Profile created', edited: 'Details edited',
  profile_updated: 'Supplier updated its profile', submitted: 'Submitted for verification', returned: 'Returned for changes',
  seller_linked: 'Seller record linked', inventories_assigned: 'Inventories assigned', activated: 'Activated', deactivated: 'Deactivated',
  bank_viewed: 'Bank details viewed', account_created: 'Account created by the college',
};
const when = istDateTime;

export default function SupplierRecord({ supplierId, inventories = [] }) {
  const navigate = useNavigate(), location = useLocation();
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
  const backTo = { pathname: suppliersPath, search: location.search };
  const remove = () => confirmAction({ action: 'Remove', record: supplier.name, danger: true, confirmLabel: 'Remove supplier', className: 'proc-confirm',
    consequence: 'This only works for a supplier with no orders, bills or accounts. Otherwise deactivate it.',
    onConfirm: async () => { if (await run(() => api.delete(`/procurement/suppliers/${supplierId}`))) navigate(backTo); } });
  const names = supplier.inventories.length;
  // One line that says where this supplier stands.
  const standing = {
    active: blockers.length ? 'Active, but some details below still need attention.' : `Can quote for ${names} ${names === 1 ? 'inventory' : 'inventories'}.`,
    to_verify: blockers.length ? 'Cannot be activated until the open items below are done.' : 'Every check is done. Activate to let this supplier quote.',
    inactive: 'Has no access. Existing orders and history are kept.',
    pending_profile: supplier.legacy ? 'An older record. Create its profile to start.' : 'Waiting for the supplier to complete its profile.',
    needs_changes: 'Returned. Waiting for the supplier to correct its details.',
  }[supplier.status];
  const actions = <div className="supplier-actions">
    {supplier.legacy && <Button type="primary" loading={busy} onClick={() => run(() => api.post('/procurement/suppliers', { supplier_id: supplier.supplier_id }))}>Create profile</Button>}
    {canActivate && <Button type="primary" loading={busy} disabled={blockers.length > 0}
      aria-describedby={blockers.length > 0 ? 'supplier-activation-blockers' : undefined}
      onClick={() => run(() => post('activate'))}>{supplier.status === 'inactive' ? 'Reactivate supplier' : 'Activate supplier'}</Button>}
    {supplier.status === 'to_verify' && <Button onClick={() => setPanel('return')}>Return for changes</Button>}
  </div>;

  return <>
    <WorkspaceContextHeader headingAs="h1" title={supplier.name} description={supplier.code} backTo={backTo} backLabel="Suppliers"/>
    {problem && <Alert persistent type="error" showIcon title={problem}/>}
    {supplier.review_note && supplier.status !== 'active' && <Alert persistent type="warning" showIcon title={supplier.review_note}/>}

    <section className="supplier-standing" aria-label="Supplier status">
      <StatusBadge dot tone={state.tone}>{state.label}</StatusBadge><p>{standing}</p>{actions}
    </section>
    {blockers.length > 0 && <Panel title="Before this supplier can quote">
      <ul id="supplier-activation-blockers" className="supplier-checklist">
        {supplier.checklist.map(item => <li key={item.key} className={item.ok ? 'ok' : 'todo'}>
          {item.ok ? <Check size={16} aria-label="Done"/> : <Circle size={16} aria-label="Not done"/>}{item.label}
        </li>)}
      </ul>
    </Panel>}

    <div className="supplier-columns">
      <div className="proc-stack">
        <Panel title="Business details" extra={<Button onClick={() => setPanel('edit')}>Edit</Button>}>
          <div className="supplier-facts">
            {[['Business', [{ label: 'Business name', value: supplier.fields.legal_name || supplier.name }, { label: 'Contact person', value: supplier.fields.owner_name },
                { label: 'Mobile number', value: supplier.fields.contact_phone }, { label: 'Email', value: supplier.contact_email }, { label: 'Website', value: supplier.fields.website }]],
              ['Address', [{ label: 'Address', value: ['address_line1', 'address_line2', 'city', 'state', 'pin', 'country'].map(name => supplier.fields[name]).filter(Boolean).join(', ') }]],
              ['Tax and registration', [{ label: 'GST number', value: supplier.fields.gst }, { label: 'PAN', value: supplier.fields.pan },
                { label: 'Registration number', value: supplier.fields.registration_no }, { label: 'Trade or FSSAI licence', value: supplier.fields.license_no }]],
              ['Delivery and terms', [{ label: 'Delivery area', value: supplier.fields.delivery_area }, { label: 'Delivery time', value: supplier.fields.delivery_time },
                { label: 'Minimum order', value: supplier.fields.minimum_order ? currency(supplier.fields.minimum_order) : null }, { label: 'Payment terms', value: supplier.fields.payment_terms }]],
            ].map(([title, items]) => <section key={title}><h3>{title}</h3><FactList items={items.map(item => ({ ...item, value: item.value || '—' }))}/></section>)}
          </div>
        </Panel>
        <Panel title="Seller record" extra={!supplier.seller && !supplier.legacy && <Button onClick={() => setPanel('seller')}>Link seller</Button>}>
          {supplier.seller ? <FactList items={[{ label: 'Seller', value: supplier.seller.name }, { label: 'Address', value: supplier.seller.address },
            { label: 'Phone', value: supplier.seller.contact_number }]}/> : <EmptyState title="Not linked yet" reason="Purchases and stock use this record, so link it before activating."/>}
        </Panel>
      </div>
      <div className="proc-stack">
        <Panel title="Inventories" count={supplier.inventories.length} extra={supplier.seller && <Button onClick={() => setPanel('inventories')}>Assign</Button>}>
          {supplier.inventories.length ? <ul className="supplier-list">{supplier.inventories.map(row => <li key={row.id}>{row.name}</li>)}</ul>
            : <p className="proc-muted">None assigned. A supplier only sees requirements for the inventories assigned here.</p>}
        </Panel>
        <Panel title="Accounts" count={supplier.accounts.length} extra={!supplier.accounts.length && !supplier.legacy && <Button onClick={() => setPanel('account')}>Create account</Button>}>
          {supplier.accounts.length ? <ul className="supplier-list">{supplier.accounts.map(row => <li key={row.user_id}><FactList items={[{ label: 'Username', value: row.username || row.name }, { label: 'Email', value: row.email }]}/></li>)}</ul>
            : <p className="proc-muted">No account yet. Create one so the supplier can sign in and complete its profile.</p>}
        </Panel>
        <Panel title="Bank details">
          {!supplier.bank.account_masked ? <p className="proc-muted">Not provided.</p> : <div className="proc-panel-body">
            <FactList items={bank ? [{ label: 'Bank', value: supplier.bank.bank_name }, { label: 'Holder', value: bank.holder }, { label: 'Account number', value: bank.account_number }, { label: 'IFSC', value: bank.ifsc }, { label: 'UPI', value: bank.upi }]
              : [{ label: 'Bank', value: supplier.bank.bank_name }, { label: 'Account number', value: supplier.bank.account_masked }]}/>
            {!bank && <div><Button loading={busy} onClick={() => run(async () => setBank((await api.get(`/procurement/suppliers/${supplierId}/bank`)).data.data))}>View full details</Button></div>}
            <small className="proc-muted">Viewing is recorded in the history.</small>
          </div>}
        </Panel>
      </div>
    </div>

    <Panel title="History" empty={supplier.events.length ? undefined : { title: 'No history yet' }}>
      <ul className="supplier-history">{supplier.events.map(event => <li key={event.id}>
        <time dateTime={event.at}>{when(event.at)}</time><span>{EVENT_LABELS[event.action] || event.action}{event.actor ? ` by ${event.actor}` : ''}{event.detail?.reason ? `: ${event.detail.reason}` : ''}</span>
      </li>)}</ul>
    </Panel>

    <section className="supplier-danger" aria-label="Remove access">
      {supplier.status === 'active' && <div className="proc-danger-row"><p><strong>Deactivate this supplier.</strong> It loses access straight away. Orders and history stay.</p><Button danger onClick={() => setPanel('deactivate')}>Deactivate</Button></div>}
      <div className="proc-danger-row"><p><strong>Remove this supplier.</strong> Only possible while it has no orders, bills or accounts.</p><Button danger type="text" onClick={remove}>Remove supplier</Button></div>
    </section>

    <EditPanel open={panel === 'edit'} supplier={supplier} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); load(); }} id={supplierId} />
    <SellerPanel open={panel === 'seller'} supplierId={supplierId} supplier={supplier} onClose={() => setPanel(null)} onLinked={() => { setPanel(null); load(); }} />
    <InventoryPanel open={panel === 'inventories'} supplier={supplier} options={inventories} supplierId={supplierId} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); load(); }} />
    <AccountPanel open={panel === 'account'} supplier={supplier} supplierId={supplierId} onClose={() => setPanel(null)} onDone={load} />
    <ReasonPanel open={panel === 'return'} title="Return for changes" note="The supplier sees this message with its profile." label="What needs to change?" okText="Return to supplier"
      onClose={() => setPanel(null)} onSubmit={reason => post('return', { reason })} onDone={() => { setPanel(null); load(); }} />
    <ReasonPanel open={panel === 'deactivate'} title="Deactivate supplier" label="Reason" okText="Deactivate"
      note="The supplier loses access on its next request. Existing orders and history stay."
      onClose={() => setPanel(null)} onSubmit={reason => post('deactivate', { reason })} onDone={() => { setPanel(null); load(); }} />
  </>;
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

function AccountPanel({ open, supplier, supplierId, onClose, onDone }) {
  const start = () => ({ username: '', email: supplier.contact_email || '', password: temporaryPassword() });
  const [values, setValues] = useState(start);
  const [own, setOwn] = useState(false);
  const [result, setResult] = useState(null);
  const save = usePanelSave(onClose);
  useEffect(() => { if (open) { setValues(start()); setOwn(false); setResult(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const check = usePrecheck(open && !result, { legal_name: supplier.name, username: own ? values.username : '', email: values.email });
  const username = own ? values.username : check.username || usernameFrom(supplier.name);
  const close = () => { if (result) onDone(); save.close(); };
  return <ProcPanel open={open} title={result ? 'Account created' : 'Create supplier account'} subtitle={supplier.name} width={720} onClose={save.busy ? undefined : close} confirmLoading={save.busy}
    okText="Create account" okButtonProps={{ disabled: !values.email.trim() || !username || values.password.length < 8 }}
    footer={result ? <Button type="primary" onClick={close}>Done</Button> : undefined}
    onOk={() => save.run(async () => setResult((await api.post(`/procurement/suppliers/${supplierId}/accounts`, { ...values, username })).data.data), () => {})}>
    <div className="proc-form">
      {save.problem && <Alert persistent type="error" showIcon title={save.problem}/>}
      {result ? <SignInDetails account={result} password={values.password}/>
        : <SignInFields idPrefix="account" values={{ ...values, username }} errors={{ ...check.errors, ...save.errors }} suggestion={check.username}
          onChange={(name, value) => { if (name === 'username') setOwn(value !== ''); setValues(current => ({ ...current, [name]: value })); }}/>}
    </div>
  </ProcPanel>;
}

function EditPanel({ open, supplier, id, onClose, onSaved }) {
  const [values, setValues] = useState({});
  const save = usePanelSave(onClose);
  useEffect(() => { if (open) setValues(supplier.fields); }, [open, supplier]);
  return <ProcPanel open={open} title="Edit business details" subtitle={supplier.name} width={720} onClose={save.busy ? undefined : save.close} confirmLoading={save.busy}
    okText="Save changes" onOk={() => save.run(() => api.patch(`/procurement/suppliers/${id}`, { fields: Object.fromEntries(ADMIN_FIELDS.map(({ name }) => [name, values[name] ?? ''])) }), onSaved)}>
    <div className="proc-form">
    {save.problem && <Alert persistent type="error" showIcon title={save.problem} />}
    {SECTIONS.filter(section => !section.bank).map(section => <section key={section.key} className="proc-section" aria-labelledby={`edit-${section.key}-heading`}>
      <h3 id={`edit-${section.key}-heading`}>{section.label}</h3>
      <SupplierForm idPrefix="edit" fields={section.fields} values={values} errors={save.errors} onChange={(name, value) => setValues(current => ({ ...current, [name]: value }))}/>
    </section>)}
    </div>
  </ProcPanel>;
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
  return <ProcPanel open={open} title="Link seller record" subtitle={supplier.name} width={720} onClose={save.busy ? undefined : save.close} confirmLoading={save.busy}
    okText="Link seller" okButtonProps={{ disabled: !choice || !same }} onOk={() => link({ store_id: choice, confirmed: true })}
    footer={undefined}>
    <div className="proc-form">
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
      <span>{row.contact_number || 'No phone'}{row.same_phone ? ', same phone number' : ''}, {row.address || 'No address'}</span>
      <span>{row.purchases} past purchase {row.purchases === 1 ? 'entry' : 'entries'}</span>
    </label>)}
    {choice && <Checkbox checked={same} onChange={event => setSame(event.target.checked)}>These are the same business</Checkbox>}
    <div><Button disabled={save.busy} onClick={() => link({ create: true })}>None match. Create a new seller record</Button></div>
    </div>
  </ProcPanel>;
}

function InventoryPanel({ open, supplier, supplierId, options, onClose, onSaved }) {
  const [ids, setIds] = useState([]);
  const save = usePanelSave(onClose);
  useEffect(() => { if (open) setIds(supplier.inventories.map(row => row.id)); }, [open, supplier]);
  return <ProcPanel open={open} title="Assign inventories" subtitle={supplier.name} onClose={save.busy ? undefined : save.close} confirmLoading={save.busy} okText="Save assignment"
    onOk={() => save.run(() => api.put(`/procurement/suppliers/${supplierId}/inventories`, { inventory_ids: ids }), onSaved)}>
    <div className="proc-form">
    {save.problem && <Alert persistent type="error" showIcon title={save.problem} />}
    <label htmlFor="supplier-inventories" >Inventories this supplier can serve</label>
    <Select id="supplier-inventories" mode="multiple" style={{ width: '100%' }} value={ids} onChange={setIds} optionFilterProp="label"
      options={options.map(row => ({ value: row.id, label: row.name }))} />
    <p>Removing an inventory takes effect on the supplier's next request.</p>
    </div>
  </ProcPanel>;
}

function ReasonPanel({ open, title, label, okText, note, onClose, onSubmit, onDone }) {
  const [reason, setReason] = useState('');
  const save = usePanelSave(onClose);
  useEffect(() => { if (open) setReason(''); }, [open]);
  return <ProcPanel open={open} title={title} onClose={save.busy ? undefined : save.close} confirmLoading={save.busy} okText={okText}
    okButtonProps={{ disabled: !reason.trim() }} onOk={() => save.run(() => onSubmit(reason.trim()), onDone)}>
    <div className="proc-form">
    {save.problem && <Alert persistent type="error" showIcon title={save.problem} />}
    {note && <p>{note}</p>}
    <label htmlFor="supplier-reason">{label}
      <Input.TextArea id="supplier-reason" rows={4} maxLength={500} value={reason} onChange={event => setReason(event.target.value)}/></label>
    </div>
  </ProcPanel>;
}
