import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { Role } from '../models/index.js';

const key = (model, field = 'id') => ({
  type: DataTypes.INTEGER, allowNull: false, primaryKey: true,
  references: { model, key: field }, onDelete: 'RESTRICT',
});

export async function up() {
  const db = sequelize.getQueryInterface();
  if (!await db.tableExists('tbl_procurement_seller')) {
    throw new Error('Run the procurement foundation migration first.');
  }
  if (!await db.tableExists('tbl_procurement_account')) {
    await db.createTable('tbl_procurement_account', {
      user_id: key('tbl_users'),
      supplier_id: { ...key('tbl_procurement_seller', 'supplier_id'), primaryKey: false },
    });
  }
  if (!await db.tableExists('tbl_procurement_supplier_inventory')) {
    await db.createTable('tbl_procurement_supplier_inventory', {
      supplier_id: key('tbl_procurement_seller', 'supplier_id'),
      inventory_id: key('tbl_inventory'),
    });
  }
  await Role.findOrCreate({ where: { roleName: 'supplier' } });
}

export async function down() {
  const db = sequelize.getQueryInterface();
  const tables = ['tbl_procurement_supplier_inventory', 'tbl_procurement_account'];
  for (const table of tables) {
    if (await db.tableExists(table)) {
      const [rows] = await sequelize.query(`SELECT 1 FROM ${table} LIMIT 1`);
      if (rows.length) throw new Error('Procurement access assignments exist.');
    }
  }
  // Role records may predate this migration and remain referenced by users.
  for (const table of tables) if (await db.tableExists(table)) await db.dropTable(table);
}
