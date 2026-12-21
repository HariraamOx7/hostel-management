import { queueProcurementEvent } from './procurementNotifications.js';
import { createHash, randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import PDFDocument from 'pdfkit';
import sequelize from '../config/database.js';
import { Supplier, InventoryBatch, InventoryTransaction, ItemStock } from '../models/index.js';
import { inventoryPolicy, assertBillingOpen, schoolToday } from './inventoryBilling.js';
import { messInventoryContext } from './inventoryScope.js';
import { RECEIVED_ORDER_PREFIX } from './receivedPurchaseOrder.js';
import { postInventoryPurchase } from './inventoryPurchase.js';
import { loadHistoricalStockItemLinks, historicalStockItemError } from './historicalStockItemLinks.js';
import { procurementInventories } from './procurementAccess.js';
import { loadRound } from './procurementBidding.js';
import { ProcurementQuote as Quote, ProcurementQuoteLine as QuoteLine, ProcurementQuoteRejection as Rejection,
  ProcurementAward as Award, ProcurementAwardLine as AwardLine, ProcurementOrder as Order, ProcurementOrderLine as OrderLine,
  ProcurementDispatch as Dispatch, ProcurementDispatchLine as DispatchLine, ProcurementReceipt as Receipt, ProcurementReceiptLine as ReceiptLine, ProcurementReceiptAdjustment as Adjustment, ProcurementReceiptAttachment as Attachment } from '../models/procurement.js';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const read = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
const minor = value => {
  if (value == null || value === '' || !Number.isFinite(Number(value))) fail(400, 'Enter a valid quantity or amount.');
  const result = Math.round(Number(value) * 100);
  if (result < 0 || !Number.isSafeInteger(result) || Math.abs(Number(value)*100-result)>0.0001) fail(400, 'Enter a nonnegative amount with at most two decimals.');
  return result;
};
const decimal = value => value / 100;
const lineValue = (quantity, rate) => {
  const result = Number((BigInt(quantity)*BigInt(rate)+50n)/100n);
  if (!Number.isSafeInteger(result)) fail(400, 'Order value exceeds the supported range.');
  return result;
};
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const key = value => {
  if (typeof value !== 'string' || !/^[\w-]{16,80}$/.test(value)) fail(400, 'A valid submission key is required.');
  return value;
};
const reason = value => {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) fail(400, 'Enter a reason.');
  return value.trim();
};
const code = prefix => prefix + '-' + randomUUID().replaceAll('-','').slice(0,16).toUpperCase();
const latest = rows => [...new Map(rows.slice().sort((a,b)=>a.revision-b.revision).map(row=>[row.supplier_id,row])).values()];

async function comparisonData(req, id, transaction) {
  const data = await loadRound(req, id, transaction);
  const quotes = latest(await Quote.findAll({ where:{round_id:data.round.id,status:'submitted'}, transaction, raw:true }));
  if(transaction&&quotes.length){
    // Supplier assignment and activation writers lock the same supplier rows.
    await Supplier.findAll({where:{id:quotes.map(q=>q.supplier_id)},order:[['id','ASC']],transaction,lock:transaction.LOCK.UPDATE});
    await read('SELECT st.id FROM tbl_store st JOIN tbl_procurement_seller link ON link.store_id=st.id WHERE link.supplier_id IN (:ids) ORDER BY st.id FOR UPDATE',{ids:quotes.map(q=>q.supplier_id)},transaction);
  }
  const rejected = quotes.length ? await Rejection.findAll({where:{quote_id:quotes.map(q=>q.id)},transaction,raw:true}) : [];
  const suppliers = await read(`SELECT s.id,s.name,link.store_id, COUNT(DISTINCT si.inventory_id) AS coverage
    FROM tbl_supplier s JOIN tbl_procurement_supplier_profile p ON p.supplier_id=s.id AND p.onboarding_status='active'
    JOIN tbl_procurement_seller link ON link.supplier_id=s.id JOIN tbl_store st ON st.id=link.store_id AND st.is_active=1
    JOIN tbl_procurement_supplier_inventory si ON si.supplier_id=s.id AND si.inventory_id IN (:destinations)
    WHERE s.is_active=1 GROUP BY s.id,s.name,link.store_id`, {destinations:data.destinations}, transaction);
  const quoteLines = quotes.length ? await QuoteLine.findAll({where:{quote_id:quotes.map(q=>q.id)},transaction,raw:true}) : [];
  const offers = quotes.map(quote=>{
    const supplier=suppliers.find(s=>s.id===quote.supplier_id);
    const rejection=rejected.find(row=>row.quote_id===quote.id);
    return {...quote, supplier_name:supplier?.name||data.invitations.find(i=>i.supplier_id===quote.supplier_id)?.supplier_id,
      store_id:supplier?.store_id, eligible:!rejection&&!!supplier&&Number(supplier.coverage)===data.destinations.length,
      rejection:rejection?.reason, lines:quoteLines.filter(line=>line.quote_id===quote.id)};
  });
  return {...data, offers};
}

