import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

export async function up(){
  const db=sequelize.getQueryInterface();
  // Development servers may have created the original tables before these fields were introduced.
  const receipt=await db.describeTable('tbl_procurement_receipt_line');
  if(!receipt.shortage_quantity)await db.addColumn('tbl_procurement_receipt_line','shortage_quantity',{
    type:DataTypes.DECIMAL(14,2),allowNull:false,defaultValue:0});
  if(!receipt.shortage_reason)await db.addColumn('tbl_procurement_receipt_line','shortage_reason',{
    type:DataTypes.STRING(255),allowNull:true});
  const payment=await db.describeTable('tbl_procurement_payment');
  if(!payment.kind)await db.addColumn('tbl_procurement_payment','kind',{
    type:DataTypes.ENUM('payment','refund'),allowNull:false,defaultValue:'payment'});
  const invoice=await db.describeTable('tbl_procurement_invoice');
  if(!invoice.status.type.includes("'voided'"))await db.changeColumn('tbl_procurement_invoice','status',{
    type:DataTypes.ENUM('to_match','held','approved','voided'),allowNull:false,defaultValue:'to_match'});
}
