// Student, Parent, Tutor, Security and Mess insight pages.
import { Op } from 'sequelize';
import {
  Attendance, Complaint, DailyConsumption, DailyRateLog, DayReductionRequest, FoodOrder, FoodOrderItem, Guest, Hostel,
  InventoryTransaction, Item, MessBill, Outpass, ParentStudent, PlannedDailyMeal, RoomRequest, User, WorkflowApprovalStep,
} from '../models/index.js';
import { ExitRequest } from '../models/exitRequest.js';
import { resolveAssignedStudents } from '../controllers/tutorController.js';
import { findTutorForRoll } from './imsStudentRecords.js';
import { inventoryOwnedWhere, messInventoryContext } from './inventoryScope.js';
import { feeItems } from './feeDues.js';
import {
  addDays, amount, bar, bars, column, countBy, dateCell, dateTimeCell, day, daysBetween, fail, lastMonths, metric, money,
  person, plural, showDate, showDateTime, status, sum, sumBy, table, today,
} from './insightFormat.js';

const within = values => ({ [Op.in]: values });
const title = value => String(value || '').replace(/_/g, ' ').replace(/^./, char => char.toUpperCase());
const since = () => `${lastMonths(6)[0].key}-01`;
const sinceDate = () => new Date(`${since()}T00:00:00+05:30`);
const tripTime = value => value ? `${value}:00+05:30` : null;
const outsideExit = ['Currently outside', 'Overdue'];
const movements = row => (row.history || []).filter(event => event.checkpoint);
const returnedAt = row => movements(row).findLast(event => event.checkpoint === 'checkin')?.at;
const lateExit = row => row.status === 'Overdue' ||
  (returnedAt(row) && row.trip.returnAt && new Date(returnedAt(row)) > new Date(tripTime(row.trip.returnAt)));
const latePass = row => row.status === 'late_return' || (row.return_time && new Date(row.return_time) > new Date(row.to_date));
const tone = text => /approved|completed|resolved|closed|returned/i.test(text) ? 'clear'
  : /reject|overdue|late/i.test(text) ? 'danger' : /cancel/i.test(text) ? 'neutral' : 'warning';

/* ---------- Student ---------- */

const step = (label, state) => ({ label, state });
// done / current / upcoming from an ordered list of labels and how many are complete.
const progress = (labels, complete, stopped) => labels.map((label, index) =>
  step(label, index < complete ? 'done' : index === complete && !stopped ? 'current' : 'upcoming'));