// Quantities are represented in hundredths and rates in paise. Each source
// allocation is consumed exactly once and each supplier/destination gets a PO.
export function priceSelection(data, selection) {
  if (!Array.isArray(selection) || !selection.length) fail(400,'Select quantities to award.');
  const offers = data.offers.filter(q=>q.eligible);
  const picked = [];
  const used = new Set();
  for (const row of selection) {
    const quote = offers.find(q=>q.id===Number(row.quote_id));
    const offer = quote?.lines.find(line=>line.round_line_id===Number(row.round_line_id));
    const quantity = minor(row.quantity);
    const line = data.lines.find(item=>item.id===Number(row.round_line_id));
    if (!offer || !line || !quantity || offer.availability==='unavailable' || quantity>minor(offer.quantity) || offer.unit_rate==null) fail(409,'A selected offer is unavailable or exceeds its offered quantity.');
    const identity=quote.id+':'+line.id;
    if (used.has(identity)) fail(400,'Combine duplicate award selections.');
    used.add(identity);
    picked.push({quote,offer,line,quantity});
  }
  const groups = new Map();
  for (const line of data.lines) {
    const choices=picked.filter(row=>row.line.id===line.id).sort((a,b)=>a.quote.supplier_id-b.quote.supplier_id);
    if (choices.reduce((sum,row)=>sum+row.quantity,0)!==minor(line.quantity)) fail(400,'Allocate the complete required quantity for every item.');
    const allocations=data.allocations.filter(a=>a.round_line_id===line.id).sort((a,b)=>a.id-b.id).map(a=>({...a,left:minor(a.quantity)}));
    for (const row of choices) {
      let left=row.quantity;
      for (const a of allocations) {
        const take=Math.min(left,a.left); if (!take) continue;
        left-=take; a.left-=take;
        const groupKey=row.quote.supplier_id+':'+a.inventory_id;
        if (!groups.has(groupKey)) groups.set(groupKey,{supplier_id:row.quote.supplier_id,supplier_name:row.quote.supplier_name,store_id:row.quote.store_id,
          inventory_id:a.inventory_id,inventory_name:a.inventory_name,freight:decimal(minor(row.quote.freight)),freight_basis:row.quote.freight_basis,
          delivery_days:row.quote.delivery_days,terms:row.quote.terms,lines:[],goods_total:0});
        const group=groups.get(groupKey), rate=minor(row.offer.unit_rate), amount=lineValue(take,rate);
        group.lines.push({allocation_id:a.id,quote_line_id:row.offer.id,quote_id:row.quote.id,item_id:line.item_id,unit_id:line.unit_id,
          item_name:line.item_name,unit:line.unit,specification:line.specification,quantity:decimal(take),unit_rate:decimal(rate),amount:decimal(amount)});
        group.goods_total+=amount;
        if(!Number.isSafeInteger(group.goods_total))fail(400,'Order value exceeds the supported range.');
        if (!left) break;
      }
      if (left) fail(409,'Allocation no longer available.');
    }
  }
  const orders=[...groups.values()].sort((a,b)=>a.inventory_id-b.inventory_id||a.supplier_id-b.supplier_id).map(group=>({
    ...group,total:decimal(group.goods_total+minor(group.freight)),goods_total:decimal(group.goods_total),
  }));
  const totalMinor=orders.reduce((sum,order)=>sum+minor(order.total),0);
  if(!Number.isSafeInteger(totalMinor))fail(400,'Award value exceeds the supported range.');
  const total=decimal(totalMinor);
  return { orders,total,selection:picked.map(row=>({quote_id:row.quote.id,round_line_id:row.line.id,quantity:decimal(row.quantity)})),
    fingerprint:hash({round:data.round.id,version:data.round.publication_version,orders}) };
}

