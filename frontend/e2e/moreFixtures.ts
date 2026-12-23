/** Extra default answers for the mock API: subscription, referrals, transactions, leaderboard, interviews, events and engineering. Test data only. */
const NOW = Date.now();
const day = 86400e3;
const iso = (ms: number) => new Date(ms).toISOString();

export const plan = { code: 'monthly-99', name: 'Monthly Subscription', mrp: 199, price: 99, discount: 100, discountPercent: 50, currency: 'INR', validityDays: 30, features: ['All Olympiad exams for one standard', 'Interview included where the event has one', 'Results and certificates'] };
export const activeSubscription = {
  id: 'sub1', standard: 10, plan: 'monthly-99', planName: 'Monthly Subscription', status: 'active', phase: 'active', purchasedAt: iso(NOW - 10 * day), startsAt: iso(NOW - 10 * day), endsAt: iso(NOW + 20 * day), validTill: '12 January 2027', daysRemaining: 20, totalDays: 30,
  autoRenew: false, autoRenewStatus: null, cancelAtCycleEnd: false, renewalState: 'off', nextChargeAt: null, nextChargeOn: null, nextChargeAmount: 99, canRenew: true, canToggleAutoRenew: true, latestPayment: { id: 'subpay1', paymentId: 'pay_XXXX1234', paidAt: iso(NOW - 10 * day) },
};
const pay = (i: number, o: Record<string, unknown> = {}) => ({
  id: `pay_${String(i).padStart(24, '0')}`, kind: 'PAYMENT', type: 'EXAM_PAYMENT', description: 'Exam Payment', detail: 'LearnIQ Test Std 10', component: 'EXAM', componentLabel: 'Exam', amount: 10, currency: 'INR', creditChange: null,
  method: 'upi', methodLabel: 'UPI', status: 'SUCCESS', statusLabel: 'Success', date: iso(NOW - i * 3600e3), transactionId: `TXN20261018ABCDE${i}${i}`, receiptNumber: null, receiptAvailable: true, ...o,
});
const transactions = [pay(1), pay(2, { type: 'INTERVIEW_PAYMENT', description: 'Interview Payment', component: 'INTERVIEW', componentLabel: 'Interview' }), pay(3, { status: 'PENDING', statusLabel: 'Pending', receiptAvailable: false })];
const person = (rank: number, name: string, isYou = false) => ({ rank, name, avatar: null, standard: 10, standardLabel: 'Standard 10', examMarks: 60 - rank, examMax: 60, examPct: 95 - rank, interviewMarks: 40, interviewMax: 50, interviewPct: 80, overallPct: 90 - rank, isYou });
const people = [person(1, 'Asha Rao'), person(2, 'Bharat Bose'), person(3, 'Chitra Cole', true), ...Array.from({ length: 7 }, (_, i) => person(4 + i, `Student ${i + 4}`))];
const event = (over: Record<string, unknown> = {}) => ({
  _id: 'evA', name: 'LearnIQ Test 31 Oct', slug: 'a', reference: '', description: '', examDate: '2026-10-31T00:00:00.000Z', examDateIST: '31 Oct 2026', standards: [7, 8], state: 'published', status: 'registration_open', registration: 'open',
  startDate: '2026-10-31T03:30:00.000Z', endDate: '2026-10-31T15:30:00.000Z', startDateIST: '31 Oct 2026, 9:00 AM IST', endDateIST: '31 Oct 2026, 9:00 PM IST', registrationOpensAt: null, registrationClosesAt: null, registrationOpensAtIST: '', registrationClosesAtIST: '',
  examCount: 2, isLegacy: false, cancelReason: '', updatedAt: '2026-10-20T08:00:00.000Z', examFee: 10, students: 4, registrations: 4, submissions: 2, needsReview: 0, interviewEnabled: false, examinationMode: 'EXAM_ONLY', interviewFee: null, interviewOpensAt: null, interviewClosesAt: null, ...over,
});
const events = [event(), event({ _id: 'evB', name: 'LearnIQ Test 24 Oct', interviewEnabled: true, examinationMode: 'EXAM_INTERVIEW', interviewFee: 10, interviewEligible: 2, status: 'live', examDate: '2026-10-24T00:00:00.000Z', examDateIST: '24 Oct 2026', interviewOpensAtIST: '1 Nov 2026, 9:00 AM IST', interviewClosesAtIST: '1 Nov 2026, 5:00 PM IST' })];
const dirRow = (name: string, status: string, extra: Record<string, unknown> = {}) => ({
  student: { _id: `s-${name.split(' ')[0]}`, name }, standard: 10, exam: { _id: 'oly10', standard: 10 }, submission: { status: 'SUBMITTED', submittedAt: '2026-10-11T15:30:00.000Z' }, interview: status === 'NONE' ? null : { _id: 'iv1', status }, interviewStatus: status, evaluation: null, assignedTeacher: null, assignedToMe: false, ...extra,
});
const resultRow = (o: Record<string, unknown>) => ({ key: `${o.studentId}:ex`, examId: 'ex', standardLabel: 'Std 8', standard: 8, examSubmitted: true, examMax: 120, interviewMarks: null, interviewMax: 50, interviewPct: null, overallMarks: null, overallMax: null, overallPct: null, interviewStatus: 'NOT_STARTED', resultStatus: 'PENDING', eventRank: null, standardRank: null, tied: false, ...o });
const resultRows = [
  resultRow({ studentId: 's1', name: 'Asha Rao', examMarks: 108, examPct: 90, interviewMarks: 45, interviewPct: 90, overallMarks: 153, overallMax: 170, overallPct: 90, interviewStatus: 'COMPLETED', resultStatus: 'FINALIZED', eventRank: 1, standardRank: 1 }),
  resultRow({ studentId: 's2', name: 'Ben Joseph', examMarks: 60, examPct: 50 }),
];
const refStats = { totalReferrals: 4, successful: 3, pending: 0, underReview: 1, rejected: 0, creditsEarned: 3, creditsFromAdmin: 2, creditsUsed: 1, adjustments: 0, available: 4 };
const engSummary = { totalRequests: 5, pending: 3, approved: 2, rejected: 0, started: 1, inProgress: 0, completed: 1, autoSubmitted: 0, notAttempted: 1, averageScore: 31, medianTimeSeconds: 1230, flaggedAttempts: 1 };
const dates = Array.from({ length: 30 }, (_, i) => iso(NOW - (29 - i) * day).slice(0, 10));

