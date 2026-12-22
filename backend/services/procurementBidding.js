import { queueProcurementEvent } from './procurementNotifications.js';
import { randomUUID, createHash } from 'node:crypto';
import { QueryTypes, Op } from 'sequelize';
import sequelize from '../config/database.js';
import { procurementInventories } from './procurementAccess.js';
import { ProcurementRound as Round, ProcurementRoundRequest as RoundRequest, ProcurementRoundLine as Line,
  ProcurementRoundAllocation as Allocation, ProcurementInvitation as Invitation, ProcurementQuote as Quote,
  ProcurementQuoteLine as QuoteLine, ProcurementRequest, ProcurementRequestLine } from '../models/procurement.js';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const read = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
const numeric = (value, min = 0) => {
  if (value == null || value === '' || !Number.isFinite(Number(value)) || Number(value) < min ||
      Number(value) > 999999999999.99 || Math.abs(Number(value) * 100 - Math.round(Number(value) * 100)) > 0.0001) fail(400, 'Enter valid quantities and rates with up to two decimal places.');
  return Number(value);
};
const ids = value => {
  if (!Array.isArray(value) || value.some(id => !Number.isSafeInteger(Number(id)) || Number(id) < 1)) fail(400, 'Invalid selection.');
  return [...new Set(value.map(Number))];
};
const note = value => {
  if (value == null) return null;
  if (typeof value !== 'string' || value.length > 2000) fail(400, 'Text must be at most 2,000 characters.');
  return value.trim() || null;
};
const sum = values => Math.round(values.reduce((a, b) => a + Number(b), 0) * 100) / 100;
const date = value => {
  const result = new Date(value);
  if (!value || !Number.isFinite(+result)) fail(400, 'Enter a valid deadline.');
  return result;
};
async function scope(req, supplier = false) {
  if (req.user.role !== (supplier ? 'supplier' : 'admin')) fail(403, 'Access denied.');
  if (!supplier && req.get('X-Workspace') && req.get('X-Workspace') !== 'admin' && !req.staffWorkspace) fail(403, 'Select an inventory first.');
  const inventory = await procurementInventories(req.user, req.staffWorkspace);
  if (!inventory.length) fail(403, 'No procurement inventory is assigned.');
  if (supplier) {
    const profile = await read("SELECT supplier_id FROM tbl_procurement_supplier_profile WHERE supplier_id=:id AND onboarding_status='active'", { id: inventory[0].supplier_id });
    if (!profile.length) fail(403, 'Supplier profile is unavailable.');
  }
  return { inventory, actor: req.user.userId, supplierId: supplier ? inventory[0].supplier_id : null };
}

export async function eligible(req) {
  const { inventory } = await scope(req);
  const rows = await read(`
    SELECT r.id, r.code, r.revision, r.inventory_id, i.name AS inventory_name, p.target_month,
      l.id AS line_id, l.item_id, l.unit_id, l.item_name, l.unit, l.specification,
      l.quantity - COALESCE((SELECT SUM(a.quantity) FROM tbl_procurement_round_allocation a
        JOIN tbl_procurement_round_line rl ON rl.id=a.round_line_id JOIN tbl_procurement_round b ON b.id=rl.round_id
        WHERE a.request_line_id=l.id AND b.status<>'cancelled'),0) AS remaining
    FROM tbl_procurement_request r JOIN tbl_procurement_request_line l ON l.request_id=r.id
      JOIN tbl_procurement_period p ON p.id=r.period_id JOIN tbl_inventory i ON i.id=r.inventory_id
    WHERE r.status='approved' AND r.inventory_id IN (:inventory)
    ORDER BY r.id,l.id`, { inventory: inventory.map(row => row.id) });
  const grouped = new Map();
  for (const row of rows.filter(row => Number(row.remaining) > 0)) {
    if (!grouped.has(row.id)) grouped.set(row.id, { id: row.id, code: row.code, revision: row.revision,
      inventory_id: row.inventory_id, inventory_name: row.inventory_name, target_month: row.target_month, lines: [] });
    grouped.get(row.id).lines.push(row);
  }
  return [...grouped.values()];
}

