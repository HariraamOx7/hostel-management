import { QueryTypes } from 'sequelize';
import { reportWorkbook,reportCsv,reportPdf } from './managementReports.js';
import { can } from '../../shared/permissions.js';
import sequelize from '../config/database.js';
import { orderScope } from './procurementOrders.js';
import { schoolToday } from './inventoryBilling.js';

const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const read=(sql,replacements)=>sequelize.query(sql,{replacements,type:QueryTypes.SELECT});
const dateValue=value=>{
  if(!value)return null;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)fail(400,'Choose a valid date.');
  return value;
};

const purchaseCte=`
WITH receipt_totals AS (
  SELECT r.order_id, SUM(l.accepted_quantity) accepted, SUM(l.refused_quantity) refused, SUM(l.shortage_quantity) shortage,
    MAX(r.received_at) last_received, (SELECT AVG(rr.rating) FROM tbl_procurement_receipt rr WHERE rr.order_id=r.order_id) rating
  FROM tbl_procurement_receipt r JOIN tbl_procurement_receipt_line l ON l.receipt_id=r.id
  GROUP BY r.order_id
), adjustments AS (
  SELECT r.order_id,SUM(CASE WHEN a.kind='correction' THEN a.quantity ELSE 0 END) corrected,
    SUM(CASE WHEN a.kind='return' THEN a.quantity ELSE 0 END) returned
  FROM tbl_procurement_receipt_adjustment a JOIN tbl_procurement_receipt_line l ON l.id=a.receipt_line_id
  JOIN tbl_procurement_receipt r ON r.id=l.receipt_id GROUP BY r.order_id
), ordered AS (
  SELECT order_id,SUM(quantity) ordered,SUM(cancelled_quantity) cancelled,
    SUM((quantity-cancelled_quantity)*unit_rate) goods
  FROM tbl_procurement_order_line GROUP BY order_id
), shipped AS (
  SELECT d.order_id,SUM(l.quantity) dispatched FROM tbl_procurement_dispatch d
  JOIN tbl_procurement_dispatch_line l ON l.dispatch_id=d.id GROUP BY d.order_id
), purchase_rows AS (
  SELECT po.id order_id,po.inventory_id,po.supplier_id,po.code AS order_code,po.inventory_name inventory,po.supplier_name supplier,
    DATE(po.createdAt) event_date,DATE(po.expected_at) due_date,
    o.ordered,o.cancelled,COALESCE(r.accepted,0)-COALESCE(a.corrected,0) accepted,
    COALESCE(r.refused,0)+COALESCE(a.corrected,0) refused,COALESCE(r.shortage,0) shortage,
    COALESCE(a.returned,0) returned,COALESCE(s.dispatched,0) dispatched,
    GREATEST(0,o.ordered-o.cancelled-COALESCE(r.accepted,0)+COALESCE(a.corrected,0)) pending,
    ROUND(o.goods+CASE WHEN o.ordered>o.cancelled THEN po.freight ELSE 0 END,2) committed,
    DATE(r.last_received) last_received,r.rating,po.expected_at
  FROM tbl_procurement_order po JOIN ordered o ON o.order_id=po.id
  LEFT JOIN receipt_totals r ON r.order_id=po.id LEFT JOIN adjustments a ON a.order_id=po.id
  LEFT JOIN shipped s ON s.order_id=po.id
  WHERE po.inventory_id IN (:inventoryIds)
), allocations AS (
  SELECT a.invoice_id,SUM(CASE WHEN p.reversed_at IS NULL AND p.kind='payment' THEN a.amount ELSE 0 END) paid,
    SUM(CASE WHEN p.reversed_at IS NULL AND p.kind='refund' THEN a.amount ELSE 0 END) refunded
  FROM tbl_procurement_payment_allocation a JOIN tbl_procurement_payment p ON p.id=a.payment_id GROUP BY a.invoice_id
), credit_totals AS (
  SELECT l.invoice_id,SUM(c.amount) credited FROM tbl_procurement_finance_credit c
  JOIN tbl_procurement_invoice_line l ON l.id=c.invoice_line_id GROUP BY l.invoice_id
), invoice_totals AS (
  SELECT i.order_id,SUM(CASE WHEN i.status<>'voided' THEN i.total ELSE 0 END) invoiced,
    SUM(CASE WHEN i.status<>'voided' THEN i.tax+i.freight_tax ELSE 0 END) tax,
    SUM(CASE WHEN i.status='approved' THEN i.total ELSE 0 END) approved,
    SUM(COALESCE(a.paid,0)) paid,SUM(COALESCE(a.refunded,0)) refunded,SUM(COALESCE(c.credited,0)) credited
  FROM tbl_procurement_invoice i LEFT JOIN allocations a ON a.invoice_id=i.id
  LEFT JOIN credit_totals c ON c.invoice_id=i.id GROUP BY i.order_id
), allocation_by_payment AS (
  SELECT payment_id,SUM(amount) allocated FROM tbl_procurement_payment_allocation GROUP BY payment_id
), advance_totals AS (
  SELECT p.order_id,SUM(GREATEST(0,p.amount-COALESCE(a.allocated,0))) advances
  FROM tbl_procurement_payment p LEFT JOIN allocation_by_payment a ON a.payment_id=p.id
  WHERE p.reversed_at IS NULL AND p.kind='payment' GROUP BY p.order_id
), finance_rows AS (
  SELECT p.*,COALESCE(i.invoiced,0) invoiced,COALESCE(i.tax,0) tax,COALESCE(i.paid,0) paid,
    COALESCE(i.credited,0) credits,COALESCE(i.refunded,0) refunds,COALESCE(v.advances,0) advances,
    COALESCE(i.approved,0)-COALESCE(i.paid,0)-COALESCE(i.credited,0)+COALESCE(i.refunded,0) outstanding
  FROM purchase_rows p LEFT JOIN invoice_totals i ON i.order_id=p.order_id LEFT JOIN advance_totals v ON v.order_id=p.order_id
)`;

