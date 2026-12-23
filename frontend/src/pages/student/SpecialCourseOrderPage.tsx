import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Loader2, XCircle, Info } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import { MandatoryNotice, MeetInfo, WhatsAppActions } from '../../components/specialCourses/SpecialCourseParts';
import { specialCoursesApi, SpecialCourseApiError, type EnrollmentView } from '../../services/specialCourses';

interface NavState { verify?: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }; failed?: string; courseId?: string }
type View =
  | { kind: 'checking' } | { kind: 'pending'; slow: boolean }
  | { kind: 'enrolled'; enrollment: EnrollmentView; note?: string }
  | { kind: 'failed'; reason: string; courseId?: string }
  | { kind: 'refund'; message: string; enrollment?: EnrollmentView | null };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PIECES = Array.from({ length: 28 }, (_, i) => i);
const Confetti: React.FC = () => (
  <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 h-64 overflow-hidden motion-reduce:hidden">
    <style>{'@keyframes spc-fall{0%{transform:translateY(-20px) rotate(0);opacity:1}100%{transform:translateY(260px) rotate(540deg);opacity:0}}'}</style>
    {PIECES.map((i) => <span key={i} style={{ left: `${(i * 37) % 100}%`, animation: `spc-fall ${1.6 + (i % 5) * 0.3}s ease-in ${(i % 7) * 0.12}s both`, background: ['#2E3A8C', '#1FA97D', '#E7A93B', '#FF6B4A', '#8C98DE'][i % 5] }} className="absolute top-0 w-2 h-3 rounded-sm" />)}
  </div>
);

export const EnrolledSuccess: React.FC<{ e: EnrollmentView; note?: string }> = ({ e, note }) => (
  <div className="space-y-4" data-testid="special-success">
    <Confetti />
    <div className="text-center pt-4">
      <h1 className="page-title">🎉 Congratulations! You're Successfully Enrolled!</h1>
      <p className="mt-1 text-base font-semibold text-text-primary">{e.course.title}</p>
      {note && <p className="mt-1 text-sm text-text-secondary">{note}</p>}
    </div>
    <div className="rounded-2xl border border-border-subtle bg-surface p-4 text-sm space-y-2">
      <div className="flex justify-between gap-3"><span className="text-text-secondary">Course dates</span><span className="font-semibold text-text-primary text-right">{e.course.datesText}</span></div>
      <div className="flex justify-between gap-3"><span className="text-text-secondary">Your group</span><span className="font-semibold text-text-primary text-right">{e.group.label}</span></div>
      <div className="flex justify-between gap-3"><span className="text-text-secondary">Live classes</span><span className="font-semibold text-text-primary text-right">{e.group.days} · 7:30 PM IST</span></div>
      <div className="flex justify-between gap-3"><span className="text-text-secondary">WhatsApp group</span><span className="font-semibold text-text-primary text-right break-words">{e.group.name}</span></div>
      {e.schedule.nextLecture && <div className="flex justify-between gap-3"><span className="text-text-secondary">First class</span><span className="font-semibold text-text-primary text-right">{e.schedule.nextLecture.dateText}, 7:30 PM IST</span></div>}
      {e.payment && <div className="flex justify-between gap-3"><span className="text-text-secondary">Amount paid</span><span className="font-semibold text-text-primary">₹{e.payment.amount}</span></div>}
    </div>
    <MandatoryNotice title={e.mandatoryNotice.title} text={e.mandatoryNotice.text} />
    <WhatsAppActions enrollmentId={e.id} groupName={e.group.name} available={e.whatsapp.available} />
    <MeetInfo classTime={e.meet.classTime} expectedAt={e.meet.expectedAt} />
    <p className="text-xs text-text-muted text-center">The class link is shared by your teacher in the WhatsApp group; LearnIQ does not send it to you automatically.</p>
    <div className="grid gap-2 sm:grid-cols-2">
      <Link to={`/student/special-courses/enrollments/${e.id}`} className="btn-primary py-3 rounded-xl text-sm font-semibold inline-flex justify-center">View course details</Link>
      <Link to="/student/special-courses" className="py-3 rounded-xl text-sm font-semibold border border-border-subtle text-text-primary hover:bg-surface-alt inline-flex justify-center">My Courses</Link>
    </div>
  </div>
);

/**
 * /student/special-courses/order/:orderId  - shown after Razorpay Checkout.
 * Success is shown ONLY after the backend confirms the enrolment (verify; if that cannot answer, the order status is polled and the
 * server reconciles with Razorpay). Reloading this page is safe: it just asks the server again.
 */