export async function myRequestsPage(req) {
  const id = req.user.userId;
  const recent = { student_id: id, createdAt: { [Op.gte]: sinceDate() } };
  const [exits, passes, reductions, rooms, complaints] = await Promise.all([
    ExitRequest.findAll({ where: recent }),
    Outpass.findAll({ where: recent, raw: true }),
    DayReductionRequest.findAll({ where: recent, raw: true }),
    RoomRequest.findAll({ where: recent, raw: true }),
    Complaint.findAll({ where: recent, raw: true }),
  ]);
  const chain = await WorkflowApprovalStep.findAll({ where: { student_id: id }, order: [['stage_order', 'ASC']], raw: true });
  const fromChain = (type, row, fallback, finished) => {
    const steps = chain.filter(entry => entry.entity_type === type && entry.entity_id === row.id);
    if (!steps.length) return progress(['Submitted', ...fallback], finished ? fallback.length + 1 : 1, /reject|cancel/i.test(row.status));
    const done = steps.filter(entry => ['approved', 'skipped_override'].includes(entry.status)).length;
    return progress(['Submitted', ...steps.map(entry => title(entry.stage))], finished ? steps.length + 1 : done + 1, /reject|cancel/i.test(row.status));
  };
  const items = [
    ...exits.map(row => {
      const approvals = (row.items || []).map(item => step(item.status === 'Pending' && item.current?.length ? `${item.name} with ${item.current.join(', ')}` : item.name,
        item.status === 'Approved' ? 'done' : item.status === 'Pending' ? 'current' : 'upcoming'));
      return { id: `exit-${row.id}`, at: row.createdAt, title: 'Hostel exit', state: row.status,
        detail: `${showDateTime(tripTime(row.trip.depart))} to ${showDateTime(tripTime(row.trip.returnAt))}`,
        steps: [step('Submitted', 'done'), ...approvals] };
    }),
    ...passes.map(row => ({ id: `pass-${row.id}`, at: row.createdAt, title: 'Gate pass', state: title(row.status),
      detail: `${row.destination}, ${showDateTime(row.from_date)}`,
      steps: fromChain('outpass', row, ['Warden', 'Gate exit', 'Return'], row.status === 'completed') })),
    ...reductions.map(row => ({ id: `reduction-${row.id}`, at: row.createdAt, title: 'Mess reduction',
      state: row.status === 'pending_admin' ? 'Pending' : title(row.status), detail: `${showDate(row.from_date)} to ${showDate(row.to_date)}`,
      steps: fromChain('reduction', row, ['Warden'], /approved/.test(row.status)) })),
    ...rooms.map(row => ({ id: `room-${row.id}`, at: row.createdAt, title: 'Room request', state: title(row.status), detail: row.remarks || 'Room change',
      steps: progress(['Submitted', 'Warden'], row.status === 'approved' ? 2 : 1, ['rejected', 'cancelled'].includes(row.status)) })),
    ...complaints.map(row => ({ id: `complaint-${row.id}`, at: row.createdAt, title: 'Complaint', state: title(row.status), detail: row.subject,
      steps: progress(['Submitted', 'In progress', 'Resolved'], ['resolved', 'closed'].includes(row.status) ? 3 : row.status === 'in_progress' ? 1 : 1, false) })),
  ].sort((a, b) => b.at - a.at);
  const waiting = items.filter(item => tone(item.state) === 'warning').length;
  const late = exits.filter(lateExit).length + passes.filter(latePass).length;
  return {
    metrics: [
      metric('Waiting', String(waiting), 'Not yet finished', waiting ? 'warning' : 'neutral'),
      metric('Approved', String(items.filter(item => /approved|completed|resolved|closed/i.test(item.state)).length), 'Last 6 months'),
      metric('Late returns', String(late), 'Last 6 months', late ? 'danger' : 'neutral'),
    ],
    panels: [{ kind: 'requests', title: 'Requests', wide: true, empty: 'You have not made a request in the last 6 months.',
      items: items.map(({ at, state, ...item }) => ({ ...item, detail: `${item.detail} · sent ${showDate(day(at))}`, state: status(state, tone(state)) })) }],
  };
}

async function rateBars(hostelId) {
  const months = lastMonths(6);
  const logs = hostelId ? await DailyRateLog.findAll({ where: { hostel_id: hostelId }, order: [['id', 'ASC']], raw: true }) : [];
  return months.flatMap(month => {
    const row = logs.findLast(log => log.month === month.month && log.year === month.year);
    return row ? [bar(month.label, row.daily_rate, `₹${Number(row.daily_rate).toFixed(2)}`)] : [];
  });
}

function feeSummary(items) {
  const open = items.filter(item => !item.paid);
  const next = open.map(item => item.due).filter(due => due >= today()).sort()[0];
  const overdue = open.filter(item => item.due < today());
  return { open, overdue, next,
    due: metric('Total due', money(sum(open, item => item.amount)), overdue.length ? `${money(sum(overdue, item => item.amount))} overdue` : 'Nothing overdue', overdue.length ? 'danger' : 'neutral'),
    date: metric('Next due date', next ? showDate(next) : '—', next ? plural(daysBetween(today(), next), 'day') + ' left' : 'No upcoming payment') };
}

const ledger = (heading, items) => table(heading, [column('item', 'Charge'), column('due', 'Due'), column('value', 'Amount', true),
  column('state', 'Status'), column('receipt', 'Receipt')],
[...items].sort((a, b) => String(b.due).localeCompare(String(a.due))).map(item => ({
  id: item.key, item: item.label, due: dateCell(item.due), value: amount(item.amount),
  state: item.paid ? status(item.paidOn ? `Paid ${showDate(item.paidOn)}` : 'Paid', 'clear')
    : item.due < today() ? status('Overdue', 'danger') : status('Due', 'warning'),
  receipt: item.receipt || '—',
})), 'No charges yet.', { wide: true });

