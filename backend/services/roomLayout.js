import { Op } from 'sequelize';
import { floorIssues, formatSlot, parseSlot, readLayout, roomSlots, validateLayout } from '../../shared/roomLayout.js';

const reject = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

// Saves the floor plan and where each hostel room sits on it, or neither.
export async function saveRoomLayout(body, hostelId, { sequelize, Hostel, HostelLayout, HostelRoom }) {
  const layout = validateLayout(body?.layout);
  for (const floor of layout.floors) {
    const [issue] = floorIssues(floor);
    if (issue) reject(`${floor.name}: ${issue.message}`);
  }
  if (!Array.isArray(body.placements)) reject('Room positions are missing. Reload the page and try again.');
  const available = roomSlots(layout);
  const slots = new Map();
  const usedSlots = new Set();
  for (const placement of body.placements) {
    const roomId = placement?.room_id;
    if (!Number.isSafeInteger(roomId) || roomId <= 0 || slots.has(roomId)) reject('A room is placed more than once or is not valid.');
    const parsed = typeof placement.slot === 'string' ? parseSlot(placement.slot) : null;
    const slot = parsed && formatSlot(parsed.floorId, parsed.spaceId);
    if (!available.has(slot)) reject('A room is placed on a space that is not a room.');
    if (usedSlots.has(slot)) reject('Two rooms are placed on the same space.');
    slots.set(roomId, slot);
    usedSlots.add(slot);
  }

  return sequelize.transaction(async transaction => {
    // The hostel lock also serializes this with bulk room creation and deletion.
    await Hostel.findByPk(hostelId, { transaction, lock: transaction.LOCK.UPDATE });
    const row = await HostelLayout.findOne({ where: { hostel_id: hostelId }, order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE });
    const revision = readLayout(row)?.revision || 0;
    if (layout.revision !== revision) reject('Someone else saved this layout after you opened it. Reload the page to get their changes.', 409);

    const rooms = await HostelRoom.findAll({
      where: { hostel_id: hostelId, [Op.or]: [{ id: [...slots.keys()] }, { layout_slot: { [Op.ne]: null } }] },
      order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE,
    });
    const active = new Set(rooms.filter(room => room.is_active).map(room => room.id));
    if ([...slots.keys()].some(id => !active.has(id))) reject('A placed room was deleted or belongs to another hostel. Reload the page to refresh the room list.');
    for (const room of rooms) {
      const slot = slots.get(room.id) ?? null;
      if (room.layout_slot !== slot) await room.update({ layout_slot: slot }, { transaction });
    }

    const saved = {
      building_type: 'custom', floors: layout.floors.length,
      layout_json: JSON.stringify({ ...layout, revision: revision + 1 }),
    };
    if (row) return row.update(saved, { transaction });
    // entrance_side predates entrance spaces and is still required by the table.
    return HostelLayout.create({ ...saved, hostel_id: hostelId, entrance_side: 'b' }, { transaction });
  });
}
