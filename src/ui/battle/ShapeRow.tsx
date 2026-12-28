import { useMemo } from 'react';
import { shapesFor, type Shape } from '../../engine/shapes';
import { alive } from '../../engine/state';
import type { UnitState } from '../../engine/types';
import { Seg } from '../kit';

const WIDE = 48, HIGH = 34, DOT = 3; // px: the picture, and the most a base may take from its middle
const NAMES: Record<Shape, string> = { line: 'Line', block: 'Block', column: 'Column', tight: 'Tight', spread: 'Spread' };

/** The shapes a unit can stand in, each drawn as this unit would stand. */
export function ShapeRow({ u, value, onPick }: { u: UnitState; value: Shape | null; onPick: (shape: Shape) => void }) {
  const ms = alive(u), n = ms.length;
  const shapes = useMemo(() => shapesFor(u), [u.id, n]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawn = ({ shape, at }: (typeof shapes)[number]) => {
    const spots = ms.map((m) => ({ ...at.get(m.id)!, w: m.hl ? m.hw ?? m.r : m.r, h: m.hl ? m.hl + (m.hw ?? m.r) : m.r }));
    const across = Math.max(...spots.map((q) => Math.abs(q.x) + q.w)), down = Math.max(...spots.map((q) => Math.abs(q.y) + q.h));
    const k = Math.min(WIDE / 2 / across, HIGH / 2 / down, DOT / Math.min(...spots.map((q) => q.w)));
    return (
      <svg width={WIDE} height={HIGH} viewBox={`${-WIDE / 2} ${-HIGH / 2} ${WIDE} ${HIGH}`} role="img" aria-label={NAMES[shape]} fill="currentColor">
        {spots.map((q, i) => <rect key={i} x={(q.x - q.w) * k} y={(q.y - q.h) * k} width={q.w * 2 * k} height={q.h * 2 * k} rx={q.w * k} />)}
      </svg>
    );
  };
  return <Seg label="Formation" value={value} onPick={onPick} options={shapes.map((x) => [x.shape, drawn(x)] as const)} />;
}
