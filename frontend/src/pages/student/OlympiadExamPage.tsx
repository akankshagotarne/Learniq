import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Trophy, Clock, HelpCircle, Award, Calendar, IndianRupee, ArrowLeft, AlertCircle,
  CheckCircle, Loader2, PlayCircle, ListChecks, ShieldCheck, Sparkles, GraduationCap, Hourglass, XCircle, RefreshCw,
} from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import { olympiadApi, olympiadErrorCode, olympiadErrorMessage } from '../../services/olympiad';
import { OlympiadExam } from '../../types/olympiad';
import { useExamCheckout } from '../../components/olympiad/useExamCheckout';
import { formatISTDateTime, formatRupees } from '../../utils/olympiadFormat';
import EngineeringRequestForm from '../../components/olympiad/EngineeringRequestForm';

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex min-h-screen bg-page transition-colors">
    <Sidebar />
    <main className="app-main">
      <div className="p-4 lg:px-8 lg:py-6 max-w-4xl mx-auto">
        <Link to="/student/exams" className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-text-secondary hover:text-brand-primary mb-1">
          <ArrowLeft className="w-4 h-4" /> Back to Exams
        </Link>
        {children}
      </div>
    </main>
  </div>
);

const OlympiadExamPage: React.FC = () => {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [exam, setExam] = useState<OlympiadExam | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    if (!examId) return;
    try {
      const data = await olympiadApi.getExam(examId);
      setExam(data);
      setError(null);
      if (data.state === 'in_progress') navigate(`/student/olympiad/${examId}/take`, { replace: true });
      else if (data.state === 'completed') navigate(`/student/olympiad/${examId}/result`, { replace: true });
    } catch (err: any) {
      setError(olympiadErrorMessage(err, 'Unable to load this examination.'));
    } finally {
      setLoading(false);
    }
  }, [examId, navigate]);

  useEffect(() => { load(); }, [load]);

  const { checkout, busyId: payingId, dialog: checkoutDialog } = useExamCheckout(() => { load(); });

  const start = async () => {
    if (!examId || starting) return;
    setStarting(true);
    try {
      // proctored exam: the camera / fullscreen checks run first and start the timer only when they pass
      if (!exam?.proctoring?.enabled) await olympiadApi.start(examId);
      navigate(`/student/olympiad/${examId}/take`, { replace: true });
    } catch (err: any) {
      const code = olympiadErrorCode(err);
      if (code === 'ALREADY_COMPLETED') navigate(`/student/olympiad/${examId}/result`, { replace: true });
      else {
        toast.error(olympiadErrorMessage(err, 'Unable to start the examination.'));
        load();
      }
      setStarting(false);
    }
  };

  if (loading) {
    return (
      <Shell>
        <div className="card-soft h-72 rounded-2xl animate-pulse bg-surface-alt" />
      </Shell>
    );
  }

  if (error || !exam) {
    return (
      <Shell>
        <div className="card-soft p-10 text-center max-w-md mx-auto">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-danger-soft text-danger flex items-center justify-center mb-4">
            <AlertCircle className="w-7 h-7" />
          </div>
          <h2 className="font-heading font-bold text-lg text-text-primary mb-1">Examination unavailable</h2>
          <p className="text-sm text-text-secondary mb-5">{error || 'This examination could not be found.'}</p>
          <Link to="/student/exams" className="btn-primary text-xs py-2 px-4 inline-flex items-center gap-2">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Exams
          </Link>
        </div>
      </Shell>
    );
  }

  const blocked = exam.state === 'upcoming' || exam.state === 'closed' || exam.state === 'disabled';
  const approval = exam.accessMode === 'approval';
  const free = exam.fee <= 0;

  return (
    <Shell>
      {/* Header card */}
      <div className="card-soft p-6 rounded-2xl border border-brand-primary/30 mb-6 relative overflow-hidden">
        <div className="flex items-center gap-2 mb-2 mt-1">
          <span className="p-2 rounded-xl bg-warning-soft text-warning"><Trophy className="w-5 h-5" /></span>
          <span className="text-xs font-bold text-brand-primary">{approval ? `${exam.category || 'BE Engineering'} · Others` : `Olympiad · Standard ${exam.standard}`}</span>
        </div>
        <h1 className="page-title">{exam.title}</h1>
        <p className="text-sm text-text-secondary mt-1">{approval ? `Mock test by ${exam.conductedBy || 'LearnIQ'}` : `Exam by ${exam.conductedBy || 'Nikhil Sir'}`}</p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 text-xs">
          {[
            { icon: HelpCircle, color: 'text-brand-primary', label: 'Questions', value: exam.totalQuestions },
            { icon: Award, color: 'text-warning', label: 'Total Marks', value: exam.totalMarks },
            { icon: Clock, color: 'text-brand-primary', label: 'Duration', value: `${exam.durationMinutes} mins` },
            { icon: IndianRupee, color: 'text-success', label: 'Exam Fee', value: free ? 'FREE' : formatRupees(exam.fee) },
          ].map(item => (
            <div key={item.label} className="p-3 rounded-xl bg-surface-alt border border-border-subtle">
              <item.icon className={`w-4 h-4 mb-1 ${item.color}`} />
              <p className="text-text-muted">{item.label}</p>
              <p className="font-heading font-bold text-text-primary text-sm">{item.value}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 text-xs text-text-secondary flex items-start gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-brand-primary mt-0.5 flex-shrink-0" />
          {approval
            ? <span>Closes on <b data-testid="engineering-deadline">{formatISTDateTime(exam.endDate)}</b>. You must start before this time; an attempt still running at the closing time is submitted automatically.</span>
            : <span>Available from <b>{formatISTDateTime(exam.startDate)}</b> to <b>{formatISTDateTime(exam.endDate)}</b></span>}
        </div>
      </div>

      {/* Status banner */}
      {blocked && (
        <div className="card-soft p-4 rounded-2xl mb-6 flex items-start gap-3 border border-warning/40 bg-warning-soft">
          <AlertCircle className="w-5 h-5 text-warning flex-shrink-0 mt-0.5" />
          <p className="text-sm text-text-primary">{exam.message || 'This examination is not available right now.'}</p>
        </div>
      )}

      {exam.state === 'pay' && (
        <div className="card-soft p-4 rounded-2xl mb-6 flex items-start gap-3 border border-brand-primary/30 bg-brand-soft">
          <IndianRupee className="w-5 h-5 text-brand-primary flex-shrink-0 mt-0.5" />
          <p className="text-sm text-text-primary">
            {exam.paymentStatus === 'PENDING'
              ? 'Your previous payment is still being confirmed. If you were charged, access unlocks automatically; otherwise you can pay again below.'
              : `Please complete the ${formatRupees(exam.fee)} payment before starting the examination.`}
          </p>
        </div>
      )}

      {exam.state === 'pending' && (
        <div className="card-soft p-4 rounded-2xl mb-6 flex items-start gap-3 border border-warning/40 bg-warning-soft" data-testid="engineering-pending">
          <Hourglass className="w-5 h-5 text-warning flex-shrink-0 mt-0.5" />
          <p className="text-sm text-text-primary">Your request is waiting for administrator approval. You can start the test as soon as it is approved — check back here.</p>
        </div>
      )}

      {exam.state === 'rejected' && (
        <div className="card-soft p-4 rounded-2xl mb-6 flex items-start gap-3 border border-danger/40 bg-danger-soft" data-testid="engineering-rejected">
          <XCircle className="w-5 h-5 text-danger flex-shrink-0 mt-0.5" />
          <div className="text-sm text-text-primary">
            <p>Your request was not approved.</p>
            {exam.access?.rejectionReason && <p className="mt-1 text-text-secondary">Reason: {exam.access.rejectionReason}</p>}
            <p className="mt-1 text-text-secondary">If you think this is a mistake, please contact LearnIQ support.</p>
          </div>
        </div>
      )}

      {exam.state === 'request' && (
        <div className="card-soft p-5 rounded-2xl mb-6 border border-brand-primary/30" data-testid="engineering-request-card">
          <h2 className="font-heading font-bold text-sm text-text-primary mb-1 flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-brand-primary" /> Request to Join
          </h2>
          <p className="text-xs text-text-secondary mb-4">This test is free. Tell us a little about yourself; once an administrator approves your request you can start the test.</p>
          {exam.access?.status === 'REJECTED' && exam.access.canResubmit && (
            <p className="text-xs text-warning mb-3 flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" /> An administrator reopened your request — you can update your details and send it again.</p>
          )}
          <EngineeringRequestForm initial={exam.access?.details} onSubmitted={load} />
        </div>
      )}

      {exam.state === 'ready' && (
        <div className="card-soft p-4 rounded-2xl mb-6 flex items-start gap-3 border border-success/40 bg-success-soft">
          <CheckCircle className="w-5 h-5 text-success flex-shrink-0 mt-0.5" />
          <p className="text-sm text-text-primary">{approval ? 'Approved. ' : 'Payment verified. '} Read the instructions below and start when you are ready. You have one attempt.</p>
        </div>
      )}

      {/* Sections */}
      {exam.sections?.length > 0 && (
        <div className="card-soft p-5 rounded-2xl mb-6">
          <h2 className="font-heading font-bold text-sm text-text-primary mb-3 flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-brand-primary" /> Paper Structure
          </h2>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table, scroll sideways for more">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-text-muted border-b border-border-subtle">
                  <th className="py-2 pr-4 font-semibold">Section</th>
                  <th className="py-2 pr-4 font-semibold">Questions</th>
                  <th className="py-2 font-semibold">Marks</th>
                </tr>
              </thead>
              <tbody>
                {exam.sections.map(s => (
                  <tr key={s.name} className="border-b border-border-subtle last:border-0">
                    <td className="py-2 pr-4 text-text-primary font-medium">{s.name}</td>
                    <td className="py-2 pr-4 text-text-secondary">{s.questionCount}</td>
                    <td className="py-2 text-text-secondary">{s.marks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Instructions */}
      <div className="card-soft p-5 rounded-2xl mb-6">
        <h2 className="font-heading font-bold text-sm text-text-primary mb-3 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-brand-primary" /> Instructions
        </h2>
        <ol className="space-y-2 text-sm text-text-secondary list-decimal pl-5">
          <li>The examination duration is <b>{exam.durationMinutes} minutes</b>.</li>
          {(exam.instructions || []).map((line, i) => <li key={i}>{line}</li>)}
          <li>
            {exam.negativeMarking
              ? `Each wrong answer deducts ${exam.negativeMarkValue} mark(s).`
              : 'There is no negative marking.'}
          </li>
        </ol>
      </div>

      {/* Action */}
      <div className="card-soft p-5 rounded-2xl">
        {exam.state === 'pay' && (
          <button
            type="button"
            onClick={() => checkout(exam)}
            disabled={payingId === `${exam._id}:EXAM`}
            className="btn-primary w-full sm:w-auto py-3 px-6 rounded-xl text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-70"
          >
            {payingId === `${exam._id}:EXAM`
              ? <><Loader2 className="w-4 h-4 animate-spin" /> Processing…</>
              : <><Sparkles className="w-4 h-4" /> Pay {formatRupees(exam.fee)} &amp; Start Exam</>}
          </button>
        )}

        {exam.state === 'ready' && (
          <div className="space-y-4">
            <label className="flex items-start gap-3 min-h-[44px] py-1.5 text-sm text-text-secondary cursor-pointer" data-testid="agree-label">
              {/* shrink-0 + fixed 22px box: as a flex child the old w-4 h-4 input was squeezed to a few pixels by the long text */}
              <input
                type="checkbox"
                checked={agreed}
                onChange={e => setAgreed(e.target.checked)}
                data-testid="agree-checkbox"
                className="mt-px w-[22px] h-[22px] min-w-[22px] min-h-[22px] shrink-0 grow-0 cursor-pointer accent-brand-primary rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6C63F2]"
              />
              <span>I have read and understood the instructions. I understand that the timer starts immediately and that I have only one attempt.</span>
            </label>
            <button
              type="button"
              onClick={start}
              disabled={!agreed || starting}
              className="btn-primary w-full sm:w-auto py-3 px-6 rounded-xl text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {starting
                ? <><Loader2 className="w-4 h-4 animate-spin" /> Starting…</>
                : <><PlayCircle className="w-4 h-4" /> Start Examination</>}
            </button>
          </div>
        )}

        {blocked && (
          <button disabled className="w-full sm:w-auto py-3 px-6 rounded-xl bg-surface-alt border border-border-subtle text-text-muted text-sm font-semibold cursor-not-allowed">
            {exam.state === 'upcoming' ? 'Exam Not Started Yet' : exam.state === 'disabled' ? 'Access Paused' : approval ? 'Exam Closed' : 'Registration Closed'}
          </button>
        )}
        {(exam.state === 'request' || exam.state === 'pending' || exam.state === 'rejected') && (
          <p className="text-xs text-text-muted">The Start button appears here after your request is approved.</p>
        )}
      </div>
      {checkoutDialog}
    </Shell>
  );
};

export default OlympiadExamPage;
