import {gateClock, offsetDay} from '../../shared/exitGateSchedule.js';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { awaitingOnlyWarden, closesAt } from './exitApprovals.js';

export const checkpoints = {
  checkout: 'Hostel checkout',
  campusExit: 'Campus exit',
  campusReturn: 'Campus return',
  checkin: 'Hostel check-in',
};
export const movementStates = ['Ready for checkout', 'Currently outside', 'Overdue', 'Completed'];
export const checkoutReviewStates = ['Pending', 'Correction required', 'Rejected', ...movementStates];
export const checkpointKind = checkpoint => ['checkout','checkin'].includes(checkpoint) ? 'hostel' : 'gate';
const minute = 60000;
const hour = 60 * minute;
const atIst = value => Date.parse(value + '+05:30');
export const movementHistory = row => (row.history || []).filter(event => event.checkpoint && !event.voided);
export const lastHostelEvent = row => movementHistory(row).findLast(event =>
  event.checkpoint === 'checkout' || event.checkpoint === 'checkin');
export const expectedReturn = row => atIst(row.trip.returnAt);
export const residentKey = row => row.hostel_id + ':' + row.student_id;

export function outsideHostelTrips(rows) {
  return new Map(rows.filter(row=>['Currently outside','Overdue'].includes(row.status)&&
    lastHostelEvent(row)?.checkpoint==='checkout').map(row=>[residentKey(row),row]));
}

export function currentHostelCount(residents, rows) {
  const outside = outsideHostelTrips(rows);
  return [...new Set(residents.map(residentKey))].filter(key=>!outside.has(key)).length;
}

export function studentMovementCodes(row, status) {
  // Back in the hostel but the college gate has not seen the return yet.
  if (status==='Completed'&&row.snapshot?.resolved&&entitled(row)&&awaitingGateReturn(row))
    return {gatePassCode:tripCode(row,'gate')};
  if (!['Pending','Correction required','Ready for checkout','Checkout expired','Currently outside','Overdue','Completed'].includes(status))
    return {};
  // No QR until every approver other than the warden has approved.
  if(['Pending','Correction required'].includes(status)&&!awaitingOnlyWarden(row))return {};
  if(row.snapshot?.resolved){
    if(!['Pending','Ready for checkout','Currently outside','Overdue'].includes(status))return {};
    const result={tripCode:tripCode(row)};
    if(status!=='Pending'&&entitled(row)&&!movementHistory(row).some(e=>e.checkpoint==='campusReturn'))result.gatePassCode=tripCode(row,'gate');
    return result;
  }
  const result = {};
  if (row.items.some(item=>item.name==='Checkout') && !['Checkout expired','Completed'].includes(status))
    result.tripCode = tripCode(row);
  const gatePass=row.items.find(item=>item.name==='Gate pass');
  const selectedGateReady=row.trip.requestType==='checkout_and_gate_pass'&&gatePass?.status==='Approved'&&
    ['Ready for checkout','Currently outside','Overdue'].includes(status);
  if(gatePass&&(!row.trip.requestType||selectedGateReady))result.gatePassCode=tripCode(row,'gate');
  return result;
}

export function movementStatus(row, now = Date.now()) {
  const policy = row.snapshot?.policy;
  if (row.status === 'Currently outside' && now > expectedReturn(row) + (policy?.grace || 0) * minute) return 'Overdue';
  if (['Pending','Correction required','Ready for checkout'].includes(row.status) && now >= closesAt(row)) return 'Checkout expired';
  return row.status;
}

function holidayEveCheckout(row) {
  const [date, time] = row.trip.depart.split('T');
  if (time < '17:15') return;
  const tomorrow = offsetDay(date, 1);
  if (row.snapshot?.policy?.holidays?.find(day => day.date === tomorrow)?.type === 'Holiday')
    return atIst(date + 'T12:50');
}

function awaitingHolidayDeparture(row, now) {
  return holidayEveCheckout(row) !== undefined && now < atIst(row.trip.depart);
}

