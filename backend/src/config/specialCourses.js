/**
 * January 2027 Special Courses: two independent, one-time, fixed-duration courses (NOT part of the Monthly Subscription:
 * no recurring payment, no auto-renew, no exam credits, no exam / interview purchase).
 *
 * Everything that decides money, eligibility, dates or the WhatsApp group lives HERE on the server. The browser only ever receives
 * the public view (publicCourse) and never sends a price, standard or group link that the server trusts.
 *
 * Times are India Standard Time (Asia/Kolkata, UTC+05:30, no daylight saving) and are stored as explicit +05:30 instants.
 *
 * WhatsApp invitation links are NOT in this file (the repository is public). Each group names the environment variable that holds
 * its link (Render), and an administrator may replace it from Admin › Special Courses (stored in SpecialCourseSetting). A link is
 * only ever returned to a verified, enrolled student of that group - see services/specialCourseService.groupLink.
 *
 * Group allocation (inclusive ranges - every standard in between is included):
 *   Group A = Std 1, 2, 3, 4      (live classes Mon / Wed / Fri, 7:30 PM IST)
 *   Group B = Std 5, 6, 7, 8, 9   (live classes Tue / Thu / Sat, 7:30 PM IST)
 *   Std 10 and "Others" (99) are not eligible.
 */
const IST_OFFSET_MS = 330 * 60 * 1000;
const at = (s) => new Date(s);

const CLASS_TIME = '19:30';          // live class start, IST
const MEET_LINK_LEAD_MINUTES = 30;   // the teacher posts the Google Meet link in the WhatsApp group ~30 min before class (7:00 PM IST)
const ORDER_VALIDITY_MINUTES = 30;   // a Razorpay order may be paid for this long after the server created it (see the late-payment rule)

const range = (from, to) => { const out = []; for (let n = from; n <= to; n += 1) out.push(n); return out; };
const GROUP_STANDARDS = Object.freeze({ A: Object.freeze(range(1, 4)), B: Object.freeze(range(5, 9)) });
const ELIGIBLE_STANDARDS = Object.freeze([...GROUP_STANDARDS.A, ...GROUP_STANDARDS.B]);

const deepFreeze = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === 'object' && !Object.isFrozen(v)) deepFreeze(v); }); return Object.freeze(o); };

