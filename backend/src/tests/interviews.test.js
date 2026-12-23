process.env.OLYMPIAD_INTERVIEW_OPENS_AT = '2000-01-01T00:00:00+05:30'; process.env.OLYMPIAD_INTERVIEW_CLOSES_AT = '2099-01-01T00:00:00+05:30'; // these tests cover the interview workflow; the interview-date gate has its own tests (schedule.test.js)
/**
 * Teacher–Student interviews — backend tests, run with:  npm run test:interviews
 *
 * HTTP → routes → controller → service → models, plus the REAL socket.io server (services/interviewSocket.js) driven by
 * real socket.io clients, so room authorisation, the two-person limit, signalling isolation between simultaneous
 * interviews and presence/status progression are exercised for real.
 * The database is the in-memory fakeDb (same unique / partial-unique indexes as the Mongoose models).
 *
 * LIMITATION (honest): browser media (camera / microphone / RTCPeerConnection) cannot run in Node. The tests prove that the
 * server relays signalling only inside one interview's room and drives the status machine; actual two-way audio/video
 * must be verified in two real browsers (see docs/TEACHER_INTERVIEW.md).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const http = require('http');
const Module = require('module');
const express = require('express');

process.env.JWT_SECRET = 'test-jwt-secret';
process.env.NODE_ENV = 'test';
delete process.env.INTERVIEW_TURN_URLS;

const SRC = path.join(__dirname, '..');
const { createFakeDb } = require('./helpers/fakeDb');
const fake = createFakeDb();
const overrides = {
  [path.join(SRC, 'models', 'ExamAccess.js')]: fake.examAccessModels,
  [path.join(SRC, 'models', 'AuthSession.js')]: fake.authSessionModels,
  [path.join(SRC, 'models', 'Subscription.js')]: fake.subscriptionModels,
  [path.join(SRC, 'models', 'SpecialCourse.js')]: fake.specialCourseModels,
  [path.join(SRC, 'models', 'Olympiad.js')]: {
    OlympiadExam: fake.OlympiadExam, OlympiadQuestion: fake.OlympiadQuestion,
    OlympiadPayment: fake.OlympiadPayment, OlympiadAttempt: fake.OlympiadAttempt,
  },
  [path.join(SRC, 'models', 'User.js')]: fake.User,
  [path.join(SRC, 'models', 'TeacherInterview.js')]: fake.interviewModels,
  [path.join(SRC, 'models', 'InterviewSchedule.js')]: fake.scheduleModels,
};
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  let resolved;
  try { resolved = Module._resolveFilename(request, parent, isMain); } catch (e) { return originalLoad.apply(this, arguments); }
  if (overrides[resolved]) return overrides[resolved];
  return originalLoad.apply(this, arguments);
};
test.after(() => { Module._load = originalLoad; });

const svc = require('../services/interviews');
const router = require('../routes/interviews');
const setupInterviewSockets = require('../services/interviewSocket');
const { authenticate } = require('../services/authSessions');
const { Server } = require('socket.io');

let ioClient = null;
for (const p of ['socket.io-client', path.join(SRC, '..', '..', 'frontend', 'node_modules', 'socket.io-client')]) {
  try { ioClient = require(p); break; } catch (e) { /* try the next location */ }
}
const NO_CLIENT = !ioClient;

const M = fake;
let server; let io; let BASE; let seq = 0;

const api = async (method, url, { token, body } = {}) => {
  const res = await fetch(`${BASE}/api/interviews${url}`, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
  return { status: res.status, body: json, text, headers: res.headers };
};

test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/interviews', router);
  server = http.createServer(app);
  io = new Server(server, { cors: { origin: '*' } });
  io.use(async (socket, next) => { // same auth rule as services/socketService.js
    try {
      const token = socket.handshake.auth.token;
      if (token) {
        const { user } = await authenticate(token, { touch: false });
        socket.user = user && user.role === 'teacher' && user.isApproved !== true ? undefined : user;
      }
    } catch (e) { /* anonymous */ }
    next();
  });
  setupInterviewSockets(io);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  BASE = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  for (const c of clients) c.close();
  await io.close();
});

// ── fixtures ─────────────────────────────────────────────────────────
const mkUser = async ({ role = 'student', name, standard = 10, approved = true, phone } = {}) => {
  seq += 1;
  const user = await M.User.create({
    name: name || `${role}-${seq}`, email: `${role}${seq}@example.com`, role, ...(phone ? { phone } : {}),
    ...(role === 'student' ? { currentStandard: standard } : {}), ...(role === 'teacher' ? { isApproved: approved } : {}),
  });
  return { user, token: fake.sessionToken(user) };
};
const mkExam = (standard = 10, extra = {}) => { seq += 1; return M.OlympiadExam.create({ title: `Olympiad Std ${standard}`, slug: `oly-${standard}-${seq}`, standard, examType: 'olympiad', fee: 20, currency: 'INR', isPublished: true, durationMinutes: 60, ...extra }); };
const pay = (student, exam, amount = 20) => M.OlympiadPayment.create({ student: student._id, exam: exam._id, amount, currency: 'INR', status: 'SUCCESS', razorpayOrderId: `order_${++seq}` });
const attempt = (student, exam, payment, { status = 'COMPLETED', score = 0 } = {}) => M.OlympiadAttempt.create({
  student: student._id, exam: exam._id, payment: payment._id, status, startedAt: new Date(Date.now() - 3600e3), deadline: new Date(Date.now() + 3600e3),
  ...(status === 'COMPLETED' ? { submittedAt: new Date(), submissionType: 'MANUAL', score } : {}),
});
/** a student who paid AND submitted */
const submittedStudent = async (opts = {}) => {
  const s = await mkUser({ role: 'student', ...opts });
  const exam = opts.exam || await mkExam(opts.standard || 10);
  const p = await pay(s.user, exam);
  await attempt(s.user, exam, p, { score: opts.score || 0 });
  return { ...s, exam };
};

const FULL = { communication: 8, confidence: 9, subjectKnowledge: 7, listening: 8, logicalThinking: 8 }; // 40/50
const clients = [];
const connect = (token) => new Promise((resolve, reject) => {
  const c = ioClient(BASE, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true });
  clients.push(c);
  c.once('connect', () => resolve(c));
  c.once('connect_error', reject);
});
const joinRoom = (c, interviewId) => new Promise((resolve) => c.emit('interview:join', { interviewId }, resolve));
const waitFor = (c, event, ms = 1500) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
  c.once(event, (d) => { clearTimeout(t); resolve(d); });
});
const silent = (c, event, ms = 250) => new Promise((resolve, reject) => {
  const h = () => reject(new Error(`unexpected ${event}`));
  c.once(event, h);
  setTimeout(() => { c.off(event, h); resolve(); }, ms);
});
const ivDoc = (id) => M.TeacherInterview.docs.find((d) => String(d._id) === String(id));

// ── the ONLY legitimate ways an interview begins: the STUDENT requests, then a teacher ACCEPTS (or an admin assigns that request) ──
const requestFor = async (st) => (await api('POST', '/request', { token: st.token, body: { examId: String(st.exam._id) } })).body.interview;
/** student requests, then the teacher accepts the real request → APPROVED (response shaped like an api() result) */
const acceptFor = async (t, st) => { const iv = await requestFor(st); return api('POST', `/${iv._id}/accept`, { token: t.token }); };
/** student requests, an admin assigns the request to the teacher → ASSIGNED (the student then asks to join, the teacher approves) */
const assignFor = async (t, st) => {
  const iv = await requestFor(st);
  try { const doc = await svc.adminAssign({ _id: ADMIN_ID }, iv._id, t.user._id); return { status: 200, body: { interview: svc.view(doc) } }; }
  catch (e) { return { status: e.status || 500, body: { code: e.code, message: e.message } }; }
};
const ADMIN_ID = '64b000000000000000000001';

// ═════════════════ 1. eligibility ═════════════════
test('eligibility: unpaid / paid-not-started / started-not-submitted are locked; a submitted exam unlocks (marks irrelevant)', async () => {
  const exam = await mkExam(7);
  const unpaid = await mkUser();
  let r = await api('GET', `/eligibility/${exam._id}`, { token: unpaid.token });
  assert.equal(r.body.eligible, false); assert.equal(r.body.code, 'NOT_PAID');

  const paidOnly = await mkUser(); await pay(paidOnly.user, exam);
  r = await api('GET', `/eligibility/${exam._id}`, { token: paidOnly.token });
  assert.equal(r.body.code, 'NOT_SUBMITTED');
  assert.match(r.body.message, /Submit your Olympiad exam to unlock the interview/);

  const started = await mkUser(); const p = await pay(started.user, exam); await attempt(started.user, exam, p, { status: 'IN_PROGRESS' });
  r = await api('GET', `/eligibility/${exam._id}`, { token: started.token });
  assert.equal(r.body.code, 'NOT_SUBMITTED', 'starting the exam is not submitting it');
  assert.equal((await api('POST', '/request', { token: started.token, body: { examId: String(exam._id) } })).status, 403, 'a forged request cannot unlock it');

  const zero = await mkUser(); const p2 = await pay(zero.user, exam); await attempt(zero.user, exam, p2, { score: 0 });
  r = await api('GET', `/eligibility/${exam._id}`, { token: zero.token });
  assert.equal(r.body.eligible, true, 'a submitted exam unlocks the interview whatever the marks');
});

test('eligibility persists (re-read from the database), is per authenticated student, and never for the engineering mock test', async () => {
  const a = await submittedStudent(); const b = await mkUser();
  assert.equal((await api('GET', `/eligibility/${a.exam._id}`, { token: a.token })).body.eligible, true);
  assert.equal((await api('GET', `/eligibility/${a.exam._id}`, { token: a.token })).body.eligible, true, 'after refresh / re-login');
  assert.equal((await api('GET', `/eligibility/${a.exam._id}`, { token: b.token })).body.eligible, false, "another student's submission does not unlock mine");
  const eng = await M.OlympiadExam.create({ title: 'BE Mock', slug: `eng-${++seq}`, standard: 12, examType: 'engineering', fee: 0, isPublished: true });
  const s = await mkUser(); const p = await pay(s.user, eng); await attempt(s.user, eng, p);
  assert.equal((await api('GET', `/eligibility/${eng._id}`, { token: s.token })).body.code, 'NOT_OLYMPIAD');
  assert.equal((await api('GET', `/eligibility/${a.exam._id}`)).status, 401);
  const t = await mkUser({ role: 'teacher' });
  assert.equal((await api('GET', `/eligibility/${a.exam._id}`, { token: t.token })).status, 403);
});

test('student overview shows locked / unlocked per purchased exam', async () => {
  const exam = await mkExam(3); const s = await mkUser({ standard: 3 }); const p = await pay(s.user, exam);
  let r = await api('GET', '/mine', { token: s.token });
  assert.equal(r.body.byExam[String(exam._id)].locked, true);
  await attempt(s.user, exam, p);
  r = await api('GET', '/mine', { token: s.token });
  assert.equal(r.body.byExam[String(exam._id)].locked, false);
  assert.equal(r.body.byExam[String(exam._id)].interview, null);
});

// ═════════════════ 2. student request ═════════════════
test('request interview: idempotent, concurrent clicks create exactly ONE open record, no room credentials leak', async () => {
  const s = await submittedStudent();
  const rs = await Promise.all(Array.from({ length: 6 }, () => api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id), student: 'someone-else', status: 'APPROVED' } })));
  rs.forEach((r) => assert.ok([200, 201].includes(r.status), r.text));
  assert.equal(rs.filter((r) => r.status === 201).length, 1, 'only one request is created');
  assert.equal(M.TeacherInterview.docs.filter((d) => String(d.student) === String(s.user._id)).length, 1);
  const iv = rs[0].body.interview;
  assert.equal(iv.status, 'REQUESTED');
  assert.ok(!('roomId' in iv) && !/iv_[0-9a-f]{20}/.test(rs[0].text), 'room id is not in normal responses');
  assert.ok(!('audit' in iv));
});

