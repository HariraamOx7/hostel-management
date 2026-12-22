import express from 'express';
import { auth, authorize } from '../middleware/auth.js';
import { reminderSettings, saveReminderSettings } from '../services/feeDues.js';
import * as staff from '../services/staffInsights.js';
import * as people from '../services/peopleInsights.js';
import { procurementInsightsPage } from '../services/procurementInsights.js';

const router = express.Router();
router.use(auth);

const handle = work => async (req, res) => {
  try {
    res.json({ success: true, ...await work(req) });
  } catch (error) {
    if (!error.status) console.error('Insight request failed:', error);
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Unable to load this page. Try again.' });
  }
};
const page = (path, roles, work) => router.get(path, authorize(roles), handle(work));
const act = (path, roles, work) => router.post(path, authorize(roles), handle(work));

const feeRoles = ['admin', 'warden', 'associate_warden'];
page('/fees', feeRoles, staff.feesPage);
act('/fees/remind', feeRoles, staff.remindFees);

const publicSettings = row => ({ settings: { enabled: row.enabled, days_before: row.days_before, repeat_days: row.repeat_days,
  grace_days: row.grace_days, notify_parents: row.notify_parents } });
page('/fee-reminders', ['admin'], async () => publicSettings(await reminderSettings()));
router.put('/fee-reminders', authorize(['admin']), handle(async req =>
  ({ ...publicSettings(await saveReminderSettings(req.body, req.user.userId)), message: 'Reminder settings saved.' })));

page('/pending', ['associate_warden'], staff.pendingPage);
act('/pending/remind', ['associate_warden'], staff.remindPending);
act('/pending/assign', ['associate_warden'], staff.assignComplaint);

page('/warden/today', ['admin', 'warden'], staff.todayPage);
page('/warden/maintenance', ['admin', 'warden'], staff.maintenancePage);
act('/warden/maintenance/:id/done', ['admin', 'warden'], staff.completeMaintenance);
page('/warden/room-history', ['admin', 'warden'], staff.roomHistoryPage);

page('/procurement', ['admin', 'principal', 'associate_warden'], procurementInsightsPage);
page('/system-health', ['admin'], staff.systemHealthPage);
page('/data-quality', ['admin'], staff.dataQualityPage);

page('/my-requests', ['student'], people.myRequestsPage);
page('/fee-ledger', ['student'], people.feeLedgerPage);
page('/parent/attendance', ['parent'], people.parentAttendancePage);
page('/parent/fees', ['parent'], people.parentFeesPage);
page('/parent/contacts', ['parent'], people.parentContactsPage);
page('/tutor/hostellers', ['tutor'], people.tutorHostellersPage);
page('/tutor/history', ['tutor'], people.tutorHistoryPage);
page('/security/movement', ['security'], people.movementPage);
page('/security/guests', ['security'], people.guestRegisterPage);
act('/security/guests/:id/checkout', ['security'], people.checkoutGuest);
page('/mess/plan-actual', ['mess', 'admin'], people.planActualPage);
page('/mess/cost-trends', ['mess', 'admin'], people.costTrendsPage);

export default router;
