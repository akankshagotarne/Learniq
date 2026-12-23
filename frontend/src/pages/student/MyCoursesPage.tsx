import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Star, CheckCircle2, PlayCircle } from 'lucide-react';
import Sidebar from '../../components/layout/Sidebar';
import api from '../../services/api';
import { Enrollment } from '../../types';
import { getCourseThumbnail, getTeacherPhoto } from '../../utils/courseImage';

const getSubjectBadgeClass = (subject: string) => {
  const s = (subject || '').toLowerCase();
  if (s.includes('math')) return 'badge-subject-math';
  if (s.includes('science') || s.includes('evs')) return 'badge-subject-science';
  if (s.includes('marathi') || s.includes('english') || s.includes('language')) return 'badge-subject-languages';
  return 'badge-primary';
};

const MyCoursesPage: React.FC = () => {
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/student/enrolled')
      .then(r => setEnrollments(r.data.enrollments || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="flex min-h-screen bg-page transition-colors">
      <Sidebar />
      <main className="app-main">
        <div className="p-4 lg:px-8 lg:py-6 max-w-7xl mx-auto">
          <div className="mb-4">
            <h1 className="page-title mb-1">My Courses</h1>
            <p className="text-text-secondary text-sm">Courses you've purchased or enrolled in — pick up right where you left off.</p>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="card-soft h-80 rounded-2xl animate-pulse bg-surface-alt" />
              ))}
            </div>
          ) : enrollments.length === 0 ? (
            <div className="card-soft p-12 text-center">
              <div className="w-16 h-16 rounded-full bg-brand-primary/10 text-brand-primary flex items-center justify-center mx-auto mb-4">
                <BookOpen className="w-8 h-8" />
              </div>
              <h3 className="font-heading font-semibold text-text-primary text-lg mb-2">No courses yet</h3>
              <p className="text-text-secondary text-sm max-w-sm mx-auto mb-5">
                You haven't purchased or enrolled in any courses. Browse the catalog to get started.
              </p>
              <Link to="/courses" className="btn-primary text-xs px-4 py-2 inline-block">Browse Courses</Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {enrollments.map(enr => {
                const course = enr.course;
                if (!course) return null;
                const teacher = course.teacher as any;
                const pct = Math.min(100, Math.max(0, enr.completionPercentage || 0));

                return (
                  <Link
                    key={enr._id}
                    to={`/courses/${course._id}`}
                    className="bg-surface border border-border-subtle rounded-2xl overflow-hidden  hover: transition-all duration-200 group flex flex-col"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden relative bg-surface-alt">
                      <img
                        src={getCourseThumbnail(course)}
                        alt={course.title}
                        className="w-full h-full object-cover object-top group- transition-transform duration-300"
                        onError={e => { (e.target as HTMLImageElement).src = getCourseThumbnail(course); }}
                      />
                      <div className="absolute top-3 left-3">
                        <span className={`badge ${getSubjectBadgeClass(course.subject)} text-xs`}>
                          {course.subject}
                        </span>
                      </div>
                      <div className="absolute top-3 right-3">
                        {enr.isCompleted ? (
                          <span className="badge-free text-xs flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Completed
                          </span>
                        ) : (
                          <span className="badge bg-white/90 text-text-primary backdrop-blur-sm border border-white/40 font-semibold text-xs">
                            {pct}% done
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-5 flex-1 flex flex-col">
                      <div className="flex-1">
                        <span className="text-xs font-semibold text-brand-primary">Std {course.standard}</span>
                        <h3 className="font-display font-semibold text-base text-text-primary leading-snug mt-1 mb-2 line-clamp-2 group-hover:text-brand-primary transition-colors">
                          {course.title}
                        </h3>

                        {teacher && (
                          <div className="flex items-center gap-2 mb-3">
                            <img
                              src={getTeacherPhoto(teacher, course.subject)}
                              alt={teacher.name}
                              className="w-6 h-6 rounded-full object-cover border border-border-subtle"
                              onError={e => { (e.target as HTMLImageElement).src = getTeacherPhoto(null, course.subject); }}
                            />
                            <span className="text-text-secondary text-xs font-medium truncate">{teacher.name}</span>
                          </div>
                        )}

                        {/* Progress bar */}
                        <div className="mb-1">
                          <div className="w-full h-1.5 bg-surface-alt rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${enr.isCompleted ? 'bg-accent-mint' : 'bg-brand-fill'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-xs text-text-muted mb-4">
                          <span>{pct}% complete</span>
                          <span className="flex items-center gap-1">
                            <Star className="w-3 h-3 text-warning fill-[#FFC24B]" /> {course.rating || '4.8'}
                          </span>
                        </div>
                      </div>

                      <span className="btn-primary text-xs px-4 py-2.5 w-full flex items-center justify-center gap-1.5">
                        <PlayCircle className="w-3.5 h-3.5" />
                        {pct > 0 ? 'Continue Learning' : 'Start Learning'}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default MyCoursesPage;