// ═════════════════ 3. teacher directory ═════════════════
test('teacher directory: shared by ALL teachers, only submitted+paid students, NO contact details in rows, server-side search and filters', async () => {
  M.TeacherInterview.docs = []; M.OlympiadAttempt.docs = []; M.OlympiadPayment.docs = [];
  const exam = await mkExam(5);
  const done = await submittedStudent({ exam, standard: 5, name: 'Tushar Patil', phone: '+919876500001' });
  const noPhone = await submittedStudent({ exam, standard: 5, name: 'Dikshita Rao' });
  const unsubmitted = await mkUser({ name: 'Never Submitted', standard: 5 }); const p = await pay(unsubmitted.user, exam); await attempt(unsubmitted.user, exam, p, { status: 'IN_PROGRESS' });
  await mkUser({ name: 'Never Paid', standard: 5 });
  await api('POST', '/request', { token: done.token, body: { examId: String(exam._id) } });

  const t1 = await mkUser({ role: 'teacher', name: 'Nikhil Sir' }); const t2 = await mkUser({ role: 'teacher', name: 'Kruti Mam' });
  const [d1, d2] = await Promise.all([api('GET', '/teacher/directory', { token: t1.token }), api('GET', '/teacher/directory', { token: t2.token })]);
  assert.equal(d1.status, 200);
  assert.deepEqual(d1.body.rows.map((r) => r.student.name).sort(), ['Dikshita Rao', 'Tushar Patil']);
  assert.deepEqual(d1.body.rows.map((r) => r.student._id).sort(), d2.body.rows.map((r) => r.student._id).sort(), 'every teacher sees the same list');
  const tushar = d1.body.rows.find((r) => r.student.name === 'Tushar Patil');
  assert.deepEqual(Object.keys(tushar.student).sort(), ['_id', 'name'], 'rows carry no email / phone');
  assert.deepEqual(Object.keys(tushar.exam).sort(), ['_id', 'standard'], 'no exam title in rows');
  const listJson = JSON.stringify(d1.body);
  assert.ok(!listJson.includes(done.user.email) && !listJson.includes('+919876500001') && !listJson.includes('@'), 'no contact detail anywhere in the list payload');
  assert.equal(tushar.standard, 5); assert.equal(tushar.submission.status, 'SUBMITTED'); assert.equal(tushar.interviewStatus, 'REQUESTED');
  const dik = d1.body.rows.find((r) => r.student.name === 'Dikshita Rao');
  assert.equal(dik.interviewStatus, 'NONE');

  assert.equal((await api('GET', '/teacher/directory?q=dikshita', { token: t1.token })).body.rows.length, 1);
  assert.equal((await api('GET', `/teacher/directory?q=${encodeURIComponent('+919876500001')}`, { token: t1.token })).body.rows.length, 1);
  assert.equal((await api('GET', `/teacher/directory?q=${done.user.email}`, { token: t1.token })).body.rows.length, 1);
  const byPhone = await api('GET', `/teacher/directory?q=${encodeURIComponent('+919876500001')}`, { token: t1.token });
  assert.ok(!JSON.stringify(byPhone.body).includes('+919876500001'), 'a contact-based search still returns no contact details');
  assert.equal((await api('GET', '/teacher/directory?q=9', { token: t1.token })).body.rows.length, 0, 'terms shorter than 3 characters cannot match contact fields');
  assert.equal((await api('GET', '/teacher/directory?standard=9', { token: t1.token })).body.rows.length, 0);
  assert.equal((await api('GET', '/teacher/directory?status=REQUESTED', { token: t1.token })).body.rows.length, 1);

  assert.equal((await api('GET', '/teacher/directory', { token: done.token })).status, 403, 'students cannot read the directory');
  assert.equal((await api('GET', '/teacher/directory')).status, 401, 'not public');
  const pending = await mkUser({ role: 'teacher', approved: false });
  assert.equal((await api('GET', '/teacher/directory', { token: pending.token })).status, 403, 'unapproved teachers cannot');
  const admin = await mkUser({ role: 'admin' });
  assert.equal((await api('GET', '/teacher/directory', { token: admin.token })).status, 403, 'admins are not interviewers');
});


// ═════════════════ 3b. student details (contact info only on explicit request) ═════════════════
test('student details: contact info is served only to an approved teacher for a student who is in the table; uniform 404 otherwise', async () => {
  M.TeacherInterview.docs = []; M.OlympiadAttempt.docs = []; M.OlympiadPayment.docs = [];
  const exam = await mkExam(5);
  const ok = await submittedStudent({ exam, standard: 5, name: 'Tushar Patil', phone: '+919876500001' });
  const noEmail = await submittedStudent({ exam, standard: 5, name: 'No Email' });
  const stored = M.User.docs.find((u) => String(u._id) === String(noEmail.user._id)); delete stored.email; delete stored.phone; // a student with no email and no phone on record
  const unpaid = await mkUser({ name: 'Never Paid', standard: 5 });
  const unsub = await mkUser({ name: 'Never Submitted', standard: 5 }); const p = await pay(unsub.user, exam); await attempt(unsub.user, exam, p, { status: 'IN_PROGRESS' });
  const t = await mkUser({ role: 'teacher', name: 'Nikhil Sir' });
  const url = (u, e = exam) => `/teacher/student-details?studentId=${u.user._id}&examId=${e._id}`;

  const d = await api('GET', url(ok), { token: t.token });
  assert.equal(d.status, 200);
  assert.equal(d.body.student.email, ok.user.email); assert.equal(d.body.student.phone, '+919876500001'); assert.equal(d.body.student.standard, 5);
  assert.equal(d.body.exam.title, exam.title); assert.equal(d.body.submission.status, 'SUBMITTED'); assert.ok(d.body.submission.submittedAt);
  assert.equal(d.body.interview.status, 'NONE'); assert.equal(d.body.interview.assignedTeacher, null); assert.equal(d.body.interview.marks, null);
  assert.equal(d.body.schedule.configured, false);
  const missing = await api('GET', url(noEmail), { token: t.token });
  assert.equal(missing.body.student.email, null); assert.equal(missing.body.student.phone, null);

  // opening the details changes nothing
  assert.equal(M.TeacherInterview.docs.length, 0, 'viewing details never creates / starts an interview');

  // not in the table -> same 404 as an unknown id (no account probing)
  for (const u of [unpaid, unsub]) assert.equal((await api('GET', url(u), { token: t.token })).status, 404);
  assert.equal((await api('GET', `/teacher/student-details?studentId=${'a'.repeat(24)}&examId=${exam._id}`, { token: t.token })).status, 404);
  assert.equal((await api('GET', '/teacher/student-details?studentId=x&examId=y', { token: t.token })).status, 404);
  const other = await mkExam(6);
  assert.equal((await api('GET', url(ok, other), { token: t.token })).status, 404, 'right student, wrong exam');
  assert.equal((await api('GET', `/teacher/student-details?studentId=${t.user._id}&examId=${exam._id}`, { token: t.token })).status, 404, 'a teacher id is not a student');

  // roles
  assert.equal((await api('GET', url(ok), { token: ok.token })).status, 403, 'a student cannot read it (not even their own through this route)');
  assert.equal((await api('GET', url(ok), { token: noEmail.token })).status, 403);
  assert.equal((await api('GET', url(ok))).status, 401, 'not public');
  const pending = await mkUser({ role: 'teacher', approved: false });
  assert.equal((await api('GET', url(ok), { token: pending.token })).status, 403, 'unapproved teacher');
  const admin = await mkUser({ role: 'admin' });
  assert.equal((await api('GET', url(ok), { token: admin.token })).status, 403, 'admins are not interviewers');
});

test('student details: interview status, assigned teacher and FINAL marks only (a draft is never shown as marks); no contact data cached', async () => {
  const t = await mkUser({ role: 'teacher', name: 'Nikhil Sir' }); const viewer = await mkUser({ role: 'teacher', name: 'Kruti Mam' });
  const { s, iv } = await runningPair(t);
  const url = `/teacher/student-details?studentId=${s.user._id}&examId=${s.exam._id}`;
  let d = await api('GET', url, { token: viewer.token });
  assert.equal(d.body.interview.assignedTeacher.name, 'Nikhil Sir'); assert.equal(d.body.interview.assignedToMe, false); assert.equal(d.body.interview.completed, false);
  assert.equal(d.body.interview.marks, null);
  await api('POST', `/${iv._id}/end`, { token: t.token });
  await api('PUT', `/${iv._id}/evaluation`, { token: t.token, body: { scores: { communication: 9 }, remarks: 'draft only' } });
  d = await api('GET', url, { token: viewer.token });
  assert.equal(d.body.interview.status, 'EVALUATION_PENDING'); assert.equal(d.body.interview.marks, null, 'draft is not finalized marks');
  assert.ok(!JSON.stringify(d.body).includes('draft only'), 'no feedback text');
  await api('POST', `/${iv._id}/evaluation/submit`, { token: t.token, body: { scores: FULL } });
  d = await api('GET', url, { token: viewer.token });
  assert.equal(d.body.interview.completed, true); assert.equal(d.body.interview.marks.totalMarks, 40); assert.equal(d.body.interview.marks.maxMarks, 50);
  assert.equal(d.headers.get('cache-control'), 'no-store');
});

// ═════════════════ 4. atomic accept (only a REAL student request can be taken) ═════════════════
test('two teachers accepting the same student request at the same moment: exactly ONE wins, the other is told it is taken', async () => {
  const s = await submittedStudent();
  const t1 = await mkUser({ role: 'teacher', name: 'T1' }); const t2 = await mkUser({ role: 'teacher', name: 'T2' });
  const iv = await requestFor(s);
  const [a, b] = await Promise.all([api('POST', `/${iv._id}/accept`, { token: t1.token }), api('POST', `/${iv._id}/accept`, { token: t2.token })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const loser = a.status === 409 ? a : b;
  assert.equal(loser.body.code, 'ALREADY_CLAIMED');
  const docs = M.TeacherInterview.docs.filter((d) => String(d.student) === String(s.user._id));
  assert.equal(docs.length, 1, 'one interview record');
  assert.equal(docs[0].status, 'APPROVED'); assert.equal(docs[0].requestedBy, 'student');
  const winner = a.status === 200 ? t1 : t2;
  assert.equal(String(docs[0].teacher), String(winner.user._id));
  assert.equal((await api('POST', `/${iv._id}/accept`, { token: winner.token })).status, 200, 'the same teacher repeating the call is harmless');
});

test('a teacher can run only ONE live interview; the legacy start route only ever accepts an existing student request', async () => {
  const s1 = await submittedStudent(); const s2 = await submittedStudent();
  const t1 = await mkUser({ role: 'teacher' }); const t2 = await mkUser({ role: 'teacher' });
  const r1 = await requestFor(s1);
  const [a, b] = await Promise.all([api('POST', '/teacher/start', { token: t1.token, body: { interviewId: r1._id } }), api('POST', '/teacher/start', { token: t2.token, body: { interviewId: r1._id } })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const winner = a.status === 200 ? t1 : t2;
  const second = await acceptFor(winner, s2);
  assert.equal(second.status, 409); assert.equal(second.body.code, 'TEACHER_BUSY');
  assert.equal(M.TeacherInterview.docs.filter((d) => String(d.student) === String(s2.user._id) && d.teacher).length, 0, 'the second student was not half-assigned');
  const loser = a.status === 200 ? t2 : t1;
  assert.equal((await api('POST', `/${(await requestFor(s2))._id}/accept`, { token: loser.token })).status, 200, 'the other teacher is free to take s2 (no global lock)');
});

test('a student who has not submitted has no request, so there is nothing a teacher could start', async () => {
  const exam = await mkExam(8); const s = await mkUser({ standard: 8 }); await pay(s.user, exam);
  const t = await mkUser({ role: 'teacher' });
  const r = await api('POST', '/teacher/start', { token: t.token, body: { studentId: String(s.user._id), examId: String(exam._id) } });
  assert.equal(r.status, 403); assert.equal(r.body.code, 'NO_STUDENT_REQUEST');
  assert.equal((await api('POST', '/request', { token: s.token, body: { examId: String(exam._id) } })).body.code, 'NOT_SUBMITTED');
});

// ═════════════════ 5. approval workflow ═════════════════
test('workflow: student cannot enter before approval; only the assigned teacher approves; room access is participant-only', async () => {
  const s = await submittedStudent(); const other = await submittedStudent();
  const t = await mkUser({ role: 'teacher', name: 'Nikhil Sir' }); const t2 = await mkUser({ role: 'teacher', name: 'Kruti Mam' });
  const iv = (await assignFor(t, s)).body.interview;

  // student asks to join
  let r = await api('POST', `/${iv._id}/room-access`, { token: s.token });
  assert.equal(r.status, 409, 'not approved yet'); assert.equal(r.body.code, 'NOT_APPROVED');
  r = await api('POST', `/${iv._id}/join-request`, { token: s.token });
  assert.equal(r.status, 200); assert.equal(r.body.interview.status, 'WAITING_FOR_APPROVAL');
  assert.equal((await api('POST', `/${iv._id}/join-request`, { token: s.token })).status, 200, 'idempotent');
  assert.equal((await api('POST', `/${iv._id}/join-request`, { token: other.token })).status, 403, "another student cannot touch it");

  // approvals
  assert.equal((await api('POST', `/${iv._id}/approve`, { token: s.token })).status, 403, 'the student cannot approve themselves');
  assert.equal((await api('POST', `/${iv._id}/approve`, { token: t2.token })).status, 403, 'another teacher cannot approve');
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: s.token })).status, 409, 'still not approved');
  r = await api('POST', `/${iv._id}/approve`, { token: t.token });
  assert.equal(r.status, 200); assert.equal(r.body.interview.status, 'APPROVED');

  // room access
  const sa = await api('POST', `/${iv._id}/room-access`, { token: s.token });
  const ta = await api('POST', `/${iv._id}/room-access`, { token: t.token });
  assert.equal(sa.status, 200); assert.equal(ta.status, 200);
  assert.equal(sa.body.roomId, ta.body.roomId); assert.equal(sa.body.role, 'student'); assert.equal(ta.body.role, 'teacher');
  assert.ok(Array.isArray(sa.body.iceServers) && sa.body.iceServers.length > 0);
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: t2.token })).status, 403, 'unrelated teacher');
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: other.token })).status, 403, 'unrelated student');
  assert.equal((await api('POST', `/${iv._id}/room-access`)).status, 401);
  assert.equal((await api('POST', `/${iv._id}/cancel`, { token: other.token })).status, 403);
  assert.equal((await api('POST', `/${iv._id}/cancel`, { token: t2.token })).status, 403);
  assert.equal((await api('POST', `/${iv._id}/approve`, { token: t.token })).status, 200, 'approving twice is harmless');
});

test('reject-join sends the student back to waiting-for-teacher; release returns the request to the shared queue', async () => {
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' }); const t2 = await mkUser({ role: 'teacher' });
  const iv = (await assignFor(t, s)).body.interview;
  await api('POST', `/${iv._id}/join-request`, { token: s.token });
  let r = await api('POST', `/${iv._id}/reject-join`, { token: t.token, body: { reason: 'camera off' } });
  assert.equal(r.body.interview.status, 'ASSIGNED');
  await api('POST', `/${iv._id}/join-request`, { token: s.token });
  r = await api('POST', `/${iv._id}/release`, { token: t.token });
  assert.equal(r.body.interview.status, 'REQUESTED'); assert.equal(r.body.interview.teacher, null);
  assert.equal(ivDoc(iv._id).holdsTeacherSlot, false, 'teacher slot is freed');
  assert.equal((await api('POST', '/teacher/start', { token: t2.token, body: { interviewId: iv._id } })).status, 200, 'another teacher can now take it');
});

