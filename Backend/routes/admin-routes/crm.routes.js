const express = require('express');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const router = express.Router();

const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const { customerInScope, vendorInScope } = require('../../middleware/recordScope');
const people = require('../../controllers/adminControllers/crmPeopleController');
const tags = require('../../controllers/adminControllers/crmTagController');
const imports = require('../../controllers/adminControllers/crmImportController');
const vendorsCrm = require('../../controllers/adminControllers/crmVendorController');
const ivr = require('../../controllers/adminControllers/ivrController');
const callPlan = require('../../controllers/adminControllers/callPlanController');

const callPlanCallLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many call attempts. Please wait a minute.' }
});

/**
 * Customer-support lists: Admin > User Management > All Users / All Customers.
 * The lists themselves live on /api/admin/crm; nothing here replaces the older /api/admin/users routes.
 */

// the sheet is read in memory and thrown away; nothing is stored on disk
const sheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok = /\.(xlsx|xlsm|csv)$/i.test(file.originalname || '');
    cb(ok ? null : new Error('Only .xlsx or .csv files can be uploaded.'), ok);
  }
});
const readSheetFile = (req, res, next) => sheetUpload.single('file')(req, res, (err) => {
  if (!err) return next();
  const tooBig = err.code === 'LIMIT_FILE_SIZE';
  return res.status(400).json({ success: false, message: tooBig ? 'That file is over 8 MB. Split it and upload again.' : err.message });
});

router.use(authenticate, isAdmin);

// ── the two lists ──
router.get('/people', people.listPeople);
router.get('/people/stats', people.peopleStats);
router.get('/people/template', imports.downloadTemplate);
router.get('/people/export', imports.exportPeople);
router.post('/people/mark-exported', imports.markExported);
router.get('/sheet/status', imports.sheetStatus);
router.post('/sheet/push-all', imports.sheetPushAll);
router.post('/sheet/push-all-vendors', imports.sheetPushAllVendors);
router.post('/vendors/:id/sheet-sync', vendorInScope, imports.sheetSyncVendor);
router.get('/search-details', people.searchDetails);
router.post('/people/import', canZoneEdit, readSheetFile, imports.importPeople);
router.post('/people', canZoneEdit, people.createPerson);
router.put('/people/:id', customerInScope, canZoneEdit, people.updatePerson);
router.post('/people/:id/sync', customerInScope, imports.syncPerson);
router.post('/people/:id/sheet-sync', customerInScope, imports.sheetSyncPerson);
router.post('/people/:id/contacted', customerInScope, people.markContacted);
router.get('/people/:id/history', customerInScope, people.personHistory);

// ── IVR numbers, and who is pointed at them ──
router.get('/ivr', ivr.listAgents);
router.get('/ivr/zone-admins', ivr.listZoneAdmins);
router.get('/ivr/:id/people', ivr.linePeople);
router.post('/ivr', canZoneEdit, ivr.createAgent);
router.put('/ivr/:id', canZoneEdit, ivr.updateAgent);
router.delete('/ivr/:id', canZoneDelete, ivr.deleteAgent);
router.post('/people/assign-ivr', canZoneEdit, ivr.assignPeople);
router.post('/vendors/assign-ivr', canZoneEdit, ivr.assignVendors);
// click-to-call from the lists: ring the IVR agent first, then the customer/vendor
router.post('/people/:id/call', customerInScope, callPlanCallLimiter, ivr.callPerson);
router.post('/vendors/:id/call', vendorInScope, callPlanCallLimiter, ivr.callVendor);

// ── the vendor lists: Signup Vendors / Active Vendors ──
router.get('/vendors', vendorsCrm.listVendors);
router.get('/vendors/stats', vendorsCrm.vendorStats);
router.get('/vendors/export', vendorsCrm.exportVendors);
router.put('/vendors/:id', vendorInScope, canZoneEdit, vendorsCrm.updateVendor);
router.post('/vendors/:id/contacted', vendorInScope, vendorsCrm.vendorContacted);
router.get('/vendors/:id/history', vendorInScope, vendorsCrm.vendorHistory);

// ── the calling plan ──
router.get('/call-plan', callPlan.listPlan);
router.get('/call-plan/days', callPlan.planDays);
router.get('/call-plan/summary', callPlan.planSummary);
router.get('/call-plan/template', callPlan.downloadTemplate);
router.post('/call-plan/import', canZoneEdit, readSheetFile, callPlan.importPlan);
router.post('/call-plan/assign', canZoneEdit, callPlan.assignCalls);
router.post('/call-plan/:id/call', callPlanCallLimiter, callPlan.initiatePlanCall);
router.put('/call-plan/:id', callPlan.updateEntry);

// ── the CRM Logs page ──
router.get('/logs', people.crmLogs);
router.get('/logs/admins', people.crmLogAdmins);

// ── helpers the forms need ──
router.get('/zone-services', people.zoneServices);

// ── tags and priorities ──
router.get('/tags', tags.listTags);
router.post('/tags', canZoneEdit, tags.createTag);
router.put('/tags/:id', canZoneEdit, tags.updateTag);
router.delete('/tags/:id', canZoneDelete, tags.deleteTag);

module.exports = router;