export function recommendations(data) {
  const full=[];
  const eligible=data.offers.filter(q=>q.eligible);
  for (const quote of eligible) {
    if (!data.lines.every(line=>quote.lines.some(q=>q.round_line_id===line.id&&minor(q.quantity)>=minor(line.quantity)&&q.unit_rate!=null&&q.availability!=='unavailable'))) continue;
    full.push(priceSelection(data,data.lines.map(line=>({quote_id:quote.id,round_line_id:line.id,quantity:line.quantity}))));
  }
  const split=[];
  for (const line of data.lines) {
    let left=minor(line.quantity);
    const sorted=eligible.flatMap(q=>q.lines.filter(row=>row.round_line_id===line.id&&row.unit_rate!=null&&row.availability!=='unavailable').map(row=>({quote:q,offer:row})))
      .sort((a,b)=>minor(a.offer.unit_rate)-minor(b.offer.unit_rate)||a.quote.supplier_id-b.quote.supplier_id);
    for (const {quote,offer} of sorted) {
      const quantity=Math.min(left,minor(offer.quantity)); if(quantity) split.push({quote_id:quote.id,round_line_id:line.id,quantity:decimal(quantity)});
      left-=quantity;if(!left)break;
    }
    if(left) return {full,split:null,recommended:full.sort((a,b)=>a.total-b.total)[0]||null};
  }
  const proposed=priceSelection(data,split);
  full.sort((a,b)=>a.total-b.total);
  return {full,split:proposed,recommended:[...full,proposed].sort((a,b)=>a.total-b.total)[0]};
}
export async function compare(req,id) {
  const data=await comparisonData(req,id);
  return {round:data.round,lines:data.lines,offers:data.offers, ...recommendations(data)};
}
export async function preview(req,id) {
  const data=await comparisonData(req,id);
  return priceSelection(data,req.body.selection);
}
export async function rejectQuote(req,id) {
  const quote=await Quote.findByPk(id);
  if(!quote)fail(404,'Quotation unavailable.');
  return sequelize.transaction({isolationLevel:'READ COMMITTED'},async transaction=>{
    const data=await comparisonData(req,quote.round_id,transaction);
    if(data.round.status!=='published'||!data.offers.some(row=>row.id===quote.id&&row.eligible))fail(409,'Quotation is no longer eligible.');
    return Rejection.create({quote_id:quote.id,rejected_by:req.user.userId,reason:reason(req.body.reason)},{transaction});
  });
}
export async function award(req,id) {
  const submissionKey=key(req.body.submission_key);
  return sequelize.transaction({isolationLevel:'READ COMMITTED'},async transaction=>{
    const data=await comparisonData(req,id,transaction);
    const existing=await Award.findOne({where:{round_id:data.round.id},transaction});
    const payloadHash=hash({selection:req.body.selection,fingerprint:req.body.fingerprint,rationale:req.body.rationale||null});
    if(existing){
      if(existing.submission_key===submissionKey&&existing.payload_hash===payloadHash&&existing.awarded_by===req.user.userId)return existing;
      fail(409,'Round has already been awarded.');
    }
    if(data.round.status!=='published'||data.round.closes_at>new Date())fail(409,'Close the quotation window before issuing orders.');
    const result=priceSelection(data,req.body.selection);
    if(req.body.fingerprint!==result.fingerprint)fail(409,'Quotations changed. Review the revised totals.');
    const recommendation=recommendations(data).recommended;
    const rationale=req.body.rationale==null||req.body.rationale===''?null:reason(req.body.rationale);
    if(recommendation&&result.total>recommendation.total&&!rationale)fail(400,'Enter a reason for the higher delivered cost.');
    const record=await Award.create({round_id:data.round.id,awarded_by:req.user.userId,publication_version:data.round.publication_version,
      rationale,submission_key:submissionKey,payload_hash:payloadHash,total:result.total},{transaction});
    for(const group of result.orders){
      const order=await Order.create({...group,code:code('PO'),award_id:record.id,issued_by:req.user.userId,
        expected_at:new Date(Date.now()+group.delivery_days*86400000)},{transaction});
      for(const line of group.lines){
        const allocation=await AwardLine.create({...line,award_id:record.id,supplier_id:group.supplier_id,inventory_id:group.inventory_id},{transaction});
        await OrderLine.create({...line,order_id:order.id,award_line_id:allocation.id},{transaction});
      }
    }
    await data.round.update({status:'awarded'},{transaction});
    return record;
  });
}

