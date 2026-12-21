import { ProcurementPilotFeedback as Feedback } from '../models/procurementNotifications.js';
import { procurementInventories } from './procurementAccess.js';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
export async function recordPilotFeedback(req){
  if(!['admin','mess','supplier'].includes(req.user.role)||!(await procurementInventories(req.user,req.staffWorkspace)).length)fail(403,'Procurement unavailable.');
  const {page,record_reference,message}=req.body;
  if(typeof page!=='string'||!/^\/procurement(?:\/[a-z0-9/-]+)?$/.test(page)||page.length>160||
    record_reference!=null&&(typeof record_reference!=='string'||!/^\d{1,20}$/.test(record_reference))||
    typeof message!=='string'||!message.trim()||message.length>1000)fail(400,'Enter a valid report.');
  const record=await Feedback.create({user_id:req.user.userId,role:req.user.role,page,record_reference:record_reference||null,message:message.trim()});
  return {id:record.id};
}
export async function listPilotFeedback(req){
  if(req.user.role!=='admin')fail(403,'Administrator access required.');
  const page=Math.max(1,Math.min(10000,Number.parseInt(req.query.page,10)||1));
  const result=await Feedback.findAndCountAll({order:[['id','DESC']],limit:25,offset:(page-1)*25});
  return {rows:result.rows,total:result.count,page};
}
