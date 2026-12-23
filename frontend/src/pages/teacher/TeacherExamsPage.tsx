import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ClipboardList, Plus, Search, Filter, Clock, HelpCircle, Award, Edit3, Trash2, CheckCircle2, AlertCircle, Users, BarChart2, Globe, Lock, ShieldCheck } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import api from '../../services/api';
import { Exam } from '../../types';
import toast from 'react-hot-toast';

/** Shape of an Olympiad exam returned from /api/olympiad/teacher/exams */
interface OlympiadExam {
  _id: string;
  title: string;
  standard: number;
  startDate: string;
  endDate: string;
  durationMinutes: number;
  totalQuestions: number;
  totalMarks: number;
  fee: number;
  completedAttempts: number;
  inProgressAttempts: number;
  isPublished: boolean;
  window: 'upcoming' | 'open' | 'closed';
}


const getSubjectBadgeClass = (subject: string) => {
  const s = subject.toLowerCase();
  if (s.includes('math')) return 'badge-subject-math';
  if (s.includes('science') || s.includes('evs')) return 'badge-subject-science';
  if (s.includes('marathi') || s.includes('english') || s.includes('language')) return 'badge-subject-languages';
  return 'badge-primary';
};

const TeacherExamsPage: React.FC = () => {
  const navigate = useNavigate();
  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [standardFilter, setStandardFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');

  // Olympiad exams assigned to this teacher
  const [olympiadExams, setOlympiadExams] = useState<OlympiadExam[]>([]);
  const [olympiadLoading, setOlympiadLoading] = useState(true);

  useEffect(() => {
    fetchExams();
    fetchOlympiadExams();
  }, []);

  const fetchOlympiadExams = async () => {
    setOlympiadLoading(true);
    try {
      const res = await api.get('/olympiad/teacher/exams');
      setOlympiadExams(res.data.exams || []);
    } catch (err) {
      // Silently ignore if teacher has no olympiad exams assigned
    } finally {
      setOlympiadLoading(false);
    }
  };

  const fetchExams = async () => {
    setLoading(true);
    try {
      const res = await api.get('/teacher/exams');
      setExams(res.data.exams || []);
    } catch (err) {
      console.error('Failed to load teacher exams', err);
      toast.error('Failed to load exams.');
    } finally {
      setLoading(false);
    }
  };

  const handleTogglePublish = async (examId: string, currentStatus: boolean, questionCount: number) => {
    if (!currentStatus && questionCount === 0) {
      toast.error('Please add at least one question before publishing.');
      return;
    }

    try {
      const res = await api.put(`/exams/${examId}/publish`);
      toast.success(res.data.isPublished ? 'Exam published!' : 'Exam unpublished (saved as draft).');
      setExams(prev =>
        prev.map(e => (e._id === examId ? { ...e, isPublished: res.data.isPublished } : e))
      );
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update publish state');
    }
  };

  const handleDelete = async (examId: string, title: string) => {
    if (!window.confirm(`Are you sure you want to delete "${title}"? All student attempts will also be removed.`)) {
      return;
    }

    try {
      await api.delete(`/exams/${examId}`);
      toast.success('Exam deleted.');
      setExams(prev => prev.filter(e => e._id !== examId));
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to delete exam');
    }
  };

  const filteredExams = exams.filter(e => {
    const matchesSearch = e.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (e.subject && e.subject.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (e.chapter && e.chapter.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesStd = standardFilter === 'All' || e.standard.toString() === standardFilter;
    const matchesStatus =
      statusFilter === 'All' ||
      (statusFilter === 'Published' && e.isPublished) ||
      (statusFilter === 'Draft' && !e.isPublished);

    return matchesSearch && matchesStd && matchesStatus;
  });

  const filteredOlympiadExams = olympiadExams.filter(e => {
    const matchesSearch = !searchQuery || e.title.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStd = standardFilter === 'All' || e.standard.toString() === standardFilter;
    const matchesStatus =
      statusFilter === 'All' ||
      (statusFilter === 'Published' && e.isPublished !== false) ||
      (statusFilter === 'Draft' && e.isPublished === false);
    return matchesSearch && matchesStd && matchesStatus;
  });

  const totalExamsCount = exams.length + olympiadExams.length;
  const publishedCount = exams.filter(e => e.isPublished).length + olympiadExams.filter(e => e.isPublished !== false).length;
  const draftsCount = exams.filter(e => !e.isPublished).length + olympiadExams.filter(e => e.isPublished === false).length;
  const totalSubmissionsCount = exams.reduce((sum, e) => sum + (e.attemptCount || 0), 0) + olympiadExams.reduce((sum, e) => sum + (e.completedAttempts || 0), 0);

  return (
    <div className="flex min-h-screen bg-page transition-colors">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-7xl mx-auto">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h1 className="page-title">
                Exams</h1>
              <p className="text-text-secondary text-sm mt-0.5">
                Create exams, publish them and see how your class did.
              </p>
            </div>

            <Link
              to="/teacher/exams/new"
              className="btn-primary self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" /> Create New Exam
            </Link>
          </div>

          {/* Stats Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
            <div className="card-soft px-3.5 py-3"><p className="text-sm text-text-secondary leading-tight">Total Exams</p><p className="font-heading text-[1.375rem] leading-snug font-semibold text-text-primary break-words">{totalExamsCount}</p></div>

            <div className="card-soft px-3.5 py-3"><p className="text-sm text-text-secondary leading-tight">Published</p><p className="font-heading text-[1.375rem] leading-snug font-semibold text-text-primary break-words">{publishedCount}</p></div>

            <div className="card-soft px-3.5 py-3"><p className="text-sm text-text-secondary leading-tight">Drafts</p><p className="font-heading text-[1.375rem] leading-snug font-semibold text-text-primary break-words">{draftsCount}</p></div>

            <div className="card-soft px-3.5 py-3"><p className="text-sm text-text-secondary leading-tight">Student Submissions</p><p className="font-heading text-[1.375rem] leading-snug font-semibold text-text-primary break-words">{totalSubmissionsCount}</p></div>
          </div>

          {/* Filter Toolbar */}
          <div className="mb-5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                placeholder="Search exams by title, subject or chapter..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="input-field !pl-9 transition-all"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={standardFilter}
                aria-label="Standard"
                onChange={e => setStandardFilter(e.target.value)}
                className="input-field !w-auto"
              >
                <option value="All">All Standards</option>
                {[...Array(10)].map((_, i) => (
                  <option key={i + 1} value={String(i + 1)}>
                    Std {i + 1}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                aria-label="Status"
                onChange={e => setStatusFilter(e.target.value)}
                className="input-field !w-auto"
              >
                <option value="All">All Status</option>
                <option value="Published">Published</option>
                <option value="Draft">Draft</option>
              </select>
            </div>
          </div>

          {/* Exams List & Olympiad Section */}
          {(loading && olympiadLoading && totalExamsCount === 0) ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-5">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="card-soft h-56 rounded-2xl animate-pulse bg-surface-alt" />
              ))}
            </div>
          ) : totalExamsCount === 0 && !loading && !olympiadLoading ? (
            <div className="card-soft p-12 text-center max-w-md mx-auto my-8 bg-surface">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-brand-soft text-brand-primary flex items-center justify-center mb-4">
                <ClipboardList className="w-7 h-7" />
              </div>
              <h3 className="font-heading font-bold text-lg text-text-primary mb-1">
                No exams found
              </h3>
              <p className="text-xs text-text-secondary mb-5">
                You have not authored any exams yet. Click below to build your first standardized test.
              </p>
              <Link
                to="/teacher/exams/new"
                className="btn-primary text-xs py-2.5 px-4 inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" /> Create Your First Exam
              </Link>
            </div>
          ) : filteredExams.length === 0 && filteredOlympiadExams.length === 0 ? (
            <div className="card-soft p-12 text-center max-w-md mx-auto my-8 bg-surface">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-brand-soft text-brand-primary flex items-center justify-center mb-4">
                <Search className="w-7 h-7" />
              </div>
              <h3 className="font-heading font-bold text-lg text-text-primary mb-1">
                No matching exams
              </h3>
              <p className="text-xs text-text-secondary mb-5">
                No examinations match your active filter criteria.
              </p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setStandardFilter('All');
                  setStatusFilter('All');
                }}
                className="btn-secondary text-xs py-2 px-4"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="space-y-10">
              {/* Olympiad Exams Section */}
              {(olympiadLoading || olympiadExams.length > 0) && (
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <div>
                        <h2 className="font-heading font-semibold text-lg text-text-primary">
                          All India Olympiad Examinations
                        </h2>
                        <p className="text-xs text-text-secondary">
                          Olympiad exams assigned to you
                        </p>
                      </div>
                    </div>
                    {filteredOlympiadExams.length > 0 && (
                      <span className="badge-primary text-xs py-1 px-3">
                        {filteredOlympiadExams.length} {filteredOlympiadExams.length === 1 ? 'Exam' : 'Exams'}
                      </span>
                    )}
                  </div>

                  {olympiadLoading ? (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-5">
                      {[...Array(4)].map((_, i) => (
                        <div key={i} className="card-soft h-48 rounded-2xl animate-pulse bg-surface-alt" />
                      ))}
                    </div>
                  ) : filteredOlympiadExams.length === 0 ? (
                    <div className="card-soft p-6 text-center text-xs text-text-muted rounded-2xl bg-surface">
                      No Olympiad exams match your search or filter criteria.
                    </div>
                  ) : (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-5">
                      {filteredOlympiadExams.map(exam => {
                        const windowBadge = {
                          upcoming: { label: 'Upcoming', cls: 'bg-brand-soft text-brand-primary' },
                          open: { label: 'Open', cls: 'bg-success-soft text-success' },
                          closed: { label: 'Closed', cls: 'bg-surface-alt text-text-muted border border-border-subtle' },
                        }[exam.window];
                        return (
                          <div key={exam._id} className="card-soft p-5 flex flex-col justify-between transition-all border border-warning/30 rounded-2xl bg-surface group">
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-3">
                                <div className="flex items-center gap-1.5">
                                  <span className="badge-primary text-xs py-0 px-2">Std {exam.standard}</span>
                                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${windowBadge.cls}`}>{windowBadge.label}</span>
                                </div>
                                <span className="flex items-center gap-1 text-xs font-semibold text-warning"><ShieldCheck className="w-3.5 h-3.5" /> Olympiad</span>
                              </div>
                              <h3 className="font-heading font-bold text-base text-text-primary group-hover:text-brand-primary transition-colors line-clamp-2 mb-3">{exam.title}</h3>
                              <div className="grid grid-cols-2 gap-2 p-3 bg-surface-alt rounded-xl border border-border-subtle text-xs">
                                <div className="flex items-center gap-1.5 text-text-secondary">
                                  <Clock className="w-3.5 h-3.5 text-brand-primary flex-shrink-0" />
                                  <span>{exam.durationMinutes} mins</span>
                                </div>
                                <div className="flex items-center gap-1.5 text-text-secondary">
                                  <HelpCircle className="w-3.5 h-3.5 text-brand-primary flex-shrink-0" />
                                  <span>{exam.totalQuestions} Qs</span>
                                </div>
                                <div className="flex items-center gap-1.5 text-text-secondary">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-success flex-shrink-0" />
                                  <span>{exam.completedAttempts} submitted</span>
                                </div>
                                <div className="flex items-center gap-1.5 text-text-secondary">
                                  <Users className="w-3.5 h-3.5 text-warning flex-shrink-0" />
                                  <span>{exam.inProgressAttempts} in progress</span>
                                </div>
                              </div>
                            </div>
                            <div className="pt-3 border-t border-border-subtle mt-3">
                              <Link
                                to={`/teacher/olympiad/${exam._id}/attempts`}
                                className="btn-secondary text-xs py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 font-bold w-full"
                              >
                                <BarChart2 className="w-3.5 h-3.5 text-brand-primary" /> View Student Attempts
                              </Link>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Classroom & Practice Exams Section */}
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <div>
                      <h2 className="font-heading font-semibold text-lg text-text-primary">
                        Classroom & Practice Exams
                      </h2>
                      <p className="text-xs text-text-secondary">
                        Exams you created for your students
                      </p>
                    </div>
                  </div>
                  {filteredExams.length > 0 && (
                    <span className="badge-primary text-xs py-1 px-3">
                      {filteredExams.length} {filteredExams.length === 1 ? 'Exam' : 'Exams'}
                    </span>
                  )}
                </div>

                {loading ? (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-5">
                    {[...Array(3)].map((_, i) => (
                      <div key={i} className="card-soft h-56 rounded-2xl animate-pulse bg-surface-alt" />
                    ))}
                  </div>
                ) : filteredExams.length > 0 ? (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-5">
                    {filteredExams.map(exam => {
                      const questionCount = exam.questions?.length || exam.questionCount || 0;

                      return (
                        <div
                          key={exam._id}
                          className="card-soft p-5 flex flex-col justify-between transition-all border border-border-subtle rounded-2xl bg-surface group"
                        >
                          <div>
                            {/* Top Badges */}
                            <div className="flex items-center justify-between gap-2 mb-3">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="badge-primary text-xs py-0 px-2">
                                  Std {exam.standard}
                                </span>
                                <span className={`${getSubjectBadgeClass(exam.subject)} text-xs font-semibold px-2 py-0.5 rounded-full`}>
                                  {exam.subject}
                                </span>
                              </div>

                              <button
                                onClick={() => handleTogglePublish(exam._id, exam.isPublished, questionCount)}
                                title="Click to toggle publish status"
                                className={`text-xs font-semibold px-2.5 min-h-[36px] rounded-full flex items-center gap-1 ${
                                  exam.isPublished
                                    ? 'bg-success-soft text-success hover:bg-success-soft'
                                    : 'bg-surface-alt text-text-muted hover:text-text-primary border border-border-subtle'
                                }`}
                              >
                                {exam.isPublished ? (
                                  <>
                                    <Globe className="w-3 h-3" /> Published
                                  </>
                                ) : (
                                  <>
                                    <Lock className="w-3 h-3" /> Draft
                                  </>
                                )}
                              </button>
                            </div>

                            {/* Title & Chapter */}
                            <h3 className="font-heading font-bold text-base text-text-primary group-hover:text-brand-primary transition-colors line-clamp-2">
                              {exam.title}
                            </h3>

                            {exam.chapter && (
                              <p className="text-xs text-text-muted mt-0.5">
                                Chapter: {exam.chapter}
                              </p>
                            )}

                            {/* Specs */}
                            <div className="grid grid-cols-2 gap-2 my-4 p-3 bg-surface-alt rounded-xl border border-border-subtle text-xs">
                              <div className="flex items-center gap-1.5 text-text-secondary">
                                <Clock className="w-3.5 h-3.5 text-brand-primary flex-shrink-0" />
                                <span>{exam.durationMinutes} mins</span>
                              </div>
                              <div className="flex items-center gap-1.5 text-text-secondary">
                                <HelpCircle className="w-3.5 h-3.5 text-brand-primary flex-shrink-0" />
                                <span>{questionCount} Questions</span>
                              </div>
                              <div className="flex items-center gap-1.5 text-text-secondary">
                                <Award className="w-3.5 h-3.5 text-warning flex-shrink-0" />
                                <span>{exam.totalMarks} Marks</span>
                              </div>
                              <div className="flex items-center gap-1.5 text-text-secondary">
                                <Users className="w-3.5 h-3.5 text-success flex-shrink-0" />
                                <span>{exam.attemptCount || 0} Submissions</span>
                              </div>
                            </div>

                            {/* Negative Marking tag */}
                            {exam.negativeMarking && (
                              <div className="text-xs text-danger mb-3 flex items-center gap-1">
                                <AlertCircle className="w-3 h-3" />
                                <span>Negative Marking enabled (-{exam.negativeMarkValue} per wrong)</span>
                              </div>
                            )}
                          </div>

                          {/* Actions */}
                          <div className="pt-3 border-t border-border-subtle space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                              <Link
                                to={`/teacher/exams/${exam._id}/results`}
                                className="btn-secondary text-xs py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 font-bold"
                              >
                                <BarChart2 className="w-3.5 h-3.5 text-brand-primary" /> Analytics
                              </Link>

                              <Link
                                to={`/teacher/exams/${exam._id}/edit`}
                                className="btn-secondary text-xs py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 font-bold"
                              >
                                <Edit3 className="w-3.5 h-3.5 text-brand-primary" /> Edit Questions
                              </Link>
                            </div>

                            <div className="flex items-center justify-between pt-1">
                              <span className="text-xs text-text-muted">
                                Created {new Date(exam.createdAt).toLocaleDateString()}
                              </span>

                              <button
                                onClick={() => handleDelete(exam._id, exam.title)}
                                className="text-sm font-semibold text-danger hover:bg-danger-soft px-2.5 min-h-[40px] rounded-lg flex items-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : exams.length === 0 ? (
                  <div className="card-soft p-6 border border-dashed border-border-subtle rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4 bg-surface/50">
                    <div className="flex items-center gap-3 text-left">
                      <div className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center font-bold flex-shrink-0">
                        <ClipboardList className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-heading font-bold text-sm text-text-primary">No Classroom Exams Yet</h3>
                        <p className="text-xs text-text-secondary">Create customized MCQ question papers with negative marking rules for your students.</p>
                      </div>
                    </div>
                    <Link
                      to="/teacher/exams/new"
                      className="btn-primary text-xs py-2 px-4 inline-flex items-center gap-2 whitespace-nowrap flex-shrink-0"
                    >
                      <Plus className="w-4 h-4" /> Create Classroom Exam
                    </Link>
                  </div>
                ) : (
                  <div className="card-soft p-6 text-center text-xs text-text-muted rounded-2xl bg-surface">
                    No classroom exams match your active filter criteria.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default TeacherExamsPage;
