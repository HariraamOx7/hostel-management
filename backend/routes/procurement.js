import { recordPilotFeedback,listPilotFeedback } from '../services/procurementPilotFeedback.js';
import { procurementReport, reportDownload } from '../services/procurementReports.js';
import { procurementOverview } from '../services/procurementOverview.js';
import * as procurementNotices from '../services/procurementNotifications.js';
import multer from 'multer';
import express from 'express';
import { QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { auth } from '../middleware/auth.js';
import { enabledInventoryIds, requireProcurementInventory } from '../services/procurementAccess.js';
import { can } from '../../shared/permissions.js';
import * as requirements from '../services/procurementRequests.js';
import * as suppliers from '../services/procurementSuppliers.js';
import * as bidding from '../services/procurementBidding.js';
import * as finance from '../services/procurementFinance.js';
import * as managedOrders from '../services/procurementOrders.js';

procurementNotices.registerProcurementEvents();
const router = express.Router();
router.use(async (req, res, next) => {
  try {
    return (await enabledInventoryIds()).length ? next() : res.status(404).json({ message: 'Procurement is disabled.' });
  } catch (error) {
    console.error('Procurement setting lookup failed:', error.message);
    return res.status(503).json({ message: 'Unable to verify procurement access.' });
  }
});

const respond = work => async (req, res) => {
  try {
    res.json({ success: true, data: await work(req) });
  } catch (error) {
    if (!error.status) console.error('Supplier request failed:', error.message);
    const status = error.status || (error.name === 'SequelizeUniqueConstraintError' ? 409 : 503);
    res.status(status).json({ message: error.status ? error.message : 'Unable to complete the request. Retry shortly.',
      ...(error.errors && { errors: error.errors }), ...(error.blockers && { blockers: error.blockers }),
      ...(error.sections && { sections: error.sections }) });
  }
};

router.use(auth);

// The signed-in supplier's own profile. A pending supplier may use only these.
const own = work => respond(req => req.user.role === 'supplier' ? work(req)
  : Promise.reject(Object.assign(new Error('Only supplier accounts have a supplier profile.'), { status: 403 })));
router.get('/supplier/profile', own(req => suppliers.getOwnProfile(req.user.userId)));
router.patch('/supplier/profile', own(req => suppliers.updateOwnProfile(req.user.userId, req.body)));
router.post('/supplier/profile/submit', own(req => suppliers.submitOwnProfile(req.user.userId)));

// Admin supplier directory. Reads need no inventory.
const staff = work => respond(req => req.user.role === 'admin' ? work(req)
  : Promise.reject(Object.assign(new Error('Only administrators manage the supplier directory.'), { status: 403 })));
const supplierId = req => {
  const id = Number(req.params.supplierId);
  if (!Number.isSafeInteger(id) || id < 1) throw Object.assign(new Error('Supplier not found.'), { status: 404 });
  return id;
};
const actorId = req => req.user.userId;
router.get('/suppliers', staff(req => suppliers.listSuppliers(req.query)));
router.post('/suppliers/precheck', staff(req => suppliers.precheck(req.body)));
router.post('/suppliers/onboard', staff(req => suppliers.onboardSupplier(actorId(req), req.body)));
router.post('/suppliers', staff(req => suppliers.createSupplier(actorId(req), req.body)));
router.get('/suppliers/:supplierId', staff(req => suppliers.getSupplier(supplierId(req))));
router.patch('/suppliers/:supplierId', staff(req => suppliers.updateSupplier(supplierId(req), actorId(req), req.body)));
router.get('/suppliers/:supplierId/seller-candidates', staff(req => suppliers.sellerCandidates(supplierId(req))));
router.post('/suppliers/:supplierId/seller-link', staff(req => suppliers.linkSeller(supplierId(req), actorId(req), req.body)));
router.put('/suppliers/:supplierId/inventories', staff(req => suppliers.setInventories(supplierId(req), actorId(req), req.body)));
router.post('/suppliers/:supplierId/activate', staff(req => suppliers.activate(supplierId(req), actorId(req))));
router.post('/suppliers/:supplierId/deactivate', staff(req => suppliers.deactivate(supplierId(req), actorId(req), req.body?.reason)));
router.post('/suppliers/:supplierId/return', staff(req => suppliers.returnForChanges(supplierId(req), actorId(req), req.body?.reason)));
router.post('/suppliers/:supplierId/accounts', staff(req => suppliers.createAccount(supplierId(req), actorId(req), req.body)));
router.get('/suppliers/:supplierId/bank', staff(req => suppliers.revealBank(supplierId(req), actorId(req))));
router.delete('/suppliers/:supplierId', staff(req => suppliers.removeSupplier(supplierId(req), actorId(req))));
router.get('/rounds', staff(req => bidding.listRounds(req)));
router.get('/rounds/eligible-requests', staff(req => bidding.eligible(req)));
router.post('/rounds/supplier-candidates', staff(req => bidding.candidates(req, req.body)));
router.post('/rounds', staff(req => bidding.createRound(req)));
router.get('/rounds/:roundId', staff(req => bidding.roundDetail(req, req.params.roundId)));
router.patch('/rounds/:roundId/deadline', staff(req => bidding.changeRound(req, req.params.roundId, 'deadline')));
router.post('/rounds/:roundId/publish', staff(req => bidding.changeRound(req, req.params.roundId, 'publish')));
router.post('/rounds/:roundId/cancel', staff(req => bidding.changeRound(req, req.params.roundId, 'cancel')));
router.post('/rounds/:roundId/invitations', staff(req => bidding.changeRound(req, req.params.roundId, 'invite')));
router.get('/rounds/:roundId/quotes', staff(req => bidding.roundDetail(req, req.params.roundId)));
router.get('/rounds/:roundId/comparison', staff(req => managedOrders.compare(req, req.params.roundId)));
router.post('/rounds/:roundId/comparison/preview', staff(req => managedOrders.preview(req, req.params.roundId)));
router.post('/rounds/:roundId/award', staff(req => managedOrders.award(req, req.params.roundId)));
router.get('/rounds/:roundId/awards', staff(async req => {
  await bidding.loadRound(req, req.params.roundId);
  const [rows] = await sequelize.query('SELECT * FROM tbl_procurement_award WHERE round_id=:id', { replacements: { id:req.params.roundId } });
  return rows;
}));
router.post('/quotes/:quoteId/reject', staff(req => managedOrders.rejectQuote(req, req.params.quoteId)));
router.get('/orders', staff(req => managedOrders.orders(req)));
router.get('/supplier/orders', own(req => managedOrders.orders(req)));
router.get('/invoices',respond(req=>finance.financeList(req,req.query.order_id)));
router.get('/payments',respond(req=>finance.financeList(req,req.query.order_id)));
router.get('/orders/:orderId/invoices',respond(req=>finance.orderFinance(req,req.params.orderId)));
router.get('/orders/:orderId/invoice-match',respond(req=>finance.matchable(req,req.params.orderId)));
router.post('/orders/:orderId/invoices',respond(req=>finance.createInvoice(req,req.params.orderId)));
router.get('/invoices/:invoiceId',respond(req=>finance.getInvoice(req,req.params.invoiceId)));
router.post('/invoices/:invoiceId/approve',respond(req=>finance.decideInvoice(req,req.params.invoiceId,'approved')));
router.post('/invoices/:invoiceId/hold',respond(req=>finance.decideInvoice(req,req.params.invoiceId,'held')));
router.post('/invoices/:invoiceId/void',respond(req=>finance.decideInvoice(req,req.params.invoiceId,'voided')));
router.get('/invoices/:invoiceId/credit-options',respond(req=>finance.creditOptions(req,req.params.invoiceId)));
router.post('/invoices/:invoiceId/credits',respond(req=>finance.creditInvoice(req,req.params.invoiceId)));
router.get('/invoices/:invoiceId/pdf',async(req,res)=>{
  try{await finance.invoicePdf(req,req.params.invoiceId,res);}
  catch(error){if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Unable to generate invoice.'});else res.destroy(error);}
});
router.post('/payments',respond(finance.recordPayment));
router.get('/payments/:paymentId',respond(req=>finance.getPayment(req,req.params.paymentId)));
router.get('/payments/:paymentId/pdf',async(req,res)=>{
  try{await finance.paymentPdf(req,req.params.paymentId,res);}
  catch(error){if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Unable to generate payment record.'});else res.destroy(error);}
});

router.post('/payments/:paymentId/allocate',respond(req=>finance.allocatePayment(req,req.params.paymentId)));
router.post('/payments/:paymentId/reverse',respond(req=>finance.reversePayment(req,req.params.paymentId)));
router.get('/orders/:orderId', respond(req => managedOrders.getOrder(req, req.params.orderId)));
router.post('/orders/:orderId/receipts', respond(req => managedOrders.receiveOrder(req, req.params.orderId)));
router.get('/orders/:orderId/receipts', respond(async req => {
  if (!['admin','mess'].includes(req.user.role)) throw Object.assign(new Error('Staff access required.'), {status:403});
  return (await managedOrders.getOrder(req, req.params.orderId)).receipts;
}));
router.get('/receipts/:receiptId/pdf', async (req,res) => {
  try { await managedOrders.receiptPdf(req,req.params.receiptId,res); }
  catch(error) { if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Unable to generate receipt.'});else res.destroy(error); }
});
router.get('/receipts/:receiptId', respond(req => managedOrders.receiptDetail(req, req.params.receiptId)));
const receiptUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:0}}).single('attachment');
router.get('/receipts/:receiptId/attachments', respond(req => managedOrders.receiptAttachments(req, req.params.receiptId)));
router.post('/receipts/:receiptId/attachments', (req,res,next) => receiptUpload(req,res,error => error
  ? res.status(400).json({message:'Upload one file, up to 5 MB.'}) : next()),
  respond(req => managedOrders.addReceiptAttachment(req, req.params.receiptId)));
router.get('/receipts/:receiptId/attachments/:fileId', async (req,res) => {
  try { await managedOrders.downloadReceiptAttachment(req,req.params.receiptId,req.params.fileId,res); }
  catch(error) { if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Unable to download attachment.'}); }
});
router.post('/receipts/:receiptId/returns', staff(req => managedOrders.adjustReceipt(req, req.params.receiptId, 'return')));
router.post('/receipts/:receiptId/corrections', staff(req => managedOrders.adjustReceipt(req, req.params.receiptId, 'correction')));

router.post('/orders/:orderId/dispatch', own(req => managedOrders.dispatch(req, req.params.orderId)));
router.post('/orders/:orderId/cancel', staff(req => managedOrders.cancelOrder(req, req.params.orderId)));
router.get('/orders/:orderId/pdf', async (req,res) => {
  try { await managedOrders.orderPdf(req, req.params.orderId, res); }
  catch (error) { if (!res.headersSent) res.status(error.status || 503).json({ message:error.status ? error.message : 'Unable to generate order document.' }); else res.destroy(error); }
});
router.get('/supplier/opportunities', own(req => bidding.listRounds(req, true)));
router.get('/supplier/opportunities/:roundId', own(req => bidding.roundDetail(req, req.params.roundId, true)));
router.put('/supplier/opportunities/:roundId/draft', own(req => bidding.saveQuote(req, req.params.roundId, false)));
router.post('/rounds/:roundId/quotes', own(req => bidding.saveQuote(req, req.params.roundId, true)));
router.get('/supplier/quotes', own(req => bidding.listRounds(req, true)));
router.post('/pilot-feedback',respond(recordPilotFeedback));
router.get('/pilot-feedback',staff(listPilotFeedback));
router.get('/reports/:kind',respond(req=>procurementReport(req,req.params.kind)));
router.get('/reports/:kind/download',async(req,res)=>{
  try{await reportDownload(req,req.params.kind,res);}
  catch(error){if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Unable to export report.'});}
});
router.get('/settings/notifications',respond(procurementNotices.preferences));
router.put('/settings/notifications',respond(procurementNotices.savePreferences));
router.get('/notifications/:notificationId/link',respond(req=>procurementNotices.notificationDestination(req,req.params.notificationId)));
router.get('/settings/reminders',staff(procurementNotices.reminderSettings));
router.put('/settings/reminders',staff(procurementNotices.saveReminderSettings));
router.post('/reminders/trigger',staff(async()=>{await procurementNotices.runProcurementReminders();return {queued:true};}));
router.post('/reminders/test',staff(procurementNotices.testReminder));
router.get('/delivery-logs',staff(procurementNotices.deliveryLogs));
router.post('/delivery-logs/:deliveryId/retry',staff(req=>procurementNotices.retryDelivery(req,req.params.deliveryId)));

router.use('/inventories/:inventoryId', requireProcurementInventory);

router.get('/inventories/:inventoryId/overview',respond(req=>procurementOverview(req,req.procurement.inventory)));

const base = '/inventories/:inventoryId';
const action = (handler, adminOnly = false) => async (req, res) => {
  if (req.user.role === 'supplier' || (adminOnly && req.user.role !== 'admin')) {
    return res.status(403).json({ message: 'This action requires authorised procurement staff.' });
  }
  try {
    const data = await handler(req, req.procurement.inventory.id, req.procurement.actorId);
    res.json({ success: true, data });
  } catch (error) {
    if (!error.status) console.error('Procurement request failed:', error.message);
    res.status(error.status || (error.name === 'SequelizeUniqueConstraintError' ? 409 : 503))
      .json({ message: error.status ? error.message : 'Unable to complete the request. Refresh and retry.' });
  }
};
router.get(base + '/periods', action((req, id) => requirements.periods(id, req.user.role === 'admin')));
router.get(base + '/orders', action((req, id) => managedOrders.orders(req, id)));
router.post(base + '/periods', action((req, id, actor) => requirements.savePeriod(id, actor, req.body), true));
router.put(base + '/periods/:periodId', action((req, id, actor) => requirements.savePeriod(id, actor, req.body, req.params.periodId), true));
router.get(base + '/requests', action((req, id) => requirements.requests(id)));
router.post(base + '/requests', action((req, id, actor) => requirements.submit(id, actor, req.body)));
router.post(base + '/requests/:requestId/revise', action((req, id, actor) => requirements.submit(id, actor, req.body, Number(req.params.requestId))));
router.post(base + '/requests/:requestId/decision', action((req, id, actor) => {
  if (!['approved', 'returned', 'rejected'].includes(req.body.decision)) throw Object.assign(new Error('Invalid decision.'), { status: 400 });
  return requirements.transition(id, actor, req.params.requestId, req.body.decision, req.body.remarks);
}, true));
router.post(base + '/requests/:requestId/withdraw', action((req, id, actor) => requirements.transition(id, actor, req.params.requestId, 'withdrawn', null)));

export default router;
