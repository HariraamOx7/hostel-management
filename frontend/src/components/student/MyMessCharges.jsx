import React, { useEffect, useState } from 'react';
import { Button, Skeleton } from 'antd';
import { CalendarDays, IndianRupee, RefreshCw, Utensils } from 'lucide-react';
import moment from 'moment';
import MomentMonthSelector from '../common/MomentMonthSelector';
import WorkspaceAlert from '../common/WorkspaceAlert';
import Metric from '../ui/Metric';
import Panel from '../ui/Panel';
import { studentAPI } from '../../services/api';
import '../oversight/OversightWorkspace.css';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
// Attendance is shown for reference only; the bill changes only through approved reductions.
const attendanceKinds = [
  { key: 'P', label: 'Present', tone: 'success' },
  { key: 'A', label: 'Absent', tone: 'danger' },
  { key: 'OD', label: 'Institutional OD', tone: 'info' },
  { key: null, label: 'Not marked', tone: 'neutral' },
];
const feeName = type => {
  const words = String(type || 'Other fee').replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const paymentUrl = 'https://www.iobnet.co.in/iobpay/commonpage.do?type=MESS%20FEES';

export default function MyMessCharges({ isTabbed = false }) {
  const Heading = isTabbed ? 'h2' : 'h1';
  const [month, setMonth] = useState(() => moment().format('YYYY-MM'));
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState(null);
  const selectedDate = moment(month, 'YYYY-MM');
  const monthLabel = selectedDate.format('MMMM YYYY');
  const currentResult = result?.month === month && result.refresh === refresh ? result : null;
  const loading = !currentResult;
  const summary = currentResult?.data?.monthlySummary;
  const dailyCharges = currentResult?.data?.dailyCharges ?? [];
  const dailyRate = Number(summary?.monthlyCalculatedDailyRate ?? 0);
  const billableDays = Number(summary?.studentTotalManDaysForMonth ?? 0);
  const specialFood = Number(summary?.totalMonthlySpecialFoodCost ?? 0);
  const flatFees = summary?.flatFees ?? [];
  const totalFlatFees = flatFees.reduce((sum, fee) => sum + Number(fee.amount ?? 0), 0);
  const payable = summary?.historicalFinalAmount ?? (dailyRate * billableDays + specialFood + totalFlatFees);
  // Future days of the current month are not counted as unmarked.
  const markedDays = dailyCharges.filter(day => day.date <= moment().format('YYYY-MM-DD'));
  const foodDays = dailyCharges.filter(day => Number(day.specialFoodCost) > 0);
  const reload = () => setRefresh(value => value + 1);

  useEffect(() => {
    let active = true;
    const [year, monthNumber] = month.split('-').map(Number);
    async function load() {
      try {
        const response = await studentAPI.getMyDailyMessCharges({ month: monthNumber, year });
        if (active) setResult({ month, refresh, data: response.data.data });
      } catch (error) {
        if (active) setResult({ month, refresh, error: error.response?.data?.message || 'Could not load your mess charges.' });
      }
    }
    load();
    return () => { active = false; };
  }, [month, refresh]);

  return (
    <section className="oversight-workspace" aria-labelledby="student-mess-title">
      <header className="oversight-bar">
        <div className="oversight-bar-row">
          <div className="oversight-bar-title">
            <div>
              <div className="oversight-title-line"><Heading id="student-mess-title">Mess details</Heading></div>
            </div>
          </div>
          <div className="oversight-bar-controls">
            <MomentMonthSelector aria-label="Billing month" value={selectedDate} onChange={date => setMonth(date.format('YYYY-MM'))} />
            <Button onClick={() => setMonth(moment().format('YYYY-MM'))}>Today</Button>
            <Button aria-label="Refresh mess details" loading={loading} icon={<RefreshCw size={16} aria-hidden="true" />} onClick={reload} />
            <Button type="primary" href={paymentUrl} target="_blank" rel="noopener noreferrer">Pay Mess Fees (IOB)</Button>
          </div>
        </div>
      </header>

      {currentResult?.error ? <WorkspaceAlert type="error" showIcon title={currentResult.error}
        action={<Button onClick={reload}>Retry</Button>} /> : <>
        <section className="oversight-metrics" aria-label="Mess summary">
          <Metric title="Food daily rate" value={rupees.format(dailyRate)} context="Per billable day"
            icon={Utensils} loading={loading} />
          <Metric title="Billable food days" value={billableDays} context={monthLabel}
            icon={CalendarDays} loading={loading} />
          <Metric title="Total payable amount" value={rupees.format(payable)} context={monthLabel}
            icon={IndianRupee} loading={loading} />
        </section>

        <div className="mess-statement-grid">
          <Panel title="How your bill is worked out" className="mess-statement">
            {loading ? <Skeleton active title={false} paragraph={{ rows: 4 }} /> : <>
              <dl className="mess-lines">
                <div>
                  <dt>Food
                    <small>{billableDays} billable {billableDays === 1 ? 'day' : 'days'} at {rupees.format(dailyRate)} a day</small>
                    {summary?.baseDays != null && <small>{summary.baseDays} days in the month, less {summary.approvedReductionDays ?? 0} approved reduction {Number(summary.approvedReductionDays) === 1 ? 'day' : 'days'}</small>}
                  </dt>
                  <dd>{rupees.format(dailyRate * billableDays)}</dd>
                </div>
                <div><dt>Additional food</dt><dd>{rupees.format(specialFood)}</dd></div>
                {flatFees.map((fee, index) => <div key={index}><dt>{feeName(fee.fee_type)}</dt><dd>{rupees.format(fee.amount)}</dd></div>)}
                <div className="mess-lines-total"><dt>Total payable</dt><dd>{rupees.format(payable)}</dd></div>
              </dl>
              <p className="oversight-context">Only approved reductions lower the food charge. Attendance is shown for your reference.</p>
            </>}
          </Panel>

          <div className="mess-side">
            <Panel title="Attendance this month">
              {loading ? <Skeleton active title={false} paragraph={{ rows: 2 }} /> : (
                <ul className="mess-attendance" aria-label={`Attendance for ${monthLabel}`}>
                  {attendanceKinds.map(kind => (
                    <li key={kind.label} data-tone={kind.tone}>
                      <strong>{markedDays.filter(day => (kind.key ? day.attendance_status === kind.key : !['P', 'A', 'OD'].includes(day.attendance_status))).length}</strong>
                      <span>{kind.label}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Additional food this month" count={loading ? null : foodDays.length}>
              {loading ? <Skeleton active title={false} paragraph={{ rows: 2 }} /> : foodDays.length ? (
                <ul className="mess-food-days">
                  {foodDays.map(day => (
                    <li key={day.date}>
                      <time dateTime={day.date}>{moment(day.date).format('ddd, D MMM')}</time>
                      <span>{rupees.format(day.specialFoodCost)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="oversight-context">No additional food in {monthLabel}.</p>}
            </Panel>
          </div>
        </div>
      </>}
    </section>
  );
}
