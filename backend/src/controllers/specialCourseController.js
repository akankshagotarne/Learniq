const svc = require('../services/specialCourseService');

/** The student is ALWAYS req.user (never read from the URL, query or body). Errors never echo a WhatsApp link or a secret. */
const fail = (res, err, what) => {
  if (err instanceof svc.SpecialCourseError) return res.status(err.status).json({ success: false, code: err.code, message: err.message });
  console.error(`[special-courses] ${what}:`, err && err.message);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};
const noStore = (res) => res.set('Cache-Control', 'no-store');
const send = (what, fn) => async (req, res) => { try { noStore(res); res.json({ success: true, ...(await fn(req)) }); } catch (e) { fail(res, e, what); } };

module.exports = {
  // public listing: no invitation link is ever part of it (optionalAuth adds the student's own eligibility / enrolment)
  list: send('list', (req) => svc.listCourses(req.user || null)),
  detail: send('detail', (req) => svc.getCourse(req.user || null, req.params.courseId)),
  // student
  order: send('order', (req) => svc.createOrder(req.user, req.body)),
  verify: send('verify', (req) => svc.verify(req.user, req.body)),
  orderStatus: send('order status', (req) => svc.orderStatus(req.user, req.params.orderId)),
  myEnrollments: send('my enrollments', (req) => svc.myEnrollments(req.user)),
  enrollment: send('enrollment', (req) => svc.enrollmentDetail(req.user, req.params.id)),
  groupLink: async (req, res) => {
    try {
      const out = await svc.groupLink(req.user, req.params.id);
      res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
      res.json({ success: true, ...out });
    } catch (e) { fail(res, e, 'group link'); }
  },
  // admin
  adminSummary: send('admin summary', () => svc.adminSummary()),
  adminUpdate: send('admin update', (req) => svc.adminUpdateCourse(req.user, req.params.courseId, req.body || {})),
  adminReport: send('admin report', (req) => svc.adminReport(req.query || {})),
  adminCorrectStandard: send('admin standard', (req) => svc.adminCorrectStandard(req.user, req.params.id, req.body || {})),
  adminMarkRefunded: send('admin refunded', (req) => svc.adminMarkRefunded(req.user, req.params.id)),
};