export async function feeLedgerPage(req) {
  const items = await feeItems([req.user.userId], { includePaid: true });
  const summary = feeSummary(items);
  const rates = await rateBars(req.user.hostel_id);
  const last = rates.at(-1), previous = rates.at(-2);
  return {
    metrics: [summary.due, summary.date,
      metric('Mess cost per day', last ? last.display : '—', !last ? 'Not calculated yet' : previous
        ? `${last.value >= previous.value ? 'Up' : 'Down'} ₹${Math.abs(last.value - previous.value).toFixed(2)} from ${previous.label}` : last.label)],
    panels: [bars('Mess cost per day', rates, 'No daily rate has been saved for your hostel yet.'), ledger('Ledger', items)],
  };
}

/* ---------- Parent ---------- */

// The child must be linked to this parent; an unlinked id is refused.
async function child(req) {
  const links = await ParentStudent.findAll({ where: { parent_id: req.user.userId }, raw: true });
  if (!links.length) throw fail('No student is linked to your account. Ask the hostel office to link one.', 404);
  const children = await User.findAll({ where: { userId: within(links.map(row => row.student_id)) },
    attributes: ['userId', 'userName', 'roll_number', 'hostel_id'], order: [['userName', 'ASC']] });
  const asked = Number(req.query.studentId) || children[0]?.userId;
  const student = children.find(row => row.userId === asked);
  if (!student) throw fail('This student is not linked to your account.', 403);
  return { student, children: { value: student.userId, options: children.map(row => ({ value: row.userId, label: `${row.userName} (${row.roll_number})` })) } };
}

async function trips(studentIds, from) {
  const where = { student_id: within(studentIds) };
  const [exits, passes] = await Promise.all([
    ExitRequest.findAll({ where }),
    Outpass.findAll({ where: { ...where, exit_time: { [Op.ne]: null } }, raw: true }),
  ]);
  return [
    ...exits.flatMap(row => {
      const out = movements(row).find(event => event.checkpoint === 'checkout')?.at;
      return out ? [{ student_id: row.student_id, out, back: returnedAt(row), late: lateExit(row) }] : [];
    }),
    ...passes.map(row => ({ student_id: row.student_id, out: row.exit_time, back: row.return_time, late: latePass(row) })),
  ].filter(trip => day(trip.back || new Date()) >= from);
}

function daysOut(list, from) {
  const days = new Set();
  for (const trip of list) {
    const end = day(trip.back || new Date());
    for (let date = day(trip.out) > from ? day(trip.out) : from; date <= end; date = addDays(date, 1)) days.add(date);
  }
  return days.size;
}

export async function parentAttendancePage(req) {
  const { student, children } = await child(req);
  const months = lastMonths(6);
  const records = await Attendance.findAll({ where: { student_id: student.userId, is_monthly: false, date: { [Op.gte]: `${months[0].key}-01` } },
    attributes: ['date', 'status'], raw: true });
  const month = months.at(-1);
  const current = records.filter(row => row.date.startsWith(month.key));
  const present = rows => rows.filter(row => row.status !== 'A').length;
  const outings = await trips([student.userId], `${month.key}-01`);
  const late = outings.filter(trip => trip.late).length;
  return {
    children,
    metrics: [
      metric('Present this month', current.length ? `${Math.round(present(current) / current.length * 100)}%` : '—',
        current.length ? `${present(current)} of ${plural(current.length, 'marked day')}` : 'Attendance not marked yet'),
      metric('Days out of hostel', String(daysOut(outings, `${month.key}-01`)), month.label),
      metric('Late returns', String(late), month.label, late ? 'danger' : 'neutral'),
    ],
    panels: [
      { kind: 'calendar', title: month.label, month: month.key, empty: 'Attendance not marked yet.',
        days: current.map(row => ({ date: row.date, status: row.status })) },
      bars('Attendance by month', months.flatMap(item => {
        const rows = records.filter(row => row.date.startsWith(item.key));
        if (!rows.length) return [];
        const percent = Math.round(present(rows) / rows.length * 100);
        return [bar(item.label, percent, `${percent}%`)];
      }), 'No attendance has been marked yet.', { max: 100 }),
    ],
  };
}

