import { ProcurementRound, ProcurementRoundRequest, ProcurementRoundLine, ProcurementRoundAllocation,
  ProcurementInvitation, ProcurementQuote, ProcurementQuoteLine } from '../models/procurement.js';

const models = [ProcurementRound, ProcurementRoundRequest, ProcurementRoundLine, ProcurementRoundAllocation,
  ProcurementInvitation, ProcurementQuote, ProcurementQuoteLine];

export async function up() {
  for (const model of models) await model.sync();
}
