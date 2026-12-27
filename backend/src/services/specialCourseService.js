/**
 * January 2027 Special Courses: one-time Razorpay purchases of a fixed two-week course (Orders API, no subscription, no auto-renew).
 *
 * The server alone decides:
 *   - the price (config/specialCourses.js, or an administrator's change) - the amount the browser sends is never read;
 *   - eligibility and the WhatsApp group, from the student's REGISTERED standard (User.currentStandard, Std 1-4 -> A, Std 5-9 -> B),
 *     snapshotted on the order and the enrolment;
 *   - whether registration is open (Asia/Kolkata): checked when the courses are listed, when an order is created and when a payment
 *     is verified (checkout, webhook or reconcile).
 *
 * Late-payment rule (documented in docs/SPECIAL_COURSES.md):
 *   An order can only be CREATED while registration is open. It may then be paid for ORDER_VALIDITY_MINUTES (30 min; Checkout is
 *   closed by Razorpay's own timeout at that moment). A payment is honoured when Razorpay says it was made (payment.created_at) before
 *   registration closed OR before its order expired. A payment made later never enrols: an authorised-only payment is not captured
 *   (the bank releases it) and a captured one is marked refund_due for an administrator. A delayed webhook is judged by when the
 *   payment was MADE, not when the webhook arrived.
 *
 * Idempotency (no multi-document transactions needed):
 *   - a payment is claimed by ONE atomic conditional update of its order row (created|failed -> paid);
 *   - the enrolment has a unique (student, course) index, so verify + webhook + reconcile racing each other enrol once;
 *   - every notification has a unique SpecialCourseNotice key.
 *
 * WhatsApp invitation links are only returned by groupLink() to the enrolled, paid owner of an active enrolment. They are never part
 * of a list / detail response, never logged, and never sent to the browser before payment.
 */
const crypto = require('crypto');
const cfg = require('../config/specialCourses');
const { SpecialCoursePayment, SpecialCourseEnrollment, SpecialCourseSetting, SpecialCourseNotice } = require('../models/SpecialCourse');
const { Counter } = require('../models/Certificate');
const User = require('../models/User');
const { Notification } = require('../models/index');
const razorpayClient = require('./razorpayClient');

class SpecialCourseError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; if (extra) this.extra = extra; }
}

const IST = 'Asia/Kolkata';
const DAY = 86400e3;
const isDup = (e) => e && (e.code === 11000 || e.code === 11001);
const idStr = (v) => String(v && v._id ? v._id : v);
const isOid = (v) => typeof v === 'string' && /^[0-9a-f]{24}$/i.test(v);
const rupees = (paise) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const isYmd = (v) => typeof v === 'string' && YMD_RE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const addDays = (ymd, n) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
const ymdIST = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));

