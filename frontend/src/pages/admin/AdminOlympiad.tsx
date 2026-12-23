import React, { useCallback, useEffect, useState } from 'react';
import ProctoringSettings, { policyPayload } from '../../proctoring/ProctoringSettings';
import { ProctoringBadges, ProctoringReviewDialog } from '../../proctoring/ProctoringReview';
import { proctoringApi, errorMessage as proctoringError } from '../../proctoring/api';
import { DEFAULT_PROCTORING_POLICY, ProctoringPolicy } from '../../proctoring/types';
import toast from 'react-hot-toast';
import { RefreshCw } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import ExportToolbar from '../../components/admin/ExportToolbar';
import EventSelector from '../../components/olympiad/EventSelector';
import { useOlympiadEvent } from '../../hooks/useOlympiadEvent';
import AdminCertificatesPanel from '../../components/olympiad/AdminCertificatesPanel';
import { olympiadApi, olympiadErrorMessage, CreditUnlockRow } from '../../services/olympiad';
import { OlympiadAdminStats, OlympiadExam, OlympiadPaymentSummary } from '../../types/olympiad';
import { formatDuration, formatISTDateTime, formatISTRange, formatRupees } from '../../utils/olympiadFormat';

type AdminExam = OlympiadExam & { stats: OlympiadAdminStats; isPublished?: boolean; resultsPublishedAt?: string | null };

/** Dropdown value for the combined view of every standard's payments. */
const ALL = 'all';

const payStyle: Record<string, string> = {
  SUCCESS: 'bg-success-soft text-success',
  PENDING: 'bg-warning-soft text-warning',
  FAILED: 'bg-danger-soft text-danger',
  REFUNDED: 'bg-surface-alt text-text-secondary',
  UNCONFIRMED: 'bg-brand-soft text-brand-primary',
};

/** UNCONFIRMED = kept for audit, not matched to a captured LIVE Razorpay payment (never revenue) */
const payLabel = (status: string) => (status === 'UNCONFIRMED' ? 'Not confirmed' : status);

const windowLabel: Record<string, string> = { upcoming: 'Upcoming', open: 'Open', closed: 'Closed' };

