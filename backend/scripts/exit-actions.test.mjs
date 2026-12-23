import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, availableActions, reductionDaysFor } from '../services/exitActions.js';
import { settlement } from '../services/exitSettle.js';
import { escalationStages } from '../services/exitNotices.js';
import { closesAt, eligible, state } from '../services/exitApprovals.js';
import { mayVerify, movementHistory, movementStatus } from '../services/exitMovement.js';

const ist = value => Date.parse(value + '+05:30');
const warden = { id: 3, name: 'Warden', role: 'Warden' };
const parent = { id: 5, name: 'Parent', role: 'Parent' };
const trip = { depart: '2027-01-04T10:00', returnAt: '2027-01-10T18:00', purpose: 'Home' };
const approved = [{ name: 'Checkout', status: 'Approved', requirement: 'Required', tasks: [] }];
const sample = extra => ({ id: 7, student_id: 9, hostel_id: 1, status: 'Ready for checkout', trip: { ...trip },
  items: approved, history: [], snapshot: { resolved: true, policy: { expiry: 24, grace: 15, minimum: 2, cap: 10, categories: ['Home'] } }, ...extra });
const kinds = (row, role, now) => availableActions(row, role, ist(now)).map(a => a.kind);
const act = (row, actor, body, now) => Object.assign(row, applyAction(row, actor, { revision: row.history.length, ...body }, ist(now)));

test('an unused request closes at the earlier of the policy window and the planned return', () => {
  assert.equal(closesAt(sample()), ist('2027-01-05T10:00'));
  assert.equal(closesAt(sample({ trip: { ...trip, returnAt: '2027-01-04T15:00' } })), ist('2027-01-04T15:00'));
  for (const status of ['Pending', 'Correction required', 'Ready for checkout'])
    assert.equal(movementStatus(sample({ status }), ist('2027-01-06T00:00')), 'Checkout expired');
});

test('a refused gate pass or an unanswered optional item does not stop checkout', () => {
  const item = (name, status, requirement = 'Required') => ({ name, status, requirement });
  assert.equal(state([item('Checkout', 'Approved'), item('Gate pass', 'Rejected')]), 'Ready for checkout');
  assert.equal(state([item('Checkout', 'Approved'), item('Gate pass', 'Pending', 'Optional')]), 'Ready for checkout');
  assert.equal(state([item('Checkout', 'Rejected')]), 'Rejected');
  assert.equal(eligible({ status: 'Checkout expired', trip, items: [], snapshot: {} }, { name: 'Checkout', status: 'Pending', current: ['Warden'], tasks: [{ role: 'Warden', done: false }] }, 'Warden'), false);
});

test('the warden records missed scans, and only then', () => {
  const row = sample();
  assert.deepEqual(kinds(row, 'Warden', '2027-01-04T09:00'), ['revoke']);
  assert.deepEqual(kinds(row, 'Warden', '2027-01-04T11:00'), ['checkout', 'revoke']);
  assert.throws(() => act(row, warden, { kind: 'checkout' }, '2027-01-04T11:00'), /reason/);
  assert.throws(() => act(row, warden, { kind: 'checkout', note: 'Phone dead', time: '2027-01-04T12:00' }, '2027-01-04T11:00'), /already passed/);
  act(row, warden, { kind: 'checkout', note: 'Phone dead', time: '2027-01-04T10:30' }, '2027-01-04T11:00');
  assert.equal(row.status, 'Currently outside');
  assert.equal(row.history.at(-1).unverified, true);
  assert.deepEqual(kinds(row, 'Warden', '2027-01-05T11:00'), ['checkin', 'void']);
  assert.throws(() => act(row, warden, { kind: 'checkin', note: 'Seen', time: '2027-01-04T10:00' }, '2027-01-05T11:00'), /before the checkout/);
  act(row, warden, { kind: 'checkin', note: 'Seen in the hostel' }, '2027-01-05T11:00');
  assert.equal(row.status, 'Completed');
});

test('undoing a mistaken checkout removes it from movement history', () => {
  const row = sample();
  act(row, warden, { kind: 'checkout', note: 'Scanned the wrong student' }, '2027-01-04T11:00');
  act(row, warden, { kind: 'void', note: 'Still in the room' }, '2027-01-04T11:05');
  assert.equal(row.status, 'Cancelled');
  assert.deepEqual(movementHistory(row), []);
});

test('a later return needs the parent who approved the trip, then the warden', () => {
  const row = sample({ status: 'Currently outside', history: [{ actorRole: 'Parent', action: 'Approved' },
    { action: 'Hostel checkout', checkpoint: 'checkout', at: '2027-01-04T05:00:00Z' },
    { action: 'Extension requested', returnAt: '2027-01-12T18:00', note: 'Family function' }] });
  assert.deepEqual(availableActions(row, 'Warden', ist('2027-01-09T10:00'))[0].buttons.map(b => b[0]), ['reject']);
  act(row, parent, { kind: 'extension' }, '2027-01-09T10:00');
  act(row, warden, { kind: 'extension' }, '2027-01-09T11:00');
  assert.equal(row.trip.returnAt, '2027-01-12T18:00');
  assert.ok(!kinds(row, 'Warden', '2027-01-09T12:00').includes('extension'));
});

test('mess reduction counts only whole verified days away', () => {
  const row = sample({ status: 'Completed', items: [...approved, { name: 'Mess reduction', status: 'Approved' }], history: [
    { action: 'Hostel checkout', checkpoint: 'checkout', at: '2027-01-04T05:00:00Z' },
    { action: 'Hostel check-in', checkpoint: 'checkin', at: '2027-01-08T12:00:00Z' }] });
  assert.deepEqual(reductionDaysFor(row), ['2027-01-05', '2027-01-06', '2027-01-07']);
  assert.deepEqual(kinds(row, 'Warden', '2027-01-09T00:00'), ['mess']);
  row.history.push({ action: 'Mess reduction posted' });
  assert.deepEqual(kinds(row, 'Warden', '2027-01-09T00:00'), []);
});

test('vacate and transfer close the open trip instead of being blocked', () => {
  const actor = { id: 3, name: 'Warden' };
  assert.equal(settlement(sample(), { kind: 'vacate', actor }).status, 'Cancelled');
  const outside = sample({ status: 'Currently outside' });
  assert.equal(settlement(outside, { kind: 'vacate', actor }).status, 'Completed');
  assert.equal(settlement(outside, { kind: 'transfer', targetHostelId: 2, actor }).hostel_id, 2);
  assert.equal(settlement(sample({ status: 'Completed' }), { kind: 'vacate', actor }), null);
});

test('overdue reaches the warden, the parent, then the associate warden', () => {
  const row = sample({ status: 'Currently outside' });
  const stages = now => escalationStages(row, ist(now)).map(s => s.stage);
  assert.deepEqual(stages('2027-01-10T18:30'), []);
  assert.deepEqual(stages('2027-01-10T19:30'), ['warden']);
  assert.deepEqual(stages('2027-01-11T09:00'), ['warden', 'parent', 'associate']);
});

test('the college gate can still record a return after hostel check-in', () => {
  const row = sample({ status: 'Completed', trip: { ...trip, requestType: 'checkout_and_gate_pass' },
    items: [...approved, { name: 'Gate pass', status: 'Approved' }], history: [
      { checkpoint: 'checkout' }, { checkpoint: 'campusExit' }, { checkpoint: 'checkin' }] });
  assert.equal(mayVerify({ ...row, snapshot: { policy: { exit: 'Optional', entry: 'Optional' } } }, { role: 'security', assignment: 'Both' }, 'campusReturn'), true);
});