export async function orderScope(req) {
  const inventory=await procurementInventories(req.user,req.staffWorkspace);
  if(!inventory.length||!['admin','mess','supplier'].includes(req.user.role))fail(403,'No procurement inventory is assigned.');
  if(req.user.role==='admin'&&req.get('X-Workspace')&&req.get('X-Workspace')!=='admin'&&!req.staffWorkspace)fail(403,'Select an inventory first.');
  const where={inventory_id:inventory.map(row=>row.id)};
  if(req.user.role==='supplier')where.supplier_id=inventory[0].supplier_id;
  return where;
}
export async function scopedOrder(req,id,transaction) {
  const where=await orderScope(req);
  const order=await Order.findOne({where:{...where,id},transaction,...(transaction?{lock:transaction.LOCK.UPDATE}:{})});
  if(!order)fail(404,'Purchase order unavailable.');
  return order;
}
async function orderDetail(order,transaction) {
  const lines=await OrderLine.findAll({where:{order_id:order.id},transaction,raw:true});
  const dispatches=await Dispatch.findAll({where:{order_id:order.id},transaction,raw:true});
  const shipments=dispatches.length?await DispatchLine.findAll({where:{dispatch_id:dispatches.map(row=>row.id)},transaction,raw:true}):[];
  const receipts=await Receipt.findAll({where:{order_id:order.id},transaction,raw:true});
  const received=receipts.length?await ReceiptLine.findAll({where:{receipt_id:receipts.map(row=>row.id)},transaction,raw:true}):[];
  const attachments=receipts.length?await Attachment.findAll({where:{receipt_id:receipts.map(row=>row.id)},
    attributes:['id','receipt_id','filename','mime_type','size'],transaction,raw:true}):[];
  const adjustments=received.length?await Adjustment.findAll({where:{receipt_line_id:received.map(row=>row.id)},transaction,raw:true}):[];
  const items=lines.map(line=>{
    const entries=received.filter(row=>row.order_line_id===line.id);
    const sum=field=>decimal(entries.reduce((total,row)=>total+minor(row[field]),0));
    const corrected=decimal(adjustments.filter(row=>row.kind==='correction'&&entries.some(entry=>entry.id===row.receipt_line_id))
      .reduce((total,row)=>total+minor(row.quantity),0));
    return {...line,dispatched_quantity:decimal(shipments.filter(s=>s.order_line_id===line.id).reduce((total,s)=>total+minor(s.quantity),0)),
      accepted_quantity:sum('accepted_quantity')-corrected, delivered_quantity:sum('delivered_quantity'), refused_quantity:sum('refused_quantity')+corrected,shortage_quantity:sum('shortage_quantity')};
  });
  const ordered=items.reduce((sum,line)=>sum+minor(line.quantity)-minor(line.cancelled_quantity),0);
  const dispatched=items.reduce((sum,line)=>sum+minor(line.dispatched_quantity)-minor(line.refused_quantity)-minor(line.shortage_quantity),0);
  const accepted=items.reduce((sum,line)=>sum+minor(line.accepted_quantity),0);
  const status=ordered===0?'cancelled':accepted===ordered?'received':accepted>0?'part_received':dispatched===ordered?'dispatched':dispatched>0?'part_dispatched':'to_dispatch';
  return {...order.toJSON(),status,lines:items,dispatches:dispatches.map(row=>({...row,lines:shipments.filter(s=>s.dispatch_id===row.id)})),
    receipts:receipts.map(row=>({...row,attachments:attachments.filter(file=>file.receipt_id===row.id),lines:received.filter(s=>s.receipt_id===row.id).map(line=>({...line,adjustments:adjustments.filter(a=>a.receipt_line_id===line.id)}))}))};
}
export async function orders(req,inventoryId) {
  const where=await orderScope(req);
  if(inventoryId){if(!where.inventory_id.includes(Number(inventoryId)))fail(403,'Inventory outside your assignment.');where.inventory_id=Number(inventoryId);}
  return Promise.all((await Order.findAll({where,order:[['id','DESC']]})).map(async row=>visibleOrder(req,await orderDetail(row))));
}
function visibleOrder(req,detail){
  if(req.user.role==='supplier'){
    detail.receipts=detail.receipts.map(receipt=>({id:receipt.id,code:receipt.code,received_at:receipt.received_at,
      rating:receipt.rating,lines:receipt.lines.map(line=>({id:line.id,order_line_id:line.order_line_id,
        accepted_quantity:line.accepted_quantity,refused_quantity:line.refused_quantity,refusal_reason:line.refusal_reason,shortage_quantity:line.shortage_quantity,shortage_reason:line.shortage_reason}))}));
  }
  return detail;
}
export async function getOrder(req,id){
  const detail=visibleOrder(req,await orderDetail(await scopedOrder(req,id)));
  if(req.user.role!=='supplier'){
    const stock=await ItemStock.findAll({where:{inventory_id:detail.inventory_id,item_id:detail.lines.map(line=>line.item_id)},raw:true});
    for(const line of detail.lines)line.current_stock=Number(stock.find(row=>row.item_id===line.item_id)?.current_stock||0);
    const receiptLines=detail.receipts.flatMap(receipt=>receipt.lines);
    const ids=receiptLines.filter(line=>line.batch_id).map(line=>line.batch_id);
    const batches=ids.length?await InventoryBatch.findAll({where:{id:ids},raw:true}):[];
    for(const line of receiptLines)line.remaining_stock=Number(batches.find(batch=>batch.id===line.batch_id)?.quantity_remaining||0);
  }
  return detail;
}
export async function dispatch(req,id){
  if(req.user.role!=='supplier')fail(403,'Supplier access required.');
  const submissionKey=key(req.body.submission_key);
  const reference=typeof req.body.reference==='string'?req.body.reference.trim():'';
  const vehicle=typeof req.body.vehicle==='string'?req.body.vehicle.trim():null;
  const expected_at=new Date(req.body.expected_at);
  const entries=Array.isArray(req.body.lines)?req.body.lines.map(row=>({order_line_id:Number(row.order_line_id),quantity:decimal(minor(row.quantity))})).filter(row=>row.quantity>0):[];
  if(!reference||reference.length>100||vehicle?.length>100||!Number.isFinite(+expected_at)||!entries.length||new Set(entries.map(row=>row.order_line_id)).size!==entries.length)fail(400,'Enter shipment details and quantities.');
  const payloadHash=hash({id:Number(id),reference,vehicle,expected_at,entries});
  return sequelize.transaction(async transaction=>{
    const order=await scopedOrder(req,id,transaction);
    const replay=await Dispatch.findOne({where:{submission_key:submissionKey},transaction});
    if(replay){if(replay.order_id!==order.id||replay.payload_hash!==payloadHash||replay.actor_id!==req.user.userId)fail(409,'Submission key already used.');return replay;}
    if(expected_at<new Date())fail(400,'Enter a future expected arrival.');
    const detail=await orderDetail(order,transaction);
    for(const entry of entries){
      const line=detail.lines.find(row=>row.id===entry.order_line_id);
      if(!line||minor(entry.quantity)>minor(line.quantity)-minor(line.cancelled_quantity)-minor(line.dispatched_quantity)+minor(line.refused_quantity)+minor(line.shortage_quantity))fail(409,'Dispatch exceeds outstanding quantity.');
    }
    const shipment=await Dispatch.create({order_id:order.id,actor_id:req.user.userId,reference,vehicle,expected_at,dispatched_at:new Date(),
      submission_key:submissionKey,payload_hash:payloadHash},{transaction});
    await DispatchLine.bulkCreate(entries.map(row=>({...row,dispatch_id:shipment.id})),{transaction});
    return shipment;
  });
}
export async function cancelOrder(req,id){
  return sequelize.transaction(async transaction=>{
    const order=await scopedOrder(req,id,transaction),detail=await orderDetail(order,transaction);
    if(order.cancelled_at)fail(409,'Outstanding quantities have already been cancelled.');
    let changed=false;
    for(const line of detail.lines){
      const quantity=decimal(minor(line.quantity)-minor(line.dispatched_quantity)+minor(line.refused_quantity)+minor(line.shortage_quantity));
      if(quantity>0){await OrderLine.update({cancelled_quantity:quantity},{where:{id:line.id},transaction});changed=true;}
    }
    if(!changed)fail(409,'No undispatched quantity is available to cancel.');
    await order.update({cancellation_reason:reason(req.body.reason),cancelled_by:req.user.userId,cancelled_at:new Date()},{transaction});
    return orderDetail(order,transaction);
  });
}
export async function orderPdf(req,id,res){
  const order=await getOrder(req,id);
  const doc=new PDFDocument({size:'A4',margin:45});
  res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition','attachment; filename="'+order.code+'.pdf"');
  doc.pipe(res);
  doc.fontSize(19).text('Purchase order '+order.code).moveDown().fontSize(11)
    .text('Supplier: '+order.supplier_name).text('Destination: '+order.inventory_name)
    .text('Issued: '+new Date(order.createdAt).toISOString().slice(0,10)).text('Expected delivery: '+new Date(order.expected_at).toISOString().slice(0,10))
    .text('Terms: '+(order.terms||'—')).moveDown();
  for(const line of order.lines)doc.text(line.item_name+' · '+line.quantity+' '+line.unit+' × INR '+line.unit_rate+' = INR '+line.amount).text(line.specification||'').moveDown(0.5);
  doc.moveDown().text('Goods: INR '+order.goods_total).text('Freight: INR '+order.freight+' ('+order.freight_basis+')').fontSize(14).text('Order total: INR '+order.total);
  doc.end();
}

