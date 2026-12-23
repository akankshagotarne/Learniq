import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Pencil, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import Sidebar from '../../components/layout/Sidebar';
import { PageHeader, StatRow } from '../../components/ui/page';
import ExportToolbar from '../../components/admin/ExportToolbar';
import { Sheet } from '../../components/subscription/SubscriptionParts';
import { adminSpecialCoursesApi, formatInr, type AdminCourse, type AdminReportRow, type AdminStats } from '../../services/specialCourses';

/**
 * Admin › Special Course Management (January 2027 Special Courses).
 * Every number and list comes from the server: revenue counts verified successful payments only; the report is filtered and paged
 * on the server (and exported with the same filters). Changes are validated on the server.
 */
const istInput = (iso: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
};
const istStamp = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(iso)) : '—');
const STATUS_WORD: Record<string, string> = { created: 'Pending', paid: 'Paid', failed: 'Failed', refund_due: 'Refund due', refunded: 'Refunded', active: 'Active', cancelled: 'Cancelled' };
const STATUS_BADGE: Record<string, string> = { paid: 'badge-success', active: 'badge-success', created: 'badge-warning', refund_due: 'badge-warning', failed: 'badge-danger', cancelled: 'badge-danger', refunded: 'badge-neutral' };
const REG_WORD: Record<string, string> = { open: 'Registration open', not_open: 'Not open yet', closed: 'Registration closed', unavailable: 'Switched off' };

const EditSheet: React.FC<{ course: AdminCourse; onClose: () => void; onSaved: () => void }> = ({ course, onClose, onSaved }) => {
  const [f, setF] = useState({
    isAvailable: course.isAvailable, description: course.description, price: String(course.pricePaise / 100), mrp: String(course.mrpPaise / 100), offerLabel: course.offerLabelSetting || course.offerLabel || '',
    opens: istInput(course.registration.opensAt), closes: istInput(course.registration.closesAt),
    startDate: course.scheduleSetting.startDate, endDate: course.scheduleSetting.endDate, interviewDate: course.scheduleSetting.interviewDate,
    tests: course.scheduleSetting.tests.join(', '), lecturesA: course.scheduleSetting.lecturesA.join(', '), lecturesB: course.scheduleSetting.lecturesB.join(', '),
    urlA: '', urlB: '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }));
  const list = (v: string) => v.split(/[\s,]+/).filter(Boolean);
  const save = async () => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        isAvailable: f.isAvailable, description: f.description, price: Number(f.price), mrp: Number(f.mrp), offerLabel: f.offerLabel,
        registrationOpensAt: f.opens, registrationClosesAt: f.closes,
        schedule: { startDate: f.startDate, endDate: f.endDate, interviewDate: f.interviewDate, tests: list(f.tests), lecturesA: list(f.lecturesA), lecturesB: list(f.lecturesB) },
      };
      const urls: Record<string, string> = {};
      if (f.urlA.trim()) urls.A = f.urlA.trim();
      if (f.urlB.trim()) urls.B = f.urlB.trim();
      if (Object.keys(urls).length) body.groupUrls = urls;
      await adminSpecialCoursesApi.update(course.id, body);
      toast.success('Saved.'); onSaved(); onClose();
    } catch (e: any) { toast.error(e?.message || 'Could not save.'); } finally { setBusy(false); }
  };
  const resetUrl = async (g: 'A' | 'B') => {
    setBusy(true);
    try { await adminSpecialCoursesApi.update(course.id, { groupUrls: { [g]: '' } }); toast.success(`Group ${g} uses the server's configured link again.`); onSaved(); onClose(); } catch (e: any) { toast.error(e?.message || 'Could not reset.'); } finally { setBusy(false); }
  };
  const field = (label: string, el: React.ReactNode, hint?: string) => <label className="block"><span className="input-label">{label}</span>{el}{hint && <span className="block text-xs text-text-muted mt-1">{hint}</span>}</label>;
  return (
    <Sheet title={`Edit · ${course.shortTitle}`} onClose={onClose} locked={busy} testId="admin-special-edit">
      <div className="mt-3 space-y-3 text-sm">
        <label className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" checked={f.isAvailable} onChange={set('isAvailable')} /> <span className="font-semibold text-text-primary">Available for registration</span></label>
        {field('Description', <textarea className="input-field min-h-[96px]" value={f.description} onChange={set('description')} maxLength={600} />)}
        <div className="grid grid-cols-2 gap-2">
          {field('Selling price (₹)', <input className="input-field" inputMode="decimal" value={f.price} onChange={set('price')} />)}
          {field('Original price / MRP (₹)', <input className="input-field" inputMode="decimal" value={f.mrp} onChange={set('mrp')} />)}
        </div>
        {field('Offer label', <input className="input-field" value={f.offerLabel} onChange={set('offerLabel')} maxLength={40} />, 'Shown only when the MRP is higher than the price.')}
        <div className="grid sm:grid-cols-2 gap-2">
          {field('Registration opens (IST)', <input type="datetime-local" className="input-field" value={f.opens} onChange={set('opens')} />)}
          {field('Registration closes (IST)', <input type="datetime-local" className="input-field" value={f.closes} onChange={set('closes')} />, 'Closes at the end of this minute (…:59 seconds).')}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {field('Start', <input type="date" className="input-field" value={f.startDate} onChange={set('startDate')} />)}
          {field('End', <input type="date" className="input-field" value={f.endDate} onChange={set('endDate')} />)}
          {field('Interview', <input type="date" className="input-field" value={f.interviewDate} onChange={set('interviewDate')} />)}
        </div>
        {field('Test dates (2)', <input className="input-field" value={f.tests} onChange={set('tests')} />, 'YYYY-MM-DD, comma separated.')}
        {field('Group A lectures (6)', <input className="input-field" value={f.lecturesA} onChange={set('lecturesA')} />)}
        {field('Group B lectures (6)', <input className="input-field" value={f.lecturesB} onChange={set('lecturesB')} />)}
        <div className="rounded-xl border border-border-subtle p-3 space-y-2">
          <p className="font-semibold text-text-primary">WhatsApp group links</p>
          <p className="text-xs text-text-secondary">Only enrolled, paid students of each group ever receive these. Leave a box empty to keep the current link.</p>
          {(['A', 'B'] as const).map((g) => (
            <div key={g} className="space-y-1">
              {field(`Group ${g}: ${course.groupNames[g]}`, <input className="input-field" placeholder="https://chat.whatsapp.com/…" value={g === 'A' ? f.urlA : f.urlB} onChange={set(g === 'A' ? 'urlA' : 'urlB')} autoComplete="off" />,
                course.groupUrlSource[g] === 'missing' ? 'No link is configured yet.' : `Current: ${course.groupUrls[g]} (${course.groupUrlSource[g] === 'admin' ? 'set here' : 'server setting'})`)}
              {course.groupUrlSource[g] === 'admin' && <button type="button" onClick={() => void resetUrl(g)} disabled={busy} className="text-xs font-semibold text-brand-primary hover:underline">Use the server setting again</button>}
            </div>
          ))}
        </div>
        <button type="button" onClick={() => void save()} disabled={busy} className="btn-primary w-full py-3 rounded-xl font-semibold inline-flex items-center justify-center gap-2">{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Save changes</button>
      </div>
    </Sheet>
  );
};

