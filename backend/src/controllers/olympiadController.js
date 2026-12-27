const crypto = require('crypto');
const mongoose = require('mongoose');
const {
  OlympiadExam, OlympiadQuestion, OlympiadPayment, OlympiadAttempt,
} = require('../models/Olympiad');
const { Notification } = require('../models/index');
const { OlympiadAccessGrant } = require('../models/ExamAccess');
const { getRazorpayInstance } = require('../services/razorpayClient');
const certificates = require('../services/certificateService');
const { publicPolicy, resolvePolicy, validatePolicyInput, applyPolicyEdit, PolicyValidationError } = require('../services/proctoring/policy');
const examAccess = require('../services/examAccess');
const credits = require('../services/credits');
const { priceFor, isComponent, pricing: pricingFor } = require('../config/olympiadPricing');
const proctoringSvc = () => require('../services/proctoring/service'); // lazy: the proctoring adapters require this file
const { STANDARD_OTHERS } = require('../constants/standards');
const studentTabs = require('../services/studentExamTabs');
const { istDate, istTime } = require('../config/schedule');
const events = require('../services/olympiadEvents');

/**
 * Paid Olympiad examination — all business rules live here on the server:
 * eligibility, availability window, payment verification, attempt policy, timer,
 * evaluation and answer-key protection. The frontend is treated as untrusted.
 *
 * Attempt policy: ONE verified payment = ONE attempt. Once submitted the attempt is
 * COMPLETED and can never be restarted. A paid-but-unstarted registration can be started
 * any time while the exam window is open.
 *
 * Timer policy: deadline = startedAt + duration, both computed on the server. An attempt
 * that is already running when the exam window closes may continue until its own deadline.
 */

const SAVE_GRACE_MS = 10 * 1000; // network-latency allowance around the deadline
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────
class ApiError extends Error {
  constructor(status, message, code, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const handler = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof ApiError) {
      return res.status(err.status).json({ success: false, message: err.message, code: err.code, ...err.extra });
    }
    console.error('[olympiad] unexpected error:', err);
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Something went wrong on our side. Please try again in a moment.',
    });
  }
};

const isDuplicateKey = (err) => err && (err.code === 11000 || err.code === 11001);
const oid = (v) => String(v);

const windowState = (exam, now = new Date()) => {
  if (now < exam.startDate) return 'upcoming';
  // Olympiad: the closing instant itself is already closed ("at or after 9:00 PM"); the engineering mock test keeps its inclusive end
  if (exam.examType === 'engineering' ? now > exam.endDate : now >= exam.endDate) return 'closed';
  return 'open';
};

/**
 * Olympiad EVENT rules for students, enforced on the server (the UI only mirrors them): an exam of a DRAFT event is invisible, a
 * CANCELLED event accepts no new registration or start, and the event's own registration window applies to registering.
 * The event comes from the exam record (never from an id supplied by the browser). Exams outside the event model are unaffected.
 */
const interviewPolicy = require('../services/interviewPolicy');
const eventSchedule = require('../services/eventSchedule');
const publicLabel = (l) => { if (!l) return {}; const { eventState, ...rest } = l; return rest; }; // the event id / name / date a student or admin card shows

const eventGuard = async (exam, purpose = 'view', now = new Date()) => {
  try { return await events.assertEventAvailable(exam, purpose, now); } catch (err) {
    if (err instanceof events.EventError) throw new ApiError(err.status, err.message, err.code);
    throw err;
  }
};

const loadExam = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Examination not found.', 'EXAM_NOT_FOUND');
  const exam = await OlympiadExam.findOne({ _id: id, isPublished: true });
  if (!exam) throw new ApiError(404, 'Examination not found.', 'EXAM_NOT_FOUND');
  await eventGuard(exam, 'view');
  exam._interviewIncluded = await interviewPolicy.enabledForExam(exam);   // non-persisted: examPublic() / completion read it
  return exam;
};

// Admin views must be able to open EVERY exam (published or not) — only the student-facing loadExam hides unpublished ones.
// (Otherwise an unpublished exam is listed in the admin dropdown but its payments/results 404.)
const loadExamAdmin = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Examination not found.', 'EXAM_NOT_FOUND');
  const exam = await OlympiadExam.findById(id);
  if (!exam) throw new ApiError(404, 'Examination not found.', 'EXAM_NOT_FOUND');
  return exam;
};

const assertEligibleStudent = (user, exam) => {
  if (user.role !== 'student') {
    throw new ApiError(403, 'Only students can register for this examination.', 'NOT_STUDENT');
  }
  if (user.currentStandard !== exam.standard) {
    // "Others" students (constants/standards.js) are not in any Std 1-10 Olympiad - same 403, clearer reason
    if (user.currentStandard === STANDARD_OTHERS) {
      throw new ApiError(403, `Only Standard ${exam.standard} students are eligible for this examination. Your profile standard is set to Others.`, 'WRONG_STANDARD');
    }
    throw new ApiError(403, `Only Standard ${exam.standard} students are eligible for this examination.`, 'WRONG_STANDARD');
  }
};

/**
 * Entitlement-aware version of assertEligibleStudent, used by every student exam endpoint. A student may use an exam of THEIR
 * standard (normal rule), or the one specific exam an administrator authorised for them (OlympiadAccessGrant) even when it belongs
 * to another standard. Nothing else changes: no grant -> the normal WRONG_STANDARD refusal, so payment cannot be used cross-standard.
 */
const assertCanAccessExam = async (user, exam) => {
  if (user && user.role === 'student' && user.currentStandard !== exam.standard && await examAccess.activeGrant(user._id, exam._id)) return;
  assertEligibleStudent(user, exam);
};

const opensOn = (exam) => `This examination opens on ${istDate(exam.startDate)} at ${istTime(exam.startDate)} IST.`;

const assertWindowOpen = (exam, purpose) => {
  const state = windowState(exam);
  // paying (registering) is allowed in advance; only STARTING the examination waits for the exam day
  if (state === 'upcoming' && purpose !== 'register') {
    throw new ApiError(403, opensOn(exam), 'NOT_STARTED');
  }
  if (state === 'closed') {
    throw new ApiError(
      403,
      purpose === 'register' ? 'Registration is closed.' : 'The examination is no longer available.',
      'CLOSED'
    );
  }
};

// ── Free "approval" exams (the BE Engineering mock test): no payment; an administrator must approve the student's request ──
const isApprovalExam = (exam) => exam.accessMode === 'approval';
/** An Olympiad whose exam fee is 0 is free for every eligible student: no payment, credit or grant is needed to register or start. */
const isFreeExam = (exam) => !isApprovalExam(exam) && !(Number(exam.examFee != null ? exam.examFee : exam.fee) > 0);
const requestModel = () => require('../models/Engineering').EngineeringRequest;

/** The student's access request for an approval exam, or null. */
const findAccessRequest = (userId, exam) => requestModel().findOne({ student: userId, exam: exam._id });

/**
 * Server-side gate used by /start and by the proctoring eligibility check - the UI only mirrors it.
 * Returns the APPROVED request; throws 403 (NOT requested / pending / rejected / access disabled).
 */
const resolveAccess = async (exam, user) => {
  if (exam.accessEnabled === false) throw new ApiError(403, 'Access to this examination is currently disabled.', 'ACCESS_DISABLED');
  const r = await findAccessRequest(user._id, exam);
  if (!r) throw new ApiError(403, 'Please request access to this examination first.', 'ACCESS_NOT_REQUESTED');
  if (r.status === 'PENDING') throw new ApiError(403, 'Your access request is waiting for approval.', 'ACCESS_PENDING');
  if (r.status === 'REJECTED') {
    throw new ApiError(403, r.rejectionReason ? `Your access request was not approved: ${r.rejectionReason}` : 'Your access request was not approved.', 'ACCESS_REJECTED');
  }
  return r;
};

const maskEmail = (email = '') => {
  const [name, domain] = email.split('@');
  if (!domain) return '';
  return `${name.slice(0, 1)}***@${domain}`;
};

// ──────────────────────────────────────────────
// Evaluation (backend only)
// ──────────────────────────────────────────────
const responsesToObject = (responses) => {
  if (!responses) return {};
  if (responses instanceof Map) return Object.fromEntries(responses.entries());
  return responses;
};

const getSelected = (responses, qid) => {
  const r = responses[qid];
  return r && Number.isInteger(r.selectedOption) ? r.selectedOption : null;
};

const evaluate = (exam, questions, attempt) => {
  const responses = responsesToObject(attempt.responses);
  const bySection = new Map();
  let score = 0; let correct = 0; let wrong = 0; let unanswered = 0; let totalMarks = 0;

  for (const q of questions) {
    totalMarks += q.marks;
    const subject = q.subject || 'General';
    if (!bySection.has(subject)) {
      bySection.set(subject, { subject, total: 0, correct: 0, wrong: 0, unanswered: 0, score: 0, maxScore: 0 });
    }
    const sec = bySection.get(subject);
    sec.total += 1; sec.maxScore += q.marks;

    const selected = getSelected(responses, oid(q._id));
    if (selected === null) {
      unanswered += 1; sec.unanswered += 1;
    } else if (selected === q.correctAnswer) {
      correct += 1; sec.correct += 1; score += q.marks; sec.score += q.marks;
    } else {
      wrong += 1; sec.wrong += 1;
      if (exam.negativeMarking) { score -= exam.negativeMarkValue; sec.score -= exam.negativeMarkValue; }
    }
  }

  const attempted = correct + wrong;
  const submittedAt = attempt.submittedAt || new Date();
  const effectiveEnd = Math.min(submittedAt.getTime(), attempt.deadline.getTime());
  return {
    score: round2(score),
    totalMarks,
    percentage: totalMarks > 0 ? round2((score / totalMarks) * 100) : 0,
    correctCount: correct,
    wrongCount: wrong,
    unansweredCount: unanswered,
    attemptedCount: attempted,
    accuracy: attempted > 0 ? round2((correct / attempted) * 100) : 0,
    timeTakenSeconds: Math.max(0, Math.round((effectiveEnd - attempt.startedAt.getTime()) / 1000)),
    sectionResults: [...bySection.values()].map((s) => ({ ...s, score: round2(s.score) })),
    evaluatedAt: new Date(),
  };
};

const ensureEvaluated = async (attempt) => {
  if (attempt.evaluatedAt) return attempt;
  const exam = await OlympiadExam.findById(attempt.exam);
  const questions = await OlympiadQuestion.find({ exam: attempt.exam })
    .sort('questionNumber')
    .select('+correctAnswer subject marks');
  const result = evaluate(exam, questions, attempt);
  const updated = await OlympiadAttempt.findOneAndUpdate(
    { _id: attempt._id, evaluatedAt: { $exists: false } },
    { $set: result },
    { returnDocument: 'after' }
  );
  // The official result is now stored. Certificates are NOT created at submission: both (result + participation) are created for every
  // submitted attempt, at any score, at or after the official release (services/certificateRelease.js sweeper, or on demand once released).
  // A late evaluation of an already-released exam is covered by that same path, so a certificate problem can never break submitting.
  return updated || OlympiadAttempt.findById(attempt._id);
};

