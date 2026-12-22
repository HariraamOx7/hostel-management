import workspaceTheme from '../../theme/workspaceTheme';
import { MessPageHeader } from './MessPageDesign';
import { useStaffWorkspace } from '../../context/StaffWorkspaceContext';
import { PermissionButton as Button, PermissionModal as Modal } from '../common/PermissionControls';
import { DatePicker } from '../common/MomentPickers';
import { useScopeDraft } from '../common/WorkspaceScope';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Select, Typography } from 'antd';
import { message } from '../common/workspaceFeedback';
import Alert from '../common/WorkspaceAlert';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { adminAPI, messAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useInventoryWorkspace } from './InventoryWorkspace';
import useConsumptionMonth from './useConsumptionMonth';
import { Link } from 'react-router-dom';
import moment from 'moment';
import ConsumptionRegister from './ConsumptionRegister';

const { Text, Paragraph } = Typography;

const { colorBorder } = workspaceTheme.token;

const newRow = id => ({ id, item_id: null, quantity: '' });

const SinglePageDailyConsumption = ({ showHeader = true, active = true, revision = 0 }) => {
  const { user } = useAuth();
  const inventory = useInventoryWorkspace();
  const staff = useStaffWorkspace();
  const isAdmin = user?.role === 'admin';
  const [hostels, setHostels] = useState([]);
  const [selectedHostel, setSelectedHostel] = useState(staff?.hostel?.id ?? null);
  const [hostelsLoading, setHostelsLoading] = useState(isAdmin);
  const [hostelsError, setHostelsError] = useState('');
  const [loadError, setLoadError] = useState('');
  const stockRequest = useRef(0);
  const [items, setItems] = useState([]);
  const [uoms, setUoms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [consumptionDate, setConsumptionDate] = useState(moment());
  
  const activePolicy = useMemo(() => (inventory?.billing_policies || [])
    .filter(policy => policy.effective_from <= consumptionDate.clone().startOf('month').format('YYYY-MM-DD'))
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0] || inventory?.billing_policy, [inventory, consumptionDate]);
  const sharedMode = activePolicy?.mode === 'shared';
  const needsHostel = isAdmin && !sharedMode;
  const billingHostels = hostels.filter(hostel => !activePolicy?.hostel_ids || activePolicy.hostel_ids.map(Number).includes(Number(hostel.id)));
  const defaultHostelId = staff?.hostel?.id ?? (billingHostels.length === 1 ? billingHostels[0].id : null);
  const validHostel = billingHostels.some(hostel => hostel.id === selectedHostel);
  const date = consumptionDate.format('YYYY-MM-DD');
  const month = date.slice(0, 7);
  const [statusRevision, setStatusRevision] = useState(0);
  const monthStatus = useConsumptionMonth(month, needsHostel ? selectedHostel : undefined, {
    enabled: active && (!needsHostel || Boolean(selectedHostel)), date, revision: `${revision}:${statusRevision}`,
  });
  const monthlyPosted = monthStatus.data?.method === 'monthly';
  const dayPosted = Boolean(monthStatus.data?.daily_entry_type);

  const [entries, setEntries] = useState(() => [newRow(0)]);
  const nextRow = useRef(0);

  const [confirmModalVisible, setConfirmModalVisible] = useState(false);
  useScopeDraft(entries.some(entry => entry.item_id || entry.quantity), submitting);
  const [resultModalData, setResultModalData] = useState(null);

  const fetchHostels = useCallback(async () => {
    if (inventory) {
      setHostels(inventory.hostels);
      setHostelsLoading(false);
      return;
    }
    setHostelsLoading(true);
    setHostelsError('');
    try {
      const response = await adminAPI.getHostels();
      setHostels(response.data.data || []);
    } catch {
      setHostelsError('Unable to load hostels. Please retry.');
    } finally {
      setHostelsLoading(false);
    }
  }, [inventory]);

  useEffect(() => {
    if (isAdmin) fetchHostels();
  }, [isAdmin, fetchHostels]);

  const changeHostel = (hostelId) => {
    stockRequest.current += 1;
    setItems([]);
    setUoms([]);
    setLoading(true);
    setLoadError('');
    setConfirmModalVisible(false);
    setResultModalData(null);
    setEntries([newRow(0)]);
    setSelectedHostel(hostelId);
  };

  const previousMode = useRef(sharedMode);
  useEffect(() => {
    if (previousMode.current !== sharedMode || (needsHostel && !selectedHostel && defaultHostelId)
      || (selectedHostel && selectedHostel !== defaultHostelId && hostels.length && !validHostel)) {
      changeHostel(sharedMode ? null : defaultHostelId);
      previousMode.current = sharedMode;
    }
  }, [sharedMode, needsHostel, selectedHostel, defaultHostelId, hostels.length, validHostel]);

  // Fetch items and stocks
  const fetchData = useCallback(async () => {
    const sequence = ++stockRequest.current;
    if (needsHostel && !selectedHostel) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    setItems([]);
    try {
      const [itemsRes, uomsRes, stockRes] = await Promise.all([
        messAPI.getItems(),
        messAPI.getUOMs(),
        messAPI.getItemStock(needsHostel ? { hostel_id: selectedHostel } : undefined),
      ]);
      if (sequence !== stockRequest.current) return;

      const itemsList = itemsRes.data?.data || itemsRes.data || [];
      const uomsList = uomsRes.data?.data || uomsRes.data || [];
      const stockList = stockRes.data?.data || stockRes.data || [];

      // Create a map of item stock by item_id
      const stockMap = new Map();
      stockList.forEach(s => {
        stockMap.set(s.item_id, s);
      });

      // Merge stock data into items
      const enrichedItems = itemsList.map(item => {
        const s = stockMap.get(item.id);
        return {
          ...item,
          current_stock: s ? parseFloat(s.current_stock || 0) : 0,
          minimum_stock: s ? parseFloat(s.minimum_stock || 0) : 0,
        };
      });

      setItems(enrichedItems);
      setUoms(uomsList);
    } catch (err) {
      if (sequence !== stockRequest.current) return;
      console.error('Failed to load inventory data:', err);
      setLoadError('Unable to load stock. Refresh stock before entering consumption.');
      message.error('Failed to load raw items stock data.');
    } finally {
      if (sequence === stockRequest.current) setLoading(false);
    }
  }, [needsHostel, selectedHostel]);

  useEffect(() => {
    if (!active) return;
    fetchData();
    return () => { stockRequest.current += 1; };
  }, [active, fetchData, revision]);

  const canEnterStock = !loading && !loadError && !monthlyPosted && !dayPosted && (!needsHostel || Boolean(selectedHostel));
  const canPost = canEnterStock && !monthStatus.loading && !monthStatus.error;
  const selectedHostelName = staff?.hostel?.name || hostels.find(hostel => hostel.id === selectedHostel)?.name;

  // Create an item lookup map
  const itemMap = useMemo(() => {
    const map = new Map();
    items.forEach(i => map.set(i.id, i));
    return map;
  }, [items]);

  // Create a UOM lookup map
  const uomMap = useMemo(() => {
    const map = new Map();
    uoms.forEach(u => map.set(u.id, u));
    return map;
  }, [uoms]);

  const addRow = () => {
    const row = newRow(++nextRow.current);
    setEntries(current => [...current, row]);
  };

  const removeRow = (rowId) => {
    setEntries(current => current.length > 1 ? current.filter(row => row.id !== rowId) : [newRow(0)]);
  };

  const updateRowField = (rowId, field, value) => {
    setEntries(current => current.map(row => row.id === rowId ? { ...row, [field]: value } : row));
  };

  const flattenedSubmissionData = entries.filter(row => row.item_id && Number(row.quantity) > 0).map(row => {
    const item = itemMap.get(row.item_id);
    return {
      item_id: row.item_id,
      item_name: item?.name || 'Unknown Item',
      quantity_consumed: Number(row.quantity),
      unit_id: item?.unit_id,
      unit_name: item?.UOM?.abbreviation || uomMap.get(item?.unit_id)?.abbreviation || 'units',
      current_stock: item?.current_stock || 0,
    };
  });
  const lowStockCount = items.filter(item => item.current_stock <= item.minimum_stock).length;
  const entryCount = flattenedSubmissionData.length;
  const hasIncompleteEntry = entries.some(row => (row.item_id || row.quantity) && !(row.item_id && Number(row.quantity) > 0));

  const registerItems = useMemo(() => items.map(item => (item.UOM ? item
    : { ...item, UOM: uomMap.get(item.unit_id) })), [items, uomMap]);

  const stockImpact = flattenedSubmissionData.map(item => ({
    id: item.item_id, name: item.item_name, unit: item.unit_name,
    before: item.current_stock, quantity: item.quantity_consumed,
  }));

  const validateStockBeforeSubmit = () => {
    const shortage = stockImpact.find(item => item.quantity > item.before);
    if (!shortage) return true;
    message.error(`${shortage.name}: Requested ${shortage.quantity} ${shortage.unit}, but only ${shortage.before} ${shortage.unit} is available.`);
    return false;
  };

  // Handle final submission to backend
  const handleFinalSubmit = async () => {
    if (!canPost || submitting || hasIncompleteEntry) return;

    if (flattenedSubmissionData.length === 0) {
      return message.warning(
        'Please select at least one item and enter a quantity.'
      );
    }

    if (!validateStockBeforeSubmit()) return;

    setSubmitting(true);
    try {
      const dateStr = consumptionDate ? consumptionDate.format('YYYY-MM-DD') : moment().format('YYYY-MM-DD');
      
      const response = await messAPI.recordSinglePageDailyConsumption({
        ...(needsHostel ? { hostel_id: selectedHostel } : {}),
        entry_type: 'daily_total',
        consumption_date: dateStr,
        items: flattenedSubmissionData.map(d => ({
          item_id: d.item_id,
          quantity_consumed: d.quantity_consumed,
          unit: d.unit_id,
        }))
      });

      const resData = response.data?.data || {};

      message.success('Daily consumption recorded.');
      
      // Set result data for summary popup
      setResultModalData({
        date: dateStr,
        totalCost: resData.totalCost || 0,
        itemCount: resData.itemCount || flattenedSubmissionData.length,
        lowStockItems: resData.lowStockItems || [],
      });

      setConfirmModalVisible(false);

      // Reset form entries to clean state
      setEntries([newRow(0)]);
      setStatusRevision(value => value + 1);

      // Refetch latest stock levels
      fetchData();
    } catch (err) {
      console.error('Submission error:', err);
      message.error(err.response?.data?.message || err.message || 'Failed to record daily consumption.');
    } finally {
      setSubmitting(false);
    }
  };

  const reportLink = `/consumption-report?workspace=mess&month=${month}${needsHostel && selectedHostel ? `&hostel_id=${selectedHostel}` : ''}`;
  const chooseHostel = needsHostel && !staff?.hostel && billingHostels.length !== 1;

  return (
    <section className="mess-design">
        {showHeader && <MessPageHeader title="Consumption" />}
        <div className="consumption-surface">
          <div className="consumption-bar">
            {chooseHostel && <div className="consumption-field">
              <label htmlFor="consumption-hostel">Hostel</label>
              <Select id="consumption-hostel" aria-label="Hostel for daily stock entry"
                placeholder="Select hostel" value={selectedHostel ?? undefined} onChange={changeHostel}
                loading={hostelsLoading} disabled={submitting || hostelsLoading}
                options={billingHostels.map(hostel => ({ value: hostel.id, label: hostel.name }))} />
            </div>}
            <div className="consumption-field">
              <label htmlFor="daily-entry-date">Consumption date</label>
              <DatePicker
                id="daily-entry-date"
                value={consumptionDate}
                onChange={(date) => setConsumptionDate(date || moment())}
                format="DD MMM YYYY"
                disabledDate={value => value.isAfter(moment(), 'day')}
                allowClear={false}
              />
            </div>
            {sharedMode ? <p className="consumption-scope">
              <strong>Shared inventory entry</strong>
              One total for {(inventory?.hostels || []).map(hostel => hostel.name).join(', ')}. Stock is deducted once.
            </p> : <p className="consumption-scope">
              {!chooseHostel && selectedHostelName && <strong>{selectedHostelName}</strong>}
              Enter each item's total use for the day.
            </p>}
            <div className="consumption-bar-end">
              <Button onClick={fetchData} icon={<RefreshCw size={16} />}
                disabled={loading || submitting || (needsHostel && !selectedHostel)}>Refresh stock</Button>
            </div>
          </div>

          <div className="consumption-messages">
            {isAdmin && hostelsError && <Alert type="error" showIcon title={hostelsError}
              action={<Button onClick={fetchHostels} loading={hostelsLoading}>Retry hostels</Button>} />}
            {needsHostel && !selectedHostel && !hostelsError && <Alert persistent type="info" showIcon
              title={hostelsLoading ? 'Loading hostels...' : hostels.length ? 'Select a hostel to load its stock and enter daily consumption.' : 'No hostels available. Add a hostel before recording consumption.'} />}
            {loadError && <Alert type="error" showIcon title={loadError} />}
            {monthlyPosted && <Alert persistent type="info" showIcon title="This month was recorded through Monthly Entry."
              action={<Link to={reportLink}>View Consumption Report</Link>} />}
            {!monthlyPosted && dayPosted && <Alert persistent type="info" showIcon title="Consumption is already recorded for this date."
              action={<Link to={reportLink}>View Consumption Report</Link>} />}
            {monthStatus.error && <Alert type="error" showIcon title={monthStatus.error} />}
          </div>

          {loading && <div className="consumption-skeleton" role="status" aria-label="Loading stock"><span /><span /><span /></div>}

          {canEnterStock && <ConsumptionRegister rows={entries} items={registerItems} rowKey="id" disabled={submitting}
            onChange={updateRowField} onAdd={addRow} onRemove={removeRow}
            summary={<>
              {lowStockCount > 0 && <span className="consumption-warning"><TriangleAlert size={13} aria-hidden="true" /> {lowStockCount} of {items.length} items low on stock · </span>}
              {entryCount} {entryCount === 1 ? 'item' : 'items'} entered
            </>}
            action={<Button permissionAction="create" type="primary"
              disabled={!canPost || submitting || !entryCount || hasIncompleteEntry || stockImpact.some(item => item.quantity > item.before)}
              onClick={() => setConfirmModalVisible(true)}>Review daily total</Button>} />}
        </div>

        {canEnterStock && <>
        {/* ─── Confirmation Modal ─── */}
        <Modal permissionAction="create"
          title="Confirm daily consumption"
          open={confirmModalVisible}
          onCancel={() => setConfirmModalVisible(false)}
          onOk={handleFinalSubmit}
          confirmLoading={submitting}
          okText="Confirm & Deduct Stock Now"
          okButtonProps={{ disabled: !canPost }}
          cancelText="Review Entries"
          closable={!submitting}
          mask={{ closable: !submitting }}
          keyboard={!submitting}
          cancelButtonProps={{ disabled: submitting }}
          width={640}
        >
          <Paragraph>
            {consumptionDate.format('DD MMMM YYYY')}
            {inventory && <> · <strong>{inventory.name}</strong></>}
          </Paragraph>
          {needsHostel && <Paragraph>Hostel: <strong>{selectedHostelName}</strong></Paragraph>}
          <ul className="consumption-review" style={{ borderColor: colorBorder }}>
            {stockImpact.map(item => <li key={item.id}>
              <span>{item.name}</span>
              <strong>{item.quantity} {item.unit}</strong>
              <Text type="secondary">{item.before} → {Number((item.before - item.quantity).toFixed(4))} {item.unit}</Text>
            </li>)}
          </ul>
        </Modal>
        </>}

        {/* ─── Success & Result Summary Modal ─── */}
        <Modal
          title="Consumption recorded"
          open={!!resultModalData}
          onOk={() => setResultModalData(null)}
          cancelButtonProps={{ style: { display: 'none' } }}
          okText="Done"
          width={560}
        >
          {resultModalData && (
            <div>
              <Paragraph>
                {resultModalData.itemCount} {resultModalData.itemCount === 1 ? 'item' : 'items'} deducted for {resultModalData.date}.
                Total cost <strong>₹{Number(resultModalData.totalCost || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>.
              </Paragraph>

              {resultModalData.lowStockItems && resultModalData.lowStockItems.length > 0 && (
                <Alert type="warning" showIcon title="Low Stock Warning for Reordering"
                  description={resultModalData.lowStockItems.map((item, idx) => (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, padding: '4px 0' }}>
                      <span>• {item.name}</span>
                      <strong>Remaining: {item.current_stock} {item.unit}</strong>
                    </div>
                  ))} />
              )}
            </div>
          )}
        </Modal>

    </section>
  );
};

export default SinglePageDailyConsumption;
