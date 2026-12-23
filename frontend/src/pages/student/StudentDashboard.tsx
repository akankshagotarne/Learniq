import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Award, Bell, BookOpen, CalendarCheck, CheckCircle, Clock, Lock, Radio } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import SubscriptionBanner from '../../components/subscription/SubscriptionBanner';
import SpecialCoursesBanner from '../../components/specialCourses/SpecialCoursesBanner';
import { EmptyRow, RowLink, Section, SkeletonRows } from '../../components/ui/page';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useCreditBalance } from '../../hooks/useCreditBalance';
import { useNotifications } from '../../hooks/useNotifications';
import { useSubscriptions } from '../../hooks/useSubscriptions';
import { COURSES_ENABLED } from '../../constants/features';
import { standardShortLabel } from '../../constants/standards';
import { olympiadApi } from '../../services/olympiad';
import { interviewApi, type StudentExamInterview } from '../../services/interview';
import { olympiadTab, regularTabs } from '../../utils/examTabs';
import { formatISTDateTime, formatRupees } from '../../utils/olympiadFormat';
import { istDate, rupees } from '../../utils/subscriptionFormat';
import { isResultReleased, type OlympiadExam } from '../../types/olympiad';
import type { Course, Exam, LiveSession } from '../../types';

interface Line { chip: React.ReactNode; detail: string; action?: { label: string; to: string; main?: boolean } }

/** What the dashboard says about one Olympiad exam. The state, prices and access come from the server; the full card is on My exams. */
const describe = (o: OlympiadExam, iv?: StudentExamInterview): Line => {
  const open = `/student/olympiad/${o._id}`;
  const upcoming = o.window === 'upcoming';
  const detail = upcoming ? `Starts ${formatISTDateTime(o.startDate)}` : `Closes ${formatISTDateTime(o.endDate)}`;
  switch (o.state) {
    case 'pay': {
      const price = o.prices ? o.prices.EXAM : o.fee;
      return { chip: <span className="badge-neutral"><Lock className="w-3.5 h-3.5" aria-hidden />{formatRupees(price)} or 1 credit</span>, detail, action: { label: 'Unlock exam', to: open, main: true } };
    }
    case 'ready': return { chip: <span className="badge-success"><CheckCircle className="w-3.5 h-3.5" aria-hidden />{o.fee > 0 || o.accessMode === 'approval' ? 'Unlocked' : 'Free'}</span>, detail, action: { label: 'Start exam', to: open, main: true } };
    case 'in_progress': return { chip: <span className="badge-warning"><Clock className="w-3.5 h-3.5" aria-hidden />In progress</span>, detail, action: { label: 'Continue exam', to: `${open}/take`, main: true } };
    case 'completed': return { chip: <span className="badge-success"><CheckCircle className="w-3.5 h-3.5" aria-hidden />Exam submitted</span>, detail: iv?.stage === 'REQUESTED' ? 'Waiting for a teacher to start your interview' : 'Your interview is not finished yet', action: { label: 'Go to interview', to: '/student/interviews', main: true } };
    case 'request': return { chip: <span className="badge-primary">Free, needs approval</span>, detail, action: { label: 'Request to join', to: open, main: true } };
    case 'pending': return { chip: <span className="badge-warning"><Clock className="w-3.5 h-3.5" aria-hidden />Waiting for approval</span>, detail };
    case 'upcoming': return { chip: o.registered ? <span className="badge-primary"><CalendarCheck className="w-3.5 h-3.5" aria-hidden />Registered</span> : <span className="badge-warning"><Clock className="w-3.5 h-3.5" aria-hidden />Upcoming</span>, detail };
    default: return { chip: <span className="badge-neutral">Not open</span>, detail: o.message || detail };
  }
};

const dateParts = (iso?: string | null) => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...o }).format(d);
  return { day: f({ day: 'numeric' }), month: f({ month: 'short' }) };
};

const ExamRow: React.FC<{ title: string; date?: string | null; line: Line; to: string }> = ({ title, date, line, to }) => {
  const d = dateParts(date);
  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 sm:pr-3.5" data-testid="dashboard-exam">
      <Link to={to} className="list-row !items-start flex-1 min-w-[14rem]">
        <span className="w-10 flex-shrink-0 text-center leading-tight" aria-hidden>
          {d ? <><b className="block font-heading text-xl font-semibold text-brand-primary">{d.day}</b><span className="text-xs text-text-secondary">{d.month}</span></> : <BookOpen className="w-5 h-5 mx-auto mt-1 text-brand-primary" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.9375rem] leading-snug font-semibold break-words">{title}</span>
          <span className="block text-sm text-text-secondary">{line.detail}</span>
          <span className="flex flex-wrap gap-1.5 mt-1.5">{line.chip}</span>
        </span>
      </Link>
      {line.action && <Link to={line.action.to} className={`${line.action.main ? 'btn-primary' : 'btn-secondary'} ml-[4.125rem] sm:ml-0 mb-3 sm:mb-0`} aria-label={`${line.action.label}: ${title}`}>{line.action.label}</Link>}
    </div>
  );
};