export async function parentFeesPage(req) {
  const { student, children } = await child(req);
  const items = await feeItems([student.userId], { includePaid: true });
  const summary = feeSummary(items);
  const year = today().slice(0, 4);
  const bills = await MessBill.findAll({ where: { student_id: student.userId }, raw: true });
  return {
    children,
    metrics: [summary.due, summary.date,
      metric('Paid this year', money(sum(items.filter(item => item.paid && item.paidOn?.startsWith(year)), item => item.amount)), year)],
    panels: [
      bars('Mess bill by month', lastMonths(6).flatMap(month => {
        const value = sum(bills.filter(bill => bill.month === month.month && bill.year === month.year), bill => bill.amount);
        return value ? [bar(month.label, value, money(value))] : [];
      }), 'No mess bill has been generated yet.'),
      ledger('Bills', items),
    ],
  };
}

export async function parentContactsPage(req) {
  const { student, children } = await child(req);
  const hostel = student.hostel_id ? await Hostel.findByPk(student.hostel_id, { attributes: ['name', 'contact_number', 'email'] }) : null;
  const staff = await User.findAll({ where: { status: true }, attributes: ['userName', 'userMail', 'hostel_id', 'oversight_scope'],
    include: [{ association: 'role', attributes: ['roleName'], required: true, where: { roleName: within(['Warden', 'Associate Warden', 'associate_warden']) } }] });
  const rows = staff.flatMap(user => {
    const warden = user.role.roleName.toLowerCase() === 'warden';
    const mine = warden ? user.hostel_id === student.hostel_id : user.oversight_scope?.hostelIds?.includes(student.hostel_id);
    return mine ? [{ role: warden ? 'Warden' : 'Associate Warden', name: user.userName, email: user.userMail }] : [];
  });
  try {
    const tutor = await findTutorForRoll(student.roll_number);
    if (tutor) rows.push({ role: 'Tutor', name: tutor.name, email: tutor.email, phone: tutor.phone || tutor.mobile });
  } catch { rows.push({ role: 'Tutor', name: 'Unavailable right now' }); }
  if (hostel) rows.push({ role: 'Hostel office', name: hostel.name, email: hostel.email, phone: hostel.contact_number });
  return {
    children, metrics: [],
    panels: [table('Contacts', [column('role', 'Role'), column('name', 'Name'), column('phone', 'Phone'), column('email', 'Email')],
      rows.map((row, index) => ({ id: index, role: row.role, name: row.name || '—',
        phone: row.phone ? { text: row.phone, href: `tel:${row.phone}` } : '—',
        email: row.email ? { text: row.email, href: `mailto:${row.email}` } : '—' })), 'No contacts are recorded yet.', { wide: true })],
  };
}

/* ---------- Tutor ---------- */

export async function tutorHostellersPage(req) {
  const students = await resolveAssignedStudents(req.user);
  const ids = students.map(row => row.userId);
  const month = lastMonths(1)[0];
  const [attendance, exits, passes, outings] = await Promise.all([
    Attendance.findAll({ where: { student_id: within(ids), is_monthly: false, date: { [Op.gte]: addDays(today(), -30) } }, attributes: ['student_id', 'status'], raw: true }),
    ExitRequest.findAll({ where: { student_id: within(ids), status: within(outsideExit) } }),
    Outpass.findAll({ where: { student_id: within(ids), status: within(['outside', 'late_return']), return_time: null }, raw: true }),
    trips(ids, `${month.key}-01`),
  ]);
  const outside = new Set([...exits, ...passes].map(row => row.student_id));
  const rows = students.map(student => {
    const marked = attendance.filter(row => row.student_id === student.userId);
    const percent = marked.length ? Math.round(marked.filter(row => row.status !== 'A').length / marked.length * 100) : null;
    const count = outings.filter(trip => trip.student_id === student.userId && day(trip.out).startsWith(month.key)).length;
    return { student, percent, count };
  });
  const low = rows.filter(row => row.percent !== null && row.percent < 85).length;
  return {
    metrics: [
      metric('Hostellers', String(students.length), 'Assigned to you'),
      metric('Outside now', String(outside.size), 'Checked out'),
      metric('Attendance below 85%', String(low), 'Last 30 days', low ? 'warning' : 'neutral'),
      metric('3 or more exits', String(rows.filter(row => row.count >= 3).length), month.label),
    ],
    panels: [table('My hostellers', [column('resident', 'Resident'), column('hostel', 'Hostel'), column('attendance', 'Attendance', true),
      column('exits', 'Exits this month', true), column('state', 'Now')],
    rows.map(({ student, percent, count }) => ({
      id: student.userId, resident: person(student.userName, student.roll_number), hostel: student.Hostel?.name || '—',
      attendance: { text: percent === null ? 'Not marked' : `${percent}%`, sort: percent ?? 101 }, exits: count,
      state: outside.has(student.userId) ? status('Outside', 'warning') : status('In hostel', 'clear'),
      actions: [{ label: 'View requests', to: '/exit-approvals' }],
    })), 'No hostellers are assigned to you.', { wide: true })],
  };
}

