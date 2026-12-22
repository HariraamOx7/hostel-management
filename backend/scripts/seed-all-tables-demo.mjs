// Comprehensive idempotent seed script for local development.
// - Creates 1 demo user for every role (password: Demo@2026!)
// - Creates real local Tutor accounts matching IMS emails for 24104085 and 24104116
// - Completes parent/tutor/workflow/academic/mess/fee/exit/facility data for 24104085 & 24104116
// - Populates 10-20 realistic, FK-consistent rows across all multi-row tables covering all enum use cases
//
// Run from backend/:  node scripts/seed-all-tables-demo.mjs
// Then run:           node scripts/seed-role-dependencies.mjs  (enables procurement on Inv 10 & 82, fixes cross-role links & edge cases)

import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import sequelize from '../config/database.js';
import { encryptSecret } from '../services/procurementSuppliers.js';

const DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD || 'Demo@2026!';
const PDF_BUF = Buffer.from(
  '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n',
  'utf8'
);
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const NOW = new Date();
const day = (offset = 0) => {
  const d = new Date(NOW.getTime() + offset * 86400000);
  return d.toISOString().slice(0, 10);
};
const dt = (offsetDays = 0, hour = 10, min = 0) => {
  const d = new Date(NOW.getTime() + offsetDays * 86400000);
  d.setUTCHours(hour, min, 0, 0);
  return d.toISOString().slice(0, 19).replace('T', ' ');
};
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const json = (v) => JSON.stringify(v);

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
  const sql = `INSERT INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(', ')}) VALUES (${placeholders})`;
  const [result] = await sequelize.query(sql, { replacements: data, transaction });
  return typeof result === 'number' ? result : result?.insertId;
}
async function count(table, transaction) {
  const r = await q1(`SELECT COUNT(*) AS cnt FROM \`${table}\``, {}, transaction);
  return Number(r.cnt);
}
async function ensure(table, whereCols, data, transaction) {
  const whereSql = whereCols.map((c) => `\`${c}\` = :${c}`).join(' AND ');
  const existing = await q1(`SELECT * FROM \`${table}\` WHERE ${whereSql} LIMIT 1`, data, transaction);
  if (existing) return existing;
  const id = await ins(table, data, transaction);
  return { ...data, id };
}

