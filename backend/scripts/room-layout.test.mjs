import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, buildPreset, createFloor, floorGeometry, floorIssues, floorSpaces, growToFit, nextId, parseSlot, readLayout, roomSlots, roomsBySlot, validateLayout } from '../../shared/roomLayout.js';
import { saveRoomLayout } from '../services/roomLayout.js';

const layoutOf = (...floors) => ({ version: 2, revision: 0, floors });
const angleWing = (degrees, inner = 3) => {
  const angle = ((180 - degrees) * Math.PI) / 180;
  const spaces = row => Array.from({ length: 3 }, (_, i) => ({ id: `${row}${i}`, type: 'room' }));
  return [{ id: 'w1', closed: false, trim: [0, 0], points: [[0, 0], [400, 0], [400 + 400 * Math.cos(angle), 400 * Math.sin(angle)]],
    sides: [{ outer: spaces('a'), inner: inner ? spaces('b') : [] }, { outer: spaces('c'), inner: inner ? spaces('d') : [] }] }];
};

test('every preset and 3 to 12 sided shapes are valid and free of overlaps', () => {
  const shapes = [...PRESETS.map(({ key }) => [key, buildPreset(key)]),
    ...Array.from({ length: 10 }, (_, i) => [`${i + 3} sides`, buildPreset('polygon', { sides: i + 3 })])];
  for (const [name, wings] of shapes) {
    const floor = createFloor(0, wings);
    assert.deepEqual(floorIssues(floor), [], name);
    assert.deepEqual(validateLayout(layoutOf(floor)).floors[0].wings, wings, name);
  }
  const hexagon = buildPreset('hexagon', { rooms: 4 });
  assert.equal(hexagon[0].points.length, 6);
  assert.equal(floorSpaces(createFloor(0, hexagon)).length, 24);
});
test('rooms on both sides never overlap from 45 to 180 degree corners', () => {
  for (let degrees = 45; degrees <= 180; degrees += 5) {
    assert.deepEqual(floorIssues(growToFit(createFloor(0, angleWing(degrees)))), [], `${degrees}°`);
  }
  assert.ok(floorIssues(createFloor(0, angleWing(35, 0))).some(issue => issue.kind === 'sharp'));
});
test('reports crossing sides, short sides and overlapping custom spaces; gaps may overlap', () => {
  const floor = createFloor(0, buildPreset('square'));
  const [a, b, c, d] = floor.wings[0].points;
  const crossed = { ...floor, wings: [{ ...floor.wings[0], points: [a, c, b, d] }] };
  assert.ok(floorIssues(crossed).some(issue => issue.kind === 'crossing'));
  const crowded = structuredClone(floor);
  for (let i = 0; i < 8; i++) crowded.wings[0].sides[0].outer.push({ id: `n${i}`, type: 'room' });
  assert.deepEqual(floorIssues(crowded).map(issue => issue.kind), ['short']);
  assert.deepEqual(floorIssues(growToFit(crowded)), []);
  const first = floorGeometry(floor).spaces[0];
  const covered = { ...floor, extras: [{ id: 'x1', name: 'Hall', x: first.center[0], y: first.center[1], w: 30, h: 30, rotation: 0 }] };
  assert.deepEqual(floorIssues(covered)[0].ids.sort(), [first.id, 'x1'].sort());
  covered.wings = structuredClone(covered.wings);
  covered.wings[0].sides[0].outer[0].type = 'gap';
  assert.deepEqual(floorIssues(covered), []);
});
test('"outside" survives a shape being turned inside out', () => {
  const floor = createFloor(0, buildPreset('square'));
  const mirrored = { ...floor, wings: [{ ...floor.wings[0], points: floor.wings[0].points.map(([x, y]) => [-x, y]) }] };
  assert.deepEqual(floorIssues(mirrored), []);
  assert.ok(floorGeometry(mirrored).bounds.width > 270 + 80);
});
test('converts all old shapes, keeps stored slots and repeats floors', () => {
  const base = { top_rooms: 6, bottom_rooms: 4, left_rooms: 4, right_rooms: 3, floors: 2, entrance_side: 'b' };
  const counts = { single: 6, square: 17, u: 13, l: 10 };
  for (const building_type of Object.keys(counts)) {
    const layout = readLayout({ ...base, building_type, open_side: 'b', orientation: 'tl', layout_json: null });
    assert.equal(layout.floors.length, 2);
    assert.equal(floorSpaces(layout.floors[1]).length, counts[building_type], building_type);
    for (const floor of layout.floors) assert.deepEqual(floorIssues(floor), [], building_type);
    validateLayout(layout);
  }
  for (const open_side of 'tblr') for (const orientation of ['tl', 'tr', 'bl', 'br']) for (const building_type of ['u', 'l']) {
    for (const entrance_side of 'tblr') assert.deepEqual(floorIssues(readLayout({ ...base, entrance_side, building_type, open_side, orientation }).floors[0]), []);
  }
  const old = readLayout({ ...base, building_type: 'square', layout_json: JSON.stringify({ '0-1': { typeKey: 'WASHROOM' }, '1-0': { typeKey: 'STUDENT', room_number: 'R-1147' }, '1-7': { typeKey: 'WARDEN' } }) });
  const types = Object.fromEntries(floorSpaces(old.floors[0]).map(space => [space.id, space.type]));
  assert.deepEqual([types['0-1'], types['1-0'], types['1-7']], ['washroom', 'room', 'office']);
  assert.ok(!JSON.stringify(old).includes('R-1147'));
  assert.ok(roomSlots(old).has('1-1-0'));
});
test('malformed saved data falls back to the stored shape', () => {
  for (const layout_json of ['{bad', '[]', '"text"', '{"seeded":true,"floors":3}', '{"version":2,"floors":[{}]}']) {
    assert.equal(floorSpaces(readLayout({ building_type: 'single', top_rooms: 3, floors: 1, layout_json }).floors[0]).length, 3);
  }
  assert.equal(readLayout(null), null);
});
test('slots keep floors apart and read older formats', () => {
  assert.deepEqual(parseSlot('0-1-0'), { floorId: '0', spaceId: '1-0' });
  assert.deepEqual(parseSlot('1-0'), { floorId: '0', spaceId: '1-0' });
  assert.deepEqual(parseSlot('f2-u8'), { floorId: 'f2', spaceId: 'u8' });
  for (const bad of [null, '', '-', '3-', '-u1']) assert.equal(parseSlot(bad), null);
  const map = roomsBySlot([{ id: 1, layout_slot: '0-u1' }, { id: 2, layout_slot: '1-u1' }, { id: 3, layout_slot: null }]);
  assert.deepEqual([map['0-u1'].id, map['1-u1'].id, Object.keys(map).length], [1, 2, 2]);
  assert.equal(nextId(createFloor(0, buildPreset('hexagon'))), 'u19');
});
test('rejects unsafe or inconsistent layouts and drops unknown fields', () => {
  const good = layoutOf(createFloor(0, buildPreset('hexagon')));
  const bad = change => { const copy = structuredClone(good); change(copy, copy.floors[0]); return () => validateLayout(copy); };
  assert.throws(bad(l => { l.version = 1; }), /could not be read/);
  assert.throws(bad(l => { l.floors = []; }), /1 to 20 floors/);
  assert.throws(bad(l => { l.floors.push({ ...l.floors[0], id: 'f2' }); }), /Two floors/);
  assert.throws(bad((l, f) => { f.name = ' '; }), /needs a name/);
  assert.throws(bad((l, f) => { f.wings[0].points.pop(); }), /do not match/);
  assert.throws(bad((l, f) => { f.wings[0].points[0][0] = Infinity; }), /not valid/);
  assert.throws(bad((l, f) => { f.wings[0].sides[0].outer[0].id = 'u2'; }), /repeated ID/);
  assert.throws(bad((l, f) => { f.wings[0].sides[0].outer[0].type = 'pool'; }), /unknown type/);
  assert.throws(bad((l, f) => { f.extras = [{ id: 'x1', name: 'x'.repeat(41), x: 0, y: 0, w: 50, h: 50 }]; }), /needs a name/);
  const extra = structuredClone(good);
  extra.hostel_id = 9; extra.floors[0].note = 'x';
  assert.ok(!/hostel_id|note/.test(JSON.stringify(validateLayout(extra))));
});

