import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Trophy, ArrowLeft, CheckCircle2, XCircle, MinusCircle, Clock, Calendar, AlertCircle, Loader2, Award } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import { olympiadApi, olympiadErrorCode, olympiadErrorMessage } from '../../services/olympiad';
import { OlympiadCertificate, OlympiadCompletion, OlympiadExam, OlympiadResultSummary, OlympiadReviewItem, isResultReleased } from '../../types/olympiad';
import TestCompletionScreen from '../../components/olympiad/TestCompletionScreen';
import CertificateBanner from '../../components/olympiad/CertificateBanner';
import { interviewApi, ScheduleInfo } from '../../services/interview';
import InterviewScheduleBanner from '../../components/interview/InterviewScheduleBanner';
import { formatDuration, formatISTDateTime } from '../../utils/olympiadFormat';
import QuestionBody from '../../components/olympiad/QuestionBody';

type Filter = 'ALL' | 'CORRECT' | 'INCORRECT' | 'NOT_ATTEMPTED';
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const statusMeta = {
  CORRECT: { label: 'Correct', cls: 'bg-success-soft text-success border-success/40', icon: CheckCircle2 },
  INCORRECT: { label: 'Incorrect', cls: 'bg-danger-soft text-danger border-danger/40', icon: XCircle },
  NOT_ATTEMPTED: { label: 'Not Attempted', cls: 'bg-surface-alt text-text-secondary border-border-subtle', icon: MinusCircle },
} as const;

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex min-h-screen bg-page transition-colors">
    <Sidebar />
    <main className="app-main">
      <div className="p-4 lg:px-8 lg:py-6 max-w-5xl mx-auto">
        <Link to="/student/exams" className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-text-secondary hover:text-brand-primary mb-1">
          <ArrowLeft className="w-4 h-4" /> Back to Exams
        </Link>
        {children}
      </div>
    </main>
  </div>
);

