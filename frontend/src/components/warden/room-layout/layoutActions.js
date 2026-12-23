import {
  LAYOUT_LIMITS, ROOM_DEPTH, CORRIDOR, buildPreset, createFloor, floorGeometry, floorIssues, floorSpaces, formatSlot,
  growToFit, nextId, roomSlots,
} from '../../../../../shared/roomLayout.js';

// Every edit is a plain function: (state, ...) => next state, where state is
// { layout, placements: { [roomId]: "floorId-spaceId" } }. Undo keeps old states.

const round = value => Math.round(value * 10) / 10;
export const getFloor = (state, floorId) => state.layout.floors.find(floor => floor.id === floorId);

// A room whose space disappeared goes back to the list.
function prune(state) {
  const available = roomSlots(state.layout);
  return { ...state, placements: Object.fromEntries(Object.entries(state.placements).filter(([, slot]) => available.has(slot))) };
}

export function updateFloor(state, floorId, change) {
  return prune({ ...state, layout: { ...state.layout, floors: state.layout.floors.map(floor => (floor.id === floorId ? change(floor) : floor)) } });
}

const updateWing = (floor, wingId, change) => ({ ...floor, wings: floor.wings.map(wing => (wing.id === wingId ? change(wing) : wing)) });

export const placedOn = (state, floorId) => Object.fromEntries(Object.entries(state.placements)
  .filter(([, slot]) => slot.startsWith(`${floorId}-`)).map(([roomId, slot]) => [slot.slice(floorId.length + 1), Number(roomId)]));

export const emptySpaces = (state, floorId, spaces = floorSpaces(getFloor(state, floorId))) => {
  const used = placedOn(state, floorId);
  return spaces.filter(space => space.type === 'room' && !used[space.id]);
};

/* ---------- Shape ---------- */

// The nearest place to `from` where a custom space touches nothing else.
function freeSpot(floor, extra, from) {
  const { bounds } = floorGeometry({ ...floor, extras: [] });
  const others = floor.extras.filter(item => item.id !== extra.id);
  const spots = [];
  const beyond = Math.max(extra.w, extra.h) / 2 + 20;
  for (let y = -beyond; y <= bounds.height + beyond; y += 20) for (let x = -beyond; x <= bounds.width + beyond; x += 20) spots.push([round(bounds.x + x), round(bounds.y + y)]);
  spots.sort((a, b) => Math.hypot(a[0] - from[0], a[1] - from[1]) - Math.hypot(b[0] - from[0], b[1] - from[1]));
  return spots.find(([x, y]) => !floorIssues({ ...floor, extras: [...others, { ...extra, x, y }] }).some(issue => issue.ids?.includes(extra.id)));
}

// After a shape change, custom spaces that ended up on top of something move aside.
const clearExtras = floor => floor.extras.reduce((next, extra) => {
  if (!floorIssues(next).some(issue => issue.ids?.includes(extra.id))) return next;
  const spot = freeSpot(next, extra, [extra.x, extra.y]);
  return spot ? { ...next, extras: next.extras.map(item => (item.id === extra.id ? { ...item, x: spot[0], y: spot[1] } : item)) } : next;
}, floor);

// Rooms already on the floor move into the new shape in the same order.
export function replaceShape(state, floorId, key, options) {
  const used = placedOn(state, floorId);
  const roomIds = floorSpaces(getFloor(state, floorId)).map(space => used[space.id]).filter(Boolean);
  const cleared = { ...state, placements: Object.fromEntries(Object.entries(state.placements).filter(([, slot]) => !slot.startsWith(`${floorId}-`))) };
  const next = updateFloor(cleared, floorId, floor => clearExtras({ ...floor, wings: buildPreset(key, options) }));
  return fillRooms(next, floorId, roomIds);
}

function resizeRow(floor, row, count) {
  if (count <= row.length) return row.slice(0, count);
  const first = Number(nextId(floor).slice(1));
  return [...row, ...Array.from({ length: count - row.length }, (_, index) => ({ id: `u${first + index}`, type: 'room' }))];
}

export function setRowCount(state, floorId, wingId, side, row, count) {
  return updateFloor(state, floorId, floor => growToFit(updateWing(floor, wingId, wing => ({
    ...wing, sides: wing.sides.map((item, index) => (index === side ? { ...item, [row]: resizeRow(floor, item[row], count) } : item)),
  }))));
}

export function copySideCounts(state, floorId, wingId, side) {
  const wing = getFloor(state, floorId).wings.find(item => item.id === wingId);
  const { outer, inner } = wing.sides[side];
  return wing.sides.reduce((next, _, index) => setRowCount(setRowCount(next, floorId, wingId, index, 'outer', outer.length),
    floorId, wingId, index, 'inner', inner.length), state);
}