export async function receiveOrder(req,id) {
  if(!['admin','mess'].includes(req.user.role))fail(403,'Receiving requires procurement staff.');
  const submissionKey=key(req.body.submission_key);
  const remarks=typeof req.body.remarks==='string'?req.body.remarks.trim():'';
  const rating=req.body.rating==null?null:Number(req.body.rating);
  if(remarks.length>2000||(rating!==null&&(!Number.isInteger(rating)||rating<1||rating>5)))fail(400,'Check the delivery notes and rating.');
  if(!Array.isArray(req.body.lines)||!req.body.lines.length)fail(400,'Enter the delivered quantities.');
  const entries=req.body.lines.map(row=>{
    const delivered=minor(row.delivered_quantity), refused=minor(row.refused_quantity??0), shortage=minor(row.shortage_quantity??0);
    const shortage_reason=typeof row.shortage_reason==='string'?row.shortage_reason.trim():'';
    const refusal_reason=typeof row.refusal_reason==='string'?row.refusal_reason.trim():'';
    if(refused>delivered||(refused>0&&!refusal_reason)||refusal_reason.length>255||(shortage>0&&!shortage_reason)||shortage_reason.length>255)fail(400,'Check the refused quantity and reason.');
    return {order_line_id:Number(row.order_line_id),delivered_quantity:decimal(delivered),accepted_quantity:decimal(delivered-refused),
      refused_quantity:decimal(refused),refusal_reason:refusal_reason||null,shortage_quantity:decimal(shortage),shortage_reason:shortage_reason||null};
  }).filter(row=>row.delivered_quantity>0||row.shortage_quantity>0).sort((a,b)=>a.order_line_id-b.order_line_id);
  if(!entries.length||new Set(entries.map(row=>row.order_line_id)).size!==entries.length)fail(400,'Enter distinct delivery lines.');
  const payloadHash=hash({id:Number(id),remarks,rating,entries});
  return sequelize.transaction(async transaction=>{
    const order=await scopedOrder(req,id,transaction);
    const replay=await Receipt.findOne({where:{submission_key:submissionKey},transaction});
    if(replay){
      if(replay.order_id!==order.id||replay.payload_hash!==payloadHash||replay.received_by!==req.user.userId)fail(409,'Submission key already used.');
      return replay;
    }
    const context=await messInventoryContext({...req,inventory_id:order.inventory_id,user:{...req.user,hostel_id:null},staffWorkspace:null},transaction);
    const scope={inventory_id:order.inventory_id};
    const detail=await orderDetail(order,transaction);
    const historicalLinks=await loadHistoricalStockItemLinks(order.inventory_id,transaction);
    for(const entry of entries){
      const line=detail.lines.find(row=>row.id===entry.order_line_id);
      if(!line||minor(entry.delivered_quantity)+minor(entry.shortage_quantity)>minor(line.dispatched_quantity)-minor(line.delivered_quantity)-minor(line.shortage_quantity)||
        minor(entry.accepted_quantity)>minor(line.quantity)-minor(line.cancelled_quantity)-minor(line.accepted_quantity))fail(409,'Delivery exceeds the dispatched or outstanding quantity.');
      const itemError=historicalStockItemError(historicalLinks,line.item_id);
      if(itemError)fail(409,itemError);
    }
    const receipt=await Receipt.create({order_id:order.id,inventory_id:order.inventory_id,code:code('GRN'),
      received_by:req.user.userId,received_at:new Date(),remarks,rating,submission_key:submissionKey,payload_hash:payloadHash},{transaction});
    for(const entry of entries){
      const line=detail.lines.find(row=>row.id===entry.order_line_id);
      let batch_id=null,transaction_id=null;
      if(entry.accepted_quantity>0){
        const {batch,movement}=await postInventoryPurchase({item:{item_id:line.item_id,store_id:order.store_id,
          quantity:entry.accepted_quantity,unit_price:line.unit_rate},hostel_id:context.primary_hostel_id,scope,
          user_id:req.user.userId,notes:RECEIVED_ORDER_PREFIX+order.code+'\nReceipt: '+receipt.code,unit:line.unit,transaction});
        batch_id=batch.id;transaction_id=movement.id;
      }
      await ReceiptLine.create({...entry,receipt_id:receipt.id,unit_rate:line.unit_rate,batch_id,transaction_id},{transaction});
    }
    const after=await orderDetail(order,transaction);
    const eventType=after.status==='received'?'PO_COMPLETED':'PO_PARTIALLY_RECEIVED';
    const pending=after.lines.filter(line=>Number(line.quantity)-Number(line.cancelled_quantity)>Number(line.accepted_quantity)).length;
    await queueProcurementEvent(transaction,{eventType,recordType:'order',recordId:order.id,supplierId:order.supplier_id,actorId:req.user.userId,audience:'both',version:receipt.id,
      message:order.code+(pending?' has '+pending+' item line(s) still due.':' is fully received.')});
    return receipt;
  });
}