test('end + evaluate: only a RUNNING interview can be ended, only by its teacher; the call ending is NOT completion; the slot is kept until the evaluation is submitted', async () => {
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' }); const t2 = await mkUser({ role: 'teacher' });
  const iv = (await assignFor(t, s)).body.interview;
  assert.equal((await api('POST', `/${iv._id}/end`, { token: t.token })).status, 409, 'not started');
  await api('POST', `/${iv._id}/join-request`, { token: s.token });
  await api('POST', `/${iv._id}/approve`, { token: t.token });
  await svc.setPresence(iv._id, 'teacher', true); await svc.setPresence(iv._id, 'student', true);
  assert.equal(ivDoc(iv._id).status, 'CONNECTING');
  await svc.markConnected(iv._id);
  assert.equal(ivDoc(iv._id).status, 'IN_PROGRESS'); assert.ok(ivDoc(iv._id).startedAt);
  assert.equal((await api('POST', `/${iv._id}/end`, { token: t2.token })).status, 403);
  assert.equal((await api('POST', `/${iv._id}/end`, { token: s.token })).status, 403);
  const r = await api('POST', `/${iv._id}/end`, { token: t.token });
  assert.equal(r.status, 200); assert.equal(r.body.interview.status, 'EVALUATION_PENDING', 'leaving the call does not complete the interview');
  const d = ivDoc(iv._id);
  assert.ok(d.endedAt && d.startedAt && d.durationSeconds >= 0);
  assert.equal(d.holdsTeacherSlot, true, 'teacher still owes the evaluation'); assert.equal(d.isOpen, true);
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: s.token })).status, 409, 'the media room is closed');
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: t.token })).status, 409);
  assert.equal((await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } })).body.interview.status, 'EVALUATION_PENDING', 'no second request while evaluating');
  const s2 = await submittedStudent();
  assert.equal((await assignFor(t, s2)).status, 409, 'busy until the evaluation is submitted');
  // final submission completes it and frees the teacher
  const sub = await api('POST', `/${iv._id}/evaluation/submit`, { token: t.token, body: { scores: FULL } });
  assert.equal(sub.status, 200); assert.equal(sub.body.interview.status, 'COMPLETED');
  const done = ivDoc(iv._id);
  assert.equal(done.holdsTeacherSlot, false); assert.equal(done.isOpen, false);
  assert.equal((await api('POST', `/${iv._id}/approve`, { token: t.token })).status, 409);
  assert.equal((await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } })).body.code, 'ALREADY_COMPLETED');
  assert.equal((await assignFor(t, s2)).status, 200, 'the teacher is free again');
});

test('cancel: a student may cancel before approval only; a cancelled interview cannot be joined; a new request is then allowed', async () => {
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  const iv = (await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } })).body.interview;
  const r = await api('POST', `/${iv._id}/cancel`, { token: s.token, body: { reason: 'changed my mind' } });
  assert.equal(r.body.interview.status, 'CANCELLED'); assert.equal(ivDoc(iv._id).endReason, 'changed my mind');
  assert.equal((await api('POST', `/${iv._id}/join-request`, { token: s.token })).status, 409);
  const again = await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } });
  assert.equal(again.status, 201); assert.notEqual(again.body.interview._id, iv._id);
  // after approval the student can no longer cancel from the API (they leave the room; the teacher/admin ends it)
  await assignFor(t, s);
  await api('POST', `/${again.body.interview._id}/join-request`, { token: s.token });
  await api('POST', `/${again.body.interview._id}/approve`, { token: t.token });
  assert.equal((await api('POST', `/${again.body.interview._id}/cancel`, { token: s.token })).status, 409);
  assert.equal((await api('POST', `/${again.body.interview._id}/cancel`, { token: t.token, body: { reason: 'student absent' } })).body.interview.status, 'CANCELLED');
});

// ═════════════════ 6. real-time rooms (real socket.io) ═════════════════
const approvedPair = async (teacher) => {
  const s = await submittedStudent();
  const iv = (await assignFor(teacher, s)).body.interview;
  await api('POST', `/${iv._id}/join-request`, { token: s.token });
  await api('POST', `/${iv._id}/approve`, { token: teacher.token });
  return { s, iv };
};

test('rooms: join is authorised by the backend; anonymous, unrelated and unapproved users are refused', { skip: NO_CLIENT }, async () => {
  const t = await mkUser({ role: 'teacher' }); const t2 = await mkUser({ role: 'teacher' });
  const s = await submittedStudent(); const stranger = await submittedStudent();
  const iv = (await assignFor(t, s)).body.interview;

  const anon = await connect(undefined);
  assert.equal((await joinRoom(anon, iv._id)).code, 'UNAUTHENTICATED');
  const ts = await connect(t.token); const ss = await connect(s.token); const t2s = await connect(t2.token); const strs = await connect(stranger.token);
  assert.equal((await joinRoom(t2s, iv._id)).code, 'FORBIDDEN', 'another teacher');
  assert.equal((await joinRoom(strs, iv._id)).code, 'FORBIDDEN', 'another student');
  assert.equal((await joinRoom(ss, iv._id)).code, 'NOT_APPROVED', 'the student before approval');
  assert.equal((await joinRoom(ss, 'not-an-id')).code, 'NOT_FOUND');
  assert.equal((await joinRoom(ts, iv._id)).code, 'NOT_APPROVED', 'even the assigned teacher gets no room before the request is approved');
  assert.equal(ivDoc(iv._id).teacherPresent, false);
  await api('POST', `/${iv._id}/join-request`, { token: s.token });
  await api('POST', `/${iv._id}/approve`, { token: t.token });
  const tj = await joinRoom(ts, iv._id); // approved: the teacher may wait in the room for the student
  assert.equal(tj.ok, true); assert.equal(tj.role, 'teacher'); assert.equal(tj.peerPresent, false);
  assert.equal(ivDoc(iv._id).teacherPresent, true);
});

test('rooms: after approval both join; presence drives CONNECTING → IN_PROGRESS; signalling reaches only the peer', { skip: NO_CLIENT }, async () => {
  const t = await mkUser({ role: 'teacher' });
  const { s, iv } = await approvedPair(t);
  const ts = await connect(t.token); const ss = await connect(s.token);
  await joinRoom(ts, iv._id);
  const peerJoined = waitFor(ts, 'interview:peer-joined');
  const sj = await joinRoom(ss, iv._id);
  assert.equal(sj.ok, true); assert.equal(sj.peerPresent, true);
  assert.equal((await peerJoined).role, 'student');
  assert.equal(ivDoc(iv._id).status, 'CONNECTING'); assert.equal(ivDoc(iv._id).studentPresent, true);

  const got = waitFor(ss, 'interview:signal');
  ts.emit('interview:signal', { data: { type: 'offer', sdp: 'v=0 fake' } });
  const sig = await got;
  assert.equal(sig.data.type, 'offer'); assert.equal(sig.from, 'teacher');

  ts.emit('interview:connected'); ss.emit('interview:connected');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(ivDoc(iv._id).status, 'IN_PROGRESS'); assert.ok(ivDoc(iv._id).startedAt);
});

test('rooms: a quick leave + re-join from the SAME connection (page re-entry / Try again) ends with the participant present and the peer told in order', { skip: NO_CLIENT }, async () => {
  const t = await mkUser({ role: 'teacher' });
  const { s, iv } = await approvedPair(t);
  const ts = await connect(t.token); const ss = await connect(s.token);
  await joinRoom(ts, iv._id); await joinRoom(ss, iv._id);
  const seen = []; ss.on('interview:peer-left', () => seen.push('left')); ss.on('interview:peer-joined', () => seen.push('joined'));
  ts.emit('interview:leave');                   // the old page instance cleans up ...
  const again = await joinRoom(ts, iv._id);     // ... and the new instance joins at once, on the same socket
  assert.equal(again.ok, true); assert.equal(again.peerPresent, true);
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(seen, ['left', 'joined'], 'departure is announced before the new arrival, never after it');
  assert.equal(ivDoc(iv._id).teacherPresent, true, 'the re-joined teacher is not marked absent by the late leave bookkeeping');
  const s3 = await mkUser({ role: 'teacher' }); const ghost = await connect(s3.token);
  assert.equal((await joinRoom(ghost, iv._id)).code, 'FORBIDDEN', 'still private');
});

test('SIMULTANEOUS interviews: separate rooms, no signalling or events cross over, ending one leaves the other running', { skip: NO_CLIENT }, async () => {
  const nikhil = await mkUser({ role: 'teacher', name: 'Nikhil Sir' }); const kruti = await mkUser({ role: 'teacher', name: 'Kruti Mam' });
  const A = await approvedPair(nikhil); const B = await approvedPair(kruti);
  assert.notEqual(ivDoc(A.iv._id).roomId, ivDoc(B.iv._id).roomId, 'unique room ids');

  const [nS, tuS, kS, diS] = await Promise.all([connect(nikhil.token), connect(A.s.token), connect(kruti.token), connect(B.s.token)]);
  for (const [c, id] of [[nS, A.iv._id], [tuS, A.iv._id], [kS, B.iv._id], [diS, B.iv._id]]) assert.equal((await joinRoom(c, id)).ok, true);
  // cross-room attempts are refused
  assert.equal((await joinRoom(tuS, B.iv._id)).ok, false, "Tushar cannot enter Dikshita's room");
  assert.equal((await joinRoom(kS, A.iv._id)).code, 'FORBIDDEN', "Kruti cannot enter Nikhil's room");
  for (const c of [nS, tuS, kS, diS]) c.emit('interview:connected');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(ivDoc(A.iv._id).status, 'IN_PROGRESS'); assert.equal(ivDoc(B.iv._id).status, 'IN_PROGRESS', 'both live at the same time');

  // signalling stays inside each room
  const toTushar = waitFor(tuS, 'interview:signal');
  const leakA = silent(diS, 'interview:signal'); const leakB = silent(kS, 'interview:signal');
  nS.emit('interview:signal', { data: { type: 'offer', sdp: 'room A' } });
  assert.equal((await toTushar).data.sdp, 'room A');
  await leakA; await leakB;
  const toDik = waitFor(diS, 'interview:signal'); const leakC = silent(tuS, 'interview:signal');
  kS.emit('interview:signal', { data: { type: 'offer', sdp: 'room B' } });
  assert.equal((await toDik).data.sdp, 'room B'); await leakC;

  // ending room A does not touch room B
  const ended = waitFor(tuS, 'interview:ended'); const bQuiet = silent(diS, 'interview:ended', 400);
  const done = await api('POST', `/${A.iv._id}/end`, { token: nikhil.token });
  assert.equal(done.status, 200);
  assert.equal((await ended).status, 'EVALUATION_PENDING'); await bQuiet;
  assert.equal(ivDoc(A.iv._id).status, 'EVALUATION_PENDING'); assert.equal(ivDoc(B.iv._id).status, 'IN_PROGRESS');
  assert.equal((await api('POST', `/${B.iv._id}/room-access`, { token: B.s.token })).status, 200, 'room B still usable');
  const stillWorks = waitFor(diS, 'interview:signal');
  kS.emit('interview:signal', { data: { type: 'ice', c: 1 } });
  assert.equal((await stillWorks).data.type, 'ice');

  // a disconnect in room B does not corrupt room A's finished record
  diS.close();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(ivDoc(B.iv._id).studentPresent, false); assert.equal(ivDoc(B.iv._id).status, 'IN_PROGRESS', 'a dropped student does not end the interview');
  assert.equal(ivDoc(A.iv._id).status, 'EVALUATION_PENDING');
});

test('rooms: reconnect replaces the old tab of the same user (same interview), never a third person', { skip: NO_CLIENT }, async () => {
  const t = await mkUser({ role: 'teacher' }); const { s, iv } = await approvedPair(t);
  const ts = await connect(t.token); const s1 = await connect(s.token);
  await joinRoom(ts, iv._id); await joinRoom(s1, iv._id);
  const replaced = waitFor(s1, 'interview:replaced');
  const s2 = await connect(s.token);
  const j = await joinRoom(s2, iv._id);
  assert.equal(j.ok, true); await replaced;
  s1.close(); await new Promise((r) => setTimeout(r, 200));
  assert.equal(ivDoc(iv._id).studentPresent, true, 'presence stays true while the new tab is connected');
  const peerLeft = waitFor(ts, 'interview:peer-left');
  s2.close(); await peerLeft;
  assert.equal(ivDoc(iv._id).studentPresent, false);
  const s3 = await connect(s.token);
  assert.equal((await joinRoom(s3, iv._id)).ok, true, 'rejoin to the SAME interview');
});

test('rooms: cancel by the server closes the room and later joins are refused', { skip: NO_CLIENT }, async () => {
  const t = await mkUser({ role: 'teacher' }); const { s, iv } = await approvedPair(t);
  const ts = await connect(t.token); const ss = await connect(s.token);
  await joinRoom(ts, iv._id); await joinRoom(ss, iv._id);
  const ended = waitFor(ss, 'interview:ended');
  await api('POST', `/${iv._id}/cancel`, { token: t.token, body: { reason: 'teacher unwell' } });
  assert.equal((await ended).status, 'CANCELLED');
  const again = await connect(s.token);
  assert.equal((await joinRoom(again, iv._id)).ok, false);
  ss.emit('interview:signal', { data: { type: 'offer' } }); // a stale client talks into the void
  await silent(ts, 'interview:signal');
});

