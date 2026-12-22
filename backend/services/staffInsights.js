// Fees, Warden, Associate Warden and Admin insight pages.
import { Op } from 'sequelize';
import sequelize from '../config/database.js';
import {
  Attendance, Complaint, ComplaintEvent, DayReductionRequest, Hostel, HostelMaintenance, HostelRoom, InventoryHostel,
  Outpass, ParentStudent, RoomAllotment, RoomAvailabilityLog, RoomRequest, RoomType, Suspension, User, WorkflowApprovalStep,
} from '../models/index.js';
import { ExitRequest } from '../models/exitRequest.js';
import { ExitNoticeDelivery } from '../models/exitNotices.js';
import { FeeReminderLog } from '../models/feeReminders.js';
import { getHostelId } from '../controllers/wardenController.js';
import { loadScope, residents } from '../routes/oversight.js';
import { deliverNotifications } from './notificationService.js';
import { duesByStudent, residentUsers, sendFeeReminders } from './feeDues.js';
import {
  addDays, amount, bar, bars, column, countBy, dateCell, dateTimeCell, day, daysBetween, fail, lastMonths, metric, money,
  person, plural, showDate, status, sum, sumBy, table, today,
} from './insightFormat.js';

const within = values => ({ [Op.in]: values });
const open = ['submitted', 'in_progress'];
const title = value => String(value || '').replace(/_/g, ' ').replace(/^./, char => char.toUpperCase());
const hostelNames = async ids => new Map((await Hostel.findAll({ where: { id: within(ids) }, attributes: ['id', 'name'], raw: true }))
  .map(row => [row.id, row.name]));
const usersById = async ids => new Map((await User.findAll({ where: { userId: within([...new Set(ids.filter(Boolean))]) },
  attributes: ['userId', 'userName', 'roll_number', 'hostel_id'] })).map(row => [row.userId, row]));
const who = (users, id) => person(users.get(id)?.userName, users.get(id)?.roll_number);

// The hostels this request may read. Never widened by anything the caller sends.
export async function hostelScope(req) {
  if (req.user.role === 'associate_warden') {
    const scope = await loadScope(req.user);
    return { ids: scope.hostels.map(row => row.id), scope };
  }
  if (req.user.role === 'warden') {
    const id = Number(getHostelId(req.user));
    if (!id) throw fail('Ask Admin to assign your hostel.', 403);
    return { ids: [id] };
  }
  const selected = Number(req.staffWorkspace?.hostel?.id);
  if (selected) return { ids: [selected] };
  return { ids: (await Hostel.findAll({ where: { is_active: true }, attributes: ['id'], raw: true })).map(row => row.id) };
}

async function feeAccounts(req) {
  const { ids, scope } = await hostelScope(req);
  let students = await residentUsers(ids);
  if (scope) {
    const allowed = new Set((await residents(scope)).map(row => row.id));
    students = students.filter(student => allowed.has(student.userId));
  }
  return { ids, rows: await duesByStudent(students) };
}