const Fact: React.FC<{ to: string; label: string; value: React.ReactNode; action: string; testid?: string; aria?: string }> = ({ to, label, value, action, testid, aria }) => (
  <Link to={to} data-testid={testid} aria-label={aria} className="block min-w-0 px-2.5 py-2 sm:px-5 sm:py-3 lg:flex lg:items-center lg:justify-between lg:gap-3 hover:bg-brand-soft/60 focus-visible:outline-offset-[-3px]">
    <span className="block min-w-0"><span className="block text-xs sm:text-sm text-text-secondary truncate">{label}</span><span className="block font-heading font-semibold text-base sm:text-lg leading-snug text-text-primary">{value}</span></span>
    <span className="block text-xs sm:text-sm font-semibold text-brand-primary whitespace-nowrap">{action}</span>
  </Link>
);

const StudentDashboard: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const uid = user ? String((user as { _id?: string; id?: string })._id || (user as { id?: string }).id || '') : '';
  const [olympiads, setOlympiads] = useState<OlympiadExam[]>([]);
  const [interviews, setInterviews] = useState<Record<string, StudentExamInterview>>({});
  const [exams, setExams] = useState<Exam[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const { balance, status } = useCreditBalance(!!uid, '/student');
  const { data: subData } = useSubscriptions(!!uid, '/student');
  const { items: notifications } = useNotifications(uid);

  useEffect(() => {
    if (!user?.currentStandard) { navigate('/student/standard'); return undefined; }
    let on = true;
    const std = user.currentStandard;
    // every block loads on its own: one failing request never empties the others
    Promise.allSettled([
      olympiadApi.listExams().then(l => { if (on) setOlympiads(l); }),
      interviewApi.mine().then(m => { if (on) setInterviews(m.byExam || {}); }),
      api.get('/exams').then(r => { if (on) setExams(r.data.exams || []); }),
      api.get(`/live-sessions?standard=${std}`).then(r => { if (on) setLiveSessions((r.data.sessions || []).filter((s: LiveSession) => s.status === 'live' || s.status === 'scheduled').slice(0, 3)); }),
      COURSES_ENABLED ? api.get(`/courses?standard=${std}`).then(r => { if (on) setCourses(r.data.courses || []); }) : Promise.resolve(),
    ]).finally(() => { if (on) setLoading(false); });
    return () => { on = false; };
  }, [user, navigate]);

  const current = useMemo(() => {
    const tab = (o: OlympiadExam) => olympiadTab(o, interviews[o._id]);
    return [...olympiads.filter(o => tab(o) === 'available'), ...olympiads.filter(o => tab(o) === 'upcoming')];
  }, [olympiads, interviews]);
  const classTests = exams.filter(e => regularTabs(e).includes('available') || regularTabs(e).includes('upcoming')).slice(0, 3);
  const results = olympiads.filter(o => o.state === 'completed' && isResultReleased(o.result)).slice(0, 2);
  const plan = subData?.subscriptions.find(s => s.status === 'active' && s.standard === user?.currentStandard) || subData?.subscriptions.find(s => s.status === 'active');
  const news = notifications.filter(n => !n.isRead).slice(0, 2);
  const shown = balance === null ? (status === 'error' ? '–' : '…') : String(balance);

  return (
    <div className="flex min-h-screen bg-page">
      <Sidebar />
      <main className="app-main">
        <div className="px-3.5 pt-3 pb-4 lg:px-8 lg:py-6 max-w-6xl mx-auto">
          <header className="flex flex-wrap items-baseline gap-x-2.5 lg:block">
            <h1 className="page-title">Hello, {user?.name?.split(' ')[0]}!</h1>
            <p className="text-sm text-text-secondary">Learn Smarter, Grow Better.</p>
          </header>

          <div className="mt-2.5 lg:mt-4 grid grid-cols-3 divide-x divide-border-subtle rounded-xl border border-border-subtle bg-surface-alt overflow-hidden" data-testid="student-facts">
            <Fact to="/student/standard" testid="fact-standard" label="My standard" value={standardShortLabel(user?.currentStandard, 'Not set')} action="Change" />
            <Fact to="/student/refer" label="Exam credits" value={<span data-testid="header-exam-credits-count">{shown}</span>} action="Refer & Earn" testid="header-exam-credits"
              aria={balance === null ? (status === 'error' ? 'Exam credits: balance unavailable. Open Refer & Earn' : 'Exam credits: loading. Open Refer & Earn') : `Available exam credits: ${balance}. Open Refer & Earn`} />
            <Fact to="/student/subscription" label={plan ? 'Subscription' : 'Courses & Plans'} value={plan ? `Std ${plan.standard} plan` : (subData && subData.plan.salesOpen === false ? '2-Week Courses' : 'Free plan')}
              action={plan ? `Till ${istDate(plan.validTill)}` : subData ? (subData.plan.salesOpen === false ? 'See courses' : `${rupees(subData.plan.price)} plan`) : 'See plan'} />
          </div>
          {plan && <p className="text-sm text-text-secondary mt-1.5" data-testid="dashboard-plan-note">Unlimited eligible exams and interviews for Std {plan.standard}. Auto-renew is {plan.autoRenew ? 'on' : 'off'}. Credits are not used.</p>}

          <div className="mt-3 empty:hidden"><SubscriptionBanner standard={user?.currentStandard} nudgesOnly /></div>
          <div className="mt-3 empty:hidden"><SpecialCoursesBanner /></div>

          <div className="lg:grid lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-9">
            <div className="min-w-0">
              <Section title="Upcoming & available exams" linkTo="/student/exams" className="!mt-3 lg:!mt-5">
                {loading ? <SkeletonRows /> : current.length + classTests.length === 0 ? (
                  <EmptyRow icon={CalendarCheck} title="No upcoming exams" text={`New exams for ${standardShortLabel(user?.currentStandard, 'your standard')} will appear here.`} />
                ) : (
                  <div className="row-list">
                    {current.slice(0, 4).map(o => <ExamRow key={o._id} title={o.title} date={o.accessMode === 'approval' ? o.endDate : o.startDate} line={describe(o, interviews[o._id])} to={o.state === 'completed' ? `/student/olympiad/${o._id}/result` : `/student/olympiad/${o._id}`} />)}
                    {classTests.map(e => (
                      <ExamRow key={e._id} title={e.title} date={e.scheduledStart} to={e.availability === 'available' ? `/student/exams/${e._id}` : '/student/exams'} line={{
                        chip: <span className="badge-neutral">{e.subject}</span>,
                        detail: `${e.questionCount || e.questions?.length || 0} questions, ${e.durationMinutes} minutes`,
                        action: e.availability === 'available' && e.canAttempt ? { label: (e.myAttemptCount || 0) > 0 ? 'Retake exam' : 'Start exam', to: `/student/exams/${e._id}`, main: true } : undefined,
                      }} />
                    ))}
                  </div>
                )}
              </Section>

              {COURSES_ENABLED && courses.length > 0 && (
                <Section title="Courses" linkTo="/courses">
                  <div className="row-list">{courses.slice(0, 4).map(c => <RowLink key={c._id} to={`/courses/${c._id}`} icon={BookOpen} title={c.title} detail={`${c.subject}, ${c.totalLectures} lectures`} />)}</div>
                </Section>
              )}
            </div>

            <div className="min-w-0">
              <Section title="Live classes" linkTo="/live-sessions">
                {loading ? <SkeletonRows rows={1} /> : liveSessions.length === 0 ? (
                  <EmptyRow icon={Radio} title="No live classes right now" text="Classes your teacher schedules will appear here." />
                ) : (
                  <div className="row-list">
                    {liveSessions.map(s => (
                      <RowLink key={s._id} to={`/live/${s.sessionCode}`} icon={Radio} live={s.status === 'live'} title={s.title}
                        detail={[typeof s.teacher === 'object' && s.teacher?.name, s.scheduledAt && new Date(s.scheduledAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })].filter(Boolean).join(', ') || s.subject}
                        right={s.status === 'live' ? <span className="badge-live">Join now</span> : undefined} />
                    ))}
                  </div>
                )}
              </Section>

              {results.length > 0 && (
                <Section title="Latest results" linkTo="/student/certificates">
                  <div className="row-list">
                    {results.map(o => <RowLink key={o._id} to={`/student/olympiad/${o._id}/result`} icon={Award} title={o.title} detail={isResultReleased(o.result) ? `${o.result.score}/${o.result.totalMarks} marks` : ''} right={<b className="font-semibold text-text-primary">{isResultReleased(o.result) ? `${o.result.percentage}%` : ''}</b>} />)}
                  </div>
                </Section>
              )}

              {news.length > 0 && (
                <Section title="New for you">
                  <div className="row-list">
                    {news.map(n => (
                      <div key={n._id} className="list-row !items-start"><span className="row-icon"><Bell className="w-[1.125rem] h-[1.125rem]" aria-hidden /></span><span className="min-w-0 flex-1"><span className="block text-[0.9375rem] font-semibold break-words">{n.title}</span><span className="block text-sm text-text-secondary break-words">{n.message}</span></span></div>
                    ))}
                  </div>
                </Section>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default StudentDashboard;
