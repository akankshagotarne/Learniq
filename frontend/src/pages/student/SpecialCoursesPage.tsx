import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertCircle, CalendarDays, ChevronDown, Clock, GraduationCap, Loader2, Rocket, ShieldCheck, Sparkles } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import Navbar from '../../components/layout/Navbar';
import Footer from '../../components/layout/Footer';
import { useAuth } from '../../context/AuthContext';
import { RowLink, Section } from '../../components/ui/page';
import { Sheet, Tick } from '../../components/subscription/SubscriptionParts';
import { OfferBadge, PriceBlock, Timetable } from '../../components/specialCourses/SpecialCourseParts';
import { useSpecialCourseCheckout } from '../../components/specialCourses/useSpecialCourseCheckout';
import { specialCoursesApi, formatInr, type EnrollmentView, type SpecialCourse } from '../../services/specialCourses';

const PHASE: Record<string, string> = { upcoming: 'Starts soon', ongoing: 'In progress', completed: 'Completed' };
const icon = (code: string) => (code === 'SPACE' ? Rocket : Sparkles);

const RegistrationLine: React.FC<{ c: SpecialCourse }> = ({ c }) => {
  const r = c.registration;
  if (r.state === 'open') return <p className="text-sm text-text-secondary flex items-start gap-1.5"><Clock className="w-4 h-4 mt-0.5 shrink-0 text-warning" aria-hidden /><span>Registration closes <b className="font-semibold text-text-primary">{r.closesText}</b></span></p>;
  if (r.state === 'not_open') return <p className="text-sm text-text-secondary">Registration opens {r.opensText}</p>;
  if (r.state === 'closed') return <p className="text-sm font-semibold text-danger">Registration closed on {r.closesText}</p>;
  return <p className="text-sm font-semibold text-text-secondary">Registration is not available right now.</p>;
};