export async function feesPage(req) {
  const { ids, rows } = await feeAccounts(req);
  const names = await hostelNames(ids);
  const now = today();
  const items = rows.flatMap(row => row.items);
  const overdue = items.filter(item => item.due < now);
  const week = items.filter(item => item.due >= now && item.due <= addDays(now, 7));
  const reminded = new Map();
  for (const log of await FeeReminderLog.findAll({ where: { student_id: within(rows.map(row => row.student.userId)) },
    order: [['sent_on', 'ASC']], raw: true })) reminded.set(log.student_id, log.sent_on);
  const byHostel = sumBy(rows, row => row.student.hostel_id, row => row.total);
  const ages = [['1 to 30 days', 1, 30], ['31 to 60 days', 31, 60], ['61 to 90 days', 61, 90], ['Over 90 days', 91, Infinity]];
  return {
    metrics: [
      metric('Total due', money(sum(items, item => item.amount)), plural(rows.length, 'resident')),
      metric('Overdue', money(sum(overdue, item => item.amount)), plural(rows.filter(row => row.overdue > 0).length, 'resident'), overdue.length ? 'danger' : 'neutral'),
      metric('Due in 7 days', money(sum(week, item => item.amount)), plural(week.length, 'payment'), week.length ? 'warning' : 'neutral'),
    ],
    panels: [
      bars('Due by hostel', [...byHostel].map(([id, value]) => bar(names.get(id) || 'Unknown', value, money(value))), 'No unpaid fees.'),
      bars('Age of overdue amount', overdue.length ? ages.map(([label, from, to]) => {
        const value = sum(overdue.filter(item => { const age = daysBetween(item.due, now); return age >= from && age <= to; }), item => item.amount);
        return bar(label, value, money(value));
      }) : [], 'Nothing is overdue.'),
      table('Unpaid accounts', [column('resident', 'Resident'), column('hostel', 'Hostel'), column('total', 'Due', true),
        column('overdue', 'Overdue', true), column('since', 'Overdue since'), column('reminded', 'Last reminded')],
      rows.map(row => ({
        id: row.student.userId,
        resident: person(row.student.userName, row.student.roll_number),
        hostel: names.get(row.student.hostel_id) || '—',
        total: amount(row.total), overdue: amount(row.overdue),
        since: row.oldest ? dateCell(row.oldest) : status('Not overdue'),
        reminded: dateCell(reminded.get(row.student.userId)),
        actions: reminded.get(row.student.userId) === now ? []
          : [{ label: 'Remind', url: '/insights/fees/remind', body: { studentIds: [row.student.userId] } }],
      })), 'No unpaid fees.', { wide: true,
        action: rows.some(row => row.overdue > 0) ? { label: 'Remind all overdue', url: '/insights/fees/remind', body: { overdue: true },
          confirm: 'Send a reminder to every resident with an overdue amount, and to linked parents if parent copies are on?' } : null }),
    ],
  };
}

export async function remindFees(req) {
  const { rows } = await feeAccounts(req);
  const { studentIds, overdue } = req.body || {};
  if (!overdue && !(Array.isArray(studentIds) && studentIds.length && studentIds.every(Number.isSafeInteger))) throw fail('Choose who to remind.');
  const chosen = overdue ? rows.filter(row => row.overdue > 0) : rows.filter(row => studentIds.includes(row.student.userId));
  if (!chosen.length) throw fail('No unpaid fees for that resident in your hostels.', 404);
  const result = await sendFeeReminders(chosen, { actorId: req.user.userId });
  return { message: result.sent ? `Reminder sent to ${plural(result.sent, 'resident')}.` : 'Already reminded today.' };
}

/* ---------- Associate Warden: waiting more than 24 hours ---------- */

