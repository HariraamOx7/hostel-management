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
  const P = await import('../models/procurement.js');
  const { procurementInsightsPage } = await import('../services/procurementInsights.js');
  const { PermissionPolicy } = await import('../models/permissions.js');
  const { readPermissionPolicy, ensurePermissionPolicy } = await import('../services/permissions.js');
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

  // A saved grant for an opt-in screen must survive reading the policy back.
  await ensurePermissionPolicy();
  const policy = await PermissionPolicy.findByPk(1);
  const grants = structuredClone(policy.grants);
  grants.principal['procurement-insights'] = ['view'];
  await policy.update({ grants });
  const read = await readPermissionPolicy();
  assert.deepEqual(read.grants.principal['procurement-insights'], ['view']);
  assert.deepEqual(read.grants.associate_warden['procurement-insights'], []);

  // One requirement taken all the way to payment: ordered 10, estimate 60, bought at 50, delivered a day late.
  const empty = await procurementInsightsPage(asAdmin);
  assert.equal(empty.metrics[0].value, '—');
  const at = date => new Date(`2026-${date}T06:00:00+05:30`);
  const actor = warden.userId;
  const inventory = await m.Inventory.create({ name: 'Smoke store' });
  await m.InventoryHostel.create({ inventory_id: inventory.id, hostel_id: hostel.id });
  const uom = await m.UOM.create({ name: 'Kilogram', abbreviation: 'kg', type: 'weight' });
  const category = await m.ItemCategory.create({ name: 'Grain' });
  const item = await m.Item.create({ name: 'Rice', category_id: category.id, unit_id: uom.id });
  const supplier = await m.Supplier.create({ name: 'Smoke Traders', supplier_type: 'groceries' });
  const store = await m.Store.create({ name: 'Smoke Traders' });
  const key = n => ({ submission_key: `k${n}`, payload_hash: 'h'.repeat(64) });
  const period = await P.ProcurementPeriod.create({ inventory_id: inventory.id, name: 'Nov', target_month: '2026-11-01', opens_at: at('10-01'), closes_at: at('10-05'), created_by: actor });
  const request = await P.ProcurementRequest.create({ code: 'REQ-1', inventory_id: inventory.id, period_id: period.id, requested_by: actor, status: 'approved', submitted_at: at('10-01') });
  const requestLine = await P.ProcurementRequestLine.create({ request_id: request.id, item_id: item.id, unit_id: uom.id, item_name: 'Rice', unit: 'kg', quantity: 10, estimated_unit_price: 60 });
  await P.ProcurementDecision.create({ request_id: request.id, decision: 'approved', decided_by: actor, createdAt: at('10-03') });
  const round = await P.ProcurementRound.create({ code: 'RND-1', target_month: '2026-11-01', status: 'awarded', opens_at: at('10-04'), closes_at: at('10-08'), created_by: actor });
  await P.ProcurementRoundRequest.create({ round_id: round.id, request_id: request.id });
  const roundLine = await P.ProcurementRoundLine.create({ round_id: round.id, item_id: item.id, unit_id: uom.id, item_name: 'Rice', unit: 'kg', quantity: 10 });
  const allocation = await P.ProcurementRoundAllocation.create({ round_line_id: roundLine.id, request_line_id: requestLine.id, inventory_id: inventory.id, quantity: 10 });
  await P.ProcurementInvitation.create({ round_id: round.id, supplier_id: supplier.id, sent_at: at('10-04') });
  const quote = await P.ProcurementQuote.create({ round_id: round.id, supplier_id: supplier.id, code: 'Q-1', revision: 1, status: 'submitted', submitted_at: at('10-06'), submitted_by: actor, ...key(1) });
  const quoteLine = await P.ProcurementQuoteLine.create({ quote_id: quote.id, round_line_id: roundLine.id, availability: 'available', quantity: 10, unit_rate: 50 });
  const award = await P.ProcurementAward.create({ round_id: round.id, awarded_by: actor, publication_version: 1, total: 500, ...key(2) });
  const awardLine = await P.ProcurementAwardLine.create({ award_id: award.id, allocation_id: allocation.id, quote_line_id: quoteLine.id, supplier_id: supplier.id, inventory_id: inventory.id, quantity: 10, unit_rate: 50 });
  const order = await P.ProcurementOrder.create({ code: 'PO-1', award_id: award.id, supplier_id: supplier.id, store_id: store.id, inventory_id: inventory.id, supplier_name: 'Smoke Traders', inventory_name: 'Smoke store', delivery_days: 5, expected_at: at('10-14'), freight: 0, freight_basis: 'per_order', goods_total: 500, total: 500, issued_by: actor, createdAt: at('10-09') });
  const orderLine = await P.ProcurementOrderLine.create({ order_id: order.id, award_line_id: awardLine.id, item_id: item.id, unit_id: uom.id, item_name: 'Rice', unit: 'kg', quantity: 10, unit_rate: 50, amount: 500 });
  await P.ProcurementDispatch.create({ order_id: order.id, actor_id: actor, reference: 'D-1', expected_at: at('10-14'), dispatched_at: at('10-11'), ...key(3) });
  const receipt = await P.ProcurementReceipt.create({ order_id: order.id, inventory_id: inventory.id, code: 'GRN-1', received_by: actor, received_at: at('10-15'), rating: 4, ...key(4) });
  const receiptLine = await P.ProcurementReceiptLine.create({ receipt_id: receipt.id, order_line_id: orderLine.id, delivered_quantity: 10, accepted_quantity: 10, refused_quantity: 0, unit_rate: 50 });
  const invoice = await P.ProcurementInvoice.create({ order_id: order.id, supplier_id: supplier.id, invoice_number: 'INV-1', invoice_date: '2026-10-16', supplier_snapshot: {}, buyer_snapshot: {}, subtotal: 500, tax: 0, freight: 0, freight_tax: 0, rounding: 0, total: 500, status: 'approved', created_by: actor, decided_by: actor, decided_at: at('10-18'), createdAt: at('10-16'), ...key(5) });
  await P.ProcurementInvoiceLine.create({ invoice_id: invoice.id, receipt_line_id: receiptLine.id, item_name: 'Rice', unit: 'kg', quantity: 10, order_rate: 50, invoice_rate: 50, taxable: 500, tax_rate: 0, tax: 0, total: 500 });

  const unpaid = await procurementInsightsPage(asAdmin);
  const value = (page, label) => page.metrics.find(row => row.title === label).value;
  assert.equal(value(unpaid, 'Delivered on time'), '0%');
  assert.equal(value(unpaid, 'Fill rate by value'), '100%');
  assert.equal(value(unpaid, 'Saved against estimate'), '₹100');
  assert.equal(value(unpaid, 'Single-quote rounds'), '1');
  assert.equal(value(unpaid, 'Unpaid invoices'), '₹500');
  assert.ok(unpaid.panels[1].rows.some(row => row.step === 'Payment' && row.actions.length));

  const paid = await P.ProcurementPayment.create({ order_id: order.id, supplier_id: supplier.id, code: 'PAY-1', payment_date: '2026-10-21', amount: 500, mode: 'upi', reference: 'UTR1', actor_id: actor, ...key(6) });
  await P.ProcurementPaymentAllocation.create({ payment_id: paid.id, invoice_id: invoice.id, amount: 500, actor_id: actor, ...key(7) });
  const done = await procurementInsightsPage(asAdmin);
  assert.equal(value(done, 'Unpaid invoices'), '₹0');
  const steps = Object.fromEntries(done.panels[0].rows.map(row => [row.step, row]));
  assert.equal(steps['Requirement approval'].average.text, '2.0 days');
  assert.equal(steps.Delivery.average.text, '6.0 days');
  assert.match(steps['Whole cycle'].average.text, /^20\.0 days$/);

  // The store's hostel is inside the Associate Warden's assignment; another assignment sees nothing and no links.
  const mine = await procurementInsightsPage(asAssociate);
  assert.equal(value(mine, 'Saved against estimate'), '₹100');
  assert.ok(mine.panels.every(panel => !panel.rows?.some(row => row.actions?.length)));
  await m.InventoryHostel.create({ inventory_id: inventory.id, hostel_id: other.id });
  assert.equal(value(await procurementInsightsPage(asAssociate), 'Saved against estimate'), '₹0', 'a shared store outside the assignment is hidden');

  console.log('Insight pages: all checks passed.');
} finally {
  await sequelize?.close();
  await server.query(`DROP DATABASE \`${name}\``);
  await server.end();
}
