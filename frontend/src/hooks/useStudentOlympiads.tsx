import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { olympiadApi } from '../services/olympiad';
import { interviewApi, interviewErrorMessage, type StudentExamInterview } from '../services/interview';
import { referralApi } from '../services/referrals';
import { useInterviewLive } from './useInterviewLive';
import { useExamCheckout } from '../components/olympiad/useExamCheckout';
import type { OlympiadExam } from '../types/olympiad';

/**
 * The student's Olympiad exams, their teacher interviews and credit balance, plus the unlock / start actions.
 * Shared by My exams and Interviews. Every state and price comes from the server; after an action the server is asked again.
 */
export const useStudentOlympiads = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [exams, setExams] = useState<OlympiadExam[]>([]);
  const [loading, setLoading] = useState(true);
  const [interviews, setInterviews] = useState<Record<string, StudentExamInterview>>({});
  const [interviewBusyId, setInterviewBusyId] = useState<string | null>(null);
  const [creditBalance, setCreditBalance] = useState(0);

  const loadBalance = async () => { try { setCreditBalance(await referralApi.balance()); } catch { /* credits are optional: buttons fall back to paying */ } };
  const loadInterviews = async () => { try { setInterviews((await interviewApi.mine()).byExam || {}); } catch { /* the card simply shows no interview offer */ } };

  const loadExams = async () => {
    try {
      const list = await olympiadApi.listExams();
      setExams(list);
      // A payment that was taken but not yet confirmed (closed tab / network drop) is reconciled silently.
      const pending = list.filter(o => o.paymentStatus === 'PENDING');
      if (pending.length > 0) {
        const results = await Promise.all(pending.map(o => olympiadApi.paymentStatus(o._id).catch(() => null)));
        if (results.some(r => r?.unlocked)) setExams(await olympiadApi.listExams());
      }
    } catch (err) {
      console.error('Failed to fetch Olympiad exams', err);
      setExams([]);
    } finally { setLoading(false); }
  };

  useEffect(() => { loadExams(); loadBalance(); loadInterviews(); }, [user]);
  useInterviewLive(loadInterviews, { pollMs: 20000 });

  // Time-aware refresh: when the next opening / closing / registration instant arrives, and whenever the tab becomes visible again,
  // re-ask the server (it stays authoritative). No reload and no re-registration is needed for "Start" to appear.
  useEffect(() => {
    const now = Date.now();
    const instants = exams.flatMap(o => [o.startDate, o.endDate, o.registrationOpensAt, o.registrationClosesAt])
      .map(v => (v ? new Date(v).getTime() : NaN)).filter(t => Number.isFinite(t) && t > now);
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (instants.length) timer = setTimeout(() => { loadExams(); }, Math.min(Math.min(...instants) - now + 1500, 2_000_000_000));
    const onVisible = () => { if (document.visibilityState === 'visible') loadExams(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => { if (timer) clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
  }, [exams]);

  const startInterview = async (exam: OlympiadExam) => {
    setInterviewBusyId(exam._id);
    try {
      const iv = await interviewApi.request(exam._id);
      navigate(`/student/interview/${iv._id}`);
    } catch (err) {
      toast.error(interviewErrorMessage(err));
      loadInterviews();
    } finally { setInterviewBusyId(null); }
  };

  // Each component is unlocked on its own. The server returns the authoritative state; we only refresh it.
  const { unlockWithCredit, unlockWithPayment, busyId, dialog } = useExamCheckout(async (examId, component) => {
    if (component === 'EXAM') { navigate(`/student/olympiad/${examId}`); return; }
    await Promise.all([loadExams(), loadInterviews(), loadBalance()]);
  });

  return { exams, loading, interviews, interviewBusyId, creditBalance, loadBalance, startInterview, unlockWithCredit, unlockWithPayment, busyId, dialog };
};