async function pendingRecords(req) {
  const { ids, scope } = await hostelScope(req);
  const studentIds = (await residents(scope)).map(row => row.id);
  const before = new Date(Date.now() - 86400000);
  const where = { student_id: within(studentIds), createdAt: { [Op.lt]: before } };
  const [reductions, rooms, outpasses, exits, complaints] = await Promise.all([
    DayReductionRequest.findAll({ where: { ...where, status: 'pending_admin' }, raw: true }),
    RoomRequest.findAll({ where: { ...where, status: 'pending' }, raw: true }),
    Outpass.findAll({ where: { ...where, status: 'pending' }, raw: true }),
    ExitRequest.findAll({ where: { ...where, status: 'Pending' } }),
    Complaint.findAll({ where: { ...where, status: within(open), assigned_to: null }, order: [['createdAt', 'ASC']], raw: true }),
  ]);
  const steps = await WorkflowApprovalStep.findAll({ where: { status: 'pending',
    [Op.or]: [{ entity_type: 'reduction', entity_id: within(reductions.map(row => row.id)) },
      { entity_type: 'outpass', entity_id: within(outpasses.map(row => row.id)) }] }, order: [['stage_order', 'ASC']], raw: true });
  const stage = (type, id) => steps.find(step => step.entity_type === type && step.entity_id === id)?.stage || 'warden';
  const approvals = [
    ...reductions.map(row => ({ type: 'reduction', label: 'Mess reduction', row, waiting: [stage('reduction', row.id)] })),
    ...outpasses.map(row => ({ type: 'outpass', label: 'Gate pass', row, waiting: [stage('outpass', row.id)] })),
    ...rooms.map(row => ({ type: 'room', label: 'Room change', row, waiting: ['warden'] })),
    ...exits.map(row => ({ type: 'exit', label: 'Hostel exit', row,
      waiting: [...new Set((row.items || []).filter(item => item.status === 'Pending').flatMap(item => item.current || []))]
        .map(role => role.toLowerCase()) })),
  ].sort((a, b) => a.row.createdAt - b.row.createdAt);
  return { ids, approvals, complaints };
}

const age = date => { const hours = Math.floor((Date.now() - new Date(date)) / 3600000);
  return { text: hours < 48 ? `${hours} hours` : `${Math.floor(hours / 24)} days`, sort: hours }; };
const staffWithRole = async (role, hostelId) => (await User.findAll({
  where: { status: true, ...(hostelId ? { hostel_id: hostelId } : {}) }, attributes: ['userId', 'userName'],
  include: [{ association: 'role', attributes: [], required: true, where: { roleName: role } }],
}));

export async function pendingPage(req) {
  const { ids, approvals, complaints } = await pendingRecords(req);
  const users = await usersById([...approvals.map(item => item.row.student_id), ...complaints.map(row => row.student_id)]);
  const names = await hostelNames(ids);
  const wardens = new Map(await Promise.all(ids.map(async id => [id, await staffWithRole('Warden', id)])));
  return {
    metrics: [
      metric('Approvals waiting', String(approvals.length), 'More than 24 hours', approvals.length ? 'warning' : 'neutral'),
      metric('Unassigned complaints', String(complaints.length), 'More than 24 hours', complaints.length ? 'warning' : 'neutral'),
    ],
    panels: [
      table('Approvals', [column('resident', 'Resident'), column('type', 'Request'), column('hostel', 'Hostel'),
        column('waitingOn', 'Waiting on'), column('age', 'Waiting', true)],
      approvals.map(item => ({
        id: `${item.type}-${item.row.id}`, resident: who(users, item.row.student_id), type: item.label,
        hostel: names.get(item.row.hostel_id) || '—', waitingOn: item.waiting.map(title).join(', ') || '—', age: age(item.row.createdAt),
        actions: [{ label: 'Send reminder', url: '/insights/pending/remind', body: { type: item.type, id: item.row.id } }],
      })), 'Nothing has been waiting more than 24 hours.', { wide: true }),
      table('Unassigned complaints', [column('resident', 'Resident'), column('subject', 'Complaint'), column('category', 'Category'),
        column('hostel', 'Hostel'), column('age', 'Open', true)],
      complaints.map(row => {
        const hostelId = users.get(row.student_id)?.hostel_id;
        const options = (wardens.get(hostelId) || []).map(user => ({ value: user.userId, label: user.userName }));
        return { id: row.id, resident: who(users, row.student_id), subject: row.subject, category: title(row.category),
          hostel: names.get(hostelId) || '—', age: age(row.createdAt),
          actions: options.length ? [{ label: 'Assign', url: '/insights/pending/assign', body: { complaintId: row.id },
            select: { name: 'userId', label: 'Assign to', options } }] : [] };
      }), 'No unassigned complaints.', { wide: true }),
    ],
  };
}

