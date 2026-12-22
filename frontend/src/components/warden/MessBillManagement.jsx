import MomentMonthSelector from '../common/MomentMonthSelector';
import { PermissionNativeButton, PermissionPopconfirm as Popconfirm, PermissionButton as Button } from '../common/PermissionControls';
import React, { useState, useEffect, useRef } from 'react';
import { Button as RetryButton, Card, Table, Row, Col, Tag, Typography, Tooltip, Spin, Collapse, Badge, Empty } from 'antd';
import { message } from '../common/workspaceFeedback';
import Alert from '../common/WorkspaceAlert';
import InfoNotice from '../common/InfoNotice';
import WorkspacePageHeader from '../common/WorkspacePageHeader';
import WorkspaceTableSummary from '../common/WorkspaceTableSummary';
import { useWardenHostelName } from './WardenWorkspace';
import {
  CheckCircle, XCircle, AlertTriangle,
  RefreshCw, Coffee, Calculator, Clock, ChevronDown
} from 'lucide-react';
import { wardenAPI, messAPI } from '../../services/api';
import { useStaffWorkspace } from '../../context/StaffWorkspaceContext';
import moment from 'moment';
import StudentNameLink from './StudentNameLink';
const { Title, Text } = Typography;
const { Panel } = Collapse;
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MessBillManagement = () => {
  const hostelName = useWardenHostelName();
  const staff = useStaffWorkspace();
  const [selectedMonth, setSelectedMonth] = useState(moment());
  return <MonthlyRegister key={`${staff?.hostel?.id ?? hostelName}-${selectedMonth.format('YYYY-MM')}`}
    staff={staff} hostelName={hostelName} selectedMonth={selectedMonth} setSelectedMonth={setSelectedMonth} />;
};

