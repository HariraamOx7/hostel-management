import { QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { can } from '../../shared/permissions.js';
import { orders } from './procurementOrders.js';
import { listRounds } from './procurementBidding.js';
import { financeList } from './procurementFinance.js';
import { listSuppliers } from './procurementSuppliers.js';

const query=(sql,replacements)=>sequelize.query(sql,{replacements,type:QueryTypes.SELECT});
const textDate=value=>value?new Date(value).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'}):'';
const num=value=>Number(value||0);
const currency=value=>'INR '+num(value).toLocaleString('en-IN',{maximumFractionDigits:2});
const orderRow=row=>({id:row.id,label:row.code,detail:row.supplier_name,path:'/procurement/orders/'+row.id});

export async function procurementOverview(req,inventory){
  const role=req.user.role,grants=req.screenPermissions?.grants,allowed=screen=>can(grants,role,screen);
  const queues=[];
  const add=(key,label,rows)=>queues.push({key,label,count:rows.length,rows});
  const id=inventory.id,now=new Date();
  if(role!=='supplier'&&allowed('procurement-requests')){
    const requests=await query(`SELECT r.id,r.code,r.status,r.revision,p.name period
      FROM tbl_procurement_request r JOIN tbl_procurement_period p ON p.id=r.period_id
      WHERE r.inventory_id=:id AND NOT EXISTS(SELECT 1 FROM tbl_procurement_request newer WHERE newer.code=r.code AND newer.revision>r.revision)`,{id});
    const status=role==='admin'?'submitted':'returned';
    add('requests',role==='admin'?'Requests to review':'Returned requests',requests.filter(row=>row.status===status).map(row=>({
      id:row.id,label:row.code,detail:row.period,path:role==='mess'?'/procurement/requirements/'+row.id+'/revise?inventory_id='+id:'/procurement/requirements?request_id='+row.id+'&inventory_id='+id})));
    const periods=await query('SELECT id,name,closes_at FROM tbl_procurement_period WHERE inventory_id=:id AND enabled=1 AND opens_at<=NOW() AND closes_at>NOW()',{id});
    add('periods','Open requirement windows',periods.map(row=>({id:row.id,label:row.name,detail:'Closes '+textDate(row.closes_at),path:'/procurement/requirements'})));
  }
  if((role==='admin'&&allowed('procurement-approvals'))||(role==='supplier'&&allowed('supplier-quotations'))){
    const rounds=await listRounds(req,role==='supplier');
    const destinations=await query('SELECT DISTINCT l.round_id FROM tbl_procurement_round_line l JOIN tbl_procurement_round_allocation a ON a.round_line_id=l.id WHERE a.inventory_id=:id',{id});
    const scoped=rounds.filter(row=>destinations.some(destination=>destination.round_id===row.id));
    const filtered=scoped.filter(row=>role==='supplier'?row.status==='published'&&new Date(row.closes_at)>now&&num(row.quote_count)===0:row.status==='published'&&num(row.quote_count)>0);
    add('rounds',role==='supplier'?'Rounds to quote':'Rounds to compare',filtered.map(row=>({id:row.id,label:row.code,detail:role==='supplier'?'Closes '+textDate(row.closes_at):row.quote_count+' quotation(s)',closes_at:row.closes_at,path:(role==='supplier'?'/procurement/opportunities/':'/procurement/rounds/')+row.id+(role==='admin'?'/compare':'')})));
  }
  if(allowed(role==='supplier'?'supplier-orders':'procurement-orders')){
    const data=await orders(req,id);
    const pending=row=>row.lines.some(line=>num(line.quantity)-num(line.cancelled_quantity)>num(line.accepted_quantity));
    const dispatched=row=>row.lines.some(line=>num(line.dispatched_quantity)>num(line.delivered_quantity)+num(line.shortage_quantity));
    const dispatchable=row=>row.lines.some(line=>num(line.quantity)-num(line.cancelled_quantity)>num(line.dispatched_quantity)-num(line.refused_quantity)-num(line.shortage_quantity));
    if(role==='supplier')add('dispatch','Orders to dispatch',data.filter(dispatchable).map(orderRow));
    else if(role==='mess')add('receiving','Deliveries to receive',data.filter(dispatched).map(orderRow));
    if(role!=='supplier')add('delayed','Delayed orders',data.filter(row=>pending(row)&&new Date(row.expected_at)<now).map(orderRow));
    if(role==='mess')add('inbound','Orders on the way',data.filter(dispatched).map(orderRow));
  }
  if(allowed(role==='supplier'?'supplier-finance':'procurement-finance')){
    const financial=await financeList(req);
    const ownOrders=new Set((await orders(req,id)).map(order=>order.id));
    const invoices=financial.invoices.filter(invoice=>ownOrders.has(invoice.order_id));
    const invoiceRow=row=>({id:row.id,label:row.invoice_number,detail:currency(row.balance),path:'/procurement/invoices/'+row.id});
    if(role!=='supplier')add('matching','Invoices to match',invoices.filter(row=>row.status==='to_match'||row.status==='held').map(invoiceRow));
    add('due',role==='supplier'?'Balance due':'Payments due',invoices.filter(row=>row.status==='approved'&&row.balance>0).map(invoiceRow));
    if(role==='supplier')add('payments','Recent payments',financial.payments.filter(row=>ownOrders.has(row.order_id)&&!row.reversed_at).slice(0,10).map(row=>({id:row.id,label:row.code,detail:currency(row.amount),path:'/procurement/payments?order_id='+row.order_id})));
  }
  if(role==='admin'&&allowed('procurement-suppliers')){
    const suppliers=await listSuppliers({});
    const rows=Array.isArray(suppliers)?suppliers:suppliers.suppliers||[];
    add('suppliers','Suppliers to verify',rows.filter(row=>['to_verify','pending_review','submitted'].includes(row.status)).map(row=>({id:row.id,label:row.name,detail:row.status.replaceAll('_',' '),path:'/procurement/suppliers/'+row.id})));
  }
  if(role!=='supplier'&&allowed('inventory')){
    const stock=await query('SELECT s.item_id,i.name,s.current_stock,s.minimum_stock FROM tbl_itemstock s JOIN tbl_item i ON i.id=s.item_id WHERE s.inventory_id=:id AND s.current_stock<=s.minimum_stock ORDER BY s.current_stock,i.name',{id});
    add('low-stock','Low stock',stock.map(row=>({id:row.item_id,label:row.name,detail:row.current_stock+' on hand | Minimum '+row.minimum_stock,path:'/inventory'})));
  }
  return {inventory,queues};
}