/** "Mon, 4 Jan 2027" */
const dayText = (ymd) => new Intl.DateTimeFormat('en-GB', { timeZone: IST, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(cfg.istInstant(ymd, '12:00')).replace(/,(?= \d)/, ',');
/** "4 Jan 2027" */
const shortDay = (ymd) => new Intl.DateTimeFormat('en-GB', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' }).format(cfg.istInstant(ymd, '12:00'));
/** "3 Jan 2027, 11:59 PM IST" */
const stamp = (d) => `${new Intl.DateTimeFormat('en-GB', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(d)).replace(/\b(am|pm)\b/i, (m) => m.toUpperCase())} IST`;
const rangeText = (from, to) => {
  const a = cfg.istInstant(from, '12:00'); const b = cfg.istInstant(to, '12:00');
  const f = (d, o) => new Intl.DateTimeFormat('en-GB', { timeZone: IST, ...o }).format(d);
  return `${f(a, { day: 'numeric', month: 'short' })} – ${f(b, { day: 'numeric', month: 'short', year: 'numeric' })}`;
};

// ── effective course (config + administrator's changes) ─────────────────────────────────────────────────
const settingsMap = async () => new Map((await SpecialCourseSetting.find({})).map((s) => [s.course, s]));

const effective = (base, s = null) => {
  const sch = (s && s.schedule) || {};
  const list = (v, n) => (Array.isArray(v) && v.length === n && v.every(isYmd) ? [...v] : null);
  const startDate = isYmd(sch.startDate) ? sch.startDate : base.startDate;
  const endDate = isYmd(sch.endDate) ? sch.endDate : base.endDate;
  const tests = list(sch.tests, 2) || base.weeks.map((w) => w.test.date);
  const lecturesA = list(sch.lecturesA, 6) || [...base.groups.A.lectures];
  const lecturesB = list(sch.lecturesB, 6) || [...base.groups.B.lectures];
  const pricePaise = s && Number.isInteger(s.pricePaise) ? s.pricePaise : base.pricePaise;
  const mrpPaise = Math.max(pricePaise, s && Number.isInteger(s.mrpPaise) ? s.mrpPaise : base.mrpPaise);
  const offerLabel = s && typeof s.offerLabel === 'string' ? s.offerLabel : base.offerLabel;
  const urlOf = (g) => {
    const stored = s && s.groupUrls && s.groupUrls[g];
    if (cfg.isWhatsAppGroupUrl(stored)) return stored.trim();
    const env = process.env[base.groups[g].linkEnv];
    return cfg.isWhatsAppGroupUrl(env) ? env.trim() : '';
  };
  return {
    id: base.id, code: base.code, title: base.title, shortTitle: base.shortTitle,
    description: (s && s.description) || base.description,
    pricePaise, mrpPaise, offerLabel: mrpPaise > pricePaise ? offerLabel : '', currency: base.currency,
    isAvailable: !(s && s.isAvailable === false),
    opensAt: (s && s.registrationOpensAt) || cfg.at(base.registrationOpensAt),
    closesAt: (s && s.registrationClosesAt) || cfg.at(base.registrationClosesAt),
    startDate, endDate, interviewDate: isYmd(sch.interviewDate) ? sch.interviewDate : base.interviewDate,
    weeks: [
      { week: 1, lecturesFrom: startDate, lecturesTo: addDays(tests[0], -1), test: { title: 'Test 1', date: tests[0] } },
      { week: 2, lecturesFrom: addDays(tests[0], 1), lecturesTo: addDays(tests[1], -1), test: { title: 'Test 2', date: tests[1] } },
    ],
    groups: {
      A: { key: 'A', name: base.groups.A.name, days: base.groups.A.days, standards: [...cfg.GROUP_STANDARDS.A], lectures: lecturesA },
      B: { key: 'B', name: base.groups.B.name, days: base.groups.B.days, standards: [...cfg.GROUP_STANDARDS.B], lectures: lecturesB },
    },
    groupUrls: { A: urlOf('A'), B: urlOf('B') },
    groupUrlSource: { A: s && cfg.isWhatsAppGroupUrl(s.groupUrls && s.groupUrls.A) ? 'admin' : (urlOf('A') ? 'env' : 'missing'), B: s && cfg.isWhatsAppGroupUrl(s.groupUrls && s.groupUrls.B) ? 'admin' : (urlOf('B') ? 'env' : 'missing') },
  };
};
const effectiveCourse = async (courseId) => {
  const base = cfg.courseById(courseId);
  if (!base) return null;
  return effective(base, await SpecialCourseSetting.findOne({ course: courseId }));
};
const allCourses = async () => { const m = await settingsMap(); return cfg.COURSES.map((b) => effective(b, m.get(b.id))); };

const registrationState = (c, now = new Date()) => {
  if (!c.isAvailable) return 'unavailable';
  if (now < c.opensAt) return 'not_open';
  if (now > c.closesAt) return 'closed';
  return 'open';
};
const coursePhase = (c, now = new Date()) => {
  if (now < cfg.istInstant(c.startDate)) return 'upcoming';
  if (now < cfg.istInstant(addDays(c.endDate, 1))) return 'ongoing';
  return 'completed';
};

/** Why a standard can or cannot enrol (the registered standard, never one sent by the browser). */
const eligibilityOf = (standard) => {
  const group = cfg.groupForStandard(standard);
  if (group) return { eligible: true, group, standard, groupLabel: cfg.groupLabel(group) };
  if (standard === null || standard === undefined || standard === '') return { eligible: false, standard: null, code: 'STANDARD_REQUIRED', reason: 'Please choose your standard in your profile before enrolling. These courses are for Std 1 to 9.' };
  const label = standard === 99 ? 'Others' : `Std ${standard}`;
  return { eligible: false, standard, code: 'STANDARD_NOT_ELIGIBLE', reason: `These courses are for students of Std 1 to 9. Your registered standard is ${label}.` };
};

// ── public views (no WhatsApp links, no secrets) ─────────────────────────────────────────────────────────
const lectureSlots = (c, g) => c.groups[g].lectures.map((d, i) => ({ number: i + 1, date: d, dateText: dayText(d), time: '7:30 PM IST', startsAt: cfg.istInstant(d, cfg.CLASS_TIME) }));
const scheduleView = (c) => ({
  classTime: '7:30 PM IST',
  meetLinkTime: '7:00 PM IST',
  weeks: c.weeks.map((w) => ({ ...w, lecturesText: rangeText(w.lecturesFrom, w.lecturesTo), test: { ...w.test, dateText: dayText(w.test.date) } })),
  interviewDate: c.interviewDate, interviewText: dayText(c.interviewDate),
  groups: ['A', 'B'].map((g) => ({ key: g, label: `Group ${g}`, standardsText: g === 'A' ? 'Std 1st to 4th' : 'Std 5th to 9th', standards: c.groups[g].standards, days: c.groups[g].days, lectures: lectureSlots(c, g) })),
});

const publicCourse = (c, now = new Date(), { eligibility = null, enrollment = null } = {}) => {
  const state = registrationState(c, now);
  return {
    id: c.id, code: c.code, title: c.title, shortTitle: c.shortTitle, description: c.description, highlights: [...cfg.HIGHLIGHTS],
    price: c.pricePaise / 100, mrp: c.mrpPaise / 100, discount: (c.mrpPaise - c.pricePaise) / 100, offerLabel: c.offerLabel, currency: c.currency,
    oneTime: true,
    registration: { state, open: state === 'open', opensAt: c.opensAt, closesAt: c.closesAt, closesText: stamp(c.closesAt), opensText: stamp(c.opensAt) },
    startDate: c.startDate, endDate: c.endDate, datesText: rangeText(c.startDate, c.endDate), phase: coursePhase(c, now),
    schedule: scheduleView(c),
    eligibility,
    enrollment: enrollment ? { id: idStr(enrollment), group: enrollment.group, status: enrollment.status } : null,
  };
};

const listCourses = async (user = null, now = new Date()) => {
  const courses = await allCourses();
  const student = user && user.role === 'student' ? user : null;
  const elig = student ? eligibilityOf(student.currentStandard == null ? null : student.currentStandard) : null;
  const mine = student ? await SpecialCourseEnrollment.find({ student: student._id }) : [];
  return {
    courses: courses.map((c) => publicCourse(c, now, { eligibility: elig, enrollment: mine.find((e) => e.course === c.id) || null })),
    timezone: IST, serverTime: now,
  };
};
const getCourse = async (user, courseId, now = new Date()) => {
  const c = await effectiveCourse(courseId);
  if (!c) throw new SpecialCourseError(404, 'COURSE_NOT_FOUND', 'Course not found.');
  const student = user && user.role === 'student' ? user : null;
  const enr = student ? await SpecialCourseEnrollment.findOne({ student: student._id, course: c.id }) : null;
  return { course: publicCourse(c, now, { eligibility: student ? eligibilityOf(student.currentStandard == null ? null : student.currentStandard) : null, enrollment: enr }), serverTime: now, timezone: IST };
};

// ── notifications (each one at most once) ────────────────────────────────────────────────────────────────
const notifyOnce = async (key, studentId, course, kind, { title, message, type = 'info', link }) => {
  try { await SpecialCourseNotice.create({ key, student: studentId, course, kind }); } catch (e) { if (isDup(e)) return false; throw e; }
  try { await Notification.create({ recipient: studentId, title, message, type, link }); } catch (e) { console.error('[special-courses] notification failed:', e.message); }
  return true;
};
const enrollmentLink = (enr) => `/student/special-courses/enrollments/${idStr(enr)}`;

const sendEnrolmentNotices = async (enr, row, c) => {
  const g = c.groups[enr.group];
  await notifyOnce(`enr:${idStr(enr)}:paid`, enr.student, enr.course, 'payment_success', {
    title: 'Payment successful', type: 'payment', link: '/student/payments',
    message: `${rupees(row.amountPaise)} received for ${c.title}.${row.receiptNumber ? ` Receipt ${row.receiptNumber}.` : ''}`,
  });
  await notifyOnce(`enr:${idStr(enr)}:enrolled`, enr.student, enr.course, 'enrolled', {
    title: `🎉 You're enrolled: ${c.shortTitle}`, type: 'success', link: enrollmentLink(enr),
    message: `${c.title} runs ${rangeText(c.startDate, c.endDate)}. You are in ${cfg.groupLabel(enr.group)}: live classes ${g.days} at 7:30 PM IST.`,
  });
  await notifyOnce(`enr:${idStr(enr)}:whatsapp`, enr.student, enr.course, 'whatsapp', {
    title: 'Join your WhatsApp group now (mandatory)', type: 'warning', link: enrollmentLink(enr),
    message: 'The Google Meet link for each live class is shared in your assigned WhatsApp group 30 minutes before the class (around 7:00 PM IST). Open the course and tap Join WhatsApp Group.',
  });
};

// ── Razorpay ───────────────────────────────────────────────────────────────────────────────────────────
const gateway = () => {
  const rzp = razorpayClient.getRazorpayInstance();
  if (!rzp) throw new SpecialCourseError(503, 'PAYMENT_UNAVAILABLE', 'Online payments are temporarily unavailable. Please try again later.');
  return rzp;
};
const gatewayFail = (what, err) => {
  console.error(`[special-courses] Razorpay ${what} failed:`, err && ((err.error && err.error.description) || err.message || err));
  return new SpecialCourseError(502, 'PAYMENT_GATEWAY_ERROR', 'We could not reach the payment gateway. Please try again.');
};
const sigOk = (secret, payload, given) => {
  if (!secret || typeof given !== 'string') return false;
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(payload).digest('hex'));
  const got = Buffer.from(given);
  return expected.length === got.length && crypto.timingSafeEqual(expected, got);
};
const isValidSignature = (orderId, paymentId, signature) => typeof orderId === 'string' && !!orderId && typeof paymentId === 'string' && !!paymentId && sigOk(process.env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`, signature);
const methodOf = (p) => (p && typeof p.method === 'string' ? p.method.toLowerCase().slice(0, 20) : null);
const madeAt = (p) => (p && Number.isFinite(Number(p.created_at)) && Number(p.created_at) > 0 ? new Date(Number(p.created_at) * 1000) : null);

/** The late-payment rule: honoured when made before registration closed, or before the order expired. */
const isLate = (row, c, paymentMadeAt, now = new Date()) => {
  const t = paymentMadeAt instanceof Date && !Number.isNaN(paymentMadeAt.getTime()) ? paymentMadeAt : now;
  return t > c.closesAt && t > new Date(row.orderExpiresAt);
};

const nextReceiptNumber = async (at) => {
  const year = ymdIST(at || new Date()).slice(0, 4);
  const c = await Counter.findOneAndUpdate({ _id: `spcreceipt:${year}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return `LIQ-SC-${year}-${String(c.seq).padStart(6, '0')}`;
};

const prefillOf = (user) => ({ name: user.name || '', contact: user.phone || '', email: user.email || '' });
const checkoutOf = (row, c, user, now = new Date()) => ({
  mode: 'order', orderId: row.razorpayOrderId, amount: row.amountPaise, currency: row.currency || 'INR', keyId: razorpayClient.getRazorpayKeyId(),
  expiresAt: row.orderExpiresAt, timeoutSeconds: Math.max(60, Math.floor((new Date(row.orderExpiresAt).getTime() - now.getTime()) / 1000)),
  course: { id: c.id, title: c.title, shortTitle: c.shortTitle }, standard: row.standard, group: row.group, prefill: prefillOf(user),
});

/** POST /order { courseId } - the ONLY input is which course. */
const createOrder = async (user, body = {}, now = new Date()) => {
  const courseId = body && body.courseId;
  const c = typeof courseId === 'string' ? await effectiveCourse(courseId) : null;
  if (!c) throw new SpecialCourseError(404, 'COURSE_NOT_FOUND', 'Course not found.');
  const fresh = (await User.findById(user._id)) || user;   // the registered standard, read from the database
  const elig = eligibilityOf(fresh.currentStandard == null ? null : fresh.currentStandard);
  if (!elig.eligible) throw new SpecialCourseError(elig.code === 'STANDARD_REQUIRED' ? 400 : 403, elig.code, elig.reason);
  const state = registrationState(c, now);
  if (state === 'unavailable') throw new SpecialCourseError(403, 'COURSE_UNAVAILABLE', 'This course is not available for registration right now.');
  if (state === 'not_open') throw new SpecialCourseError(403, 'REGISTRATION_NOT_OPEN', `Registration opens on ${stamp(c.opensAt)}.`);
  if (state === 'closed') throw new SpecialCourseError(403, 'REGISTRATION_CLOSED', `Registration for ${c.title} closed on ${stamp(c.closesAt)}.`);
  if (await SpecialCourseEnrollment.findOne({ student: user._id, course: c.id })) throw new SpecialCourseError(409, 'ALREADY_ENROLLED', 'You are already enrolled in this course.');
  const rzp = gateway();

  // a second click / tab re-uses the order that is still open (Razorpay refuses a second payment on a paid order)
  const open = (await SpecialCoursePayment.find({ student: user._id, course: c.id, status: 'created' }).sort({ createdAt: -1 }).limit(5))
    .find((r) => r.razorpayOrderId && r.amountPaise === c.pricePaise && r.group === elig.group && new Date(r.orderExpiresAt).getTime() > now.getTime() + 3 * 60e3);
  if (open) return checkoutOf(open, c, fresh, now);

  const row = await SpecialCoursePayment.create({
    student: user._id, course: c.id, standard: elig.standard, group: elig.group, mrpPaise: c.mrpPaise, amountPaise: c.pricePaise, currency: c.currency,
    status: 'created', orderExpiresAt: new Date(now.getTime() + cfg.ORDER_VALIDITY_MINUTES * 60e3),
  });
  let order;
  try {
    order = await rzp.orders.create({ amount: c.pricePaise, currency: c.currency, receipt: `spc_${idStr(row)}`, notes: { purpose: 'special_course', course: c.id, studentId: idStr(user._id), standard: String(elig.standard) } });
  } catch (err) { await SpecialCoursePayment.deleteOne({ _id: row._id }); throw gatewayFail('order create', err); }
  const saved = await SpecialCoursePayment.findOneAndUpdate({ _id: row._id }, { $set: { razorpayOrderId: order.id } }, { returnDocument: 'after' });
  return checkoutOf(saved, c, fresh, now);
};

/**
 * Records a payment Razorpay confirmed (checkout verify, webhook or reconcile) and enrols the student. Idempotent.
 * @returns {{ outcome: 'enrolled'|'late'|'already_enrolled'|'refund_due', row, enrollment? , duplicate? }}
 */
const recordPayment = async (rowIn, o, now = new Date()) => {
  const c = await effectiveCourse(rowIn.course);
  const set = { razorpayPaymentId: o.paymentId, ...(o.signature ? { razorpaySignature: o.signature } : {}), ...(o.method ? { method: o.method } : {}), ...(o.paymentMadeAt ? { paymentMadeAt: o.paymentMadeAt } : {}), paidAt: now, verifiedVia: o.via };

  if (isLate(rowIn, c, o.paymentMadeAt, now)) {
    const won = await SpecialCoursePayment.findOneAndUpdate({ _id: rowIn._id, status: { $in: ['created', 'failed'] } }, { $set: { ...set, status: 'refund_due', refundReason: 'LATE_PAYMENT' } }, { returnDocument: 'after' });
    const row = won || (await SpecialCoursePayment.findById(rowIn._id));
    if (won) {
      await notifyOnce(`pay:${idStr(row)}:late`, row.student, row.course, 'late_payment', {
        title: 'Registration had closed', type: 'warning', link: '/student/payments',
        message: `Your payment of ${rupees(row.amountPaise)} for ${c.title} was made after registration closed, so no enrolment was created. LearnIQ will refund it.`,
      });
    }
    if (row.status === 'paid') { // another path (an earlier, timely confirmation of this order) had already enrolled it
      const enrolled = row.enrollment ? await SpecialCourseEnrollment.findById(row.enrollment) : null;
      if (enrolled) return { outcome: 'enrolled', row, enrollment: enrolled, duplicate: true };
    }
    return { outcome: row.refundReason === 'ALREADY_ENROLLED' ? 'refund_due' : 'late', row };
  }

  const claimed = await SpecialCoursePayment.findOneAndUpdate({ _id: rowIn._id, status: { $in: ['created', 'failed'] } }, { $set: { ...set, status: 'paid' }, $unset: { failureReason: 1 } }, { returnDocument: 'after' });
  let row = claimed || (await SpecialCoursePayment.findById(rowIn._id));
  if (!row) throw new SpecialCourseError(404, 'PAYMENT_NOT_FOUND', 'Payment record not found.');
  if (row.status === 'refund_due' || row.status === 'refunded') return { outcome: row.refundReason === 'LATE_PAYMENT' ? 'late' : 'refund_due', row };
  if (row.status !== 'paid') throw new SpecialCourseError(409, 'PAYMENT_NOT_COMPLETED', 'The payment has not been completed.');

  let enr = row.enrollment ? await SpecialCourseEnrollment.findById(row.enrollment) : null;
  let created = false;
  if (!enr) {
    try {
      enr = await SpecialCourseEnrollment.create({ student: row.student, course: row.course, standard: row.standard, group: row.group, status: 'active', payment: row._id, amountPaise: row.amountPaise, enrolledAt: now });
      created = true;
    } catch (e) {
      if (!isDup(e)) throw e;
      enr = await SpecialCourseEnrollment.findOne({ student: row.student, course: row.course });
    }
  }
  if (!enr) throw new SpecialCourseError(409, 'ENROLMENT_CONFLICT', 'Your enrolment is being updated. Please refresh in a moment.');
  if (idStr(enr.payment) !== idStr(row)) {
    // a second, separate payment for a course the student already has: never a second enrolment - flagged for a refund
    const flagged = await SpecialCoursePayment.findOneAndUpdate({ _id: row._id, status: 'paid', enrollment: null }, { $set: { status: 'refund_due', refundReason: 'ALREADY_ENROLLED' } }, { returnDocument: 'after' });
    row = flagged || (await SpecialCoursePayment.findById(row._id));
    if (flagged) {
      await notifyOnce(`pay:${idStr(row)}:dup`, row.student, row.course, 'duplicate_payment', {
        title: 'You were already enrolled', type: 'warning', link: '/student/payments',
        message: `You are already enrolled in ${c.title}, so this extra payment of ${rupees(row.amountPaise)} will be refunded.`,
      });
    }
    return { outcome: 'already_enrolled', row, enrollment: enr };
  }
  if (!row.enrollment) row = (await SpecialCoursePayment.findOneAndUpdate({ _id: row._id, enrollment: null }, { $set: { enrollment: enr._id } }, { returnDocument: 'after' })) || (await SpecialCoursePayment.findById(row._id));
  if (!row.receiptNumber) {
    const n = await nextReceiptNumber(row.paidAt || now);
    row = (await SpecialCoursePayment.findOneAndUpdate({ _id: row._id, receiptNumber: null }, { $set: { receiptNumber: n } }, { returnDocument: 'after' })) || (await SpecialCoursePayment.findById(row._id));
  }
  await sendEnrolmentNotices(enr, row, c);
  return { outcome: 'enrolled', row, enrollment: enr, duplicate: !claimed && !created };
};

/** Fetches the payment from Razorpay: it must belong to this order, be for the stored amount and be captured (authorised -> captured). */
const confirmWithGateway = async (rzp, paymentId, row, c, now = new Date()) => {
  let p;
  try { p = await rzp.payments.fetch(paymentId); } catch (err) { throw gatewayFail('payment fetch', err); }
  if (!p || p.id !== paymentId || p.order_id !== row.razorpayOrderId) throw new SpecialCourseError(400, 'VERIFICATION_FAILED', 'Payment verification failed.');
  if (p.amount !== row.amountPaise || (p.currency || 'INR') !== (row.currency || 'INR')) throw new SpecialCourseError(400, 'AMOUNT_MISMATCH', 'Payment verification failed.');
  const when = madeAt(p);
  if (p.status === 'authorized') {
    if (isLate(row, c, when, now)) {
      await SpecialCoursePayment.updateOne({ _id: row._id, status: { $in: ['created', 'failed'] } }, { $set: { status: 'failed', failureReason: 'LATE_PAYMENT_NOT_CAPTURED' } });
      throw new SpecialCourseError(409, 'REGISTRATION_CLOSED', `Registration for ${c.title} closed before this payment was made. The amount was not collected; your bank will release it.`);
    }
    try { p = await rzp.payments.capture(paymentId, row.amountPaise, row.currency || 'INR'); } catch (err) { throw gatewayFail('payment capture', err); }
  }
  if (p.status !== 'captured') throw new SpecialCourseError(402, 'PAYMENT_NOT_CAPTURED', 'The payment has not been completed.');
  return { method: methodOf(p), paymentMadeAt: when };
};

const resultOf = async (r, c) => {
  const base = { status: r.row.status, orderId: r.row.razorpayOrderId, course: { id: c.id, title: c.title, shortTitle: c.shortTitle } };
  if (r.outcome === 'enrolled') return { ...base, outcome: 'enrolled', duplicate: !!r.duplicate, enrollment: await enrollmentView(r.enrollment, c) };
  if (r.outcome === 'already_enrolled') return { ...base, outcome: 'already_enrolled', message: 'You are already enrolled in this course. This extra payment will be refunded.', enrollment: await enrollmentView(r.enrollment, c) };
  if (r.row.refundReason === 'ALREADY_ENROLLED') return { ...base, outcome: 'already_enrolled', message: 'You are already enrolled in this course. This extra payment will be refunded.', enrollment: await enrollmentView(await SpecialCourseEnrollment.findOne({ student: r.row.student, course: r.row.course }), c) };
  return { ...base, outcome: 'refund_due', message: 'Registration had closed when this payment was made, so no enrolment was created. LearnIQ will refund it.' };
};

/** POST /verify { razorpay_order_id, razorpay_payment_id, razorpay_signature } (Checkout handler) */
const verify = async (user, body = {}, now = new Date()) => {
  const orderId = body.razorpay_order_id; const paymentId = body.razorpay_payment_id; const signature = body.razorpay_signature;
  if ([orderId, paymentId, signature].some((v) => typeof v !== 'string' || !v || v.length > 200)) throw new SpecialCourseError(400, 'INVALID_REQUEST', 'Missing payment verification details.');
  const row = await SpecialCoursePayment.findOne({ razorpayOrderId: orderId, student: user._id });
  if (!row) throw new SpecialCourseError(404, 'PAYMENT_NOT_FOUND', 'Payment record not found.');
  const c = await effectiveCourse(row.course);
  if (row.status === 'paid' && row.enrollment && row.razorpayPaymentId === paymentId) {
    return resultOf({ outcome: 'enrolled', row, enrollment: await SpecialCourseEnrollment.findById(row.enrollment), duplicate: true }, c);
  }
  if (!isValidSignature(orderId, paymentId, signature)) {
    await SpecialCoursePayment.updateOne({ _id: row._id, status: 'created' }, { $set: { failureReason: 'INVALID_SIGNATURE' } });
    throw new SpecialCourseError(400, 'VERIFICATION_FAILED', 'Payment verification failed. If money was deducted, it will be reconciled automatically or contact support.');
  }
  const rzp = gateway();
  const g = await confirmWithGateway(rzp, paymentId, row, c, now);
  const r = await recordPayment(row, { paymentId, signature, method: g.method, paymentMadeAt: g.paymentMadeAt, via: 'checkout' }, now);
  return resultOf(r, c);
};

/** Asks Razorpay whether an unconfirmed order was paid (the student's success screen polls; a webhook may be late or lost). */
const reconcile = async (row, now = new Date()) => {
  if (!['created', 'failed'].includes(row.status) || !row.razorpayOrderId) return row;
  const rzp = razorpayClient.getRazorpayInstance();
  if (!rzp || !rzp.orders || typeof rzp.orders.fetchPayments !== 'function') return row;
  let items = [];
  try { items = ((await rzp.orders.fetchPayments(row.razorpayOrderId)) || {}).items || []; } catch (err) { console.error('[special-courses] reconcile fetch failed:', err && (err.message || err)); return row; }
  const ok = (p) => p && p.order_id === row.razorpayOrderId && p.amount === row.amountPaise && (p.currency || 'INR') === (row.currency || 'INR');
  let p = items.find((x) => ok(x) && x.status === 'captured');
  if (!p) {
    const auth = items.find((x) => ok(x) && x.status === 'authorized');
    const c = await effectiveCourse(row.course);
    if (auth && !isLate(row, c, madeAt(auth), now)) { try { p = await rzp.payments.capture(auth.id, row.amountPaise, row.currency || 'INR'); } catch (err) { console.error('[special-courses] reconcile capture failed:', err && (err.message || err)); } }
  }
  if (p && p.status === 'captured') { await recordPayment(row, { paymentId: p.id, method: methodOf(p), paymentMadeAt: madeAt(p), via: 'reconcile' }, now); return SpecialCoursePayment.findById(row._id); }
  if (!p && items.some((x) => ok(x) && x.status === 'failed') && row.status === 'created') {
    await SpecialCoursePayment.updateOne({ _id: row._id, status: 'created' }, { $set: { status: 'failed', failureReason: 'PAYMENT_FAILED' } });
    return SpecialCoursePayment.findById(row._id);
  }
  return row;
};

/** GET /orders/:orderId/status - owner only. Pending orders older than 15 s are reconciled with Razorpay. */
const orderStatus = async (user, orderId, now = new Date()) => {
  if (typeof orderId !== 'string' || !/^order_[A-Za-z0-9]{6,40}$/.test(orderId)) throw new SpecialCourseError(400, 'INVALID_REQUEST', 'Invalid order.');
  let row = await SpecialCoursePayment.findOne({ razorpayOrderId: orderId, student: user._id });
  if (!row) throw new SpecialCourseError(404, 'PAYMENT_NOT_FOUND', 'Payment record not found.');
  if (['created', 'failed'].includes(row.status) && now.getTime() - new Date(row.createdAt).getTime() > 15e3) row = await reconcile(row, now);
  const c = await effectiveCourse(row.course);
  const enr = row.status === 'paid' && row.enrollment ? await SpecialCourseEnrollment.findById(row.enrollment) : null;
  return {
    orderId, status: row.status, course: { id: c.id, title: c.title, shortTitle: c.shortTitle },
    outcome: enr ? 'enrolled' : row.status === 'refund_due' || row.status === 'refunded' ? 'refund_due' : row.status === 'failed' ? 'failed' : 'pending',
    enrollment: enr ? await enrollmentView(enr, c) : null,
    message: row.status === 'failed' ? 'Payment unsuccessful.' : row.status === 'refund_due' ? (row.refundReason === 'ALREADY_ENROLLED' ? 'You are already enrolled in this course. This extra payment will be refunded.' : 'Registration had closed when this payment was made. LearnIQ will refund it.') : null,
  };
};

// ── webhook (shared Razorpay URL; see olympiadController.razorpayWebhook) ─────────────────────────────────────
/** Returns true when the event belongs to a special-course order. */
const handleWebhook = async (event, payload, now = new Date()) => {
  const entity = payload && payload.payment && payload.payment.entity;
  if (!entity || !entity.order_id) return false;
  const row = await SpecialCoursePayment.findOne({ razorpayOrderId: entity.order_id });
  if (!row) return false;
  if (event === 'payment.captured' || event === 'order.paid') {
    const captured = !entity.status || entity.status === 'captured';
    if (captured && entity.amount === row.amountPaise && (entity.currency || 'INR') === (row.currency || 'INR')) {
      await recordPayment(row, { paymentId: entity.id, method: methodOf(entity), paymentMadeAt: madeAt(entity), via: 'webhook' }, now);
    }
  } else if (event === 'payment.failed') {
    await SpecialCoursePayment.updateOne({ _id: row._id, status: 'created' }, { $set: { status: 'failed', failureReason: String(entity.error_description || 'PAYMENT_FAILED').slice(0, 200) } });
  }
  return true;
};

// ── the student's enrolments ──────────────────────────────────────────────────────────────────────────────
const MANDATORY_NOTICE = Object.freeze({
  title: 'Important: Joining the WhatsApp Group Is Mandatory!',
  text: "Your Google Meet link for each scheduled live class will be shared in your assigned WhatsApp group 30 minutes before the class begins. Please join the WhatsApp group immediately after purchasing the course so you don't miss any class joining links, important announcements or course updates.",
});

const enrollmentView = async (enr, cIn = null, now = new Date()) => {
  if (!enr) return null;
  const c = cIn || (await effectiveCourse(enr.course));
  const g = c.groups[enr.group];
  const pay = enr.payment ? await SpecialCoursePayment.findById(enr.payment) : null;
  const lectures = lectureSlots(c, enr.group).map((l) => ({ ...l, status: now >= new Date(l.startsAt.getTime() + 90 * 60e3) ? 'done' : now >= l.startsAt ? 'live' : 'upcoming' }));
  const next = lectures.find((l) => l.status !== 'done') || null;
  return {
    id: idStr(enr), status: enr.status, phase: coursePhase(c, now), enrolledAt: enr.enrolledAt,
    course: { id: c.id, code: c.code, title: c.title, shortTitle: c.shortTitle, description: c.description, startDate: c.startDate, endDate: c.endDate, datesText: rangeText(c.startDate, c.endDate), startText: dayText(c.startDate), endText: dayText(c.endDate) },
    standard: enr.standard, group: { key: enr.group, label: cfg.groupLabel(enr.group), name: g.name, days: g.days, standards: g.standards },
    schedule: { ...scheduleView(c), myLectures: lectures, nextLecture: next },
    whatsapp: { available: !!c.groupUrls[enr.group] && enr.status === 'active', groupName: g.name, openedAt: enr.groupLinkOpenedAt || null },
    mandatoryNotice: MANDATORY_NOTICE,
    meet: { leadMinutes: cfg.MEET_LINK_LEAD_MINUTES, expectedAt: '7:00 PM IST', classTime: '7:30 PM IST', postedBy: 'your teacher (in the WhatsApp group)' },
    payment: pay ? { transactionId: `spc_${idStr(pay)}`, amount: pay.amountPaise / 100, currency: pay.currency || 'INR', razorpayPaymentId: pay.razorpayPaymentId || null, receiptNumber: pay.receiptNumber || null, paidAt: pay.paidAt || null, status: pay.status } : null,
  };
};

const myEnrollments = async (user, now = new Date()) => {
  const rows = await SpecialCourseEnrollment.find({ student: user._id }).sort({ enrolledAt: -1 });
  const m = await settingsMap();
  const out = [];
  for (const e of rows) { const base = cfg.courseById(e.course); if (base) out.push(await enrollmentView(e, effective(base, m.get(base.id)), now)); }
  return { enrollments: out };
};
const ownEnrollment = async (user, id) => {
  if (!isOid(id)) throw new SpecialCourseError(404, 'ENROLLMENT_NOT_FOUND', 'Enrolment not found.');
  const enr = await SpecialCourseEnrollment.findOne({ _id: id, student: user._id });   // another student's id is simply "not found"
  if (!enr) throw new SpecialCourseError(404, 'ENROLLMENT_NOT_FOUND', 'Enrolment not found.');
  return enr;
};
const enrollmentDetail = async (user, id, now = new Date()) => ({ enrollment: await enrollmentView(await ownEnrollment(user, id), null, now) });

/** GET /enrollments/:id/group-link - the ONLY place an invitation link leaves the server. */
const groupLink = async (user, id, now = new Date()) => {
  const enr = await ownEnrollment(user, id);
  if (enr.status !== 'active') throw new SpecialCourseError(403, 'ENROLLMENT_INACTIVE', 'This enrolment is not active. Please contact support.');
  const paid = await SpecialCoursePayment.findOne({ _id: enr.payment, student: user._id, status: 'paid' });
  if (!paid) throw new SpecialCourseError(403, 'PAYMENT_NOT_VERIFIED', 'Your payment has not been verified yet.');
  if (cfg.groupForStandard(enr.standard) !== enr.group) throw new SpecialCourseError(409, 'GROUP_MISMATCH', 'Your group is being updated. Please contact support.');
  const c = await effectiveCourse(enr.course);
  const url = c.groupUrls[enr.group];
  if (!url) throw new SpecialCourseError(503, 'GROUP_LINK_NOT_READY', 'Your WhatsApp group link is being set up. Please check again shortly or contact support.');
  if (!enr.groupLinkOpenedAt) await SpecialCourseEnrollment.updateOne({ _id: enr._id, groupLinkOpenedAt: null }, { $set: { groupLinkOpenedAt: now } });
  return { url, groupName: c.groups[enr.group].name, group: enr.group };
};

// ── reminders (in-app notifications; the Meet link itself is posted in WhatsApp by the teacher) ───────────────
/** The reminders an enrolment should have received by `now` (each has a window: a server that slept does not send stale ones). */
const dueReminders = (c, enr, now = new Date()) => {
  const out = [];
  const add = (kind, date, from, until, title, message) => { if (now >= from && now < until) out.push({ key: `enr:${idStr(enr)}:rem:${kind}:${date}`, kind, title, message }); };
  const g = c.groups[enr.group];
  const first = g.lectures[0];
  add('course_start', c.startDate, cfg.istInstant(addDays(first, -1), '10:00'), cfg.istInstant(first, cfg.CLASS_TIME), `${c.shortTitle} starts ${first === addDays(ymdIST(now), 1) ? 'tomorrow' : 'soon'}`,
    `Your first live class is on ${dayText(first)} at 7:30 PM IST. Make sure you have joined your WhatsApp group: the Google Meet link is posted there around 7:00 PM IST.`);
  g.lectures.forEach((d, i) => add('class', d, cfg.istInstant(d, '10:00'), cfg.istInstant(d, cfg.CLASS_TIME), `Live class today at 7:30 PM IST`,
    `${c.shortTitle}: lecture ${i + 1} of 6 is today at 7:30 PM IST. The Google Meet link will be shared in your WhatsApp group around 7:00 PM IST.`));
  c.weeks.forEach((w) => {
    const final = w.test.date === c.interviewDate;
    add(final ? 'final' : 'test', w.test.date, cfg.istInstant(w.test.date, '08:00'), cfg.istInstant(addDays(w.test.date, 1)),
      final ? `Final day: ${w.test.title} and your interview` : `${w.test.title} is today`,
      final ? `${c.shortTitle}: ${w.test.title} and your one-to-one interview are today. Details will be shared in your WhatsApp group.` : `${c.shortTitle}: ${w.test.title} is today (Sunday assessment). Details will be shared in your WhatsApp group.`);
  });
  return out;
};

const sendDueReminders = async (now = new Date()) => {
  let sent = 0;
  const m = await settingsMap();
  for (const base of cfg.COURSES) {
    const c = effective(base, m.get(base.id));
    if (now > cfg.istInstant(addDays(c.endDate, 1)) || now < cfg.istInstant(addDays(c.startDate, -2))) continue;
    const list = await SpecialCourseEnrollment.find({ course: c.id, status: 'active' });
    for (const enr of list) {
      for (const r of dueReminders(c, enr, now)) {
        if (await notifyOnce(r.key, enr.student, c.id, r.kind, { title: r.title, message: r.message, type: 'live', link: enrollmentLink(enr) })) sent += 1;
      }
    }
  }
  return { sent };
};
let worker = null;
const startReminderWorker = ({ intervalMs = 5 * 60e3 } = {}) => {
  if (worker) return { started: true };
  const tick = () => sendDueReminders().catch((e) => console.error('[special-courses] reminders failed:', e.message));
  worker = setInterval(tick, intervalMs); if (worker.unref) worker.unref();
  setTimeout(tick, 30e3).unref();
  return { started: true };
};

// ── receipts (Payments & Transactions) ─────────────────────────────────────────────────────────────────────
const receiptData = async (user, paymentRowId) => {
  const row = isOid(String(paymentRowId)) ? await SpecialCoursePayment.findOne({ _id: paymentRowId, student: user._id }) : null; // owner only
  if (!row || row.status !== 'paid' || !row.receiptNumber) throw new SpecialCourseError(404, 'NOT_FOUND', 'Receipt not found.');
  const c = await effectiveCourse(row.course);
  const u = (await User.findById(user._id)) || user;
  return {
    receiptNumber: row.receiptNumber, issuedAt: row.paidAt, studentName: String(u.name || '').replace(/\s+/g, ' ').trim(), studentEmail: u.email || '',
    standard: row.standard, group: cfg.groupLabel(row.group), courseTitle: c.title, courseDates: rangeText(c.startDate, c.endDate),
    mrpPaise: row.mrpPaise, discountPaise: row.mrpPaise - row.amountPaise, amountPaise: row.amountPaise,
    paymentId: row.razorpayPaymentId || '', orderId: row.razorpayOrderId || '', method: row.method || '', paidAt: row.paidAt,
  };
};

// ── administration ─────────────────────────────────────────────────────────────────────────────────────────
const sum = (list) => list.reduce((s, p) => s + (Number(p.amountPaise) || 0), 0);
const adminCourseView = (c, now = new Date()) => ({
  ...publicCourse(c, now),
  isAvailable: c.isAvailable, pricePaise: c.pricePaise, mrpPaise: c.mrpPaise, offerLabelSetting: c.offerLabel,
  groupNames: { A: c.groups.A.name, B: c.groups.B.name },
  groupUrls: { A: c.groupUrls.A, B: c.groupUrls.B },              // admin only
  groupUrlSource: c.groupUrlSource,
  scheduleSetting: { startDate: c.startDate, endDate: c.endDate, interviewDate: c.interviewDate, tests: c.weeks.map((w) => w.test.date), lecturesA: c.groups.A.lectures, lecturesB: c.groups.B.lectures },
});

const adminSummary = async (now = new Date()) => {
  const courses = await allCourses();
  const out = [];
  for (const c of courses) {
    const [enrs, pays] = await Promise.all([SpecialCourseEnrollment.find({ course: c.id }), SpecialCoursePayment.find({ course: c.id })]);
    const active = enrs.filter((e) => e.status === 'active');
    const paid = pays.filter((p) => p.status === 'paid');
    out.push({
      course: adminCourseView(c, now),
      stats: {
        enrollments: active.length, cancelled: enrs.length - active.length,
        groupA: active.filter((e) => e.group === 'A').length, groupB: active.filter((e) => e.group === 'B').length,
        payments: {
          successful: paid.length, pending: pays.filter((p) => p.status === 'created').length, failed: pays.filter((p) => p.status === 'failed').length,
          refundDue: pays.filter((p) => p.status === 'refund_due').length, refunded: pays.filter((p) => p.status === 'refunded').length,
        },
        revenue: sum(paid) / 100,                     // verified successful payments only: failed / pending / refunds never count
        refundDueAmount: sum(pays.filter((p) => p.status === 'refund_due')) / 100,
        groupLinksOpened: active.filter((e) => e.groupLinkOpenedAt).length,
      },
    });
  }
  return { courses: out, serverTime: now, timezone: IST };
};

/** 'YYYY-MM-DDTHH:mm[:ss]' in IST. endOfMinute: a time without seconds means the END of that minute (11:59 PM -> 23:59:59.999). */
const parseIstDateTime = (v, { endOfMinute = false } = {}) => {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v.trim());
  if (!m || !isYmd(m[1]) || Number(m[2]) > 23 || Number(m[3]) > 59 || (m[4] && Number(m[4]) > 59)) return null;
  const sec = m[4] || (endOfMinute ? '59' : '00');
  return new Date(`${m[1]}T${m[2]}:${m[3]}:${sec}.${sec === '59' && (endOfMinute || m[4]) ? '999' : '000'}+05:30`);
};
const rupeesToPaise = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 1 && n <= 100000 && Math.round(n * 100) === n * 100 ? Math.round(n * 100) : null; };

