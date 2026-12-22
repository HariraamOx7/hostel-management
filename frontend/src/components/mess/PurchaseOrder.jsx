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
import { ChevronDown, FileText, Plus, RotateCcw, SlidersHorizontal, Trash2 } from 'lucide-react';
import '../common/ReportPreview.css';
import ExpandDetail, { ExpandSection, ExpandTotals, expandDetail } from '../common/ExpandDetail';
import moment from 'moment';
import api, { messAPI } from '../../services/api';
import { inventoryTheme } from './InventoryPageHeader';
import { MessPageHeader } from './MessPageDesign';
import PurchaseSuggestions from './PurchaseSuggestions';
import { useScopeForm, useWorkspaceScope } from '../common/WorkspaceScope';

const money = value => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const noFilters = { supplier: undefined, item: undefined, type: undefined, from: '', to: '', min: '', max: '' };
const sortOptions = [{ value: 'date', label: 'Received on' }, { value: 'supplier', label: 'Supplier' }, { value: 'value', label: 'Total purchase value' }];
const sorters = {
  date: (a, b) => new Date(a.received_date) - new Date(b.received_date),
  supplier: (a, b) => a.store_name.localeCompare(b.store_name),
  value: (a, b) => Number(a.total_amount) - Number(b.total_amount),
};
const uniqueOptions = values => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b)).map(value => ({ value, label: value }));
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
  const [filters, setFilters] = useState(noFilters);
  const [sort, setSort] = useState({ field: undefined, order: 'ascend' });
  const setFilter = (name, value) => setFilters(current => ({ ...current, [name]: value }));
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
  const filtered = useMemo(() => history.filter(purchase => {
    const text = `${purchase.order_reference} ${purchase.store_name} ${purchase.items.map(line => line.item_name).join(' ')}`.toLowerCase();
    const day = moment(purchase.received_date).format('YYYY-MM-DD');
    const value = Number(purchase.total_amount);
    return text.includes(search.trim().toLowerCase())
      && (!filters.supplier || purchase.store_name === filters.supplier)
      && (!filters.item || purchase.items.some(line => line.item_name === filters.item))
      && (!filters.type || (filters.type === 'order') === Boolean(purchase.order_reference))
      && (!filters.from || day >= filters.from) && (!filters.to || day <= filters.to)
      && (filters.min === '' || value >= Number(filters.min)) && (filters.max === '' || value <= Number(filters.max));
  }), [history, search, filters]);
  const supplierOptions = useMemo(() => uniqueOptions(history.map(purchase => purchase.store_name)), [history]);
  const boughtItemOptions = useMemo(() => uniqueOptions(history.flatMap(purchase => purchase.items.map(line => line.item_name))), [history]);
  const sorted = useMemo(() => sort.field
    ? [...filtered].sort((a, b) => sorters[sort.field](a, b) * (sort.order === 'descend' ? -1 : 1))
    : filtered, [filtered, sort]);
  const activeCount = Object.values(filters).filter(value => value != null && value !== '').length + (sort.field ? 1 : 0);
  const filtering = Boolean(search.trim()) || activeCount > 0;
  const rangeError = filters.from && filters.to && filters.from > filters.to ? 'End date must be on or after the start date.'
    : filters.min !== '' && filters.max !== '' && Number(filters.min) > Number(filters.max) ? 'Maximum value must be at least the minimum.' : '';
  const clearFilters = () => { setSearch(''); setFilters(noFilters); setSort({ field: undefined, order: 'ascend' }); };
  const choice = (key, label, placeholder, options) => (
    <div className="report-filter-field"><strong className="purchase-filter-label">{label}</strong>
      <div className="report-filter-select"><Select allowClear showSearch optionFilterProp="label" aria-label={`Filter by ${label.toLowerCase()}`}
        placeholder={placeholder} options={options} value={filters[key]} onChange={value => setFilter(key, value)} style={{ width: '100%' }} /></div>
    </div>
  );
  const range = (title, type, bounds) => (
    <div className="report-filter-field"><strong className="purchase-filter-label">{title}</strong>
      <div className="report-filter-range">{bounds.map(([key, label]) => (
        <label key={key}>{label}<input type={type} step="any" aria-label={`${title} ${label.toLowerCase()}`}
          value={filters[key]} onChange={event => setFilter(key, event.target.value)} /></label>
      ))}</div>
    </div>
  );
  const reportUrl = purchase => {
    const params = new URLSearchParams({ kind: 'purchases', month: String(purchase.received_date).slice(0, 7) });
    if (purchase.order_reference) params.set('reference', purchase.order_reference);
    if (staff) params.set('workspace', 'mess');
    return `/inventory-reports?${params}`;
  };
  const lineColumns = [
    { title: '#', key: 'index', width: 56, render: (_, __, index) => index + 1 },
    { title: 'Item', dataIndex: 'item_name' },
    { title: 'Stock transaction ID', dataIndex: 'id', width: 180 },
    { title: 'Received quantity', align: 'right', render: (_, line) => `${line.quantity} ${line.unit}` },
    { title: 'Purchase rate', dataIndex: 'unit_price', align: 'right', render: money },
    { title: 'Line total', dataIndex: 'total', align: 'right', render: value => <strong>{money(value)}</strong> },
  ];
  const purchaseDetail = purchase => (
    <ExpandDetail title={`Purchase details for ${purchase.store_name}`} meta={[
      { label: 'Order reference', value: purchase.order_reference || '—' },
      { label: 'Received on', value: moment(purchase.received_date).format('DD MMM YYYY') },
    ]}>
      <ExpandSection title="Items received" count={purchase.items.length}>
        <Table size="small" aria-label="Purchased items" columns={lineColumns} rowKey="id" dataSource={purchase.items} pagination={false} scroll={{ x: 640 }} />
      </ExpandSection>
      <ExpandTotals items={[{ label: 'Items', value: purchase.items.length }]}
        total={{ label: 'Total purchase value', value: money(purchase.total_amount) }} />
    </ExpandDetail>
  );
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
          <p className="purchase-summary" role="status">
            <strong>{filtered.length}</strong> {filtered.length === 1 ? 'purchase' : 'purchases'}
            <strong>{money(filtered.reduce((sum, purchase) => sum + Number(purchase.total_amount), 0))}</strong> total
          </p>
        </WorkspaceToolbar>
        <div className="report-preview">
          <details className="report-filter-panel"><summary>
            <span className="report-filter-heading"><SlidersHorizontal size={15} aria-hidden="true" /><span>Filters &amp; sorting</span>
              {activeCount > 0 && <span className="report-active-count">{activeCount} active</span>}</span>
            <ChevronDown size={16} className="report-filter-chevron" aria-hidden="true" />
          </summary>
            <div className="report-sort-controls">
              <div className="report-sort-field"><span>Sort by</span><Select allowClear aria-label="Sort purchases by" placeholder="Original order" options={sortOptions}
                value={sort.field} onChange={field => setSort(current => ({ ...current, field }))} /></div>
              <div className="report-sort-field report-sort-direction"><span>Order</span><Select aria-label="Sort direction" value={sort.order}
                options={[{ value: 'ascend', label: 'Ascending' }, { value: 'descend', label: 'Descending' }]}
                onChange={order => setSort(current => ({ ...current, order: order || 'ascend' }))} /></div>
              <Button className="report-reset" icon={<RotateCcw size={14} />} onClick={clearFilters}>Clear filters and sorting</Button>
            </div>
            <div className="report-filter-grid">
              {range('Received date', 'date', [['from', 'From'], ['to', 'To']])}
              {choice('supplier', 'Supplier', 'All suppliers', supplierOptions)}
              {choice('type', 'Type', 'All purchases', [{ value: 'order', label: 'With order reference' }, { value: 'direct', label: 'Direct purchase' }])}
              {choice('item', 'Item bought', 'All items', boughtItemOptions)}
              {range('Total value (₹)', 'number', [['min', 'Minimum'], ['max', 'Maximum']])}
            </div>
          </details>
          {rangeError && <p role="alert">{rangeError}</p>}
        </div>
        <div className="mess-order-table mess-purchase-table">
          <Table rowKey="key" rowClassName="purchase-row" loading={loading} dataSource={sorted} scroll={{ x: 780 }} pagination={{ defaultPageSize: 10, showSizeChanger: true }}
            columns={[
              { title: 'Supplier and reference', dataIndex: 'store_name', render: (name, purchase) => <div className="purchase-supplier">
                <strong>{name}</strong>
                {purchase.order_reference ? <span className="mess-order-reference">{purchase.order_reference}</span> : <small>Direct purchase</small>}
              </div> },
              { title: 'Items', render: (_, purchase) => <div className="purchase-items">
                <span>{purchase.items[0]?.item_name}</span>
                {purchase.items.length > 1 && <span className="purchase-more">+{purchase.items.length - 1} more</span>}
              </div> },
              { title: 'Received on', dataIndex: 'received_date', width: 150, render: date => moment(date).format('DD MMM YYYY') },
              { title: 'Total purchase value', dataIndex: 'total_amount', width: 180, align: 'right', render: value => <strong className="mess-order-amount">{money(value)}</strong> },
              ...(can('inventory-reports') ? [{ title: 'Report', key: 'report', width: 130, align: 'right', render: (_, purchase) => (
                <a className="mess-order-report" aria-label="View purchase report" href={reportUrl(purchase)} onClick={event => event.stopPropagation()}><FileText size={14} aria-hidden="true" />Report</a>
              ) }] : []),
            ]} expandable={expandDetail(purchaseDetail)}
            locale={{ emptyText: <div className="mess-order-empty">{filtering ? 'No purchases match these filters.' : 'No purchases recorded yet.'}</div> }} />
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