// ═════════════════ 7. admin ═════════════════
test('admin routes are admin-only (students and teachers get 403, anonymous 401)', async () => {
  const s = await mkUser(); const t = await mkUser({ role: 'teacher' }); const a = await mkUser({ role: 'admin' });
  for (const [m, u, b] of [['GET', '/admin/stats'], ['GET', '/admin/list'], ['GET', '/admin/export'], ['GET', '/admin/settings'], ['PUT', '/admin/settings', { requestsEnabled: false }], ['POST', '/admin/recover-stale', {}]]) {
    assert.equal((await api(m, u, { token: s.token, body: b })).status, 403, `student ${m} ${u}`);
    assert.equal((await api(m, u, { token: t.token, body: b })).status, 403, `teacher ${m} ${u}`);
    assert.equal((await api(m, u, { body: b })).status, 401, `anon ${m} ${u}`);
  }
  assert.equal((await api('GET', '/admin/stats', { token: a.token })).status, 200);
});

test('admin stats come from real records and never double-count', async () => {
  M.TeacherInterview.docs = []; M.OlympiadAttempt.docs = []; M.OlympiadPayment.docs = []; M.User.docs = []; M.OlympiadExam.docs = [];
  const admin = await mkUser({ role: 'admin' });
  const t1 = await mkUser({ role: 'teacher' }); const t2 = await mkUser({ role: 'teacher' }); await mkUser({ role: 'teacher' });
  const exam = await mkExam(6);
  const mk = async () => submittedStudent({ exam, standard: 6 });
  const [a, b, c, d, e] = [await mk(), await mk(), await mk(), await mk(), await mk()];
  const start = (t, st) => assignFor(t, st);
  await api('POST', '/request', { token: a.token, body: { examId: String(exam._id) } });                       // REQUESTED
  await start(t1, b);                                                                                          // ASSIGNED
  const ivC = (await start(t2, c)).body.interview; await api('POST', `/${ivC._id}/join-request`, { token: c.token }); // WAITING
  await api('POST', '/request', { token: d.token, body: { examId: String(exam._id) } });
  const ivD = (await api('POST', '/request', { token: d.token, body: { examId: String(exam._id) } })).body.interview;
  await api('POST', `/${ivD._id}/cancel`, { token: d.token });                                                  // CANCELLED
  const st = (await api('GET', '/admin/stats', { token: admin.token })).body;
  assert.equal(st.stats.eligibleStudents, 5); assert.equal(st.stats.notRequested, 1, 'only e has no interview record at all (d has a cancelled one)');
  assert.equal(st.stats.pending, 1); assert.equal(st.stats.assigned, 1); assert.equal(st.stats.waitingApproval, 1);
  assert.equal(st.stats.cancelled, 1); assert.equal(st.stats.active, 0); assert.equal(st.stats.completed, 0);
  const total = ['pending', 'assigned', 'waitingApproval', 'active', 'completed', 'cancelled', 'failed'].reduce((n, k) => n + st.stats[k], 0);
  assert.equal(total, M.TeacherInterview.docs.length, 'every interview is counted in exactly one bucket');
  assert.equal(st.stats.teachersTotal, 3); assert.equal(st.stats.teachersAvailable, 1, 'two teachers hold a live interview');
  void e;
});

test('admin: list + filters, assign/reassign waiting interviews, never silently move a live one, cancel, audit trail', async () => {
  M.TeacherInterview.docs = []; M.OlympiadAttempt.docs = []; M.OlympiadPayment.docs = [];
  const admin = await mkUser({ role: 'admin' });
  const t1 = await mkUser({ role: 'teacher', name: 'Alpha' }); const t2 = await mkUser({ role: 'teacher', name: 'Beta' });
  const s = await submittedStudent({ name: 'Zed Student' }); const s2 = await submittedStudent();
  const iv = (await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } })).body.interview;

  let r = await api('POST', `/admin/${iv._id}/assign`, { token: admin.token, body: { teacherId: String(t1.user._id) } });
  assert.equal(r.status, 200); assert.equal(r.body.interview.status, 'ASSIGNED'); assert.equal(r.body.interview.teacher, String(t1.user._id));
  r = await api('POST', `/admin/${iv._id}/assign`, { token: admin.token, body: { teacherId: String(t2.user._id) } });
  assert.equal(r.status, 200, 'a waiting interview can be reassigned'); assert.equal(r.body.interview.teacher, String(t2.user._id));
  assert.equal(ivDoc(iv._id).holdsTeacherSlot, true);
  assert.equal((await api('POST', `/admin/${iv._id}/assign`, { token: admin.token, body: { teacherId: 'bad' } })).status, 400);
  const pendingTeacher = await mkUser({ role: 'teacher', approved: false });
  assert.equal((await api('POST', `/admin/${iv._id}/assign`, { token: admin.token, body: { teacherId: String(pendingTeacher.user._id) } })).status, 404);

  // t1 is free, t2 is busy: assigning a second interview to t2 is refused
  const iv2 = (await api('POST', '/request', { token: s2.token, body: { examId: String(s2.exam._id) } })).body.interview;
  assert.equal((await api('POST', `/admin/${iv2._id}/assign`, { token: admin.token, body: { teacherId: String(t2.user._id) } })).body.code, 'TEACHER_BUSY');

  // once approved (live) it cannot be reassigned silently
  await api('POST', `/${iv._id}/join-request`, { token: s.token }); await api('POST', `/${iv._id}/approve`, { token: t2.token });
  r = await api('POST', `/admin/${iv._id}/assign`, { token: admin.token, body: { teacherId: String(t1.user._id) } });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'ACTIVE_SESSION');

  const list = (await api('GET', '/admin/list', { token: admin.token })).body.interviews;
  assert.equal(list.length, 2);
  const row = list.find((x) => x._id === iv._id);
  assert.equal(row.teacher.name, 'Beta'); assert.equal(row.student.name, 'Zed Student'); assert.equal(row.paymentStatus, 'SUCCESS'); assert.equal(row.submissionStatus, 'SUBMITTED');
  assert.equal((await api('GET', '/admin/list?status=APPROVED', { token: admin.token })).body.interviews.length, 1);
  assert.equal((await api('GET', '/admin/list?q=zed', { token: admin.token })).body.interviews.length, 1);
  assert.equal((await api('GET', `/admin/list?teacher=${t2.user._id}`, { token: admin.token })).body.interviews.length, 1);
  assert.equal((await api('GET', `/admin/list?standard=${row.standard}`, { token: admin.token })).body.interviews.length >= 1, true);

  r = await api('POST', `/${iv._id}/cancel`, { token: admin.token, body: { reason: 'admin: duplicate' } });
  assert.equal(r.body.interview.status, 'CANCELLED');
  const detail = (await api('GET', `/admin/${iv._id}`, { token: admin.token })).body.interview;
  assert.deepEqual(detail.audit.map((a) => a.action), ['REQUESTED', 'ASSIGNED', 'ASSIGNED', 'JOIN_REQUESTED', 'APPROVED', 'CANCELLED']);
  assert.ok(!('roomId' in detail));
});

test('stale recovery: closes only sessions with NOBODY present and no recent activity, frees the teacher; live ones are untouched', async () => {
  M.TeacherInterview.docs = []; M.OlympiadAttempt.docs = []; M.OlympiadPayment.docs = [];
  const admin = await mkUser({ role: 'admin' });
  const t1 = await mkUser({ role: 'teacher' }); const t2 = await mkUser({ role: 'teacher' }); const t3 = await mkUser({ role: 'teacher' });
  const A = await approvedPair(t1); const B = await approvedPair(t2); const C = await approvedPair(t3);
  const old = new Date(Date.now() - 60 * 60 * 1000);
  ivDoc(A.iv._id).lastActivityAt = old;                                                    // abandoned: nobody present, long idle
  ivDoc(B.iv._id).lastActivityAt = old; ivDoc(B.iv._id).teacherPresent = true;             // someone still connected
  ivDoc(C.iv._id).lastActivityAt = new Date();                                             // idle only a moment
  assert.equal((await api('GET', '/admin/stats', { token: admin.token })).body.stats.stale, 1);
  const flagged = (await api('GET', '/admin/list', { token: admin.token })).body.interviews;
  assert.deepEqual(flagged.filter((x) => x.stale).map((x) => x._id), [A.iv._id]);

  const r = await api('POST', '/admin/recover-stale', { token: admin.token, body: {} });
  assert.equal(r.body.recovered, 1); assert.deepEqual(r.body.ids, [A.iv._id]);
  assert.equal(ivDoc(A.iv._id).status, 'FAILED'); assert.equal(ivDoc(A.iv._id).endReason, 'STALE_RECOVERED'); assert.equal(ivDoc(A.iv._id).holdsTeacherSlot, false);
  assert.equal(ivDoc(B.iv._id).status, 'APPROVED'); assert.equal(ivDoc(C.iv._id).status, 'APPROVED');
  assert.equal((await api('GET', '/admin/stats', { token: admin.token })).body.stats.failed, 1);
  // the teacher of the recovered session can interview again
  const s = await submittedStudent();
  assert.equal((await assignFor(t1, s)).status, 200);
  assert.equal((await svc.recoverStale()).recovered, 0, 'running it again changes nothing');
});

test('settings: disabling NEW requests blocks new requests but never touches running interviews; re-enabling restores them', async () => {
  M.TeacherInterview.docs = []; M.OlympiadAttempt.docs = []; M.OlympiadPayment.docs = [];
  const admin = await mkUser({ role: 'admin' }); const t = await mkUser({ role: 'teacher' });
  const live = await approvedPair(t);
  const waiting = await submittedStudent(); const fresh = await submittedStudent();
  await api('POST', '/request', { token: waiting.token, body: { examId: String(waiting.exam._id) } });
  assert.equal((await api('PUT', '/admin/settings', { token: admin.token, body: { requestsEnabled: 'no' } })).status, 400);
  assert.equal((await api('PUT', '/admin/settings', { token: admin.token, body: { requestsEnabled: false } })).body.settings.requestsEnabled, false);
  const blocked = await api('POST', '/request', { token: fresh.token, body: { examId: String(fresh.exam._id) } });
  assert.equal(blocked.status, 403); assert.equal(blocked.body.code, 'REQUESTS_DISABLED');
  assert.equal((await api('POST', '/teacher/start', { token: (await mkUser({ role: 'teacher' })).token, body: { studentId: String(fresh.user._id), examId: String(fresh.exam._id) } })).status, 403, 'a teacher cannot create a request for a student either');
  assert.equal(ivDoc(live.iv._id).status, 'APPROVED', 'a running interview is untouched');
  assert.equal((await api('POST', `/${live.iv._id}/room-access`, { token: live.s.token })).status, 200);
  assert.equal((await api('POST', '/request', { token: waiting.token, body: { examId: String(waiting.exam._id) } })).status, 200, 'an existing request is still returned');
  await api('PUT', '/admin/settings', { token: admin.token, body: { requestsEnabled: true } });
  assert.equal((await api('POST', '/request', { token: fresh.token, body: { examId: String(fresh.exam._id) } })).status, 201);
});

test('CSV export: metadata only (no room ids / tokens), spreadsheet-injection safe, filterable', async () => {
  M.TeacherInterview.docs = []; M.OlympiadAttempt.docs = []; M.OlympiadPayment.docs = [];
  const admin = await mkUser({ role: 'admin' }); const t = await mkUser({ role: 'teacher', name: '=cmd|calc' });
  const s = await submittedStudent({ name: 'Anu, "A" Kale' });
  await assignFor(t, s);
  const res = await fetch(`${BASE}/api/interviews/admin/export`, { headers: { Authorization: `Bearer ${admin.token}` } });
  const csv = await res.text();
  assert.equal(res.status, 200); assert.match(res.headers.get('content-type'), /text\/csv/);
  assert.match(csv, /^Interview ID,Student,Student Email,Standard,Exam,Teacher,Status,Requested At,Started At,Ended At,Duration \(s\),Ended By,Reason/);
  assert.ok(csv.includes('"Anu, ""A"" Kale"')); assert.ok(csv.includes("'=cmd|calc"), 'formula prefix neutralised');
  assert.ok(!csv.includes(ivDoc(M.TeacherInterview.docs[0]._id).roomId), 'no room id in the report');
  assert.ok(!/token|secret|credential/i.test(csv));
  const filtered = await fetch(`${BASE}/api/interviews/admin/export?status=COMPLETED`, { headers: { Authorization: `Bearer ${admin.token}` } });
  assert.equal((await filtered.text()).trim().split('\n').length, 1, 'header only when nothing matches');
});

test('ICE servers: STUN by default; TURN only when configured and only inside the authorised room-access response', async () => {
  assert.ok(svc.iceServers().every((s) => !s.credential));
  process.env.INTERVIEW_TURN_URLS = 'turn:turn.example.com:3478'; process.env.INTERVIEW_TURN_USERNAME = 'u'; process.env.INTERVIEW_TURN_CREDENTIAL = 'p';
  try {
    assert.equal(svc.iceServers().filter((s) => s.credential).length, 1);
    const t = await mkUser({ role: 'teacher' }); const { s, iv } = await approvedPair(t);
    assert.ok((await api('POST', `/${iv._id}/room-access`, { token: s.token })).body.iceServers.some((x) => x.credential === 'p'));
    assert.ok(!(await api('GET', `/${iv._id}`, { token: s.token })).text.includes('turn.example.com'), 'not in ordinary responses');
  } finally { delete process.env.INTERVIEW_TURN_URLS; delete process.env.INTERVIEW_TURN_USERNAME; delete process.env.INTERVIEW_TURN_CREDENTIAL; }
});