async function run() {
  const [[target]] = await sequelize.query('SELECT DATABASE() AS db');
  if (!target?.db) throw new Error('No database selected.');
  console.log(`Seeding database: ${target.db}`);

  const existingSeed = await q1("SELECT id FROM tbl_users WHERE email = 'demo.admin@hosteldemo.invalid' LIMIT 1");
  if (existingSeed) {
    console.log('Seed marker demo.admin@hosteldemo.invalid already exists. Continuing idempotently for any missing tables...');
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const t = await sequelize.transaction();
  const createdLogins = [];

  try {
    // -------------------------------------------------------------------------
    // 1. Anchor lookups
    // -------------------------------------------------------------------------
    const rolesRows = await q('SELECT roleId, roleName FROM roles', {}, t);
    const roleMap = Object.fromEntries(rolesRows.map((r) => [r.roleName.toLowerCase(), r.roleId]));
    const items = await q('SELECT id, name, unit_id FROM tbl_item WHERE unit_id IS NOT NULL ORDER BY id ASC LIMIT 25', {}, t);
    const expenseTypes = await q('SELECT id, name FROM tbl_expensetype ORDER BY id ASC', {}, t);
    const batches = await q('SELECT id, item_id, inventory_id, hostel_id, unit_price, quantity_remaining FROM tbl_inventorybatch WHERE quantity_remaining > 0 ORDER BY id ASC LIMIT 30', {}, t);
    const existingHostel2Rooms = await q('SELECT id, room_number FROM tbl_hostelroom WHERE hostel_id = 2 ORDER BY id ASC LIMIT 20', {}, t);
    const existingHostel167Rooms = await q('SELECT id, room_number FROM tbl_hostelroom WHERE hostel_id = 167 ORDER BY id ASC LIMIT 10', {}, t);
    const existingComplaints = await q('SELECT id, student_id, status FROM tbl_complaint ORDER BY id ASC LIMIT 20', {}, t);
    const existingOps = await q('SELECT id FROM tbl_activityoperation ORDER BY id DESC LIMIT 30', {}, t);
    const demoStudentsBase = await q('SELECT id, username, hostel_id, roll_number FROM tbl_users WHERE role = 3 ORDER BY id DESC LIMIT 30', {}, t);

    // Focus students: 24104085 (id 1224) and 24104116 (id 1219)
    const student1 = await q1("SELECT * FROM tbl_users WHERE roll_number = '24104085' LIMIT 1", {}, t);
    const student2 = await q1("SELECT * FROM tbl_users WHERE roll_number = '24104116' LIMIT 1", {}, t);
    if (!student1 || !student2) throw new Error('Expected focus students 24104085 and 24104116 to exist.');
    const s1 = student1.id; // 1224
    const s2 = student2.id; // 1219
    const s1Enroll = await q1('SELECT * FROM tbl_enrollment WHERE student_id = :id LIMIT 1', { id: s1 }, t);
    const s2Enroll = await q1('SELECT * FROM tbl_enrollment WHERE student_id = :id LIMIT 1', { id: s2 }, t);

    const ts = { createdAt: nowSql(), updatedAt: nowSql() };

    // Helper for user creation
    async function ensureUser({ username, email, roleName, hostel_id = null, roll_number = null, gender = 'male', resident_type = 'staff', department_name = null, oversight_scope = null }) {
      const existing = await q1('SELECT * FROM tbl_users WHERE email = :email LIMIT 1', { email }, t);
      if (existing) {
        createdLogins.push({ role: roleName, email, name: existing.username, id: existing.id, existed: true });
        return existing;
      }
      const id = await ins('tbl_users', {
        username,
        email,
        password: passwordHash,
        role: roleMap[roleName.toLowerCase()],
        roll_number,
        hostel_id,
        gender,
        resident_type,
        department_name,
        oversight_scope: oversight_scope ? json(oversight_scope) : null,
        is_active: 1,
        must_change_password: 0,
        verified_email: email,
        ...ts,
      }, t);
      createdLogins.push({ role: roleName, email, name: username, id, existed: false });
      return { id, username, email, role: roleMap[roleName.toLowerCase()], hostel_id, roll_number };
    }

    // -------------------------------------------------------------------------
    // 2. Demo hostels & inventories (bring to 10-11 rows covering all rules)
    // -------------------------------------------------------------------------
    const demoHostelSpecs = [
      ['Demo Block A (Seed)', 'fill_first', 'any', 'same_batch', 'prefer', 120, 45000],
      ['Demo Block B (Seed)', 'spread_even', 'same_department', 'same_batch', 'prefer', 150, 48000],
      ['Demo Block C (Seed)', 'sequential', 'different_departments', 'any', 'strict', 180, 50000],
      ['Demo Block D (Seed)', 'fill_first', 'any', 'different_batches', 'strict', 100, 42000],
      ['Demo Block E (Seed)', 'spread_even', 'same_department', 'any', 'prefer', 140, 46000],
      ['Demo Block F (Seed)', 'sequential', 'any', 'same_batch', 'prefer', 160, 47000],
    ];
    const demoHostels = [];
    for (let i = 0; i < demoHostelSpecs.length; i++) {
      const [name, strat, deptRule, batchRule, enforce, cap, fee] = demoHostelSpecs[i];
      const h = await ensure('tbl_hostel', ['name'], {
        name,
        address: `Demo Campus Road ${i + 1}, Kovilpatti`,
        contact_number: `900000010${i}`,
        email: `block${i + 1}@hosteldemo.invalid`,
        capacity: cap,
        annual_fee_amount: fee,
        show_fee_reminder: i % 2,
        parent_approval_required: 1,
        is_active: 1,
        auto_allocate_on_enroll: i % 2,
        auto_allocate_on_transfer: (i + 1) % 2,
        room_allocation_strategy: strat,
        room_department_rule: deptRule,
        room_batch_rule: batchRule,
        room_rule_enforcement: enforce,
        ...ts,
      }, t);
      demoHostels.push(h);
    }
    const allHostelIds = (await q('SELECT id FROM tbl_hostel ORDER BY id ASC', {}, t)).map((r) => r.id);

    const demoInventories = [];
    for (let i = 0; i < 5; i++) {
      const inv = await ensure('tbl_inventory', ['name'], {
        name: `Demo Inventory ${String.fromCharCode(65 + i)} (Seed)`,
        description: `Demo mess store inventory ${i + 1} for seeded test scenarios`,
        ...ts,
      }, t);
      demoInventories.push(inv);
      await ensure('tbl_inventoryhostel', ['hostel_id', 'inventory_id'], {
        hostel_id: demoHostels[i].id,
        inventory_id: inv.id,
        ...ts,
      }, t);
    }
    const allInvIds = (await q('SELECT id FROM tbl_inventory ORDER BY id ASC', {}, t)).map((r) => r.id);

    // -------------------------------------------------------------------------
    // 3. One dedicated demo user for ALL 12 roles + real IMS Tutors for 24104085 & 24104116
    // -------------------------------------------------------------------------
    const demoAdmin = await ensureUser({ username: 'Demo Admin', email: 'demo.admin@hosteldemo.invalid', roleName: 'Admin' });
    const demoWarden = await ensureUser({ username: 'Demo Warden', email: 'demo.warden@hosteldemo.invalid', roleName: 'Warden', hostel_id: 2 });
    const demoStudent = await ensureUser({ username: 'Demo Student', email: 'demo.student@hosteldemo.invalid', roleName: 'Student', hostel_id: 2, roll_number: 'DEMO-24104999', resident_type: 'student', department_name: 'Computer Science and Engineering' });
    const demoMess = await ensureUser({ username: 'Demo Mess Manager', email: 'demo.mess@hosteldemo.invalid', roleName: 'Mess', hostel_id: 2 });
    const demoParent = await ensureUser({ username: 'Demo Parent', email: 'demo.parent@hosteldemo.invalid', roleName: 'Parent' });
    const demoSecurity = await ensureUser({ username: 'Demo Security', email: 'demo.security@hosteldemo.invalid', roleName: 'Security', hostel_id: 2 });
    const demoStaff = await ensureUser({ username: 'Demo Staff', email: 'demo.staff@hosteldemo.invalid', roleName: 'Staff', hostel_id: 2, department_name: 'Computer Science and Engineering' });
    const tutor1 = await ensureUser({ username: 'Tutor for 24104085', email: 'hariraam341@gmail.com', roleName: 'Tutor', hostel_id: 2, department_name: 'Computer Science and Engineering' });
    const tutor2 = await ensureUser({ username: 'Dr. Lincy (Tutor 24104116)', email: 'lincy-cse@nec.edu.in', roleName: 'Tutor', hostel_id: 2, department_name: 'Computer Science and Engineering' });
    const demoTutor = await ensureUser({ username: 'Demo Tutor', email: 'demo.tutor@hosteldemo.invalid', roleName: 'Tutor', hostel_id: 2, department_name: 'Computer Science and Engineering' });
    const demoGuestUser = await ensureUser({ username: 'Demo Guest', email: 'demo.guest@hosteldemo.invalid', roleName: 'Guest', hostel_id: 2 });
    const demoPrincipal = await ensureUser({ username: 'Demo Principal', email: 'demo.principal@hosteldemo.invalid', roleName: 'Principal', oversight_scope: { colleges: ['nec', 'lapc'], hostelIds: [] } });
    const demoAssociate = await ensureUser({ username: 'Demo Associate Warden', email: 'demo.associate@hosteldemo.invalid', roleName: 'Associate Warden', oversight_scope: { colleges: ['nec'], hostelIds: [1, 2, 167] } });
    const demoSupplierUser = await ensureUser({ username: 'Demo Supplier', email: 'demo.supplier@hosteldemo.invalid', roleName: 'supplier' });

    // Extra Tutor users so role=56 has 10 users total
    const extraTutors = [tutor1, tutor2, demoTutor];
    for (let i = 1; i <= 7; i++) {
      extraTutors.push(await ensureUser({
        username: `Tutor Faculty ${i} (Demo)`,
        email: `demo.tutor${i}@hosteldemo.invalid`,
        roleName: 'Tutor',
        hostel_id: i % 2 === 0 ? 1 : 2,
        department_name: ['CSE', 'ECE', 'EEE', 'MECH', 'IT', 'CIVIL', 'AIDS'][i - 1],
      }));
    }

    // Enroll demoStudent in Hostel 2 & allocate a room if not already
    const demoStudentEnroll = await ensure('tbl_enrollment', ['student_id'], {
      student_id: demoStudent.id,
      roll_number: 'DEMO-24104999',
      hostel_id: 2,
      session_id: s1Enroll?.session_id || 27,
      enrollment_date: dt(-90),
      requires_bed: 1,
      college: 'nec',
      remaining_dues: 0,
      status: 'active',
      erp_batch_year: 2024,
      department: 'Computer Science and Engineering',
      ...ts,
    }, t);
    await ensure('tbl_roomallotment', ['student_id'], {
      student_id: demoStudent.id,
      room_id: existingHostel2Rooms[1]?.id || 6,
      allotment_date: dt(-90),
      vacation_date: null,
      is_active: 1,
      allocation_source: 'manual',
      allotted_by: demoWarden.id,
      ...ts,
    }, t);

    // Extra parent users & link parents to 24104085, 24104116, demoStudent, and sample students
    const parent1606 = await q1('SELECT id FROM tbl_users WHERE id = 1606', {}, t);
    const parent1608 = await q1('SELECT id FROM tbl_users WHERE id = 1608', {}, t);
    if (parent1606) {
      await ensure('tbl_parentphoneaccount', ['parent_id'], { student_id: s1, guardian_key: 'relation:107', parent_id: parent1606.id }, t);
    }
    // Link demoParent to 24104085, 24104116, and demoStudent
    for (const sid of [s1, s2, demoStudent.id]) {
      await ensure('tbl_parentstudent', ['parent_id', 'student_id'], { parent_id: demoParent.id, student_id: sid, ...ts }, t);
    }
    await ensure('tbl_parentphoneaccount', ['parent_id'], { student_id: demoStudent.id, guardian_key: 'relation:demo-1', parent_id: demoParent.id }, t);

    const extraParents = [demoParent];
    for (let i = 1; i <= 9; i++) {
      const pUser = await ensureUser({ username: `Demo Parent ${i}`, email: `demo.parent${i}@hosteldemo.invalid`, roleName: 'Parent' });
      extraParents.push(pUser);
      const stu = demoStudentsBase[i % demoStudentsBase.length];
      await ensure('tbl_parentstudent', ['parent_id', 'student_id'], { parent_id: pUser.id, student_id: stu.id, ...ts }, t);
      await ensure('tbl_parentphoneaccount', ['parent_id'], { student_id: stu.id, guardian_key: `relation:demo-p${i}`, parent_id: pUser.id }, t);
      await ensure('tbl_guardianloginoverride', ['student_id', 'relation_id'], {
        student_id: stu.id,
        relation_id: `demo-rel-${i}`,
        hostel_id: stu.hostel_id || 2,
        phone: `987650001${i}`,
        enabled: i % 5 === 0 ? 0 : 1,
        updated_by: demoAdmin.id,
        ...ts,
      }, t);
    }
    // Ensure 24104116 Mother & Sibling override too
    await ensure('tbl_guardianloginoverride', ['student_id', 'relation_id'], {
      student_id: s1,
      relation_id: 'demo-alt-107',
      hostel_id: 2,
      phone: '8124806049',
      enabled: 1,
      updated_by: demoAdmin.id,
      ...ts,
    }, t);

    const studentPool = [s1, s2, demoStudent.id, ...demoStudentsBase.slice(0, 12).map((u) => u.id)];
    const uniqueStudents = [...new Set(studentPool)];

    // -------------------------------------------------------------------------
    // 4. Settings tables (menu, workflow, billing policy, procurement inventory setting)
    // -------------------------------------------------------------------------
    const sampleMenuCfg = (await q1('SELECT configuration FROM menu_planning_settings LIMIT 1', {}, t))?.configuration || {
      slots: [
        { key: 'breakfast', time: '07:30', label: 'Breakfast', category: 'breakfast' },
        { key: 'lunch', time: '12:30', label: 'Lunch', category: 'lunch' },
        { key: 'snacks', time: '16:30', label: 'Evening tea', category: 'snacks' },
        { key: 'dinner', time: '19:30', label: 'Dinner', category: 'dinner' },
      ],
      permissions: { plan: ['mess'], consume: ['mess'], override: ['mess', 'warden'], settings: ['mess'] },
      default_count: 0,
    };
    const sampleWorkflowCfg = (await q1('SELECT configuration FROM tbl_hostelworkflowsettings WHERE hostel_id = 1 LIMIT 1', {}, t))?.configuration || {};

    for (const hid of allHostelIds) {
      await ensure('tbl_hostelworkflowsettings', ['hostel_id'], {
        hostel_id: hid,
        configuration: json(sampleWorkflowCfg),
        revision: 1,
        updated_by: demoAdmin.id,
        ...ts,
      }, t);
      const invLink = await q1('SELECT inventory_id FROM tbl_inventoryhostel WHERE hostel_id = :hid LIMIT 1', { hid }, t);
      await ensure('menu_planning_settings', ['hostel_id'], {
        hostel_id: hid,
        configuration: json(sampleMenuCfg),
        revision: 1,
        inventory_id: invLink?.inventory_id || 10,
        ...ts,
      }, t);
    }
    for (const invId of allInvIds) {
      await ensure('inventory_menu_planning_settings', ['inventory_id'], {
        inventory_id: invId,
        configuration: json(sampleMenuCfg),
        revision: 1,
        ...ts,
      }, t);
      // Keep only inventory 82 enabled for procurement pilot safety
      await ensure('tbl_procurement_inventory_setting', ['inventory_id'], {
        inventory_id: invId,
        enabled: invId === 82 ? 1 : 0,
        updated_by: demoAdmin.id,
        ...ts,
      }, t);
    }
    for (let i = 0; i < demoInventories.length; i++) {
      await ensure('tbl_inventorybillingpolicy', ['inventory_id', 'effective_from'], {
        inventory_id: demoInventories[i].id,
        effective_from: '2026-01-01',
        mode: i % 2 === 0 ? 'hostel' : 'shared',
        hostel_ids: json([demoHostels[i].id]),
        created_by: demoAdmin.id,
        ...ts,
      }, t);
    }

    // -------------------------------------------------------------------------
    // 5. Departments, Room Types, Hostel Layouts, Facilities, Maintenance, Notices, Holidays
    // -------------------------------------------------------------------------
    const deptList = [
      ['Computer Science and Engineering', 'CSE'],
      ['Electronics and Communication Engineering', 'ECE'],
      ['Electrical and Electronics Engineering', 'EEE'],
      ['Mechanical Engineering', 'MECH'],
      ['Civil Engineering', 'CIVIL'],
      ['Information Technology', 'IT'],
      ['Artificial Intelligence and Data Science', 'AIDS'],
      ['Computer Science and Business Systems', 'CSBS'],
      ['Biomedical Engineering', 'BME'],
      ['Robotics and Automation', 'RA'],
      ['Science and Humanities', 'SH'],
      ['Master of Business Administration', 'MBA'],
    ];
    for (let i = 0; i < deptList.length; i++) {
      await ensure('departments', ['departmentAcr'], {
        departmentName: deptList[i][0],
        departmentAcr: deptList[i][1],
        status: i === 11 ? 'Archived' : i === 10 ? 'Inactive' : 'Active',
        createdBy: demoAdmin.id,
        updatedBy: demoAdmin.id,
        ...ts,
      }, t);
    }

    const roomTypeSpecs = [
      ['Double Sharing (Seed)', 2, 2],
      ['Four Sharing (Seed)', 4, 2],
      ['AC Double (Seed)', 2, 1],
      ['Single Deluxe (Seed)', 1, 1],
      ['Double Standard (Seed)', 2, 143],
      ['Triple Standard (Seed)', 3, 143],
      ['Staff Single (Seed)', 1, 156],
      ['Guest Suite (Seed)', 2, 167],
    ];
    for (const [name, capacity, hid] of roomTypeSpecs) {
      await ensure('tbl_roomtype', ['name', 'hostel_id'], {
        name, capacity, hostel_id: hid, description: `${name} room configuration`, is_active: 1, ...ts,
      }, t);
    }

    const buildingTypes = ['single', 'l', 'u', 'square'];
    const entrances = ['t', 'b', 'l', 'r'];
    if ((await count('tbl_hostellayout', t)) < 10) {
      for (let i = 0; i < 9; i++) {
        await ins('tbl_hostellayout', {
          hostel_id: allHostelIds[i % allHostelIds.length],
          building_type: buildingTypes[i % 4],
          entrance_side: entrances[i % 4],
          floors: (i % 4) + 1,
          top_rooms: 6 + (i % 4),
          bottom_rooms: 6 + (i % 3),
          left_rooms: 4 + (i % 3),
          right_rooms: 4 + (i % 2),
          orientation: i % 2 === 0 ? 'north' : 'east',
          open_side: i % 4 === 2 ? 's' : null,
          layout_json: json({ seeded: true, floors: (i % 4) + 1, roomsPerWing: 6 }),
          ...ts,
        }, t);
      }
    }

    const facTypeNames = [
      'Gymnasium', 'Study Hall', 'Laundry Room', 'Indoor Games', 'TV Lounge',
      'RO Water Station', 'Badminton Court', 'Computer Lab', 'Reading Room', 'Visitor Lounge',
    ];
    const facTypes = [];
    for (const name of facTypeNames) {
      facTypes.push(await ensure('tbl_hostelfacilitytype', ['name'], { name, description: `${name} facility for residents`, is_active: 1, ...ts }, t));
    }

    const facStatuses = ['active', 'active', 'active', 'maintenance', 'inactive'];
    const facilities = [];
    for (let i = 0; i < 12; i++) {
      const ft = facTypes[i % facTypes.length];
      facilities.push(await ensure('tbl_hostelfacility', ['name', 'hostel_id'], {
        hostel_id: i < 6 ? 2 : i < 9 ? 1 : 167,
        facility_type_id: ft.id,
        name: `${ft.name} - Wing ${String.fromCharCode(65 + (i % 3))} #${i + 1}`,
        capacity: 15 + i * 5,
        status: facStatuses[i % facStatuses.length],
        cost_per_use: i % 3 === 0 ? 0 : 25 * (i % 4),
        ...ts,
      }, t));
    }

    if ((await count('tbl_hostelfacilityregister', t)) < 12) {
      for (let i = 0; i < 15; i++) {
        await ins('tbl_hostelfacilityregister', {
          facility_id: facilities[i % facilities.length].id,
          student_id: uniqueStudents[i % uniqueStudents.length],
          usage_date: dt(-(i % 14), 17, 30),
          duration_minutes: 30 + (i % 4) * 30,
          cost: i % 3 === 0 ? 0 : 20,
          remarks: i < 2 ? 'Focus student facility session' : `Seeded facility log #${i + 1}`,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_hostelmaintenance', t)) < 12) {
      const mPrio = ['low', 'medium', 'high', 'urgent'];
      const mStat = ['reported', 'in_progress', 'completed', 'cancelled'];
      const issues = ['Electrical', 'Plumbing', 'Carpentry', 'Wi-Fi / Network', 'AC / Fan', 'Pest Control'];
      for (let i = 0; i < 12; i++) {
        const status = mStat[i % 4];
        await ins('tbl_hostelmaintenance', {
          hostel_id: i < 6 ? 2 : 167,
          room_id: existingHostel2Rooms[i % existingHostel2Rooms.length]?.id || null,
          facility_id: i % 2 === 0 ? facilities[i % facilities.length].id : null,
          issue_type: issues[i % issues.length],
          description: `Seeded ${issues[i % issues.length]} maintenance ticket #${i + 1}`,
          priority: mPrio[i % 4],
          status,
          reported_by: uniqueStudents[i % uniqueStudents.length],
          assigned_to: ['Ramesh (Plumber)', 'Suresh (Electrician)', 'Kumar (IT)', 'Mani (Carpenter)'][i % 4],
          cost: status === 'completed' ? 350 + i * 75 : 0,
          completion_date: status === 'completed' ? dt(-i) : null,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_hostelnotice', t)) < 12) {
      for (let i = 0; i < 12; i++) {
        await ins('tbl_hostelnotice', {
          hostel_id: i % 4 === 0 ? null : i < 6 ? 2 : i < 9 ? 1 : 167,
          title: `Hostel Notice #${i + 1}: ${['Mess Timing Update', 'Water Supply Maintenance', 'Gate Curfew Reminder', 'Wi-Fi Upgrade', 'Semester Room Inspection', 'Holiday Notice'][i % 6]}`,
          content: `This is demo hostel notice #${i + 1} covering student and staff communications.`,
          created_by: i % 2 === 0 ? demoWarden.id : demoAdmin.id,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_holiday', t)) < 12) {
      const hTypes = ['national', 'religious', 'institutional', 'other'];
      const hNames = [
        'Pongal Break', 'Republic Day', 'Maha Shivaratri', 'College Annual Day',
        'Good Friday', 'Tamil New Year', 'May Day', 'Independence Day',
        'Vinayagar Chaturthi', 'Gandhi Jayanti', 'Deepavali', 'Christmas',
      ];
      for (let i = 0; i < 12; i++) {
        await ins('tbl_holiday', {
          hostel_id: i < 6 ? 2 : i < 9 ? 1 : 167,
          name: hNames[i],
          date: `2026-${String(i + 1).padStart(2, '0')}-15`,
          type: hTypes[i % 4],
          description: `${hNames[i]} hostel holiday`,
          ...ts,
        }, t);
      }
    }

    // -------------------------------------------------------------------------
    // 6. Guests + Guest Mobile Accounts, Staff Attendance Grants, Room Requests, Availability Logs, Suspensions
    // -------------------------------------------------------------------------
    const guests = [];
    if ((await count('tbl_guest', t)) < 12) {
      const gStat = ['checked_in', 'checked_out', 'cancelled'];
      for (let i = 0; i < 12; i++) {
        const id = await ins('tbl_guest', {
          name: i === 0 ? 'Demo Guest Visitor' : `Guest Visitor ${i + 1}`,
          phone: `98400001${String(i).padStart(2, '0')}`,
          email: i === 0 ? 'demo.guest@hosteldemo.invalid' : `demo.guest${i}@hosteldemo.invalid`,
          address: `Chennai / Madurai Region ${i + 1}`,
          hostel_id: i < 6 ? 2 : 167,
          visiting_student_id: i === 0 ? s1 : i === 1 ? s2 : uniqueStudents[i % uniqueStudents.length],
          check_in_date: dt(-i, 9, 0),
          check_out_date: gStat[i % 3] === 'checked_out' ? dt(-i + 2, 18, 0) : null,
          room_assigned: `G-${101 + i}`,
          purpose: ['Parent Visit', 'Symposium Guest', 'Alumni Visit', 'Official Audit'][i % 4],
          status: gStat[i % 3],
          charges: 250 * ((i % 4) + 1),
          ...ts,
        }, t);
        guests.push({ id });
      }
    } else {
      guests.push(...(await q('SELECT id FROM tbl_guest ORDER BY id ASC LIMIT 12', {}, t)));
    }
    // Link demo.guest to guest[0] + 9 more guest mobile accounts
    await ensure('tbl_guest_mobile_account', ['user_id'], { guest_id: guests[0].id, user_id: demoGuestUser.id, ...ts }, t);
    for (let i = 1; i < 10; i++) {
      const gu = await ensureUser({ username: `Demo Guest Mobile ${i}`, email: `demo.guest.mob${i}@hosteldemo.invalid`, roleName: 'Guest', hostel_id: 2 });
      await ensure('tbl_guest_mobile_account', ['user_id'], { guest_id: guests[i].id, user_id: gu.id, ...ts }, t);
    }

    const staffUsers = await q('SELECT id, hostel_id FROM tbl_users WHERE role = 55 LIMIT 12', {}, t);
    for (let i = 0; i < Math.min(10, staffUsers.length); i++) {
      await ensure('tbl_staff_attendance_grant', ['user_id', 'hostel_id'], {
        user_id: i === 0 ? demoStaff.id : staffUsers[i].id,
        hostel_id: 2,
        granted_by: demoAdmin.id,
        expires_at: dt(i < 7 ? 30 : -5),
        revoked_at: i === 9 ? dt(-1) : null,
        ...ts,
      }, t);
    }

    if ((await count('tbl_roomrequest', t)) < 12) {
      const rrStat = ['pending', 'approved', 'rejected', 'cancelled'];
      for (let i = 0; i < 12; i++) {
        const st = rrStat[i % 4];
        await ins('tbl_roomrequest', {
          hostel_id: 2,
          student_id: i === 0 ? s1 : i === 1 ? s2 : uniqueStudents[i % uniqueStudents.length],
          room_id: existingHostel2Rooms[(i + 2) % existingHostel2Rooms.length]?.id || 6,
          status: st,
          requested_at: dt(-10 + i),
          processed_at: st === 'pending' ? null : dt(-5 + (i % 5)),
          approved_by: st === 'pending' ? null : demoWarden.id,
          remarks: `Seeded room request (${st}) #${i + 1}`,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_roomavailabilitylog', t)) < 12) {
      const avail = ['available', 'unavailable'];
      const handling = ['none', 'moved', 'kept'];
      for (let i = 0; i < 12; i++) {
        await ins('tbl_roomavailabilitylog', {
          room_id: existingHostel2Rooms[i % existingHostel2Rooms.length]?.id || 6,
          hostel_id: 2,
          availability: avail[i % 2],
          reason: i % 2 === 1 ? 'Plumbing & painting repair' : 'Returned to active stock',
          expected_available_on: i % 2 === 1 ? day(7 + i) : null,
          occupant_handling: handling[i % 3],
          changed_by: demoWarden.id,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_suspension', t)) < 10) {
      const susStat = ['active', 'completed', 'cancelled'];
      // Keep 24104085 & 24104116 NOT actively suspended
      const susStudents = demoStudentsBase.slice(0, 10);
      for (let i = 0; i < 10; i++) {
        const st = susStat[i % 3];
        await ins('tbl_suspension', {
          student_id: susStudents[i].id,
          reason: `Seeded disciplinary record (${st}) #${i + 1}`,
          start_date: dt(-30 + i),
          end_date: st === 'active' ? dt(14 + i) : dt(-5 + i),
          status: st,
          issued_by: demoWarden.id,
          remarks: `Reviewed by hostel committee #${i + 1}`,
          ...ts,
        }, t);
      }
    }

    // -------------------------------------------------------------------------
    // 7. Leaves, Outpasses, Day Reductions, Workflow Steps (rich coverage for 24104085 & 24104116)
    // -------------------------------------------------------------------------
    const leaveStatuses = ['pending', 'pending_parent', 'pending_tutor', 'pending_warden', 'approved', 'rejected', 'cancelled'];
    const leaveTypes = ['casual', 'sick', 'emergency', 'vacation', 'other'];
    const seededLeaves = [];
    if ((await count('tbl_leaves', t)) < 14) {
      for (let i = 0; i < 12; i++) {
        const st = leaveStatuses[i % leaveStatuses.length];
        const sid = i < 4 ? s1 : i < 7 ? s2 : uniqueStudents[i % uniqueStudents.length];
        const id = await ins('tbl_leaves', {
          student_id: sid,
          hostel_id: 2,
          leave_type: leaveTypes[i % leaveTypes.length],
          from_date: dt(i - 3, 8, 0),
          to_date: dt(i - 1, 18, 0),
          reason: `Seeded ${leaveTypes[i % leaveTypes.length]} leave (${st}) #${i + 1}`,
          status: st,
          approved_by: ['approved', 'rejected'].includes(st) ? demoWarden.id : null,
          approved_date: ['approved', 'rejected'].includes(st) ? dt(-1) : null,
          remarks: st === 'rejected' ? 'Exam week conflict' : st === 'approved' ? 'Approved by warden' : null,
          ...ts,
        }, t);
        seededLeaves.push({ id, student_id: sid, status: st });
      }
    } else {
      seededLeaves.push(...(await q('SELECT id, student_id, status FROM tbl_leaves ORDER BY id DESC LIMIT 12', {}, t)));
    }

    // Outpasses specifically for 24104085 & 24104116 (covering all statuses)
    const existingS1Outpass = await q1('SELECT id FROM tbl_outpass WHERE student_id = :id LIMIT 1', { id: s1 }, t);
    const s1Outpasses = [];
    if (!existingS1Outpass) {
      const opSpecs = [
        [s1, 'pending', 'Family function', 'Tirunelveli', 1, 3],
        [s1, 'approved', 'Medical checkup', 'KMCH Hospital', 0, 1],
        [s1, 'outside', 'Project hardware purchase', 'Kovilpatti Town', -1, 1],
        [s1, 'late_return', 'Hackathon travel', 'Madurai', -5, -4],
        [s1, 'completed', 'Weekend home visit', 'Tuticorin', -10, -8],
        [s1, 'rejected', 'Personal outing', 'Town Market', -2, -1],
        [s2, 'pending', 'Sister wedding', 'Nagercoil', 2, 5],
        [s2, 'approved', 'Dental visit', 'Government Hospital', 1, 2],
        [s2, 'completed', 'Bank work', 'SBI Branch', -7, -6],
        [demoStudent.id, 'pending', 'Book fair', 'Madurai', 3, 4],
      ];
      for (const [sid, status, purpose, dest, fd, td] of opSpecs) {
        const oid = await ins('tbl_outpass', {
          student_id: sid,
          hostel_id: 2,
          purpose,
          destination: dest,
          status,
          from_date: dt(fd, 9, 0),
          to_date: dt(td, 19, 0),
          exit_time: ['outside', 'late_return', 'completed'].includes(status) ? dt(fd, 9, 15) : null,
          return_time: ['late_return', 'completed'].includes(status) ? dt(td, status === 'late_return' ? 21 : 18, 0) : null,
          approved_by: ['approved', 'outside', 'late_return', 'completed', 'rejected'].includes(status) ? demoWarden.id : null,
          approved_date: ['approved', 'outside', 'late_return', 'completed', 'rejected'].includes(status) ? dt(fd - 1, 16, 0) : null,
          ...ts,
        }, t);
        s1Outpasses.push({ id: oid, student_id: sid, status });
      }
    } else {
      s1Outpasses.push(...(await q('SELECT id, student_id, status FROM tbl_outpass ORDER BY id DESC LIMIT 12', {}, t)));
    }

    // Outpass parent decisions (bring to 13)
    const allOpsForParent = await q('SELECT id, student_id FROM tbl_outpass ORDER BY id DESC LIMIT 15', {}, t);
    for (let i = 0; i < Math.min(12, allOpsForParent.length); i++) {
      await ensure('tbl_outpassparentdecision', ['outpass_id', 'parent_id'], {
        outpass_id: allOpsForParent[i].id,
        parent_id: demoParent.id,
        decision: i % 5 === 0 ? 'declined' : 'approved',
        ...ts,
      }, t);
    }

    // Day reduction requests (14 covering ALL 9 statuses)
    const redStatuses = [
      'pending_admin', 'approved_by_admin', 'rejected_by_admin',
      'approved_by_warden', 'rejected_by_warden', 'rejected_by_parent',
      'rejected_by_tutor', 'needs_correction', 'cancelled',
    ];
    const redCats = ['medical', 'od', 'internship', 'study_holiday', 'personal'];
    const reductions = [];
    if ((await count('tbl_dayreductionrequests', t)) < 14) {
      for (let i = 0; i < 14; i++) {
        const st = redStatuses[i % redStatuses.length];
        const sid = i < 4 ? s1 : i < 7 ? s2 : uniqueStudents[i % uniqueStudents.length];
        const id = await ins('tbl_dayreductionrequests', {
          student_id: sid,
          hostel_id: 2,
          from_date: day(-20 + i * 2),
          to_date: day(-18 + i * 2),
          reason: `Seeded day reduction (${st}) #${i + 1}`,
          status: st,
          admin_id: st.includes('admin') ? demoAdmin.id : null,
          admin_remarks: st.includes('admin') ? `Admin decision: ${st}` : null,
          warden_id: st.includes('warden') ? demoWarden.id : null,
          warden_remarks: st.includes('warden') ? `Warden decision: ${st}` : null,
          category: redCats[i % redCats.length],
          activity: ['NSS Camp', 'Medical Rest', 'Industrial Visit', 'Hackathon'][i % 4],
          decided_at: st === 'pending_admin' ? null : dt(-i),
          workflow_version: 2,
          ...ts,
        }, t);
        reductions.push({ id, student_id: sid, status: st, from_date: day(-20 + i * 2) });
      }
    } else {
      reductions.push(...(await q('SELECT id, student_id, status, from_date FROM tbl_dayreductionrequests ORDER BY id ASC LIMIT 14', {}, t)));
    }

    // Reduction days (15) & decisions (15)
    if ((await count('tbl_reductiondays', t)) < 15) {
      for (let i = 0; i < 15; i++) {
        const r = reductions[i % reductions.length];
        const d = day(-20 + i * 2 + (i >= reductions.length ? 1 : 0));
        await ensure('tbl_reductiondays', ['request_id', 'date'], {
          request_id: r.id,
          student_id: r.student_id,
          hostel_id: 2,
          date: d,
          attendance_status: 'A',
          active: 1,
          before_attendance: json({ status: 'P' }),
          created_attendance_id: null,
          ...ts,
        }, t);
      }
    }
    if ((await count('tbl_reductiondecisions', t)) < 15) {
      const actorRoles = ['admin', 'warden', 'parent', 'tutor'];
      for (let i = 0; i < 15; i++) {
        const r = reductions[i % reductions.length];
        const ar = actorRoles[i % 4];
        const actor = ar === 'admin' ? demoAdmin.id : ar === 'warden' ? demoWarden.id : ar === 'parent' ? demoParent.id : tutor1.id;
        await ins('tbl_reductiondecisions', {
          request_id: r.id,
          actor_id: actor,
          actor_role: ar,
          action: i % 3 === 0 ? 'approved' : i % 3 === 1 ? 'rejected' : 'requested_correction',
          remarks: `Seeded ${ar} review note #${i + 1}`,
          previous_values: json({ status: 'pending_admin' }),
          ...ts,
        }, t);
      }
    }

    // Workflow approval steps (18 across outpass/leave/reduction & all stages/statuses/channels)
    if ((await count('tbl_workflowapprovalsteps', t)) < 18) {
      const stepStatuses = ['pending', 'approved', 'rejected', 'skipped_override'];
      const channels = ['portal', 'email_link', 'override', 'system'];
      const addStep = async (entity_type, entity_id, student_id, stage, order, status, idx) => {
        const actor = stage === 'parent' ? demoParent : stage === 'tutor' ? (student_id === s2 ? tutor2 : tutor1) : stage === 'warden' ? demoWarden : demoAdmin;
        await ensure('tbl_workflowapprovalsteps', ['entity_type', 'entity_id', 'stage'], {
          entity_type,
          entity_id,
          hostel_id: 2,
          student_id,
          stage,
          stage_order: order,
          status,
          actor_id: status === 'pending' ? null : actor.id,
          actor_name: status === 'pending' ? null : actor.username,
          actor_email: actor.email,
          decision_channel: status === 'pending' ? null : channels[idx % 4],
          remarks: `Seeded ${stage} ${status} step`,
          token_jti: crypto.randomUUID(),
          decided_at: status === 'pending' ? null : dt(-idx),
          ...ts,
        }, t);
      };
      for (let i = 0; i < 6; i++) {
        const op = s1Outpasses[i % s1Outpasses.length];
        await addStep('outpass', op.id, op.student_id, 'parent', 1, stepStatuses[i % 4], i);
        await addStep('outpass', op.id, op.student_id, 'tutor', 2, stepStatuses[(i + 1) % 4], i + 1);
      }
      for (let i = 0; i < 3; i++) {
        const lv = seededLeaves[i % seededLeaves.length];
        await addStep('leave', lv.id, lv.student_id, 'parent', 1, 'approved', i);
        await addStep('leave', lv.id, lv.student_id, 'warden', 2, stepStatuses[i % 3], i);
      }
      for (let i = 0; i < 3; i++) {
        const rd = reductions[i % reductions.length];
        await addStep('reduction', rd.id, rd.student_id, 'tutor', 1, stepStatuses[i % 4], i);
        await addStep('reduction', rd.id, rd.student_id, 'admin', 2, stepStatuses[(i + 1) % 4], i);
      }
    }

    // -------------------------------------------------------------------------
    // 8. Exit Requests, Items, Documents, Versions, Notices, Preferences, College Policies
    // -------------------------------------------------------------------------
    const samplePolicy = (await q1('SELECT snapshot FROM tbl_exitrequests WHERE id = 12', {}, t))?.snapshot?.policy || {
      cap: 10, minimum: 3, monthly: 5, checkin: 'Either', checkout: 'Either',
    };
    const exitStatuses = ['Pending', 'Correction required', 'Ready for checkout', 'Currently outside', 'Overdue', 'Completed', 'Rejected', 'Cancelled', 'Pending', 'Completed'];
    const seededExits = [];
    if ((await count('tbl_exitrequests', t)) < 14) {
      for (let i = 0; i < 10; i++) {
        const st = exitStatuses[i];
        const sid = i < 3 ? s1 : i < 6 ? s2 : uniqueStudents[i % uniqueStudents.length];
        const eid = await ins('tbl_exitrequests', {
          student_id: sid,
          hostel_id: 2,
          college: i % 3 === 0 ? 'lapc' : 'nec',
          status: st,
          trip: json({
            depart: dt(i - 4, 8, 30).slice(0, 16).replace(' ', 'T'),
            returnAt: dt(i - 2, 17, 30).slice(0, 16).replace(' ', 'T'),
            purpose: ['Home visit', 'Medical', 'On Duty', 'Family Event'][i % 4],
            destination: ['Tirunelveli', 'Madurai', 'Chennai', 'Tuticorin'][i % 4],
            contact: '9655345097',
            reason: `Seeded exit request (${st}) #${i + 1}`,
          }),
          items: json([
            {
              name: 'Checkout',
              status: st === 'Correction required' ? 'Correction required' : st === 'Rejected' ? 'Rejected' : ['Ready for checkout', 'Currently outside', 'Overdue', 'Completed'].includes(st) ? 'Approved' : 'Pending',
              tasks: [
                { role: 'Tutor', stage: 1, done: ['Ready for checkout', 'Currently outside', 'Overdue', 'Completed'].includes(st) },
                { role: 'Warden', stage: 3, done: ['Ready for checkout', 'Currently outside', 'Overdue', 'Completed'].includes(st) },
              ],
              current: ['Ready for checkout', 'Currently outside', 'Overdue', 'Completed'].includes(st) ? [] : ['Tutor'],
              approvers: ['Ready for checkout', 'Currently outside', 'Overdue', 'Completed'].includes(st) ? 'No further approval' : 'Tutor',
              document: '',
              requirement: 'Required',
              documentVersion: 1,
            },
            {
              name: 'Gate pass',
              status: ['Ready for checkout', 'Currently outside', 'Overdue', 'Completed'].includes(st) ? 'Approved' : 'Pending',
              tasks: [
                { role: 'Warden', stage: 3, done: ['Ready for checkout', 'Currently outside', 'Overdue', 'Completed'].includes(st) },
              ],
              current: ['Ready for checkout', 'Currently outside', 'Overdue', 'Completed'].includes(st) ? [] : ['Warden'],
              approvers: ['Ready for checkout', 'Currently outside', 'Overdue', 'Completed'].includes(st) ? 'No further approval' : 'Warden',
              document: '',
              requirement: 'Required',
              documentVersion: 1,
            },
          ]),
          version: 3,
          snapshot: json({ policy: samplePolicy, student: { id: String(sid), dept: 'Computer Science and Engineering', batch: '2024' }, tutorDate: day(i), tutorRequired: true }),
          cancelledAt: st === 'Cancelled' ? dt(-1) : null,
          history: json([{ at: dt(-2), actor: 'System', note: `Created in status ${st}` }]),
          allowExtension: i % 2,
          campusPresence: st === 'Currently outside' ? json({ state: 'outside', at: dt(-1) }) : null,
          ...ts,
        }, t);
        seededExits.push({ id: eid, status: st });
        for (const itemName of ['Checkout', 'Gate pass']) {
          await ensure('tbl_exitrequestitems', ['request_id', 'item'], {
            request_id: eid,
            item: itemName,
            status: st === 'Pending' ? 'Pending' : st === 'Rejected' ? 'Rejected' : st === 'Correction required' ? 'Correction required' : 'Approved',
            ...ts,
          }, t);
        }
      }
    }
    const allExitIds = (await q('SELECT id FROM tbl_exitrequests ORDER BY id ASC', {}, t)).map((r) => r.id);
    for (let i = 0; i < Math.min(12, allExitIds.length); i++) {
      await ensure('tbl_exitdocuments', ['request_id', 'item'], {
        request_id: allExitIds[i],
        item: i % 2 === 0 ? 'Leave letter' : 'Gate pass',
        name: `exit-doc-${allExitIds[i]}.pdf`,
        content: PDF_BUF,
        ...ts,
      }, t);
      await ensure('tbl_exitdocumentversions', ['request_id', 'item', 'version'], {
        request_id: allExitIds[i],
        item: i % 2 === 0 ? 'Leave letter' : 'Gate pass',
        version: 1,
        name: `exit-doc-${allExitIds[i]}-v1.pdf`,
        content: PDF_BUF,
        ...ts,
      }, t);
    }

    // Exit notices, recipients, deliveries, preferences
    const noticeCategories = ['approval', 'movement', 'reminder', 'overdue', 'policy'];
    const noticePrios = ['normal', 'high', 'urgent'];
    const exitNoticeIds = [];
    for (let i = 0; i < 10; i++) {
      const ek = `seed-exit-notice-${i + 1}`;
      const existing = await q1('SELECT id FROM tbl_exit_notices WHERE event_key = :ek', { ek }, t);
      let nid = existing?.id;
      if (!nid) {
        nid = await ins('tbl_exit_notices', {
          sender_id: demoWarden.id,
          sender_name: demoWarden.username,
          request_id: allExitIds[i % allExitIds.length],
          event_key: ek,
          category: noticeCategories[i % 5],
          subject: `Exit Notice #${i + 1}: Request Update`,
          body: `Your exit request #${allExitIds[i % allExitIds.length]} has a status update.`,
          priority: noticePrios[i % 3],
          scheduled_at: dt(-i),
          expires_at: dt(14),
          file_name: i % 3 === 0 ? `notice-${i + 1}.pdf` : null,
          file_content: i % 3 === 0 ? PDF_BUF : null,
          ...ts,
        }, t);
      }
      exitNoticeIds.push(nid);
      const rcptUser = i < 3 ? s1 : i < 5 ? s2 : uniqueStudents[i % uniqueStudents.length];
      await ensure('tbl_exit_notice_recipients', ['notice_id', 'user_id'], {
        notice_id: nid, user_id: rcptUser, read_at: i % 2 === 0 ? dt(-1) : null, ...ts,
      }, t);
      await ensure('tbl_exit_notice_deliveries', ['notice_id', 'user_id', 'channel'], {
        notice_id: nid, user_id: rcptUser, channel: ['in_app', 'email', 'push'][i % 3],
        state: ['pending', 'sent', 'failed'][i % 3], due_at: dt(-i), ...ts,
      }, t);
    }

    for (const uid of [s1, s2, demoStudent.id, demoAdmin.id, demoWarden.id, demoParent.id, tutor1.id, tutor2.id, demoSecurity.id, demoMess.id, demoPrincipal.id, demoAssociate.id]) {
      await ensure('tbl_exit_notice_preferences', ['user_id'], {
        user_id: uid,
        preferences: json({ in_app: true, email: true, push: true, mutedCategories: [] }),
        ...ts,
      }, t);
    }

    for (let i = 0; i < 10; i++) {
      const college = i < 5 ? 'nec' : 'lapc';
      const rev = 10 + (i % 5);
      await ensure('tbl_college_exit_policies', ['college', 'revision'], {
        college,
        revision: rev,
        policy: json({ ...samplePolicy, revision: rev, college }),
        reason: `Seeded ${college.toUpperCase()} policy revision ${rev}`,
        actor_id: demoAdmin.id,
        actor_name: demoAdmin.username,
        createdAt: nowSql(),
      }, t);
    }

    // -------------------------------------------------------------------------
    // 9. Complaints for 24104085 & 24104116 + Complaint Events + GPS Sessions & Claims + Monthly Attendance Import
    // -------------------------------------------------------------------------
    const s1Comp = await ensure('tbl_complaint', ['student_id', 'subject'], {
      student_id: s1,
      subject: 'Ceiling fan speed regulator issue (24104085)',
      description: 'Regulator stays on full speed in room.',
      category: 'maintenance',
      priority: 'medium',
      status: 'in_progress',
      assigned_to: demoWarden.id,
      ...ts,
    }, t);
    const s2Comp = await ensure('tbl_complaint', ['student_id', 'subject'], {
      student_id: s2,
      subject: 'Drinking water purifier slow flow (24104116)',
      description: '2nd floor RO purifier fills slowly.',
      category: 'facility',
      priority: 'high',
      status: 'submitted',
      assigned_to: demoWarden.id,
      ...ts,
    }, t);
    if ((await count('tbl_complaint_events', t)) < 15) {
      const comps = [s1Comp, s2Comp, ...existingComplaints];
      const cStats = ['submitted', 'acknowledged', 'in_progress', 'resolved', 'reopened'];
      for (let i = 0; i < 15; i++) {
        await ins('tbl_complaint_events', {
          complaint_id: comps[i % comps.length].id,
          actor_id: i % 2 === 0 ? demoWarden.id : demoAdmin.id,
          status: cStats[i % 5],
          note: `Seeded complaint update #${i + 1}`,
          created_at: dt(-10 + i),
        }, t);
      }
    }

    const gpsSessions = [];
    const sessTypes = ['MORNING', 'EVENING', 'NIGHT'];
    for (let i = 0; i < 10; i++) {
      const d = day(-1 - i);
      const sess = sessTypes[i % 3];
      gpsSessions.push(await ensure('tbl_gps_attendance_session', ['hostel_id', 'attendance_date', 'session'], {
        hostel_id: 2,
        attendance_date: d,
        session: sess,
        start_time: `${d} ${sess === 'MORNING' ? '06:00:00' : sess === 'EVENING' ? '17:00:00' : '21:00:00'}`,
        end_time: `${d} ${sess === 'MORNING' ? '07:00:00' : sess === 'EVENING' ? '18:00:00' : '22:00:00'}`,
        is_active: i === 0 ? 1 : 0,
        geofence_lat: 9.1486,
        geofence_lng: 77.8321,
        geofence_radius_m: 150,
        created_by: demoWarden.id,
        closed_at: i === 0 ? null : `${d} 22:05:00`,
        ...ts,
      }, t));
    }
    for (let i = 0; i < 12; i++) {
      const gs = gpsSessions[i % gpsSessions.length];
      await ensure('tbl_gps_attendance_claim', ['session_id', 'user_id'], {
        session_id: gs.id,
        user_id: i < 2 ? s1 : i < 4 ? s2 : uniqueStudents[i % uniqueStudents.length],
        latitude: 9.1486 + i * 0.0001,
        longitude: 77.8321 + i * 0.0001,
        distance: 15 + i * 4.5,
        submitted_at: dt(-i),
        verified_by: i % 2 === 0 ? demoWarden.id : null,
      }, t);
    }

    if ((await count('tbl_monthlyattendanceimport', t)) < 10) {
      for (let i = 0; i < 10; i++) {
        await ins('tbl_monthlyattendanceimport', {
          hostel_id: 167,
          month: (i % 12) + 1,
          year: 2025,
          imported_by: demoAdmin.id,
          file_name: `attendance-demo-2025-${String(i + 1).padStart(2, '0')}.xlsx`,
          source_hash: sha256(`monthly-att-2025-${i + 1}`),
          row_count: 20,
          total_man_days: 540 + i * 5,
          records: json([{ roll: '24104085', days: 28 }, { roll: '24104116', days: 29 }]),
          ...ts,
        }, t);
      }
    }

    // -------------------------------------------------------------------------
    // 10. Historical Billing / Daily Rate Log / Snapshots / Admissions / Stock Reconstruction (on demo 167 / 82)
    // -------------------------------------------------------------------------
    for (let m = 1; m <= 12; m++) {
      await ensure('tbl_dailyratelog', ['hostel_id', 'month', 'year'], {
        hostel_id: 167, month: m, year: 2025,
        gross_expenses: 65000 + m * 1200,
        total_deductions: 4000 + m * 150,
        total_man_days: 560 + m * 4,
        daily_rate: Number(((61000 + m * 1050) / (560 + m * 4)).toFixed(2)),
        saved_by: demoMess.id,
        ...ts,
      }, t);
      await ensure('tbl_messbillingsnapshot', ['hostel_id', 'month', 'year'], {
        hostel_id: 167, month: m, year: 2025,
        payload: json({ seeded: true, month: m, year: 2025, calculation: { dailyRate: 112.5, totalManDays: 560 } }),
        ...ts,
      }, t);
      await ensure('tbl_historicalbilling', ['hostel_id', 'month', 'year'], {
        hostel_id: 167, month: m, year: 2025,
        source_hash: sha256(`hist-bill-167-2025-${m}`),
        payload: json({ seeded: true, hostel_id: 167, month: m, year: 2025 }),
        ...ts,
      }, t);
      await ensure('tbl_historicalmessinputs', ['inventory_id', 'month', 'year'], {
        inventory_id: 82, month: m, year: 2025,
        source_file: `demo-mess-inputs-2025-${String(m).padStart(2, '0')}.xlsx`,
        source_hash: sha256(`hist-input-82-2025-${m}`),
        total_man_days: 560 + m * 3,
        gross_expenses: 64000 + m * 1000,
        total_deductions: 3500 + m * 100,
        payload: json({ seeded: true, month: m, year: 2025 }),
        ...ts,
      }, t);
    }

    for (let i = 1; i <= 10; i++) {
      await ensure('tbl_stockreconstruction', ['inventory_id', 'as_of'], {
        inventory_id: 82,
        as_of: `2025-${String(i).padStart(2, '0')}-28`,
        source_hash: sha256(`stock-recon-82-2025-${i}`),
        payload: json({ seeded: true, items: 8, totalValue: 45000 + i * 1500 }),
        ...ts,
      }, t);
      await ensure('tbl_sourcestudentadmission', ['source_key'], {
        source_key: `seed-student-adm-2025-${i}`,
        payload: json({ roll: `DEMO-ADM-${i}`, name: `Seeded Student ${i}`, hostel_id: 167, batch: 2025 }),
        ...ts,
      }, t);
      await ensure('tbl_staffresidentadmission', ['source_key'], {
        source_key: `seed-staff-adm-2025-${i}`,
        payload: json({ name: `Seeded Staff Resident ${i}`, hostel_id: 2, department: 'CSE' }),
        ...ts,
      }, t);
    }

    // -------------------------------------------------------------------------
    // 11. Finance: Fees, Transactions, Additional Collection Types & Collections, Income Types, Concerns, Credit Tokens, Rebates, Tokens, Other Expenses
    // -------------------------------------------------------------------------
    const extraIncTypes = [
      'Guest Meals', 'Event Catering', 'Scrap Sale', 'Late Fee Income',
      'Mess Caution Deposit', 'Rebate Adjustment', 'Canteen Share', 'Staff Meal Coupon',
    ];
    for (const name of extraIncTypes) {
      await ensure('tbl_incometype', ['name'], { name, description: `${name} income category`, is_active: 1, ...ts }, t);
    }

    const concernNames = [
      'Hostel Store', 'Campus Canteen', 'Staff Quarters', 'Sports Complex',
      'National Symposium', 'Guest House', 'NSS Camp', 'Alumni Meet',
      'Workshop Catering', 'Placement Cell', 'Central Library', 'Principal Office',
    ];
    const concerns = [];
    for (const name of concernNames) {
      concerns.push(await ensure('tbl_concern', ['name'], { name, description: `Sister concern: ${name}`, is_active: 1, ...ts }, t));
    }

    const colTypes = [];
    const colTypeNames = [
      'Late Fee', 'Room Damage', 'Key Replacement', 'ID Card Reissue', 'Laundry Charge',
      'Wi-Fi Upgrade', 'Sports Kit', 'Event Pass', 'Electricity Excess', 'Water Excess',
      'Disciplinary Fine', 'Locker Fee',
    ];
    for (let i = 0; i < colTypeNames.length; i++) {
      colTypes.push(await ensure('tbl_additionalcollectiontype', ['name'], {
        name: colTypeNames[i], description: `${colTypeNames[i]} charge`, default_amount: 100 + i * 50, is_active: 1, ...ts,
      }, t));
    }

    if ((await count('tbl_additionalcollection', t)) < 12) {
      const cStat = ['pending', 'collected', 'waived'];
      for (let i = 0; i < 12; i++) {
        await ins('tbl_additionalcollection', {
          student_id: i < 2 ? s1 : i < 4 ? s2 : uniqueStudents[i % uniqueStudents.length],
          collection_type_id: colTypes[i % colTypes.length].id,
          amount: 150 + i * 50,
          reason: `Seeded ${colTypeNames[i % colTypeNames.length]} #${i + 1}`,
          collected_by: demoWarden.id,
          collection_date: dt(-i),
          status: cStat[i % 3],
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_fee', t)) < 15) {
      const fTypes = ['hostel', 'mess', 'maintenance', 'security', 'emi', 'other'];
      const fStats = ['pending', 'paid', 'overdue', 'waived'];
      const pMethods = ['cash', 'card', 'upi', 'bank_transfer', 'other'];
      for (let i = 0; i < 15; i++) {
        const st = fStats[i % 4];
        const sid = i < 4 ? s1 : i < 7 ? s2 : uniqueStudents[i % uniqueStudents.length];
        await ins('tbl_fee', {
          student_id: sid,
          enrollment_id: sid === s1 ? s1Enroll?.id : sid === s2 ? s2Enroll?.id : sid === demoStudent.id ? demoStudentEnroll.id : null,
          fee_type: fTypes[i % 6],
          amount: 1500 + (i % 5) * 1200,
          due_date: dt(st === 'overdue' ? -10 : 15),
          status: st,
          payment_date: st === 'paid' ? dt(-2) : null,
          payment_method: st === 'paid' ? pMethods[i % 5] : null,
          transaction_id: st === 'paid' ? `TXN-SEED-FEE-${i + 1}` : null,
          receipt_number: st === 'paid' ? `RCPT-SEED-${String(i + 1).padStart(4, '0')}` : null,
          emi_month: fTypes[i % 6] === 'emi' ? (i % 12) + 1 : null,
          collected_by: st === 'paid' ? demoAdmin.id : null,
          remarks: `Seeded ${fTypes[i % 6]} fee (${st})`,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_transaction', t)) < 15) {
      const tTypes = ['payment', 'refund', 'adjustment'];
      const pMethods = ['cash', 'card', 'online', 'upi', 'bank_transfer'];
      const tStats = ['pending', 'completed', 'failed', 'cancelled'];
      for (let i = 0; i < 15; i++) {
        await ins('tbl_transaction', {
          student_id: i < 3 ? s1 : i < 6 ? s2 : uniqueStudents[i % uniqueStudents.length],
          transaction_type: tTypes[i % 3],
          amount: 500 + i * 250,
          payment_method: pMethods[i % 5],
          reference_id: `REF-SEED-TXN-${String(i + 1).padStart(4, '0')}`,
          description: `Seeded ${tTypes[i % 3]} via ${pMethods[i % 5]}`,
          status: tStats[i % 4],
          processed_by: demoAdmin.id,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_rebate', t)) < 12) {
      const rTypes = ['mess', 'hostel', 'facility', 'other'];
      const rStats = ['pending', 'approved', 'rejected'];
      for (let i = 0; i < 12; i++) {
        const st = rStats[i % 3];
        await ins('tbl_rebate', {
          student_id: i < 2 ? s1 : i < 4 ? s2 : uniqueStudents[i % uniqueStudents.length],
          rebate_type: rTypes[i % 4],
          amount: 250 + i * 75,
          reason: `Seeded ${rTypes[i % 4]} rebate (${st}) #${i + 1}`,
          from_date: dt(-15 + i),
          to_date: dt(-12 + i),
          approved_by: st === 'pending' ? null : demoAdmin.id,
          status: st,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_token', t)) < 12) {
      const mTypes = ['breakfast', 'lunch', 'dinner', 'snacks'];
      const tokStats = ['active', 'used', 'expired'];
      for (let i = 0; i < 12; i++) {
        const st = tokStats[i % 3];
        await ins('tbl_token', {
          student_id: i < 3 ? s1 : i < 6 ? s2 : uniqueStudents[i % uniqueStudents.length],
          token_date: day(st === 'expired' ? -3 : st === 'used' ? -1 : 1),
          meal_type: mTypes[i % 4],
          status: st,
          used_at: st === 'used' ? dt(-1, 13, 0) : null,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_credittoken', t)) < 12) {
      for (let i = 0; i < 12; i++) {
        await ins('tbl_credittoken', {
          hostel_id: 2,
          concern_id: concerns[i % concerns.length].id,
          amount: 120 + i * 40,
          date: day(-i),
          recorded_by: demoMess.id,
          inventory_id: 10,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_otherexpense', t)) < 12) {
      for (let i = 0; i < 12; i++) {
        await ins('tbl_otherexpense', {
          hostel_id: i < 8 ? 2 : 167,
          expense_type_id: expenseTypes[i % expenseTypes.length].id,
          amount: 600 + i * 180,
          description: `Seeded miscellaneous hostel expense #${i + 1}`,
          expense_date: dt(-i),
          approved_by: demoAdmin.id,
          ...ts,
        }, t);
      }
    }

    // -------------------------------------------------------------------------
    // 12. Mess: Special Food Items, Food Orders, Recipes, Menus, Schedules, Weekly Plans, Consumption
    // -------------------------------------------------------------------------
    const specialFoods = [];
    const specialSpecs = [
      ['Chicken Biryani', 110, 'Non-Veg', 'lunch', 3],
      ['Egg Parotta', 65, 'Non-Veg', 'dinner', 5],
      ['Gobi Manchurian', 75, 'Veg', 'snacks', 2],
      ['Paneer Butter Masala', 95, 'Veg', 'dinner', 4],
      ['Chicken 65', 90, 'Non-Veg', 'snacks', 6],
      ['Mushroom Fried Rice', 80, 'Veg', 'lunch', 1],
      ['Masala Dosa', 50, 'Veg', 'breakfast', 2],
      ['Gulab Jamun (2 pcs)', 35, 'Sweet', 'dinner', 0],
      ['Fresh Mango Juice', 45, 'Beverage', 'snacks', 4],
      ['Poori Chana', 55, 'Veg', 'breakfast', 5],
      ['Mutton Kothu', 140, 'Non-Veg', 'dinner', 6],
      ['Veg Pulav & Raitha', 70, 'Veg', 'lunch', 3],
    ];
    for (let i = 0; i < specialSpecs.length; i++) {
      const [name, price, cat, meal, wday] = specialSpecs[i];
      specialFoods.push(await ensure('tbl_specialfooditem', ['name'], {
        name,
        description: `Hostel special: ${name}`,
        price,
        preparation_time_minutes: 20 + (i % 4) * 5,
        is_available: i === 10 ? 0 : 1,
        category: cat,
        image_url: null,
        expiry_time: dt(7 + i, 20, 0),
        weekly_day: wday,
        order_deadline_time: '19:00',
        meal_type: meal,
        max_quantity_per_student: 2,
        ...ts,
      }, t));
    }

    if ((await count('tbl_foodorder', t)) < 12) {
      const foStats = ['pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled'];
      const payStats = ['pending', 'paid', 'refunded'];
      for (let i = 0; i < 12; i++) {
        const sf = specialFoods[i % specialFoods.length];
        const qty = (i % 2) + 1;
        const oid = await ins('tbl_foodorder', {
          student_id: i < 3 ? s1 : i < 6 ? s2 : uniqueStudents[i % uniqueStudents.length],
          hostel_id: 2,
          order_date: dt(-i, 12, 0),
          requested_time: dt(-i, 19, 30),
          total_amount: sf.price * qty,
          status: foStats[i % 6],
          payment_status: payStats[i % 3],
          notes: `Seeded special order #${i + 1}`,
          order_source: i % 2 === 0 ? 'mobile' : 'web',
          ...ts,
        }, t);
        await ins('tbl_foodorderitem', {
          food_order_id: oid,
          food_item_id: sf.id,
          quantity: qty,
          unit_price: sf.price,
          subtotal: sf.price * qty,
          special_instructions: i % 3 === 0 ? 'Less spicy' : null,
          food_name_snapshot: sf.name,
          category_snapshot: sf.category,
          meal_type_snapshot: sf.meal_type,
          ...ts,
        }, t);
      }
    }

    const recipes = [];
    const recipeNames = [
      'Idli & Sambar', 'Ven Pongal', 'Poori Masala', 'South Indian Meals',
      'Lemon Rice', 'Tomato Rice', 'Chicken Gravy', 'Chapathi & Dal',
      'Upma & Chutney', 'Curd Rice', 'Veg Kurma', 'Evening Bajji & Tea',
    ];
    for (let i = 0; i < recipeNames.length; i++) {
      const rec = await ensure('tbl_recipe', ['name'], {
        hostel_id: 2, name: recipeNames[i], description: `Standard mess recipe for ${recipeNames[i]}`, inventory_id: 10, ...ts,
      }, t);
      recipes.push(rec);
    }
    if ((await count('tbl_recipeitem', t)) < 12) {
      for (let i = 0; i < 16; i++) {
        const it = items[i % items.length];
        await ins('tbl_recipeitem', {
          recipe_id: recipes[i % recipes.length].id,
          item_id: it.id,
          quantity_per_serving: Number((0.02 + (i % 5) * 0.015).toFixed(4)),
          unit_id: it.unit_id,
        }, t);
      }
    }

    const menus = [];
    const menuMeals = ['breakfast', 'lunch', 'snacks', 'dinner'];
    if ((await count('tbl_menu', t)) < 12) {
      for (let i = 0; i < 12; i++) {
        const mid = await ins('tbl_menu', {
          hostel_id: 2,
          name: `${recipeNames[i]} Menu`,
          meal_type: menuMeals[i % 4],
          date: dt(-6 + i, 8, 0),
          description: `Planned ${menuMeals[i % 4]} menu #${i + 1}`,
          estimated_servings: 250 + (i % 4) * 50,
          preparation_time: 60 + (i % 3) * 15,
          inventory_id: 10,
          ...ts,
        }, t);
        menus.push({ id: mid, meal_type: menuMeals[i % 4] });
        const it = items[i % items.length];
        await ins('tbl_menu_item', {
          menu_id: mid,
          item_id: it.id,
          quantity: 12 + i * 1.5,
          unit_id: it.unit_id,
          preparation_notes: `Clean & measure for ${recipeNames[i]}`,
          ...ts,
        }, t);
      }
    } else {
      menus.push(...(await q('SELECT id, meal_type FROM tbl_menu ORDER BY id ASC LIMIT 12', {}, t)));
    }

    if ((await count('tbl_menuschedule', t)) < 12) {
      const msStats = ['scheduled', 'served', 'cancelled'];
      for (let i = 0; i < 12; i++) {
        await ins('tbl_menuschedule', {
          hostel_id: 2,
          menu_id: menus[i % menus.length].id,
          scheduled_date: day(-4 + i),
          meal_time: menuMeals[i % 4],
          status: msStats[i % 3],
          estimated_servings: 300,
          total_cost: 9500 + i * 400,
          cost_per_serving: Number(((9500 + i * 400) / 300).toFixed(2)),
          inventory_id: 10,
          ...ts,
        }, t);
      }
    }

    if ((await count('weekly_menu_plans', t)) < 10) {
      for (let i = 0; i < 10; i++) {
        await ins('weekly_menu_plans', {
          hostel_id: i < 6 ? 2 : 167,
          name: `Week ${i + 1} ${i % 3 === 0 ? 'Special' : 'Regular'} Plan`,
          kind: i % 3 === 0 ? 'temporary' : 'regular',
          effective_from: day(-30 + i * 7),
          effective_to: i % 3 === 0 ? day(-24 + i * 7) : null,
          default_count: 320,
          slots: json(sampleMenuCfg.slots),
          meals: json({ mon: { breakfast: 'Idli', lunch: 'Meals', snacks: 'Tea', dinner: 'Chapathi' } }),
          created_by: demoMess.id,
          inventory_id: i < 6 ? 10 : 82,
          ...ts,
        }, t);
      }
    }

    if ((await count('planned_daily_meals', t)) < 12) {
      const pdmStats = ['planned', 'served', 'skipped'];
      for (let i = 0; i < 12; i++) {
        await ins('planned_daily_meals', {
          hostel_id: 2,
          date: day(-6 + i),
          slot_key: menuMeals[i % 4],
          snapshot: json({ menu: recipeNames[i % recipeNames.length], servings: 300 }),
          status: pdmStats[i % 3],
          revision: 1,
          actual_consumption: pdmStats[i % 3] === 'served' ? json([{ item_id: items[0].id, qty: 18 }]) : null,
          total_cost: pdmStats[i % 3] === 'served' ? 4200 + i * 150 : null,
          recorded_by: demoMess.id,
          inventory_id: 10,
          ...ts,
        }, t);
      }
    }

    if ((await count('menu_planning_changes', t)) < 12) {
      const actions = ['plan_created', 'meal_updated', 'meal_served', 'slot_overridden', 'settings_updated'];
      for (let i = 0; i < 12; i++) {
        await ins('menu_planning_changes', {
          hostel_id: 2,
          actor_id: demoMess.id,
          actor_name: demoMess.username,
          action: actions[i % actions.length],
          reason: `Seeded menu planning audit #${i + 1}`,
          details: json({ slot: menuMeals[i % 4], day: day(-i) }),
          inventory_id: 10,
          ...ts,
        }, t);
      }
    }

    for (let i = 0; i < 12; i++) {
      await ensure('tbl_inventorymealentry', ['inventory_id', 'date', 'meal_type'], {
        inventory_id: 82,
        date: day(-i),
        meal_type: menuMeals[i % 4],
        recorded_by: demoMess.id,
        ...ts,
      }, t);
    }

    // Daily consumption, logs, returns, special consumption, monthly consumption
    const consIds = [];
    if ((await count('tbl_dailyconsumption', t)) < 12) {
      const cMeals = ['breakfast', 'lunch', 'dinner', 'snacks', 'daily_total'];
      for (let i = 0; i < 12; i++) {
        const it = items[i % items.length];
        const qty = Number((2 + i * 0.5).toFixed(2));
        const cid = await ins('tbl_dailyconsumption', {
          hostel_id: 2,
          item_id: it.id,
          consumption_date: day(-i),
          quantity_consumed: qty,
          unit: it.unit_id,
          meal_type: cMeals[i % 5],
          recorded_by: demoMess.id,
          total_cost: Number((qty * 110).toFixed(2)),
          inventory_id: 10,
          ...ts,
        }, t);
        consIds.push({ id: cid, item_id: it.id, unit_id: it.unit_id, meal_type: cMeals[i % 5] });
      }
    } else {
      consIds.push(...(await q('SELECT id, item_id, unit AS unit_id, meal_type FROM tbl_dailyconsumption ORDER BY id ASC LIMIT 12', {}, t)));
    }

    if ((await count('tbl_consumptionlog', t)) < 12 && batches.length) {
      for (let i = 0; i < 12; i++) {
        const c = consIds[i % consIds.length];
        const b = batches[i % batches.length];
        await ins('tbl_consumptionlog', {
          daily_consumption_id: c.id,
          batch_id: b.id,
          quantity_consumed: 1.5,
          cost: 165,
          meal_type: c.meal_type,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_dailyconsumptionreturn', t)) < 10) {
      for (let i = 0; i < 10; i++) {
        await ins('tbl_dailyconsumptionreturn', {
          daily_consumption_id: consIds[i % consIds.length].id,
          returned_by: demoMess.id,
          quantity_returned: 0.5,
          return_date: day(-i),
          reason: `Unused kitchen stock return #${i + 1}`,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_specialconsumption', t)) < 10) {
      for (let i = 0; i < 10; i++) {
        const scid = await ins('tbl_specialconsumption', {
          hostel_id: 2,
          name: `Special Event Feast #${i + 1}`,
          description: 'Cultural / festival special cooking consumption',
          consumption_date: day(-i * 3),
          recorded_by: demoMess.id,
          total_cost: 3500 + i * 250,
          inventory_id: 10,
          ...ts,
        }, t);
        const c = consIds[i % consIds.length];
        await ins('tbl_specialconsumptionitem', {
          special_consumption_id: scid,
          item_id: c.item_id,
          daily_consumption_id: c.id,
          quantity_consumed: 5 + i,
          unit_id: c.unit_id,
          cost: 550 + i * 50,
        }, t);
      }
    }

    for (let m = 1; m <= 10; m++) {
      await ensure('tbl_monthlyconsumption', ['inventory_id', 'period_start', 'scope_key'], {
        inventory_id: 82,
        hostel_id: 167,
        scope_key: `hostel:167`,
        period_start: `2025-${String(m).padStart(2, '0')}-01`,
        items: json([{ item_id: items[0].id, name: items[0].name, qty: 40 + m, cost: 4800 + m * 120 }]),
        total_cost: 42000 + m * 1300,
        recorded_by: demoMess.id,
        ...ts,
      }, t);
    }

    // -------------------------------------------------------------------------
    // 13. Inventory Categories, Restock Plans, Purchase Orders, Supplier Bills
    // -------------------------------------------------------------------------
    const extraCats = [
      'Grains & Rice', 'Spices & Masala', 'Edible Oils', 'Dairy & Milk', 'Fresh Vegetables',
      'Meat & Poultry', 'Beverages & Tea', 'Bakery & Snacks', 'Cleaning Supplies', 'Packaging & Disposables',
    ];
    for (const name of extraCats) {
      await ensure('tbl_itemcategory', ['name'], { name, description: `${name} inventory category`, ...ts }, t);
    }

    if ((await count('tbl_restockplan', t)) < 12) {
      for (let i = 0; i < 12; i++) {
        await ins('tbl_restockplan', {
          hostel_id: 2,
          item_id: items[i % items.length].id,
          month: (i % 12) + 1,
          year: 2026,
          quantity_needed: 15 + i * 2.5,
          last_consumed_at: day(-i - 1),
          is_cleared: i % 3 === 0 ? 1 : 0,
          cleared_at: i % 3 === 0 ? dt(-1) : null,
          inventory_id: 10,
          ...ts,
        }, t);
      }
    }

    // -------------------------------------------------------------------------
    // 14. Full Procurement Suite (Suppliers -> Profiles -> Banks -> Periods -> Requests -> Rounds -> Quotes -> Awards -> Orders -> Dispatches -> Receipts -> Adjustments -> Attachments -> Invoices -> Credits -> Payments -> Allocations -> Feedback)
    // -------------------------------------------------------------------------
    const supTypes = ['groceries', 'vegetables', 'dairy', 'meat', 'other'];
    const onbStatuses = ['active', 'active', 'active', 'active', 'active', 'pending_profile', 'to_verify', 'needs_changes', 'inactive', 'active'];
    const seededSuppliers = [];

    // First ensure demoSupplierUser has a supplier profile/store/seller/account
    const allSupSpecs = [
      { name: 'Demo Supplier Co', user: demoSupplierUser, type: 'groceries', status: 'active', code: 'SUP-DEMO-00' },
      ...Array.from({ length: 9 }, (_, i) => ({
        name: `Seed Vendor ${i + 1} Traders`,
        user: null,
        email: `seed.supplier${i + 1}@hosteldemo.invalid`,
        type: supTypes[i % 5],
        status: onbStatuses[i],
        code: `SUP-SEED-${String(i + 1).padStart(2, '0')}`,
      })),
    ];

    for (let i = 0; i < allSupSpecs.length; i++) {
      const sp = allSupSpecs[i];
      const u = sp.user || await ensureUser({ username: sp.name, email: sp.email, roleName: 'supplier' });
      const sup = await ensure('tbl_supplier', ['name'], {
        name: sp.name,
        contact_person: `Manager ${i + 1}`,
        phone: `94430001${String(i).padStart(2, '0')}`,
        email: u.email,
        address: `${10 + i} Market Road, Kovilpatti, TN`,
        supplier_type: sp.type,
        is_active: sp.status === 'inactive' ? 0 : 1,
        ...ts,
      }, t);
      const store = await ensure('tbl_store', ['name'], {
        name: sp.name,
        address: `${10 + i} Market Road, Kovilpatti`,
        contact_number: `94430001${String(i).padStart(2, '0')}`,
        is_active: sp.status === 'inactive' ? 0 : 1,
        ...ts,
      }, t);
      await ensure('tbl_procurement_seller', ['supplier_id'], {
        supplier_id: sup.id, store_id: store.id, verified_by: demoAdmin.id, createdAt: nowSql(),
      }, t);
      await ensure('tbl_procurement_account', ['user_id', 'supplier_id'], { user_id: u.id, supplier_id: sup.id }, t);
      await ensure('tbl_procurement_supplier_profile', ['supplier_id'], {
        supplier_id: sup.id,
        code: sp.code,
        legal_name: sp.name,
        owner_name: `Owner ${i + 1}`,
        contact_email: u.email,
        contact_phone: `94430001${String(i).padStart(2, '0')}`,
        email_verified_at: dt(-20),
        phone_verified_at: dt(-20),
        gst: `33SEEDV${String(1000 + i)}F1Z${i % 10}`,
        pan: `ABCPV${String(1000 + i)}K`,
        registration_no: `REG-TN-${202600 + i}`,
        license_no: `FSSAI-1242600000${i}`,
        website: `https://vendor${i + 1}.example.invalid`,
        address_line1: `${10 + i} Market Road`,
        city: 'Kovilpatti',
        state: 'Tamil Nadu',
        pin: '628501',
        country: 'India',
        delivery_area: 'Kovilpatti & NEC Campus',
        delivery_time: '24 hours',
        minimum_order: 2000,
        payment_terms: 'Net 15 days',
        onboarding_status: sp.status,
        review_note: sp.status === 'needs_changes' ? 'Please re-upload valid GST certificate.' : null,
        owner_user_id: u.id,
        submitted_at: dt(-15),
        activated_at: sp.status === 'active' ? dt(-10) : null,
        ...ts,
      }, t);
      const acctNo = `300011112222${String(i).padStart(4, '0')}`;
      await ensure('tbl_procurement_supplier_bank', ['supplier_id'], {
        supplier_id: sup.id,
        bank_name: ['State Bank of India', 'Canara Bank', 'Indian Bank', 'HDFC Bank'][i % 4],
        holder: sp.name,
        ifsc: ['SBIN0001234', 'CNRB0005678', 'IDIB0009012', 'HDFC0003456'][i % 4],
        upi: `seedvendor${i + 1}@upi`,
        account_enc: encryptSecret(acctNo),
        account_last4: acctNo.slice(-4),
        updated_by: demoAdmin.id,
        ...ts,
      }, t);
      await ensure('tbl_procurement_supplier_inventory', ['supplier_id', 'inventory_id'], {
        supplier_id: sup.id, inventory_id: 82,
      }, t);
      seededSuppliers.push({ id: sup.id, name: sp.name, store_id: store.id, user_id: u.id });
    }

    // Legacy Purchase Orders & Supplier Bills (using seeded suppliers)
    const legacyPos = [];
    if ((await count('tbl_purchaseorder', t)) < 12) {
      const poStats = ['draft', 'sent', 'confirmed', 'delivered', 'cancelled'];
      for (let i = 0; i < 12; i++) {
        const it = items[i % items.length];
        const qty = 20 + i * 5;
        const unitPrice = 85 + i * 6;
        const total = qty * unitPrice;
        const poid = await ins('tbl_purchaseorder', {
          hostel_id: 2,
          supplier_id: seededSuppliers[i % seededSuppliers.length].id,
          order_date: dt(-15 + i),
          expected_delivery: dt(-10 + i),
          total_amount: total,
          status: poStats[i % 5],
          created_by: demoMess.id,
          ...ts,
        }, t);
        await ins('tbl_purchaseorderitem', {
          purchase_order_id: poid, item_id: it.id, quantity: qty, unit_price: unitPrice, total_price: total, ...ts,
        }, t);
        legacyPos.push({ id: poid, supplier_id: seededSuppliers[i % seededSuppliers.length].id, total, item_id: it.id, qty, unitPrice });
      }
    }
    if ((await count('tbl_supplierbill', t)) < 12 && legacyPos.length) {
      const sbStats = ['pending', 'paid', 'overdue', 'cancelled'];
      for (let i = 0; i < legacyPos.length; i++) {
        const po = legacyPos[i];
        const st = sbStats[i % 4];
        const sbid = await ins('tbl_supplierbill', {
          supplier_id: po.supplier_id,
          hostel_id: 2,
          purchase_order_id: po.id,
          bill_number: `SB-SEED-2026-${String(i + 1).padStart(3, '0')}`,
          bill_date: dt(-10 + i),
          total_amount: po.total,
          due_date: dt(st === 'overdue' ? -5 : 15),
          status: st,
          payment_date: st === 'paid' ? dt(-2) : null,
          ...ts,
        }, t);
        await ins('tbl_supplierbillitem', {
          supplier_bill_id: sbid, item_id: po.item_id, quantity: po.qty, unit_price: po.unitPrice, total_price: po.total, ...ts,
        }, t);
      }
    }

    // Procurement Registrations (10)
    for (let i = 1; i <= 10; i++) {
      await ensure('tbl_procurement_registration', ['email'], {
        email: `pending.reg${i}@hosteldemo.invalid`,
        payload: json({ legal_name: `Pending Vendor ${i}`, owner_name: `Applicant ${i}`, phone: `98000010${String(i).padStart(2, '0')}` }),
        code_hash: sha256(`otp-${i}`),
        expires_at: dt(2),
        attempts: i % 3,
        createdAt: nowSql(),
      }, t);
    }

    // Procurement notification preferences (12)
    for (const uid of [demoAdmin.id, demoMess.id, demoWarden.id, demoSupplierUser.id, ...seededSuppliers.slice(0, 8).map((s) => s.user_id)]) {
      await ensure('tbl_procurement_notification_preference', ['user_id'], {
        user_id: uid,
        preferences: json({ email: true, in_app: true, sms: false }),
        ...ts,
      }, t);
    }

    // Procurement Periods (10 extra -> 11 total)
    const procPeriods = [];
    for (let m = 1; m <= 10; m++) {
      const targetMonth = `2026-${String(m).padStart(2, '0')}-01`;
      const pName = `Seed Period ${targetMonth}`;
      const existing = await q1('SELECT id FROM tbl_procurement_period WHERE name = :pName LIMIT 1', { pName }, t);
      let pid = existing?.id;
      if (!pid) {
        pid = await ins('tbl_procurement_period', {
          inventory_id: 82,
          name: pName,
          target_month: targetMonth,
          opens_at: `2026-${String(m).padStart(2, '0')}-01 00:00:00`,
          closes_at: `2026-${String(m).padStart(2, '0')}-10 23:59:59`,
          enabled: m >= 9 ? 1 : 0,
          instructions: `Submit monthly requirements for ${targetMonth}`,
          created_by: demoAdmin.id,
          ...ts,
        }, t);
      }
      procPeriods.push({ id: pid, target_month: targetMonth });
    }

    // Procurement Requests (12), Request Lines (12+), Decisions (10)
    const reqStatuses = ['draft', 'submitted', 'returned', 'approved', 'rejected', 'withdrawn', 'approved', 'approved', 'approved', 'approved', 'approved', 'approved'];
    const procReqs = [];
    for (let i = 0; i < 12; i++) {
      const code = `PR-SEED-2026-${String(i + 1).padStart(3, '0')}`;
      const existing = await q1('SELECT id FROM tbl_procurement_request WHERE code = :code AND revision = 1 LIMIT 1', { code }, t);
      let rid = existing?.id;
      const it = items[i % items.length];
      if (!rid) {
        rid = await ins('tbl_procurement_request', {
          code, revision: 1, inventory_id: 82, period_id: procPeriods[i % procPeriods.length].id,
          requested_by: demoMess.id, status: reqStatuses[i],
          remarks: `Seeded procurement request (${reqStatuses[i]})`,
          submitted_at: reqStatuses[i] === 'draft' ? null : dt(-20 + i),
          submission_key: `seed-pr-key-${i + 1}`,
          payload_hash: sha256(code),
          ...ts,
        }, t);
      }
      const rl = await ensure('tbl_procurement_request_line', ['request_id', 'item_id'], {
        request_id: rid, item_id: it.id, unit_id: it.unit_id, item_name: it.name, unit: 'Unit',
        specification: 'Standard food grade', quantity: 50 + i * 10, estimated_unit_price: 90 + i * 5,
        remarks: `Line for ${code}`, ...ts,
      }, t);
      if (i >= 2) {
        const decVal = reqStatuses[i] === 'returned' ? 'returned' : reqStatuses[i] === 'rejected' ? 'rejected' : reqStatuses[i] === 'withdrawn' ? 'withdrawn' : 'approved';
        await ensure('tbl_procurement_decision', ['request_id'], {
          request_id: rid, decision: decVal, decided_by: demoAdmin.id,
          remarks: `Decision: ${decVal}`, createdAt: nowSql(),
        }, t);
      }
      procReqs.push({ id: rid, line_id: rl.id, item: it, qty: 50 + i * 10, rate: 90 + i * 5 });
    }

    // Procurement Rounds (12), Round Requests, Lines, Allocations, Invitations, Quotes, Quote Lines, Rejections
    // Awards (10), Orders (10), Dispatches (10), Receipts (10), Adjustments (10), Attachments (10), Invoices (10), Decisions (10), Credits (10), Payments (10), Allocations (10)
    const roundStatuses = ['draft', 'published', 'awarded', 'awarded', 'awarded', 'awarded', 'awarded', 'awarded', 'awarded', 'awarded', 'awarded', 'cancelled'];
    let awardedCount = 0;
    for (let i = 0; i < 12; i++) {
      const rCode = `RND-SEED-2026-${String(i + 1).padStart(3, '0')}`;
      const pr = procReqs[i];
      const sup = seededSuppliers[i % seededSuppliers.length];
      let rnd = await q1('SELECT id FROM tbl_procurement_round WHERE code = :rCode LIMIT 1', { rCode }, t);
      if (!rnd) {
        const id = await ins('tbl_procurement_round', {
          code: rCode,
          target_month: procPeriods[i % procPeriods.length].target_month,
          status: roundStatuses[i],
          opens_at: dt(-25 + i),
          closes_at: dt(5 + i),
          instructions: `Submit competitive quotes for ${rCode}`,
          created_by: demoAdmin.id,
          publication_version: 1,
          cancellation_reason: roundStatuses[i] === 'cancelled' ? 'Merged into next cycle' : null,
          ...ts,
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
        round_line_id: rl.id, request_line_id: pr.line_id, inventory_id: 82, quantity: pr.qty, ...ts,
      }, t);
      await ensure('tbl_procurement_invitation', ['round_id', 'supplier_id'], {
        round_id: rnd.id, supplier_id: sup.id, sent_at: dt(-15), ...ts,
      }, t);

      const qCode = `QT-SEED-2026-${String(i + 1).padStart(3, '0')}`;
      const qRow = await ensure('tbl_procurement_quote', ['round_id', 'supplier_id', 'revision'], {
        round_id: rnd.id, supplier_id: sup.id, code: qCode, revision: 1,
        status: i === 0 ? 'draft' : 'submitted',
        submitted_at: i === 0 ? null : dt(-12 + i),
        submitted_by: sup.user_id,
        delivery_days: 3 + (i % 4),
        freight: 250,
        freight_basis: i % 2 === 0 ? 'per_order' : 'per_delivery',
        terms: 'Net 15 days from delivery',
        submission_key: `seed-qt-key-${i + 1}`,
        payload_hash: sha256(qCode),
        ...ts,
      }, t);
      const ql = await ensure('tbl_procurement_quote_line', ['quote_id', 'round_line_id'], {
        quote_id: qRow.id, round_line_id: rl.id,
        availability: ['available', 'partial', 'unavailable'][i % 3 === 2 && roundStatuses[i] !== 'awarded' ? 2 : i % 2],
        quantity: pr.qty, unit_rate: pr.rate, remarks: 'Best wholesale quote', ...ts,
      }, t);

      // Quote rejections (10)
      if (i < 10) {
        const existsRej = await q1('SELECT quote_id FROM tbl_procurement_quote_rejection WHERE quote_id = :qid LIMIT 1', { qid: qRow.id }, t);
        if (!existsRej) {
          await ins('tbl_procurement_quote_rejection', {
            quote_id: qRow.id, rejected_by: demoAdmin.id, reason: `Revision requested during review #${i + 1}`, createdAt: nowSql(),
          }, t);
        }
      }

      // Awards -> Orders -> Dispatches -> Receipts -> Adjustments -> Attachments -> Invoices -> Credits -> Payments (10 awarded)
      if (roundStatuses[i] === 'awarded' || (awardedCount < 10 && i >= 10)) {
        awardedCount++;
        const n = awardedCount;
        const total = Number((pr.qty * pr.rate).toFixed(2));
        const aw = await ensure('tbl_procurement_award', ['round_id'], {
          round_id: rnd.id, awarded_by: demoAdmin.id, publication_version: 1,
          rationale: `Lowest qualified quote for ${rCode}`,
          submission_key: `seed-aw-key-${n}`, payload_hash: sha256(`aw-${n}`), total, ...ts,
        }, t);
        const awl = await ensure('tbl_procurement_award_line', ['award_id', 'allocation_id', 'quote_line_id'], {
          award_id: aw.id, allocation_id: alloc.id, quote_line_id: ql.id,
          supplier_id: sup.id, inventory_id: 82, quantity: pr.qty, unit_rate: pr.rate, ...ts,
        }, t);
        const poCode = `PO-SEED-2026-${String(n).padStart(3, '0')}`;
        const ord = await ensure('tbl_procurement_order', ['code'], {
          code: poCode, award_id: aw.id, supplier_id: sup.id, store_id: sup.store_id, inventory_id: 82,
          supplier_name: sup.name, inventory_name: 'Sample Inventory (Demo)',
          delivery_days: 3, expected_at: dt(3), terms: 'Net 15 days',
          freight: 250, freight_basis: 'per_order', goods_total: total, total: total + 250,
          issued_by: demoAdmin.id, ...ts,
        }, t);
        const ordl = await ensure('tbl_procurement_order_line', ['award_line_id'], {
          order_id: ord.id, award_line_id: awl.id, item_id: pr.item.id, unit_id: pr.item.unit_id,
          item_name: pr.item.name, unit: 'Unit', specification: 'Grade A',
          quantity: pr.qty, unit_rate: pr.rate, amount: total, cancelled_quantity: 0, ...ts,
        }, t);
        const dsp = await ensure('tbl_procurement_dispatch', ['submission_key'], {
          order_id: ord.id, actor_id: sup.user_id, reference: `DSP-SEED-${n}`,
          vehicle: `TN-69-AB-${1000 + n}`, expected_at: dt(1), dispatched_at: dt(-2),
          submission_key: `seed-dsp-key-${n}`, payload_hash: sha256(`dsp-${n}`), ...ts,
        }, t);
        await ensure('tbl_procurement_dispatch_line', ['dispatch_id', 'order_line_id'], {
          dispatch_id: dsp.id, order_line_id: ordl.id, quantity: pr.qty, ...ts,
        }, t);
        const rcpCode = `GRN-SEED-2026-${String(n).padStart(3, '0')}`;
        const rcp = await ensure('tbl_procurement_receipt', ['code'], {
          code: rcpCode, order_id: ord.id, inventory_id: 82, received_by: demoMess.id,
          received_at: dt(-1), remarks: 'Goods inspected on arrival', rating: (n % 5) + 1,
          submission_key: `seed-rcp-key-${n}`, payload_hash: sha256(rcpCode), ...ts,
        }, t);
        const rcpl = await ensure('tbl_procurement_receipt_line', ['receipt_id', 'order_line_id'], {
          receipt_id: rcp.id, order_line_id: ordl.id,
          delivered_quantity: pr.qty, accepted_quantity: pr.qty - 2, refused_quantity: 2,
          refusal_reason: 'Minor damaged packaging', unit_rate: pr.rate,
          batch_id: batches[n % batches.length]?.id || null, transaction_id: null,
          shortage_quantity: 0, shortage_reason: null, ...ts,
        }, t);
        const invTxId = await ins('tbl_inventorytransaction', {
          hostel_id: 167, item_id: pr.item.id, store_id: sup.store_id,
          transaction_date: day(-1), quantity: 2, unit: 'Unit', unit_price: pr.rate,
          transaction_type: 'purchase',
          notes: `Seeded procurement receipt adjustment #${n} (${rcpCode})`,
          recorded_by: demoMess.id, inventory_id: 82, ...ts,
        }, t);
        const adj = await ensure('tbl_procurement_receipt_adjustment', ['submission_key'], {
          receipt_line_id: rcpl.id, kind: n % 2 === 0 ? 'return' : 'correction',
          quantity: 2, reason: 'Damaged pack adjustment', actor_id: demoMess.id,
          transaction_id: invTxId, submission_key: `seed-adj-key-${n}`, payload_hash: sha256(`adj-${n}`), ...ts,
        }, t);
        const attDigest = sha256(`grn-pdf-${n}`);
        await ensure('tbl_procurement_receipt_attachment', ['receipt_id', 'digest'], {
          receipt_id: rcp.id, uploaded_by: demoMess.id, filename: `grn-${n}.pdf`,
          mime_type: 'application/pdf', size: PDF_BUF.length, digest: attDigest, content: PDF_BUF, ...ts,
        }, t);

        const invStatus = ['to_match', 'held', 'approved', 'voided'][n % 4];
        const taxable = Number(((pr.qty - 2) * pr.rate).toFixed(2));
        const tax = Number((taxable * 0.05).toFixed(2));
        const invTotal = Number((taxable + tax + 250).toFixed(2));
        const invoice = await ensure('tbl_procurement_invoice', ['submission_key'], {
          order_id: ord.id, supplier_id: sup.id, invoice_number: `INV-SEED-2026-${String(n).padStart(3, '0')}`,
          invoice_date: day(-1), currency: 'INR',
          supplier_snapshot: json({ name: sup.name }), buyer_snapshot: json({ name: 'NEC Hostel Mess' }),
          subtotal: taxable, tax, freight: 250, freight_tax: 0, rounding: 0, total: invTotal,
          status: invStatus,
          hold_note: invStatus === 'held' ? 'Checking weight slip' : null,
          decision_note: invStatus === 'approved' ? 'Matched with GRN' : invStatus === 'voided' ? 'Duplicate upload' : null,
          created_by: sup.user_id,
          decided_by: invStatus === 'to_match' ? null : demoAdmin.id,
          decided_at: invStatus === 'to_match' ? null : dt(0),
          submission_key: `seed-inv-key-${n}`, payload_hash: sha256(`inv-${n}`), ...ts,
        }, t);
        const invl = await ensure('tbl_procurement_invoice_line', ['invoice_id', 'receipt_line_id'], {
          invoice_id: invoice.id, receipt_line_id: rcpl.id, item_name: pr.item.name, unit: 'Unit',
          quantity: pr.qty - 2, order_rate: pr.rate, invoice_rate: pr.rate,
          taxable, tax_rate: 5, tax, total: Number((taxable + tax).toFixed(2)), ...ts,
        }, t);
        const toStatus = ['held', 'approved', 'voided'][n % 3];
        if (!(await q1('SELECT id FROM tbl_procurement_invoice_decision WHERE invoice_id = :iid LIMIT 1', { iid: invoice.id }, t))) {
          await ins('tbl_procurement_invoice_decision', {
            invoice_id: invoice.id, actor_id: demoAdmin.id, from_status: 'to_match', to_status: toStatus,
            note: `Invoice ${toStatus} review`, decided_at: dt(0), createdAt: nowSql(),
          }, t);
        }
        await ensure('tbl_procurement_finance_credit', ['submission_key'], {
          invoice_line_id: invl.id, adjustment_id: adj.id, document_number: `CN-SEED-2026-${String(n).padStart(3, '0')}`,
          document_date: day(0), quantity: 2, amount: Number((2 * pr.rate).toFixed(2)),
          reason: 'Credit note for refused packs', actor_id: demoAdmin.id,
          submission_key: `seed-cn-key-${n}`, payload_hash: sha256(`cn-${n}`), ...ts,
        }, t);
        const pay = await ensure('tbl_procurement_payment', ['submission_key'], {
          order_id: ord.id, supplier_id: sup.id, code: `PAY-SEED-2026-${String(n).padStart(3, '0')}`,
          payment_date: day(0), amount: invTotal,
          mode: ['bank_transfer', 'upi', 'cheque', 'cash'][n % 4],
          reference: `UTR-SEED-2026-${String(n).padStart(4, '0')}`,
          remarks: `Settled for ${poCode}`, actor_id: demoAdmin.id,
          kind: n === 10 ? 'refund' : 'payment',
          submission_key: `seed-pay-key-${n}`, payload_hash: sha256(`pay-${n}`), ...ts,
        }, t);
        await ensure('tbl_procurement_payment_allocation', ['submission_key'], {
          payment_id: pay.id, invoice_id: invoice.id, amount: invTotal, actor_id: demoAdmin.id,
          submission_key: `seed-pa-key-${n}`, payload_hash: sha256(`pa-${n}`), ...ts,
        }, t);
      }
    }

    if ((await count('tbl_procurement_pilot_feedback', t)) < 12) {
      const fbRoles = ['admin', 'mess', 'supplier', 'warden'];
      for (let i = 0; i < 12; i++) {
        await ins('tbl_procurement_pilot_feedback', {
          user_id: [demoAdmin.id, demoMess.id, demoSupplierUser.id, demoWarden.id][i % 4],
          role: fbRoles[i % 4],
          page: ['/procurement/requests', '/procurement/rounds', '/procurement/orders', '/procurement/receipts'][i % 4],
          record_reference: `PR-SEED-2026-${String(i + 1).padStart(3, '0')}`,
          message: `Seeded usability feedback #${i + 1}: workflow is clear and responsive.`,
          createdAt: nowSql(),
        }, t);
      }
    }

    // -------------------------------------------------------------------------
    // 15. System / Security / Device Tokens / Activity Reversals & Deliveries / Permission History
    // -------------------------------------------------------------------------
    for (let i = 0; i < 10; i++) {
      const tok = `seed-fcm-device-token-${i + 1}`;
      await ensure('tbl_userdevicetoken', ['token_hash'], {
        user_id: [s1, s2, demoStudent.id, demoWarden.id, demoParent.id, tutor1.id, tutor2.id, demoSecurity.id, demoMess.id, demoAdmin.id][i],
        token: tok,
        token_hash: sha256(tok),
        platform: ['android', 'ios', 'web'][i % 3],
        device_id: `seed-dev-${i + 1}`,
        last_seen_at: dt(-i),
        ...ts,
      }, t);
    }

    if ((await count('tbl_activitydelivery', t)) < 12 && existingOps.length) {
      for (let i = 0; i < 11; i++) {
        await ins('tbl_activitydelivery', {
          operation_id: existingOps[i % existingOps.length].id,
          channel: i % 3 === 0 ? 'push' : 'email',
          recipient: i % 2 === 0 ? 'demo.warden@hosteldemo.invalid' : 'demo.admin@hosteldemo.invalid',
          subject: `Activity alert #${i + 1}`,
          status: i % 4 === 0 ? 'failed' : 'sent',
          createdAt: nowSql(),
        }, t);
      }
    }
    if ((await count('tbl_activityreversal', t)) < 10 && existingOps.length >= 2) {
      for (let i = 0; i < 10; i++) {
        await ins('tbl_activityreversal', {
          operation_id: existingOps[i % existingOps.length].id,
          reversal_id: crypto.randomUUID(),
          reason: `Seeded audit reversal #${i + 1}`,
          createdAt: nowSql(),
        }, t);
      }
    }

    for (let i = 0; i < 7; i++) {
      await ensure('tbl_permissionhistory', ['revision'], {
        revision: 100 + i,
        actor_id: demoAdmin.id,
        actor_name: demoAdmin.username,
        reason: `Seeded RBAC audit entry #${i + 1}`,
        changes: json({ role: ['warden', 'mess', 'tutor', 'security'][i % 4], action: 'view', changed: true }),
        createdAt: nowSql(),
      }, t);
    }

    if ((await count('password_resets', t)) < 10) {
      for (let i = 0; i < 10; i++) {
        await ins('password_resets', {
          userId: uniqueStudents[i % uniqueStudents.length],
          otpHash: sha256(`dummy-otp-${i}`),
          expiresAt: dt(-1), // expired so never usable
          attempts: i % 3,
          tokenHash: sha256(`dummy-reset-token-${i}`),
          passwordHash,
          ...ts,
        }, t);
      }
    }

    if ((await count('tbl_googlelogingrant', t)) < 10) {
      for (let i = 0; i < 10; i++) {
        await ins('tbl_googlelogingrant', {
          code_hash: sha256(`dummy-google-code-${i}`),
          challenge: sha256(`dummy-challenge-${i}`),
          user_id: uniqueStudents[i % uniqueStudents.length],
          credential: sha256(`dummy-cred-${i}`),
          expires_at: dt(-1), // expired
        }, t);
      }
    }

    await t.commit();
    console.log('\n=== SEED COMPLETED SUCCESSFULLY ===');
    console.log(`Password for all demo accounts: ${DEMO_PASSWORD}`);
    console.log('Role logins:');
    for (const l of createdLogins) {
      console.log(`  [${l.role}] ${l.email} (userId=${l.id}, ${l.existed ? 'existing' : 'created'})`);
    }
  } catch (err) {
    await t.rollback();
    console.error('SEED FAILED — rolled back:', err.message);
    if (err.parent?.sqlMessage) console.error('SQL ERROR:', err.parent.sqlMessage, '\nSQL:', err.parent.sql);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
}

run();
