import { Link, useNavigate } from 'react-router-dom';
import { newRequirementPath, suggestedRequirementSearch } from '../procurement/procurementRoutes';
import { usePermissions } from '../../context/PermissionContext';
import { useStaffWorkspace } from '../../context/StaffWorkspaceContext';
import { PermissionButton as Button } from '../common/PermissionControls';
import ProcPanel from '../procurement/ProcPanel';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfigProvider, Form, Input, InputNumber, Select, Table, Tabs } from 'antd';
import { message } from '../common/workspaceFeedback';
import Alert from '../common/WorkspaceAlert';
import WorkspaceToolbar from '../common/WorkspaceToolbar';
import { Plus, Trash2 } from 'lucide-react';
import moment from 'moment';
import api, { messAPI } from '../../services/api';
import { inventoryTheme } from './InventoryPageHeader';
import { MessPageHeader } from './MessPageDesign';
import PurchaseSuggestions from './PurchaseSuggestions';
import { useScopeForm, useWorkspaceScope } from '../common/WorkspaceScope';

const money = value => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const emptyLine = () => ({ item_id: undefined, quantity: null, unit_price: null });
const orderReferencePattern = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,79}$/;

export default function Purchases() {
  const scope = useWorkspaceScope();
  const navigate = useNavigate();
  const staff = useStaffWorkspace();
  const { can, policy } = usePermissions();
  const [awaitingReceipts,setAwaitingReceipts]=useState(0);
  const procurementInventory=scope?.kind==='inventory' ? (policy?.procurement||[]).find(row=>Number(row.id)===Number(scope.id)) : ((policy?.procurement||[]).length===1 ? policy.procurement[0] : null);
  const procurementId=procurementInventory?.id;
  const canViewManaged=can('procurement-orders');
  useEffect(()=>{
    setAwaitingReceipts(0);
    if(!procurementId||!canViewManaged)return;
    const controller=new AbortController();
    api.get('/procurement/inventories/'+procurementId+'/orders',{signal:controller.signal}).then(response=>{
      if(!controller.signal.aborted)setAwaitingReceipts((response.data.data||[]).filter(order=>order.lines.some(line=>Number(line.dispatched_quantity)>Number(line.delivered_quantity||0)+Number(line.shortage_quantity||0))).length);
    }).catch(()=>{});
    return ()=>controller.abort();
  },[procurementId,canViewManaged]);
  const canViewOrders = can('purchase-orders');
  const canViewDirect = can('inventory');
  const canReceiveOrder = can('purchase-orders', 'create');
  const canRecordDirect = can('inventory', 'create');
  const canRecord = canReceiveOrder || canRecordDirect;
  const pendingSave = useRef(false);
  const [saveError, setSaveError] = useState('');
  const [history, setHistory] = useState([]);
  const [items, setItems] = useState([]);
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadingOptions, setLoadingOptions] = useState(canRecord);
  const [optionsError, setOptionsError] = useState('');
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('history');
  const [form] = Form.useForm();
  useScopeForm(form, open, saving);
  const lines = Form.useWatch('items', form) || [];
  const total = lines.reduce((sum, line) => sum + Number(line?.quantity || 0) * Number(line?.unit_price || 0), 0);
  const itemById = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const itemOptions = useMemo(() => items.map(item => ({
    value: item.id, label: `${item.name} (${item.UOM?.abbreviation || 'unit'})`,
  })), [items]);
  const canOpenForm = canRecord && !loadingOptions && !optionsError && items.length > 0 && stores.length > 0;

  const loadHistory = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [receipts, transactions] = await Promise.all([
        canViewOrders ? messAPI.getReceivedPurchaseOrders() : null,
        canViewDirect ? messAPI.getInventoryTransactions({ transaction_type: 'purchase' }) : null,
      ]);
      const orders = receipts?.data?.data || [];
      const orderLineIds = new Set(orders.flatMap(order => order.items.map(line => String(line.id))));
      const purchases = (transactions?.data?.data || [])
        .filter(row => !orderLineIds.has(String(row.id)))
        .map(row => ({
          key: `purchase-${row.id}`,
          order_reference: '',
          store_name: row.Store?.name || 'Unknown supplier',
          received_date: row.transaction_date,
          total_amount: Number(row.quantity) * Number(row.unit_price),
          items: [{ ...row, item_name: row.Item?.name || 'Unknown item', total: Number(row.quantity) * Number(row.unit_price) }],
        }));
      setHistory([...orders, ...purchases].sort((a, b) => new Date(b.received_date) - new Date(a.received_date)));
    } catch (failure) { setError(failure.response?.data?.message || 'Unable to load purchase history. Please retry.'); }
    finally { setLoading(false); }
  }, [canViewDirect, canViewOrders]);
  const loadOptions = useCallback(async () => {
    if (!canRecord) return;
    setLoadingOptions(true); setOptionsError('');
    try {
      const [master, suppliers] = await Promise.all([messAPI.getItems(), messAPI.getStores({ is_active: true })]);
      setItems(master.data.data || []);
      setStores(suppliers.data.data || []);
    } catch (failure) {
      setOptionsError(failure.response?.data?.message || 'Unable to load suppliers and items. Please retry.');
    } finally { setLoadingOptions(false); }
  }, [canRecord]);
  useEffect(() => { loadHistory(); }, [loadHistory]);
  useEffect(() => { loadOptions(); }, [loadOptions]);

  function defaultPrice(itemId) {
    const rate = itemById.get(itemId)?.unit_price;
    return rate == null || rate === '' ? null : Number(rate);
  }
  function start(suggestion) {
    if (!canOpenForm) return;
    setSaveError('');
    form.resetFields();
    form.setFieldsValue({ items: [suggestion ? {
      item_id: suggestion.item_id, quantity: suggestion.quantity_needed,
      unit_price: defaultPrice(suggestion.item_id),
    } : emptyLine()] });
    setOpen(true);
  }
  async function save(values) {
    if (pendingSave.current) return;
    const reference = values.order_reference?.trim() || '';
    if (reference ? !canReceiveOrder : !canRecordDirect) return;
    const ids = values.items.map(line => line.item_id);
    if (new Set(ids).size !== ids.length) { message.error('Choose each item only once.'); return; }
    setSaveError('');
    pendingSave.current = true;
    setSaving(true);
    try {
      if (reference) {
        await messAPI.receivePurchaseOrder({ order_reference: reference, store_id: values.store_id, items: values.items });
      } else {
        await messAPI.recordInventoryPurchase({ items: values.items.map(line => {
          const item = itemById.get(line.item_id);
          return { ...line, store_id: values.store_id, unit: item?.UOM?.abbreviation || 'unit', unit_id: item?.unit_id };
        }) });
      }
      message.success('Purchase recorded and stock added.');
      setOpen(false); form.resetFields(); setSearch(''); setTab('history'); await loadHistory();
    } catch (failure) { setSaveError(failure.response?.data?.message || failure.message || 'Unable to save this purchase. Please retry.'); }
    finally { pendingSave.current = false; setSaving(false); }
  }
  const filtered = useMemo(() => history.filter(purchase => `${purchase.order_reference} ${purchase.store_name} ${purchase.items.map(line => line.item_name).join(' ')}`.toLowerCase().includes(search.trim().toLowerCase())), [history, search]);
  const reportUrl = purchase => {
    const params = new URLSearchParams({ kind: 'purchases', month: String(purchase.received_date).slice(0, 7) });
    if (purchase.order_reference) params.set('reference', purchase.order_reference);
    if (staff) params.set('workspace', 'mess');
    return `/inventory-reports?${params}`;
  };
  const lineColumns = [
    { title: 'Stock transaction ID', dataIndex: 'id' },
    { title: 'Item', dataIndex: 'item_name' },
    { title: 'Received quantity', render: (_, line) => `${line.quantity} ${line.unit}` },
    { title: 'Purchase rate', dataIndex: 'unit_price', render: money },
    { title: 'Line total', dataIndex: 'total', render: money },
  ];
  return <ConfigProvider theme={inventoryTheme}><section className="mess-design inventory-hub">
    <MessPageHeader title="Purchases"
      actions={<>
        {tab === 'history' && <Button onClick={loadHistory} loading={loading}>Refresh</Button>}
        {canRecord && <Button type="primary" icon={<Plus size={15} />} disabled={!canOpenForm} onClick={() => start()}>Record Purchase</Button>}
      </>} />
    {awaitingReceipts>0&&<Alert type="info" showIcon title={awaitingReceipts+' purchase order'+(awaitingReceipts===1?' is':'s are')+' waiting to be received'}
      action={<Link to={{pathname:'/procurement/orders',search:window.location.search}}>View orders</Link>}/>}
    {canRecord && (optionsError
      ? <Alert type="error" showIcon title={optionsError} action={<Button onClick={loadOptions}>Retry</Button>} />
      : !loadingOptions && !canOpenForm && <Alert persistent type="info" showIcon title="An active supplier and at least one master item are required to record a purchase." />)}
    <Tabs className="mess-tabs mess-order-tabs" activeKey={canViewOrders ? tab : 'history'} onChange={setTab} destroyOnHidden items={[
      { key: 'history', label: 'Purchase History', children: <section className="mess-panel mess-order-panel">
        {error && <Alert showIcon type="error" title={error} />}
        <WorkspaceToolbar className="mess-order-toolbar">
          <Input className="inventory-search" allowClear aria-label="Search purchases" placeholder="Search reference, supplier or item" value={search} onChange={event => setSearch(event.target.value)} />
        </WorkspaceToolbar>
        <div className="mess-order-table">
          <Table rowKey="key" loading={loading} dataSource={filtered} scroll={{ x: 780 }} pagination={{ defaultPageSize: 10, showSizeChanger: true }}
            columns={[
              { title: 'Order reference', dataIndex: 'order_reference', render: reference => reference ? <strong>{reference}</strong> : '—' },
              { title: 'Supplier store', dataIndex: 'store_name' },
              { title: 'Items', render: (_, purchase) => purchase.items.map(line => line.item_name).join(', ') },
              { title: 'Received on', dataIndex: 'received_date', render: date => moment(date).format('DD MMM YYYY') },
              { title: 'Total purchase value', dataIndex: 'total_amount', render: money },
              ...(can('inventory-reports') ? [{ title: 'Report', key: 'report', render: (_, purchase) => (
                <a href={reportUrl(purchase)}>View purchase report</a>
              ) }] : []),
            ]} expandable={{ expandedRowRender: order => <Table columns={lineColumns} rowKey="id" dataSource={order.items} pagination={false} /> }}
            locale={{ emptyText: <div className="mess-order-empty">{search.trim() ? 'No purchases match this search.' : 'No purchases recorded yet.'}</div> }} />
        </div>
      </section> },
      ...(canViewOrders ? [{ key: 'suggestions', label: 'Purchase Suggestions',
        children: <PurchaseSuggestions onReceiveItem={canRecord ? start : undefined} receiveDisabled={!canOpenForm}
          onRequest={procurementId && can('procurement-requests', 'create') ? rows => navigate({ pathname: newRequirementPath,
            search: suggestedRequirementSearch(window.location.search, procurementId, rows) }) : undefined} /> }] : []),
    ]} />
    <ProcPanel title="Record Purchase" subtitle={scope?.name && !scope.headerScope ? `Stock goes into ${scope.name}` : 'Goods that have arrived'} width={720}
      open={open} onClose={() => !saving && setOpen(false)} onOk={() => form.submit()} okText="Save purchase & add stock" confirmLoading={saving}>
      <div className="proc-form">
        <Alert persistent type="info" showIcon title="Save only after the items have arrived."
          description="This adds the received quantities to the selected inventory and records their purchase rates. It does not create a Daily Expenses entry. Ingredient consumption is costed separately." />
        {saveError && <Alert type="error" showIcon title={saveError} />}
        <Form form={form} layout="vertical" name="record-purchase" onFinish={save} disabled={saving}>
          <section className="proc-section" aria-labelledby="record-purchase-delivery">
            <h3 id="record-purchase-delivery">Delivery</h3>
            <div className="proc-pair">
              <Form.Item name="store_id" label="Supplier store" rules={[{ required: true, message: 'Choose a supplier store.' }]}>
                <Select showSearch optionFilterProp="label" options={stores.map(store => ({ value: store.id, label: store.name }))} placeholder="Select store" />
              </Form.Item>
              {canReceiveOrder && <Form.Item name="order_reference" label={canRecordDirect ? 'Order reference (optional)' : 'Order reference'} required={!canRecordDirect}
                rules={[{ validator: (_, value) => {
                  const reference = value?.trim() || '';
                  if (!reference && !canRecordDirect) return Promise.reject(new Error('Enter the order reference.'));
                  if (reference && !orderReferencePattern.test(reference)) return Promise.reject(new Error('Start with a letter or number. Use up to 80 letters, numbers, spaces, dots, slashes, underscores or hyphens.'));
                  return Promise.resolve();
                } }]}>
                <Input placeholder="e.g. PO-2026-001" maxLength={80} />
              </Form.Item>}
            </div>
          </section>
          <section className="proc-section" aria-labelledby="record-purchase-items">
            <div className="proc-section-head"><h3 id="record-purchase-items">Items received</h3><span>{lines.filter(line => line?.item_id).length} items</span></div>
            <Form.List name="items" rules={[{ validator: (_, value) => value?.length ? Promise.resolve() : Promise.reject(new Error('Add at least one item.')) }]}>
              {(fields, { add, remove }, { errors }) => <>
                <div>{fields.map(field => { const line = lines[field.name]; return <div key={field.key} className="proc-receive-row">
                  <Form.Item name={[field.name, 'item_id']} label="Item" rules={[{ required: true, message: 'Choose an item.' }]}>
                    <Select showSearch optionFilterProp="label" options={itemOptions} placeholder="Select item"
                      onChange={itemId => form.setFieldValue(['items', field.name, 'unit_price'], defaultPrice(itemId))} />
                  </Form.Item>
                  <Form.Item name={[field.name, 'quantity']} label="Received quantity" rules={[{ required: true, type: 'number', min: 0.01, max: 99999999.99, message: 'Enter a positive quantity.' }]}>
                    <InputNumber min={0.01} max={99999999.99} precision={2} style={{ width: '100%' }} />
                  </Form.Item>
                  <Form.Item name={[field.name, 'unit_price']} label="Purchase rate (₹ / unit)" rules={[{ required: true, type: 'number', min: 0, max: 99999999.99, message: 'Enter the purchase rate.' }]}>
                    <InputNumber min={0} max={99999999.99} precision={2} style={{ width: '100%' }} />
                  </Form.Item>
                  <div className="proc-receive-value">Line value<strong>{money(Number(line?.quantity || 0) * Number(line?.unit_price || 0))}</strong></div>
                  <Button danger type="text" aria-label={`Remove item ${field.name + 1}`} icon={<Trash2 size={16} />} onClick={() => remove(field.name)} />
                </div>; })}</div>
                <Form.ErrorList errors={errors} />
                <div><Button icon={<Plus size={16} />} onClick={() => add(emptyLine())} disabled={saving || fields.length >= 200}>Add item</Button></div>
              </>}
            </Form.List>
          </section>
        </Form>
        <div className="proc-total"><strong>Total purchase value: {money(total)}</strong></div>
      </div>
    </ProcPanel>
  </section></ConfigProvider>;
}
