import SidePanel from '../common/SidePanel';
import React, { useEffect, useState } from 'react';
import { Button, Card, Form, Input, InputNumber, Modal, Select, Space, Tag, Typography } from 'antd';
import { message } from '../common/workspaceFeedback';
import { Plus, Search } from 'lucide-react';
import RowActions from '../common/RowActions';
import RefreshButton from '../common/RefreshButton';
import PageHint from '../common/PageHint';
import Alert from '../common/WorkspaceAlert';
import WorkspacePageHeader from '../common/WorkspacePageHeader';
import WorkspaceToolbar from '../common/WorkspaceToolbar';
import { adminAPI } from '../../services/api';
import BatchAllocationReview from './BatchAllocationReview';
import { COLLEGES } from '../../../../shared/colleges.js';
import SelectionOptions from '../common/SelectionOptions';
import RegisterTable from '../common/table/RegisterTable';
const { Text } = Typography;
export default function ManageSessions() {
  const [form] = Form.useForm();
  const [batches, setBatches] = useState([]), [hostels, setHostels] = useState([]);
  const [loading, setLoading] = useState(false), [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(null), [open, setOpen] = useState(false), [review, setReview] = useState(false);
  const [search, setSearch] = useState(''), [hostelFilter, setHostelFilter] = useState(undefined);
  const start = Form.useWatch('start_year', form), end = Form.useWatch('end_year', form);
  const assignedHostel = Form.useWatch('hostel_id', form);
  const load = async () => {
    setLoading(true);
    try {
      const [a, b] = await Promise.all([adminAPI.getSessions(), adminAPI.getHostels()]);
      setBatches(a.data.data || []); setHostels(b.data.data || []);
    } catch (error) { message.error(error.response?.data?.message || 'Unable to load batches'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const edit = batch => {
    setEditing(batch); form.resetFields();
    if (batch) form.setFieldsValue({ start_year: Number(batch.start_date.slice(0, 4)), end_year: Number(batch.end_date.slice(0, 4)), hostel_id: batch.hostel_id, gender: batch.gender, college: batch.college ?? 'nec' });
    setOpen(true);
  };
  const save = async values => {
    setSaving(true);
    try {
      if (editing) await adminAPI.updateSession(editing.id, { ...values, is_active: true });
      else await adminAPI.createSession(values);
      message.success('Batch saved. Review allocation to update existing students.');
      setOpen(false); await load(); setReview(true);
    } catch (error) { message.error(error.response?.data?.message || 'Unable to save batch'); }
    finally { setSaving(false); }
  };
  const submit = values => {
    if (editing && (Number(values.hostel_id) !== Number(editing.hostel_id) || Number(values.start_year) !== Number(editing.erp_batch_year) || values.gender !== editing.gender || values.college !== (editing.college ?? 'nec'))) {
      Modal.confirm({ title: 'Change batch allocation rules?', okText: 'Save and review', content: `${editing.student_count || 0} students currently belong to this batch. After saving, review the proposed student changes before applying them.`, onOk: () => save(values) });
    } else return save(values);
  };
  const archive = batch => Modal.confirm({ title: `Archive ${batch.name}?`, content: 'Batches with active students cannot be archived. Historical records are retained.', okText: 'Archive batch', okButtonProps: { danger: true }, onOk: async () => {
    try { await adminAPI.deleteSession(batch.id); message.success('Batch archived.'); await load(); }
    catch (error) { message.error(error.response?.data?.message || 'Unable to archive batch'); }
  } });
  const query = search.trim().toLowerCase();
  const filtered = batches.filter(batch => (!hostelFilter || batch.hostel_id === hostelFilter) && [batch.name, batch.college ?? 'nec', batch.erp_batch_year, batch.gender, batch.hostel_name].some(value => String(value || '').toLowerCase().includes(query)));
  return <section className="module-page" aria-labelledby="manage-batches-title">
    <WorkspacePageHeader id="manage-batches-title" title="Manage Batches"
      description="Set up batches by college, admission year, and gender, then assign them to hostels." />
    <PageHint more="Configure each college, admission year and gender. Create LAPC batches for the LAPC hostel and import its students through Excel. In Manage Inventories, assign the boys’ and LAPC hostels to one inventory with Shared inventory billing for a common daily rate. Historical bills keep their original hostel and amounts.">
      One batch belongs to one hostel. A hostel can hold several batches.
    </PageHint>
    <Card>
      <WorkspaceToolbar className="mb-4">
        <Input aria-label="Search batches" className="workspace-search" prefix={<Search size={16} aria-hidden="true" />}
          allowClear placeholder="Search batches" value={search} onChange={event => setSearch(event.target.value)} />
        <Select aria-label="Filter batches by hostel" allowClear placeholder="All hostels" value={hostelFilter}
          onChange={setHostelFilter} className="workspace-toolbar-filter" options={hostels.map(hostel => ({ value: hostel.id, label: hostel.name }))} />
        <div className="workspace-toolbar-actions">
          <RefreshButton onClick={load} loading={loading} />
          <Button onClick={() => setReview(true)}>Review batch allocation</Button>
          <Button type="primary" onClick={() => edit(null)} icon={<Plus size={16} />}>Add batch</Button>
        </div>
      </WorkspaceToolbar>
      <RegisterTable loading={loading} rowKey="id" dataSource={filtered} scroll={{ x: 720 }} columns={[
        { title: 'Batch', dataIndex: 'name', className: 'cell-nowrap', sorter: (a, b) => a.name.localeCompare(b.name), render: (name, batch) => <>
          <Text strong>{name}</Text>
          {!batch.is_active && <Tag className="ml-2">Archived</Tag>}
          {!batch.erp_batch_year ? <Tag color="orange" className="ml-2">ERP year needs setup</Tag>
            : String(batch.erp_batch_year) !== String(name).slice(0, 4) && <Text type="secondary" className="ml-2">ERP {batch.erp_batch_year}</Text>}
        </> },
        { title: 'College', dataIndex: 'college', render: value => (value ?? 'nec').toUpperCase() },
        { title: 'Gender', dataIndex: 'gender', className: 'hide-phone', render: value => value ? value[0].toUpperCase() + value.slice(1) : <Tag color="orange">Needs setup</Tag> },
        { title: 'Hostel', dataIndex: 'hostel_name', render: value => value || 'Unassigned' },
        { title: 'Inventory', key: 'inventory', className: 'hide-phone', render: (_, batch) => batch.inventory_name
          ? <>{batch.inventory_name} <Text type="secondary">· {batch.billing_mode === 'shared' ? 'shared rate' : 'hostel rate'}</Text></> : 'No inventory assigned' },
        { title: 'Students', dataIndex: 'student_count', align: 'right' },
        { title: 'Actions', key: 'actions', align: 'right', width: 112, render: (_, batch) => <RowActions
          label={`More actions for batch ${batch.name}`}
          primary={{ label: 'Edit', onClick: () => edit(batch) }}
          items={[{ key: 'archive', label: 'Archive', danger: true, disabled: !batch.is_active, hint: 'Already archived', onClick: () => archive(batch) }]} /> }
      ]} locale={{ emptyText: query || hostelFilter ? 'No batches match your filters' : 'No batches yet' }} />
    </Card>
    <SidePanel title={editing ? 'Edit batch' : 'Add batch'} open={open} onCancel={() => !saving && setOpen(false)} onOk={() => form.submit()} confirmLoading={saving} okText="Save batch">
      <Form form={form} layout="vertical" initialValues={{ college: 'nec' }} onFinish={submit} disabled={saving}>
        <Form.Item name="college" label="College" rules={[{ required: true }]} extra="NEC and LAPC can use the same admission year and gender with different hostels.">
          <SelectionOptions aria-label="College" options={COLLEGES} />
        </Form.Item>
        <Space align="start"><Form.Item name="start_year" label="Start Year" rules={[{ required: true }]}><InputNumber min={2000} max={2099} onChange={year => { if (!editing && year) form.setFieldsValue({ end_year: year + 4 }); }} /></Form.Item><Form.Item name="end_year" label="End Year" dependencies={['start_year']} rules={[{ required: true }, { validator: (_, value) => value > form.getFieldValue('start_year') ? Promise.resolve() : Promise.reject(new Error('End year must be later')) }]}><InputNumber min={2001} max={2100} /></Form.Item></Space>
        <Form.Item label="Batch Name"><Input readOnly value={start && end ? `${start}-${end}` : ''} /></Form.Item>
        <Form.Item label="ERP Batch Year" htmlFor="erp-batch-year"><Input id="erp-batch-year" readOnly value={start || ''} /></Form.Item>
        <Form.Item name="gender" label="Gender" rules={[{ required: true, message: 'Select batch gender' }]}><Select placeholder="Choose gender" options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} /></Form.Item>
        <Form.Item name="hostel_id" label="Assigned Hostel" rules={[{ required: true }]}><Select placeholder="Choose hostel" options={hostels.map(hostel => ({ value: hostel.id, label: hostel.name }))} /></Form.Item>
        <Text type="secondary">ERP batch {start || '2024'} → {start && end ? `${start}-${end}` : '2024-2028'} → {hostels.find(hostel => hostel.id === assignedHostel)?.name || 'Choose hostel'}</Text>
      </Form>
    </SidePanel>
    <BatchAllocationReview open={review} onClose={() => setReview(false)} onApplied={load} />
  </section>;
}
