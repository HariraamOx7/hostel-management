// Procurement lives under /procurement. The app derives its current view from the
// path without the leading slash, so nested pages arrive as "procurement/requirements".
export const PROCUREMENT_PAGES = {
  admin: [['', 'Overview'], ['requirements', 'Requirements'], ['rounds', 'Bidding rounds'], ['orders','Purchase orders'], ['invoices','Invoices'], ['payments','Payments'], ['suppliers', 'Suppliers'], ['notifications','Notifications'], ['reminders','Reminders']],
  mess: [['', 'Overview'], ['requirements', 'Requirements'], ['orders','Purchase orders'], ['invoices','Invoices'], ['payments','Payments'], ['reports','Reports'], ['notifications','Notifications']],
  supplier: [['', 'Overview'], ['opportunities', 'Open requirements'], ['quotes', 'My quotations'], ['orders','Purchase orders'], ['invoices','Invoices'], ['payments','Payments'], ['profile', 'Profile & settings'], ['notifications','Notifications']],
};

// Pages that are reached from a list rather than the sidebar.
const HIDDEN_PAGES = { mess: ['invoices/new', 'requirements/new', 'requirements/revise','orders/detail','invoices/detail'], admin: ['invoices/new', 'suppliers/detail', 'rounds/new', 'rounds/detail','rounds/compare','orders/detail','invoices/detail','reports'], supplier: ['opportunities/detail','orders/detail','invoices/detail'] };
const REVISE = /^requirements\/(\d+)\/revise$/;
const SUPPLIER = /^suppliers\/(\d+)$/;

export const isProcurementView = view => view === 'procurement' || String(view).startsWith('procurement/');

// Returns { page, id } or null. Page '' is the overview. Revision pages carry the request id.
export function procurementRoute(view, role) {
  if (!isProcurementView(view)) return null;
  const path = String(view).replace(/^procurement\/?/, '').replace(/\/+$/, '');
  const revise = REVISE.exec(path);
  const supplier = SUPPLIER.exec(path);
  const round = /^(rounds|opportunities|orders|invoices)\/(\d+)(\/compare)?$/.exec(path);
  const page = revise ? 'requirements/revise' : supplier ? 'suppliers/detail' : round ? round[1] + (round[3] ? '/compare' : '/detail') : path;
  const known = (PROCUREMENT_PAGES[role] || []).some(([key]) => key === page) || (HIDDEN_PAGES[role] || []).includes(page);
  return known ? { page, id: revise ? Number(revise[1]) : supplier ? Number(supplier[1]) : round ? Number(round[2]) : null } : null;
}

export const procurementPage = (view, role) => procurementRoute(view, role)?.page ?? null;
export const procurementViewId = page => page ? `procurement/${page}` : 'procurement';
export const requirementsPath = '/procurement/requirements';
export const newRequirementPath = `${requirementsPath}/new`;
// A new requirement pre-filled from stock suggestions, as items=<itemId>:<quantity>,...
export function suggestedRequirementSearch(search, inventoryId, rows) {
  const totals = new Map();
  for (const row of rows) totals.set(row.item_id, (totals.get(row.item_id) || 0) + Number(row.quantity_needed || 0));
  const next = new URLSearchParams(search);
  next.set('inventory_id', inventoryId);
  next.set('items', [...totals].filter(([, quantity]) => quantity > 0).map(([id, quantity]) => `${id}:${Math.round(quantity * 100) / 100}`).join(','));
  return next.toString();
}
export const suggestedItems = search => new Map((new URLSearchParams(search).get('items') || '').split(',')
  .map(pair => pair.split(':').map(Number)).filter(([id, quantity]) => Number.isSafeInteger(id) && id > 0 && quantity > 0));
export const reviseRequirementPath = requestId => `${requirementsPath}/${requestId}/revise`;
