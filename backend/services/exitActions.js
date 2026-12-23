// Everything staff (and parents) can do to a request outside the approve or reject steps.
import { closesAt, indexRequest, state } from './exitApprovals.js';
import { expectedReturn, movementHistory } from './exitMovement.js';
import { queueTripAlert } from './exitNotices.js';
import { assertResident, closeMissedCheckins } from './exitSettle.js';

const day = 86400000;
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const istDate = ms => new Date(ms + 19800000).toISOString().slice(0, 10);
export const reductionCategories = [['medical', 'Medical leave'], ['od', 'OD'], ['internship', 'Internship'], ['study_holiday', 'Study holiday']];

const pendingEntry = (row, action) => (row.history || []).findLast(event => event.action === action && !event.resolved);
const parentAgreed = row => (row.history || []).some(event => event.actorRole === 'Parent' && event.action === 'Approved');

/** Whole days the student was verifiably away: the days of leaving and returning are not discounted. */
export function reductionDaysFor(row) {
  const events = movementHistory(row);
  const out = events.find(e => e.checkpoint === 'checkout');
  const back = events.find(e => e.checkpoint === 'checkin');
  const policy = row.snapshot?.policy;
  const item = row.items?.find(i => i.name === 'Mess reduction');
  if (row.status !== 'Completed' || !out || !back || item?.status !== 'Approved') return [];
  if (!policy?.categories?.includes(row.trip.purpose) || Date.parse(back.at) - Date.parse(out.at) <= policy.minimum * day) return [];
  const last = Date.parse(istDate(Math.min(Date.parse(back.at), expectedReturn(row))) + 'T00:00Z');
  const dates = [];
  for (let t = Date.parse(istDate(Date.parse(out.at)) + 'T00:00Z') + day; t < last; t += day) dates.push(new Date(t).toISOString().slice(0, 10));
  return dates.slice(0, policy.cap);
}

export function availableActions(row, role, now = Date.now()) {
  const events = movementHistory(row);
  const moved = events.some(e => e.checkpoint === 'checkout');
  const outside = ['Currently outside', 'Overdue'].includes(row.status);
  const unused = !moved && ['Pending', 'Ready for checkout'].includes(row.status);
  const extension = outside && pendingEntry(row, 'Extension requested');
  const needsParent = extension && parentAgreed(row) && !extension.parentApproved;
  const actions = [];
  const add = (kind, title, detail, extra) => actions.push({ kind, title, detail, buttons: [['approve', title]], note: 'required', ...extra });

  if (role === 'Parent') {
    if (needsParent) add('extension', 'Later return requested', 'New return ' + extension.returnAt.replace('T', ' ') + '. ' + extension.note,
      { buttons: [['approve', 'Allow'], ['reject', 'Refuse']], note: 'optional', pending: true });
    if (unused && parentAgreed(row) && now < closesAt(row)) add('revoke', 'Withdraw consent', 'The student has not left yet.', { danger: true });
    return actions;
  }
  if (role !== 'Warden') return actions;
  if (extension) add('extension', 'Later return requested', 'New return ' + extension.returnAt.replace('T', ' ') + '. ' + extension.note +
    (needsParent ? ' Waiting for the parent first.' : ''),
    { buttons: needsParent ? [['reject', 'Refuse']] : [['approve', 'Allow'], ['reject', 'Refuse']], note: 'optional', pending: true });
  if (pendingEntry(row, 'Missing verification reported')) add('report', 'Missed scan reported', pendingEntry(row, 'Missing verification reported').note,
    { buttons: [['approve', 'Mark reviewed']], pending: true });
  if (outside) {
    add('checkin', 'Record check-in', 'The student is back but was not scanned.', { time: true });
    add('void', 'Undo checkout', 'The student never left.', { danger: true });
  }
  if (!moved && ['Ready for checkout', 'Checkout expired'].includes(row.status) && state(row.items) === 'Ready for checkout' &&
    Date.parse(row.trip.depart + '+05:30') <= now) add('checkout', 'Record checkout', 'The student left without being scanned.', { time: true });
  if (!moved && row.status === 'Ready for checkout' && now < closesAt(row)) add('revoke', 'Withdraw approval', 'The student has not left yet.', { danger: true });
  if (reductionDaysFor(row).length && !row.history?.some(e => e.action === 'Mess reduction posted')) {
    const dates = reductionDaysFor(row);
    add('mess', 'Post mess reduction', dates.length + (dates.length === 1 ? ' day · ' : ' days · ') + dates[0] + ' to ' + dates.at(-1),
      { note: 'optional', options: reductionCategories, pending: true });
  }
  return actions;
}

