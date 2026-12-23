import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CalendarDays, Loader2, Receipt, Users } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import { MandatoryNotice, MeetInfo, Timetable, WhatsAppActions } from '../../components/specialCourses/SpecialCourseParts';
import { specialCoursesApi, formatInr, type EnrollmentView } from '../../services/specialCourses';

const PHASE: Record<string, [string, string]> = { upcoming: ['Starts soon', 'badge-primary'], ongoing: ['In progress', 'badge-success'], completed: ['Completed', 'badge-neutral'] };

/** Student Dashboard → 2-Week Courses → My Courses → Course Details. Everything comes from the server (it survives logout / login). */
const SpecialCourseEnrollmentPage: React.FC = () => {
  const { id = '' } = useParams();
  const [e, setE] = useState<EnrollmentView | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setE((await specialCoursesApi.enrollment(id)).enrollment); } catch (err: any) { setError(err?.message || 'Could not load this course.'); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (e) document.title = `${e.course.shortTitle} · LearnIQ`; }, [e]);

  const phase = e ? PHASE[e.phase] : null;
  return (
    <div className="flex min-h-screen bg-page transition-colors">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto space-y-4" data-testid="special-enrollment-page">
          <Link to="/student/special-courses" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-primary min-h-[44px]"><ArrowLeft className="w-4 h-4" aria-hidden /> My Courses</Link>
          {!e && !error && <div className="flex justify-center py-16" role="status" aria-label="Loading"><Loader2 className="w-6 h-6 animate-spin text-brand-primary" /></div>}
          {error && (
            <div className="rounded-2xl border border-danger/40 bg-danger-soft p-4 text-sm flex items-start gap-2" role="alert">
              <AlertCircle className="w-4 h-4 mt-0.5 text-danger" aria-hidden /><div><p className="text-text-primary">{error}</p><button type="button" onClick={() => void load()} className="mt-1 font-semibold text-brand-primary hover:underline">Try again</button></div>
            </div>
          )}
          {e && (
            <>
              <header className="rounded-2xl border border-border-subtle bg-surface p-5">
                <div className="flex flex-wrap items-center gap-2">
                  {e.status === 'active' ? <span className="badge-success">Enrolled</span> : <span className="badge-danger">Cancelled</span>}
                  {phase && <span className={phase[1]}>{phase[0]}</span>}
                </div>
                <h1 className="page-title mt-2 break-words">{e.course.title}</h1>
                <div className="mt-2 grid gap-1.5 text-sm text-text-secondary sm:grid-cols-2">
                  <p className="flex items-start gap-1.5"><CalendarDays className="w-4 h-4 mt-0.5 shrink-0 text-brand-primary" aria-hidden /><span><b className="font-semibold text-text-primary">{e.course.datesText}</b></span></p>
                  <p className="flex items-start gap-1.5"><Users className="w-4 h-4 mt-0.5 shrink-0 text-brand-primary" aria-hidden /><span><b className="font-semibold text-text-primary">{e.group.label}</b> · {e.group.days} · 7:30 PM IST</span></p>
                </div>
                {e.schedule.nextLecture && e.phase !== 'completed' && (
                  <p className="mt-3 rounded-xl bg-brand-soft px-3 py-2 text-sm text-text-primary" data-testid="next-class">Next live class: <b className="font-semibold">Lecture {e.schedule.nextLecture.number} · {e.schedule.nextLecture.dateText}, 7:30 PM IST</b></p>
                )}
              </header>

              {e.status === 'active' && e.phase !== 'completed' && <MandatoryNotice title={e.mandatoryNotice.title} text={e.mandatoryNotice.text} />}
              {e.status === 'active' && (
                <section aria-label="WhatsApp group" className="rounded-2xl border border-border-subtle bg-surface p-4 space-y-3">
                  <div>
                    <h2 className="font-heading font-semibold text-text-primary">Your WhatsApp group</h2>
                    <p className="text-sm text-text-secondary break-words">{e.group.name}</p>
                  </div>
                  <WhatsAppActions enrollmentId={e.id} groupName={e.group.name} available={e.whatsapp.available} compact />
                </section>
              )}
              <MeetInfo classTime={e.meet.classTime} expectedAt={e.meet.expectedAt} />

              <section aria-label="Timetable" className="space-y-2">
                <h2 className="font-heading text-[1.0625rem] font-semibold text-text-primary">Your timetable</h2>
                <Timetable schedule={e.schedule} myGroup={e.group.key} onlyMine />
              </section>

              {e.payment && (
                <section aria-label="Payment" className="rounded-2xl border border-border-subtle bg-surface p-4 text-sm">
                  <h2 className="font-heading font-semibold text-text-primary flex items-center gap-2"><Receipt className="w-4 h-4 text-brand-primary" aria-hidden /> Payment</h2>
                  <div className="mt-2 grid gap-1.5 sm:grid-cols-2 text-text-secondary">
                    <p>Amount paid: <b className="font-semibold text-text-primary">{formatInr(e.payment.amount)}</b> (one-time)</p>
                    {e.payment.receiptNumber && <p>Receipt: <b className="font-semibold text-text-primary">{e.payment.receiptNumber}</b></p>}
                    {e.payment.razorpayPaymentId && <p className="break-all">Razorpay payment ID: <span className="text-text-primary">{e.payment.razorpayPaymentId}</span></p>}
                    <p>Standard on enrolment: <b className="font-semibold text-text-primary">Std {e.standard}</b></p>
                  </div>
                  <Link to="/student/payments" className="mt-2 inline-flex min-h-[44px] items-center font-semibold text-brand-primary hover:underline">Download receipt in Payments & Transactions</Link>
                </section>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};

export default SpecialCourseEnrollmentPage;