async function supplierChoices(destinations, transaction) {
  return read(`SELECT s.id,s.name,p.code,COUNT(DISTINCT si.inventory_id) AS covered
    FROM tbl_procurement_supplier_profile p JOIN tbl_supplier s ON s.id=p.supplier_id AND s.is_active=1
    JOIN tbl_procurement_seller link ON link.supplier_id=s.id JOIN tbl_store seller ON seller.id=link.store_id AND seller.is_active=1
    LEFT JOIN tbl_procurement_supplier_inventory si ON si.supplier_id=s.id AND si.inventory_id IN (:destinations)
    WHERE p.onboarding_status='active' AND EXISTS (SELECT 1 FROM tbl_procurement_account a WHERE a.supplier_id=s.id)
    GROUP BY s.id,s.name,p.code ORDER BY s.name`, { destinations }, transaction);
}

export async function candidates(req, body) {
  const { inventory } = await scope(req);
  const destinations = ids(body.inventory_ids);
  if (!destinations.length || destinations.some(id => !inventory.some(row => row.id === id))) fail(403, 'Inventory is outside your assignment.');
  return supplierChoices(destinations);
}

export async function createRound(req) {
  const access = await scope(req);
  const selected = ids(req.body.request_ids), invited = ids(req.body.supplier_ids);
  const closes = date(req.body.closes_at);
  if (!selected.length || !invited.length || closes <= new Date()) fail(400, 'Select requests and suppliers and enter a future deadline.');
  return sequelize.transaction(async transaction => {
    // Lock exact source rows before reading allocations, serialising competing rounds.
    const requests = await ProcurementRequest.findAll({ where: { id: selected }, transaction, lock: transaction.LOCK.UPDATE, order: [['id','ASC']] });
    if (requests.length !== selected.length || requests.some(row => row.status !== 'approved' || !access.inventory.some(inv => inv.id === row.inventory_id))) fail(409, 'A selected requirement is no longer eligible.');
    const source = await ProcurementRequestLine.findAll({ where: { request_id: selected }, transaction, lock: transaction.LOCK.UPDATE, order: [['id','ASC']] });
    const period = await read('SELECT DISTINCT p.target_month FROM tbl_procurement_request r JOIN tbl_procurement_period p ON p.id=r.period_id WHERE r.id IN (:selected)', { selected }, transaction);
    if (period.length !== 1) fail(400, 'Choose requirements for the same target month.');
    const allocated = await read(`SELECT a.request_line_id, SUM(a.quantity) AS quantity FROM tbl_procurement_round_allocation a
      JOIN tbl_procurement_round_line l ON l.id=a.round_line_id JOIN tbl_procurement_round r ON r.id=l.round_id
      WHERE a.request_line_id IN (:lines) AND r.status<>'cancelled' GROUP BY a.request_line_id`, { lines: source.map(row => row.id) }, transaction);
    const suppliers = await supplierChoices([...new Set(requests.map(row => row.inventory_id))], transaction);
    const destinations = new Set(requests.map(row => row.inventory_id)).size;
    if (invited.some(id => !suppliers.some(row => row.id === id && Number(row.covered) === destinations))) fail(409, 'An invited supplier cannot serve every selected inventory.');
    const groups = new Map();
    for (const line of source) {
      const quantity = sum([line.quantity, -Number(allocated.find(row => row.request_line_id === line.id)?.quantity || 0)]);
      if (quantity <= 0) continue;
      const key = JSON.stringify([line.item_id, line.unit_id, line.item_name, line.specification]);
      if (!groups.has(key)) groups.set(key, { item_id: line.item_id, unit_id: line.unit_id, item_name: line.item_name, unit: line.unit, specification: line.specification, allocations: [] });
      groups.get(key).allocations.push({ request_line_id: line.id, inventory_id: requests.find(row => row.id === line.request_id).inventory_id, quantity });
    }
    if (!groups.size || requests.some(request => ![...groups.values()].some(group => group.allocations.some(a => source.find(line => line.id === a.request_line_id).request_id === request.id)))) fail(409, 'A selected requirement has already been allocated. Refresh the list.');
    const round = await Round.create({ code: 'ROUND-' + randomUUID(), target_month: period[0].target_month, closes_at: closes,
      instructions: note(req.body.instructions), created_by: access.actor }, { transaction });
    await RoundRequest.bulkCreate(selected.map(request_id => ({ round_id: round.id, request_id })), { transaction });
    for (const { allocations, ...item } of groups.values()) {
      const line = await Line.create({ ...item, round_id: round.id, quantity: sum(allocations.map(a => a.quantity)) }, { transaction });
      await Allocation.bulkCreate(allocations.map(a => ({ ...a, round_line_id: line.id })), { transaction });
    }
    await Invitation.bulkCreate(invited.map(supplier_id => ({ supplier_id, round_id: round.id })), { transaction });
    return round;
  });
}