export async function tutorHistoryPage(req) {
  const id = req.user.userId;
  const from = sinceDate();
  const [steps, exits] = await Promise.all([
    WorkflowApprovalStep.findAll({ where: { stage: 'tutor', actor_id: id, status: within(['approved', 'rejected']), decided_at: { [Op.gte]: from } }, raw: true }),
    // Exit decisions are recorded inside each request's history.
    resolveAssignedStudents(req.user).then(students => ExitRequest.findAll({ where: { student_id: within(students.map(row => row.userId)), updatedAt: { [Op.gte]: from } } })),
  ]);
  const decisions = [
    ...steps.map(row => ({ id: `step-${row.id}`, student_id: row.student_id, type: row.entity_type === 'outpass' ? 'Gate pass' : title(row.entity_type),
      decision: title(row.status), at: row.decided_at, remarks: row.remarks })),
    ...exits.flatMap(row => (row.history || []).map((event, index) => ({ event, index }))
      .filter(({ event }) => event.actorRole === 'Tutor' && event.actorId === id && new Date(event.at) >= from)
      .map(({ event, index }) => ({ id: `exit-${row.id}-${index}`, student_id: row.student_id, type: `Hostel exit: ${event.item}`,
        decision: event.action, at: event.at, remarks: event.note }))),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));
  const users = new Map((await User.findAll({ where: { userId: within(decisions.map(row => row.student_id)) }, attributes: ['userId', 'userName', 'roll_number'] }))
    .map(row => [row.userId, row]));
  return {
    metrics: [
      metric('Decided', String(decisions.length), 'Last 6 months'),
      metric('Approved', String(decisions.filter(row => row.decision === 'Approved').length), 'Last 6 months'),
      metric('Rejected', String(decisions.filter(row => row.decision === 'Rejected').length), 'Last 6 months'),
    ],
    panels: [table('Decisions', [column('resident', 'Resident'), column('type', 'Request'), column('decision', 'Decision'), column('at', 'Decided'), column('remarks', 'Remarks')],
      decisions.map(row => ({ id: row.id, resident: person(users.get(row.student_id)?.userName, users.get(row.student_id)?.roll_number),
        type: row.type, decision: status(row.decision, tone(row.decision)), at: dateTimeCell(row.at), remarks: row.remarks || '—' })),
      'You have not decided any request in the last 6 months.', { wide: true })],
  };
}

/* ---------- Security ---------- */

const gateScope = req => req.user.hostel_id ? { hostel_id: req.user.hostel_id } : {};

