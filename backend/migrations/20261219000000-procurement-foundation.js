import sequelize from '../config/database.js';
import {
  ProcurementSeller, ProcurementPeriod, ProcurementPeriodItem,
  ProcurementRequest, ProcurementRequestLine, ProcurementDecision,
} from '../models/procurement.js';

const tables = [
  ProcurementSeller, ProcurementPeriod, ProcurementPeriodItem,
  ProcurementRequest, ProcurementRequestLine, ProcurementDecision,
];

// MySQL DDL commits per statement. Resume after any completed table or check.
const checks = [
  [ProcurementPeriod, 'procurement_window', 'opens_at < closes_at AND DAY(target_month) = 1'],
  [ProcurementRequest, 'procurement_revision_positive', 'revision > 0'],
  [ProcurementRequestLine, 'procurement_line_amounts', 'quantity > 0 AND (estimated_unit_price IS NULL OR estimated_unit_price >= 0)'],
  [ProcurementDecision, 'procurement_decision_reason', "decision = 'approved' OR CHAR_LENGTH(TRIM(COALESCE(remarks, ''))) > 0"],
];

export async function up() {
  for (const model of tables) await model.sync();
  for (const [model, name, expression] of checks) {
    const table = model.getTableName();
    const [existing] = await sequelize.query(
      `SELECT 1 FROM information_schema.table_constraints
       WHERE constraint_schema = DATABASE() AND table_name = :table
       AND constraint_type = 'CHECK' AND constraint_name = :name`,
      { replacements: { table, name } },
    );
    if (!existing.length) {
      await sequelize.query(`ALTER TABLE ${table} ADD CONSTRAINT ${name} CHECK (${expression})`);
    }
  }
}

export async function down() {
  const names = await sequelize.getQueryInterface().showAllTables();
  const created = tables.filter(model => names.includes(model.getTableName()));
  for (const model of created) {
    if (await model.count()) throw new Error('Procurement records exist. Preserve them during rollback.');
  }
  for (const model of created.reverse()) await model.drop();
}

export default { up, down };
