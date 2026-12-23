import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, BarChart2, CheckCircle, ClipboardList, Radio, Ticket, Video, XCircle } from 'lucide-react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { RowLink } from '../components/ui/page';
import api from '../services/api';
import { Course, LiveSession } from '../types';
import { getCourseThumbnail } from '../utils/courseImage';
import { COURSES_ENABLED } from '../constants/features';

/** Public download link of the Android app (a GitHub release asset, so the big file never lives in the website repo). */
const ANDROID_APP_URL = 'https://github.com/akankshagotarne/Learniq/releases/download/android-app-v13/LearnIQ-arm64.apk';

function AndroidLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="#3DDC84" aria-hidden="true">
      <path d="M17.6 9.5a5.6 5.6 0 0 0-11.2 0h11.2ZM8.9 7.3a.7.7 0 1 1 0-1.4.7.7 0 0 1 0 1.4Zm6.2 0a.7.7 0 1 1 0-1.4.7.7 0 0 1 0 1.4ZM6.4 10.3v6.4c0 .6.5 1.1 1.1 1.1h.9v2.4a1.2 1.2 0 0 0 2.4 0v-2.4h2.4v2.4a1.2 1.2 0 0 0 2.4 0v-2.4h.9c.6 0 1.1-.5 1.1-1.1v-6.4H6.4ZM4.1 10.3a1.2 1.2 0 0 0-1.2 1.2v4.5a1.2 1.2 0 0 0 2.4 0v-4.5a1.2 1.2 0 0 0-1.2-1.2Zm15.8 0a1.2 1.2 0 0 0-1.2 1.2v4.5a1.2 1.2 0 0 0 2.4 0v-4.5a1.2 1.2 0 0 0-1.2-1.2Z" />
      <path d="m7.7 4.6 1 1.6M16.3 4.6l-1 1.6" stroke="#3DDC84" strokeWidth="0.9" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** A real question of the kind used in the exams, so a visitor can try the format before registering. Nothing is stored. */
const SAMPLE = { q: 'A train travels 180 km in 3 hours. At the same speed, how far will it travel in 5 hours?', options: ['240 km', '300 km', '360 km', '900 km'], answer: 1, why: '180 ÷ 3 = 60 km in one hour, so 60 × 5 = 300 km.' };