/** PATCH /admin/:courseId  - validated; anything not sent is unchanged. */
const adminUpdateCourse = async (admin, courseId, body = {}) => {
  const base = cfg.courseById(courseId);
  if (!base) throw new SpecialCourseError(404, 'COURSE_NOT_FOUND', 'Course not found.');
  const bad = (msg) => new SpecialCourseError(400, 'INVALID_SETTING', msg);
  const current = await SpecialCourseSetting.findOne({ course: base.id });
  const cur = effective(base, current);
  const set = {}; const unset = {};
  if (body.isAvailable !== undefined) { if (typeof body.isAvailable !== 'boolean') throw bad('Availability must be on or off.'); set.isAvailable = body.isAvailable; }
  if (body.description !== undefined) {
    const d = typeof body.description === 'string' ? body.description.replace(/\s+/g, ' ').trim() : '';
    if (d.length < 20 || d.length > 600) throw bad('The description must be 20 to 600 characters.');
    set.description = d;
  }
  let price = cur.pricePaise; let mrp = cur.mrpPaise;
  if (body.price !== undefined) { price = rupeesToPaise(body.price); if (!price) throw bad('Enter a price in rupees between ₹1 and ₹1,00,000.'); set.pricePaise = price; }
  if (body.mrp !== undefined) { mrp = rupeesToPaise(body.mrp); if (!mrp) throw bad('Enter an original price (MRP) in rupees between ₹1 and ₹1,00,000.'); set.mrpPaise = mrp; }
  if (mrp < price) throw bad('The original price (MRP) cannot be lower than the selling price.');
  if (body.offerLabel !== undefined) { const o = typeof body.offerLabel === 'string' ? body.offerLabel.trim() : null; if (o === null || o.length > 40) throw bad('The offer label must be at most 40 characters.'); set.offerLabel = o; }
  let opens = cur.opensAt; let closes = cur.closesAt;
  if (body.registrationOpensAt !== undefined) { opens = parseIstDateTime(body.registrationOpensAt); if (!opens) throw bad('Registration opening must be a date and time (IST).'); set.registrationOpensAt = opens; }
  if (body.registrationClosesAt !== undefined) { closes = parseIstDateTime(body.registrationClosesAt, { endOfMinute: true }); if (!closes) throw bad('Registration closing must be a date and time (IST).'); set.registrationClosesAt = closes; }
  if (opens >= closes) throw bad('Registration must open before it closes.');
  if (body.schedule !== undefined) {
    const s = body.schedule || {};
    const merged = { startDate: cur.startDate, endDate: cur.endDate, interviewDate: cur.interviewDate, tests: cur.weeks.map((w) => w.test.date), lecturesA: cur.groups.A.lectures, lecturesB: cur.groups.B.lectures };
    for (const k of ['startDate', 'endDate', 'interviewDate']) if (s[k] !== undefined) { if (!isYmd(s[k])) throw bad(`${k} must be a date (YYYY-MM-DD).`); merged[k] = s[k]; }
    for (const [k, n] of [['tests', 2], ['lecturesA', 6], ['lecturesB', 6]]) if (s[k] !== undefined) { if (!Array.isArray(s[k]) || s[k].length !== n || !s[k].every(isYmd)) throw bad(`${k} must be ${n} dates (YYYY-MM-DD).`); merged[k] = [...s[k]].sort(); }
    if (merged.startDate > merged.endDate) throw bad('The course must start before it ends.');
    const within = (d) => d >= merged.startDate && d <= merged.endDate;
    if (![merged.interviewDate, ...merged.tests, ...merged.lecturesA, ...merged.lecturesB].every(within)) throw bad('Every lecture, test and the interview must fall between the course start and end dates.');
    set.schedule = merged;
  }
  if (body.groupUrls !== undefined) {
    const gu = body.groupUrls || {};
    for (const g of ['A', 'B']) {
      if (gu[g] === undefined) continue;
      if (gu[g] === '' || gu[g] === null) { unset[`groupUrls.${g}`] = 1; continue; }   // back to the server's configured link
      if (!cfg.isWhatsAppGroupUrl(gu[g])) throw bad(`Group ${g}: enter a WhatsApp group invitation link (https://chat.whatsapp.com/...).`);
      set[`groupUrls.${g}`] = gu[g].trim();
    }
  }
  if (!Object.keys(set).length && !Object.keys(unset).length) throw bad('Nothing to change.');
  set.updatedBy = admin._id;
  await SpecialCourseSetting.findOneAndUpdate({ course: base.id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { upsert: true, returnDocument: 'after' });
  console.log(`[special-courses] settings for ${base.id} changed by admin ${idStr(admin._id)}: ${Object.keys({ ...set, ...unset }).filter((k) => k !== 'updatedBy').join(', ')}`); // field names only, never values
  return { course: adminCourseView(await effectiveCourse(base.id)) };
};

const ENR_STATUSES = ['active', 'cancelled'];
const PAY_STATUSES = ['created', 'paid', 'failed', 'refund_due', 'refunded'];
const oneOf = (v, list) => (typeof v === 'string' && list.includes(v) ? v : '');

/** The report shown in Admin › Special Courses (and exported): every row matching the filters, server-side. */
const adminRows = async (query = {}) => {
  const view = query.view === 'payments' ? 'payments' : 'enrollments';
  const course = oneOf(query.course, cfg.COURSE_IDS);
  const std = Number(query.standard); const standard = cfg.ELIGIBLE_STANDARDS.includes(std) ? std : null;
  const group = oneOf(query.group, ['A', 'B']);
  const status = oneOf(query.status, view === 'payments' ? PAY_STATUSES : ENR_STATUSES);
  const search = typeof query.search === 'string' ? query.search.trim().toLowerCase().slice(0, 80) : '';
  const from = isYmd(query.from) ? new Date(`${query.from}T00:00:00+05:30`) : null;
  const to = isYmd(query.to) ? new Date(`${query.to}T23:59:59.999+05:30`) : null;
  const filter = {};
  if (course) filter.course = course;
  if (standard) filter.standard = standard;
  if (group) filter.group = group;
  if (status) filter.status = status;
  const Model = view === 'payments' ? SpecialCoursePayment : SpecialCourseEnrollment;
  let list = await Model.find(filter).sort({ createdAt: -1 }).limit(20000);
  const dateOf = (r) => new Date(view === 'payments' ? (r.paidAt || r.createdAt) : r.enrolledAt);
  list = list.filter((r) => (!from || dateOf(r) >= from) && (!to || dateOf(r) <= to));
  const ids = [...new Set(list.map((r) => idStr(r.student)))];
  const users = ids.length ? await User.find({ _id: { $in: ids } }) : [];
  const byId = new Map(users.map((u) => [idStr(u), u]));
  const payIds = view === 'enrollments' ? list.map((e) => e.payment).filter(Boolean) : [];
  const pays = payIds.length ? new Map((await SpecialCoursePayment.find({ _id: { $in: payIds } })).map((p) => [idStr(p), p])) : new Map();
  const titleOf = (id) => (cfg.courseById(id) || {}).shortTitle || id;
  let rows = list.map((r) => {
    const u = byId.get(idStr(r.student)) || {};
    const p = view === 'enrollments' ? pays.get(idStr(r.payment)) || {} : r;
    return {
      id: idStr(r), studentId: idStr(r.student), name: u.name || 'Unknown', email: u.email || '', phone: u.phone || '',
      course: r.course, courseTitle: titleOf(r.course), standard: r.standard, group: r.group,
      amount: (r.amountPaise || 0) / 100, status: r.status,
      paymentStatus: p.status || null, razorpayOrderId: p.razorpayOrderId || null, razorpayPaymentId: p.razorpayPaymentId || null, receiptNumber: p.receiptNumber || null,
      refundReason: p.refundReason || null, failureReason: view === 'payments' ? (r.failureReason || null) : null,
      date: dateOf(r), groupLinkOpenedAt: view === 'enrollments' ? r.groupLinkOpenedAt || null : null, paymentRowId: view === 'enrollments' ? idStr(r.payment) : idStr(r),
    };
  });
  if (search) rows = rows.filter((r) => [r.name, r.email, r.phone, r.razorpayPaymentId, r.razorpayOrderId, r.receiptNumber].filter(Boolean).join(' ').toLowerCase().includes(search));
  return { view, rows, filters: { course, standard, group, status, search, from: query.from || '', to: query.to || '' } };
};
const adminReport = async (query = {}) => {
  const { view, rows, filters } = await adminRows(query);
  const limit = [10, 20, 50, 100].includes(Number(query.limit)) ? Number(query.limit) : 20;
  const pages = Math.max(1, Math.ceil(rows.length / limit));
  const page = Math.min(pages, Math.max(1, Number.parseInt(query.page, 10) || 1));
  return { view, items: rows.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: rows.length, pages }, filters };
};