export async function receiptDetail(req,id) {
  if(!['admin','mess'].includes(req.user.role))fail(403,'Receiving requires procurement staff.');
  const receipt=await Receipt.findByPk(id);
  if(!receipt)fail(404,'Receipt unavailable.');
  await scopedOrder(req,receipt.order_id);
  return {...receipt.toJSON(),lines:await ReceiptLine.findAll({where:{receipt_id:receipt.id}})};
}

export async function adjustReceipt(req,id,kind) {
  if(req.user.role!=='admin')fail(403,'Administrator approval is required.');
  const submissionKey=key(req.body.submission_key);
  const quantity=decimal(minor(req.body.quantity));
  const auditReason=reason(req.body.reason);
  const lineId=Number(req.body.receipt_line_id);
  if(!quantity||!Number.isSafeInteger(lineId))fail(400,'Enter a receipt line and quantity.');
  const payloadHash=hash({id:Number(id),kind,lineId,quantity,auditReason});
  return sequelize.transaction(async transaction=>{
    const receipt=await Receipt.findByPk(id,{transaction});
    if(!receipt)fail(404,'Receipt unavailable.');
    const order=await scopedOrder(req,receipt.order_id,transaction);
    const replay=await Adjustment.findOne({where:{submission_key:submissionKey},transaction});
    if(replay){
      if(replay.payload_hash!==payloadHash||replay.actor_id!==req.user.userId)fail(409,'Submission key already used.');
      return replay;
    }
    await messInventoryContext({...req,inventory_id:order.inventory_id,user:{...req.user,hostel_id:null},staffWorkspace:null},transaction);
    const line=await ReceiptLine.findOne({where:{id:lineId,receipt_id:receipt.id},transaction});
    if(!line?.batch_id)fail(404,'Accepted receipt line unavailable.');
    const original=await InventoryTransaction.findByPk(line.transaction_id,{transaction});
    const batch=await InventoryBatch.findByPk(line.batch_id,{transaction,lock:transaction.LOCK.UPDATE});
    if(!batch||!original||batch.inventory_id!==order.inventory_id)fail(409,'Receipt stock record unavailable.');
    const stock=await ItemStock.findOne({where:{inventory_id:order.inventory_id,item_id:batch.item_id},transaction,lock:transaction.LOCK.UPDATE});
    if(!stock||quantity>Number(batch.quantity_remaining)||quantity>Number(stock.current_stock))fail(409,'Quantity exceeds remaining receipt stock.');
    const date=schoolToday();
    await assertBillingOpen(await inventoryPolicy(order.inventory_id,date,transaction),date,transaction);
    const remaining=Number(batch.quantity_remaining)-quantity;
    await batch.update({quantity_remaining:remaining,status:remaining<=0?'depleted':batch.status},{transaction});
    await stock.decrement('current_stock',{by:quantity,transaction});
    const movement=await InventoryTransaction.create({item_id:batch.item_id,inventory_id:order.inventory_id,hostel_id:batch.hostel_id,
      store_id:order.store_id,transaction_date:date,quantity:-quantity,unit:original.unit,unit_price:original.unit_price,
      transaction_type:'purchase',recorded_by:req.user.userId,notes:kind+' for '+receipt.code+': '+auditReason},{transaction});
    return Adjustment.create({receipt_line_id:line.id,kind,quantity,reason:auditReason,actor_id:req.user.userId,
      transaction_id:movement.id,submission_key:submissionKey,payload_hash:payloadHash},{transaction});
  });
}

