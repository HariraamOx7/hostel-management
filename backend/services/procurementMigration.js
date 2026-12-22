import { createHash } from 'node:crypto';
import sequelize from '../config/database.js';
import { QueryTypes } from 'sequelize';

export const procurementMigrations=[
  '20261219000000-procurement-foundation.js',
  '20261219010000-procurement-access.js',
  '20261219020000-procurement-period-scope.js',
  '20261220000000-procurement-supplier-profile.js',
  '20261220010000-procurement-bidding.js',
  '20261220020000-procurement-orders.js',
  '20261220030000-procurement-receipts.js',
  '20261220040000-procurement-finance.js',
  '20261220050000-procurement-notifications.js',
  '20261220060000-procurement-pilot-feedback.js',
  '20261220070000-procurement-schema-compatibility.js',
  '20261222000000-procurement-inventory-settings.js',
];
const protectedTables=['tbl_itemstock','tbl_inventorybatch','tbl_inventorytransaction','tbl_dailyconsumption','tbl_messbill','tbl_messbillingsnapshot'];
const read=(sql,replacements,transaction)=>sequelize.query(sql,{replacements,transaction,type:QueryTypes.SELECT});

export async function procurementSnapshot(){
  return sequelize.transaction({isolationLevel:'REPEATABLE READ',readOnly:true},async transaction=>{
    const result={};
    for(const table of protectedTables){
      const columns=await sequelize.getQueryInterface().describeTable(table,{transaction});
      if(!columns.id)throw new Error('Missing primary key on '+table);
      const digest=createHash('sha256');
      let count=0,lastId=0;
      for(;;){
        const rows=await read('SELECT * FROM `'+table+'` WHERE id>:lastId ORDER BY id LIMIT 1000',{lastId},transaction);
        if(!rows.length)break;
        for(const row of rows)digest.update(JSON.stringify(row)+'\n');
        count+=rows.length;lastId=rows.at(-1).id;
      }
      result[table]={count,sha256:digest.digest('hex')};
    }
    return result;
  });
}
export async function inspectProcurementDatabase(){
  const [target]=await read('SELECT DATABASE() AS database_name, VERSION() AS mysql_version');
  const tables=await sequelize.getQueryInterface().showAllTables();
  return {database:target.database_name,mysql_version:target.mysql_version,
    procurement_tables:tables.filter(name=>name.startsWith('tbl_procurement_')).sort(),protected:await procurementSnapshot()};
}
export async function procurementSchemaIssues(){
  const modelSets=await Promise.all([import('../models/procurement.js'),import('../models/procurementNotifications.js')]);
  const db=sequelize.getQueryInterface(),tables=await db.showAllTables(),issues=[];
  for(const model of modelSets.flatMap(set=>Object.values(set)).filter(value=>typeof value?.getTableName==='function')){
    const table=model.getTableName();
    if(!tables.includes(table)){issues.push(table+' missing');continue;}
    const columns=await db.describeTable(table);
    for(const [key,attribute] of Object.entries(model.rawAttributes)){
      const field=attribute.field||key,column=columns[field];
      if(!column)issues.push(table+'.'+field+' missing');
      else if(attribute.type.values?.some(value=>!String(column.type).includes("'"+value+"'")))issues.push(table+'.'+field+' enum differs');
    }
  }
  return issues;
}
export async function applyProcurementMigrations(expectedDatabase){
  const [target]=await read('SELECT DATABASE() AS database_name');
  if(!expectedDatabase||target.database_name!==expectedDatabase)throw new Error('Configured database differs from the explicit migration target.');
  const before=await procurementSnapshot();
  const applied=[];
  for(const file of procurementMigrations){
    const migration=await import('../migrations/'+file);
    await migration.up();
    applied.push(file);
  }
  const issues=await procurementSchemaIssues();
  if(issues.length)throw new Error('Procurement schema differs: '+issues.join(', '));
  const after=await procurementSnapshot();
  const changes=protectedTables.filter(table=>JSON.stringify(before[table])!==JSON.stringify(after[table]));
  if(changes.length)throw new Error('Protected records changed during migration: '+changes.join(', ')+'. Reconcile before enabling procurement.');
  return {database:expectedDatabase,applied,protected:after};
}
