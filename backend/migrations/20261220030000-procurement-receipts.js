import { ProcurementReceipt, ProcurementReceiptLine, ProcurementReceiptAdjustment, ProcurementReceiptAttachment } from '../models/procurement.js';

export async function up() {
  await ProcurementReceipt.sync();
  await ProcurementReceiptLine.sync();
  await ProcurementReceiptAdjustment.sync();
  await ProcurementReceiptAttachment.sync();
}
