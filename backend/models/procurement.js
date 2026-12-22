import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const id = () => ({ type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true });
const required = type => ({ type, allowNull: false });
const reference = (model, primaryKey = false) => ({
  ...required(DataTypes.INTEGER), primaryKey, references: { model, key: 'id' },
  onDelete: 'RESTRICT', onUpdate: 'RESTRICT',
});
const actor = () => reference('tbl_users'); // User.userId is stored as tbl_users.id.

// Mess transactions call the seller a Store. A receiving location is an Inventory.
export const ProcurementSeller = sequelize.define('ProcurementSeller', {
  supplier_id: reference('tbl_supplier', true),
  store_id: { ...reference('tbl_store'), unique: true },
  verified_by: actor(),
}, { tableName: 'tbl_procurement_seller', updatedAt: false });

// The in-app switch for one inventory. Without a row, PROCUREMENT_INVENTORY_IDS decides.
export const ProcurementInventorySetting = sequelize.define('ProcurementInventorySetting', {
  inventory_id: reference('tbl_inventory', true),
  enabled: { ...required(DataTypes.BOOLEAN), defaultValue: false },
  updated_by: actor(),
}, { tableName: 'tbl_procurement_inventory_setting' });

export const ProcurementPeriod = sequelize.define('ProcurementPeriod', {
  id: id(),
  inventory_id: { ...reference('tbl_inventory'), allowNull: true },
  name: required(DataTypes.STRING(150)),
  target_month: required(DataTypes.DATEONLY),
  opens_at: required(DataTypes.DATE),
  closes_at: required(DataTypes.DATE),
  enabled: { ...required(DataTypes.BOOLEAN), defaultValue: false },
  instructions: DataTypes.TEXT,
  created_by: actor(),
}, {
  tableName: 'tbl_procurement_period',
  validate: {
    window() {
      if (this.opens_at >= this.closes_at) throw new Error('Closing time must follow opening time.');
      if (!String(this.target_month).endsWith('-01')) throw new Error('Use the first day of the target month.');
    },
  },
});

export const ProcurementPeriodItem = sequelize.define('ProcurementPeriodItem', {
  period_id: reference('tbl_procurement_period', true),
  item_id: reference('tbl_item', true),
  enabled: { ...required(DataTypes.BOOLEAN), defaultValue: true },
}, { tableName: 'tbl_procurement_period_item' });

// Each resubmission gets a new row. Decisions and product snapshots stay with
// the exact submitted revision, even when a master record changes later.
export const ProcurementRequest = sequelize.define('ProcurementRequest', {
  id: id(),
  code: required(DataTypes.STRING(64)),
  revision: { ...required(DataTypes.INTEGER), defaultValue: 1, validate: { min: 1 } },
  inventory_id: reference('tbl_inventory'),
  period_id: reference('tbl_procurement_period'),
  requested_by: actor(),
  status: { ...required(DataTypes.ENUM('draft', 'submitted', 'returned', 'approved', 'rejected', 'withdrawn')), defaultValue: 'draft' },
  remarks: DataTypes.TEXT,
  submitted_at: DataTypes.DATE,
  submission_key: { type: DataTypes.STRING(80), unique: true },
  payload_hash: DataTypes.CHAR(64),
}, {
  tableName: 'tbl_procurement_request',
  indexes: [
    { name: 'procurement_request_revision', unique: true, fields: ['code', 'revision'] },
    { name: 'procurement_request_queue', fields: ['inventory_id', 'period_id', 'status'] },
  ],
});

export const ProcurementRequestLine = sequelize.define('ProcurementRequestLine', {
  id: id(),
  request_id: reference('tbl_procurement_request'),
  item_id: reference('tbl_item'),
  unit_id: reference('tbl_uom'),
  item_name: required(DataTypes.STRING(255)),
  unit: required(DataTypes.STRING(255)),
  specification: DataTypes.TEXT,
  quantity: { ...required(DataTypes.DECIMAL(14, 2)), validate: { min: 0.01 } },
  estimated_unit_price: { type: DataTypes.DECIMAL(14, 2), validate: { min: 0 } },
  remarks: DataTypes.TEXT,
}, {
  tableName: 'tbl_procurement_request_line',
  indexes: [{ name: 'procurement_request_item', unique: true, fields: ['request_id', 'item_id'] }],
});

