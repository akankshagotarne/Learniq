import React from 'react';
import { Link } from 'react-router-dom';
import { Video } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import OlympiadInterviewCard from '../../components/olympiad/OlympiadInterviewCard';
import { EmptyRow, PageHeader, Section, SkeletonRows } from '../../components/ui/page';
import { useStudentOlympiads } from '../../hooks/useStudentOlympiads';
import { formatISTRange } from '../../utils/olympiadFormat';
import type { OlympiadExam } from '../../types/olympiad';

/**
 * Student → Interviews: the teacher interviews of every event that includes one, with the same card and rules as My exams.
 * An Exam Only event (interviewIncluded === false) and the engineering mock test never appear here.
 */
const StudentInterviewsPage: React.FC = () => {
  const s = useStudentOlympiads();
  const all = s.exams.filter(e => e.accessMode !== 'approval' && e.interviewIncluded !== false && !(e.tab === 'expired' || (e.state === 'closed' && !e.tab)));
  const done = (e: OlympiadExam) => !!s.interviews[e._id]?.workflowComplete || (!s.interviews[e._id] && !e.interviewUnlocked && e.interviewWindowState === 'closed');
  const now = all.filter(e => !done(e) && e.state === 'completed');
  const later = all.filter(e => !done(e) && e.state !== 'completed');
  const finished = all.filter(done);

  const list = (exams: OlympiadExam[]) => (
    <div className="space-y-3">
      {exams.map(e => (
        <article key={e._id} className="card-soft overflow-hidden" data-testid="interview-item">
          <div className="p-4">
            <h3 className="font-heading font-semibold text-base text-text-primary break-words">{e.title}</h3>
            <p className="text-sm text-text-secondary">Exam: {formatISTRange(e.startDate, e.endDate)}. {e.state === 'completed' ? 'Submitted.' : <Link to="/student/exams" className="font-semibold text-brand-primary underline underline-offset-2">Not submitted yet</Link>}</p>
          </div>
          <OlympiadInterviewCard exam={e} interview={s.interviews[e._id]} creditBalance={s.creditBalance} unlocking={s.busyId === `${e._id}:INTERVIEW`}
            onUseCredit={x => { s.unlockWithCredit(x, 'INTERVIEW').then(() => s.loadBalance()); }} onPay={x => s.unlockWithPayment(x, 'INTERVIEW')}
            interviewBusy={s.interviewBusyId === e._id} onStartInterview={s.startInterview} />
        </article>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-page">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-5xl mx-auto">
          <PageHeader title="Interviews" description="Video interviews with a LearnIQ teacher, for events that include one." />
          {s.loading ? <SkeletonRows /> : all.length === 0 ? (
            <EmptyRow icon={Video} title="No interviews right now" text="Interviews appear here when an event for your standard includes one." action={<Link to="/student/exams" className="btn-secondary">See my exams</Link>} />
          ) : (
            <>
              {now.length > 0 && <Section title="Your turn" className="!mt-0">{list(now)}</Section>}
              {later.length > 0 && <Section title="After your exam" className={now.length ? '' : '!mt-0'}>{list(later)}</Section>}
              {finished.length > 0 && <Section title="Finished" linkTo="/student/interview-results" linkLabel="Interview results">{list(finished)}</Section>}
            </>
          )}
        </div>
      </main>
      {s.dialog}
    </div>
  );
};

export default StudentInterviewsPage;
