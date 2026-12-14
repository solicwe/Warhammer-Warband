import { useRef, useState } from 'react';

/** The row actions of the Armies list, shared by every list that can delete a row (owner, 14 Dec 2026: Battles and the
 *  Tabletop Games page "like the army page"): Edit opens the actions on every row, a swipe from right to left opens them on
 *  one row (as in iOS Mail), the first tap on Delete arms it and the second deletes. */
export function useSwipeRows() {
  const [editing, setEditing] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const [swiped, setSwiped] = useState<string | null>(null);
  const touch = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const swipeEnd = useRef(0); // when the last swipe ended: the click the browser sends after it is not a tap
  const toggleEdit = () => { setEditing(!editing); setArmed(null); setSwiped(null); };
  const touchProps = (id: string) => ({
    onTouchStart: (e: React.TouchEvent) => { const t = e.touches[0]; touch.current = { id, x: t.clientX, y: t.clientY, moved: false }; },
    onTouchMove: (e: React.TouchEvent) => {
      const t0 = touch.current; if (!t0 || t0.moved) return;
      const t = e.touches[0]; const dx = t.clientX - t0.x, dy = t.clientY - t0.y;
      if (Math.abs(dx) < 30 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      t0.moved = true;
      if (dx < 0) { setSwiped(t0.id); setArmed(null); } else if (swiped === t0.id) setSwiped(null);
    },
    onTouchEnd: () => { if (touch.current?.moved) swipeEnd.current = Date.now(); touch.current = null; },
  });
  /** the classes of a row: `editing` while its actions show, `swiped` for the slide-in */
  const rowClass = (id: string) => `${editing || swiped === id ? 'editing' : ''} ${swiped === id ? 'swiped' : ''}`;
  const open = (id: string) => editing || swiped === id;
  /** call first in the row's tap: true when the tap was the end of a swipe, or only closed an open row */
  const tapIgnored = () => {
    if (Date.now() - swipeEnd.current < 400) return true;
    if (swiped) { setSwiped(null); setArmed(null); return true; }
    return false;
  };
  const del = (id: string, onDelete: () => void) => { if (armed === id) { onDelete(); setArmed(null); setSwiped(null); } else setArmed(id); };
  return { editing, armed, swiped, toggleEdit, touchProps, rowClass, open, tapIgnored, del };
}
