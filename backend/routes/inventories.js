import express from 'express';
import { auth, authorize } from '../middleware/auth.js';
import { requireMessWorkspaceInventory } from '../middleware/workspaceScope.js';
import { listInventories, saveInventory, deleteInventory } from '../controllers/inventoryController.js';
import { reportPolicy, inventoryReport } from '../controllers/inventoryReportController.js';
import { procurementSetup, setProcurementEnabled } from '../services/procurementSettings.js';

const router = express.Router();
router.use(auth, requireMessWorkspaceInventory);

function requireInventoryManagement(req, res, next) {
  if (req.staffWorkspace) return res.status(403).json({ message: 'Open Manage Inventories in the Admin workspace.' });
  return next();
}

const procurementSetting = work => async (req, res) => {
  try { res.json({ success: true, data: await work(req) }); }
  catch (error) {
    if (!error.status) console.error('Procurement setting failed:', error.message);
    res.status(error.status || 503).json({ success: false, message: error.status ? error.message : 'Unable to load the procurement setting. Retry shortly.' });
  }
};

router.get('/:id/procurement', authorize(['admin']), requireInventoryManagement, procurementSetting(req => procurementSetup(req.params.id)));
router.put('/:id/procurement', authorize(['admin']), requireInventoryManagement,
  procurementSetting(req => setProcurementEnabled(req.params.id, req.body?.enabled, req.user.userId)));
router.get('/', authorize(['admin', 'mess', 'warden']), listInventories);
router.get('/:id/policy', authorize(['admin', 'mess', 'warden']), reportPolicy);
router.get('/:id/reports', authorize(['admin', 'mess']), inventoryReport);
router.post('/', authorize(['admin']), requireInventoryManagement, saveInventory);
router.put('/:id', authorize(['admin']), requireInventoryManagement, saveInventory);
router.delete('/:id', authorize(['admin']), requireInventoryManagement, deleteInventory);
export default router;
