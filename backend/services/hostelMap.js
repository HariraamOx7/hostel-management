import { Op } from 'sequelize';
import { readLayout } from '../../shared/roomLayout.js';
import { OVERSIGHT_ROLES } from '../../shared/roles.js';
import { roomState } from './roomOccupancy.js';

const OPEN = ['submitted', 'in_progress'];
const fail = (message, status) => Object.assign(new Error(message), { status });
const personId = person => Number(person.userId);

/*
 * What one signed-in person may see. The map is shared by every role, so all
 * privacy rules live here:
 *   warden, admin            every resident
 *   principal, assoc. warden residents of their assigned colleges; others are only counted
 *   student                  names and roll numbers, as on Rooms & Requests
 *   parent                   their own child; others are only counted
 * `own` holds the student, or the parent's children.
 */
export async function mapViewer(user, { models, loadScope, residents }) {
  const { Hostel, ParentStudent, User } = models;
  const named = ids => Hostel.findAll({ where: { id: { [Op.in]: ids }, is_active: true }, attributes: ['id', 'name'], order: [['name', 'ASC']], raw: true });
  const everyone = () => true;

  if (user.role === 'admin') {
    return { staff: true, own: new Set(), hostels: await Hostel.findAll({ where: { is_active: true }, attributes: ['id', 'name'], order: [['name', 'ASC']], raw: true }), sees: async () => everyone };
  }
  if (OVERSIGHT_ROLES.includes(user.role)) {
    const scope = await loadScope(user);
    return { staff: true, own: new Set(), hostels: scope.hostels, sees: async hostelId => {
      const rows = await residents({ ...scope, hostels: scope.hostels.filter(hostel => hostel.id === hostelId) });
      const ids = new Set(rows.map(row => Number(row.id)));
      return id => ids.has(Number(id));
    } };
  }
  if (user.role === 'parent') {
    const links = await ParentStudent.findAll({ where: { parent_id: user.userId }, attributes: ['student_id'], raw: true });
    const children = await User.findAll({ where: { userId: { [Op.in]: links.map(link => link.student_id) }, status: true }, attributes: ['userId', 'hostel_id'], raw: true });
    const own = new Set(children.map(personId));
    return { staff: false, own, hostels: await named([...new Set(children.map(child => child.hostel_id).filter(Boolean))]), sees: async () => id => own.has(Number(id)) };
  }
  if (!['warden', 'student'].includes(user.role)) throw fail('You cannot open the hostel layout.', 403);
  if (!user.hostel_id) throw fail('Your account is not linked to a hostel.', 400);
  const student = user.role === 'student';
  return { staff: !student, own: new Set(student ? [Number(user.userId)] : []), hostels: await named([user.hostel_id]), sees: async () => everyone,
    staffResident: student && user.resident_type === 'staff' };
}

const peopleIn = room => (room.tbl_RoomAllotments || []).filter(row => row.AllotmentStudent)
  .map(row => ({ ...row.AllotmentStudent, since: row.allotment_date }));

// Students and parents do not see staff rooms or closed rooms, except the one they (or their child) live in.
export function canSeeRoom(room, viewer) {
  if (viewer.staff || peopleIn(room).some(person => viewer.own.has(personId(person)))) return true;
  return room.availability !== 'unavailable' && (room.room_category !== 'staff' || Boolean(viewer.staffResident));
}

export function shapeRoom(room, viewer, sees) {
  const people = peopleIn(room);
  const state = roomState(room, people);
  const visible = people.filter(person => sees(person.userId));
  const resident = viewer.staffResident ? 'staff' : 'student';
  return {
    ...(viewer.staff ? {} : { canRequest: state.openSlotsByResident[resident] > 0 }),
    id: room.id, hostel_id: room.hostel_id, room_number: room.room_number, floor: room.floor, layout_slot: room.layout_slot,
    type: room.RoomType?.name || null, category: state.category, status: state.status, capacity: state.capacity, occupied: state.occupied,
    openSlots: state.openSlots, openSlotsByResident: state.openSlotsByResident,
    mine: people.some(person => viewer.own.has(personId(person))),
    occupants: visible.map(person => ({ id: person.userId, name: person.userName, roll: person.roll_number || null,
      staff: person.resident_type === 'staff', self: viewer.own.has(personId(person)),
      ...(viewer.staff ? { department: person.department_name || null, since: person.since || null } : {}) })),
    // Beds taken by people this viewer may not identify.
    others: Math.max(0, state.occupied - visible.length),
  };
}

