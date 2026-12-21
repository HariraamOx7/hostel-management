import sequelize from '../config/database.js';
import {
  ProcurementSupplierProfile, ProcurementSupplierBank, ProcurementSupplierEvent,
} from '../models/procurement.js';

const tables = [ProcurementSupplierProfile, ProcurementSupplierBank, ProcurementSupplierEvent];

export async function up() {
  const db = sequelize.getQueryInterface();
  if (!await db.tableExists('tbl_procurement_seller') || !await db.tableExists('tbl_procurement_account')) {
    throw new Error('Run the procurement foundation and access migrations first.');
  }
  // MySQL DDL commits per statement, so a repeat run resumes after any completed table.
  for (const model of tables) await model.sync();
}

export async function down() {
  const names = await sequelize.getQueryInterface().showAllTables();
  const created = tables.filter(model => names.includes(model.getTableName()));
  for (const model of created) {
    if (await model.count()) throw new Error('Supplier profiles exist. Preserve them during rollback.');
  }
  for (const model of [...created].reverse()) await model.drop();
}

export default { up, down };
