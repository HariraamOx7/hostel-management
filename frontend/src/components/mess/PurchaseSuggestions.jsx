import MonthSelector from '../common/MonthSelector';
import { PermissionButton as Button } from '../common/PermissionControls';
import { exportWorkbook } from '../../utils/reportExport';
import React, { useEffect, useState } from 'react';
import { Tag } from 'antd';
import { message } from '../common/workspaceFeedback';
import { PackageSearch } from 'lucide-react';
import dayjs from 'dayjs';
import * as XLSX from 'xlsx';
import { messAPI } from '../../services/api';
import WorkspaceToolbar from '../common/WorkspaceToolbar';
import { MessEmpty } from './MessPageDesign';
import RegisterTable from '../common/table/RegisterTable';

const formatQuantity = (value, unit) => `${Number(value).toFixed(2)}${unit ? ` ${unit}` : ''}`;

const PurchaseSuggestions = ({ onReceiveItem, receiveDisabled, onRequest }) => {
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pickerValue, setPickerValue] = useState(dayjs());
  const [data, setData] = useState([]);

  const fetchData = async () => {
    setLoading(true);
    setSelected([]);
    try {
      const params = {
        month: pickerValue.month() + 1,
        year: pickerValue.year(),
      };
      const response = await messAPI.getPurchaseOrders(params);
      setData(response.data.data || []);
    } catch (error) {
      message.error(error.message || 'Failed to fetch suggestions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [pickerValue]);

  const handleExport = async () => {
    if (!data.length) {
      message.warning('Nothing to export.');
      return;
    }

    const rows = data.map((row) => ({
      'Item Name': row.item_name,
      'Current Stock': row.current_stock,
      'Required Quantity': row.quantity_needed,
      'Status': row.current_stock <= 0 ? 'Out of Stock' : 'Low Stock'
    }));

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Purchase Suggestions');

    const label = pickerValue.format('MMMM_YYYY');
    const exported = await exportWorkbook(workbook, `Purchase_Order_Suggestions_${label}.xlsx`);
    if (!exported) return;
    message.success(`Exported ${label} suggestions successfully`);
  };

  const columns = [
    { title: 'Material', dataIndex: 'item_name', render: name => <strong>{name}</strong> },
    { title: 'Current stock', dataIndex: 'current_stock', render: (value, row) => formatQuantity(value, row.unit) },
    { title: 'Suggested quantity', dataIndex: 'quantity_needed', render: (value, row) => formatQuantity(value, row.unit) },
    {
      title: 'Status',
      dataIndex: 'current_stock',
      render: value => <Tag variant="filled" className="mess-stock-status is-low">{Number(value) <= 0 ? 'Out of stock' : 'Low stock'}</Tag>,
    },
    ...(onReceiveItem ? [{
      title: 'Actions',
      key: 'actions',
      align: 'right',
      render: (_, row) => <Button disabled={receiveDisabled} onClick={() => onReceiveItem(row)}>Receive item</Button>,
    }] : []),
  ];

  return (
    <section className="mess-panel mess-order-panel">
      <div className="mess-panel-heading"><h2>Purchase Suggestions</h2></div>
      <p className="mess-order-description">Review monthly stock replenishment suggestions.</p>
      <WorkspaceToolbar className="mess-order-toolbar">
        <MonthSelector aria-label="Suggestion month"
          value={pickerValue} onChange={value => setPickerValue(value || dayjs())} />
        <div className="workspace-toolbar-actions">
          <Button onClick={fetchData} loading={loading}>Refresh</Button>
          {onRequest && <Button type="primary" permissionScreen="procurement-requests" permissionAction="create" disabled={loading || !data.length}
            onClick={() => onRequest(selected.length ? data.filter(row => selected.includes(row.item_id)) : data)}>
            {selected.length ? `Request ${selected.length} from suppliers` : 'Request all from suppliers'}
          </Button>}
          <Button permissionScreen="purchase-orders" permissionAction="export" onClick={handleExport}>Export Order</Button>
        </div>
      </WorkspaceToolbar>
      <div className="mess-order-table">
        <RegisterTable rowKey="item_id" rowSelection={onRequest ? { selectedRowKeys: selected, onChange: setSelected } : undefined} columns={columns} dataSource={data} loading={loading} pagination={false} scroll={{ x: 600 }}
          locale={{ emptyText: <MessEmpty icon={PackageSearch} title="No purchase suggestions" description="There are no stock replenishment suggestions for this month." /> }} />
      </div>
    </section>
  );
};

export default PurchaseSuggestions;
