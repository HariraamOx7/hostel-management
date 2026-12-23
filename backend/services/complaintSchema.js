import { DataTypes } from 'sequelize';
import { findExistingTable } from './userTable.js';

export async function ensureComplaintSchema(sequelize) {
  const query = sequelize.getQueryInterface();
  const tableName = findExistingTable(await query.showAllTables(), 'tbl_complaint');
  if (!tableName) return;
  const columns = await query.describeTable(tableName);
  if (!columns.photos) {
    await query.addColumn(tableName, 'photos', { type: DataTypes.JSON, allowNull: true });
  }
  if (!columns.room_id) {
    await query.addColumn(tableName, 'room_id', { type: DataTypes.INTEGER, allowNull: true });
    await query.addIndex(tableName, ['room_id', 'status'], { name: 'complaint_room_status' });
  }
}
