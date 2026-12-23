import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CheckCircle, LifeBuoy, Plus, Radio, Trophy, UserCheck, Users, UserX } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import { EmptyRow, PageHeader, RowLink, Section, SkeletonRows, StatRow } from '../../components/ui/page';
import api from '../../services/api';
import { eventsApi, type OlympiadEventRow } from '../../services/olympiadEvents';
import { COURSES_ENABLED } from '../../constants/features';
import { standardShortLabel } from '../../constants/standards';
import { avatarSrc } from '../../utils/avatar';

const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const axis = { fill: 'rgb(var(--c-ink-3))', fontSize: 12 };
const EVENT_STATUS: Record<string, [string, string]> = {
  live: ['Live now', 'badge-live'], registration_open: ['Registration open', 'badge-success'], upcoming: ['Upcoming', 'badge-primary'], registration_closed: ['Registration closed', 'badge-neutral'], draft: ['Draft', 'badge-neutral'],
};

/** Admin home. Every figure comes from the server (GET /admin/stats and the lists behind each page); nothing is estimated in the browser. */
const AdminDashboard: React.FC = () => {
  const [stats, setStats] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pendingTeachers, setPendingTeachers] = useState<any[]>([]);
  const [events, setEvents] = useState<OlympiadEventRow[]>([]);
  const [liveNow, setLiveNow] = useState(0);
  const [openTickets, setOpenTickets] = useState(0);

  useEffect(() => {
    let on = true;
    Promise.allSettled([
      api.get('/admin/stats').then(r => { if (on) setStats(r.data.stats); }).catch(() => { if (on) setFailed(true); }),
      api.get('/admin/users?role=teacher').then(r => { if (on) setPendingTeachers(r.data.users?.filter((t: any) => !t.isApproved) || []); }),
      eventsApi.list({}).then(r => { if (on) setEvents((r.events || []).filter(e => e.status in EVENT_STATUS).sort((a, b) => new Date(a.examDate).getTime() - new Date(b.examDate).getTime())); }),
      api.get('/admin/live-classes', { params: { status: 'live', limit: 100 } }).then(r => { if (on) setLiveNow((r.data.classes || []).filter((c: any) => c.status === 'live' && !c.stale).length); }),
      api.get('/admin/support/tickets', { params: { status: 'open' } }).then(r => { if (on) setOpenTickets((r.data.tickets || []).length); }),
    ]).finally(() => { if (on) setLoading(false); });
    return () => { on = false; };
  }, []);

  const approveTeacher = async (id: string, approve: boolean) => {
    try {
      await api.put(`/admin/users/${id}`, { isApproved: approve });
      setPendingTeachers(prev => prev.filter(t => t._id !== id));
      toast.success(approve ? 'Teacher approved!' : 'Teacher rejected');
    } catch { toast.error('Failed to update.'); }
  };

  const show = (v: React.ReactNode) => (loading ? '…' : stats ? v : '–');
  const sub = stats?.paymentStats?.bySource?.subscription;
  // verified revenue per month (rupees), from the same server-side calculation as the Payments page
  const revenueData: { month: string; revenue: number }[] = (stats?.revenueTrend || []).map((p: { month: string; revenue: number }) => ({ month: p.month, revenue: p.revenue }));

  return (
    <div className="flex min-h-screen bg-page">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-7xl mx-auto">
          <PageHeader title="Dashboard" description={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
            actions={<Link to="/admin/olympiad/exam-management" className="btn-primary"><Plus className="w-4 h-4" aria-hidden /> Manage events</Link>} />
          {failed && <p role="alert" className="mb-3 text-sm text-danger">The totals could not be loaded. Reload the page to try again.</p>}

          <StatRow items={[
            { label: 'Students', value: show(Number(stats?.students || 0).toLocaleString('en-IN')), to: '/admin/students' },
            { label: 'Teachers', value: show(stats?.teachers || 0), to: '/admin/teachers' },
            { label: 'Total revenue', value: show(inr(stats?.totalRevenue)), to: '/admin/payments', hint: stats ? `${stats.payments || 0} completed payments` : undefined },
            sub ? { label: 'Subscription revenue', value: show(inr(sub.revenue)), to: '/admin/payments?type=subscription', hint: `${sub.completedCount || 0} payments, auto-renew on: ${sub.activeAutoRenewals ?? 0}` } : { label: 'Live classes held', value: show(stats?.sessions || 0), to: '/admin/live' },
          ]} />
          {COURSES_ENABLED && <StatRow className="mt-2.5" items={[{ label: 'Courses', value: show(stats?.courses || 0), to: '/admin/courses' }, { label: 'Lectures', value: show(stats?.lectures || 0) }]} />}

          <div className="lg:grid lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-9">
            <div className="min-w-0">
              <Section title="Needs attention">
                {loading ? <SkeletonRows /> : pendingTeachers.length + openTickets + liveNow === 0 ? <EmptyRow icon={CheckCircle} title="Nothing needs attention" text="Teacher approvals and support requests appear here." /> : (
                  <div className="row-list">
                    {liveNow > 0 && <RowLink to="/admin/live" icon={Radio} live title={`${liveNow} live ${liveNow === 1 ? 'class' : 'classes'} right now`} detail="Open live classes" />}
                    {pendingTeachers.slice(0, 4).map(t => (
                      <div key={t._id} className="list-row flex-wrap" data-testid="pending-teacher">
                        <img src={avatarSrc(t.name, t.avatar, 40)} alt="" className="w-9 h-9 rounded-full object-cover flex-shrink-0" />
                        <span className="flex-1 min-w-[10rem]"><span className="block text-[0.9375rem] font-semibold break-words">Approve {t.name}</span><span className="block text-sm text-text-secondary [overflow-wrap:anywhere]">New teacher, {t.email}</span></span>
                        <span className="flex gap-2">
                          <button type="button" onClick={() => approveTeacher(t._id, true)} className="btn-primary"><UserCheck className="w-4 h-4" aria-hidden /> Approve</button>
                          <button type="button" onClick={() => approveTeacher(t._id, false)} className="btn-danger"><UserX className="w-4 h-4" aria-hidden /> Reject</button>
                        </span>
                      </div>
                    ))}
                    {pendingTeachers.length > 4 && <RowLink to="/admin/teachers" icon={UserCheck} title={`${pendingTeachers.length - 4} more teachers waiting for approval`} detail="Open teachers" />}
                    {openTickets > 0 && <RowLink to="/admin/support" icon={LifeBuoy} title={`${openTickets} open support ${openTickets === 1 ? 'request' : 'requests'}`} detail="Reply to students and teachers" />}
                  </div>
                )}
              </Section>

              <Section title="Revenue, last 6 months" linkTo="/admin/payments" linkLabel="Open payments">
                <div className="card-soft p-4">
                  {revenueData.length === 0 ? <p className="text-sm text-text-secondary py-4">{loading ? 'Loading…' : 'No verified payments in this period.'}</p> : (
                    <ResponsiveContainer width="100%" height={210}>
                      <BarChart data={revenueData} margin={{ left: -12, right: 4, top: 6 }}>
                        <CartesianGrid vertical={false} stroke="rgb(var(--c-line))" />
                        <XAxis dataKey="month" tick={axis} axisLine={false} tickLine={false} />
                        <YAxis tick={axis} axisLine={false} tickLine={false} />
                        <Tooltip cursor={{ fill: 'rgb(var(--c-brand-soft))' }} contentStyle={{ background: 'rgb(var(--c-surface))', border: '1px solid rgb(var(--c-line))', borderRadius: 10, color: 'rgb(var(--c-ink))', fontSize: 13 }} formatter={v => [inr(Number(v)), 'Revenue']} />
                        <Bar dataKey="revenue" fill="rgb(var(--c-brand-fill))" radius={[4, 4, 0, 0]} maxBarSize={44} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </Section>
            </div>

            <div className="min-w-0">
              <Section title="Olympiad events" linkTo="/admin/olympiad/exam-management">
                {loading ? <SkeletonRows rows={2} /> : events.length === 0 ? <EmptyRow icon={Trophy} title="No upcoming events" text="Create an event to start registration." /> : (
                  <div className="row-list">
                    {events.slice(0, 4).map(e => <RowLink key={e._id} to="/admin/olympiad/exam-management" icon={Trophy} title={e.name} detail={`${e.examDateIST}, ${e.interviewEnabled === false ? 'Exam Only' : 'Exam + Interview'}`} right={<span className={EVENT_STATUS[e.status][1]}>{EVENT_STATUS[e.status][0]}</span>} />)}
                  </div>
                )}
              </Section>
              <Section title="New students" linkTo="/admin/students">
                {loading ? <SkeletonRows rows={2} /> : !stats?.recentStudents?.length ? <EmptyRow icon={Users} title="No students yet" text="They appear here when they register." /> : (
                  <div className="row-list">
                    {stats.recentStudents.map((s: any) => (
                      <RowLink key={s._id} to={`/admin/students/${s._id}`} icon={Users} title={s.name} detail={`${standardShortLabel(s.currentStandard, 'No standard')}, joined ${new Date(s.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`} />
                    ))}
                  </div>
                )}
              </Section>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default AdminDashboard;
