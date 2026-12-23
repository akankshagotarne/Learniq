const mongoose = require('mongoose');

/**
 * January 2027 Special Courses (see config/specialCourses.js and services/specialCourseService.js).
 *
 *  SpecialCoursePayment     one row per Razorpay ORDER (one-time payment). The amount, the student's standard and the WhatsApp group
 *                           are written by the server when the order is created and never come from the browser.
 *                           status: created -> paid | failed;  refund_due = money was received but no enrolment can be given
 *                           (paid after the order validity window once registration had closed, or a second payment for a course the
 *                           student already has) - an administrator refunds it in Razorpay and marks it refunded.
 *  SpecialCourseEnrollment  ONE per student + course (unique index): duplicate clicks, callbacks and webhooks can never enrol twice.
 *  SpecialCourseSetting     an administrator's changes to a course (availability, description, price, dates, schedule, group links).
 *                           Missing fields fall back to config/specialCourses.js.
 *  SpecialCourseNotice      notifications already sent (unique key), so retries and the reminder worker never repeat one.
 */
const ObjectId = mongoose.Schema.Types.ObjectId;
const COURSE_IDS = ['space-astronauts-jan-2027', 'ai-tools-jan-2027'];

const paymentSchema = new mongoose.Schema({
  student: { type: ObjectId, ref: 'User', required: true, index: true },
  course: { type: String, enum: COURSE_IDS, required: true },
  standard: { type: Number, required: true, min: 1, max: 9 },       // snapshot of the student's standard when the order was created
  group: { type: String, enum: ['A', 'B'], required: true },
  mrpPaise: { type: Number, required: true },
  amountPaise: { type: Number, required: true },
  currency: { type: String, default: 'INR' },
  status: { type: String, enum: ['created', 'paid', 'failed', 'refund_due', 'refunded'], default: 'created' },
  razorpayOrderId: { type: String },
  razorpayPaymentId: { type: String },
  razorpaySignature: { type: String, select: false },
  method: { type: String, trim: true, lowercase: true },
  orderExpiresAt: { type: Date, required: true },                   // the order may be paid until this instant (see the late-payment rule)
  paymentMadeAt: { type: Date },                                    // when Razorpay says the payment was made (its created_at)
  paidAt: { type: Date },                                           // when LearnIQ verified it
  verifiedVia: { type: String, enum: ['checkout', 'webhook', 'reconcile'] },
  enrollment: { type: ObjectId, ref: 'SpecialCourseEnrollment' },
  receiptNumber: { type: String },
  failureReason: { type: String },
  refundReason: { type: String, enum: ['LATE_PAYMENT', 'ALREADY_ENROLLED'] },
  refundedAt: { type: Date },
  refundedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
paymentSchema.index({ razorpayOrderId: 1 }, { unique: true, sparse: true });
paymentSchema.index({ razorpayPaymentId: 1 }, { unique: true, sparse: true });
paymentSchema.index({ receiptNumber: 1 }, { unique: true, sparse: true });
paymentSchema.index({ student: 1, course: 1, createdAt: -1 });
paymentSchema.index({ course: 1, status: 1 });

const enrollmentSchema = new mongoose.Schema({
  student: { type: ObjectId, ref: 'User', required: true },
  course: { type: String, enum: COURSE_IDS, required: true },
  standard: { type: Number, required: true, min: 1, max: 9 },
  group: { type: String, enum: ['A', 'B'], required: true },
  status: { type: String, enum: ['active', 'cancelled'], default: 'active' },
  payment: { type: ObjectId, ref: 'SpecialCoursePayment', required: true },
  amountPaise: { type: Number, required: true },
  enrolledAt: { type: Date, default: Date.now },
  groupLinkOpenedAt: { type: Date },                                // first time the group link was shown to the student (not proof they joined)
  standardCorrections: [{ from: Number, to: Number, by: { type: ObjectId, ref: 'User' }, at: Date, reason: String }],
}, { timestamps: true });
enrollmentSchema.index({ student: 1, course: 1 }, { unique: true });
enrollmentSchema.index({ course: 1, group: 1, status: 1 });

const settingSchema = new mongoose.Schema({
  course: { type: String, enum: COURSE_IDS, required: true },
  isAvailable: { type: Boolean },
  description: { type: String, trim: true, maxlength: 600 },
  pricePaise: { type: Number, min: 100 },
  mrpPaise: { type: Number, min: 100 },
  offerLabel: { type: String, trim: true, maxlength: 40 },
  registrationOpensAt: { type: Date },
  registrationClosesAt: { type: Date },
  schedule: {
    startDate: String, endDate: String, interviewDate: String,
    tests: [String],
    lecturesA: [String],
    lecturesB: [String],
  },
  groupUrls: { A: { type: String }, B: { type: String } },          // never logged; returned only to verified enrolled students
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
settingSchema.index({ course: 1 }, { unique: true });

const noticeSchema = new mongoose.Schema({
  key: { type: String, required: true },
  student: { type: ObjectId, ref: 'User' },
  course: { type: String },
  kind: { type: String },
}, { timestamps: true });
noticeSchema.index({ key: 1 }, { unique: true });

const SpecialCoursePayment = mongoose.models.SpecialCoursePayment || mongoose.model('SpecialCoursePayment', paymentSchema);
const SpecialCourseEnrollment = mongoose.models.SpecialCourseEnrollment || mongoose.model('SpecialCourseEnrollment', enrollmentSchema);
const SpecialCourseSetting = mongoose.models.SpecialCourseSetting || mongoose.model('SpecialCourseSetting', settingSchema);
const SpecialCourseNotice = mongoose.models.SpecialCourseNotice || mongoose.model('SpecialCourseNotice', noticeSchema);

module.exports = { SpecialCoursePayment, SpecialCourseEnrollment, SpecialCourseSetting, SpecialCourseNotice };
