export const errorText = (error, fallback) => error?.response?.data?.message || error?.message?.replace(/^API Error:\s*/, '') || fallback;
export const plural = (count, word, words = `${word}s`) => `${count} ${count === 1 ? word : words}`;

// One word for the state of a room, with its tone on the plan and on badges.
export function roomStatus(room) {
  if (room.status === 'unavailable') return { text: 'Closed', plan: 'unavailable', badge: 'neutral' };
  if (room.openSlots === 0) return { text: 'Full', plan: 'full', badge: 'high' };
  return { text: room.occupied ? `${plural(room.openSlots, 'bed')} free` : 'Empty', plan: 'open', badge: 'success' };
}

// What the person looking at the map can narrow it down to. Each doubles as the key.
export const LENSES = [
  { key: 'free', label: 'Beds free', has: room => room.openSlots > 0 },
  { key: 'full', label: 'Full', has: room => room.status !== 'unavailable' && room.openSlots === 0 },
  { key: 'closed', label: 'Closed', has: room => room.status === 'unavailable' },
  { key: 'complaints', label: 'Open complaints', has: room => room.openComplaints > 0 },
];

const OWN = { student: ['Yours', 'your room', 'you', 'Your complaints'], parent: ['Child', "your child's room", 'your child', "Your child's complaints"] };
export const ownWords = viewer => OWN[viewer] || OWN.student;

export const floorLabel = floor => (floor == null ? 'Floor not set' : Number(floor) === 0 ? 'Ground' : `Floor ${floor}`);

// Rooms that are not on the plan, in the order of their floors.
export function byFloor(rooms) {
  const groups = new Map();
  for (const room of [...rooms].sort((a, b) => (a.floor ?? 999) - (b.floor ?? 999))) {
    const key = room.floor ?? 'none';
    if (!groups.has(key)) groups.set(key, { key, name: floorLabel(room.floor), rooms: [] });
    groups.get(key).rooms.push(room);
  }
  return [...groups.values()];
}

export function matchesSearch(room, search) {
  const query = search.trim().toLowerCase();
  if (!query) return true;
  return [room.room_number, ...room.occupants.flatMap(person => [person.name, person.roll])]
    .some(value => String(value ?? '').toLowerCase().includes(query));
}

export const othersText = count => `${plural(count, 'more resident')}, ${count === 1 ? 'name' : 'names'} not shown`;
