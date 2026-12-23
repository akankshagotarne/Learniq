process.env.OLYMPIAD_INTERVIEW_OPENS_AT = '2000-01-01T00:00:00+05:30'; process.env.OLYMPIAD_INTERVIEW_CLOSES_AT = '2099-01-01T00:00:00+05:30';
/**
 * January 2027 Special Courses.   node --test src/tests/specialCourses.test.js
 * Real routes, controllers and services; the collections are in-memory fakes with the same unique indexes as models/SpecialCourse.js.
 * Razorpay is a STUB (MOCKED): no real payment, test or live, is made by this file and nothing leaves the process.
 * The WhatsApp links used here are invented test values - the real invitation links are never in the repository.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const Module = require('module');
const crypto = require('crypto');
const express = require('express');

const LINKS = {
  SPECIAL_COURSE_SPACE_GROUP_A_URL: 'https://chat.whatsapp.com/TESTspaceGroupA000001',
  SPECIAL_COURSE_SPACE_GROUP_B_URL: 'https://chat.whatsapp.com/TESTspaceGroupB000002?s=sh&p=a&iam=2',
  SPECIAL_COURSE_AI_GROUP_A_URL: 'https://chat.whatsapp.com/TESTaiGroupA00000003',
  SPECIAL_COURSE_AI_GROUP_B_URL: 'https://chat.whatsapp.com/TESTaiGroupB00000004',
};
Object.assign(process.env, {
  JWT_SECRET: 'test-jwt-secret-value-for-special-courses-0123456789', NODE_ENV: 'test', CLIENT_URL: 'https://learniq.example.com',
  RAZORPAY_KEY_ID: 'rzp_test_abc123', RAZORPAY_KEY_SECRET: 'test_key_secret', RAZORPAY_WEBHOOK_SECRET: 'test_webhook_secret',
  ...LINKS,
});

const SRC = path.join(__dirname, '..');
const { createFakeDb } = require('./helpers/fakeDb');
const fake = createFakeDb();
const cfg = require('../config/specialCourses');

const IST = (s) => new Date(`${s}+05:30`);
const SPACE = 'space-astronauts-jan-2027';
const AI = 'ai-tools-jan-2027';

// ── configuration (no database) ──────────────────────────────────────────────────────────────────────────
test('C1: standards 1-4 are Group A and 5-9 are Group B (every standard in the range); 10, Others, missing and junk are not eligible', () => {
  for (const s of [1, 2, 3, 4]) assert.equal(cfg.groupForStandard(s), 'A', `Std ${s}`);
  for (const s of [5, 6, 7, 8, 9]) assert.equal(cfg.groupForStandard(s), 'B', `Std ${s}`);
  for (const s of [0, 10, 11, 99, null, undefined, '', 'abc', 4.5, -1, '5a']) assert.equal(cfg.groupForStandard(s), null, `Std ${s}`);
  assert.equal(cfg.groupForStandard('7'), 'B');
  assert.deepEqual(cfg.ELIGIBLE_STANDARDS, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('C2: prices are server config in paise - Space ₹49 -> ₹29 (NEW YEAR OFFER, save ₹20), AI ₹49 with no discount', () => {
  const space = cfg.courseById(SPACE); const ai = cfg.courseById(AI);
  assert.equal(space.mrpPaise, 4900); assert.equal(space.pricePaise, 2900); assert.equal(space.offerLabel, 'NEW YEAR OFFER');
  assert.equal(ai.mrpPaise, 4900); assert.equal(ai.pricePaise, 4900);
  assert.ok(Object.isFrozen(space) && Object.isFrozen(space.groups.A.lectures), 'config cannot be mutated at runtime');
  const svc = require('../services/specialCourseService');
  const pubSpace = JSON.parse(JSON.stringify(require('../services/specialCourseService').effective(space)));
  assert.equal(pubSpace.pricePaise, 2900);
  const view = (c) => svcPublic(svc, c);
  assert.deepEqual(view(space), { price: 29, mrp: 49, discount: 20, offerLabel: 'NEW YEAR OFFER' });
  assert.deepEqual(view(ai), { price: 49, mrp: 49, discount: 0, offerLabel: '' });
});
const svcPublic = (svc, base) => { const c = svc.effective(base); return { price: c.pricePaise / 100, mrp: c.mrpPaise / 100, discount: (c.mrpPaise - c.pricePaise) / 100, offerLabel: c.offerLabel }; };

test('C3: the timetable - Group A Mon/Wed/Fri, Group B Tue/Thu/Sat, tests on Sundays, final test + interview on the last day', () => {
  const wd = (ymd) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short' }).format(IST(`${ymd}T12:00:00`));
  const expect = {
    [SPACE]: { A: ['2027-01-04', '2027-01-06', '2027-01-08', '2027-01-11', '2027-01-13', '2027-01-15'], B: ['2027-01-05', '2027-01-07', '2027-01-09', '2027-01-12', '2027-01-14', '2027-01-16'], tests: ['2027-01-10', '2027-01-17'], start: '2027-01-04', end: '2027-01-17' },
    [AI]: { A: ['2027-01-18', '2027-01-20', '2027-01-22', '2027-01-25', '2027-01-27', '2027-01-29'], B: ['2027-01-19', '2027-01-21', '2027-01-23', '2027-01-26', '2027-01-28', '2027-01-30'], tests: ['2027-01-24', '2027-01-31'], start: '2027-01-18', end: '2027-01-31' },
  };
  for (const [id, e] of Object.entries(expect)) {
    const c = cfg.courseById(id);
    assert.deepEqual([...c.groups.A.lectures], e.A); assert.deepEqual([...c.groups.B.lectures], e.B);
    assert.deepEqual(c.groups.A.lectures.map(wd), ['Mon', 'Wed', 'Fri', 'Mon', 'Wed', 'Fri']);
    assert.deepEqual(c.groups.B.lectures.map(wd), ['Tue', 'Thu', 'Sat', 'Tue', 'Thu', 'Sat']);
    assert.deepEqual(c.weeks.map((w) => w.test.date), e.tests);
    assert.deepEqual(e.tests.map(wd), ['Sun', 'Sun']);
    assert.equal(c.interviewDate, e.tests[1]);
    assert.equal(c.startDate, e.start); assert.equal(c.endDate, e.end);
  }
});

test('C4: registration windows in IST - Space 23 Dec 2026 00:00 to 3 Jan 2027 23:59:59, AI to 17 Jan 2027 23:59:59', () => {
  const svc = require('../services/specialCourseService');
  const space = svc.effective(cfg.courseById(SPACE)); const ai = svc.effective(cfg.courseById(AI));
  assert.equal(svc.registrationState(space, IST('2026-12-22T23:59:59.999')), 'not_open');
  assert.equal(svc.registrationState(space, IST('2026-12-23T00:00:00')), 'open');
  assert.equal(svc.registrationState(space, IST('2027-01-03T23:59:59')), 'open');
  assert.equal(svc.registrationState(space, IST('2027-01-03T23:59:59.999')), 'open');
  assert.equal(svc.registrationState(space, IST('2027-01-04T00:00:00')), 'closed');
  assert.equal(svc.registrationState(space, new Date('2027-01-03T18:29:59Z')), 'open', 'UTC instant just before the IST deadline');
  assert.equal(svc.registrationState(space, new Date('2027-01-03T18:30:00Z')), 'closed', 'UTC instant at the IST deadline');
  assert.equal(svc.registrationState(ai, IST('2027-01-17T23:59:59')), 'open');
  assert.equal(svc.registrationState(ai, IST('2027-01-18T00:00:00')), 'closed');
  assert.equal(svc.registrationState({ ...space, isAvailable: false }, IST('2026-12-25T10:00:00')), 'unavailable');
  assert.equal(svc.coursePhase(space, IST('2027-01-03T23:59:59')), 'upcoming');
  assert.equal(svc.coursePhase(space, IST('2027-01-04T00:00:00')), 'ongoing');
  assert.equal(svc.coursePhase(space, IST('2027-01-17T23:59:59')), 'ongoing');
  assert.equal(svc.coursePhase(space, IST('2027-01-18T00:00:00')), 'completed');
});

test('C5: WhatsApp link validation accepts only chat.whatsapp.com invitations', () => {
  for (const ok of ['https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrSt01', 'https://chat.whatsapp.com/ZyXwVuTsRqPoNmLkJiHg23?s=sh&p=a&iam=2']) assert.equal(cfg.isWhatsAppGroupUrl(ok), true, ok);
  for (const bad of ['http://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrSt01', 'https://chat.whatsapp.com.evil.io/AbCdEfGhIjKlMn', 'https://wa.me/919999999999', 'javascript:alert(1)', 'https://chat.whatsapp.com/abc', '', null, 'https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrSt01/../x']) assert.equal(cfg.isWhatsAppGroupUrl(bad), false, String(bad));
});

test('C7: an administrator\'s closing time without seconds means the end of that minute (11:59 PM -> 23:59:59.999 IST)', () => {
  const svc = require('../services/specialCourseService');
  assert.equal(svc.parseIstDateTime('2027-01-03T23:59', { endOfMinute: true }).toISOString(), '2027-01-03T18:29:59.999Z');
  assert.equal(svc.parseIstDateTime('2026-12-23T00:00').toISOString(), '2026-12-22T18:30:00.000Z');
  for (const bad of ['2027-02-30T10:00', '2027-01-03 23:59', '2027-01-03T24:00', 'tomorrow', null]) assert.equal(svc.parseIstDateTime(bad), null, String(bad));
});

test('C6: the repository does not contain the real WhatsApp invitation links (compared by SHA-256, so this test does not contain them either)', () => {
  const fs = require('fs');
  const REAL = new Set([
    '2f6ce55b4d8cd28489c89bd8babcbd959f0cbbd88558c649f3cc1ce2408cb0fb', '5de7e432364f48c29e9313e2f15bb4a1d3b376c5d712b98ac482bc9ad0f0f5e0',
    '7680385a337076ab6a09ad796f2e3b5bdbbe1dc45a53eced0ad0588d28568008', 'a1827a1a7aa791ba6de1e7d99b98167ecb1b8b1bf1346e332ab225ebc3ce3b5d',
  ]);
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (['node_modules', '.git', 'dist'].includes(d.name) ? [] : d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
  const root = path.join(SRC, '..', '..');
  const files = ['backend', 'frontend', 'docs'].map((d) => path.join(root, d)).filter((d) => fs.existsSync(d)).flatMap(walk).filter((f) => /\.(js|cjs|mjs|ts|tsx|json|md|html|txt|example)$/.test(f) || /\.env\.example$/.test(f));
  let scanned = 0;
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/[A-Za-z0-9]{22}/g)) {
      scanned += 1;
      assert.ok(!REAL.has(crypto.createHash('sha256').update(m[0]).digest('hex')), `${path.relative(root, f)} contains a real invitation link`);
    }
  }
  assert.ok(scanned > 0);
});

// ── integration harness ──────────────────────────────────────────────────────────────────────────────────
const rz = { orders: [], payments: {}, captures: [], failCreate: false };
const razorpayClient = {
  orders: {
    create: async (o) => { if (rz.failCreate) throw Object.assign(new Error('x'), { error: { description: 'gateway down' } }); rz.orders.push(o); return { id: `order_sc${String(rz.orders.length).padStart(4, '0')}`, amount: o.amount, currency: o.currency, receipt: o.receipt }; },
    fetchPayments: async (orderId) => ({ items: Object.values(rz.payments).filter((p) => p.order_id === orderId) }),
  },
  payments: {
    fetch: async (id) => { if (!rz.payments[id]) throw Object.assign(new Error('nf'), { error: { description: 'not found' } }); return rz.payments[id]; },
    capture: async (id) => { rz.captures.push(id); rz.payments[id] = { ...rz.payments[id], status: 'captured' }; return rz.payments[id]; },
  },
};
const overrides = {
  [path.join(SRC, 'models', 'SpecialCourse.js')]: fake.specialCourseModels,
  [path.join(SRC, 'models', 'Referral.js')]: fake.referralModels,
  [path.join(SRC, 'models', 'Subscription.js')]: fake.subscriptionModels,
  [path.join(SRC, 'models', 'OlympiadEvent.js')]: { OlympiadEvent: fake.OlympiadEvent },
  [path.join(SRC, 'models', 'OlympiadExamAudit.js')]: { OlympiadExamAudit: fake.OlympiadExamAudit },
  [path.join(SRC, 'models', 'ExamAccess.js')]: fake.examAccessModels,
  [path.join(SRC, 'models', 'AuthSession.js')]: fake.authSessionModels,
  [path.join(SRC, 'models', 'User.js')]: fake.User,
  [path.join(SRC, 'models', 'Olympiad.js')]: { OlympiadExam: fake.OlympiadExam, OlympiadQuestion: fake.OlympiadQuestion, OlympiadPayment: fake.OlympiadPayment, OlympiadAttempt: fake.OlympiadAttempt },
  [path.join(SRC, 'models', 'Certificate.js')]: { Certificate: fake.Certificate, Counter: fake.Counter },
  [path.join(SRC, 'models', 'TeacherInterview.js')]: fake.interviewModels,
  [path.join(SRC, 'models', 'InterviewSchedule.js')]: fake.scheduleModels,
  [path.join(SRC, 'models', 'Proctoring.js')]: fake.proctoringModels,
  [path.join(SRC, 'models', 'Engineering.js')]: fake.engineeringModels,
  [path.join(SRC, 'models', 'Course.js')]: fake.Course,
  [path.join(SRC, 'models', 'Lecture.js')]: fake.Lecture,
  [path.join(SRC, 'models', 'Note.js')]: fake.Note,
  [path.join(SRC, 'models', 'LiveSession.js')]: { LiveSession: fake.LiveSession },
  [path.join(SRC, 'models', 'Exam.js')]: { Exam: fake.Exam },
  [path.join(SRC, 'models', 'Quiz.js')]: { Quiz: fake.Quiz },
  [path.join(SRC, 'models', 'Assignment.js')]: { Assignment: fake.Assignment },
  [path.join(SRC, 'models', 'index.js')]: { Notification: fake.Notification, Payment: fake.Payment, Enrollment: fake.Enrollment },
  [path.join(SRC, 'services', 'razorpayClient.js')]: {
    getRazorpayInstance: () => razorpayClient, getRazorpayKeyId: () => process.env.RAZORPAY_KEY_ID, getRazorpayStatus: () => ({ configured: true, mode: 'test' }),
    isValidPaymentSignature: () => false, isRazorpayConfigured: () => true,
  },
};
const originalLoad = Module._load;
Module._load = function patched(request, parent, isMain) {
  let resolved; try { resolved = Module._resolveFilename(request, parent, isMain); } catch (e) { return originalLoad.apply(this, arguments); }
  return overrides[resolved] || originalLoad.apply(this, arguments);
};
test.after(() => { Module._load = originalLoad; });

const identity = require('../services/identity');
const decorate = (doc) => {
  if (!doc || doc.comparePassword) return doc;
  Object.defineProperty(doc, 'comparePassword', { value: async (p) => p === doc.password, enumerable: false, configurable: true });
  Object.defineProperty(doc, 'toJSON', { value() { const { password, ...rest } = this; return rest; }, enumerable: false, configurable: true });
  return doc;
};
const wrapQ = (q) => { const then = q.then.bind(q); q.then = (res, rej) => then((d) => res(Array.isArray(d) ? d.map(decorate) : decorate(d)), rej); return q; };
for (const m of ['findOne', 'find']) { const raw = fake.User[m].bind(fake.User); fake.User[m] = (f) => wrapQ(raw(f)); }
const rawFindById = fake.User.findById.bind(fake.User);
fake.User.findById = (id) => wrapQ(rawFindById(id));
const rawCreate = fake.User.create.bind(fake.User);
fake.User.create = async (data) => { const n = identity.normalizePhone(data.phone); return decorate(await rawCreate({ ...data, ...(data.phoneNormalized === undefined && n.valid ? { phoneNormalized: n.e164 } : {}) })); };

const svc = require('../services/specialCourseService');
let server; let BASE; let seq = 0;
const logs = [];
const call = async (method, url, { token, body, headers, raw } = {}) => {
  const res = await fetch(`${BASE}${url}`, { method, headers: { ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(headers || {}) }, body: raw !== undefined ? raw : (body !== undefined ? JSON.stringify(body) : undefined) });
  const buf = Buffer.from(await res.arrayBuffer()); const text = buf.toString('utf8'); let json; try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
  return { status: res.status, body: json, text, buf, headers: res.headers };
};
const mkUser = async (standard = 5, role = 'student') => {
  seq += 1;
  const user = await fake.User.create({ name: `Student ${seq}`, email: `spc${seq}@example.com`, phone: `98200${String(seq).padStart(5, '0')}`, password: 'password123', role, isActive: true, isApproved: true, currentStandard: role === 'student' ? standard : undefined });
  return { user, token: fake.sessionToken(user), id: String(user._id) };
};
const hmac = (secret, payload) => crypto.createHmac('sha256', secret).update(payload).digest('hex');
let paySeq = 0;
const gatewayPayment = (over = {}) => { paySeq += 1; const id = `pay_sc${String(paySeq).padStart(5, '0')}`; rz.payments[id] = { id, amount: 2900, currency: 'INR', status: 'captured', method: 'upi', created_at: Math.floor(Date.now() / 1000), ...over }; return id; };
const order = (stu, body = { courseId: SPACE }) => call('POST', '/api/special-courses/order', { token: stu.token, body });
const verifyOrder = (stu, orderId, over = {}) => {
  const pid = over.pid || gatewayPayment({ order_id: orderId, amount: over.amount || (fake.SpecialCoursePayment.docs.find((r) => r.razorpayOrderId === orderId) || {}).amountPaise || 2900 });
  return call('POST', '/api/special-courses/verify', { token: stu.token, body: { razorpay_order_id: orderId, razorpay_payment_id: pid, razorpay_signature: hmac('test_key_secret', `${orderId}|${pid}`), ...over.body } });
};
const buy = async (stu, courseId = SPACE) => { const o = await order(stu, { courseId }); assert.equal(o.status, 200, o.text); const v = await verifyOrder(stu, o.body.orderId); assert.equal(v.status, 200, v.text); return { o, v }; };
const webhook = (event, payload, { secret = 'test_webhook_secret' } = {}) => {
  const raw = JSON.stringify({ event, payload });
  return call('POST', '/api/payments/razorpay/webhook', { raw, headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': hmac(secret, raw) } });
};
const enrolmentsOf = (stu) => fake.SpecialCourseEnrollment.docs.filter((e) => String(e.student) === stu.id);
const rowsOf = (stu) => fake.SpecialCoursePayment.docs.filter((p) => String(p.student) === stu.id);
const notesOf = (stu) => fake.Notification.docs.filter((n) => String(n.recipient) === stu.id);
/** registration windows wide open, so the API tests do not depend on today's date (the real windows are tested in C4 / D*) */
const openWindows = async () => {
  for (const id of [SPACE, AI]) {
    await fake.SpecialCourseSetting.findOneAndUpdate({ course: id }, { $set: { registrationOpensAt: new Date('2000-01-01T00:00:00Z'), registrationClosesAt: new Date('2099-01-01T00:00:00Z') }, $unset: { isAvailable: 1, pricePaise: 1, mrpPaise: 1, groupUrls: 1 } }, { upsert: true, new: true });
  }
};
const setting = (id, fields) => fake.SpecialCourseSetting.findOneAndUpdate({ course: id }, { $set: fields }, { upsert: true, new: true });

