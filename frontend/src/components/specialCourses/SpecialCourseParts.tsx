import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, Check, Copy, Loader2, MessageCircle, Video } from 'lucide-react';
import toast from 'react-hot-toast';
import { specialCoursesApi, type Schedule, type SpecialCourse, type LectureSlot, formatInr } from '../../services/specialCourses';

/** Concept 1 - Clean & Minimal. Palette: #2E3A8C primary, #1F2861 dark, #FF6B4A accent, #1FA97D success, #E7A93B warning, #F6F7FB background. */

export const PriceBlock: React.FC<{ course: SpecialCourse; size?: 'lg' | 'md' }> = ({ course, size = 'lg' }) => (
  <div className="flex flex-wrap items-end gap-x-2 gap-y-1" data-testid={`price-${course.id}`}>
    <span className={`font-heading font-bold text-text-primary leading-none ${size === 'lg' ? 'text-3xl' : 'text-2xl'}`}>{formatInr(course.price)}</span>
    {course.discount > 0 && <span className="text-text-muted line-through text-base leading-none" aria-label={`Original price ${formatInr(course.mrp)}`}>{formatInr(course.mrp)}</span>}
    {course.discount > 0 && <span className="text-sm font-semibold text-success leading-none">You save: {formatInr(course.discount)}</span>}
    <span className="basis-full text-xs text-text-secondary">One-time payment · no auto-renew</span>
  </div>
);

export const OfferBadge: React.FC<{ label: string }> = ({ label }) => (label ? (
  <span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold tracking-wide text-white whitespace-nowrap" style={{ background: '#FF6B4A' }}>{label}</span>
) : null);

/** The mandatory notice, worded exactly as LearnIQ specified. */
export const MandatoryNotice: React.FC<{ title: string; text: string; className?: string }> = ({ title, text, className = '' }) => (
  <section role="note" aria-label={title} data-testid="whatsapp-mandatory-notice" className={`rounded-2xl border-2 p-4 sm:p-5 text-left ${className}`} style={{ borderColor: '#E7A93B', background: 'rgb(var(--c-warning-soft))' }}>
    <div className="flex items-start gap-3">
      <AlertTriangle className="w-6 h-6 shrink-0 mt-0.5 text-warning" aria-hidden />
      <div className="min-w-0">
        <h2 className="font-heading font-bold text-base sm:text-lg text-text-primary">{title}</h2>
        <p className="mt-1.5 text-sm sm:text-[0.9375rem] leading-relaxed text-text-primary">{text}</p>
      </div>
    </div>
  </section>
);

export const MeetInfo: React.FC<{ classTime?: string; expectedAt?: string }> = ({ classTime = '7:30 PM IST', expectedAt = '7:00 PM IST' }) => (
  <div className="rounded-2xl border border-border-subtle bg-surface p-4 text-sm text-left" data-testid="meet-info">
    <div className="flex items-start gap-3">
      <span className="row-icon" aria-hidden><Video className="w-[1.125rem] h-[1.125rem]" /></span>
      <div className="min-w-0">
        <p className="font-semibold text-text-primary">How to join each live class</p>
        <ul className="mt-1 space-y-1 text-text-secondary list-disc pl-4">
          <li>Classes start at <b className="text-text-primary">{classTime}</b>.</li>
          <li>Your teacher posts the Google Meet link in your WhatsApp group about 30 minutes before class — around <b className="text-text-primary">{expectedAt}</b>.</li>
          <li>Open the link from WhatsApp a few minutes early and join with your name.</li>
        </ul>
      </div>
    </div>
  </div>
);

const copyText = async (text: string): Promise<boolean> => {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers / no permission */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok;
  } catch { return false; }
};

/**
 * Join / Copy for the student's OWN WhatsApp group. The link is requested from the backend (which checks the student, the verified
 * payment and the group) when this card is shown, kept only in this component's memory, and never stored or logged.
 */