/**
 * The student's two certificates for an evaluated attempt: the percentage/grade RESULT certificate and the PARTICIPATION certificate.
 * Every submitted attempt has both, whatever its score. Nothing is offered before the results are released, and a certificate is only
 * offered once its PDF has been generated (GENERATED); until then the student sees a "being prepared" state, never an error.
 */
const certificatePayloads = async (attempt) => {
  const none = { certificate: null, participationCertificate: null };
  const owner = await OlympiadExam.findById((attempt.exam && attempt.exam._id) || attempt.exam).select('examType resultsPublishedAt resultsPublishAt'); // exam may be populated
  if (!owner || owner.examType === 'engineering' || !resultsReleased(owner)) return none;
  const { certificate, participation } = await certificates.safeIssueForAttempt(attempt);
  const relRelease = require('../services/certificateRelease');
  const view = async (c) => {
    if (!c) return null;
    if (c.generationStatus && c.generationStatus !== 'GENERATED') {
      const r = await relRelease.ensureGenerated(c);
      if (!r.ok) return null; // not available yet: the page shows "being prepared"
    }
    return certificates.toOwnerView(c, require('../services/certificateContext').effectiveIssueDate(c, owner));
  };
  return { certificate: await view(certificate), participationCertificate: await view(participation) };
};

/** Atomically lock the attempt as COMPLETED, then evaluate. Safe to call concurrently / repeatedly. */
const finalizeAttempt = async (attemptId, type, now = new Date()) => {
  const current = await OlympiadAttempt.findById(attemptId);
  if (!current) return null;
  const submittedAt = new Date(Math.min(now.getTime(), current.deadline.getTime()));
  const transitioned = await OlympiadAttempt.findOneAndUpdate(
    { _id: attemptId, status: 'IN_PROGRESS' },
    { $set: { status: 'COMPLETED', submittedAt, submissionType: type } }
  );
  // close the proctoring session (if any) with the right reason; a PROCTORING finish was closed by the engine itself
  if (transitioned && type !== 'PROCTORING') {
    try { await proctoringSvc().closeForAttempt('olympiad', attemptId, type === 'MANUAL' ? 'MANUAL_SUBMISSION' : 'EXAM_TIMEOUT'); } catch (e) { console.error('[proctoring] close failed:', e.message); }
  }
  const attempt = await OlympiadAttempt.findById(attemptId);
  return ensureEvaluated(attempt);
};

const isExpired = (attempt, now = new Date()) =>
  attempt.status === 'IN_PROGRESS' && now.getTime() > attempt.deadline.getTime() + SAVE_GRACE_MS;

/** If the timer already ran out, submit automatically (server-side timer enforcement). */
const expireIfNeeded = async (attempt, now = new Date()) => {
  if (attempt && isExpired(attempt, now)) return finalizeAttempt(attempt._id, 'TIMER', now);
  return attempt;
};

// ──────────────────────────────────────────────
// Serialisers (never include answer keys)
// ──────────────────────────────────────────────
const resultSummary = (a) => ({
  score: a.score,
  totalMarks: a.totalMarks,
  percentage: a.percentage,
  ...certificates.outcomeFor(a.percentage), // passed / result (PASS | FAIL) / grade / passPercentage — from the official stored percentage
  correctCount: a.correctCount,
  wrongCount: a.wrongCount,
  unansweredCount: a.unansweredCount,
  attemptedCount: a.attemptedCount,
  accuracy: a.accuracy,
  timeTakenSeconds: a.timeTakenSeconds,
  startedAt: a.startedAt,
  submittedAt: a.submittedAt,
  submissionType: a.submissionType,
  sectionResults: a.sectionResults,
});

/** Test results are visible to a student only after an administrator has published them for the exam. */
const resultsReleased = (exam) => require('../services/resultsRelease').isReleased(exam); // published by an admin OR the scheduled release instant has passed (the engineering mock test keeps its own result flow)

/**
 * What a student may be told about a SUBMITTED attempt. Marks, percentage, counts, grade, outcome, section results - everything that
 * reveals performance - are withheld until the exam's results are published. The attempt keeps its full evaluation in the database.
 */
const studentResult = (attempt, exam) => {
  if (resultsReleased(exam)) return { released: true, ...resultSummary(attempt) };
  return { released: false, status: 'SUBMITTED', submittedAt: attempt.submittedAt, submissionType: attempt.submissionType };
};

/** completionFor() with the interview day of the exam's own event (the original event keeps the global 17/18 Oct calendar). */
const completionOf = async (attempt, exam) => {
  if (exam._interviewIncluded === undefined) exam._interviewIncluded = await interviewPolicy.enabledForExam(exam);
  return completionFor(attempt, exam, await require('../services/eventSchedule').windowForExam(exam));
};

/** The completion screen's payload: submission is persisted; eligibility for the interview comes from the backend rules. */
const completionFor = (attempt, exam, win = require('../services/eventSchedule').GLOBAL) => (exam._interviewIncluded === false ? {
  submitted: true,
  submittedAt: attempt.submittedAt,
  interviewIncluded: false,   // Exam Only event: no interview date, window or eligibility is described
  resultsReleased: resultsReleased(exam),
  resultsReleaseAt: exam.resultsPublishedAt || exam.resultsPublishAt || null,
  interviewSelected: false,
} : {
  submitted: true,
  interviewIncluded: true,
  submittedAt: attempt.submittedAt,
  interviewDate: istDate(win.opensAt),
  interviewOpensAt: win.opensAt.toISOString(),
  interviewClosesAt: win.closesAt.toISOString(),
  resultsReleased: resultsReleased(exam),
  resultsReleaseAt: exam.resultsPublishedAt || exam.resultsPublishAt || null,
  // every valid, paid-and-submitted Olympiad attempt is eligible for the interview (checkEligibility is the single rule)
  interviewSelected: exam.examType !== 'engineering',
});

const examPublic = (exam) => ({
  _id: exam._id,
  eventId: exam.event ? String(exam.event) : null, // the Olympiad event this exam belongs to (the name is added by the list / detail endpoints)
  resultsReleaseAt: exam.resultsPublishedAt || exam.resultsPublishAt || null, // when the official results (and certificates) are released
  title: exam.title,
  slug: exam.slug,
  description: exam.description,
  conductedBy: exam.conductedBy,
  teacher: exam.teacher || null,
  examType: exam.examType,
  category: exam.category || null,
  accessMode: exam.accessMode || 'payment',
  accessEnabled: exam.accessEnabled !== false,
  hardClose: !!exam.hardClose,
  standard: exam.standard,
  startDate: exam.startDate,
  endDate: exam.endDate,
  durationMinutes: exam.durationMinutes,
  totalQuestions: exam.totalQuestions,
  totalMarks: exam.totalMarks,
  negativeMarking: exam.negativeMarking,
  negativeMarkValue: exam.negativeMarkValue,
  fee: isFreeExam(exam) ? 0 : priceFor('EXAM', exam), // what the student pays to unlock the EXAM (Rs 10 default); exam.fee stays the legacy bundle price
  interviewIncluded: exam._interviewIncluded !== false,
  prices: exam._interviewIncluded === false ? { EXAM: priceFor('EXAM', exam), currency: (exam && exam.currency) || 'INR' } : pricingFor(exam),   // an Exam Only event has no interview price
  currency: exam.currency,
  sections: exam.sections,
  proctoring: publicPolicy(exam.proctoring),
});

/** Work out where this student is in the pay → start → attempt → result journey. */
const buildApprovalState = async (exam, userId, now) => {
  const [request, foundAttempt] = await Promise.all([
    findAccessRequest(userId, exam),
    OlympiadAttempt.findOne({ student: userId, exam: exam._id }),
  ]);
  const attempt = await expireIfNeeded(foundAttempt, now);
  const win = windowState(exam, now);
  let state; let message = null;
  if (attempt && attempt.status === 'COMPLETED') state = 'completed';
  else if (attempt && attempt.status === 'IN_PROGRESS') state = 'in_progress';
  else if (win === 'closed') { state = 'closed'; message = 'The examination is closed.'; }
  else if (win === 'upcoming') { state = 'upcoming'; message = opensOn(exam); }
  else if (exam.accessEnabled === false) { state = 'disabled'; message = 'Access to this examination is currently disabled.'; }
  else if (!request || (request.status === 'REJECTED' && request.allowResubmit)) state = 'request';
  else if (request.status === 'PENDING') state = 'pending';
  else if (request.status === 'REJECTED') { state = 'rejected'; message = request.rejectionReason || null; }
  else state = 'ready';
  return {
    window: win,
    state,
    message,
    registered: !!request && request.status === 'APPROVED',
    paymentStatus: 'NONE',
    access: request ? {
      status: request.status, requestedAt: request.requestedAt, reviewedAt: request.reviewedAt || null,
      rejectionReason: request.status === 'REJECTED' ? (request.rejectionReason || null) : null, canResubmit: request.status === 'REJECTED' && !!request.allowResubmit,
      details: { college: request.college, branch: request.branch, degree: request.degree, year: request.year, rollNumber: request.rollNumber || '' },
    } : { status: 'NONE' },
    attemptStatus: attempt ? attempt.status : 'NOT_STARTED',
    result: attempt && attempt.status === 'COMPLETED' ? resultSummary(attempt) : null,
    remainingSeconds:
      attempt && attempt.status === 'IN_PROGRESS'
        ? Math.max(0, Math.ceil((attempt.deadline.getTime() - now.getTime()) / 1000))
        : null,
  };
};

