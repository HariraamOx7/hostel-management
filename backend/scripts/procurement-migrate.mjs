import sequelize from '../config/database.js';
import { applyProcurementMigrations,inspectProcurementDatabase } from '../services/procurementMigration.js';

try{
  const args=process.argv.slice(2);
  const apply=args[0]==='--apply';
  if(args.length&&(args.length!==2||!apply))throw new Error('Usage: node scripts/procurement-migrate.mjs [--apply DATABASE]');
  const result=apply?await applyProcurementMigrations(args[1]):await inspectProcurementDatabase();
  console.log(JSON.stringify(result,null,2));
}finally{await sequelize.close();}