function fixtures({ rooms = [], saved = null, failSave = false } = {}) {
  const writes = [];
  let committed = false;
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const inside = options => assert.equal(options.transaction, transaction);
  const models = {
    Hostel: { findByPk: async (id, options) => { assert.equal(id, 2); inside(options); assert.equal(options.lock, 'UPDATE'); } },
    HostelLayout: {
      findOne: async options => { assert.equal(options.where.hostel_id, 2); inside(options); return saved && { ...saved, update: async (data, o) => { inside(o); if (failSave) throw new Error('Save failed'); writes.push(['layout', data]); return data; } }; },
      create: async (data, options) => { inside(options); writes.push(['layout', data]); return data; },
    },
    HostelRoom: { findAll: async options => { assert.equal(options.where.hostel_id, 2); inside(options); return rooms.map(room => ({ ...room, update: async (data, o) => { inside(o); writes.push([room.id, data.layout_slot]); } })); } },
    sequelize: { transaction: async fn => { const result = await fn(transaction); committed = true; return result; } },
  };
  return { models, writes, committed: () => committed };
}
const layout = layoutOf(createFloor(0, buildPreset('hexagon')), createFloor(1, buildPreset('t')));
const active = (id, layout_slot = null) => ({ id, is_active: true, layout_slot });

