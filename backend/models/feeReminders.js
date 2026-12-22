import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// One row (id 1). Only Admin can change it.
export const FeeReminderSettings = sequelize.define('FeeReminderSettings', {
  id: { type: DataTypes.INTEGER, primaryKey: true },
  enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  days_before: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 3 },
  repeat_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 7 },
  // Individual student charges carry no due date of their own.
  grace_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 15 },
  notify_parents: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  updated_by: DataTypes.INTEGER,
}, { tableName: 'tbl_fee_reminder_settings' });

export const FeeReminderLog = sequelize.define('FeeReminderLog', {
  student_id: { type: DataTypes.INTEGER, allowNull: false },
  sent_on: { type: DataTypes.DATEONLY, allowNull: false },
  amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  sent_by: DataTypes.INTEGER, // null for automatic reminders
}, { tableName: 'tbl_fee_reminder_log', updatedAt: false, indexes: [{ unique: true, fields: ['student_id', 'sent_on'] }] });