export const ProcurementDecision = sequelize.define('ProcurementDecision', {
  id: id(),
  request_id: { ...reference('tbl_procurement_request'), unique: true },
  decision: required(DataTypes.ENUM('approved', 'returned', 'rejected', 'withdrawn')),
  decided_by: actor(),
  remarks: DataTypes.TEXT,
}, {
  tableName: 'tbl_procurement_decision', updatedAt: false,
  validate: {
    reason() {
      if (this.decision !== 'approved' && !this.remarks?.trim()) throw new Error('A reason is required.');
    },
  },
});

// ---- Phase 3A: supplier onboarding ------------------------------------------------------------
export const ONBOARDING_STATUSES = ['pending_profile', 'to_verify', 'needs_changes', 'active', 'inactive'];

// One profile per business in tbl_supplier. owner_user_id is the account the college created for it.
export const ProcurementSupplierProfile = sequelize.define('ProcurementSupplierProfile', {
  supplier_id: reference('tbl_supplier', true),
  code: { ...required(DataTypes.STRING(20)), unique: true },
  legal_name: DataTypes.STRING(255),
  owner_name: DataTypes.STRING(150),
  contact_email: DataTypes.STRING(255),
  contact_phone: DataTypes.STRING(20),
  email_verified_at: DataTypes.DATE,
  phone_verified_at: DataTypes.DATE,
  gst: { type: DataTypes.STRING(15), unique: true },
  pan: DataTypes.STRING(10),
  registration_no: DataTypes.STRING(100),
  license_no: DataTypes.STRING(100),
  website: DataTypes.STRING(255),
  address_line1: DataTypes.STRING(255),
  address_line2: DataTypes.STRING(255),
  city: DataTypes.STRING(100),
  state: DataTypes.STRING(100),
  pin: DataTypes.STRING(10),
  country: { type: DataTypes.STRING(100), defaultValue: 'India' },
  delivery_area: DataTypes.STRING(255),
  delivery_time: DataTypes.STRING(100),
  minimum_order: DataTypes.DECIMAL(14, 2),
  payment_terms: DataTypes.STRING(255),
  onboarding_status: { ...required(DataTypes.ENUM(...ONBOARDING_STATUSES)), defaultValue: 'pending_profile' },
  review_note: DataTypes.TEXT,
  owner_user_id: { type: DataTypes.INTEGER, unique: true, references: { model: 'tbl_users', key: 'id' }, onDelete: 'RESTRICT' },
  submitted_at: DataTypes.DATE,
  activated_at: DataTypes.DATE,
}, { tableName: 'tbl_procurement_supplier_profile', indexes: [{ name: 'procurement_profile_status', fields: ['onboarding_status'] }] });

// The account number is stored encrypted. Only the last four digits are readable without finance access.
export const ProcurementSupplierBank = sequelize.define('ProcurementSupplierBank', {
  supplier_id: reference('tbl_supplier', true),
  bank_name: DataTypes.STRING(150),
  holder: DataTypes.STRING(150),
  ifsc: DataTypes.STRING(11),
  upi: DataTypes.STRING(100),
  account_enc: DataTypes.TEXT,
  account_last4: DataTypes.STRING(4),
  updated_by: { type: DataTypes.INTEGER, references: { model: 'tbl_users', key: 'id' }, onDelete: 'RESTRICT' },
}, { tableName: 'tbl_procurement_supplier_bank' });

export const ProcurementSupplierEvent = sequelize.define('ProcurementSupplierEvent', {
  id: id(),
  supplier_id: reference('tbl_supplier'),
  actor_id: { type: DataTypes.INTEGER, references: { model: 'tbl_users', key: 'id' }, onDelete: 'RESTRICT' },
  action: required(DataTypes.STRING(60)),
  detail: DataTypes.JSON,
}, { tableName: 'tbl_procurement_supplier_event', updatedAt: false,
  indexes: [{ name: 'procurement_event_supplier', fields: ['supplier_id', 'id'] }] });