// Pulls an almost-regular angle onto the nearest 15 degrees.
export function snapPoint(wing, corner, point) {
  const count = wing.points.length;
  const anchor = wing.points[corner > 0 ? corner - 1 : wing.closed ? count - 1 : 1];
  const dx = point[0] - anchor[0];
  const dy = point[1] - anchor[1];
  const step = Math.PI / 12;
  const angle = Math.atan2(dy, dx);
  const nearest = Math.round(angle / step) * step;
  if (Math.abs(angle - nearest) > 0.045) return point;
  const length = Math.hypot(dx, dy);
  return [anchor[0] + length * Math.cos(nearest), anchor[1] + length * Math.sin(nearest)];
}

export function moveCorner(state, floorId, wingId, corner, point, snap = false) {
  return updateFloor(state, floorId, floor => updateWing(floor, wingId, wing => {
    const [x, y] = snap ? snapPoint(wing, corner, point) : point;
    return { ...wing, points: wing.points.map((item, index) => (index === corner ? [round(x), round(y)] : item)) };
  }));
}

export function addCorner(state, floorId, wingId, side) {
  const wing = getFloor(state, floorId).wings.find(item => item.id === wingId);
  if (wing.points.length >= LAYOUT_LIMITS.corners) return state;
  return updateFloor(state, floorId, floor => growToFit(updateWing(floor, wingId, item => {
    const a = item.points[side];
    const b = item.points[(side + 1) % item.points.length];
    const middle = [round((a[0] + b[0]) / 2), round((a[1] + b[1]) / 2)];
    const { outer, inner } = item.sides[side];
    const half = row => Math.ceil(row.length / 2);
    return {
      ...item, points: item.points.toSpliced(side + 1, 0, middle),
      sides: item.sides.toSpliced(side, 1, { outer: outer.slice(0, half(outer)), inner: inner.slice(0, half(inner)) },
        { outer: outer.slice(half(outer)), inner: inner.slice(half(inner)) }),
    };
  })));
}

export const canRemoveCorner = wing => wing.points.length > (wing.closed ? 3 : 2);

export function removeCorner(state, floorId, wingId, corner) {
  if (!canRemoveCorner(getFloor(state, floorId).wings.find(wing => wing.id === wingId))) return state;
  return updateFloor(state, floorId, floor => growToFit(updateWing(floor, wingId, wing => {
    const points = wing.points.toSpliced(corner, 1);
    const last = wing.points.length - 1;
    if (!wing.closed && corner === 0) return { ...wing, points, sides: wing.sides.slice(1) };
    if (!wing.closed && corner === last) return { ...wing, points, sides: wing.sides.slice(0, -1) };
    // The two sides that met at the corner become one, keeping their rooms.
    const before = (corner - 1 + wing.sides.length) % wing.sides.length;
    const joined = {
      outer: [...wing.sides[before].outer, ...wing.sides[corner].outer], inner: [...wing.sides[before].inner, ...wing.sides[corner].inner],
    };
    const sides = wing.sides.map((side, index) => (index === before ? joined : side)).toSpliced(corner, 1);
    return { ...wing, points, sides };
  })));
}

export function rotateFloor(state, floorId, degrees = 15) {
  const angle = (degrees * Math.PI) / 180;
  return updateFloor(state, floorId, floor => {
    const { bounds } = floorGeometry({ ...floor, extras: [] });
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    const turn = ([x, y]) => [round(cx + (x - cx) * Math.cos(angle) - (y - cy) * Math.sin(angle)), round(cy + (x - cx) * Math.sin(angle) + (y - cy) * Math.cos(angle))];
    return {
      ...floor, wings: floor.wings.map(wing => ({ ...wing, points: wing.points.map(turn) })),
      extras: floor.extras.map(extra => { const [x, y] = turn([extra.x, extra.y]); return { ...extra, x, y }; }),
    };
  });
}

// A new corridor leaving the middle of a side. Rooms in its way become gaps.
export function addWing(state, floorId, wingId, side) {
  const floor = getFloor(state, floorId);
  if (floor.wings.length >= LAYOUT_LIMITS.wings) return state;
  const geometry = floorGeometry(floor);
  const wing = geometry.wings.find(item => item.id === wingId);
  const edge = wing.edges[side];
  const area = wing.closed ? wing.points.reduce((sum, [x, y], index) => {
    const [nx, ny] = wing.points[(index + 1) % wing.points.length];
    return sum + x * ny - nx * y;
  }, 0) : 1;
  const out = area < 0 ? [-edge.u[1], edge.u[0]] : [edge.u[1], -edge.u[0]];
  const start = [(edge.a[0] + edge.b[0]) / 2, (edge.a[1] + edge.b[1]) / 2];
  const trim = CORRIDOR + ROOM_DEPTH + 6;
  const length = trim + 3 * 54;
  const first = Number(nextId(floor).slice(1));
  const row = offset => Array.from({ length: 3 }, (_, index) => ({ id: `u${first + offset + index}`, type: 'room' }));
  const added = {
    id: nextId(floor, 'w'), closed: false, trim: [trim, 0],
    points: [start, [start[0] + out[0] * length, start[1] + out[1] * length]].map(point => point.map(round)),
    sides: [{ outer: row(0), inner: row(3) }],
  };
  return updateFloor(state, floorId, current => {
    const next = { ...current, wings: [...current.wings, added] };
    const blocked = new Set(floorIssues(next).flatMap(issue => issue.ids || []));
    const clear = items => items.map(space => (blocked.has(space.id) ? { ...space, type: 'gap' } : space));
    return updateWing(next, wingId, item => ({ ...item, sides: item.sides.map((entry, index) => (index === side ? { ...entry, outer: clear(entry.outer) } : entry)) }));
  });
}

