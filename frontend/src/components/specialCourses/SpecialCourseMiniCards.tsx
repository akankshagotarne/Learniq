import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays, Clock, Rocket, Sparkles } from 'lucide-react';
import { specialCoursesApi, type SpecialCourse } from '../../services/specialCourses';
import { OfferBadge, PriceBlock } from './SpecialCourseParts';

/**
 * The January 2027 2-Week Courses as compact cards (used on the Subscription page).
 * They are ONE-TIME purchases, separate from the Monthly Subscription: "Enrol now" opens the course's own Review & Pay
 * on the 2-Week Courses page. Prices, eligibility and deadlines come from the server. Absent while loading or on error.
 */
const SpecialCourseMiniCards: React.FC<{ title?: string; note?: string }> = ({ title = '2-Week Courses · January 2027', note = 'One-time payment for Std 1 to 9 — not part of the Monthly Subscription. 6 live lectures, 2 tests and 1 one-to-one interview.' }) => {
  const [courses, setCourses] = useState<SpecialCourse[] | null>(null);
  const navigate = useNavigate();
  useEffect(() => { let on = true; specialCoursesApi.list().then((r) => { if (on) setCourses(r.courses); }).catch(() => {}); return () => { on = false; }; }, []);
  if (!courses || !courses.length) return null;
  return (
    <section aria-label={title} className="space-y-3" data-testid="subscription-special-courses">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-heading font-bold text-text-primary">{title}</h2>
          <p className="text-sm text-text-secondary">{note}</p>
        </div>
        <Link to="/student/special-courses" className="text-sm font-semibold text-brand-primary hover:underline min-h-[44px] inline-flex items-center">View timetable & details</Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {courses.map((c) => {
          const Icon = c.code === 'SPACE' ? Rocket : Sparkles;
          const elig = c.eligibility;
          let action: React.ReactNode;
          if (c.enrollment) action = <Link to={`/student/special-courses/enrollments/${c.enrollment.id}`} className="btn-primary w-full py-3 rounded-xl text-sm font-semibold inline-flex justify-center" data-testid={`sub-open-${c.id}`}>You're enrolled · Open course</Link>;
          else if (elig && !elig.eligible) action = <p className="rounded-xl border border-border-subtle bg-surface-alt p-3 text-sm text-text-secondary" data-testid={`sub-ineligible-${c.id}`}>{elig.reason}</p>;
          else if (!c.registration.open) action = <button type="button" disabled className="btn-primary w-full py-3 rounded-xl text-sm font-semibold">{c.registration.state === 'closed' ? 'Registration closed' : 'Not open yet'}</button>;
          else action = <button type="button" onClick={() => navigate('/student/special-courses', { state: { enrol: c.id } })} className="btn-primary w-full py-3 rounded-xl text-sm font-semibold" data-testid={`sub-enrol-${c.id}`}>Enrol now · ₹{c.price}</button>;
          return (
            <article key={c.id} className="rounded-2xl border border-border-subtle bg-surface p-5 flex flex-col gap-3 min-w-0" data-testid={`sub-course-${c.id}`}>
              <div className="flex items-start justify-between gap-3">
                <span className="w-10 h-10 rounded-xl bg-brand-soft text-brand-primary inline-flex items-center justify-center shrink-0" aria-hidden><Icon className="w-5 h-5" /></span>
                <OfferBadge label={c.offerLabel} />
              </div>
              <h3 className="font-heading font-bold text-lg text-text-primary break-words">{c.title}</h3>
              <PriceBlock course={c} size="md" />
              <div className="grid gap-1 text-sm text-text-secondary">
                <p className="flex items-start gap-1.5"><CalendarDays className="w-4 h-4 mt-0.5 shrink-0 text-brand-primary" aria-hidden /><span><b className="font-semibold text-text-primary">{c.datesText}</b> · 7:30 PM IST</span></p>
                {c.registration.open && !c.enrollment && <p className="flex items-start gap-1.5"><Clock className="w-4 h-4 mt-0.5 shrink-0 text-warning" aria-hidden /><span>Registration closes {c.registration.closesText}</span></p>}
              </div>
              <div className="mt-auto">{action}</div>
            </article>
          );
        })}
      </div>
    </section>
  );
};

export default SpecialCourseMiniCards;