export const ProcurementRound = sequelize.define('ProcurementRound', {
  id: id(), code: { ...required(DataTypes.STRING(64)), unique: true },
  target_month: required(DataTypes.DATEONLY),
  status: { ...required(DataTypes.ENUM('draft', 'published', 'cancelled', 'awarded')), defaultValue: 'draft' },
  opens_at: DataTypes.DATE, closes_at: required(DataTypes.DATE), instructions: DataTypes.TEXT,
  created_by: actor(), publication_version: { ...required(DataTypes.INTEGER), defaultValue: 1 },
  cancellation_reason: DataTypes.TEXT,
}, { tableName: 'tbl_procurement_round' });
export const ProcurementRoundRequest = sequelize.define('ProcurementRoundRequest', {
  round_id: reference('tbl_procurement_round', true), request_id: reference('tbl_procurement_request', true),
}, { tableName: 'tbl_procurement_round_request' });
export const ProcurementRoundLine = sequelize.define('ProcurementRoundLine', {
  id: id(), round_id: reference('tbl_procurement_round'), item_id: reference('tbl_item'), unit_id: reference('tbl_uom'),
  item_name: required(DataTypes.STRING(255)), unit: required(DataTypes.STRING(255)),
  specification: DataTypes.TEXT, quantity: required(DataTypes.DECIMAL(14, 2)),
}, { tableName: 'tbl_procurement_round_line' });
export const ProcurementRoundAllocation = sequelize.define('ProcurementRoundAllocation', {
  id: id(), round_line_id: reference('tbl_procurement_round_line'),
  request_line_id: reference('tbl_procurement_request_line'), inventory_id: reference('tbl_inventory'),
  quantity: required(DataTypes.DECIMAL(14, 2)),
}, { tableName: 'tbl_procurement_round_allocation', indexes: [
  { unique: true, fields: ['round_line_id', 'request_line_id'] }, { fields: ['request_line_id'] },
] });
export const ProcurementInvitation = sequelize.define('ProcurementInvitation', {
  round_id: reference('tbl_procurement_round', true), supplier_id: reference('tbl_supplier', true),
  sent_at: DataTypes.DATE,
}, { tableName: 'tbl_procurement_invitation' });
export const ProcurementQuote = sequelize.define('ProcurementQuote', {
  id: id(), round_id: reference('tbl_procurement_round'), supplier_id: reference('tbl_supplier'),
  code: required(DataTypes.STRING(64)), revision: required(DataTypes.INTEGER),
  status: required(DataTypes.ENUM('draft', 'submitted')), submitted_at: DataTypes.DATE,
  submitted_by: actor(), delivery_days: DataTypes.INTEGER,
  freight: DataTypes.DECIMAL(14, 2), freight_basis: DataTypes.ENUM('per_order', 'per_delivery'),
  terms: DataTypes.TEXT, submission_key: { type: DataTypes.STRING(80), unique: true }, payload_hash: DataTypes.CHAR(64),
}, { tableName: 'tbl_procurement_quote', indexes: [{ unique: true, fields: ['round_id', 'supplier_id', 'revision'] }] });
export const ProcurementQuoteLine = sequelize.define('ProcurementQuoteLine', {
  id: id(), quote_id: reference('tbl_procurement_quote'), round_line_id: reference('tbl_procurement_round_line'),
  availability: required(DataTypes.ENUM('available', 'partial', 'unavailable')),
  quantity: required(DataTypes.DECIMAL(14, 2)), unit_rate: DataTypes.DECIMAL(14, 2), remarks: DataTypes.TEXT,
}, { tableName: 'tbl_procurement_quote_line', indexes: [{ unique: true, fields: ['quote_id', 'round_line_id'] }] });

