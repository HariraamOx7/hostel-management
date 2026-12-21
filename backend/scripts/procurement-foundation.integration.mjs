// Run only on an empty disposable schema. The dedicated pipe avoids any
// connection to the normal application server, including on setup failure.
import assert from 'node:assert/strict';
import sequelize from '../config/database.js';
import { up, down } from '../migrations/20261219000000-procurement-foundation.js';
import {
  ProcurementSeller, ProcurementPeriod, ProcurementPeriodItem,
  ProcurementRequest, ProcurementRequestLine, ProcurementDecision,
} from '../models/procurement.js';
import { Hostel, Inventory, Item, ItemCategory, Role, Store, Supplier, UOM, User } from '../models/index.js';

const pipe = process.env.PROCUREMENT_TEST_PIPE;
assert.match(pipe || '', /^codex_procurement_\d+$/);
assert.equal(sequelize.config.database, 'codex_procurement_test');
sequelize.connectionManager.config.dialectOptions = { socketPath: '\\\\.\\pipe\\' + pipe };

try {
  assert.deepEqual(await sequelize.getQueryInterface().showAllTables(), []);
  for (const model of [Role, Hostel, User, Inventory, UOM, ItemCategory, Item, Store, Supplier]) {
    // Set up only the existing application's parent tables.
    await model.sync();
  }
  await up();
  await down();
  await up();

  const role = await Role.create({ roleName: 'mess' });
  const actor = await User.create({
    userName: 'Procurement fixture', userMail: 'buyer@example.invalid',
    password: 'fixture-only', roleId: role.roleId,
  });
  const inventory = await Inventory.create({ name: 'Shared kitchen' });
  const category = await ItemCategory.create({ name: 'Grains' });
  const unit = await UOM.create({ name: 'Kilogram', abbreviation: 'kg', type: 'weight' });
  const item = await Item.create({ name: 'Rice', category_id: category.id, unit_id: unit.id });
  const seller = await Store.create({ name: 'Test seller' });
  const supplier = await Supplier.create({ name: 'Test supplier', supplier_type: 'groceries' });
  const second = await Supplier.create({ name: 'Test supplier', supplier_type: 'groceries' });
  assert.equal(await ProcurementSeller.count(), 0);
  const link = { supplier_id: supplier.id, store_id: seller.id, verified_by: actor.userId };
  await ProcurementSeller.create(link);
  await assert.rejects(ProcurementSeller.create({ ...link, supplier_id: second.id }), { name: 'SequelizeUniqueConstraintError' });
  await assert.rejects(seller.destroy(), { name: 'SequelizeForeignKeyConstraintError' });

  const period = await ProcurementPeriod.create({
    name: 'December', target_month: '2026-12-01', opens_at: new Date('2026-12-01T00:00Z'),
    closes_at: new Date('2026-12-20T00:00Z'), created_by: actor.userId,
  });
  await assert.rejects(sequelize.query('UPDATE tbl_procurement_period SET closes_at = opens_at'),
    error => error.original?.errno === 3819);
  const catalogue = { period_id: period.id, item_id: item.id };
  await ProcurementPeriodItem.create(catalogue);
  await assert.rejects(ProcurementPeriodItem.create(catalogue), { name: 'SequelizeUniqueConstraintError' });
  const header = {
    code: 'REQ-001', inventory_id: inventory.id, period_id: period.id, requested_by: actor.userId,
    revision: 1, status: 'submitted', submission_key: 'first', submitted_at: new Date(), payload_hash: 'a'.repeat(64),
  };
  const request = await ProcurementRequest.create(header);
  await assert.rejects(ProcurementRequest.create({ ...header, submission_key: 'other' }), { name: 'SequelizeUniqueConstraintError' });
  await assert.rejects(ProcurementRequest.create({ ...header, code: 'REQ-002' }), { name: 'SequelizeUniqueConstraintError' });
  const line = {
    request_id: request.id, item_id: item.id, item_name: item.name, unit_id: unit.id,
    unit: unit.abbreviation, quantity: '12.50', estimated_unit_price: '52.25',
  };
  await ProcurementRequestLine.create(line);
  await assert.rejects(ProcurementRequestLine.create(line), { name: 'SequelizeUniqueConstraintError' });
  await assert.rejects(sequelize.query('UPDATE tbl_procurement_request_line SET quantity = 0'),
    error => error.original?.errno === 3819);
  const decision = { request_id: request.id, decided_by: actor.userId, decision: 'returned' };
  await assert.rejects(ProcurementDecision.create(decision), /reason is required/);
  await ProcurementDecision.create({ ...decision, remarks: 'Check quantity' });
  await request.update({ status: 'returned' });
  await assert.rejects(ProcurementDecision.create({ ...decision, decision: 'approved' }), { name: 'SequelizeUniqueConstraintError' });
  const revised = await ProcurementRequest.create({ ...header, revision: 2, submission_key: 'second', payload_hash: 'b'.repeat(64) });
  await ProcurementRequestLine.create({ ...line, request_id: revised.id, quantity: '15.00' });
  await item.update({ name: 'Renamed rice' });
  await up();
  await assert.rejects(down(), /records exist/);
  assert.equal(await ProcurementSeller.count(), 1);
  assert.equal(await ProcurementDecision.count(), 1);
  const lines = await ProcurementRequestLine.findAll({ order: [['id', 'ASC']] });
  assert.deepEqual(lines.map(row => [row.item_name, Number(row.quantity)]), [['Rice', 12.5], ['Rice', 15]]);
  console.log('PASS: repeat migration, guarded rollback, supplier mapping, catalogue, revision history, decisions and database constraints');
} finally {
  await sequelize.close();
}