test.before(async () => {
  for (const k of ['log', 'error', 'warn', 'info']) { const orig = console[k]; console[k] = (...a) => { logs.push(a.map(String).join(' ')); if (process.env.SPC_TEST_VERBOSE) orig(...a); }; }
  const app = express(); app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
  app.use('/api/auth', require('../routes/auth'));
  app.use('/api/student-transactions', require('../routes/studentTransactions'));
  app.use('/api/subscriptions', require('../routes/subscriptions'));
  app.use('/api/special-courses', require('../routes/specialCourses'));
  app.post('/api/payments/razorpay/webhook', require('../controllers/olympiadController').razorpayWebhook);
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  BASE = `http://127.0.0.1:${server.address().port}`;
  await openWindows();
});
test.after(() => new Promise((r) => (server ? server.close(r) : r())));
test.beforeEach(openWindows);

// ── listing ──────────────────────────────────────────────────────────────────────────────────────────────
test('L1: the public list works without login and never contains an invitation link', async () => {
  const r = await call('GET', '/api/special-courses');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.courses.length, 2);
  const space = r.body.courses.find((c) => c.id === SPACE);
  assert.equal(space.price, 29); assert.equal(space.mrp, 49); assert.equal(space.discount, 20); assert.equal(space.offerLabel, 'NEW YEAR OFFER');
  assert.equal(space.oneTime, true);
  assert.equal(space.schedule.groups.length, 2);
  assert.equal(space.eligibility, null); assert.equal(space.enrollment, null);
  assert.ok(!/chat\.whatsapp\.com/i.test(r.text), 'no invitation link in the public list');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const d = await call('GET', `/api/special-courses/${AI}`);
  assert.equal(d.status, 200); assert.equal(d.body.course.price, 49); assert.equal(d.body.course.discount, 0); assert.equal(d.body.course.offerLabel, '');
  assert.ok(!/chat\.whatsapp\.com/i.test(d.text));
  assert.equal((await call('GET', '/api/special-courses/not-a-course')).status, 404);
});

