// Floor plans for hostels. Used by the API, the web app and the Android app, so a
// layout is validated and drawn from the same rules everywhere.
//
// A floor has wings. A wing is a corridor line with corners; every side of it can
// carry a row of spaces outside and inside. Rooms point at a space through
// HostelRoom.layout_slot ("floorId-spaceId"); the layout itself never names rooms.

export const LAYOUT_VERSION = 2;
export const LAYOUT_LIMITS = { floors: 20, wings: 8, corners: 24, spaces: 300, extras: 50, name: 40, coordinate: 20000 };
export const CORRIDOR = 13;
export const ROOM_DEPTH = 50;
export const MIN_ROOM_WIDTH = 40;
const ROOM_WIDTH = 54;
const CLEARANCE = 2;
const MAX_TURN = (135 * Math.PI) / 180 + 0.001;

export const SPACE_TYPES = [
  { value: 'room', label: 'Room', short: '' },
  { value: 'stairs', label: 'Stairs', short: 'Stairs' },
  { value: 'washroom', label: 'Washroom', short: 'Wash' },
  { value: 'office', label: 'Office', short: 'Office' },
  { value: 'reception', label: 'Reception', short: 'Reception' },
  { value: 'store', label: 'Store', short: 'Store' },
  { value: 'mess', label: 'Mess', short: 'Mess' },
  { value: 'utility', label: 'Utility room', short: 'Utility' },
  { value: 'entrance', label: 'Entrance', short: 'Entry' },
  { value: 'gap', label: 'Gap', short: '' },
];
const spaceTypes = new Set(SPACE_TYPES.map(type => type.value));
export const spaceTypeLabel = value => SPACE_TYPES.find(type => type.value === value)?.label || 'Space';

/* ---------- Slots ---------- */

export const formatSlot = (floorId, spaceId) => `${floorId}-${spaceId}`;

// Converted spaces are called "row-col", so only the first dash separates the floor.
// Two-part numeric slots written before floors existed belong to the first floor.
export function parseSlot(slot) {
  const text = String(slot ?? '');
  const dash = text.indexOf('-');
  if (dash < 1 || dash === text.length - 1) return null;
  if (/^\d+-\d+$/.test(text)) return { floorId: '0', spaceId: text };
  return { floorId: text.slice(0, dash), spaceId: text.slice(dash + 1) };
}

export function floorSpaces(floor) {
  return [...floor.wings.flatMap(wing => wing.sides.flatMap(side => [...side.outer, ...side.inner])), ...(floor.freeSpaces || [])];
}

export function roomSlots(layout) {
  return new Set(layout.floors.flatMap(floor => floorSpaces(floor)
    .filter(space => space.type === 'room').map(space => formatSlot(floor.id, space.id))));
}

// Rooms keyed by "floorId-spaceId", whichever form their slot was stored in.
export function roomsBySlot(rooms) {
  const result = {};
  for (const room of rooms) {
    const slot = parseSlot(room.layout_slot);
    if (slot) result[formatSlot(slot.floorId, slot.spaceId)] = room;
  }
  return result;
}

/* ---------- Building shapes ---------- */

export function nextId(floor, prefix = 'u') {
  const ids = prefix === 'x' ? floor.extras : prefix === 'w' ? floor.wings : floorSpaces(floor);
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  return `${prefix}${ids.reduce((max, item) => Math.max(max, Number(item.id.match(pattern)?.[1]) || 0), 0) + 1}`;
}

export const PRESETS = [
  { key: 'triangle', label: 'Triangle', sides: 3 },
  { key: 'square', label: 'Square', sides: 4 },
  { key: 'pentagon', label: 'Pentagon', sides: 5 },
  { key: 'hexagon', label: 'Hexagon', sides: 6 },
  { key: 'octagon', label: 'Octagon', sides: 8 },
  { key: 'line', label: 'Line' },
  { key: 'l', label: 'L shape' },
  { key: 'u', label: 'U shape' },
  { key: 't', label: 'T shape' },
  { key: 'h', label: 'H shape' },
  { key: 'plus', label: 'Plus' },
  { key: 'y', label: 'Y shape' },
];

