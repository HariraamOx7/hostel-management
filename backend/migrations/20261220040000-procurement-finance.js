import { ProcurementInvoice, ProcurementInvoiceLine, ProcurementPayment, ProcurementPaymentAllocation,
  ProcurementFinanceCredit, ProcurementInvoiceDecision } from '../models/procurement.js';

export async function up() {
  for (const model of [ProcurementInvoice, ProcurementInvoiceLine, ProcurementPayment, ProcurementPaymentAllocation, ProcurementFinanceCredit, ProcurementInvoiceDecision])
    await model.sync();
}
