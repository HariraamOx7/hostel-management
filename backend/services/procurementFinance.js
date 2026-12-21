import { createHash, randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import sequelize from '../config/database.js';
import { can } from '../../shared/permissions.js';
import { schoolToday } from './inventoryBilling.js';
import { orderScope, scopedOrder } from './procurementOrders.js';
import { ProcurementOrder as Order, ProcurementOrderLine as OrderLine, ProcurementReceipt as Receipt,
  ProcurementReceiptLine as ReceiptLine, ProcurementReceiptAdjustment as Adjustment, ProcurementSupplierProfile as Profile,
  ProcurementInvoice as Invoice, ProcurementInvoiceLine as InvoiceLine, ProcurementPayment as Payment,
  ProcurementPaymentAllocation as Allocation, ProcurementFinanceCredit as Credit, ProcurementInvoiceDecision as Decision } from '../models/procurement.js';

const fail = (status,message) => { throw Object.assign(new Error(message),{status}); };
const minor = (value, signed=false) => {
  if(value===null||value===undefined||value===''||typeof value==='boolean')fail(400,'Enter a valid amount or quantity.');
  const number=Number(value), units=Math.round(number*100);
  if(!Number.isSafeInteger(units)||Math.abs(number*100-units)>0.0001||(!signed&&units<0))fail(400,'Use amounts with at most two decimal places.');
  return units;
};
const decimal = value => value/100;
const money = (qty, rate) => {
  const result=Number((BigInt(qty)*BigInt(rate)+50n)/100n);
  if(!Number.isSafeInteger(result))fail(400,'Amount exceeds supported range.');
  return result;
};
const taxAmount = (amount, rate) => Number((BigInt(amount)*BigInt(rate)+5000n)/10000n);
const publicAllocation = row => ({id:row.id,payment_id:row.payment_id,invoice_id:row.invoice_id,amount:Number(row.amount)});
const publicCredit = row => ({id:row.id,invoice_line_id:row.invoice_line_id,document_number:row.document_number,document_date:row.document_date,quantity:Number(row.quantity),amount:Number(row.amount),reason:row.reason});
const sum = (rows, field) => rows.reduce((total,row)=>total+minor(row[field]),0);
const idValue = value => { const id=Number(value);if(!Number.isSafeInteger(id)||id<=0)fail(400,'Choose a valid record.');return id; };
const text = (value,max=2000,required=false) => {
  const result=typeof value==='string'?value.trim():'';
  if(result.length>max||(required&&!result))fail(400,'Enter the required document details.');
  return result;
};
const date = value => {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||
    new Date(value).toISOString().slice(0,10)!==value||value>schoolToday())fail(400,'Enter a valid document date.');
  return value;
};
const key = value => {if(typeof value!=='string'||!/^[\w-]{16,80}$/.test(value))fail(400,'A submission key is required.');return value;};
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function permission(req,action) {
  if(req.user.role==='supplier'||!can(req.screenPermissions?.grants,req.user.role,'procurement-finance',action))fail(403,'Finance permission required.');
}
async function orderRows(req,orderId) {
  const where=await orderScope(req);
  return Order.findAll({where:{...where,...(orderId?{id:idValue(orderId)}:{})},order:[['id','DESC']]});
}
async function scopedInvoice(req,id,transaction) {
  const invoice=await Invoice.findByPk(idValue(id),{transaction});
  if(!invoice)fail(404,'Invoice unavailable.');
  const order=await scopedOrder(req,invoice.order_id,transaction);
  if(req.user.role==='supplier'&&invoice.status!=='approved')fail(404,'Invoice unavailable.');
  return {invoice:transaction?await Invoice.findByPk(invoice.id,{transaction,lock:transaction.LOCK.UPDATE}):invoice,order};
}
async function scopedPayment(req,id,transaction) {
  const payment=await Payment.findByPk(idValue(id),{transaction});
  if(!payment)fail(404,'Payment unavailable.');
  const order=await scopedOrder(req,payment.order_id,transaction);
  return {payment:transaction?await Payment.findByPk(payment.id,{transaction,lock:transaction.LOCK.UPDATE}):payment,order};
}
async function receiptAvailability(orderId,transaction) {
  const receipts=await Receipt.findAll({where:{order_id:orderId},transaction,raw:true});
  const lines=receipts.length?await ReceiptLine.findAll({where:{receipt_id:receipts.map(row=>row.id)},transaction,raw:true}):[];
  if(!lines.length)return [];
  const ids=lines.map(row=>row.id);
  const [orderLines,allocated,adjustments]=await Promise.all([
    OrderLine.findAll({where:{order_id:orderId},transaction,raw:true}),
    InvoiceLine.findAll({where:{receipt_line_id:ids},transaction,raw:true}),
    Adjustment.findAll({where:{receipt_line_id:ids},transaction,raw:true}),
  ]);
  const invoices=allocated.length?await Invoice.findAll({where:{id:allocated.map(row=>row.invoice_id)},transaction,raw:true}):[];
  const activeAllocated=allocated.filter(row=>invoices.some(invoice=>invoice.id===row.invoice_id&&invoice.status!=='voided'));
  const credits=activeAllocated.length?await Credit.findAll({where:{invoice_line_id:activeAllocated.map(row=>row.id)},transaction,raw:true}):[];
  return lines.map(line=>{
    const orderLine=orderLines.find(row=>row.id===line.order_line_id);
    const matched=activeAllocated.filter(row=>row.receipt_line_id===line.id);
    const returned=sum(adjustments.filter(row=>row.receipt_line_id===line.id),'quantity');
    const credited=sum(credits.filter(row=>matched.some(item=>item.id===row.invoice_line_id)),'quantity');
    const accepted=minor(line.accepted_quantity)-returned, invoiced=sum(matched,'quantity')-credited;
    return {id:line.id,receipt_code:receipts.find(row=>row.id===line.receipt_id).code,item_name:orderLine.item_name,unit:orderLine.unit,
      accepted:decimal(accepted),invoiced:decimal(invoiced),available:decimal(Math.max(0,accepted-invoiced)),order_rate:Number(line.unit_rate)};
  });
}
async function invoiceDetail(invoice,order,transaction) {
  const lines=await InvoiceLine.findAll({where:{invoice_id:invoice.id},transaction,raw:true});
  const allocations=await Allocation.findAll({where:{invoice_id:invoice.id},transaction,raw:true});
  const payments=allocations.length?await Payment.findAll({where:{id:allocations.map(row=>row.payment_id)},transaction,raw:true}):[];
  const credits=lines.length?await Credit.findAll({where:{invoice_line_id:lines.map(row=>row.id)},transaction,raw:true}):[];
  const paid=sum(allocations.filter(row=>payments.some(payment=>payment.id===row.payment_id&&!payment.reversed_at&&payment.kind!=='refund')),'amount');
  const refunded=sum(allocations.filter(row=>payments.some(payment=>payment.id===row.payment_id&&!payment.reversed_at&&payment.kind==='refund')),'amount');
  const credited=sum(credits,'amount');
  const balance=minor(invoice.total)-paid+refunded-credited;
  return {id:invoice.id,order_id:order.id,order_code:order.code,supplier_name:order.supplier_name,inventory_name:order.inventory_name,
    invoice_number:invoice.invoice_number,invoice_date:invoice.invoice_date,status:invoice.status,hold_note:invoice.hold_note,decision_note:invoice.decision_note,
    supplier_snapshot:invoice.supplier_snapshot,buyer_snapshot:invoice.buyer_snapshot,subtotal:Number(invoice.subtotal),tax:Number(invoice.tax),
    freight:Number(invoice.freight),freight_tax:Number(invoice.freight_tax),rounding:Number(invoice.rounding),total:Number(invoice.total),
    paid:decimal(paid),refunded:decimal(refunded),credited:decimal(credited),balance:decimal(balance),lines,credits:credits.map(publicCredit),
    allocations:allocations.map(row=>({...publicAllocation(row),payment:publicPayment(payments.find(payment=>payment.id===row.payment_id))}))};
}
function publicPayment(row) {
  if(!row)return null;
  return {id:row.id,order_id:row.order_id,code:row.code,payment_date:row.payment_date,amount:Number(row.amount),kind:row.kind,mode:row.mode,
    reference:row.reference,remarks:row.remarks,reversed_at:row.reversed_at,reversal_reason:row.reversal_reason};
}
async function paymentDetail(payment,order,transaction) {
  const allocations=await Allocation.findAll({where:{payment_id:payment.id},transaction,raw:true});
  return {...publicPayment(payment),order_code:order.code,supplier_name:order.supplier_name,inventory_name:order.inventory_name,
    allocations:allocations.map(publicAllocation),unallocated:payment.reversed_at?0:decimal(minor(payment.amount)-sum(allocations,'amount'))};
}
export async function financeList(req,orderId) {
  const orders=await orderRows(req,orderId);
  if(orderId&&!orders.length)fail(404,'Purchase order unavailable.');
  const ids=orders.map(order=>order.id);
  const invoices=ids.length?await Invoice.findAll({where:{order_id:ids,...(req.user.role==='supplier'?{status:'approved'}:{})},order:[['id','DESC']]}):[];
  const payments=ids.length?await Payment.findAll({where:{order_id:ids},order:[['id','DESC']]}):[];
  return {orders:orders.map(order=>({id:order.id,code:order.code,supplier_name:order.supplier_name,inventory_name:order.inventory_name,total:Number(order.total)})),
    invoices:await Promise.all(invoices.map(async invoice=>visibleInvoice(req,await invoiceDetail(invoice,orders.find(order=>order.id===invoice.order_id))))),
    payments:await Promise.all(payments.map(payment=>paymentDetail(payment,orders.find(order=>order.id===payment.order_id))))};
}
export async function orderFinance(req,orderId) {
  const result=await financeList(req,orderId);
  if(req.user.role==='mess'&&!can(req.screenPermissions?.grants,'mess','procurement-finance')){
    return {invoices:result.invoices.map(row=>({id:row.id,invoice_number:row.invoice_number,status:row.status,
      total:row.total,paid:row.paid,refunded:row.refunded,credited:row.credited,balance:row.balance})),payments:[]};
  }
  return result;
}
export async function matchable(req,id) {
  permission(req,'create');
  const order=await scopedOrder(req,id);
  return {order_id:order.id,order_code:order.code,freight:Number(order.freight),lines:await receiptAvailability(order.id)};
}
function visibleInvoice(req,invoice){
  if(req.user.role==='supplier'){delete invoice.decision_note;delete invoice.hold_note;}
  return invoice;
}
export async function getInvoice(req,id) {
  const {invoice,order}=await scopedInvoice(req,id);
  const detail=await invoiceDetail(invoice,order);
  const availability=await receiptAvailability(order.id);
  if(req.user.role!=='supplier')detail.decisions=await Decision.findAll({where:{invoice_id:invoice.id},attributes:['id','from_status','to_status','note','decided_at','actor_id'],order:[['id','ASC']]});
  detail.lines=detail.lines.map(line=>{
    const receipt=availability.find(row=>row.id===line.receipt_line_id);
    const credited=detail.credits.filter(row=>row.invoice_line_id===line.id).reduce((total,row)=>total+Number(row.quantity),0);
    return {...line,accepted:receipt?.accepted??0,already_invoiced:Math.max(0,(receipt?.invoiced??0)-(invoice.status==='voided'?0:Number(line.quantity)-credited))};
  });
  return visibleInvoice(req,detail);
}
export async function getPayment(req,id) {const {payment,order}=await scopedPayment(req,id);return paymentDetail(payment,order);}
export async function createInvoice(req,id) {
  permission(req,'create');
  const submission_key=key(req.body.submission_key),invoice_number=text(req.body.invoice_number,100,true),invoice_date=date(req.body.invoice_date);
  const freight=minor(req.body.freight??0),freightTaxRate=minor(req.body.freight_tax_rate??0),rounding=minor(req.body.rounding??0,true);
  if(freightTaxRate>10000||Math.abs(rounding)>100)fail(400,'Check freight tax and rounding.');
  const buyerName=text(req.body.buyer_name,255),buyerAddress=text(req.body.buyer_address,1000,true),buyerTax=text(req.body.buyer_tax_id,50);
  if(!Array.isArray(req.body.lines)||!req.body.lines.length||req.body.lines.length>250)fail(400,'Choose receipt lines.');
  const entries=req.body.lines.map(row=>({receipt_line_id:idValue(row.receipt_line_id),quantity:minor(row.quantity),
    invoice_rate:minor(row.invoice_rate),tax_rate:minor(row.tax_rate)})).sort((a,b)=>a.receipt_line_id-b.receipt_line_id);
  if(new Set(entries.map(row=>row.receipt_line_id)).size!==entries.length||entries.some(row=>!row.quantity||row.tax_rate>10000))fail(400,'Check quantities and tax rates.');
  const payload_hash=hash({id:Number(id),invoice_number,invoice_date,freight,freightTaxRate,rounding,buyerName,buyerAddress,buyerTax,entries});
  return sequelize.transaction({isolationLevel:'READ COMMITTED'},async transaction=>{
    const order=await scopedOrder(req,id,transaction);
    const existing=await Invoice.findOne({where:{submission_key},transaction});
    if(existing){if(existing.order_id!==order.id||existing.payload_hash!==payload_hash||existing.created_by!==req.user.userId)fail(409,'Submission key already used.');return invoiceDetail(existing,order,transaction);}
    if(await Invoice.findOne({where:{supplier_id:order.supplier_id,invoice_number},transaction}))fail(409,'This supplier invoice number already exists.');
    const available=await receiptAvailability(order.id,transaction);
    const lines=entries.map(row=>{
      const match=available.find(line=>line.id===row.receipt_line_id);
      if(!match||row.quantity>minor(match.available))fail(409,'Invoice quantity exceeds available accepted goods.');
      const taxable=money(row.quantity,row.invoice_rate),tax=taxAmount(taxable,row.tax_rate);
      return {receipt_line_id:row.receipt_line_id,item_name:match.item_name,unit:match.unit,quantity:decimal(row.quantity),order_rate:match.order_rate,
        invoice_rate:decimal(row.invoice_rate),taxable:decimal(taxable),tax_rate:decimal(row.tax_rate),tax:decimal(tax),total:decimal(taxable+tax)};
    });
    const subtotal=sum(lines,'taxable'),lineTax=sum(lines,'tax'),freight_tax=taxAmount(freight,freightTaxRate),total=subtotal+lineTax+freight+freight_tax+rounding;
    if(total<=0||!Number.isSafeInteger(total))fail(400,'Invoice total must be positive.');
    const profile=await Profile.findByPk(order.supplier_id,{transaction});
    const supplier_snapshot={name:order.supplier_name,address:[profile?.address_line1,profile?.address_line2,profile?.city,profile?.state,profile?.pin].filter(Boolean).join(', '),tax_id:profile?.gst||null};
    const invoice=await Invoice.create({order_id:order.id,supplier_id:order.supplier_id,invoice_number,invoice_date,supplier_snapshot,
      buyer_snapshot:{name:buyerName||order.inventory_name,address:buyerAddress,tax_id:buyerTax},subtotal:decimal(subtotal),tax:decimal(lineTax),freight:decimal(freight),
      freight_tax:decimal(freight_tax),rounding:decimal(rounding),total:decimal(total),created_by:req.user.userId,submission_key,payload_hash},{transaction});
    await InvoiceLine.bulkCreate(lines.map(line=>({...line,invoice_id:invoice.id})),{transaction});
    return invoiceDetail(invoice,order,transaction);
  });
}
export async function decideInvoice(req,id,decision) {
  permission(req,'approve');
  const note=text(req.body.note,2000,decision==='held'||decision==='voided');
  return sequelize.transaction({isolationLevel:'READ COMMITTED'},async transaction=>{
    const {invoice,order}=await scopedInvoice(req,id,transaction);
    if(invoice.status==='approved'||invoice.status==='voided')fail(409,'Invoice has already been finalized.');
    if(decision==='approved'){
      const detail=await invoiceDetail(invoice,order,transaction);
      const available=await receiptAvailability(order.id,transaction);
      if(detail.lines.some(line=>{const item=available.find(row=>row.id===line.receipt_line_id);return !item||item.invoiced>item.accepted;}))fail(409,'Receipt quantities changed. Resolve the invoice before approving.');
      const invoices=(await Invoice.findAll({where:{order_id:order.id},transaction,raw:true})).filter(row=>row.status!=='voided');
      const invoicedLines=await InvoiceLine.findAll({where:{invoice_id:invoices.map(row=>row.id)},transaction,raw:true});
      const receiptLines=await ReceiptLine.findAll({where:{id:invoicedLines.map(row=>row.receipt_line_id)},transaction,raw:true});
      const freightLimit=minor(order.freight)*(order.freight_basis==='per_order'?1:new Set(receiptLines.map(row=>row.receipt_id)).size);
      const freightExceeded=sum(invoices,'freight')>freightLimit;
      if((detail.lines.some(line=>minor(line.invoice_rate)!==minor(line.order_rate))||freightExceeded)&&!note)fail(400,'Enter a decision note for rate or freight differences.');
    }
    const decided_at=new Date();
    await Decision.create({invoice_id:invoice.id,actor_id:req.user.userId,from_status:invoice.status,to_status:decision,note,decided_at},{transaction});
    await invoice.update({status:decision,hold_note:decision==='held'?note:null,decision_note:note,decided_by:req.user.userId,decided_at},{transaction});
    return invoiceDetail(invoice,order,transaction);
  });
}
export async function recordPayment(req) {
  permission(req,'create');
  const orderId=idValue(req.body.order_id),invoiceId=req.body.invoice_id?idValue(req.body.invoice_id):null;
  const amount=minor(req.body.amount),payment_date=date(req.body.payment_date),reference=text(req.body.reference,150,true),remarks=text(req.body.remarks);
  const mode=req.body.mode,submission_key=key(req.body.submission_key),kind=req.body.kind||'payment';
  if(!amount||!['payment','refund'].includes(kind)||kind==='refund'&&!invoiceId||!['bank_transfer','upi','cheque','cash'].includes(mode))fail(400,'Enter payment amount and mode.');
  const payload_hash=hash({orderId,invoiceId,amount,payment_date,reference,remarks,mode,kind});
  return sequelize.transaction({isolationLevel:'READ COMMITTED'},async transaction=>{
    const order=await scopedOrder(req,orderId,transaction);
    const replay=await Payment.findOne({where:{submission_key},transaction});
    if(replay){if(replay.order_id!==order.id||replay.payload_hash!==payload_hash||replay.actor_id!==req.user.userId)fail(409,'Submission key already used.');return paymentDetail(replay,order,transaction);}
    if(await Payment.findOne({where:{reference},transaction}))fail(409,'This payment reference is already recorded.');
    if(invoiceId){
      const invoice=await Invoice.findOne({where:{id:invoiceId,order_id:order.id},transaction});
      if(!invoice||invoice.status!=='approved')fail(409,'Choose an approved invoice for this order.');
      const balance=minor((await invoiceDetail(invoice,order,transaction)).balance,true);
      if(amount>(kind==='refund'?-balance:balance))fail(409,kind==='refund'?'Refund exceeds supplier credit.':'Payment exceeds invoice balance.');
    }else{
      const previous=await Payment.findAll({where:{order_id:order.id,reversed_at:null},transaction,raw:true});
      const lines=await OrderLine.findAll({where:{order_id:order.id},transaction,raw:true});
      const goods=lines.reduce((total,line)=>total+money(minor(line.quantity)-minor(line.cancelled_quantity),minor(line.unit_rate)),0);
      const commitment=goods?goods+minor(order.freight):0;
      const paid=sum(previous.filter(row=>row.kind!=='refund'),'amount')-sum(previous.filter(row=>row.kind==='refund'),'amount');
      if(amount>commitment-paid)fail(409,'Advance exceeds the remaining order commitment.');
    }
    const payment=await Payment.create({order_id:order.id,supplier_id:order.supplier_id,code:'PAY-'+randomUUID().replaceAll('-','').slice(0,16).toUpperCase(),
      payment_date,amount:decimal(amount),kind,mode,reference,remarks,actor_id:req.user.userId,submission_key,payload_hash},{transaction});
    if(invoiceId)await Allocation.create({payment_id:payment.id,invoice_id:invoiceId,amount:decimal(amount),actor_id:req.user.userId,submission_key,payload_hash},{transaction});
    return paymentDetail(payment,order,transaction);
  });
}
export async function allocatePayment(req,id) {
  permission(req,'create');
  const invoiceId=idValue(req.body.invoice_id),amount=minor(req.body.amount),submission_key=key(req.body.submission_key);
  if(!amount)fail(400,'Enter allocation amount.');
  const payload_hash=hash({id:Number(id),invoiceId,amount});
  return sequelize.transaction({isolationLevel:'READ COMMITTED'},async transaction=>{
    const {payment,order}=await scopedPayment(req,id,transaction);
    const replay=await Allocation.findOne({where:{submission_key},transaction});
    if(replay){if(replay.payment_id!==payment.id||replay.payload_hash!==payload_hash||replay.actor_id!==req.user.userId)fail(409,'Submission key already used.');return paymentDetail(payment,order,transaction);}
    const invoice=await Invoice.findOne({where:{id:invoiceId,order_id:order.id},transaction});
    if(payment.reversed_at||payment.kind==='refund'||!invoice||invoice.status!=='approved')fail(409,'Choose an approved invoice for an active payment.');
    const detail=await paymentDetail(payment,order,transaction);
    if(amount>minor(detail.unallocated)||amount>minor((await invoiceDetail(invoice,order,transaction)).balance,true))fail(409,'Allocation exceeds the remaining balance.');
    await Allocation.create({payment_id:payment.id,invoice_id:invoiceId,amount:decimal(amount),actor_id:req.user.userId,submission_key,payload_hash},{transaction});
    return paymentDetail(payment,order,transaction);
  });
}
export async function reversePayment(req,id) {
  permission(req,'approve');
  const reason=text(req.body.reason,2000,true);
  return sequelize.transaction({isolationLevel:'READ COMMITTED'},async transaction=>{
    const {payment,order}=await scopedPayment(req,id,transaction);
    if(payment.reversed_at){if(payment.reversed_by===req.user.userId&&payment.reversal_reason===reason)return paymentDetail(payment,order,transaction);fail(409,'Payment is already reversed.');}
    await payment.update({reversed_at:new Date(),reversed_by:req.user.userId,reversal_reason:reason},{transaction});
    return paymentDetail(payment,order,transaction);
  });
}
export async function creditInvoice(req,id) {
  permission(req,'approve');
  const invoiceLineId=idValue(req.body.invoice_line_id),adjustmentId=idValue(req.body.adjustment_id),quantity=minor(req.body.quantity);
  const document_number=text(req.body.document_number,100,true),document_date=date(req.body.document_date),reason=text(req.body.reason,2000,true),submission_key=key(req.body.submission_key);
  if(!quantity)fail(400,'Enter credit quantity.');
  const payload_hash=hash({id:Number(id),invoiceLineId,adjustmentId,quantity,document_number,document_date,reason});
  return sequelize.transaction({isolationLevel:'READ COMMITTED'},async transaction=>{
    const {invoice,order}=await scopedInvoice(req,id,transaction);
    if(invoice.status!=='approved')fail(409,'Approve the invoice before posting a credit.');
    const replay=await Credit.findOne({where:{submission_key},transaction});
    if(replay){if(replay.invoice_line_id!==invoiceLineId||replay.payload_hash!==payload_hash||replay.actor_id!==req.user.userId)fail(409,'Submission key already used.');return invoiceDetail(invoice,order,transaction);}
    const line=await InvoiceLine.findOne({where:{id:invoiceLineId,invoice_id:invoice.id},transaction});
    const adjustment=line&&await Adjustment.findOne({where:{id:adjustmentId,receipt_line_id:line.receipt_line_id},transaction});
    if(!line||!adjustment)fail(404,'Linked receipt adjustment unavailable.');
    const related=await Credit.findAll({where:{adjustment_id:adjustment.id},transaction,raw:true});
    const lineCredits=await Credit.findAll({where:{invoice_line_id:line.id},transaction,raw:true});
    if(quantity>minor(adjustment.quantity)-sum(related,'quantity')||quantity>minor(line.quantity)-sum(lineCredits,'quantity'))fail(409,'Credit exceeds the returned or invoiced quantity.');
    const previousQty=sum(lineCredits,'quantity'),newQty=previousQty+quantity;
    const cumulative=qty=>Number((BigInt(minor(line.total))*BigInt(qty)+BigInt(minor(line.quantity))/2n)/BigInt(minor(line.quantity)));
    const amount=cumulative(newQty)-cumulative(previousQty);
    if(lineCredits.some(row=>row.document_number.toLowerCase()===document_number.toLowerCase()&&row.adjustment_id===adjustment.id))fail(409,'This credit note is already recorded for the receipt adjustment.');
    await Credit.create({invoice_line_id:line.id,adjustment_id:adjustment.id,document_number,document_date,quantity:decimal(quantity),amount:decimal(amount),reason,actor_id:req.user.userId,submission_key,payload_hash},{transaction});
    return invoiceDetail(invoice,order,transaction);
  });
}
export async function creditOptions(req,id) {
  permission(req,'approve');
  const {invoice}=await scopedInvoice(req,id);
  const lines=await InvoiceLine.findAll({where:{invoice_id:invoice.id},raw:true});
  const adjustments=lines.length?await Adjustment.findAll({where:{receipt_line_id:lines.map(line=>line.receipt_line_id)},raw:true}):[];
  const allCredits=adjustments.length?await Credit.findAll({where:{adjustment_id:adjustments.map(row=>row.id)},raw:true}):[];
  const lineCredits=lines.length?await Credit.findAll({where:{invoice_line_id:lines.map(row=>row.id)},raw:true}):[];
  return adjustments.flatMap(adjustment=>lines.filter(line=>line.receipt_line_id===adjustment.receipt_line_id).map(line=>({
    id:adjustment.id,invoice_line_id:line.id,item_name:line.item_name,quantity:decimal(Math.min(minor(adjustment.quantity)-sum(allCredits.filter(row=>row.adjustment_id===adjustment.id),'quantity'),minor(line.quantity)-sum(lineCredits.filter(row=>row.invoice_line_id===line.id),'quantity'))),reason:adjustment.reason}))).filter(row=>row.quantity>0);
}
export async function invoicePdf(req,id,res) {
  const invoice=await getInvoice(req,id);
  const doc=new PDFDocument({size:'A4',margin:45});
  res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition','attachment; filename="invoice-'+invoice.id+'.pdf"');
  doc.pipe(res);
  doc.fontSize(18).text('Supplier invoice '+invoice.invoice_number).moveDown().fontSize(11)
    .text(invoice.order_code+' | '+invoice.invoice_date).text(invoice.supplier_snapshot.name).text(invoice.supplier_snapshot.address||'')
    .text('Supplier tax ID: '+(invoice.supplier_snapshot.tax_id||'--')).text(invoice.buyer_snapshot.name).text(invoice.buyer_snapshot.address)
    .text('Buyer tax ID: '+(invoice.buyer_snapshot.tax_id||'--')).moveDown();
  for(const line of invoice.lines)doc.text(line.item_name+' | '+line.quantity+' '+line.unit+' | INR '+line.invoice_rate+' | Tax '+line.tax_rate+'% | INR '+line.total);
  doc.moveDown().text('Subtotal: INR '+invoice.subtotal).text('Tax: INR '+invoice.tax).text('Freight: INR '+invoice.freight)
    .text('Freight tax: INR '+invoice.freight_tax).text('Rounding: INR '+invoice.rounding).fontSize(14).text('Total: INR '+invoice.total)
    .fontSize(11).text('Paid: INR '+invoice.paid).text('Credits: INR '+invoice.credited).text('Refunds: INR '+invoice.refunded).text('Balance: INR '+invoice.balance);
  doc.end();
}

export async function paymentPdf(req,id,res) {
  const payment=await getPayment(req,id);
  const doc=new PDFDocument({size:'A4',margin:45});
  res.setHeader('Content-Type','application/pdf');
  res.setHeader('Content-Disposition','attachment; filename="'+payment.code+'.pdf"');
  doc.pipe(res);
  doc.fontSize(18).text(payment.kind==='refund'?'Supplier refund record':'Supplier payment record').moveDown()
    .fontSize(12).text(payment.code).text(payment.order_code).text(payment.supplier_name).text(payment.inventory_name)
    .text('Date: '+payment.payment_date).text('Mode: '+payment.mode.replaceAll('_',' '))
    .text('Reference: '+payment.reference).fontSize(14).text('Amount: INR '+payment.amount)
    .fontSize(11).text('Unallocated: INR '+payment.unallocated);
  if(payment.reversed_at)doc.moveDown().text('Reversed: '+payment.reversal_reason);
  if(payment.remarks)doc.moveDown().text(payment.remarks);
  for(const allocation of payment.allocations)doc.text('Invoice #'+allocation.invoice_id+' | INR '+allocation.amount);
  doc.end();
}
