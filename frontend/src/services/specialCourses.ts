import api from './api';

/**
 * January 2027 Special Courses (one-time purchases). Prices, eligibility, groups and deadlines are decided by the backend;
 * nothing here is trusted by it. WhatsApp invitation links are NEVER part of these types except the one groupLink() response,
 * which the backend only returns to the verified, enrolled owner.
 */
export type RegistrationState = 'open' | 'not_open' | 'closed' | 'unavailable';
export type CoursePhase = 'upcoming' | 'ongoing' | 'completed';
export interface LectureSlot { number: number; date: string; dateText: string; time: string; startsAt: string; status?: 'upcoming' | 'live' | 'done' }
export interface ScheduleGroup { key: 'A' | 'B'; label: string; standardsText: string; standards: number[]; days: string; lectures: LectureSlot[] }
export interface ScheduleWeek { week: number; lecturesFrom: string; lecturesTo: string; lecturesText: string; test: { title: string; date: string; dateText: string } }
export interface Schedule { classTime: string; meetLinkTime: string; weeks: ScheduleWeek[]; interviewDate: string; interviewText: string; groups: ScheduleGroup[] }
export interface Eligibility { eligible: boolean; standard: number | null; group?: 'A' | 'B'; groupLabel?: string; code?: string; reason?: string }
export interface SpecialCourse {
  id: string; code: string; title: string; shortTitle: string; description: string; highlights: string[];
  price: number; mrp: number; discount: number; offerLabel: string; currency: string; oneTime: true;
  registration: { state: RegistrationState; open: boolean; opensAt: string; closesAt: string; closesText: string; opensText: string };
  startDate: string; endDate: string; datesText: string; phase: CoursePhase;
  schedule: Schedule;
  eligibility: Eligibility | null;
  enrollment: { id: string; group: 'A' | 'B'; status: string } | null;
}
export interface EnrollmentView {
  id: string; status: 'active' | 'cancelled'; phase: CoursePhase; enrolledAt: string;
  course: { id: string; code: string; title: string; shortTitle: string; description: string; startDate: string; endDate: string; datesText: string; startText: string; endText: string };
  standard: number;
  group: { key: 'A' | 'B'; label: string; name: string; days: string; standards: number[] };
  schedule: Schedule & { myLectures: LectureSlot[]; nextLecture: LectureSlot | null };
  whatsapp: { available: boolean; groupName: string; openedAt: string | null };
  mandatoryNotice: { title: string; text: string };
  meet: { leadMinutes: number; expectedAt: string; classTime: string; postedBy: string };
  payment: { transactionId: string; amount: number; currency: string; razorpayPaymentId: string | null; receiptNumber: string | null; paidAt: string | null; status: string } | null;
}
export interface CourseCheckout {
  mode: 'order'; orderId: string; amount: number; currency: string; keyId: string | null; expiresAt: string; timeoutSeconds: number;
  course: { id: string; title: string; shortTitle: string }; standard: number; group: 'A' | 'B';
  prefill?: { name?: string; email?: string; contact?: string };
}
export type Outcome = 'enrolled' | 'already_enrolled' | 'refund_due' | 'failed' | 'pending';
export interface VerifyResult { outcome: Outcome; status: string; orderId: string; course: { id: string; title: string; shortTitle: string }; enrollment?: EnrollmentView | null; message?: string; duplicate?: boolean }
export interface OrderStatus { orderId: string; status: string; outcome: Outcome; course: { id: string; title: string; shortTitle: string }; enrollment: EnrollmentView | null; message: string | null }

export class SpecialCourseApiError extends Error {
  code: string; status: number;
  constructor(message: string, code = 'ERROR', status = 0) { super(message); this.code = code; this.status = status; }
}
const wrap = (e: any, fallback: string): never => {
  const d = e?.response?.data;
  throw new SpecialCourseApiError(d?.message || fallback, d?.code || 'ERROR', e?.response?.status || 0);
};

