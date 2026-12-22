import { Op, QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { Role, User } from '../models/index.js';
import { Inventory } from '../models/inventory.js';
import { ProcurementInventorySetting, ProcurementPeriod } from '../models/procurement.js';
import { can, normalizePermissionRole } from '../../shared/permissions.js';
import { readPermissionPolicy } from './permissions.js';
import { enabledInventoryIds } from './procurementAccess.js';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const select = (sql, id) => sequelize.query(sql, { replacements: { id }, type: QueryTypes.SELECT });

async function findInventory(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) fail(400, 'Choose a valid inventory.');
  if (!await Inventory.findByPk(id)) fail(404, 'Inventory not found.');
  return id;
}

async function messStaffCount(hostelIds) {
  const roles = await Role.findAll({ attributes: ['roleId', 'roleName'], raw: true });
  const roleIds = roles.filter(role => normalizePermissionRole(role.roleName) === 'mess').map(role => role.roleId);
  if (!hostelIds.length || !roleIds.length) return 0;
  return User.count({ where: { roleId: roleIds, hostel_id: hostelIds, status: true } });
}

// What an inventory still needs before a purchase can go from request to delivery.
export async function procurementSetup(value) {
  const id = await findInventory(value);
  const hostels = await select(`SELECT h.id FROM tbl_inventoryhostel ih
    JOIN tbl_hostel h ON h.id = ih.hostel_id AND h.is_active = 1 WHERE ih.inventory_id = :id`, id);
  const [{ count: suppliers }] = await select(`SELECT COUNT(DISTINCT s.id) AS count
    FROM tbl_procurement_supplier_inventory si
    JOIN tbl_procurement_account a ON a.supplier_id = si.supplier_id
    JOIN tbl_users u ON u.id = a.user_id AND u.is_active = 1
    JOIN tbl_procurement_seller link ON link.supplier_id = si.supplier_id
    JOIN tbl_supplier s ON s.id = si.supplier_id AND s.is_active = 1
    JOIN tbl_store seller ON seller.id = link.store_id AND seller.is_active = 1
    WHERE si.inventory_id = :id`, id);
  const { grants } = await readPermissionPolicy();
  const now = new Date();
  const periods = await ProcurementPeriod.count({
    where: { inventory_id: id, enabled: true, opens_at: { [Op.lte]: now }, closes_at: { [Op.gt]: now } },
  });
  return {
    enabled: (await enabledInventoryIds()).includes(id),
    steps: {
      hostel: hostels.length > 0,
      permissions: can(grants, 'mess', 'procurement') && can(grants, 'mess', 'procurement-requests', 'create'),
      staff: await messStaffCount(hostels.map(hostel => hostel.id)) > 0,
      supplier: Number(suppliers) > 0,
      period: periods > 0,
    },
  };
}

export async function setProcurementEnabled(value, enabled, actorId) {
  if (typeof enabled !== 'boolean') fail(400, 'Choose whether procurement is on or off.');
  const id = await findInventory(value);
  await ProcurementInventorySetting.upsert({ inventory_id: id, enabled, updated_by: actorId });
  return procurementSetup(id);
}