const buildState = async (exam, userId, now = new Date()) => {
  if (isApprovalExam(exam)) return buildApprovalState(exam, userId, now);
  const interviewIncluded = exam._interviewIncluded !== undefined ? exam._interviewIncluded : await interviewPolicy.enabledForExam(exam);
  const [success, latest, foundAttempt, grant, ivEnt] = await Promise.all([
    OlympiadPayment.findOne({ student: userId, exam: exam._id, status: 'SUCCESS', component: examAccess.EXAM_PAY }),
    OlympiadPayment.findOne({ student: userId, exam: exam._id, component: examAccess.EXAM_PAY }).sort({ createdAt: -1 }),
    OlympiadAttempt.findOne({ student: userId, exam: exam._id }),
    examAccess.activeGrant(userId, exam._id), // an administrator / credit exam grant: shown to the student as an ordinary available exam
    examAccess.interviewEntitlementFor(userId, exam._id), // the interview is a separate component with its own entitlement
  ]);
  // Monthly Subscription for this exam's standard (derived from dates: ends by itself). Only looked up when nothing else already unlocks it.
  const subscription = success || grant ? null : await examAccess.subscriptionFor(userId, exam._id);
  const payment = success || latest; // a SUCCESS payment always wins
  const attempt = await expireIfNeeded(foundAttempt, now);

  const win = windowState(exam, now);
  // the event's own registration window (only when the administrator configured one): it limits REGISTERING, never starting a paid exam
  const evt = exam.event ? await events.eventOfExam(exam) : null;
  const regBlock = evt && evt.state === 'published'
    ? (evt.registrationOpensAt && now < new Date(evt.registrationOpensAt) ? 'not_open' : (evt.registrationClosesAt && now >= new Date(evt.registrationClosesAt) ? 'closed' : null))
    : (evt && evt.state === 'cancelled' ? 'cancelled' : null);
  const paid = !!success || !!grant || !!subscription || isFreeExam(exam); // entitled to start (payment, administrator exception OR an active subscription); paymentStatus below stays the truth about payments
  let state; let message = null;

  if (attempt && attempt.status === 'COMPLETED') state = 'completed';
  else if (attempt && attempt.status === 'IN_PROGRESS') state = 'in_progress';
  else if (paid) {
    if (win === 'closed') { state = 'closed'; message = 'The examination is no longer available.'; }
    else if (win === 'upcoming') { state = 'upcoming'; message = opensOn(exam); } // paid (or authorised) in advance: scheduled, NOT startable until the exam day
    else state = 'ready';
  } else if (regBlock === 'cancelled') { state = 'closed'; message = 'This Olympiad event has been cancelled.'; }
  else if (regBlock === 'closed') { state = 'closed'; message = evt.registrationClosesAt ? `Registration closed on ${istDate(evt.registrationClosesAt)} at ${istTime(evt.registrationClosesAt)} IST.` : 'Registration is closed.'; }
  else if (regBlock === 'not_open') { state = 'upcoming'; message = `Registration opens on ${istDate(evt.registrationOpensAt)} at ${istTime(evt.registrationOpensAt)} IST.`; }
  else if (win === 'upcoming') { state = 'pay'; message = `You can unlock the exam for ₹${priceFor('EXAM', exam)} now. ${opensOn(exam)}`; } // paying early is allowed; payment alone never unlocks the exam
  else if (win === 'closed') { state = 'closed'; message = 'Registration is closed.'; }
  else state = 'pay';

  return {
    window: win,
    state,
    message,
    // registration is its own concept (separate from the exam window): registered | open | not_open | closed | cancelled
    registration: paid ? 'registered' : regBlock === 'cancelled' ? 'cancelled' : regBlock || (win === 'closed' ? 'closed' : 'open'),
    registrationOpensAt: evt && evt.state === 'published' ? evt.registrationOpensAt || null : null,
    registrationClosesAt: evt && evt.state === 'published' ? evt.registrationClosesAt || null : null,
    registered: paid, // registered = a verified payment or an administrator exception (what the Expired card wording depends on)
    paymentStatus: payment ? payment.status : 'NONE',
    // Separate, backend-decided component entitlements (the browser never infers one from the other)
    examUnlocked: paid,
    examVia: paid ? examAccess.examVia({ payment: success, grant, subscription }) : null,
    interviewIncluded,
    interviewUnlocked: interviewIncluded && ivEnt.entitled,
    interviewVia: interviewIncluded ? ivEnt.via : null,
    prices: interviewIncluded ? pricingFor(exam) : { EXAM: priceFor('EXAM', exam), currency: (exam && exam.currency) || 'INR' },
    attemptStatus: attempt ? attempt.status : 'NOT_STARTED',
    result: attempt && attempt.status === 'COMPLETED' ? studentResult(attempt, exam) : null,
    completion: attempt && attempt.status === 'COMPLETED' ? await completionOf(attempt, exam) : null,
    remainingSeconds:
      attempt && attempt.status === 'IN_PROGRESS'
        ? Math.max(0, Math.ceil((attempt.deadline.getTime() - now.getTime()) / 1000))
        : null,
  };
};

// ──────────────────────────────────────────────
// Exam listing / details
// ──────────────────────────────────────────────
// GET /api/olympiad/exams
// Student-specific: the response contains ONLY exams of the authenticated student's own standard (plus the specific exams an administrator
// authorised for them), each already classified into its tab (available / upcoming / completed / expired) from the exam's schedule AND this
// student's own registration / attempt records. Nothing comes from the browser - the standard is read from the signed-in account.
const listExams = handler(async (req, res) => {
  const now = new Date();
  if (req.user.role !== 'student') return res.json({ success: true, exams: [], serverNow: now.toISOString() });
  const studentStandard = studentTabs.resolveStandard(req.user);
  // a missing / invalid standard never falls back to "everything": the student is asked to complete the profile instead
  if (studentStandard === null) return res.json({ success: true, exams: [], standardResolved: false, serverNow: now.toISOString() });
  const grantedIds = (await examAccess.activeGrantExamIds(req.user._id));
  const conditions = [{ standard: studentStandard }];
  if (grantedIds.length) conditions.push({ _id: { $in: grantedIds } });
  // exams of a draft / cancelled event are not offered to students (a student's finished attempts stay under /completed)
  const found = await OlympiadExam.find({ isPublished: true, $or: conditions }).sort({ startDate: 1 });
  const labels = await events.eventLabels(found); // one query, and none at all while no exam belongs to an event
  const exams = found.filter((e) => { const l = labels.get(String(e.event)); return !l || l.eventState === 'published'; });
  const out = [];
  for (const exam of exams) {
    const { eventState, ...label } = labels.get(String(exam.event)) || {};
    const st = await buildState(exam, req.user._id, now);
    const cls = studentTabs.classifyOlympiad({ state: st.state, examStandard: exam.standard, studentStandard });
    if (!cls) continue; // another standard's exam that is closed and was never attempted: not shown anywhere
    let tab = cls.tab;
    if (exam.accessMode !== 'approval' && st.window) {
      // Expired means the exam itself is over (or its event was cancelled). Registration closing early while the exam is still ahead / running
      // keeps the card where it belongs - Upcoming or Available - with the registration action disabled and the accurate reason shown.
      if (tab === 'expired' && st.window !== 'closed' && st.registration !== 'cancelled') tab = st.window === 'upcoming' ? 'upcoming' : 'available';
      // an exam that has not opened yet is Upcoming even while its registration is open (the student may register early, never start early)
      if (tab === 'available' && st.window === 'upcoming') tab = 'upcoming';
    }
    // the event's interview window and result day: the exam page keeps a submitted exam under Available only until the END of the result day
    const win = await eventSchedule.windowForExam(exam);
    out.push({ ...examPublic(exam), ...label, ...st, tab, ownStandard: cls.ownStandard, interviewWindowState: eventSchedule.phase(win, now), interviewClosesAt: win.closesAt.toISOString(), resultsAnnounceAt: win.announceAt ? new Date(win.announceAt).toISOString() : null });
  }
  res.json({ success: true, exams: out, standardResolved: true, standard: studentStandard, serverNow: now.toISOString() });
});

// GET /api/olympiad/exams/:id
const getExam = handler(async (req, res) => {
  const now = new Date();
  const exam = await loadExam(req.params.id);
  await assertCanAccessExam(req.user, exam);
  res.json({
    success: true,
    exam: {
      ...publicLabel((await events.eventLabels([exam])).get(String(exam.event))),
      ...examPublic(exam),
      instructions: exam.instructions,
      ...(await buildState(exam, req.user._id, now)),
    },
    serverNow: now.toISOString(),
  });
});

// GET /api/olympiad/completed
const getCompleted = handler(async (req, res) => {
  if (req.user.role !== 'student') return res.json({ success: true, exams: [] });
  const attempts = await OlympiadAttempt.find({ student: req.user._id, status: 'COMPLETED' })
    .sort({ submittedAt: -1 })
    .populate('exam');
  const exams = [];
  const labels = await events.eventLabels(attempts.map((a) => a.exam).filter(Boolean));
  for (const a of attempts) {
    if (!a.exam) continue;
    const done = await ensureEvaluated(a);
    exams.push({ ...examPublic(a.exam), ...publicLabel(labels.get(String(a.exam.event))), state: 'completed', result: studentResult(done, a.exam), completion: await completionOf(done, a.exam), ...(await certificatePayloads(done)) });
  }
  res.json({ success: true, exams });
});

// ──────────────────────────────────────────────
// Payments
// ──────────────────────────────────────────────
const referrals = require('../services/referrals');
const markPaymentSuccess = async (paymentDoc, { razorpayPaymentId, razorpaySignature, via }) => {
  try {
    const updated = await OlympiadPayment.findOneAndUpdate(
      { _id: paymentDoc._id, status: { $in: ['PENDING', 'FAILED'] } },
      {
        $set: {
          status: 'SUCCESS',
          razorpayPaymentId,
          ...(razorpaySignature ? { razorpaySignature } : {}),
          verifiedAt: new Date(),
          verifiedVia: via,
        },
        $unset: { failureReason: 1 },
      },
      { returnDocument: 'after' }
    );
    if (updated) {
      Notification.create({
        recipient: updated.student,
        title: 'Olympiad payment successful ✅',
        message: `Your payment of ₹${updated.amount} was verified. You can now start the Olympiad examination.`,
        type: 'payment',
        link: '/student/exams',
      }).catch(() => {});
      paymentMethod.captureMethod(OlympiadPayment, updated).catch(() => {}); // best effort: the receipt shows the gateway-reported method
      await referrals.qualifyOnPayment(updated);   // first verified paid exam / interview -> referrer's credit (idempotent, never throws)
      return { payment: updated, changed: true };
    }
    const current = await OlympiadPayment.findById(paymentDoc._id);
    // duplicate webhook / retry: also completes a qualification that a crash left half-done (a no-op when already rewarded)
    if (current && current.status === 'SUCCESS') await referrals.qualifyOnPayment(current);
    return { payment: current, changed: false };
  } catch (err) {
    if (isDuplicateKey(err)) {
      // The student already holds a SUCCESS payment for this exam (e.g. paid twice through two orders).
      await OlympiadPayment.updateOne(
        { _id: paymentDoc._id },
        { $set: { status: 'FAILED', razorpayPaymentId, failureReason: 'DUPLICATE_PAYMENT_REFUND_REQUIRED' } }
      );
      console.warn(`[olympiad] duplicate successful payment ${razorpayPaymentId} for order ${paymentDoc.razorpayOrderId} — refund required`);
      return { payment: await OlympiadPayment.findOne({ student: paymentDoc.student, exam: paymentDoc.exam, status: 'SUCCESS' }), changed: false, duplicate: true };
    }
    throw err;
  }
};

const paymentMethod = require('../services/paymentMethod');
const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

// ── Exam credits: "Use 1 Credit" unlocks ONE component (exam OR interview); never a Razorpay payment, never both at once ──
const componentOf = (req) => {
  const raw = (req.body && req.body.component) || (req.query && req.query.component) || 'EXAM';
  const c = typeof raw === 'string' ? raw.toUpperCase() : '';
  if (!isComponent(c)) throw new ApiError(400, 'Choose either the exam or the interview.', 'INVALID_COMPONENT');
  return c;
};