export function moreFixtures(method: string, path: string): unknown {
  if (method !== 'GET') return null;
  switch (path) {
    case '/subscriptions/plans': return { success: true, plan, autopayAvailable: true };
    case '/subscriptions/me': return { success: true, subscriptions: [], activeStandards: [], hasActive: false, plan, autopayAvailable: true };
    case '/referrals/me/balance': return { success: true, balance: 0 };
    case '/referrals/me': return { success: true, code: 'LQK7M2PX', link: 'https://learniq.example.com/register?ref=LQK7M2PX', enabled: true, creditsPerReferral: 1, stats: refStats };
    case '/referrals/me/referrals': return { success: true, page: 1, limit: 10, total: 1, referrals: [{ no: 1, name: 'Aarav M.', registeredAt: iso(NOW - day), status: 'Successful', credits: 1, rewardedAt: iso(NOW - day) }] };
    case '/referrals/me/credits': return { success: true, page: 1, limit: 10, total: 1, balance: 4, transactions: [{ id: 't1', at: iso(NOW - day), type: 'ADMIN_GRANT', label: 'Admin credit grant', delta: 2, description: 'Festival gift', examTitle: null }] };
    case '/referrals/admin/settings': return { success: true, settings: { enabled: true, creditsPerReferral: 1, maxBulkSize: 200, maxCreditsPerStudent: 50, rewardUnderReview: false, flagAfterPerHour: 5, expiration: 'NONE', updatedAt: null, updatedByName: null } };
    case '/referrals/admin/overview': return {
      success: true, days: 30, metrics: { totalReferrals: 12, successfulReferrals: 9, pendingReferrals: 1, underReview: 2, rejected: 0, referralCreditsAwarded: 9, adminGrantedCredits: 20, adjustmentsNet: 0, creditsRedeemed: 6, availableCredits: 23, successRate: 75 },
      referralsByDate: dates.map((date, i) => ({ date, count: i % 7 === 0 ? 2 : 0 })), creditsIssuedByDate: dates.map((date, i) => ({ date, count: i % 5 === 0 ? 3 : 0 })), creditsRedeemedByDate: dates.map((date, i) => ({ date, count: i % 9 === 0 ? 1 : 0 })), topReferrers: [{ studentId: 's1', name: 'Asha Rao', referrals: 4, credits: 4 }],
    };
    case '/mentor-referrals/me': return { success: true, code: 'MNK7M2PXQ', link: 'https://learniq.example.com/register?mentorRef=MNK7M2PXQ', stats: { totalReferrals: 2, successful: 1, pending: 1 } };
    case '/mentor-referrals/me/referrals': return { success: true, page: 1, limit: 10, total: 2, referrals: [{ no: 2, name: 'Meera J.', standard: 8, registeredAt: iso(NOW - day), status: 'Pending', statusCode: 'PENDING', successfulAt: null }, { no: 1, name: 'Kabir P.', standard: 9, registeredAt: iso(NOW - 3 * day), status: 'Successful', statusCode: 'SUCCESSFUL', successfulAt: iso(NOW - 3 * day) }] };
    case '/student-transactions': return { success: true, items: transactions, pagination: { page: 1, limit: 10, total: 3, pages: 1 }, summary: { money: { totalPaid: 20, successfulCount: 2, pendingCount: 1, failedCount: 0, refundedAmount: 0, currency: 'INR' }, credits: { earned: 3, grantedByAdmin: 2, used: 1, balance: 4 } } };
    case '/olympiad/student/leaderboard/exams': return { success: true, standard: 10, standardLabel: 'Standard 10', exams: [{ id: 'E1', name: 'LearnIQ Test 24 Oct 2026', examDate: null, participants: 10 }] };
    case '/olympiad/student/leaderboard': return {
      success: true, standard: 10, standardLabel: 'Standard 10', exam: { id: 'E1', name: 'LearnIQ Test 24 Oct 2026', maxMarks: 60 }, participants: 10, podium: people.slice(0, 3),
      performance: { status: 'RANKED', rank: 3, participants: 10, ahead: 2, examMarks: 57, examMax: 60, examPct: 92, overallPct: 87 }, rows: people, pagination: { page: 1, limit: 20, total: 10, pages: 1 }, search: '', generatedAt: iso(NOW),
    };
    case '/interviews/results': return { success: true, released: false, announceAt: iso(NOW + day), announcePassed: false, announceText: 'Tomorrow, 6:00 PM IST', awaiting: [], results: [], pending: [], criteria: [], maxMarks: 50 };
    case '/interviews/teacher/directory': return {
      success: true, myActive: null, counts: { pending: 1, waitingApproval: 1, assigned: 0, active: 0, evaluationPending: 1, completed: 1 },
      rows: [dirRow('Tanuja Pawar', 'NONE'), dirRow('Asha Rao', 'REQUESTED'), dirRow('Ravi Kumar', 'EVALUATION_PENDING', { assignedTeacher: { _id: 'tX', name: 'Kruti Mam' } }), dirRow('Meera Shah', 'COMPLETED', { assignedTeacher: { _id: 'tX', name: 'Kruti Mam' }, evaluation: { state: 'SUBMITTED', totalMarks: 40, maxMarks: 50, percentage: 80 } })],
    };
    case '/interviews/admin/stats': return { success: true, stats: { eligibleStudents: 9, notRequested: 4, pending: 1, assigned: 1, waitingApproval: 1, active: 0, evaluationPending: 1, completed: 2, cancelled: 0, failed: 0, stale: 0, teachersTotal: 3, teachersAvailable: 2, settings: { requestsEnabled: true, resultsMode: 'schedule' } }, teachers: [{ _id: 't1', name: 'Kruti Mam', email: 'kruti@example.com', available: true, current: null, completed: 2 }] };
    case '/interviews/admin/list': return { success: true, interviews: [] };
    case '/interviews/admin/schedule': return { success: true, timezone: 'Asia/Kolkata', today: '2026-10-14', exams: [{ _id: 'e5', title: 'LearnIQ Practice Test – 5th Standard', standard: 5, schedule: null }], slots: [], submitted: [], teachers: [] };
    case '/interviews/admin/reminders': return { success: true, automated: false, provider: { whatsappConfigured: false, smsConfigured: false, activeChannel: 'whatsapp', leadMinutes: 60, voiceCalls: false }, counts: { PENDING: 0, SENDING: 0, SENT: 0, FAILED: 0, CANCELLED: 0, EXPIRED: 0 }, attention: [] };
    case '/olympiad/admin/events': return { success: true, events };
    case '/olympiad/admin/events/options': return { success: true, options: events, defaultEventId: 'evA' };
    case '/olympiad/admin/results': return {
      success: true, filters: {}, event: { _id: 'evB', name: 'LearnIQ Test 24 Oct', examDateIST: '24 Oct 2026', interviewDate: '1 Nov 2026', publication: 'unpublished', examCount: 1, standards: [8] }, scope: { label: 'All Standards', rankScope: 'event', rankScopeLabel: 'Overall event rank' },
      cards: { registered: 5, examsSubmitted: 2, interviewsCompleted: 1, resultsFinalized: 1, interviewsPending: 1, averageOverallPct: 90, highestOverallPct: 90 }, topRankers: { scope: 'event', label: 'Overall', rows: resultRows.slice(0, 1) }, rows: resultRows, pagination: { page: 1, limit: 25, total: 2, pages: 1 },
      notices: { pendingResults: 1, needsReview: 0, truncated: false, ranking: 'Ties share a rank.' }, rankedPopulation: 1, serverNow: iso(NOW),
    };
    case '/engineering/admin/overview': return { success: true, summary: engSummary, exam: { title: 'LearnIQ BE Engineering Mock Test 2026', endDateIST: '14 Oct 2026, 6:00 PM IST', durationMinutes: 45, isPublished: true, accessEnabled: true }, recentActivity: [] };
    default: return null;
  }
}
