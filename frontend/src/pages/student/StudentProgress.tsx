import React, { useEffect, useState } from 'react';
import { BarChart2, BookOpen, CheckCircle, Flame, Lock, Radio, Target } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import { EmptyRow, PageHeader, ResultTabs, Section, SkeletonRows, StatRow } from '../../components/ui/page';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { COURSES_ENABLED } from '../../constants/features';

/** My progress: points, streak, classes and practice results from GET /student/progress. A badge shows as earned only when the numbers say so. */
const StudentProgress: React.FC = () => {
  const { user } = useAuth();
  const [progress, setProgress] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.get('/student/progress').then(r => setProgress(r.data.progress)).catch(() => setFailed(true)).finally(() => setLoading(false));
  }, []);

  const quizzes: any[] = progress?.quizAttempts || [];
  const enrollments: any[] = progress?.enrollments || [];
  const streak = user?.streak || 0;
  const badges = [
    { icon: Target, name: 'Quiz Starter', rule: 'Complete one practice quiz', earned: quizzes.length > 0 },
    { icon: Radio, name: 'Live Learner', rule: 'Attend one live class', earned: (progress?.liveClassesAttended || 0) > 0 },
    { icon: Flame, name: '7-Day Learner', rule: `Reach a 7-day streak (now ${streak})`, earned: streak >= 7 },
    ...(COURSES_ENABLED ? [{ icon: BookOpen, name: 'Learning Explorer', rule: 'Join one course', earned: enrollments.length > 0 }] : []),
  ];

  return (
    <div className="flex min-h-screen bg-page">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-6xl mx-auto">
          <ResultTabs current="/student/progress" />
          <PageHeader title="My progress" description="Your points, streak, classes and practice results." />
          {loading ? <SkeletonRows /> : failed ? <p role="alert" className="text-sm text-danger">Your progress could not be loaded. Reload the page to try again.</p> : !progress ? <EmptyRow icon={BarChart2} title="No progress yet" text="Take an exam or join a live class to get started." /> : (
            <>
              <StatRow items={[
                { label: 'Points earned', value: progress.totalPoints || 0 },
                { label: 'Day streak', value: streak },
                { label: 'Live classes attended', value: progress.liveClassesAttended || 0 },
                COURSES_ENABLED ? { label: 'Courses', value: enrollments.length } : { label: 'Practice average', value: quizzes.length || progress.avgQuizScore ? `${progress.avgQuizScore || 0}%` : '–' },
              ]} />

              <Section title="Badges">
                <ul className="row-list sm:grid sm:grid-cols-3 sm:divide-y-0 sm:divide-x">
                  {badges.map(({ icon: Icon, name, rule, earned }) => (
                    <li key={name} className="list-row" data-testid="badge" data-earned={earned}>
                      <span className={`row-icon ${earned ? '!bg-success-soft !text-success' : '!text-text-muted'}`}><Icon className="w-[1.125rem] h-[1.125rem]" aria-hidden /></span>
                      <span className="min-w-0 flex-1"><span className="block text-[0.9375rem] font-semibold">{name}</span><span className="block text-sm text-text-secondary">{rule}</span></span>
                      <span className={earned ? 'badge-success' : 'badge-neutral'}>{earned ? <><CheckCircle className="w-3 h-3" aria-hidden /> Earned</> : <><Lock className="w-3 h-3" aria-hidden /> Not yet</>}</span>
                    </li>
                  ))}
                </ul>
              </Section>

              {COURSES_ENABLED && enrollments.length > 0 && (
                <Section title="Courses">
                  <ul className="row-list">{enrollments.map((e: any) => <li key={e._id} className="list-row"><span className="flex-1 min-w-0 font-semibold break-words">{e.course?.title || 'Course'}</span><span className="text-sm text-text-secondary">{e.completionPercentage || 0}% done</span></li>)}</ul>
                </Section>
              )}

              <Section title="Recent practice results">
                {quizzes.length === 0 ? <EmptyRow icon={Target} title="No practice results yet" text="Results of practice quizzes appear here. Olympiad results are under Results and certificates." /> : (
                  <ul className="row-list">
                    {quizzes.slice(0, 5).map((a: any) => (
                      <li key={a._id} className="list-row">
                        <span className="flex-1 min-w-0"><span className="block text-[0.9375rem] font-semibold break-words">{a.quiz?.title || 'Quiz'}</span><span className="block text-sm text-text-secondary">{new Date(a.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span></span>
                        <span className="text-right"><span className="block font-semibold">{a.score}/{a.totalMarks}</span><span className="block text-sm text-text-secondary">{a.percentage}%</span></span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </>
          )}
        </div>
      </main>
    </div>
  );
};

export default StudentProgress;
