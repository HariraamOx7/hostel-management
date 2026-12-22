import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import bcrypt from 'bcryptjs';
import sequelize from '../config/database.js';
import { initAssociations, Hostel, Inventory, InventoryHostel, Role, Store, Supplier, User, Item, ItemCategory, UOM } from '../models/index.js';
import { up as periodMigration } from '../migrations/20261219020000-procurement-period-scope.js';
import { PermissionPolicy } from '../models/permissions.js';
import { defaultPermissions } from '../../shared/permissions.js';
import { login, supplierLogin } from '../controllers/authController.js';
import permissions from '../routes/permissions.js';
import procurement from '../routes/procurement.js';
import inventoryRoutes from '../routes/inventories.js';
import { up as accessMigration } from '../migrations/20261219010000-procurement-access.js';

const pipe = process.env.PROCUREMENT_TEST_PIPE;
assert.match(pipe || '', /^codex_procurement_\d+$/);
assert.equal(sequelize.config.database, 'codex_procurement_access');
sequelize.connectionManager.config.dialectOptions = { socketPath: '\\\\.\\pipe\\' + pipe };
process.env.JWT_SECRET = randomBytes(32).toString('hex');
delete process.env.PROCUREMENT_INVENTORY_IDS;
const app = express();
app.use(express.json());
app.post('/api/auth/login', login);
app.post('/api/auth/supplier-login', supplierLogin);
app.use('/api/permissions', permissions);
app.use('/api/procurement', procurement);
app.use('/api/inventories', inventoryRoutes);
let server;
try {
  assert.deepEqual(await sequelize.getQueryInterface().showAllTables(), []);
  initAssociations();
  await sequelize.sync();
  const { up } = await import('../migrations/20261219000000-procurement-foundation.js');
  await up();
  await accessMigration();
  await accessMigration();
  await periodMigration();
  await periodMigration();
  const policy = defaultPermissions();
  delete policy.supplier;
  delete policy.mess.procurement;
  await PermissionPolicy.create({ id: 1, grants: policy, revision: 0 });
  const inventories = [];
  for (const name of ['North', 'South', 'Pilot excluded']) {
    const hostel = await Hostel.create({ name, capacity: 10 });
    const inventory = await Inventory.create({ name });
    await InventoryHostel.create({ hostel_id: hostel.id, inventory_id: inventory.id });
    inventories.push({ hostel, id: inventory.id });
  }
  const [north, south, excluded] = inventories;
  const password = randomBytes(18).toString('hex');
  const hash = await bcrypt.hash(password, 4);
  async function account(name, roleName, hostel = null) {
    const [role] = await Role.findOrCreate({ where: { roleName } });
    return User.create({ userName: name, userMail: name + '@example.invalid', password: hash,
      roleId: role.roleId, hostel_id: hostel?.id });
  }
  const admin = await account('buyer', 'admin');
  const mess = await account('receiver', 'mess', north.hostel);
  const unassigned = await account('unassigned', 'mess');
  const supplier = await account('external', 'supplier');
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  async function signIn(user, expected = 200) {
    const isSupplier = user === supplier;
    const res = await fetch(base + (isSupplier ? '/auth/supplier-login' : '/auth/login'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(isSupplier ? { email: user.userMail, password } : { username: user.userName, password }),
    });
    assert.equal(res.status, expected);
    return (await res.json()).token;
  }
  async function get(token, path, expected, headers = {}) {
    const res = await fetch(base + path, { headers: { Authorization: 'Bearer ' + token, ...headers } });
    const body = await res.json();
    assert.equal(res.status, expected, path + ' ' + (body.message || ''));
    return body.data;
  }
  const overview = row => '/procurement/inventories/' + row.id + '/overview';
  const buyer = await signIn(admin);
  const receiver = await signIn(mess);
  await get(buyer, overview(north), 404);
  assert.deepEqual((await get(buyer, '/permissions/mine', 200)).procurement, []);
  process.env.PROCUREMENT_INVENTORY_IDS = [north.id, south.id].join(',');
  await get(receiver, overview(north), 403);
  policy.mess.procurement = ['view'];
  await PermissionPolicy.update({ grants: policy }, { where: { id: 1 } });
  assert.equal((await get(receiver, overview(north), 200)).requests, undefined);
  policy.mess['procurement-requests'] = ['view'];
  await PermissionPolicy.update({ grants: policy }, { where: { id: 1 } });
  assert.deepEqual((await get(receiver, overview(north), 200)).requests, []);
  await get(receiver, overview(south), 403);
  await get(await signIn(unassigned), overview(north), 403);
  await get(buyer, overview(excluded), 403);
  await get(buyer, overview(north), 403, { 'X-Workspace': 'mess' });
  const scope = { 'X-Workspace': 'mess', 'X-Admin-Workspace-Inventory': String(north.id) };
  await get(buyer, overview(north), 200, scope);
  await get(buyer, overview(south), 403, scope);
  await get(buyer, overview(south), 200);
  async function put(token, row, enabled, expected) {
    const res = await fetch(base + '/inventories/' + row.id + '/procurement', { method: 'PUT',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) });
    assert.equal(res.status, expected);
    return (await res.json()).data;
  }
  await put(receiver, excluded, true, 403);
  assert.equal((await put(buyer, excluded, true, 200)).enabled, true);
  await get(buyer, overview(excluded), 200);
  assert.equal((await put(buyer, excluded, false, 200)).steps.hostel, true);
  await get(buyer, overview(excluded), 403);
  await put(buyer, south, false, 200);
  await get(buyer, overview(south), 403);
  await put(buyer, south, true, 200);
  await get(buyer, overview(south), 200);

  const category = await ItemCategory.create({ name: 'Groceries' });
  const unit = await UOM.create({ name: 'Kilogram', abbreviation: 'kg', type: 'weight' });
  const rice = await Item.create({ name: 'Rice', category_id: category.id, unit_id: unit.id, unit_price: 50 });
  const rejected = await Item.create({ name: 'Other', category_id: category.id, unit_id: unit.id });
  const path = '/procurement/inventories/' + north.id;
  async function write(token, endpoint, body, expected = 200, method = 'POST') {
    const response = await fetch(base + endpoint, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json();
    assert.equal(response.status, expected, endpoint + ' ' + (result.message || ''));
    return result.data;
  }
  policy.mess['procurement-requests'] = ['view', 'create', 'edit', 'delete'];
  await PermissionPolicy.update({ grants: policy }, { where: { id: 1 } });
  const periodBody = { name: 'Monthly', target_month: '2026-12-01', opens_at: new Date(Date.now()-60000), closes_at: new Date(Date.now()+3600000), enabled: true, item_ids: [rice.id] };
  await write(receiver, path + '/periods', periodBody, 403);
  const period = await write(buyer, path + '/periods', periodBody);
  const catalogue = await get(receiver, path + '/periods', 200);
  assert.deepEqual(catalogue.catalogue.map(item => item.id), [rice.id]);
  const payload = { period_id: period.id, submission_key: 'sample-submission-001', lines: [{ item_id: rice.id, unit_id: unit.id, quantity: 12.5 }] };
  await write(receiver, path + '/requests', { ...payload, lines: [{ item_id: rejected.id, unit_id: unit.id, quantity: 1 }] }, 409);
  const [first, duplicate] = await Promise.all([write(receiver, path + '/requests', payload), write(receiver, path + '/requests', payload)]);
  assert.equal(first.id, duplicate.id);
  await write(receiver, path + '/requests', { ...payload, remarks: 'changed' }, 409);
  await write(receiver, path + '/requests/' + first.id + '/decision', { decision: 'approved' }, 403);
  await write(buyer, path + '/requests/' + first.id + '/decision', { decision: 'returned' }, 400);
  await write(buyer, path + '/requests/' + first.id + '/decision', { decision: 'returned', remarks: 'Increase quantity' });
  const revised = await write(receiver, path + '/requests/' + first.id + '/revise', { ...payload, submission_key: 'sample-submission-002', lines: [{ ...payload.lines[0], quantity: 15 }] });
  assert.equal(revised.revision, 2);
  await write(buyer, path + '/requests/' + first.id + '/decision', { decision: 'approved' }, 409);
  await write(buyer, path + '/requests/' + revised.id + '/decision', { decision: 'approved' });
  const history = await get(receiver, path + '/requests', 200);
  assert.deepEqual(history.map(row => [row.revision, row.status, Number(row.lines[0].quantity)]), [[2, 'approved', 15], [1, 'returned', 12.5]]);
  await write(buyer, path + '/periods/' + period.id, { ...periodBody, enabled: false }, 200, 'PUT');
  await write(receiver, path + '/requests', { ...payload, submission_key: 'sample-submission-003' }, 409);
  await write(buyer, path + '/periods/' + period.id, periodBody, 200, 'PUT');
  const third = await write(receiver, path + '/requests', { ...payload, submission_key: 'sample-submission-003' });
  const withdrawn = await write(receiver, path + '/requests/' + third.id + '/withdraw', {});
  assert.equal(withdrawn.decision.decision, 'withdrawn');
  assert.equal(withdrawn.decision.decided_by, mess.userId);
  await get(receiver, '/procurement/inventories/' + south.id + '/requests', 403);
  console.log('PASS: periods, catalogue, concurrent submission, decision, revision, closed window and withdrawal');

  await signIn(supplier, 403);
  const store = await Store.create({ name: 'Seller' });
  const profile = await Supplier.create({ name: 'Supplier', supplier_type: 'groceries' });
  const { ProcurementSeller } = await import('../models/procurement.js');
  await ProcurementSeller.create({ store_id: store.id, supplier_id: profile.id, verified_by: admin.userId });
  const db = sequelize.getQueryInterface();
  await db.bulkInsert('tbl_procurement_account', [{ user_id: supplier.userId, supplier_id: profile.id }]);
  await db.bulkInsert('tbl_procurement_supplier_inventory', [{ supplier_id: profile.id, inventory_id: north.id }]);
  const external = await signIn(supplier);
  const view = await get(external, overview(north), 200);
  assert.equal(view.inventory.supplier_name, profile.name);
  assert.equal(view.requests, undefined);
  await get(external, overview(south), 403);
  await store.update({ is_active: false });
  await get(external, overview(north), 403);
  await north.hostel.update({ is_active: false });
  await get(receiver, overview(north), 403);
  console.log('PASS: sign-in, default off, legacy policy, grants, inventory scope, delegated Admin, supplier binding and revocation');
} finally {
  if (server) server.close();
  await sequelize.close();
}
