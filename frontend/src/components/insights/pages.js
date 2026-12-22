// Pages served by /api/insights, keyed by route. `roles` are the workspaces that can open each one.
const fees = ['admin', 'warden', 'associate_warden'];
const page = (title, url, roles) => ({ title, url: `/insights/${url}`, roles });

export const INSIGHT_PAGES = {
  'fees-dues': page('Fees and dues', 'fees', fees),
  'fee-reminders': page('Fee reminder settings', 'fee-reminders', ['admin']),
  'pending-too-long': page('Pending too long', 'pending', ['associate_warden']),
  'today-numbers': page('Today in numbers', 'warden/today', ['warden']),
  'warden-maintenance': page('Maintenance', 'warden/maintenance', ['warden']),
  'room-history': page('Room history', 'warden/room-history', ['warden']),
  'procurement-insights': page('Procurement insights', 'procurement', ['admin', 'principal', 'associate_warden']),
  'system-health': page('System health', 'system-health', ['admin']),
  'data-quality': page('Data quality', 'data-quality', ['admin']),
  'my-requests': page('My requests', 'my-requests', ['student']),
  'fee-ledger': page('Fee ledger', 'fee-ledger', ['student']),
  'parent-attendance': page('Attendance', 'parent/attendance', ['parent']),
  'parent-fees': page('Fees and payments', 'parent/fees', ['parent']),
  'parent-contacts': page('Contacts', 'parent/contacts', ['parent']),
  'tutor-hostellers': page('My hostellers', 'tutor/hostellers', ['tutor']),
  'tutor-history': page('Decision history', 'tutor/history', ['tutor']),
  'movement-today': page('Today’s movement', 'security/movement', ['security']),
  'guest-register': page('Guest register', 'security/guests', ['security']),
  'plan-actual': page('Plan vs actual', 'mess/plan-actual', ['mess']),
  'cost-trends': page('Cost trends', 'mess/cost-trends', ['mess']),
};
