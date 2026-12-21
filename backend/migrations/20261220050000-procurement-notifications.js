import { ProcurementNotificationEvent, ProcurementNotificationDelivery, ProcurementNotificationPreference,
  ProcurementReminderSetting } from '../models/procurementNotifications.js';

export async function up(){
  for(const model of [ProcurementNotificationEvent,ProcurementNotificationDelivery,ProcurementNotificationPreference,ProcurementReminderSetting])await model.sync();
  await ProcurementReminderSetting.findOrCreate({where:{id:1},defaults:{enabled:true,lead_hours:24,email_enabled:false,sms_enabled:false}});
}
