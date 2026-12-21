import { ProcurementQuoteRejection, ProcurementAward, ProcurementAwardLine, ProcurementOrder, ProcurementOrderLine,
  ProcurementDispatch, ProcurementDispatchLine } from '../models/procurement.js';

export async function up() {
  for (const model of [ProcurementQuoteRejection, ProcurementAward, ProcurementAwardLine, ProcurementOrder,
    ProcurementOrderLine, ProcurementDispatch, ProcurementDispatchLine]) await model.sync();
}