test('detail endpoint: participants and teachers can read; strangers cannot; no audit or room data', async () => {
  const t = await mkUser({ role: 'teacher' }); const t2 = await mkUser({ role: 'teacher' });
  const { s, iv } = await approvedPair(t); const stranger = await submittedStudent();
  const mine = await api('GET', `/${iv._id}`, { token: s.token });
  assert.equal(mine.status, 200); assert.equal(mine.body.role, 'student'); assert.ok(!('audit' in mine.body.interview)); assert.ok(!('roomId' in mine.body.interview));
  assert.equal((await api('GET', `/${iv._id}`, { token: t.token })).body.role, 'teacher');
  assert.equal((await api('GET', `/${iv._id}`, { token: t2.token })).status, 200, 'other teachers see the shared-queue entry');
  assert.equal((await api('GET', `/${iv._id}`, { token: stranger.token })).status, 403);
  assert.equal((await api('GET', '/000000000000000000000000', { token: s.token })).status, 404);
});

test('the AI Interview model and routes are untouched by this feature', () => {
  const src = fs.readFileSync(path.join(SRC, 'routes', 'interviews.js'), 'utf8');
  assert.ok(!/aiInterview|AIInterview/i.test(src));
  assert.notEqual(require('../models/TeacherInterview'), require('../models/TeacherInterview').AIInterview);
});

// ═════════════════ 8. Live-Classes style accept, evaluation + marks, completion logic ═════════════════
/** student requests, the teacher ACCEPTS from the waiting list, both connect → IN_PROGRESS */
const runningPair = async (teacher, studentOpts = {}) => {
  const s = await submittedStudent(studentOpts);
  const iv = (await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } })).body.interview;
  const acc = await api('POST', `/${iv._id}/accept`, { token: teacher.token });
  assert.equal(acc.status, 200, JSON.stringify(acc.body));
  await svc.setPresence(iv._id, 'teacher', true); await svc.setPresence(iv._id, 'student', true); await svc.markConnected(iv._id);
  assert.equal(ivDoc(iv._id).status, 'IN_PROGRESS');
  return { s, iv };
};
const evalDocs = (id) => M.InterviewEvaluation.docs.filter((d) => String(d.interview) === String(id));

test('accept: the waiting request is claimed AND approved in one atomic step; exactly one of several teachers wins; the student then may enter', async () => {
  const s = await submittedStudent();
  const [t1, t2, t3] = [await mkUser({ role: 'teacher' }), await mkUser({ role: 'teacher' }), await mkUser({ role: 'teacher' })];
  const iv = (await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } })).body.interview;
  assert.equal(iv.status, 'REQUESTED');
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: s.token })).status, 409, 'cannot enter before a teacher accepts');
  assert.equal((await api('POST', `/${iv._id}/accept`, { token: s.token })).status, 403, 'students cannot accept');
  const results = await Promise.all([t1, t2, t3].map((t) => api('POST', `/${iv._id}/accept`, { token: t.token })));
  assert.equal(results.filter((r) => r.status === 200).length, 1, 'exactly one winner');
  assert.deepEqual(results.filter((r) => r.status !== 200).map((r) => r.status), [409, 409]);
  const winner = results.findIndex((r) => r.status === 200);
  const d = ivDoc(iv._id);
  assert.equal(d.status, 'APPROVED'); assert.equal(String(d.teacher), String([t1, t2, t3][winner].user._id)); assert.equal(d.holdsTeacherSlot, true);
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: s.token })).status, 200, 'approved student may enter');
  const again = await api('POST', `/${iv._id}/accept`, { token: [t1, t2, t3][winner].token });
  assert.equal(again.status, 200, 'accepting your own interview again is harmless');
  // a busy teacher cannot accept a second one
  const s2 = await submittedStudent(); const iv2 = (await api('POST', '/request', { token: s2.token, body: { examId: String(s2.exam._id) } })).body.interview;
  const busy = await api('POST', `/${iv2._id}/accept`, { token: [t1, t2, t3][winner].token });
  assert.equal(busy.status, 409); assert.equal(busy.body.code, 'TEACHER_BUSY');
});

test('scores: whole numbers 0-10 only; invalid values are rejected; totals/percentages are computed by the server and a client total is ignored', async () => {
  const t = await mkUser({ role: 'teacher' }); const { iv } = await runningPair(t);
  const put = (scores, extra = {}) => api('PUT', `/${iv._id}/evaluation`, { token: t.token, body: { scores, ...extra } });
  for (const bad of [11, -1, 7.5, 'abc', true, [], {}, '1e1', ' ', '10.0']) {
    const r = await put({ communication: bad });
    if (bad === ' ') { assert.equal(r.status, 400, 'blank-ish string rejected'); continue; }
    assert.equal(r.status, 400, `rejects ${JSON.stringify(bad)}`); assert.equal(r.body.code, 'INVALID_SCORE');
  }
  assert.equal((await put({ communication: '8' })).status, 200, 'digit string accepted as 8');
  // client-supplied totals are ignored: 8+9+7+8+8 = 40 → 80%
  const r = await put(FULL, { totalMarks: 50, percentage: 100, maxMarks: 999 });
  assert.equal(r.status, 200); assert.equal(r.body.evaluation.totalMarks, 40); assert.equal(r.body.evaluation.percentage, 80); assert.equal(r.body.evaluation.maxMarks, 50);
  assert.deepEqual(svc.totals({ communication: 10, confidence: 10, subjectKnowledge: 10, listening: 10, logicalThinking: 10 }), { totalMarks: 50, maxMarks: 50, percentage: 100 });
  assert.equal(svc.totals({ communication: 7, confidence: 7, subjectKnowledge: 7, listening: 7, logicalThinking: 7 }).percentage, 70);
  assert.equal(svc.totals({ communication: 5, confidence: 5, subjectKnowledge: 5, listening: 5, logicalThinking: 5 }).percentage, 50);
  assert.ok(svc.totals({ communication: 10, confidence: 10, subjectKnowledge: 10, listening: 10, logicalThinking: 10, extra: 99 }).totalMarks <= 50, 'unknown criteria never add marks');
  const stored = evalDocs(iv._id)[0];
  assert.equal(stored.totalMarks, 40); assert.equal(stored.state, 'DRAFT');
  assert.equal(M.TeacherInterview.docs.find((d) => String(d._id) === String(iv._id)).status, 'IN_PROGRESS', 'a draft never changes the interview status');
});

test('evaluation: draft → incomplete cannot be finalised → authorised teacher submits once → locked; interview completes only then', async () => {
  const t = await mkUser({ role: 'teacher' }); const t2 = await mkUser({ role: 'teacher' });
  const { s, iv } = await runningPair(t);
  const sub = (token, body) => api('POST', `/${iv._id}/evaluation/submit`, { token, body });
  assert.equal((await sub(t.token, { scores: FULL })).status, 409, 'cannot submit while the call is still running');
  await api('POST', `/${iv._id}/end`, { token: t.token });
  assert.equal(ivDoc(iv._id).status, 'EVALUATION_PENDING');

  // draft is saved and can be read back after "leaving"
  const dr = await api('PUT', `/${iv._id}/evaluation`, { token: t.token, body: { scores: { communication: 6, confidence: 7 }, remarks: 'Draft remark', strengths: 'Clear voice' } });
  assert.equal(dr.status, 200); assert.equal(dr.body.evaluation.state, 'DRAFT'); assert.equal(dr.body.evaluation.totalMarks, 13);
  const back = await api('GET', `/${iv._id}/evaluation`, { token: t.token });
  assert.equal(back.body.evaluation.remarks, 'Draft remark'); assert.equal(back.body.criteria.length, 5);
  assert.deepEqual(back.body.criteria.map((c) => c.max), [10, 10, 10, 10, 10]);

  // incomplete → refused, interview still not completed
  const inc = await sub(t.token, { scores: { communication: 6, confidence: 7 } });
  assert.equal(inc.status, 400); assert.equal(inc.body.code, 'INCOMPLETE_EVALUATION');
  assert.equal(ivDoc(iv._id).status, 'EVALUATION_PENDING');

  // other teacher / student / anonymous cannot read, save or submit
  for (const [m, u, b] of [['GET', `/${iv._id}/evaluation`], ['PUT', `/${iv._id}/evaluation`, { scores: FULL }], ['POST', `/${iv._id}/evaluation/submit`, { scores: FULL }]]) {
    assert.equal((await api(m, u, { token: t2.token, body: b })).status, 403, `other teacher ${m}`);
    assert.equal((await api(m, u, { token: s.token, body: b })).status, 403, `student ${m}`);
    assert.equal((await api(m, u, { body: b })).status, 401, `anon ${m}`);
  }
  assert.equal(ivDoc(iv._id).status, 'EVALUATION_PENDING');

  // the same submit fired three times at once → ONE final result
  const before = Date.now();
  const rs = await Promise.all([1, 2, 3].map(() => sub(t.token, { scores: FULL, remarks: 'Confident', strengths: 'Vocabulary', improvements: 'Pace' })));
  assert.ok(rs.every((r) => r.status === 200), JSON.stringify(rs.map((r) => r.body)));
  assert.equal(evalDocs(iv._id).length, 1, 'no duplicate final results');
  const ev = evalDocs(iv._id)[0];
  assert.equal(ev.state, 'SUBMITTED'); assert.equal(ev.totalMarks, 40); assert.equal(ev.percentage, 80);
  assert.equal(String(ev.teacher), String(t.user._id), 'the submitting teacher is recorded'); assert.equal(String(ev.student), String(s.user._id));
  assert.ok(ev.submittedAt && new Date(ev.submittedAt).getTime() >= before - 1000);
  const d = ivDoc(iv._id);
  assert.equal(d.status, 'COMPLETED'); assert.equal(d.holdsTeacherSlot, false); assert.equal(d.isOpen, false);
  const firstSubmittedAt = String(ev.submittedAt);

  // locked: no overwrite by draft or by a different second submission
  assert.equal((await api('PUT', `/${iv._id}/evaluation`, { token: t.token, body: { scores: { communication: 1 } } })).status, 409);
  const again = await sub(t.token, { scores: { communication: 0, confidence: 0, subjectKnowledge: 0, listening: 0, logicalThinking: 0 } });
  assert.equal(again.status, 200); assert.equal(again.body.alreadySubmitted, true);
  assert.equal(evalDocs(iv._id)[0].totalMarks, 40, 'the first final result is untouched'); assert.equal(String(evalDocs(iv._id)[0].submittedAt), firstSubmittedAt);
});

test('a teacher who leaves the room / a network drop never completes the interview; only the submitted evaluation does', async () => {
  const t = await mkUser({ role: 'teacher' }); const { iv } = await runningPair(t);
  await svc.setPresence(iv._id, 'teacher', false); await svc.setPresence(iv._id, 'student', false);
  assert.equal(ivDoc(iv._id).status, 'IN_PROGRESS', 'leaving does not complete');
  await api('POST', `/${iv._id}/end`, { token: t.token });
  const stale = await svc.recoverStale({ staleMs: 0, now: new Date(Date.now() + 3600e3) });
  assert.ok(!stale.ids.includes(String(iv._id)), 'an interview waiting for its evaluation is never swept as stale');
  assert.equal(ivDoc(iv._id).status, 'EVALUATION_PENDING');
});

test('student results: only FINAL evaluations of their own interview; drafts and pending evaluations stay hidden; exam marks stay separate', async () => {
  await svc.setResultsMode({ _id: ADMIN_ID }, 'published'); // (the release rules themselves are tested in 'INTERVIEW RESULTS')
  const t = await mkUser({ role: 'teacher' });
  const { s, iv } = await runningPair(t, { score: 37 });
  const other = await submittedStudent();
  await api('POST', `/${iv._id}/end`, { token: t.token });
  await api('PUT', `/${iv._id}/evaluation`, { token: t.token, body: { scores: FULL, remarks: 'SECRET-DRAFT-NOTE' } });
  let r = await api('GET', '/results', { token: s.token });
  assert.equal(r.status, 200); assert.equal(r.body.results.length, 0);
  assert.equal(r.body.pending.length, 1); assert.match(r.body.pending[0].message, /has not been submitted yet/);
  assert.ok(!JSON.stringify(r.body).includes('SECRET-DRAFT-NOTE'), 'drafts are never exposed');
  const ov = await api('GET', '/mine', { token: s.token });
  assert.equal(ov.body.byExam[String(s.exam._id)].stage, 'EVALUATION_PENDING'); assert.equal(ov.body.byExam[String(s.exam._id)].workflowComplete, false);

  await api('POST', `/${iv._id}/evaluation/submit`, { token: t.token, body: { scores: FULL, remarks: 'Confident', strengths: 'Vocabulary', improvements: 'Pace' } });
  r = await api('GET', '/results', { token: s.token });
  assert.equal(r.body.results.length, 1); assert.equal(r.body.pending.length, 0);
  const res = r.body.results[0];
  assert.equal(res.totalMarks, 40); assert.equal(res.maxMarks, 50); assert.equal(res.percentage, 80);
  assert.deepEqual(res.scores.map((x) => [x.label, x.score, x.max]), [['Communication Skills', 8, 10], ['Confidence and Self-Presentation', 9, 10], ['Subject Knowledge and Understanding', 7, 10], ['Listening Skills and Comprehension', 8, 10], ['Logical Thinking and Problem-Solving', 8, 10]]);
  assert.equal(res.remarks, 'Confident'); assert.equal(res.strengths, 'Vocabulary'); assert.equal(res.improvements, 'Pace'); assert.ok(res.teacher.name && res.exam.title && res.student.name && res.interviewDate);
  assert.ok(!('roomId' in res) && !('audit' in res), 'no internals');
  assert.equal(M.OlympiadAttempt.docs.find((a) => String(a.student) === String(s.user._id)).score, 37, 'Olympiad exam marks are untouched and separate');
  assert.ok(!('score' in res));
  // another student sees nothing of it; teachers/anonymous cannot use the student endpoint
  assert.equal((await api('GET', '/results', { token: other.token })).body.results.length, 0);
  assert.equal((await api('GET', '/results', { token: t.token })).status, 403);
  assert.equal((await api('GET', '/results')).status, 401);
  const done = await api('GET', '/mine', { token: s.token });
  assert.equal(done.body.byExam[String(s.exam._id)].stage, 'COMPLETED'); assert.equal(done.body.byExam[String(s.exam._id)].workflowComplete, true);
  assert.equal(done.body.byExam[String(s.exam._id)].evaluation.totalMarks, 40);
});

