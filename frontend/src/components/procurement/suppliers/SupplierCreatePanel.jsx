import React, { useState } from 'react';
import { Button, Checkbox, Select } from 'antd';
import Alert from '../../common/WorkspaceAlert';
import ProcPanel from '../ProcPanel';
import api from '../../../services/api';
import { errorText } from '../procurementFormat';
import SupplierForm from './SupplierForm';
import { SignInDetails, SignInFields, temporaryPassword, usePrecheck, usernameFrom } from './SupplierSignIn';

const FIELDS = [
  { name: 'legal_name', label: 'Business name' }, { name: 'owner_name', label: 'Contact person' },
  { name: 'contact_phone', label: 'Mobile number', inputMode: 'tel', hint: '10 digits' },
  { name: 'gst', label: 'GST number (optional)', hint: '15 characters. The supplier can add it later.' },
];
const blank = inventories => ({ business: {}, inventoryIds: inventories.length === 1 ? [inventories[0].id] : [], seller: null, withAccount: true,
  signIn: { username: '', email: '', password: temporaryPassword() }, ownUsername: false });

// One form and one save. The supplier then signs in and adds its address and bank details, and the college activates it.
export default function SupplierCreatePanel({ open, inventories = [], onClose, onCreated }) {
  const [form, setForm] = useState(() => blank(inventories));
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);
  const { business, inventoryIds, seller, withAccount, signIn, ownUsername } = form;
  const own = ownUsername ? signIn.username : '';
  const check = usePrecheck(open && !saved, { ...business, ...(withAccount ? { username: own, email: signIn.email } : {}) });
  const suggested = usernameFrom(business.legal_name);
  // The server's suggestion wins once it belongs to the name now typed, for example krstores2.
  const username = ownUsername ? signIn.username : check.username?.startsWith(suggested) && suggested ? check.username : suggested;
  const update = patch => setForm(current => ({ ...current, ...patch }));
  const clearError = name => setErrors(({ [name]: _, ...rest }) => rest);

  const changeBusiness = (name, value) => {
    clearError(name); if (name === 'legal_name' || name === 'contact_phone') clearError('seller');
    update({ business: { ...business, [name]: value }, ...(name === 'legal_name' || name === 'contact_phone' ? { seller: null } : {}) });
  };
  const changeSignIn = (name, value) => {
    clearError(name);
    update({ signIn: { ...signIn, [name]: value }, ...(name === 'username' ? { ownUsername: value !== '' } : {}) });
  };
  const sellers = check.sellers || [];
  const shown = { ...check.errors, ...errors };

  const save = async () => {
    setProblem(''); setErrors({});
    setBusy(true);
    try {
      const { data } = await api.post('/procurement/suppliers/onboard', { ...business, inventory_ids: inventoryIds,
        seller: seller === 'new' ? { create: true } : seller ? { store_id: seller, confirmed: true } : null,
        account: withAccount ? { ...signIn, username } : null });
      if (!data.data.account) { setForm(blank(inventories)); onCreated(data.data.id); return; }
      setSaved(data.data);
    } catch (failure) {
      const found = failure.response?.data?.errors || {};
      setErrors(found); setProblem(Object.keys(found).length > 1 ? 'Check the marked fields. Nothing has been saved yet.' : errorText(failure));
    } finally { setBusy(false); }
  };
  const submit = () => {
    if (!sellers.length || seller) return save();
    setErrors({ seller: 'Choose one, so past purchases stay with the right business.' });
    return undefined;
  };
  const finish = () => { const { id } = saved; setSaved(null); setForm(blank(inventories)); onCreated(id); };

  if (saved) return <ProcPanel open={open} title={`${business.legal_name} added`} onClose={finish} footer={<Button type="primary" onClick={finish}>Open supplier</Button>}>
    <div className="proc-form"><SignInDetails account={saved.account} password={signIn.password}/>
      <p>Next, the supplier adds its address, delivery area and bank details. You then review them and activate it.</p></div>
  </ProcPanel>;

  return <ProcPanel open={open} title="Add supplier" subtitle="Business, what they supply, and their sign-in." width={720} onClose={busy ? undefined : onClose} onOk={submit} okText="Add supplier" confirmLoading={busy}>
    <div className="proc-form">
      {problem && <Alert persistent type="error" showIcon title={problem}/>}
      <section className="proc-section" aria-labelledby="new-supplier-business"><h3 id="new-supplier-business">Business</h3>
        <SupplierForm idPrefix="new-supplier" fields={FIELDS} values={business} errors={shown} onChange={changeBusiness}/>
        {sellers.length > 0 && <fieldset className="supplier-match" aria-describedby={shown.seller ? 'new-supplier-seller-note' : undefined}>
          <legend>Do you already buy from this supplier?</legend>
          {sellers.map(row => <label key={row.id} className={`supplier-candidate${seller === row.id ? ' selected' : ''}`}>
            <span><input type="radio" name="new-supplier-seller" checked={seller === row.id} onChange={() => { clearError('seller'); update({ seller: row.id }); }}/> <strong>Yes, it is {row.name}</strong></span>
            <span>{[row.same_phone ? 'Same phone number' : row.contact_number, row.address, `${row.purchases} past ${row.purchases === 1 ? 'purchase' : 'purchases'}`].filter(Boolean).join(', ')}</span>
          </label>)}
          <label className={`supplier-candidate${seller === 'new' ? ' selected' : ''}`}>
            <span><input type="radio" name="new-supplier-seller" checked={seller === 'new'} onChange={() => { clearError('seller'); update({ seller: 'new' }); }}/> <strong>No, this is a new supplier</strong></span>
          </label>
          {shown.seller && <small id="new-supplier-seller-note" className="supplier-error">{shown.seller}</small>}
        </fieldset>}
      </section>
      <section className="proc-section" aria-labelledby="new-supplier-supplies"><h3 id="new-supplier-supplies">Supplies to</h3>
        <div className="supplier-field"><label htmlFor="new-supplier-inventories">Inventories</label>
          <Select id="new-supplier-inventories" mode="multiple" placeholder="Choose at least one" optionFilterProp="label" value={inventoryIds} status={shown.inventory_ids ? 'error' : undefined}
            onChange={value => { clearError('inventory_ids'); update({ inventoryIds: value }); }} options={inventories.map(row => ({ value: row.id, label: row.name }))}/>
          <small className={shown.inventory_ids ? 'supplier-error' : undefined}>{shown.inventory_ids || 'The supplier sees requirements for these inventories only.'}</small></div>
      </section>
      <section className="proc-section" aria-labelledby="new-supplier-signin"><h3 id="new-supplier-signin">Sign-in</h3>
        <Checkbox checked={withAccount} onChange={event => update({ withAccount: event.target.checked })}>Create the supplier's sign-in now</Checkbox>
        {withAccount ? <SignInFields idPrefix="new-supplier" values={{ ...signIn, username }} errors={shown} suggestion={check.username} onChange={changeSignIn}/>
          : <p>You can create it later from the supplier's page. The supplier cannot be activated without it.</p>}
      </section>
    </div>
  </ProcPanel>;
}