export async function remindPending(req) {
  const { approvals } = await pendingRecords(req);
  const item = approvals.find(entry => entry.type === req.body?.type && entry.row.id === req.body?.id);
  if (!item) throw fail('This request is no longer waiting.', 404);
  const student = await User.findByPk(item.row.student_id, { attributes: ['userName'] });
  let recipients = [];
  if (item.waiting.includes('parent')) recipients = (await ParentStudent.findAll({ where: { student_id: item.row.student_id }, raw: true })).map(row => row.parent_id);
  if (item.waiting.includes('admin')) recipients.push(...(await staffWithRole('Admin')).map(row => row.userId));
  // Tutors come from IMS and have no account to notify, so the hostel warden follows up.
  if (!recipients.length || item.waiting.some(role => ['warden', 'tutor'].includes(role))) {
    recipients.push(...(await staffWithRole('Warden', item.row.hostel_id)).map(row => row.userId));
  }
  if (!recipients.length) throw fail('No account is available to remind.', 409);
  await sequelize.transaction(transaction => deliverNotifications(recipients.map(userId => ({
    userId, eventKey: `pending-reminder:${item.type}:${item.row.id}:${today()}`, type: 'approval', push: true,
    title: 'Approval waiting', message: `${item.label} for ${student?.userName || 'a resident'} has been waiting since ${showDate(day(item.row.createdAt))}.`,
  })), transaction));
  return { message: 'Reminder sent. Only one reminder a day is delivered for each request.' };
}

export async function assignComplaint(req) {
  const { complaints } = await pendingRecords(req);
  const complaint = complaints.find(row => row.id === req.body?.complaintId);
  if (!complaint) throw fail('This complaint is no longer unassigned.', 404);
  const student = await User.findByPk(complaint.student_id, { attributes: ['hostel_id'] });
  const warden = (await staffWithRole('Warden', student.hostel_id)).find(user => user.userId === Number(req.body.userId));
  if (!warden) throw fail('Choose a warden of that hostel.');
  await sequelize.transaction(async transaction => {
    const [changed] = await Complaint.update({ assigned_to: warden.userId }, { where: { id: complaint.id, assigned_to: null }, transaction });
    if (!changed) throw fail('This complaint is no longer unassigned.', 409);
    await ComplaintEvent.create({ complaint_id: complaint.id, actor_id: req.user.userId, status: complaint.status,
      note: `Assigned to ${warden.userName}` }, { transaction });
    await deliverNotifications([{ userId: warden.userId, eventKey: `complaint-assigned:${complaint.id}:${warden.userId}`,
      type: 'complaint', push: true, title: 'Complaint assigned to you', message: complaint.subject }], transaction);
  });
  return { message: `Assigned to ${warden.userName}.` };
}

/* ---------- Warden ---------- */

