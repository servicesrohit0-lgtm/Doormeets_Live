const express = require('express');
const multer = require('multer');
const router = express.Router();

const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const { customerInScope } = require('../../middleware/recordScope');
const people = require('../../controllers/adminControllers/crmPeopleController');
const tags = require('../../controllers/adminControllers/crmTagController');
const imports = require('../../controllers/adminControllers/crmImportController');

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
router.post('/people/import', canZoneEdit, readSheetFile, imports.importPeople);
router.post('/people', canZoneEdit, people.createPerson);
router.put('/people/:id', customerInScope, canZoneEdit, people.updatePerson);
router.post('/people/:id/contacted', customerInScope, people.markContacted);
router.get('/people/:id/history', customerInScope, people.personHistory);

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