test('L2: a signed-in student sees their own eligibility from the REGISTERED standard', async () => {
  for (const [std, eligible, group] of [[1, true, 'A'], [4, true, 'A'], [5, true, 'B'], [9, true, 'B'], [10, false, undefined], [99, false, undefined], [null, false, undefined]]) {
    const stu = await mkUser(std);
    const r = await call('GET', '/api/special-courses', { token: stu.token });
    const e = r.body.courses[0].eligibility;
    assert.equal(e.eligible, eligible, `Std ${std}`); assert.equal(e.group, group);
    if (!eligible) assert.ok(e.reason && e.code);
  }
});

// ── orders ───────────────────────────────────────────────────────────────────────────────────────────────
test('O1: the order amount and standard come from the server; anything the browser sends is ignored', async () => {
  const stu = await mkUser(3);
  const r = await order(stu, { courseId: SPACE, amount: 1, price: 1, standard: 9, group: 'B', currency: 'USD' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.amount, 2900); assert.equal(r.body.currency, 'INR'); assert.equal(r.body.standard, 3); assert.equal(r.body.group, 'A');
  assert.ok(r.body.orderId.startsWith('order_')); assert.equal(r.body.keyId, 'rzp_test_abc123');
  assert.ok(r.body.timeoutSeconds > 1700 && r.body.timeoutSeconds <= 1800, 'checkout closes when the order validity ends');
  const sent = rz.orders[rz.orders.length - 1];
  assert.equal(sent.amount, 2900); assert.equal(sent.notes.purpose, 'special_course'); assert.equal(sent.notes.standard, '3');
  assert.ok(!/chat\.whatsapp\.com/i.test(r.text));
  const ai = await order(stu, { courseId: AI });
  assert.equal(ai.body.amount, 4900);
});

test('O2: ineligible or missing standards, unknown courses, teachers and anonymous users cannot order', async () => {
  const s10 = await mkUser(10); const r10 = await order(s10);
  assert.equal(r10.status, 403); assert.equal(r10.body.code, 'STANDARD_NOT_ELIGIBLE');
  const s99 = await mkUser(99); assert.equal((await order(s99)).body.code, 'STANDARD_NOT_ELIGIBLE');
  const sNone = await mkUser(null); const rn = await order(sNone);
  assert.equal(rn.status, 400); assert.equal(rn.body.code, 'STANDARD_REQUIRED');
  const ok = await mkUser(5);
  assert.equal((await order(ok, { courseId: 'nope' })).status, 404);
  assert.equal((await order(ok, {})).status, 404);
  const teacher = await mkUser(null, 'teacher');
  assert.equal((await order(teacher)).status, 403);
  assert.equal((await call('POST', '/api/special-courses/order', { body: { courseId: SPACE } })).status, 401);
  assert.equal(rowsOf(s10).length + rowsOf(sNone).length, 0, 'no order row for a refused order');
});

test('O3: registration not open / closed / course switched off are refused on the server', async () => {
  const stu = await mkUser(6);
  await setting(SPACE, { registrationOpensAt: new Date(Date.now() + 86400e3), registrationClosesAt: new Date(Date.now() + 2 * 86400e3) });
  assert.equal((await order(stu)).body.code, 'REGISTRATION_NOT_OPEN');
  await setting(SPACE, { registrationOpensAt: new Date(Date.now() - 2 * 86400e3), registrationClosesAt: new Date(Date.now() - 1000) });
  const closed = await order(stu);
  assert.equal(closed.status, 403); assert.equal(closed.body.code, 'REGISTRATION_CLOSED'); assert.match(closed.body.message, /IST/);
  await openWindows(); await setting(SPACE, { isAvailable: false });
  assert.equal((await order(stu)).body.code, 'COURSE_UNAVAILABLE');
  const list = await call('GET', '/api/special-courses', { token: stu.token });
  assert.equal(list.body.courses.find((c) => c.id === SPACE).registration.state, 'unavailable');
});

test('O4: a second click re-uses the open order; a gateway failure leaves no order row', async () => {
  const stu = await mkUser(2);
  const a = await order(stu); const b = await order(stu);
  assert.equal(a.body.orderId, b.body.orderId);
  assert.equal(rowsOf(stu).length, 1);
  const other = await mkUser(8);
  rz.failCreate = true;
  const f = await order(other);
  rz.failCreate = false;
  assert.equal(f.status, 502); assert.equal(rowsOf(other).length, 0);
});

// ── verification ─────────────────────────────────────────────────────────────────────────────────────────
test('V1: a verified payment enrols the student once, with group, receipt and notifications', async () => {
  const stu = await mkUser(7);
  const { v } = await buy(stu);
  assert.equal(v.body.outcome, 'enrolled');
  const e = v.body.enrollment;
  assert.equal(e.group.key, 'B'); assert.equal(e.group.name, 'LearnIQ - Space and Astronauts (5th to 9th)'); assert.equal(e.standard, 7);
  assert.equal(e.whatsapp.available, true);
  assert.equal(e.mandatoryNotice.title, 'Important: Joining the WhatsApp Group Is Mandatory!');
  assert.match(e.mandatoryNotice.text, /30 minutes before the class begins/);
  assert.equal(e.schedule.myLectures.length, 6); assert.equal(e.schedule.myLectures[0].date, '2027-01-05');
  assert.ok(!/chat\.whatsapp\.com/i.test(v.text), 'verify does not return the link itself');
  assert.equal(enrolmentsOf(stu).length, 1);
  const row = rowsOf(stu)[0];
  assert.equal(row.status, 'paid'); assert.match(row.receiptNumber, /^LIQ-SC-\d{4}-\d{6}$/); assert.equal(row.verifiedVia, 'checkout');
  const titles = notesOf(stu).map((n) => n.title);
  assert.deepEqual(titles.sort(), ['Join your WhatsApp group now (mandatory)', 'Payment successful', "🎉 You're enrolled: Space & Astronauts"].sort());
  // again: no second enrolment, no second notification
  const again = await call('POST', '/api/special-courses/verify', { token: stu.token, body: { razorpay_order_id: row.razorpayOrderId, razorpay_payment_id: row.razorpayPaymentId, razorpay_signature: hmac('test_key_secret', `${row.razorpayOrderId}|${row.razorpayPaymentId}`) } });
  assert.equal(again.status, 200); assert.equal(again.body.duplicate, true);
  assert.equal(enrolmentsOf(stu).length, 1); assert.equal(notesOf(stu).length, 3);
  // ordering again is refused
  const o = await order(stu);
  assert.equal(o.status, 409); assert.equal(o.body.code, 'ALREADY_ENROLLED'); assert.equal(o.body.message, 'You are already enrolled in this course.');
});

test('V2: bad signature, wrong amount, another order\'s payment, an uncaptured payment and another student\'s order are refused', async () => {
  const stu = await mkUser(4);
  const o = await order(stu);
  const pid = gatewayPayment({ order_id: o.body.orderId });
  const badSig = await call('POST', '/api/special-courses/verify', { token: stu.token, body: { razorpay_order_id: o.body.orderId, razorpay_payment_id: pid, razorpay_signature: hmac('wrong', `${o.body.orderId}|${pid}`) } });
  assert.equal(badSig.status, 400); assert.equal(badSig.body.code, 'VERIFICATION_FAILED');
  const cheap = await verifyOrder(stu, o.body.orderId, { pid: gatewayPayment({ order_id: o.body.orderId, amount: 100 }) });
  assert.equal(cheap.status, 400); assert.equal(cheap.body.code, 'AMOUNT_MISMATCH');
  const foreign = await verifyOrder(stu, o.body.orderId, { pid: gatewayPayment({ order_id: 'order_someoneElse1' }) });
  assert.equal(foreign.status, 400);
  const failed = await verifyOrder(stu, o.body.orderId, { pid: gatewayPayment({ order_id: o.body.orderId, status: 'failed' }) });
  assert.equal(failed.status, 402);
  const thief = await mkUser(4);
  const stolen = await verifyOrder(thief, o.body.orderId);
  assert.equal(stolen.status, 404);
  assert.equal(enrolmentsOf(stu).length + enrolmentsOf(thief).length, 0);
  const missing = await call('POST', '/api/special-courses/verify', { token: stu.token, body: { razorpay_order_id: o.body.orderId } });
  assert.equal(missing.status, 400);
  // the same order can still be paid properly afterwards (retry)
  const ok = await verifyOrder(stu, o.body.orderId);
  assert.equal(ok.status, 200, ok.text); assert.equal(ok.body.outcome, 'enrolled');
});

test('V3: an authorised-only payment is captured by the server before enrolment', async () => {
  const stu = await mkUser(1);
  const o = await order(stu);
  const pid = gatewayPayment({ order_id: o.body.orderId, status: 'authorized' });
  const v = await verifyOrder(stu, o.body.orderId, { pid });
  assert.equal(v.status, 200, v.text); assert.ok(rz.captures.includes(pid));
  assert.equal(enrolmentsOf(stu)[0].group, 'A');
});

test('V4: verify + webhook + webhook + reconcile at the same moment create ONE enrolment, ONE receipt, notifications once', async () => {
  const stu = await mkUser(9);
  const o = await order(stu, { courseId: AI });
  const pid = gatewayPayment({ order_id: o.body.orderId, amount: 4900 });
  const entity = { ...rz.payments[pid] };
  const row = rowsOf(stu)[0];
  const results = await Promise.all([
    verifyOrder(stu, o.body.orderId, { pid }),
    webhook('payment.captured', { payment: { entity } }),
    webhook('order.paid', { payment: { entity }, order: { entity: { id: o.body.orderId } } }),
    svc.reconcile(row),
    verifyOrder(stu, o.body.orderId, { pid }),
  ]);
  assert.ok(results.slice(0, 3).every((r) => r.status === 200), JSON.stringify(results.slice(0, 3).map((r) => r.text)));
  assert.equal(enrolmentsOf(stu).length, 1);
  const rows = rowsOf(stu);
  assert.equal(rows.length, 1); assert.equal(rows[0].status, 'paid'); assert.ok(rows[0].receiptNumber);
  assert.equal(notesOf(stu).length, 3);
  assert.equal(fake.SpecialCourseNotice.docs.filter((n) => String(n.student) === stu.id).length, 3);
});

test('V5: the webhook alone enrols (student closed the tab); payment.failed marks the order failed and a retry works', async () => {
  const stu = await mkUser(5);
  const o = await order(stu);
  const failedPid = gatewayPayment({ order_id: o.body.orderId, status: 'failed' });
  const f = await webhook('payment.failed', { payment: { entity: { ...rz.payments[failedPid], error_description: 'Card declined' } } });
  assert.equal(f.status, 200);
  assert.equal(rowsOf(stu)[0].status, 'failed');
  const st = await call('GET', `/api/special-courses/orders/${o.body.orderId}/status`, { token: stu.token });
  assert.equal(st.body.outcome, 'failed'); assert.equal(st.body.message, 'Payment unsuccessful.'); assert.equal(st.body.enrollment, null);
  // a fresh order (the failed one is not re-used) paid by webhook only
  const o2 = await order(stu);
  assert.notEqual(o2.body.orderId, o.body.orderId);
  const pid = gatewayPayment({ order_id: o2.body.orderId });
  const w = await webhook('payment.captured', { payment: { entity: rz.payments[pid] } });
  assert.equal(w.status, 200);
  assert.equal(enrolmentsOf(stu).length, 1);
  const st2 = await call('GET', `/api/special-courses/orders/${o2.body.orderId}/status`, { token: stu.token });
  assert.equal(st2.body.outcome, 'enrolled'); assert.equal(st2.body.enrollment.group.key, 'B');
  // a webhook with a bad signature changes nothing
  const bad = await webhook('payment.captured', { payment: { entity: rz.payments[pid] } }, { secret: 'nope' });
  assert.equal(bad.status, 400);
});

test('V6: a pending order is reconciled with Razorpay when the success screen polls (lost webhook + failed verify)', async () => {
  const stu = await mkUser(8);
  const o = await order(stu);
  gatewayPayment({ order_id: o.body.orderId });
  const row = fake.SpecialCoursePayment.docs.find((r) => r.razorpayOrderId === o.body.orderId);
  row.createdAt = new Date(Date.now() - 60e3); // older than 15 s
  const st = await call('GET', `/api/special-courses/orders/${o.body.orderId}/status`, { token: stu.token });
  assert.equal(st.status, 200, st.text); assert.equal(st.body.outcome, 'enrolled');
  assert.equal(rowsOf(stu)[0].verifiedVia, 'reconcile');
  const other = await mkUser(8);
  assert.equal((await call('GET', `/api/special-courses/orders/${o.body.orderId}/status`, { token: other.token })).status, 404);
});

// ── deadlines and late payments ─────────────────────────────────────────────────────────────────────────
test('D1: a payment made after the order expired AND after registration closed never enrols (refund due); a delayed webhook is judged by when the payment was made', async () => {
  const stu = await mkUser(3);
  const o = await order(stu);
  const row = fake.SpecialCoursePayment.docs.find((r) => r.razorpayOrderId === o.body.orderId);
  // registration closed 10 minutes ago; the order expired 5 minutes ago; the payment was made 1 minute ago
  await setting(SPACE, { registrationClosesAt: new Date(Date.now() - 10 * 60e3) });
  row.orderExpiresAt = new Date(Date.now() - 5 * 60e3);
  const late = gatewayPayment({ order_id: o.body.orderId, created_at: Math.floor((Date.now() - 60e3) / 1000) });
  const v = await verifyOrder(stu, o.body.orderId, { pid: late });
  assert.equal(v.status, 200, v.text); assert.equal(v.body.outcome, 'refund_due');
  assert.equal(enrolmentsOf(stu).length, 0);
  assert.equal(rowsOf(stu)[0].status, 'refund_due'); assert.equal(rowsOf(stu)[0].refundReason, 'LATE_PAYMENT');
  assert.ok(notesOf(stu).some((n) => n.title === 'Registration had closed'));
  // the same, only authorised: it is NOT captured (the bank releases it)
  const stu2 = await mkUser(3); await openWindows();
  const o2 = await order(stu2);
  await setting(SPACE, { registrationClosesAt: new Date(Date.now() - 10 * 60e3) });
  fake.SpecialCoursePayment.docs.find((r) => r.razorpayOrderId === o2.body.orderId).orderExpiresAt = new Date(Date.now() - 5 * 60e3);
  const auth = gatewayPayment({ order_id: o2.body.orderId, status: 'authorized', created_at: Math.floor((Date.now() - 60e3) / 1000) });
  const v2 = await verifyOrder(stu2, o2.body.orderId, { pid: auth });
  assert.equal(v2.status, 409); assert.equal(v2.body.code, 'REGISTRATION_CLOSED');
  assert.ok(!rz.captures.includes(auth)); assert.equal(enrolmentsOf(stu2).length, 0);
});

test('D2: an order created before the deadline and paid within its 30-minute validity is honoured after the deadline (also via a late webhook)', async () => {
  const stu = await mkUser(6);
  const o = await order(stu, { courseId: AI });
  await setting(AI, { registrationClosesAt: new Date(Date.now() - 2 * 60e3) });   // closed 2 minutes ago, the order is still valid
  const pid = gatewayPayment({ order_id: o.body.orderId, amount: 4900 });
  const v = await verifyOrder(stu, o.body.orderId, { pid });
  assert.equal(v.status, 200, v.text); assert.equal(v.body.outcome, 'enrolled');
  // a webhook delivered "days later" for a payment MADE before the deadline still enrols
  await openWindows();
  const stu2 = await mkUser(2);
  const o2 = await order(stu2, { courseId: AI });
  const madeInTime = gatewayPayment({ order_id: o2.body.orderId, amount: 4900, created_at: Math.floor((Date.now() - 60e3) / 1000) });
  await setting(AI, { registrationClosesAt: new Date(Date.now() - 30e3) });
  fake.SpecialCoursePayment.docs.find((r) => r.razorpayOrderId === o2.body.orderId).orderExpiresAt = new Date(Date.now() - 20e3); // the order has expired by the time the webhook arrives
  const w = await webhook('payment.captured', { payment: { entity: rz.payments[madeInTime] } });
  assert.equal(w.status, 200);
  assert.equal(enrolmentsOf(stu2).length, 1, 'judged by when the payment was made, not when the webhook arrived');
});

test('D3: the late-payment rule itself', () => {
  const c = { closesAt: IST('2027-01-03T23:59:59.999') };
  const row = { orderExpiresAt: IST('2027-01-04T00:25:00') };    // order created 3 Jan 11:55 PM IST
  assert.equal(svc.isLate(row, c, IST('2027-01-03T23:58:00')), false);
  assert.equal(svc.isLate(row, c, IST('2027-01-04T00:10:00')), false, 'within the order validity');
  assert.equal(svc.isLate(row, c, IST('2027-01-04T00:25:01')), true, 'after the order validity and after the deadline');
  assert.equal(svc.isLate({ orderExpiresAt: IST('2026-12-30T10:00:00') }, c, IST('2027-01-02T10:00:00')), false, 'an expired order paid while registration is open is fine');
});

test('D4: a second, separate payment for a course already owned never creates a second enrolment (refund due)', async () => {
  const stu = await mkUser(5);
  const first = await order(stu);
  // a second order row as if from another device (created before the first was paid)
  const second = await fake.SpecialCoursePayment.create({ student: stu.user._id, course: SPACE, standard: 5, group: 'B', mrpPaise: 4900, amountPaise: 2900, status: 'created', orderExpiresAt: new Date(Date.now() + 20 * 60e3), razorpayOrderId: 'order_secondDevice1' });
  assert.equal((await verifyOrder(stu, first.body.orderId)).body.outcome, 'enrolled');
  const v = await verifyOrder(stu, second.razorpayOrderId);
  assert.equal(v.status, 200, v.text); assert.equal(v.body.outcome, 'already_enrolled');
  assert.equal(enrolmentsOf(stu).length, 1);
  const r2 = fake.SpecialCoursePayment.docs.find((r) => r.razorpayOrderId === 'order_secondDevice1');
  assert.equal(r2.status, 'refund_due'); assert.equal(r2.refundReason, 'ALREADY_ENROLLED'); assert.ok(!r2.receiptNumber);
});

// ── group allocation and the protected link ─────────────────────────────────────────────────────────────
test('G1: all 8 mappings - Std 1 / 4 / 5 / 9 x both courses get the right group and the right link (only after verified payment)', async () => {
  const expect = {
    [SPACE]: { A: LINKS.SPECIAL_COURSE_SPACE_GROUP_A_URL, B: LINKS.SPECIAL_COURSE_SPACE_GROUP_B_URL },
    [AI]: { A: LINKS.SPECIAL_COURSE_AI_GROUP_A_URL, B: LINKS.SPECIAL_COURSE_AI_GROUP_B_URL },
  };
  for (const course of [SPACE, AI]) {
    for (const std of [1, 4, 5, 9]) {
      const stu = await mkUser(std);
      const g = std <= 4 ? 'A' : 'B';
      const { v } = await buy(stu, course);
      const enr = v.body.enrollment;
      assert.equal(enr.group.key, g, `${course} Std ${std}`);
      assert.equal(enr.group.name, cfg.courseById(course).groups[g].name);
      const link = await call('GET', `/api/special-courses/enrollments/${enr.id}/group-link`, { token: stu.token });
      assert.equal(link.status, 200, link.text);
      assert.equal(link.body.url, expect[course][g], `${course} Std ${std}`);
      assert.equal(link.headers.get('cache-control'), 'private, no-store');
      assert.equal(link.headers.get('x-robots-tag'), 'noindex, nofollow');
      // the lists and details never carry it
      for (const url of ['/api/special-courses', `/api/special-courses/${course}`, '/api/special-courses/my-enrollments', `/api/special-courses/enrollments/${enr.id}`]) {
        const r = await call('GET', url, { token: stu.token });
        assert.equal(r.status, 200); assert.ok(!/chat\.whatsapp\.com/i.test(r.text), url);
      }
    }
  }
});

test('G2: the link is refused to other students, teachers, anonymous users, cancelled enrolments, and when no link is configured', async () => {
  const stu = await mkUser(2);
  const { v } = await buy(stu);
  const id = v.body.enrollment.id;
  const other = await mkUser(2);
  assert.equal((await call('GET', `/api/special-courses/enrollments/${id}/group-link`, { token: other.token })).status, 404);
  assert.equal((await call('GET', `/api/special-courses/enrollments/${id}`, { token: other.token })).status, 404);
  const teacher = await mkUser(null, 'teacher');
  assert.equal((await call('GET', `/api/special-courses/enrollments/${id}/group-link`, { token: teacher.token })).status, 403);
  assert.equal((await call('GET', `/api/special-courses/enrollments/${id}/group-link`)).status, 401);
  assert.equal((await call('GET', '/api/special-courses/enrollments/not-an-id/group-link', { token: stu.token })).status, 404);
  // a student who only created an order has no enrolment and so no link
  const unpaid = await mkUser(2); await order(unpaid);
  assert.equal((await call('GET', '/api/special-courses/my-enrollments', { token: unpaid.token })).body.enrollments.length, 0);
  // link not configured -> clear message, nothing leaks
  const saved = process.env.SPECIAL_COURSE_SPACE_GROUP_A_URL; delete process.env.SPECIAL_COURSE_SPACE_GROUP_A_URL;
  const nl = await call('GET', `/api/special-courses/enrollments/${id}/group-link`, { token: stu.token });
  process.env.SPECIAL_COURSE_SPACE_GROUP_A_URL = saved;
  assert.equal(nl.status, 503); assert.equal(nl.body.code, 'GROUP_LINK_NOT_READY');
  // cancelled
  fake.SpecialCourseEnrollment.docs.find((e) => String(e._id) === id).status = 'cancelled';
  assert.equal((await call('GET', `/api/special-courses/enrollments/${id}/group-link`, { token: stu.token })).status, 403);
  fake.SpecialCourseEnrollment.docs.find((e) => String(e._id) === id).status = 'active';
  // the first opening is recorded
  await call('GET', `/api/special-courses/enrollments/${id}/group-link`, { token: stu.token });
  assert.ok(fake.SpecialCourseEnrollment.docs.find((e) => String(e._id) === id).groupLinkOpenedAt);
});

test('G3: the enrolment survives logout / login (it is stored on the server, not in the browser)', async () => {
  const stu = await mkUser(6);
  await buy(stu, AI);
  const again = { token: fake.sessionToken(stu.user) };
  const mine = await call('GET', '/api/special-courses/my-enrollments', { token: again.token });
  assert.equal(mine.status, 200); assert.equal(mine.body.enrollments.length, 1);
  assert.equal(mine.body.enrollments[0].course.id, AI); assert.equal(mine.body.enrollments[0].group.key, 'B');
  assert.equal(mine.body.enrollments[0].meet.expectedAt, '7:00 PM IST');
  const list = await call('GET', '/api/special-courses', { token: again.token });
  assert.ok(list.body.courses.find((c) => c.id === AI).enrollment);
});

// ── administration ──────────────────────────────────────────────────────────────────────────────────────
test('A1: admin endpoints need the admin role', async () => {
  const stu = await mkUser(5); const teacher = await mkUser(null, 'teacher');
  for (const t of [stu.token, teacher.token, undefined]) {
    const r = await call('GET', '/api/special-courses/admin/summary', { token: t });
    assert.ok([401, 403].includes(r.status), String(r.status));
    assert.ok(!/chat\.whatsapp\.com/i.test(r.text));
  }
  assert.equal((await call('PATCH', `/api/special-courses/admin/courses/${SPACE}`, { token: stu.token, body: { price: 1 } })).status, 403);
});

test('A2: summary counts only verified payments as revenue; settings are validated; new orders use the new price', async () => {
  const admin = await mkUser(null, 'admin');
  const sum = await call('GET', '/api/special-courses/admin/summary', { token: admin.token });
  assert.equal(sum.status, 200, sum.text);
  const space = sum.body.courses.find((c) => c.course.id === SPACE);
  const paidRows = fake.SpecialCoursePayment.docs.filter((p) => p.course === SPACE && p.status === 'paid');
  assert.equal(space.stats.revenue, paidRows.reduce((s, p) => s + p.amountPaise, 0) / 100);
  assert.equal(space.stats.payments.successful, paidRows.length);
  assert.equal(space.stats.payments.failed, fake.SpecialCoursePayment.docs.filter((p) => p.course === SPACE && p.status === 'failed').length);
  assert.ok(space.stats.payments.refundDue >= 1);
  assert.equal(space.stats.enrollments, fake.SpecialCourseEnrollment.docs.filter((e) => e.course === SPACE && e.status === 'active').length);
  assert.equal(space.course.groupUrlSource.A, 'env');

  const patch = (body) => call('PATCH', `/api/special-courses/admin/courses/${AI}`, { token: admin.token, body });
  assert.equal((await patch({ price: 0 })).status, 400);
  assert.equal((await patch({ price: 60 })).body.code, 'INVALID_SETTING', 'price above MRP');
  assert.equal((await patch({ groupUrls: { A: 'https://example.com/join' } })).status, 400);
  assert.equal((await patch({ registrationOpensAt: '2027-01-10T10:00', registrationClosesAt: '2027-01-09T10:00' })).status, 400);
  assert.equal((await patch({ schedule: { lecturesA: ['2027-01-18'] } })).status, 400);
  assert.equal((await patch({ schedule: { tests: ['2027-03-01', '2027-03-02'] } })).status, 400, 'outside the course dates');
  assert.equal((await patch({})).status, 400);
  const ok = await patch({ price: 39, mrp: 59, offerLabel: 'LAUNCH OFFER', groupUrls: { A: 'https://chat.whatsapp.com/ADMINsetGroupA00005' }, description: 'A new description for the AI course that is long enough.' });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.course.price, 39); assert.equal(ok.body.course.mrp, 59); assert.equal(ok.body.course.offerLabel, 'LAUNCH OFFER'); assert.equal(ok.body.course.groupUrlSource.A, 'admin');
  assert.ok(!logs.some((l) => l.includes('ADMINsetGroupA00005')), 'the link is never logged');
  const stu = await mkUser(3);
  const o = await order(stu, { courseId: AI });
  assert.equal(o.body.amount, 3900);
  const v = await verifyOrder(stu, o.body.orderId, { amount: 3900 });
  assert.equal(v.status, 200, v.text);
  const link = await call('GET', `/api/special-courses/enrollments/${v.body.enrollment.id}/group-link`, { token: stu.token });
  assert.equal(link.body.url, 'https://chat.whatsapp.com/ADMINsetGroupA00005', 'the administrator\'s link overrides the server default');
  // clearing it goes back to the server default
  await patch({ groupUrls: { A: '' } });
  assert.equal((await call('GET', `/api/special-courses/enrollments/${v.body.enrollment.id}/group-link`, { token: stu.token })).body.url, LINKS.SPECIAL_COURSE_AI_GROUP_A_URL);
  await fake.SpecialCourseSetting.findOneAndUpdate({ course: AI }, { $unset: { pricePaise: 1, mrpPaise: 1, offerLabel: 1, description: 1 } });
  // schedule changes are reflected in the timetable
  const sch = await patch({ schedule: { lecturesA: ['2027-01-18', '2027-01-20', '2027-01-22', '2027-01-25', '2027-01-27', '2027-01-28'] } });
  assert.equal(sch.status, 200, sch.text);
  assert.equal(sch.body.course.schedule.groups[0].lectures[5].date, '2027-01-28');
  await fake.SpecialCourseSetting.findOneAndUpdate({ course: AI }, { $unset: { schedule: 1 } });
});

