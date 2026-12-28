// The shapes a person has a unit take with one tap, while it moves and while it is set up.
import { RULES } from './config';
import { inRows, tightFormation } from './game';
import { coherencyProblems, dist, polyCentroid } from './geometry';
import { alive } from './state';
import type { ModelState, Pt, UnitState } from './types';

export const SHAPES = ['line', 'block', 'column', 'tight', 'spread'] as const;
export type Shape = (typeof SHAPES)[number];
type Places = Map<string, Pt>;

const ORIGIN = { x: 0, y: 0 }, UPRIGHT = Math.PI / 2; // a long base that faces along y

/** The places turned by `rad` round their middle, which goes to `to` (or stays where it is). */
export function spun(at: Places, rad: number, to?: Pt): Places {
  const c = polyCentroid([...at.values()]), b = to ?? c, k = Math.cos(rad), n = Math.sin(rad);
  return new Map([...at].map(([id, p]) => [id, { x: b.x + (p.x - c.x) * k - (p.y - c.y) * n, y: b.y + (p.x - c.x) * n + (p.y - c.y) * k }]));
}

/**
 * Where each model of the unit stands in a shape: their middle at the origin, rows along x, long bases side by side and facing
 * along y. Every shape keeps Unit Coherency, so a long line of a big unit has a second row, behind it as the unit looks (`up` or down).
 */
export function shapeOf(u: UnitState, shape: Shape, up = true): Places {
  const facing = (rot: number) => alive(u).map((m): ModelState => (m.hl ? { ...m, rot } : m));
  const ms = facing(UPRIGHT), n = ms.length;
  const rows = (per: number, gap = 0.01, who = ms) => {
    const at = inRows(who, per, ORIGIN, gap);
    return { at, whole: !coherencyProblems(who.map((m) => at.get(m.id)!), RULES.coherency.near, RULES.coherency.max, who).length };
  };
  /** Touching rows, as long as coherency lets them be. */
  const line = (who = ms) => {
    let per = n;
    while (per > 1 && !rows(per, undefined, who).whole) per--;
    return rows(per, undefined, who).at;
  };
  const made = (): Places => {
    if (shape === 'line') return line();
    // one behind the other: a line of bases lying on their side, turned up
    if (shape === 'column') return spun(line(facing(0)), UPRIGHT);
    if (shape === 'tight') return tightFormation({ ...u, models: ms }, ORIGIN);
    const depths = Array.from({ length: n }, (_, i) => ({ deep: i + 1, per: Math.ceil(n / (i + 1)) }));
    if (shape === 'block') {
      // about twice as wide as deep, with as few holes in the last row as it can
      const off = (r: (typeof depths)[number]) => r.deep * r.per - n + Math.abs(r.per / r.deep - 2);
      return rows(depths.filter((r) => n < 3 || (r.deep > 1 && r.per >= r.deep)).sort((a, b) => off(a) - off(b))[0].per).at;
    }
    // as far apart as coherency allows: the fewest rows that leave half an inch between two bases, or else the loosest
    let best = { gap: 0, at: line() };
    for (const { per } of depths) {
      let gap = 0, most = RULES.coherency.near;
      if (rows(per, most).whole) gap = most;
      else for (let i = 0; i < 6; i++) { const half = (gap + most) / 2; if (rows(per, half).whole) gap = half; else most = half; }
      if (gap > best.gap) best = { gap, at: rows(per, gap).at };
      if (best.gap >= 0.5) break;
    }
    return best.at;
  };
  return new Map([...spun(made(), 0, ORIGIN)].map(([id, p]) => [id, { x: p.x, y: up ? p.y : -p.y }]));
}

/** The shapes that differ for this unit: three round bases in a block are a tight group already. */
export function shapesFor(u: UnitState): { shape: Shape; at: Places }[] {
  const same = (a: Places, b: Places) => [...a.values()].every((p) => [...b.values()].some((q) => dist(p, q) < 0.3));
  return SHAPES.map((shape) => ({ shape, at: shapeOf(u, shape) })).filter((a, i, all) => !all.slice(0, i).some((b) => same(a.at, b.at)));
}

/** The same places taken by the shortest way: models on equal bases trade theirs while that saves walking. */
export function shortestWay(ms: ModelState[], to: Places): Places {
  const out = new Map(to), way = (m: ModelState, p: Pt) => (m.x - p.x) ** 2 + (m.y - p.y) ** 2;
  for (let traded = true; traded;) {
    traded = false;
    ms.forEach((a, i) => ms.slice(i + 1).forEach((b) => {
      const p = out.get(a.id)!, q = out.get(b.id)!;
      if (a.r !== b.r || a.hl !== b.hl || a.hw !== b.hw || way(a, q) + way(b, p) > way(a, p) + way(b, q) - 1e-6) return;
      out.set(a.id, q);
      out.set(b.id, p);
      traded = true;
    }));
  }
  return out;
}

/** As much of the slide `by` as every model can walk, straight from where it stands to its place and on. */
export function inReach(ms: ModelState[], to: Places, by: Pt, max: (m: ModelState) => number): Pt {
  const far = by.x ** 2 + by.y ** 2;
  if (far < 1e-9) return by;
  const part = Math.min(1, ...ms.map((m) => {
    const p = to.get(m.id)!, x = p.x - m.x, y = p.y - m.y, along = x * by.x + y * by.y, spare = max(m) ** 2 - x * x - y * y;
    return spare <= 0 ? 0 : (Math.sqrt(along * along + far * spare) - along) / far;
  }));
  return { x: by.x * part, y: by.y * part };
}

/** The first try that `fits`: at the spot itself, then on wider and wider rings round it, up to `far` inches away. */
export function nearestFit<T>(at: (by: Pt) => T, fits: (t: T) => boolean, far = 3): T | null {
  for (let r = 0; r <= far; r += 0.5) {
    for (let i = 0; i < (r ? 12 : 1); i++) {
      const a = (i / 12) * Math.PI * 2, t = at({ x: Math.cos(a) * r, y: Math.sin(a) * r });
      if (fits(t)) return t;
    }
  }
  return null;
}
