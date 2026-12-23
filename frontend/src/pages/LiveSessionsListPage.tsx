import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Radio, Search } from 'lucide-react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import Sidebar from '../components/layout/Sidebar';
import { EmptyRow, PageHeader, SkeletonRows } from '../components/ui/page';
import api from '../services/api';
import { LiveSession } from '../types';
import { useAuth } from '../context/AuthContext';

const FILTERS = [['all', 'All classes'], ['live', 'Live now'], ['scheduled', 'Upcoming'], ['ended', 'Finished']] as const;

/** Live classes: public (with the site header) and, for a signed-in person, inside the app. Students see their own standard's classes. */
const LiveSessionsListPage: React.FC = () => {
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<string>('all');
  const { user } = useAuth();

  useEffect(() => {
    const params: Record<string, string> = {};
    if (filter !== 'all') params.status = filter;
    if (user?.currentStandard && user.role === 'student') params.standard = String(user.currentStandard);
    let on = true;
    api.get('/live-sessions', { params }).then(r => { if (on) { setSessions(r.data.sessions || []); setFailed(false); } }).catch(() => { if (on) setFailed(true); }).finally(() => { if (on) setLoading(false); });
    return () => { on = false; };
  }, [filter, user]);

  const order: Record<string, number> = { live: 0, scheduled: 1, ended: 2, cancelled: 3 };
  const list = [...sessions].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));

  const content = (
    <>
      <PageHeader title="Live classes" description="Join live interactive classes with your teachers." />
      <div className="scroll-row border-b border-border-subtle mb-4" role="group" aria-label="Filter classes">
        {FILTERS.map(([val, label]) => (
          <button key={val} type="button" aria-pressed={filter === val} onClick={() => setFilter(val)}
            className={`flex-shrink-0 min-h-[44px] px-3 text-sm font-semibold whitespace-nowrap border-b-[3px] focus-visible:outline-offset-[-3px] ${filter === val ? 'border-brand-primary text-brand-primary' : 'border-transparent text-text-secondary hover:text-text-primary'}`}>{label}</button>
        ))}
      </div>
      {loading ? <SkeletonRows /> : failed ? <p role="alert" className="text-sm text-danger">The classes could not be loaded. Reload the page to try again.</p> : list.length === 0 ? (
        <EmptyRow icon={filter === 'all' ? Radio : Search} title={filter === 'live' ? 'No class is live right now' : filter === 'scheduled' ? 'No upcoming classes' : filter === 'ended' ? 'No finished classes' : 'No live classes right now'} text="Classes your teacher schedules will appear here." />
      ) : (
        <div className="row-list">
          {list.map(session => {
            const teacher = session.teacher as { name?: string } | undefined;
            const live = session.status === 'live';
            return (
              <article key={session._id} className={`p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${live ? 'bg-brand-soft/50' : ''}`}>
                <div className="flex gap-3 flex-1 min-w-0">
                  <span className={`row-icon ${live ? 'is-live' : ''}`} aria-hidden><Radio className="w-[1.125rem] h-[1.125rem]" /></span>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-heading font-semibold text-base text-text-primary break-words">{session.title}</h2>
                    <p className="text-sm text-text-secondary">{[teacher?.name, session.scheduledAt && new Date(session.scheduledAt).toLocaleString('en-IN', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })].filter(Boolean).join(', ')}</p>
                    {session.description && <p className="text-sm text-text-secondary line-clamp-2">{session.description}</p>}
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {live ? <span className="badge-live">Live now</span> : session.status === 'scheduled' ? <span className="badge-primary">Scheduled</span> : <span className="badge-neutral">Ended</span>}
                      <span className="badge-neutral">{session.subject}</span><span className="badge-neutral">Std {session.standard}</span>
                      {live && <span className="badge-neutral">{session.currentParticipants} in class</span>}
                    </div>
                  </div>
                </div>
                {session.status !== 'ended' && session.status !== 'cancelled' && (
                  <Link to={`/live/${session.sessionCode}`} className={`${live ? 'btn-primary' : 'btn-secondary'} w-full sm:w-auto`} aria-label={`${live ? 'Join class' : 'View class'}: ${session.title}`}>{live ? 'Join class' : 'View class'}</Link>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );

  if (user) {
    return (
      <div className="flex min-h-screen bg-page">
        <Sidebar />
        <main className="app-main"><div className="p-4 lg:px-8 lg:py-6 max-w-5xl mx-auto">{content}</div></main>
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

export default LiveSessionsListPage;