export const specialCoursesApi = {
  list: async (): Promise<{ courses: SpecialCourse[]; serverTime: string }> => {
    try { return (await api.get('/special-courses')).data; } catch (e) { return wrap(e, 'Could not load the courses.'); }
  },
  myEnrollments: async (): Promise<{ enrollments: EnrollmentView[] }> => {
    try { return (await api.get('/special-courses/my-enrollments')).data; } catch (e) { return wrap(e, 'Could not load your courses.'); }
  },
  enrollment: async (id: string): Promise<{ enrollment: EnrollmentView }> => {
    try { return (await api.get(`/special-courses/enrollments/${encodeURIComponent(id)}`)).data; } catch (e) { return wrap(e, 'Could not load this course.'); }
  },
  /** The invitation link: fetched only when the student taps Join / Copy, never stored in the page. */
  groupLink: async (id: string): Promise<{ url: string; groupName: string; group: 'A' | 'B' }> => {
    try { return (await api.get(`/special-courses/enrollments/${encodeURIComponent(id)}/group-link`)).data; } catch (e) { return wrap(e, 'Could not open the WhatsApp group link.'); }
  },
  createOrder: async (courseId: string): Promise<CourseCheckout> => {
    try { return (await api.post('/special-courses/order', { courseId })).data; } catch (e) { return wrap(e, 'Unable to start the payment. Please try again.'); }
  },
  verify: async (body: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }): Promise<VerifyResult> => {
    try { return (await api.post('/special-courses/verify', body)).data; } catch (e) { return wrap(e, 'Payment verification failed.'); }
  },
  orderStatus: async (orderId: string): Promise<OrderStatus> => {
    try { return (await api.get(`/special-courses/orders/${encodeURIComponent(orderId)}/status`)).data; } catch (e) { return wrap(e, 'Could not check the payment.'); }
  },
};

// ── admin ─────────────────────────────────────────────────────────────────────────────────────────────
export interface AdminCourse extends SpecialCourse {
  isAvailable: boolean; pricePaise: number; mrpPaise: number; offerLabelSetting: string;
  groupNames: { A: string; B: string }; groupUrls: { A: string; B: string }; groupUrlSource: { A: 'admin' | 'env' | 'missing'; B: 'admin' | 'env' | 'missing' };
  scheduleSetting: { startDate: string; endDate: string; interviewDate: string; tests: string[]; lecturesA: string[]; lecturesB: string[] };
}
export interface AdminStats {
  enrollments: number; cancelled: number; groupA: number; groupB: number;
  payments: { successful: number; pending: number; failed: number; refundDue: number; refunded: number };
  revenue: number; refundDueAmount: number; groupLinksOpened: number;
}
export interface AdminReportRow {
  id: string; studentId: string; name: string; email: string; phone: string; course: string; courseTitle: string; standard: number; group: 'A' | 'B';
  amount: number; status: string; paymentStatus: string | null; razorpayOrderId: string | null; razorpayPaymentId: string | null; receiptNumber: string | null;
  refundReason: string | null; failureReason: string | null; date: string; groupLinkOpenedAt: string | null; paymentRowId: string;
}
export const adminSpecialCoursesApi = {
  summary: async (): Promise<{ courses: { course: AdminCourse; stats: AdminStats }[]; serverTime: string }> => {
    try { return (await api.get('/special-courses/admin/summary')).data; } catch (e) { return wrap(e, 'Could not load the special courses.'); }
  },
  report: async (params: Record<string, string | number>): Promise<{ view: string; items: AdminReportRow[]; pagination: { page: number; limit: number; total: number; pages: number } }> => {
    try { return (await api.get('/special-courses/admin/report', { params })).data; } catch (e) { return wrap(e, 'Could not load the report.'); }
  },
  update: async (courseId: string, body: Record<string, unknown>): Promise<{ course: AdminCourse }> => {
    try { return (await api.patch(`/special-courses/admin/courses/${encodeURIComponent(courseId)}`, body)).data; } catch (e) { return wrap(e, 'Could not save the changes.'); }
  },
  correctStandard: async (enrollmentId: string, standard: number, reason: string): Promise<{ enrollment: { id: string; standard: number; group: 'A' | 'B' } }> => {
    try { return (await api.patch(`/special-courses/admin/enrollments/${encodeURIComponent(enrollmentId)}/standard`, { standard, reason })).data; } catch (e) { return wrap(e, 'Could not change the standard.'); }
  },
  markRefunded: async (paymentId: string): Promise<{ payment: { id: string; status: string } }> => {
    try { return (await api.post(`/special-courses/admin/payments/${encodeURIComponent(paymentId)}/refunded`)).data; } catch (e) { return wrap(e, 'Could not mark the refund.'); }
  },
};

export const formatInr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
