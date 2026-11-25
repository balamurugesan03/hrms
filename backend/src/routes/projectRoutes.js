const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/projectController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);

// Static paths first so they are not taken as a project id
router.get('/summary', ctrl.summary);
router.get('/member-options', ctrl.memberOptions);
router.get('/tasks/my', ctrl.myTasks);
router.get('/tasks/:taskId', ctrl.getTask);
router.put('/tasks/:taskId', ctrl.updateTask);
router.delete('/tasks/:taskId', ctrl.deleteTask);
router.post('/tasks/:taskId/updates', ctrl.addUpdate);
router.put('/tasks/:taskId/review', ctrl.reviewTask);

router.get('/', ctrl.getAll);
router.post('/', authorize('super_admin', 'hr_manager'), ctrl.create);
router.get('/:id', ctrl.getById);
router.put('/:id', ctrl.update); // HR or the project's manager (checked in the controller)
router.delete('/:id', authorize('super_admin', 'hr_manager'), ctrl.remove);
router.post('/:id/tasks', ctrl.createTask);

module.exports = router;
