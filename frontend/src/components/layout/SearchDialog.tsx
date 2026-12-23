import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, ClipboardList, Search, Users, X } from 'lucide-react';
import { NAV, type Role } from './navigation';
import { olympiadApi } from '../../services/olympiad';
import { useDialogFocus } from '../../hooks/useDialogFocus';

interface Hit { label: string; hint: string; href: string; icon: React.FC<any> }

/** "Search LearnIQ": jumps to a page or (students) one of their own exams. Admins can also send the text to the student list. */
const SearchDialog: React.FC<{ role: Role; onClose: () => void }> = ({ role, onClose }) => {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [exams, setExams] = useState<Hit[]>([]);
  const box = useDialogFocus<HTMLDivElement>(true, onClose);

  useEffect(() => {
    if (role !== 'student') return undefined;
    let on = true;
    olympiadApi.listExams().then(list => { if (on) setExams(list.map(e => ({ label: e.title, hint: `Exam, Std ${e.standard}`, href: e.state === 'completed' ? `/student/olympiad/${e._id}/result` : e.state === 'pay' ? '/student/exams' : `/student/olympiad/${e._id}`, icon: ClipboardList }))); }).catch(() => {});
    return () => { on = false; };
  }, [role]);

  const pages = useMemo<Hit[]>(() => NAV[role].flatMap(g => g.items.map(i => ({ label: i.label, hint: g.title, href: i.href, icon: i.icon }))), [role]);
  const text = q.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!text) return pages.slice(0, 8);
    const found = [...pages, ...exams].filter(h => `${h.label} ${h.hint}`.toLowerCase().includes(text)).slice(0, 9);
    return role === 'admin' ? [...found, { label: `Find students matching "${q.trim()}"`, hint: 'Students', href: `/admin/students?search=${encodeURIComponent(q.trim())}`, icon: Users }] : found;
  }, [text, q, pages, exams, role]);

  const go = (href: string) => { onClose(); navigate(href); };

  return (
    <div className="fixed inset-0 z-[60] bg-[#0E122C]/50 p-3 sm:pt-[8vh]" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label="Search LearnIQ" tabIndex={-1} className="mx-auto w-full max-w-xl max-h-full flex flex-col bg-surface rounded-2xl shadow-xl outline-none">
        <form className="flex items-center gap-2 p-2 border-b border-border-subtle" onSubmit={e => { e.preventDefault(); if (hits[0]) go(hits[0].href); }}>
          <label className="flex-1 min-w-0 flex items-center gap-2 px-2">
            <Search className="w-5 h-5 text-text-secondary flex-shrink-0" aria-hidden />
            <input data-autofocus type="search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search LearnIQ" autoComplete="off"
              placeholder={role === 'student' ? 'Search exams and pages' : role === 'admin' ? 'Search pages and students' : 'Search pages'}
              className="w-full h-11 bg-transparent text-base text-text-primary placeholder:text-text-muted focus:outline-none" />
          </label>
          <button type="button" onClick={onClose} aria-label="Close search" className="w-11 h-11 inline-flex items-center justify-center rounded-xl text-text-secondary hover:bg-brand-soft"><X className="w-5 h-5" aria-hidden /></button>
        </form>
        <div className="overflow-y-auto divide-y divide-border-subtle" role="group" aria-label="Search results">
          {hits.length === 0
            ? <p className="p-4 text-sm text-text-secondary">No results for "{q.trim()}". Try an exam name or a page such as Payments.</p>
            : hits.map(h => (
              <button key={h.href + h.label} type="button" onClick={() => go(h.href)} className="list-row">
                <span className="row-icon"><h.icon className="w-[1.125rem] h-[1.125rem]" aria-hidden /></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold break-words">{h.label}</span><span className="block text-xs text-text-secondary">{h.hint}</span></span>
                <ChevronRight className="w-4 h-4 text-text-muted flex-shrink-0" aria-hidden />
              </button>
            ))}
        </div>
      </div>
    </div>
  );
};

export default SearchDialog;