const TryQuestion: React.FC = () => {
  const [picked, setPicked] = useState<number | null>(null);
  const right = picked === SAMPLE.answer;
  return (
    <section className="card-soft p-5 sm:p-6" aria-labelledby="try-title" data-testid="sample-question">
      <h2 id="try-title" className="font-heading text-lg font-semibold text-text-primary">Try one question</h2>
      <p className="mt-2 text-base text-text-primary">{SAMPLE.q}</p>
      <div className="mt-4 grid gap-2.5" role="group" aria-label="Answers">
        {SAMPLE.options.map((o, i) => {
          const chosen = picked === i;
          const tone = picked === null ? 'border-border-strong hover:border-brand-primary hover:bg-brand-soft' : i === SAMPLE.answer ? 'border-success bg-success-soft' : chosen ? 'border-danger bg-danger-soft' : 'border-border-subtle';
          return (
            <button key={o} type="button" onClick={() => setPicked(i)} aria-pressed={chosen} className={`flex items-center gap-3 min-h-[48px] px-3 rounded-xl border-[1.5px] bg-surface text-left text-text-primary ${tone}`}>
              <span className="w-7 h-7 flex-shrink-0 rounded-full border border-border-strong inline-flex items-center justify-center text-sm font-semibold" aria-hidden>{'ABCD'[i]}</span>
              <span className="flex-1">{o}</span>
              {picked !== null && i === SAMPLE.answer && <CheckCircle className="w-5 h-5 text-success" aria-label="Correct answer" />}
              {chosen && !right && <XCircle className="w-5 h-5 text-danger" aria-label="Your answer, not correct" />}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-sm text-text-secondary min-h-[2.75rem]" role="status">{picked === null ? 'Choose an answer to see the explanation.' : `${right ? 'Correct.' : 'Not quite.'} ${SAMPLE.why}`}</p>
    </section>
  );
};

const FEATURES = [
  { icon: ClipboardList, title: 'Olympiad exams for Standard 1 to 10', text: 'Take the exam online in its exam window. Answers save by themselves and the paper submits when time ends.' },
  { icon: Video, title: 'Interview with a teacher', text: 'Events that include an interview add a one-to-one video call with a LearnIQ teacher after your exam.' },
  { icon: Radio, title: 'Live classes', text: 'Join your teacher from the browser. See, hear and ask questions during the class.' },
  { icon: Award, title: 'Results and certificates', text: 'See your marks section by section when results are published, and download certificates that anyone can verify online.' },
  { icon: BarChart2, title: 'Leaderboard for your standard', text: 'Find out where you stand among the students of your own standard.' },
  { icon: Ticket, title: 'Exam credits', text: 'Refer a friend and earn a credit that unlocks an exam or an interview.' },
];
const STEPS = [
  ['Create your account', 'Register with a phone number and choose your standard.'],
  ['Unlock an exam', 'Pay online or use an exam credit. Free exams open straight away.'],
  ['Take the exam', 'Start any time while the exam window is open.'],
  ['Get your result', 'Download your result and certificates after they are published.'],
];

const HomePage: React.FC = () => {
  const [courses, setCourses] = useState<Course[]>([]);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);

  useEffect(() => {
    if (COURSES_ENABLED) api.get('/courses?limit=6').then(r => setCourses(r.data.courses || [])).catch(() => {});
    api.get('/live-sessions?status=live').then(r => setLiveSessions((r.data.sessions || []).filter((s: LiveSession) => s.status === 'live'))).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-page text-text-primary">
      <Navbar />
      <main>
        <section className="pt-24 sm:pt-28 pb-12 sm:pb-16 bg-surface-alt border-b border-border-subtle">
          <div className="page-container grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-10 lg:gap-14 items-center">
            <div>
              <h1 className="font-heading font-semibold text-[2.375rem] sm:text-5xl lg:text-[3.5rem] leading-[1.1] tracking-tight text-text-primary">Learn Smarter.<br />Grow Better.</h1>
              <p className="mt-4 text-base sm:text-lg text-text-secondary leading-relaxed max-w-xl">Online Olympiad exams for Standard 1 to 10, with teacher interviews, live classes and certificates you can verify.</p>
              <div className="mt-6 flex flex-wrap items-center gap-3" data-testid="hero-ctas">
                <Link to="/register" data-testid="cta-get-started" className="btn-primary !min-h-[48px] px-6 text-base w-full sm:w-auto">Get Started</Link>
                <Link to="/login" data-testid="cta-log-in" className="btn-secondary !min-h-[48px] px-6 text-base flex-1 sm:flex-none">Log In</Link>
                <Link to="/register" data-testid="cta-sign-up" className="btn-secondary !min-h-[48px] px-6 text-base flex-1 sm:flex-none">Sign Up</Link>
                <a href={ANDROID_APP_URL} download="LearnIQ-arm64.apk" data-testid="cta-download-app" className="btn-secondary !min-h-[48px] px-6 text-base w-full sm:w-auto"><AndroidLogo className="w-5 h-5" /> Download App</a>
              </div>
              <p className="mt-3 text-sm text-text-secondary">Android app (APK). After downloading, open the file to install it.</p>
            </div>
            <TryQuestion />
          </div>
        </section>

        {liveSessions.length > 0 && (
          <section className="pt-10"><div className="page-container">
            <h2 className="font-heading text-xl font-semibold mb-3">Live now</h2>
            <div className="row-list">{liveSessions.slice(0, 3).map(s => <RowLink key={s._id} to={`/live/${s.sessionCode}`} icon={Radio} live title={s.title} detail={`${s.subject}, Std ${s.standard}`} right={<span className="badge-live">Live now</span>} />)}</div>
          </div></section>
        )}

        <section className="py-12 sm:py-16"><div className="page-container">
          <h2 className="font-heading text-2xl sm:text-3xl font-semibold">What you can do on LearnIQ</h2>
          <ul className="mt-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-8">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <Icon className="w-6 h-6 text-brand-primary" aria-hidden />
                <h3 className="mt-3 font-heading text-[1.0625rem] font-semibold">{title}</h3>
                <p className="mt-1 text-[0.9375rem] leading-relaxed text-text-secondary">{text}</p>
              </li>
            ))}
          </ul>
        </div></section>

        <section className="py-12 sm:py-16 bg-surface-alt border-y border-border-subtle"><div className="page-container">
          <h2 className="font-heading text-2xl sm:text-3xl font-semibold">How it works</h2>
          <ol className="mt-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="flex lg:block gap-4">
                <span className="w-9 h-9 flex-shrink-0 rounded-full bg-brand-primary text-white font-heading font-semibold inline-flex items-center justify-center" aria-hidden>{i + 1}</span>
                <div className="lg:mt-3"><h3 className="font-heading text-[1.0625rem] font-semibold">{title}</h3><p className="mt-0.5 text-[0.9375rem] text-text-secondary">{text}</p></div>
              </li>
            ))}
          </ol>
        </div></section>

        {/* Courses (hidden while the course feature is switched off) */}
        {COURSES_ENABLED && courses.length > 0 && (
          <section className="py-12 sm:py-16"><div className="page-container">
            <div className="flex items-center justify-between gap-3"><h2 className="font-heading text-2xl font-semibold">Popular courses</h2><Link to="/courses" className="link-btn">See all</Link></div>
            <div className="mt-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {courses.map(c => (
                <Link key={c._id} to={`/courses/${c._id}`} className="card-soft overflow-hidden hover:border-brand-primary">
                  <img src={getCourseThumbnail(c)} alt="" className="w-full aspect-[4/3] object-cover object-top" />
                  <span className="block p-4"><span className="block font-semibold">{c.title}</span><span className="block text-sm text-text-secondary">{c.subject}, Std {c.standard}, {c.isFree ? 'free' : `₹${c.price}`}</span></span>
                </Link>
              ))}
            </div>
          </div></section>
        )}

        <section className="py-12 sm:py-16"><div className="page-container flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div><h2 className="font-heading text-2xl sm:text-3xl font-semibold">Ready for your next Olympiad?</h2><p className="mt-1 text-text-secondary">Creating an account is free.</p></div>
          <div className="flex flex-wrap gap-3"><Link to="/register" className="btn-primary !min-h-[48px] px-6">Create account</Link><Link to="/contact" className="btn-secondary !min-h-[48px] px-6">Ask a question</Link></div>
        </div></section>
      </main>
      <Footer />
    </div>
  );
};

export default HomePage;
