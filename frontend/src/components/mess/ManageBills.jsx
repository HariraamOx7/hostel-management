import MomentMonthSelector from '../common/MomentMonthSelector';
import { PermissionButton as Button } from '../common/PermissionControls';
import { requestReportFormat } from '../../services/reportFormat';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Card, Form, Modal, Select, Space, Table, Tabs, Tag } from 'antd';
import { message } from '../common/workspaceFeedback';
import Alert from '../common/WorkspaceAlert';
import { ExportOutlined, DollarOutlined, ReloadOutlined } from '@ant-design/icons';
import api from '../../services/api';
import moment from 'moment';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'paid', label: 'Paid' },
  { value: 'overdue', label: 'Overdue' },
];
const FILTER_OPTIONS = [{ value: 'all', label: 'All Status' }, ...STATUS_OPTIONS];

const csvCell = value => {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
};

const ManageBills = () => {
  const [form] = Form.useForm();
  const [messBills, setMessBills] = useState([]);
  const [feesAllocation, setFeesAllocation] = useState([]);
  const [billsLoading, setBillsLoading] = useState(false);
  const [allocationLoading, setAllocationLoading] = useState(false);
  const [billsError, setBillsError] = useState('');
  const [allocationError, setAllocationError] = useState('');
  const [updatingId, setUpdatingId] = useState(null);
  const [allocateModalVisible, setAllocateModalVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [month, setMonth] = useState(moment().month() + 1);
  const [year, setYear] = useState(moment().year());
  const [statusFilter, setStatusFilter] = useState('all');
  const billsSeq = useRef(0);
  const allocSeq = useRef(0);

  const getMonthName = useCallback((monthNum) => {
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    return monthNames[monthNum - 1] || 'Unknown';
  }, []);

  const fetchMessBills = useCallback(async () => {
    const seq = ++billsSeq.current;
    setBillsLoading(true);
    setBillsError('');
    try {
      let url = `/mess/bills?month=${month}&year=${year}`;
      if (statusFilter !== 'all') url += `&status=${statusFilter}`;
      const response = await api.get(url);
      if (seq !== billsSeq.current) return;
      setMessBills(Array.isArray(response.data?.data) ? response.data.data : []);
    } catch (error) {
      if (seq !== billsSeq.current) return;
      const errMsg = error.response?.data?.message || 'Failed to load mess bills';
      setBillsError(errMsg);
      setMessBills([]);
    } finally {
      if (seq === billsSeq.current) setBillsLoading(false);
    }
  }, [month, year, statusFilter]);

  const fetchFeesAllocation = useCallback(async () => {
    const seq = ++allocSeq.current;
    setAllocationLoading(true);
    setAllocationError('');
    try {
      const response = await api.get(`/mess/fees/allocation?month=${month}&year=${year}`);
      if (seq !== allocSeq.current) return;
      setFeesAllocation(Array.isArray(response.data?.data) ? response.data.data : []);
    } catch (error) {
      if (seq !== allocSeq.current) return;
      const errMsg = error.response?.data?.message || 'Failed to load fees allocation';
      setAllocationError(errMsg);
      setFeesAllocation([]);
    } finally {
      if (seq === allocSeq.current) setAllocationLoading(false);
    }
  }, [month, year]);

  useEffect(() => { fetchMessBills(); }, [fetchMessBills]);
  useEffect(() => { fetchFeesAllocation(); }, [fetchFeesAllocation]);

  const handleDateChange = (date) => {
    if (date) {
      setMonth(date.month() + 1);
      setYear(date.year());
    }
  };

  const handleGenerateBills = () => {
    Modal.confirm({
      title: 'Generate Mess Bills',
      content: `Are you sure you want to generate mess bills for ${getMonthName(month)} ${year}?`,
      okText: 'Generate Bills',
      cancelText: 'Cancel',
      onOk: async () => {
        setSubmitting(true);
        try {
          await api.post('/mess/bills/generate', { month, year });
          message.success('Mess bills generated successfully');
          await fetchMessBills();
        } catch (error) {
          message.error(error.response?.data?.message || 'Failed to generate mess bills');
        } finally {
          setSubmitting(false);
        }
      }
    });
  };

  const handleAllocateFees = () => {
    form.resetFields();
    setAllocateModalVisible(true);
  };

  const handleAllocateSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await api.post('/mess/fees/allocate', { month, year });
      message.success('Mess fees allocated successfully');
      setAllocateModalVisible(false);
      await fetchFeesAllocation();
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to allocate mess fees');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateBillStatus = async (id, status) => {
    if (updatingId != null) return;
    setUpdatingId(id);
    try {
      await api.put(`/mess/bills/${id}`, { status });
      message.success('Bill status updated successfully');
      await fetchMessBills();
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to update bill status');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleExportBills = async () => {
    if (!await requestReportFormat({ title: 'Choose report format', formats: ['csv'] })) return;
    const header = ['Student', 'Month', 'Year', 'Amount', 'Status', 'Due Date'].map(csvCell).join(',');
    const rows = messBills.map(bill => [
      bill.MessBillStudent?.userName || 'Unknown',
      getMonthName(bill.month),
      bill.year ?? '',
      Number.isFinite(Number(bill.amount)) ? Number(bill.amount).toFixed(2) : '',
      bill.status || 'unknown',
      bill.due_date && moment(bill.due_date).isValid() ? moment(bill.due_date).format('YYYY-MM-DD') : '',
    ].map(csvCell).join(','));
    const blob = new Blob(['\uFEFF', header, '\n', rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mess-bills-${year}-${String(month).padStart(2, '0')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const billColumns = [
    {
      title: 'Student',
      dataIndex: ['MessBillStudent', 'userName'],
      key: 'student',
      sorter: (a, b) => String(a.MessBillStudent?.userName || '').localeCompare(String(b.MessBillStudent?.userName || '')),
      render: name => name || 'Unknown',
    },
    {
      title: 'Month',
      dataIndex: 'month',
      key: 'month',
      render: m => getMonthName(m),
    },
    { title: 'Year', dataIndex: 'year', key: 'year' },
    {
      title: 'Amount',
      dataIndex: 'amount',
      key: 'amount',
      align: 'right',
      render: amount => Number.isFinite(Number(amount)) ? inr.format(Number(amount)) : '—',
      sorter: (a, b) => Number(a.amount || 0) - Number(b.amount || 0),
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: status => {
        const value = String(status || 'unknown').toLowerCase();
        const color = value === 'paid' ? 'green' : value === 'pending' ? 'orange' : value === 'overdue' ? 'red' : 'default';
        return <Tag color={color}>{value.charAt(0).toUpperCase() + value.slice(1)}</Tag>;
      },
    },
    {
      title: 'Due Date',
      dataIndex: 'due_date',
      key: 'due_date',
      render: date => date && moment(date).isValid() ? moment(date).format('DD MMM YYYY') : '—',
      sorter: (a, b) => (moment(a.due_date).isValid() ? moment(a.due_date).unix() : 0) - (moment(b.due_date).isValid() ? moment(b.due_date).unix() : 0),
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, record) => (
        <Select
          aria-label={`Payment status for ${record.MessBillStudent?.userName || `bill ${record.id}`}`}
          value={record.status || undefined}
          loading={updatingId === record.id}
          disabled={updatingId !== null}
          style={{ width: 130 }}
          options={STATUS_OPTIONS}
          onChange={(value) => handleUpdateBillStatus(record.id, value)}
        />
      )
    }
  ];

  const allocationColumns = [
    { title: 'Student', dataIndex: ['Student', 'userName'], key: 'student', render: name => name || 'Unknown' },
    { title: 'Month', dataIndex: 'month', key: 'month', render: m => getMonthName(m) },
    { title: 'Year', dataIndex: 'year', key: 'year' },
    {
      title: 'Allocated Amount',
      dataIndex: 'amount',
      key: 'amount',
      align: 'right',
      render: amount => Number.isFinite(Number(amount)) ? inr.format(Number(amount)) : '—',
    }
  ];

  const tabItems = [
    {
      key: '1',
      label: 'Mess Bills',
      children: (
        <>
          <Space wrap className="mb-4" size="middle">
            <MomentMonthSelector
              aria-label="Billing month"
              value={moment(`${year}-${month}`, 'YYYY-M')}
              onChange={handleDateChange}
            />
            <Select
              aria-label="Filter bills by status"
              placeholder="Filter by status"
              style={{ width: 150 }}
              onChange={setStatusFilter}
              value={statusFilter}
              options={FILTER_OPTIONS}
            />
            <Button
              permissionAction="generate"
              type="primary"
              onClick={handleGenerateBills}
              loading={submitting}
              icon={<DollarOutlined />}
            >
              Generate Bills
            </Button>
            <Button
              permissionAction="export"
              icon={<ExportOutlined />}
              onClick={handleExportBills}
              disabled={messBills.length === 0 || billsLoading}
            >
              Export Bills
            </Button>
            <Button icon={<ReloadOutlined />} onClick={fetchMessBills} disabled={billsLoading}>
              Refresh
            </Button>
          </Space>

          {billsError && (
            <Alert
              type="error"
              showIcon
              className="mb-4"
              title={billsError}
              action={<Button onClick={fetchMessBills} disabled={billsLoading}>Retry</Button>}
            />
          )}

          <Table
            columns={billColumns}
            dataSource={billsError ? [] : messBills}
            rowKey="id"
            loading={billsLoading}
            pagination={{ pageSize: 10 }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: billsError ? 'Mess bills unavailable.' : 'No mess bills found for this period.' }}
          />
        </>
      ),
    },
    {
      key: '2',
      label: 'Fees Allocation',
      children: (
        <>
          <Space wrap className="mb-4" size="middle">
            <MomentMonthSelector
              aria-label="Allocation month"
              value={moment(`${year}-${month}`, 'YYYY-M')}
              onChange={handleDateChange}
            />
            <Button
              permissionAction="generate"
              type="primary"
              onClick={handleAllocateFees}
              loading={submitting}
              icon={<DollarOutlined />}
            >
              Allocate Fees
            </Button>
            <Button icon={<ReloadOutlined />} onClick={fetchFeesAllocation} disabled={allocationLoading}>
              Refresh
            </Button>
          </Space>

          {allocationError && (
            <Alert
              type="error"
              showIcon
              className="mb-4"
              title={allocationError}
              action={<Button onClick={fetchFeesAllocation} disabled={allocationLoading}>Retry</Button>}
            />
          )}

          <Table
            columns={allocationColumns}
            dataSource={allocationError ? [] : feesAllocation}
            rowKey="id"
            loading={allocationLoading}
            pagination={{ pageSize: 10 }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: allocationError ? 'Fees allocation unavailable.' : 'No fee allocations for this period.' }}
          />
        </>
      ),
    },
  ];

  return (
    <Card>
      <Tabs defaultActiveKey="1" items={tabItems} />

      <Modal
        title="Allocate Mess Fees"
        open={allocateModalVisible}
        closable={!submitting}
        mask={{ closable: !submitting }}
        keyboard={!submitting}
        onCancel={() => { if (!submitting) setAllocateModalVisible(false); }}
        footer={null}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleAllocateSubmit}
          initialValues={{ month, year }}
        >
          <p>
            You are about to allocate mess fees for <strong>{getMonthName(month)} {year}</strong>.
          </p>
          <p>
            This calculates each student’s share of total mess expenses for the month, taking into account attendance and approved reductions.
          </p>
          <Form.Item className="mb-0 mt-4">
            <Space>
              <Button permissionAction="generate" type="primary" htmlType="submit" loading={submitting}>
                Proceed with Allocation
              </Button>
              <Button disabled={submitting} onClick={() => setAllocateModalVisible(false)}>
                Cancel
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
};

export default ManageBills;
