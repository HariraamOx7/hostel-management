// Comprehensive idempotent all-states & edge-cases dependency seeder (local dev).
// Implements the approved seed_data_dependency_plan.md:
//   1. Enables procurement for BOTH Boys Hostels (Inv 10: BOYS HOSTEL 1 & 2) AND Inv 82 (Sample Hostel Demo),
//      links suppliers, and seeds full lifecycle + edge cases on BOTH inventories.
//   2. Additional / Special Food Orders: normalized Veg/Non-Veg & Breakfast/Lunch/Dinner,
//      all ordered items is_available=1 & expiry_time=NULL, 1 unordered toggle item is_available=0,
//      max_qty=1, INR 0 promo, early-deadline edge item, multi-item order, order_source='student',
//      100% tbl_studentfee (special_food_charge) sync, live today orders in Hostel 2 & 167.
//   3. Mess Operations: live Dec 2026 expenses/income/daily charges on Hostel 2 (Inv 10) & Hostel 167 (Inv 82),
//      inventory batches (active/depleted/expired), itemstock alerts (0, <min, =min, >min),
//      mess bills (pending/paid/overdue), Hostel 167 menus/schedules/consumption.
//   4. Warden, Rooms, Attendance & GPS: 14-day Hostel 2 attendance (P/A/OD + all OD reasons),
//      live/upcoming/closed GPS sessions (stale #19 closed), inside & outside-geofence claims,
//      full/partial/empty rooms, staff room allotments, unallocated & suspended demo students.
//   5. Workflows, Exit Requests & Complaints: backfill ALL missing Hostel 2 workflow steps
//      (including no-tutor skipped_override), outpass expired + cleared/uncleared late_return,
//      leave linked_outpass_id & doc metadata, reduction active/inactive days & doc metadata,
//      exit tasks/events for #24-#32 + allowExtension + multi-version docs, closed & reopened complaints.
//   6. Staff & Guest Mobile: full demo.staff profile + expired & revoked grant siblings,
//      active demo.guest stay window + expired-stay sibling + GPS history + complaints.
//   7. Procurement Supplier Events, Notification Events/Deliveries (all channels & statuses),
//      and In-App Notifications (unread + read, deep-linked) for ALL role accounts + 24104085 & 24104116.
//
// Run from backend/:  node scripts/seed-role-dependencies.mjs

import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import sequelize from '../config/database.js';

const DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD || 'Demo@2026!';
const PDF_BUF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const NOW = new Date();
const indiaOffsetMs = 5.5 * 3600000;
const indiaDate = (offsetDays = 0) => new Date(NOW.getTime() + indiaOffsetMs + offsetDays * 86400000).toISOString().slice(0, 10);
const indiaDayOfWeek = (offsetDays = 0) => new Date(NOW.getTime() + indiaOffsetMs + offsetDays * 86400000).getUTCDay();
const utcSql = (dateObj = NOW) => dateObj.toISOString().slice(0, 19).replace('T', ' ');
const utcShift = ({ days = 0, hours = 0, mins = 0 } = {}) => utcSql(new Date(NOW.getTime() + days * 86400000 + hours * 3600000 + mins * 60000));
const today = indiaDate(0);
const todayDow = indiaDayOfWeek(0);
const curYear = Number(today.slice(0, 4));
const curMonth = Number(today.slice(5, 7));

async function q(sql, replacements = {}, transaction) {
  const [rows] = await sequelize.query(sql, { replacements, transaction });
  return rows;
}
async function q1(sql, replacements = {}, transaction) {
  const rows = await q(sql, replacements, transaction);
  return Array.isArray(rows) ? rows[0] : rows;
}
async function ins(table, data, transaction) {
  const cols = Object.keys(data);
  const placeholders = cols.map((c) => `:${c}`).join(', ');
  const [res] = await sequelize.query(
    `INSERT INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(', ')}) VALUES (${placeholders})`,
    { replacements: data, transaction }
  );
  return typeof res === 'number' ? res : res?.insertId;
}
async function ensure(table, whereCols, data, transaction) {
  const whereSql = whereCols.map((c) => `\`${c}\` = :${c}`).join(' AND ');
  const existing = await q1(`SELECT * FROM \`${table}\` WHERE ${whereSql} LIMIT 1`, data, transaction);
  if (existing) return existing;
  const id = await ins(table, data, transaction);
  return { ...data, id };
}