test('workflow stage for the Exams page: LOCKED → AVAILABLE → REQUESTED → IN_PROGRESS → EVALUATION_PENDING → COMPLETED; cancelled/failed never count as completed', async () => {
  const t = await mkUser({ role: 'teacher' });
  const unsubmitted = await mkUser(); const ex = await mkExam(5); await pay(unsubmitted.user, ex);
  const stageOf = async (u, exam) => (await api('GET', '/mine', { token: u.token })).body.byExam[String(exam._id)];
  assert.equal((await stageOf(unsubmitted, ex)).stage, 'LOCKED');

  const s = await submittedStudent();
  assert.equal((await stageOf(s, s.exam)).stage, 'AVAILABLE');
  const iv = (await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } })).body.interview;
  assert.equal((await stageOf(s, s.exam)).stage, 'REQUESTED');
  await api('POST', `/${iv._id}/accept`, { token: t.token });
  assert.equal((await stageOf(s, s.exam)).stage, 'IN_PROGRESS');
  await svc.setPresence(iv._id, 'teacher', true); await svc.setPresence(iv._id, 'student', true); await svc.markConnected(iv._id);
  assert.equal((await stageOf(s, s.exam)).stage, 'IN_PROGRESS');
  await api('POST', `/${iv._id}/end`, { token: t.token });
  assert.equal((await stageOf(s, s.exam)).stage, 'EVALUATION_PENDING');
  await api('POST', `/${iv._id}/evaluation/submit`, { token: t.token, body: { scores: FULL } });
  assert.equal((await stageOf(s, s.exam)).stage, 'COMPLETED');

  // cancelled → can request again; failed → same. Neither is "completed".
  const c = await submittedStudent();
  const civ = (await api('POST', '/request', { token: c.token, body: { examId: String(c.exam._id) } })).body.interview;
  await api('POST', `/${civ._id}/cancel`, { token: c.token });
  let o = await stageOf(c, c.exam); assert.equal(o.stage, 'AVAILABLE'); assert.equal(o.workflowComplete, false);
  const again = await api('POST', '/request', { token: c.token, body: { examId: String(c.exam._id) } });
  assert.equal(again.status, 201, 'a new request is allowed after a cancellation');
  const f = await submittedStudent();
  const fiv = (await api('POST', '/request', { token: f.token, body: { examId: String(f.exam._id) } })).body.interview;
  const t2 = await mkUser({ role: 'teacher' });
  await api('POST', `/${fiv._id}/accept`, { token: t2.token });
  await svc.recoverStale({ staleMs: 0, now: new Date(Date.now() + 3600e3) });
  assert.equal(ivDoc(fiv._id).status, 'FAILED');
  o = await stageOf(f, f.exam); assert.equal(o.stage, 'AVAILABLE'); assert.equal(o.workflowComplete, false);
});

test('admin: sees evaluations, corrections need a reason and keep the original (audited), non-admins cannot; CSV carries scores but no feedback text or room ids', async () => {
  const t = await mkUser({ role: 'teacher' }); const admin = await mkUser({ role: 'admin' });
  const { s, iv } = await runningPair(t);
  await api('POST', `/${iv._id}/end`, { token: t.token });
  await api('POST', `/${iv._id}/evaluation/submit`, { token: t.token, body: { scores: FULL, remarks: 'PRIVATE-FEEDBACK' } });

  const list = await api('GET', `/admin/list?status=COMPLETED`, { token: admin.token });
  const row = list.body.interviews.find((x) => x._id === iv._id);
  assert.equal(row.evaluation.totalMarks, 40); assert.equal(row.evaluation.scores.communication, 8); assert.equal(row.evaluation.state, 'SUBMITTED');
  const det = await api('GET', `/admin/${iv._id}`, { token: admin.token });
  assert.equal(det.body.interview.evaluation.remarks, 'PRIVATE-FEEDBACK'); assert.equal(det.body.interview.evaluation.totalMarks, 40);

  const fix = (token, body) => api('PUT', `/admin/${iv._id}/evaluation`, { token, body });
  assert.equal((await fix(t.token, { scores: { communication: 1 }, reason: 'teacher edit' })).status, 403);
  assert.equal((await fix(s.token, { scores: { communication: 1 }, reason: 'student edit' })).status, 403);
  assert.equal((await fix(admin.token, { scores: { communication: 9 } })).body.code, 'REASON_REQUIRED');
  assert.equal((await fix(admin.token, { scores: { communication: 11 }, reason: 'typo in marks' })).status, 400);
  const ok = await fix(admin.token, { scores: { communication: 10 }, reason: 'Teacher entered wrong value' });
  assert.equal(ok.status, 200); assert.equal(ok.body.evaluation.totalMarks, 42);
  assert.equal(ok.body.evaluation.revisions.length, 1); assert.equal(ok.body.evaluation.revisions[0].previous.totalMarks, 40, 'original values are preserved');
  assert.ok(ivDoc(iv._id).audit.some((a) => a.action === 'EVALUATION_CORRECTED'));
  const stats = await api('GET', '/admin/stats', { token: admin.token });
  assert.ok(typeof stats.body.stats.evaluationPending === 'number');

  const csv = await api('GET', '/admin/export', { token: admin.token });
  assert.match(csv.text, /Communication Skills \(\/10\)/); assert.match(csv.text, /Total Marks/);
  assert.ok(csv.text.includes(',10,9,7,8,8,42,50,84'), 'scores, total, max and percentage are exported');
  assert.ok(!csv.text.includes('PRIVATE-FEEDBACK'), 'free-text feedback is not exported'); assert.ok(!/iv_[0-9a-f]{20}/.test(csv.text), 'no room ids');
});

test('teacher directory marks EVALUATION_PENDING rows and shows the marks summary (no feedback text) of finished interviews', async () => {
  const t = await mkUser({ role: 'teacher' }); const viewer = await mkUser({ role: 'teacher' });
  const { s, iv } = await runningPair(t);
  await api('POST', `/${iv._id}/end`, { token: t.token });
  let dir = await api('GET', '/teacher/directory', { token: viewer.token });
  let row = dir.body.rows.find((r) => r.student._id === String(s.user._id));
  assert.equal(row.interviewStatus, 'EVALUATION_PENDING'); assert.equal(row.assignedToMe, false);
  await api('POST', `/${iv._id}/evaluation/submit`, { token: t.token, body: { scores: FULL, remarks: 'TEXT-NOT-IN-DIRECTORY' } });
  dir = await api('GET', '/teacher/directory', { token: viewer.token });
  row = dir.body.rows.find((r) => r.student._id === String(s.user._id));
  assert.equal(row.interviewStatus, 'COMPLETED'); assert.equal(row.evaluation.totalMarks, 40);
  assert.ok(!JSON.stringify(dir.body).includes('TEXT-NOT-IN-DIRECTORY'));
});


// ═════════════════ student-initiated request lifecycle (the teacher can NEVER start an interview on her own) ═════════════════
const dirRow = async (t, st) => (await api('GET', '/teacher/directory', { token: t.token })).body.rows.find((r) => r.student._id === String(st.user._id));
const rooms = (iv) => M.TeacherInterview.docs.filter((d) => String(d._id) === String(iv)).length;

test('T1 a teacher cannot start/approve/open a room for a student who never requested', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  assert.equal((await dirRow(t, s)).interviewStatus, 'NONE', 'the table says Not requested');
  const body = { studentId: String(s.user._id), examId: String(s.exam._id) };
  const r = await api('POST', '/teacher/start', { token: t.token, body });
  assert.equal(r.status, 403); assert.equal(r.body.code, 'NO_STUDENT_REQUEST');
  assert.equal((await api('POST', '/teacher/start', { token: t.token, body: { interviewId: '64b0000000000000000000ff' } })).body.code, 'NO_STUDENT_REQUEST', 'forged id');
  assert.equal(M.TeacherInterview.docs.length, 0, 'nothing was created');
  // the student endpoint is student-only: a teacher token cannot file a request for anyone
  assert.equal((await api('POST', '/request', { token: t.token, body: { examId: String(s.exam._id) } })).status, 403);
  assert.equal(M.TeacherInterview.docs.length, 0);
  // structural guard in the service as well (not only the route)
  await assert.rejects(() => svc.requestInterview(t.user, String(s.exam._id)), (e) => e.status === 403);
  assert.equal((await dirRow(t, s)).interviewStatus, 'NONE', 'still not requested');
});

test('T2 the student clicks Start Interview: request persisted, student waits, teacher sees Waiting/Accept', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  const r = await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } });
  assert.equal(r.status, 201); assert.equal(r.body.interview.status, 'REQUESTED'); assert.equal(r.body.interview.requestedBy, 'student');
  const doc = M.TeacherInterview.docs[0];
  assert.equal(String(doc.student), String(s.user._id)); assert.ok(doc.attempt, 'tied to the submitted attempt'); assert.ok(doc.roomId); assert.equal(doc.teacher, undefined);
  const mine = (await api('GET', '/mine', { token: s.token })).body;
  assert.equal(Object.values(mine.byExam).find((x) => x.interview).interview.status, 'REQUESTED', 'student sees waiting');
  const row = await dirRow(t, s);
  assert.equal(row.interviewStatus, 'REQUESTED'); assert.equal(row.interview._id, r.body.interview._id);
  // a student cannot enter before approval, with or without a room id
  assert.equal((await api('POST', `/${r.body.interview._id}/room-access`, { token: s.token })).body.code, 'NOT_APPROVED');
  // the assigned-nobody teacher gets no room either
  assert.equal((await api('POST', `/${r.body.interview._id}/room-access`, { token: t.token })).status, 403);
});

test('T3 accepting a real request approves it and opens the private room for exactly those two people', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' }); const other = await mkUser({ role: 'teacher' }); const stranger = await submittedStudent();
  const iv = await requestFor(s);
  assert.equal((await api('POST', `/${iv._id}/accept`, { token: s.token })).status, 403, 'a student cannot accept');
  const acc = await api('POST', `/${iv._id}/accept`, { token: t.token });
  assert.equal(acc.status, 200); assert.equal(acc.body.interview.status, 'APPROVED');
  const doc = ivDoc(iv._id);
  assert.ok(doc.approvedAt && doc.assignedAt); assert.equal(String(doc.teacher), String(t.user._id));
  const sa = await api('POST', `/${iv._id}/room-access`, { token: s.token }); const ta = await api('POST', `/${iv._id}/room-access`, { token: t.token });
  assert.equal(sa.status, 200); assert.equal(ta.status, 200); assert.equal(sa.body.roomId, ta.body.roomId);
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: other.token })).status, 403);
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: stranger.token })).status, 403);
  assert.equal((await dirRow(other, s)).assignedTeacher.name, t.user.name, 'the other teacher sees who has it');
});

test('T4 opening/leaving the list before accepting changes nothing; no duplicate request; the action stays available', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  const iv = await requestFor(s);
  for (let i = 0; i < 3; i += 1) {
    await api('GET', `/${iv._id}`, { token: t.token }); await api('GET', '/teacher/directory', { token: t.token });
    await api('GET', `/teacher/student-details?studentId=${s.user._id}&examId=${s.exam._id}`, { token: t.token });
  }
  assert.equal(ivDoc(iv._id).status, 'REQUESTED'); assert.equal(M.TeacherInterview.docs.filter((d) => String(d.student) === String(s.user._id)).length, 1);
  assert.equal((await requestFor(s))._id, iv._id, 'the student re-clicking returns the same request');
  assert.equal((await dirRow(t, s)).interviewStatus, 'REQUESTED');
  assert.equal((await api('POST', `/${iv._id}/accept`, { token: t.token })).status, 200);
});

test('T5 forged / foreign / stale ids cannot make a teacher approve anything', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  assert.equal((await api('POST', '/64b0000000000000000000aa/accept', { token: t.token })).status, 404);
  assert.equal((await api('POST', '/not-an-id/accept', { token: t.token })).status, 404);
  assert.equal((await api('POST', '/64b0000000000000000000aa/approve', { token: t.token })).status, 404);
  const iv = await requestFor(s);
  assert.equal((await api('POST', `/${iv._id}/approve`, { token: t.token })).status, 403, 'approve needs an assigned teacher with a pending join');
  assert.equal(ivDoc(iv._id).status, 'REQUESTED');
  await api('POST', `/${iv._id}/cancel`, { token: s.token });
  const late = await api('POST', `/${iv._id}/accept`, { token: t.token });
  assert.equal(late.status, 409, 'a cancelled request cannot be accepted'); assert.equal(ivDoc(iv._id).status, 'CANCELLED');
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: t.token })).status, 403);
});