export async function todayPage(req) {
  const { ids } = await hostelScope(req);
  const students = await residentUsers(ids);
  const studentIds = students.map(row => row.userId);
  const [rooms, suspensions, exits, passes, complaints] = await Promise.all([
    HostelRoom.findAll({ where: { hostel_id: within(ids), is_active: true, room_category: 'student' }, include: [{ model: RoomType, attributes: ['name', 'capacity'] }] }),
    Suspension.count({ where: { student_id: within(studentIds), status: 'active' } }),
    ExitRequest.findAll({ where: { hostel_id: within(ids), status: within(['Currently outside', 'Overdue']) } }),
    Outpass.findAll({ where: { hostel_id: within(ids), status: within(['outside', 'late_return']), return_time: null }, raw: true }),
    Complaint.findAll({ where: { student_id: within(studentIds), status: within(open) }, raw: true }),
  ]);
  const now = today();
  const available = rooms.filter(room => room.availability === 'available');
  const vacant = room => Math.max(0, (room.RoomType?.capacity || 0) - room.occupancy_count);
  const due = [
    ...exits.map(row => ({ id: `exit-${row.id}`, student_id: row.student_id, back: `${row.trip.returnAt}:00+05:30` })),
    ...passes.map(row => ({ id: `pass-${row.id}`, student_id: row.student_id, back: row.to_date })),
  ].filter(row => day(row.back) === now);
  const users = await usersById(due.map(row => row.student_id));
  const ages = countBy(complaints, row => { const days = daysBetween(day(row.createdAt), now); return days <= 2 ? 'Up to 2 days' : days <= 7 ? '3 to 7 days' : 'Over 7 days'; });
  const byType = sumBy(available, room => room.RoomType?.name || 'Unknown', vacant);
  return {
    metrics: [
      metric('Vacant beds', String(sum(available, vacant)), plural(available.filter(room => vacant(room) > 0).length, 'room')),
      metric('Rooms under repair', String(rooms.length - available.length), 'Marked unavailable', rooms.length > available.length ? 'warning' : 'neutral'),
      metric('Active suspensions', String(suspensions), 'Residents'),
      metric('Expected back today', String(due.length), 'Still outside'),
    ],
    panels: [
      bars('Vacant beds by room type', [...byType].map(([label, value]) => bar(label, value)), 'No student rooms are set up.'),
      bars('Open complaints by category', [...countBy(complaints, row => title(row.category))].map(([label, value]) => bar(label, value)), 'No open complaints.'),
      bars('Open complaints by age', complaints.length ? ['Up to 2 days', '3 to 7 days', 'Over 7 days'].map(label => bar(label, ages.get(label) || 0)) : [], 'No open complaints.'),
      table('Due back today', [column('resident', 'Resident'), column('back', 'Expected')],
        due.map(row => ({ id: row.id, resident: who(users, row.student_id), back: dateTimeCell(row.back) })), 'No one is due back today.'),
    ],
  };
}

export async function maintenancePage(req) {
  const { ids } = await hostelScope(req);
  const jobs = await HostelMaintenance.findAll({ where: { hostel_id: within(ids), status: { [Op.ne]: 'cancelled' } }, order: [['createdAt', 'DESC']], limit: 500, raw: true });
  const rooms = new Map((await HostelRoom.findAll({ where: { id: within(jobs.map(row => row.room_id).filter(Boolean)) }, attributes: ['id', 'room_number'], raw: true }))
    .map(row => [row.id, row.room_number]));
  const month = today().slice(0, 7);
  const done = jobs.filter(row => row.status === 'completed' && day(row.completion_date)?.startsWith(month));
  const tones = { reported: 'warning', in_progress: 'neutral', completed: 'clear' };
  return {
    metrics: [
      metric('Reported', String(jobs.filter(row => row.status === 'reported').length), 'Not started', jobs.some(row => row.status === 'reported') ? 'warning' : 'neutral'),
      metric('In progress', String(jobs.filter(row => row.status === 'in_progress').length), 'Being worked on'),
      metric('Done this month', String(done.length), 'Jobs completed'),
      metric('Spent this month', money(sum(done, row => row.cost)), 'On completed jobs'),
    ],
    panels: [table('Jobs', [column('job', 'Job'), column('room', 'Room'), column('priority', 'Priority'), column('reported', 'Reported'),
      column('state', 'Status'), column('cost', 'Cost', true)],
    jobs.map(row => ({
      id: row.id, job: person(row.issue_type, row.description), room: rooms.get(row.room_id) || '—', priority: title(row.priority),
      reported: dateCell(row.createdAt), state: status(title(row.status), tones[row.status]), cost: amount(row.cost),
      actions: row.status === 'completed' ? [] : [{ label: 'Mark done', url: `/insights/warden/maintenance/${row.id}/done`,
        confirm: `Mark "${row.issue_type}" as done?` }],
    })), 'No maintenance jobs recorded.', { wide: true })],
  };
}