const roomQuery = ({ RoomType, RoomAllotment, User }, where) => ({
  where: { ...where, is_active: true },
  include: [
    { model: RoomType, attributes: ['id', 'name', 'capacity'] },
    { model: RoomAllotment, as: 'tbl_RoomAllotments', where: { is_active: true }, required: false, attributes: ['id', 'allotment_date'],
      include: [{ model: User, as: 'AllotmentStudent', attributes: ['userId', 'userName', 'roll_number', 'resident_type', 'department_name'], required: false }] },
  ],
  order: [['room_number', 'ASC']],
});

// Staff see complaints by residents they may see; students and parents only their own.
const complaintVisible = (viewer, sees) => row => (viewer.staff ? sees(row.student_id) : viewer.own.has(Number(row.student_id)));

export async function readHostelMap(user, hostelId, deps) {
  const { HostelRoom, HostelLayout, Complaint } = deps.models;
  const viewer = await mapViewer(user, deps);
  if (!viewer.hostels.length) return { hostels: [], hostel: null, layout: null, rooms: [] };
  const hostel = hostelId ? viewer.hostels.find(item => Number(item.id) === Number(hostelId)) : viewer.hostels[0];
  if (!hostel) throw fail('This hostel is outside your access.', 403);

  const [row, found, sees] = await Promise.all([
    HostelLayout.findOne({ where: { hostel_id: hostel.id }, order: [['id', 'ASC']] }),
    HostelRoom.findAll(roomQuery(deps.models, { hostel_id: hostel.id })),
    viewer.sees(hostel.id),
  ]);
  const rooms = found.map(room => room.toJSON()).filter(room => canSeeRoom(room, viewer));
  const complaints = rooms.length ? await Complaint.findAll({ where: { room_id: { [Op.in]: rooms.map(room => room.id) }, status: { [Op.in]: OPEN } },
    attributes: ['room_id', 'student_id'], raw: true }) : [];
  const counts = new Map();
  complaints.filter(complaintVisible(viewer, sees)).forEach(item => counts.set(item.room_id, (counts.get(item.room_id) || 0) + 1));
  return {
    hostels: viewer.hostels, hostel, layout: row ? readLayout(row) : null,
    rooms: rooms.map(room => ({ ...shapeRoom(room, viewer, sees), openComplaints: counts.get(room.id) || 0 })),
  };
}

export async function readRoomDetail(user, roomId, deps) {
  const id = Number(roomId);
  if (!Number.isSafeInteger(id) || id < 1) throw fail('Choose a valid room.', 400);
  const { HostelRoom, Complaint, HostelMaintenance, User } = deps.models;
  const viewer = await mapViewer(user, deps);
  const found = await HostelRoom.findOne(roomQuery(deps.models, { id, hostel_id: { [Op.in]: viewer.hostels.map(hostel => hostel.id) } }));
  const room = found?.toJSON();
  if (!room || !canSeeRoom(room, viewer)) throw fail('This room was not found.', 404);

  const sees = await viewer.sees(room.hostel_id);
  const [complaints, maintenance] = await Promise.all([
    Complaint.findAll({ where: { room_id: id, ...(viewer.staff ? {} : { student_id: { [Op.in]: [...viewer.own] } }) },
      include: [{ model: User, as: 'Student', attributes: ['userId', 'userName'], required: false }], order: [['createdAt', 'DESC']], limit: 50 }),
    viewer.staff ? HostelMaintenance.findAll({ where: { room_id: id, status: { [Op.in]: ['reported', 'in_progress'] } },
      attributes: ['id', 'issue_type', 'description', 'priority', 'status', 'createdAt'], order: [['createdAt', 'DESC']], raw: true }) : [],
  ]);
  const visible = complaints.map(row => row.toJSON()).filter(complaintVisible(viewer, sees));
  return {
    ...shapeRoom(room, viewer, sees),
    hostelName: viewer.hostels.find(hostel => Number(hostel.id) === Number(room.hostel_id))?.name || '',
    openComplaints: visible.filter(row => OPEN.includes(row.status)).length,
    ...(viewer.staff && room.availability === 'unavailable' ? { closed: { reason: room.unavailable_reason, until: room.expected_available_on } } : {}),
    complaints: visible.sort((a, b) => OPEN.includes(b.status) - OPEN.includes(a.status)).map(row => ({
      id: row.id, subject: row.subject, description: row.description, priority: row.priority, status: row.status, resolution: row.resolution,
      createdAt: row.createdAt, raisedBy: row.Student?.userName || null, own: viewer.own.has(Number(row.student_id)),
    })),
    maintenance,
  };
}

// A room complaint belongs to the room the resident lives in when it is raised.
export async function complaintRoomId({ category, studentId, RoomAllotment, transaction }) {
  if (category !== 'room') return null;
  const allotment = await RoomAllotment.findOne({ where: { student_id: studentId, is_active: true }, attributes: ['room_id'], order: [['id', 'DESC']], transaction });
  return allotment?.room_id ?? null;
}
