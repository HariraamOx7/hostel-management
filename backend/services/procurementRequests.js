import { confirmedInbound } from './procurementInbound.js';
import { createHash, randomUUID } from 'node:crypto';
import { Op, QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { Inventory } from '../models/inventory.js';
import { User } from '../models/index.js';
import { ProcurementPeriod as Period, ProcurementPeriodItem as PeriodItem, ProcurementRequest as Request,
  ProcurementRequestLine as Line, ProcurementDecision as Decision } from '../models/procurement.js';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const positiveId = value => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) fail(400, 'Invalid record ID.');
  return id;
};
const note = value => {
  if (value == null) return null;
  if (typeof value !== 'string' || value.length > 2000) fail(400, 'Remarks must be at most 2,000 characters.');
  return value.trim() || null;
};
const read = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
const locked = (inventoryId, work) => sequelize.transaction(async transaction => {
  const inventory = await Inventory.findByPk(inventoryId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!inventory) fail(404, 'Inventory unavailable.');
  return work(transaction);
});

export async function periods(inventoryId, admin) {
  const rows = await Period.findAll({ where: { inventory_id: inventoryId }, order: [['target_month', 'DESC'], ['id', 'DESC']] });
  const catalogue = await read(`
    SELECT i.id, i.name, i.description, i.unit_id, i.unit_price, u.abbreviation AS unit, c.name AS category,
      COALESCE((SELECT SUM(s.current_stock) FROM tbl_itemstock s
        WHERE s.item_id = i.id AND (s.inventory_id = :inventoryId OR
          (s.inventory_id IS NULL AND s.hostel_id IN
            (SELECT hostel_id FROM tbl_inventoryhostel WHERE inventory_id = :inventoryId)))), 0) AS stock
    FROM tbl_item i JOIN tbl_uom u ON u.id = i.unit_id
    JOIN tbl_itemcategory c ON c.id = i.category_id ORDER BY c.name, i.name, i.id`, { inventoryId });
  const quantities = await confirmedInbound(inventoryId);
  if (quantities) for (const item of catalogue) item.inbound = quantities.get(Number(item.id)) || 0;
  const memberships = rows.length ? await PeriodItem.findAll({
    where: { period_id: rows.map(row => row.id), enabled: true }, raw: true,
  }) : [];
  const items = rows.map(row => ({ ...row.toJSON(), item_ids: memberships.filter(link => link.period_id === row.id).map(link => link.item_id) }));
  return { periods: items, catalogue: admin ? catalogue : catalogue.filter(item => memberships.some(link => link.item_id === item.id)),
    server_time: new Date().toISOString() };
}

export async function savePeriod(inventoryId, actor, body, periodId) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const target_month = body.target_month;
  const opens_at = new Date(body.opens_at), closes_at = new Date(body.closes_at);
  if (!name || name.length > 150 || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(target_month)
      || !body.opens_at || !body.closes_at || !Number.isFinite(+opens_at) || !Number.isFinite(+closes_at) || opens_at >= closes_at
      || typeof body.enabled !== 'boolean' || !Array.isArray(body.item_ids)) fail(400, 'Enter a valid period, dates and catalogue.');
  const ids = [...new Set(body.item_ids.map(positiveId))];
  if (body.enabled && !ids.length) fail(400, 'Select at least one item before opening a period.');
  return locked(inventoryId, async transaction => {
    const valid = ids.length ? await read('SELECT id FROM tbl_item WHERE id IN (:ids) AND unit_id IS NOT NULL', { ids }, transaction) : [];
    if (valid.length !== ids.length) fail(400, 'The catalogue contains an unavailable item or missing unit.');
    const values = { inventory_id: inventoryId, name, target_month, opens_at, closes_at, enabled: body.enabled,
      instructions: note(body.instructions) };
    let period;
    if (periodId) {
      period = await Period.findOne({ where: { id: positiveId(periodId), inventory_id: inventoryId }, transaction });
      if (!period) fail(404, 'Period unavailable.');
      if (period.target_month !== target_month && await Request.count({ where: { period_id: period.id }, transaction })) fail(409, 'The month cannot change after a request is recorded.');
      await period.update(values, { transaction });
    } else period = await Period.create({ ...values, created_by: actor }, { transaction });
    await PeriodItem.update({ enabled: false }, { where: { period_id: period.id }, transaction });
    for (const item_id of ids) await PeriodItem.upsert({ period_id: period.id, item_id, enabled: true }, { transaction });
    return period;
  });
}

async function detail(request, transaction) {
  const [lines, decision] = await Promise.all([
    Line.findAll({ where: { request_id: request.id }, transaction, order: [['id', 'ASC']] }),
    Decision.findOne({ where: { request_id: request.id }, transaction }),
  ]);
  return { ...request.toJSON(), lines, decision };
}

