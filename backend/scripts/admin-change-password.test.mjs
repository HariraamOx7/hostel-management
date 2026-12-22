import test, { after, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import express from 'express';
import adminRoutes from '../routes/admin.js';
import { User } from '../models/index.js';
import { ActivityOperation, ActivityChange } from '../models/activity.js';
import { ParentPhoneAccount } from '../models/parentPhoneAccount.js';
import { PermissionPolicy } from '../models/permissions.js';
import { defaultPermissions, ROLE_LABELS } from '../../shared/permissions.js';
import { issueSessionToken, matchesCredentialBinding } from '../services/sessionTokens.js';
import { updateUser } from '../controllers/adminController.js';

// Everything that would reach the database is mocked. No real account is read or changed.
const OLD = 'old-example-password', NEW = 'new-example-password';
const oldHash = await bcrypt.hash(OLD, 4);
const previousSecret = process.env.JWT_SECRET;
let server, base, accounts, updates, activity, phoneParent, updateResult, logged;

const account = (userId, roleName, extra = {}) => ({
  userId, userName: `Example ${roleName}`, roleId: userId, hostel_id: 1, status: true, password: oldHash, role: { roleName }, ...extra,
  toJSON() { const { toJSON: _toJSON, ...value } = this; return value; },
});

before(async () => {
  process.env.JWT_SECRET = 'admin-change-password-test-only';
  mock.method(User, 'findByPk', async id => accounts.get(Number(id)) ?? null);
  mock.method(User, 'update', async (values, options) => { updates.push({ values, where: options.where }); return [updateResult]; });
  mock.method(ParentPhoneAccount, 'findOne', async ({ where }) => where.parent_id === phoneParent ? { parent_id: phoneParent } : null);
  mock.method(PermissionPolicy, 'findByPk', async () => ({ revision: 1, grants: defaultPermissions() }));
  mock.method(ActivityOperation, 'create', async values => { activity.push(values); return values; });
  mock.method(ActivityOperation, 'update', async values => { activity.push(values); return [1]; });
  mock.method(ActivityChange, 'count', async () => 0);
  for (const method of ['log', 'error']) mock.method(console, method, (...args) => { logged.push(args.map(String).join(' ')); });
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/admin/users`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  mock.restoreAll();
  if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
});
beforeEach(() => {
  accounts = new Map([[1, account(1, 'Admin')]]);
  updates = []; activity = []; logged = []; phoneParent = null; updateResult = 1;
});

async function change(id, body = { newPassword: NEW, confirmPassword: NEW }, actor = accounts.get(1)) {
  const headers = { 'Content-Type': 'application/json' };
  if (actor) headers.Authorization = `Bearer ${issueSessionToken(actor, actor.role.roleName.toLowerCase())}`;
  const response = await fetch(`${base}/${id}/password`, { method: 'PUT', headers, body: JSON.stringify(body) });
  return { status: response.status, text: await response.text() };
}

const targets = [...Object.keys(ROLE_LABELS), 'administrator', 'LAPC', 'Mess Staff', 'Reception'];
for (const roleName of targets) {
  test(`an admin can change the password of a ${roleName} account`, async () => {
    const roll = /student|lapc|guest/i.test(roleName) ? { roll_number: 'R-100' } : {};
    const target = account(5, roleName, roll);
    accounts.set(5, target);
    const before = issueSessionToken(target, roleName.toLowerCase());
    const result = await change(5);
    assert.equal(result.status, 200, result.text);

    // Hashed once, and only while the account still has the password that was read.
    assert.equal(updates.length, 1);
    const { values, where } = updates[0];
    assert.equal(await bcrypt.compare(NEW, values.password), true);
    assert.deepEqual(where, { userId: 5, status: true, password: oldHash });

    // Only roles whose sign-in has a "set your own password" step get the flag.
    const mustChange = ['student', 'lapc', 'supplier'].includes(roleName.toLowerCase());
    assert.equal(values.must_change_password, mustChange);
    assert.equal(JSON.parse(result.text).data.must_change_password, mustChange);

    // Existing sessions stop working.
    const { credential } = JSON.parse(Buffer.from(before.split('.')[1], 'base64url'));
    assert.equal(matchesCredentialBinding({ userId: 5, password: oldHash }, credential), true);
    assert.equal(matchesCredentialBinding({ userId: 5, password: values.password }, credential), false);

    // The activity entry names the account. Nothing carries the password or its hash.
    assert.match(activity[0].reason, new RegExp(`Password changed for Example ${roleName}`));
    assert.equal(activity[0].path, '/api/admin/users/5/password');
    const written = result.text + JSON.stringify(activity) + logged.join('\n');
    for (const secret of [NEW, OLD, oldHash, values.password]) assert.equal(written.includes(secret), false);
  });
}

test('a student without a roll number is not sent to a setup step they cannot finish', async () => {
  accounts.set(5, account(5, 'Student', { roll_number: null }));
  assert.equal((await change(5)).status, 200);
  assert.equal(updates[0].values.must_change_password, false);
});

test('only a signed-in admin can change passwords', async () => {
  accounts.set(5, account(5, 'Student'));
  for (const role of Object.keys(ROLE_LABELS).filter(role => role !== 'admin')) {
    const actor = account(9, role);
    accounts.set(9, actor);
    assert.equal((await change(5, undefined, actor)).status, 403, role);
  }
  assert.equal((await change(5, undefined, null)).status, 401);
  assert.equal(updates.length, 0);
});

test('weak, mismatched, overlong, missing and unchanged passwords are refused', async () => {
  accounts.set(5, account(5, 'Warden'));
  for (const [newPassword, confirmPassword, message] of [
    ['short', 'short', /at least 8 characters/], [undefined, undefined, /at least 8 characters/],
    [NEW, 'something-else', /do not match/], [NEW, undefined, /do not match/],
    ['é'.repeat(40), 'é'.repeat(40), /72/], [OLD, OLD, /different from the current/],
    [{ length: 9 }, { length: 9 }, /at least 8 characters/],
  ]) {
    const result = await change(5, { newPassword, confirmPassword });
    assert.equal(result.status, 400); assert.match(JSON.parse(result.text).message, message);
  }
  assert.equal(updates.length, 0); assert.equal(activity.length, 0);
});

test('unknown, malformed, inactive and own accounts are refused', async () => {
  accounts.set(5, account(5, 'Warden', { status: false }));
  for (const [id, status] of [['77', 404], ['5abc', 404], ['0', 404], ['5', 409], ['1', 400]]) assert.equal((await change(id)).status, status, id);
  assert.equal(updates.length, 0);
});

test('a parent who signs in by mobile number has no password to change', async () => {
  accounts.set(5, account(5, 'Parent')); phoneParent = 5;
  const result = await change(5);
  assert.equal(result.status, 409); assert.match(result.text, /mobile number/);
  assert.equal(updates.length, 0);
});

test('a password changed by someone else at the same moment is reported', async () => {
  accounts.set(5, account(5, 'Mess')); updateResult = 0;
  assert.equal((await change(5)).status, 409);
});

test('a database failure does not log the query values', async t => {
  accounts.set(5, account(5, 'Mess'));
  t.mock.method(User, 'update', async values => { throw Object.assign(new Error(`failed: ${values.password}`), { name: 'SequelizeDatabaseError' }); });
  assert.equal((await change(5)).status, 500);
  assert.ok(logged.some(line => line.includes('SequelizeDatabaseError')));
  assert.equal(logged.some(line => line.includes('$2')), false);
});

test('the general user update no longer accepts a password', async () => {
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await updateUser({ params: { id: '5' }, user: { userId: 1 }, body: { username: 'a', email: 'a@example.test', password: NEW } }, res);
  assert.equal(res.code, 400); assert.match(res.body.message, /Change password/);
});