export function gateStatus(row, now = Date.now()) {
  const history=movementHistory(row);
  if (history.some(event=>event.checkpoint==='campusReturn')) return 'Campus return recorded';
  if (history.some(event=>event.checkpoint==='campusExit')) return 'Outside campus';
  if (row.status==='Rejected'||((row.snapshot?.resolved||row.trip.requestType)&&row.status==='Completed')) return 'Campus pass closed';
  if (now>=expectedReturn(row)) return 'Campus pass expired';
  if (awaitingHolidayDeparture(row, now)) return 'Awaiting approved campus departure';
  return 'Ready at college gate';
}

export function checkoutWindowError(row, now = Date.now()) {
  const policy=checkpointPolicy(row);
  const normalStart = atIst(row.trip.depart) - policy.early * minute;
  const opens = Math.min(normalStart, holidayEveCheckout(row) ?? normalStart);
  if (now < opens) return 'Checkout is too early for the published travel window.';
  if (now >= closesAt(row)) return 'The unused checkout window has expired.';
}

export function tripCode(row, kind = 'hostel') {
  const gate = kind === 'gate';
  const signature = createHmac('sha256', process.env.JWT_SECRET)
    .update([gate ? 'college-gate-movement' : 'hostel-exit-movement', row.id, row.student_id, row.hostel_id,
      Math.floor(+new Date(row.createdAt)/1000)].join(':'))
    .digest('base64url');
  return (gate ? 'GX1.' : 'HX1.') + row.id + '.' + signature;
}

export function verifyTripCode(row, code, kind = 'hostel') {
  if (typeof code !== 'string' || !/^(HX1|GX1)\.\d+\.[A-Za-z0-9_-]{43}$/.test(code)) return false;
  const expected = tripCode(row, kind);
  return code.length === expected.length && timingSafeEqual(Buffer.from(code, 'utf8'), Buffer.from(expected));
}

function entitled(row){
  if(row.trip.requestType==='checkout_only')return false;
  const name=!row.trip.requestType&&row.snapshot.resolved.follow?'Checkout':'Gate pass';
  return row.items.some(item=>item.name===name&&item.status==='Approved');
}
export function checkpointPolicy(row,now=Date.now()) {
  if(row.snapshot?.resolved){
    const gatePass=entitled(row)?{status:'Approved'}:null;
    const clock=row.clock||gateClock(row.snapshot.policy,now);
    return {...row.snapshot.policy,gatePass,clock,exit:gatePass?clock.exit.mode:'Disabled',entry:gatePass?clock.entry.mode:'Disabled'};
  }
  const policy = row.snapshot?.policy;
  const rule = policy?.rules?.find(rule => rule.id === row.snapshot?.ruleId);
  const resolve = key => rule?.[key] && rule[key] !== 'Inherit' ? rule[key] : policy?.[key];
  const gatePass = row.trip.requestType==='checkout_only'?undefined:row.items?.find(item => item.name === 'Gate pass');
  return { ...policy, gatePass, exit: gatePass ? resolve('exit') : 'Disabled',
    entry: gatePass ? resolve('entry') : 'Disabled' };
}

const awaitingGateReturn = row => movementHistory(row).some(e=>e.checkpoint==='campusExit') &&
  !movementHistory(row).some(e=>e.checkpoint==='campusReturn');

export function mayVerify(row, actor, checkpoint) {
  const policy = ['checkout','checkin'].includes(checkpoint)?row.snapshot?.policy:checkpointPolicy(row);
  const hostel = checkpoint === 'checkout' || checkpoint === 'checkin';
  if (hostel) {
    const setting = policy[checkpoint];
    return (actor.role === 'warden' && ['Warden', 'Either'].includes(setting)) ||
      (actor.role === 'security' && ['Hostel Security','Both'].includes(actor.assignment) &&
        ['Hostel Security','Either'].includes(setting));
  }
  const lateGateReturn=checkpoint==='campusReturn'&&row.status==='Completed'&&awaitingGateReturn(row);
  if(!lateGateReturn&&(row.snapshot?.resolved||row.trip.requestType)&&(!['Currently outside','Overdue'].includes(row.status)||lastHostelEvent(row)?.checkpoint!=='checkout'))return false;
  const setting = checkpoint === 'campusExit' ? policy.exit : policy.entry;
  return policy.gatePass?.status === 'Approved' && ['Mandatory','Optional'].includes(setting) && actor.role === 'security' &&
    ['College Gate Security','Both'].includes(actor.assignment);
}

function fail(message, status = 409) {
  throw Object.assign(new Error(message), { status });
}

