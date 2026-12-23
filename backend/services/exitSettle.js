// Vacate, transfer and a newer checkout are never blocked; the open trip is closed instead.
import { ExitRequest } from '../models/exitRequest.js';
import { indexRequest } from './exitApprovals.js';
import { Enrollment, User } from '../models/index.js';

const unused = ['Pending', 'Correction required', 'Ready for checkout'];
const outside = ['Currently outside', 'Overdue'];
const manualCheckin = (actor, note, at) => ({ action: 'Hostel check-in', checkpoint: 'checkin', method: 'Manual entry',
  unverified: true, at, actorId: actor.id ?? null, actorName: actor.name, actorRole: 'Warden', note });

export function settlement(row, { kind, targetHostelId, actor }, at = new Date().toISOString()) {
  const by = { at, actorId: actor.id ?? null, actorName: actor.name, actorRole: 'Warden' };
  const history = row.history || [];
  if (unused.includes(row.status)) return { status: 'Cancelled', cancelledAt: at,
    history: [...history, { ...by, action: 'Closed', note: kind === 'transfer' ? 'Student transferred. Apply again at the new hostel.' : 'Student vacated.' }] };
  if (!outside.includes(row.status)) return null;
  if (kind === 'transfer') return { hostel_id: Number(targetHostelId),
    history: [...history, { ...by, action: 'Moved to new hostel', note: 'Student transferred while outside.' }] };
  return { status: 'Completed', campusPresence: null,
    history: [...history, manualCheckin(actor, kind === 'vacate' ? 'Student vacated while outside. Return not verified.' :
      'Missed check-in. Closed by a later checkout.', at)] };
}

async function save(row, changes, transaction) {
  await row.update(changes, { transaction });
  if (row.items?.every(item => Array.isArray(item.tasks))) await indexRequest(row, transaction);
}

export async function settleTrips({ studentIds, kind, targetHostelId, actor, transaction }) {
  if (!studentIds?.length) return 0;
  const rows = await ExitRequest.findAll({ where: { student_id: studentIds, status: [...unused, ...outside] },
    transaction, lock: transaction.LOCK.UPDATE });
  for (const row of rows) await save(row, settlement(row, { kind, targetHostelId, actor }), transaction);
  return rows.length;
}

// Approval can be days old, so residency is checked again at the moment of leaving.
export async function assertResident(row, transaction) {
  const student = await User.findByPk(row.student_id, { attributes: ['status'], transaction });
  const enrolled = await Enrollment.findAll({ where: { student_id: row.student_id, hostel_id: row.hostel_id },
    attributes: ['status'], transaction });
  if (student?.status === false || enrolled.length && !enrolled.some(entry => entry.status === 'active'))
    throw Object.assign(new Error('This student is no longer an active resident. Checkout is blocked.'), { status: 409 });
}

export async function closeMissedCheckins(current, actor, transaction) {
  const older = await ExitRequest.findAll({ where: { student_id: current.student_id, status: outside },
    transaction, lock: transaction.LOCK.UPDATE });
  for (const row of older || []) {
    if (row.id !== current.id) await save(row, settlement(row, { kind: 'missed', actor }), transaction);
  }
}
