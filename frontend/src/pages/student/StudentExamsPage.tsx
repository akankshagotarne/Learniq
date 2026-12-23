import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, BookOpen, CheckCircle, ClipboardList, Clock, Lock, RotateCcw, Search } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import api from '../../services/api';
import { Exam } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { olympiadTab, regularTabs, hasValidStandard, type ExamTab } from '../../utils/examTabs';
import { isResultReleased } from '../../types/olympiad';
import OlympiadExamCard from '../../components/olympiad/OlympiadExamCard';
import OlympiadInterviewCard from '../../components/olympiad/OlympiadInterviewCard';
import { useStudentOlympiads } from '../../hooks/useStudentOlympiads';
import { EmptyRow, PageHeader, SkeletonRows } from '../../components/ui/page';
import { standardLabel } from '../../constants/standards';

const StudentExamsPage: React.FC = () => {
  const { user } = useAuth();
  const [exams, setExams] = useState<Exam[]>([]);
  const { exams: olympiadExams, loading: olympiadLoading, interviews, interviewBusyId, creditBalance, loadBalance, startInterview, unlockWithCredit, unlockWithPayment, busyId: payingId, dialog: checkoutDialog } = useStudentOlympiads();
  const [examsLoading, setExamsLoading] = useState(true);
  const loading = examsLoading || olympiadLoading;
  const [activeTab, setActiveTab] = useState<ExamTab>('available');
  const [selectedSubject, setSelectedSubject] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    fetchExams();
  }, [user]);

  const fetchExams = async () => {
    setExamsLoading(true);
    try {
      // the backend scopes this list to the signed-in student's own saved standard (nothing is sent from the browser)
      const res = await api.get('/exams');
      setExams(res.data.exams || []);
    } catch (err) {
      console.error('Failed to fetch exams', err);
      setExams([]);
    } finally {
      setExamsLoading(false);
    }
  };

  const hasOlympiad = olympiadExams.length > 0;
  // The tab comes from the backend's exam AND interview status: a submitted exam whose interview is not finished stays Available
  const olympiadAvailable = olympiadExams.filter(o => olympiadTab(o, interviews[o._id]) === 'available');
  const olympiadUpcoming = olympiadExams.filter(o => olympiadTab(o, interviews[o._id]) === 'upcoming');
  const olympiadCompleted = olympiadExams.filter(o => olympiadTab(o, interviews[o._id]) === 'completed');
  const olympiadExpired = olympiadExams.filter(o => olympiadTab(o, interviews[o._id]) === 'expired');
  const standardMissing = !hasValidStandard(user?.currentStandard);

  // Unique subjects
  const subjects = ['All', ...(hasOlympiad ? ['Olympiad'] : []), ...Array.from(new Set(exams.map(e => e.subject)))];

  // Filtering
  const filteredExams = exams.filter(e => {
    const matchesSubject = selectedSubject === 'All' || e.subject === selectedSubject;
    const matchesSearch = e.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (e.chapter && e.chapter.toLowerCase().includes(searchQuery.toLowerCase()));

    if (!matchesSubject || !matchesSearch) return false;

    return regularTabs(e).includes(activeTab); // same rules as the backend (an attempted exam is never Expired)
  });

  // Olympiad cards follow the same tab / subject / search controls
  const tabOlympiad = activeTab === 'available' ? olympiadAvailable : activeTab === 'upcoming' ? olympiadUpcoming : activeTab === 'expired' ? olympiadExpired : olympiadCompleted;
  const q = searchQuery.trim().toLowerCase();
  const filteredOlympiad = tabOlympiad.filter(o =>
    (selectedSubject === 'All' || selectedSubject === 'Olympiad') &&
    (!q || o.title.toLowerCase().includes(q) || 'olympiad'.includes(q))
  );
  const visibleRegular = selectedSubject === 'Olympiad' ? [] : filteredExams;

  // Overview stats (regular exams + Olympiad)
  const regularCompleted = exams.filter(e => (e.myAttemptCount || 0) > 0).length;
  const completedCount = regularCompleted + olympiadCompleted.length;
  const percentageSum =
    exams.filter(e => e.myBestAttempt).reduce((sum, e) => sum + (e.myBestAttempt?.percentage || 0), 0) +
    olympiadCompleted.reduce((sum, o) => sum + (isResultReleased(o.result) ? o.result.percentage : 0), 0);
  const avgScore = completedCount > 0 ? Math.round(percentageSum / completedCount) : 0;
  // counts are the real number of cards in each tab (before search / subject filters), from the same rules the lists use
  const regularIn = (tab: ExamTab) => exams.filter(e => regularTabs(e).includes(tab)).length;
  const availableCount = regularIn('available') + olympiadAvailable.length;
  const upcomingCount = regularIn('upcoming') + olympiadUpcoming.length;
  const expiredCount = regularIn('expired') + olympiadExpired.length;

  return (
    <div className="flex min-h-screen bg-page transition-colors">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-5xl mx-auto">
          <PageHeader title="My exams" description={user?.currentStandard ? `Exams for ${standardLabel(user.currentStandard)}.${avgScore ? ` Your average score is ${avgScore}%.` : ''}` : undefined} />

          {standardMissing && (
            <div className="mb-4 p-4 rounded-2xl border border-warning/40 bg-warning-soft flex items-start gap-3" role="status" data-testid="standard-missing">
              <AlertCircle className="w-4 h-4 mt-0.5 text-warning flex-shrink-0" aria-hidden="true" />
              <p className="text-xs text-text-secondary min-w-0">
                Your standard is not set on your profile, so we cannot show the exams meant for you. Please complete your profile in <Link to="/student/profile" className="font-semibold text-brand-primary underline">My Profile</Link> or contact the administrator.
              </p>
            </div>
          )}

          {/* Status tabs: four equal boxes with a thin border; the count is a dash until the lists have loaded */}
          <div role="tablist" aria-label="Exam status" className="grid grid-cols-4 gap-1.5 sm:gap-2 mb-3">
            {([
              ['available', 'Available', availableCount],
              ['upcoming', 'Upcoming', upcomingCount],
              ['completed', 'Completed', completedCount],
              ['expired', 'Expired', expiredCount],
            ] as const).map(([key, label, count]) => {
              const active = activeTab === key;
              return (
                <button key={key} type="button" role="tab" aria-selected={active} onClick={() => setActiveTab(key)}
                  className={`min-w-0 min-h-[52px] sm:min-h-[44px] px-0.5 rounded-xl border flex flex-col sm:flex-row items-center justify-center sm:gap-1.5 text-[0.6875rem] min-[350px]:text-[0.8125rem] sm:text-sm leading-tight font-semibold whitespace-nowrap ${active ? 'bg-brand-primary border-brand-primary text-white' : 'bg-surface border-black dark:border-border-strong text-text-primary hover:bg-surface-alt'}`}>
                  <span>{label}</span> <span className="tabular-nums">{loading ? '–' : count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-2 mb-4">
            <label className="flex-1 min-w-0 flex items-center gap-2 px-3 rounded-xl border border-border-strong bg-surface focus-within:outline focus-within:outline-[3px] focus-within:outline-coral">
              <Search className="w-4 h-4 text-text-secondary flex-shrink-0" aria-hidden="true" />
              <input type="search" inputMode="search" aria-label="Search exams by title or chapter" placeholder="Search exam or chapter" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                className="w-full min-h-[44px] bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none" />
            </label>
            <div role="group" aria-label="Filter exams by subject" className="scroll-row gap-1.5 min-w-0 sm:max-w-[60%]">
              {subjects.map(subj => (
                <button key={subj} type="button" aria-pressed={selectedSubject === subj} onClick={() => setSelectedSubject(subj)}
                  className={`flex-shrink-0 min-h-[44px] px-3 rounded-xl border text-sm font-medium whitespace-nowrap focus-visible:outline-offset-[-3px] ${selectedSubject === subj ? 'bg-brand-soft border-brand-primary text-brand-primary font-semibold' : 'bg-surface border-border-subtle text-text-secondary hover:bg-surface-alt'}`}>
                  {subj}
                </button>
              ))}
            </div>
          </div>

          {/* Exams List */}
          {loading ? <SkeletonRows /> : visibleRegular.length === 0 && filteredOlympiad.length === 0 ? (
            <EmptyRow icon={ClipboardList} title="No exams found"
              text={searchQuery.trim() || selectedSubject !== 'All'
                ? 'No exams match your search or subject filter.'
                : activeTab === 'available' ? 'New exams for your standard will appear here.'
                : activeTab === 'upcoming' ? 'Exams with a future date will appear here.'
                : activeTab === 'expired' ? 'Nothing has expired. Exams you did not attempt before their deadline will appear here.'
                : 'You have not completed any exams yet.'}
              action={searchQuery.trim() || selectedSubject !== 'All'
                ? <button type="button" onClick={() => { setSearchQuery(''); setSelectedSubject('All'); }} className="btn-secondary"><RotateCcw className="w-4 h-4" aria-hidden /> Clear search and filters</button>
                : activeTab !== 'available' ? <button type="button" onClick={() => setActiveTab('available')} className="btn-secondary">View Available Exams</button> : undefined} />
          ) : (
            <div className="space-y-3">
              {filteredOlympiad.map(o => (
                <div key={o._id} className="card-soft overflow-hidden" data-testid="olympiad-pair">
                  <OlympiadExamCard
                    exam={o}
                    paying={payingId === `${o._id}:EXAM`}
                    onPay={(e) => unlockWithPayment(e, 'EXAM')}
                    onUseCredit={(e) => unlockWithCredit(e, 'EXAM')}
                    creditBalance={creditBalance}
                    creditBusy={payingId === `${o._id}:EXAM`}
                    interview={o.interviewIncluded === false ? undefined : interviews[o._id]}
                  />
                  {o.accessMode !== 'approval' && o.interviewIncluded !== false && ( // Exam Only event: no interview card, fee, payment or Start Interview
                    <OlympiadInterviewCard
                      exam={o}
                      interview={interviews[o._id]}
                      creditBalance={creditBalance}
                      unlocking={payingId === `${o._id}:INTERVIEW`}
                      onUseCredit={(e) => { unlockWithCredit(e, 'INTERVIEW').then(() => loadBalance()); }}
                      onPay={(e) => unlockWithPayment(e, 'INTERVIEW')}
                      interviewBusy={interviewBusyId === o._id}
                      onStartInterview={startInterview}
                    />
                  )}
                </div>
              ))}
              {visibleRegular.map(exam => {
                const isUpcoming = exam.availability === 'upcoming';
                const isCompleted = (exam.myAttemptCount || 0) > 0;
                const isExpired = exam.availability === 'expired' && !isCompleted;
                const bestAttempt = exam.myBestAttempt;
                const teacherObj = typeof exam.teacher === 'object' ? exam.teacher : null;

                return (
                  <article key={exam._id} className="card-soft p-4 flex flex-col md:flex-row md:items-start gap-3 md:gap-5">
                    <div className="flex gap-3.5 flex-1 min-w-0">
                      <span className="row-icon !w-10" aria-hidden="true"><BookOpen className="w-[1.125rem] h-[1.125rem]" /></span>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-heading font-semibold text-base leading-snug text-text-primary break-words">{exam.title}</h3>
                        {exam.chapter && <p className="text-sm text-text-secondary">Chapter: {exam.chapter}</p>}
                        {exam.scheduledStart && (
                          <p className="text-sm text-text-secondary">
                            {isExpired && exam.scheduledEnd ? 'Closed' : 'Starts'}: {new Date(isExpired && exam.scheduledEnd ? exam.scheduledEnd : exam.scheduledStart).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-1.5 my-2">
                          <span className="badge-neutral">{exam.subject}</span>
                          {isUpcoming ? <span className="badge-warning"><Clock className="w-3.5 h-3.5" aria-hidden /> Upcoming</span>
                            : isExpired ? <span className="badge-neutral" data-testid="expired-badge"><Lock className="w-3.5 h-3.5" aria-hidden /> Expired</span>
                            : isCompleted ? <span className="badge-success"><CheckCircle className="w-3.5 h-3.5" aria-hidden /> Score: {bestAttempt?.score}/{exam.totalMarks} ({bestAttempt?.percentage}%)</span>
                            : <span className="badge-primary">Ready</span>}
                        </div>
                        <p className="text-sm text-text-secondary">
                          {exam.questionCount || exam.questions?.length || 0} Questions, {exam.totalMarks} Marks, {exam.durationMinutes} mins, {exam.negativeMarking ? `-${exam.negativeMarkValue} for a wrong answer` : 'no negative marking'}
                        </p>
                        <p className="text-sm text-text-secondary">{teacherObj?.name || 'Teacher'}{exam.attemptLimit > 0 ? `, ${exam.myAttemptCount || 0}/${exam.attemptLimit} attempts used` : ''}</p>
                        {exam.description && <p className="text-sm text-text-secondary mt-1 line-clamp-2">{exam.description}</p>}
                      </div>
                    </div>
                    <div className="pl-[3.375rem] md:pl-0 md:w-56 flex-shrink-0">
                      {isExpired ? (
                        <>
                          <p className="text-sm text-text-secondary mb-2" data-testid="expired-message">This examination has expired and is no longer available. You did not attempt this examination before its deadline.</p>
                          <button disabled className="btn-secondary w-full">Exam Expired</button>
                        </>
                      ) : isUpcoming ? <button disabled className="btn-secondary w-full">Exam Not Started Yet</button>
                        : exam.canAttempt ? <Link to={`/student/exams/${exam._id}`} className="btn-primary w-full">{isCompleted ? 'Retake Exam' : 'Start Exam'}</Link>
                        : <Link to={`/student/exams/${exam._id}`} className="btn-secondary w-full">View Review & Scores</Link>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>
      {checkoutDialog}
    </div>
  );
};

export default StudentExamsPage;
