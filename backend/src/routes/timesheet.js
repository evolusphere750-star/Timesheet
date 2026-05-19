const express = require('express');
const router = express.Router();
const timesheetController = require('../controllers/timesheetController');
const exportController = require('../controllers/exportController');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

router.get('/grid/:year/:month', timesheetController.getMonthGrid);
router.get('/entries/:year/:month', timesheetController.getMonth);
router.get('/summary/:year/:month', timesheetController.getSummary);
router.post('/entry', timesheetController.upsertEntry);
router.post('/bulk', timesheetController.bulkUpsert);
router.get('/export/excel/:year/:month', exportController.exportExcel);
router.get('/export/pdf/:year/:month', exportController.exportPDF);

module.exports = router;
