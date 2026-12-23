import { can, HOSTEL_INFORMATION, normalizePermissionRole } from './permissions.js';

// This registry is server-owned. Never use a caller-supplied screen header to authorize an API.
// Read dependencies allow the lookups needed by another enabled screen; writes never inherit them.
const readDependencies = {
  students: ['attendance', 'room-allotment', 'suspensions', 'complaint-management', 'mess-fees', 'staff-food-consumption', 'room-requests'],
  'warden-rooms': ['room-allotment', 'room-requests'],
  inventory: ['consumption', 'purchase-orders', 'weekly-menu', 'recipes', 'menu-templates', 'inventory-reports'],
  stores: ['inventory', 'purchase-orders'],
  uoms: ['inventory', 'recipes', 'menu-templates', 'special-food-items'],
  'special-food-items': ['staff-food-consumption', 'food-orders', 'my-food'],
  'my-profile': ['my-reductions', 'my-rooms', 'my-fees', 'my-food', 'my-outpass', 'gps-attendance'],
};
const request = (screen, action, dependencies = true) => ({ any: [screen, ...(action === 'view' && dependencies ? readDependencies[screen] || [] : [])].map(id => ({ screen: id, action })) });
export function apiPermission(url, method = 'GET', role = '') {
  role = normalizePermissionRole(role);
  const path = String(url).split('?')[0].replace(/^https?:\/\/[^/]+/, '').toLowerCase().replace(/^\/api(?=\/|$)/, '').replace(/\/+$/, '') || '/';
  const [, area, resource = '', ...parts] = path.split('/');
  const read = ['GET', 'HEAD'].includes(method.toUpperCase());
  if (area === 'procurement') {
    if(resource==='pilot-feedback'&&!parts.length&&method.toUpperCase()==='POST'&&['mess','supplier'].includes(role))return request('procurement','view',false);
    if(resource==='reports'&&role!=='supplier'&&read&&['requirements','quotes','purchases','stock','suppliers','finance'].includes(parts[0]))
      return request('procurement-reports',parts.length===2&&parts[1]==='download'?'export':'view',false);
    if(resource==='settings'&&parts[0]==='notifications'&&parts.length===1)
      return request('notifications',read?'view':'edit',false);
    if(resource==='notifications'&&/^\d+$/.test(parts[0])&&parts[1]==='link'&&parts.length===2&&read)
      return request('notifications','view',false);

    const financeScreen=role==='supplier'?'supplier-finance':'procurement-finance';
    if (['invoices','payments'].includes(resource)) {
      if(read&&(!parts.length||(parts.length===1&&/^\d+$/.test(parts[0]))))return request(financeScreen,'view',false);
      if(read&&parts.length===2&&/^\d+$/.test(parts[0])&&parts[1]==='pdf')return request(financeScreen,'export',false);
      if(role!=='supplier'){
        if(!read&&resource==='payments'&&!parts.length&&method.toUpperCase()==='POST')return request(financeScreen,'create',false);
        if(parts.length===2&&/^\d+$/.test(parts[0])){
          if(read&&resource==='invoices'&&parts[1]==='credit-options')return request(financeScreen,'approve',false);
          if(!read&&method.toUpperCase()==='POST'){
            if(resource==='invoices'&&['approve','hold','void','credits'].includes(parts[1]))return request(financeScreen,'approve',false);
            if(resource==='payments'&&parts[1]==='allocate')return request(financeScreen,'create',false);
            if(resource==='payments'&&parts[1]==='reverse')return request(financeScreen,'approve',false);
          }
        }
      }
      return {any:[]};
    }
    if(resource==='orders'&&/^\d+$/.test(parts[0])&&parts.length===2&&parts[1]==='invoices'){
      if(read&&role==='mess')return {any:[{screen:'procurement-orders',action:'view'},{screen:'procurement-finance',action:'view'}]};
      return request(financeScreen,read?'view':'create',false);
    }
    if(resource==='orders'&&/^\d+$/.test(parts[0])&&parts.length===2&&parts[1]==='invoice-match'&&read&&role!=='supplier')
      return request(financeScreen,'create',false);

    if(resource==='supplier'&&parts[0]==='orders'&&parts.length===1&&read)return request('supplier-orders','view',false);
    if (resource==='receipts' && /^\d+$/.test(parts[0]) && parts.length===2 && parts[1]==='pdf' && read)
      return request('procurement-receipts','export',false);
    if (resource==='receipts' && /^\d+$/.test(parts[0]) && parts[1]==='attachments' &&
        (parts.length===2 || (read && parts.length===3 && /^\d+$/.test(parts[2]))))
      return request('procurement-receipts',read?'view':'create',false);
    if (resource==='receipts' && /^\d+$/.test(parts[0]) && parts.length===1 && read) return request('procurement-receipts','view',false);
    if (resource==='orders' && /^\d+$/.test(parts[0]) && parts.length===2 && parts[1]==='receipts')
      return request('procurement-receipts',read?'view':'create',false);
    if(resource==='orders'&&/^\d+$/.test(parts[0])){
      const screen=role==='supplier'?'supplier-orders':'procurement-orders';
      if(read&&parts.length===1)return request(screen,'view',false);
      if(read&&parts.length===2&&parts[1]==='pdf')return request(screen,'export',false);
      if(role==='supplier'&&method.toUpperCase()==='POST'&&parts.length===2&&parts[1]==='dispatch')return request(screen,'edit',false);
    }
    if (resource === 'supplier' && ['opportunities','quotes'].includes(parts[0])) {
      if (read && (parts.length === 1 || (parts[0] === 'opportunities' && parts.length === 2 && /^\d+$/.test(parts[1])))) return request('supplier-quotations', 'view', false);
      if (parts[0] === 'opportunities' && /^\d+$/.test(parts[1]) && parts[2] === 'draft' && parts.length === 3 && method.toUpperCase() === 'PUT') return request('supplier-quotations', 'edit', false);
    }
    if (resource === 'rounds' && /^\d+$/.test(parts[0]) && parts[1] === 'quotes' && parts.length === 2 && method.toUpperCase() === 'POST') return request('supplier-quotations', 'create', false);
    if (resource === 'supplier' && parts[0] === 'profile' && parts.length <= 2) {
      if (read && parts.length === 1) return request('supplier-profile', 'view', false);
      if (parts.length === 1 && ['PATCH', 'PUT'].includes(method.toUpperCase())) return request('supplier-profile', 'edit', false);
      if (parts[1] === 'submit' && method.toUpperCase() === 'POST') return request('supplier-profile', 'edit', false);
    }
    if (resource !== 'inventories' || !/^\d+$/.test(parts[0])) return { any: [] };
    const [, section, id, operation] = parts;
    if (read && section === 'overview' && parts.length === 2) return request('procurement', 'view');
    if (read && section === 'orders' && parts.length === 2) return request('procurement-orders','view',false);
    if (section === 'periods' && read && parts.length === 2) return request('procurement-requests', 'view');
    if (section === 'requests') {
      if (read && (parts.length === 2 || (parts.length === 3 && /^\d+$/.test(id)))) return request('procurement-requests', 'view');
      if (method.toUpperCase() === 'POST' && parts.length === 2) return request('procurement-requests', 'create');
      if (method.toUpperCase() === 'POST' && /^\d+$/.test(id) && operation === 'revise') return request('procurement-requests', 'edit');
      if (method.toUpperCase() === 'POST' && /^\d+$/.test(id) && operation === 'withdraw') return request('procurement-requests', 'delete');
    }
    return { any: [] };
  }
  let action = read ? 'view' : ({ POST: 'create', PUT: 'edit', PATCH: 'edit', DELETE: 'delete' })[method.toUpperCase()];
  if (!action) return null;
  if (area === 'insights') {
    const key = ['warden', 'parent', 'tutor', 'security', 'mess'].includes(resource) ? `${resource}/${parts[0]}` : resource;
    if (resource === 'parent') return read ? request('parent-portal', 'view') : { any: [] };
    const screens = { fees: 'fees-dues', 'fee-reminders': 'fee-reminder-settings', pending: 'pending-items', 'warden/today': 'warden-numbers',
      'warden/maintenance': 'warden-maintenance', 'warden/room-history': 'room-history', 'system-health': 'system-health',
      'data-quality': 'data-quality', 'my-requests': 'my-requests', 'fee-ledger': 'fee-ledger', 'tutor/hostellers': 'tutor-hostellers',
      'tutor/history': 'tutor-history', 'security/movement': 'security-movement', 'security/guests': 'guest-register',
      'mess/plan-actual': 'mess-plan-actual', 'mess/cost-trends': 'mess-cost-trends', procurement: 'procurement-insights' };
    if (!screens[key]) return { any: [] };
    // Actions on a page need its edit right; sending fee reminders is its own right.
    return request(screens[key], read ? 'view' : resource === 'fees' ? 'create' : 'edit');
  }
  if (area === 'hostel-information') {
    return read && !parts.length && Object.hasOwn(HOSTEL_INFORMATION, resource)
      ? request(resource, 'view') : { any: [] };
  }
  if (area === 'hostel-layout') return read ? request(role === 'student' ? 'my-rooms' : 'hostel-layout', 'view', false) : { any: [] };
  if (area === 'exit-movement') {
    if (role === 'warden') return request('outpass-approvals', resource === 'verify' ? 'approve' : 'view');
    if (role === 'security') return request('gate-scan', resource === 'verify' ? 'create' : 'view');
    return { any: [] };
  }
  if (area === 'exit-notices') {
    if (['scope','preview','sent'].includes(resource) || !resource && method==='POST')
      return request('exit-approvals', ['preview',''].includes(resource)?'approve':'view');
    if (['associate_warden','principal'].includes(role)) return request('oversight-hostel','view');
    return request('notifications',read?'view':'edit');
  }
  if (area === 'exit-approvals') {
    if (role === 'parent') return request('parent-portal', read ? 'view' : 'edit');
    if (role === 'tutor') return request('tutor-portal', read ? 'view' : 'approve');
    return request('exit-approvals', read ? 'view' : 'approve');
  }
  if (area === 'oversight') {
    if (resource === 'reports') {
      if (read && parts[1] !== 'download') return request('management-reports', 'view');
      return method.toUpperCase() === 'POST' && parts[1] === 'download' ? request('management-reports', 'export') : { any: [] };
    }
    if (resource === 'room-occupancy') return read ? request('room-occupancy', 'view') : { any: [] };
    if (!read) return { any: [] };
    const screens = { academics: 'oversight-academics', hostel: 'oversight-hostel', mess: 'oversight-mess', students: 'oversight-students' };
    if (resource === 'scope') return { any: Object.values(screens).map(screen => ({ screen, action: 'view' })) };
    if (Object.hasOwn(screens, resource)) return request(screens[resource], parts[0] === 'export' ? 'export' : 'view');
    return { any: [] };
  }
  if (['auth', 'permissions'].includes(area)) return null; // Login/profile/password and permission bootstrap have their own guards.
  if (area === 'mobile-access') {
    if (resource === 'staff') return request('attendance', 'edit');
    if (resource === 'guests') return request('complaint-management', 'edit');
    return { any: [] };
  }
  if (area === 'staff') return request('take-attendance', read ? 'view' : 'edit');
  if (area === 'guest') {
    if (resource === 'attendance') return request('guest-attendance', action);
    if (resource === 'complaints') return request('guest-complaints', action);
    return { any: [] };
  }
  if (area === 'notifications') return request('notifications', read ? 'view' : 'edit');
  if (area === 'admin') return request('screen-permissions', action); // Existing admin guard remains authoritative.
  if (area === 'menu-planning') return request('weekly-menu', resource === 'plans' ? 'generate' : resource === 'settings' && !read ? 'edit' : action);
  if (area === 'inventories') {
    if (role === 'warden' && read && !resource) return request('weekly-menu', 'view');
    if (!read) return request('manage-inventories', action);
    if (parts.includes('reports')) {
      const format = new URLSearchParams(String(url).split('?')[1] || '').get('format');
      return request('inventory-reports', format && format !== 'preview' ? 'export' : 'view');
    }
    return { any: ['inventory', 'inventory-reports', 'consumption', 'purchase-orders', 'daily-expenses'].map(screen => ({ screen, action: 'view' })) };
  }
  if (area === 'attendance') {
    if (resource === 'summary') return { any: ['dashboard', 'gps-attendance', 'attendance'].map(screen => ({ screen, action: 'view' })) };
    return request('gps-attendance', ['close', 'confirm'].includes(parts[2]) ? 'edit' : action);
  }
  if (area === 'outpass') {
    if (['warden', 'approve', 'reject', 'clear-late-return'].includes(resource)) return request('outpass-approvals', read ? 'view' : 'approve');
    if (resource === 'scan') return request('gate-scan', 'create');
    if (['today-activity', 'outside', 'recent-scans'].includes(resource)) return request('gate-activity', 'view', false);
    if (resource === 'admin') return request('outpass-logs', read ? 'view' : 'edit');
    return request('my-outpass', action);
  }
  if (resource === 'leave-requests' || (area === 'parent' && resource === 'leaves') ||
      (area === 'tutor' && resource === 'requests' && parts[0] === 'leave')) return { any: [] };
  if (area === 'parent') {
    if (resource === 'notifications') return request('notifications', read ? 'view' : 'edit');
    return request('parent-portal', action);
  }
  if (area === 'tutor') {
    if (resource === 'notifications') return request('notifications', read ? 'view' : 'edit');
    return request('tutor-portal', read ? 'view' : 'approve');
  }
  if (area === 'workflow-settings') {
    if (resource === 'exit-policy') return request('workflow-settings', read ? 'view' : 'edit');
    return { any: ['dashboard', 'my-outpass', 'my-reductions', 'outpass-approvals', 'warden-reductions', 'parent-portal', 'tutor-portal', 'workflow-settings'].map(screen => ({ screen, action: 'view' })) };
  }
  if (area === 'student') {
    if (resource === 'dashboard-stats' || resource === 'chart-data') return request('dashboard', 'view');
    const screens = { profile: 'my-profile', roommates: 'my-rooms', 'daily-mess-charges': 'my-fees', 'mess-overview': 'my-fees', 'mess-bills': 'my-fees',
      'exit-requests': 'my-exit-requests', complaints: 'my-complaints', transactions: 'my-transactions', attendance: 'gps-attendance',
      facilities: 'my-facilities', 'facility-usage': 'my-facilities', tokens: 'my-fees', 'special-food-items': 'my-food',
      'special-food-item-categories': 'my-food', 'food-orders': 'my-food', 'hostel-layout': 'my-rooms', rooms: 'my-rooms',
      'room-types': 'my-rooms', 'room-requests': 'my-rooms', 'day-reduction-requests': 'my-reductions', rebates: 'my-rebates' };
    if (parts.includes('cancel')) action = 'delete';
    if (resource === 'day-reduction-requests' && parts.includes('status')) action = 'delete';
    return screens[resource] ? request(screens[resource], action) : { any: [] };
  }
  if (area === 'warden') {
    if (resource === 'dashboard-stats' || resource === 'daily-rate' || resource === 'room-occupancy') return request('dashboard', 'view');
    if (resource === 'sessions') return { any: ['students', 'attendance', 'room-allotment', 'mess-fees'].map(screen => ({ screen, action: 'view' })) };
    if (resource === 'allocation-policy') {
      return read
        ? { any: ['room-allotment', 'warden-rooms'].map(screen => ({ screen, action: 'view' })) }
        : request('warden-rooms', action);
    }
    if (read && (resource === 'hostels' || (resource === 'batches' && parts[0] === 'transfer-preview'))) return request('students', 'view');
    if (!read && ((resource === 'batches' && (parts[1] === 'transfer' || parts[1] === 'promote')) || (resource === 'students' && parts[0] === 'vacate'))) return request('students', 'edit');
    const screens = { students: 'students', 'erp-sync-status': 'students', 'erp-sync-now': 'students',
      'available-rooms': 'room-allotment', 'room-allotment': 'room-allotment', rooms: 'warden-rooms', 'room-types': 'warden-rooms',
      attendance: 'attendance', complaints: 'complaint-management', suspensions: 'suspensions',
      holidays: 'holidays', 'additional-collections': 'income-entry', 'mess-bills': 'mess-fees', layout: 'warden-rooms',
      'room-requests': 'room-requests', 'day-reduction-requests': 'warden-reductions', rebates: 'rebate-approvals' };
    if (resource === 'erp-sync-now') action = 'edit';
    if (!read && ['room-requests', 'day-reduction-requests', 'rebates'].includes(resource)) action = 'approve';
    if (parts.includes('generate')) action = 'generate';
    if (parts.includes('bulk-delete')) action = 'delete';
    if (parts.includes('bulk-preview')) action = 'create';
    if (resource === 'attendance' && !read) action = 'edit';
    if (resource === 'layout' && !read) action = 'edit';
    if (resource === 'rooms' && (parts[1] === 'availability' || parts[0] === 'bulk-category')) action = 'edit';
    return screens[resource] ? request(screens[resource], action) : { any: [] };
  }
  if (area === 'mess') {
    if (resource === 'consumption' && parts[0] === 'monthly' && read) {
      const entry = new URLSearchParams(String(url).split('?')[1] || '').get('entry');
      if (entry === 'monthly') return request('consumption', 'view');
      return { any: ['consumption', 'weekly-menu'].map(screen => ({ screen, action: 'view' })) };
    }
    if (['dashboard-stats', 'chart-data', 'daily-rate', 'exit-strength'].includes(resource) && read) return request('dashboard', 'view');
    if (resource === 'students' && parts.includes('bed-fees')) return request('mess-fees', action);
    if (resource === 'sessions' || resource === 'students') return { any: ['mess-fees', 'staff-food-consumption', 'food-orders'].map(screen => ({ screen, action: 'view' })) };
    const screens = { menus: 'menu-templates', 'menu-schedule': 'menu-schedule', items: 'inventory', 'item-categories': 'inventory',
      stock: 'inventory', 'inventory-purchase': 'inventory', 'inventory-transactions': 'inventory', inventory: 'inventory',
      consumption: 'consumption', 'daily-rate': 'mess-fees', 'daily-charges': 'mess-fees', 'mess-bills': 'mess-fees', 'generate-mess-bills': 'mess-fees',
      stores: 'stores', 'item-stores': 'stores', uoms: 'uoms', 'special-food-items': 'special-food-items',
      'food-orders': role === 'student' ? 'my-food' : 'food-orders',
      'daily-expenses': 'daily-expenses', 'expenses-types': 'daily-expenses', 'student-fees': 'mess-fees', 'bed-fees': 'mess-fees',
      'credit-token': 'credit-tokens', concerns: 'credit-tokens', 'income-entries': 'income-entry', 'additional-income': 'income-entry',
      'purchase-orders': 'purchase-orders', recipes: 'recipes', 'student-special-consumption-staff': 'staff-food-consumption', 'special-consumption': 'staff-food-consumption' };
    if (resource === 'reports') {
      const kind = parts[0];
      if (['mess-fee-summary', 'student-fee-breakdown'].includes(kind)) return request('mess-fees', 'view');
      if (kind === 'monthly-mess-bill') return request('mess-fees', 'view');
      if (kind === 'daily-rate-calculation') return { any: ['mess-fees', 'inventory-reports'].map(screen => ({ screen, action: 'view' })) };
      if (['monthly-food-orders', 'additional-food-students'].includes(kind)) return request('food-orders', 'view');
      return request('inventory-reports', 'export');
    }
    if (resource === 'inventory' && parts.includes('correct-last-purchase')) action = 'edit';
    if (parts.some(p => p.startsWith('export-'))) action = 'export';
    if (resource === 'daily-charges' || resource === 'generate-mess-bills' || resource === 'daily-rate' && !read) action = 'generate';
    if (parts.includes('cancel')) action = 'delete';
    return screens[resource] ? request(screens[resource], action) : { any: [] };
  }
  return null;
}
export function canCallApi(grants, role, url, method) {
  if (normalizePermissionRole(role) === 'admin') return true;
  const rule = apiPermission(url, method, role);
  return rule === null || rule.any.some(({ screen, action }) => can(grants, role, screen, action));
}
