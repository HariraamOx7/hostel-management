import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const id=()=>({type:DataTypes.INTEGER,primaryKey:true,autoIncrement:true});
const required=type=>({type,allowNull:false});
export const ProcurementNotificationEvent=sequelize.define('ProcurementNotificationEvent',{
  id:id(),event_key:{...required(DataTypes.CHAR(64)),unique:true},event_type:required(DataTypes.STRING(64)),
  record_type:required(DataTypes.STRING(32)),record_id:required(DataTypes.INTEGER),supplier_id:DataTypes.INTEGER,
  actor_id:DataTypes.INTEGER,audience:required(DataTypes.ENUM('staff','supplier','both')),
  title:required(DataTypes.STRING(255)),message:required(DataTypes.TEXT),priority:required(DataTypes.ENUM('normal','high')),
  expanded_at:DataTypes.DATE,test_user_id:DataTypes.INTEGER,
},{tableName:'tbl_procurement_notification_event',indexes:[{fields:['expanded_at','id']}]});
export const ProcurementNotificationDelivery=sequelize.define('ProcurementNotificationDelivery',{
  id:id(),event_id:required(DataTypes.INTEGER),user_id:required(DataTypes.INTEGER),
  channel:required(DataTypes.ENUM('inApp','email','sms')),
  status:{...required(DataTypes.ENUM('pending','sending','sent','failed','skipped')),defaultValue:'pending'},
  attempts:{...required(DataTypes.INTEGER),defaultValue:0},next_attempt_at:DataTypes.DATE,claimed_at:DataTypes.DATE,
  last_error:DataTypes.STRING(255),sent_at:DataTypes.DATE,
},{tableName:'tbl_procurement_notification_delivery',indexes:[{unique:true,fields:['event_id','user_id','channel']},{fields:['status','next_attempt_at']}]});
export const ProcurementNotificationPreference=sequelize.define('ProcurementNotificationPreference',{
  user_id:{...required(DataTypes.INTEGER),primaryKey:true},preferences:required(DataTypes.JSON),
},{tableName:'tbl_procurement_notification_preference'});
export const ProcurementReminderSetting=sequelize.define('ProcurementReminderSetting',{
  id:{type:DataTypes.INTEGER,primaryKey:true},enabled:required(DataTypes.BOOLEAN),
  lead_hours:required(DataTypes.INTEGER),email_enabled:required(DataTypes.BOOLEAN),sms_enabled:required(DataTypes.BOOLEAN),
  last_run_at:DataTypes.DATE,
},{tableName:'tbl_procurement_reminder_setting'});

export const ProcurementPilotFeedback=sequelize.define('ProcurementPilotFeedback',{
  id:id(),user_id:required(DataTypes.INTEGER),role:required(DataTypes.STRING(24)),
  page:required(DataTypes.STRING(160)),record_reference:DataTypes.STRING(64),
  message:required(DataTypes.TEXT),
},{tableName:'tbl_procurement_pilot_feedback',updatedAt:false,indexes:[{fields:['createdAt']}]});
