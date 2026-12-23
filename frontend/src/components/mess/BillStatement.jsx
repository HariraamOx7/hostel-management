import React from 'react';
import Alert from '../common/WorkspaceAlert';
import './BillStatement.css';

const Lines = ({ title, rows }) => (
  <section>
    <h5>{title}</h5>
    <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>
);

export default function BillStatement({ bill, workbook, money }) {
  const days = [
    ['Eligible days before reductions', bill.baseDays ?? 'Unavailable'],
    ['Approved reduction days', bill.approvedReductionDays ?? 'Unavailable'],
    ['Billable days', bill.messDays ?? 'Unavailable'],
    ...(workbook ? [['Daily mess rate (includes water)', money(bill.dailyRate)]] : [['Daily food rate', money(bill.dailyRate)]]),
  ];
  const charges = [
    ...(workbook ? [['Mess charge', money(bill.messAmount)]] : [['Food charge', money(bill.messAmount)], ['Water charge', money(bill.waterCharges)]]),
    ['Other charges', bill.additionalAmount == null || bill.waterCharges == null ? 'Unavailable' : money(Number(bill.additionalAmount) - Number(bill.waterCharges))],
    ['Bed charge', money(bill.bedCharges)],
    ['Newspaper charge', money(bill.hinduIndianExpress)],
    ['Before rounding', money(bill.total)],
    ['Rounding adjustment', money(bill.roundingUp)],
  ];
  return (
    <div className="bill-statement">
      {bill.breakdownUnavailable
        ? <Alert persistent type="info" showIcon title="The recorded bill contains the payable total." />
        : <div className="bill-statement-groups"><Lines title="Days and rate" rows={days} /><Lines title="Charges" rows={charges} /></div>}
      <dl className="bill-statement-total"><div><dt>Payable amount</dt><dd>{money(bill.finalAmount)}</dd></div></dl>
    </div>
  );
}