const SpecialCourseOrderPage: React.FC = () => {
  const { orderId = '' } = useParams();
  const st = (useLocation().state || {}) as NavState;
  const navigate = useNavigate();
  const [view, setView] = useState<View>(st.failed ? { kind: 'failed', reason: st.failed, courseId: st.courseId } : { kind: 'checking' });
  const ran = useRef(false);
  const mounted = useRef(true);

  useEffect(() => { document.title = 'Enrolment · LearnIQ'; }, []);
  // StrictMode-safe: the check below runs once; `mounted` tells it whether the page is still shown
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (ran.current) return; ran.current = true;
    const isAlive = () => mounted.current;
    const settle = (r: { outcome: string; enrollment?: EnrollmentView | null; message?: string | null; course?: { id: string } }) => {
      if (!isAlive()) return true;
      if (r.outcome === 'enrolled' && r.enrollment) { setView({ kind: 'enrolled', enrollment: r.enrollment }); return true; }
      if (r.outcome === 'already_enrolled' || r.outcome === 'refund_due') { setView({ kind: 'refund', message: r.message || 'This payment will be refunded.', enrollment: r.enrollment }); return true; }
      if (r.outcome === 'failed') { setView({ kind: 'failed', reason: 'Payment unsuccessful.', courseId: r.course?.id }); return true; }
      return false;
    };
    (async () => {
      if (st.failed) { // Checkout reported a failure: still ask the server (a retry inside Checkout may have succeeded)
        try { const s = await specialCoursesApi.orderStatus(orderId); if (s.outcome === 'enrolled') settle(s); } catch { /* keep the failure screen */ }
        return;
      }
      if (st.verify) {
        for (let i = 0; i < 3; i++) {
          try { if (settle(await specialCoursesApi.verify(st.verify))) return; break; } catch (e) {
            if (e instanceof SpecialCourseApiError && e.status > 0 && e.status < 500 && e.code !== 'RATE_LIMITED') {
              if (isAlive()) setView({ kind: 'failed', reason: e.message || 'Payment unsuccessful.', courseId: st.courseId }); return;
            }
            await sleep(1500 * (i + 1));
          }
        }
      }
      const startedAt = Date.now();
      while (isAlive()) {
        try { if (settle(await specialCoursesApi.orderStatus(orderId))) return; } catch (e) {
          if (e instanceof SpecialCourseApiError && (e.status === 404 || e.status === 400)) { if (isAlive()) navigate('/student/special-courses', { replace: true }); return; }
        }
        if (isAlive()) setView({ kind: 'pending', slow: Date.now() - startedAt > 60e3 });
        await sleep(Date.now() - startedAt > 60e3 ? 10e3 : 3e3);
        if (Date.now() - startedAt > 10 * 60e3) return;
      }
    })();
  }, [orderId, st.failed, st.verify, st.courseId, navigate]);

  return (
    <div className="flex min-h-screen bg-page transition-colors">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 sm:p-6 lg:p-8 max-w-xl mx-auto">
          {(view.kind === 'checking' || view.kind === 'pending') && (
            <div className="text-center py-12" role="status" data-testid="special-pending">
              <Loader2 className="w-10 h-10 animate-spin text-brand-primary mx-auto" aria-hidden />
              <h1 className="page-title mt-4">{view.kind === 'checking' ? 'Confirming your payment…' : 'Payment is being confirmed'}</h1>
              <p className="mt-2 text-sm text-text-secondary">Please keep this page open. Your enrolment and WhatsApp group appear here as soon as Razorpay confirms the payment.</p>
              {view.kind === 'pending' && view.slow && <p className="mt-3 text-sm text-text-secondary rounded-xl bg-surface-alt border border-border-subtle p-3">This is taking longer than usual. If money was deducted, your enrolment is confirmed automatically — you will find it under 2-Week Courses → My Courses, and a notification will be sent.</p>}
            </div>
          )}
          {view.kind === 'enrolled' && <EnrolledSuccess e={view.enrollment} note={view.note} />}
          {view.kind === 'failed' && (
            <div className="text-center py-8" data-testid="special-failed">
              <XCircle className="w-16 h-16 text-danger mx-auto" aria-hidden />
              <h1 className="page-title mt-3">Payment unsuccessful.</h1>
              {view.reason && view.reason !== 'Payment unsuccessful.' && <p className="mt-1 text-sm text-text-secondary" data-testid="failed-reason">{view.reason}</p>}
              <p className="mt-3 text-xs text-text-secondary rounded-xl bg-surface-alt border border-border-subtle p-3">You have not been enrolled. If any amount was deducted, it will be refunded automatically in 5–7 working days.</p>
              <div className="grid gap-2 mt-5">
                <button type="button" onClick={() => navigate('/student/special-courses', { state: { retry: view.courseId } })} className="btn-primary py-3 rounded-xl text-sm font-semibold" data-testid="special-retry">Retry Payment</button>
                <Link to="/student/special-courses" className="py-2 text-sm text-text-secondary hover:text-text-primary">Back to 2-Week Courses</Link>
              </div>
            </div>
          )}
          {view.kind === 'refund' && (
            <div className="text-center py-8" data-testid="special-refund">
              <Info className="w-14 h-14 text-warning mx-auto" aria-hidden />
              <h1 className="page-title mt-3">No new enrolment was created</h1>
              <p className="mt-2 text-sm text-text-secondary">{view.message}</p>
              <div className="grid gap-2 mt-5">
                {view.enrollment && <Link to={`/student/special-courses/enrollments/${view.enrollment.id}`} className="btn-primary py-3 rounded-xl text-sm font-semibold">Open my course</Link>}
                <Link to="/student/payments" className="py-3 rounded-xl text-sm font-semibold border border-border-subtle text-text-primary hover:bg-surface-alt">Payments & Transactions</Link>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default SpecialCourseOrderPage;