const StandardSheet: React.FC<{ row: AdminReportRow; onClose: () => void; onSaved: () => void }> = ({ row, onClose, onSaved }) => {
  const [std, setStd] = useState(String(row.standard));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await adminSpecialCoursesApi.correctStandard(row.id, Number(std), reason); toast.success(`Now Std ${r.enrollment.standard} · Group ${r.enrollment.group}.`); onSaved(); onClose(); } catch (e: any) { toast.error(e?.message || 'Could not change the standard.'); } finally { setBusy(false); }
  };
  return (
    <Sheet title="Correct standard" onClose={onClose} locked={busy} testId="admin-special-standard">
      <p className="mt-2 text-sm text-text-secondary">{row.name} · {row.courseTitle}. The WhatsApp group follows the standard (Std 1–4 → Group A, Std 5–9 → Group B).</p>
      <div className="mt-3 space-y-3 text-sm">
        <label className="block"><span className="input-label">Standard</span>
          <select className="input-field" value={std} onChange={(e) => setStd(e.target.value)}>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>Std {n} · Group {n <= 4 ? 'A' : 'B'}</option>)}</select>
        </label>
        <label className="block"><span className="input-label">Reason (optional)</span><input className="input-field" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></label>
        <button type="button" onClick={() => void save()} disabled={busy || Number(std) === row.standard} className="btn-primary w-full py-3 rounded-xl font-semibold">Save</button>
      </div>
    </Sheet>
  );
};