function polygonPoints(sides, sideLength) {
  const radius = sideLength / (2 * Math.sin(Math.PI / sides));
  // Even shapes rest on a flat side; odd shapes point up.
  const start = sides % 2 ? -Math.PI / 2 : -Math.PI / 2 - Math.PI / sides;
  return Array.from({ length: sides }, (_, index) => {
    const angle = start + (index * 2 * Math.PI) / sides;
    return [round(radius * Math.cos(angle)), round(radius * Math.sin(angle))];
  });
}

const round = value => Math.round(value * 10) / 10;

// Returns the wings for a shape. `rooms` is the number of rooms on each outside row.
export function buildPreset(key, { sides, rooms } = {}) {
  let id = 0;
  const row = count => Array.from({ length: count }, () => ({ id: `u${++id}`, type: 'room' }));
  const wings = [];
  const add = (points, { closed = false, outer = 0, inner = 0, trim = [0, 0] } = {}) => {
    const count = closed ? points.length : points.length - 1;
    wings.push({
      id: `w${wings.length + 1}`, closed, trim, points: points.map(([x, y]) => [round(x), round(y)]),
      sides: Array.from({ length: count }, (_, index) => ({
        outer: row(Array.isArray(outer) ? outer[index] : outer), inner: row(inner),
      })),
    });
  };
  const w = ROOM_WIDTH;
  const preset = PRESETS.find(item => item.key === key);
  const polygonSides = sides || preset?.sides;
  if (polygonSides) {
    const count = rooms || (polygonSides <= 4 ? 5 : polygonSides <= 6 ? 3 : 2);
    add(polygonPoints(polygonSides, count * w), { closed: true, outer: count });
  } else if (key === 'line') {
    add([[0, 0], [(rooms || 8) * w, 0]], { outer: rooms || 8, inner: rooms || 8 });
  } else if (key === 'l') {
    add([[0, 5 * w], [0, 0], [7 * w, 0]], { outer: [5, 7] });
  } else if (key === 'u') {
    add([[0, 5 * w], [0, 0], [7 * w, 0], [7 * w, 5 * w]], { outer: [5, 7, 5] });
  } else if (key === 't') {
    add([[0, 0], [9 * w, 0]], { outer: 9 });
    add([[4.5 * w, 0], [4.5 * w, 5 * w + 20]], { outer: 5, inner: 5, trim: [20, 0] });
  } else if (key === 'h') {
    add([[0, 7 * w], [0, 0]], { outer: 7 });
    add([[6 * w, 0], [6 * w, 7 * w]], { outer: 7 });
    add([[0, 3.5 * w], [6 * w, 3.5 * w]], { outer: 5, inner: 5, trim: [20, 20] });
  } else if (key === 'plus' || key === 'y') {
    const angles = key === 'plus' ? [-90, 0, 90, 180] : [-150, -30, 90];
    const trim = key === 'plus' ? 60 : 38;
    const length = (key === 'plus' ? 3 : 4) * w + trim;
    for (const degrees of angles) {
      const angle = (degrees * Math.PI) / 180;
      add([[0, 0], [length * Math.cos(angle), length * Math.sin(angle)]],
        { outer: key === 'plus' ? 3 : 4, inner: key === 'plus' ? 3 : 4, trim: [trim, 0] });
    }
  } else throw new Error('Unknown building shape.');
  return wings;
}

/* ---------- Geometry ---------- */

const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

function rotated([x, y], degrees) {
  const angle = (degrees * Math.PI) / 180;
  return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
}
export { rotated as rotatePoint };

export function extraCorners(extra) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
    const point = rotated([(x * extra.w) / 2, (y * extra.h) / 2], extra.rotation || 0);
    return [extra.x + point[0], extra.y + point[1]];
  });
}