test('A3: the enrolment report filters (course, standard, group, status, search, dates) and pages on the server', async () => {
  const admin = await mkUser(null, 'admin');
  const all = await call('GET', '/api/special-courses/admin/report?view=enrollments&limit=10', { token: admin.token });
  assert.equal(all.status, 200, all.text);
  const total = fake.SpecialCourseEnrollment.docs.length;
  assert.equal(all.body.pagination.total, total); assert.ok(all.body.items.length <= 10);
  const p2 = await call('GET', '/api/special-courses/admin/report?view=enrollments&limit=10&page=2', { token: admin.token });
  assert.notEqual(p2.body.items[0] && p2.body.items[0].id, all.body.items[0].id);
  const std4 = await call('GET', `/api/special-courses/admin/report?view=enrollments&course=${SPACE}&standard=4&limit=100`, { token: admin.token });
  assert.ok(std4.body.items.length >= 1 && std4.body.items.every((r) => r.standard === 4 && r.course === SPACE && r.group === 'A'));
  const gB = await call('GET', '/api/special-courses/admin/report?view=enrollments&group=B&limit=100', { token: admin.token });
  assert.ok(gB.body.items.every((r) => r.group === 'B'));
  const one = fake.SpecialCourseEnrollment.docs[0];
  const u = fake.User.docs.find((x) => String(x._id) === String(one.student));
  const s = await call('GET', `/api/special-courses/admin/report?view=enrollments&search=${encodeURIComponent(u.email)}`, { token: admin.token });
  assert.equal(s.body.items.length, 1); assert.equal(s.body.items[0].email, u.email);
  const refunds = await call('GET', '/api/special-courses/admin/report?view=payments&status=refund_due&limit=100', { token: admin.token });
  assert.ok(refunds.body.items.length >= 2 && refunds.body.items.every((r) => r.status === 'refund_due'));
  const future = await call('GET', '/api/special-courses/admin/report?view=enrollments&from=2099-01-01', { token: admin.token });
  assert.equal(future.body.pagination.total, 0);
  assert.ok(!/chat\.whatsapp\.com/i.test(all.text + refunds.text));
  // exports use the same filters
  const { SECTIONS } = require('../services/exports/sections');
  const ex = await SECTIONS['special-course-enrollments']({ course: SPACE, standard: '4' });
  assert.ok(ex.rows.length >= 1 && ex.rows.every((r) => r.standard === 'Std 4' || /4/.test(r.standard)));
  const exPay = await SECTIONS['special-course-payments']({ status: 'refund_due' });
  assert.ok(exPay.rows.every((r) => r.status === 'Refund due'));
});