export async function addReceiptAttachment(req,id) {
  await receiptDetail(req,id);
  const file=req.file;
  if(!file?.buffer?.length)fail(400,'Choose a PDF, PNG or JPEG file.');
  const signature=file.buffer.subarray(0,8).toString('hex');
  const types=[['255044462d','application/pdf'],['89504e470d0a1a0a','image/png'],['ffd8ff','image/jpeg']];
  const mime=types.find(([prefix])=>signature.startsWith(prefix))?.[1];
  if(!mime)fail(400,'Choose a PDF, PNG or JPEG file.');
  const filename=file.originalname.replace(/[\\/\x00-\x1f\x7f]/g,'_').slice(0,200)||'attachment';
  return sequelize.transaction(async transaction=>{
    await Receipt.findByPk(id,{transaction,lock:transaction.LOCK.UPDATE});
    const digest=createHash('sha256').update(file.buffer).digest('hex');
    const existing=await Attachment.findOne({where:{receipt_id:id,digest},attributes:['id','receipt_id','filename','mime_type','size'],transaction});
    if(existing)return existing;
    if(await Attachment.count({where:{receipt_id:id},transaction})>=10)fail(409,'Maximum 10 files per receipt.');
    const row=await Attachment.create({receipt_id:id,filename,mime_type:mime,size:file.buffer.length,digest,
      uploaded_by:req.user.userId,content:file.buffer},{transaction});
    return {id:row.id,receipt_id:row.receipt_id,filename:row.filename,mime_type:mime,size:row.size};
  });
}