const reports={
  requirements:{
    cte:'',query:`SELECT r.code request_code,r.revision,iv.name inventory,p.name period,DATE(r.submitted_at) event_date,
      r.status,COUNT(l.id) items,COALESCE(SUM(l.quantity*l.estimated_unit_price),0) estimated_value,
      p.closes_at deadline,CASE WHEN p.enabled=1 AND NOW() BETWEEN p.opens_at AND p.closes_at THEN 'Open' ELSE 'Closed' END window_status
      FROM tbl_procurement_request r JOIN tbl_inventory iv ON iv.id=r.inventory_id
      JOIN tbl_procurement_period p ON p.id=r.period_id LEFT JOIN tbl_procurement_request_line l ON l.request_id=r.id
      WHERE r.inventory_id IN (:inventoryIds) AND NOT EXISTS(SELECT 1 FROM tbl_procurement_request newer WHERE newer.code=r.code AND newer.revision>r.revision)
      GROUP BY r.id,r.code,r.revision,iv.name,p.name,r.submitted_at,r.status,p.closes_at,p.opens_at,p.enabled`,
    fields:['request_code','revision','inventory','period','event_date','status','items','estimated_value','deadline','window_status'],search:['request_code','inventory','period','status'],totals:['estimated_value'],dated:true,
  },
  quotes:{
    cte:'',query:`SELECT br.code round_code,iv.name inventory,DATE(br.createdAt) event_date,br.status,br.closes_at deadline,
      (SELECT COUNT(*) FROM tbl_procurement_invitation i WHERE i.round_id=br.id) invited,
      (SELECT COUNT(DISTINCT q.supplier_id) FROM tbl_procurement_quote q WHERE q.round_id=br.id AND q.status='submitted') submitted,
      COUNT(DISTINCT a.round_line_id) items,
      (SELECT COALESCE(SUM(po.total),0) FROM tbl_procurement_order po JOIN tbl_procurement_award aw ON aw.id=po.award_id WHERE aw.round_id=br.id AND po.inventory_id=iv.id) awarded_value
      FROM tbl_procurement_round br JOIN tbl_procurement_round_line l ON l.round_id=br.id
      JOIN tbl_procurement_round_allocation a ON a.round_line_id=l.id JOIN tbl_inventory iv ON iv.id=a.inventory_id
      WHERE a.inventory_id IN (:inventoryIds) GROUP BY br.id,br.code,iv.id,iv.name,br.createdAt,br.status,br.closes_at`,
    fields:['round_code','inventory','event_date','status','deadline','invited','submitted','items','awarded_value'],search:['round_code','inventory','status'],totals:['awarded_value'],dated:true,
  },
  purchases:{
    cte:'',query:`SELECT po.code order_code,po.inventory_name inventory,po.supplier_name supplier,l.item_name item,l.unit,
      DATE(po.createdAt) event_date,DATE(po.expected_at) due_date,l.quantity ordered,l.cancelled_quantity cancelled,
      COALESCE(r.accepted,0)-COALESCE(a.corrected,0) accepted,COALESCE(r.refused,0)+COALESCE(a.corrected,0) refused,
      COALESCE(r.shortage,0) shortage,COALESCE(a.returned,0) returned,
      GREATEST(0,l.quantity-l.cancelled_quantity-COALESCE(r.accepted,0)+COALESCE(a.corrected,0)) pending,
      ROUND((l.quantity-l.cancelled_quantity)*l.unit_rate,2) goods_value,DATE(r.last_received) last_received,
      CASE WHEN l.quantity-l.cancelled_quantity<=COALESCE(r.accepted,0)-COALESCE(a.corrected,0) THEN 'Received or cancelled'
        WHEN po.expected_at<NOW() THEN 'Delayed' ELSE 'Open' END status
      FROM tbl_procurement_order po JOIN tbl_procurement_order_line l ON l.order_id=po.id
      LEFT JOIN (SELECT rl.order_line_id,SUM(rl.accepted_quantity) accepted,SUM(rl.refused_quantity) refused,SUM(rl.shortage_quantity) shortage,MAX(r.received_at) last_received
        FROM tbl_procurement_receipt_line rl JOIN tbl_procurement_receipt r ON r.id=rl.receipt_id GROUP BY rl.order_line_id) r ON r.order_line_id=l.id
      LEFT JOIN (SELECT rl.order_line_id,SUM(CASE WHEN a.kind='correction' THEN a.quantity ELSE 0 END) corrected,
        SUM(CASE WHEN a.kind='return' THEN a.quantity ELSE 0 END) returned FROM tbl_procurement_receipt_adjustment a
        JOIN tbl_procurement_receipt_line rl ON rl.id=a.receipt_line_id GROUP BY rl.order_line_id) a ON a.order_line_id=l.id
      WHERE po.inventory_id IN (:inventoryIds)`,
    fields:['order_code','inventory','supplier','item','unit','event_date','due_date','ordered','cancelled','accepted','refused','shortage','returned','pending','goods_value','last_received','status'],search:['order_code','inventory','supplier','item','status'],totals:['goods_value'],dated:true,
  },
  stock:{
    cte:'',query:`SELECT iv.name inventory,i.name item,c.name category,u.abbreviation unit,s.current_stock on_hand,s.minimum_stock minimum,
      COALESCE(b.quantity,0) batch_quantity,COALESCE(b.value,0) stock_value,
      COALESCE(m.received,0) received,COALESCE(m.purchase_returns,0) purchase_returns,COALESCE(d.consumed,0) consumed,
      GREATEST(0,s.minimum_stock-s.current_stock) reorder_quantity,
      CASE WHEN s.current_stock<=s.minimum_stock THEN 'Low stock' ELSE 'Available' END status
      FROM tbl_itemstock s JOIN tbl_item i ON i.id=s.item_id JOIN tbl_inventory iv ON iv.id=s.inventory_id
      LEFT JOIN tbl_itemcategory c ON c.id=i.category_id LEFT JOIN tbl_uom u ON u.id=i.unit_id
      LEFT JOIN (SELECT inventory_id,item_id,SUM(quantity_remaining) quantity,SUM(quantity_remaining*unit_price) value FROM tbl_inventorybatch WHERE status='active' GROUP BY inventory_id,item_id) b ON b.inventory_id=s.inventory_id AND b.item_id=s.item_id
      LEFT JOIN (SELECT inventory_id,item_id,SUM(CASE WHEN transaction_type='purchase' AND quantity>0 THEN quantity ELSE 0 END) received,
        SUM(CASE WHEN transaction_type='purchase' AND quantity<0 THEN -quantity ELSE 0 END) purchase_returns FROM tbl_inventorytransaction GROUP BY inventory_id,item_id) m ON m.inventory_id=s.inventory_id AND m.item_id=s.item_id
      LEFT JOIN (SELECT inventory_id,item_id,SUM(quantity_consumed) consumed FROM tbl_dailyconsumption GROUP BY inventory_id,item_id) d ON d.inventory_id=s.inventory_id AND d.item_id=s.item_id
      WHERE s.inventory_id IN (:inventoryIds)`,
    fields:['inventory','item','category','unit','on_hand','minimum','batch_quantity','stock_value','received','purchase_returns','consumed','reorder_quantity','status'],search:['inventory','item','category','status'],totals:['stock_value'],dated:false,
  },
  suppliers:{
    cte:purchaseCte,query:`SELECT supplier,inventory,COUNT(*) orders,SUM(CASE WHEN pending=0 AND cancelled<ordered THEN 1 ELSE 0 END) completed,
      SUM(CASE WHEN pending>0 AND expected_at<NOW() THEN 1 ELSE 0 END) delayed_orders,
      SUM(CASE WHEN pending=0 AND last_received<=due_date AND cancelled<ordered THEN 1 ELSE 0 END) on_time,
      ROUND(AVG(rating),2) rating,SUM(committed) committed,SUM(invoiced) invoiced,SUM(paid) paid,SUM(outstanding) outstanding
      FROM finance_rows GROUP BY supplier_id,supplier,inventory_id,inventory`,
    fields:['supplier','inventory','orders','completed','delayed_orders','on_time','rating','committed','invoiced','paid','outstanding'],search:['supplier','inventory'],totals:['committed','invoiced','paid','outstanding'],dated:false,
  },
  finance:{
    cte:purchaseCte,query:`SELECT order_code,inventory,supplier,event_date,committed,invoiced,tax,paid,credits,refunds,advances,outstanding
      FROM finance_rows`,
    fields:['order_code','inventory','supplier','event_date','committed','invoiced','tax','paid','credits','refunds','advances','outstanding'],search:['order_code','inventory','supplier'],totals:['committed','invoiced','tax','paid','credits','refunds','advances','outstanding'],dated:true,
  },
};
export const reportKinds=Object.keys(reports);
export async function procurementReport(req,kind,exportAll=false) {
  const config=reports[kind];
  if(!config||req.user.role==='supplier')fail(404,'Report unavailable.');
  if(['finance','suppliers'].includes(kind)&&!can(req.screenPermissions?.grants,req.user.role,'procurement-finance'))fail(403,'Finance report permission required.');
  const scope=await orderScope(req);
  const inventory=req.query.inventory_id==null||req.query.inventory_id===''?null:Number(req.query.inventory_id);
  if(inventory!==null&&!scope.inventory_id.includes(inventory))fail(403,'Inventory is outside your assignment.');
  const inventoryIds=inventory?[inventory]:scope.inventory_id;
  const from=dateValue(req.query.from),to=dateValue(req.query.to);
  if(from&&to&&from>to)fail(400,'From date must precede through date.');
  if(!config.dated&&(from||to))fail(400,'This report is a current snapshot.');
  const search=String(req.query.search||'').trim().slice(0,150);
  const sort=config.fields.includes(req.query.sort)?req.query.sort:config.fields[0];
  const direction=req.query.direction==='desc'?'DESC':'ASC';
  const page=Math.max(1,Math.min(100000,Number.parseInt(req.query.page,10)||1));
  const pageSize=Math.min(100,Math.max(1,Number.parseInt(req.query.page_size,10)||25));
  const replacements={inventoryIds,from,to,search:'%'+search.replace(/[\\%_]/g,value=>'\\'+value)+'%',limit:exportAll?10001:pageSize,offset:exportAll?0:(page-1)*pageSize};
  const filters=[];
  if(from)filters.push('event_date>=:from');
  if(to)filters.push('event_date<=:to');
  if(search)filters.push('('+config.search.map(field=>'`'+field+'` LIKE :search').join(' OR ')+')');
  const base=config.cte+' SELECT * FROM ('+config.query+') report'+(filters.length?' WHERE '+filters.join(' AND '):'');
  // A CTE is kept at the outermost level for both result and aggregate queries.
  const filtered='SELECT * FROM ('+config.query+') report'+(filters.length?' WHERE '+filters.join(' AND '):'');
  const [rows,stats]=await Promise.all([
    read(base+' ORDER BY `'+sort+'` '+direction+','+config.fields.map(field=>'`'+field+'`').join(',')+' LIMIT :limit OFFSET :offset',replacements),
    read(config.cte+' SELECT COUNT(*) count'+config.totals.map(field=>',COALESCE(SUM(`'+field+'`),0) AS `'+field+'`').join('')+' FROM ('+filtered+') filtered',replacements)
  ]);
  if(exportAll&&rows.length>10000)fail(400,'Narrow the report before exporting more than 10,000 rows.');
  const statsRow=stats[0];
  const charts={};
  if(kind==='finance'&&!exportAll){
    charts.suppliers=await read(config.cte+' SELECT supplier AS name,SUM(invoiced) value FROM ('+filtered+') scoped GROUP BY supplier ORDER BY value DESC LIMIT 12',replacements);
    charts.categories=await read(config.cte+` SELECT COALESCE(c.name,'Uncategorized') name,SUM(il.total) value
      FROM tbl_procurement_invoice_line il JOIN tbl_procurement_invoice inv ON inv.id=il.invoice_id
      JOIN tbl_procurement_receipt_line rl ON rl.id=il.receipt_line_id JOIN tbl_procurement_order_line ol ON ol.id=rl.order_line_id
      JOIN tbl_item it ON it.id=ol.item_id LEFT JOIN tbl_itemcategory c ON c.id=it.category_id
      JOIN purchase_rows p ON p.order_id=inv.order_id WHERE inv.status<>'voided'
      AND p.order_code IN (SELECT order_code FROM (${filtered}) scoped)
      GROUP BY c.name ORDER BY value DESC LIMIT 12`,replacements);
  }
  return {kind,rows,total:Number(statsRow.count),page,page_size:pageSize,summary:config.totals.map(field=>[field,Number(statsRow[field])]),as_of:schoolToday(),charts};
}
export async function reportDownload(req,kind,res) {
  const data=await procurementReport(req,kind,true);
  const columns=reports[kind].fields;
  const tables=[{name:'Report details',rows:[['Metric','Value'],...data.summary,['Matching rows',data.total],['Inventory',req.query.inventory_id||'All assigned'],['From',req.query.from||''],['Through',req.query.to||'']]},
    {name:'Report',rows:[columns.map(field=>field.replaceAll('_',' ')),...data.rows.map(row=>columns.map(field=>row[field]??''))]}];
  const format=req.query.format||'xlsx';
  const types={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv; charset=utf-8',pdf:'application/pdf'};
  if(!types[format])fail(400,'Choose a supported export format.');
  const buffer=format==='pdf'?await reportPdf(tables,'Procurement '+kind):format==='csv'?reportCsv(tables):await reportWorkbook(tables);
  res.setHeader('Content-Type',types[format]);
  res.setHeader('Content-Disposition','attachment; filename="procurement-'+kind+'.'+format+'"');
  res.send(buffer);
}
