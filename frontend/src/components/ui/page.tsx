import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, SlidersHorizontal } from 'lucide-react';

/** Small layout pieces shared by the student, teacher and admin pages (Clean & Minimal design). */

export const PageHeader: React.FC<{ title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }> = ({ title, description, actions, className = '' }) => (
  <header className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-4 ${className}`}>
    <div className="min-w-0">
      <h1 className="page-title">{title}</h1>
      {description && <p className="text-sm text-text-secondary mt-0.5">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </header>
);

export const Section: React.FC<{ title: string; linkTo?: string; linkLabel?: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }> = ({ title, linkTo, linkLabel = 'See all', aside, children, className = '' }) => (
  <section className={`mt-5 ${className}`}>
    <div className="flex items-center justify-between gap-2 min-h-[44px]">
      <h2 className="font-heading text-[1.0625rem] font-semibold text-text-primary">{title}</h2>
      {linkTo ? <Link to={linkTo} className="link-btn" aria-label={`${linkLabel}: ${title}`}>{linkLabel}</Link> : aside}
    </div>
    {children}
  </section>
);

/** One compact line instead of a big empty card. */
export const EmptyRow: React.FC<{ icon: React.FC<any>; title: string; text?: string; action?: React.ReactNode }> = ({ icon: Icon, title, text, action }) => (
  <div className="empty-row">
    <Icon className="w-5 h-5 flex-shrink-0" aria-hidden />
    <div className="flex-1 min-w-[11rem]"><p className="font-semibold text-text-primary">{title}</p>{text && <p>{text}</p>}</div>
    {action}
  </div>
);

export const RowLink: React.FC<{ to: string; icon?: React.FC<any>; live?: boolean; title: React.ReactNode; detail?: React.ReactNode; right?: React.ReactNode; testid?: string }> = ({ to, icon: Icon, live, title, detail, right, testid }) => (
  <Link to={to} className="list-row" data-testid={testid}>
    {Icon && <span className={`row-icon ${live ? 'is-live' : ''}`}><Icon className="w-[1.125rem] h-[1.125rem]" aria-hidden /></span>}
    <span className="min-w-0 flex-1">
      <span className="block text-[0.9375rem] leading-snug font-semibold break-words">{title}</span>
      {detail && <span className="block text-sm text-text-secondary break-words">{detail}</span>}
    </span>
    {right}
    <ChevronRight className="w-4 h-4 text-text-muted flex-shrink-0" aria-hidden />
  </Link>
);

/** Number tiles. `to` makes a tile a link. */
export const StatRow: React.FC<{ items: { label: string; value: React.ReactNode; to?: string; hint?: string }[]; className?: string }> = ({ items, className = '' }) => (
  <div className={`grid grid-cols-2 gap-2.5 ${items.length >= 4 ? 'lg:grid-cols-4' : items.length === 3 ? 'sm:grid-cols-3' : ''} ${className}`}>
    {items.map(s => {
      const inner = (<><span className="block text-sm text-text-secondary leading-tight">{s.label}</span><span className="block font-heading text-[1.375rem] leading-snug font-semibold text-text-primary break-words">{s.value}</span>{s.hint && <span className="block text-xs text-text-muted">{s.hint}</span>}</>);
      return s.to
        ? <Link key={s.label} to={s.to} className="card-soft px-3.5 py-3 block hover:border-brand-primary">{inner}</Link>
        : <div key={s.label} className="card-soft px-3.5 py-3">{inner}</div>;
    })}
  </div>
);

export const SkeletonRows: React.FC<{ rows?: number }> = ({ rows = 3 }) => (
  <div className="row-list" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="p-4"><div className="skeleton h-5 w-2/3 mb-2" /><div className="skeleton h-4 w-1/3" /></div>)}</div>
);

/** Underlined tabs that are links: the pages of one area (e.g. Results, Leaderboard, Certificates). */
export const LinkTabs: React.FC<{ label: string; current: string; items: { to: string; label: string }[] }> = ({ label, current, items }) => (
  <nav aria-label={label} className="scroll-row border-b border-border-subtle mb-4">
    {items.map(i => (
      <Link key={i.to} to={i.to} aria-current={i.to === current ? 'page' : undefined}
        className={`flex-shrink-0 min-h-[44px] px-3 inline-flex items-center text-sm font-semibold whitespace-nowrap border-b-[3px] focus-visible:outline-offset-[-3px] ${i.to === current ? 'border-brand-primary text-brand-primary' : 'border-transparent text-text-secondary hover:text-text-primary'}`}>{i.label}</Link>
    ))}
  </nav>
);

export const ResultTabs: React.FC<{ current: string }> = ({ current }) => (
  <LinkTabs label="Results pages" current={current} items={[
    { to: '/student/certificates', label: 'Results and certificates' }, { to: '/student/leaderboard', label: 'Leaderboard' },
    { to: '/student/interview-results', label: 'Interview results' }, { to: '/student/progress', label: 'Progress' },
  ]} />
);

/** Filter panel that starts closed on phones (one "Filters" button) and is always open from 640px up. */
export const FilterPanel: React.FC<{ children: React.ReactNode; className?: string; testid?: string }> = ({ children, className = 'mb-4', testid }) => {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  return (
    <div className={className}>
      <button type="button" className="btn-secondary sm:hidden" aria-expanded={open} aria-controls={id} onClick={() => setOpen(v => !v)} data-testid="toggle-filters"><SlidersHorizontal className="w-4 h-4" aria-hidden /> {open ? 'Hide filters' : 'Filters'}</button>
      <div id={id} className={`${open ? 'mt-2.5' : 'hidden'} sm:block sm:mt-0 card-soft p-3.5`} data-testid={testid}>{children}</div>
    </div>
  );
};
