import SidePanel from '../common/SidePanel';
import InventoryProcurementPanel from './InventoryProcurementPanel';
import MonthSelector from '../common/MonthSelector';
import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Form, Input, Modal, Select, Space, Tag, Typography } from 'antd';
import { message } from '../common/workspaceFeedback';
import { Plus, Search } from 'lucide-react';
import RowActions from '../common/RowActions';
import RefreshButton from '../common/RefreshButton';
import Alert from '../common/WorkspaceAlert';
import WorkspacePageHeader from '../common/WorkspacePageHeader';
import WorkspaceToolbar from '../common/WorkspaceToolbar';
import SelectionOptions from '../common/SelectionOptions';
import dayjs from 'dayjs';
import { adminAPI, inventoryAPI } from '../../services/api';
import RegisterTable from '../common/table/RegisterTable';
import ExpandDetail, { ExpandSection } from '../common/table/ExpandDetail';

export default function ManageInventories() {
  const [inventories, setInventories] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(null);
  const [procurement, setProcurement] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [form] = Form.useForm();
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [inventoryResponse, hostelResponse] = await Promise.all([inventoryAPI.list(), adminAPI.getHostels()]);
      setInventories(inventoryResponse.data.data || []);
      setHostels(hostelResponse.data.data || []);
    } catch (error) { setError(error.response?.data?.message || 'Unable to load inventories.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const open = inventory => {
    setEditing(inventory || {});
    form.setFieldsValue({ name: inventory?.name || '', description: inventory?.description || '', hostel_ids: inventory?.hostels.map(hostel => hostel.id) || [],
      billing_mode: inventory?.billing_policy?.mode || (inventory?.id ? 'hostel' : 'shared'), effective_month: dayjs() });
  };
  const remove = inventory => {
    Modal.confirm({ title: `Delete ${inventory.name}?`,
      content: 'This permanently deletes the inventory. Assigned hostels, stock, or history will prevent deletion.',
      okText: 'Delete inventory', okButtonProps: { danger: true },
      onOk: async () => {
        setDeletingId(inventory.id);
        try {
          await inventoryAPI.delete(inventory.id);
          message.success('Inventory deleted.');
          await load();
        } catch (error) { message.error(error.response?.data?.message || 'Unable to delete inventory.'); throw error; }
        finally { setDeletingId(null); }
      },
    });
  };
  const save = values => {
    const affected = inventories.filter(pool => pool.id !== editing.id && pool.hostels.length && pool.hostels.every(hostel => values.hostel_ids.includes(hostel.id)));
    Modal.confirm({ title: 'Save inventory and hostel assignments?',
      content: affected.length
        ? `Stock and purchase batches from ${affected.map(pool => pool.name).join(', ')} will be combined into ${values.name}. Existing consumption and finalized bills are preserved.`
        : 'Selected hostels will draw from this inventory. When moving only part of an existing hostel group, stock stays in the original inventory.',
      okText: affected.length ? 'Combine stock & save' : 'Save assignments',
      onOk: async () => {
        setSaving(true);
        try {
          const payload = { ...values, effective_month: values.effective_month.format('YYYY-MM'), combine_stock: affected.length > 0 };
          if (editing.id) await inventoryAPI.update(editing.id, payload);
          else await inventoryAPI.create(payload);
          message.success('Inventory and hostel assignments saved.');
          setEditing(null); await load();
        } catch (error) { message.error(error.response?.data?.message || error.message || 'Unable to save inventory.'); throw error; }
        finally { setSaving(false); }
      },
    });
  };
  const query = search.trim().toLowerCase();
  const visibleInventories = inventories.filter(pool =>
    [pool.name, ...pool.hostels.map(hostel => hostel.name)].some(value => String(value ?? '').toLowerCase().includes(query))
  );

  return <section className="module-page" aria-labelledby="manage-inventories-title">
    <WorkspacePageHeader id="manage-inventories-title" title="Manage Inventories"
      description="Assign hostels to inventories and manage their billing policies." />
    <Card>
      <WorkspaceToolbar className="mb-4">
        <Input aria-label="Search inventories" className="workspace-search" prefix={<Search size={16} aria-hidden="true" />}
          placeholder="Search by inventory or hostel" allowClear value={search} onChange={event => setSearch(event.target.value)} />
        <div className="workspace-toolbar-actions">
          <RefreshButton onClick={load} loading={loading} />
          <Button type="primary" onClick={() => open()} icon={<Plus size={16} />}>Create inventory</Button>
        </div>
      </WorkspaceToolbar>
      {error && <Alert type="error" showIcon title={error} className="mb-4" />}
      <RegisterTable canExpand={pool => Boolean(pool.description)} detail={pool => <ExpandDetail title={pool.name}><p>{pool.description}</p></ExpandDetail>}
        rowKey="id" loading={loading} dataSource={visibleInventories} scroll={{ x: 760 }}
        locale={{ emptyText: query ? 'No inventories match your search' : 'No inventories yet' }} columns={[
      { title: 'Inventory', dataIndex: 'name' },
      { title: 'Billing', className: 'hide-phone', render: (_, pool) => <Space orientation="vertical" size={2}>
        <Tag color={pool.billing_policy?.mode === 'shared' ? 'blue' : 'default'}>{pool.billing_policy?.mode === 'shared' ? 'Shared rate' : 'Hostel-wise'}</Tag>
        {(pool.billing_policies || []).filter(policy => policy.effective_from > dayjs().startOf('month').format('YYYY-MM-DD')).map(policy => <Typography.Text key={policy.id} type="secondary">{policy.effective_from.slice(0, 7)}: {policy.mode === 'shared' ? 'Shared inventory' : 'Hostel-wise'}</Typography.Text>)}
      </Space> },
      { title: 'Assigned hostels', render: (_, pool) => pool.hostels.length ? <Space size={[4, 4]} wrap>{pool.hostels.map(hostel => <Tag className="m-0" key={hostel.id}>{hostel.name}</Tag>)}</Space> : 'No hostels assigned' },
      { title: 'Procurement', key: 'procurement', width: 120, className: 'hide-phone', render: (_, pool) => <Tag color={pool.procurement_enabled ? 'green' : 'default'}>{pool.procurement_enabled ? 'On' : 'Off'}</Tag> },
      { title: 'Actions', key: 'actions', align: 'right', width: 184, render: (_, pool) => <RowActions
        label={`More actions for ${pool.name}`}
        primary={{ label: 'Assign hostels', disabled: Boolean(deletingId), loading: deletingId === pool.id, onClick: () => open(pool) }}
        items={[
          { key: 'procurement', label: 'Set up procurement', onClick: () => setProcurement(pool) },
          { key: 'delete', label: 'Delete', danger: true, disabled: Boolean(deletingId) || pool.hostels.length > 0,
            hint: 'Reassign its hostels first', onClick: () => remove(pool) },
        ]} /> },
      ]} />
    </Card>
    <SidePanel title={editing?.id ? 'Edit inventory and assignments' : 'Create inventory'} open={Boolean(editing)}
      onCancel={() => !saving && setEditing(null)} onOk={() => form.submit()} confirmLoading={saving} okText="Review & save">
      <Alert persistent type="info" showIcon title="One inventory can supply multiple hostels"
        description="Each hostel uses one inventory. Moving an entire hostel group combines its stock with the destination inventory after confirmation. To remove a hostel, assign it to another inventory." style={{ marginBottom: 16 }} />
      <Form form={form} layout="vertical" onFinish={save}>
        <Form.Item name="name" label="Inventory name" rules={[{ required: true, whitespace: true }, { max: 150 }]}><Input /></Form.Item>
        <Form.Item name="hostel_ids" label="Assigned hostels" rules={[{ required: true, type: 'array', min: 1 }]}>
          <Select mode="multiple" placeholder="Select hostels" optionFilterProp="label" options={hostels.map(hostel => ({ value: hostel.id,
            label: `${hostel.name}${inventories.find(pool => pool.hostels.some(row => row.id === hostel.id)) ? ` — ${inventories.find(pool => pool.hostels.some(row => row.id === hostel.id)).name}` : ''}` }))} />
        </Form.Item>
        <Form.Item name="description" label="Description"><Input.TextArea rows={2} /></Form.Item>
        <Form.Item name="billing_mode" label="Consumption and billing mode" rules={[{ required: true }]}
          extra="Shared combines reports and uses one daily rate. Hostel-wise keeps reports and rates separate.">
          <SelectionOptions aria-label="Consumption and billing mode"
            options={[{ value: 'shared', label: 'Shared' }, { value: 'hostel', label: 'Hostel-wise' }]} />
        </Form.Item>
        <Form.Item name="effective_month" label="Effective billing month" rules={[{ required: true }]} extra="Earlier months are allowed when every affected month has no consumption, expenses, meal entries, or finalized bills. Hostel assignments must stay unchanged.">
          <MonthSelector allowClear={false} minDate={dayjs('1900-01-01')} maxDate={dayjs('2100-12-31')} />
        </Form.Item>
      </Form>
    </SidePanel>
    {procurement && <InventoryProcurementPanel inventory={procurement} onClose={() => setProcurement(null)} onChanged={load} />}
  </section>;
}
