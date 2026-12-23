import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle, ClipboardList, MessageCircle, Pencil, Plus, Radio, Share2, Users, Video } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import { EmptyRow, PageHeader, RowLink, Section, SkeletonRows, StatRow } from '../../components/ui/page';
import api from '../../services/api';
import { interviewApi } from '../../services/interview';
import { useAuth } from '../../context/AuthContext';
import { COURSES_ENABLED } from '../../constants/features';
import type { Course, LiveSession } from '../../types';

interface Counts { pending: number; waitingApproval: number; active: number; evaluationPending: number; completed: number }

/** Teacher home: what needs doing now, then classes. Every number is read from the server; a block that cannot load is left out, never guessed. */
const TeacherDashboard: React.FC = () => {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [students, setStudents] = useState<number | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [activeInterview, setActiveInterview] = useState<string | null>(null);
  const [openQuestions, setOpenQuestions] = useState<number | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let on = true;
    Promise.allSettled([
      api.get('/teacher/live-sessions').then(r => { if (on) setSessions(r.data.sessions || []); }),
      api.get('/teacher/students').then(r => { if (on) setStudents(r.data.students?.length || 0); }),
      interviewApi.directory({}).then(d => { if (on) { setCounts(d.counts || null); setActiveInterview(d.myActive?._id || null); } }),
      api.get('/teacher/doubts').then(r => { if (on) setOpenQuestions((r.data.threads || []).filter((t: { lastSenderRole?: string }) => t.lastSenderRole === 'student').length); }),
      COURSES_ENABLED ? api.get('/teacher/courses').then(r => { if (on) setCourses(r.data.courses || []); }) : Promise.resolve(),
    ]).finally(() => { if (on) setLoading(false); });
    return () => { on = false; };
  }, []);

  const live = sessions.filter(s => s.status === 'live');
  const upcoming = sessions.filter(s => s.status === 'scheduled').sort((a, b) => new Date(a.scheduledAt || 0).getTime() - new Date(b.scheduledAt || 0).getTime());
  const waiting = (counts?.pending || 0) + (counts?.waitingApproval || 0);
  const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
  const nothing = live.length === 0 && !activeInterview && !counts?.waitingApproval && !counts?.evaluationPending && !openQuestions;

  return (
    <div className="flex min-h-screen bg-page">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-6xl mx-auto">
          <PageHeader title={`Hello, ${user?.name?.split(' ')[0]}`} description={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
            actions={<Link to="/teacher/live" className="btn-primary"><Plus className="w-4 h-4" aria-hidden /> Start or schedule a class</Link>} />

          <StatRow items={[
            { label: 'Students', value: loading ? '…' : students ?? '–', to: '/teacher/students' },
            { label: 'Interviews waiting', value: loading ? '…' : counts ? waiting : '–', to: '/teacher/interview' },
            { label: 'Evaluations due', value: loading ? '…' : counts ? counts.evaluationPending : '–', to: '/teacher/interview' },
            { label: 'Questions to answer', value: loading ? '…' : openQuestions ?? '–', to: '/teacher/doubts' },
          ]} />

          <div className="lg:grid lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-9">
            <div className="min-w-0">
              <Section title="To do">
                {loading ? <SkeletonRows /> : nothing ? <EmptyRow icon={CheckCircle} title="Nothing to do right now" text="Interview requests, evaluations and questions appear here." /> : (
                  <div className="row-list">
                    {live.map(s => <RowLink key={s._id} to={`/live/${s.sessionCode}`} icon={Radio} live title={`Your class is live: ${s.title}`} detail="Open the classroom" right={<span className="badge-live">Live now</span>} />)}
                    {activeInterview && <RowLink to={`/teacher/interview/${activeInterview}`} icon={Video} live title="You have an interview in progress" detail="Open it to continue" />}
                    {!!counts?.waitingApproval && <RowLink to="/teacher/interview" icon={Video} title={many(counts.waitingApproval, 'student is waiting for your approval', 'students are waiting for your approval')} detail="Interview requests" />}
                    {!!counts?.evaluationPending && <RowLink to="/teacher/interview" icon={Pencil} title={many(counts.evaluationPending, 'interview evaluation is due', 'interview evaluations are due')} detail="Five skills, marked out of 50" />}
                    {!!openQuestions && <RowLink to="/teacher/doubts" icon={MessageCircle} title={many(openQuestions, 'student question needs an answer', 'student questions need an answer')} detail="Student questions" />}
                  </div>
                )}
              </Section>
              {COURSES_ENABLED && courses.length > 0 && (
                <Section title="My courses" linkTo="/teacher/courses"><div className="row-list">{courses.slice(0, 5).map(c => <RowLink key={c._id} to={`/courses/${c._id}`} icon={BookOpen} title={c.title} detail={`${c.subject}, Std ${c.standard}, ${c.enrolledCount} students`} />)}</div></Section>
              )}
              <Section title="Shortcuts">
                <div className="row-list">
                  <RowLink to="/teacher/exams" icon={ClipboardList} title="Exams" detail="Create exams, publish them and see your students' results" />
                  <RowLink to="/teacher/students" icon={Users} title="Students" detail="Your students and their recent results" />
                  <RowLink to="/teacher/referrals" icon={Share2} title="Mentor referrals" detail="Your code and the students who joined with it" />
                </div>
              </Section>
            </div>
            <Section title="Upcoming classes" linkTo="/teacher/live" linkLabel="Manage" className="min-w-0">
              {loading ? <SkeletonRows rows={2} /> : upcoming.length === 0 ? <EmptyRow icon={Radio} title="No classes scheduled" text="Classes you schedule appear here." /> : (
                <div className="row-list">
                  {upcoming.slice(0, 5).map(s => (
                    <RowLink key={s._id} to="/teacher/live" icon={Radio} title={s.title}
                      detail={`${s.subject}, Std ${s.standard}${s.scheduledAt ? `, ${new Date(s.scheduledAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}`} />
                  ))}
                </div>
              )}
            </Section>
          </div>
        </div>
      </main>
    </div>
  );
};

export default TeacherDashboard;