export async function requests(inventoryId) {
  const rows = await Request.findAll({ where: { inventory_id: inventoryId }, order: [['id', 'DESC']] });
  const list = await Promise.all(rows.map(row => detail(row)));
  // Names for reading; the ids stay for everything else.
  const ids = [...new Set(list.flatMap(row => [row.requested_by, row.decision?.decided_by]).filter(Boolean))];
  const users = ids.length ? await User.findAll({ where: { userId: ids }, attributes: ['userId', 'userName'] }) : [];
  const names = new Map(users.map(user => [user.userId, user.userName]));
  return list.map(row => ({ ...row, requested_by_name: names.get(row.requested_by) || null,
    decision: row.decision && { ...row.decision.toJSON(), decided_by_name: names.get(row.decision.decided_by) || null } }));
}

function normalize(body) {
  if (typeof body.submission_key !== 'string' || !/^[\w-]{16,80}$/.test(body.submission_key)) fail(400, 'A valid submission key is required.');
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 500) fail(400, 'Select between 1 and 500 items.');
  const lines = body.lines.map(line => {
    const quantity = Number(line.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 999999999999.99 || Math.abs(quantity * 100 - Math.round(quantity * 100)) > 0.00001) fail(400, 'Enter positive quantities with up to two decimal places.');
    return { item_id: positiveId(line.item_id), unit_id: positiveId(line.unit_id), quantity, remarks: note(line.remarks) };
  }).sort((a, b) => a.item_id - b.item_id);
  if (new Set(lines.map(line => line.item_id)).size !== lines.length) fail(400, 'An item can appear only once.');
  return { period_id: positiveId(body.period_id), remarks: note(body.remarks), lines };
}

export async function submit(inventoryId, actor, body, previousId = null) {
  const payload = normalize(body);
  const fingerprint = createHash('sha256').update(JSON.stringify({ inventoryId, previousId, ...payload })).digest('hex');
  return locked(inventoryId, async transaction => {
    const replay = await Request.findOne({ where: { submission_key: body.submission_key }, transaction });
    if (replay) {
      if (replay.inventory_id !== inventoryId || replay.requested_by !== actor || replay.payload_hash !== fingerprint) fail(409, 'Submission key already used.');
      return detail(replay, transaction);
    }
    const period = await Period.findOne({ where: { id: payload.period_id, inventory_id: inventoryId }, transaction });
    const now = new Date();
    if (!period || !period.enabled || now < period.opens_at || now >= period.closes_at) fail(409, 'The requirement period is closed or unavailable.');
    let code = 'REQ-' + randomUUID(), revision = 1;
    if (previousId !== null) {
      previousId = positiveId(previousId);
      const previous = await Request.findOne({ where: { id: previousId, inventory_id: inventoryId }, transaction });
      if (!previous || previous.period_id !== period.id) fail(404, 'Request unavailable.');
      if (!['returned', 'rejected'].includes(previous.status) || await Request.count({ where: { code: previous.code, revision: { [Op.gt]: previous.revision } }, transaction })) fail(409, 'This request is no longer eligible for revision.');
      code = previous.code; revision = previous.revision + 1;
    }
    const catalogue = await read(`
      SELECT i.id, i.name, i.description, i.unit_id, i.unit_price, u.abbreviation AS unit
      FROM tbl_procurement_period_item p JOIN tbl_item i ON i.id = p.item_id JOIN tbl_uom u ON u.id = i.unit_id
      WHERE p.period_id = :period AND p.enabled = 1 AND i.id IN (:ids)`,
      { period: period.id, ids: payload.lines.map(line => line.item_id) }, transaction);
    const snapshots = payload.lines.map(line => {
      const item = catalogue.find(row => row.id === line.item_id && row.unit_id === line.unit_id);
      if (!item) fail(409, 'An item or unit is no longer authorised. Refresh the catalogue.');
      return { ...line, item_name: item.name, specification: item.description, unit: item.unit, estimated_unit_price: item.unit_price };
    });
    const request = await Request.create({ code, revision, inventory_id: inventoryId, period_id: period.id,
      requested_by: actor, status: 'submitted', remarks: payload.remarks, submitted_at: now,
      submission_key: body.submission_key, payload_hash: fingerprint }, { transaction });
    await Line.bulkCreate(snapshots.map(line => ({ ...line, request_id: request.id })), { transaction, validate: true });
    return detail(request, transaction);
  });
}

export async function transition(inventoryId, actor, requestId, status, remarks) {
  return locked(inventoryId, async transaction => {
    const request = await Request.findOne({ where: { id: positiveId(requestId), inventory_id: inventoryId }, transaction });
    if (!request) fail(404, 'Request unavailable.');
    if (request.status !== 'submitted') fail(409, 'This request has already been decided or withdrawn.');
    if (!['approved', 'returned', 'rejected', 'withdrawn'].includes(status)) fail(400, 'Unknown decision.');
    const reason = note(remarks);
    if (['returned', 'rejected'].includes(status) && !reason) fail(400, 'Enter a reason.');
    await Decision.create({ request_id: request.id, decision: status, decided_by: actor,
      remarks: status === 'withdrawn' ? 'Withdrawn by inventory staff.' : reason }, { transaction });
    await request.update({ status }, { transaction });
    return detail(request, transaction);
  });
}
