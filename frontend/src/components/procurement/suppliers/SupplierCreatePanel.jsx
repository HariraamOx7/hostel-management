import React, { useState } from 'react';
import Alert from '../../common/WorkspaceAlert';
import SidePanel from '../../common/SidePanel';
import api from '../../../services/api';
import { errorText } from '../procurementFormat';
import SupplierForm from './SupplierForm';

const FIELDS = [
  { name: 'legal_name', label: 'Business name' }, { name: 'owner_name', label: 'Contact person' },
  { name: 'contact_phone', label: 'Mobile number', inputMode: 'tel' }, { name: 'gst', label: 'GST number', hint: '15 characters' },
];

// A buyer adds a business, then creates its account. The supplier completes the rest from its own profile.
export default function SupplierCreatePanel({ open, onClose, onCreated }) {
  const [values, setValues] = useState({});
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setProblem(''); setErrors({});
    try {
      const response = await api.post('/procurement/suppliers', values);
      setValues({}); onCreated(response.data.data.id);
    } catch (failure) {
      setErrors(failure.response?.data?.errors || {}); setProblem(errorText(failure));
    } finally { setBusy(false); }
  };
  return <SidePanel open={open} title="Add supplier" onClose={busy ? undefined : onClose} onOk={save} okText="Add supplier" confirmLoading={busy}>
    {problem && <Alert persistent type="error" showIcon title={problem} />}
    <p>Add a business so you can link its seller record and assign inventories. Create its account from the supplier record so it can sign in.</p>
    <SupplierForm idPrefix="new-supplier" fields={FIELDS} values={values} errors={errors}
      onChange={(name, value) => setValues(current => ({ ...current, [name]: value }))} />
  </SidePanel>;
}