function wingGeometry(wing) {
  const { points, closed } = wing;
  const edges = wing.sides.map((_, index) => {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.001;
    return { a, b, length, u: [(b[0] - a[0]) / length, (b[1] - a[1]) / length] };
  });
  // "Outside" follows the shape even if dragging a corner turned it inside out.
  const area = closed ? points.reduce((sum, point, index) => sum + cross(point, points[(index + 1) % points.length]), 0) : 1;
  const sign = area < 0 ? -1 : 1;
  const last = edges.length - 1;
  const turn = (from, to) => Math.atan2(cross(edges[from].u, edges[to].u), dot(edges[from].u, edges[to].u)) * sign;
  const cut = angle => (CORRIDOR + ROOM_DEPTH + CLEARANCE) * Math.tan(Math.min(Math.abs(angle), 2.6) / 2);
  const spaces = [];
  const turns = [];
  edges.forEach((edge, side) => {
    const right = [-edge.u[1] * sign, edge.u[0] * sign];
    const before = closed || side > 0 ? turn((side + last) % edges.length, side) : 0;
    const after = closed || side < last ? turn(side, (side + 1) % edges.length) : 0;
    turns[side] = Math.abs(before);
    for (const row of ['outer', 'inner']) {
      const items = wing.sides[side][row];
      if (!items.length) continue;
      const tight = angle => (row === 'inner' ? angle > 0 : angle < 0);
      let start = tight(before) ? cut(before) : 0;
      let end = edge.length - (tight(after) ? cut(after) : 0);
      if (!closed && side === 0) start = Math.max(start, wing.trim?.[0] || 0);
      if (!closed && side === last) end = Math.min(end, edge.length - (wing.trim?.[1] || 0));
      const width = (end - start) / items.length;
      const direction = row === 'inner' ? 1 : -1;
      const at = (x, y) => [edge.a[0] + edge.u[0] * x + right[0] * direction * y, edge.a[1] + edge.u[1] * x + right[1] * direction * y];
      const drawn = Math.max(width, 6);
      items.forEach((space, index) => {
        const center = start + (index + 0.5) * drawn;
        const renderedWidth = space.w ?? drawn - 3;
        const height = space.h ?? ROOM_DEPTH - 2;
        const from = center - renderedWidth / 2;
        const to = center + renderedWidth / 2;
        const near = CORRIDOR + 2;
        const far = near + height;
        spaces.push({
          id: space.id, type: space.type, label: space.label, wingId: wing.id, side, row,
          width: renderedWidth, height, slotWidth: width,
          corners: [at(from, near), at(to, near), at(to, far), at(from, far)],
          center: at(center, (near + far) / 2),
        });
      });
    }
  });
  return { id: wing.id, closed, points, edges, spaces, turns };
}

export function floorGeometry(floor) {
  const wings = floor.wings.map(wingGeometry);
  const spaces = [
    ...wings.flatMap(wing => wing.spaces),
    ...(floor.freeSpaces || []).map(space => ({
      ...space, width: space.w, height: space.h, corners: extraCorners(space), center: [space.x, space.y],
    })),
  ];
  const extras = floor.extras.map(extra => ({ ...extra, corners: extraCorners(extra), center: [extra.x, extra.y] }));
  const all = [
    ...wings.flatMap(wing => wing.points.flatMap(([x, y]) => [[x - CORRIDOR, y - CORRIDOR], [x + CORRIDOR, y + CORRIDOR]])),
    ...spaces.flatMap(space => space.corners), ...extras.flatMap(extra => extra.corners),
  ];
  const xs = all.map(point => point[0]);
  const ys = all.map(point => point[1]);
  const x = all.length ? Math.min(...xs) : 0;
  const y = all.length ? Math.min(...ys) : 0;
  const bounds = { x, y, width: all.length ? Math.max(...xs) - x : 200, height: all.length ? Math.max(...ys) - y : 120 };
  return { wings, spaces, extras, bounds };
}

// Separating-axis test for two convex shapes, ignoring edges that only touch.
function overlaps(a, b) {
  for (const shape of [a, b]) {
    for (let index = 0; index < shape.length; index += 1) {
      const p = shape[index];
      const q = shape[(index + 1) % shape.length];
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const axis = [(q[1] - p[1]) / length, (p[0] - q[0]) / length];
      const span = points => points.map(point => dot(point, axis));
      const first = span(a);
      const second = span(b);
      if (Math.max(...first) < Math.min(...second) + CLEARANCE || Math.max(...second) < Math.min(...first) + CLEARANCE) return false;
    }
  }
  return true;
}

function segmentsCross(first, second) {
  const side = (a, b, p) => Math.sign(cross([b[0] - a[0], b[1] - a[1]], [p[0] - a[0], p[1] - a[1]]));
  return side(first.a, first.b, second.a) !== side(first.a, first.b, second.b)
    && side(second.a, second.b, first.a) !== side(second.a, second.b, first.b);
}

