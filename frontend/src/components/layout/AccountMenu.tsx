import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, LogOut, Moon, Settings, Sun, User } from 'lucide-react';
import { avatarSrc } from '../../utils/avatar';
import { useTheme } from '../../context/ThemeContext';
import type { Role } from './navigation';

/** Desktop account menu: profile, settings, theme, log out. */
const AccountMenu: React.FC<{ role: Role; name: string; avatar?: string | null; onLogout: () => void }> = ({ role, name, avatar, onLogout }) => {
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey); document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
  }, [open]);
  const item = 'w-full flex items-center gap-2.5 min-h-[44px] px-3 rounded-lg text-sm font-medium text-text-primary hover:bg-brand-soft';
  return (
    <div className="relative" ref={box}>
      <button ref={button} type="button" aria-label="Account menu" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 min-h-[44px] pl-1.5 pr-2 rounded-xl hover:bg-brand-soft text-sm font-semibold text-text-primary">
        <img src={avatarSrc(name, avatar, 36)} alt="" className="w-9 h-9 rounded-full object-cover" />
        <span className="max-w-[9rem] truncate">{name}</span>
        <ChevronDown className="w-4 h-4 text-text-secondary" aria-hidden />
      </button>
      {open && (
        <div className="absolute right-0 top-12 w-60 bg-surface border border-border-subtle rounded-2xl shadow-xl p-1.5 z-50" onClick={() => setOpen(false)}>
          <p className="px-3 py-2 text-xs text-text-secondary break-words"><b className="block text-sm text-text-primary font-semibold">{name}</b><span className="capitalize">{role}</span></p>
          {role !== 'admin' && <Link to={`/${role}/profile`} className={item}><User className="w-4 h-4 text-text-secondary" aria-hidden /> Profile</Link>}
          {role !== 'admin' && <Link to={`/${role}/settings`} className={item}><Settings className="w-4 h-4 text-text-secondary" aria-hidden /> Settings</Link>}
          <button type="button" className={item} onClick={toggleTheme}>{theme === 'dark' ? <Sun className="w-4 h-4 text-text-secondary" aria-hidden /> : <Moon className="w-4 h-4 text-text-secondary" aria-hidden />} {theme === 'dark' ? 'Use light theme' : 'Use dark theme'}</button>
          <button type="button" className={`${item} !text-danger`} onClick={onLogout}><LogOut className="w-4 h-4" aria-hidden /> Log out</button>
        </div>
      )}
    </div>
  );
};

export default AccountMenu;
