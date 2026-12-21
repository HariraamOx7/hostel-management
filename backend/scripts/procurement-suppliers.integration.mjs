import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import bcrypt from 'bcryptjs';
import sequelize from '../config/database.js';
import { initAssociations, Hostel, Inventory, InventoryHostel, Role, Store, Supplier, User } from '../models/index.js';
import { PermissionPolicy } from '../models/permissions.js';
import { defaultPermissions } from '../../shared/permissions.js';
import { login, supplierLogin, completeSupplierSetup } from '../controllers/authController.js';
import permissions from '../routes/permissions.js';
import procurement from '../routes/procurement.js';
import { ProcurementSupplierProfile } from '../models/procurement.js';
import * as service from '../services/procurementSuppliers.js';
import { up as accessMigration } from '../migrations/20261219010000-procurement-access.js';
import { up as periodMigration } from '../migrations/20261219020000-procurement-period-scope.js';
import { up as profileMigration, down as profileRollback } from '../migrations/20261220000000-procurement-supplier-profile.js';

const pipe = process.env.PROCUREMENT_TEST_PIPE;
assert.match(pipe || '', /^codex_procurement_\d+$/);
assert.equal(sequelize.config.database, 'codex_procurement_suppliers');
sequelize.connectionManager.config.dialectOptions = { socketPath: '\\\\.\\pipe\\' + pipe };
process.env.JWT_SECRET = randomBytes(32).toString('hex');
delete process.env.PROCUREMENT_INVENTORY_IDS;

const invites = [];
service.setInviteSender(async message => { invites.push(message); return { success: true }; });