export async function loadRound(req, id, transaction, supplier = false) {
  const access = await scope(req, supplier);
  const round = await Round.findByPk(id, { transaction, ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}) });
  if (!round) fail(404, 'Round unavailable.');
  const lines = await Line.findAll({ where: { round_id: round.id }, transaction, raw: true });
  const allocations = await read(`SELECT a.*,i.name AS inventory_name,r.code AS request_code,r.revision
    FROM tbl_procurement_round_allocation a JOIN tbl_inventory i ON i.id=a.inventory_id
    JOIN tbl_procurement_request_line l ON l.id=a.request_line_id JOIN tbl_procurement_request r ON r.id=l.request_id
    WHERE a.round_line_id IN (:lineIds)`, { lineIds: lines.map(row => row.id) }, transaction);
  const destinations = [...new Set(allocations.map(row => row.inventory_id))];
  if (destinations.some(id => !access.inventory.some(row => row.id === id))) fail(403, 'Round is outside your inventory assignment.');
  const invitations = await Invitation.findAll({ where: { round_id: round.id }, transaction, raw: true });
  if (supplier && (round.status === 'draft' || !invitations.some(row => row.supplier_id === access.supplierId && row.sent_at))) fail(404, 'Round invitation unavailable.');
  return { access, round, lines, allocations, destinations, invitations };
}

export async function listRounds(req, supplier = false) {
  const { inventory, supplierId } = await scope(req, supplier);
  return read(`SELECT r.*, COUNT(DISTINCT l.id) AS item_count, COUNT(DISTINCT a.inventory_id) AS inventory_count,
    ${supplier ? '0' : 'COUNT(DISTINCT iv.supplier_id)'} AS invited_count, COUNT(DISTINCT CASE WHEN q.status='submitted' THEN q.supplier_id END) AS quote_count,
    COUNT(DISTINCT CASE WHEN q.status='draft' THEN q.id END) AS draft_count, MAX(q.revision) AS quote_version
    FROM tbl_procurement_round r JOIN tbl_procurement_round_line l ON l.round_id=r.id
    JOIN tbl_procurement_round_allocation a ON a.round_line_id=l.id
    LEFT JOIN tbl_procurement_invitation iv ON iv.round_id=r.id
    LEFT JOIN tbl_procurement_quote q ON q.round_id=r.id ${supplier ? 'AND q.supplier_id=:supplierId' : ''}
    WHERE NOT EXISTS (SELECT 1 FROM tbl_procurement_round_line x JOIN tbl_procurement_round_allocation y ON y.round_line_id=x.id
      WHERE x.round_id=r.id AND y.inventory_id NOT IN (:inventory))
    ${supplier ? "AND r.status<>'draft' AND EXISTS (SELECT 1 FROM tbl_procurement_invitation z WHERE z.round_id=r.id AND z.supplier_id=:supplierId AND z.sent_at IS NOT NULL)" : ''}
    GROUP BY r.id ORDER BY r.closes_at,r.id`, { inventory: inventory.map(row => row.id), supplierId });
}