const AdminOlympiad: React.FC = () => {
  const ev = useOlympiadEvent();
  const eventId = ev.eventId;
  const [exams, setExams] = useState<AdminExam[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [attempts, setAttempts] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [creditUnlocks, setCreditUnlocks] = useState<CreditUnlockRow[]>([]);
  const componentLabel = (c?: string) => (c === 'EXAM' ? 'Exam' : c === 'INTERVIEW' ? 'Interview' : 'Package (legacy ₹20)');
  const [summary, setSummary] = useState<OlympiadPaymentSummary | null>(null);
  const [detailError, setDetailError] = useState(false);
  // 'active' = normal list; 'history' = every record incl. Not confirmed / archived (kept for audit, never revenue)
  const [view, setView] = useState<'active' | 'history'>('active');
  const [historyCount, setHistoryCount] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [tab, setTab] = useState<'results' | 'payments' | 'certificates'>('results');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [reviewSession, setReviewSession] = useState<string | null>(null);
  const [proctorDraft, setProctorDraft] = useState<ProctoringPolicy | null>(null);
  const [proctorOpen, setProctorOpen] = useState(false);
  const [proctorSaving, setProctorSaving] = useState(false);

  const loadExams = useCallback(async () => {
    if (ev.loading) return;
    setLoading(true);
    try {
      const list = await olympiadApi.adminExams(eventId || undefined);
      setExams(list);
      // default to All Standards so no standard's payments are hidden behind the first exam in the list
      setSelectedId(prev => (prev && (prev === ALL || list.some(e => e._id === prev)) ? prev : ALL));
    } catch (err: any) {
      toast.error(olympiadErrorMessage(err, 'Failed to load Olympiad exams.'));
    } finally {
      setLoading(false);
    }
  }, [eventId, ev.loading]);

  useEffect(() => { void loadExams(); }, [loadExams]);

  const createExam = async () => {
    setSeeding(true);
    try {
      await olympiadApi.adminSeed();
      toast.success('Olympiad exams created.');
      await loadExams();
    } catch (err: any) {
      toast.error(olympiadErrorMessage(err, 'Could not create the Olympiad exams.'));
    } finally {
      setSeeding(false);
    }
  };

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false; // ignore a slow response for a previously selected exam
    // Clear whatever the previous selection loaded, so a failed / 404 request can never leave another exam's records on screen
    setAttempts([]);
    setPayments([]); setCreditUnlocks([]);
    setSummary(null);
    setHistoryCount(0);
    setDetailError(false);
    setDetailLoading(true);
    const request = selectedId === ALL
      ? olympiadApi.adminAllPayments('all', view, eventId || undefined).then(({ payments: p, summary: sum, creditUnlocks: cu }) => { if (!cancelled) { setPayments(p); setCreditUnlocks(cu); setSummary(sum); setHistoryCount(sum?.historyCount || 0); } })
      : Promise.all([olympiadApi.adminAttempts(selectedId), olympiadApi.adminPayments(selectedId, view)])
        .then(([a, p]) => { if (!cancelled) { setAttempts(a); setPayments(p.payments); setHistoryCount(p.historyCount); } });
    request
      .catch(err => {
        if (cancelled) return;
        setDetailError(true);
        toast.error(olympiadErrorMessage(err, 'Failed to load details.'));
      })
      .finally(() => { if (!cancelled) setDetailLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, reloadKey, view, eventId]);

  const isAll = selectedId === ALL;
  const exam = isAll ? undefined : exams.find(e => e._id === selectedId);
  const s = exam?.stats;
  const activeTab = isAll && tab !== 'certificates' ? 'payments' : tab; // results are per exam; All Standards combines payments (and certificates)

  const cards = s ? [
    { label: 'Registrations', value: s.totalRegistrations },
    { label: 'Revenue', value: formatRupees(s.revenue) },
    { label: 'Payments Succeeded', value: s.successfulPayments },
    { label: 'Payments Failed', value: s.failedPayments },
    { label: 'Attempts', value: s.totalAttempts },
    { label: 'Completed', value: s.completedAttempts },
    { label: 'Average Score', value: `${s.averageScore}/${exam!.totalMarks}` },
    { label: 'Highest Score', value: s.highestScore },
    { label: 'Lowest Score', value: s.lowestScore },
    { label: 'In Progress', value: s.inProgressAttempts },
  ] : summary ? [
    { label: 'Revenue', value: formatRupees(summary.revenue) },
    { label: 'Payments Succeeded', value: summary.successfulPayments },
    { label: 'Payments Pending', value: summary.pendingPayments },
    { label: 'Payments Failed', value: summary.failedPayments },
  ] : [];

  return (
    <div className="flex min-h-screen bg-page">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-7xl mx-auto">
          <div className="mb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h1 className="page-title">Olympiad Exams</h1>
              <p className="text-text-secondary text-sm mt-0.5">Registrations, payments, attempts and results</p>
            </div>
            <button onClick={() => { void loadExams(); setReloadKey(k => k + 1); }} className="btn-secondary self-start disabled:opacity-60">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          <div className="mb-5 max-w-md"><EventSelector value={eventId} options={ev.options} onChange={ev.setEvent} loading={ev.loading} error={ev.error} /></div>

          {loading ? (
            <div className="card-soft h-40 rounded-2xl animate-pulse bg-surface-alt" />
          ) : exams.length === 0 ? (
            <div className="card-soft p-10 text-center text-sm text-text-secondary">
              <p className="mb-4">{eventId ? 'This Olympiad event has no exams.' : 'No Olympiad exams exist in the database yet.'}</p>
              {!eventId && <button
                onClick={() => void createExam()}
                disabled={seeding}
                className="btn-primary text-xs py-2.5 px-5 rounded-xl font-bold disabled:opacity-60"
              >
                {seeding ? 'Creating…' : 'Create Olympiad Exams (Std 1–10)'}
              </button>}
            </div>
          ) : (
            <>
              <select
                value={selectedId}
                onChange={e => setSelectedId(e.target.value)}
                aria-label="Select standard"
                className="mb-4 px-3 py-2 bg-surface border border-border-subtle rounded-xl text-sm text-text-primary"
              >
                <option value={ALL}>All Standards</option>
                {exams.map(e => (
                  <option key={e._id} value={e._id}>
                    Standard {e.standard} — {e.title}{e.isPublished === false ? ' (unpublished)' : ''}
                  </option>
                ))}
              </select>

              {exam && (
                <div className="mb-4 p-3 rounded-xl border border-border-subtle bg-surface-alt flex flex-wrap items-center justify-between gap-3" data-testid="results-publication">
                  <p className="text-sm text-text-primary">
                    <b>Student test results:</b>{' '}
                    {exam.resultsPublishedAt ? <span className="text-success">Published {formatISTDateTime(exam.resultsPublishedAt)}</span> : <span className="text-warning">Hidden — students see a completion message only</span>}
                  </p>
                  <button
                    type="button"
                    data-testid="toggle-results"
                    onClick={async () => {
                      const publish = !exam.resultsPublishedAt;
                      if (publish && !window.confirm(`Publish the test results of Standard ${exam.standard} to every student who submitted it? Students will see their marks, answers and certificates.`)) return;
                      try { await olympiadApi.adminSetResults(exam._id, publish); toast.success(publish ? 'Results published.' : 'Results withdrawn.'); await loadExams(); } catch (err: any) { toast.error(olympiadErrorMessage(err, 'Could not change result publication.')); }
                    }}
                    className="min-h-[44px] px-4 rounded-xl text-xs font-bold border border-border-subtle bg-surface text-text-primary"
                  >
                    {exam.resultsPublishedAt ? 'Withdraw results' : 'Publish results to students'}
                  </button>
                </div>
              )}

              {/* Exam info */}
              {exam && (
              <div className="card-soft rounded-2xl p-5 mb-6">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <h2 className="font-heading font-bold text-lg text-text-primary">{exam.title}</h2>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-brand-soft text-brand-primary">{windowLabel[exam.window] || exam.window}</span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-text-secondary">
                  <p><span className="text-text-muted block">Standard</span><b className="text-text-primary">{exam.standard}</b></p>
                  <p><span className="text-text-muted block">Conducted by</span><b className="text-text-primary">{exam.conductedBy}</b></p>
                  <p><span className="text-text-muted block">Questions / Marks</span><b className="text-text-primary">{exam.totalQuestions} / {exam.totalMarks}</b></p>
                  <p><span className="text-text-muted block">Duration / Fee</span><b className="text-text-primary">{exam.durationMinutes} min / {formatRupees(exam.fee)}</b></p>
                  <p className="col-span-2"><span className="text-text-muted block">Window (IST)</span><b className="text-text-primary">{formatISTRange(exam.startDate, exam.endDate)}</b></p>
                </div>
                <div className="mt-4 border-t border-border-subtle pt-3">
                  <button type="button" className="text-xs font-semibold text-brand-primary" aria-expanded={proctorOpen} data-testid="olympiad-proctoring-toggle"
                    onClick={() => { setProctorOpen(o => !o); setProctorDraft({ ...DEFAULT_PROCTORING_POLICY, ...((exam as any).proctoring || {}) }); }}>
                    Online proctoring: {(exam as any).proctoring?.enabled ? 'On' : 'Off'} · {proctorOpen ? 'Hide settings' : 'Edit settings'}
                  </button>
                  {proctorOpen && proctorDraft && (
                    <div className="mt-3 space-y-3">
                      <ProctoringSettings value={proctorDraft} onChange={setProctorDraft} />
                      <button type="button" disabled={proctorSaving} className="btn-primary text-xs px-4 py-2 disabled:opacity-50"
                        onClick={async () => {
                          setProctorSaving(true);
                          try {
                            const saved = await proctoringApi.updateOlympiadPolicy(exam._id, policyPayload(proctorDraft) || {});
                            setExams(prev => prev.map(e => (e._id === exam._id ? ({ ...e, proctoring: saved } as AdminExam) : e)));
                            toast.success('Proctoring settings saved. They apply to attempts started from now on.');
                          } catch (err) { toast.error(proctoringError(err, 'Could not save the proctoring settings.')); } finally { setProctorSaving(false); }
                        }}>{proctorSaving ? 'Saving…' : 'Save proctoring settings'}</button>
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* Stats */}
              <div className={`grid grid-cols-2 gap-4 mb-6 ${isAll ? 'md:grid-cols-4' : 'md:grid-cols-3 lg:grid-cols-5'}`}>
                {cards.map(({ label, value }) => (
                  <div key={label} className="card-soft px-3.5 py-3"><p className="text-sm text-text-secondary leading-tight">{label}</p><p className="font-heading text-[1.375rem] leading-snug font-semibold text-text-primary break-words">{value}</p></div>
                ))}
              </div>

              {/* Active list vs Payment History (audit) */}
              {activeTab === 'payments' && (view === 'history' ? (
                <p className="text-text-secondary text-xs -mt-2 mb-4">
                  <b>Payment History</b> — every record, including <b>Not confirmed</b> and archived ones. They are kept for audit and are never counted in revenue.{' '}
                  <button onClick={() => setView('active')} className="underline font-semibold text-brand-primary">Back to active payments</button>
                </p>
              ) : historyCount > 0 && (
                <p className="text-text-secondary text-xs -mt-2 mb-4">
                  {historyCount} older record{historyCount === 1 ? ' is' : 's are'} hidden from this list (<b>Not confirmed</b> / archived). They are kept for audit and are not counted in revenue.{' '}
                  <button onClick={() => setView('history')} className="inline-flex items-center min-h-[36px] underline font-semibold text-brand-primary">View Payment History</button>
                </p>
              ))}

              {/* Tabs + downloads (Results and Payments are student lists; Certificates has its own toolbar) */}
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex bg-surface-alt p-1 rounded-xl border border-border-subtle self-start w-fit">
                {(isAll ? (['payments', 'certificates'] as const) : (['results', 'payments', 'certificates'] as const)).map(t => (
                  <button
                    key={t}
                    onClick={() => setTab(t)}
                    className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${activeTab === t ? 'bg-brand-primary text-white' : 'text-text-secondary hover:text-text-primary'}`}
                  >
                    {t === 'results' ? `Results (${attempts.length})` : t === 'payments' ? `Payments (${payments.length})` : 'Certificates'}
                  </button>
                ))}
              </div>
              {activeTab === 'results' && !isAll && (
                <ExportToolbar section="olympiad-results" params={{ exam: selectedId }} disabled={detailLoading || detailError} scopeLabel={`results of ${exam?.title || 'this exam'}`} />
              )}
              {activeTab === 'payments' && (
                <ExportToolbar section="olympiad-payments" params={{ exam: isAll ? undefined : selectedId, view }} disabled={detailLoading || detailError} scopeLabel={isAll ? 'payments of all standards' : `payments of ${exam?.title || 'this exam'}`} />
              )}
              </div>

              {activeTab === 'certificates' ? (
                <AdminCertificatesPanel examId={isAll ? undefined : selectedId} exams={exams} />
              ) : (
              <div className="card-soft rounded-2xl overflow-hidden">
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table, scroll sideways for more">
                  {activeTab === 'results' ? (
                    <table className="w-full text-xs min-w-[720px]">
                      <thead className="bg-surface-alt text-text-muted">
                        <tr className="text-left">
                          <th className="p-3 font-semibold">Rank</th>
                          <th className="p-3 font-semibold">Student</th>
                          <th className="p-3 font-semibold">Status</th>
                          <th className="p-3 font-semibold">Score</th>
                          <th className="p-3 font-semibold">%</th>
                          <th className="p-3 font-semibold">C / W / U</th>
                          <th className="p-3 font-semibold">Time taken</th>
                          <th className="p-3 font-semibold">Submitted</th>
                          <th className="p-3 font-semibold">Proctoring</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailLoading ? (
                          <tr><td colSpan={9} className="p-6 text-center text-text-muted">Loading…</td></tr>
                        ) : detailError ? (
                          <tr><td colSpan={9} className="p-6 text-center text-danger">Could not load results. Press Refresh to try again.</td></tr>
                        ) : attempts.length === 0 ? (
                          <tr><td colSpan={9} className="p-6 text-center text-text-muted">No attempts yet.</td></tr>
                        ) : attempts.map((a, i) => (
                          <tr key={a._id} className="border-t border-border-subtle">
                            <td className="p-3 text-text-secondary">{a.status === 'COMPLETED' ? i + 1 : '—'}</td>
                            <td className="p-3">
                              <p className="font-semibold text-text-primary">{a.student?.name || 'Unknown'}</p>
                              <p className="text-text-muted">{a.student?.email}</p>
                            </td>
                            <td className="p-3">
                              <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${a.status === 'COMPLETED' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                                {a.status === 'COMPLETED' ? 'Completed' : 'In progress'}
                              </span>
                            </td>
                            <td className="p-3 text-text-primary font-semibold">{a.status === 'COMPLETED' ? `${a.score}/${a.totalMarks}` : '—'}</td>
                            <td className="p-3 text-text-secondary">{a.status === 'COMPLETED' ? `${a.percentage}%` : '—'}</td>
                            <td className="p-3 text-text-secondary">{a.status === 'COMPLETED' ? `${a.correctCount} / ${a.wrongCount} / ${a.unansweredCount}` : '—'}</td>
                            <td className="p-3 text-text-secondary">{a.status === 'COMPLETED' ? formatDuration(a.timeTakenSeconds) : '—'}</td>
                            <td className="p-3 text-text-secondary">{a.submittedAt ? formatISTDateTime(a.submittedAt) : '—'}</td>
                            <td className="p-3 min-w-[170px]">
                              <ProctoringBadges summary={a.proctoring} />
                              {a.proctoring && (
                                <button type="button" onClick={() => setReviewSession(a.proctoring.sessionId)} className="text-xs font-semibold text-brand-primary hover:underline mt-1">
                                  {a.proctoring.reviewRequired ? 'Review events' : 'View events'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <table className="w-full text-xs min-w-[720px]">
                      <thead className="bg-surface-alt text-text-muted">
                        <tr className="text-left">
                          <th className="p-3 font-semibold">Student</th>
                          {isAll && <th className="p-3 font-semibold">Standard</th>}
                          <th className="p-3 font-semibold">Component</th>
                          <th className="p-3 font-semibold">Collected (Razorpay)</th>
                          <th className="p-3 font-semibold">Status</th>
                          <th className="p-3 font-semibold">Order ID</th>
                          <th className="p-3 font-semibold">Payment ID</th>
                          <th className="p-3 font-semibold">Verified</th>
                          <th className="p-3 font-semibold">Created</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailLoading ? (
                          <tr><td colSpan={isAll ? 9 : 8} className="p-6 text-center text-text-muted">Loading…</td></tr>
                        ) : detailError ? (
                          <tr><td colSpan={isAll ? 9 : 8} className="p-6 text-center text-danger">Could not load payments. Press Refresh to try again.</td></tr>
                        ) : payments.length === 0 ? (
                          <tr><td colSpan={isAll ? 9 : 8} className="p-6 text-center text-text-muted">No payments yet.</td></tr>
                        ) : payments.map(p => (
                          <tr key={p._id} className="border-t border-border-subtle">
                            <td className="p-3">
                              <p className="font-semibold text-text-primary">{p.student?.name || 'Unknown'}</p>
                              <p className="text-text-muted">{p.student?.email}</p>
                            </td>
                            {isAll && (
                              <td className="p-3 text-text-secondary whitespace-nowrap">
                                {p.exam ? `Std ${p.exam.standard}` : 'Unknown exam'}
                              </td>
                            )}
                            <td className="p-3 text-text-secondary whitespace-nowrap" data-testid="payment-component">{componentLabel(p.component)}</td>
                            <td className="p-3 text-text-primary font-semibold">{formatRupees(p.amount)}</td>
                            <td className="p-3">
                              <span
                                title={p.status === 'UNCONFIRMED' ? (p.reviewNote || 'Not matched to a captured LIVE Razorpay payment — excluded from revenue.') : undefined}
                                className={`px-2 py-0.5 rounded-full text-xs font-semibold ${payStyle[p.status] || ''}`}
                              >{payLabel(p.status)}</span>
                              {p.failureReason && <p className="text-xs text-text-muted mt-0.5 max-w-[180px] truncate" title={p.failureReason}>{p.failureReason}</p>}
                              {p.archivedAt && <p className="text-xs text-text-muted mt-0.5" title={p.archiveReason || 'Archived — kept for audit'}>Archived</p>}
                            </td>
                            <td className="p-3 text-text-secondary font-mono">{p.razorpayOrderId || '—'}</td>
                            <td className="p-3 text-text-secondary font-mono">{p.razorpayPaymentId || '—'}</td>
                            <td className="p-3 text-text-secondary">{p.verifiedAt ? `${formatISTDateTime(p.verifiedAt)}${p.verifiedVia ? ` (${p.verifiedVia})` : ''}` : '—'}</td>
                            <td className="p-3 text-text-secondary">{formatISTDateTime(p.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
                {isAll && creditUnlocks.length > 0 && (
                  <div className="mt-4 overflow-x-auto" data-testid="credit-unlocks">
                    <p className="text-xs font-semibold text-text-primary mb-1">Unlocked with credits <span className="font-normal text-text-muted">— not payments; ₹0 collected, never counted as revenue</span></p>
                    <table className="w-full text-xs min-w-[640px]">
                      <thead className="bg-surface-alt text-text-muted"><tr className="text-left">
                        <th className="p-3 font-semibold">Student</th><th className="p-3 font-semibold">Exam</th><th className="p-3 font-semibold">Component</th>
                        <th className="p-3 font-semibold">Method</th><th className="p-3 font-semibold">Collected</th><th className="p-3 font-semibold">Credit transaction</th><th className="p-3 font-semibold">When</th>
                      </tr></thead>
                      <tbody>{creditUnlocks.map(c => (
                        <tr key={c._id} className="border-t border-border-subtle">
                          <td className="p-3"><p className="font-semibold text-text-primary">{c.student?.name || 'Unknown'}</p><p className="text-text-muted">{c.student?.email}</p></td>
                          <td className="p-3 text-text-secondary">{c.exam ? `Std ${c.exam.standard} · ${c.exam.title}` : '—'}</td>
                          <td className="p-3 text-text-secondary">{componentLabel(c.component)}</td>
                          <td className="p-3 text-text-secondary">Exam credit</td>
                          <td className="p-3 text-text-primary font-semibold">{formatRupees(0)}</td>
                          <td className="p-3 text-text-secondary font-mono">{c.creditTransaction || '—'}</td>
                          <td className="p-3 text-text-secondary">{formatISTDateTime(c.createdAt)}</td>
                        </tr>))}</tbody>
                    </table>
                  </div>
                )}
              </div>
              )}
            </>
          )}
        </div>
        {reviewSession && (
          <ProctoringReviewDialog
            sessionId={reviewSession}
            onClose={() => setReviewSession(null)}
            onReviewed={(summary) => setAttempts(prev => prev.map(a => (a.proctoring?.sessionId === summary.sessionId ? { ...a, proctoring: summary } : a)))}
          />
        )}
      </main>
    </div>
  );
};

export default AdminOlympiad;
