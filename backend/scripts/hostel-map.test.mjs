import test from 'node:test';
import assert from 'node:assert/strict';
import { complaintRoomId, readHostelMap, readRoomDetail } from '../services/hostelMap.js';
import { apiPermission, canCallApi } from '../../shared/permissionRoutes.js';
import { defaultPermissions, screenForView } from '../../shared/permissions.js';

const row = value => ({ ...value, toJSON: () => value });
const person = (userId, userName, extra = {}) => ({ userId, userName, roll_number: `R${userId}`, resident_type: 'student', department_name: 'CSE', ...extra });
const room = (id, hostel_id, people, extra = {}) => row({ id, hostel_id, room_number: String(100 + id), layout_slot: null, floor: 0, is_active: true, room_category: 'student',
  availability: 'available', occupancy_count: people.length, RoomType: { name: 'Double', capacity: 2 },
  tbl_RoomAllotments: people.map(item => ({ id: item.userId, allotment_date: '2026-07-01', AllotmentStudent: item })), ...extra });
const rooms = [
  room(1, 10, [person(1, 'Asha'), person(2, 'Bala')]),
  room(2, 10, []),
  room(3, 10, [person(9, 'Mr Staff', { resident_type: 'staff' })], { room_category: 'staff' }),
  room(4, 10, [], { availability: 'unavailable', unavailable_reason: 'Leak' }),
  room(5, 20, [person(5, 'Other hostel')]),
];
const complaints = [
  { id: 1, room_id: 1, student_id: 1, subject: 'Fan', status: 'submitted', priority: 'high', Student: person(1, 'Asha') },
  { id: 2, room_id: 1, student_id: 2, subject: 'Private', status: 'in_progress', priority: 'low', Student: person(2, 'Bala') },
  { id: 3, room_id: 1, student_id: 1, subject: 'Old', status: 'resolved', priority: 'low', Student: person(1, 'Asha') },
];
// Applies the filters the service sends, so a missing hostel or owner filter shows up here.
const only = value => (value && typeof value === 'object' ? value[Object.getOwnPropertySymbols(value)[0]] : [value]);
const filter = (items, where) => items.filter(item => Object.entries(where).every(([key, value]) => only(value).includes(item[key])));
const hostels = [{ id: 10, name: 'North', is_active: true }, { id: 20, name: 'South', is_active: true }];
const students = [{ userId: 1, hostel_id: 10, status: true }];
const deps = {
  models: {
    Hostel: { findAll: async ({ where }) => filter(hostels, where) },
    ParentStudent: { findAll: async ({ where }) => (where.parent_id === 50 ? [{ student_id: 1 }] : []) },
    User: { findAll: async ({ where }) => filter(students, where) },
    HostelRoom: { findAll: async ({ where }) => filter(rooms, where), findOne: async ({ where }) => filter(rooms, where)[0] || null },
    HostelLayout: { findOne: async () => null },
    Complaint: { findAll: async ({ where }) => filter(complaints, where).map(row) },
    HostelMaintenance: { findAll: async () => [{ id: 1, issue_type: 'Tap' }] },
    RoomType: {}, RoomAllotment: {},
  },
  loadScope: async () => ({ colleges: ['nec'], hostels: [{ id: 10, name: 'North' }] }),
  residents: async () => [{ id: 1 }],
};
const users = {
  admin: { role: 'admin', userId: 99 }, warden: { role: 'warden', userId: 98, hostel_id: 10 },
  principal: { role: 'principal', userId: 97 }, associate_warden: { role: 'associate_warden', userId: 96 },
  student: { role: 'student', userId: 1, hostel_id: 10, resident_type: 'student' }, parent: { role: 'parent', userId: 50 },
};
const names = data => data.occupants.map(item => item.name);