export const removeWing = (state, floorId, wingId) => updateFloor(state, floorId, floor => (
  floor.wings.length > 1 ? { ...floor, wings: floor.wings.filter(wing => wing.id !== wingId) } : floor));

export const setSpaceType = (state, floorId, spaceId, type) => updateFloor(state, floorId, floor => ({
  ...floor, wings: floor.wings.map(wing => ({
    ...wing, sides: wing.sides.map(side => Object.fromEntries(['outer', 'inner'].map(row => [row,
      side[row].map(space => (space.id === spaceId ? { ...space, type } : space))]))),
  })),
}));

/* ---------- Rooms ---------- */

// Dropping on an occupied space swaps the two rooms, or returns the old one to the list.
export function placeRoom(state, floorId, spaceId, roomId) {
  const slot = formatSlot(floorId, spaceId);
  const from = state.placements[roomId];
  if (from === slot) return state;
  const placements = { ...state.placements };
  const occupant = Object.keys(placements).find(id => placements[id] === slot);
  if (occupant) { if (from) placements[occupant] = from; else delete placements[occupant]; }
  placements[roomId] = slot;
  return prune({ ...state, placements });
}

export function removeRoom(state, roomId) {
  const { [roomId]: _, ...placements } = state.placements;
  return { ...state, placements };
}

export function fillRooms(state, floorId, roomIds, spaces) {
  const targets = emptySpaces(state, floorId, spaces);
  const added = roomIds.slice(0, targets.length).map((roomId, index) => [roomId, formatSlot(floorId, targets[index].id)]);
  return { ...state, placements: { ...state.placements, ...Object.fromEntries(added) } };
}

export const clearRooms = (state, floorId) => ({
  ...state, placements: Object.fromEntries(Object.entries(state.placements).filter(([, slot]) => !slot.startsWith(`${floorId}-`))),
});

/* ---------- Custom spaces ---------- */

// Placed at the free spot nearest the middle of the floor.
export function addExtra(state, floorId) {
  const floor = getFloor(state, floorId);
  if (floor.extras.length >= LAYOUT_LIMITS.extras) return { state, id: null };
  const { bounds } = floorGeometry(floor);
  const middle = [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2];
  const id = nextId(floor, 'x');
  const extra = { id, name: 'New space', x: round(middle[0]), y: round(middle[1]), w: 110, h: 60, rotation: 0 };
  const free = freeSpot(floor, extra, middle);
  if (free) [extra.x, extra.y] = free;
  return { state: updateFloor(state, floorId, item => ({ ...item, extras: [...item.extras, extra] })), id };
}

export const changeExtra = (state, floorId, id, values) => updateFloor(state, floorId, floor => ({
  ...floor, extras: floor.extras.map(extra => (extra.id === id ? { ...extra, ...values } : extra)),
}));

export const removeExtra = (state, floorId, id) => updateFloor(state, floorId, floor => ({ ...floor, extras: floor.extras.filter(extra => extra.id !== id) }));

/* ---------- Floors ---------- */

export function addFloor(state) {
  const { floors } = state.layout;
  if (floors.length >= LAYOUT_LIMITS.floors) return { state, id: floors.at(-1).id };
  const number = Math.max(...floors.map(floor => floor.number)) + 1;
  const used = new Set(floors.map(floor => floor.id));
  let index = floors.length;
  while (used.has(String(index))) index += 1;
  const id = String(index);
  // Most floors repeat the one below, so start from its shape without its rooms.
  const floor = { ...createFloor(number, [], id), wings: structuredClone(floors.at(-1).wings), extras: structuredClone(floors.at(-1).extras) };
  return { state: { ...state, layout: { ...state.layout, floors: [...floors, floor] } }, id };
}

export const copyFloorShape = (state, fromId, toId) => {
  const source = getFloor(state, fromId);
  return updateFloor(clearRooms(state, toId), toId, floor => ({ ...floor, wings: structuredClone(source.wings), extras: structuredClone(source.extras) }));
};

export const removeFloor = (state, floorId) => prune({ ...state, layout: { ...state.layout, floors: state.layout.floors.filter(floor => floor.id !== floorId) } });
