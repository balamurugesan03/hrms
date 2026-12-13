const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/exitController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect, authorize('super_admin', 'hr_manager'));
router.get('/', ctrl.getAll);
router.post('/', ctrl.create);
router.get('/:id', ctrl.getById);
router.put('/:id', ctrl.update);
router.put('/:id/exit-now', ctrl.exitNow);
router.put('/:id/assets/:assetId', ctrl.clearAsset);
router.put('/:id/settle', ctrl.settle);
router.put('/:id/cancel', ctrl.cancel);

module.exports = router;