/** Why (if at all) the student cannot unlock this COMPONENT right now (credit or payment). Backend truth. */
const componentBlocker = async (user, exam, component) => {
  // Exam Only event: no interview credit, payment order or entitlement can be created, whatever the client sends (HTTP 409)
  if (component === 'INTERVIEW' && !(await interviewPolicy.enabledForExam(exam))) return { code: interviewPolicy.NOT_INCLUDED_CODE, message: interviewPolicy.NOT_INCLUDED_MESSAGE };
  if (isApprovalExam(exam) || (component === 'EXAM' && isFreeExam(exam))) return { code: 'NO_PAYMENT_REQUIRED', message: 'This examination is free. No credit or payment is needed.' };
  if (component === 'INTERVIEW') {
    const ent = await examAccess.interviewEntitlementFor(user._id, exam._id);
    if (ent.entitled) return { code: 'ALREADY_PAID', message: 'Your interview is already unlocked. No credit or payment is needed.' };
    // the interview window of this event is over: nothing can be bought for an interview that can no longer be attended
    const ivWin = await eventSchedule.windowForExam(exam);
    if (eventSchedule.phase(ivWin, new Date()) === 'closed') return { code: 'INTERVIEW_CLOSED', message: `The interview window closed on ${istDate(ivWin.closesAt)} at ${istTime(ivWin.closesAt)} IST. The interview can no longer be unlocked.` };
    const evt = exam.event ? await events.eventOfExam(exam) : null;
    if (evt && evt.state === 'cancelled') return { code: 'CLOSED', message: 'This Olympiad event has been cancelled.' };
    return null; // interview can be unlocked before or after the exam; unlocking never starts it
  }
  const [ent, attempt] = await Promise.all([examAccess.entitlementFor(user._id, exam._id), OlympiadAttempt.findOne({ student: user._id, exam: exam._id })]);
  if (ent.entitled) return { code: 'ALREADY_PAID', message: 'You can already start this examination. No credit or payment is needed.' };
  if (attempt) return { code: 'ALREADY_REGISTERED', message: 'You have already registered for this examination.' };
  if (windowState(exam) === 'closed') return { code: 'CLOSED', message: 'Registration is closed.' };
  return null;
};
const creditBlocker = (user, exam) => componentBlocker(user, exam, 'EXAM');

// GET /api/olympiad/exams/:id/credit   -> authoritative balance + per-component availability
const getCreditInfo = handler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  await assertCanAccessExam(req.user, exam);
  const [balance, settings, eb, ib] = await Promise.all([
    credits.getBalance(req.user._id), credits.getSettings(), componentBlocker(req.user, exam, 'EXAM'), componentBlocker(req.user, exam, 'INTERVIEW'),
  ]);
  const view = (b) => ({ canUse: !b && balance >= 1, blockedReason: b ? b.code : balance < 1 ? 'NO_CREDITS' : null, message: b ? b.message : balance < 1 ? 'You have no exam credits.' : null });
  const e = view(eb);
  res.json({
    success: true, balance, ...e, creditsPerExam: 1, creditsPerComponent: 1, enabled: settings.enabled !== false,
    components: { EXAM: e, INTERVIEW: view(ib) },
    subscriptionCovered: !!(await examAccess.subscriptionFor(req.user._id, exam._id)), // an active plan for this standard: unlock is free, no credit used
    prices: exam._interviewIncluded === false ? { EXAM: priceFor('EXAM', exam), currency: (exam && exam.currency) || 'INR' } : pricingFor(exam),
  });
});

// POST /api/olympiad/exams/:id/credit/redeem   body: { component: 'EXAM' | 'INTERVIEW' }  (default EXAM)
const redeemCredit = handler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  await assertCanAccessExam(req.user, exam);
  const component = componentOf(req);
  const blocker = await componentBlocker(req.user, exam, component);
  // an already-unlocked component (double click / second tab / duplicate API call) is refused with ALREADY_PAID: never charged twice
  if (blocker) throw new ApiError(blocker.code === 'CLOSED' ? 403 : blocker.code === 'NO_PAYMENT_REQUIRED' ? 400 : 409, blocker.message, blocker.code);
  if (component === 'EXAM') { assertWindowOpen(exam, 'register'); await eventGuard(exam, 'register'); }
  try {
    const r = await credits.redeemComponent({ student: req.user, exam, component });
    const balance = await credits.getBalance(req.user._id);
    const label = component === 'INTERVIEW' ? 'interview' : 'examination';
    res.json({
      success: true, component, charged: r.charged, alreadyUnlocked: r.alreadyUnlocked, balance,
      message: r.alreadyUnlocked ? `Your ${label} is already unlocked.` : `1 credit used. Your ${label} is unlocked.`,
      state: await buildState(exam, req.user._id),
    });
  } catch (e) {
    if (e instanceof credits.CreditError) throw new ApiError(e.status, e.message, e.code, e.extra || {});
    throw e;
  }
});

// POST /api/olympiad/exams/:id/payment/order   body: { component: 'EXAM' | 'INTERVIEW' }  (default EXAM). Amount is decided HERE, never by the client.
const createOrder = handler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  await assertCanAccessExam(req.user, exam);
  const component = componentOf(req);
  if (isApprovalExam(exam)) throw new ApiError(400, 'This examination is free. Request access instead of paying.', 'NO_PAYMENT_REQUIRED');

  // already unlocked (payment, credit, legacy Rs 20 bundle or administrator grant) -> never charge again, even on a duplicate request
  const blocker = await componentBlocker(req.user, exam, component);
  if (blocker) throw new ApiError(blocker.code === 'CLOSED' ? 403 : 409, blocker.message, blocker.code);
  if (component === 'EXAM') { assertWindowOpen(exam, 'register'); await eventGuard(exam, 'register'); } // cancelled event / the event's own registration window

  const price = priceFor(component, exam); // whole rupees, trusted config only
  const razorpay = getRazorpayInstance();
  if (!razorpay) {
    console.error('[olympiad] Razorpay is not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).');
    throw new ApiError(503, 'Online payments are temporarily unavailable. Please try again later.', 'PAYMENT_UNAVAILABLE');
  }

  // One open order per student+exam+COMPONENT: refresh / double-click / retry all get the same order back; the exam order is never reused for the interview.
  const compFilter = component === 'EXAM' ? { component: 'EXAM' } : { component: 'INTERVIEW' };
  const pendingQuery = { student: req.user._id, exam: exam._id, status: 'PENDING', ...compFilter };
  let payment = await OlympiadPayment.findOne(pendingQuery);
  // An open order created at an older price must never be handed out again: Razorpay fixes the amount at order creation.
  if (payment && Math.round(payment.amount * 100) !== Math.round(price * 100)) {
    const closedAt = new Date();
    await OlympiadPayment.updateOne(
      { _id: payment._id, status: 'PENDING' },
      { $set: { status: 'FAILED', failureReason: 'SUPERSEDED_BY_FEE_CHANGE', failedBy: 'reconciler', reconciledAt: closedAt, lateChecks: 0, reconcileNextAt: new Date(closedAt.getTime() + 10 * 60e3) } }
    );
    payment = null;
  }
  if (component === 'EXAM') {
    // An open order from BEFORE the split (no component, the old Rs 20 bundle) must not stay payable beside the new Rs 10 order: retire it the
    // same way a stale-fee order is retired (kept for audit and for the reconciler's late-capture re-check, in case it was already paid).
    const closedAt = new Date();
    await OlympiadPayment.updateMany(
      { student: req.user._id, exam: exam._id, status: 'PENDING', component: null },
      { $set: { status: 'FAILED', failureReason: 'SUPERSEDED_BY_FEE_CHANGE', failedBy: 'reconciler', reconciledAt: closedAt, lateChecks: 0, reconcileNextAt: new Date(closedAt.getTime() + 10 * 60e3) } }
    );
  }
  let createdPlaceholder = false;
  if (!payment) {
    try {
      payment = await OlympiadPayment.create({
        student: req.user._id, exam: exam._id, component, amount: price, currency: exam.currency, status: 'PENDING',
      });
      createdPlaceholder = true;
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
      payment = await OlympiadPayment.findOne(pendingQuery);
      if (!payment) throw err;
    }
  }

  if (!payment.razorpayOrderId) {
    let order;
    try {
      order = await razorpay.orders.create({
        amount: Math.round(price * 100), // paise
        currency: exam.currency,
        receipt: `oly_${payment._id}`,
        notes: {
          purpose: 'olympiad',
          component,
          examId: oid(exam._id),
          studentId: oid(req.user._id),
          paymentId: oid(payment._id),
        },
      });
    } catch (err) {
      console.error('[olympiad] Razorpay order creation failed:', err && (err.error || err.message || err));
      if (createdPlaceholder) await OlympiadPayment.deleteOne({ _id: payment._id, razorpayOrderId: { $exists: false } });
      throw new ApiError(502, 'We could not start the payment. Please try again.', 'PAYMENT_GATEWAY_ERROR');
    }
    payment = (await OlympiadPayment.findOneAndUpdate(
      { _id: payment._id, razorpayOrderId: { $exists: false } },
      { $set: { razorpayOrderId: order.id } },
      { returnDocument: 'after' }
    )) || (await OlympiadPayment.findById(payment._id));
  }

  res.json({
    success: true,
    keyId: process.env.RAZORPAY_KEY_ID,
    paymentId: payment._id,
    component,
    order: { id: payment.razorpayOrderId, amount: Math.round(payment.amount * 100), currency: payment.currency },
    exam: { _id: exam._id, title: exam.title, fee: price, component },
  });
});

// POST /api/olympiad/exams/:id/payment/verify
const verifyPayment = handler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body || {};
  if ([razorpayOrderId, razorpayPaymentId, razorpaySignature].some((v) => typeof v !== 'string' || !v)) {
    throw new ApiError(400, 'Missing payment verification details.', 'INVALID_REQUEST');
  }

  // Scoped to the logged-in student + this exam: one student cannot verify (or read) another's payment.
  const payment = await OlympiadPayment.findOne({
    razorpayOrderId, student: req.user._id, exam: exam._id,
  });
  if (!payment) throw new ApiError(404, 'Payment record not found.', 'PAYMENT_NOT_FOUND');

  if (payment.status === 'SUCCESS') {
    return res.json({ success: true, paymentStatus: 'SUCCESS', alreadyVerified: true, message: 'Payment already verified.' });
  }
  if (payment.status === 'REFUNDED') {
    throw new ApiError(409, 'This payment has been refunded.', 'PAYMENT_REFUNDED');
  }

  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) {
    console.error('[olympiad] RAZORPAY_KEY_SECRET missing — cannot verify payments.');
    throw new ApiError(503, 'Payment verification is temporarily unavailable. Please contact support.', 'PAYMENT_UNAVAILABLE');
  }
  const expected = crypto.createHmac('sha256', secret).update(`${razorpayOrderId}|${razorpayPaymentId}`).digest('hex');
  if (!safeEqual(expected, razorpaySignature)) {
    await OlympiadPayment.updateOne({ _id: payment._id }, { $set: { failureReason: 'INVALID_SIGNATURE' } });
    throw new ApiError(400, 'Payment verification failed. If money was deducted, it will be reconciled automatically or contact support.', 'VERIFICATION_FAILED');
  }

  const { payment: updated, duplicate } = await markPaymentSuccess(payment, {
    razorpayPaymentId, razorpaySignature, via: 'checkout',
  });
  res.json({
    success: true,
    paymentStatus: updated ? updated.status : 'SUCCESS',
    duplicate: !!duplicate,
    component: updated && updated.component ? updated.component : 'PACKAGE',
    // what the student needs to open the receipt later (ids only - no secrets); the receipt itself is generated on demand from the stored record
    ...(updated && updated.status === 'SUCCESS' ? { transaction: { id: `pay_${updated._id}`, amount: updated.amount, currency: updated.currency || 'INR' } } : {}),
    message: updated && updated.component === 'INTERVIEW' ? 'Payment verified. Your interview is unlocked.' : 'Payment verified. Your examination is unlocked.',
  });
});

