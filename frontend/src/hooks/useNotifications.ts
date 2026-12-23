import { useCallback, useEffect, useState } from 'react';
import api from '../services/api';
import type { Notification } from '../types';

/** The signed-in person's notifications, shared by the header bell and the dashboards so one page view asks the server once. */
let cache: { uid: string; at: number; items: Notification[] } | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const FRESH_MS = 30_000;
const emit = () => listeners.forEach(l => l());

const load = (uid: string, force = false): Promise<void> => {
  if (!force && cache && cache.uid === uid && Date.now() - cache.at < FRESH_MS) return Promise.resolve();
  if (!inflight) {
    inflight = api.get('/notifications')
      .then(r => { cache = { uid, at: Date.now(), items: r.data.notifications || [] }; emit(); })
      .catch(() => { /* the bell simply shows no count */ })
      .finally(() => { inflight = null; });
  }
  return inflight;
};

export const useNotifications = (uid: string) => {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick(n => n + 1);
    listeners.add(l);
    if (uid) load(uid);
    return () => { listeners.delete(l); };
  }, [uid]);

  const items = cache && cache.uid === uid ? cache.items : [];

  const markRead = useCallback(async (id: string) => {
    const n = cache?.items.find(x => x._id === id);
    if (!cache || !n || n.isRead) return;
    cache = { ...cache, items: cache.items.map(x => (x._id === id ? { ...x, isRead: true } : x)) }; emit();
    try { await api.put(`/notifications/${id}/read`); } catch { load(uid, true); }
  }, [uid]);

  const markAllRead = useCallback(async () => {
    if (!cache) return;
    cache = { ...cache, items: cache.items.map(x => ({ ...x, isRead: true })) }; emit();
    try { await api.put('/notifications/read-all'); } catch { load(uid, true); }
  }, [uid]);

  return { items, unread: items.filter(n => !n.isRead).length, markRead, markAllRead };
};