test('A4: correcting a standard moves the student to the right group (and link); refunds can be marked', async () => {
  const admin = await mkUser(null, 'admin');
  const stu = await mkUser(4);
  const { v } = await buy(stu);
  const id = v.body.enrollment.id;
  assert.equal(v.body.enrollment.group.key, 'A');
  const bad = await call('PATCH', `/api/special-courses/admin/enrollments/${id}/standard`, { token: admin.token, body: { standard: 10 } });
  assert.equal(bad.status, 400);
  const r = await call('PATCH', `/api/special-courses/admin/enrollments/${id}/standard`, { token: admin.token, body: { standard: 5, reason: 'Registered in the wrong standard' } });
  assert.equal(r.status, 200, r.text); assert.equal(r.body.enrollment.group, 'B');
  const link = await call('GET', `/api/special-courses/enrollments/${id}/group-link`, { token: stu.token });
  assert.equal(link.body.url, LINKS.SPECIAL_COURSE_SPACE_GROUP_B_URL);
  assert.ok(notesOf(stu).some((n) => n.title === 'Your course group was updated'));
  const due = fake.SpecialCoursePayment.docs.find((p) => p.status === 'refund_due');
  const m = await call('POST', `/api/special-courses/admin/payments/${due._id}/refunded`, { token: admin.token });
  assert.equal(m.status, 200, m.text); assert.equal(due.status, 'refunded');
  assert.equal((await call('POST', `/api/special-courses/admin/payments/${due._id}/refunded`, { token: admin.token })).status, 409);
});

