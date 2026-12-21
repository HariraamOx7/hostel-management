import sequelize from '../config/database.js';
import {User,Role,initAssociations} from '../models/index.js';
import {procurementInventories} from '../services/procurementAccess.js';
import {procurementOverview} from '../services/procurementOverview.js';
import {procurementReport,reportKinds} from '../services/procurementReports.js';
import {readPermissionPolicy} from '../services/permissions.js';
import {normalizeRole} from '../../shared/roles.js';
import {procurementSchemaIssues} from '../services/procurementMigration.js';
initAssociations();
try{
  const schemaIssues=await procurementSchemaIssues();
  if(schemaIssues.length)throw new Error('Procurement schema differs: '+schemaIssues.join(', '));
  const roles=await Role.findAll({attributes:['roleId','roleName']});
  const result={};
  const policy=await readPermissionPolicy();
  for(const role of ['admin','mess','supplier']){
    const roleIds=roles.filter(row=>normalizeRole(row.roleName)===role).map(row=>row.roleId);
    const users=await User.findAll({where:{roleId:roleIds,status:true},attributes:['userId','hostel_id'],raw:true});
    const eligible=[];
    for(const user of users){const inventory=await procurementInventories({...user,role});if(inventory.length)eligible.push({user,inventory});}
    result[role]={active_accounts:users.length,pilot_eligible:eligible.length};
    if(!eligible.length)continue;
    const {user,inventory}=eligible[0];
    const req={user:{...user,role},get:()=>undefined,query:{inventory_id:inventory[0].id},screenPermissions:policy};
    const overview=await procurementOverview(req,inventory[0]);
    result[role].queues=overview.queues.map(row=>({key:row.key,count:row.count,matching:row.count===row.rows.length}));
    if(role==='admin'){
      result.reports={};
      for(const kind of reportKinds){
        const report=await procurementReport(req,kind);
        result.reports[kind]={total:report.total,summary:report.summary};
      }
    }
  }
  console.log(JSON.stringify(result,null,2));
}finally{await sequelize.close();}