/** An administrator corrects the standard snapshotted on an enrolment (the group follows it). */
const adminCorrectStandard = async (admin, enrollmentId, body = {}) => {
  if (!isOid(enrollmentId)) throw new SpecialCourseError(404, 'ENROLLMENT_NOT_FOUND', 'Enrolment not found.');
  const enr = await SpecialCourseEnrollment.findById(enrollmentId);
  if (!enr) throw new SpecialCourseError(404, 'ENROLLMENT_NOT_FOUND', 'Enrolment not found.');
  const std = Number(body.standard);
  const group = cfg.groupForStandard(std);
  if (!group) throw new SpecialCourseError(400, 'STANDARD_NOT_ELIGIBLE', 'Choose a standard from 1 to 9.');
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
  if (std === enr.standard) throw new SpecialCourseError(400, 'NO_CHANGE', 'The enrolment already has this standard.');
  const updated = await SpecialCourseEnrollment.findOneAndUpdate({ _id: enr._id, standard: enr.standard },
    { $set: { standard: std, group }, $push: { standardCorrections: { from: enr.standard, to: std, by: admin._id, at: new Date(), reason } } }, { returnDocument: 'after' });
  if (!updated) throw new SpecialCourseError(409, 'CONFLICT', 'The enrolment changed meanwhile. Please reload.');
  if (group !== enr.group) {
    const c = await effectiveCourse(enr.course);
    await Notification.create({ recipient: enr.student, title: 'Your course group was updated', type: 'info', link: enrollmentLink(enr), message: `${c.shortTitle}: you are now in ${cfg.groupLabel(group)} (live classes ${c.groups[group].days} at 7:30 PM IST). Please join the WhatsApp group for your new group.` }).catch(() => {});
  }
  return { enrollment: { id: idStr(updated), standard: updated.standard, group: updated.group } };
};

