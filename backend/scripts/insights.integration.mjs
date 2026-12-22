// Runs every insight page against a throwaway database, then drops it. Never touches DB_NAME.
import 'dotenv/config';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';

const name = `insights_smoke_${Date.now()}`;
const server = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD });
await server.query(`CREATE DATABASE \`${name}\``);
process.env.DB_NAME = name;
let sequelize;
try {
  ({ default: sequelize } = await import('../config/database.js'));
  const m = await import('../models/index.js');
  const { ExitRequest } = await import('../models/exitRequest.js');
  await import('../models/exitNotices.js');
  await import('../models/notifications.js');
  const fees = await import('../services/feeDues.js');
  const staff = await import('../services/staffInsights.js');
  const people = await import('../services/peopleInsights.js');
  m.initAssociations();
  await sequelize.sync();

  const role = {};
  for (const roleName of ['Admin', 'Warden', 'Associate Warden', 'Student', 'Parent', 'Tutor', 'Security', 'Mess']) role[roleName] = (await m.Role.create({ roleName })).roleId;
  const hostel = await m.Hostel.create({ name: 'Smoke A', capacity: 10 });
  const other = await m.Hostel.create({ name: 'Smoke B', capacity: 10 });
  const user = (userName, roleName, extra = {}) => m.User.create({ userName, password: 'x', roleId: role[roleName], status: true, ...extra });
  const student = await user('Asha', 'Student', { roll_number: 'S1', hostel_id: hostel.id });
  const outsider = await user('Bala', 'Student', { roll_number: 'S2', hostel_id: other.id });
  const warden = await user('Warden One', 'Warden', { hostel_id: hostel.id });
  const parent = await user('Parent One', 'Parent');
  await m.ParentStudent.create({ parent_id: parent.userId, student_id: student.userId });
  const roomType = await m.RoomType.create({ name: 'Double', capacity: 2, hostel_id: hostel.id });
  const room = await m.HostelRoom.create({ hostel_id: hostel.id, room_type_id: roomType.id, room_number: '101', occupancy_count: 1 });
  await m.RoomAvailabilityLog.create({ room_id: room.id, hostel_id: hostel.id, availability: 'unavailable', reason: 'Leak', changed_by: warden.userId });
  await m.MessBill.create({ student_id: student.userId, hostel_id: hostel.id, month: 10, year: 2026, amount: 1000, due_date: new Date('2026-11-07'), billing_breakdown: { workflow_version: 2 } });
  const charge = (student_id, hostel_id, month, amount) => m.StudentFee.create({ student_id, hostel_id, month, year: 2026, amount, fee_type: 'bed_charge', issued_by: warden.userId, issue_date: new Date('2026-09-01') });
  await charge(student.userId, hostel.id, 10, 200); // already inside the October bill
  await charge(student.userId, hostel.id, 9, 50);
  await charge(outsider.userId, other.id, 9, 75);
  const job = await m.HostelMaintenance.create({ hostel_id: hostel.id, room_id: room.id, issue_type: 'Plumbing', description: 'Tap', reported_by: warden.userId });
  const guest = await m.Guest.create({ name: 'Visitor', hostel_id: hostel.id, check_in_date: new Date() });
  await ExitRequest.create({ student_id: student.userId, hostel_id: hostel.id, status: 'Pending', trip: { depart: '2026-12-20T10:00', returnAt: '2026-12-21T18:00' },
    items: [{ name: 'Checkout', status: 'Pending', current: ['Warden'] }], history: [] });
  await m.Complaint.create({ student_id: student.userId, subject: 'Fan', description: 'Broken', category: 'room' });

  const req = (who, roleName, extra = {}) => ({ user: { userId: who.userId, role: roleName, hostel_id: who.hostel_id, hostelId: who.hostel_id, roll_number: who.roll_number }, query: {}, params: {}, body: {}, ...extra });
  const asWarden = req(warden, 'warden');
  const asAdmin = req({ userId: 0 }, 'admin');

  const wardenFees = await staff.feesPage(asWarden);
  assert.equal(wardenFees.metrics[0].value, '₹1,050', 'bill plus the September charge, own hostel only');
  assert.equal((await staff.feesPage(asAdmin)).metrics[0].value, '₹1,125');
  await assert.rejects(staff.remindFees({ ...asWarden, body: { studentIds: [outsider.userId] } }), /No unpaid fees/);
  assert.match((await staff.remindFees({ ...asWarden, body: { studentIds: [student.userId] } })).message, /1 resident/);
  assert.match((await staff.remindFees({ ...asWarden, body: { overdue: true } })).message, /Already reminded/);
  assert.equal(await m.InAppNotification.count({ where: { user_id: [student.userId, parent.userId] } }) >= 2, true);
  await fees.saveReminderSettings({ enabled: true, notify_parents: true, days_before: 3, repeat_days: 7, grace_days: 15 }, 0);
  assert.equal((await fees.runAutoFeeReminders()).sent, 1, 'only the resident not yet reminded');
  assert.equal((await fees.runAutoFeeReminders()).sent, 0);

  const today = await staff.todayPage(asWarden);
  assert.equal(today.metrics[0].value, '1');
  assert.equal((await staff.maintenancePage(asWarden)).panels[0].rows.length, 1);
  await assert.rejects(staff.completeMaintenance({ ...req(outsider, 'warden'), params: { id: job.id } }), /not open in your hostel/);
  await staff.completeMaintenance({ ...asWarden, params: { id: job.id } });
  assert.equal((await staff.roomHistoryPage(asWarden)).panels[0].rows.length, 1);
  assert.ok((await staff.systemHealthPage(asAdmin)).panels[0].rows.length);
  assert.ok((await staff.dataQualityPage(asAdmin)).panels[2].rows.length);

  const asStudent = req(student, 'student');
  assert.equal((await people.myRequestsPage(asStudent)).panels[0].items.length, 2);
  assert.ok((await people.feeLedgerPage(asStudent)).panels[1].rows.length);
  const asParent = req(parent, 'parent');
  assert.ok((await people.parentAttendancePage(asParent)).metrics.length);
  assert.ok((await people.parentFeesPage(asParent)).panels[1].rows.length);
  assert.ok((await people.parentContactsPage(asParent)).panels[0].rows.length);
  await assert.rejects(people.parentFeesPage({ ...asParent, query: { studentId: outsider.userId } }), /not linked/);
  const asTutor = req(parent, 'tutor');
  await people.tutorHostellersPage(asTutor);
  await people.tutorHistoryPage(asTutor);
  const asSecurity = req({ userId: 0 }, 'security');
  await people.movementPage(asSecurity);
  assert.equal((await people.guestRegisterPage(asSecurity)).panels[0].rows.length, 1);
  await people.checkoutGuest({ ...asSecurity, params: { id: guest.id } });
  const asMess = req({ userId: 0, hostel_id: hostel.id }, 'mess');
  await people.planActualPage(asMess);
  await people.costTrendsPage(asMess);

  // Associate Warden needs an IMS-style enrollment to have any scope.
  const session = await m.Session.create({ name: 'Batch', hostel_id: hostel.id, start_date: new Date('2026-06-01'), end_date: new Date('2030-05-31') });
  await m.Enrollment.create({ student_id: student.userId, hostel_id: hostel.id, session_id: session.id, college: 'nec', status: 'active' });
  const associate = await user('Associate', 'Associate Warden');
  const asAssociate = { user: { userId: associate.userId, role: 'associate_warden', oversight_scope: { colleges: ['nec'], hostelIds: [hostel.id] } }, query: {}, params: {}, body: {} };
  assert.equal((await staff.feesPage(asAssociate)).metrics[0].value, '₹1,050');
  await sequelize.query('UPDATE tbl_complaint SET createdAt = NOW() - INTERVAL 2 DAY');
  await sequelize.query('UPDATE tbl_exitrequests SET createdAt = NOW() - INTERVAL 2 DAY');
  const pending = await staff.pendingPage(asAssociate);
  assert.equal(pending.panels[0].rows.length, 1);
  assert.equal(pending.panels[1].rows.length, 1);
  await staff.remindPending({ ...asAssociate, body: pending.panels[0].rows[0].actions[0].body });
  const assign = pending.panels[1].rows[0].actions[0];
  await assert.rejects(staff.assignComplaint({ ...asAssociate, body: { ...assign.body, userId: parent.userId } }), /warden of that hostel/);
  await staff.assignComplaint({ ...asAssociate, body: { ...assign.body, userId: warden.userId } });

  console.log('Insight pages: all checks passed.');
} finally {
  await sequelize?.close();
  await server.query(`DROP DATABASE \`${name}\``);
  await server.end();
}