test('T5b a record a TEACHER created in the old flow is not a request: cannot be accepted, hidden, adopted only by the student, cleaned by the sweeper', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' }); const t2 = await mkUser({ role: 'teacher' });
  const bogus = await M.TeacherInterview.create({ student: s.user._id, exam: s.exam._id, attempt: M.OlympiadAttempt.docs[M.OlympiadAttempt.docs.length - 1]._id, roomId: 'iv_legacy', status: 'ASSIGNED', teacher: t.user._id, isOpen: true, holdsTeacherSlot: true, requestedBy: 'teacher', requestedAt: new Date() });
  assert.equal((await dirRow(t2, s)).interviewStatus, 'NONE', 'the table still says Not requested');
  assert.equal((await api('POST', `/${bogus._id}/accept`, { token: t2.token })).body.code, 'NO_STUDENT_REQUEST');
  assert.equal((await api('POST', `/${bogus._id}/approve`, { token: t.token })).status, 409);
  assert.equal((await api('POST', `/${bogus._id}/room-access`, { token: t.token })).status, 403, 'no room for the teacher who "started" it');
  // the student explicitly asks: the leftover becomes a REAL request and the old teacher claim is gone
  const re = await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } });
  assert.equal(re.body.interview.status, 'REQUESTED'); assert.equal(re.body.interview.requestedBy, 'student');
  assert.equal(ivDoc(bogus._id).teacher, undefined); assert.equal(ivDoc(bogus._id).holdsTeacherSlot, false);
  // a second leftover for another student is cancelled by the sweeper (nothing deleted, audit kept)
  const s2 = await submittedStudent();
  const b2 = await M.TeacherInterview.create({ student: s2.user._id, exam: s2.exam._id, attempt: M.OlympiadAttempt.docs[M.OlympiadAttempt.docs.length - 1]._id, roomId: 'iv_legacy2', status: 'REQUESTED', isOpen: true, requestedBy: 'teacher', requestedAt: new Date() });
  const out = await svc.cancelTeacherInitiated();
  assert.deepEqual(out.ids, [String(b2._id)]);
  assert.equal(ivDoc(b2._id).status, 'CANCELLED'); assert.ok(ivDoc(b2._id).audit.some((a) => a.action === 'CANCELLED_NO_STUDENT_REQUEST'));
  assert.equal((await svc.cancelTeacherInitiated()).cancelled, 0, 'idempotent');
});

test('T6 several teachers racing for one request: one assignment, the rest are told it is taken', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const ts = [await mkUser({ role: 'teacher' }), await mkUser({ role: 'teacher' }), await mkUser({ role: 'teacher' })];
  const iv = await requestFor(s);
  const res = await Promise.all(ts.map((t) => api('POST', `/${iv._id}/accept`, { token: t.token })));
  assert.equal(res.filter((r) => r.status === 200).length, 1); assert.equal(res.filter((r) => r.status === 409).length, 2);
  assert.ok(res.filter((r) => r.status === 409).every((r) => r.body.code === 'ALREADY_CLAIMED'));
  assert.equal(M.TeacherInterview.docs.filter((d) => String(d.student) === String(s.user._id) && d.teacher).length, 1);
});

test('T7 two students + two teachers: independent interviews; ending one leaves the other running', async () => {
  M.TeacherInterview.docs = [];
  const [s1, s2] = [await submittedStudent(), await submittedStudent()]; const [t1, t2] = [await mkUser({ role: 'teacher' }), await mkUser({ role: 'teacher' })];
  const [a, b] = [await requestFor(s1), await requestFor(s2)];
  await api('POST', `/${a._id}/accept`, { token: t1.token }); await api('POST', `/${b._id}/accept`, { token: t2.token });
  for (const [id] of [[a._id], [b._id]]) { await svc.setPresence(id, 'teacher', true); await svc.setPresence(id, 'student', true); await svc.markConnected(id); }
  assert.equal(ivDoc(a._id).status, 'IN_PROGRESS'); assert.equal(ivDoc(b._id).status, 'IN_PROGRESS');
  assert.equal((await api('POST', `/${a._id}/end`, { token: t2.token })).status, 403, 'a teacher cannot end the other interview');
  assert.equal((await api('POST', `/${a._id}/end`, { token: t1.token })).status, 200);
  assert.equal(ivDoc(a._id).status, 'EVALUATION_PENDING'); assert.equal(ivDoc(b._id).status, 'IN_PROGRESS');
  assert.equal((await api('POST', `/${b._id}/room-access`, { token: s2.token })).status, 200);
});

test('T8 completed / cancelled interviews cannot be restarted by a teacher; a retake needs a NEW student request', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  const iv = await requestFor(s); await api('POST', `/${iv._id}/cancel`, { token: s.token });
  assert.equal((await dirRow(t, s)).interviewStatus, 'CANCELLED');
  assert.equal((await api('POST', '/teacher/start', { token: t.token, body: { interviewId: iv._id } })).status, 409, 'a cancelled request cannot be (re)started');
  assert.equal((await api('POST', '/teacher/start', { token: t.token, body: { studentId: String(s.user._id), examId: String(s.exam._id) } })).body.code, 'NO_STUDENT_REQUEST');
  assert.equal(ivDoc(iv._id).status, 'CANCELLED');
  const again = await requestFor(s); assert.equal(again.status, 'REQUESTED'); assert.notEqual(again._id, iv._id);
});

// ═════════════════ closing a waiting session (the interview never ran) vs ending a running one ═════════════════
const approvedFor = async (t, st) => { const iv = await requestFor(st); await api('POST', `/${iv._id}/accept`, { token: t.token }); return iv; };
const close = (t, id) => api('POST', `/${id}/close-waiting`, { token: t.token });

test('C1 the teacher closes an approved session before the student joined: CANCELLED, no evaluation, slot freed, student told, not completed', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  const iv = await approvedFor(t, s);
  assert.equal((await api('POST', `/${iv._id}/end`, { token: t.token })).status, 409, 'End & Evaluate is (still) only for a running interview');
  const seen = []; const onChanged = ({ interview }) => seen.push(interview.status); svc.events.on('changed', onChanged);
  const r = await close(t, iv._id);
  svc.events.off('changed', onChanged);
  assert.equal(r.status, 200); assert.equal(r.body.interview.status, 'CANCELLED');
  const d = ivDoc(iv._id);
  assert.equal(d.status, 'CANCELLED'); assert.equal(d.endReason, svc.CLOSED_BEFORE_START); assert.equal(d.endedBy, 'teacher');
  assert.equal(d.startedAt, undefined, 'it never started'); assert.ok(d.endedAt);
  assert.equal(d.holdsTeacherSlot, false); assert.equal(d.isOpen, false); assert.equal(d.teacherPresent, false);
  assert.ok(d.audit.some((a) => a.action === 'CLOSED_BEFORE_START' && a.role === 'teacher' && String(a.by) === String(t.user._id) && a.at));
  assert.deepEqual(seen, ['CANCELLED'], 'a change event reaches the student / dashboard');
  assert.equal(M.InterviewEvaluation.docs.filter((e) => String(e.interview) === String(iv._id)).length, 0, 'no fake evaluation');
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: s.token })).status, 409, 'the student cannot enter a closed session');
  assert.equal((await api('POST', `/${iv._id}/room-access`, { token: t.token })).status, 409);
  assert.equal((await api('POST', `/${iv._id}/evaluation/submit`, { token: t.token, body: { scores: FULL } })).status === 200, false, 'a never-run interview can not be evaluated into completion');
  assert.notEqual(ivDoc(iv._id).status, 'COMPLETED');
  // the teacher is free: she can accept another student straight away
  const s2 = await submittedStudent();
  assert.equal((await acceptFor(t, s2)).status, 200);
  // the student sees the cancellation (reason included) and may make a NEW request; nothing was auto-created
  assert.equal(M.TeacherInterview.docs.filter((x) => String(x.student) === String(s.user._id) && x.isOpen).length, 0);
  const view = (await api('GET', `/${iv._id}`, { token: s.token })).body; assert.equal(view.interview.status, 'CANCELLED'); assert.equal(view.interview.endReason, svc.CLOSED_BEFORE_START);
  const again = await api('POST', '/request', { token: s.token, body: { examId: String(s.exam._id) } });
  assert.equal(again.status, 201); assert.equal(again.body.interview.status, 'REQUESTED'); assert.notEqual(again.body.interview._id, iv._id);
});

test('C1b the teacher can also close a session that is still waiting for the join approval or for the student to connect', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' }); const s2 = await submittedStudent(); const t2 = await mkUser({ role: 'teacher' });
  const a = (await assignFor(t, s)).body.interview; await api('POST', `/${a._id}/join-request`, { token: s.token });
  assert.equal(ivDoc(a._id).status, 'WAITING_FOR_APPROVAL'); assert.equal((await close(t, a._id)).status, 200);
  const b = await approvedFor(t2, s2); await svc.setPresence(b._id, 'student', true);
  assert.equal(ivDoc(b._id).status, 'CONNECTING'); assert.equal((await close(t2, b._id)).status, 200, 'media never connected: nothing ran');
  assert.equal(ivDoc(b._id).studentPresent, false);
});

test('C2 a running interview is NOT closable as a waiting session; End & Evaluate keeps working and completion still needs the evaluation', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  const iv = await approvedFor(t, s);
  await svc.setPresence(iv._id, 'teacher', true); await svc.setPresence(iv._id, 'student', true); await svc.markConnected(iv._id);
  assert.equal(ivDoc(iv._id).status, 'IN_PROGRESS');
  const r = await close(t, iv._id); assert.equal(r.status, 409); assert.equal(r.body.code, 'RUNNING');
  assert.equal(ivDoc(iv._id).status, 'IN_PROGRESS', 'untouched');
  const end = await api('POST', `/${iv._id}/end`, { token: t.token }); assert.equal(end.status, 200); assert.equal(end.body.interview.status, 'EVALUATION_PENDING');
  assert.equal((await close(t, iv._id)).status, 409, 'an interview waiting for its evaluation cannot be closed away');
  assert.equal(ivDoc(iv._id).status, 'EVALUATION_PENDING');
  const sub = await api('POST', `/${iv._id}/evaluation/submit`, { token: t.token, body: { scores: FULL } });
  assert.equal(sub.status, 200); assert.equal(sub.body.interview.status, 'COMPLETED');
});

test('C3 a completed interview cannot be closed, cancelled or reopened through the waiting-session action', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  const iv = await approvedFor(t, s);
  await svc.setPresence(iv._id, 'teacher', true); await svc.setPresence(iv._id, 'student', true); await svc.markConnected(iv._id);
  await api('POST', `/${iv._id}/end`, { token: t.token }); await api('POST', `/${iv._id}/evaluation/submit`, { token: t.token, body: { scores: FULL } });
  const before = JSON.stringify(ivDoc(iv._id));
  const r = await close(t, iv._id); assert.equal(r.status, 409);
  assert.equal(ivDoc(iv._id).status, 'COMPLETED'); assert.equal(JSON.stringify(ivDoc(iv._id)), before, 'nothing changed');
  assert.equal(M.InterviewEvaluation.docs.filter((e) => String(e.interview) === String(iv._id) && e.state === 'SUBMITTED').length, 1, 'the submitted evaluation is intact');
  assert.equal((await api('POST', `/${iv._id}/accept`, { token: t.token })).status === 200, false, 'and it cannot be reopened');
});

test('C4 authorisation: only the assigned teacher; students, other teachers, admins-by-this-route, anonymous and unknown ids are refused', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' }); const other = await mkUser({ role: 'teacher' }); const stranger = await submittedStudent(); const admin = await mkUser({ role: 'admin' });
  const unapproved = await mkUser({ role: 'teacher', approved: false });
  const iv = await approvedFor(t, s);
  assert.equal((await api('POST', `/${iv._id}/close-waiting`, { token: s.token })).status, 403, 'the student cannot close the teacher session');
  assert.equal((await api('POST', `/${iv._id}/close-waiting`, { token: stranger.token })).status, 403);
  assert.equal((await close(other, iv._id)).status, 403, "another teacher cannot close this teacher's session");
  assert.equal((await close(unapproved, iv._id)).status === 200, false);
  assert.equal((await api('POST', `/${iv._id}/close-waiting`, { token: admin.token })).status, 403);
  assert.equal((await api('POST', `/${iv._id}/close-waiting`)).status, 401);
  assert.equal((await close(t, '64b0000000000000000000ee')).status, 404); assert.equal((await close(t, 'nope')).status, 404);
  assert.equal(ivDoc(iv._id).status, 'APPROVED', 'untouched by every refused attempt');
  // a REQUESTED (not yet accepted) interview has no teacher, so nobody can "close" it as a waiting session
  const s3 = await submittedStudent(); const pending = await requestFor(s3);
  assert.equal((await close(t, pending._id)).status, 403); assert.equal(ivDoc(pending._id).status, 'REQUESTED');
});

test('C5 double / stale / simultaneous actions leave exactly one consistent record', async () => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  const iv = await approvedFor(t, s);
  const res = await Promise.all([close(t, iv._id), close(t, iv._id), close(t, iv._id)]);
  assert.ok(res.every((r) => r.status === 200 && r.body.interview.status === 'CANCELLED'));
  assert.equal(ivDoc(iv._id).audit.filter((a) => a.action === 'CLOSED_BEFORE_START').length, 1, 'one closure in the audit trail');
  assert.equal((await api('POST', `/${iv._id}/end`, { token: t.token })).status, 409, 'a stale End click cannot revive it');
  assert.equal((await api('POST', `/${iv._id}/approve`, { token: t.token })).status, 409);
  assert.equal((await api('POST', `/${iv._id}/accept`, { token: t.token })).status === 200, false, 'a stale accept cannot reopen the cancelled interview');
  assert.equal(ivDoc(iv._id).status, 'CANCELLED');
  // the student joining at the very same moment: exactly one outcome
  const s2 = await submittedStudent(); const t2 = await mkUser({ role: 'teacher' }); const iv2 = await approvedFor(t2, s2);
  await Promise.all([close(t2, iv2._id), svc.setPresence(iv2._id, 'student', true)]);
  const st = ivDoc(iv2._id).status; assert.ok(['CANCELLED', 'CONNECTING'].includes(st));
  if (st === 'CANCELLED') assert.equal(ivDoc(iv2._id).holdsTeacherSlot, false);
});