export function recordMovement(row, actor, { checkpoint, method, kind }, now = Date.now()) {
  if (!Object.hasOwn(checkpoints, checkpoint)) fail('Unknown checkpoint.', 400);
  const v2=!!row.snapshot?.resolved;
  if(v2&&checkpointKind(checkpoint)==='gate'&&!row.clock){
    if(row.snapshot.liveGate)fail('Live gate verification unavailable.',503);
    row={...row,clock:gateClock(row.snapshot.policy,now)};
  }
  if (!mayVerify(row, actor, checkpoint)) fail('You are not assigned to verify this checkpoint.', 403);
  const policy = v2&&checkpointKind(checkpoint)==='hostel'?row.snapshot.policy:checkpointPolicy(row,now);
  const hostel = checkpointKind(checkpoint) === 'hostel';
  if (method === 'QR' && kind !== checkpointKind(checkpoint)) fail('Scan the QR for this checkpoint.');
  const validMethod = !hostel || actor.role === 'warden'
    ? method === 'QR'
    : ['QR','Manual lookup'].includes(method) && [method,'Both'].includes(policy.method);
  if (!validMethod) {
    fail('This checkpoint requires QR verification.');
  }
  const events = movementHistory(row);
  const previous = events.find(event => event.checkpoint === checkpoint);
  if (previous) return { event:previous, duplicate:true };

  let status = row.status;
  if (!hostel) {
    if (checkpoint === 'campusExit' && events.some(event => event.checkpoint === 'campusReturn'))
      fail('Campus return is already recorded.');
    if (awaitingHolidayDeparture(row, now) || now < atIst(row.trip.depart) - policy.early * minute) fail('The campus pass is not active yet.');
    if (checkpoint === 'campusExit' && now >= expectedReturn(row)) fail('The campus exit window has closed.');
  } else if (checkpoint === 'checkout') {
    if (status !== 'Ready for checkout') fail('This request is not ready for checkout.');
    const unavailable=checkoutWindowError(row,now);
    if (unavailable) fail(unavailable);
    status = 'Currently outside';
  } else {
    if (!['Currently outside','Overdue'].includes(status)) fail('A verified hostel checkout is required first.');
    status = 'Completed';
  }

  // Only a scan the gate schedule made mandatory needs review; optional ones are just noted.
  const recordUnverifiedCampus = v2 || Boolean(row.trip.requestType);
  const gate = checkpoint === 'checkin' ? checkpointPolicy(row,now) : {};
  const absent = row.trip.requestType === 'checkout_only' ? [] : [['exit','campusExit'],['entry','campusReturn']]
    .filter(([key, step]) => checkpoint === 'checkin' && gate[key] !== 'Disabled' &&
      (recordUnverifiedCampus || gate[key] === 'Mandatory') && !events.some(event => event.checkpoint === step));
  const missing = absent.filter(([key]) => gate[key] === 'Mandatory').map(([,step]) => checkpoints[step]);
  const unrecorded = absent.filter(([key]) => gate[key] !== 'Mandatory').map(([,step]) => checkpoints[step]);
  const lateMinutes = checkpoint === 'checkin' ?
    Math.max(0, Math.floor((now - expectedReturn(row) - (policy.grace || 0) * minute) / minute)) : 0;
  const notes = [missing.length && 'Review needed · Missing ' + missing.join(' and '),
    unrecorded.length && unrecorded.join(' and ') + ' · Not recorded · timing unknown',
    lateMinutes && 'Returned ' + lateMinutes + ' minutes late'].filter(Boolean);
  const event = {
    action:checkpoints[checkpoint], at:new Date(now).toISOString(), checkpoint, method,
    actorId:actor.id, actorName:actor.name, actorRole:actor.role === 'warden' ? 'Warden' : 'Security',
    ...(v2&&!hostel&&{requirement:policy.clock[checkpoint==='campusExit'?'exit':'entry'].mode,
      source:policy.clock[checkpoint==='campusExit'?'exit':'entry'].source,revision:row.gateRevision??row.version}),
    ...(missing.length&&{missing}),...(unrecorded.length&&{unrecorded}),...(lateMinutes&&{lateMinutes}),
    ...(notes.length&&{note:notes.join(' · ')}),
  };
  return { status, event, history:[...(row.history || []), event] };
}
