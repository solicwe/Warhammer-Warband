import { dist } from '../../engine/geometry';
import type { Pt } from '../../engine/types';

/** The way of every model of a unit on the move, by the model's id: where it started, its turns, where it is now. */
export type Paths = Map<string, Pt[]>;

export const endOf = (p: Pt[]) => p[p.length - 1];
export const pathLen = (p: Pt[]) => p.reduce((d, q, i) => (i ? d + dist(p[i - 1], q) : 0), 0);

/** Where a model is after a share (0 to 1) of its way. */
export function along(p: Pt[], share: number): Pt {
  let left = pathLen(p) * share;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], d = dist(a, b);
    if (d && left <= d) return { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d };
    left -= d;
  }
  return endOf(p);
}