export async function completeMaintenance(req) {
  const { ids } = await hostelScope(req);
  const [changed] = await HostelMaintenance.update({ status: 'completed', completion_date: new Date() },
    { where: { id: Number(req.params.id) || 0, hostel_id: within(ids), status: within(['reported', 'in_progress']) } });
  if (!changed) throw fail('This job is not open in your hostel.', 404);
  return { message: 'Job marked done.' };
}

export async function roomHistoryPage(req) {
  const { ids } = await hostelScope(req);
  const logs = await RoomAvailabilityLog.findAll({ where: { hostel_id: within(ids) }, order: [['createdAt', 'ASC'], ['id', 'ASC']], raw: true });
  const [rooms, users] = await Promise.all([
    HostelRoom.findAll({ where: { hostel_id: within(ids) }, attributes: ['id', 'room_number', 'availability'], raw: true }),
    usersById(logs.map(row => row.changed_by)),
  ]);
  const numbers = new Map(rooms.map(row => [row.id, row.room_number]));
  const openSpells = new Map();
  const spells = [];
  for (const log of logs) {
    if (log.availability === 'unavailable' && !openSpells.has(log.room_id)) {
      const spell = { id: log.id, room_id: log.room_id, from: log.createdAt, to: null, reason: log.reason, by: log.changed_by };
      openSpells.set(log.room_id, spell); spells.push(spell);
    } else if (log.availability === 'available' && openSpells.has(log.room_id)) {
      openSpells.get(log.room_id).to = log.createdAt; openSpells.delete(log.room_id);
    }
  }
  const closed = spells.filter(spell => spell.to);
  const average = closed.length ? sum(closed, spell => daysBetween(day(spell.from), day(spell.to))) / closed.length : null;
  const since = `${lastMonths(6)[0].key}-01`;
  return {
    metrics: [
      metric('Rooms out of use', String(rooms.filter(room => room.availability === 'unavailable').length), 'Right now'),
      metric('Average time out', average === null ? '—' : plural(Math.round(average), 'day'), closed.length ? `${plural(closed.length, 'closed spell')}` : 'No room has returned yet'),
      metric('Changes', String(logs.filter(row => day(row.createdAt) >= since).length), 'Last 6 months'),
    ],
    panels: [table('History', [column('room', 'Room'), column('from', 'Taken out'), column('to', 'Back in use'), column('reason', 'Reason'), column('by', 'By')],
      spells.reverse().map(spell => ({ id: spell.id, room: numbers.get(spell.room_id) || '—', from: dateCell(spell.from),
        to: spell.to ? dateCell(spell.to) : status('Still out', 'warning'), reason: spell.reason || '—', by: users.get(spell.by)?.userName || '—' })),
      'No room has been taken out of use.', { wide: true })],
  };
}

/* ---------- Admin ---------- */

export async function systemHealthPage() {
  const hostels = await Hostel.findAll({ where: { is_active: true }, attributes: ['id', 'name'], order: [['name', 'ASC']], raw: true });
  const month = lastMonths(1)[0];
  const [failed, pools, rooms, wardens, jobs] = await Promise.all([
    ExitNoticeDelivery.count({ where: { state: 'failed' } }),
    InventoryHostel.findAll({ raw: true }),
    HostelRoom.findAll({ where: { is_active: true }, attributes: ['hostel_id'], raw: true }),
    staffWithRoleHostels('Warden'),
    HostelMaintenance.findAll({ where: { status: 'completed', completion_date: { [Op.gte]: new Date(`${month.key}-01T00:00:00+05:30`) } }, raw: true }),
  ]);
  const gaps = hostels.flatMap(hostel => [
    !pools.some(row => row.hostel_id === hostel.id) && { issue: 'No mess inventory assigned', to: '/manage-inventories' },
    !wardens.has(hostel.id) && { issue: 'No active warden account', to: '/create-user' },
    !rooms.some(row => row.hostel_id === hostel.id) && { issue: 'No rooms set up', to: '/room-management' },
  ].filter(Boolean).map((gap, index) => ({ id: `${hostel.id}-${index}`, hostel: hostel.name, issue: gap.issue,
    actions: [{ label: 'Open', to: gap.to }] })));
  const spent = sumBy(jobs, row => row.hostel_id, row => row.cost);
  return {
    metrics: [
      metric('Undelivered notices', String(failed), 'Exit notices that failed to send', failed ? 'danger' : 'neutral'),
      metric('Setup gaps', String(gaps.length), plural(new Set(gaps.map(row => row.hostel)).size, 'hostel'), gaps.length ? 'warning' : 'neutral'),
      metric('Maintenance spend', money(sum(jobs, row => row.cost)), month.label),
    ],
    panels: [
      table('Needs action', [column('hostel', 'Hostel'), column('issue', 'What is missing')], gaps, 'Every hostel is set up.', { wide: true }),
      bars('Maintenance cost this month', hostels.filter(row => spent.get(row.id)).map(row => bar(row.name, spent.get(row.id), money(spent.get(row.id)))), 'No maintenance cost recorded this month.'),
    ],
  };
}