test('saves the plan, moves rooms and clears old positions', async () => {
  const f = fixtures({ rooms: [active(1), active(2, '0-u1'), active(3, '0-u9'), { id: 4, is_active: false, layout_slot: '0-u4' }] });
  const row = await saveRoomLayout({ layout, hostel_id: 9, placements: [{ room_id: 1, slot: '0-u1' }, { room_id: 2, slot: '1-u1' }] }, 2, f.models);
  assert.deepEqual(f.writes.slice(0, 4), [[1, '0-u1'], [2, '1-u1'], [3, null], [4, null]]);
  assert.deepEqual([row.hostel_id, row.building_type, row.floors, JSON.parse(row.layout_json).revision], [2, 'custom', 2, 1]);
  assert.ok(f.committed());
});
test('rejects bad placements before opening a transaction', async () => {
  for (const [placements, message] of [
    [undefined, /missing/], [[{ room_id: 1, slot: '0-u99' }], /not a room/], [[{ room_id: '1', slot: '0-u1' }], /not valid/],
    [[{ room_id: 1, slot: '0-u1' }, { room_id: 1, slot: '0-u2' }], /more than once/],
    [[{ room_id: 1, slot: '0-u1' }, { room_id: 2, slot: '0-u1' }], /same space/],
  ]) {
    const f = fixtures();
    await assert.rejects(saveRoomLayout({ layout, placements }, 2, f.models), error => error.status === 400 && message.test(error.message));
    assert.equal(f.writes.length, 0);
  }
});
test('rejects deleted rooms and rooms of another hostel', async () => {
  for (const rooms of [[], [{ id: 1, is_active: false, layout_slot: null }]]) {
    const f = fixtures({ rooms });
    await assert.rejects(saveRoomLayout({ layout, placements: [{ room_id: 1, slot: '0-u1' }] }, 2, f.models), { status: 400 });
    assert.deepEqual([f.writes.length, f.committed()], [0, false]);
  }
});
test('refuses to overwrite a newer save and does not commit a failed one', async () => {
  const saved = { building_type: 'custom', floors: 1, layout_json: JSON.stringify({ ...layout, revision: 3 }) };
  const stale = fixtures({ saved });
  await assert.rejects(saveRoomLayout({ layout, placements: [] }, 2, stale.models), { status: 409 });
  assert.equal(stale.writes.length, 0);
  const failing = fixtures({ saved, failSave: true });
  await assert.rejects(saveRoomLayout({ layout: { ...layout, revision: 3 }, placements: [] }, 2, failing.models), /Save failed/);
  assert.equal(failing.committed(), false);
});

test('preserves custom facility labels and annotations through validation and geometry', () => {
  const floor = createFloor(0, buildPreset('hexagon'));
  const [first, second] = floor.wings[0].sides[0].outer;
  Object.assign(first, { type: 'reception', label: 'Front reception' });
  Object.assign(second, { label: 'Store (unused)' });
  const layout = validateLayout(layoutOf(floor));
  const labels = floorGeometry(layout.floors[0]).spaces.map(space => space.label).filter(Boolean);
  assert.deepEqual(labels, ['Front reception', 'Store (unused)']);
  assert.equal(roomSlots(layout).has(`0-${first.id}`), false);
  assert.equal(roomSlots(layout).has(`0-${second.id}`), true);
});

test('validates free room coordinates, keeps room slots, and detects corridor collisions', () => {
  const floor = createFloor(0, buildPreset('hexagon'));
  floor.freeSpaces = [{ id: 'free1', type: 'room', label: 'Mess', x: 0, y: 0, w: 54, h: 48, rotation: 15 }];
  const layout = validateLayout(layoutOf(floor));
  assert.equal(roomSlots(layout).has('0-free1'), true);
  assert.deepEqual(floorIssues(layout.floors[0]), []);
  const [x, y] = floor.wings[0].points[0];
  Object.assign(floor.freeSpaces[0], { x, y });
  assert.ok(floorIssues(floor).some(issue => issue.ids?.includes('free1')));
});

test('saves individual slot dimensions and detects oversized rooms', () => {
  const floor = createFloor(0, buildPreset('hexagon'));
  const [room, facility] = floor.wings[0].sides[0].outer;
  Object.assign(room, { w: 35, h: 60 });
  Object.assign(facility, { type: 'store', w: 32, h: 40 });
  const saved = validateLayout(layoutOf(floor)).floors[0];
  const shapes = floorGeometry(saved).spaces;
  assert.equal(shapes.find(space => space.id === room.id).width, 35);
  assert.equal(shapes.find(space => space.id === room.id).height, 60);
  assert.equal(shapes.find(space => space.id === facility.id).height, 40);
  assert.deepEqual(floorIssues(saved), []);
  room.w = 180;
  assert.ok(floorIssues(floor).some(issue => issue.ids?.includes(room.id)));
  room.h = 5;
  assert.throws(() => validateLayout(layoutOf(floor)), /height/);
});