const CourseCard: React.FC<{ c: SpecialCourse; signedInStudent: boolean; onEnrol: (c: SpecialCourse) => void; busy: boolean }> = ({ c, signedInStudent, onEnrol, busy }) => {
  const [showTable, setShowTable] = useState(false);
  const Icon = icon(c.code);
  const elig = c.eligibility;
  const myGroup = elig?.eligible ? elig.group || null : null;
  let action: React.ReactNode;
  if (c.enrollment) {
    action = <Link to={`/student/special-courses/enrollments/${c.enrollment.id}`} className="btn-primary w-full py-3 rounded-xl text-sm font-semibold inline-flex justify-center" data-testid={`open-${c.id}`}>You're enrolled · Open course</Link>;
  } else if (!signedInStudent) {
    action = <Link to="/login" state={{ from: { pathname: '/student/special-courses' } }} className="btn-primary w-full py-3 rounded-xl text-sm font-semibold inline-flex justify-center" data-testid={`login-${c.id}`}>Log in to enrol</Link>;
  } else if (elig && !elig.eligible) {
    action = (
      <div className="rounded-xl border border-border-subtle bg-surface-alt p-3 text-sm text-text-secondary" role="status" data-testid={`ineligible-${c.id}`}>
        {elig.reason}{elig.code === 'STANDARD_REQUIRED' && <> <Link to="/student/standard" className="font-semibold text-brand-primary hover:underline">Choose your standard</Link></>}
      </div>
    );
  } else if (!c.registration.open) {
    action = <button type="button" disabled className="btn-primary w-full py-3 rounded-xl text-sm font-semibold">{c.registration.state === 'closed' ? 'Registration closed' : 'Not open yet'}</button>;
  } else {
    action = <button type="button" onClick={() => onEnrol(c)} disabled={busy} data-testid={`enrol-${c.id}`} className="btn-primary w-full py-3 rounded-xl text-sm font-semibold">Enrol now · {formatInr(c.price)}</button>;
  }
  return (
    <article className="relative rounded-2xl border border-border-subtle bg-surface p-5 flex flex-col gap-4 min-w-0" data-testid={`course-${c.id}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="w-12 h-12 rounded-2xl bg-brand-soft text-brand-primary inline-flex items-center justify-center shrink-0" aria-hidden><Icon className="w-6 h-6" /></span>
        <OfferBadge label={c.offerLabel} />
      </div>
      <div className="min-w-0">
        <h2 className="font-heading font-bold text-xl text-text-primary break-words">{c.title}</h2>
        <p className="mt-1 text-sm text-text-secondary leading-relaxed">{c.description}</p>
      </div>
      <PriceBlock course={c} />
      <div className="grid gap-1.5 text-sm">
        <p className="flex items-start gap-1.5 text-text-secondary"><CalendarDays className="w-4 h-4 mt-0.5 shrink-0 text-brand-primary" aria-hidden /><span><b className="font-semibold text-text-primary">{c.datesText}</b> · live at 7:30 PM IST</span></p>
        <RegistrationLine c={c} />
        {myGroup && !c.enrollment && <p className="text-sm text-text-secondary">You will join <b className="font-semibold text-text-primary">{elig?.groupLabel}</b> ({c.schedule.groups.find((g) => g.key === myGroup)?.days}).</p>}
      </div>
      <ul className="grid gap-1.5 sm:grid-cols-2">{c.highlights.map((h) => <Tick key={h}>{h}</Tick>)}</ul>
      <button type="button" onClick={() => setShowTable((v) => !v)} aria-expanded={showTable} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-primary self-start min-h-[44px]">
        {showTable ? 'Hide timetable' : 'View timetable'} <ChevronDown className={`w-4 h-4 transition-transform ${showTable ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {showTable && <Timetable schedule={c.schedule} myGroup={myGroup} />}
      <div className="mt-auto">{action}</div>
    </article>
  );
};

const ReviewSheet: React.FC<{ c: SpecialCourse; busy: boolean; onClose: () => void; onPay: () => void }> = ({ c, busy, onClose, onPay }) => {
  const g = c.eligibility?.group ? c.schedule.groups.find((x) => x.key === c.eligibility?.group) : null;
  return (
    <Sheet title="Review & Pay" onClose={onClose} locked={busy} testId="special-review">
      <div className="mt-3 rounded-2xl border border-border-subtle p-4 text-sm space-y-2">
        <div className="flex justify-between gap-3"><span className="text-text-secondary">Course</span><span className="font-semibold text-text-primary text-right">{c.title}</span></div>
        <div className="flex justify-between gap-3"><span className="text-text-secondary">Dates</span><span className="font-semibold text-text-primary text-right">{c.datesText}</span></div>
        <div className="flex justify-between gap-3"><span className="text-text-secondary">Your standard</span><span className="font-semibold text-text-primary">Std {c.eligibility?.standard}</span></div>
        {g && <div className="flex justify-between gap-3"><span className="text-text-secondary">Your group</span><span className="font-semibold text-text-primary text-right">{c.eligibility?.groupLabel} · {g.days}</span></div>}
        {c.discount > 0 && <div className="flex justify-between gap-3"><span className="text-text-secondary">Course fee</span><span className="text-text-muted line-through">{formatInr(c.mrp)}</span></div>}
        {c.discount > 0 && <div className="flex justify-between gap-3"><span className="text-text-secondary">{c.offerLabel || 'Discount'}</span><span className="font-semibold text-success">− {formatInr(c.discount)}</span></div>}
        <div className="flex justify-between gap-3 border-t border-border-subtle pt-2"><span className="font-semibold text-text-primary">Total</span><span className="font-heading font-bold text-lg text-text-primary">{formatInr(c.price)}</span></div>
      </div>
      <p className="mt-3 text-xs text-text-secondary flex items-start gap-1.5"><ShieldCheck className="w-4 h-4 shrink-0 text-success" aria-hidden />One-time secure payment by Razorpay. No subscription, no auto-renew. After payment you will join your WhatsApp group, where the Google Meet link for each class is shared 30 minutes before it starts.</p>
      <button type="button" onClick={onPay} disabled={busy} data-testid="special-pay" className="btn-primary w-full mt-4 py-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2">
        {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Pay {formatInr(c.price)}
      </button>
    </Sheet>
  );
};

const MyCourseRow: React.FC<{ e: EnrollmentView }> = ({ e }) => (
  <RowLink to={`/student/special-courses/enrollments/${e.id}`} icon={icon(e.course.code)} testid={`my-${e.course.id}`}
    title={e.course.title}
    detail={`${e.course.datesText} · ${e.group.label} · ${PHASE[e.phase] || ''}${e.schedule.nextLecture ? ` · next class ${e.schedule.nextLecture.dateText}` : ''}`}
    right={e.status === 'active' ? <span className="badge-success hidden sm:inline-flex">Enrolled</span> : <span className="badge-neutral">Cancelled</span>} />
);

const SpecialCoursesPage: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const student = user?.role === 'student';
  const [courses, setCourses] = useState<SpecialCourse[] | null>(null);
  const [mine, setMine] = useState<EnrollmentView[]>([]);
  const [error, setError] = useState('');
  const [review, setReview] = useState<SpecialCourse | null>(null);
  const { start, busy } = useSpecialCourseCheckout();

  const load = useCallback(async () => {
    setError('');
    try {
      const [list, my] = await Promise.all([specialCoursesApi.list(), student ? specialCoursesApi.myEnrollments() : Promise.resolve({ enrollments: [] })]);
      setCourses(list.courses); setMine(my.enrollments);
    } catch (e: any) { setError(e?.message || 'Could not load the courses.'); }
  }, [student]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { document.title = '2-Week Courses · January 2027 · LearnIQ'; }, []);
  // "Retry Payment" (failure screen) or "Enrol now" (Subscription page) come back here with the course to pay for
  const navState = location.state as { retry?: string; enrol?: string } | null;
  const retry = navState?.retry || navState?.enrol;
  useEffect(() => {
    if (retry && courses) { const c = courses.find((x) => x.id === retry); if (c && !c.enrollment && c.registration.open && c.eligibility?.eligible) setReview(c); window.history.replaceState({}, ''); }
  }, [retry, courses]);

  const content = (
    <div className="space-y-5" data-testid="special-courses-page">
      <header className="rounded-2xl p-5 sm:p-6 text-white" style={{ background: 'linear-gradient(135deg, #2E3A8C 0%, #1F2861 100%)' }}>
        <span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold tracking-wide" style={{ background: '#FF6B4A' }}>NEW YEAR OFFER</span>
        <h1 className="font-heading font-bold text-2xl sm:text-3xl mt-3" style={{ color: '#FFFFFF' }}>2-Week Courses with LearnIQ</h1>
        <p className="mt-1 text-sm sm:text-base text-white/85">January 2027 · For Std 1 to 9 · 6 live lectures, 2 tests and 1 one-to-one interview per course</p>
      </header>

      {student && mine.length > 0 && (
        <Section title="My Courses" className="!mt-0">
          <div className="row-list">{mine.map((e) => <MyCourseRow key={e.id} e={e} />)}</div>
        </Section>
      )}

      {error && (
        <div className="rounded-2xl border border-danger/40 bg-danger-soft p-4 text-sm flex items-start gap-2" role="alert">
          <AlertCircle className="w-4 h-4 mt-0.5 text-danger" aria-hidden /><div><p className="text-text-primary">{error}</p><button type="button" onClick={() => void load()} className="mt-1 font-semibold text-brand-primary hover:underline">Try again</button></div>
        </div>
      )}
      {!courses && !error && <div className="flex justify-center py-16" role="status" aria-label="Loading"><Loader2 className="w-6 h-6 animate-spin text-brand-primary" /></div>}
      {courses && (
        <section aria-label="Courses" className="grid gap-4 lg:grid-cols-2 items-start">
          {courses.map((c) => <CourseCard key={c.id} c={c} signedInStudent={student} busy={busy} onEnrol={setReview} />)}
        </section>
      )}
      {courses && (
        <p className="text-xs text-text-muted flex items-start gap-1.5"><GraduationCap className="w-4 h-4 shrink-0" aria-hidden />Group A is Std 1st, 2nd, 3rd and 4th (Mon, Wed, Fri). Group B is Std 5th, 6th, 7th, 8th and 9th (Tue, Thu, Sat). Your group is set automatically from your registered standard. All times are IST.</p>
      )}
    </div>
  );

  const sheet = review && <ReviewSheet c={review} busy={busy} onClose={() => setReview(null)} onPay={() => { void start(review.id); }} />;
  if (user) {
    return (
      <div className="flex min-h-screen bg-page transition-colors">
        <Sidebar />
        <main className="app-main"><div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto">{content}</div></main>
        {sheet}
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-page flex flex-col">
      <Navbar />
      <main className="pt-24 pb-12 flex-1"><div className="page-container max-w-5xl">{content}</div></main>
      <Footer />
    </div>
  );
};

export default SpecialCoursesPage;