export const ProcurementQuoteRejection = sequelize.define('ProcurementQuoteRejection', {
  quote_id: reference('tbl_procurement_quote', true), rejected_by: actor(), reason: required(DataTypes.TEXT),
}, { tableName: 'tbl_procurement_quote_rejection', updatedAt: false });
export const ProcurementAward = sequelize.define('ProcurementAward', {
  id: id(), round_id: { ...reference('tbl_procurement_round'), unique: true }, awarded_by: actor(),
  publication_version: required(DataTypes.INTEGER), rationale: DataTypes.TEXT,
  submission_key: { ...required(DataTypes.STRING(80)), unique: true }, payload_hash: required(DataTypes.CHAR(64)),
  total: required(DataTypes.DECIMAL(18, 2)),
}, { tableName: 'tbl_procurement_award' });
export const ProcurementAwardLine = sequelize.define('ProcurementAwardLine', {
  id: id(), award_id: reference('tbl_procurement_award'), allocation_id: reference('tbl_procurement_round_allocation'),
  quote_line_id: reference('tbl_procurement_quote_line'), supplier_id: reference('tbl_supplier'), inventory_id: reference('tbl_inventory'),
  quantity: required(DataTypes.DECIMAL(14, 2)), unit_rate: required(DataTypes.DECIMAL(14, 2)),
}, { tableName: 'tbl_procurement_award_line', indexes: [{ unique:true, fields:['award_id','allocation_id','quote_line_id'] }] });
export const ProcurementOrder = sequelize.define('ProcurementOrder', {
  id: id(), code: { ...required(DataTypes.STRING(64)), unique: true }, award_id: reference('tbl_procurement_award'),
  supplier_id: reference('tbl_supplier'), store_id: reference('tbl_store'), inventory_id: reference('tbl_inventory'),
  supplier_name: required(DataTypes.STRING(255)), inventory_name: required(DataTypes.STRING(255)),
  delivery_days: required(DataTypes.INTEGER), expected_at: required(DataTypes.DATE), terms: DataTypes.TEXT,
  freight: required(DataTypes.DECIMAL(14, 2)), freight_basis: required(DataTypes.ENUM('per_order','per_delivery')),
  goods_total: required(DataTypes.DECIMAL(18, 2)), total: required(DataTypes.DECIMAL(18, 2)), issued_by: actor(),
  cancellation_reason: DataTypes.TEXT, cancelled_by: { type: DataTypes.INTEGER, references:{ model:'tbl_users',key:'id' } }, cancelled_at: DataTypes.DATE,
}, { tableName: 'tbl_procurement_order', indexes:[{unique:true,fields:['award_id','supplier_id','inventory_id']}] });
export const ProcurementOrderLine = sequelize.define('ProcurementOrderLine', {
  id: id(), order_id: reference('tbl_procurement_order'), award_line_id: { ...reference('tbl_procurement_award_line'), unique:true },
  item_id: reference('tbl_item'), unit_id: reference('tbl_uom'), item_name: required(DataTypes.STRING(255)),
  unit: required(DataTypes.STRING(255)), specification: DataTypes.TEXT, quantity: required(DataTypes.DECIMAL(14, 2)),
  unit_rate: required(DataTypes.DECIMAL(14, 2)), amount: required(DataTypes.DECIMAL(18, 2)),
  cancelled_quantity: { ...required(DataTypes.DECIMAL(14, 2)), defaultValue:0 },
}, { tableName:'tbl_procurement_order_line' });
export const ProcurementDispatch = sequelize.define('ProcurementDispatch', {
  id: id(), order_id: reference('tbl_procurement_order'), actor_id: actor(),
  reference: required(DataTypes.STRING(100)), vehicle: DataTypes.STRING(100), expected_at: required(DataTypes.DATE),
  dispatched_at: required(DataTypes.DATE), submission_key: { ...required(DataTypes.STRING(80)), unique:true }, payload_hash: required(DataTypes.CHAR(64)),
}, { tableName:'tbl_procurement_dispatch' });
export const ProcurementDispatchLine = sequelize.define('ProcurementDispatchLine', {
  id:id(), dispatch_id:reference('tbl_procurement_dispatch'), order_line_id:reference('tbl_procurement_order_line'),
  quantity:required(DataTypes.DECIMAL(14, 2)),
}, { tableName:'tbl_procurement_dispatch_line', indexes:[{unique:true,fields:['dispatch_id','order_line_id']}] });

