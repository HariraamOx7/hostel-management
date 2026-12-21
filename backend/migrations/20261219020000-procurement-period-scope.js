import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

export async function up() {
  const db = sequelize.getQueryInterface();
  const columns = await db.describeTable('tbl_procurement_period');
  if (!columns.inventory_id) {
    await db.addColumn('tbl_procurement_period', 'inventory_id', {
      type: DataTypes.INTEGER, allowNull: true,
      references: { model: 'tbl_inventory', key: 'id' }, onDelete: 'RESTRICT',
    });
  }
  const decisions = await db.describeTable('tbl_procurement_decision');
  if (!decisions.decision.type.toLowerCase().includes('withdrawn')) {
    await db.changeColumn('tbl_procurement_decision', 'decision', {
      type: DataTypes.ENUM('approved', 'returned', 'rejected', 'withdrawn'), allowNull: false,
    });
  }
}
