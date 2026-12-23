import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, Clock, GraduationCap, Hourglass, IndianRupee, Loader2, Lock, PlayCircle, Send, Sparkles, Video, XCircle } from 'lucide-react';
import { StudentExamInterview, OPEN_STATUSES } from '../../services/interview';
import { OlympiadExam, isResultReleased } from '../../types/olympiad';
import { formatISTDateTime, formatISTRange, formatRupees } from '../../utils/olympiadFormat';

interface Props {
  exam: OlympiadExam;
  paying: boolean;
  /** Unlock the EXAM with Rs 10 (Razorpay). Never also charges for the interview. */
  onPay: (exam: OlympiadExam) => void;
  /** Unlock the EXAM with 1 credit. */
  onUseCredit?: (exam: OlympiadExam) => void;
  /** Authoritative credit balance (server). */
  creditBalance?: number;
  creditBusy?: boolean;
  /** Teacher interview state, used only for the combined 'Exam submitted - interview ...' badge. */
  interview?: StudentExamInterview;
}

const OlympiadExamCard: React.FC<Props> = ({ exam, paying, onPay, onUseCredit, creditBalance = 0, creditBusy, interview }) => {
  const examPrice = exam.prices ? exam.prices.EXAM : exam.fee;
  const { state } = exam;
  const approval = exam.accessMode === 'approval';   // BE Engineering mock test: free, admin-approved
  // "This examination opens on 17 October 2026." -> "17 October 2026" (the server wording is the single source of the date)
  const upcomingOn = exam.message?.match(/opens on (\d{1,2} \w+ \d{4})/)?.[1];
  // closed and never attempted -> lives in the Expired tab (the backend sets `tab`; an older response without it falls back to the state)
  const expired = state === 'closed' && (exam.tab ? exam.tab === 'expired' : true);
  const disabled = state === 'upcoming' || state === 'closed' || state === 'disabled';

  const badge = (() => {
    switch (state) {
      case 'completed':
        if (interview && !approval && exam.interviewIncluded !== false && interview.stage !== 'LOCKED' && !interview.workflowComplete) {
          const label = interview.stage === 'IN_PROGRESS' ? 'Interview In Progress' : interview.stage === 'EVALUATION_PENDING' ? 'Evaluation Pending' : interview.stage === 'REQUESTED' ? 'Waiting for Teacher' : 'Interview Pending';
          return (
            <span className="badge-warning" data-testid="interview-badge">
              <Video className="w-3 h-3" /> Exam submitted, {label}
            </span>
          );
        }
        return (
          <span className="badge-success">
            <CheckCircle className="w-3 h-3" /> Completed
          </span>
        );
      case 'in_progress':
        return (
          <span className="badge-warning">
            <Clock className="w-3 h-3" /> In Progress
          </span>
        );
      case 'ready':
        return (
          <span className="badge-success">
            <CheckCircle className="w-3 h-3" /> {approval ? 'Approved' : 'Exam Unlocked'}
          </span>
        );
      case 'pending':
        return (
          <span className="badge-warning" data-testid="engineering-status">
            <Hourglass className="w-3 h-3" /> Pending approval
          </span>
        );
      case 'rejected':
        return (
          <span className="badge-danger" data-testid="engineering-status">
            <XCircle className="w-3 h-3" /> Request rejected
          </span>
        );
      case 'disabled':
        return (
          <span className="badge-neutral">
            <Lock className="w-3 h-3" /> Access paused
          </span>
        );
      case 'request':
        return (
          <span className="badge-primary" data-testid="engineering-status">
            <Sparkles className="w-3 h-3" /> Request access
          </span>
        );
      case 'upcoming':
        return (
          <span className="badge-warning">
            <Clock className="w-3 h-3" /> Upcoming{upcomingOn ? ` — ${upcomingOn}` : ''}
          </span>
        );
      case 'closed':
        return (
          <span className="badge-neutral" data-testid={expired ? 'expired-badge' : undefined}>
            <Lock className="w-3 h-3" /> {expired ? 'Expired' : 'Closed'}
          </span>
        );
      default:
        return (
          <span className="badge-primary">
            <Sparkles className="w-3 h-3" /> Open for registration
          </span>
        );
    }
  })();

  // the date a student looks for: the exam day (or the closing day of an always-open mock test)
  const day = new Date(approval ? exam.endDate : exam.startDate);
  const part = (o: Intl.DateTimeFormatOptions) => (Number.isNaN(day.getTime()) ? '' : new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...o }).format(day));

  return (
    <div className="min-w-0 p-4 flex flex-col md:flex-row md:items-start gap-3 md:gap-5" data-testid="olympiad-card">
      <div className="flex gap-3.5 flex-1 min-w-0">
        <div className="w-10 flex-shrink-0 text-center leading-tight" aria-hidden="true">
          <b className="block font-heading text-xl font-semibold text-brand-primary">{part({ day: 'numeric' })}</b>
          <span className="text-xs text-text-secondary">{part({ month: 'short' })}</span>
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-heading font-semibold text-base leading-snug text-text-primary break-words">{exam.title}</h3>
          {(exam as { eventName?: string }).eventName && <p className="text-sm text-text-secondary" data-testid="exam-event-name">{(exam as { eventName?: string }).eventName}</p>}
          <p className="text-sm text-text-secondary">
            {approval ? <>Closes: <b className="font-semibold">{formatISTDateTime(exam.endDate)}</b></> : <>Available: {formatISTRange(exam.startDate, exam.endDate)}</>}
          </p>
          <p className="text-sm text-text-secondary">{approval ? `Others, mock test by ${exam.conductedBy || 'LearnIQ'}` : `Standard ${exam.standard}, exam by ${exam.conductedBy || 'Nikhil Sir'}`}</p>
          <div className="flex flex-wrap items-center gap-1.5 my-2">
            {badge}
            {approval && <span className="badge-neutral"><GraduationCap className="w-3.5 h-3.5" /> {exam.category || 'BE Engineering'}</span>}
            {exam.examVia === 'SUBSCRIPTION'
              ? <span className="badge-success" data-testid="included-in-plan"><CheckCircle className="w-3.5 h-3.5" aria-hidden="true" />Included in your plan</span>
              : <span className="badge-neutral">Exam: {exam.fee > 0 ? formatRupees(examPrice) : 'FREE'}</span>}
          </div>
          <p className="text-sm text-text-secondary">{exam.totalQuestions} Questions, {exam.totalMarks} Marks, {exam.durationMinutes} mins</p>
          {!approval && exam.examVia !== 'SUBSCRIPTION' && exam.prices && exam.fee > 0 && exam.interviewIncluded !== false && exam.prices.INTERVIEW !== undefined && (
            <p className="text-sm text-text-secondary mt-1" data-testid="price-breakdown">
              <b className="text-text-primary font-semibold" data-testid="interview-included">Interview Included</b>, exam {formatRupees(exam.prices.EXAM)}, interview {formatRupees(exam.prices.INTERVIEW)}, <b className="text-text-primary font-semibold">Total {formatRupees(exam.prices.EXAM + exam.prices.INTERVIEW)}</b>
              <span className="block">Each is paid separately. 1 credit covers the exam only.</span>
            </p>
          )}
          <div className="empty:hidden mt-2 space-y-2">
            {state === 'completed' && exam.result && (isResultReleased(exam.result) ? (
              <div className="px-3 py-2 rounded-xl bg-success-soft flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                <span className="text-text-secondary font-medium">Your score</span>
                <span className="font-heading font-bold text-text-primary">
                  {exam.result.score}/{exam.result.totalMarks} ({exam.result.percentage}%)
                </span>
              </div>
            ) : (
              <div className="px-3 py-2 rounded-xl bg-success-soft text-sm text-text-secondary" data-testid="test-submitted-note">
                <span className="font-semibold text-text-primary">Test submitted successfully.</span> Your result will be shown once it is officially published.
              </div>
            ))}

            {state === 'completed' && interview?.workflowComplete && interview.evaluation?.state === 'SUBMITTED' && (
              <div className="px-3 py-2 rounded-xl bg-brand-soft flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm" data-testid="interview-marks">
                <span className="text-text-secondary font-medium">Interview marks</span>
                <span className="font-heading font-bold text-text-primary">{interview.evaluation.totalMarks}/{interview.evaluation.maxMarks} ({interview.evaluation.percentage}%)</span>
              </div>
            )}

            {expired && (
              <p className="text-sm text-text-secondary" data-testid="expired-message">
                {exam.registered
                  ? 'This examination has expired. You registered for it but did not attempt it before the deadline.'
                  : 'This examination has expired and is no longer available. You did not register for it.'}
              </p>
            )}
            {!expired && exam.message && (state === 'upcoming' || (state === 'pay' && exam.window === 'upcoming') || state === 'closed' || state === 'disabled' || state === 'rejected') && (
              <p className="text-sm text-text-secondary" data-testid="exam-message">{exam.registered && state === 'upcoming' ? `Registration successful. ${exam.message}` : exam.message}</p>
            )}
          </div>
        </div>
      </div>

      <div className="pl-[3.375rem] md:pl-0 md:w-56 flex-shrink-0">
        {state === 'pay' && (
          <div className="space-y-2" data-testid="exam-unlock-options">
            <p className="text-sm text-text-secondary" data-testid="exam-credit-balance">Your credits: <b>{creditBalance}</b>. 1 credit unlocks the exam only</p>
            {creditBalance >= 1 && onUseCredit && (
              <button type="button" onClick={() => onUseCredit(exam)} disabled={paying || creditBusy}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-brand-primary text-brand-primary bg-surface hover:bg-brand-soft text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed" data-testid="exam-use-credit">
                {creditBusy ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Using credit…</> : <><Sparkles className="w-4 h-4" aria-hidden="true" /> Use 1 Credit — Free</>}
              </button>
            )}
            <button type="button" onClick={() => onPay(exam)} disabled={paying || creditBusy}
              className="btn-primary w-full min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed" data-testid="exam-unlock-pay">
              {paying ? <><Loader2 className="w-4 h-4 flex-shrink-0 animate-spin" aria-hidden="true" /> Processing…</> : <><IndianRupee className="w-4 h-4 flex-shrink-0" aria-hidden="true" /> <span className="min-w-0">Unlock Exam — {formatRupees(examPrice)}</span></>}
            </button>
          </div>
        )}
        {(state === 'request' || state === 'rejected') && (
          <Link
            to={`/student/olympiad/${exam._id}`}
            className="btn-primary w-full min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold text-center flex items-center justify-center gap-2"
            data-testid="engineering-request-link"
          >
            <Send className="w-3.5 h-3.5" /> {state === 'rejected' ? 'View Details' : 'Request to Join'}
          </Link>
        )}
        {state === 'pending' && (
          <Link
            to={`/student/olympiad/${exam._id}`}
            className="btn-secondary w-full"
          >
            <Hourglass className="w-3.5 h-3.5 text-warning" /> Awaiting approval
          </Link>
        )}
        {state === 'ready' && (
          <Link
            to={`/student/olympiad/${exam._id}`}
            className="btn-primary w-full min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold text-center flex items-center justify-center gap-2"
          >
            <PlayCircle className="w-3.5 h-3.5" /> Start Exam
          </Link>
        )}
        {state === 'in_progress' && (
          <Link
            to={`/student/olympiad/${exam._id}/take`}
            className="btn-primary w-full min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold text-center flex items-center justify-center gap-2"
          >
            <PlayCircle className="w-3.5 h-3.5" /> Resume Exam
          </Link>
        )}
        {state === 'completed' && (
          <Link
            to={`/student/olympiad/${exam._id}/result`}
            className="btn-secondary w-full"
          >
            <CheckCircle className="w-3.5 h-3.5 text-success" /> View Result
          </Link>
        )}
        {disabled && (
          <button
            disabled
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-surface-alt border border-border-subtle text-text-muted text-sm font-semibold cursor-not-allowed text-center"
          >
            {state === 'upcoming' ? 'Exam Not Started Yet' : state === 'disabled' ? 'Access Paused' : expired ? 'Exam Expired' : approval ? 'Exam Closed' : 'Registration Closed'}
          </button>
        )}
      </div>
    </div>
  );
};

export default OlympiadExamCard;