const COURSES = deepFreeze([
  {
    id: 'space-astronauts-jan-2027',
    code: 'SPACE',
    title: 'Introduction to Space and Astronauts',
    shortTitle: 'Space & Astronauts',
    description: 'Explore the fascinating world of space and astronomy through a beginner-friendly two-week learning programme. Learn about space, astronauts and space exploration through interactive live sessions, assessments and a one-to-one interview.',
    mrpPaise: 4900,
    pricePaise: 2900,
    offerLabel: 'NEW YEAR OFFER',
    currency: 'INR',
    registrationOpensAt: '2026-12-23T00:00:00.000+05:30',
    registrationClosesAt: '2027-01-03T23:59:59.999+05:30',
    startDate: '2027-01-04',
    endDate: '2027-01-17',
    weeks: [
      { week: 1, lecturesFrom: '2027-01-04', lecturesTo: '2027-01-09', test: { title: 'Test 1', date: '2027-01-10' } },
      { week: 2, lecturesFrom: '2027-01-11', lecturesTo: '2027-01-16', test: { title: 'Test 2', date: '2027-01-17' } },
    ],
    interviewDate: '2027-01-17',
    groups: {
      A: { name: 'LearnIQ - Space and Astronauts (1st to 4th)', days: 'Mon, Wed, Fri', lectures: ['2027-01-04', '2027-01-06', '2027-01-08', '2027-01-11', '2027-01-13', '2027-01-15'], linkEnv: 'SPECIAL_COURSE_SPACE_GROUP_A_URL' },
      B: { name: 'LearnIQ - Space and Astronauts (5th to 9th)', days: 'Tue, Thu, Sat', lectures: ['2027-01-05', '2027-01-07', '2027-01-09', '2027-01-12', '2027-01-14', '2027-01-16'], linkEnv: 'SPECIAL_COURSE_SPACE_GROUP_B_URL' },
    },
  },
  {
    id: 'ai-tools-jan-2027',
    code: 'AI',
    title: 'Artificial Intelligence and AI Tools',
    shortTitle: 'AI & AI Tools',
    description: 'Discover the fundamentals of Artificial Intelligence and explore beginner-friendly AI tools through a structured two-week learning programme. Understand how AI can support learning and creativity through live sessions, assessments and a one-to-one interview.',
    mrpPaise: 4900,
    pricePaise: 4900,
    offerLabel: '',
    currency: 'INR',
    registrationOpensAt: '2026-12-23T00:00:00.000+05:30',
    registrationClosesAt: '2027-01-17T23:59:59.999+05:30',
    startDate: '2027-01-18',
    endDate: '2027-01-31',
    weeks: [
      { week: 1, lecturesFrom: '2027-01-18', lecturesTo: '2027-01-23', test: { title: 'Test 1', date: '2027-01-24' } },
      { week: 2, lecturesFrom: '2027-01-25', lecturesTo: '2027-01-30', test: { title: 'Test 2', date: '2027-01-31' } },
    ],
    interviewDate: '2027-01-31',
    groups: {
      A: { name: 'LearnIQ - Artificial Intelligence (1st to 4th)', days: 'Mon, Wed, Fri', lectures: ['2027-01-18', '2027-01-20', '2027-01-22', '2027-01-25', '2027-01-27', '2027-01-29'], linkEnv: 'SPECIAL_COURSE_AI_GROUP_A_URL' },
      B: { name: 'LearnIQ - Artificial Intelligence (5th to 9th)', days: 'Tue, Thu, Sat', lectures: ['2027-01-19', '2027-01-21', '2027-01-23', '2027-01-26', '2027-01-28', '2027-01-30'], linkEnv: 'SPECIAL_COURSE_AI_GROUP_B_URL' },
    },
  },
]);

const HIGHLIGHTS = Object.freeze([
  '6 live lectures', '2 tests', '1 one-to-one interview', 'Two-week structured course', 'Dedicated WhatsApp learning group',
  'Live sessions at 7:30 PM IST', 'Sunday assessments',
]);

const COURSE_IDS = Object.freeze(COURSES.map((c) => c.id));
const courseById = (id) => (typeof id === 'string' ? COURSES.find((c) => c.id === id) || null : null);

/** Std 1-4 -> 'A', Std 5-9 -> 'B', anything else (10, 99 Others, missing, invalid) -> null. */
const groupForStandard = (standard) => {
  const n = typeof standard === 'string' && /^\d{1,2}$/.test(standard) ? Number(standard) : standard;
  if (!Number.isInteger(n)) return null;
  if (GROUP_STANDARDS.A.includes(n)) return 'A';
  if (GROUP_STANDARDS.B.includes(n)) return 'B';
  return null;
};
const isEligibleStandard = (standard) => groupForStandard(standard) !== null;
const groupLabel = (g) => (g === 'A' ? 'Group A (Std 1st to 4th)' : g === 'B' ? 'Group B (Std 5th to 9th)' : '');

/** WhatsApp invitation URL rule: https://chat.whatsapp.com/<invite code>[?query]. */
const WHATSAPP_URL_RE = /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}(\?[A-Za-z0-9=&._%-]{0,120})?$/;
const isWhatsAppGroupUrl = (v) => typeof v === 'string' && WHATSAPP_URL_RE.test(v.trim());

const istInstant = (ymd, hm = '00:00') => new Date(`${ymd}T${hm}:00.000+05:30`);

module.exports = {
  COURSES, COURSE_IDS, HIGHLIGHTS, GROUP_STANDARDS, ELIGIBLE_STANDARDS, CLASS_TIME, MEET_LINK_LEAD_MINUTES, ORDER_VALIDITY_MINUTES, IST_OFFSET_MS,
  courseById, groupForStandard, isEligibleStandard, groupLabel, isWhatsAppGroupUrl, istInstant, at,
};
