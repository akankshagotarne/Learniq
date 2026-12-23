import { useEffect, useRef } from 'react';

/** Accessible overlay behaviour: focus moves in, Tab stays inside, Escape closes, the page behind does not scroll, focus returns on close. */
export const useDialogFocus = <T extends HTMLElement>(open: boolean, onClose: () => void) => {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const from = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const box = ref.current;
    const focusable = () => Array.from(box?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex="0"]') || [])
      .filter(el => el.offsetParent !== null);
    (box?.querySelector<HTMLElement>('[data-autofocus]') || box)?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const list = focusable();
      if (!list.length) return;
      const first = list[0]; const last = list[list.length - 1]; const now = document.activeElement;
      if (e.shiftKey && (now === first || now === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (now === last || !box?.contains(now))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; from?.focus?.({ preventScroll: true }); };
  }, [open]);
  return ref;
};
