import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { BrandLockup, LogoMark } from '../ui/Logo';
import ExamCreditsButton from './ExamCreditsButton';
import NotificationBell from './NotificationBell';
import AccountMenu from './AccountMenu';
import SearchDialog from './SearchDialog';
import MoreScreen from './MoreScreen';
import { NAV, TABS, isActive, type Role } from './navigation';

const COLLAPSED_KEY = 'learniq.sidebar.collapsed';
const readCollapsed = () => { try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; } };

/**
 * The app shell around every signed-in page (it keeps its old name, so every page already uses it):
 *   phone / tablet  slim header (logo, search, bell) + a tab bar docked at the bottom + the "More" screen (#more, so the phone's Back button closes it)
 *   desktop (lg)    sidebar with full names + header (search, credits, bell, account)
 * The page itself is `<main className="app-main">`, which reserves the space for these bars (src/index.css).
 */
const Sidebar: React.FC = () => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [searching, setSearching] = useState(false);
  const more = location.hash === '#more';

  useEffect(() => { document.documentElement.style.setProperty('--sidebar-w', collapsed ? '4.25rem' : '16.5rem'); }, [collapsed]);
  const toggle = () => setCollapsed(c => { try { localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1'); } catch { /* private window: not remembered */ } return !c; });

  // Ctrl/Cmd + K opens search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearching(true); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const openMore = () => navigate(`${location.pathname}${location.search}#more`);
  const closeMore = useCallback(() => navigate(`${location.pathname}${location.search}`, { replace: true }), [navigate, location.pathname, location.search]);

  if (!user) return null;
  const role = user.role as Role;
  const uid = String((user as { _id?: string; id?: string })._id || (user as { id?: string }).id || '');
  const home = `/${role}`;
  const path = location.pathname;
  const onDashboard = path === '/student'; // the dashboard shows the credit balance itself

  return (
    <>
      <header className="fixed top-0 inset-x-0 lg:left-[var(--sidebar-w)] z-40 bg-page border-b border-border-subtle pt-[env(safe-area-inset-top)]" data-testid="app-header">
        <div className="h-14 flex items-center gap-1 pl-3.5 pr-1.5 lg:pl-8 lg:pr-6 lg:gap-2">
          <div className="lg:hidden min-w-0 flex-1"><BrandLockup size="sm" to={home} showLine={role !== 'student' || onDashboard} /></div>
          <button type="button" onClick={() => setSearching(true)} data-testid="header-search-desktop"
            className="hidden lg:flex flex-1 max-w-md mr-auto items-center gap-2 h-11 px-3 rounded-xl border border-border-strong text-sm text-text-secondary hover:bg-surface-alt">
            <Search className="w-[1.125rem] h-[1.125rem]" aria-hidden /> <span>{role === 'student' ? 'Search exams and pages' : role === 'admin' ? 'Search pages and students' : 'Search pages'}</span>
            <kbd className="ml-auto text-xs font-sans border border-border-subtle rounded px-1.5">Ctrl K</kbd>
          </button>
          {role === 'student' && !onDashboard && <ExamCreditsButton routeKey={path} />}
          <button type="button" onClick={() => setSearching(true)} aria-label="Search" className="lg:hidden w-11 h-11 flex-shrink-0 inline-flex items-center justify-center rounded-xl text-text-primary hover:bg-brand-soft" data-testid="header-search"><Search className="w-5 h-5" aria-hidden /></button>
          <NotificationBell uid={uid} />
          <div className="hidden lg:block"><AccountMenu role={role} name={user.name} avatar={user.avatar} onLogout={logout} /></div>
        </div>
      </header>

      <aside id="app-sidebar" aria-label="Main navigation"
        className="hidden lg:flex fixed left-0 top-0 h-full z-40 flex-col bg-surface-alt border-r border-border-subtle w-[var(--sidebar-w)]">
        <div className={`h-14 flex items-center flex-shrink-0 ${collapsed ? 'justify-center' : 'px-4'}`}>
          {collapsed ? <Link to={home} aria-label="LearnIQ home"><LogoMark size={28} /></Link> : <BrandLockup size="sm" to={home} lineClassName="whitespace-nowrap" />}
        </div>
        <nav className={`flex-1 overflow-y-auto pb-3 ${collapsed ? 'px-2.5' : 'px-3'}`}>
          {NAV[role].map((g, n) => (
            <div key={g.title} className={n > 0 ? 'mt-2 pt-2 border-t border-border-subtle' : ''}>
              {role === 'admin' && !collapsed && n > 0 && <p className="px-3 pt-1 pb-1 text-xs font-semibold text-text-secondary">{g.title}</p>}
              {g.items.filter(i => !i.moreOnly).map(i => {
                const active = isActive(i, path, location.search);
                return (
                  <Link key={i.href} to={i.href} title={collapsed ? i.label : undefined} aria-label={collapsed ? i.label : undefined} aria-current={active ? 'page' : undefined}
                    className={`sidebar-item ${active ? 'active' : ''} ${collapsed ? 'justify-center !px-0' : ''}`}>
                    <i.icon className="w-5 h-5 flex-shrink-0" aria-hidden />
                    {!collapsed && <span className="min-w-0">{i.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className={`border-t border-border-subtle py-2 ${collapsed ? 'px-2.5' : 'px-3'}`}>
          <button type="button" onClick={toggle} aria-label="Toggle sidebar collapse" aria-expanded={!collapsed} className={`sidebar-item w-full ${collapsed ? 'justify-center !px-0' : ''}`}>
            {collapsed ? <PanelLeftOpen className="w-5 h-5" aria-hidden /> : <><PanelLeftClose className="w-5 h-5" aria-hidden /> <span>Collapse menu</span></>}
          </button>
        </div>
      </aside>

      <nav aria-label="Quick navigation" data-testid="bottom-nav"
        className={`lg:hidden fixed bottom-0 inset-x-0 z-40 bg-surface border-t border-border-subtle pb-[env(safe-area-inset-bottom)]`}>
        <div className="flex h-[3.75rem] max-w-2xl mx-auto">
          {TABS[role].map(t => {
            const active = !more && isActive(t, path);
            return (
              <Link key={t.href} to={t.href} aria-current={active ? 'page' : undefined}
                className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 text-xs font-semibold border-t-[3px] focus-visible:outline-offset-[-3px] ${active ? 'text-brand-primary border-brand-primary' : 'text-text-secondary border-transparent'}`}>
                <t.icon className="w-5 h-5" aria-hidden /><span>{t.label}</span>
              </Link>
            );
          })}
          <button type="button" onClick={more ? closeMore : openMore} aria-expanded={more} aria-controls="more-screen"
            className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 text-xs font-semibold border-t-[3px] focus-visible:outline-offset-[-3px] ${more || !TABS[role].some(t => isActive(t, path)) ? 'text-brand-primary border-brand-primary' : 'text-text-secondary border-transparent'}`}>
            <Menu className="w-5 h-5" aria-hidden /><span>More</span>
          </button>
        </div>
      </nav>

      {more && <MoreScreen role={role} name={user.name} onClose={closeMore} onLogout={logout} />}
      {searching && <SearchDialog role={role} onClose={() => setSearching(false)} />}
    </>
  );
};

export default Sidebar;
