import { createHash,randomUUID } from 'node:crypto';
import { Op,QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { User,Role,InAppNotification } from '../models/index.js';
import { ProcurementNotificationEvent as Event,ProcurementNotificationDelivery as Delivery,
  ProcurementNotificationPreference as Preference,ProcurementReminderSetting as Setting } from '../models/procurementNotifications.js';
import * as models from '../models/procurement.js';
import { PROCUREMENT_EVENTS } from '../../shared/procurementNotificationEvents.js';
import { normalizeRole } from '../../shared/roles.js';
import { can } from '../../shared/permissions.js';
import { readPermissionPolicy } from './permissions.js';
import { enabledInventoryIds,procurementInventories } from './procurementAccess.js';
import { deliverNotifications } from './notificationService.js';
import { sendEmail } from '../utils/emailUtils.js';

const catalog=new Map(PROCUREMENT_EVENTS.map(row=>[row.eventType,row]));
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const read=(sql,replacements,transaction)=>sequelize.query(sql,{replacements,transaction,type:QueryTypes.SELECT});
const channels=['inApp','email','sms'];
const key=value=>createHash('sha256').update(value).digest('hex');
const defaults={enabled:true,lead_hours:24,email_enabled:false,sms_enabled:false};

export async function queueProcurementEvent(transaction,input){
  if(!transaction||!(await enabledInventoryIds(transaction)).length)return;
  const definition=catalog.get(input.eventType);
  if(!definition)throw new Error('Unknown procurement notification event');
  const event_key=key([input.eventType,input.recordType,input.recordId,input.supplierId||0,input.version||'1'].join(':'));
  await Event.findOrCreate({where:{event_key},defaults:{event_type:input.eventType,record_type:input.recordType,record_id:input.recordId,
    supplier_id:input.supplierId||null,actor_id:input.actorId||null,audience:input.audience||'staff',title:input.title||definition.label,
    message:input.message||definition.label+' for record #'+input.recordId+'.',priority:input.priority||'normal',test_user_id:input.testUserId||null},transaction});
}

function hook(model,callback){
  model.addHook('afterCreate','procurement-event',async(row,options)=>{if(options.transaction)await callback(row,options.transaction,'create');});
  model.addHook('afterUpdate','procurement-event',async(row,options)=>{if(options.transaction)await callback(row,options.transaction,'update');});
}
let registered=false;
export function registerProcurementEvents(){
  if(registered)return;
  registered=true;
  hook(models.ProcurementRequest,async(row,tx,operation)=>{
    if(operation==='update'&&!row.changed('status'))return;
    const type={submitted:'REQUIREMENT_SUBMITTED',approved:'REQUIREMENT_APPROVED',rejected:'REQUIREMENT_REJECTED',returned:'REQUIREMENT_RETURNED',draft:'REQUIREMENT_CREATED'}[row.status];
    if(type)await queueProcurementEvent(tx,{eventType:type,recordType:'request',recordId:row.id,actorId:row.requested_by,version:row.status,message:row.code+' revision '+row.revision+' is '+row.status+'.'});
  });
  hook(models.ProcurementPeriod,async(row,tx,operation)=>{
    if(operation==='create')await queueProcurementEvent(tx,{eventType:'PERIOD_CREATED',recordType:'period',recordId:row.id,actorId:row.created_by,message:row.name+' created.'});

  });
  hook(models.ProcurementQuote,async(row,tx,operation)=>{
    if(row.status==='submitted'&&(operation==='create'||row.changed('status')))await queueProcurementEvent(tx,{eventType:'QUOTATION_SUBMITTED',recordType:'round',recordId:row.round_id,supplierId:row.supplier_id,actorId:row.submitted_by,version:row.id,audience:'both',message:row.code+' revision '+row.revision+' submitted.'});
  });
  hook(models.ProcurementQuoteRejection,async(row,tx,operation)=>{
    if(operation!=='create')return;
    const quote=await models.ProcurementQuote.findByPk(row.quote_id,{transaction:tx});
    if(quote)await queueProcurementEvent(tx,{eventType:'QUOTATION_REJECTED',recordType:'round',recordId:quote.round_id,supplierId:quote.supplier_id,actorId:row.rejected_by,audience:'supplier',version:quote.id,message:quote.code+' was rejected.'});
  });
  hook(models.ProcurementOrder,async(row,tx,operation)=>{
    const eventType=operation==='create'?'PO_CREATED':row.changed('cancelled_at')&&row.cancelled_at?'PO_CANCELLED':null;
    if(eventType)await queueProcurementEvent(tx,{eventType,recordType:'order',recordId:row.id,supplierId:row.supplier_id,actorId:row.issued_by,audience:'both',message:row.code+' '+(operation==='create'?'issued.':'outstanding quantities cancelled.')});
  });
  hook(models.ProcurementDispatch,async(row,tx,operation)=>{
    if(operation==='create')await queueProcurementEvent(tx,{eventType:'PO_DISPATCHED',recordType:'order',recordId:row.order_id,actorId:row.actor_id,version:row.id,audience:'both',message:'Shipment '+row.reference+' dispatched.'});
  });
  hook(models.ProcurementReceipt,async(row,tx,operation)=>{
    if(operation==='create')await queueProcurementEvent(tx,{eventType:'GOODS_RECEIPT_CONFIRMED',recordType:'order',recordId:row.order_id,actorId:row.received_by,version:row.id,audience:'both',message:row.code+' goods receipt recorded.'});
  });
  hook(models.ProcurementReceiptAdjustment,async(row,tx,operation)=>{
    if(operation!=='create')return;
    const line=await models.ProcurementReceiptLine.findByPk(row.receipt_line_id,{transaction:tx});
    const receipt=line&&await models.ProcurementReceipt.findByPk(line.receipt_id,{transaction:tx});
    if(receipt)await queueProcurementEvent(tx,{eventType:'STOCK_ADJUSTMENT_COMPLETED',recordType:'order',recordId:receipt.order_id,actorId:row.actor_id,version:row.id,audience:'staff',message:receipt.code+' stock adjustment recorded.'});
  });
  hook(models.ProcurementInvoice,async(row,tx,operation)=>{
    const eventType=operation==='create'?'INVOICE_GENERATED':row.changed('status')?{approved:'INVOICE_APPROVED',held:'INVOICE_HELD',voided:'INVOICE_VOIDED'}[row.status]:null;
    if(eventType)await queueProcurementEvent(tx,{eventType,recordType:'invoice',recordId:row.id,supplierId:row.supplier_id,actorId:row.decided_by||row.created_by,version:operation==='create'?'created':String(row.updatedAt),audience:row.status==='approved'?'both':'staff',message:'Invoice '+row.invoice_number+' '+(operation==='create'?'recorded':row.status)+'.'});
  });
  hook(models.ProcurementPayment,async(row,tx,operation)=>{
    const eventType=operation==='create'?(row.kind==='refund'?'REFUND_RECORDED':'PAYMENT_RECORDED'):row.changed('reversed_at')&&row.reversed_at?'PAYMENT_REVERSED':null;
    if(eventType)await queueProcurementEvent(tx,{eventType,recordType:'payment',recordId:row.id,supplierId:row.supplier_id,actorId:row.actor_id,audience:'both',message:row.code+' '+(operation==='create'?'recorded':'reversed')+'.'});
  });
  hook(models.ProcurementFinanceCredit,async(row,tx,operation)=>{
    if(operation!=='create')return;
    const line=await models.ProcurementInvoiceLine.findByPk(row.invoice_line_id,{transaction:tx});
    if(line)await queueProcurementEvent(tx,{eventType:'CREDIT_RECORDED',recordType:'invoice',recordId:line.invoice_id,actorId:row.actor_id,version:row.id,audience:'both',message:'Credit note '+row.document_number+' recorded.'});
  });
  hook(models.ProcurementSupplierEvent,async(row,tx,operation)=>{
    if(operation!=='create')return;
    const eventType={created:'SUPPLIER_REGISTERED',activated:'SUPPLIER_ACTIVATED',deactivated:'SUPPLIER_DEACTIVATED',profile_updated:'SUPPLIER_PROFILE_UPDATED'}[row.action];
    if(eventType)await queueProcurementEvent(tx,{eventType,recordType:'supplier',recordId:row.supplier_id,supplierId:row.supplier_id,actorId:row.actor_id,version:row.id,message:'Supplier '+row.action.replaceAll('_',' ')+'.'});
  });
}

async function settings(transaction){const row=await Setting.findByPk(1,{transaction});return row?row.toJSON():{...defaults,last_run_at:null};}
const globalPreference={inApp:true,email:false,sms:false};
function effectivePreferences(saved,type,global){
  const personal=saved?.global||globalPreference,override=saved?.events?.[type]||{};
  return {inApp:personal.inApp!==false&&override.inApp!==false,
    email:global.email_enabled&&personal.email===true&&(override.email??catalog.get(type)?.defaultChannels.email)===true,
    sms:global.sms_enabled&&personal.sms===true&&(override.sms??catalog.get(type)?.defaultChannels.sms)===true};
}
function roleGate(event,role){
  if(event.record_type==='supplier')return role==='admin'?'procurement-suppliers':role==='supplier'?'supplier-profile':null;
  if(event.record_type==='request'||event.record_type==='period')return role==='supplier'?null:'procurement-requests';
  if(event.record_type==='round')return role==='supplier'?'supplier-quotations':role==='admin'?'procurement-approvals':null;
  if(event.record_type==='order')return role==='supplier'?'supplier-orders':'procurement-orders';
  if(['invoice','payment'].includes(event.record_type))return role==='supplier'?'supplier-finance':'procurement-finance';
  if(event.record_type==='stock')return role==='supplier'?null:'inventory';
  if(event.record_type==='test')return 'procurement';
  return null;
}
async function recordScope(event){
  if(event.record_type==='request'){
    const row=await models.ProcurementRequest.findByPk(event.record_id);return row?{inventories:[row.inventory_id],link:'/procurement/requirements?request_id='+row.id+'&inventory_id='+row.inventory_id}:null;
  }
  if(event.record_type==='period'){
    const row=await models.ProcurementPeriod.findByPk(event.record_id);return row?{inventories:[row.inventory_id],link:'/procurement/requirements'}:null;
  }
  if(event.record_type==='round'){
    const round=await models.ProcurementRound.findByPk(event.record_id);
    if(!round)return null;
    const destinations=await read('SELECT DISTINCT a.inventory_id FROM tbl_procurement_round_allocation a JOIN tbl_procurement_round_line l ON l.id=a.round_line_id WHERE l.round_id=:id',{id:round.id});
    const invited=await models.ProcurementInvitation.findAll({where:{round_id:round.id,sent_at:{[Op.ne]:null}},raw:true});
    return {inventories:destinations.map(row=>row.inventory_id),supplierIds:invited.map(row=>row.supplier_id),link:'/procurement/rounds/'+round.id,supplierLink:'/procurement/opportunities/'+round.id};
  }
  if(event.record_type==='supplier')return {inventories:[],supplierIds:[event.record_id],link:'/procurement/suppliers/'+event.record_id,supplierLink:'/procurement/profile'};
  if(event.record_type==='test')return {inventories:[],link:'/procurement'};
  if(event.record_type==='stock')return {inventories:[event.record_id],link:'/inventory'};
  let orderId=event.record_id,invoice=null;
  if(event.record_type==='invoice'){invoice=await models.ProcurementInvoice.findByPk(event.record_id);orderId=invoice?.order_id;}
  if(event.record_type==='payment'){const payment=await models.ProcurementPayment.findByPk(event.record_id);orderId=payment?.order_id;}
  if(!orderId)return null;
  const order=await models.ProcurementOrder.findByPk(orderId);
  if(!order)return null;
  const link=event.record_type==='invoice'?'/procurement/invoices/'+event.record_id:event.record_type==='payment'?'/procurement/payments?order_id='+order.id:'/procurement/orders/'+order.id;
  return {inventories:[order.inventory_id],supplierIds:[order.supplier_id],link,approved:invoice?.status==='approved'};
}
async function eligible(event,user,policy,scope){
  if(!user?.status||!scope)return false;
  const role=normalizeRole(user.role?.roleName||user.role);
  if(event.test_user_id)return user.userId===event.test_user_id&&role==='admin';
  if(!['admin','mess','supplier'].includes(role)||role==='supplier'&&event.audience==='staff'||role!=='supplier'&&event.audience==='supplier')return false;
  const gate=roleGate(event,role);
  if(!gate||!can(policy.grants,role,gate)||!can(policy.grants,role,'notifications'))return false;
  if(role==='admin'){const enabled=await enabledInventoryIds();return scope.inventories.every(id=>enabled.includes(id));}
  const access=await procurementInventories({userId:user.userId,role,hostel_id:user.hostel_id});
  if(role==='supplier'){
    if(event.record_type==='invoice'&&!scope.approved)return false;
    const supplierId=access[0]?.supplier_id;
    if(!supplierId||event.supplier_id&&event.supplier_id!==supplierId||!scope.supplierIds?.includes(supplierId))return false;
  }
  return scope.inventories.length>0&&scope.inventories.every(id=>access.some(row=>row.id===id));
}
const userOptions={attributes:['userId','userMail','verified_email','status','hostel_id','roleId'],include:[{model:Role,as:'role',attributes:['roleName']}]};
async function expandEvent(id){
  await sequelize.transaction(async tx=>{
    const event=await Event.findByPk(id,{transaction:tx,lock:tx.LOCK.UPDATE});
    if(!event||event.expanded_at)return;
    const scope=await recordScope(event),policy=await readPermissionPolicy(),global=await settings(tx);
    const roles=await Role.findAll({attributes:['roleId','roleName'],transaction:tx});
    const roleIds=roles.filter(role=>['admin','mess','supplier'].includes(normalizeRole(role.roleName))).map(role=>role.roleId);
    const users=await User.findAll({where:{status:true,roleId:roleIds},...userOptions,transaction:tx});
    const rows=[];
    for(const user of users){
      if(!await eligible(event,user,policy,scope))continue;
      const preference=await Preference.findByPk(user.userId,{transaction:tx});
      const effective=effectivePreferences(preference?.preferences,event.event_type,global);
      for(const channel of channels)if(effective[channel])rows.push({event_id:event.id,user_id:user.userId,channel});
    }
    if(rows.length)await Delivery.bulkCreate(rows,{transaction:tx,ignoreDuplicates:true});
    await event.update({expanded_at:new Date()},{transaction:tx});
  });
}
async function checkDelivery(event,user,channel){
  const policy=await readPermissionPolicy(),scope=await recordScope(event);
  if(!await eligible(event,user,policy,scope))return false;
  const preference=await Preference.findByPk(user.userId);
  return effectivePreferences(preference?.preferences,event.event_type,await settings())[channel];
}
async function dispatchInApp(id){
  await sequelize.transaction(async tx=>{
    const delivery=await Delivery.findByPk(id,{transaction:tx,lock:tx.LOCK.UPDATE});
    if(!delivery||!['pending','failed'].includes(delivery.status))return;
    const event=await Event.findByPk(delivery.event_id,{transaction:tx}),user=await User.findByPk(delivery.user_id,userOptions);
    if(!event||!await checkDelivery(event,user,'inApp')){await delivery.update({status:'skipped',last_error:'Access or notification preference changed.'},{transaction:tx});return;}
    await deliverNotifications([{userId:delivery.user_id,eventKey:'procurement:'+event.event_key,title:event.title,message:event.message,type:'procurement',link_type:'procurement_event',link_id:String(event.id)}],tx);
    await delivery.update({status:'sent',sent_at:new Date(),attempts:delivery.attempts+1,last_error:null},{transaction:tx});
  });
}
async function dispatchExternal(id){
  const claim=await sequelize.transaction(async tx=>{
    const row=await Delivery.findByPk(id,{transaction:tx,lock:tx.LOCK.UPDATE});
    if(!row||!['pending','failed'].includes(row.status))return null;
    await row.update({status:'sending',claimed_at:new Date(),attempts:row.attempts+1},{transaction:tx});
    return row.toJSON();
  });
  if(!claim)return;
  const event=await Event.findByPk(claim.event_id),user=await User.findByPk(claim.user_id,userOptions);
  let result={status:'skipped',last_error:'Access or notification preference changed.'};
  try{
    if(event&&await checkDelivery(event,user,claim.channel)){
      if(claim.channel==='sms')throw new Error('SMS provider is not configured.');
      if(!user.verified_email||!process.env.SMTP_USER)throw new Error('Verified email or provider unavailable.');
      const response=await sendEmail({to:user.verified_email,subject:event.title,text:event.message});
      if(!response.success)throw new Error('Email delivery failed.');
      result={status:'sent',sent_at:new Date(),last_error:null};
    }
  }catch(error){result={status:'failed',last_error:String(error.message).slice(0,255),next_attempt_at:new Date(Date.now()+Math.min(60,2**claim.attempts)*60000)};}
  await Delivery.update(result,{where:{id, status:'sending'}});
}
export async function processProcurementNotifications(){
  if(!(await enabledInventoryIds()).length)return;
  const events=await Event.findAll({where:{expanded_at:null},order:[['id','ASC']],limit:50});
  for(const event of events)await expandEvent(event.id);
  // A crashed external send has an uncertain delivery outcome. It requires a manual retry.
  await Delivery.update({status:'failed',last_error:'Delivery outcome unknown after interrupted send.',attempts:5},{where:{status:'sending',claimed_at:{[Op.lt]:new Date(Date.now()-15*60000)}}});
  const deliveries=await Delivery.findAll({where:{status:{[Op.in]:['pending','failed']},attempts:{[Op.lt]:5},[Op.or]:[{next_attempt_at:null},{next_attempt_at:{[Op.lte]:new Date()}}]},order:[['id','ASC']],limit:100});
  for(const row of deliveries){
    if(row.channel==='inApp'){
      try{await dispatchInApp(row.id);}
      catch(error){await Delivery.update({status:'failed',attempts:row.attempts+1,next_attempt_at:new Date(Date.now()+60000),last_error:'In-app delivery failed.'},{where:{id:row.id,status:{[Op.in]:['pending','failed']}}});}
    }else await dispatchExternal(row.id);
  }
}
export async function runProcurementReminders(now=new Date()){
  const enabled=await enabledInventoryIds();
  if(!enabled.length)return;
  await sequelize.transaction(async tx=>{
    const [config]=await Setting.findOrCreate({where:{id:1},defaults,transaction:tx});
    const locked=await Setting.findByPk(config.id,{transaction:tx,lock:tx.LOCK.UPDATE});
    if(!locked.enabled)return;
    const horizon=new Date(+now+locked.lead_hours*3600000);
    const periods=await models.ProcurementPeriod.findAll({where:{enabled:true,closes_at:{[Op.lte]:horizon},inventory_id:enabled},transaction:tx});
    for(const period of periods){
      if(period.opens_at>now)continue;
      const closing=period.closes_at>now;
      await queueProcurementEvent(tx,{eventType:closing?'PERIOD_CLOSING_SOON':'PERIOD_CLOSED',recordType:'period',recordId:period.id,version:new Date(period.closes_at).toISOString(),message:period.name+(closing?' closes soon.':' has closed.')});
    }
    const openPeriods=await models.ProcurementPeriod.findAll({where:{enabled:true,opens_at:{[Op.lte]:now},closes_at:{[Op.gt]:now},inventory_id:enabled},transaction:tx});
    for(const period of openPeriods)await queueProcurementEvent(tx,{eventType:'PERIOD_OPENED',recordType:'period',recordId:period.id,version:new Date(period.opens_at).toISOString(),message:period.name+' is open.'});
    const rounds=await models.ProcurementRound.findAll({where:{status:'published',closes_at:{[Op.gt]:now,[Op.lte]:horizon}},transaction:tx});
    for(const round of rounds){
      const invited=await models.ProcurementInvitation.findAll({where:{round_id:round.id,sent_at:{[Op.ne]:null}},transaction:tx});
      for(const invitation of invited){
        const submitted=await models.ProcurementQuote.findOne({where:{round_id:round.id,supplier_id:invitation.supplier_id,status:'submitted'},transaction:tx});
        if(!submitted)await queueProcurementEvent(tx,{eventType:'QUOTATION_CLOSING_SOON',recordType:'round',recordId:round.id,supplierId:invitation.supplier_id,audience:'supplier',version:new Date(round.closes_at).toISOString(),message:round.code+' quotation deadline is approaching.'});
      }
    }
    const stock=await read('SELECT inventory_id,SUM(CASE WHEN current_stock<=0 THEN 1 ELSE 0 END) empty_count,SUM(CASE WHEN current_stock>0 AND current_stock<=minimum_stock THEN 1 ELSE 0 END) low_count FROM tbl_itemstock WHERE inventory_id IN (:ids) GROUP BY inventory_id',{ids:enabled},tx);
    const day=now.toISOString().slice(0,10);
    for(const row of stock){
      if(Number(row.empty_count))await queueProcurementEvent(tx,{eventType:'OUT_OF_STOCK_DETECTED',recordType:'stock',recordId:row.inventory_id,version:day,message:row.empty_count+' item(s) are out of stock.',priority:'high'});
      if(Number(row.low_count))await queueProcurementEvent(tx,{eventType:'LOW_STOCK_DETECTED',recordType:'stock',recordId:row.inventory_id,version:day,message:row.low_count+' item(s) are below minimum stock.'});
    }
    const dueOrders=await read(`
      SELECT po.id,po.code,po.supplier_id,po.expected_at,
        EXISTS(SELECT 1 FROM tbl_procurement_order_line l WHERE l.order_id=po.id AND l.quantity-l.cancelled_quantity>
          COALESCE((SELECT SUM(rl.accepted_quantity) FROM tbl_procurement_receipt_line rl WHERE rl.order_line_id=l.id),0)
          -COALESCE((SELECT SUM(a.quantity) FROM tbl_procurement_receipt_adjustment a JOIN tbl_procurement_receipt_line rl ON rl.id=a.receipt_line_id WHERE rl.order_line_id=l.id AND a.kind='correction'),0)) pending,
        EXISTS(SELECT 1 FROM tbl_procurement_order_line l WHERE l.order_id=po.id AND l.quantity-l.cancelled_quantity>
          COALESCE((SELECT SUM(dl.quantity) FROM tbl_procurement_dispatch_line dl WHERE dl.order_line_id=l.id),0)
          -COALESCE((SELECT SUM(rl.refused_quantity+rl.shortage_quantity) FROM tbl_procurement_receipt_line rl WHERE rl.order_line_id=l.id),0)) to_dispatch
      FROM tbl_procurement_order po WHERE po.inventory_id IN (:ids) AND po.expected_at<=:horizon`,{ids:enabled,horizon},tx);
    for(const order of dueOrders){
      const overdue=+new Date(order.expected_at)<+now;
      if(overdue&&Number(order.pending))await queueProcurementEvent(tx,{eventType:'PO_DELAYED',recordType:'order',recordId:order.id,supplierId:order.supplier_id,audience:'both',version:String(order.expected_at),message:order.code+' is past its expected delivery date.',priority:'high'});
      if(!overdue&&Number(order.to_dispatch))await queueProcurementEvent(tx,{eventType:'PO_DISPATCH_REMINDER',recordType:'order',recordId:order.id,supplierId:order.supplier_id,audience:'supplier',version:String(order.expected_at),message:order.code+' has goods awaiting dispatch.'});
    }
        await locked.update({last_run_at:now},{transaction:tx});
  });
}

export async function preferences(req){
  if(!['admin','mess','supplier'].includes(req.user.role))fail(403,'Procurement notification access required.');
  const row=await Preference.findByPk(req.user.userId);
  const role=req.user.role;
  const events=PROCUREMENT_EVENTS.filter(def=>role==='supplier'?['quotations','purchases','invoices','payments','reminders','suppliers'].includes(def.module):true);
  return {events,preferences:row?.preferences||{global:globalPreference,events:{}}};
}
export async function savePreferences(req){
  const current=await preferences(req),body=req.body;
  const valid=value=>value&&channels.every(channel=>typeof value[channel]==='boolean');
  if(!valid(body.global)||!body.events||typeof body.events!=='object'||Array.isArray(body.events))fail(400,'Invalid notification preferences.');
  const events={};
  for(const [eventType,value] of Object.entries(body.events)){
    if(!current.events.some(event=>event.eventType===eventType)||!valid(value))fail(400,'Invalid event preference.');
    events[eventType]=Object.fromEntries(channels.map(channel=>[channel,value[channel]]));
  }
  const result={global:Object.fromEntries(channels.map(channel=>[channel,body.global[channel]])),events};
  await Preference.upsert({user_id:req.user.userId,preferences:result});
  return result;
}
export async function reminderSettings(){return settings();}
export async function saveReminderSettings(req){
  const {enabled,lead_hours,email_enabled,sms_enabled}=req.body;
  if(![enabled,email_enabled,sms_enabled].every(value=>typeof value==='boolean')||!Number.isInteger(lead_hours)||lead_hours<1||lead_hours>168)fail(400,'Lead time must be between 1 and 168 hours.');
  await Setting.upsert({id:1,enabled,lead_hours,email_enabled,sms_enabled});
  return settings();
}
export async function testReminder(req){
  await sequelize.transaction(tx=>queueProcurementEvent(tx,{eventType:'PERIOD_CLOSING_SOON',recordType:'test',recordId:req.user.userId,audience:'staff',testUserId:req.user.userId,version:randomUUID(),title:'Procurement reminder test',message:'Your reminder notification settings are active.'}));
  return {queued:true};
}
export async function deliveryLogs(req){
  const page=Math.max(1,Number.parseInt(req.query.page,10)||1),status=req.query.status;
  if(status&&!['pending','sending','sent','failed','skipped'].includes(status))fail(400,'Invalid delivery status.');
  const where=status?{status}:{};
  const result=await Delivery.findAndCountAll({where,order:[['id','DESC']],limit:50,offset:(page-1)*50,raw:true});
  const events=result.rows.length?await Event.findAll({where:{id:result.rows.map(row=>row.event_id)},attributes:['id','title','event_type'],raw:true}):[];
  return {total:result.count,page,rows:result.rows.map(row=>({...row,event:events.find(event=>event.id===row.event_id)}))};
}
export async function retryDelivery(req,id){
  const row=await Delivery.findByPk(id);
  if(!row||row.status!=='failed')fail(409,'Only failed deliveries can be retried.');
  await row.update({status:'pending',attempts:0,next_attempt_at:null,last_error:null});
  return {queued:true};
}
export async function notificationDestination(req,id){
  const notification=await InAppNotification.findOne({where:{id,user_id:req.user.userId,link_type:'procurement_event'}});
  if(!notification)fail(404,'Notification unavailable.');
  const event=await Event.findByPk(notification.link_id),scope=event&&await recordScope(event);
  const user=await User.findByPk(req.user.userId,userOptions);
  if(!event||!await eligible(event,user,await readPermissionPolicy(),scope))fail(403,'This record is no longer available to your account.');
  return {path:req.user.role==='supplier'&&scope.supplierLink?scope.supplierLink:scope.link};
}
