import test from 'node:test';
import assert from 'node:assert/strict';
import { canCallApi, apiPermission } from '../../shared/permissionRoutes.js';
import { defaultPermissions, screenForView, validatePermissions } from '../../shared/permissions.js';
import router from '../routes/insights.js';
import { money, lastMonths, addDays, daysBetween } from '../services/insightFormat.js';

const paths = router.stack.filter(layer => layer.route).map(layer => ({
  url: `/api/insights${layer.route.path.replace(':id', '7')}`, method: Object.keys(layer.route.methods)[0].toUpperCase() }));

test('every insight route has a screen rule', () => {
  for (const { url, method } of paths) assert.ok(apiPermission(url, method, 'warden')?.any.length, `${method} ${url}`);
  assert.deepEqual(apiPermission('/api/insights/unknown', 'GET', 'warden'), { any: [] });
});

test('fees are visible to admin, warden and associate warden only; reminder settings to admin only', () => {
  const grants = defaultPermissions();
  assert.deepEqual(validatePermissions(grants), grants);
  for (const role of ['admin', 'warden', 'associate_warden']) {
    assert.equal(canCallApi(grants, role, '/api/insights/fees', 'GET'), true, role);
    assert.equal(canCallApi(grants, role, '/api/insights/fees/remind', 'POST'), true, role);
    assert.equal(canCallApi(grants, role, '/api/insights/fee-reminders', 'PUT'), role === 'admin', role);
    assert.equal(canCallApi(grants, role, '/api/insights/fee-reminders', 'GET'), role === 'admin', role);
  }
  for (const role of ['student', 'parent', 'tutor', 'mess', 'security', 'principal']) {
    assert.equal(canCallApi(grants, role, '/api/insights/fees', 'GET'), false, role);
  }
});

test('principal gains no page until Admin grants one', () => {
  const grants = defaultPermissions();
  for (const { url, method } of paths) assert.equal(canCallApi(grants, 'principal', url, method), false, url);
});

test('procurement insights is admin only until granted', () => {
  const url = '/api/insights/procurement';
  const grants = defaultPermissions();
  for (const role of ['principal', 'associate_warden', 'warden', 'mess']) assert.equal(canCallApi(grants, role, url, 'GET'), false, role);
  assert.equal(canCallApi(grants, 'admin', url, 'GET'), true);
  grants.principal['procurement-insights'] = ['view'];
  grants.associate_warden['procurement-insights'] = ['view'];
  const saved = validatePermissions(grants);
  for (const role of ['principal', 'associate_warden']) assert.equal(canCallApi(saved, role, url, 'GET'), true, role);
  grants.warden['procurement-insights'] = ['view'];
  assert.throws(() => validatePermissions(grants), /not supported/);
});

test('view-only access cannot act', () => {
  const grants = defaultPermissions();
  grants.warden['fees-dues'] = ['view'];
  grants.warden['warden-maintenance'] = ['view'];
  assert.equal(canCallApi(grants, 'warden', '/api/insights/fees/remind', 'POST'), false);
  assert.equal(canCallApi(grants, 'warden', '/api/insights/warden/maintenance/1/done', 'POST'), false);
});

test('new views resolve to their screens', () => {
  assert.equal(screenForView('fees-dues', 'associate_warden'), 'fees-dues');
  assert.equal(screenForView('today-numbers', 'warden'), 'warden-numbers');
  assert.equal(screenForView('parent-fees', 'parent'), 'parent-portal');
  assert.equal(screenForView('fees-dues', 'principal'), null);
});

test('date and money helpers', () => {
  assert.equal(money(125000.4), '₹1,25,000');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(daysBetween('2026-12-01', '2026-12-31'), 30);
  assert.equal(lastMonths(6).length, 6);
});