// GET /api/olympiad/exams/:id/payment/status
const getPaymentStatus = handler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  await assertCanAccessExam(req.user, exam);

  const component = componentOf(req);
  const compQ = component === 'INTERVIEW' ? examAccess.INTERVIEW_PAY : examAccess.EXAM_PAY;
  let payment = await OlympiadPayment.findOne({ student: req.user._id, exam: exam._id, status: 'SUCCESS', component: compQ });
  if (!payment) {
    payment = await OlympiadPayment.findOne({ student: req.user._id, exam: exam._id, component: compQ }).sort({ createdAt: -1 });
    // Reconcile with Razorpay if the browser closed before /verify ran (backend-verified, not client-trusted).
    if (payment && payment.status !== 'REFUNDED' && payment.razorpayOrderId) {
      const razorpay = getRazorpayInstance();
      if (razorpay) {
        try {
          const list = await razorpay.orders.fetchPayments(payment.razorpayOrderId);
          const captured = (list.items || []).find(
            (p) => p.status === 'captured' && p.amount === Math.round(payment.amount * 100) && p.currency === payment.currency
          );
          if (captured) {
            ({ payment } = await markPaymentSuccess(payment, { razorpayPaymentId: captured.id, via: 'reconcile' }));
          }
        } catch (err) {
          console.warn('[olympiad] reconcile failed:', err && (err.error || err.message));
        }
      }
    }
  }
  res.json({
    success: true,
    paymentStatus: payment ? payment.status : 'NONE',
    verifiedAt: payment ? payment.verifiedAt : null,
    unlocked: !!payment && payment.status === 'SUCCESS',
  });
});

// POST /api/olympiad/payments/webhook   (Razorpay → server, signed with RAZORPAY_WEBHOOK_SECRET)
const razorpayWebhook = handler(async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ success: false, message: 'Webhook not configured.' });
  const signature = req.headers['x-razorpay-signature'];
  if (!signature || !req.rawBody) return res.status(400).json({ success: false, message: 'Invalid webhook.' });
  const expected = crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');
  if (!safeEqual(expected, signature)) return res.status(400).json({ success: false, message: 'Invalid signature.' });

  const { event } = req.body || {};
  // Monthly Subscription (one-time orders and auto-renew charges) share this webhook URL: handled first, idempotently
  try {
    if (await require('../services/subscriptionService').handleWebhook(event, req.body && req.body.payload, req.headers['x-razorpay-event-id'], req.body && req.body.created_at)) return res.json({ success: true });
  } catch (err) {
    console.error('[subscription] webhook processing failed:', err && err.message);
    return res.status(500).json({ success: false, message: 'Temporary error.' }); // Razorpay retries; processing is idempotent
  }
  // January 2027 Special Courses (one-time orders): idempotent, judged by when the payment was made (late-payment rule)
  try {
    if (await require('../services/specialCourseService').handleWebhook(event, req.body && req.body.payload)) return res.json({ success: true });
  } catch (err) {
    console.error('[special-courses] webhook processing failed:', err && err.message);
    return res.status(500).json({ success: false, message: 'Temporary error.' }); // Razorpay retries; processing is idempotent
  }
  const entity = req.body && req.body.payload && req.body.payload.payment && req.body.payload.payment.entity;
  if (!entity || !entity.order_id) return res.json({ success: true, ignored: true });

  const payment = await OlympiadPayment.findOne({ razorpayOrderId: entity.order_id });
  if (!payment) {
    // not an Olympiad order → it may be a course / lecture order (same Razorpay account, same webhook URL)
    const { applyCourseWebhook } = require('../services/paymentReconciler');
    const { handled } = await applyCourseWebhook(event, entity);
    return res.json({ success: true, ...(handled ? {} : { ignored: true }) });
  }

  if (event === 'payment.captured' || event === 'order.paid') {
    if (entity.amount === Math.round(payment.amount * 100) && entity.currency === payment.currency) {
      await markPaymentSuccess(payment, { razorpayPaymentId: entity.id, via: 'webhook' });
    }
  } else if (event === 'payment.failed' && payment.status === 'PENDING') {
    await OlympiadPayment.updateOne(
      { _id: payment._id, status: 'PENDING' },
      { $set: { status: 'FAILED', failureReason: entity.error_description || 'PAYMENT_FAILED' } }
    );
  }
  res.json({ success: true });
});

// ──────────────────────────────────────────────
// Attempt: start / resume / save / submit
// ──────────────────────────────────────────────
const buildAttemptPayload = async (exam, attempt, now = new Date()) => {
  // correctAnswer / explanation are `select: false` → cannot leak from here
  const questions = await OlympiadQuestion.find({ exam: exam._id })
    .sort('questionNumber')
    .select('questionNumber subject section sectionMr questionText questionTextMr visual options marks image');
  return {
    exam: {
      _id: exam._id, title: exam.title, standard: exam.standard, durationMinutes: exam.durationMinutes,
      totalQuestions: exam.totalQuestions, totalMarks: exam.totalMarks, sections: exam.sections,
      proctoring: publicPolicy(exam.proctoring),
    },
    attempt: {
      _id: attempt._id,
      status: attempt.status,
      startedAt: attempt.startedAt,
      deadline: attempt.deadline,
      serverNow: now.toISOString(),
      remainingSeconds: Math.max(0, Math.ceil((attempt.deadline.getTime() - now.getTime()) / 1000)),
    },
    questions: questions.map((q) => ({
      _id: q._id, questionNumber: q.questionNumber, subject: q.subject,
      questionText: q.questionText, questionTextMr: q.questionTextMr, visual: q.visual, section: q.section, sectionMr: q.sectionMr,
      options: q.options, marks: q.marks, image: q.image,
    })),
    responses: responsesToObject(attempt.responses),
  };
};

const respondAlreadyCompleted = () => {
  throw new ApiError(
    409,
    'You have already submitted this examination. Your submission has been recorded.',
    'ALREADY_COMPLETED'
  );
};

/** Proctored exam: answers only count once the camera / fullscreen checks were passed and a session is open. */
const requireProctoring = async (exam, attempt) => {
  try {
    await proctoringSvc().requireActiveSession('olympiad', exam, attempt);
  } catch (err) {
    if (err && err.code === 'PROCTORING_SESSION_REQUIRED') throw new ApiError(409, err.message, err.code);
    throw err;
  }
};

// POST /api/olympiad/exams/:id/start
const startExam = handler(async (req, res) => {
  const now = new Date();
  const exam = await loadExam(req.params.id);
  await assertCanAccessExam(req.user, exam);

  let attempt = await OlympiadAttempt.findOne({ student: req.user._id, exam: exam._id });
  if (attempt) {
    attempt = await expireIfNeeded(attempt, now);
    if (attempt.status === 'COMPLETED') respondAlreadyCompleted();
    return res.json({ success: true, resumed: true, ...(await buildAttemptPayload(exam, attempt, now)) });
  }

  await eventGuard(exam, 'start', now); // a cancelled event cannot be started (a running attempt above still resumes and finishes)
  assertWindowOpen(exam, 'start');

  let unlock; // what lets this student start: a verified payment (Olympiad) or an approved request (free engineering test)
  if (isApprovalExam(exam)) {
    unlock = { accessRequest: (await resolveAccess(exam, req.user))._id };
  } else if (isFreeExam(exam)) {
    unlock = { accessType: 'free' }; // fee 0 = free for all students: nothing to pay, nothing deducted
  } else {
    const ent = await examAccess.entitlementFor(req.user._id, exam._id);
    if (!ent.entitled) {
      throw new ApiError(402, `Please unlock the examination (₹${priceFor('EXAM', exam)} or 1 credit) before starting.`, 'PAYMENT_REQUIRED');
    }
    // how it was unlocked is recorded on the attempt (accessType) - a subscription start charges nothing and deducts no credit
    unlock = ent.payment ? { payment: ent.payment._id, accessType: 'payment' }
      : ent.grant ? { accessGrant: ent.grant._id, accessType: ent.grant.source === 'CREDIT' ? 'credit' : 'grant' }
        : { subscription: ent.subscription._id, accessType: 'subscription' };
  }

  const naturalDeadline = new Date(now.getTime() + exam.durationMinutes * 60 * 1000);
  // hard-close exam: the attempt can never outlive the closing time (a student cannot gain time by starting late)
  const deadline = exam.hardClose && exam.endDate < naturalDeadline ? exam.endDate : naturalDeadline;
  let startedNow = false;
  try {
    attempt = await OlympiadAttempt.create({
      student: req.user._id,
      exam: exam._id,
      ...unlock,
      startedAt: now,
      deadline,
      naturalDeadline,
      status: 'IN_PROGRESS',
    });
    startedNow = true;
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    attempt = await OlympiadAttempt.findOne({ student: req.user._id, exam: exam._id }); // double-click / two tabs
    if (attempt.status === 'COMPLETED') respondAlreadyCompleted();
  }
  if (startedNow) await examAccess.linkRetake(req.user._id, exam._id, attempt._id); // an authorised retake: link it to the archived attempt
  res.json({ success: true, resumed: false, ...(await buildAttemptPayload(exam, attempt, now)) });
});

// GET /api/olympiad/exams/:id/attempt
const getAttempt = handler(async (req, res) => {
  const now = new Date();
  const exam = await loadExam(req.params.id);
  await assertCanAccessExam(req.user, exam);
  let attempt = await OlympiadAttempt.findOne({ student: req.user._id, exam: exam._id });
  if (!attempt) throw new ApiError(404, 'You have not started this examination yet.', 'NO_ATTEMPT');
  attempt = await expireIfNeeded(attempt, now);
  if (attempt.status === 'COMPLETED') respondAlreadyCompleted();
  res.json({ success: true, ...(await buildAttemptPayload(exam, attempt, now)) });
});