export async function roundDetail(req, id, supplier = false) {
  const data = await loadRound(req, id, null, supplier);
  const quotes = await Quote.findAll({ where: { round_id: id, ...(supplier ? { supplier_id: data.access.supplierId } : { status: 'submitted' }) }, order: [['revision','DESC']], raw: true });
  const quoteLines = quotes.length ? await QuoteLine.findAll({ where: { quote_id: quotes.map(row => row.id) }, raw: true }) : [];
  const details = { ...data.round.toJSON(), lines: data.lines.map(line => ({ ...line, allocations: data.allocations.filter(a => a.round_line_id === line.id)
    .map(a => supplier ? { inventory_name: a.inventory_name, quantity: a.quantity } : a) })),
    quotes: quotes.map(quote => ({ ...quote, lines: quoteLines.filter(line => line.quote_id === quote.id) })) };
  if (!supplier) {
    const names = await read('SELECT id,name FROM tbl_supplier WHERE id IN (:ids)', { ids: data.invitations.map(row => row.supplier_id) });
    details.invitations = data.invitations.map(row => ({ ...row, name: names.find(item => item.id === row.supplier_id)?.name }));
  }
  return details;
}

export async function changeRound(req, id, action) {
  return sequelize.transaction(async transaction => {
    const data = await loadRound(req, id, transaction);
    const { round, invitations, destinations } = data;
    if (!['draft','published'].includes(round.status)) fail(409, 'This round is no longer editable.');
    if (action === 'cancel') {
      const reason = note(req.body.reason);
      if (!reason) fail(400, 'Enter a cancellation reason.');
      await round.update({ status: 'cancelled', cancellation_reason: reason }, { transaction });
    } else if (action === 'deadline') {
      const closes_at = date(req.body.closes_at);
      if (closes_at <= new Date()) fail(400, 'Enter a future deadline.');
      await round.update({ closes_at, publication_version: round.publication_version + 1 }, { transaction });
    } else {
      const invited = action === 'publish' ? invitations.map(row => row.supplier_id) : ids(req.body.supplier_ids);
      if (!invited.length || round.closes_at <= new Date()) fail(409, 'Round deadline has passed or no suppliers are selected.');
      const choices = await supplierChoices(destinations, transaction);
      if (invited.some(id => !choices.some(row => row.id === id && Number(row.covered) === destinations.length))) fail(409, 'A supplier assignment changed.');
      if (action === 'publish' && round.status !== 'draft') fail(409, 'Round is already published.');
      if (action === 'publish') await round.update({ status: 'published', opens_at: new Date() }, { transaction });
      for (const supplier_id of invited) {
        const existing = invitations.find(row => row.supplier_id === supplier_id);
        if (!existing || !existing.sent_at) {
          const sent_at=action==='publish'||round.status==='published'?new Date():null;
          await Invitation.upsert({round_id:round.id,supplier_id,sent_at},{transaction});
          if(sent_at)await queueProcurementEvent(transaction,{eventType:'QUOTATION_REQUESTED',recordType:'round',recordId:round.id,supplierId:supplier_id,
            actorId:req.user.userId,audience:'supplier',version:round.publication_version,message:round.code+' is open for quotations.'});
        }
      }
    }
    return round;
  });
}

