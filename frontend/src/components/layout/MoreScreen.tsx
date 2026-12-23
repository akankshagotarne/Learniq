import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, LogOut, Moon, Sun, X } from 'lucide-react';
import { NAV, TABS, type Role } from './navigation';
import { useTheme } from '../../context/ThemeContext';
import { useDialogFocus } from '../../hooks/useDialogFocus';

/** Phone "More" screen: every page that is not on the tab bar, in the same groups as the desktop sidebar. */
const MoreScreen: React.FC<{ role: Role; name: string; onClose: () => void; onLogout: () => void }> = ({ role, name, onClose, onLogout }) => {
  const { theme, toggleTheme } = useTheme();
  const box = useDialogFocus<HTMLDivElement>(true, onClose);
  const onTabs = new Set(TABS[role].map(t => t.href));
  const groups = NAV[role].map(g => ({ ...g, items: g.items.filter(i => role === 'admin' || !onTabs.has(i.href)) })).filter(g => g.items.length);
  return (
    <div ref={box} id="more-screen" role="dialog" aria-modal="true" aria-label="More" tabIndex={-1} data-testid="more-screen"
      className="lg:hidden fixed inset-x-0 top-0 bottom-[calc(var(--bottomnav-h)+env(safe-area-inset-bottom))] z-50 bg-page overflow-y-auto outline-none pt-[env(safe-area-inset-top)]">
      <div className="sticky top-0 bg-page border-b border-border-subtle flex items-center justify-between pl-4 pr-2 h-14">
        <h2 className="page-title">More</h2>
        <button type="button" onClick={onClose} aria-label="Close menu" className="w-11 h-11 inline-flex items-center justify-center rounded-xl hover:bg-brand-soft"><X className="w-5 h-5" aria-hidden /></button>
      </div>
      <nav aria-label="All pages" className="p-4 space-y-5">
        <p className="text-sm text-text-secondary -mb-1">Signed in as <b className="text-text-primary font-semibold break-words">{name}</b></p>
        {groups.map(g => (
          <section key={g.title}>
            <h3 className="text-base font-semibold mb-2">{g.title}</h3>
            <div className="row-list">
              {g.items.map(i => (
                <Link key={i.href} to={i.href} className="list-row">
                  <span className="row-icon"><i.icon className="w-[1.125rem] h-[1.125rem]" aria-hidden /></span>
                  <span className="flex-1 min-w-0 text-[0.9375rem] font-semibold">{i.label}</span>
                  <ChevronRight className="w-4 h-4 text-text-muted" aria-hidden />
                </Link>
              ))}
            </div>
          </section>
        ))}
        <div className="row-list">
          <button type="button" className="list-row" onClick={toggleTheme}>
            <span className="row-icon">{theme === 'dark' ? <Sun className="w-[1.125rem] h-[1.125rem]" aria-hidden /> : <Moon className="w-[1.125rem] h-[1.125rem]" aria-hidden />}</span>
            <span className="flex-1 text-[0.9375rem] font-semibold">{theme === 'dark' ? 'Use light theme' : 'Use dark theme'}</span>
          </button>
          <button type="button" className="list-row text-danger" onClick={onLogout}>
            <span className="row-icon !bg-danger-soft !text-danger"><LogOut className="w-[1.125rem] h-[1.125rem]" aria-hidden /></span>
            <span className="flex-1 text-[0.9375rem] font-semibold">Log out</span>
          </button>
        </div>
      </nav>
    </div>
  );
};

export default MoreScreen;
