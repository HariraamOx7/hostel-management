import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Op, QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { Role, Store, Supplier, User } from '../models/index.js';
import {
  ProcurementSeller, ProcurementSupplierBank, ProcurementSupplierEvent, ProcurementSupplierProfile,
} from '../models/procurement.js';
import { normalizeEmail, passwordError, validEmail } from './passwordSecurity.js';

const fail = (status, message, extra) => { throw Object.assign(new Error(message), { status, ...extra }); };
const OPEN_STATUSES = ['pending_profile', 'to_verify', 'needs_changes'];

// ---- Account numbers are stored encrypted. ----------------------------------------------------
const dataKey = () => createHash('sha256').update(process.env.PROCUREMENT_DATA_KEY || process.env.JWT_SECRET || '').digest();
export function encryptSecret(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', dataKey(), iv);
  const body = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}
export function decryptSecret(stored) {
  const raw = Buffer.from(stored, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', dataKey(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

// ---- Fields and validation. -------------------------------------------------------------------
const text = (max = 255) => value => value.length > max ? `Use at most ${max} characters.` : null;
const pattern = (regex, message) => value => regex.test(value) ? null : message;
export const phoneDigits = value => String(value ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');

export const PROFILE_FIELDS = {
  legal_name: { label: 'Business name', section: 'business', required: true, restricted: true, check: text(255) },
  owner_name: { label: 'Contact person', section: 'business', required: true, check: text(150) },
  contact_phone: { label: 'Mobile number', section: 'business', required: true, normalize: phoneDigits,
    check: pattern(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number.') },
  website: { label: 'Website', section: 'business', check: text(255) },
  address_line1: { label: 'Street and area', section: 'address', required: true, check: text(255) },
  address_line2: { label: 'Address line 2', section: 'address', check: text(255) },
  city: { label: 'City', section: 'address', required: true, check: text(100) },
  state: { label: 'State', section: 'address', required: true, check: text(100) },
  pin: { label: 'PIN code', section: 'address', required: true, check: pattern(/^\d{6}$/, 'Enter a 6-digit PIN code.') },
  country: { label: 'Country', section: 'address', required: true, check: text(100) },
  gst: { label: 'GST number', section: 'tax', required: true, restricted: true, normalize: value => value.toUpperCase(),
    check: pattern(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Enter a valid 15-character GST number.') },
  pan: { label: 'PAN', section: 'tax', restricted: true, normalize: value => value.toUpperCase(),
    check: pattern(/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid 10-character PAN.') },
  registration_no: { label: 'Registration number', section: 'tax', restricted: true, check: text(100) },
  license_no: { label: 'Trade or FSSAI licence', section: 'tax', check: text(100) },
  delivery_area: { label: 'Delivery area', section: 'delivery', required: true, check: text(255) },
  delivery_time: { label: 'Delivery time', section: 'delivery', check: text(100) },
  minimum_order: { label: 'Minimum order', section: 'delivery', normalize: value => value.replace(/,/g, ''),
    check: value => Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) < 1e12 ? null : 'Enter an amount of zero or more.' },
  payment_terms: { label: 'Payment terms', section: 'delivery', check: text(255) },
};
export const BANK_FIELDS = {
  bank_name: { label: 'Bank name', required: true, check: text(150) },
  holder: { label: 'Account holder', required: true, check: text(150) },
  account_number: { label: 'Account number', required: true, normalize: value => value.replace(/\s/g, ''),
    check: pattern(/^\d{6,20}$/, 'Enter the account number using 6 to 20 digits.') },
  ifsc: { label: 'IFSC', required: true, normalize: value => value.toUpperCase(),
    check: pattern(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC.') },
  upi: { label: 'UPI ID', check: text(100) },
};
export const SECTION_LABELS = { business: 'Business', address: 'Address', tax: 'Tax and registration', banking: 'Banking', delivery: 'Delivery and terms' };

// Returns { values, errors } for the fields present in `input`. A blank value clears the field.
function clean(specs, input, only = null) {
  const values = {}; const errors = {};
  for (const [name, spec] of Object.entries(specs)) {
    if (!Object.hasOwn(input ?? {}, name) || (only && !only.includes(name))) continue;
    let value = input[name];
    value = value == null ? '' : String(value).trim();
    if (!value) { if (spec.required) errors[name] = `${spec.label} is required.`; values[name] = null; continue; }
    if (spec.normalize) value = spec.normalize(value);
    const problem = spec.check?.(value);
    if (problem) errors[name] = problem; else values[name] = value;
  }
  return { values, errors };
}
const invalid = errors => fail(400, Object.values(errors)[0], { errors });

function completion(profile, bank) {
  const sections = {};
  for (const key of Object.keys(SECTION_LABELS)) sections[key] = { key, label: SECTION_LABELS[key], missing: [] };
  for (const [name, spec] of Object.entries(PROFILE_FIELDS)) {
    if (spec.required && !profile?.[name]) sections[spec.section].missing.push(spec.label);
  }
  for (const [name, spec] of Object.entries(BANK_FIELDS)) {
    const have = name === 'account_number' ? bank?.account_enc : bank?.[name];
    if (spec.required && !have) sections.banking.missing.push(spec.label);
  }
  const list = Object.values(sections).map(section => ({ ...section, complete: section.missing.length === 0 }));
  return { sections: list, complete: list.every(section => section.complete) };
}

const record = async (supplierId, actor, action, detail, transaction) =>
  ProcurementSupplierEvent.create({ supplier_id: supplierId, actor_id: actor ?? null, action, detail: detail ?? null }, { transaction });
const codeFor = supplierId => 'SUP-' + String(supplierId).padStart(4, '0');
const duplicate = error => error.name === 'SequelizeUniqueConstraintError'
  ? fail(409, 'This GST number is already registered to another supplier.') : (() => { throw error; })();

function profileView(profile, bank) {
  const plain = profile.get ? profile.get({ plain: true }) : profile;
  const fields = Object.fromEntries(Object.keys(PROFILE_FIELDS).map(name => [name, plain[name] ?? null]));
  const status = completion(plain, bank);
  return {
    supplier_id: plain.supplier_id, code: plain.code, status: plain.onboarding_status, review_note: plain.review_note,
    contact_email: plain.contact_email, email_verified: Boolean(plain.email_verified_at), phone_verified: Boolean(plain.phone_verified_at),
    fields, restricted: Object.keys(PROFILE_FIELDS).filter(name => PROFILE_FIELDS[name].restricted),
    bank: bank ? { bank_name: bank.bank_name, holder: bank.holder, ifsc: bank.ifsc, upi: bank.upi,
      account_masked: bank.account_last4 ? '••••' + bank.account_last4 : null } : {},
    sections: status.sections, complete: status.complete,
    submitted_at: plain.submitted_at, activated_at: plain.activated_at,
  };
}

// ---- The signed-in supplier. ------------------------------------------------------------------
export async function signInState(userId) {
  try {
    const profile = await ProcurementSupplierProfile.findOne({ where: { owner_user_id: userId }, attributes: ['onboarding_status', 'code'] });
    return profile ? { status: profile.onboarding_status, code: profile.code } : null;
  } catch { return null; } // Tables are absent until the 3A migration runs.
}
export async function canSignIn(userId) {
  const state = await signInState(userId);
  return Boolean(state && OPEN_STATUSES.includes(state.status));
}

async function ownProfile(userId, options = {}) {
  const profile = await ProcurementSupplierProfile.findOne({ where: { owner_user_id: userId }, ...options });
  if (!profile) fail(404, 'No supplier profile is linked to this account.');
  return profile;
}

export async function getOwnProfile(userId) {
  const profile = await ownProfile(userId);
  return profileView(profile, await ProcurementSupplierBank.findByPk(profile.supplier_id));
}

export async function updateOwnProfile(userId, input) {
  return sequelize.transaction(async transaction => {
    const profile = await ownProfile(userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (profile.onboarding_status === 'to_verify') fail(409, 'Your details are being reviewed. You can edit them again if changes are requested.');
    if (profile.onboarding_status === 'inactive') fail(403, 'This supplier account is inactive. Contact the college.');
    const active = profile.onboarding_status === 'active';
    const { values, errors } = clean(PROFILE_FIELDS, input?.fields ?? input);
    if (Object.keys(errors).length) invalid(errors);
    const locked = Object.keys(values).filter(name => PROFILE_FIELDS[name].restricted && active && values[name] !== profile[name]);
    if (locked.length) fail(403, `${PROFILE_FIELDS[locked[0]].label} can only be changed by the college.`, { fields: locked });
    const changed = Object.keys(values).filter(name => values[name] !== profile[name]);
    try { if (changed.length) await profile.update(values, { transaction }); } catch (error) { duplicate(error); }
    let bank = await ProcurementSupplierBank.findByPk(profile.supplier_id, { transaction, lock: transaction.LOCK.UPDATE });
    if (input?.bank && typeof input.bank === 'object') {
      const { values: bankValues, errors: bankErrors } = clean(BANK_FIELDS, input.bank);
      if (Object.keys(bankErrors).length) invalid(bankErrors);
      const { account_number, ...rest } = bankValues;
      const patch = { ...rest, updated_by: userId };
      if (account_number) { patch.account_enc = encryptSecret(account_number); patch.account_last4 = account_number.slice(-4); }
      else if (Object.hasOwn(bankValues, 'account_number')) { patch.account_enc = null; patch.account_last4 = null; }
      bank = bank ? await bank.update(patch, { transaction }) : await ProcurementSupplierBank.create({ supplier_id: profile.supplier_id, ...patch }, { transaction });
      changed.push(...Object.keys(bankValues).map(name => 'bank.' + name));
    }
    if (changed.length) await record(profile.supplier_id, userId, 'profile_updated', { fields: changed }, transaction);
    await profile.reload({ transaction });
    return profileView(profile, bank);
  });
}

export async function submitOwnProfile(userId) {
  return sequelize.transaction(async transaction => {
    const profile = await ownProfile(userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!['pending_profile', 'needs_changes'].includes(profile.onboarding_status)) fail(409, 'This profile cannot be submitted in its current state.');
    const bank = await ProcurementSupplierBank.findByPk(profile.supplier_id, { transaction });
    const status = completion(profile, bank);
    if (!status.complete) {
      const first = status.sections.find(section => !section.complete);
      fail(400, `Complete ${first.label}: ${first.missing.join(', ')}.`, { sections: status.sections });
    }
    await profile.update({ onboarding_status: 'to_verify', submitted_at: new Date(), review_note: null }, { transaction });
    await record(profile.supplier_id, userId, 'submitted', null, transaction);
    return profileView(profile, bank);
  });
}

// ---- Admin directory. -------------------------------------------------------------------------
const STATUS_SQL = "COALESCE(p.onboarding_status, 'pending_profile')";

export async function listSuppliers({ status, q } = {}) {
  const search = String(q ?? '').trim();
  const where = [];
  const replacements = {};
  if (search) {
    where.push(`(COALESCE(p.legal_name, s.name) LIKE :q OR COALESCE(p.owner_name, s.contact_person) LIKE :q OR p.gst LIKE :q
      OR COALESCE(p.code, '') LIKE :q OR COALESCE(p.contact_email, s.email) LIKE :q OR COALESCE(p.contact_phone, s.phone) LIKE :q)`);
    replacements.q = `%${search.replace(/[%_\\]/g, '\\$&')}%`;
  }
  const from = `FROM tbl_supplier s
    LEFT JOIN tbl_procurement_supplier_profile p ON p.supplier_id = s.id
    LEFT JOIN tbl_procurement_seller sl ON sl.supplier_id = s.id`;
  const filter = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const counts = await sequelize.query(`SELECT ${STATUS_SQL} AS status, COUNT(*) AS count ${from} ${filter} GROUP BY ${STATUS_SQL}`,
    { replacements, type: QueryTypes.SELECT });
  const suppliers = await sequelize.query(`
    SELECT s.id, COALESCE(p.code, CONCAT('SUP-', LPAD(s.id, 4, '0'))) AS code, COALESCE(p.legal_name, s.name) AS name,
      COALESCE(p.owner_name, s.contact_person) AS owner, COALESCE(p.contact_phone, s.phone) AS phone,
      COALESCE(p.contact_email, s.email) AS email, p.gst, ${STATUS_SQL} AS status, p.supplier_id IS NULL AS legacy,
      sl.store_id AS seller_store_id, p.submitted_at,
      (SELECT COUNT(*) FROM tbl_procurement_supplier_inventory si WHERE si.supplier_id = s.id) AS inventories
    ${from} ${filter}${status ? (filter ? ' AND ' : ' WHERE ') + `${STATUS_SQL} = :status` : ''}
    ORDER BY (${STATUS_SQL} = 'to_verify') DESC, name LIMIT 500`,
    { replacements: { ...replacements, status }, type: QueryTypes.SELECT });
  const byStatus = Object.fromEntries(counts.map(row => [row.status, Number(row.count)]));
  return { suppliers: suppliers.map(row => ({ ...row, legacy: Boolean(Number(row.legacy)), inventories: Number(row.inventories) })), counts: byStatus };
}

async function loadSupplier(id, options = {}) {
  const supplier = await Supplier.findByPk(id, options);
  if (!supplier) fail(404, 'Supplier not found.');
  return supplier;
}

async function checklist(supplier, profile, bank) {
  const seller = await ProcurementSeller.findByPk(supplier.id);
  const [{ count }] = await sequelize.query('SELECT COUNT(*) AS count FROM tbl_procurement_supplier_inventory WHERE supplier_id = :id',
    { replacements: { id: supplier.id }, type: QueryTypes.SELECT });
  const owner = profile?.owner_user_id ? await User.findByPk(profile.owner_user_id, { attributes: ['userId', 'userName', 'userMail', 'status'] }) : null;
  const status = completion(profile, bank);
  const items = [
    { key: 'email', label: 'Contact verified', ok: Boolean(profile?.email_verified_at), section: 'business' },
    { key: 'profile', label: 'Profile complete', ok: status.complete, section: 'business' },
    { key: 'seller', label: 'Seller record linked', ok: Boolean(seller), section: 'seller' },
    { key: 'inventory', label: 'Inventory assigned', ok: Number(count) > 0, section: 'inventories' },
    { key: 'account', label: 'Account registered', ok: Boolean(owner && owner.status), section: 'accounts' },
  ];
  return { items, ready: items.every(item => item.ok), seller, inventoryCount: Number(count), owner, sections: status.sections };
}

export async function getSupplier(id) {
  const supplier = await loadSupplier(id);
  const profile = await ProcurementSupplierProfile.findByPk(id);
  const bank = await ProcurementSupplierBank.findByPk(id);
  const check = await checklist(supplier, profile, bank);
  const store = check.seller ? await Store.findByPk(check.seller.store_id, { attributes: ['id', 'name', 'address', 'contact_number', 'is_active'] }) : null;
  const inventories = await sequelize.query(`SELECT i.id, i.name FROM tbl_procurement_supplier_inventory si
    JOIN tbl_inventory i ON i.id = si.inventory_id WHERE si.supplier_id = :id ORDER BY i.name`, { replacements: { id }, type: QueryTypes.SELECT });
  const events = await sequelize.query(`SELECT e.id, e.action, e.detail, e.createdAt AS at, u.username AS actor
    FROM tbl_procurement_supplier_event e LEFT JOIN tbl_users u ON u.id = e.actor_id
    WHERE e.supplier_id = :id ORDER BY e.id DESC LIMIT 50`, { replacements: { id }, type: QueryTypes.SELECT });
  const base = profile ? profileView(profile, bank) : {
    supplier_id: supplier.id, code: codeFor(supplier.id), status: 'pending_profile', review_note: null, legacy: true,
    contact_email: supplier.email, email_verified: false, phone_verified: false,
    fields: { ...Object.fromEntries(Object.keys(PROFILE_FIELDS).map(name => [name, null])), legal_name: supplier.name,
      owner_name: supplier.contact_person, contact_phone: supplier.phone ? phoneDigits(supplier.phone) : null },
    restricted: [], bank: {}, sections: check.sections, complete: false,
  };
  return {
    ...base, name: supplier.name, active: Boolean(supplier.is_active), legacy: !profile,
    checklist: check.items, ready: check.ready,
    seller: store && { store_id: store.id, name: store.name, address: store.address, contact_number: store.contact_number },
    inventories, accounts: check.owner ? [{ user_id: check.owner.userId, name: check.owner.userName, username: check.owner.userName, email: check.owner.userMail, active: Boolean(check.owner.status) }] : [],
    events,
  };
}

function profileDefaults(supplier) {
  return {
    supplier_id: supplier.id, code: codeFor(supplier.id), legal_name: supplier.name, owner_name: supplier.contact_person,
    contact_email: supplier.email, contact_phone: supplier.phone ? phoneDigits(supplier.phone) || null : null,
  };
}

export async function createSupplier(actor, input) {
  const { values, errors } = clean(PROFILE_FIELDS, input);
  const legacyId = input?.supplier_id == null ? null : Number(input.supplier_id);
  if (legacyId == null && !values.legal_name) errors.legal_name = errors.legal_name || 'Business name is required.';
  const email = input?.contact_email ? normalizeEmail(input.contact_email) : null;
  if (email && !validEmail(email)) errors.contact_email = 'Enter a valid email address.';
  if (Object.keys(errors).length) invalid(errors);
  return sequelize.transaction(async transaction => {
    let supplier;
    if (legacyId != null) {
      supplier = await loadSupplier(legacyId, { transaction, lock: transaction.LOCK.UPDATE });
      if (await ProcurementSupplierProfile.findByPk(supplier.id, { transaction })) fail(409, 'This supplier already has a profile.');
    } else {
      supplier = await Supplier.create({ name: values.legal_name, contact_person: values.owner_name, phone: values.contact_phone,
        email, supplier_type: 'other', is_active: false }, { transaction });
    }
    try {
      await ProcurementSupplierProfile.create({ ...profileDefaults(supplier), ...(email ? { contact_email: email } : {}), ...values }, { transaction });
    } catch (error) { duplicate(error); }
    await record(supplier.id, actor, legacyId != null ? 'profile_created' : 'created', null, transaction);
    return { id: supplier.id };
  });
}

export async function updateSupplier(id, actor, input) {
  const { values, errors } = clean(PROFILE_FIELDS, input?.fields ?? input);
  if (Object.keys(errors).length) invalid(errors);
  return sequelize.transaction(async transaction => {
    const supplier = await loadSupplier(id, { transaction, lock: transaction.LOCK.UPDATE });
    let profile = await ProcurementSupplierProfile.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    try {
      if (!profile) profile = await ProcurementSupplierProfile.create({ ...profileDefaults(supplier), ...values }, { transaction });
      else await profile.update(values, { transaction });
    } catch (error) { duplicate(error); }
    const sync = {};
    if (values.legal_name) sync.name = values.legal_name;
    if (values.owner_name) sync.contact_person = values.owner_name;
    if (values.contact_phone) sync.phone = values.contact_phone;
    if (Object.keys(sync).length) await supplier.update(sync, { transaction });
    await record(id, actor, 'edited', { fields: Object.keys(values) }, transaction);
    return { id };
  });
}

// ---- Seller link and inventory assignment. ----------------------------------------------------
const tokens = value => new Set(String(value ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
  .filter(word => word.length > 2 && !['the', 'and', 'sri', 'shri', 'shree', 'new', 'traders', 'stores', 'store', 'enterprises', 'pvt', 'ltd'].includes(word)));

export async function sellerCandidates(id) {
  const supplier = await loadSupplier(id);
  const profile = await ProcurementSupplierProfile.findByPk(id);
  return matchSellers(profile?.legal_name || supplier.name, profile?.contact_phone || supplier.phone);
}

// Existing seller records with a similar name or the same phone, best match first.
async function matchSellers(name, contactPhone, transaction) {
  const stores = await sequelize.query(`SELECT st.id, st.name, st.address, st.contact_number,
      (SELECT COUNT(*) FROM tbl_inventorytransaction t WHERE t.store_id = st.id) AS purchases
    FROM tbl_store st WHERE st.is_active = 1
      AND NOT EXISTS (SELECT 1 FROM tbl_procurement_seller sl WHERE sl.store_id = st.id)`, { type: QueryTypes.SELECT, transaction });
  const wanted = tokens(name);
  const phone = phoneDigits(contactPhone);
  return stores.map(store => {
    const overlap = [...tokens(store.name)].filter(word => wanted.has(word)).length;
    const samePhone = phone.length === 10 && phoneDigits(store.contact_number) === phone;
    return { ...store, purchases: Number(store.purchases), same_phone: samePhone, score: overlap * 2 + (samePhone ? 5 : 0) };
  }).filter(store => store.score > 0).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 8);
}

export const linkSeller = (id, actor, input) => sequelize.transaction(transaction => linkSellerIn(transaction, id, actor, input));
async function linkSellerIn(transaction, id, actor, input) {
  const supplier = await loadSupplier(id, { transaction, lock: transaction.LOCK.UPDATE });
  const profile = await ProcurementSupplierProfile.findByPk(id, { transaction });
  if (!profile) fail(409, 'Create the supplier profile first.');
  if (await ProcurementSeller.findByPk(id, { transaction })) fail(409, 'This supplier is already linked to a seller record.');
  let store;
  if (input?.create === true) {
    const address = [profile.address_line1, profile.address_line2, profile.city, profile.state, profile.pin].filter(Boolean).join(', ');
    store = await Store.create({ name: profile.legal_name || supplier.name, address: address || null,
      contact_number: profile.contact_phone || null, is_active: true }, { transaction });
  } else {
    if (input?.confirmed !== true) fail(400, 'Confirm that these are the same business.');
    store = await Store.findByPk(Number(input?.store_id), { transaction, lock: transaction.LOCK.UPDATE });
    if (!store || !store.is_active) fail(404, 'Seller record not found or inactive.');
    if (await ProcurementSeller.findOne({ where: { store_id: store.id }, transaction })) fail(409, 'That seller record is linked to another supplier.');
  }
  await ProcurementSeller.create({ supplier_id: id, store_id: store.id, verified_by: actor }, { transaction });
  await record(id, actor, 'seller_linked', { store_id: store.id, created: input?.create === true }, transaction);
  return { store_id: store.id };
}

export const setInventories = (id, actor, input) => sequelize.transaction(transaction => setInventoriesIn(transaction, id, actor, input));
async function setInventoriesIn(transaction, id, actor, input) {
  const ids = [...new Set((Array.isArray(input?.inventory_ids) ? input.inventory_ids : []).map(Number))];
  if (ids.some(value => !Number.isSafeInteger(value) || value < 1)) fail(400, 'Choose valid inventories.');
  await loadSupplier(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!await ProcurementSeller.findByPk(id, { transaction })) fail(409, 'Link a seller record before assigning inventories.');
  if (ids.length) {
    const found = await sequelize.query('SELECT id FROM tbl_inventory WHERE id IN (:ids)', { replacements: { ids }, type: QueryTypes.SELECT, transaction });
    if (found.length !== ids.length) fail(400, 'One or more inventories do not exist.');
  }
  const before = (await sequelize.query('SELECT inventory_id FROM tbl_procurement_supplier_inventory WHERE supplier_id = :id',
    { replacements: { id }, type: QueryTypes.SELECT, transaction })).map(row => row.inventory_id);
  await sequelize.query('DELETE FROM tbl_procurement_supplier_inventory WHERE supplier_id = :id', { replacements: { id }, transaction });
  for (const inventory of ids) {
    await sequelize.query('INSERT INTO tbl_procurement_supplier_inventory (supplier_id, inventory_id) VALUES (:id, :inventory)',
      { replacements: { id, inventory }, transaction });
  }
  await record(id, actor, 'inventories_assigned', { before, after: ids }, transaction);
  return { inventory_ids: ids };
}

// ---- Review decisions. ------------------------------------------------------------------------
export async function activate(id, actor) {
  return sequelize.transaction(async transaction => {
    const supplier = await loadSupplier(id, { transaction, lock: transaction.LOCK.UPDATE });
    const profile = await ProcurementSupplierProfile.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!profile) fail(409, 'Create the supplier profile first.');
    if (!['to_verify', 'inactive'].includes(profile.onboarding_status)) fail(409, 'Only a supplier waiting for verification, or an inactive one, can be activated.');
    const bank = await ProcurementSupplierBank.findByPk(id, { transaction });
    const check = await checklist(supplier, profile, bank);
    const blockers = check.items.filter(item => !item.ok).map(item => item.label);
    if (blockers.length) fail(409, `Not ready to activate: ${blockers.join(', ')}.`, { blockers });
    await supplier.update({ is_active: true }, { transaction });
    const address = [profile.address_line1, profile.address_line2, profile.city, profile.state, profile.pin].filter(Boolean).join(', ');
    await Store.update({ address }, { where: { id: check.seller.store_id, address: null }, transaction });
    await profile.update({ onboarding_status: 'active', activated_at: new Date(), review_note: null }, { transaction });
    await sequelize.query('INSERT IGNORE INTO tbl_procurement_account (user_id, supplier_id) VALUES (:user, :id)',
      { replacements: { user: profile.owner_user_id, id }, transaction });
    await record(id, actor, 'activated', null, transaction);
    return { id, status: 'active' };
  });
}

export async function deactivate(id, actor, reason) {
  const note = String(reason ?? '').trim();
  if (!note) fail(400, 'Enter a reason.');
  return sequelize.transaction(async transaction => {
    const supplier = await loadSupplier(id, { transaction, lock: transaction.LOCK.UPDATE });
    const profile = await ProcurementSupplierProfile.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!profile || profile.onboarding_status === 'inactive') fail(409, 'This supplier is not active.');
    await supplier.update({ is_active: false }, { transaction });
    await profile.update({ onboarding_status: 'inactive', review_note: note }, { transaction });
    await record(id, actor, 'deactivated', { reason: note }, transaction);
    return { id, status: 'inactive' };
  });
}

export async function returnForChanges(id, actor, reason) {
  const note = String(reason ?? '').trim();
  if (!note) fail(400, 'Enter what needs to change.');
  return sequelize.transaction(async transaction => {
    const profile = await ProcurementSupplierProfile.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!profile || profile.onboarding_status !== 'to_verify') fail(409, 'Only a profile waiting for verification can be returned.');
    await profile.update({ onboarding_status: 'needs_changes', review_note: note }, { transaction });
    await record(id, actor, 'returned', { reason: note }, transaction);
    return { id, status: 'needs_changes' };
  });
}

// Admin creates the supplier's sign-in with a default password. The supplier must replace it at first sign-in.
// The password is never emailed; the administrator hands it over.
let sendInvite = async ({ to, name, username }) => {
  const { sendEmail } = await import('../utils/emailUtils.js');
  const steps = `Sign in with the username ${username}, or this email address, and the temporary password the college gave you. You will be asked to set your own password.`;
  return sendEmail({ to, subject: 'Your supplier account', text: `An account was created for ${name}. ${steps}`,
    html: `<p>An account was created for <strong>${name}</strong>.</p><p>${steps}</p>` });
};
export const setInviteSender = sender => { sendInvite = sender; };

// ---- Sign-in details. The username is unique across every user, because staff sign in with one too. ----
const USERNAME = /^[a-z][a-z0-9._]{3,29}$/;
const normalizeUsername = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
async function usernameTaken(username, transaction) {
  return Boolean(await User.findOne({ where: { [Op.or]: [
    sequelize.where(sequelize.fn('LOWER', sequelize.col('username')), username),
    sequelize.where(sequelize.fn('LOWER', sequelize.col('roll_number')), username)] }, attributes: ['userId'], transaction }));
}
// "K R Stores" becomes krstores, or krstores2 when that is taken.
async function suggestUsername(name, transaction) {
  let stem = String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^[0-9]+/, '').slice(0, 24);
  if (stem.length < 4) stem = `supplier${stem}`;
  for (let number = 1; number < 100; number += 1) {
    const username = number === 1 ? stem : `${stem}${number}`;
    if (!await usernameTaken(username, transaction)) return username;
  }
  return `${stem}${randomBytes(3).toString('hex')}`.slice(0, 30);
}
async function signInErrors(input, transaction, { password = true } = {}) {
  const errors = {};
  const email = normalizeEmail(input?.email);
  const username = normalizeUsername(input?.username);
  if (!USERNAME.test(username)) errors.username = 'Use 4 to 30 letters, numbers, dots or underscores, starting with a letter.';
  else if (await usernameTaken(username, transaction)) errors.username = 'This username is taken.';
  if (!validEmail(email)) errors.email = 'Enter a valid email address.';
  else if (await User.findOne({ where: { userMail: email }, attributes: ['userId'], transaction })) errors.email = 'That email address already has an account.';
  const weak = password && passwordError(input?.password, input?.password);
  if (weak) errors.password = weak;
  return { errors, email, username };
}

export async function createAccount(id, actor, input) {
  const result = await sequelize.transaction(transaction => createAccountIn(transaction, id, actor, input));
  return invite(result);
}
async function invite(result) {
  const sent = await sendInvite({ to: result.email, name: result.name, username: result.username }).catch(() => ({ success: false }));
  return { emailed: sent?.success !== false, email: result.email, username: result.username };
}
async function createAccountIn(transaction, id, actor, input) {
  const supplier = await loadSupplier(id, { transaction, lock: transaction.LOCK.UPDATE });
  const profile = await ProcurementSupplierProfile.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!profile) fail(409, 'Create the supplier profile first.');
  if (profile.owner_user_id) fail(409, 'This supplier already has an account.');
  const name = profile.legal_name || supplier.name;
  const { errors, email, username } = await signInErrors({ ...input, username: input?.username || await suggestUsername(name, transaction) }, transaction);
  if (Object.keys(errors).length) invalid(errors);
  const role = await Role.findOne({ where: { roleName: 'supplier' }, transaction });
  if (!role) fail(503, 'Supplier accounts are not available yet.');
  const user = await User.create({ userName: username, userMail: email, password: await bcrypt.hash(input.password, 10), roleId: role.roleId,
    status: 'Active', must_change_password: true }, { transaction });
  await profile.update({ owner_user_id: user.userId, contact_email: profile.contact_email || email,
    email_verified_at: profile.email_verified_at || new Date() }, { transaction });
  if (profile.onboarding_status === 'active') {
    await sequelize.query('INSERT IGNORE INTO tbl_procurement_account (user_id, supplier_id) VALUES (:user, :id)', { replacements: { user: user.userId, id }, transaction });
  }
  await record(id, actor, 'account_created', { email, username }, transaction);
  return { name, email, username };
}

// ---- Adding a supplier in one step. -----------------------------------------------------------
const ONBOARD_FIELDS = ['legal_name', 'owner_name', 'contact_phone', 'gst'];
const gstTaken = async (gst, transaction) => Boolean(await ProcurementSupplierProfile.findOne({ where: { gst }, attributes: ['supplier_id'], transaction }));

// Checks made while the form is being filled in. Nothing is saved, and only filled fields are judged.
export async function precheck(input) {
  const present = Object.fromEntries(ONBOARD_FIELDS.filter(name => String(input?.[name] ?? '').trim()).map(name => [name, input[name]]));
  const { values, errors } = clean(PROFILE_FIELDS, present, ONBOARD_FIELDS);
  if (values.gst && await gstTaken(values.gst)) errors.gst = 'This GST number is already registered to another supplier.';
  const signIn = await signInErrors(input, undefined, { password: false });
  for (const name of ['username', 'email']) if (String(input?.[name] ?? '').trim() && signIn.errors[name]) errors[name] = signIn.errors[name];
  const name = values.legal_name || '';
  return { errors, username: name ? await suggestUsername(name) : null,
    sellers: name || values.contact_phone ? (await matchSellers(name, values.contact_phone)).slice(0, 3) : [] };
}

// Business, seller record, inventories and sign-in are saved together, or not at all.
export async function onboardSupplier(actor, input) {
  const result = await sequelize.transaction(transaction => onboardIn(transaction, actor, input));
  const { account, ...saved } = result;
  return { ...saved, account: account ? await invite(account) : null };
}
export async function onboardIn(transaction, actor, input) {
  const { values, errors } = clean(PROFILE_FIELDS, input, ONBOARD_FIELDS);
  for (const name of ['legal_name', 'owner_name', 'contact_phone']) {
    if (!values[name] && !errors[name]) errors[name] = `${PROFILE_FIELDS[name].label} is required.`;
  }
  // GST may be left for the supplier to add. When it is known, it already contains the PAN.
  if (!String(input?.gst ?? '').trim()) { delete errors.gst; delete values.gst; }
  if (values.gst) {
    values.pan = values.gst.slice(2, 12);
    if (await gstTaken(values.gst, transaction)) errors.gst = 'This GST number is already registered to another supplier.';
  }
  if (!Array.isArray(input?.inventory_ids) || !input.inventory_ids.length) errors.inventory_ids = 'Choose at least one inventory.';
  if (input?.account) Object.assign(errors, (await signInErrors(input.account, transaction)).errors);
  const seller = input?.seller;
  if (!seller && !Object.keys(errors).length && (await matchSellers(values.legal_name, values.contact_phone, transaction)).length) {
    errors.seller = 'Say whether you already buy from this supplier.';
  }
  if (Object.keys(errors).length) invalid(errors);
  const supplier = await Supplier.create({ name: values.legal_name, contact_person: values.owner_name, phone: values.contact_phone,
    email: input.account ? normalizeEmail(input.account.email) : null, supplier_type: 'other', is_active: false }, { transaction });
  try { await ProcurementSupplierProfile.create({ ...profileDefaults(supplier), ...values }, { transaction }); } catch (error) { duplicate(error); }
  await record(supplier.id, actor, 'created', null, transaction);
  await linkSellerIn(transaction, supplier.id, actor, seller?.store_id ? { store_id: seller.store_id, confirmed: seller.confirmed } : { create: true });
  await setInventoriesIn(transaction, supplier.id, actor, { inventory_ids: input.inventory_ids });
  const account = input.account ? await createAccountIn(transaction, supplier.id, actor, input.account) : null;
  return { id: supplier.id, account };
}

export async function revealBank(id, actor) {
  await loadSupplier(id);
  const bank = await ProcurementSupplierBank.findByPk(id);
  if (!bank?.account_enc) fail(404, 'No bank details are recorded.');
  await record(id, actor, 'bank_viewed', null);
  return { bank_name: bank.bank_name, holder: bank.holder, ifsc: bank.ifsc, upi: bank.upi, account_number: decryptSecret(bank.account_enc) };
}

export async function removeSupplier(id, actor) {
  return sequelize.transaction(async transaction => {
    await loadSupplier(id, { transaction, lock: transaction.LOCK.UPDATE });
    const profile = await ProcurementSupplierProfile.findByPk(id, { transaction });
    const [used] = await sequelize.query(`SELECT
      (SELECT COUNT(*) FROM tbl_procurement_seller WHERE supplier_id = :id) AS sellers,
      (SELECT COUNT(*) FROM tbl_procurement_account WHERE supplier_id = :id) AS accounts,
      (SELECT COUNT(*) FROM tbl_purchaseorder WHERE supplier_id = :id) AS orders,
      (SELECT COUNT(*) FROM tbl_supplierbill WHERE supplier_id = :id) AS bills`,
    { replacements: { id }, type: QueryTypes.SELECT, transaction });
    if (Object.values(used).some(value => Number(value) > 0) || profile?.owner_user_id) {
      fail(409, 'This supplier is referenced by other records. Deactivate it instead.');
    }
    await ProcurementSupplierBank.destroy({ where: { supplier_id: id }, transaction });
    await ProcurementSupplierEvent.destroy({ where: { supplier_id: id }, transaction });
    await ProcurementSupplierProfile.destroy({ where: { supplier_id: id }, transaction });
    await Supplier.destroy({ where: { id }, transaction });
    return { removed: true };
  });
}