// ── Payments & Transactions ─────────────────────────────────────────────────────────────────────────────
test('T1: a purchase appears as "Special Course Purchase" with a receipt; failed payments are shown but are not money paid', async () => {
  const stu = await mkUser(7);
  const failedOrder = await order(stu, { courseId: AI });
  const fp = gatewayPayment({ order_id: failedOrder.body.orderId, status: 'failed', amount: 4900 });
  await webhook('payment.failed', { payment: { entity: rz.payments[fp] } });
  await buy(stu, SPACE);
  const list = await call('GET', '/api/student-transactions?tab=payments', { token: stu.token });
  assert.equal(list.status, 200, list.text);
  const rows = list.body.items.filter((r) => r.type === 'SPECIAL_COURSE_PAYMENT');
  assert.equal(rows.length, 2);
  const ok = rows.find((r) => r.status === 'SUCCESS');
  assert.equal(ok.description, 'Special Course Purchase'); assert.equal(ok.detail, 'Introduction to Space and Astronauts');
  assert.equal(ok.amount, 29); assert.equal(ok.enrollmentStatus, 'Enrolled'); assert.equal(ok.receiptAvailable, true); assert.ok(ok.id.startsWith('spc_'));
  const bad = rows.find((r) => r.status === 'FAILED');
  assert.equal(bad.receiptAvailable, false); assert.equal(bad.enrollmentStatus, 'Not enrolled');
  assert.equal(list.body.summary.money.totalPaid, 29);
  assert.equal(list.body.summary.money.failedCount, 1);
  const filtered = await call('GET', '/api/student-transactions?type=SPECIAL_COURSE_PAYMENT', { token: stu.token });
  assert.equal(filtered.body.items.length, 2);
  const d = await call('GET', `/api/student-transactions/${ok.id}`, { token: stu.token });
  assert.equal(d.status, 200, d.text); assert.equal(d.body.transaction.specialCourse.enrollmentStatus, 'Enrolled'); assert.ok(d.body.transaction.payment.razorpayPaymentId); assert.equal(d.body.transaction.specialCourse.group, 'Group B (Std 5th to 9th)');
  const pdf = await call('GET', `/api/student-transactions/${ok.id}/receipt`, { token: stu.token });
  assert.equal(pdf.status, 200, pdf.text.slice(0, 200)); assert.equal(pdf.buf.slice(0, 4).toString(), '%PDF');
  assert.equal((await call('GET', `/api/student-transactions/${bad.id}/receipt`, { token: stu.token })).status, 409);
  const other = await mkUser(7);
  assert.equal((await call('GET', `/api/student-transactions/${ok.id}`, { token: other.token })).status, 404);
});

