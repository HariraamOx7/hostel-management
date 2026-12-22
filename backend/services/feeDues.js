import { Op } from 'sequelize';
import sequelize from '../config/database.js';
import { Fee, Hostel, MessBill, ParentStudent, StudentFee, User } from '../models/index.js';
import { FeeReminderLog, FeeReminderSettings } from '../models/feeReminders.js';
import { deliverNotifications } from './notificationService.js';
import { addDays, day, fail, money, showDate, today } from './insightFormat.js';

const label = type => String(type || 'fee').replace(/_/g, ' ').replace(/^./, char => char.toUpperCase());
const period = row => `${new Date(Date.UTC(row.year, row.month - 1, 1)).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
const periodKey = row => `${row.student_id}:${row.hostel_id}:${row.month}:${row.year}`;

export async function reminderSettings() {
  const [row] = await FeeReminderSettings.findOrCreate({ where: { id: 1 }, defaults: { id: 1 } });
  return row;
}

export async function saveReminderSettings(input, actorId) {
  const number = (value, name, min, max) => {
    if (!Number.isInteger(value) || value < min || value > max) throw fail(`${name} must be a whole number from ${min} to ${max}.`);
    return value;
  };
  if (typeof input?.enabled !== 'boolean' || typeof input?.notify_parents !== 'boolean') throw fail('Choose whether reminders and parent copies are on.');
  const values = { enabled: input.enabled, notify_parents: input.notify_parents,
    days_before: number(input.days_before, 'Days before the due date', 0, 30),
    repeat_days: number(input.repeat_days, 'Days between reminders', 1, 60),
    grace_days: number(input.grace_days, 'Days to pay a student charge', 0, 90), updated_by: actorId };
  const row = await reminderSettings();
  await row.update(values);
  return row;
}

// Every unpaid amount for the given residents. A generated mess bill already includes that
// month's student charges, so those charges are not counted a second time.
export async function feeItems(studentIds, { includePaid = false } = {}) {
  if (!studentIds.length) return [];
  const where = { student_id: { [Op.in]: studentIds } };
  const open = includePaid ? {} : { status: { [Op.ne]: 'paid' } };
  const [{ grace_days: grace }, bills, charges, fees] = await Promise.all([
    reminderSettings(),
    MessBill.findAll({ where, raw: true }),
    StudentFee.findAll({ where: { ...where, ...open }, raw: true }),
    Fee.findAll({ where: { ...where, status: { [Op.in]: includePaid ? ['pending', 'overdue', 'paid'] : ['pending', 'overdue'] } }, raw: true }),
  ]);
  const billed = new Set(bills.filter(bill => bill.billing_breakdown?.workflow_version === 2).map(periodKey));
  return [
    ...bills.filter(bill => includePaid || bill.status !== 'paid').map(bill => ({
      key: `bill-${bill.id}`, student_id: bill.student_id, label: `Mess bill, ${period(bill)}`, amount: Number(bill.amount),
      due: day(bill.due_date), paid: bill.status === 'paid', paidOn: bill.status === 'paid' ? day(bill.updatedAt) : null })),
    ...charges.filter(row => !billed.has(periodKey(row))).map(row => ({
      key: `charge-${row.id}`, student_id: row.student_id, label: `${label(row.fee_type)}, ${period(row)}`, amount: Number(row.amount),
      due: addDays(day(row.issue_date || row.createdAt), grace), paid: row.status === 'paid',
      paidOn: row.status === 'paid' ? day(row.updatedAt) : null })),
    ...fees.map(row => ({
      key: `fee-${row.id}`, student_id: row.student_id, label: `${label(row.fee_type)} fee`, amount: Number(row.amount),
      due: day(row.due_date), paid: row.status === 'paid', paidOn: day(row.payment_date), receipt: row.receipt_number })),
  ];
}

export async function residentUsers(hostelIds) {
  if (!hostelIds.length) return [];
  const users = await User.findAll({
    where: { status: true, hostel_id: { [Op.in]: hostelIds } },
    attributes: ['userId', 'userName', 'roll_number', 'hostel_id', 'department_name', 'resident_type'],
    include: [{ association: 'role', attributes: ['roleName'], required: true }],
  });
  return users.filter(user => ['student', 'lapc'].includes(String(user.role.roleName).toLowerCase()));
}

// Unpaid totals per resident, largest first.
export async function duesByStudent(students) {
  const items = await feeItems(students.map(student => student.userId));
  const now = today();
  const byId = new Map();
  for (const item of items) {
    const entry = byId.get(item.student_id) || { total: 0, overdue: 0, oldest: null, next: null, items: [] };
    entry.total += item.amount;
    if (item.due && item.due < now) {
      entry.overdue += item.amount;
      if (!entry.oldest || item.due < entry.oldest) entry.oldest = item.due;
    } else if (item.due && (!entry.next || item.due < entry.next)) entry.next = item.due;
    entry.items.push(item);
    byId.set(item.student_id, entry);
  }
  return students.filter(student => byId.has(student.userId))
    .map(student => ({ student, ...byId.get(student.userId) }))
    .sort((a, b) => b.overdue - a.overdue || b.total - a.total);
}

// Sends at most one reminder per resident per day, to the resident and any linked parents.
export async function sendFeeReminders(rows, { actorId = null } = {}) {
  if (!rows.length) return { sent: 0, skipped: 0 };
  const settings = await reminderSettings();
  const sentOn = today();
  const ids = rows.map(row => row.student.userId);
  const [already, links] = await Promise.all([
    FeeReminderLog.findAll({ where: { student_id: { [Op.in]: ids }, sent_on: sentOn }, raw: true }),
    settings.notify_parents ? ParentStudent.findAll({ where: { student_id: { [Op.in]: ids } }, raw: true }) : [],
  ]);
  const done = new Set(already.map(row => row.student_id));
  const pending = rows.filter(row => !done.has(row.student.userId) && row.total > 0);
  if (pending.length) {
    await sequelize.transaction(async transaction => {
      const messages = pending.flatMap(row => {
        const overdue = row.overdue > 0;
        const detail = overdue ? `${money(row.overdue)} is overdue since ${showDate(row.oldest)}.`
          : row.next ? `The next payment is due on ${showDate(row.next)}.` : '';
        const base = { eventKey: `fee-reminder:${row.student.userId}:${sentOn}`, type: 'fee', push: true,
          link_type: 'fees', title: overdue ? 'Fees overdue' : 'Fee payment due' };
        return [
          { ...base, userId: row.student.userId, message: `You have ${money(row.total)} in unpaid fees. ${detail}`.trim() },
          ...links.filter(link => link.student_id === row.student.userId).map(link => ({ ...base, userId: link.parent_id,
            message: `${row.student.userName} has ${money(row.total)} in unpaid fees. ${detail}`.trim() })),
        ];
      });
      await FeeReminderLog.bulkCreate(pending.map(row => ({ student_id: row.student.userId, sent_on: sentOn,
        amount: row.total, sent_by: actorId })), { transaction });
      await deliverNotifications(messages, transaction);
    });
  }
  return { sent: pending.length, skipped: rows.length - pending.length };
}

export async function runAutoFeeReminders() {
  const settings = await reminderSettings();
  if (!settings.enabled) return { sent: 0, skipped: 0 };
  const hostels = await Hostel.findAll({ where: { is_active: true }, attributes: ['id'], raw: true });
  const rows = await duesByStudent(await residentUsers(hostels.map(hostel => hostel.id)));
  const horizon = addDays(today(), settings.days_before);
  const due = rows.filter(row => row.overdue > 0 || (row.next && row.next <= horizon));
  const recent = await FeeReminderLog.findAll({
    where: { sent_on: { [Op.gt]: addDays(today(), -settings.repeat_days) } }, attributes: ['student_id'], raw: true });
  const skip = new Set(recent.map(row => row.student_id));
  return sendFeeReminders(due.filter(row => !skip.has(row.student.userId)));
}
