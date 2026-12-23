import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, X } from 'lucide-react';
import { useNotifications } from '../../hooks/useNotifications';
import type { Notification } from '../../types';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Header bell: unread count and the latest notifications. On phones the panel uses the full width under the header. */
const NotificationBell: React.FC<{ uid: string }> = ({ uid }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { items, unread, markRead, markAllRead } = useNotifications(uid);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
  }, [open]);

  const choose = (n: Notification) => {
    markRead(n._id);
    if (n.link && n.link.startsWith('/') && !n.link.startsWith('//')) { setOpen(false); navigate(n.link); }
  };

  return (
    <div className="relative" ref={box}>
      <button ref={button} type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="true"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative w-11 h-11 inline-flex items-center justify-center rounded-xl text-text-primary hover:bg-brand-soft" data-testid="header-bell">
        <Bell className="w-5 h-5" aria-hidden />
        {unread > 0 && (
          <span className="absolute top-0.5 right-0 min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-danger-fill text-white text-xs font-bold leading-[1.125rem] text-center" aria-hidden>{unread > 9 ? '9+' : unread}</span>
        )}
      </button>
      {open && (
        <div role="region" aria-label="Notifications" data-testid="notification-panel"
          className="fixed left-2 right-2 top-[calc(var(--header-h)+env(safe-area-inset-top)+0.25rem)] lg:absolute lg:left-auto lg:right-0 lg:top-12 lg:w-96 bg-surface border border-border-subtle rounded-2xl shadow-xl z-50 overflow-hidden">
          <div className="flex items-center justify-between gap-2 pl-4 pr-1 border-b border-border-subtle">
            <h2 className="text-base font-semibold">Notifications</h2>
            <div className="flex items-center">
              {unread > 0 && <button type="button" className="link-btn px-2" onClick={markAllRead}>Mark all as read</button>}
              <button type="button" onClick={() => setOpen(false)} aria-label="Close notifications" className="w-11 h-11 inline-flex items-center justify-center rounded-xl text-text-secondary hover:bg-brand-soft"><X className="w-5 h-5" aria-hidden /></button>
            </div>
          </div>
          <div className="max-h-[min(26rem,65dvh)] overflow-y-auto divide-y divide-border-subtle">
            {items.length === 0 ? (
              <p className="px-4 py-5 text-sm text-text-secondary">No notifications yet. Exam, result and class updates appear here.</p>
            ) : items.slice(0, 20).map(n => (
              <button key={n._id} type="button" onClick={() => choose(n)} className={`list-row !items-start ${n.isRead ? '' : 'bg-brand-soft/60'}`}>
                <span className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${n.isRead ? 'bg-transparent' : 'bg-coral'}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold break-words">{n.title}{!n.isRead && <span className="sr-only"> (unread)</span>}</span>
                  <span className="block text-sm text-text-secondary break-words">{n.message}</span>
                  <span className="block text-xs text-text-muted mt-0.5">{when(n.createdAt)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