test('T2: the Monthly Subscription is separate (₹99 config, its own route) and no longer on sale', async () => {
  const { PLAN } = require('../config/subscriptionPlan');
  assert.equal(PLAN.amountPaise, 9900);
  const stu = await mkUser(10);
  const r = await call('POST', '/api/subscriptions/order', { token: stu.token, body: { standard: 10 } });
  assert.equal(r.status, 410, r.text); assert.equal(r.body.code, 'SUBSCRIPTION_CLOSED');
  assert.equal(fake.SpecialCoursePayment.docs.filter((p) => String(p.student) === stu.id).length, 0);
  // special courses are unaffected
  const k = await mkUser(5);
  assert.equal((await order(k, { courseId: SPACE })).status, 200);
});

// ── reminders ───────────────────────────────────────────────────────────────────────────────────────────
test('R1: reminders are due only inside their window and are sent once', async () => {
  const c = svc.effective(cfg.courseById(SPACE));
  const enr = { _id: 'e1', group: 'A' };
  const keys = (at) => svc.dueReminders(c, enr, IST(at)).map((r) => r.key.replace('enr:e1:rem:', ''));
  assert.deepEqual(keys('2027-01-03T12:00:00'), ['course_start:2027-01-04']);
  assert.deepEqual(keys('2027-01-04T11:00:00'), ['course_start:2027-01-04', 'class:2027-01-04']);
  assert.deepEqual(keys('2027-01-04T19:30:00'), [], 'nothing after class has started');
  assert.deepEqual(keys('2027-01-05T11:00:00'), [], 'Group A has no class on Tuesday');
  assert.deepEqual(keys('2027-01-10T09:00:00'), ['test:2027-01-10']);
  assert.deepEqual(keys('2027-01-17T09:00:00'), ['final:2027-01-17']);
  const b = svc.dueReminders(c, { _id: 'e2', group: 'B' }, IST('2027-01-05T11:00:00')).map((r) => r.kind);
  assert.ok(b.includes('class'));
  const msg = svc.dueReminders(c, enr, IST('2027-01-04T11:00:00')).find((r) => r.kind === 'class').message;
  assert.match(msg, /7:00 PM IST/); assert.ok(!/chat\.whatsapp\.com/.test(msg));

  const stu = await mkUser(2);
  await buy(stu, SPACE);
  const before = notesOf(stu).length;
  const r1 = await svc.sendDueReminders(IST('2027-01-04T11:00:00'));
  const r2 = await svc.sendDueReminders(IST('2027-01-04T11:05:00'));
  assert.ok(r1.sent >= 2); assert.equal(r2.sent, 0);
  assert.equal(notesOf(stu).length, before + 2);
});

test('S1: no invitation link was written to the server logs during the whole run', () => {
  const all = logs.join('\n');
  assert.ok(!/chat\.whatsapp\.com/i.test(all), 'a WhatsApp link appeared in the logs');
});
