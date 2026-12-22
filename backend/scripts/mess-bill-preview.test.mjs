import assert from 'node:assert/strict';
import test from 'node:test';
import { previewMessBills } from '../controllers/messController.js';
import { Hostel, MessBill, MessBillingSnapshot } from '../models/index.js';
import { Inventory, InventoryHostel } from '../models/inventory.js';
import { InventoryBillingPolicy } from '../models/inventoryBilling.js';

const mockRes = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.body = payload; return this; },
});

test('previewMessBills rejects invalid billing month or year with 400 before reading DB', async (t) => {
  t.mock.method(InventoryHostel, 'findByPk', async () => assert.fail('Must not query DB on invalid period'));
  const res = mockRes();
  await previewMessBills({ query: { month: '13', year: '2026' }, user: { role: 'warden', hostel_id: 1 } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
});

test('previewMessBills returns exact server-calculated counts and totals for a shared two-hostel scope without writes', async (t) => {
  t.mock.method(MessBill, 'create', async () => assert.fail('Preview must never create bills'));
  t.mock.method(MessBillingSnapshot, 'create', async () => assert.fail('Preview must never create snapshots'));
  t.mock.method(InventoryHostel, 'findByPk', async () => ({ hostel_id: 7, inventory_id: 3 }));
  t.mock.method(Inventory, 'findByPk', async () => ({ id: 3, name: 'Central Mess' }));
  t.mock.method(InventoryHostel, 'findAll', async () => [{ hostel_id: 7 }, { hostel_id: 8 }]);
  t.mock.method(Hostel, 'findAll', async () => [{ id: 7, name: 'North Block' }, { id: 8, name: 'South Block' }]);
  t.mock.method(InventoryBillingPolicy, 'findOne', async () => ({
    inventory_id: 3, mode: 'shared', hostel_ids: [7, 8], effective_from: '2026-01-01',
  }));
  t.mock.method(InventoryBillingPolicy, 'findAll', async () => [{
    id: 1, inventory_id: 3, mode: 'shared', hostel_ids: [7, 8], effective_from: '2026-01-01',
  }]);
  t.mock.method(MessBillingSnapshot, 'count', async () => 1);
  t.mock.method(MessBillingSnapshot, 'findOne', async ({ where }) => ({
    payload: {
      data: where.hostel_id === 7
        ? [
          { studentId: '101', name: 'Asha', college: 'NEC', finalAmount: 1500, messAmount: 1500, additionalAmount: 0, bedCharges: 0, hinduIndianExpress: 0, waterCharges: 0 },
          { studentId: '102', name: 'Asha', college: 'NEC', finalAmount: 1600, messAmount: 1600, additionalAmount: 0, bedCharges: 0, hinduIndianExpress: 0, waterCharges: 0 },
        ]
        : [
          { studentId: '201', name: 'Karthik', college: 'LAPC', finalAmount: 1800, messAmount: 1800, additionalAmount: 0, bedCharges: 0, hinduIndianExpress: 0, waterCharges: 0 },
        ],
      calculation: { dailyRate: 60, finalized: true, billing: { dates: ['2027-01-01'], byStudent: [] } },
    },
  }));
  t.mock.method(MessBill, 'findAll', async ({ where }) => where.hostel_id === 7 ? [{ student_id: '101' }] : []);

  const res = mockRes();
  await previewMessBills({ query: { month: '1', year: '2027' }, user: { role: 'mess', hostel_id: 7 } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.scopeLabel, 'Central Mess (North Block, South Block)');
  assert.equal(res.body.data.dailyRate, 60);
  assert.equal(res.body.data.studentCount, 3);
  assert.equal(res.body.data.existingBillsCount, 1);
  assert.equal(res.body.data.newBillsCount, 2);
  assert.equal(res.body.data.grandTotal, 4900);
  assert.equal(res.body.data.newBillsAmount, 3400);
  assert.equal(res.body.data.legacyConflict, false);
});

test('previewMessBills flags legacy conflict and sets newBillsCount to 0 when bills exist without a snapshot', async (t) => {
  t.mock.method(MessBill, 'create', async () => assert.fail('Preview must never create bills'));
  t.mock.method(InventoryHostel, 'findByPk', async () => null);
  t.mock.method(InventoryBillingPolicy, 'findAll', async () => []);
  t.mock.method(MessBillingSnapshot, 'count', async () => 0);
  t.mock.method(MessBillingSnapshot, 'findOne', async () => ({
    payload: {
      data: [{ studentId: '101', name: 'Asha', college: 'NEC', finalAmount: 1500, messAmount: 1500, additionalAmount: 0, bedCharges: 0, hinduIndianExpress: 0, waterCharges: 0 }],
      calculation: { dailyRate: 50, finalized: true, billing: { dates: ['2027-01-01'], byStudent: [] } },
    },
  }));
  t.mock.method(MessBill, 'findAll', async () => [{ student_id: '999' }]);

  const res = mockRes();
  await previewMessBills({ query: { month: '1', year: '2027' }, user: { role: 'warden', hostel_id: 7 } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.legacyConflict, true);
  assert.equal(res.body.data.newBillsCount, 0);
  assert.equal(res.body.data.newBillsAmount, 0);
  assert.equal(res.body.data.grandTotal, 1500);
});
