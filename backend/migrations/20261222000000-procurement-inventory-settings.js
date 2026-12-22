import { ProcurementInventorySetting } from '../models/procurement.js';
export async function up() { await ProcurementInventorySetting.sync(); }
