import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

export async function up() {
  const db = sequelize.getQueryInterface();
  const layout = await db.describeTable('tbl_hostellayout');
  if (!layout.building_type.type.includes("'custom'")) await db.changeColumn('tbl_hostellayout', 'building_type', {
    type: DataTypes.ENUM('single', 'l', 'u', 'square', 'custom'), allowNull: false });
  if (!/^(MEDIUM|LONG)TEXT/i.test(layout.layout_json.type)) await db.changeColumn('tbl_hostellayout', 'layout_json', {
    type: DataTypes.TEXT('medium'), allowNull: true });
}