export async function movementPage(req) {
  const scope = gateScope(req);
  const now = today();
  const startOfDay = new Date(`${now}T00:00:00+05:30`);
  const [exits, passes, passesToday] = await Promise.all([
    ExitRequest.findAll({ where: { ...scope, [Op.or]: [{ status: within(outsideExit) }, { updatedAt: { [Op.gte]: startOfDay } }] } }),
    Outpass.findAll({ where: { ...scope, status: within(['outside', 'late_return']), return_time: null }, raw: true }),
    Outpass.findAll({ where: { ...scope, [Op.or]: [{ exit_time: { [Op.gte]: startOfDay } }, { return_time: { [Op.gte]: startOfDay } }] }, raw: true }),
  ]);
  const out = [
    ...exits.filter(row => outsideExit.includes(row.status)).map(row => ({ id: `exit-${row.id}`, student_id: row.student_id, type: 'Hostel exit',
      left: movements(row).findLast(event => event.checkpoint === 'checkout')?.at, back: tripTime(row.trip.returnAt) })),
    ...passes.map(row => ({ id: `pass-${row.id}`, student_id: row.student_id, type: 'Gate pass', left: row.exit_time, back: row.to_date })),
  ].sort((a, b) => new Date(a.back) - new Date(b.back));
  const events = [
    ...exits.flatMap(row => movements(row).filter(event => day(event.at) === now && ['checkout', 'checkin'].includes(event.checkpoint))
      .map(event => ({ leaving: event.checkpoint === 'checkout', at: event.at }))),
    ...passesToday.flatMap(row => [row.exit_time && day(row.exit_time) === now && { leaving: true, at: row.exit_time },
      row.return_time && day(row.return_time) === now && { leaving: false, at: row.return_time }].filter(Boolean)),
  ];
  const overdue = out.filter(row => new Date(row.back) < new Date());
  const users = new Map((await User.findAll({ where: { userId: within(out.map(row => row.student_id)) }, attributes: ['userId', 'userName', 'roll_number'] }))
    .map(row => [row.userId, row]));
  const hour = at => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date(at)));
  const slots = [['Before 9 am', 0, 9], ['9 am to 12 pm', 9, 12], ['12 to 4 pm', 12, 16], ['4 to 8 pm', 16, 20], ['After 8 pm', 20, 24]];
  const byTime = leaving => {
    const list = events.filter(event => event.leaving === leaving);
    return list.length ? slots.map(([label, from, to]) => bar(label, list.filter(event => hour(event.at) >= from && hour(event.at) < to).length)) : [];
  };
  return {
    metrics: [
      metric('Out now', String(out.length), 'Checked out'),
      metric('Overdue', String(overdue.length), 'Past expected return', overdue.length ? 'danger' : 'neutral'),
      metric('Expected back today', String(out.filter(row => day(row.back) === now).length), 'Still outside'),
      metric('Movements today', String(events.length), `${events.filter(e => e.leaving).length} out, ${events.filter(e => !e.leaving).length} in`),
    ],
    panels: [
      table('Out now', [column('resident', 'Resident'), column('type', 'Pass'), column('left', 'Left'), column('back', 'Expected back'), column('state', 'State')],
        out.map(row => ({ id: row.id, resident: person(users.get(row.student_id)?.userName, users.get(row.student_id)?.roll_number), type: row.type,
          left: dateTimeCell(row.left), back: dateTimeCell(row.back),
          state: new Date(row.back) < new Date() ? status('Overdue', 'danger') : status('Outside', 'warning'),
          actions: [{ label: 'Record return', to: row.type === 'Gate pass' ? '/dashboard' : '/exit-movement' }] })),
        'Everyone is inside.', { wide: true }),
      bars('Left today by time', byTime(true), 'No one has left today.'),
      bars('Returned today by time', byTime(false), 'No one has returned today.'),
    ],
  };
}

export async function guestRegisterPage(req) {
  const startOfDay = new Date(`${today()}T00:00:00+05:30`);
  const guests = await Guest.findAll({ where: { ...gateScope(req), status: { [Op.ne]: 'cancelled' },
    [Op.or]: [{ status: 'checked_in' }, { check_in_date: { [Op.gte]: startOfDay } }] }, order: [['check_in_date', 'DESC']], raw: true });
  const hostels = new Map((await Hostel.findAll({ attributes: ['id', 'name'], raw: true })).map(row => [row.id, row.name]));
  const visited = new Map((await User.findAll({ where: { userId: within(guests.map(row => row.visiting_student_id).filter(Boolean)) },
    attributes: ['userId', 'userName', 'roll_number'] })).map(row => [row.userId, row]));
  const inside = guests.filter(row => row.status === 'checked_in');
  const over = row => row.status === 'checked_in' && row.check_out_date && new Date(row.check_out_date) < new Date();
  return {
    metrics: [
      metric('Guests in', String(inside.length), 'Checked in'),
      metric('Checked in today', String(guests.filter(row => new Date(row.check_in_date) >= startOfDay).length), showDate(today())),
      metric('Overstaying', String(inside.filter(over).length), 'Past check-out time', inside.some(over) ? 'danger' : 'neutral'),
    ],
    panels: [table('Guests', [column('guest', 'Guest'), column('visiting', 'Visiting'), column('hostel', 'Hostel'), column('arrived', 'Checked in'),
      column('leaves', 'Check-out due'), column('state', 'State')],
    guests.map(row => ({
      id: row.id, guest: person(row.name, row.phone), hostel: hostels.get(row.hostel_id) || '—',
      visiting: visited.has(row.visiting_student_id) ? person(visited.get(row.visiting_student_id).userName, visited.get(row.visiting_student_id).roll_number) : '—',
      arrived: dateTimeCell(row.check_in_date), leaves: dateTimeCell(row.check_out_date),
      state: over(row) ? status('Overstaying', 'danger') : row.status === 'checked_in' ? status('Inside', 'warning') : status('Left', 'clear'),
      actions: row.status === 'checked_in' ? [{ label: 'Check out', url: `/insights/security/guests/${row.id}/checkout`, confirm: `Check out ${row.name}?` }] : [],
    })), 'No guests are checked in.', { wide: true })],
  };
}