function MonthlyRegister({ staff, hostelName, selectedMonth, setSelectedMonth }) {
  const [loading, setLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [billsLoading, setBillsLoading] = useState(false);
  const [messBills, setMessBills] = useState([]);
  const [dailyCosts, setDailyCosts] = useState([]);
  const [calculatingCosts, setCalculatingCosts] = useState(false);
  const [summary, setSummary] = useState({
    totalBills: 0,
    totalAmount: 0,
    pendingBills: 0,
    pendingAmount: 0,
    paidBills: 0,
    paidAmount: 0,
    averageDailyCost: 0,
    daysWithMeals: 0,
    totalMonthCost: 0
  });
  const [costError, setCostError] = useState(false);
  const [billError, setBillError] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const generating = useRef(false);
  const latestBills = useRef(0);
  const latestPreview = useRef(0);
  const period = [selectedMonth.month() + 1, selectedMonth.year()];
  useEffect(() => {
    fetchMessBills(...period);
    fetchDailyCosts(...period);
    fetchBillingPreview(...period);
  }, [selectedMonth]);
  const fetchBillingPreview = async (month, year) => {
    const request = ++latestPreview.current;
    setPreviewLoading(true);
    setPreviewError('');
    try {
      const response = await wardenAPI.previewMessBills?.({ month, year });
      if (request !== latestPreview.current) return;
      setPreview(response?.data?.data || null);
    } catch (error) {
      if (request !== latestPreview.current) return;
      setPreview(null);
      setPreviewError(error.response?.data?.message || 'Could not calculate server billing preview.');
    } finally {
      if (request === latestPreview.current) setPreviewLoading(false);
    }
  };
  const fetchMessBills = async (month, year) => {
    const request = ++latestBills.current;
    setBillsLoading(true);
    try {
      const response = await wardenAPI.getMessBills({ month, year });
      if (request !== latestBills.current) return;
      setBillError(false);
      setUncertain(false);
      setMessBills(response.data.data.bills || []);
      setSummary(prevSummary => ({
        ...prevSummary,
        totalBills: response.data.data.totalBills || 0,
        totalAmount: response.data.data.totalAmount || 0,
        pendingBills: response.data.data.pendingBills || 0,
        pendingAmount: response.data.data.pendingAmount || 0,
        paidBills: response.data.data.paidBills || 0,
        paidAmount: response.data.data.paidAmount || 0
      }));
    } catch {
      if (request === latestBills.current) setBillError(true);
    } finally {
      if (request === latestBills.current) setBillsLoading(false);
    }
  };
  const fetchDailyCosts = async (month, year) => {
    setCalculatingCosts(true);
    try {
      // Create start and end dates for the month
      const startDate = moment({ year, month: month - 1, day: 1 }).format('YYYY-MM-DD');
      const endDate = moment({ year, month: month - 1, day: 1 }).endOf('month').format('YYYY-MM-DD');
     
      const hostelId = staff?.hostel?.id;
      const response = await messAPI.getMenuSchedule({
        start_date: startDate, end_date: endDate, ...(hostelId ? { hostel_id: hostelId } : {})
      });
      const servedMenus = response.data.data.filter(schedule => schedule.status === 'served');
      setCostError(false);

      // Create daily cost mapping
      const dailyCostsMap = {};
     
      // Initialize with 0 cost for each day of the month
      const daysInMonth = moment({ year, month: month - 1 }).daysInMonth();
      for (let day = 1; day <= daysInMonth; day++) {
        const dateString = moment({ year, month: month - 1, day }).format('YYYY-MM-DD');
        dailyCostsMap[dateString] = {
          total: 0,
          meals: []
        };
      }
     
      // Sum up cost_per_serving for each day, accounting for multiple meals per day
      servedMenus.forEach(menu => {
        const dateString = moment(menu.scheduled_date).format('YYYY-MM-DD');
        const costPerServing = parseFloat(menu.cost_per_serving || 0);
       
       
        if (dailyCostsMap[dateString]) {
          dailyCostsMap[dateString].total += costPerServing;
          dailyCostsMap[dateString].meals.push({
            meal_time: menu.meal_time,
            cost: costPerServing,
            menu_name: menu.Menu?.name || 'Unknown menu'
          });
        }
      });
     
      // Convert to array for easier display
      const dailyCostsArray = Object.keys(dailyCostsMap).map(date => ({
        date,
        total_cost: dailyCostsMap[date].total,
        meals: dailyCostsMap[date].meals
      })).sort((a, b) => moment(a.date).diff(moment(b.date)));
     
      setDailyCosts(dailyCostsArray);
     
      // Calculate average daily cost (only for days with meals)
      const daysWithMeals = dailyCostsArray.filter(day => day.total_cost > 0).length;
      const totalMonthCost = dailyCostsArray.reduce((sum, item) => sum + item.total_cost, 0);
      const averageDailyCost = daysWithMeals > 0 ? totalMonthCost / daysWithMeals : 0;
     
     
      setSummary(prevSummary => ({
        ...prevSummary,
        averageDailyCost,
        daysWithMeals,
        totalMonthCost
      }));
     
    } catch {
      setCostError(true);
    } finally {
      setCalculatingCosts(false);
    }
  };
  const handleGenerate = async () => {
    if (generating.current || uncertain || costError || billError || billsLoading || calculatingCosts) return;
    generating.current = true;
    setLoading(true);
    try {
      const month = selectedMonth.month() + 1;
      const year = selectedMonth.year();
      const hostelId = staff?.hostel?.id;
      let amountPerDay = summary.averageDailyCost;
      if (hostelId) {
        const schedules = await messAPI.getMenuSchedule({hostel_id:hostelId,
          start_date:selectedMonth.clone().startOf('month').format('YYYY-MM-DD'),
          end_date:selectedMonth.clone().endOf('month').format('YYYY-MM-DD')});
        const served = schedules.data.data.filter(menu => menu.status === 'served');
        const servedDays = new Set(served.filter(menu => Number(menu.cost_per_serving) > 0).map(menu => menu.scheduled_date));
        amountPerDay = servedDays.size ? served.reduce((total,menu) => total + Number(menu.cost_per_serving || 0),0) / servedDays.size : 0;
      }
     
      if (!Number.isFinite(amountPerDay) || Math.abs(amountPerDay - summary.averageDailyCost) > 0.005) {
        message.warning('Meal costs changed. Review the updated rate.');
        await fetchDailyCosts(month, year);
        return;
      }
      if (amountPerDay <= 0) {
        message.warning('No served menus found for this month. Please ensure menus are served before generating bills.');
        return;
      }
     
      const response = await wardenAPI.generateMessBills({
        month,
        year,
        amount_per_day: amountPerDay,
        ...(hostelId ? {hostel_id:hostelId} : {})
      });
     
      if (response.data?.historicalImport) message.info('Historical bills already exist. No changes made.');
      else message.success('Mess bills generated');
      // Refresh the bills list and preview
      fetchMessBills(month, year);
      fetchBillingPreview(month, year);
     
    } catch {
      setUncertain(true);
    } finally {
      generating.current = false;
      setLoading(false);
    }
  };
  const handleStatusChange = async (id, status) => {
    if (updatingId != null) return;
    setUpdatingId(id);
    try {
      await wardenAPI.updateMessBillStatus(id, { status });
      message.success(`Bill status updated to ${status}`);
      const month = selectedMonth.month() + 1;
      const year = selectedMonth.year();
      await fetchMessBills(month, year);
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to update bill status');
    } finally {
      setUpdatingId(null);
    }
  };
  const columns = [
    {
      title: 'Student Name',
      dataIndex: 'MessBillStudent',
      key: 'student',
      render: (student, record) => <StudentNameLink studentId={record.student_id}>{student?.userName || 'Unknown'}</StudentNameLink>
    },
    {
      title: 'Bill Amount',
      dataIndex: 'amount',
      key: 'amount',
      align: 'right',
      render: (amount) => Number.isFinite(Number(amount)) ? inr.format(Number(amount)) : '—'
    },
    {
      title: 'Last Date',
      dataIndex: 'due_date',
      key: 'due_date',
      render: (date) => date && moment(date).isValid() ? moment(date).format('DD MMM YYYY') : '—'
    },
    {
      title: 'Payment Status',
      dataIndex: 'status',
      key: 'status',
      render: (status) => {
        const value = String(status || 'unknown').toLowerCase();
        const config = value === 'paid'
          ? { color: 'success', icon: <CheckCircle size={13} aria-hidden="true" />, label: 'Paid' }
          : value === 'overdue'
            ? { color: 'error', icon: <XCircle size={13} aria-hidden="true" />, label: 'Overdue' }
            : value === 'pending'
              ? { color: 'warning', icon: <AlertTriangle size={13} aria-hidden="true" />, label: 'Pending' }
              : { color: 'default', icon: null, label: value.charAt(0).toUpperCase() + value.slice(1) };
        return (
          <Tag color={config.color} className="inline-flex items-center gap-1 m-0">
            {config.icon}
            <span>{config.label}</span>
          </Tag>
        );
      }
    },
    {
      title: 'Update Payment',
      key: 'actions',
      render: (_, record) => {
        const studentLabel = record.MessBillStudent?.userName || `bill ${record.id}`;
        const rowBusy = updatingId !== null;
        return (
          <div className="flex gap-2">
            {record.status !== 'paid' && (
              <Tooltip title="Mark as Paid">
                <Popconfirm
                  permissionAction="edit"
                  title="Mark bill as paid?"
                  description={`Record payment for ${studentLabel}.`}
                  okText="Mark paid"
                  cancelText="Cancel"
                  disabled={rowBusy}
                  onConfirm={() => handleStatusChange(record.id, 'paid')}
                >
                  <PermissionNativeButton
                    type="button"
                    permissionAction="edit"
                    aria-label={`Mark ${studentLabel} as paid`}
                    disabled={rowBusy}
                    className="p-2 bg-green-600 text-white rounded-control hover:bg-green-700 disabled:opacity-50"
                  >
                    <CheckCircle size={16} aria-hidden="true" />
                  </PermissionNativeButton>
                </Popconfirm>
              </Tooltip>
            )}
            {record.status === 'pending' && (
              <Tooltip title="Mark as Overdue">
                <Popconfirm
                  permissionAction="edit"
                  title="Mark bill as overdue?"
                  description={`Flag ${studentLabel}'s bill as overdue.`}
                  okText="Mark overdue"
                  cancelText="Cancel"
                  disabled={rowBusy}
                  onConfirm={() => handleStatusChange(record.id, 'overdue')}
                >
                  <PermissionNativeButton
                    type="button"
                    permissionAction="edit"
                    aria-label={`Mark ${studentLabel} as overdue`}
                    disabled={rowBusy}
                    className="p-2 bg-red-600 text-white rounded-control hover:bg-red-700 disabled:opacity-50"
                  >
                    <XCircle size={16} aria-hidden="true" />
                  </PermissionNativeButton>
                </Popconfirm>
              </Tooltip>
            )}
            {record.status !== 'pending' && (
              <Tooltip title="Reset to Pending">
                <Popconfirm
                  permissionAction="edit"
                  title="Reset bill status?"
                  description={`Reset ${studentLabel}'s bill back to pending?`}
                  okText="Reset"
                  cancelText="Cancel"
                  disabled={rowBusy}
                  onConfirm={() => handleStatusChange(record.id, 'pending')}
                >
                  <PermissionNativeButton
                    type="button"
                    permissionAction="edit"
                    aria-label={`Reset ${studentLabel} to pending`}
                    disabled={rowBusy}
                    className="p-2 bg-slate-600 text-white rounded-control hover:bg-slate-700 disabled:opacity-50"
                  >
                    <RefreshCw size={16} aria-hidden="true" />
                  </PermissionNativeButton>
                </Popconfirm>
              </Tooltip>
            )}
          </div>
        );
      }
    }
  ];
  const dailyCostColumns = [
    {
      title: 'Date',
      dataIndex: 'date',
      key: 'date',
      render: (date) => moment(date).format('DD MMM YYYY')
    },
    {
      title: 'Daily Rate',
      dataIndex: 'total_cost',
      key: 'total_cost',
      render: (cost, record) => (
        <div>
          {cost > 0 ? (
            <div className="flex items-center justify-between">
              <span className="font-medium">₹{cost.toFixed(2)}</span>
              <Badge count={record.meals.length} showZero={false} size="small" className="ml-2" />
            </div>
          ) : (
            <span className="text-gray-500">No meals served</span>
          )}
        </div>
      )
    },
    {
      title: 'Meal Details',
      key: 'meals',
      render: (_, record) => (
        record.meals.length > 0 ? (
          <Collapse
            ghost
            expandIcon={({ isActive }) => (
              <ChevronDown size={16} className={`transition-transform ${isActive ? 'rotate-180' : ''}`} />
            )}
          >
            <Panel header={`View ${record.meals.length} meals`} key="1">
              <ul className="space-y-2">
                {record.meals.map((meal, index) => (
                  <li key={index} className="text-sm">
                    <div className="flex items-center">
                      <div className="flex items-center min-w-40">
                        <Clock size={12} className="mr-1" />
                        <span className="capitalize">{meal.meal_time}</span>
                      </div>
                      <div className="ml-4">
                        <span className="text-blue-600 font-medium">₹{meal.cost.toFixed(2)}</span>
                      </div>
                    </div>
                    <div className="text-gray-500 text-xs ml-4 mt-1">{meal.menu_name}</div>
                  </li>
                ))}
              </ul>
            </Panel>
          </Collapse>
        ) : (
          <span className="text-gray-500">-</span>
        )
      )
    }
  ];
  const handleMonthChange = (value) => {
    setSelectedMonth(value || moment());
  };
  return (
    <div className="module-page space-y-6">
      <WorkspacePageHeader level={1} title="Mess Bill Register" description={hostelName || 'Review hostel bills by month.'} icon={Calculator} />
     
      {(billError || uncertain) && (
        <Alert type="error" showIcon title={uncertain ? 'Generation unconfirmed. Check the register before retrying.' : 'Could not load the bill register.'}
          action={<RetryButton loading={billsLoading} onClick={() => fetchMessBills(...period)}>Check register</RetryButton>} />
      )}
      {costError && <Alert type="error" showIcon title="Could not load meal costs."
        action={<RetryButton loading={calculatingCosts} onClick={() => fetchDailyCosts(...period)}>Retry</RetryButton>} />}

      <Row gutter={16}>
        <Col xs={24} lg={8}>
          <Card title={<div className="flex items-center"><Calculator className="mr-2" size={18} /> Create Monthly Bills</div>} className="h-full">
            <div className="mb-4">
              <div className="text-gray-700 mb-2">Select Month</div>
              <MomentMonthSelector
                disabled={loading}
                value={selectedMonth}
                onChange={handleMonthChange}
                className="w-full"
 />
            </div>
           
            {!costError && !calculatingCosts && <div className="mb-4 p-4 bg-blue-50 rounded-control">
              <div className="flex justify-between items-center mb-1">
                <span className="text-sm text-blue-700">Average daily meal cost</span>
              </div>
              <div className="text-2xl font-semibold text-blue-900">₹{summary.averageDailyCost.toFixed(2)}</div>
              <div className="text-sm text-blue-700 mt-2">
                <div className="flex items-center">
                  <Coffee size={14} className="mr-1" />
                  Based on {summary.daysWithMeals} days with {dailyCosts.reduce((sum, day) => sum + day.meals.length, 0)} meals
                </div>
              </div>
              <div className="text-xs text-blue-700 mt-1">
                Total month cost: ₹{summary.totalMonthCost.toFixed(2)}
              </div>
            </div>}

            {previewLoading && <div className="mb-4 text-sm text-slate-600 flex items-center gap-2"><Spin size="small" /> Calculating server billing preview…</div>}
            {previewError && (
              <Alert
                type="error"
                showIcon
                className="mb-4"
                title="Billing preview unavailable"
                description={previewError}
                action={<RetryButton loading={previewLoading} onClick={() => fetchBillingPreview(...period)}>Retry</RetryButton>}
              />
            )}
            {preview && !previewLoading && !previewError && (
              <div className="mb-4 p-3 rounded-control border border-slate-200 bg-slate-50 text-sm space-y-1" role="region" aria-label="Server billing preview">
                <div className="font-semibold text-slate-800">Server billing preview</div>
                <div className="flex justify-between gap-2"><span className="text-slate-600">Scope</span><span className="text-right font-medium">{preview.scopeLabel}</span></div>
                <div className="flex justify-between gap-2"><span className="text-slate-600">Students</span><span className="tabular-nums">{preview.studentCount}</span></div>
                <div className="flex justify-between gap-2"><span className="text-slate-600">New bills / existing</span><span className="tabular-nums">{preview.newBillsCount} / {preview.existingBillsCount}</span></div>
                <div className="flex justify-between gap-2"><span className="text-slate-600">Server daily rate</span><span className="tabular-nums">{inr.format(Number(preview.dailyRate || 0))}</span></div>
                <div className="flex justify-between gap-2"><span className="text-slate-600">New total</span><span className="font-semibold tabular-nums">{inr.format(Number(preview.newBillsAmount || 0))}</span></div>
                <div className="flex justify-between gap-2"><span className="text-slate-600">Month grand total</span><span className="tabular-nums">{inr.format(Number(preview.grandTotal || 0))}</span></div>
              </div>
            )}
            {preview?.historicalImport && !previewLoading && (
              <InfoNotice tone="info" size="compact" className="mb-4" title="Historical period locked">
                Imported bills already exist for {selectedMonth.format('MMMM YYYY')}. Generating again makes no changes.
              </InfoNotice>
            )}
            {preview?.legacyConflict && !previewLoading && (
              <InfoNotice tone="warning" size="compact" className="mb-4" title="Legacy bills detected">
                Existing bills lack a snapshot. Use a controlled adjustment instead of regenerating.
              </InfoNotice>
            )}

            <Popconfirm permissionAction="generate"
              title={`Generate bills for ${preview?.scopeLabel || hostelName || staff?.hostel?.name || 'this hostel'} · ${selectedMonth.format('MMMM YYYY')}?`}
              description={preview
                ? `${preview.newBillsCount} new bills (${inr.format(Number(preview.newBillsAmount || 0))}) · ${preview.existingBillsCount} existing preserved · Server daily rate ${inr.format(Number(preview.dailyRate || 0))}/day.`
                : `Meal cost ₹${summary.averageDailyCost.toFixed(2)}/day · ${summary.totalBills} existing bills. Final charges depend on billing rules.`}
              onConfirm={handleGenerate} okText="Generate" cancelText="Cancel"
              disabled={loading || billsLoading || calculatingCosts || previewLoading || costError || billError || Boolean(previewError) || uncertain || preview?.historicalImport || preview?.legacyConflict || (preview && preview.newBillsCount === 0) || !(summary.averageDailyCost > 0)}>
              <Button permissionAction="generate" type="primary" block loading={loading}
                disabled={billsLoading || calculatingCosts || previewLoading || costError || billError || Boolean(previewError) || uncertain || preview?.historicalImport || preview?.legacyConflict || (preview && preview.newBillsCount === 0) || !(summary.averageDailyCost > 0)}>
                Generate Bills for {selectedMonth.format('MMMM YYYY')}
              </Button>
            </Popconfirm>
          </Card>
        </Col>
       
        <Col xs={24} lg={16}>
          <Card title="Daily Rate Details">
            {calculatingCosts ? <Spin /> : costError ? <Empty description="Meal costs unavailable" /> : dailyCosts.some(day => day.total_cost > 0) ? (
              <Table columns={dailyCostColumns} dataSource={dailyCosts} rowKey="date" size="small" scroll={{ x: 560, y: 350 }} pagination={false} />
            ) : <Empty description="No served menus found for this month" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
          </Card>
        </Col>
      </Row>
      <section className="workspace-data-panel" aria-label="Monthly mess bills">
        <h2 className="workspace-data-toolbar font-semibold">Mess bills for {selectedMonth.format('MMMM YYYY')}</h2>
        {!billError && !billsLoading && <WorkspaceTableSummary entries={[
          ['Total registered', summary.totalBills, `₹${summary.totalAmount.toFixed(2)}`],
          ['Unpaid bills', summary.pendingBills, `₹${summary.pendingAmount.toFixed(2)}`],
          ['Collected', summary.paidBills, `₹${summary.paidAmount.toFixed(2)}`],
        ]} />}
        <Table
          columns={columns}
          dataSource={billError ? [] : messBills}
          rowKey="id"
          loading={billsLoading}
          pagination={{ pageSize: 10 }}
          scroll={{ x: 840 }}
          locale={{ emptyText: billError ? "Register unavailable" : "No bills found for the selected month" }}
        />
      </section>
    </div>
  );
};
export default MessBillManagement;