export const ProcurementReceipt = sequelize.define('ProcurementReceipt', {
  id: id(), order_id: reference('tbl_procurement_order'), inventory_id: reference('tbl_inventory'),
  code: { ...required(DataTypes.STRING(64)), unique: true }, received_by: actor(), received_at: required(DataTypes.DATE),
  remarks: DataTypes.TEXT, rating: DataTypes.TINYINT,
  submission_key: { ...required(DataTypes.STRING(80)), unique: true }, payload_hash: required(DataTypes.CHAR(64)),
}, { tableName: 'tbl_procurement_receipt' });

export const ProcurementReceiptLine = sequelize.define('ProcurementReceiptLine', {
  id: id(), receipt_id: reference('tbl_procurement_receipt'), order_line_id: reference('tbl_procurement_order_line'),
  delivered_quantity: required(DataTypes.DECIMAL(14, 2)), accepted_quantity: required(DataTypes.DECIMAL(14, 2)),
  refused_quantity: required(DataTypes.DECIMAL(14, 2)), refusal_reason: DataTypes.STRING(255),
  shortage_quantity: { ...required(DataTypes.DECIMAL(14, 2)), defaultValue: 0 }, shortage_reason: DataTypes.STRING(255),
  unit_rate: required(DataTypes.DECIMAL(14, 2)),
  batch_id: { type: DataTypes.INTEGER, references: { model: 'tbl_inventorybatch', key: 'id' } },
  transaction_id: { type: DataTypes.INTEGER, references: { model: 'tbl_inventorytransaction', key: 'id' } },
}, { tableName: 'tbl_procurement_receipt_line', indexes: [{ unique: true, fields: ['receipt_id', 'order_line_id'] }] });

export const ProcurementReceiptAdjustment = sequelize.define('ProcurementReceiptAdjustment', {
  id: id(), receipt_line_id: reference('tbl_procurement_receipt_line'),
  kind: required(DataTypes.ENUM('return','correction')), quantity: required(DataTypes.DECIMAL(14, 2)),
  reason: required(DataTypes.TEXT), actor_id: actor(), transaction_id: reference('tbl_inventorytransaction'),
  submission_key: { ...required(DataTypes.STRING(80)), unique: true }, payload_hash: required(DataTypes.CHAR(64)),
}, { tableName: 'tbl_procurement_receipt_adjustment' });

export const ProcurementReceiptAttachment = sequelize.define('ProcurementReceiptAttachment', {
  id: id(), receipt_id: reference('tbl_procurement_receipt'), uploaded_by: actor(),
  filename: required(DataTypes.STRING(255)), mime_type: required(DataTypes.STRING(64)),
  size: required(DataTypes.INTEGER), digest: required(DataTypes.CHAR(64)), content: required(DataTypes.BLOB('long')),
}, { tableName:'tbl_procurement_receipt_attachment', indexes:[{unique:true,fields:['receipt_id','digest']}] });

export const ProcurementInvoice = sequelize.define('ProcurementInvoice', {
  id: id(), order_id: reference('tbl_procurement_order'), supplier_id: reference('tbl_supplier'),
  invoice_number: required(DataTypes.STRING(100)), invoice_date: required(DataTypes.DATEONLY),
  currency: { ...required(DataTypes.STRING(3)), defaultValue: 'INR' },
  supplier_snapshot: required(DataTypes.JSON), buyer_snapshot: required(DataTypes.JSON),
  subtotal: required(DataTypes.DECIMAL(18,2)), tax: required(DataTypes.DECIMAL(18,2)),
  freight: required(DataTypes.DECIMAL(18,2)), freight_tax: required(DataTypes.DECIMAL(18,2)),
  rounding: required(DataTypes.DECIMAL(18,2)), total: required(DataTypes.DECIMAL(18,2)),
  status: { ...required(DataTypes.ENUM('to_match','held','approved','voided')), defaultValue: 'to_match' },
  hold_note: DataTypes.TEXT, decision_note: DataTypes.TEXT, created_by: actor(),
  decided_by: { type: DataTypes.INTEGER, references:{model:'tbl_users',key:'id'} }, decided_at: DataTypes.DATE,
  submission_key: { ...required(DataTypes.STRING(80)), unique:true }, payload_hash: required(DataTypes.CHAR(64)),
}, { tableName:'tbl_procurement_invoice', indexes:[{unique:true,fields:['supplier_id','invoice_number']}] });