export async function receiptAttachments(req,id) {
  await receiptDetail(req,id);
  return Attachment.findAll({where:{receipt_id:id},attributes:['id','receipt_id','filename','mime_type','size']});
}

export async function downloadReceiptAttachment(req,id,fileId,res) {
  await receiptDetail(req,id);
  const file=await Attachment.findOne({where:{id:fileId,receipt_id:id}});
  if(!file)fail(404,'Attachment unavailable.');
  res.set('Content-Type','application/octet-stream');
  res.set('X-Content-Type-Options','nosniff');
  res.set('Cache-Control','private, no-store');
  res.attachment(file.filename);
  res.set('Content-Type','application/octet-stream');
  res.send(file.content);
}

export async function receiptPdf(req,id,res) {
  const receipt=await receiptDetail(req,id);
  const order=await getOrder(req,receipt.order_id);
  const doc=new PDFDocument({size:'A4',margin:45});
  res.setHeader('Content-Type','application/pdf');
  res.setHeader('Content-Disposition','attachment; filename="'+receipt.code+'.pdf"');
  doc.pipe(res);
  doc.fontSize(19).text('Goods receipt '+receipt.code).moveDown().fontSize(11)
    .text(order.code).text(order.supplier_name).text(order.inventory_name)
    .text(new Date(receipt.received_at).toISOString().slice(0,10)).moveDown();
  for(const entry of receipt.lines){
    const line=order.lines.find(row=>row.id===entry.order_line_id);
    doc.text(line.item_name+' | Delivered '+entry.delivered_quantity+' '+line.unit+
      ' | Accepted '+entry.accepted_quantity+' | Refused '+entry.refused_quantity);
    if(entry.refusal_reason)doc.text(entry.refusal_reason);
    if(Number(entry.shortage_quantity)>0)doc.text('Confirmed shortage: '+entry.shortage_quantity+' | '+entry.shortage_reason);
    doc.moveDown(0.5);
  }
  if(receipt.remarks)doc.moveDown().text(receipt.remarks);
  doc.end();
}