test('staff see every room and all residents they are responsible for', async () => {
  for (const role of ['admin', 'warden']) {
    const map = await readHostelMap(users[role], 10, deps);
    assert.equal(map.rooms.length, 4);
    assert.deepEqual(names(map.rooms[0]), ['Asha', 'Bala']);
    assert.equal(map.rooms[0].openComplaints, 2);
  }
  const detail = await readRoomDetail(users.warden, 1, deps);
  assert.deepEqual(detail.complaints.map(item => item.id), [1, 2, 3]);
  assert.equal(detail.maintenance.length, 1);
  assert.equal((await readRoomDetail(users.warden, 4, deps)).closed.reason, 'Leak');
});

test('principal and associate warden only see people from their colleges', async () => {
  for (const role of ['principal', 'associate_warden']) {
    const detail = await readRoomDetail(users[role], 1, deps);
    assert.deepEqual(names(detail), ['Asha']);
    assert.equal(detail.others, 1);
    assert.deepEqual(detail.complaints.map(item => item.id), [1, 3]);
    assert.ok(!JSON.stringify(detail).includes('Bala'));
  }
});

test('a student sees roommates but only their own complaints, and no staff or closed rooms', async () => {
  const map = await readHostelMap(users.student, undefined, deps);
  assert.deepEqual(map.rooms.map(item => item.id), [1, 2]);
  assert.equal(map.rooms[0].mine, true);
  assert.equal(map.rooms[0].openComplaints, 1);
  assert.equal(map.rooms[1].canRequest, true);
  const detail = await readRoomDetail(users.student, 1, deps);
  assert.deepEqual(names(detail), ['Asha', 'Bala']);
  assert.deepEqual(detail.complaints.map(item => item.id), [1, 3]);
  assert.deepEqual(detail.maintenance, []);
  assert.ok(!('department' in detail.occupants[1]) && !('since' in detail.occupants[1]));
  await assert.rejects(readRoomDetail(users.student, 3, deps), { status: 404 });
});

test('a parent sees only their own child named', async () => {
  const map = await readHostelMap(users.parent, undefined, deps);
  assert.deepEqual(map.hostels.map(item => item.id), [10]);
  assert.deepEqual(names(map.rooms[0]), ['Asha']);
  assert.equal(map.rooms[0].others, 1);
  assert.ok(!JSON.stringify([map, await readRoomDetail(users.parent, 1, deps)]).includes('Bala'));
  assert.deepEqual((await readHostelMap({ role: 'parent', userId: 51 }, undefined, deps)).rooms, []);
});

test('nobody reaches a hostel outside their access', async () => {
  for (const role of ['warden', 'principal', 'associate_warden', 'student', 'parent']) {
    await assert.rejects(readHostelMap(users[role], 20, deps), { status: 403 });
    await assert.rejects(readRoomDetail(users[role], 5, deps), { status: 404 });
  }
  await assert.rejects(readHostelMap({ role: 'mess', userId: 1, hostel_id: 10 }, 10, deps), { status: 403 });
});

test('a room complaint takes the room the resident lives in', async () => {
  const RoomAllotment = { findOne: async ({ where }) => (where.student_id === 1 && where.is_active ? { room_id: 7 } : null) };
  assert.equal(await complaintRoomId({ category: 'room', studentId: 1, RoomAllotment }), 7);
  assert.equal(await complaintRoomId({ category: 'room', studentId: 2, RoomAllotment }), null);
  assert.equal(await complaintRoomId({ category: 'mess', studentId: 1, RoomAllotment }), null);
});

test('the layout is open to all six roles and read only', () => {
  const grants = defaultPermissions();
  for (const role of Object.keys(users)) assert.ok(canCallApi(grants, role, '/api/hostel-layout/rooms/1', 'GET'), role);
  for (const role of ['mess', 'security', 'tutor', 'supplier']) assert.ok(!canCallApi(grants, role, '/api/hostel-layout', 'GET'), role);
  assert.deepEqual(apiPermission('/api/hostel-layout', 'POST', 'warden'), { any: [] });
  assert.equal(screenForView('hostel-layout', 'parent'), 'hostel-layout');
  assert.equal(screenForView('dashboard', 'parent'), 'parent-portal');
});
