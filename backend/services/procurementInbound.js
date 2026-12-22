import { QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { enabledInventoryIds } from './procurementAccess.js';

export async function confirmedInbound(inventoryId) {
  if (!(await enabledInventoryIds()).includes(Number(inventoryId))) return null;
  const [receiptTables] = await sequelize.query("SHOW TABLES LIKE 'tbl_procurement_receipt_line'");
  if (!receiptTables.length) return null;
  {
    const inbound = await sequelize.query(`
      SELECT line.item_id, SUM(GREATEST(0, COALESCE(sent.quantity,0)-COALESCE(received.quantity,0))) AS quantity
      FROM tbl_procurement_order_line line
      JOIN tbl_procurement_order po ON po.id=line.order_id
      LEFT JOIN (SELECT order_line_id, SUM(quantity) AS quantity FROM tbl_procurement_dispatch_line GROUP BY order_line_id) sent ON sent.order_line_id=line.id
      LEFT JOIN (SELECT order_line_id, SUM(delivered_quantity+shortage_quantity) AS quantity FROM tbl_procurement_receipt_line GROUP BY order_line_id) received ON received.order_line_id=line.id
      WHERE po.inventory_id=:inventoryId GROUP BY line.item_id
    `, { replacements: { inventoryId }, type: QueryTypes.SELECT });
    return new Map(inbound.map(row => [Number(row.item_id), Number(row.quantity)]));
  }
}
