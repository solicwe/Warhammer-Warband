// Rows that can be deleted (Armies, Battles, the games of the Tabletop), as in iOS Mail: Edit brings out the buttons of
// every row, a swipe from right to left those of one; the first tap on Delete arms it, the second deletes.
import { useRef, useState, type ReactNode, type TouchEvent } from 'react';
import { Icon } from './icons/Icon';
import { Chip } from './kit';

export function useSwipeRows() {
  const [editing, setEditing] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const [swiped, setSwiped] = useState<string | null>(null);
  const touch = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const swipeEnd = useRef(0); // when the last swipe ended: the click the browser sends after it is not a tap
  const toggleEdit = () => { setEditing(!editing); setArmed(null); setSwiped(null); };
  const touchProps = (id: string) => ({
    onTouchStart: (e: TouchEvent) => { const t = e.touches[0]; touch.current = { id, x: t.clientX, y: t.clientY, moved: false }; },
    onTouchMove: (e: TouchEvent) => {
      const t0 = touch.current; if (!t0 || t0.moved) return;
      const t = e.touches[0]; const dx = t.clientX - t0.x, dy = t.clientY - t0.y;
      if (Math.abs(dx) < 30 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      t0.moved = true;
      if (dx < 0) { setSwiped(t0.id); setArmed(null); } else if (swiped === t0.id) setSwiped(null);
    },
    onTouchEnd: () => { if (touch.current?.moved) swipeEnd.current = Date.now(); touch.current = null; },
  });
  const open = (id: string) => editing || swiped === id;
  /** call first in the row's tap: true when the tap was the end of a swipe, or only closed an open row */
  const tapIgnored = () => {
    if (Date.now() - swipeEnd.current < 400) return true;
    if (swiped) { setSwiped(null); setArmed(null); return true; }
    return false;
  };
  const del = (id: string, onDelete: () => void) => { if (armed === id) { onDelete(); setArmed(null); setSwiped(null); } else setArmed(id); };
  return { editing, armed, swiped, toggleEdit, touchProps, open, tapIgnored, del };
}

type SwipeRows = ReturnType<typeof useSwipeRows>;

export const EditRows = ({ rows }: { rows: SwipeRows }) => <Chip onClick={rows.toggleEdit}>{rows.editing ? 'Done' : 'Edit'}</Chip>;

/** A row with Delete, and Duplicate where a copy makes sense, behind it. */
export function SwipeRow({ rows, id, name, onCopy, onDelete, children }: { rows: SwipeRows; id: string; name: string; onCopy?: () => void; onDelete: () => void; children: ReactNode }) {
  const armed = rows.armed === id;
  return (
    <div className="row-split" {...rows.touchProps(id)}>
      {children}
      {rows.open(id) && (
        <span className="row-acts">
          {onCopy && !armed && <button type="button" className="round-btn" aria-label={`Duplicate ${name}`} onClick={onCopy}><Icon name="duplicate" size={20} /></button>}
          <button type="button" className={armed ? 'second-btn bad armed' : 'round-btn bad'} aria-label={armed ? `Delete ${name} now` : `Delete ${name}`} onClick={() => rows.del(id, onDelete)}>
            {armed ? 'Delete' : <Icon name="delete" size={20} />}
          </button>
        </span>
      )}
    </div>
  );
}