export async function checkoutGuest(req) {
  const [changed] = await Guest.update({ status: 'checked_out', check_out_date: new Date() },
    { where: { ...gateScope(req), id: Number(req.params.id) || 0, status: 'checked_in' } });
  if (!changed) throw fail('This guest is not checked in.', 404);
  return { message: 'Guest checked out.' };
}

/* ---------- Mess ---------- */

async function served(context, from) {
  return PlannedDailyMeal.findAll({ where: { [Op.and]: [inventoryOwnedWhere(context)], status: 'served', date: { [Op.gte]: from } }, order: [['date', 'DESC']], raw: true });
}
const headcount = meal => Number(meal.snapshot?.expected_count) || 0;

export async function planActualPage(req) {
  const context = await messInventoryContext(req);
  const month = lastMonths(1)[0];
  const meals = await served(context, `${month.key}-01`);
  const planned = new Map(), used = new Map();
  for (const meal of meals) {
    const ingredients = meal.snapshot?.ingredients || [];
    for (const row of ingredients) planned.set(row.item_id, (planned.get(row.item_id) || 0) + Number(row.quantity_per_serving) * headcount(meal));
    // Compare only meals that had a planned quantity.
    if (ingredients.length) for (const row of meal.actual_consumption || []) used.set(row.item_id, (used.get(row.item_id) || 0) + Number(row.quantity));
  }
  const ids = [...new Set([...planned.keys(), ...used.keys()])];
  const names = new Map((await Item.findAll({ where: { id: within(ids) }, attributes: ['id', 'name'], include: [{ association: 'UOM' }] }))
    .map(row => [row.id, { name: row.name, unit: row.UOM?.abbreviation || row.UOM?.name || '' }]));
  const rows = ids.map(id => {
    const plan = planned.get(id) || 0, actual = used.get(id) || 0;
    return { id, plan, actual, percent: plan ? Math.round((actual - plan) / plan * 100) : null };
  }).sort((a, b) => (b.percent ?? Infinity) - (a.percent ?? Infinity));
  const over = rows.filter(row => row.percent > 10).length;
  const people = sum(meals, headcount);
  const quantity = (value, id) => ({ text: `${Number(value.toFixed(2))} ${names.get(id)?.unit || ''}`.trim(), sort: value });
  return {
    metrics: [
      metric('Meals served', String(meals.length), month.label),
      metric('Cost per plate', people ? `₹${(sum(meals, meal => meal.total_cost) / people).toFixed(2)}` : '—', 'Against planned headcount'),
      metric('Items over plan', String(over), 'By more than 10%', over ? 'warning' : 'neutral'),
    ],
    panels: [table('Planned and used', [column('item', 'Item'), column('plan', 'Planned', true), column('actual', 'Used', true), column('gap', 'Difference', true)],
      rows.map(row => ({ id: row.id, item: names.get(row.id)?.name || `Item ${row.id}`, plan: quantity(row.plan, row.id), actual: quantity(row.actual, row.id),
        gap: row.percent === null ? status('Not planned') : { ...status(`${row.percent > 0 ? '+' : ''}${row.percent}%`, row.percent > 10 ? 'warning' : 'neutral'), sort: row.percent } })),
      'No served meals with ingredients this month.', { wide: true })],
  };
}