test('C6 closing one waiting session leaves another teacher\'s running interview untouched', async () => {
  M.TeacherInterview.docs = [];
  const [s1, s2] = [await submittedStudent(), await submittedStudent()]; const [t1, t2] = [await mkUser({ role: 'teacher' }), await mkUser({ role: 'teacher' })];
  const a = await approvedFor(t1, s1); const b = await approvedFor(t2, s2);
  await svc.setPresence(b._id, 'teacher', true); await svc.setPresence(b._id, 'student', true); await svc.markConnected(b._id);
  assert.equal((await close(t1, a._id)).status, 200);
  assert.equal(ivDoc(b._id).status, 'IN_PROGRESS'); assert.equal(ivDoc(b._id).teacherPresent, true); assert.equal(ivDoc(b._id).studentPresent, true);
  assert.equal((await api('POST', `/${b._id}/room-access`, { token: s2.token })).status, 200);
  assert.equal((await close(t1, b._id)).status, 403, 'and t1 cannot touch it');
});

test('C7 admin can tell a closed-before-start interview from a conducted one', async () => {
  M.TeacherInterview.docs = [];
  const admin = await mkUser({ role: 'admin' }); const s = await submittedStudent(); const t = await mkUser({ role: 'teacher' });
  const iv = await approvedFor(t, s); await close(t, iv._id);
  const row = (await api('GET', '/admin/list', { token: admin.token })).body.interviews.find((r) => r._id === String(iv._id));
  assert.equal(row.status, 'CANCELLED'); assert.equal(row.endReason, svc.CLOSED_BEFORE_START); assert.equal(row.startedAt, null); assert.equal(row.evaluation, null);
});

// ═════════════════ the interview day: 18 Oct 2026, 00:00 IST (server clock, controllable here) ═════════════════
const fresh = (u) => { const A = fake.sessionStore.AuthSession; A.docs = A.docs.filter((d) => String(d.user) !== String(u.user._id)); return { ...u, token: fake.sessionToken(u.user) }; }; // sessions idle out when the mocked clock jumps: sign in again
const withInterviewClock = async (t, nowIso, fn) => {
  const real = [svc.INTERVIEW_OPENS_AT.getTime(), svc.INTERVIEW_CLOSES_AT.getTime()];
  svc.INTERVIEW_OPENS_AT.setTime(Date.parse('2026-10-18T09:00:00.000+05:30')); svc.INTERVIEW_CLOSES_AT.setTime(Date.parse('2026-10-18T19:00:00.000+05:30')); // the real configured opening (the file-level override opens it for the other tests)
  t.mock.timers.enable({ apis: ['Date'], now: new Date(nowIso) });
  try { return await fn(); } finally { t.mock.timers.reset(); svc.INTERVIEW_OPENS_AT.setTime(real[0]); svc.INTERVIEW_CLOSES_AT.setTime(real[1]); }
};

test('INTERVIEW DAY: no request, accept or room access before 09:00 IST on 18 Oct; a submitted student can request from 09:00:00.000 until 18:59:59.999, never at/after 19:00; the teacher must approve the real request', async (t) => {
  M.TeacherInterview.docs = [];
  const s = await submittedStudent(); const ns = await mkUser(); const teacher = await mkUser({ role: 'teacher' });
  const mine = () => M.OlympiadPayment.docs.filter((p) => String(p.student) === String(s.user._id)).map((p) => [String(p._id), p.amount]);
  const payments = JSON.stringify(mine());
  await withInterviewClock(t, '2026-10-18T08:59:59.999+05:30', async () => {
    const S1 = fresh(s), NS = fresh(ns);
    const early = await api('POST', '/request', { token: S1.token, body: { examId: String(s.exam._id) } });
    assert.equal(early.status, 403); assert.equal(early.body.code, 'INTERVIEW_NOT_OPEN'); assert.match(early.body.message, /18 October 2026 at 9:00 AM IST/);
    assert.equal(M.TeacherInterview.docs.length, 0, 'nothing was created');
    const row = (await api('GET', '/mine', { token: S1.token })).body.byExam[String(s.exam._id)];
    assert.equal(row.interviewOpen, false); assert.equal(row.interviewWindow, 'upcoming'); assert.equal(row.interviewOpensOn, '18 October 2026');
    // a student who has NOT submitted is refused for the exam reason on both sides of the date
    const exam2 = await mkExam(10); await pay(ns.user, exam2);
    const r0 = await api('POST', '/request', { token: NS.token, body: { examId: String(exam2._id) } });
    assert.equal(r0.status, 403); assert.equal(r0.body.code, 'NOT_SUBMITTED');
  });
  // an old request created while the gate was open cannot be accepted or entered early either
  let leftover;
  await withInterviewClock(t, '2026-10-18T09:00:00.000+05:30', async () => { leftover = await requestFor(fresh(s)); });
  await withInterviewClock(t, '2026-10-18T08:00:00+05:30', async () => {
    const T1 = fresh(teacher), S2 = fresh(s);
    const acc = await api('POST', `/${leftover._id}/accept`, { token: T1.token });
    assert.equal(acc.status, 409); assert.equal(acc.body.code, 'INTERVIEW_NOT_OPEN');
    const room = await api('POST', `/${leftover._id}/room-access`, { token: S2.token });
    assert.equal(room.status === 200, false);
  });
  // 18 Oct: open
  await withInterviewClock(t, '2026-10-18T09:00:00.000+05:30', async () => {
    const T2 = fresh(teacher), S3 = fresh(s);
    const row = (await api('GET', '/mine', { token: S3.token })).body.byExam[String(s.exam._id)]; assert.equal(row.interviewOpen, true);
    assert.equal(ivDoc(leftover._id).status, 'REQUESTED', 'waiting for a teacher: nobody started it for the student');
    const acc = await api('POST', `/${leftover._id}/accept`, { token: T2.token }); assert.equal(acc.status, 200, acc.text);
    assert.equal(ivDoc(leftover._id).status, 'APPROVED');
    assert.equal((await api('POST', `/${leftover._id}/room-access`, { token: S3.token })).status, 200);
  });
  assert.equal(JSON.stringify(mine()), payments, 'the ₹20 payment covered both: no new payment record, no re-charge');
});

test('INTERVIEW WINDOW CLOSE: 18:59:59.999 IST still accepts requests; from 19:00:00.000 new requests, accepts, joins and approvals are rejected; an interview already approved may finish', async (t) => {
  M.TeacherInterview.docs = [];
  const [a, b, c] = [await submittedStudent(), await submittedStudent(), await submittedStudent()];
  const [t1, t2] = [await mkUser({ role: 'teacher' }), await mkUser({ role: 'teacher' })];
  const approved = await approvedFor(t1, a); // approved inside the window (real clock), it will still be running after the close
  await svc.setPresence(approved._id, 'teacher', true); await svc.setPresence(approved._id, 'student', true); await svc.markConnected(approved._id);
  let pendingReq;
  await withInterviewClock(t, '2026-10-18T18:59:59.999+05:30', async () => {
    const r = await api('POST', '/request', { token: fresh(b).token, body: { examId: String(b.exam._id) } });
    assert.ok([200, 201].includes(r.status), r.text); pendingReq = r.body.interview;
  });
  await withInterviewClock(t, '2026-10-18T19:00:00.000+05:30', async () => {
    const r = await api('POST', '/request', { token: fresh(c).token, body: { examId: String(c.exam._id) } });
    assert.equal(r.status, 403); assert.equal(r.body.code, 'INTERVIEW_CLOSED'); assert.match(r.body.message, /closed/);
    assert.equal(M.TeacherInterview.docs.filter((d) => String(d.student) === String(c.user._id)).length, 0, 'no record created');
    const acc = await api('POST', `/${pendingReq._id}/accept`, { token: fresh(t2).token });
    assert.equal(acc.status, 409); assert.equal(acc.body.code, 'INTERVIEW_CLOSED');
    assert.equal(ivDoc(pendingReq._id).status, 'REQUESTED');
    // the approved, running interview still works and can be ended + evaluated after 7 PM
    assert.equal((await api('POST', `/${approved._id}/room-access`, { token: fresh(a).token })).status, 200);
    assert.equal((await api('POST', `/${approved._id}/end`, { token: fresh(t1).token })).status, 200);
    const sub = await api('POST', `/${approved._id}/evaluation/submit`, { token: fresh(t1).token, body: { scores: FULL } });
    assert.equal(sub.status, 200, sub.text); assert.equal(ivDoc(approved._id).status, 'COMPLETED');
  });
});

test('INTERVIEW RESULTS: finished = completion screen only; marks/feedback/selection appear only when released (18:00 IST, or an admin publishes; an admin can hold them); pending evaluations get an honest message', async (t) => {
  M.TeacherInterview.docs = []; M.InterviewEvaluation.docs = [];
  await svc.setResultsMode({ _id: ADMIN_ID }, 'schedule');
  const teacher = await mkUser({ role: 'teacher' }); const teacher2 = await mkUser({ role: 'teacher' });
  const { s, iv } = await runningPair(teacher, { score: 12 });
  await api('POST', `/${iv._id}/end`, { token: teacher.token });
  const pend = await runningPair(teacher2, {}); await api('POST', `/${pend.iv._id}/end`, { token: teacher2.token }); // call ended, evaluation NOT submitted
  await api('POST', `/${iv._id}/evaluation/submit`, { token: teacher.token, body: { scores: FULL, remarks: 'PRIVATE-REMARK', strengths: 'S', improvements: 'I' } });
  const exId = String(s.exam._id);
  const LEAK = /PRIVATE-REMARK|"totalMarks"|"percentage"|"scores"|"strengths"|"improvements"/;
  // before 18:00 IST: completed, but nothing about the outcome
  await withInterviewClock(t, '2026-10-18T17:59:59.999+05:30', async () => {
    const S1 = fresh(s);
    const ov = await api('GET', '/mine', { token: S1.token }); const row = ov.body.byExam[exId];
    assert.equal(row.stage, 'COMPLETED'); assert.equal(row.workflowComplete, true); assert.equal(row.resultsReleased, false); assert.equal(row.evaluation, null);
    assert.match(row.resultsAnnounceText, /18 October 2026, 6:00 PM IST/); assert.equal(LEAK.test(JSON.stringify(row)), false, JSON.stringify(row));
    const res = await api('GET', '/results', { token: S1.token });
    assert.equal(res.body.released, false); assert.equal(res.body.results.length, 0); assert.equal(res.body.awaiting.length, 1); assert.equal(LEAK.test(res.text), false, res.text);
    const p = fresh(pend.s); const pr = await api('GET', '/results', { token: p.token });
    assert.equal(pr.body.results.length, 0); assert.equal(pr.body.pending.length, 1); assert.match(pr.body.pending[0].message, /not been submitted/);
  });
  // from 18:00:00.000: the finalised result is shown, the unfinished one is not fabricated
  await withInterviewClock(t, '2026-10-18T18:00:00.000+05:30', async () => {
    const res = await api('GET', '/results', { token: fresh(s).token });
    assert.equal(res.body.released, true); assert.equal(res.body.results.length, 1); assert.equal(res.body.results[0].totalMarks, 40); assert.equal(res.body.results[0].remarks, 'PRIVATE-REMARK');
    assert.equal((await api('GET', '/mine', { token: fresh(s).token })).body.byExam[exId].evaluation.totalMarks, 40);
    const pr = await api('GET', '/results', { token: fresh(pend.s).token });
    assert.equal(pr.body.results.length, 0); assert.equal(pr.body.pending.length, 1);
    assert.equal((await api('GET', '/results', { token: fresh(await submittedStudent()).token })).body.results.length, 0, 'never another student\'s result');
  });
  // an administrator can hold the results past the schedule ...
  await svc.setResultsMode({ _id: ADMIN_ID }, 'held');
  await withInterviewClock(t, '2026-10-18T20:00:00.000+05:30', async () => {
    const res = await api('GET', '/results', { token: fresh(s).token }); assert.equal(res.body.released, false); assert.equal(res.body.results.length, 0); assert.equal(LEAK.test(res.text), false);
  });
  // ... or publish before it
  await svc.setResultsMode({ _id: ADMIN_ID }, 'published');
  await withInterviewClock(t, '2026-10-18T10:00:00.000+05:30', async () => {
    assert.equal((await api('GET', '/results', { token: fresh(s).token })).body.results.length, 1);
  });
  // only an admin can change the mode
  assert.equal((await api('PUT', '/admin/settings', { token: fresh(s).token, body: { resultsMode: 'published' } })).status, 403);
  assert.equal((await api('PUT', '/admin/settings', { token: fresh(teacher).token, body: { resultsMode: 'published' } })).status, 403);
  const admin = await mkUser({ role: 'admin' });
  assert.equal((await api('PUT', '/admin/settings', { token: admin.token, body: { resultsMode: 'bogus' } })).status, 400);
  assert.equal((await api('PUT', '/admin/settings', { token: admin.token, body: { resultsMode: 'schedule' } })).body.settings.resultsMode, 'schedule');
});