async function run() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const t = await sequelize.transaction();
  const ts = { createdAt: utcSql(), updatedAt: utcSql() };

  try {
    // -------------------------------------------------------------------------
    // 0. Core lookups & role map
    // -------------------------------------------------------------------------
    const rolesRows = await q('SELECT roleId, roleName FROM roles', {}, t);
    const roleMap = Object.fromEntries(rolesRows.map((r) => [r.roleName.toLowerCase(), r.roleId]));
    const byEmail = async (email) => q1('SELECT * FROM tbl_users WHERE email = :email LIMIT 1', { email }, t);

    async function ensureUser({ username, email, roleName, hostel_id = null, roll_number = null, resident_type = 'staff', department_name = null, oversight_scope = null }) {
      const existing = await byEmail(email);
      if (existing) return existing;
      const id = await ins('tbl_users', {
        username, email, password: passwordHash, role: roleMap[roleName.toLowerCase()],
        roll_number, hostel_id, gender: 'male', resident_type, department_name,
        oversight_scope: oversight_scope ? JSON.stringify(oversight_scope) : null,
        is_active: 1, must_change_password: 0, verified_email: email, ...ts,
      }, t);
      return { id, username, email, role: roleMap[roleName.toLowerCase()], hostel_id, roll_number };
    }

    const demoAdmin = await byEmail('demo.admin@hosteldemo.invalid');
    const demoWarden = await byEmail('demo.warden@hosteldemo.invalid');
    const demoStudent = await byEmail('demo.student@hosteldemo.invalid');
    const demoMess = await byEmail('demo.mess@hosteldemo.invalid');
    const demoParent = await byEmail('demo.parent@hosteldemo.invalid');
    const demoSecurity = await byEmail('demo.security@hosteldemo.invalid');
    const demoStaff = await byEmail('demo.staff@hosteldemo.invalid');
    const demoTutor = await byEmail('demo.tutor@hosteldemo.invalid');
    const tutor1 = await byEmail('hariraam341@gmail.com');
    const tutor2 = await byEmail('lincy-cse@nec.edu.in');
    const demoGuest = await byEmail('demo.guest@hosteldemo.invalid');
    const demoPrincipal = await byEmail('demo.principal@hosteldemo.invalid');
    const demoAssociate = await byEmail('demo.associate@hosteldemo.invalid');
    const demoSupplier = await byEmail('demo.supplier@hosteldemo.invalid');
    const pilotMess = await byEmail('procurement-pilot-mess@example.invalid');
    const pilotSupplier = await byEmail('procurement-pilot-supplier@example.invalid');
    const s1 = await q1("SELECT * FROM tbl_users WHERE roll_number = '24104085' LIMIT 1", {}, t);
    const s2 = await q1("SELECT * FROM tbl_users WHERE roll_number = '24104116' LIMIT 1", {}, t);
    if (!demoAdmin || !demoWarden || !demoMess || !demoStaff || !demoGuest || !demoSupplier || !s1 || !s2) {
      throw new Error('Core demo accounts or focus students missing. Run seed-all-tables-demo.mjs first.');
    }

    // Dedicated edge-case accounts (keep 24104085 & 24104116 clean & active!)
    const demoSuspended = await ensureUser({
      username: 'Demo Suspended Student', email: 'demo.suspended@hosteldemo.invalid',
      roleName: 'Student', hostel_id: 2, roll_number: 'DEMO-SUSP-001', resident_type: 'student',
      department_name: 'Computer Science and Engineering',
    });
    const demoUnallocated = await ensureUser({
      username: 'Demo Unallocated Student', email: 'demo.unallocated@hosteldemo.invalid',
      roleName: 'Student', hostel_id: 2, roll_number: 'DEMO-UNALLOC-001', resident_type: 'student',
      department_name: 'Electronics and Communication Engineering',
    });
    const demoStaffExpired = await ensureUser({
      username: 'Demo Staff (Expired Grant)', email: 'demo.staff.expired@hosteldemo.invalid',
      roleName: 'Staff', hostel_id: 2, department_name: 'Computer Science and Engineering',
    });
    const demoStaffRevoked = await ensureUser({
      username: 'Demo Staff (Revoked Grant)', email: 'demo.staff.revoked@hosteldemo.invalid',
      roleName: 'Staff', hostel_id: 2, department_name: 'Computer Science and Engineering',
    });

    const s1Enroll = await q1('SELECT session_id FROM tbl_enrollment WHERE student_id = :id LIMIT 1', { id: s1.id }, t);
    const h2Rooms = await q('SELECT id, room_number FROM tbl_hostelroom WHERE hostel_id = 2 ORDER BY id ASC LIMIT 40', {}, t);
    const h2Students = await q('SELECT id, username FROM tbl_users WHERE role = 3 AND hostel_id = 2 AND is_active = 1 AND id NOT IN (:sus, :un) ORDER BY id DESC LIMIT 20', { sus: demoSuspended.id, un: demoUnallocated.id }, t);
    const h167Students = await q('SELECT id, username FROM tbl_users WHERE role = 3 AND hostel_id = 167 AND is_active = 1 ORDER BY id ASC LIMIT 12', {}, t);
    const items = await q('SELECT id, name, unit_id FROM tbl_item WHERE unit_id IS NOT NULL ORDER BY id ASC LIMIT 20', {}, t);
    const expTypes = await q('SELECT id, name FROM tbl_expensetype ORDER BY id ASC', {}, t);
    const incTypes = await q('SELECT id, name FROM tbl_incometype ORDER BY id ASC', {}, t);
    const demoSupAcct = await q1('SELECT supplier_id FROM tbl_procurement_account WHERE user_id = :id', { id: demoSupplier.id }, t);
    const demoSupId = demoSupAcct?.supplier_id;
    const demoSupStore = (await q1('SELECT store_id FROM tbl_procurement_seller WHERE supplier_id = :sid', { sid: demoSupId }, t))?.store_id;

    // -------------------------------------------------------------------------
    // 1. PROCUREMENT: Enable BOTH Boys Hostels (Inv 10) AND Inv 82 + full edge cases
    // -------------------------------------------------------------------------
    console.log('1) Enabling procurement on Inv 10 (Boys Hostels 1 & 2) + Inv 82 & seeding edge cases...');
    for (const invId of [10, 82]) {
      await ensure('tbl_procurement_inventory_setting', ['inventory_id'], {
        inventory_id: invId, enabled: 1, updated_by: demoAdmin.id, ...ts,
      }, t);
      await q('UPDATE tbl_procurement_inventory_setting SET enabled = 1, updated_by = :u, updatedAt = :now WHERE inventory_id = :id', {
        u: demoAdmin.id, now: utcSql(), id: invId,
      }, t);
    }

    // Link all active seeded suppliers + pilot supplier to BOTH Inv 10 & Inv 82
    const activeSuppliers = await q(
      `SELECT sp.supplier_id, sp.legal_name, sp.owner_user_id, ps.store_id
         FROM tbl_procurement_supplier_profile sp
         JOIN tbl_procurement_seller ps ON ps.supplier_id = sp.supplier_id
        WHERE sp.onboarding_status = 'active'
        ORDER BY sp.supplier_id ASC`,
      {}, t
    );
    for (const sup of activeSuppliers) {
      for (const invId of [10, 82]) {
        await ensure('tbl_procurement_supplier_inventory', ['supplier_id', 'inventory_id'], {
          supplier_id: sup.supplier_id, inventory_id: invId,
        }, t);
      }
    }

    // Ensure periods on Inv 10 (active, upcoming, closed)
    const inv10PeriodSpecs = [
      ['Boys Hostel Open Period (Dec 2026)', '2026-12-01', utcShift({ days: -5 }), utcShift({ days: 10 }), 1],
      ['Boys Hostel Upcoming Period (Jan 2027)', '2027-01-01', utcShift({ days: 8 }), utcShift({ days: 22 }), 1],
      ['Boys Hostel Closed Period (Nov 2026)', '2026-11-01', utcShift({ days: -45 }), utcShift({ days: -20 }), 0],
    ];
    const inv10Periods = [];
    for (const [name, target_month, opens_at, closes_at, enabled] of inv10PeriodSpecs) {
      let row = await q1('SELECT id FROM tbl_procurement_period WHERE name = :name LIMIT 1', { name }, t);
      if (!row) {
        const id = await ins('tbl_procurement_period', {
          inventory_id: 10, name, target_month, opens_at, closes_at, enabled,
          instructions: `Boys Hostel procurement period: ${name}`, created_by: demoAdmin.id, ...ts,
        }, t);
        row = { id };
      }
      inv10Periods.push(row);
    }

    // Helper: seed full procurement lifecycle chain on Inventory 10 for demo.mess / demo.admin / demo.supplier
    const inv10ReqStatuses = ['draft', 'submitted', 'returned', 'approved', 'rejected', 'withdrawn'];
    const inv10Reqs = [];
    for (let i = 0; i < inv10ReqStatuses.length; i++) {
      const code = `PR-BH-2026-${String(i + 1).padStart(3, '0')}`;
      const st = inv10ReqStatuses[i];
      const it = items[i % items.length];
      let reqRow = await q1('SELECT id FROM tbl_procurement_request WHERE code = :code AND revision = 1 LIMIT 1', { code }, t);
      if (!reqRow) {
        const id = await ins('tbl_procurement_request', {
          code, revision: 1, inventory_id: 10, period_id: inv10Periods[0].id,
          requested_by: demoMess.id, status: st,
          remarks: `Boys Hostel request (${st})`,
          submitted_at: st === 'draft' ? null : utcShift({ days: -8 + i }),
          submission_key: `bh-pr-key-${i + 1}`, payload_hash: sha256(code), ...ts,
        }, t);
        reqRow = { id };
      }
      const rl = await ensure('tbl_procurement_request_line', ['request_id', 'item_id'], {
        request_id: reqRow.id, item_id: it.id, unit_id: it.unit_id, item_name: it.name, unit: 'Unit',
        specification: 'Food grade bulk pack', quantity: 60 + i * 10, estimated_unit_price: 95 + i * 5,
        remarks: `Boys Hostel line #${i + 1}`, ...ts,
      }, t);
      if (['returned', 'approved', 'rejected', 'withdrawn'].includes(st)) {
        await ensure('tbl_procurement_decision', ['request_id'], {
          request_id: reqRow.id, decision: st, decided_by: demoAdmin.id,
          remarks: `Edge-case decision: ${st}`, createdAt: utcSql(),
        }, t);
      }
      inv10Reqs.push({ id: reqRow.id, line_id: rl.id, item: it, qty: 60 + i * 10, rate: 95 + i * 5, code });
    }
    // Revision 2 resubmitted request edge case on Inv 10
    const rev2Code = 'PR-BH-2026-003';
    if (!(await q1('SELECT id FROM tbl_procurement_request WHERE code = :c AND revision = 2 LIMIT 1', { c: rev2Code }, t))) {
      const r2id = await ins('tbl_procurement_request', {
        code: rev2Code, revision: 2, inventory_id: 10, period_id: inv10Periods[0].id,
        requested_by: demoMess.id, status: 'approved',
        remarks: 'Resubmitted revision 2 after returned feedback',
        submitted_at: utcShift({ days: -3 }), submission_key: 'bh-pr-key-3-rev2', payload_hash: sha256(rev2Code + '-v2'), ...ts,
      }, t);
      await ins('tbl_procurement_request_line', {
        request_id: r2id, item_id: items[2].id, unit_id: items[2].unit_id, item_name: items[2].name, unit: 'Unit',
        specification: 'Updated spec v2', quantity: 90, estimated_unit_price: 102, remarks: 'Revised quantity', ...ts,
      }, t);
      await ins('tbl_procurement_decision', {
        request_id: r2id, decision: 'approved', decided_by: demoAdmin.id, remarks: 'Revision 2 approved', createdAt: utcSql(),
      }, t);
    }

    // Boys Hostel Rounds: open published, expired published, awarded (with edge POs/GRNs/Invoices/Payments), cancelled
    const bhRoundSpecs = [
      { code: 'RND-BH-OPEN-001', status: 'published', opens: -2, closes: 6, reason: null },
      { code: 'RND-BH-EXPIRED-002', status: 'published', opens: -12, closes: -2, reason: null },
      { code: 'RND-BH-AWARD-003', status: 'awarded', opens: -15, closes: -5, reason: null },
      { code: 'RND-BH-CANCEL-004', status: 'cancelled', opens: -10, closes: -1, reason: 'Consolidated into next cycle' },
    ];
    let bhAwardOrder = null;
    let bhAwardOrderLine = null;
    let bhAwardReceiptLine = null;
    let bhAwardRound = null;
    for (let i = 0; i < bhRoundSpecs.length; i++) {
      const sp = bhRoundSpecs[i];
      const pr = inv10Reqs[3]; // approved request
      let rnd = await q1('SELECT id FROM tbl_procurement_round WHERE code = :c LIMIT 1', { c: sp.code }, t);
      if (!rnd) {
        const id = await ins('tbl_procurement_round', {
          code: sp.code, target_month: '2026-12-01', status: sp.status,
          opens_at: utcShift({ days: sp.opens }), closes_at: utcShift({ days: sp.closes }),
          instructions: `Boys Hostel round: ${sp.code}`, created_by: demoAdmin.id,
          publication_version: 1, cancellation_reason: sp.reason, ...ts,
        }, t);
        rnd = { id };
      }
      await ensure('tbl_procurement_round_request', ['round_id', 'request_id'], { round_id: rnd.id, request_id: pr.id, ...ts }, t);
      let rl = await q1('SELECT id FROM tbl_procurement_round_line WHERE round_id = :rid LIMIT 1', { rid: rnd.id }, t);
      if (!rl) {
        const id = await ins('tbl_procurement_round_line', {
          round_id: rnd.id, item_id: pr.item.id, unit_id: pr.item.unit_id, item_name: pr.item.name, unit: 'Unit',
          specification: 'Grade A', quantity: pr.qty, ...ts,
        }, t);
        rl = { id };
      }
      const alloc = await ensure('tbl_procurement_round_allocation', ['round_line_id', 'request_line_id'], {
        round_line_id: rl.id, request_line_id: pr.line_id, inventory_id: 10, quantity: pr.qty, ...ts,
      }, t);
      await ensure('tbl_procurement_invitation', ['round_id', 'supplier_id'], {
        round_id: rnd.id, supplier_id: demoSupId, sent_at: utcShift({ days: sp.opens }), ...ts,
      }, t);

      if (sp.code === 'RND-BH-AWARD-003' && demoSupId) {
        bhAwardRound = rnd;
        // Revision 1 (rejected) + Revision 2 (awarded) quote edge case!
        const q1Row = await ensure('tbl_procurement_quote', ['round_id', 'supplier_id', 'revision'], {
          round_id: rnd.id, supplier_id: demoSupId, code: 'QT-BH-003-V1', revision: 1,
          status: 'submitted', submitted_at: utcShift({ days: -12 }), submitted_by: demoSupplier.id,
          delivery_days: 5, freight: 400, freight_basis: 'per_delivery', terms: 'Initial quote',
          submission_key: 'bh-qt-3-v1', payload_hash: sha256('bh-qt-3-v1'), ...ts,
        }, t);
        await ensure('tbl_procurement_quote_line', ['quote_id', 'round_line_id'], {
          quote_id: q1Row.id, round_line_id: rl.id, availability: 'partial',
          quantity: Math.floor(pr.qty / 2), unit_rate: pr.rate + 12, remarks: 'Partial stock initially', ...ts,
        }, t);
        if (!(await q1('SELECT quote_id FROM tbl_procurement_quote_rejection WHERE quote_id = :qid LIMIT 1', { qid: q1Row.id }, t))) {
          await ins('tbl_procurement_quote_rejection', {
            quote_id: q1Row.id, rejected_by: demoAdmin.id, reason: 'Please quote full quantity at lower rate', createdAt: utcSql(),
          }, t);
        }
        const q2Row = await ensure('tbl_procurement_quote', ['round_id', 'supplier_id', 'revision'], {
          round_id: rnd.id, supplier_id: demoSupId, code: 'QT-BH-003-V2', revision: 2,
          status: 'submitted', submitted_at: utcShift({ days: -9 }), submitted_by: demoSupplier.id,
          delivery_days: 3, freight: 250, freight_basis: 'per_order', terms: 'Revised best quote',
          submission_key: 'bh-qt-3-v2', payload_hash: sha256('bh-qt-3-v2'), ...ts,
        }, t);
        const q2Line = await ensure('tbl_procurement_quote_line', ['quote_id', 'round_line_id'], {
          quote_id: q2Row.id, round_line_id: rl.id, availability: 'available',
          quantity: pr.qty, unit_rate: pr.rate, remarks: 'Full quantity ready', ...ts,
        }, t);
        // Unavailable quote line from a second supplier if present
        const altSup = activeSuppliers.find((s) => s.supplier_id !== demoSupId);
        if (altSup) {
          await ensure('tbl_procurement_invitation', ['round_id', 'supplier_id'], {
            round_id: rnd.id, supplier_id: altSup.supplier_id, sent_at: utcShift({ days: sp.opens }), ...ts,
          }, t);
          const qAlt = await ensure('tbl_procurement_quote', ['round_id', 'supplier_id', 'revision'], {
            round_id: rnd.id, supplier_id: altSup.supplier_id, code: 'QT-BH-003-ALT', revision: 1,
            status: 'submitted', submitted_at: utcShift({ days: -11 }), submitted_by: altSup.owner_user_id,
            delivery_days: 4, freight: 300, freight_basis: 'per_order', terms: 'Out of stock this week',
            submission_key: 'bh-qt-3-alt', payload_hash: sha256('bh-qt-3-alt'), ...ts,
          }, t);
          await ensure('tbl_procurement_quote_line', ['quote_id', 'round_line_id'], {
            quote_id: qAlt.id, round_line_id: rl.id, availability: 'unavailable',
            quantity: 0, unit_rate: null, remarks: 'Temporarily out of stock', ...ts,
          }, t);
        }

        // Award -> PO (with partial cancellation edge case) -> Dispatch -> Receipt (partial + shortage + refused!)
        const total = Number((pr.qty * pr.rate).toFixed(2));
        const aw = await ensure('tbl_procurement_award', ['round_id'], {
          round_id: rnd.id, awarded_by: demoAdmin.id, publication_version: 1,
          rationale: 'Awarded revision 2 quote for Boys Hostel Inventory (10)',
          submission_key: 'bh-aw-3', payload_hash: sha256('bh-aw-3'), total, ...ts,
        }, t);
        const awl = await ensure('tbl_procurement_award_line', ['award_id', 'allocation_id', 'quote_line_id'], {
          award_id: aw.id, allocation_id: alloc.id, quote_line_id: q2Line.id,
          supplier_id: demoSupId, inventory_id: 10, quantity: pr.qty, unit_rate: pr.rate, ...ts,
        }, t);
        bhAwardOrder = await ensure('tbl_procurement_order', ['code'], {
          code: 'PO-BH-2026-001', award_id: aw.id, supplier_id: demoSupId, store_id: demoSupStore, inventory_id: 10,
          supplier_name: 'Demo Supplier Co', inventory_name: 'Boys Hostel Inventory',
          delivery_days: 3, expected_at: utcShift({ days: 2 }), terms: 'Net 15 days',
          freight: 250, freight_basis: 'per_order', goods_total: total, total: total + 250,
          issued_by: demoAdmin.id, ...ts,
        }, t);
        bhAwardOrderLine = await ensure('tbl_procurement_order_line', ['award_line_id'], {
          order_id: bhAwardOrder.id, award_line_id: awl.id, item_id: pr.item.id, unit_id: pr.item.unit_id,
          item_name: pr.item.name, unit: 'Unit', specification: 'Grade A',
          quantity: pr.qty, unit_rate: pr.rate, amount: total, cancelled_quantity: 5, ...ts, // partially cancelled!
        }, t);
        const dsp = await ensure('tbl_procurement_dispatch', ['submission_key'], {
          order_id: bhAwardOrder.id, actor_id: demoSupplier.id, reference: 'DSP-BH-001',
          vehicle: 'TN-69-BH-2026', expected_at: utcShift({ days: 1 }), dispatched_at: utcShift({ days: -2 }),
          submission_key: 'bh-dsp-1', payload_hash: sha256('bh-dsp-1'), ...ts,
        }, t);
        await ensure('tbl_procurement_dispatch_line', ['dispatch_id', 'order_line_id'], {
          dispatch_id: dsp.id, order_line_id: bhAwardOrderLine.id, quantity: pr.qty - 5, ...ts,
        }, t);
        const rcp = await ensure('tbl_procurement_receipt', ['code'], {
          code: 'GRN-BH-2026-001', order_id: bhAwardOrder.id, inventory_id: 10, received_by: demoMess.id,
          received_at: utcShift({ days: -1 }), remarks: 'Partial delivery with shortage & 2 refused damaged packs', rating: 4,
          submission_key: 'bh-rcp-1', payload_hash: sha256('bh-rcp-1'), ...ts,
        }, t);
        bhAwardReceiptLine = await ensure('tbl_procurement_receipt_line', ['receipt_id', 'order_line_id'], {
          receipt_id: rcp.id, order_line_id: bhAwardOrderLine.id,
          delivered_quantity: pr.qty - 10, accepted_quantity: pr.qty - 12,
          refused_quantity: 2, refusal_reason: 'Torn bag on arrival',
          shortage_quantity: 5, shortage_reason: 'Supplier backordered 5 units',
          unit_rate: pr.rate, batch_id: null, transaction_id: null, ...ts,
        }, t);
        const txId = await ins('tbl_inventorytransaction', {
          hostel_id: 2, item_id: pr.item.id, store_id: demoSupStore,
          transaction_date: today, quantity: 2, unit: 'Unit', unit_price: pr.rate,
          transaction_type: 'purchase', notes: 'BH GRN refused adjustment', recorded_by: demoMess.id, inventory_id: 10, ...ts,
        }, t);
        const adj = await ensure('tbl_procurement_receipt_adjustment', ['submission_key'], {
          receipt_line_id: bhAwardReceiptLine.id, kind: 'return', quantity: 2,
          reason: 'Returned damaged packs', actor_id: demoMess.id, transaction_id: txId,
          submission_key: 'bh-adj-1', payload_hash: sha256('bh-adj-1'), ...ts,
        }, t);
        await ensure('tbl_procurement_receipt_attachment', ['receipt_id', 'digest'], {
          receipt_id: rcp.id, uploaded_by: demoMess.id, filename: 'grn-bh-001.pdf',
          mime_type: 'application/pdf', size: PDF_BUF.length, digest: sha256('grn-bh-001'), content: PDF_BUF, ...ts,
        }, t);

        // Invoice (approved, partial payment + reversed payment + unallocated advance + credit note!)
        const invQty = pr.qty - 12;
        const taxable = Number((invQty * pr.rate).toFixed(2));
        const tax = Number((taxable * 0.05).toFixed(2));
        const invTotal = Number((taxable + tax + 250).toFixed(2));
        const invoice = await ensure('tbl_procurement_invoice', ['submission_key'], {
          order_id: bhAwardOrder.id, supplier_id: demoSupId, invoice_number: 'INV-BH-2026-001',
          invoice_date: today, currency: 'INR',
          supplier_snapshot: JSON.stringify({ name: 'Demo Supplier Co' }),
          buyer_snapshot: JSON.stringify({ name: 'Boys Hostel 1 & 2 Mess' }),
          subtotal: taxable, tax, freight: 250, freight_tax: 0, rounding: 0, total: invTotal,
          status: 'approved', decision_note: 'Matched against GRN-BH-2026-001',
          created_by: demoSupplier.id, decided_by: demoAdmin.id, decided_at: utcSql(),
          submission_key: 'bh-inv-1', payload_hash: sha256('bh-inv-1'), ...ts,
        }, t);
        const invLine = await ensure('tbl_procurement_invoice_line', ['invoice_id', 'receipt_line_id'], {
          invoice_id: invoice.id, receipt_line_id: bhAwardReceiptLine.id, item_name: pr.item.name, unit: 'Unit',
          quantity: invQty, order_rate: pr.rate, invoice_rate: pr.rate,
          taxable, tax_rate: 5, tax, total: Number((taxable + tax).toFixed(2)), ...ts,
        }, t);
        await ensure('tbl_procurement_finance_credit', ['submission_key'], {
          invoice_line_id: invLine.id, adjustment_id: adj.id, document_number: 'CN-BH-2026-001',
          document_date: today, quantity: 2, amount: Number((2 * pr.rate).toFixed(2)),
          reason: 'Credit for 2 refused packs', actor_id: demoAdmin.id,
          submission_key: 'bh-cn-1', payload_hash: sha256('bh-cn-1'), ...ts,
        }, t);
        // Partial payment
        const partialPay = await ensure('tbl_procurement_payment', ['submission_key'], {
          order_id: bhAwardOrder.id, supplier_id: demoSupId, code: 'PAY-BH-PART-001',
          payment_date: today, amount: Number((invTotal * 0.4).toFixed(2)), mode: 'bank_transfer',
          reference: 'UTR-BH-PART-0001', remarks: 'Partial 40% settlement',
          actor_id: demoAdmin.id, kind: 'payment', submission_key: 'bh-pay-part-1', payload_hash: sha256('bh-pay-part-1'), ...ts,
        }, t);
        await ensure('tbl_procurement_payment_allocation', ['submission_key'], {
          payment_id: partialPay.id, invoice_id: invoice.id, amount: Number((invTotal * 0.4).toFixed(2)),
          actor_id: demoAdmin.id, submission_key: 'bh-pa-part-1', payload_hash: sha256('bh-pa-part-1'), ...ts,
        }, t);
        // Reversed payment edge case!
        await ensure('tbl_procurement_payment', ['submission_key'], {
          order_id: bhAwardOrder.id, supplier_id: demoSupId, code: 'PAY-BH-REV-002',
          payment_date: today, amount: 1500, mode: 'upi',
          reference: 'UTR-BH-REV-0002', remarks: 'Duplicate transfer attempt',
          actor_id: demoAdmin.id, kind: 'payment',
          reversed_at: utcSql(), reversed_by: demoAdmin.id, reversal_reason: 'Reversed duplicate UPI payment',
          submission_key: 'bh-pay-rev-2', payload_hash: sha256('bh-pay-rev-2'), ...ts,
        }, t);
        // Unallocated advance payment edge case!
        await ensure('tbl_procurement_payment', ['submission_key'], {
          order_id: bhAwardOrder.id, supplier_id: demoSupId, code: 'PAY-BH-ADV-003',
          payment_date: today, amount: 2000, mode: 'cheque',
          reference: 'CHQ-BH-ADV-0003', remarks: 'Advance deposit (unallocated)',
          actor_id: demoAdmin.id, kind: 'payment',
          submission_key: 'bh-pay-adv-3', payload_hash: sha256('bh-pay-adv-3'), ...ts,
        }, t);
      }
    }

    // Cancelled PO edge case on Inv 10
    const anyExistingOrder = await q1('SELECT id FROM tbl_procurement_order WHERE code = :c', { c: 'PO-BH-CANCEL-002' }, t);
    if (!anyExistingOrder && bhAwardRound) {
      const cancelRound = await q1("SELECT id FROM tbl_procurement_round WHERE code = 'RND-BH-CANCEL-004' LIMIT 1", {}, t);
      if (cancelRound) {
        const awC = await ensure('tbl_procurement_award', ['round_id'], {
          round_id: cancelRound.id, awarded_by: demoAdmin.id, publication_version: 1,
          rationale: 'Cancelled order test case', submission_key: 'bh-aw-cancel-2', payload_hash: sha256('bh-aw-cancel-2'), total: 1000, ...ts,
        }, t);
        await ensure('tbl_procurement_order', ['code'], {
          code: 'PO-BH-CANCEL-002', award_id: awC.id, supplier_id: demoSupId, store_id: demoSupStore, inventory_id: 10,
          supplier_name: 'Demo Supplier Co', inventory_name: 'Boys Hostel Inventory',
          delivery_days: 3, expected_at: utcShift({ days: 5 }), terms: 'Cancelled order edge case',
          freight: 0, freight_basis: 'per_order', goods_total: 1000, total: 1000,
          issued_by: demoAdmin.id, cancellation_reason: 'Price revision cancelled PO',
          cancelled_by: demoAdmin.id, cancelled_at: utcSql(), ...ts,
        }, t);
      }
    }

    // Supplier lifecycle events for demo.supplier (23)
    if (demoSupId) {
      const supEventActions = ['created', 'account_created', 'profile_updated', 'submitted', 'seller_linked', 'inventory_assigned', 'activated', 'quote_submitted', 'order_received', 'dispatch_recorded'];
      const curEvCnt = Number((await q1('SELECT COUNT(*) AS cnt FROM tbl_procurement_supplier_event WHERE supplier_id = :sid', { sid: demoSupId }, t)).cnt);
      for (let i = curEvCnt; i < supEventActions.length; i++) {
        await ins('tbl_procurement_supplier_event', {
          supplier_id: demoSupId, actor_id: i < 2 || [4, 5, 6].includes(i) ? demoAdmin.id : demoSupplier.id,
          action: supEventActions[i], detail: JSON.stringify({ note: `Supplier step: ${supEventActions[i]}` }),
          createdAt: utcShift({ days: -10 + i }),
        }, t);
      }
    }

    // Procurement notifications across ALL channels (inApp/email/sms) & ALL statuses (pending/sending/sent/failed/skipped)
    const pNotifStatuses = ['pending', 'sending', 'sent', 'failed', 'skipped'];
    const pNotifChannels = ['inApp', 'email', 'sms'];
    const pNotifSpecs = [
      ['REQUEST_SUBMITTED', 'request', inv10Reqs[1].id, null, 'staff', 'normal', 'Boys Hostel Request Submitted', 'PR-BH-2026-002 awaits review.'],
      ['ROUND_PUBLISHED', 'round', bhAwardRound?.id || 1, demoSupId, 'both', 'high', 'Boys Hostel Bidding Round Open', 'RND-BH-OPEN-001 is accepting quotes.'],
      ['QUOTE_SUBMITTED', 'round', bhAwardRound?.id || 1, demoSupId, 'staff', 'normal', 'Quote Revision 2 Received', 'Demo Supplier Co submitted QT-BH-003-V2.'],
      ['ORDER_ISSUED', 'order', bhAwardOrder?.id || 1, demoSupId, 'both', 'high', 'Purchase Order PO-BH-2026-001 Issued', 'Ready for dispatch to Boys Hostel.'],
      ['RECEIPT_SHORTAGE', 'order', bhAwardOrder?.id || 1, demoSupId, 'both', 'high', 'Partial Receipt & Shortage Logged', 'GRN-BH-2026-001 recorded 5 shortage & 2 refused.'],
      ['INVOICE_APPROVED', 'order', bhAwardOrder?.id || 1, demoSupId, 'both', 'normal', 'Invoice Approved (Partial Payment)', 'INV-BH-2026-001 approved with 40% settled.'],
    ];
    for (let i = 0; i < pNotifSpecs.length; i++) {
      const [evType, recType, recId, supId, aud, prio, title, message] = pNotifSpecs[i];
      const evKey = sha256(`bh-proc-notif-${evType}-${recId}`);
      let ev = await q1('SELECT id FROM tbl_procurement_notification_event WHERE event_key = :k LIMIT 1', { k: evKey }, t);
      if (!ev) {
        const eid = await ins('tbl_procurement_notification_event', {
          event_key: evKey, event_type: evType, record_type: recType, record_id: recId,
          supplier_id: supId, actor_id: demoAdmin.id, audience: aud, title, message,
          priority: prio, expanded_at: utcSql(), test_user_id: null, ...ts,
        }, t);
        ev = { id: eid };
      }
      const recipients = [demoAdmin.id, demoMess.id, pilotMess?.id, ...(aud === 'both' ? [demoSupplier.id, pilotSupplier?.id] : [])].filter(Boolean);
      for (let r = 0; r < recipients.length; r++) {
        const ch = pNotifChannels[(i + r) % 3];
        const st = ch === 'inApp' ? 'sent' : pNotifStatuses[(i + r) % 5];
        await ensure('tbl_procurement_notification_delivery', ['event_id', 'user_id', 'channel'], {
          event_id: ev.id, user_id: recipients[r], channel: ch, status: st,
          attempts: st === 'failed' ? 3 : 1,
          next_attempt_at: st === 'pending' ? utcShift({ mins: 10 }) : null,
          claimed_at: st === 'sending' ? utcSql() : null,
          last_error: st === 'failed' ? 'SMTP timeout (simulated edge case)' : null,
          sent_at: st === 'sent' ? utcSql() : null, ...ts,
        }, t);
        // Always ensure inApp delivery exists too
        if (ch !== 'inApp') {
          await ensure('tbl_procurement_notification_delivery', ['event_id', 'user_id', 'channel'], {
            event_id: ev.id, user_id: recipients[r], channel: 'inApp', status: 'sent', attempts: 1,
            next_attempt_at: null, claimed_at: null, last_error: null, sent_at: utcSql(), ...ts,
          }, t);
        }
      }
    }

    // -------------------------------------------------------------------------
    // 2. ADDITIONAL / SPECIAL FOOD ITEMS & ORDERS (all states + edge cases)
    // -------------------------------------------------------------------------
    console.log('2) Syncing Special Food Items, Orders, Multi-Item & StudentFee links...');
    const catFix = (c) => (/non/i.test(c || '') ? 'Non-Veg' : 'Veg');
    const mealFix = (m) => (/break/i.test(m || '') ? 'Breakfast' : /lunch/i.test(m || '') ? 'Lunch' : 'Dinner');
    const existingFoods = await q('SELECT * FROM tbl_specialfooditem', {}, t);
    for (const f of existingFoods) {
      await q(
        `UPDATE tbl_specialfooditem
            SET category = :cat, meal_type = :meal, is_available = 1, expiry_time = NULL,
                order_deadline_time = '19:00', max_quantity_per_student = GREATEST(COALESCE(max_quantity_per_student, 1), 3), updatedAt = :now
          WHERE id = :id`,
        { id: f.id, cat: catFix(f.category), meal: mealFix(f.meal_type), now: utcSql() }, t
      );
    }

    // Live today items + edge-case items (unordered unavailable, max_qty=1, ₹0 free, early deadline)
    const todayFoods = [];
    for (const [name, price, category, meal_type, avail, maxQty, deadline] of [
      ['Special Chicken Biryani (Today)', 120, 'Non-Veg', 'Lunch', 1, 4, '19:00'],
      ['Special Paneer Butter Masala (Today)', 95, 'Veg', 'Dinner', 1, 4, '19:00'],
      ['Special Masala Dosa Combo (Today)', 55, 'Veg', 'Breakfast', 1, 1, '19:00'], // max_qty = 1 boundary!
      ['Festival Free Sweet (Promo)', 0, 'Veg', 'Lunch', 1, 1, '19:00'], // ₹0.00 free item!
      ['Early Breakfast Pongal (Closed Deadline)', 40, 'Veg', 'Breakfast', 1, 2, '06:00'], // past deadline!
      ['Chef Special Mutton Fry (Toggle Test)', 150, 'Non-Veg', 'Dinner', 0, 2, '19:00'], // 1 UNORDERED unavailable item!
    ]) {
      let row = await q1('SELECT * FROM tbl_specialfooditem WHERE name = :name LIMIT 1', { name }, t);
      if (!row) {
        const id = await ins('tbl_specialfooditem', {
          name, description: `Seeded additional food: ${name}`, price, preparation_time_minutes: 20,
          is_available: avail, category, image_url: null, expiry_time: null,
          weekly_day: todayDow, order_deadline_time: deadline, meal_type, max_quantity_per_student: maxQty, ...ts,
        }, t);
        row = { id, name, price, category, meal_type, is_available: avail };
      } else {
        await q(
          `UPDATE tbl_specialfooditem SET is_available = :avail, expiry_time = NULL, weekly_day = :dow,
             category = :category, meal_type = :meal_type, max_quantity_per_student = :maxQty,
             order_deadline_time = :deadline, updatedAt = :now WHERE id = :id`,
          { id: row.id, avail, dow: todayDow, category, meal_type, maxQty, deadline, now: utcSql() }, t
        );
      }
      if (avail === 1) todayFoods.push(row);
    }

    // Normalize existing food orders & guarantee 100% StudentFee links
    const allOrders = await q('SELECT * FROM tbl_foodorder', {}, t);
    for (const o of allOrders) {
      if (!['student', 'mess'].includes(o.order_source)) {
        await q("UPDATE tbl_foodorder SET order_source = 'student', updatedAt = :now WHERE id = :id", { id: o.id, now: utcSql() }, t);
      }
      const oItems = await q(
        `SELECT foi.id, sfi.name, sfi.category, sfi.meal_type FROM tbl_foodorderitem foi JOIN tbl_specialfooditem sfi ON sfi.id = foi.food_item_id WHERE foi.food_order_id = :oid`,
        { oid: o.id }, t
      );
      for (const oi of oItems) {
        await q('UPDATE tbl_foodorderitem SET food_name_snapshot=:n, category_snapshot=:c, meal_type_snapshot=:m, updatedAt=:now WHERE id=:id', {
          id: oi.id, n: oi.name, c: catFix(oi.category), m: mealFix(oi.meal_type), now: utcSql(),
        }, t);
      }
      const exFee = await q1('SELECT id FROM tbl_studentfee WHERE food_order_id = :oid LIMIT 1', { oid: o.id }, t);
      if (!exFee) {
        await ins('tbl_studentfee', {
          student_id: o.student_id, hostel_id: o.hostel_id, fee_type: 'special_food_charge',
          amount: o.status === 'cancelled' || o.payment_status !== 'pending' ? 0 : Number(o.total_amount),
          month: curMonth, year: curYear, status: o.payment_status === 'paid' ? 'paid' : 'pending',
          issued_by: o.student_id, food_order_id: o.id,
          description: `Additional food for ${today} (Order #${o.id})${o.notes ? `: ${o.notes}` : ''}`, ...ts,
        }, t);
      }
    }

    // Create live today orders + multi-item order in Hostel 2 & Hostel 167
    const liveOrders = [
      { student: s1.id, hostel: 2, items: [[todayFoods[0], 2], [todayFoods[1], 1]], status: 'pending', pay: 'pending', note: 'Live multi-item order - 24104085' },
      { student: s2.id, hostel: 2, items: [[todayFoods[1], 1]], status: 'confirmed', pay: 'pending', note: 'Live order - 24104116' },
      { student: demoStudent.id, hostel: 2, items: [[todayFoods[2], 1], [todayFoods[3], 1]], status: 'preparing', pay: 'pending', note: 'Live promo + boundary order - demo.student' },
      { student: demoStaff.id, hostel: 2, items: [[todayFoods[0], 1]], status: 'ready', pay: 'paid', note: 'Live staff resident order - demo.staff' },
      ...h167Students.slice(0, 4).map((st, idx) => ({
        student: st.id, hostel: 167, items: [[todayFoods[idx % 3], (idx % 2) + 1]],
        status: ['pending', 'confirmed', 'preparing', 'ready'][idx], pay: idx === 3 ? 'paid' : 'pending',
        note: `Live pilot hostel order - ${st.username}`,
      })),
    ];
    for (const lo of liveOrders) {
      if (await q1('SELECT id FROM tbl_foodorder WHERE student_id = :s AND hostel_id = :h AND notes = :n LIMIT 1', { s: lo.student, h: lo.hostel, n: lo.note }, t)) continue;
      const total = Number(lo.items.reduce((sum, [f, qty]) => sum + Number(f.price) * qty, 0).toFixed(2));
      const oid = await ins('tbl_foodorder', {
        student_id: lo.student, hostel_id: lo.hostel, order_date: utcSql(), requested_time: utcShift({ hours: 3 }),
        total_amount: total, status: lo.status, payment_status: lo.pay, notes: lo.note, order_source: 'student', ...ts,
      }, t);
      for (const [f, qty] of lo.items) {
        await ins('tbl_foodorderitem', {
          food_order_id: oid, food_item_id: f.id, quantity: qty, unit_price: f.price,
          subtotal: Number((Number(f.price) * qty).toFixed(2)), special_instructions: 'Serve hot',
          food_name_snapshot: f.name, category_snapshot: catFix(f.category), meal_type_snapshot: mealFix(f.meal_type), ...ts,
        }, t);
      }
      await ins('tbl_studentfee', {
        student_id: lo.student, hostel_id: lo.hostel, fee_type: 'special_food_charge',
        amount: lo.pay === 'paid' ? 0 : total, month: curMonth, year: curYear,
        status: lo.pay === 'paid' ? 'paid' : 'pending', issued_by: lo.student, food_order_id: oid,
        description: `Additional food for ${today} (Order #${oid}): ${lo.note}`, ...ts,
      }, t);
    }

    // -------------------------------------------------------------------------
    // 3. MESS OPERATIONS, BATCHES (active/depleted/expired), STOCK ALERTS, BILLS (overdue!)
    // -------------------------------------------------------------------------
    console.log('3) Seeding Hostel 2 & 167 mess expenses, batches, stock alerts, bills & charges...');
    // Live Dec 2026 expenses & income on Hostel 2 / Inv 10
    const h2DecExp = Number((await q1("SELECT COUNT(*) AS cnt FROM tbl_messdailyexpense WHERE hostel_id = 2 AND expense_date >= '2026-12-01'", {}, t)).cnt);
    if (h2DecExp < 12) {
      for (let d = -11; d <= 0; d++) {
        await ins('tbl_messdailyexpense', {
          hostel_id: 2, expense_type_id: expTypes[Math.abs(d) % expTypes.length].id,
          amount: 12000 + Math.abs(d) * 450, expense_date: indiaDate(d),
          description: `Live Dec 2026 Boys Hostel 2 expense`, recorded_by: demoMess.id, inventory_id: 10, ...ts,
        }, t);
      }
    }
    if (Number((await q1("SELECT COUNT(*) AS cnt FROM tbl_additionalincome WHERE hostel_id = 2 AND received_date >= '2026-12-01'", {}, t)).cnt) < 4) {
      for (let i = 0; i < 4; i++) {
        await ins('tbl_additionalincome', {
          hostel_id: 2, income_type_id: incTypes[i % incTypes.length].id, amount: 1500 + i * 350,
          description: `Live Dec 2026 Hostel 2 income #${i + 1}`, received_date: utcShift({ days: -i * 2 }),
          received_by: demoMess.id, inventory_id: 10, ...ts,
        }, t);
      }
    }

    // Inventory batches: active, depleted (=0), expired (<today) on BOTH Hostel 2 (10) & Hostel 167 (82)
    for (const [hid, invId] of [[2, 10], [167, 82]]) {
      for (const [status, rem, expOffset] of [['active', 35, 90], ['depleted', 0, 30], ['expired', 8, -15]]) {
        await ensure('tbl_inventorybatch', ['hostel_id', 'inventory_id', 'status'], {
          item_id: items[0].id, hostel_id: hid, inventory_id: invId,
          quantity_purchased: 40, quantity_remaining: rem, unit_price: 110,
          purchase_date: indiaDate(-45), expiry_date: indiaDate(expOffset), status, ...ts,
        }, t);
      }
      // Stock alert boundaries: out-of-stock (0), low (<min), exact (=min), healthy (>min)
      const stockLevels = [[0, 20], [5, 25], [20, 20], [85, 20]];
      for (let i = 0; i < stockLevels.length; i++) {
        const it = items[i + 2];
        const ex = await q1('SELECT id FROM tbl_itemstock WHERE item_id = :it AND inventory_id = :inv AND hostel_id = :h LIMIT 1', { it: it.id, inv: invId, h: hid }, t);
        if (!ex) {
          await ins('tbl_itemstock', {
            item_id: it.id, hostel_id: hid, inventory_id: invId,
            current_stock: stockLevels[i][0], minimum_stock: stockLevels[i][1],
            last_updated: utcSql(), last_purchase_date: indiaDate(-5), ...ts,
          }, t);
        }
      }
    }

    // Hostel 167 full consumption/income/menu parity
    if (Number((await q1('SELECT COUNT(*) AS cnt FROM tbl_dailyconsumption WHERE hostel_id = 167', {}, t)).cnt) < 10) {
      const meals = ['breakfast', 'lunch', 'dinner', 'snacks'];
      for (let i = 0; i < 10; i++) {
        const it = items[i % items.length];
        await ins('tbl_dailyconsumption', {
          hostel_id: 167, item_id: it.id, consumption_date: indiaDate(-i), quantity_consumed: 3 + i * 0.5,
          unit: it.unit_id, meal_type: meals[i % 4], recorded_by: pilotMess ? pilotMess.id : demoMess.id,
          total_cost: (3 + i * 0.5) * 105, inventory_id: 82, ...ts,
        }, t);
      }
    }
    if (Number((await q1('SELECT COUNT(*) AS cnt FROM tbl_additionalincome WHERE hostel_id = 167', {}, t)).cnt) < 6) {
      for (let i = 0; i < 5; i++) {
        await ins('tbl_additionalincome', {
          hostel_id: 167, income_type_id: incTypes[i % incTypes.length].id, amount: 450 + i * 120,
          description: `Demo Hostel 167 income #${i + 1}`, received_date: utcShift({ days: -i }),
          received_by: pilotMess ? pilotMess.id : demoMess.id, inventory_id: 82, ...ts,
        }, t);
      }
    }
    let h167Menu = await q1('SELECT id FROM tbl_menu WHERE hostel_id = 167 LIMIT 1', {}, t);
    if (!h167Menu) {
      h167Menu = { id: await ins('tbl_menu', {
        hostel_id: 167, name: 'Sample Hostel Daily Menu', meal_type: 'lunch', date: utcSql(),
        description: 'Balanced menu for Sample Hostel (Demo)', estimated_servings: 25, preparation_time: 60, inventory_id: 82, ...ts,
      }, t) };
    }
    if (Number((await q1('SELECT COUNT(*) AS cnt FROM tbl_menuschedule WHERE hostel_id = 167', {}, t)).cnt) < 8) {
      for (let i = 0; i < 8; i++) {
        await ins('tbl_menuschedule', {
          hostel_id: 167, menu_id: h167Menu.id, scheduled_date: indiaDate(-2 + i),
          meal_time: ['breakfast', 'lunch', 'snacks', 'dinner'][i % 4],
          status: i < 2 ? 'served' : i === 7 ? 'cancelled' : 'scheduled',
          estimated_servings: 25, total_cost: 2200, cost_per_serving: 88, inventory_id: 82, ...ts,
        }, t);
      }
    }

    // Mess bill overdue edge case (plus paid & pending)
    await ensure('tbl_messbill', ['student_id', 'month', 'year'], {
      student_id: demoStudent.id, hostel_id: 2, month: 10, year: 2026,
      amount: 3250, status: 'overdue', due_date: utcShift({ days: -25 }),
      billing_breakdown: JSON.stringify({ messDays: 30, edgeCase: 'overdue' }), ...ts,
    }, t);
    await ensure('tbl_messbill', ['student_id', 'month', 'year'], {
      student_id: demoStudent.id, hostel_id: 2, month: 9, year: 2026,
      amount: 3100, status: 'paid', due_date: utcShift({ days: -55 }),
      billing_breakdown: JSON.stringify({ messDays: 29, edgeCase: 'paid' }), ...ts,
    }, t);
    await ensure('tbl_messbill', ['student_id', 'month', 'year'], {
      student_id: demoStaff.id, hostel_id: 2, month: curMonth === 1 ? 12 : curMonth - 1, year: curMonth === 1 ? curYear - 1 : curYear,
      amount: 3150, status: 'pending', due_date: utcShift({ days: 10 }),
      billing_breakdown: JSON.stringify({ messDays: 30, staffResident: true }), ...ts,
    }, t);

    // Daily mess charge covering ALL 4 attendance statuses
    const chargeStates = [['present', 112.5, 1], ['absent', 0, 0], ['on_duty', 0, 0], ['not_marked', 112.5, 1]];
    for (let i = 0; i < chargeStates.length; i++) {
      const [ast, amt, chg] = chargeStates[i];
      await ensure('tbl_dailymesscharge', ['student_id', 'hostel_id', 'date'], {
        student_id: [s1.id, s2.id, demoStudent.id, demoStaff.id][i], hostel_id: 2, date: today,
        amount: amt, attendance_status: ast, is_charged: chg, ...ts,
      }, t);
      if (h167Students[i]) {
        await ensure('tbl_dailymesscharge', ['student_id', 'hostel_id', 'date'], {
          student_id: h167Students[i].id, hostel_id: 167, date: today,
          amount: amt, attendance_status: ast, is_charged: chg, ...ts,
        }, t);
      }
    }

    // -------------------------------------------------------------------------
    // 4. WARDEN, ATTENDANCE, GPS, STAFF, GUEST & EDGE-CASE STUDENT ACCOUNTS
    // -------------------------------------------------------------------------
    console.log('4) Seeding staff/guest profiles, edge-case students, Hostel 2 attendance & live GPS...');
    // Enrollments for demo.staff, demo.suspended, demo.unallocated
    for (const [stu, roll, status] of [
      [demoStaff, 'DEMO-STAFF-001', 'active'],
      [demoSuspended, 'DEMO-SUSP-001', 'suspended'],
      [demoUnallocated, 'DEMO-UNALLOC-001', 'active'],
    ]) {
      await ensure('tbl_enrollment', ['student_id'], {
        student_id: stu.id, roll_number: roll, hostel_id: 2, session_id: s1Enroll?.session_id || 27,
        enrollment_date: utcShift({ days: -90 }), requires_bed: 1, college: 'nec', remaining_dues: 0,
        status, erp_batch_year: 2024, department: stu.department_name || 'Computer Science and Engineering', ...ts,
      }, t);
    }
    // Active suspension ONLY on demoSuspended (never on 24104085 / 24104116!)
    await ensure('tbl_suspension', ['student_id', 'status'], {
      student_id: demoSuspended.id, reason: 'Active suspension edge-case account',
      start_date: utcShift({ days: -5 }), end_date: utcShift({ days: 25 }), status: 'active',
      issued_by: demoWarden.id, remarks: 'Used to test block_if_suspended rules', ...ts,
    }, t);

    // Room allotments for demo.staff & all 10 enrolled staff users (leave demoUnallocated WITHOUT allotment!)
    const staffRoleUsers = await q('SELECT id FROM tbl_users WHERE role = 55 ORDER BY id ASC LIMIT 12', {}, t);
    for (let i = 0; i < staffRoleUsers.length; i++) {
      await ensure('tbl_roomallotment', ['student_id'], {
        student_id: staffRoleUsers[i].id, room_id: h2Rooms[(10 + i) % h2Rooms.length].id,
        allotment_date: utcShift({ days: -120 }), vacation_date: null, is_active: 1,
        allocation_source: 'manual', allotted_by: demoWarden.id, ...ts,
      }, t);
    }

    // Staff attendance grants: active (demo.staff), expired, revoked
    await ensure('tbl_staff_attendance_grant', ['user_id', 'hostel_id'], {
      user_id: demoStaff.id, hostel_id: 2, granted_by: demoWarden.id,
      expires_at: utcShift({ days: 60 }), revoked_at: null, ...ts,
    }, t);
    await q('UPDATE tbl_staff_attendance_grant SET expires_at = :e, revoked_at = NULL, hostel_id = 2 WHERE user_id = :u', {
      e: utcShift({ days: 60 }), u: demoStaff.id,
    }, t);
    await ensure('tbl_staff_attendance_grant', ['user_id', 'hostel_id'], {
      user_id: demoStaffExpired.id, hostel_id: 2, granted_by: demoWarden.id,
      expires_at: utcShift({ days: -7 }), revoked_at: null, ...ts,
    }, t);
    await ensure('tbl_staff_attendance_grant', ['user_id', 'hostel_id'], {
      user_id: demoStaffRevoked.id, hostel_id: 2, granted_by: demoWarden.id,
      expires_at: utcShift({ days: 30 }), revoked_at: utcShift({ days: -1 }), ...ts,
    }, t);

    // Guest: fix demo.guest active stay window + expired-stay sibling edge case!
    const gma = await q1('SELECT guest_id FROM tbl_guest_mobile_account WHERE user_id = :u LIMIT 1', { u: demoGuest.id }, t);
    if (gma?.guest_id) {
      await q(
        `UPDATE tbl_guest SET status='checked_in', hostel_id=2, visiting_student_id=:s1,
           check_in_date=:cin, check_out_date=:cout, room_assigned='G-101', charges=1500, updatedAt=:now
          WHERE id=:gid`,
        { gid: gma.guest_id, s1: s1.id, cin: utcShift({ days: -2 }), cout: utcShift({ days: 14 }), now: utcSql() }, t
      );
    }
    // Fix remaining checked_in NULL checkout dates: keep 1 intentionally expired to test lockout!
    const nullGuests = await q("SELECT id FROM tbl_guest WHERE status = 'checked_in' AND check_out_date IS NULL ORDER BY id ASC", {}, t);
    for (let i = 0; i < nullGuests.length; i++) {
      await q('UPDATE tbl_guest SET check_in_date=:cin, check_out_date=:cout WHERE id=:id', {
        id: nullGuests[i].id, cin: utcShift({ days: -5 }), cout: utcShift({ days: i === 0 ? -1 : 10 }),
      }, t);
    }
    // Ensure demo.staff & demo.guest complaints + closed & reopened complaint edge cases
    for (const [stu, subj, status, eventStat, note] of [
      [demoStaff, 'Corridor tube light flickering (Staff wing)', 'in_progress', 'in_progress', 'Electrician scheduled today'],
      [demoGuest, 'Guest room G-101 hot water geyser switch', 'submitted', 'submitted', 'Logged via guest mobile app'],
      [s1, 'Old room key lock replaced (Closed)', 'closed', 'closed', 'Verified and closed by student'],
      [s2, 'Wi-Fi speed drop reopened', 'in_progress', 'reopened', 'Issue returned after initial fix'],
      [demoStudent, 'Lost parcel at main gate desk', 'submitted', 'submitted', 'General inquiry logged under other category'],
    ]) {
      const c = await ensure('tbl_complaint', ['student_id', 'subject'], {
        student_id: stu.id, subject: subj, description: `Seeded complaint: ${subj}`,
        category: subj.includes('parcel') ? 'other' : 'maintenance', priority: 'medium', status, assigned_to: demoWarden.id,
        photos: subj.includes('reopened') ? JSON.stringify(['/uploads/sample-complaint-1.jpg']) : null,
        resolved_date: status === 'closed' ? utcShift({ days: -2 }) : null,
        resolution: status === 'closed' ? 'Replaced lock cylinder' : null, ...ts,
      }, t);
      await ensure('tbl_complaint_events', ['complaint_id', 'status'], {
        complaint_id: c.id, actor_id: demoWarden.id, status: eventStat, note, created_at: utcSql(),
      }, t);
    }

    // Hostel 2: 14-day attendance covering P/A/OD + all 4 OD reasons!
    const odReasons = ['NCC', 'NSS', 'Internship', 'Other'];
    const h2People = [...new Set([s1.id, s2.id, demoStudent.id, demoStaff.id, ...h2Students.slice(0, 14).map((u) => u.id)])];
    if (Number((await q1('SELECT COUNT(*) AS cnt FROM tbl_attendance WHERE hostel_id = 2', {}, t)).cnt) < 50) {
      for (let d = -13; d <= 0; d++) {
        const ds = indiaDate(d);
        for (let i = 0; i < h2People.length; i++) {
          const st = (i + Math.abs(d)) % 11 === 0 ? 'A' : (i + Math.abs(d)) % 9 === 0 ? 'OD' : 'P';
          await ensure('tbl_attendance', ['student_id', 'hostel_id', 'date'], {
            student_id: h2People[i], hostel_id: 2, date: ds, status: st,
            reason: st === 'OD' ? odReasons[(i + Math.abs(d)) % 4] : null,
            remarks: st === 'OD' ? 'Approved OD activity' : null,
            marked_by: demoWarden.id, is_monthly: 0, ...ts,
          }, t);
        }
      }
    }

    // Close stale expired GPS session #19
    await q("UPDATE tbl_gps_attendance_session SET is_active = 0, closed_at = COALESCE(closed_at, end_time) WHERE is_active = 1 AND end_time < :now", { now: utcSql() }, t);
    // Live active GPS session today + upcoming tomorrow session on Hostels 2 & 167
    for (const hid of [2, 167]) {
      const liveSess = await q1("SELECT id FROM tbl_gps_attendance_session WHERE hostel_id=:h AND attendance_date=:d AND session='EVENING' LIMIT 1", { h: hid, d: today }, t);
      if (!liveSess) {
        await ins('tbl_gps_attendance_session', {
          hostel_id: hid, attendance_date: today, session: 'EVENING',
          start_time: utcShift({ hours: -2 }), end_time: utcShift({ hours: 6 }),
          is_active: 1, geofence_lat: 9.1486, geofence_lng: 77.8321, geofence_radius_m: 150,
          created_by: demoWarden.id, closed_at: null, ...ts,
        }, t);
      } else {
        await q('UPDATE tbl_gps_attendance_session SET is_active=1, start_time=:s, end_time=:e, closed_at=NULL WHERE id=:id', {
          id: liveSess.id, s: utcShift({ hours: -2 }), e: utcShift({ hours: 6 }),
        }, t);
      }
      await ensure('tbl_gps_attendance_session', ['hostel_id', 'attendance_date', 'session'], {
        hostel_id: hid, attendance_date: indiaDate(1), session: 'MORNING',
        start_time: utcShift({ days: 1, hours: -2 }), end_time: utcShift({ days: 1, hours: 1 }),
        is_active: 1, geofence_lat: 9.1486, geofence_lng: 77.8321, geofence_radius_m: 150,
        created_by: demoWarden.id, closed_at: null, ...ts,
      }, t);
    }
    const h2LiveSess = await q1("SELECT id FROM tbl_gps_attendance_session WHERE hostel_id=2 AND attendance_date=:d AND session='EVENING' LIMIT 1", { d: today }, t);
    if (h2LiveSess) {
      // Verified inside-geofence claim + unverified outside-geofence claim!
      await ensure('tbl_gps_attendance_claim', ['session_id', 'user_id'], {
        session_id: h2LiveSess.id, user_id: demoStudent.id, latitude: 9.1487, longitude: 77.8322,
        distance: 18.4, submitted_at: utcSql(), verified_by: demoWarden.id,
      }, t);
      await ensure('tbl_gps_attendance_claim', ['session_id', 'user_id'], {
        session_id: h2LiveSess.id, user_id: demoStaff.id, latitude: 9.1520, longitude: 77.8350,
        distance: 495.2, submitted_at: utcSql(), verified_by: null, // outside 150m radius!
      }, t);
    }
    // 5-day GPS attendance history for s1, s2, demo.student, demo.staff, demo.guest
    for (const uid of [s1.id, s2.id, demoStudent.id, demoStaff.id, demoGuest.id]) {
      for (let d = -4; d <= 0; d++) {
        await ensure('tbl_gps_attendance', ['user_id', 'attendance_date', 'session'], {
          user_id: uid, hostel_id: 2, attendance_date: indiaDate(d), session: d === 0 ? 'EVENING' : 'MORNING',
          latitude: 9.1486, longitude: 77.8321, distance: d === -2 && uid === demoGuest.id ? 210 : 20,
          status: d === -2 && uid === demoGuest.id ? 'A' : 'P', device_id: `demo-dev-${uid}`,
          marked_at: utcShift({ days: d, hours: -1 }), ...ts,
        }, t);
      }
    }
    // Notices top-up
    for (const hid of [2, 167]) {
      const cnt = Number((await q1('SELECT COUNT(*) AS cnt FROM tbl_hostelnotice WHERE hostel_id = :h', { h: hid }, t)).cnt);
      for (let i = cnt; i < 8; i++) {
        await ins('tbl_hostelnotice', {
          hostel_id: hid, title: `Hostel ${hid} Notice #${i + 1}`,
          content: `Daily operational update for Hostel ${hid}.`, created_by: demoWarden.id, ...ts,
        }, t);
      }
    }

    // -------------------------------------------------------------------------
    // 5. MISSING ENUM STATES: Outpass (cancelled/expired/cleared late_return),
    //    Workflow Approval Steps (Hostel 2 backfill), Exit Tasks/Events/Docs v2
    // -------------------------------------------------------------------------
    console.log('5) Backfilling missing enum states, workflow steps & exit tasks/events...');
    for (const [st, purpose, cleared] of [
      ['cancelled', 'Cancelled weekend visit', false],
      ['expired', 'Expired unused gate pass', false],
      ['late_return', 'Cleared late return (traffic delay)', true],
    ]) {
      const ex = await q1('SELECT id FROM tbl_outpass WHERE hostel_id = 2 AND status = :st AND purpose = :p LIMIT 1', { st, p: purpose }, t);
      if (!ex) {
        await ins('tbl_outpass', {
          student_id: demoStudent.id, hostel_id: 2, purpose, destination: 'Tirunelveli', status: st,
          from_date: utcShift({ days: -4 }), to_date: utcShift({ days: -3 }),
          exit_time: st === 'late_return' ? utcShift({ days: -4, hours: 1 }) : null,
          return_time: st === 'late_return' ? utcShift({ days: -3, hours: 3 }) : null,
          approved_by: st === 'cancelled' ? null : demoWarden.id,
          approved_date: st === 'cancelled' ? null : utcShift({ days: -5 }),
          late_return_cleared_by: cleared ? demoWarden.id : null,
          late_return_cleared_at: cleared ? utcShift({ days: -2 }) : null,
          late_return_clearance_reason: cleared ? 'Bus breakdown verified with parent' : null, ...ts,
        }, t);
      }
    }

    // Add linked_outpass_id & document metadata on 2 existing leaves
    const oneOp = await q1('SELECT id FROM tbl_outpass WHERE student_id = :s1 ORDER BY id DESC LIMIT 1', { s1: s1.id }, t);
    await q("UPDATE tbl_leaves SET linked_outpass_id = :oid, document = :doc WHERE student_id = :s1 AND linked_outpass_id IS NULL LIMIT 1", {
      oid: oneOp?.id || null, doc: JSON.stringify({ name: 'medical-certificate.pdf', mime: 'application/pdf', size: 24576 }), s1: s1.id,
    }, t);
    // Add inactive (rolled-back) reduction day & document metadata
    await q("UPDATE tbl_dayreductionrequests SET document = :doc WHERE student_id = :s1 AND document IS NULL LIMIT 1", {
      doc: JSON.stringify({ name: 'od-letter.pdf', mime: 'application/pdf', size: 18432 }), s1: s1.id,
    }, t);
    const anyRed = await q1('SELECT id, student_id FROM tbl_dayreductionrequests ORDER BY id DESC LIMIT 1', {}, t);
    if (anyRed) {
      await ensure('tbl_reductiondays', ['request_id', 'date'], {
        request_id: anyRed.id, student_id: anyRed.student_id, hostel_id: 2, date: indiaDate(-25),
        attendance_status: 'P', active: 0, before_attendance: JSON.stringify({ status: 'P' }),
        created_attendance_id: null, ...ts,
      }, t);
    }

    // Backfill missing tbl_workflowapprovalsteps for ALL Hostel 2 outpasses, leaves & reductions
    const missingOps = await q("SELECT o.id, o.student_id, o.status FROM tbl_outpass o LEFT JOIN tbl_workflowapprovalsteps w ON w.entity_type='outpass' AND w.entity_id=o.id WHERE o.hostel_id=2 AND w.id IS NULL", {}, t);
    for (const op of missingOps) {
      const tutorActor = op.student_id === s2.id ? tutor2 : tutor1;
      const isDecided = !['pending'].includes(op.status);
      await ensure('tbl_workflowapprovalsteps', ['entity_type', 'entity_id', 'stage'], {
        entity_type: 'outpass', entity_id: op.id, hostel_id: 2, student_id: op.student_id,
        stage: 'tutor', stage_order: 1,
        status: op.status === 'rejected' ? 'rejected' : isDecided ? 'approved' : 'pending',
        actor_id: isDecided ? tutorActor?.id : null, actor_name: isDecided ? tutorActor?.username : null,
        actor_email: tutorActor?.email, decision_channel: isDecided ? 'portal' : null,
        remarks: `Backfilled outpass step (${op.status})`, token_jti: crypto.randomUUID(),
        decided_at: isDecided ? utcSql() : null, ...ts,
      }, t);
    }
    const missingLeaves = await q("SELECT l.id, l.student_id, l.status FROM tbl_leaves l LEFT JOIN tbl_workflowapprovalsteps w ON w.entity_type='leave' AND w.entity_id=l.id WHERE l.hostel_id=2 AND w.id IS NULL", {}, t);
    for (const lv of missingLeaves) {
      const st = lv.status === 'approved' ? 'approved' : lv.status === 'rejected' ? 'rejected' : 'pending';
      await ensure('tbl_workflowapprovalsteps', ['entity_type', 'entity_id', 'stage'], {
        entity_type: 'leave', entity_id: lv.id, hostel_id: 2, student_id: lv.student_id,
        stage: 'warden', stage_order: 2, status: st,
        actor_id: st === 'pending' ? null : demoWarden.id, actor_name: st === 'pending' ? null : demoWarden.username,
        actor_email: demoWarden.email, decision_channel: st === 'pending' ? null : 'portal',
        remarks: `Backfilled leave step (${lv.status})`, token_jti: crypto.randomUUID(),
        decided_at: st === 'pending' ? null : utcSql(), ...ts,
      }, t);
    }
    const missingReds = await q("SELECT r.id, r.student_id, r.status FROM tbl_dayreductionrequests r LEFT JOIN tbl_workflowapprovalsteps w ON w.entity_type='reduction' AND w.entity_id=r.id WHERE r.hostel_id=2 AND w.id IS NULL", {}, t);
    for (const rd of missingReds) {
      const tutorActor = rd.student_id === s2.id ? tutor2 : rd.student_id === s1.id ? tutor1 : null;
      const noTutor = !tutorActor;
      const st = noTutor ? 'skipped_override' : rd.status.includes('rejected_by_tutor') ? 'rejected' : 'approved';
      await ensure('tbl_workflowapprovalsteps', ['entity_type', 'entity_id', 'stage'], {
        entity_type: 'reduction', entity_id: rd.id, hostel_id: 2, student_id: rd.student_id,
        stage: 'tutor', stage_order: 1, status: st,
        actor_id: noTutor ? null : tutorActor.id, actor_name: noTutor ? 'System' : tutorActor.username,
        actor_email: noTutor ? null : tutorActor.email,
        decision_channel: noTutor ? 'system' : 'email_link',
        remarks: noTutor ? 'No assigned IMS tutor email found' : `Backfilled reduction step (${rd.status})`,
        token_jti: crypto.randomUUID(), decided_at: utcSql(), ...ts,
      }, t);
    }

    // Backfill tbl_exitapprovaltasks & tbl_exitrequestevents for ALL exitrequests missing them
    const missingExits = await q('SELECT r.id, r.student_id, r.status FROM tbl_exitrequests r LEFT JOIN tbl_exitapprovaltasks et ON et.request_id = r.id WHERE et.id IS NULL', {}, t);
    for (const ex of missingExits) {
      const done = !['Pending', 'Correction required'].includes(ex.status);
      const tStatus = ex.status === 'Rejected' ? 'Rejected' : ex.status === 'Correction required' ? 'Correction required' : done ? 'Approved' : 'Pending';
      await ins('tbl_exitapprovaltasks', { request_id: ex.id, item: 'Checkout', role: 'Tutor', stage: 1, status: tStatus, ...ts }, t);
      await ins('tbl_exitapprovaltasks', { request_id: ex.id, item: 'Gate pass', role: 'Warden', stage: 3, status: tStatus, ...ts }, t);
      await ins('tbl_exitrequestevents', {
        request_id: ex.id, position: 0,
        event: JSON.stringify({ at: utcShift({ days: -2 }), action: 'Submitted', actorId: ex.student_id, actorRole: 'Student' }), ...ts,
      }, t);
      if (ex.status !== 'Pending') {
        await ins('tbl_exitrequestevents', {
          request_id: ex.id, position: 1,
          event: JSON.stringify({ at: utcShift({ days: -1 }), action: ex.status, item: 'Checkout', actorId: demoWarden.id, actorName: demoWarden.username, actorRole: 'Warden' }), ...ts,
        }, t);
      }
      // Enable allowExtension on one active request & add version 2 exit document
      if (ex.status === 'Currently outside') {
        await q('UPDATE tbl_exitrequests SET allowExtension = 1 WHERE id = :id', { id: ex.id }, t);
      }
      await ensure('tbl_exitdocumentversions', ['request_id', 'item', 'version'], {
        request_id: ex.id, item: 'Leave letter', version: 2, name: `exit-doc-${ex.id}-v2.pdf`, content: PDF_BUF, ...ts,
      }, t);
    }

    // -------------------------------------------------------------------------
    // 6. IN-APP NOTIFICATIONS (unread + read, deep-linked) FOR ALL ROLE ACCOUNTS
    // -------------------------------------------------------------------------
    console.log('6) Creating unread + read deep-linked notifications for all role accounts...');
    const anyOrder = await q1('SELECT id FROM tbl_foodorder WHERE student_id = :s1 ORDER BY id DESC LIMIT 1', { s1: s1.id }, t);
    const anyExit = await q1('SELECT id FROM tbl_exitrequests WHERE student_id = :s1 ORDER BY id DESC LIMIT 1', { s1: s1.id }, t);
    const anyComp = await q1('SELECT id FROM tbl_complaint WHERE student_id = :s1 ORDER BY id DESC LIMIT 1', { s1: s1.id }, t);
    const roleNotifs = [
      [demoAdmin.id, 'Procurement & hostel summary ready', 'Both Boys Hostels (Inv 10) and Pilot (Inv 82) are live.', 'system', 'procurement', String(bhAwardOrder?.id || 1)],
      [demoWarden.id, 'Hostel 2 approvals & GPS active', 'Attendance, live GPS session, and pending requests are ready.', 'outpass', 'outpass', String(oneOp?.id || 1)],
      [demoStudent.id, 'Multi-item food order preparing', 'Your live order (incl. promo item) is in preparation.', 'food_order', 'food_order', String(anyOrder?.id || 1)],
      [demoMess.id, 'Boys Hostel procurement & food orders live', 'Inv 10 procurement and today’s student additional orders are open.', 'food_order', 'food_order', String(anyOrder?.id || 1)],
      [pilotMess?.id, 'Pilot hostel orders & procurement ready', 'Inv 82 orders and bidding rounds are populated.', 'procurement', 'procurement', String(bhAwardOrder?.id || 1)],
      [demoParent.id, 'Ward outpass & daily attendance updated', 'Check 24104085 & 24104116 attendance and pending approvals.', 'outpass', 'outpass', String(oneOp?.id || 1)],
      [demoSecurity.id, 'Active gate scan queue ready', 'Cleared, outside, expired, and overdue passes are loaded.', 'exit', 'exit_request', String(anyExit?.id || 1)],
      [demoStaff.id, 'Staff attendance grant active', 'Your Hostel 2 mobile attendance grant is active for 60 days.', 'attendance', 'attendance', '2'],
      [demoTutor.id, 'Tutor approval queue ready', 'Student checkout & reduction approvals are waiting.', 'approval', 'exit_request', String(anyExit?.id || 1)],
      [tutor1?.id, '24104085 approval queue', 'HARIRAAM B has pending outpass/exit/reduction items.', 'approval', 'exit_request', String(anyExit?.id || 1)],
      [tutor2?.id, '24104116 approval queue', 'MOHAN R and CSE students have pending approvals.', 'approval', 'exit_request', String(anyExit?.id || 1)],
      [demoGuest.id, 'Active guest stay (Room G-101)', 'Your mobile stay is active for the next 14 days.', 'guest', 'guest', String(gma?.guest_id || 13)],
      [demoPrincipal.id, 'NEC & LAPC oversight reports live', 'Live Dec 2026 expenses & attendance are available.', 'report', 'oversight', 'nec'],
      [demoAssociate.id, 'Assigned hostels snapshot updated', 'Hostels 1, 2, and 167 have active data.', 'report', 'oversight', '2'],
      [demoSupplier.id, 'Boys Hostel PO-BH-2026-001 & open round', 'Inv 10 & Inv 82 rounds, receipts, invoices, and payments are live.', 'procurement', 'procurement_order', String(bhAwardOrder?.id || 1)],
      [s1.id, 'Additional food order placed & complaint closed', 'Your live order is pending with the mess.', 'food_order', 'complaint', String(anyComp?.id || 1)],
      [s2.id, 'Additional food order confirmed', 'Your Paneer Butter Masala order is confirmed.', 'food_order', 'food_order', String(anyOrder?.id || 1)],
    ];
    for (const [uid, title, message, type, link_type, link_id] of roleNotifs) {
      if (!uid) continue;
      for (const [suffix, status] of [['unread', 'unread'], ['read', 'read']]) {
        const evKey = `dep-notif-${uid}-${type}-${suffix}`;
        if (await q1('SELECT id FROM tbl_notificationdispatch WHERE user_id=:u AND event_key=:k LIMIT 1', { u: uid, k: evKey }, t)) continue;
        const nid = await ins('tbl_inappnotification', {
          user_id: uid, title: suffix === 'read' ? `[Viewed] ${title}` : title,
          message, type, status, link_type, link_id, exit_notice_id: null, ...ts,
        }, t);
        await ins('tbl_notificationdispatch', { user_id: uid, event_key: evKey, notification_id: nid, createdAt: utcSql() }, t);
      }
    }

    await t.commit();
    console.log('\n=== ALL-STATES & EDGE-CASES DEPENDENCY SEED COMPLETED ===');
    console.log(`Today (IST): ${today} (weekly_day=${todayDow})`);
    console.log('Enabled procurement inventories: [10 (Boys Hostels 1 & 2), 82 (Sample Hostel Demo)]');
    console.log('Edge accounts: demo.suspended@hosteldemo.invalid, demo.unallocated@hosteldemo.invalid, demo.staff.expired@hosteldemo.invalid, demo.staff.revoked@hosteldemo.invalid');
  } catch (err) {
    await t.rollback();
    console.error('DEPENDENCY SEED FAILED — rolled back:', err.message);
    if (err.parent?.sqlMessage) console.error('SQL ERROR:', err.parent.sqlMessage, '\nSQL:', err.parent.sql);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
}

run();