async function staffWithRoleHostels(role) {
  const users = await User.findAll({ where: { status: true }, attributes: ['hostel_id'],
    include: [{ association: 'role', attributes: [], required: true, where: { roleName: role } }] });
  return new Set(users.map(user => user.hostel_id));
}

export async function dataQualityPage(req) {
  const { ids } = await hostelScope(req);
  const names = await hostelNames(ids);
  const students = (await residentUsers(ids)).filter(user => user.resident_type !== 'staff');
  const studentIds = students.map(row => row.userId);
  const [allotments, parents, marked] = await Promise.all([
    RoomAllotment.findAll({ where: { student_id: within(studentIds), is_active: true }, attributes: ['student_id'], raw: true }),
    ParentStudent.findAll({ where: { student_id: within(studentIds) }, attributes: ['student_id'], raw: true }),
    Attendance.findAll({ where: { student_id: within(studentIds), date: today(), is_monthly: false }, attributes: ['student_id'], raw: true }),
  ]);
  const has = rows => new Set(rows.map(row => row.student_id));
  const room = has(allotments), parent = has(parents), attendance = has(marked);
  const records = students.map(student => ({ student, missing: [
    !room.has(student.userId) && 'No room', !parent.has(student.userId) && 'No parent link', !student.department_name && 'No department',
  ].filter(Boolean) })).filter(row => row.missing.length);
  const unmarked = students.filter(student => !attendance.has(student.userId));
  const count = text => records.filter(row => row.missing.includes(text)).length;
  const byHostel = values => [...countBy(values, value => value.hostel_id)].map(([id, value]) => bar(names.get(id) || 'Unknown', value));
  const tone = value => value ? 'warning' : 'neutral';
  return {
    metrics: [
      metric('No room', String(count('No room')), 'Residents', tone(count('No room'))),
      metric('No parent link', String(count('No parent link')), 'Residents', tone(count('No parent link'))),
      metric('No department', String(count('No department')), 'Residents', tone(count('No department'))),
      metric('Attendance unmarked', String(unmarked.length), 'Today', tone(unmarked.length)),
    ],
    panels: [
      bars('Records to fix by hostel', byHostel(records.map(row => row.student)), 'Every record is complete.'),
      bars('Attendance unmarked today by hostel', byHostel(unmarked), 'Attendance is marked for everyone.'),
      table('Records to fix', [column('resident', 'Resident'), column('hostel', 'Hostel'), column('missing', 'Missing')],
        records.map(row => ({ id: row.student.userId, resident: person(row.student.userName, row.student.roll_number),
          hostel: names.get(row.student.hostel_id) || '—', missing: row.missing.join(', '), actions: [{ label: 'Open', to: '/students' }] })),
        'Every record is complete.', { wide: true }),
    ],
  };
}
