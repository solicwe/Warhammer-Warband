// Two pages side by side on a phone: a sideways swipe drags both with the finger, as the pages of an iPhone app.
import { useEffect, useRef, useState, type TouchEvent } from 'react';

const WIDE = '(min-width: 740px)';

/** The screen has room for both pages at once. */
export function useWide() {
  const [wide, setWide] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(WIDE).matches);
  useEffect(() => {
    const m = matchMedia(WIDE), on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/** `shown`: the right page is the one on the screen. `onPull`: the left page starts to give way to it. */
export function usePager(onPull: () => void) {
  const [shown, show] = useState(false);
  const from = useRef<{ x: number; y: number; dx: number; on: boolean } | null>(null);
  const drag = (el: HTMLElement, dx: number | null) => {
    el.classList.toggle('drag', dx !== null);
    el.style.setProperty('--dx', `${dx ?? 0}px`);
  };
  const touch = {
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      const t = e.touches[0];
      // not from the edge (the browser's own way back) nor on a part that takes a sideways finger itself
      from.current = e.touches.length > 1 || t.clientX < 24 || (e.target as HTMLElement).closest('input, select, .unit-strip') ? null : { x: t.clientX, y: t.clientY, dx: 0, on: false };
    },
    onTouchMove: (e: TouchEvent<HTMLElement>) => {
      const s = from.current; if (!s) return;
      const dx = e.touches[0].clientX - s.x, dy = e.touches[0].clientY - s.y;
      if (!s.on) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { from.current = null; return; } // it scrolls
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        if (dx < 0 === shown) { from.current = null; return; } // there is no page on that side
        s.on = true;
        if (!shown) onPull();
      }
      s.dx = shown ? Math.max(0, dx) : Math.min(0, dx);
      drag(e.currentTarget, s.dx);
    },
    onTouchEnd: (e: TouchEvent<HTMLElement>) => {
      const s = from.current; from.current = null;
      if (!s?.on) return;
      drag(e.currentTarget, null);
      if (Math.abs(s.dx) > 70) show(!shown);
    },
    onTouchCancel: (e: TouchEvent<HTMLElement>) => { from.current = null; drag(e.currentTarget, null); },
  };
  return { shown, show, touch };
}