export const WhatsAppActions: React.FC<{ enrollmentId: string; groupName: string; available: boolean; compact?: boolean }> = ({ enrollmentId, groupName, available, compact }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setState('loading');
    try { const r = await specialCoursesApi.groupLink(enrollmentId); setUrl(r.url); setState('ready'); return r.url; } catch (e: any) { setMessage(e?.message || 'Could not open the WhatsApp group link.'); setState('error'); return null; }
  }, [enrollmentId]);
  useEffect(() => { if (available) void load(); }, [available, load]);

  const copy = async () => {
    const u = url || (await load());
    if (!u) return;
    if (await copyText(u)) { setCopied(true); toast.success('Group link copied.'); setTimeout(() => setCopied(false), 2500); } else toast.error('Could not copy. Please use Join WhatsApp Group instead.');
  };

  if (!available || state === 'error') {
    return (
      <p className="rounded-xl border border-border-subtle bg-surface-alt p-3 text-sm text-text-secondary text-left" data-testid="whatsapp-unavailable">
        {state === 'error' ? message : 'Your WhatsApp group link is being set up. Please check again shortly or contact support.'}
        {state === 'error' && <button type="button" onClick={() => void load()} className="ml-1 font-semibold text-brand-primary hover:underline">Try again</button>}
      </p>
    );
  }
  return (
    <div className={`grid gap-2 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-[1fr_auto]'}`}>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer nofollow" data-testid="join-whatsapp" aria-label={`Join WhatsApp Group: ${groupName}`}
          className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl text-sm font-semibold text-white" style={{ background: '#1FA97D' }}>
          <MessageCircle className="w-5 h-5" aria-hidden /> Join WhatsApp Group
        </a>
      ) : (
        <button type="button" disabled className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl text-sm font-semibold text-white opacity-70" style={{ background: '#1FA97D' }}>
          <Loader2 className="w-5 h-5 animate-spin" aria-hidden /> Getting your group link…
        </button>
      )}
      <button type="button" onClick={() => void copy()} disabled={state === 'loading'} data-testid="copy-whatsapp"
        className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl text-sm font-semibold border border-border-strong text-brand-primary bg-surface hover:bg-surface-alt">
        {copied ? <Check className="w-4 h-4" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />} {copied ? 'Copied' : 'Copy Group Link'}
      </button>
    </div>
  );
};

const statusDot = (l: LectureSlot, isNext: boolean) => (l.status === 'done' ? 'bg-text-muted' : l.status === 'live' ? 'bg-coral' : isNext ? 'bg-brand-primary' : 'bg-border-strong');

/** Two-week timetable. `myGroup` highlights the student's own group (and only shows it when `onlyMine`). */
export const Timetable: React.FC<{ schedule: Schedule & { myLectures?: LectureSlot[]; nextLecture?: LectureSlot | null }; myGroup?: 'A' | 'B' | null; onlyMine?: boolean }> = ({ schedule, myGroup = null, onlyMine = false }) => {
  const groups = onlyMine && myGroup ? schedule.groups.filter((g) => g.key === myGroup) : schedule.groups;
  return (
    <div className="space-y-3" data-testid="timetable">
      <div className={`grid gap-3 ${groups.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {groups.map((g) => {
          const mine = myGroup === g.key;
          const lectures = mine && schedule.myLectures ? schedule.myLectures : g.lectures;
          return (
            <div key={g.key} data-testid={`timetable-group-${g.key}`} className={`rounded-2xl border bg-surface p-4 ${mine ? 'border-2 border-brand-primary' : 'border-border-subtle'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-heading font-semibold text-text-primary">{g.label} <span className="font-normal text-text-secondary">· {g.standardsText}</span></h3>
                {mine && <span className="badge-primary">Your group</span>}
              </div>
              <p className="text-xs text-text-secondary mt-0.5">{g.days} · {schedule.classTime}</p>
              <ol className="mt-3 space-y-1.5">
                {lectures.map((l) => {
                  const isNext = !!schedule.nextLecture && mine && schedule.nextLecture.date === l.date;
                  return (
                    <li key={l.date} className={`flex items-center gap-2 text-sm rounded-lg px-2 py-1.5 ${isNext ? 'bg-brand-soft' : ''}`}>
                      <span className={`w-2 h-2 rounded-full shrink-0 ${statusDot(l, isNext)}`} aria-hidden />
                      <span className="text-text-secondary w-20 shrink-0">Lecture {l.number}</span>
                      <span className={`font-medium min-w-0 break-words ${l.status === 'done' ? 'text-text-muted' : 'text-text-primary'}`}>{l.dateText}</span>
                      {isNext && <span className="ml-auto text-xs font-semibold text-brand-primary whitespace-nowrap">Next</span>}
                      {l.status === 'done' && <span className="ml-auto text-xs text-text-muted">Done</span>}
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>
      <div className="rounded-2xl border border-border-subtle bg-surface p-4">
        <h3 className="font-heading font-semibold text-text-primary flex items-center gap-2"><CalendarDays className="w-4 h-4 text-brand-primary" aria-hidden /> Tests and interview (all groups)</h3>
        <ul className="mt-2 grid gap-1.5 sm:grid-cols-2 text-sm">
          {schedule.weeks.map((w) => (
            <li key={w.week} className="text-text-secondary"><b className="font-semibold text-text-primary">Week {w.week}</b> lectures {w.lecturesText}</li>
          ))}
          {schedule.weeks.map((w) => (
            <li key={`t${w.week}`} className="text-text-secondary"><b className="font-semibold text-text-primary">{w.test.title}</b> · {w.test.dateText}{w.test.date === schedule.interviewDate ? ' + one-to-one interview' : ''}</li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-text-muted">All times are India Standard Time (IST).</p>
      </div>
    </div>
  );
};