const app = express();
app.use(express.json());
app.post('/api/auth/login', login);
app.post('/api/auth/supplier-login', supplierLogin);
app.post('/api/auth/complete-supplier-setup', completeSupplierSetup);
app.use('/api/permissions', permissions);
app.use('/api/procurement', procurement);
let server;
try {
  assert.deepEqual(await sequelize.getQueryInterface().showAllTables(), []);
  initAssociations();
  await sequelize.sync();
  const { up } = await import('../migrations/20261219000000-procurement-foundation.js');
  await up();
  await accessMigration();
  await periodMigration();
  await profileMigration();
  await profileMigration();
  const { up: biddingMigration } = await import('../migrations/20261220010000-procurement-bidding.js');
  await biddingMigration();
  await biddingMigration();
  const {up:orderMigration}=await import('../migrations/20261220020000-procurement-orders.js');
  await orderMigration();
  await orderMigration();
  const {up:receiptMigration}=await import('../migrations/20261220030000-procurement-receipts.js');
  await receiptMigration();
  await receiptMigration();
  const {up:financeMigration}=await import('../migrations/20261220040000-procurement-finance.js');
  await financeMigration();
  await financeMigration();
  const {up:noticeMigration}=await import('../migrations/20261220050000-procurement-notifications.js');
  await noticeMigration();
  await noticeMigration();
  const {up:pilotMigration}=await import('../migrations/20261220060000-procurement-pilot-feedback.js');
  await pilotMigration();
  await pilotMigration();

  // A legacy installation: the stored policy predates the new screens.
  const policy = defaultPermissions();
  delete policy.supplier['supplier-profile'];
  delete policy.supplier['procurement-suppliers'];
  await PermissionPolicy.create({ id: 1, grants: policy, revision: 0 });

  const hostel = await Hostel.create({ name: 'North', capacity: 10 });
  const inventory = await Inventory.create({ name: 'North' });
  const other = await Inventory.create({ name: 'South' });
  await InventoryHostel.create({ hostel_id: hostel.id, inventory_id: inventory.id });
  const southHostel = await Hostel.create({ name: 'South', capacity: 10 });
  await InventoryHostel.create({ hostel_id: southHostel.id, inventory_id: other.id });
  process.env.PROCUREMENT_INVENTORY_IDS = [inventory.id, other.id].join(',');

  const password = randomBytes(18).toString('hex');
  const [adminRole] = await Role.findOrCreate({ where: { roleName: 'admin' } });
  const admin = await User.create({ userName: 'buyer', userMail: 'buyer@example.invalid',
    password: await bcrypt.hash(password, 4), roleId: adminRole.roleId });
  const legacy = await Supplier.create({ name: 'Old Dairy', contact_person: 'Meena', phone: '9876500000', supplier_type: 'dairy', is_active: true });
  const dairyStore = await Store.create({ name: 'Sri Lakshmi Traders', address: 'Market Road', contact_number: '9876543210', is_active: true });
  const lookalike = await Store.create({ name: 'Lakshmi Traders (old)', contact_number: '9000000000', is_active: true });

  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const call = async (method, path, { token, body, expected } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      ...(body && { body: JSON.stringify(body) }) });
    const json = await res.json().catch(() => ({}));
    if (expected) assert.equal(res.status, expected, `${method} ${path}: ${res.status} ${json.message || ''}`);
    return { status: res.status, ...json };
  };
  const signIn = async (username, pass, expected = 200) =>
    (await call('POST', '/auth/login', { body: { username, password: pass }, expected })).token;
  const buyer = await signIn('buyer', password);
  const signInSupplier = async (username, pass, expected = 200) =>
    (await call('POST', '/auth/supplier-login', { body: { email: username, password: pass }, expected })).token;
  await call('POST', '/auth/supplier-login', { body: { email: 'buyer', password }, expected: 400 }); // staff cannot use the supplier page

  // ---- Accounts are created by an administrator only ---------------------------------------
  for (const path of ['/procurement/registration', '/procurement/registration/verify']) {
    assert.equal((await call('POST', path, { body: { email: 'x@example.invalid' } })).status, 401, 'self-registration no longer exists');
  }
  const email = 'owner@example.invalid';
  const first = (await call('POST', '/procurement/suppliers', { token: buyer, body: { legal_name: 'Sri Lakshmi Traders', owner_name: 'Lakshmi' }, expected: 200 })).data;
  await call('POST', `/procurement/suppliers/${first.id}/accounts`, { token: buyer, body: { email, password: 'Default-Pass-1' }, expected: 200 });
  assert.ok(!('password' in invites.at(-1)), 'no password is emailed');
  // The account cannot be signed into until the supplier sets a password. Tests set one directly.
  const form = { password: 'S3cure-passphrase' };
  const DEFAULT = 'Default-Pass-1';
  // First sign-in with the default password only yields a password-setup step, never a session.
  const activate = async mail => {
    await call('POST', '/auth/login', { body: { username: mail, password: DEFAULT }, expected: 403 }); // the main sign-in refuses suppliers
    await call('POST', '/auth/supplier-login', { body: { email: mail, password: 'wrong-password' }, expected: 400 });
    const first = await call('POST', '/auth/supplier-login', { body: { email: mail, password: DEFAULT }, expected: 200 });
    assert.ok(first.activationToken && !first.token, 'the default password cannot start a session');
    await call('POST', '/auth/complete-supplier-setup', { body: { activationToken: first.activationToken, newPassword: DEFAULT, confirmPassword: DEFAULT }, expected: 400 });
    const done = await call('POST', '/auth/complete-supplier-setup', { body: { activationToken: first.activationToken, newPassword: form.password, confirmPassword: form.password }, expected: 200 });
    assert.ok(done.token);
    await call('POST', '/auth/supplier-login', { body: { email: mail, password: DEFAULT }, expected: 400 });
    await call('POST', '/auth/complete-supplier-setup', { body: { activationToken: first.activationToken, newPassword: 'Another-Pass-9', confirmPassword: 'Another-Pass-9' }, expected: 401 });
  };
  await activate(email);

  // ---- Pending supplier: sign in, own profile only ----------------------------------------
  const supplierUser = await User.findOne({ where: { userMail: email } });
  const profileRow = await ProcurementSupplierProfile.findOne({ where: { owner_user_id: supplierUser.userId } });
  const supplierId = profileRow.supplier_id;
  assert.equal(profileRow.onboarding_status, 'pending_profile');
  assert.ok(profileRow.email_verified_at);
  const mine = await signInSupplier(supplierUser.userName, form.password);
  const state = await call('GET', '/permissions/mine', { token: mine, expected: 200 });
  assert.equal(state.data.supplier.status, 'pending_profile');
  assert.deepEqual(state.data.procurement, []);
  const profile = (await call('GET', '/procurement/supplier/profile', { token: mine, expected: 200 })).data;
  assert.equal(profile.complete, false);
  assert.equal(profile.fields.legal_name, 'Sri Lakshmi Traders');
  for (const path of ['/procurement/suppliers', '/procurement/suppliers/' + supplierId, '/procurement/inventories/' + inventory.id + '/overview',
    '/procurement/suppliers/' + supplierId + '/bank']) {
    await call('GET', path, { token: mine, expected: 403 });
  }
  await call('GET', '/procurement/supplier/profile', { token: buyer, expected: 403 });

  // ---- Profile ----------------------------------------------------------------------------
  const patch = body => call('PATCH', '/procurement/supplier/profile', { token: mine, body });
  assert.equal((await patch({ fields: { gst: 'BAD' } })).status, 400);
  assert.equal((await patch({ fields: { pin: '12' } })).status, 400);
  assert.equal((await patch({ bank: { ifsc: 'X', account_number: '12' } })).status, 400);
  const incomplete = await call('POST', '/procurement/supplier/profile/submit', { token: mine, expected: 400 });
  assert.match(incomplete.message, /Complete /);
  const gst = '33ABCDE1234F1Z5';
  const saved = await patch({ fields: { contact_phone: '98765 43210', gst: gst.toLowerCase(), pan: 'ABCDE1234F', address_line1: '12 Market Road', city: 'Virudhunagar',
    state: 'Tamil Nadu', pin: '626001', delivery_area: 'Virudhunagar district', minimum_order: '1,500', payment_terms: '15 days' },
  bank: { bank_name: 'Canara Bank', holder: 'Sri Lakshmi Traders', account_number: '123456784821', ifsc: 'cnrb0001234' } });
  assert.equal(saved.status, 200, saved.message);
  assert.equal(saved.data.fields.gst, gst);
  assert.equal(saved.data.bank.account_masked, '••••4821');
  assert.ok(!JSON.stringify(saved.data).includes('123456784821'), 'the full account number is never returned to the supplier');
  assert.equal(saved.data.complete, true);
  const submitted = await call('POST', '/procurement/supplier/profile/submit', { token: mine, expected: 200 });
  assert.equal(submitted.data.status, 'to_verify');
  assert.equal((await patch({ fields: { city: 'Madurai' } })).status, 409, 'locked while under review');

  // ---- Admin directory --------------------------------------------------------------------
  const list = (await call('GET', '/procurement/suppliers', { token: buyer, expected: 200 })).data;
  assert.equal(list.counts.to_verify, 1);
  assert.ok(list.suppliers.find(row => row.id === legacy.id).legacy, 'legacy suppliers appear as pending details');
  assert.equal((await call('GET', '/procurement/suppliers?status=to_verify&q=33ABCDE', { token: buyer })).data.suppliers.length, 1);
  assert.equal((await call('GET', '/procurement/suppliers?q=zzzz', { token: buyer })).data.suppliers.length, 0);
  assert.equal((await call('GET', '/procurement/suppliers?q=%25', { token: buyer })).data.suppliers.length, 0, 'wildcards are not injected');

  const record = (await call('GET', '/procurement/suppliers/' + supplierId, { token: buyer, expected: 200 })).data;
  assert.equal(record.ready, false);
  assert.deepEqual(record.checklist.filter(item => !item.ok).map(item => item.key), ['seller', 'inventory']);
  const blocked = await call('POST', `/procurement/suppliers/${supplierId}/activate`, { token: buyer, expected: 409 });
  assert.deepEqual(blocked.blockers, ['Seller record linked', 'Inventory assigned']);
  await call('PUT', `/procurement/suppliers/${supplierId}/inventories`, { token: buyer, body: { inventory_ids: [inventory.id] }, expected: 409 });

  const candidates = (await call('GET', `/procurement/suppliers/${supplierId}/seller-candidates`, { token: buyer, expected: 200 })).data;
  assert.equal(candidates[0].id, dairyStore.id, 'the closest seller is suggested first');
  assert.ok(candidates.some(row => row.id === lookalike.id));
  await call('POST', `/procurement/suppliers/${supplierId}/seller-link`, { token: buyer, body: { store_id: dairyStore.id }, expected: 400 });
  await call('POST', `/procurement/suppliers/${supplierId}/seller-link`, { token: buyer, body: { store_id: 999999, confirmed: true }, expected: 404 });
  await call('POST', `/procurement/suppliers/${supplierId}/seller-link`, { token: buyer, body: { store_id: dairyStore.id, confirmed: true }, expected: 200 });
  await call('POST', `/procurement/suppliers/${supplierId}/seller-link`, { token: buyer, body: { store_id: lookalike.id, confirmed: true }, expected: 409 });

  // The same seller record cannot be linked to a second business.
  const second = (await call('POST', '/procurement/suppliers', { token: buyer, body: { legal_name: 'Rival Traders', gst: gst.toLowerCase() }, expected: 409 }));
  assert.match(second.message, /GST/);
  const rival = (await call('POST', '/procurement/suppliers', { token: buyer, body: { legal_name: 'Rival Traders', owner_name: 'Ravi', gst: '29ABCDE1234F1Z5' }, expected: 200 })).data;
  await call('POST', `/procurement/suppliers/${rival.id}/seller-link`, { token: buyer, body: { store_id: dairyStore.id, confirmed: true }, expected: 409 });
  await call('POST', `/procurement/suppliers/${rival.id}/seller-link`, { token: buyer, body: { create: true }, expected: 200 });

  await call('PUT', `/procurement/suppliers/${supplierId}/inventories`, { token: buyer, body: { inventory_ids: [inventory.id, 424242] }, expected: 400 });
  await call('PUT', `/procurement/suppliers/${supplierId}/inventories`, { token: buyer, body: { inventory_ids: [inventory.id] }, expected: 200 });
  // Pending: the supplier still cannot use the inventory.
  await call('GET', '/procurement/inventories/' + inventory.id + '/overview', { token: mine, expected: 403 });
  const activated = await call('POST', `/procurement/suppliers/${supplierId}/activate`, { token: buyer, expected: 200 });
  assert.equal(activated.data.status, 'active');
  await call('POST', `/procurement/suppliers/${supplierId}/activate`, { token: buyer, expected: 409 });

  // ---- Active supplier --------------------------------------------------------------------
  const overview = await call('GET', '/procurement/inventories/' + inventory.id + '/overview', { token: mine, expected: 200 });
  assert.equal(overview.data.inventory.supplier_name, 'Sri Lakshmi Traders');
  await call('GET', '/procurement/inventories/' + other.id + '/overview', { token: mine, expected: 403 });

  // Phase 3B: consolidate immutable approved requests from two destinations.
  const { Item, ItemCategory, UOM } = await import('../models/index.js');
  const category = await ItemCategory.create({ name: 'Cooking supplies' });
  const unit = await UOM.create({ name: 'Litre', abbreviation: 'L', type: 'volume' });
  const oil = await Item.create({ name: 'Sunflower oil', category_id: category.id, unit_id: unit.id, unit_price: 100 });
  const approved = [];
  for (const [inv, quantity] of [[inventory,15],[other,8]]) {
    const root='/procurement/inventories/'+inv.id;
    const period=(await call('POST',root+'/periods',{token:buyer,expected:200,body:{name:'Monthly',target_month:'2026-12-01',opens_at:new Date(Date.now()-60000),closes_at:new Date(Date.now()+3600000),enabled:true,item_ids:[oil.id]}})).data;
    const request=(await call('POST',root+'/requests',{token:buyer,expected:200,body:{period_id:period.id,submission_key:'bidding-request-'+inv.id,lines:[{item_id:oil.id,unit_id:unit.id,quantity}]}})).data;
    await call('POST',root+'/requests/'+request.id+'/decision',{token:buyer,expected:200,body:{decision:'approved'}});
    approved.push(request.id);
  }
  const roundBody={request_ids:approved,supplier_ids:[supplierId],closes_at:new Date(Date.now()+3600000),instructions:'Monthly supply'};
  await call('POST','/procurement/rounds',{token:buyer,body:roundBody,expected:409});
  await call('PUT',`/procurement/suppliers/${supplierId}/inventories`,{token:buyer,body:{inventory_ids:[inventory.id,other.id]},expected:200});
  const round=(await call('POST','/procurement/rounds',{token:buyer,body:roundBody,expected:200})).data;
  await call('POST','/procurement/rounds',{token:buyer,body:roundBody,expected:409});
  await call('GET','/procurement/supplier/opportunities/'+round.id,{token:mine,expected:404});
  await call('POST','/procurement/rounds/'+round.id+'/publish',{token:buyer,expected:200});
  const opportunity=(await call('GET','/procurement/supplier/opportunities/'+round.id,{token:mine,expected:200})).data;
  assert.equal(Number(opportunity.lines[0].quantity),23);
  assert.deepEqual(opportunity.lines[0].allocations.map(row=>Number(row.quantity)).sort((a,b)=>a-b),[8,15]);
  const quote={publication_version:opportunity.publication_version,base_revision:0,delivery_days:2,freight:25,freight_basis:'per_order',
    lines:[{round_line_id:opportunity.lines[0].id,availability:'available',quantity:23,unit_rate:50}]};
  const draft=(await call('PUT','/procurement/supplier/opportunities/'+round.id+'/draft',{token:mine,body:{...quote,lines:[{...quote.lines[0],unit_rate:null}]},expected:200})).data;
  const savedDraft=(await call('GET','/procurement/supplier/opportunities/'+round.id,{token:mine,expected:200})).data.quotes[0];
  assert.equal(savedDraft.lines[0].unit_rate,null);
  const submission={...quote,base_revision:draft.revision,submission_key:'bidding-quote-0001'};
  const firstQuote=(await call('POST','/procurement/rounds/'+round.id+'/quotes',{token:mine,body:submission,expected:200})).data;
  const replay=(await call('POST','/procurement/rounds/'+round.id+'/quotes',{token:mine,body:submission,expected:200})).data;
  assert.equal(firstQuote.id,replay.id);
  await call('POST','/procurement/rounds/'+round.id+'/quotes',{token:mine,body:{...submission,freight:30},expected:409});
  const revised=(await call('POST','/procurement/rounds/'+round.id+'/quotes',{token:mine,body:{...submission,submission_key:'bidding-quote-0002',freight:30},expected:200})).data;
  assert.equal(revised.revision,2);
  await call('POST','/procurement/rounds/'+round.id+'/cancel',{token:buyer,body:{reason:'Fixture cancellation'},expected:200});
  await call('POST','/procurement/rounds/'+round.id+'/quotes',{token:mine,body:{...submission,base_revision:2,submission_key:'bidding-quote-0003'},expected:409});
  assert.equal((await call('GET','/procurement/rounds/eligible-requests',{token:buyer,expected:200})).data.length,2);
  const round2=(await call('POST','/procurement/rounds',{token:buyer,body:roundBody,expected:200})).data;
  await call('POST','/procurement/rounds/'+round2.id+'/publish',{token:buyer,expected:200});
  const opportunity2=(await call('GET','/procurement/supplier/opportunities/'+round2.id,{token:mine,expected:200})).data;
  await call('POST','/procurement/rounds/'+round2.id+'/quotes',{token:mine,expected:200,body:{...quote,publication_version:opportunity2.publication_version,
    submission_key:'bidding-quote-0004',lines:[{...quote.lines[0],round_line_id:opportunity2.lines[0].id}]}});
  const {ProcurementRound}=await import('../models/procurement.js');
  await ProcurementRound.update({closes_at:new Date(Date.now()-1000)},{where:{id:round2.id}});
  const comparison=(await call('GET','/procurement/rounds/'+round2.id+'/comparison',{token:buyer,expected:200})).data;
  assert.equal(comparison.recommended.total,1200);
  assert.equal(comparison.recommended.orders.length,2);
  const selection=comparison.recommended.selection;
  const preview=(await call('POST','/procurement/rounds/'+round2.id+'/comparison/preview',{token:buyer,expected:200,body:{selection}})).data;
  const awardBody={selection,fingerprint:preview.fingerprint,submission_key:'award-00000000001'};
  await call('POST','/procurement/rounds/'+round2.id+'/award',{token:buyer,expected:409,body:{...awardBody,fingerprint:'stale'}});
  const [award1,award2]=await Promise.all([call('POST','/procurement/rounds/'+round2.id+'/award',{token:buyer,expected:200,body:awardBody}),call('POST','/procurement/rounds/'+round2.id+'/award',{token:buyer,expected:200,body:awardBody})]);
  assert.equal(award1.data.id,award2.data.id);
  const orders=(await call('GET','/procurement/supplier/orders',{token:mine,expected:200})).data;
  assert.equal(orders.length,2);
  const northOrder=orders.find(row=>row.inventory_id===inventory.id);
  const stockBefore=(await sequelize.query('SELECT COUNT(*) AS n FROM tbl_inventorytransaction'))[0][0].n;
  const dispatchBody={reference:'SHIP-1',expected_at:new Date(Date.now()+3600000),submission_key:'dispatch-00000001',lines:[{order_line_id:northOrder.lines[0].id,quantity:10}]};
  const firstDispatch=(await call('POST','/procurement/orders/'+northOrder.id+'/dispatch',{token:mine,expected:200,body:dispatchBody})).data;
  assert.equal((await call('POST','/procurement/orders/'+northOrder.id+'/dispatch',{token:mine,expected:200,body:dispatchBody})).data.id,firstDispatch.id);
  await call('POST','/procurement/orders/'+northOrder.id+'/dispatch',{token:mine,expected:409,body:{...dispatchBody,submission_key:'dispatch-00000002'}});
  await call('POST','/procurement/orders/'+northOrder.id+'/cancel',{token:buyer,expected:200,body:{reason:'Cancel outstanding quantity'}});
  const cancelled=(await call('GET','/procurement/orders/'+northOrder.id,{token:buyer,expected:200})).data;
  assert.equal(Number(cancelled.lines[0].cancelled_quantity),5);
  assert.equal(cancelled.lines[0].dispatched_quantity,10);
  assert.equal((await sequelize.query('SELECT COUNT(*) AS n FROM tbl_inventorytransaction'))[0][0].n,stockBefore);
  const receiptPath='/procurement/orders/'+northOrder.id+'/receipts';
  const receiptBody={submission_key:'receipt-00000001',lines:[{order_line_id:northOrder.lines[0].id,delivered_quantity:6}]};
  await call('POST',receiptPath,{token:mine,expected:403,body:receiptBody});
  const receipt=(await call('POST',receiptPath,{token:buyer,expected:200,body:receiptBody})).data;
  assert.equal((await call('POST',receiptPath,{token:buyer,expected:200,body:receiptBody})).data.id,receipt.id);
  await call('POST',receiptPath,{token:buyer,expected:409,body:{...receiptBody,submission_key:'receipt-00000002'}});
  await call('POST',receiptPath,{token:buyer,expected:200,body:{submission_key:'receipt-00000003',lines:[{order_line_id:northOrder.lines[0].id,delivered_quantity:4}]}});
  const received=(await call('GET','/procurement/orders/'+northOrder.id,{token:buyer,expected:200})).data;
  assert.equal(received.status,'received');
  assert.equal(received.lines[0].accepted_quantity,10);
  const receiptLine=received.receipts.find(row=>row.id===receipt.id).lines[0];
  const returnPath='/procurement/receipts/'+receipt.id+'/returns';
  const returnBody={receipt_line_id:receiptLine.id,quantity:1,reason:'Damaged after acceptance',submission_key:'return-000000001'};
  await call('POST',returnPath,{token:mine,expected:403,body:returnBody});
  const adjustment=(await call('POST',returnPath,{token:buyer,expected:200,body:returnBody})).data;
  assert.equal((await call('POST',returnPath,{token:buyer,expected:200,body:returnBody})).data.id,adjustment.id);
  await call('POST',returnPath,{token:buyer,expected:409,body:{...returnBody,quantity:6,submission_key:'return-000000002'}});

  assert.equal((await sequelize.query('SELECT COUNT(*) AS n FROM tbl_inventorytransaction'))[0][0].n,Number(stockBefore)+3);
  const attachmentPath='/procurement/receipts/'+receipt.id+'/attachments';
  const receiptForm=new FormData();
  receiptForm.append('attachment',new Blob(['%PDF-1.4\nfixture'],{type:'application/pdf'}),'delivery.pdf');
  const uploaded=await fetch(base+attachmentPath,{method:'POST',headers:{Authorization:'Bearer '+buyer},body:receiptForm});
  assert.equal(uploaded.status,200);
  const attachment=(await uploaded.json()).data;
  const receiptFiles=(await call('GET',attachmentPath,{token:buyer,expected:200})).data;
  assert.equal(receiptFiles.length,1);assert.equal(receiptFiles[0].id,attachment.id);
  await call('GET',attachmentPath,{token:mine,expected:403});
  const receiptFile=await fetch(base+attachmentPath+'/'+attachment.id,{headers:{Authorization:'Bearer '+buyer}});
  assert.equal(receiptFile.status,200);assert.equal(await receiptFile.text(),'%PDF-1.4\nfixture');
  const receiptPdf=await fetch(base+'/procurement/receipts/'+receipt.id+'/pdf',{headers:{Authorization:'Bearer '+buyer}});
  assert.equal(receiptPdf.status,200);assert.equal(Buffer.from(await receiptPdf.arrayBuffer()).subarray(0,4).toString(),'%PDF');
  console.log('PASS: partial receipts, duplicate submission, over-receipt rejection, stock return, attachments and receipts PDF');
  const southOrder=orders.find(row=>row.id!==northOrder.id);
  const southPath='/procurement/orders/'+southOrder.id;
  const southLine=southOrder.lines[0];
  await call('POST',southPath+'/dispatch',{token:mine,expected:200,body:{...dispatchBody,reference:'SHIP-SOUTH',submission_key:'south-dispatch-001',lines:[{order_line_id:southLine.id,quantity:8}]}});
  await call('POST',southPath+'/receipts',{token:buyer,expected:200,body:{submission_key:'south-receipt-0001',lines:[{order_line_id:southLine.id,delivered_quantity:5,refused_quantity:1,refusal_reason:'Damaged',shortage_quantity:3,shortage_reason:'Confirmed missing from shipment'}]}});
  const partialSouth=(await call('GET',southPath,{token:buyer,expected:200})).data;
  assert.equal(partialSouth.lines[0].accepted_quantity,4);assert.equal(partialSouth.lines[0].shortage_quantity,3);
  await call('POST',southPath+'/dispatch',{token:mine,expected:200,body:{...dispatchBody,reference:'SHIP-SOUTH-2',submission_key:'south-dispatch-002',lines:[{order_line_id:southLine.id,quantity:4}]}});
  await call('POST',southPath+'/receipts',{token:buyer,expected:200,body:{submission_key:'south-receipt-0002',lines:[{order_line_id:southLine.id,delivered_quantity:4}]}});
  assert.equal((await call('GET',southPath,{token:buyer,expected:200})).data.status,'received');
  console.log('PASS: shortage and refused goods do not post stock and reopen dispatch capacity');
  const financeDate=new Date().toISOString().slice(0,10);
  const billCount=async()=>Number((await sequelize.query('SELECT COUNT(*) AS n FROM tbl_messbill'))[0][0].n);
  const movementCount=async()=>Number((await sequelize.query('SELECT COUNT(*) AS n FROM tbl_inventorytransaction'))[0][0].n);
  const financeStock=await movementCount(),financeBills=await billCount();
  const southMatch=(await call('GET',southPath+'/invoice-match',{token:buyer,expected:200})).data;
  const southReceipt=southMatch.lines.find(line=>line.available===4);
  const invoiceBody={invoice_number:'INV-FIXTURE-01',invoice_date:financeDate,buyer_address:'South hostel billing address',freight:0,freight_tax_rate:0,rounding:0,
    submission_key:'invoice-fixture-001',lines:[{receipt_line_id:southReceipt.id,quantity:4,invoice_rate:250,tax_rate:0}]};
  const invoice=(await call('POST',southPath+'/invoices',{token:buyer,expected:200,body:invoiceBody})).data;
  assert.equal(invoice.total,1000);
  assert.equal((await call('POST',southPath+'/invoices',{token:buyer,expected:200,body:invoiceBody})).data.id,invoice.id);
  await call('POST',southPath+'/invoices',{token:buyer,expected:409,body:{...invoiceBody,submission_key:'invoice-fixture-002'}});
  await call('POST',southPath+'/invoices',{token:buyer,expected:409,body:{...invoiceBody,invoice_number:'INV-FIXTURE-02',submission_key:'invoice-fixture-003'}});
  const invoicePath='/procurement/invoices/'+invoice.id;
  await call('POST',invoicePath+'/approve',{token:mine,expected:403,body:{note:'Supplier must not approve'}});
  await call('POST',invoicePath+'/hold',{token:buyer,expected:200,body:{note:'Verify rate'}});
  await call('POST',invoicePath+'/approve',{token:buyer,expected:200,body:{note:'Approved rate difference fixture'}});
  assert.deepEqual((await call('GET',invoicePath,{token:buyer,expected:200})).data.decisions.map(row=>row.to_status),['held','approved']);
  const paymentBody={order_id:southOrder.id,invoice_id:invoice.id,amount:500,payment_date:financeDate,mode:'bank_transfer',reference:'FINANCE-FIXTURE-1',submission_key:'payment-fixture-001'};
  const firstPayment=(await call('POST','/procurement/payments',{token:buyer,expected:200,body:paymentBody})).data;
  assert.equal((await call('POST','/procurement/payments',{token:buyer,expected:200,body:paymentBody})).data.id,firstPayment.id);
  assert.equal((await call('GET',invoicePath,{token:buyer,expected:200})).data.balance,500);
  const competing=await Promise.all([
    call('POST','/procurement/payments',{token:buyer,body:{...paymentBody,amount:500,reference:'FINANCE-FIXTURE-2',submission_key:'payment-fixture-002'}}),
    call('POST','/procurement/payments',{token:buyer,body:{...paymentBody,amount:500,reference:'FINANCE-FIXTURE-3',submission_key:'payment-fixture-003'}})]);
  assert.deepEqual(competing.map(result=>result.status).sort(),[200,409]);
  assert.equal((await call('GET',invoicePath,{token:buyer,expected:200})).data.balance,0);
  const supplierInvoice=(await call('GET',invoicePath,{token:mine,expected:200})).data;
  assert.equal(supplierInvoice.paid,1000);
  await call('POST','/procurement/payments',{token:mine,expected:403,body:paymentBody});
  await call('POST','/procurement/payments/'+firstPayment.id+'/reverse',{token:buyer,expected:200,body:{reason:'Duplicate bank entry correction'}});
  assert.equal((await call('GET',invoicePath,{token:buyer,expected:200})).data.balance,500);
  const advance=(await call('POST','/procurement/payments',{token:buyer,expected:200,body:{...paymentBody,order_id:northOrder.id,invoice_id:null,amount:1,reference:'FINANCE-ADVANCE-1',submission_key:'advance-fixture-001'}})).data;
  assert.equal(advance.unallocated,1);
  const northAvailable=(await call('GET','/procurement/orders/'+northOrder.id+'/invoice-match',{token:buyer,expected:200})).data.lines.find(line=>line.id===receiptLine.id);
  const northInvoice=(await call('POST','/procurement/orders/'+northOrder.id+'/invoices',{token:buyer,expected:200,body:{...invoiceBody,invoice_number:'INV-FIXTURE-03',submission_key:'invoice-fixture-004',lines:[{receipt_line_id:northAvailable.id,quantity:5,invoice_rate:100,tax_rate:5}]}})).data;
  assert.equal(northInvoice.total,525);
  await call('POST','/procurement/invoices/'+northInvoice.id+'/approve',{token:buyer,expected:200,body:{note:'Verified supplier document'}});
  const allocated=(await call('POST','/procurement/payments/'+advance.id+'/allocate',{token:buyer,expected:200,body:{invoice_id:northInvoice.id,amount:1,submission_key:'allocate-fixture-001'}})).data;
  assert.equal(allocated.unallocated,0);
  assert.equal((await call('GET','/procurement/invoices/'+northInvoice.id,{token:buyer,expected:200})).data.balance,524);
  assert.equal(await movementCount(),financeStock);assert.equal(await billCount(),financeBills);
  const laterReturn=(await call('POST',returnPath,{token:buyer,expected:200,body:{...returnBody,submission_key:'return-000000003'}})).data;
  const credit=(await call('POST','/procurement/invoices/'+northInvoice.id+'/credits',{token:buyer,expected:200,body:{invoice_line_id:northInvoice.lines[0].id,adjustment_id:laterReturn.id,quantity:1,document_number:'CN-FIXTURE-1',document_date:financeDate,reason:'Returned goods',submission_key:'credit-fixture-001'}})).data;
  assert.equal(credit.credited,105);assert.equal(credit.balance,419);
  assert.equal(await movementCount(),financeStock+1);assert.equal(await billCount(),financeBills);
  const southSecond=southMatch.lines.find(line=>line.id!==southReceipt.id&&line.available===4);
  const toVoid=(await call('POST',southPath+'/invoices',{token:buyer,expected:200,body:{...invoiceBody,invoice_number:'INV-VOID-1',submission_key:'invoice-fixture-005',lines:[{receipt_line_id:southSecond.id,quantity:4,invoice_rate:250,tax_rate:0}]}})).data;
  await call('POST','/procurement/invoices/'+toVoid.id+'/void',{token:buyer,expected:200,body:{note:'Supplier issued corrected document'}});
  const secondInvoice=(await call('POST',southPath+'/invoices',{token:buyer,expected:200,body:{...invoiceBody,invoice_number:'INV-FIXTURE-04',submission_key:'invoice-fixture-006',lines:[{receipt_line_id:southSecond.id,quantity:4,invoice_rate:250,tax_rate:0}]}})).data;
  assert.equal(secondInvoice.total,1000);
  await call('POST','/procurement/payments',{token:buyer,expected:200,body:{...paymentBody,order_id:northOrder.id,invoice_id:northInvoice.id,amount:419,reference:'FINANCE-NORTH-2',submission_key:'payment-fixture-004'}});
  const nextReturn=(await call('POST',returnPath,{token:buyer,expected:200,body:{...returnBody,submission_key:'return-000000004'}})).data;
  const nextCredit=(await call('POST','/procurement/invoices/'+northInvoice.id+'/credits',{token:buyer,expected:200,body:{invoice_line_id:northInvoice.lines[0].id,adjustment_id:nextReturn.id,quantity:1,document_number:'CN-FIXTURE-2',document_date:financeDate,reason:'Returned goods',submission_key:'credit-fixture-002'}})).data;
  assert.equal(nextCredit.balance,-105);
  await call('POST','/procurement/payments',{token:buyer,expected:409,body:{...paymentBody,order_id:northOrder.id,invoice_id:northInvoice.id,kind:'refund',amount:106,reference:'FINANCE-REFUND-1',submission_key:'refund-fixture-001'}});
  await call('POST','/procurement/payments',{token:buyer,expected:200,body:{...paymentBody,order_id:northOrder.id,invoice_id:northInvoice.id,kind:'refund',amount:105,reference:'FINANCE-REFUND-1',submission_key:'refund-fixture-002'}});
  const refundBalance=(await call('GET','/procurement/invoices/'+northInvoice.id,{token:buyer,expected:200})).data;
  assert.equal(refundBalance.refunded,105);assert.equal(refundBalance.balance,0);
  assert.equal(await movementCount(),financeStock+2);assert.equal(await billCount(),financeBills);

  const invoicePdf=await fetch(base+invoicePath+'/pdf',{headers:{Authorization:'Bearer '+mine}});
  assert.equal(invoicePdf.status,200);assert.equal(Buffer.from(await invoicePdf.arrayBuffer()).subarray(0,4).toString(),'%PDF');
  const paymentPdf=await fetch(base+'/procurement/payments/'+firstPayment.id+'/pdf',{headers:{Authorization:'Bearer '+mine}});
  assert.equal(paymentPdf.status,200);assert.equal(Buffer.from(await paymentPdf.arrayBuffer()).subarray(0,4).toString(),'%PDF');

  console.log('PASS: invoice matching, tax, duplicate invoice, concurrent payment, full settlement, advance allocation, reversal, receipt credit, PDF and financial isolation');
  for(const kind of ['requirements','quotes','purchases','stock','suppliers','finance']){
    const report=(await call('GET','/procurement/reports/'+kind+'?page_size=1',{token:buyer,expected:200})).data;
    assert.ok(report.rows.length<=1);assert.ok(report.total>=report.rows.length);
  }
  await call('GET','/procurement/reports/finance',{token:mine,expected:403});
  const reportPdfResponse=await fetch(base+'/procurement/reports/finance/download?format=pdf',{headers:{Authorization:'Bearer '+buyer}});
  assert.equal(reportPdfResponse.status,200);
  const reportCsvResponse=await fetch(base+'/procurement/reports/purchases/download?format=csv',{headers:{Authorization:'Bearer '+buyer}});
  assert.equal(reportCsvResponse.status,200);
  const overviewData=(await call('GET','/procurement/inventories/'+inventory.id+'/overview',{token:buyer,expected:200})).data;
  for(const queue of overviewData.queues)assert.equal(queue.count,queue.rows.length);
  const {processProcurementNotifications,runProcurementReminders}=await import('../services/procurementNotifications.js');
  const {ProcurementNotificationEvent,ProcurementNotificationDelivery}=await import('../models/procurementNotifications.js');
  const {InAppNotification}=await import('../models/index.js');
  const preferences=(await call('GET','/procurement/settings/notifications',{token:mine,expected:200})).data;
  assert.ok(preferences.events.length>0);
  await call('PUT','/procurement/settings/notifications',{token:mine,expected:200,body:{global:{inApp:true,email:false,sms:false},events:{}}});
  await runProcurementReminders();
  const eventsBefore=await ProcurementNotificationEvent.count();
  await runProcurementReminders();
  assert.equal(await ProcurementNotificationEvent.count(),eventsBefore);
  for(let batch=0;batch<10;batch++){
    await processProcurementNotifications();
    if(!await ProcurementNotificationEvent.count({where:{expanded_at:null}})&&!await ProcurementNotificationDelivery.count({where:{status:'pending'}}))break;
  }
  const delivered=await ProcurementNotificationDelivery.count({where:{status:'sent'}});
  assert.ok(delivered>0);
  await processProcurementNotifications();
  assert.equal(await ProcurementNotificationDelivery.count({where:{status:'sent'}}),delivered);
  const supplierNotice=await InAppNotification.findOne({where:{user_id:supplierUser.userId,link_type:'procurement_event'}});
  assert.ok(supplierNotice);
  await call('GET','/procurement/notifications/'+supplierNotice.id+'/link',{token:mine,expected:200});
  await call('GET','/procurement/notifications/'+supplierNotice.id+'/link',{token:buyer,expected:404});
  console.log('PASS: scoped reports, exports, overview reconciliation, reminder deduplication and notification access');
  const pilotFeedback=(await call('POST','/procurement/pilot-feedback',{token:mine,expected:200,body:{page:'/procurement/orders/'+northOrder.id,record_reference:String(northOrder.id),message:'Pilot report fixture'}})).data;
  await call('GET','/procurement/pilot-feedback',{token:mine,expected:403});
  const pilotList=(await call('GET','/procurement/pilot-feedback',{token:buyer,expected:200})).data;
  assert.ok(pilotList.rows.some(row=>row.id===pilotFeedback.id&&row.message==='Pilot report fixture'));
  await call('POST','/procurement/pilot-feedback',{token:mine,expected:400,body:{page:'https://example.invalid',message:'bad context'}});






  const pdf=await fetch(base+'/procurement/orders/'+northOrder.id+'/pdf',{headers:{Authorization:'Bearer '+buyer}});
  assert.equal(pdf.status,200);assert.equal(pdf.headers.get('content-type'),'application/pdf');
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,4).toString(),'%PDF');
  console.log('PASS: delivered-cost award, replay, destination orders, partial dispatch, cancellation, PDF and stock invariance');
  await call('PUT',`/procurement/suppliers/${supplierId}/inventories`,{token:buyer,body:{inventory_ids:[inventory.id]},expected:200});
  console.log('PASS: consolidated bidding, supplier coverage, draft, submission replay, revision, cancellation and released allocations');
  assert.equal((await call('GET', '/permissions/mine', { token: mine })).data.procurement.length, 1);
  const lockedGst = await patch({ fields: { gst: '33ZZZZZ9999Z1Z5' } });
  assert.equal(lockedGst.status, 403);
  assert.equal((await patch({ fields: { delivery_time: 'Before 8 am' } })).status, 200);
  assert.equal((await call('GET', '/procurement/supplier/profile', { token: mine })).data.fields.delivery_time, 'Before 8 am');

  // Only administrators see the full account number, and the view is logged.
  const bank = (await call('GET', `/procurement/suppliers/${supplierId}/bank`, { token: buyer, expected: 200 })).data;
  assert.equal(bank.account_number, '123456784821');
  const detail = (await call('GET', '/procurement/suppliers/' + supplierId, { token: buyer })).data;
  assert.ok(!JSON.stringify(detail).includes('123456784821'));
  assert.ok(detail.events.some(event => event.action === 'bank_viewed'));
  assert.ok(detail.events.some(event => event.action === 'activated'));
  assert.equal(detail.inventories.length, 1);
  assert.equal(detail.accounts.length, 1);

  // ---- Reassignment, return for changes, deactivation -------------------------------------
  await call('PUT', `/procurement/suppliers/${supplierId}/inventories`, { token: buyer, body: { inventory_ids: [other.id] }, expected: 200 });
  await call('GET', '/procurement/inventories/' + inventory.id + '/overview', { token: mine, expected: 403 });
  await call('GET', '/procurement/inventories/' + other.id + '/overview', { token: mine, expected: 200 });

  const greenMade = (await call('POST', '/procurement/suppliers', { token: buyer, body: { legal_name: 'Green Farms' }, expected: 200 })).data;
  await call('POST', `/procurement/suppliers/${greenMade.id}/accounts`, { token: buyer, body: { email: 'second@example.invalid', password: 'Default-Pass-1' }, expected: 200 });
  const greenUser = await User.findOne({ where: { userMail: 'second@example.invalid' } });
  await activate('second@example.invalid');
  const green = await signInSupplier(greenUser.userName, form.password);
  const greenRow = await ProcurementSupplierProfile.findOne({ where: { owner_user_id: greenUser.userId } });
  await call('POST', `/procurement/suppliers/${greenRow.supplier_id}/return`, { token: buyer, body: { reason: 'x' }, expected: 409 });
  await greenRow.update({ onboarding_status: 'to_verify' });
  await call('POST', `/procurement/suppliers/${greenRow.supplier_id}/return`, { token: buyer, body: {}, expected: 400 });
  await call('POST', `/procurement/suppliers/${greenRow.supplier_id}/return`, { token: buyer, body: { reason: 'GST certificate is unclear' }, expected: 200 });
  const returned = (await call('GET', '/procurement/supplier/profile', { token: green, expected: 200 })).data;
  assert.equal(returned.status, 'needs_changes');
  assert.equal(returned.review_note, 'GST certificate is unclear');
  assert.equal((await call('PATCH', '/procurement/supplier/profile', { token: green, body: { fields: { city: 'Erode' } } })).status, 200);

  await call('POST', `/procurement/suppliers/${supplierId}/deactivate`, { token: buyer, body: {}, expected: 400 });
  await call('POST', `/procurement/suppliers/${supplierId}/deactivate`, { token: buyer, body: { reason: 'Contract ended' }, expected: 200 });
  await call('GET', '/procurement/inventories/' + other.id + '/overview', { token: mine, expected: 403 });
  assert.equal((await patch({ fields: { city: 'Chennai' } })).status, 403);
  await signInSupplier(supplierUser.userName, form.password, 403);
  assert.equal((await call('GET', '/procurement/suppliers?status=inactive', { token: buyer })).data.suppliers.length, 1);
  await call('POST', `/procurement/suppliers/${supplierId}/activate`, { token: buyer, expected: 200 });
  await call('GET', '/procurement/inventories/' + other.id + '/overview', { token: await signInSupplier(supplierUser.userName, form.password), expected: 200 });

  // ---- Legacy suppliers and deletion ------------------------------------------------------
  const adopted = await call('POST', '/procurement/suppliers', { token: buyer, body: { supplier_id: legacy.id, owner_name: 'Meena', city: 'Theni' }, expected: 200 });
  assert.equal(adopted.data.id, legacy.id);
  await call('POST', '/procurement/suppliers', { token: buyer, body: { supplier_id: legacy.id }, expected: 409 });
  const orphan = await Supplier.create({ name: 'Unused', supplier_type: 'other', is_active: true });
  await call('DELETE', `/procurement/suppliers/${supplierId}`, { token: buyer, expected: 409 });
  await call('DELETE', `/procurement/suppliers/${orphan.id}`, { token: buyer, expected: 200 });
  await call('DELETE', `/procurement/suppliers/${orphan.id}`, { token: buyer, expected: 404 });
  await call('GET', '/procurement/suppliers/abc', { token: buyer, expected: 404 });

  // ---- Admin-created account ---------------------------------------------------------------
  const made = (await call('POST', '/procurement/suppliers', { token: buyer, body: { legal_name: 'Fresh Dairy', owner_name: 'Dev' }, expected: 200 })).data;
  await call('POST', `/procurement/suppliers/${made.id}/accounts`, { token: buyer, body: { email: 'bad', password: 'Default-Pass-1' }, expected: 400 });
  await call('POST', `/procurement/suppliers/${made.id}/accounts`, { token: mine, body: { email: 'x@example.invalid', password: 'Default-Pass-1' }, expected: 403 });
  await call('POST', `/procurement/suppliers/${made.id}/accounts`, { token: buyer, body: { email: 'owner@example.invalid', password: 'Default-Pass-1' }, expected: 409 });
  await call('POST', `/procurement/suppliers/${made.id}/accounts`, { token: buyer, body: { email: 'new@example.invalid', password: 'short' }, expected: 400 });
  const created = (await call('POST', `/procurement/suppliers/${made.id}/accounts`, { token: buyer, body: { email: 'dairy@example.invalid', password: 'Default-Pass-1' }, expected: 200 })).data;
  assert.equal(created.emailed, true);
  assert.equal(invites.at(-1).to, 'dairy@example.invalid');
  await call('POST', `/procurement/suppliers/${made.id}/accounts`, { token: buyer, body: { email: 'other@example.invalid', password: 'Default-Pass-1' }, expected: 409 });
  const dairy = await User.findOne({ where: { userMail: 'dairy@example.invalid' } });
  assert.equal(dairy.must_change_password, true);
  await activate('dairy@example.invalid');
  const dairyToken = await signInSupplier(dairy.userName, form.password);
  assert.equal((await call('GET', '/procurement/supplier/profile', { token: dairyToken, expected: 200 })).data.code, 'SUP-' + String(made.id).padStart(4, '0'));
  service.setInviteSender(async () => ({ success: false }));
  const failed = (await call('POST', `/procurement/suppliers/${(await call('POST', '/procurement/suppliers', { token: buyer, body: { legal_name: 'Late Farm' } })).data.id}/accounts`, { token: buyer, body: { email: 'late@example.invalid', password: 'Default-Pass-1' }, expected: 200 })).data;
  assert.equal(failed.emailed, false);
  
  // ---- Migration rollback keeps data ------------------------------------------------------
  await assert.rejects(profileRollback(), /Preserve/);
  assert.ok(await ProcurementSupplierProfile.count() > 0);
  console.log('PASS: admin-created accounts, role isolation, profile and bank, review gates, seller mapping, inventories, return, deactivation, deletion');
} finally {
  if (server) server.close();
  await sequelize.close();
}
