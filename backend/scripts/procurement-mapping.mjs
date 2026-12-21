// Read-only inventory of unresolved IDs. Never infer a seller link from a name.
import sequelize from '../config/database.js';
import { QueryTypes } from 'sequelize';

try {
  const read = sql => sequelize.query(sql, { type: QueryTypes.SELECT });
  const hasLinks = await sequelize.getQueryInterface().tableExists('tbl_procurement_seller');
  const exceptions = {};
  for (const [table, key] of [['tbl_store', 'store_id'], ['tbl_supplier', 'supplier_id']]) {
    exceptions[key] = await read(`
      SELECT s.id, COUNT(other.id) AS name_candidates
      FROM ${table} s
      LEFT JOIN ${table === 'tbl_store' ? 'tbl_supplier' : 'tbl_store'} other
        ON BINARY LOWER(TRIM(other.name)) = BINARY LOWER(TRIM(s.name))
      ${hasLinks ? `WHERE NOT EXISTS (SELECT 1 FROM tbl_procurement_seller link WHERE link.${key} = s.id)` : ''}
      GROUP BY s.id ORDER BY s.id`);
  }
  exceptions.purchase_sellers = await read(`
    SELECT t.inventory_id, t.store_id, COUNT(*) AS purchase_lines
    FROM tbl_inventorytransaction t LEFT JOIN tbl_store s ON s.id = t.store_id
    WHERE t.transaction_type = 'purchase' AND s.id IS NULL
    GROUP BY t.inventory_id, t.store_id`);
  exceptions.invalid_units = await read(`
    SELECT i.id FROM tbl_item i LEFT JOIN tbl_uom u ON u.id = i.unit_id WHERE u.id IS NULL`);
  exceptions.unassigned_inventories = await read(`
    SELECT i.id FROM tbl_inventory i LEFT JOIN tbl_inventoryhostel h ON h.inventory_id = i.id
    WHERE h.hostel_id IS NULL`);
  exceptions.invalid_stock = await read(`
    SELECT s.id FROM tbl_itemstock s LEFT JOIN tbl_inventory i ON i.id = s.inventory_id
    LEFT JOIN tbl_item item ON item.id = s.item_id WHERE i.id IS NULL OR item.id IS NULL`);
  console.log(JSON.stringify({ mappingTablePresent: hasLinks, exceptions }, null, 2));
} finally {
  await sequelize.close();
}
