import React, { useEffect, useState } from 'react';
import { ProctoringBadges, ProctoringReviewDialog } from '../../proctoring/ProctoringReview';
import { useParams, Link } from 'react-router-dom';
import { Clock, ChevronLeft, Search, CheckCircle, AlertTriangle, Check } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import api from '../../services/api';
import { Exam, ExamAttempt } from '../../types';
import toast from 'react-hot-toast';

interface QuestionAnalytic {
  questionId: string;
  question: string;
  correctAnswer: number;
  totalAnswered: number;
  correctCount: number;
  correctRate: number;
  optionCounts: number[];
}

const ExamResultsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [exam, setExam] = useState<Exam | null>(null);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [questionAnalytics, setQuestionAnalytics] = useState<QuestionAnalytic[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'students' | 'questions'>('students');
  const [searchQuery, setSearchQuery] = useState('');
  const [reviewSession, setReviewSession] = useState<string | null>(null);
  const [flaggedOnly, setFlaggedOnly] = useState(false);

  useEffect(() => {
    fetchResults();
  }, [id]);

  const fetchResults = async () => {
    setLoading(true);
    try {
      const res = await api.get(`/teacher/exams/${id}/attempts`);
      setExam(res.data.exam);
      setAttempts(res.data.attempts || []);
      setQuestionAnalytics(res.data.questionAnalytics || []);
    } catch (err: any) {
      toast.error('Failed to load exam results.');
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const s = sec % 60;
    return `${mins.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const filteredAttempts = attempts.filter(a => {
    const student = typeof a.student === 'object' ? a.student : null;
    const name = student?.name || '';
    const email = student?.email || '';
    if (flaggedOnly && !a.proctoring?.reviewRequired) return false;
    return name.toLowerCase().includes(searchQuery.toLowerCase()) || email.toLowerCase().includes(searchQuery.toLowerCase());
  });
  const flaggedCount = attempts.filter(a => a.proctoring?.reviewRequired).length;

  // Analytics aggregates
  const totalSubmissions = attempts.length;
  const avgPercentage = totalSubmissions > 0
    ? Math.round(attempts.reduce((sum, a) => sum + (a.percentage || 0), 0) / totalSubmissions)
    : 0;
  const highestScore = totalSubmissions > 0
    ? Math.max(...attempts.map(a => a.score))
    : 0;
  const passingMarks = exam?.passingMarks || 0;
  const passCount = attempts.filter(a => a.score >= passingMarks).length;
  const passRate = totalSubmissions > 0 ? Math.round((passCount / totalSubmissions) * 100) : 0;

  if (loading) {
    return (
      <div className="min-h-screen bg-page flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-3 border-brand-primary/30 border-t-brand-primary rounded-full animate-spin mx-auto mb-3" />
          <p className="text-text-muted text-sm">Aggregating class performance data...</p>
        </div>
      </div>
    );
  }

  if (!exam) {
    return (
      <div className="flex min-h-screen bg-page">
        <Sidebar />
        <main className="app-main text-center">
         <div className="p-8">
          <p className="text-text-muted text-sm">Exam not found.</p>
          <Link to="/teacher/exams" className="btn-primary mt-4 inline-block text-xs">
            Back to Exams
          </Link>
         </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-page transition-colors">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-7xl mx-auto space-y-4">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border-subtle pb-4">
            <div>
              <Link
                to="/teacher/exams"
                className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-text-muted hover:text-text-primary mb-1"
              >
                <ChevronLeft className="w-4 h-4" /> Back to Exams
              </Link>
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <span className="badge-primary text-xs py-0 px-2 font-bold">
                  Std {exam.standard} • {exam.subject}
                </span>
                {exam.chapter && (
                  <span className="text-xs text-text-muted font-medium">
                    Chapter: {exam.chapter}
                  </span>
                )}
              </div>
              <h1 className="page-title">
                {exam.title}
              </h1>
            </div>

            <div className="flex items-center gap-3">
              <Link
                to={`/teacher/exams/${exam._id}/edit`}
                className="btn-secondary"
              >
                Edit Exam
              </Link>
            </div>
          </div>

          {/* Overview Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="card-soft px-3.5 py-3"><p className="text-sm text-text-secondary leading-tight">Total Submissions</p><p className="font-heading text-[1.375rem] leading-snug font-semibold text-text-primary break-words">{totalSubmissions}</p></div>

            <div className="card-soft px-3.5 py-3"><p className="text-sm text-text-secondary leading-tight">Class Average</p><p className="font-heading text-[1.375rem] leading-snug font-semibold text-text-primary break-words">{avgPercentage}%</p></div>

            <div className="card-soft px-3.5 py-3"><p className="text-sm text-text-secondary leading-tight">Highest Score</p><p className="font-heading text-[1.375rem] leading-snug font-semibold text-text-primary break-words">
                  {highestScore} <span className="text-xs text-text-muted">/ {exam.totalMarks}</span>
                </p></div>

            <div className="card-soft px-3.5 py-3"><p className="text-sm text-text-secondary leading-tight">Passing Rate</p><p className="font-heading text-[1.375rem] leading-snug font-semibold text-text-primary break-words">{passRate}%</p></div>
          </div>

          {/* Navigation Tabs */}
          <div className="scroll-row border-b border-border-subtle">
            <button
              onClick={() => setActiveTab('students')}
              className={`flex-shrink-0 min-h-[44px] px-3 text-sm font-semibold border-b-[3px] whitespace-nowrap ${
                activeTab === 'students'
                  ? 'border-brand-primary text-brand-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              Student Submissions ({totalSubmissions})
            </button>
            <button
              onClick={() => setActiveTab('questions')}
              className={`flex-shrink-0 min-h-[44px] px-3 text-sm font-semibold border-b-[3px] whitespace-nowrap ${
                activeTab === 'questions'
                  ? 'border-brand-primary text-brand-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              Question Analytics ({questionAnalytics.length})
            </button>
          </div>

          {/* TAB 1: Student Submissions */}
          {activeTab === 'students' && (
            <div className="card-soft rounded-2xl border border-border-subtle bg-surface overflow-hidden">
              <div className="p-4 border-b border-border-subtle flex items-center justify-between gap-3">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                  <input
                    type="text"
                    placeholder="Search student by name or email..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="input-field !pl-9"
                  />
                </div>
                {exam.proctoring?.enabled || flaggedCount > 0 ? (
                  <label className="flex items-center gap-2 text-xs text-text-secondary flex-shrink-0 cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 accent-brand-primary" checked={flaggedOnly} onChange={e => setFlaggedOnly(e.target.checked)} data-testid="flagged-only" />
                    Needs review ({flaggedCount})
                  </label>
                ) : null}
              </div>

              {filteredAttempts.length === 0 ? (
                <div className="p-12 text-center text-xs text-text-secondary">
                  No student submissions found matching your search.
                </div>
              ) : (
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table, scroll sideways for more">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-alt border-b border-border-subtle text-text-muted uppercase text-xs font-bold">
                      <tr>
                        <th className="py-3 px-4">Rank</th>
                        <th className="py-3 px-4">Student</th>
                        <th className="py-3 px-4">Score</th>
                        <th className="py-3 px-4">Percentage</th>
                        <th className="py-3 px-4">Time Taken</th>
                        <th className="py-3 px-4">Integrity / Proctoring</th>
                        <th className="py-3 px-4">Submitted At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {filteredAttempts.map((att, idx) => {
                        const studentObj = typeof att.student === 'object' ? att.student : null;
                        const eventCount = att.integrityEvents?.length || 0;

                        return (
                          <tr key={att._id} className="hover:bg-surface-alt/60 transition-colors">
                            <td className="py-3.5 px-4 font-bold text-text-primary">
                              {idx === 0 ? (
                                <span className="w-6 h-6 rounded-full bg-warning-soft text-warning flex items-center justify-center font-black text-xs">
                                  1
                                </span>
                              ) : idx === 1 ? (
                                <span className="w-6 h-6 rounded-full bg-[#A0A3C0]/20 text-text-muted flex items-center justify-center font-black text-xs">
                                  2
                                </span>
                              ) : idx === 2 ? (
                                <span className="w-6 h-6 rounded-full bg-warning-soft text-warning flex items-center justify-center font-black text-xs">
                                  3
                                </span>
                              ) : (
                                `#${idx + 1}`
                              )}
                            </td>

                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-2.5">
                                <img
                                  src={
                                    studentObj?.avatar ||
                                    `https://ui-avatars.com/api/?name=${encodeURIComponent(studentObj?.name || 'Student')}&background=ECEEFA&color=2E3A8C&size=32`
                                  }
                                  alt={studentObj?.name || 'Student'}
                                  className="w-7 h-7 rounded-full object-cover"
                                />
                                <div>
                                  <p className="font-semibold text-text-primary">
                                    {studentObj?.name || 'Unknown Student'}
                                  </p>
                                  <p className="text-xs text-text-muted">{studentObj?.email}</p>
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 px-4 font-bold text-text-primary">
                              {att.score} / {att.totalMarks}
                            </td>

                            <td className="py-3.5 px-4">
                              <span
                                className={`font-bold px-2 py-0.5 rounded-md ${
                                  att.percentage >= 75
                                    ? 'bg-success-soft text-success'
                                    : att.percentage >= 50
                                    ? 'bg-warning-soft text-warning'
                                    : 'bg-danger-soft text-danger'
                                }`}
                              >
                                {att.percentage}%
                              </span>
                            </td>

                            <td className="py-3.5 px-4 text-text-secondary">
                              <div className="flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-text-muted" />
                                <span>{formatTime(att.timeTaken)}</span>
                              </div>
                            </td>

                            <td className="py-3.5 px-4 min-w-[180px]">
                              {att.proctoring ? (
                                <div className="space-y-1.5">
                                  <ProctoringBadges summary={att.proctoring} />
                                  {att.proctoring.terminationText && att.proctoring.proctoringStatus !== 'REVIEWED' && att.submissionReason === 'PROCTORING' && (
                                    <p className="text-xs text-text-muted">{att.proctoring.terminationText}</p>
                                  )}
                                  <button type="button" onClick={() => setReviewSession(att.proctoring!.sessionId)} className="text-xs font-semibold text-brand-primary hover:underline" data-testid="open-review">
                                    {att.proctoring.reviewRequired ? 'Review events' : 'View events'}
                                  </button>
                                </div>
                              ) : eventCount > 0 ? (
                                <span className="badge-error text-xs py-0.5 px-2 flex items-center gap-1 font-semibold">
                                  <AlertTriangle className="w-3 h-3" /> {eventCount} incidents
                                </span>
                              ) : (
                                <span className="badge-success text-xs py-0.5 px-2 flex items-center gap-1 font-semibold">
                                  <CheckCircle className="w-3 h-3" /> Clean attempt
                                </span>
                              )}
                            </td>

                            <td className="py-3.5 px-4 text-text-muted text-xs">
                              {att.submittedAt ? new Date(att.submittedAt).toLocaleString() : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Per-Question Analytics */}
          {activeTab === 'questions' && (
            <div className="space-y-4">
              {questionAnalytics.map((qa, index) => {
                const isTricky = qa.correctRate < 50;

                return (
                  <div
                    key={qa.questionId || index}
                    className="card-soft p-5 rounded-2xl border border-border-subtle bg-surface space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-xl bg-brand-primary/10 text-brand-primary font-bold text-xs flex items-center justify-center">
                          Q{index + 1}
                        </span>
                        <span className="font-heading font-bold text-sm text-text-primary">
                          {qa.question}
                        </span>
                      </div>

                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                          isTricky
                            ? 'bg-danger-soft text-danger'
                            : 'bg-success-soft text-success'
                        }`}
                      >
                        {qa.correctRate}% Correct ({qa.correctCount}/{qa.totalAnswered})
                      </span>
                    </div>

                    {/* Options Breakdown Bars */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-2">
                      {qa.optionCounts.map((count, optIdx) => {
                        const isCorrectOption = qa.correctAnswer === optIdx;
                        const percentage = qa.totalAnswered > 0 ? Math.round((count / qa.totalAnswered) * 100) : 0;

                        return (
                          <div
                            key={optIdx}
                            className={`p-3 rounded-xl border flex flex-col justify-between transition-all ${
                              isCorrectOption
                                ? 'border-success bg-success-soft text-text-primary'
                                : 'border-border-subtle bg-surface-alt text-text-secondary'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <span className="font-bold flex items-center gap-1">
                                Option {String.fromCharCode(65 + optIdx)}
                                {isCorrectOption && (
                                  <span className="text-xs text-success font-extrabold flex items-center">
                                    <Check className="w-3 h-3" />
                                  </span>
                                )}
                              </span>
                              <span className="font-mono text-xs">{percentage}%</span>
                            </div>

                            {/* Bar Visualizer */}
                            <div className="h-1.5 w-full bg-border-subtle rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${isCorrectOption ? 'bg-accent-mint' : 'bg-brand-primary'}`}
                                style={{ width: `${percentage}%` }}
                              />
                            </div>

                            <span className="text-xs text-text-muted mt-2">
                              {count} students chose this
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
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

export default ExamResultsPage;