export async function costTrendsPage(req) {
  const context = await messInventoryContext(req);
  const months = lastMonths(6);
  const from = `${months[0].key}-01`;
  const [consumption, meals, purchases, orders] = await Promise.all([
    DailyConsumption.findAll({ where: { [Op.and]: [inventoryOwnedWhere(context)], consumption_date: { [Op.gte]: from } }, attributes: ['consumption_date', 'total_cost'], raw: true }),
    served(context, from),
    InventoryTransaction.findAll({ where: { [Op.and]: [inventoryOwnedWhere(context)], transaction_type: 'purchase', transaction_date: { [Op.gte]: `${months.at(-2).key}-01` } },
      attributes: ['item_id', 'transaction_date', 'quantity', 'unit_price'], raw: true }),
    FoodOrder.findAll({ where: { hostel_id: within(context.hostel_ids), status: { [Op.ne]: 'cancelled' }, requested_time: { [Op.gte]: new Date(`${from}T00:00:00+05:30`) } },
      attributes: ['id', 'requested_time', 'total_amount'], raw: true }),
  ]);
  const spend = sumBy(consumption, row => row.consumption_date.slice(0, 7), row => row.total_cost);
  const sales = sumBy(orders, row => day(row.requested_time).slice(0, 7), row => row.total_amount);
  const people = sumBy(meals, row => row.date.slice(0, 7), headcount);
  const mealCost = sumBy(meals, row => row.date.slice(0, 7), row => row.total_cost);
  const current = months.at(-1), previous = months.at(-2);
  const price = (id, key) => {
    const list = purchases.filter(row => row.item_id === id && row.transaction_date.startsWith(key) && Number(row.unit_price) > 0);
    const quantity = sum(list, row => row.quantity);
    return quantity ? sum(list, row => row.quantity * row.unit_price) / quantity : null;
  };
  const changes = [...new Set(purchases.map(row => row.item_id))].flatMap(id => {
    const now = price(id, current.key), before = price(id, previous.key);
    return now && before ? [{ id, now, before, percent: Math.round((now - before) / before * 100) }] : [];
  }).sort((a, b) => b.percent - a.percent);
  const names = new Map((await Item.findAll({ where: { id: within(changes.map(row => row.id)) }, attributes: ['id', 'name'], raw: true })).map(row => [row.id, row.name]));
  const orderItems = await FoodOrderItem.findAll({ where: { food_order_id: within(orders.filter(row => day(row.requested_time).startsWith(current.key)).map(row => row.id)) }, raw: true });
  const byItem = [...sumBy(orderItems, row => row.food_name_snapshot || 'Unnamed item', row => row.subtotal)].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const monthly = map => months.flatMap(month => map.get(month.key) ? [bar(month.label, map.get(month.key), money(map.get(month.key)))] : []);
  const rise = changes[0]?.percent > 0 ? changes[0] : null;
  return {
    metrics: [
      metric('Food spend', money(spend.get(current.key)), current.label),
      metric('Additional food sales', money(sales.get(current.key)), current.label),
      metric('Biggest price rise', rise ? `${rise.percent}%` : '—', rise ? names.get(rise.id) || 'Item' : `No rise since ${previous.label}`, rise ? 'warning' : 'neutral'),
    ],
    panels: [
      bars('Food spend by month', monthly(spend), 'No consumption recorded yet.'),
      bars('Cost per plate by month', months.flatMap(month => people.get(month.key)
        ? [bar(month.label, mealCost.get(month.key) / people.get(month.key), `₹${(mealCost.get(month.key) / people.get(month.key)).toFixed(2)}`)] : []), 'No served meals recorded yet.'),
      bars('Additional food sales by item', byItem.map(([label, value]) => bar(label, value, money(value))), 'No additional food orders this month.'),
      table('Price changes', [column('item', 'Item'), column('before', previous.label, true), column('now', current.label, true), column('change', 'Change', true)],
        changes.map(row => ({ id: row.id, item: names.get(row.id) || `Item ${row.id}`, before: { text: `₹${row.before.toFixed(2)}`, sort: row.before },
          now: { text: `₹${row.now.toFixed(2)}`, sort: row.now },
          change: { ...status(`${row.percent > 0 ? '+' : ''}${row.percent}%`, row.percent > 10 ? 'warning' : 'neutral'), sort: row.percent } })),
        'Price changes appear once an item is bought in both months.', { wide: true }),
    ],
  };
}
