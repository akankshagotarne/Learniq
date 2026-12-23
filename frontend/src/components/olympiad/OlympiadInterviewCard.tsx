import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, Clock, IndianRupee, Loader2, Lock, Sparkles, Video } from 'lucide-react';
import { StudentExamInterview } from '../../services/interview';
import { OlympiadExam, UnlockVia } from '../../types/olympiad';
import { formatRupees } from '../../utils/olympiadFormat';

interface Props {
  exam: OlympiadExam;
  /** Teacher-interview workflow state. Present only once the backend says the interview is unlocked. */
  interview?: StudentExamInterview;
  creditBalance: number;
  /** a credit / payment request for THIS interview is running */
  unlocking: boolean;
  onUseCredit: (exam: OlympiadExam) => void;
  onPay: (exam: OlympiadExam) => void;
  interviewBusy?: boolean;
  onStartInterview?: (exam: OlympiadExam) => void;
  /** also name the exam (used where the exam card is not directly above) */
  showExam?: boolean;
}

/** Opening time of the interview in IST ("9:00 AM"), from the backend instant; falls back to the original 9:00 AM. */
const openTime = (iso?: string): string => {
  if (!iso) return '9:00 AM';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '9:00 AM' : d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\bam\b/, 'AM').replace(/\bpm\b/, 'PM');
};

const VIA_TEXT: Record<UnlockVia, string> = {
  PAYMENT: 'Unlocked with an online payment',
  CREDIT: 'Unlocked with 1 credit',
  SUBSCRIPTION: 'Included in your plan',
  LEGACY_PACKAGE: 'Included in your earlier ₹20 package',
  OTHER: 'Unlocked by LearnIQ',
};

/**
 * The Teacher Interview card: a purchase of its own (paid online or with 1 credit), separate from the exam. Every state comes from the backend
 * (exam.interviewUnlocked / interviewVia and the interview workflow) - unlocking never starts the interview.
 */