function corridorCorners(edge) {
  const n = [-edge.u[1] * CORRIDOR, edge.u[0] * CORRIDOR];
  return [[edge.a[0] + n[0], edge.a[1] + n[1]], [edge.b[0] + n[0], edge.b[1] + n[1]],
    [edge.b[0] - n[0], edge.b[1] - n[1]], [edge.a[0] - n[0], edge.a[1] - n[1]]];
}

// Problems a warden has to fix before saving, in the words they are shown.
export function floorIssues(floor, geometry = floorGeometry(floor)) {
  const issues = [];
  const several = floor.wings.length > 1;
  geometry.wings.forEach((wing, wingIndex) => {
    const where = several ? ` in wing ${wingIndex + 1}` : '';
    const edges = wing.edges;
    for (let i = 0; i < edges.length; i += 1) {
      for (let j = i + 2; j < edges.length; j += 1) {
        if (wing.closed && i === 0 && j === edges.length - 1) continue;
        if (segmentsCross(edges[i], edges[j])) issues.push({ kind: 'crossing', message: `Sides ${i + 1} and ${j + 1}${where} cross. Move a corner apart.` });
      }
    }
    wing.turns.forEach((angle, side) => {
      if (angle > MAX_TURN) issues.push({ kind: 'sharp', message: `Corner ${side + 1}${where} is too sharp. Open it to at least 45°.` });
    });
    const short = [...new Set(wing.spaces.filter(space => space.slotWidth < MIN_ROOM_WIDTH - 0.01).map(space => space.side + 1))];
    if (short.length) issues.push({ kind: 'short', message: `Side ${short.join(', ')}${where} is too short for its rooms. Make it longer or remove rooms.` });
  });

  const solid = geometry.spaces.filter(space => space.type !== 'gap');
  const shapes = [...solid, ...geometry.extras];
  const ids = new Set();
  for (let i = 0; i < shapes.length; i += 1) {
    for (let j = i + 1; j < shapes.length; j += 1) {
      const far = Math.hypot(shapes[i].center[0] - shapes[j].center[0], shapes[i].center[1] - shapes[j].center[1]);
      const reach = shape => Math.hypot(shape.corners[0][0] - shape.center[0], shape.corners[0][1] - shape.center[1]) + 4;
      if (far > reach(shapes[i]) + reach(shapes[j]) + 10) continue;
      if (overlaps(shapes[i].corners, shapes[j].corners)) { ids.add(shapes[i].id); ids.add(shapes[j].id); }
    }
  }
  for (const wing of geometry.wings) {
    wing.edges.forEach((edge, side) => {
      const corridor = corridorCorners(edge);
      for (const space of solid) {
        if (!(space.wingId === wing.id && space.side === side) && overlaps(space.corners, corridor)) ids.add(space.id);
      }
    });
  }
  if (ids.size) issues.push({ kind: 'overlap', ids: [...ids], message: 'Some spaces overlap. Move or resize them, or change a space to a gap.' });
  return issues;
}

// Enlarges the building, keeping its shape, until every room fits its side.
export function growToFit(floor) {
  const blocked = item => floorIssues(item).some(issue => issue.kind === 'short');
  if (!blocked(floor)) return floor;
  const points = floor.wings.flatMap(wing => wing.points);
  const center = [0, 1].map(axis => points.reduce((sum, point) => sum + point[axis], 0) / points.length);
  for (let scale = 1.05; scale < 20; scale *= 1.05) {
    const move = ([x, y]) => [round(center[0] + (x - center[0]) * scale), round(center[1] + (y - center[1]) * scale)];
    const grown = {
      ...floor,
      wings: floor.wings.map(wing => ({ ...wing, points: wing.points.map(move) })),
      extras: floor.extras.map(extra => { const [x, y] = move([extra.x, extra.y]); return { ...extra, x, y }; }),
    };
    if (!blocked(grown)) return grown;
  }
  return floor;
}

/* ---------- Reading and checking ---------- */

export const floorName = number => (number === 0 ? 'Ground' : `Floor ${number}`);
export const createFloor = (number, wings = buildPreset('square'), id = String(number)) => ({ id, number, name: floorName(number), wings, extras: [] });