/** Returns the changes to save. The mess reduction is posted by the caller. */
export function applyAction(row, actor, { kind, decision = 'approve', note = '', time, revision }, now = Date.now()) {
  const action = availableActions(row, actor.role, now).find(a => a.kind === kind);
  if (!action || !action.buttons.some(([value]) => value === decision) || revision !== (row.history?.length || 0))
    fail('The request changed. Check the latest activity.');
  const reason = String(note).trim();
  if (reason.length > 1000 || action.note === 'required' && !reason) fail('Give a reason of up to 1,000 characters.', 400);
  const history = [...(row.history || [])];
  const by = { at: new Date(now).toISOString(), actorId: actor.id, actorName: actor.name, actorRole: actor.role, note: reason };
  const resolve = (name, extra) => {
    const index = history.findLastIndex(e => e.action === name && !e.resolved);
    history[index] = { ...history[index], ...extra };
  };

  if (kind === 'extension') {
    const request = pendingEntry(row, 'Extension requested');
    if (actor.role === 'Parent' && decision === 'approve') {
      resolve('Extension requested', { parentApproved: true });
      return { history: [...history, { ...by, action: 'Later return allowed by parent' }] };
    }
    resolve('Extension requested', { resolved: decision });
    history.push({ ...by, action: decision === 'approve' ? 'Later return allowed' : 'Later return refused' });
    return { history, ...(decision === 'approve' && { trip: { ...row.trip, returnAt: request.returnAt } }) };
  }
  if (kind === 'report') {
    resolve('Missing verification reported', { resolved: 'reviewed' });
    return { history: [...history, { ...by, action: 'Missed scan reviewed' }] };
  }
  if (kind === 'revoke') return { status: 'Rejected', history: [...history, { ...by, action: 'Approval withdrawn' }] };
  if (kind === 'void') return { status: 'Cancelled', cancelledAt: new Date(now), campusPresence: null,
    history: [...history.map(e => e.checkpoint === 'checkout' ? { ...e, voided: true } : e), { ...by, action: 'Checkout undone' }] };
  if (kind === 'mess') return { history: [...history, { ...by, action: 'Mess reduction posted' }] };

  const at = time ? Date.parse(time + '+05:30') : now;
  const left = movementHistory(row).find(e => e.checkpoint === 'checkout');
  if (!Number.isFinite(at) || at > now + 60000) fail('Enter a time that has already passed.', 400);
  if (kind === 'checkin' && at < Date.parse(left.at)) fail('The return cannot be before the checkout.', 400);
  if (kind === 'checkout' && at < Date.parse(row.trip.depart + '+05:30') - day) fail('The time is too far before the planned departure.', 400);
  const event = { ...by, at: new Date(at).toISOString(), recordedAt: by.at, checkpoint: kind, unverified: true,
    method: 'Manual entry', action: kind === 'checkout' ? 'Hostel checkout' : 'Hostel check-in' };
  return { history: [...history, event], status: kind === 'checkout' ? 'Currently outside' : 'Completed',
    ...(kind === 'checkin' && { campusPresence: null }) };
}

async function postReduction(row, user, category, transaction) {
  const reductions = await import('../controllers/reductionController.js');
  const { DayReductionRequest, ExitDocument } = { ...(await import('../models/index.js')), ...(await import('../models/exitRequest.js')) };
  const { getHostelWorkflowSettings } = await import('./workflowSettingsService.js');
  if (!reductionCategories.some(([value]) => value === category)) fail('Choose the reduction category.', 400);
  const dates = reductionDaysFor(row);
  const values = { student_id: row.student_id, hostel_id: row.hostel_id, from_date: dates[0], to_date: dates.at(-1),
    category, reason: 'Verified hostel exit EX-' + row.id };
  await reductions.studentLock(row.student_id, transaction);
  const { configuration } = await getHostelWorkflowSettings(row.hostel_id, { transaction });
  await reductions.enforceReductionPolicy(values, { ...configuration, reduction: { ...configuration.reduction, billing_cutoff_days_before_month_end: 0 } }, transaction);
  await reductions.noOverlap(values, transaction, true);
  await reductions.openPeriods(values, transaction);
  const proof = await ExitDocument.findOne({ where: { request_id: row.id, item: 'Mess reduction' }, attributes: ['name'], transaction });
  const request = await DayReductionRequest.create({ ...values, activity: proof?.name, workflow_version: 2,
    status: 'approved_by_warden', warden_id: user.userId, decided_at: new Date() }, { transaction });
  await reductions.writeReductionDays(request, user, transaction);
  await reductions.decisionLog(request, user, 'approve', 'Posted from exit request ' + row.id, transaction);
}

export async function recordAction(row, actor, user, body, transaction) {
  const changes = applyAction(row, actor, body || {});
  if (body.kind === 'checkout') {
    await assertResident(row, transaction);
    await closeMissedCheckins(row, actor, transaction);
  }
  if (body.kind === 'mess') await postReduction(row, user, body.category, transaction);
  await row.update(changes, { transaction });
  if (row.items?.every(item => Array.isArray(item.tasks))) await indexRequest(row, transaction);
  const last = row.history.at(-1);
  await queueTripAlert(row, { setting: 'Approved', category: 'decision', eventKey: 'action:' + row.history.length,
    subject: last.action + ' · ' + row.id, body: 'Open Exit Requests to see the update.' }, transaction);
}