export const ProcurementInvoiceLine = sequelize.define('ProcurementInvoiceLine', {
  id: id(), invoice_id: reference('tbl_procurement_invoice'), receipt_line_id: reference('tbl_procurement_receipt_line'),
  item_name: required(DataTypes.STRING(255)), unit: required(DataTypes.STRING(255)),
  quantity: required(DataTypes.DECIMAL(14,2)), order_rate: required(DataTypes.DECIMAL(14,2)),
  invoice_rate: required(DataTypes.DECIMAL(14,2)), taxable: required(DataTypes.DECIMAL(18,2)),
  tax_rate: required(DataTypes.DECIMAL(5,2)), tax: required(DataTypes.DECIMAL(18,2)), total: required(DataTypes.DECIMAL(18,2)),
}, { tableName:'tbl_procurement_invoice_line', indexes:[{unique:true,fields:['invoice_id','receipt_line_id']}] });

export const ProcurementPayment = sequelize.define('ProcurementPayment', {
  id: id(), order_id: reference('tbl_procurement_order'), supplier_id: reference('tbl_supplier'),
  code: { ...required(DataTypes.STRING(64)), unique:true }, payment_date: required(DataTypes.DATEONLY),
  amount: required(DataTypes.DECIMAL(18,2)), kind: { ...required(DataTypes.ENUM('payment','refund')), defaultValue:'payment' }, mode: required(DataTypes.ENUM('bank_transfer','upi','cheque','cash')),
  reference: { ...required(DataTypes.STRING(150)), unique:true }, remarks: DataTypes.TEXT, actor_id: actor(),
  reversed_at: DataTypes.DATE, reversed_by: { type: DataTypes.INTEGER, references:{model:'tbl_users',key:'id'} }, reversal_reason: DataTypes.TEXT,
  submission_key: { ...required(DataTypes.STRING(80)), unique:true }, payload_hash: required(DataTypes.CHAR(64)),
}, { tableName:'tbl_procurement_payment' });

export const ProcurementPaymentAllocation = sequelize.define('ProcurementPaymentAllocation', {
  id: id(), payment_id: reference('tbl_procurement_payment'), invoice_id: reference('tbl_procurement_invoice'),
  amount: required(DataTypes.DECIMAL(18,2)), actor_id: actor(),
  submission_key: { ...required(DataTypes.STRING(80)), unique:true }, payload_hash: required(DataTypes.CHAR(64)),
}, { tableName:'tbl_procurement_payment_allocation' });

export const ProcurementFinanceCredit = sequelize.define('ProcurementFinanceCredit', {
  id: id(), invoice_line_id: reference('tbl_procurement_invoice_line'), adjustment_id: reference('tbl_procurement_receipt_adjustment'),
  document_number: required(DataTypes.STRING(100)), document_date: required(DataTypes.DATEONLY),
  quantity: required(DataTypes.DECIMAL(14,2)), amount: required(DataTypes.DECIMAL(18,2)), reason: required(DataTypes.TEXT), actor_id: actor(),
  submission_key: { ...required(DataTypes.STRING(80)), unique:true }, payload_hash: required(DataTypes.CHAR(64)),
}, { tableName:'tbl_procurement_finance_credit' });

export const ProcurementInvoiceDecision = sequelize.define('ProcurementInvoiceDecision', {
  id: id(), invoice_id: reference('tbl_procurement_invoice'), actor_id: actor(),
  from_status: required(DataTypes.ENUM('to_match','held','approved','voided')),
  to_status: required(DataTypes.ENUM('held','approved','voided')), note: DataTypes.TEXT,
  decided_at: required(DataTypes.DATE),
}, { tableName:'tbl_procurement_invoice_decision', updatedAt:false });