function fail(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

// Returns a clean copy holding only known fields, or throws a message for the warden.
export function validateLayout(input) {
  if (!input || input.version !== LAYOUT_VERSION || !Array.isArray(input.floors)) fail('The layout could not be read. Reload the page and try again.');
  if (!input.floors.length || input.floors.length > LAYOUT_LIMITS.floors) fail(`A layout needs 1 to ${LAYOUT_LIMITS.floors} floors.`);
  const name = (value, label) => {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text || text.length > LAYOUT_LIMITS.name || /[\x00-\x1f\x7f]/.test(text)) fail(`${label} needs a name of up to ${LAYOUT_LIMITS.name} characters.`);
    return text;
  };
  const number = (value, label, min = -LAYOUT_LIMITS.coordinate, max = LAYOUT_LIMITS.coordinate) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(`${label} is not valid.`);
    return round(value);
  };
  const id = (value, seen, pattern) => {
    if (typeof value !== 'string' || !pattern.test(value) || seen.has(value)) fail('The layout has a missing or repeated ID. Reload the page and try again.');
    seen.add(value);
    return value;
  };
  const list = (value, min, max, message) => {
    if (!Array.isArray(value) || value.length < min || value.length > max) fail(message);
    return value;
  };
  const floorIds = new Set();
  const floorNumbers = new Set();
  const floors = input.floors.map(floor => {
    const floorId = id(floor?.id, floorIds, /^[a-z0-9]{1,16}$/i);
    const label = name(floor.name, 'Each floor');
    if (!Number.isInteger(floor.number) || floor.number < -5 || floor.number > 100) fail(`${label} needs a floor number from -5 to 100.`);
    if (floorNumbers.has(floor.number)) fail(`Two floors use the number ${floor.number}.`);
    floorNumbers.add(floor.number);
    const wingIds = new Set();
    const ids = new Set();
    const wings = list(floor.wings, 1, LAYOUT_LIMITS.wings, `${label} needs 1 to ${LAYOUT_LIMITS.wings} wings.`).map(wing => {
      const wingId = id(wing?.id, wingIds, /^[a-z0-9]{1,16}$/i);
      const closed = wing.closed === true;
      const points = list(wing.points, closed ? 3 : 2, LAYOUT_LIMITS.corners, `A wing on ${label} has too few or too many corners.`)
        .map(point => list(point, 2, 2, `A corner on ${label} is not valid.`).map(value => number(value, `A corner on ${label}`)));
      const count = closed ? points.length : points.length - 1;
      const sides = list(wing.sides, count, count, `The sides on ${label} do not match its corners.`).map(side => {
        const row = value => list(value, 0, LAYOUT_LIMITS.spaces, `A side on ${label} has too many spaces.`).map(space => {
          if (!spaceTypes.has(space?.type)) fail(`A space on ${label} has an unknown type.`);
          if (space.label != null && typeof space.label !== 'string') fail('A space label must be text.');
          return {
            id: id(space.id, ids, /^[a-z0-9-]{1,32}$/i), type: space.type,
            ...(space.label?.trim() && { label: name(space.label, 'A space label') }),
            ...(space.w != null && { w: number(space.w, 'A space width', 20, 2000) }),
            ...(space.h != null && { h: number(space.h, 'A space height', 20, 2000) }),
          };
        });
        return { outer: row(side?.outer), inner: row(side?.inner) };
      });
      const trim = (Array.isArray(wing.trim) ? wing.trim : [0, 0]).slice(0, 2).map(value => number(value, `A wing on ${label}`, 0, 500));
      return { id: wingId, closed, trim: [trim[0] || 0, trim[1] || 0], points, sides };
    });
    const freeSpaces = list(floor.freeSpaces ?? [], 0, LAYOUT_LIMITS.spaces, `${label} has too many free spaces.`).map(space => {
      if (!spaceTypes.has(space?.type)) fail(`A space on ${label} has an unknown type.`);
      if (space.label != null && typeof space.label !== 'string') fail('A space label must be text.');
      return {
        id: id(space.id, ids, /^[a-z0-9-]{1,32}$/i), type: space.type,
        ...(space.label?.trim() && { label: name(space.label, 'A space label') }),
        x: number(space.x, 'A free space position'), y: number(space.y, 'A free space position'),
        w: number(space.w, 'A free space width', 20, 2000), h: number(space.h, 'A free space height', 20, 2000),
        rotation: number(space.rotation ?? 0, 'A free space angle', 0, 360),
      };
    });
    if (ids.size > LAYOUT_LIMITS.spaces) fail(`${label} can have at most ${LAYOUT_LIMITS.spaces} spaces.`);
    const extras = list(floor.extras ?? [], 0, LAYOUT_LIMITS.extras, `${label} can have at most ${LAYOUT_LIMITS.extras} custom spaces.`).map(extra => ({
      id: id(extra?.id, ids, /^[a-z0-9-]{1,32}$/i), name: name(extra.name, `Every custom space on ${label}`),
      x: number(extra.x, 'A custom space position'), y: number(extra.y, 'A custom space position'),
      w: number(extra.w, 'A custom space width', 20, 2000), h: number(extra.h, 'A custom space height', 20, 2000),
      rotation: number(extra.rotation ?? 0, 'A custom space angle', 0, 360),
    }));
    return { id: floorId, number: floor.number, name: label, wings, extras, ...(freeSpaces.length && { freeSpaces }) };
  });
  return { version: LAYOUT_VERSION, revision: Number.isSafeInteger(input.revision) && input.revision > 0 ? input.revision : 0, floors };
}

