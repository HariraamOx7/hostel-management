// The warden may stand in for a parent or tutor only when nobody is on record to decide.
import { Op } from 'sequelize';
import { ParentStudent, User } from '../models/index.js';
import { advance, state, indexRequest } from './exitApprovals.js';
import { tutorMailEnabled } from './exitMailConfig.js';
import { resolveStudentTutor } from './workflowEngine.js';
import { queueApproverAlerts, queueTripAlert } from './exitNotices.js';

const standIns = ['Parent', 'Tutor'];
const order = ['Parent', 'Tutor', 'Associate Warden', 'Admin', 'Principal', 'Warden'];
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const open = (row, item) => item.status === 'Pending' &&
  (['Pending', 'Correction required', 'Ready for checkout'].includes(row.status) ||
    item.name === 'Mess reduction' && ['Currently outside', 'Overdue', 'Completed'].includes(row.status));
export const waitingItems = (row, role) =>
  row.items.filter(item => open(row, item) && item.current?.includes(role));

export function standInChain(row, missing) {
  const tasks = row.items.flatMap(item => item.tasks || []);
  return order.filter(role => tasks.some(task => task.role === role)).map(role => ({
    role,
    state: missing.includes(role) ? 'missing' :
      tasks.every(task => task.role !== role || task.done) ? 'done' : 'waiting',
  }));
}

async function hasTutor(student, transaction) {
  const email = (await resolveStudentTutor(student))?.email?.trim().toLowerCase();
  if (!email) return false;
  // Without email approval the tutor also needs a portal account to decide.
  return tutorMailEnabled() || Boolean(await User.findOne({
    where: { status: true, [Op.or]: [{ userMail: email }, { verified_email: email }] },
    attributes: ['userId'], transaction,
  }));
}

/** Map of request id to the roles nobody can fill. An unavailable lookup is never treated as missing. */
export async function missingApprovers(rows, transaction) {
  const result = new Map();
  const needs = role => rows.filter(row => waitingItems(row, role).length);
  const parentRows = needs('Parent');
  const tutorRows = needs('Tutor');
  const add = (row, role) => result.set(row.id, [...(result.get(row.id) || []), role]);
  if (parentRows.length) {
    const links = await ParentStudent.findAll({
      where: { student_id: parentRows.map(row => row.student_id) },
      include: [{ model: User, as: 'Parent', attributes: [], where: { status: true }, required: true }],
      attributes: ['student_id'], transaction,
    });
    const linked = new Set(links.map(link => link.student_id));
    parentRows.filter(row => !linked.has(row.student_id)).forEach(row => add(row, 'Parent'));
  }
  const found = new Map();
  for (const row of tutorRows) {
    if (!found.has(row.student_id)) {
      try {
        const student = await User.findByPk(row.student_id, { attributes: ['roll_number', 'resident_type'], transaction });
        found.set(row.student_id, await hasTutor(student, transaction));
      } catch {
        found.set(row.student_id, true);
      }
    }
    if (!found.get(row.student_id)) add(row, 'Tutor');
  }
  return result;
}

export function applyStandIn(row, actor, { role, note, revision }) {
  if (!standIns.includes(role)) fail('Only a missing parent or tutor can be covered.', 400);
  if (typeof note !== 'string' || !note.trim() || note.length > 1000) fail('Give a reason of up to 1,000 characters.', 400);
  const targets = waitingItems(row, role);
  const history = [...(row.history || [])];
  if (revision !== history.length || !targets.length) fail('The request changed. Check the latest decision.');
  const at = new Date().toISOString();
  const items = row.items.map(item => {
    if (!targets.includes(item)) return item;
    history.push({ at, actorId: actor.id, actorName: actor.name, actorRole: actor.role, onBehalfOf: role,
      item: item.name, action: 'Approved', note: note.trim(), documentVersion: item.documentVersion });
    return advance({ ...item, tasks: item.tasks.map(task => task.role === role ? { ...task, done: true } : task) });
  });
  const moved = ['Currently outside', 'Overdue', 'Completed'].includes(row.status);
  return { items, history, status: moved ? row.status : state(items), names: targets.map(item => item.name) };
}

export async function recordStandIn(row, actor, body, transaction) {
  if (!standIns.includes(body?.role)) fail('Only a missing parent or tutor can be covered.', 400);
  if (!(await missingApprovers([row], transaction)).get(row.id)?.includes(body.role))
    fail('A ' + body.role.toLowerCase() + ' is on record for this student. Ask them to decide.');
  const previous = row.items;
  const { names, ...changes } = applyStandIn(row, actor, body);
  await row.update(changes, { transaction });
  await indexRequest(row, transaction);
  await queueTripAlert(row, { setting: 'Approved', category: 'decision', eventKey: 'decision:' + row.history.length,
    subject: 'Approved · ' + row.id, body: 'The warden approved ' + names.join(', ') + ' for your ' + body.role.toLowerCase() + '.' }, transaction);
  await queueApproverAlerts(row, previous, transaction);
}