const OlympiadInterviewCard: React.FC<Props> = ({ exam, interview, creditBalance, unlocking, onUseCredit, onPay, interviewBusy, onStartInterview, showExam }) => {
  const unlocked = !!exam.interviewUnlocked || !!interview; // /interviews/mine only lists exams whose interview the backend has unlocked
  const price = exam.prices && exam.prices.INTERVIEW !== undefined ? exam.prices.INTERVIEW : 10; // the server always sends exam.prices; 10 is only a display fallback
  const examSubmitted = exam.state === 'completed';

  return (
    <div className="min-w-0 p-4 flex flex-col md:flex-row md:items-start gap-3 md:gap-5 border-t border-border-subtle bg-surface-alt/60" data-testid="interview-card" data-unlocked={unlocked ? 'true' : 'false'}>
      <div className="flex gap-3.5 flex-1 min-w-0">
        <span className="row-icon !w-10" aria-hidden="true"><Video className="w-[1.125rem] h-[1.125rem]" /></span>
        <div className="flex-1 min-w-0">
          <h4 className="font-heading font-semibold text-[0.9375rem] text-text-primary">Teacher Interview</h4>
          {showExam && <p className="text-sm text-text-secondary">Standard {exam.standard}, {exam.title}</p>}
          <p className="text-sm text-text-secondary" data-testid="interview-included-line"><b className="font-semibold">Interview Included</b>. {exam.interviewVia === 'SUBSCRIPTION' ? <span data-testid="included-in-plan">Included in your plan</span> : <>Interview fee {formatRupees(price)}</>}. <span data-testid="interview-payment-status">{unlocked ? 'Interview Payment Successful' : 'Interview Payment Pending'}</span></p>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {unlocked
              ? <span className="badge-success" data-testid="interview-unlocked-badge"><CheckCircle className="w-3.5 h-3.5" /> Interview Unlocked</span>
              : <span className="badge-neutral" data-testid="interview-locked-badge"><Lock className="w-3.5 h-3.5" /> Locked</span>}
          </div>
        </div>
      </div>

      <div className="pl-[3.375rem] md:pl-0 md:w-56 flex-shrink-0">
      {!unlocked && exam.interviewWindowState === 'closed' && (
        <p className="text-sm font-semibold text-text-secondary" data-testid="interview-window-closed">Interview Window Closed - the interview can no longer be unlocked for this event.</p>
      )}
      {!unlocked && exam.interviewWindowState !== 'closed' && (
        <div className="space-y-2" data-testid="interview-unlock-options">
          <p className="text-sm text-text-secondary">
            {examSubmitted
              ? 'Unlock the interview to attend it.'
              : 'You can unlock the interview now and attend it after you complete your exam, when your interview is available.'}
          </p>
          <p className="text-sm text-text-secondary" data-testid="interview-credit-balance">Your credits: <b>{creditBalance}</b>. 1 credit unlocks the interview only</p>
          {creditBalance >= 1 && (
            <button type="button" onClick={() => onUseCredit(exam)} disabled={unlocking}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-brand-primary text-brand-primary bg-surface hover:bg-brand-soft text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed" data-testid="interview-use-credit">
              {unlocking ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Using credit…</> : <><Sparkles className="w-4 h-4" aria-hidden="true" /> Use 1 Credit — Free</>}
            </button>
          )}
          <button type="button" onClick={() => onPay(exam)} disabled={unlocking}
            className="btn-primary w-full min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed" data-testid="interview-unlock-pay">
            {unlocking ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Processing…</> : <><IndianRupee className="w-4 h-4" aria-hidden="true" /> Unlock Interview — {formatRupees(price)}</>}
          </button>
        </div>
      )}

      {unlocked && (
        <div data-testid="interview-action" data-stage={interview?.stage}>
          {exam.interviewVia && <p className="text-sm text-text-muted mb-2" data-testid="interview-via">{VIA_TEXT[exam.interviewVia]}. Nothing more to pay</p>}
          {!interview ? (
            <p className="text-sm text-text-secondary" data-testid="interview-loading">Loading your interview status…</p>
          ) : (
            <>
              {interview.locked && interview.code === 'NOT_SUBMITTED' && (
                <p className="mb-2 p-3 rounded-xl bg-brand-soft border border-brand-primary/30 text-sm text-text-secondary" data-testid="interview-unlocked-wait">
                  Interview unlocked. Complete your exam first to become eligible to attend.
                </p>
              )}
              {interview.schedule?.configured && interview.schedule.when && !interview.locked && !interview.workflowComplete && (
                <p className="mb-2 text-sm text-text-secondary text-center" data-testid="interview-when">
                  Interview: <span className="font-semibold text-text-primary">{interview.schedule.when}</span>
                </p>
              )}
            {interview.stage === 'COMPLETED' ? (
              <Link
                to="/student/interview-results"
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-surface-alt hover:bg-surface border border-border-subtle text-text-primary text-sm font-semibold text-center flex items-center justify-center gap-2 transition-all"
                data-testid="interview-results-link"
              >
                <CheckCircle className="w-3.5 h-3.5 text-success" /> {interview.resultsReleased === false ? 'Interview Completed — Results Announcement' : 'Interview Completed — View Results'}
              </Link>
            ) : interview.interview && ['REQUESTED', 'IN_PROGRESS', 'EVALUATION_PENDING'].includes(interview.stage) ? (
              <Link
                to={`/student/interview/${interview.interview._id}`}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-surface-alt hover:bg-surface border border-brand-primary/40 text-text-primary text-sm font-semibold text-center flex items-center justify-center gap-2 transition-all"
                data-testid="interview-view"
              >
                <Video className="w-3.5 h-3.5 text-brand-primary" />
                {interview.stage === 'REQUESTED' ? 'Waiting for Teacher Approval' : interview.stage === 'IN_PROGRESS' ? 'Interview In Progress — Open' : 'Evaluation Pending'}
               
              </Link>
            ) : interview.locked ? (
              <>
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-surface-alt border border-border-subtle text-text-muted text-sm font-semibold cursor-not-allowed text-center flex items-center justify-center gap-2"
                  data-testid="interview-locked"
                >
                  <Lock className="w-3.5 h-3.5" /> Start Interview — Locked
                </button>
                <p className="text-sm text-text-muted mt-1.5 text-center">Complete and submit your exam to become eligible.</p>
              </>
            ) : interview.eligible && interview.interviewOpen === false ? (
              <>
                <p className="mb-2 p-3 rounded-xl bg-brand-soft border border-brand-primary/30 text-sm text-text-secondary" data-testid="interview-scheduled-note">
                  {interview.interviewWindow === 'closed'
                    ? 'The interview window has closed. New interview requests are no longer accepted.'
                    : `Your teacher interview opens ${interview.interviewOpensOn ? `on ${interview.interviewOpensOn} at ${openTime(interview.interviewOpensAt)} IST` : 'on the date your teacher shares'}. Please check your WhatsApp group for your interview instructions.`}
                </p>
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-surface-alt border border-border-subtle text-text-muted text-sm font-semibold cursor-not-allowed text-center flex items-center justify-center gap-2"
                  data-testid="interview-scheduled"
                >
                  <Clock className="w-3.5 h-3.5" /> {interview.interviewWindow === 'closed' ? 'Interview Window Closed' : interview.interviewOpensOn ? `Scheduled — ${interview.interviewOpensOn}, ${openTime(interview.interviewOpensAt)} IST` : "Scheduled"}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onStartInterview?.(exam)}
                  disabled={interviewBusy || !interview.eligible}
                  className="btn-primary w-full min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                  data-testid="interview-start"
                >
                  {interviewBusy
                    ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Requesting…</>
                    : <><Video className="w-3.5 h-3.5" /> Start Interview</>}
                </button>
                {interview.eligible && interview.interviewOpen === true && <p className="text-sm text-text-muted mt-1.5 text-center" data-testid="interview-open-hint">Check your WhatsApp group for your assigned interview time, then request when it is your turn.</p>}
                {!interview.eligible && interview.message && <p className="text-sm text-text-muted mt-1.5 text-center">{interview.message}</p>}
              </>
            )}

            </>
          )}
        </div>
      )}
      </div>
    </div>
  );
};

export default OlympiadInterviewCard;
