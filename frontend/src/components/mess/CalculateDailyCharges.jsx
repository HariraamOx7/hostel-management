import { PermissionButton as Button, PermissionPopconfirm as Popconfirm } from '../common/PermissionControls';
import { DatePicker } from '../common/MomentPickers';
import React, { useState } from 'react';
import { Card, Col, Descriptions, Divider, Row, Spin, Statistic, Typography } from 'antd';
import { message } from '../common/workspaceFeedback';
import Alert from '../common/WorkspaceAlert';
import InfoNotice from '../common/InfoNotice';
import moment from 'moment';
import { CalculatorOutlined } from '@ant-design/icons';
import { messAPI } from '../../services/api';

const { Title, Paragraph, Text } = Typography;
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 4 });
const inr2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

const CalculateDailyCharges = () => {
  const [selectedDate, setSelectedDate] = useState(moment());
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  const handleCalculate = async () => {
    if (loading) return;
    if (!selectedDate) {
      message.error('Please select a date.');
      return;
    }

    setLoading(true);
    setResult(null);
    const date = selectedDate.format('YYYY-MM-DD');

    try {
      const response = await messAPI.calculateDailyCharges({ date });
      setResult({
        type: 'success',
        message: response.data.message,
        data: response.data.data
      });
      message.success(response.data.message);
    } catch (error) {
      const errorMessage = error.response?.data?.message || error.message || 'Unable to calculate daily charges.';
      setResult({ type: 'error', message: errorMessage });
      message.error(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const dateLabel = selectedDate ? selectedDate.format('DD MMM YYYY') : 'the selected date';
  const expenses = result?.data?.detailedExpenses || [];

  return (
    <Card>
      <Title level={2}>Calculate &amp; Apply Daily Mess Charges</Title>
      <InfoNotice tone="warning" size="compact" className="mb-4" title="Deprecated workflow">
        Daily meal costs are now recorded when menus are marked served, and monthly charges are calculated via the server billing preview in Mess Bill Register.
      </InfoNotice>
      <Paragraph type="secondary">
        Select a date to calculate the daily meal cost and apply it to active students without an exemption. Unrounded values are preserved.
      </Paragraph>

      <div className="flex flex-wrap items-end gap-4 mb-6">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="daily-charge-date" className="text-sm font-medium text-slate-700">Billing date</label>
          <DatePicker
            id="daily-charge-date"
            aria-label="Billing date"
            value={selectedDate}
            onChange={date => { setSelectedDate(date); setResult(null); }}
            disabled={loading}
            disabledDate={(current) => current && current > moment().endOf('day')}
          />
        </div>
        <Popconfirm
          permissionAction="generate"
          title={`Apply daily charges for ${dateLabel}?`}
          description="Calculates menu and daily expenses and charges all active non-exempt students for this date."
          okText="Calculate & Apply"
          cancelText="Cancel"
          disabled={!selectedDate || loading}
          onConfirm={handleCalculate}
        >
          <Button
            permissionAction="generate"
            type="primary"
            icon={<CalculatorOutlined />}
            loading={loading}
            disabled={!selectedDate || loading}
          >
            Calculate &amp; Apply for {dateLabel}
          </Button>
        </Popconfirm>
      </div>

      {loading && <div className="py-6 text-center"><Spin /></div>}

      {result && (
        <Alert
          persistent={result.type === 'error'}
          title={result.type === 'success' ? 'Calculation Complete' : 'Calculation Failed'}
          description={result.message}
          type={result.type}
          showIcon
          className="mt-6"
        />
      )}

      {result && result.type === 'success' && result.data && (
        <Card className="mt-6">
          <Row gutter={[16, 16]}>
            <Col xs={24} sm={12} lg={6}>
              <Statistic
                title="Total Daily Mess Cost (Gross)"
                value={Number(result.data.totalChargeableAmount || 0)}
                precision={4}
                prefix="₹"
              />
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Statistic
                title="Daily Cost per Student"
                value={Number(result.data.dailyCost || 0)}
                precision={4}
                prefix="₹"
              />
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Statistic title="Students Charged" value={result.data.studentsCharged ?? 0} />
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Statistic title="Exempt students" value={result.data.studentsExempt ?? 0} />
            </Col>
          </Row>

          <Divider titlePlacement="left">Calculation Breakdown</Divider>

          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="1. Total Menu Cost (Gross)">
              {inr.format(Number(result.data.totalDailyMenuCost || 0))}
            </Descriptions.Item>

            {expenses.length > 0 ? (
              expenses.map((expense, index) => (
                <Descriptions.Item key={`expense-${index}`} label={`2.${index + 1} Daily Expense (${expense.expenseTypeName}) (Gross)`}>
                  {inr2.format(Number(expense.amount || 0))}
                </Descriptions.Item>
              ))
            ) : (
              <Descriptions.Item label="2. Other Relevant Daily Expenses (Gross)">
                {inr2.format(0)}
              </Descriptions.Item>
            )}

            <Descriptions.Item label={<Text strong>3. Total Chargeable Amount (Gross Sum of Menu + Expenses)</Text>}>
              <Text strong>{inr.format(Number(result.data.totalChargeableAmount || 0))}</Text>
            </Descriptions.Item>

            <Descriptions.Item label="4. Number of Students to Charge">
              {result.data.studentsCharged ?? 0} (Excluding {result.data.studentsExempt ?? 0} exempt students)
            </Descriptions.Item>

            <Descriptions.Item label={<Text strong>5. Final Daily Cost per Student</Text>}>
              <Text strong>{inr.format(Number(result.data.dailyCost || 0))}</Text>
            </Descriptions.Item>
          </Descriptions>
        </Card>
      )}
    </Card>
  );
};

export default CalculateDailyCharges;
