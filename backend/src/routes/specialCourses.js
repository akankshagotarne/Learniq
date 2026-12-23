const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize, optionalAuth } = require('../middleware/auth');
const ctrl = require('../controllers/specialCourseController');

/**
 * /api/special-courses  (January 2027 Special Courses - one-time purchases; /api/courses is the older, separate Course feature)
 * Admin endpoints are under /api/special-courses/admin and need the admin role.
 */
const router = express.Router();
const perUser = (max, windowMs = 60 * 1000) => rateLimit({
  windowMs, max, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => (req.user ? String(req.user._id) : req.ip),
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again.' },
});
const studentAuth = [protect, authorize('student')];
const adminAuth = [protect, authorize('admin')];

router.get('/admin/summary', ...adminAuth, perUser(60), ctrl.adminSummary);
router.get('/admin/report', ...adminAuth, perUser(60), ctrl.adminReport);
router.patch('/admin/courses/:courseId', ...adminAuth, perUser(20), ctrl.adminUpdate);
router.patch('/admin/enrollments/:id/standard', ...adminAuth, perUser(20), ctrl.adminCorrectStandard);
router.post('/admin/payments/:id/refunded', ...adminAuth, perUser(20), ctrl.adminMarkRefunded);

router.get('/my-enrollments', ...studentAuth, perUser(120), ctrl.myEnrollments);
router.get('/enrollments/:id', ...studentAuth, perUser(120), ctrl.enrollment);
router.get('/enrollments/:id/group-link', ...studentAuth, perUser(20), ctrl.groupLink);
router.post('/order', ...studentAuth, perUser(10), ctrl.order);
router.post('/verify', ...studentAuth, perUser(20), ctrl.verify);
router.get('/orders/:orderId/status', ...studentAuth, perUser(40), ctrl.orderStatus);

router.get('/', optionalAuth, perUser(120), ctrl.list);
router.get('/:courseId', optionalAuth, perUser(120), ctrl.detail);

module.exports = router;