/** Validate + atomically persist a batch of answers. Returns false if the attempt was no longer writable. */
const applyAnswers = async (attempt, exam, answers, now) => {
  if (!Array.isArray(answers)) throw new ApiError(400, 'Invalid answers payload.', 'INVALID_REQUEST');
  if (answers.length === 0) return true;
  if (answers.length > 500) throw new ApiError(400, 'Too many answers in one request.', 'INVALID_REQUEST');

  const questions = await OlympiadQuestion.find({ exam: exam._id }).select('_id options');
  const optionCount = new Map(questions.map((q) => [oid(q._id), q.options.length]));
  const existing = responsesToObject(attempt.responses);

  const $set = {};
  for (const a of answers) {
    const qid = a && typeof a.questionId === 'string' ? a.questionId : null;
    if (!qid || !optionCount.has(qid)) {
      throw new ApiError(400, 'One of the questions is not part of this examination.', 'INVALID_QUESTION');
    }
    const sel = a.selectedOption === undefined ? undefined : a.selectedOption;
    if (sel !== undefined && sel !== null && !(Number.isInteger(sel) && sel >= 0 && sel < optionCount.get(qid))) {
      throw new ApiError(400, 'Invalid answer option.', 'INVALID_ANSWER');
    }
    if (a.marked !== undefined && typeof a.marked !== 'boolean') {
      throw new ApiError(400, 'Invalid review flag.', 'INVALID_ANSWER');
    }
    const prev = existing[qid] || {};
    $set[`responses.${qid}`] = {
      selectedOption: sel === undefined ? (prev.selectedOption ?? null) : sel,
      marked: a.marked === undefined ? !!prev.marked : a.marked,
      updatedAt: now,
    };
  }

  const r = await OlympiadAttempt.updateOne(
    { _id: attempt._id, status: 'IN_PROGRESS', deadline: { $gt: new Date(now.getTime() - SAVE_GRACE_MS) } },
    { $set }
  );
  return r.matchedCount > 0;
};

// PUT /api/olympiad/exams/:id/attempt/answers
const saveAnswers = handler(async (req, res) => {
  const now = new Date();
  const exam = await loadExam(req.params.id);
  await assertCanAccessExam(req.user, exam);
  let attempt = await OlympiadAttempt.findOne({ student: req.user._id, exam: exam._id });
  if (!attempt) throw new ApiError(404, 'You have not started this examination yet.', 'NO_ATTEMPT');

  if (attempt.status === 'COMPLETED') {
    throw new ApiError(409, 'This examination has already been submitted. Answers can no longer be changed.', 'ALREADY_COMPLETED');
  }
  if (isExpired(attempt, now)) {
    await finalizeAttempt(attempt._id, 'TIMER', now);
    throw new ApiError(409, 'Time is up. Your examination was submitted automatically.', 'TIME_UP');
  }

  await requireProctoring(exam, attempt);
  const ok = await applyAnswers(attempt, exam, req.body && req.body.answers, now);
  if (!ok) {
    attempt = await OlympiadAttempt.findById(attempt._id);
    if (attempt.status === 'COMPLETED') {
      throw new ApiError(409, 'This examination has already been submitted. Answers can no longer be changed.', 'ALREADY_COMPLETED');
    }
    throw new ApiError(409, 'Time is up. Your examination was submitted automatically.', 'TIME_UP');
  }
  res.json({
    success: true,
    savedAt: now.toISOString(),
    remainingSeconds: Math.max(0, Math.ceil((attempt.deadline.getTime() - now.getTime()) / 1000)),
  });
});

// POST /api/olympiad/exams/:id/submit
const submitExam = handler(async (req, res) => {
  const now = new Date();
  const exam = await loadExam(req.params.id);
  await assertCanAccessExam(req.user, exam);
  let attempt = await OlympiadAttempt.findOne({ student: req.user._id, exam: exam._id });
  if (!attempt) throw new ApiError(404, 'You have not started this examination yet.', 'NO_ATTEMPT');

  // Idempotent: double-click / retry after a network failure just returns the stored result.
  if (attempt.status === 'COMPLETED') {
    attempt = await ensureEvaluated(attempt);
    return res.json({ success: true, alreadySubmitted: true, result: studentResult(attempt, exam), completion: await completionOf(attempt, exam), ...(await certificatePayloads(attempt)) });
  }

  if (isExpired(attempt, now)) {
    attempt = await finalizeAttempt(attempt._id, 'TIMER', now);
    return res.json({ success: true, autoSubmitted: true, result: studentResult(attempt, exam), completion: await completionOf(attempt, exam), ...(await certificatePayloads(attempt)) });
  }

  await requireProctoring(exam, attempt);
  // Optional last-second sync of the answers the browser still holds.
  if (req.body && Array.isArray(req.body.answers)) {
    await applyAnswers(attempt, exam, req.body.answers, now);
  }

  const type = now.getTime() > attempt.deadline.getTime() ? 'TIMER' : 'MANUAL';
  attempt = await finalizeAttempt(attempt._id, type, now);
  res.json({ success: true, result: studentResult(attempt, exam), completion: await completionOf(attempt, exam), ...(await certificatePayloads(attempt)) });
});

// ──────────────────────────────────────────────
// Result & review (only after submission)
// ──────────────────────────────────────────────
const loadCompletedAttempt = async (req) => {
  const exam = await loadExam(req.params.id);
  await assertCanAccessExam(req.user, exam);
  let attempt = await OlympiadAttempt.findOne({ student: req.user._id, exam: exam._id });
  if (!attempt) throw new ApiError(404, 'You have not attempted this examination.', 'NO_ATTEMPT');
  attempt = await expireIfNeeded(attempt);
  if (attempt.status !== 'COMPLETED') {
    throw new ApiError(409, 'Your result and the correct answers will be available after you submit the examination.', 'NOT_SUBMITTED');
  }
  attempt = await ensureEvaluated(attempt);
  return { exam, attempt };
};

// GET /api/olympiad/exams/:id/result
const getResult = handler(async (req, res) => {
  const { exam, attempt } = await loadCompletedAttempt(req);
  res.json({
    success: true,
    exam: examPublic(exam),
    result: resultsReleased(exam) ? { ...resultSummary(attempt), released: true, totalQuestions: exam.totalQuestions, status: 'COMPLETED' } : studentResult(attempt, exam),
    completion: await completionOf(attempt, exam),
    ...(await certificatePayloads(attempt)),
  });
});

// GET /api/olympiad/exams/:id/review
const getReview = handler(async (req, res) => {
  const { exam, attempt } = await loadCompletedAttempt(req);
  // the answer key, the student's marks per question and the explanations are results: nothing until an administrator publishes them
  if (!resultsReleased(exam)) throw new ApiError(403, 'Your detailed results will be available after they are officially published.', 'RESULT_NOT_PUBLISHED');
  const questions = await OlympiadQuestion.find({ exam: exam._id })
    .sort('questionNumber')
    .select('+correctAnswer +explanation');
  const responses = responsesToObject(attempt.responses);

  const review = questions.map((q) => {
    const selected = getSelected(responses, oid(q._id));
    let status = 'NOT_ATTEMPTED';
    if (selected !== null) status = selected === q.correctAnswer ? 'CORRECT' : 'INCORRECT';
    return {
      _id: q._id,
      questionNumber: q.questionNumber,
      subject: q.subject,
      questionText: q.questionText,
      questionTextMr: q.questionTextMr,
      visual: q.visual,
      section: q.section,
      sectionMr: q.sectionMr,
      options: q.options,
      image: q.image,
      marks: q.marks,
      selectedOption: selected,
      correctAnswer: q.correctAnswer,
      status,
      marksAwarded: status === 'CORRECT' ? q.marks : (status === 'INCORRECT' && exam.negativeMarking ? -exam.negativeMarkValue : 0),
      explanation: q.explanation || null,
    };
  });
  res.json({ success: true, exam: examPublic(exam), review });
});

// ──────────────────────────────────────────────
// Admin
// ──────────────────────────────────────────────
const examStats = async (exam) => {
  const [paymentAgg, registered, attemptAgg] = await Promise.all([
    OlympiadPayment.aggregate([
      { $match: { exam: exam._id, removedAt: null } },
      { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
    ]),
    OlympiadPayment.distinct('student', { exam: exam._id, status: 'SUCCESS' }),
    OlympiadAttempt.aggregate([
      { $match: { exam: exam._id } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          avgScore: { $avg: '$score' },
          maxScore: { $max: '$score' },
          minScore: { $min: '$score' },
        },
      },
    ]),
  ]);
  const pay = Object.fromEntries(paymentAgg.map((p) => [p._id, p]));
  const att = Object.fromEntries(attemptAgg.map((a) => [a._id, a]));
  const completed = att.COMPLETED;
  return {
    totalRegistrations: registered.length,
    successfulPayments: pay.SUCCESS ? pay.SUCCESS.count : 0,
    failedPayments: pay.FAILED ? pay.FAILED.count : 0,
    pendingPayments: pay.PENDING ? pay.PENDING.count : 0,
    refundedPayments: pay.REFUNDED ? pay.REFUNDED.count : 0,
    unconfirmedPayments: pay.UNCONFIRMED ? pay.UNCONFIRMED.count : 0,
    revenue: pay.SUCCESS ? pay.SUCCESS.amount : 0,
    totalAttempts: (att.COMPLETED ? att.COMPLETED.count : 0) + (att.IN_PROGRESS ? att.IN_PROGRESS.count : 0),
    completedAttempts: completed ? completed.count : 0,
    inProgressAttempts: att.IN_PROGRESS ? att.IN_PROGRESS.count : 0,
    averageScore: completed ? round2(completed.avgScore) : 0,
    highestScore: completed ? completed.maxScore : 0,
    lowestScore: completed ? completed.minScore : 0,
  };
};

// The BE Engineering mock test lives in the same collection (it reuses the exam engine) but it is NOT an Olympiad: it has no
// school standard and is managed under Admin > Engineering. Every Olympiad management query therefore excludes it.
const NOT_ENGINEERING = { examType: { $ne: 'engineering' } };
const assertOlympiadManaged = (exam) => {
  if (exam.examType === 'engineering') {
    throw new ApiError(404, 'This examination is managed under Admin > Engineering, not under Olympiad.', 'MANAGED_IN_ENGINEERING');
  }
};

// GET /api/olympiad/admin/exams
// optional ?event=<id>: the Olympiad event whose exams are wanted (validated; an unknown event simply has no exams)
const eventFilter = (raw) => {
  if (raw === undefined || raw === '' || raw === 'all') return {};
  if (typeof raw !== 'string' || !/^[a-f0-9]{24}$/i.test(raw)) throw new ApiError(400, 'Invalid Olympiad event.', 'INVALID_EVENT');
  return { event: raw };
};

const adminListExams = handler(async (req, res) => {
  const exams = await OlympiadExam.find({ ...NOT_ENGINEERING, ...eventFilter(req.query.event) }).sort({ standard: 1 }).populate('teacher', 'name email');
  const labels = await events.eventLabels(exams);
  const out = [];
  for (const exam of exams) {
    out.push({ ...examPublic(exam), ...publicLabel(labels.get(String(exam.event))), isPublished: exam.isPublished !== false, resultsPublishedAt: exam.resultsPublishedAt || null, resultsPublishAt: exam.resultsPublishAt || null, window: windowState(exam), stats: await examStats(exam) });
  }
  res.json({ success: true, exams: out });
});