function parseJson(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return null; }
}

// Layouts saved before version 2 described a grid with a room count per side.
function convertOldLayout(row, cells) {
  const count = value => Math.min(60, Math.max(0, Math.trunc(Number(value)) || 0));
  const rooms = { t: count(row.top_rooms), b: count(row.bottom_rooms), l: count(row.left_rooms), r: count(row.right_rooms) };
  const lastColumn = Math.max(rooms.t, rooms.b) + 1;
  const lastRow = Math.max(rooms.l, rooms.r) + 1;
  const orders = {
    single: 't', square: 'trbl', l: { tl: 'lt', tr: 'tr', br: 'rb', bl: 'bl' }[row.orientation] || 'lt',
    u: { b: 'ltr', t: 'rbl', l: 'trb', r: 'blt' }[row.open_side] || 'ltr',
  };
  const order = orders[row.building_type] || 't';
  const width = Math.max(rooms.t, rooms.b, 1) * ROOM_WIDTH;
  const height = Math.max(rooms.l, rooms.r, 1) * ROOM_WIDTH;
  // Every side runs clockwise, so "outer" is always the outside of the building.
  const start = { t: [0, 0], r: [width, 0], b: [width, height], l: [0, height] };
  const end = { t: start.r, r: start.b, b: start.l, l: start.t };
  const slots = {
    t: index => `0-${index + 1}`, r: index => `${index + 1}-${lastColumn}`,
    b: index => `${lastRow}-${rooms.b - index}`, l: index => `${rooms.l - index}-0`,
  };
  const type = slot => {
    const key = cells?.[slot]?.typeKey || cells?.[slot]?.key;
    return key === 'WASHROOM' ? 'washroom' : key === 'WARDEN' ? 'office' : 'room';
  };
  const closed = order.length === 4;
  const wing = {
    id: 'w1', closed, trim: [0, 0],
    points: [...order].map(side => start[side]).concat(closed ? [] : [end[order.at(-1)]]),
    sides: [...order].map(side => ({
      outer: Array.from({ length: rooms[side] }, (_, index) => ({ id: slots[side](index), type: type(slots[side](index)) })), inner: [],
    })),
  };
  const offset = CORRIDOR + ROOM_DEPTH + 26;
  const entrance = {
    t: [width / 2, -offset], b: [width / 2, height + offset], l: [-offset - 50, height / 2], r: [width + offset + 50, height / 2],
  }[row.entrance_side];
  const extras = entrance ? [{ id: 'x1', name: 'Main entrance', x: round(entrance[0]), y: round(entrance[1]), w: 120, h: 30, rotation: 0 }] : [];
  const floors = Math.min(LAYOUT_LIMITS.floors, Math.max(1, Math.trunc(Number(row.floors)) || 1));
  return {
    version: LAYOUT_VERSION, revision: 0,
    floors: Array.from({ length: floors }, (_, index) => growToFit({ ...createFloor(index, structuredCopy([wing])), extras: structuredCopy(extras) })),
  };
}

const structuredCopy = value => JSON.parse(JSON.stringify(value));

// Accepts a tbl_hostellayout row. Returns null when nothing has been saved yet.
export function readLayout(row) {
  if (!row) return null;
  const saved = parseJson(row.layout_json);
  if (saved?.version === LAYOUT_VERSION) {
    try { return validateLayout(saved); } catch { /* fall back to the stored shape */ }
  }
  return convertOldLayout(row, saved);
}
