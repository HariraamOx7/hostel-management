import { QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { ProcurementInventorySetting } from '../models/procurement.js';

function environmentInventoryIds() {
  const ids = process.env.PROCUREMENT_INVENTORY_IDS?.split(',').map(value => value.trim()) || [];
  if (!ids.every(id => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)))) return [];
  return ids.map(Number);
}

// PROCUREMENT_INVENTORY_IDS is the default; a saved switch overrides it either way.
export async function enabledInventoryIds(transaction) {
  const ids = new Set(environmentInventoryIds());
  let settings = [];
  try {
    settings = await ProcurementInventorySetting.findAll({ raw: true, transaction });
  } catch (error) {
    if (error.parent?.code !== 'ER_NO_SUCH_TABLE') throw error;
  }
  for (const row of settings) {
    if (row.enabled) ids.add(row.inventory_id);
    else ids.delete(row.inventory_id);
  }
  return [...ids];
}

// The policy endpoint and each procurement request resolve assignments afresh.
// Only the API middleware can populate staffWorkspace after validating its headers.
export async function procurementInventories(user, staffWorkspace) {
  if (!['admin', 'mess', 'supplier'].includes(user.role)) return [];
  const ids = await enabledInventoryIds();
  if (!ids.length) return [];
  if (staffWorkspace && (user.role !== 'admin' || staffWorkspace.role !== 'mess' || !staffWorkspace.inventory)) return [];
  const hostel = user.role === 'mess' ? user.hostel_id : staffWorkspace?.hostel?.id;
  if (user.role === 'mess' && !hostel) return [];
  const inventory = staffWorkspace?.inventory?.id;
  const supplier = user.role === 'supplier';
  return sequelize.query(`
    SELECT DISTINCT i.id, i.name ${supplier ? ', s.id AS supplier_id, s.name AS supplier_name' : ''}
    FROM tbl_inventory i
    JOIN tbl_inventoryhostel ih ON ih.inventory_id = i.id
    JOIN tbl_hostel h ON h.id = ih.hostel_id AND h.is_active = 1
    ${supplier ? `JOIN tbl_procurement_supplier_inventory si ON si.inventory_id = i.id
      JOIN tbl_procurement_account a ON a.supplier_id = si.supplier_id AND a.user_id = :actor
      JOIN tbl_procurement_seller link ON link.supplier_id = a.supplier_id
      JOIN tbl_supplier s ON s.id = link.supplier_id AND s.is_active = 1
      JOIN tbl_store seller ON seller.id = link.store_id AND seller.is_active = 1` : ''}
    WHERE i.id IN (:ids)
      ${hostel ? 'AND h.id = :hostel' : ''}
      ${inventory ? 'AND i.id = :inventory' : ''}
    ORDER BY i.name, i.id`, {
    replacements: { actor: user.userId, ids, hostel, inventory },
    type: QueryTypes.SELECT,
  });
}

export async function requireProcurementInventory(req, res, next) {
  const requested = req.params.inventoryId;
  const workspace = req.get('X-Workspace');
  if (req.user.role === 'admin' && workspace && workspace !== 'admin' && !req.staffWorkspace) {
    return res.status(403).json({ message: 'Select a Mess inventory first.' });
  }
  try {
    if (!/^[1-9]\d*$/.test(requested) || !(await enabledInventoryIds()).includes(Number(requested))) {
      return res.status(403).json({ message: 'Procurement is unavailable for this inventory.' });
    }
    const inventories = await procurementInventories(req.user, req.staffWorkspace);
    const inventory = inventories.find(row => row.id === Number(requested));
    if (!inventory) return res.status(403).json({ message: 'This inventory is outside your assignment.' });
    req.procurement = { inventory, actorId: req.user.userId };
    return next();
  } catch (error) {
    console.error('Procurement scope lookup failed:', error.message);
    return res.status(503).json({ message: 'Unable to verify procurement access.' });
  }
}
