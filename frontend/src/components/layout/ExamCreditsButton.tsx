import React from 'react';
import { Link } from 'react-router-dom';
import { Ticket, Infinity as InfinityIcon } from 'lucide-react';
import { useSubscriptions } from '../../hooks/useSubscriptions';
import { useAuth } from '../../context/AuthContext';
import { useCreditBalance, resetCreditBalance } from '../../hooks/useCreditBalance';

/**
 * Header button: [ticket icon] Exam Credits <count>. The count is the server's available balance (shared with the Refer & Earn page).
 * It always links to the existing /student/refer route, also when the balance is 0, while loading and when the balance could not be loaded.
 */
const ExamCreditsButton: React.FC<{ routeKey?: string; className?: string }> = ({ routeKey, className = '' }) => {
  const { user } = useAuth();
  const uid = user ? String((user as { _id?: string; id?: string })._id || (user as { id?: string }).id || '') : '';
  // a different student signing in on this browser must never see the previous student's number
  const lastUid = React.useRef(uid);
  if (lastUid.current !== uid) { lastUid.current = uid; resetCreditBalance(); }
  const { balance, status } = useCreditBalance(!!uid, routeKey);
  const { data: subData } = useSubscriptions(!!uid, routeKey);
  const cur = (user as { currentStandard?: number } | null)?.currentStandard;
  const unlimited = subData?.subscriptions.find((x) => x.status === 'active' && x.standard === cur);
  const shown = balance === null ? (status === 'error' ? '–' : '…') : String(balance);
  const label = balance === null
    ? (status === 'error' ? 'Exam credits: balance unavailable. Open Refer & Earn' : 'Exam credits: loading. Open Refer & Earn')
    : `Available exam credits: ${balance}. Open Refer & Earn`;
  return (
    <div className={`inline-flex items-center gap-1.5 flex-shrink-0 ${className}`}>
      {unlimited && (
        <Link to="/student/subscription" title="Monthly Subscription" data-testid="header-unlimited-chip" aria-label={`Unlimited exams and interviews for Std ${unlimited.standard}. Open Subscription`}
          className="hidden sm:inline-flex items-center gap-1 min-h-[44px] rounded-xl bg-success-soft px-3 text-sm font-semibold text-success whitespace-nowrap">
          <InfinityIcon className="w-4 h-4" aria-hidden />Unlimited, Std {unlimited.standard}
        </Link>
      )}
      <Link to="/student/refer" aria-label={label} title="Exam Credits" data-testid="header-exam-credits"
        className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl px-2.5 sm:px-3 bg-brand-soft text-brand-primary text-sm font-semibold whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-coral">
        <Ticket className="w-[1.125rem] h-[1.125rem] flex-shrink-0" aria-hidden />
        <span className="hidden min-[430px]:inline" aria-hidden>Exam Credits</span>
        <span className="font-bold tabular-nums" data-testid="header-exam-credits-count" aria-hidden>{shown}</span>
      </Link>
    </div>
  );
};

export default ExamCreditsButton;
