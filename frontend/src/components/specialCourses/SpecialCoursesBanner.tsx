import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Rocket } from 'lucide-react';
import { specialCoursesApi, formatInr, type SpecialCourse } from '../../services/specialCourses';

/** Dashboard card for the January 2027 2-Week Courses. Absent while loading or if the request fails (the dashboard never breaks). */
const SpecialCoursesBanner: React.FC = () => {
  const [courses, setCourses] = useState<SpecialCourse[] | null>(null);
  useEffect(() => { let on = true; specialCoursesApi.list().then((r) => { if (on) setCourses(r.courses); }).catch(() => {}); return () => { on = false; }; }, []);
  if (!courses) return null;
  const enrolled = courses.filter((c) => c.enrollment);
  const open = courses.filter((c) => !c.enrollment && c.registration.open && c.eligibility?.eligible !== false);
  if (enrolled.length && enrolled.every((c) => c.phase === 'completed') && !open.length) return null;
  if (!enrolled.length && !open.length) return null;
  const to = enrolled.length === 1 && !open.length ? `/student/special-courses/enrollments/${enrolled[0].enrollment!.id}` : '/student/special-courses';
  return (
    <Link to={to} data-testid="special-courses-banner" className="flex items-center gap-3 rounded-2xl border border-primary/30 bg-primary/10 p-4 hover:bg-primary/15 transition-colors">
      <Rocket className="w-6 h-6 text-primary shrink-0" aria-hidden />
      <div className="min-w-0 text-sm">
        {enrolled.length ? (
          <><p className="font-semibold text-text-primary">Your 2-Week Course{enrolled.length > 1 ? 's' : ''}: {enrolled.map((c) => c.shortTitle).join(' · ')}</p>
            <p className="text-text-secondary">Join your WhatsApp group — the Google Meet link is shared there 30 minutes before each class. <span className="font-semibold text-primary">Open</span></p></>
        ) : (
          <><p className="font-semibold text-text-primary">New: 2-Week Courses for January 2027</p>
            <p className="text-text-secondary">{open.map((c) => `${c.shortTitle} ${formatInr(c.price)}${c.discount > 0 ? ` (was ${formatInr(c.mrp)})` : ''}`).join(' · ')}. 6 live lectures, 2 tests, 1 interview. <span className="font-semibold text-primary">See courses</span></p></>
        )}
      </div>
    </Link>
  );
};
export default SpecialCoursesBanner;