const CourseSummary: React.FC<{ course: AdminCourse; stats: AdminStats; onEdit: () => void }> = ({ course, stats, onEdit }) => (
  <article className="rounded-2xl border border-border-subtle bg-surface p-4 space-y-3" data-testid={`admin-course-${course.id}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="font-heading font-semibold text-lg text-text-primary break-words">{course.title}</h2>
        <p className="text-sm text-text-secondary">{course.datesText} · {formatInr(course.price)}{course.discount > 0 ? ` (MRP ${formatInr(course.mrp)})` : ''} · closes {course.registration.closesText}</p>
      </div>
      <div className="flex items-center gap-2">
        <span className={course.registration.state === 'open' ? 'badge-success' : course.registration.state === 'unavailable' ? 'badge-danger' : 'badge-neutral'}>{REG_WORD[course.registration.state]}</span>
        <button type="button" onClick={onEdit} className="btn-secondary inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl text-sm font-semibold"><Pencil className="w-4 h-4" aria-hidden /> Edit</button>
      </div>
    </div>
    <StatRow items={[
      { label: 'Enrolments', value: stats.enrollments, hint: `Group A ${stats.groupA} · Group B ${stats.groupB}` },
      { label: 'Revenue (verified)', value: formatInr(stats.revenue), hint: `${stats.payments.successful} successful payment${stats.payments.successful === 1 ? '' : 's'}` },
      { label: 'Pending / failed', value: `${stats.payments.pending} / ${stats.payments.failed}`, hint: 'never counted as revenue' },
      { label: 'Refund due', value: stats.payments.refundDue, hint: stats.refundDueAmount ? formatInr(stats.refundDueAmount) : 'none' },
    ]} />
    {(['A', 'B'] as const).some((g) => course.groupUrlSource[g] === 'missing') && (
      <p className="rounded-xl border border-warning/50 bg-warning-soft p-3 text-sm text-text-primary flex items-start gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 text-warning shrink-0" aria-hidden />
        WhatsApp link missing for {(['A', 'B'] as const).filter((g) => course.groupUrlSource[g] === 'missing').map((g) => `Group ${g}`).join(' and ')}. Enrolled students cannot join until it is set (Edit).</p>
    )}
    <p className="text-xs text-text-muted">Groups: A = {course.groupNames.A} · B = {course.groupNames.B}. Group link shown to {stats.groupLinksOpened} student{stats.groupLinksOpened === 1 ? '' : 's'} (this does not prove they joined the group).</p>
  </article>
);

const AdminSpecialCourses: React.FC = () => {
  const [summary, setSummary] = useState<{ course: AdminCourse; stats: AdminStats }[] | null>(null);
  const [editing, setEditing] = useState<AdminCourse | null>(null);
  const [view, setView] = useState<'enrollments' | 'payments'>('enrollments');
  const [filters, setFilters] = useState({ course: '', standard: '', group: '', status: '', search: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [report, setReport] = useState<{ items: AdminReportRow[]; pagination: { page: number; pages: number; total: number } } | null>(null);
  const [loading, setLoading] = useState(false);
  const [fixing, setFixing] = useState<AdminReportRow | null>(null);

  const loadSummary = useCallback(async () => { try { setSummary((await adminSpecialCoursesApi.summary()).courses); } catch (e: any) { toast.error(e?.message || 'Could not load.'); } }, []);
  const params = useMemo(() => ({ view, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) }), [view, filters]);
  const loadReport = useCallback(async () => {
    setLoading(true);
    try { setReport(await adminSpecialCoursesApi.report({ ...params, page, limit: 20 })); } catch (e: any) { toast.error(e?.message || 'Could not load the report.'); } finally { setLoading(false); }
  }, [params, page]);
  useEffect(() => { void loadSummary(); }, [loadSummary]);
  useEffect(() => { const t = setTimeout(() => { void loadReport(); }, 250); return () => clearTimeout(t); }, [loadReport]);
  useEffect(() => { document.title = 'Special Courses · Admin · LearnIQ'; }, []);
  const setFilter = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setFilters((s) => ({ ...s, [k]: e.target.value })); setPage(1); };
  const refresh = () => { void loadSummary(); void loadReport(); };
  const markRefunded = async (r: AdminReportRow) => {
    if (!window.confirm(`Mark ${formatInr(r.amount)} from ${r.name} as refunded? Do this only after refunding it in the Razorpay dashboard.`)) return;
    try { await adminSpecialCoursesApi.markRefunded(r.id); toast.success('Marked refunded.'); refresh(); } catch (e: any) { toast.error(e?.message || 'Could not update.'); }
  };
  const statuses = view === 'payments' ? ['created', 'paid', 'failed', 'refund_due', 'refunded'] : ['active', 'cancelled'];

  return (
    <div className="flex min-h-screen bg-page transition-colors">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-6xl mx-auto space-y-4" data-testid="admin-special-courses">
          <PageHeader title="Special Course Management" description="January 2027 2-Week Courses: one-time purchases, enrolments and WhatsApp groups." />
          {!summary ? <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-brand-primary" aria-label="Loading" /></div>
            : <div className="grid gap-3 xl:grid-cols-2">{summary.map((s) => <CourseSummary key={s.course.id} course={s.course} stats={s.stats} onEdit={() => setEditing(s.course)} />)}</div>}

          <section className="rounded-2xl border border-border-subtle bg-surface p-4 space-y-3" aria-label="Report">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-border-subtle p-1" role="group" aria-label="Report">
                {(['enrollments', 'payments'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); setFilters((s) => ({ ...s, status: '' })); setPage(1); }} className={`px-3 min-h-[36px] rounded-lg text-sm font-semibold ${view === v ? 'bg-brand-primary text-white' : 'text-text-secondary'}`}>{v === 'enrollments' ? 'Enrolments' : 'Payments'}</button>)}
              </div>
              <ExportToolbar section={view === 'payments' ? 'special-course-payments' : 'special-course-enrollments'} params={Object.fromEntries(Object.entries(filters).filter(([, v]) => v))} disabled={loading} scopeLabel={`${view} matching the current filters`} className="sm:ml-auto" />
            </div>
            <div className="grid gap-2 grid-cols-2 md:grid-cols-4 lg:grid-cols-7">
              <label className="col-span-2 relative"><span className="sr-only">Search</span><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden /><input className="input-field pl-9" placeholder="Name, email, phone, payment ID" value={filters.search} onChange={setFilter('search')} /></label>
              <select className="input-field" aria-label="Course" value={filters.course} onChange={setFilter('course')}><option value="">All courses</option>{(summary || []).map((s) => <option key={s.course.id} value={s.course.id}>{s.course.shortTitle}</option>)}</select>
              <select className="input-field" aria-label="Standard" value={filters.standard} onChange={setFilter('standard')}><option value="">All standards</option>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>Std {n}</option>)}</select>
              <select className="input-field" aria-label="Status" value={filters.status} onChange={setFilter('status')}><option value="">All statuses</option>{statuses.map((s) => <option key={s} value={s}>{STATUS_WORD[s]}</option>)}</select>
              <label><span className="sr-only">From</span><input type="date" className="input-field" aria-label="From date" value={filters.from} onChange={setFilter('from')} /></label>
              <label><span className="sr-only">To</span><input type="date" className="input-field" aria-label="To date" value={filters.to} onChange={setFilter('to')} /></label>
            </div>
            {!report ? null : report.items.length === 0 ? <p className="text-sm text-text-secondary py-4">No {view} match these filters.</p> : (
              <div className="row-list" data-testid="admin-special-report">
                {report.items.map((r) => (
                  <div key={r.id} className="p-3 flex flex-col md:flex-row md:items-center gap-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-text-primary break-words">{r.name} <span className="font-normal text-text-secondary">· {r.email || '—'}{r.phone ? ` · ${r.phone}` : ''}</span></p>
                      <p className="text-text-secondary break-words">{r.courseTitle} · Std {r.standard} · Group {r.group} · {formatInr(r.amount)} · {istStamp(r.date)}{r.razorpayPaymentId ? ` · ${r.razorpayPaymentId}` : ''}{r.receiptNumber ? ` · ${r.receiptNumber}` : ''}</p>
                      {(r.refundReason || r.failureReason) && <p className="text-xs text-text-muted">{r.refundReason === 'LATE_PAYMENT' ? 'Paid after registration closed' : r.refundReason === 'ALREADY_ENROLLED' ? 'Extra payment - already enrolled' : r.failureReason}</p>}
                      {view === 'enrollments' && <p className="text-xs text-text-muted">{r.groupLinkOpenedAt ? `Group link shown to the student ${istStamp(r.groupLinkOpenedAt)}` : 'Group link not shown to the student yet'}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={STATUS_BADGE[r.status] || 'badge-neutral'}>{STATUS_WORD[r.status] || r.status}</span>
                      {view === 'enrollments' && <button type="button" onClick={() => setFixing(r)} className="text-xs font-semibold text-brand-primary hover:underline min-h-[36px]">Correct standard</button>}
                      {view === 'payments' && r.status === 'refund_due' && <button type="button" onClick={() => void markRefunded(r)} className="text-xs font-semibold text-brand-primary hover:underline min-h-[36px]">Mark refunded</button>}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {report && report.pagination.pages > 1 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-text-secondary">{report.pagination.total} records · page {report.pagination.page} of {report.pagination.pages}</span>
                <div className="flex gap-2">
                  <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="btn-secondary px-3 min-h-[40px] rounded-xl">Previous</button>
                  <button type="button" disabled={page >= report.pagination.pages} onClick={() => setPage((p) => p + 1)} className="btn-secondary px-3 min-h-[40px] rounded-xl">Next</button>
                </div>
              </div>
            )}
            {report && report.pagination.pages <= 1 && <p className="text-xs text-text-muted">{report.pagination.total} record{report.pagination.total === 1 ? '' : 's'}</p>}
          </section>
        </div>
      </main>
      {editing && <EditSheet course={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      {fixing && <StandardSheet row={fixing} onClose={() => setFixing(null)} onSaved={refresh} />}
    </div>
  );
};

export default AdminSpecialCourses;