export async function saveQuote(req, id, submit) {
  return sequelize.transaction(async transaction => {
    const { access, round, lines } = await loadRound(req, id, transaction, true);
    const payload = req.body;
    const entries = Array.isArray(payload.lines) ? payload.lines : [];
    if (new Set(entries.map(row => Number(row.round_line_id))).size !== entries.length || entries.some(row => !lines.some(line => line.id === Number(row.round_line_id)))) fail(400, 'Invalid quote lines.');
    if (submit && entries.length !== lines.length) fail(400, 'Complete every item before submitting.');
    const clean = entries.map(row => {
      const line = lines.find(item => item.id === Number(row.round_line_id));
      if (!['available','partial','unavailable'].includes(row.availability)) fail(400, 'Select item availability.');
      const quantity = !submit && row.quantity == null ? 0 : numeric(row.quantity);
      const invalidOffer = (row.availability === 'available' && quantity !== Number(line.quantity)) ||
        (row.availability === 'partial' && (quantity <= 0 || quantity >= Number(line.quantity))) ||
        (row.availability === 'unavailable' && quantity !== 0);
      if (quantity > Number(line.quantity) || (submit && invalidOffer)) fail(400, 'Offered quantity does not match availability.');
      const unit_rate = row.availability === 'unavailable' || (!submit && row.unit_rate == null) ? null : numeric(row.unit_rate, 0.01);
      return { round_line_id: line.id, availability: row.availability, quantity, unit_rate, remarks: note(row.remarks) };
    }).sort((a,b) => a.round_line_id-b.round_line_id);
    const delivery = payload.delivery_days == null && !submit ? null : numeric(payload.delivery_days, 1);
    if (delivery != null && (!Number.isInteger(delivery) || delivery > 365)) fail(400, 'Enter delivery days between 1 and 365.');
    const freight = payload.freight == null && !submit ? null : numeric(payload.freight);
    if (payload.freight_basis && !['per_order','per_delivery'].includes(payload.freight_basis) || submit && !payload.freight_basis) fail(400, 'Select freight basis.');
    const values = { delivery_days: delivery, freight, freight_basis: payload.freight_basis || null, terms: note(payload.terms) };
    const hash = createHash('sha256').update(JSON.stringify({ id: round.id, supplier: access.supplierId, values, clean })).digest('hex');
    if (submit) {
      if (typeof payload.submission_key !== 'string' || !/^[\w-]{16,80}$/.test(payload.submission_key)) fail(400, 'A submission key is required.');
      const replay = await Quote.findOne({ where: { submission_key: payload.submission_key }, transaction });
      if (replay) {
        if (replay.payload_hash !== hash || replay.submitted_by !== access.actor) fail(409, 'Submission key already used.');
        return replay;
      }
    }
    if (round.status !== 'published' || round.closes_at <= new Date()) fail(409, 'The quotation window is closed.');
    if (Number(payload.publication_version) !== round.publication_version) fail(409, 'The round changed. Refresh and review the deadline.');
    const latest = await Quote.findOne({ where: { round_id: round.id, supplier_id: access.supplierId }, transaction, order: [['revision','DESC']] });
    if (Number(payload.base_revision || 0) !== Number(latest?.revision || 0)) fail(409, 'A newer quotation exists. Refresh before saving.');
    const fields = { ...values, submitted_by: access.actor, status: submit ? 'submitted' : 'draft',
      submitted_at: submit ? new Date() : null, submission_key: submit ? payload.submission_key : null, payload_hash: submit ? hash : null };
    let quote;
    if (latest?.status === 'draft') {
      await latest.update(fields, { transaction }); quote = latest;
      await QuoteLine.destroy({ where: { quote_id: quote.id }, transaction });
    } else quote = await Quote.create({ ...fields, round_id: round.id, supplier_id: access.supplierId,
      code: latest?.code || 'QT-' + randomUUID(), revision: (latest?.revision || 0) + 1 }, { transaction });
    await QuoteLine.bulkCreate(clean.map(line => ({ ...line, quote_id: quote.id })), { transaction });
    return quote;
  });
}