/** refund_due -> refunded, after the administrator refunded the payment in the Razorpay dashboard. */
const adminMarkRefunded = async (admin, paymentRowId) => {
  if (!isOid(paymentRowId)) throw new SpecialCourseError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
  const row = await SpecialCoursePayment.findOneAndUpdate({ _id: paymentRowId, status: 'refund_due' }, { $set: { status: 'refunded', refundedAt: new Date(), refundedBy: admin._id } }, { returnDocument: 'after' });
  if (!row) throw new SpecialCourseError(409, 'NOT_REFUNDABLE', 'Only a payment marked "refund due" can be marked refunded.');
  return { payment: { id: idStr(row), status: row.status } };
};

module.exports = {
  SpecialCourseError, MANDATORY_NOTICE,
  listCourses, getCourse, createOrder, verify, orderStatus, handleWebhook, recordPayment, reconcile,
  myEnrollments, enrollmentDetail, groupLink, receiptData,
  adminSummary, adminUpdateCourse, adminReport, adminRows, adminCorrectStandard, adminMarkRefunded,
  dueReminders, sendDueReminders, startReminderWorker,
  // exported for tests
  effective, effectiveCourse, registrationState, coursePhase, eligibilityOf, isLate, isValidSignature, parseIstDateTime, rangeText, dayText, stamp,
};