const OlympiadResultPage: React.FC = () => {
  const { examId = '' } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [exam, setExam] = useState<OlympiadExam | null>(null);
  const [result, setResult] = useState<OlympiadResultSummary | null>(null);
  const [completion, setCompletion] = useState<OlympiadCompletion | null>(null);
  const [hidden, setHidden] = useState(false); // submitted, results not published yet
  const [certificate, setCertificate] = useState<OlympiadCertificate | null>(null);
  const [participation, setParticipation] = useState<OlympiadCertificate | null>(null);
  const [review, setReview] = useState<OlympiadReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [schedule, setSchedule] = useState<ScheduleInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await olympiadApi.getResult(examId);
        if (cancelled) return;
        setExam(res.exam);
        setCompletion(res.completion ?? null);
        if (!isResultReleased(res.result)) { setHidden(true); return; } // submitted, results not published: completion screen only (no review request)
        const rev = await olympiadApi.getReview(examId);
        if (cancelled) return;
        setResult(res.result);
        setCertificate(res.certificate ?? null);
        setParticipation(res.participationCertificate ?? null);
        setReview([...rev].sort((a, b) => a.questionNumber - b.questionNumber));
        // the interview message only applies to the school Olympiad exams (not the engineering mock test)
        if (res.exam.accessMode !== 'approval') {
          try { const mine = await interviewApi.mine(); if (!cancelled) setSchedule(mine.byExam?.[examId]?.schedule ?? null); } catch { /* no banner: the result itself is unaffected */ }
        }
      } catch (err: any) {
        if (cancelled) return;
        if (olympiadErrorCode(err) === 'NOT_SUBMITTED') {
          navigate(`/student/olympiad/${examId}/take`, { replace: true });
          return;
        }
        setError(olympiadErrorMessage(err, 'Unable to load your result.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [examId, navigate]);

  const filtered = useMemo(() => (filter === 'ALL' ? review : review.filter(r => r.status === filter)), [review, filter]);

  if (loading) {
    return (
      <Shell>
        <div className="flex items-center justify-center gap-3 py-24 text-sm text-text-secondary">
          <Loader2 className="w-5 h-5 animate-spin text-brand-primary" /> Loading your result…
        </div>
      </Shell>
    );
  }

  if (hidden && !error) return <Shell><TestCompletionScreen completion={completion} /></Shell>;

  if (error || !result || !exam) {
    return (
      <Shell>
        <div className="card-soft p-10 text-center max-w-md mx-auto">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-danger-soft text-danger flex items-center justify-center mb-4">
            <AlertCircle className="w-7 h-7" />
          </div>
          <h2 className="font-heading font-bold text-lg text-text-primary mb-1">Result unavailable</h2>
          <p className="text-sm text-text-secondary">{error || 'No result was found for this examination.'}</p>
        </div>
      </Shell>
    );
  }

  const totalQ = result.totalQuestions ?? exam.totalQuestions;
  const autoNote = result.submissionType === 'TIMER' || result.submissionType === 'SYSTEM'
    ? 'Submitted automatically when the time ran out.'
    : null;

  const statCards = [
    { label: 'Correct', value: result.correctCount },
    { label: 'Wrong', value: result.wrongCount },
    { label: 'Unanswered', value: result.unansweredCount },
    { label: 'Accuracy', value: `${result.accuracy}%` },
    { label: 'Total Questions', value: totalQ },
    { label: 'Attempted', value: result.attemptedCount },
  ];

  const filters: { key: Filter; label: string; count: number }[] = [
    { key: 'ALL', label: 'All', count: review.length },
    { key: 'CORRECT', label: 'Correct', count: review.filter(r => r.status === 'CORRECT').length },
    { key: 'INCORRECT', label: 'Incorrect', count: review.filter(r => r.status === 'INCORRECT').length },
    { key: 'NOT_ATTEMPTED', label: 'Not Attempted', count: review.filter(r => r.status === 'NOT_ATTEMPTED').length },
  ];

  return (
    <Shell>
      {schedule && <InterviewScheduleBanner info={schedule} />}
      {/* Score hero */}
      <div className="card-soft rounded-2xl p-6 border border-brand-primary/30 relative overflow-hidden mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5 mt-1">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="p-2 rounded-xl bg-warning-soft text-warning"><Trophy className="w-5 h-5" /></span>
              <span className="text-xs font-bold text-brand-primary">Your Result</span>
              <span className="badge-success text-xs py-0.5 px-2 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Completed</span>
            </div>
            <h1 className="page-title">{exam.title}</h1>
            <p className="text-xs text-text-secondary mt-1">{exam.accessMode === 'approval' ? `${exam.category || 'BE Engineering'} · Mock test by ${exam.conductedBy || 'LearnIQ'}` : `Standard ${exam.standard} · ${exam.conductedBy ? `Exam by ${exam.conductedBy}` : 'LearnIQ Olympiad'}`}</p>
            {autoNote && <p className="text-xs text-warning mt-2">{autoNote}</p>}
          </div>
          <div className="flex items-center gap-4 self-start sm:self-auto">
            <div className="text-center px-5 py-3 rounded-2xl bg-brand-soft border border-brand-primary/30">
              <p className="text-xs text-text-muted font-semibold">Score</p>
              <p className="font-heading font-extrabold text-3xl text-text-primary" data-testid="olympiad-score">
                {result.score}<span className="text-lg text-text-muted">/{result.totalMarks}</span>
              </p>
            </div>
            <div className="text-center px-5 py-3 rounded-2xl bg-success-soft border border-success/30">
              <p className="text-xs text-text-muted font-semibold">Percentage</p>
              <p className="font-heading font-extrabold text-3xl text-text-primary">{result.percentage}%</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6 text-xs">
          <div className="flex items-center gap-2 p-3 rounded-xl bg-surface-alt border border-border-subtle">
            <Clock className="w-4 h-4 text-brand-primary flex-shrink-0" />
            <div><p className="text-text-muted">Time taken</p><p className="font-semibold text-text-primary">{formatDuration(result.timeTakenSeconds)}</p></div>
          </div>
          <div className="flex items-center gap-2 p-3 rounded-xl bg-surface-alt border border-border-subtle sm:col-span-2">
            <Calendar className="w-4 h-4 text-brand-primary flex-shrink-0" />
            <div><p className="text-text-muted">Submitted on</p><p className="font-semibold text-text-primary">{formatISTDateTime(result.submittedAt)}</p></div>
          </div>
        </div>
      </div>

      {/* Official outcome + BOTH certificates (result + participation) for every submitted exam, at any score */}
      {exam.accessMode !== 'approval' && (
        <CertificateBanner examId={examId} result={result} certificate={certificate} participation={participation} releaseAt={exam.resultsReleaseAt} onCertificates={(c) => { setCertificate(c.certificate); setParticipation(c.participation); }} />
      )}

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        {statCards.map(s => (
          <div key={s.label} className="card-soft px-3.5 py-3"><p className="text-sm text-text-secondary leading-tight">{s.label}</p><p className="font-heading text-[1.375rem] leading-snug font-semibold text-text-primary">{s.value}</p></div>
        ))}
      </div>

      {/* Section-wise */}
      {result.sectionResults?.length > 0 && (
        <div className="card-soft rounded-2xl p-5 mb-6">
          <h2 className="font-heading font-bold text-sm text-text-primary mb-3 flex items-center gap-2">
            <Award className="w-4 h-4 text-brand-primary" /> Section-wise Performance
          </h2>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table, scroll sideways for more">
            <table className="w-full text-xs min-w-[480px]">
              <thead>
                <tr className="text-left text-text-muted border-b border-border-subtle">
                  <th className="py-2 pr-3 font-semibold">Section</th>
                  <th className="py-2 pr-3 font-semibold">Score</th>
                  <th className="py-2 pr-3 font-semibold">Correct</th>
                  <th className="py-2 pr-3 font-semibold">Wrong</th>
                  <th className="py-2 font-semibold">Unanswered</th>
                </tr>
              </thead>
              <tbody>
                {result.sectionResults.map(s => (
                  <tr key={s.subject} className="border-b border-border-subtle last:border-0">
                    <td className="py-2 pr-3 font-medium text-text-primary">{s.subject}</td>
                    <td className="py-2 pr-3 text-text-secondary">{s.score}/{s.maxScore}</td>
                    <td className="py-2 pr-3 text-success">{s.correct}</td>
                    <td className="py-2 pr-3 text-danger">{s.wrong}</td>
                    <td className="py-2 text-text-secondary">{s.unanswered}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Review */}
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2 className="font-heading font-bold text-lg text-text-primary">Question-wise Review</h2>
          <div className="flex gap-1.5 self-start overflow-x-auto max-w-full">
            {filters.map(f => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={`px-3 min-h-[44px] rounded-xl border text-sm font-semibold whitespace-nowrap ${
                  filter === f.key ? 'border-brand-primary bg-brand-soft text-brand-primary' : 'border-border-subtle bg-surface text-text-secondary hover:bg-surface-alt'
                }`}
              >
                {f.label} ({f.count})
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="card-soft p-8 text-center text-sm text-text-secondary">No questions in this category.</div>
        ) : (
          <div className="space-y-4">
            {filtered.map(item => {
              const meta = statusMeta[item.status];
              const Icon = meta.icon;
              return (
                <div key={item._id} className="card-soft rounded-2xl p-5" data-testid="olympiad-review-item">
                  <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-brand-soft text-brand-primary">Q{item.questionNumber}</span>
                      {item.subject && <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-surface-alt border border-border-subtle text-text-secondary">{item.subject}</span>}
                    </div>
                    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border flex items-center gap-1 ${meta.cls}`}>
                      <Icon className="w-3.5 h-3.5" /> {meta.label}
                      <span>· {item.marksAwarded}/{item.marks}</span>
                    </span>
                  </div>

                  <QuestionBody number={item.questionNumber} text={item.questionText} textMr={item.questionTextMr} visual={item.visual} image={item.image} size="md" />

                  <div className="mt-4 space-y-2">
                    {item.options.map((opt, i) => {
                      const isCorrect = i === item.correctAnswer;
                      const isYours = i === item.selectedOption;
                      let cls = 'border-border-subtle bg-surface';
                      if (isCorrect) cls = 'border-success bg-success-soft';
                      else if (isYours) cls = 'border-danger bg-danger-soft';
                      return (
                        <div key={i} className={`flex items-start gap-3 p-3 rounded-xl border-2 ${cls}`}>
                          <span className="flex-shrink-0 w-6 h-6 rounded-full bg-surface-alt border border-border-subtle text-xs font-bold flex items-center justify-center text-text-secondary">{LETTERS[i]}</span>
                          <span className="text-sm text-text-primary flex-1 break-words">{opt}</span>
                          <span className="flex flex-col items-end gap-0.5 text-xs font-bold whitespace-nowrap">
                            {isYours && <span className={isCorrect ? 'text-success' : 'text-danger'}>Your answer</span>}
                            {isCorrect && <span className="text-success">Correct answer</span>}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <p className="text-text-secondary">
                      <span className="font-semibold text-text-primary">Your answer: </span>
                      {item.selectedOption === null ? 'Not attempted' : `${LETTERS[item.selectedOption]}. ${item.options[item.selectedOption]}`}
                    </p>
                    <p className="text-text-secondary">
                      <span className="font-semibold text-text-primary">Correct answer: </span>
                      {`${LETTERS[item.correctAnswer]}. ${item.options[item.correctAnswer]}`}
                    </p>
                  </div>
                  {item.explanation && (
                    <p className="mt-3 text-xs text-text-secondary bg-surface-alt border border-border-subtle rounded-xl p-3 whitespace-pre-wrap">
                      <span className="font-semibold text-text-primary">Explanation: </span>{item.explanation}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Shell>
  );
};

export default OlympiadResultPage;