// GET /api/olympiad/teacher/exams  (teacher — assigned exams or matching conductedBy; admin sees all)
const teacherListExams = handler(async (req, res) => {
  let query;
  if (req.user.role === 'admin') {
    query = { ...NOT_ENGINEERING };
  } else {
    const rawName = (req.user.name || '').trim();
    const escapedName = rawName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const baseName = rawName.replace(/\s+(sir|ma'am|madam|teacher)$/i, '').trim();
    const escapedBase = baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const orClauses = [
      { teacher: req.user._id },
    ];
    if (escapedName) {
      orClauses.push({
        $or: [{ teacher: { $exists: false } }, { teacher: null }],
        conductedBy: { $regex: new RegExp(`^${escapedName}$`, 'i') },
      });
    }
    if (escapedBase && escapedBase.toLowerCase() !== escapedName.toLowerCase()) {
      orClauses.push({
        $or: [{ teacher: { $exists: false } }, { teacher: null }],
        conductedBy: { $regex: new RegExp(`^${escapedBase}(\\s+.*)?$`, 'i') },
      });
    }
    if (/nikhil/i.test(rawName)) {
      orClauses.push({
        $or: [{ teacher: { $exists: false } }, { teacher: null }],
        $or: [
          { conductedBy: { $regex: /nikhil/i } },
          { conductedBy: { $in: [null, ''] } },
          { conductedBy: { $exists: false } },
        ],
      });
    }

    query = { $and: [NOT_ENGINEERING, { $or: orClauses }] };
  }
  const exams = await OlympiadExam.find(query).sort({ standard: 1 });

  // Self-heal: link teacher on any unlinked matching exams so future queries use canonical teacher ID directly
  if (req.user.role === 'teacher') {
    for (const exam of exams) {
      if (!exam.teacher) {
        exam.teacher = req.user._id;
        await exam.save().catch(() => {});
      }
    }
  }

  const out = [];
  for (const exam of exams) {
    // Count attempts for this exam so the teacher sees student submission numbers
    const [completedCount, inProgressCount] = await Promise.all([
      OlympiadAttempt.countDocuments({ exam: exam._id, status: 'COMPLETED' }),
      OlympiadAttempt.countDocuments({ exam: exam._id, status: 'IN_PROGRESS' }),
    ]);
    out.push({
      ...examPublic(exam),
      isPublished: exam.isPublished !== false,
      window: windowState(exam),
      proctoring: resolvePolicy(exam.proctoring),
      completedAttempts: completedCount,
      inProgressAttempts: inProgressCount,
    });
  }
  res.json({ success: true, exams: out });
});

// GET /api/olympiad/teacher/exams/:id/attempts  (teacher — only for their own assigned exams; admin authorized)
const teacherAttempts = handler(async (req, res) => {
  let query;
  if (req.user.role === 'admin') {
    query = { _id: req.params.id, ...NOT_ENGINEERING };
  } else {
    const rawName = (req.user.name || '').trim();
    const escapedName = rawName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const baseName = rawName.replace(/\s+(sir|ma'am|madam|teacher)$/i, '').trim();
    const escapedBase = baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const orClauses = [
      { teacher: req.user._id },
    ];
    if (escapedName) {
      orClauses.push({
        $or: [{ teacher: { $exists: false } }, { teacher: null }],
        conductedBy: { $regex: new RegExp(`^${escapedName}$`, 'i') },
      });
    }
    if (escapedBase && escapedBase.toLowerCase() !== escapedName.toLowerCase()) {
      orClauses.push({
        $or: [{ teacher: { $exists: false } }, { teacher: null }],
        conductedBy: { $regex: new RegExp(`^${escapedBase}(\\s+.*)?$`, 'i') },
      });
    }
    if (/nikhil/i.test(rawName)) {
      orClauses.push({
        $or: [{ teacher: { $exists: false } }, { teacher: null }],
        $or: [
          { conductedBy: { $regex: /nikhil/i } },
          { conductedBy: { $in: [null, ''] } },
          { conductedBy: { $exists: false } },
        ],
      });
    }

    query = {
      _id: req.params.id,
      ...NOT_ENGINEERING,
      $or: orClauses,
    };
  }
  const exam = await OlympiadExam.findOne(query);
  if (!exam) throw new ApiError(403, 'Examination not found or not authorized.', 'NOT_AUTHORIZED');

  // Self-heal
  if (!exam.teacher && req.user.role === 'teacher') {
    exam.teacher = req.user._id;
    await exam.save().catch(() => {});
  }
  const attempts = await OlympiadAttempt.find({ exam: exam._id })
    .sort({ score: -1, timeTakenSeconds: 1 })
    .limit(500)
    .populate('student', 'name email currentStandard');
  const proctoringByAttempt = await proctoringSvc().summariesForAttempts('olympiad', attempts.map((a) => a._id));
  const { gradeFor } = require('../services/certificateService');

  const now = Date.now();
  res.json({
    success: true,
    exam: {
      _id: exam._id,
      title: exam.title,
      standard: exam.standard,
      durationMinutes: exam.durationMinutes,
      totalMarks: exam.totalMarks,
      proctoring: resolvePolicy(exam.proctoring),
    },
    attempts: attempts.map((a) => {
      const proc = proctoringByAttempt.get(String(a._id)) || null;

      // Track interaction timestamps and inactivity
      let lastActivityAt = a.submittedAt || null;
      if (a.status === 'IN_PROGRESS') {
        let latestInteraction = null;
        if (a.responses && typeof a.responses === 'object') {
          for (const k of Object.keys(a.responses)) {
            const resp = a.responses[k];
            if (resp && resp.updatedAt) {
              const d = new Date(resp.updatedAt);
              if (!latestInteraction || d > latestInteraction) latestInteraction = d;
            }
          }
        }
        const hb = proc && proc.lastHeartbeatAt ? new Date(proc.lastHeartbeatAt) : null;
        if (hb && (!latestInteraction || hb > latestInteraction)) {
          lastActivityAt = hb;
        } else if (latestInteraction) {
          lastActivityAt = latestInteraction;
        } else {
          lastActivityAt = a.startedAt;
        }
      }

      const inactivitySeconds = (a.status === 'IN_PROGRESS' && lastActivityAt)
        ? Math.max(0, Math.round((now - new Date(lastActivityAt).getTime()) / 1000))
        : 0;

      return {
        _id: a._id,
        proctoring: proc,
        student: a.student ? { _id: a.student._id, name: a.student.name, email: maskEmail(a.student.email), standard: a.student.currentStandard } : null,
        status: a.status,
        submissionType: a.submissionType,
        startedAt: a.startedAt,
        submittedAt: a.submittedAt,
        score: a.score,
        totalMarks: a.totalMarks,
        percentage: a.percentage,
        grade: a.status === 'COMPLETED' ? gradeFor(a.percentage) : null,
        correctCount: a.correctCount,
        wrongCount: a.wrongCount,
        unansweredCount: a.unansweredCount,
        timeTakenSeconds: a.timeTakenSeconds,
        lastActivityAt,
        inactivitySeconds,
        isInactive: a.status === 'IN_PROGRESS' && inactivitySeconds > 180,
      };
    }),
  });
});


// POST /api/olympiad/admin/seed — creates / refreshes the Standard 9 and Standard 10 exams and their questions (idempotent)
const adminSeedExam = handler(async (req, res) => {
  const seedOlympiadAll = require('../seed/seedOlympiadAll');
  const { exams, errors } = await seedOlympiadAll({});
  if (exams.length === 0 && errors.length > 0) {
    if (errors.every((e) => /refusing to modify/i.test(e.err.message))) {
      throw new ApiError(409, 'Students have already attempted these exams, so their questions cannot be changed.', 'HAS_ATTEMPTS');
    }
    if (errors[0].err && errors[0].err.code === 'BANK_NOT_CONFIGURED') {
      throw new ApiError(503, 'The exam content source is not configured on the server (OLYMPIAD_BANK_DIR).', 'BANK_NOT_CONFIGURED');
    }
    throw errors[0].err;
  }
  res.json({
    success: true,
    message: 'Olympiad exams are ready.',
    exams: exams.map((e) => ({ _id: e._id, title: e.title, standard: e.standard })),
    skipped: errors.map((e) => e.label),
  });
});

// POST /api/olympiad/admin/exams/:id/results   { publish: true | false }
// Releases (or withdraws) the stored test results for the students of this exam. Nothing publishes automatically.
const adminSetResults = handler(async (req, res) => {
  const exam = await loadExamAdmin(req.params.id);
  if (exam.examType === 'engineering') throw new ApiError(400, 'The engineering mock test has its own result flow.', 'NOT_APPLICABLE');
  const publish = !!(req.body && req.body.publish === true);
  const now = new Date();
  const wasReleased = resultsReleased(exam);
  let changed = false;
  if (publish && !exam.resultsPublishedAt) {
    // an administrator releases early (or the schedule is simply brought forward): published NOW
    exam.resultsPublishedAt = now;
    changed = true;
  } else if (!publish && (exam.resultsPublishedAt || exam.resultsPublishAt)) {
    // withdraw: clears the published state AND the scheduled release, so the exam is not re-released by the clock
    exam.resultsPublishedAt = null; exam.resultsPublishAt = null; exam.certificatesReleasedAt = null;
    changed = true;
  }
  if (changed) {
    exam.resultsPublishedBy = req.user._id;
    exam.resultsAudit = [...(exam.resultsAudit || []), { at: now, by: req.user._id, action: publish ? 'PUBLISHED' : 'WITHDRAWN' }];
    await exam.save();
    console.log(`[olympiad] results ${publish ? 'PUBLISHED' : 'WITHDRAWN'} for exam ${exam._id} by ${req.user._id}`);
    // certificates follow the publication state (idempotent; failures are retried by the sweeper)
    if (publish) require('../services/certificateRelease').processExam(exam).catch((e) => console.error('[certificates] release failed (will retry):', e.message));
  }
  res.json({ success: true, resultsPublishedAt: exam.resultsPublishedAt || null, resultsPublishAt: exam.resultsPublishAt || null, released: resultsReleased(exam), changed: changed || (wasReleased !== resultsReleased(exam)) });
});

// GET /api/olympiad/admin/exams/:id/attempts
const adminAttempts = handler(async (req, res) => {
  const exam = await loadExamAdmin(req.params.id);
  const attempts = await OlympiadAttempt.find({ exam: exam._id })
    .sort({ score: -1, timeTakenSeconds: 1 })
    .limit(1000)
    .populate('student', 'name email currentStandard');
  const proctoringByAttempt = await proctoringSvc().summariesForAttempts('olympiad', attempts.map((a) => a._id));
  res.json({
    success: true,
    proctoring: resolvePolicy(exam.proctoring),
    attempts: attempts.map((a) => ({
      proctoring: proctoringByAttempt.get(String(a._id)) || null,
      _id: a._id,
      student: a.student ? { name: a.student.name, email: maskEmail(a.student.email), standard: a.student.currentStandard } : null,
      status: a.status,
      submissionType: a.submissionType,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
      score: a.score,
      totalMarks: a.totalMarks,
      percentage: a.percentage,
      correctCount: a.correctCount,
      wrongCount: a.wrongCount,
      unansweredCount: a.unansweredCount,
      timeTakenSeconds: a.timeTakenSeconds,
    })),
  });
});

// PUT /api/olympiad/admin/exams/:id/proctoring   (admin) - attempts already running keep their frozen snapshot
const adminUpdateProctoring = handler(async (req, res) => {
  const exam = await loadExamAdmin(req.params.id);
  assertOlympiadManaged(exam); // the Engineering test has its own endpoint: PUT /api/engineering/admin/exam/proctoring
  let edit;
  try { edit = validatePolicyInput(req.body && req.body.proctoring); } catch (e) {
    if (e instanceof PolicyValidationError) throw new ApiError(400, e.message, 'INVALID_PROCTORING_SETTINGS', { errors: e.errors });
    throw e;
  }
  const { policy } = applyPolicyEdit(exam.proctoring, edit);
  exam.proctoring = policy;
  await exam.save();
  res.json({ success: true, proctoring: resolvePolicy(exam.proctoring) });
});

// PUT /api/olympiad/admin/exams/:id/teacher   (admin) - assign or unassign a teacher to an Olympiad exam
const adminAssignTeacher = handler(async (req, res) => {
  const exam = await loadExamAdmin(req.params.id);
  assertOlympiadManaged(exam);
  const { teacherId } = req.body || {};
  if (teacherId === null || teacherId === undefined || teacherId === '') {
    exam.teacher = undefined;
  } else {
    if (!mongoose.isValidObjectId(teacherId)) {
      throw new ApiError(400, 'Invalid teacher ID.', 'INVALID_REQUEST');
    }
    const User = require('../models/User');
    const teacher = await User.findOne({ _id: teacherId, role: 'teacher', isActive: true });
    if (!teacher) throw new ApiError(404, 'Teacher not found or account is not active.', 'TEACHER_NOT_FOUND');
    exam.teacher = teacher._id;
  }
  await exam.save();
  res.json({ success: true, teacher: exam.teacher ? { _id: exam.teacher } : null });
});

// One admin-facing shape for an OlympiadPayment (never includes the Razorpay signature).
const toAdminPayment = (p, exam) => {
  const ex = exam || p.exam;
  return {
    _id: p._id,
    student: p.student
      ? { name: p.student.name, email: maskEmail(p.student.email) }
      : (p.deletedStudent && p.deletedStudent.name ? { name: `${p.deletedStudent.name} (deleted)`, email: maskEmail(p.deletedStudent.email) } : null),
    exam: ex && ex.title ? { _id: ex._id, title: ex.title, standard: ex.standard } : null,
    amount: p.amount, // rupees actually collected through Razorpay
    currency: p.currency,
    component: p.component || 'PACKAGE', // EXAM | INTERVIEW | PACKAGE (legacy Rs 20 bundle: exam + interview)
    paymentMethod: 'RAZORPAY',
    status: p.status,
    razorpayOrderId: p.razorpayOrderId,
    razorpayPaymentId: p.razorpayPaymentId,
    verifiedAt: p.verifiedAt,
    verifiedVia: p.verifiedVia,
    failureReason: p.failureReason,
    statusBeforeReview: p.statusBeforeReview,
    reviewNote: p.reviewNote,
    archivedAt: p.archivedAt,
    archiveReason: p.archiveReason,
    reconcileState: p.reconcileState,
    createdAt: p.createdAt,
  };
};

// Same status buckets the per-exam stats use; revenue is ONLY verified (SUCCESS) payments.
const summarisePayments = (rows) => {
  const by = Object.fromEntries(rows.map((r) => [r._id, r]));
  const count = (k) => (by[k] ? by[k].count : 0);
  return {
    total: rows.reduce((n, r) => n + r.count, 0),
    successfulPayments: count('SUCCESS'),
    pendingPayments: count('PENDING'),
    failedPayments: count('FAILED'),
    refundedPayments: count('REFUNDED'),
    unconfirmedPayments: count('UNCONFIRMED'),
    revenue: by.SUCCESS ? by.SUCCESS.amount : 0,
  };
};

// ACTIVE view (default) = what the admin normally sees: everything except UNCONFIRMED and archived records.
// A SUCCESS payment is never hidden. `?view=history` returns every record (audit history) — nothing is ever deleted.
const paymentView = (req) => (req.query.view === 'history' ? 'history' : 'active');
const ACTIVE_PAYMENTS = { removedAt: null, status: { $ne: 'UNCONFIRMED' }, $or: [{ archivedAt: null }, { status: 'SUCCESS' }] };
const HIDDEN_PAYMENTS = { removedAt: null, $or: [{ status: 'UNCONFIRMED' }, { archivedAt: { $ne: null }, status: { $ne: 'SUCCESS' } }] };
const paymentScope = (view) => (view === 'history' ? { removedAt: null } : ACTIVE_PAYMENTS); // admin-removed records are in the Payments page's "Removed" view only

// GET /api/olympiad/admin/exams/:id/payments[?view=history]
const adminPayments = handler(async (req, res) => {
  const exam = await loadExamAdmin(req.params.id);
  const view = paymentView(req);
  const [payments, historyCount] = await Promise.all([
    OlympiadPayment.find({ exam: exam._id, ...paymentScope(view) })
      .sort({ createdAt: -1 })
      .limit(1000)
      .populate('student', 'name email'),
    OlympiadPayment.countDocuments({ exam: exam._id, ...HIDDEN_PAYMENTS }),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, view, historyCount, payments: payments.map((p) => toAdminPayment(p, exam)) });
});

// GET /api/olympiad/admin/payments?standard=all|1..10[&view=history]
// Every OlympiadPayment across all exams (published or not), optionally narrowed to one standard.
const adminAllPayments = handler(async (req, res) => {
  const raw = req.query.standard;
  let examFilter = {};
  let standard = 'all';
  if (raw !== undefined && raw !== '' && raw !== 'all') {
    const n = typeof raw === 'string' && /^\d{1,2}$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isInteger(n) || n < 1 || n > 10) throw new ApiError(400, 'Standard must be "all" or a number from 1 to 10.', 'INVALID_STANDARD');
    standard = n;
  }
  // exam scope = standard AND (optional) Olympiad event, both resolved to exam ids from the database (payments are never matched by amount or name)
  const evFilter = eventFilter(req.query.event);
  if (standard !== 'all' || evFilter.event) {
    const q = { ...(standard !== 'all' ? { standard } : {}), ...evFilter };
    const ids = (await OlympiadExam.find(q).select('_id')).map((e) => e._id);
    examFilter = { exam: { $in: ids } };
  }
  const view = paymentView(req);
  const filter = { ...examFilter, ...paymentScope(view) };
  const [payments, grouped, historyCount] = await Promise.all([
    OlympiadPayment.find(filter)
      .sort({ createdAt: -1 })
      .limit(5000)
      .populate('student', 'name email')
      .populate('exam', 'title standard event'),
    OlympiadPayment.aggregate([
      { $match: filter },
      { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
    ]),
    OlympiadPayment.countDocuments({ ...examFilter, ...HIDDEN_PAYMENTS }),
  ]);
  res.set('Cache-Control', 'no-store'); // live financial figures
  const labels = await events.eventLabels(payments.map((p) => p.exam).filter(Boolean));
  // Credit-backed unlocks: NOT payments and NOT revenue (amountCollected is always 0). Listed beside the payments so an admin can audit them.
  const creditGrants = view === 'history' ? [] : await OlympiadAccessGrant.find({ ...examFilter, status: 'ACTIVE', source: 'CREDIT' })
    .sort({ createdAt: -1 }).limit(2000).populate('student', 'name email').populate('exam', 'title standard');
  const creditUnlocks = creditGrants.map((g) => ({
    _id: g._id, student: g.student ? { name: g.student.name, email: maskEmail(g.student.email) } : null,
    exam: g.exam && g.exam.title ? { _id: g.exam._id, title: g.exam.title, standard: g.exam.standard } : null,
    component: g.component === 'INTERVIEW' ? 'INTERVIEW' : 'EXAM', paymentMethod: 'EXAM_CREDIT', amountCollected: 0, status: 'UNLOCKED_BY_CREDIT',
    creditTransaction: g.creditTransaction ? String(g.creditTransaction) : null, createdAt: g.createdAt,
  }));
  res.json({ success: true, standard, event: evFilter.event || 'all', view, payments: payments.map((p) => ({ ...toAdminPayment(p), ...(p.exam && p.exam.event ? { eventId: String(p.exam.event), eventName: (labels.get(String(p.exam.event)) || {}).eventName || null } : { eventId: null, eventName: null }) })), summary: { ...summarisePayments(grouped), historyCount }, creditUnlocks });
});

// ──────────────────────────────────────────────
// Background sweeper: auto-submit attempts whose timer ran out (browser closed, etc.)
// ──────────────────────────────────────────────
const autoSubmitExpiredAttempts = async () => {
  const cutoff = new Date(Date.now() - SAVE_GRACE_MS);
  const expired = await OlympiadAttempt.find({ status: 'IN_PROGRESS', deadline: { $lt: cutoff } }).select('_id');
  for (const a of expired) {
    try {
      await finalizeAttempt(a._id, 'SYSTEM');
    } catch (err) {
      console.error('[olympiad] auto-submit failed for attempt', oid(a._id), err.message);
    }
  }
  return expired.length;
};

let sweeperTimer = null;
const startOlympiadSweeper = (intervalMs = 60 * 1000) => {
  if (sweeperTimer) return;
  sweeperTimer = setInterval(() => {
    autoSubmitExpiredAttempts().catch((e) => console.error('[olympiad] sweeper error:', e.message));
  }, intervalMs);
  if (sweeperTimer.unref) sweeperTimer.unref();
};

module.exports = {
  listExams, getExam, getCompleted,
  getCreditInfo, redeemCredit,
  createOrder, verifyPayment, getPaymentStatus, razorpayWebhook,
  startExam, getAttempt, saveAnswers, submitExam, adminSetResults,
  getResult, getReview,
  adminListExams, adminAttempts, adminPayments, adminAllPayments, adminSeedExam, adminUpdateProctoring, adminAssignTeacher,
  teacherListExams, teacherAttempts,
  startOlympiadSweeper, autoSubmitExpiredAttempts,
  // used by the proctoring adapters (services/proctoring/adapters.js) - the Olympiad rules stay in this file
  _proctoring: { loadExam, assertEligibleStudent, assertCanAccessExam, assertWindowOpen, expireIfNeeded, applyAnswers, finalizeAttempt, isApprovalExam, isFreeExam, resolveAccess },
  // exported for tests
  _internals: { evaluate, windowState, finalizeAttempt, markPaymentSuccess, ensureEvaluated, resultSummary, responsesToObject, buildState, examPublic },
};
