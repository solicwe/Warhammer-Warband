// Can one base see another past walls and terrain areas? Geometry only: visibility.ts says which areas are in the way.
//
// A line of sight is one straight line from any part of a model to any part of another (06.01). If there is one at all,
// it can be slid and turned until it grazes two things: the end of a wall, the corner of an area or the edge of a base.
// So those lines are the only ones to try.
import { axis, girth, pointInPoly, pointSegDist, segSegDist, segsTouch } from './geometry';
import type { Body } from './geometry';
import type { Pt, Seg } from './types';

/** Half the thickness of a ruin's wall, as the board draws it. */
export const WALL_HALF = 0.18;
/** Half the width of a line of sight, which is 1 mm wide. */
const HAIR = 0.02;

/** The points p with x * p.x + y * p.y = k; (x, y) is of length 1. */
interface Line { x: number; y: number; k: number }
interface Disc extends Pt { r: number }

/** How far a point lies to the side of a line. */
const aside = (l: Line, p: Pt) => l.x * p.x + l.y * p.y - l.k;
/** The point of a line at `v` along it. */
const at = (l: Line, v: number): Pt => ({ x: l.x * l.k - l.y * v, y: l.y * l.k + l.x * v });

/** The discs a base is made of: one, or the two ends of an oval. */
function discs(b: Body, less = 0): Disc[] {
  const r = Math.max(0, girth(b) - less), ax = axis(b);
  return b.hl ? [{ ...ax.a, r }, { ...ax.b, r }] : [{ x: b.x, y: b.y, r }];
}

/** The lines that touch two discs: first the two that keep both on one side, then the two that pass between them. */
function tangents(a: Disc, b: Disc): Line[] {
  const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, out: Line[] = [];
  if (!d2) return out;
  for (const rb of a.r && b.r ? [b.r, -b.r] : [b.r]) {
    const c = a.r - rb, h = Math.sqrt(d2 - c * c);
    if (Number.isNaN(h)) continue;
    for (const s of a.r || b.r ? [h, -h] : [h]) {
      const x = (c * dx - s * dy) / d2, y = (c * dy + s * dx) / d2;
      out.push({ x, y, k: x * a.x + y * a.y + a.r });
    }
  }
  return out;
}

/** The parts of a segment inside a polygon, as shares of its length. */
export function partsInside(p: Pt, q: Pt, poly: Pt[]): [number, number][] {
  const rx = q.x - p.x, ry = q.y - p.y, ts = [0, 1], out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ex = b.x - a.x, ey = b.y - a.y, den = rx * ey - ry * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den, u = ((a.x - p.x) * ry - (a.y - p.y) * rx) / den;
    if (t > 0 && t < 1 && u > -1e-9 && u < 1 + 1e-9) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  for (let i = 1; i < ts.length; i++) {
    const m = (ts[i] + ts[i - 1]) / 2, last = out[out.length - 1];
    if (ts[i] - ts[i - 1] < 1e-7 || !pointInPoly({ x: p.x + rx * m, y: p.y + ry * m }, poly)) continue;
    if (last && ts[i - 1] - last[1] < 1e-7) last[1] = ts[i]; else out.push([ts[i - 1], ts[i]]);
  }
  return out;
}

/** Where a line enters and leaves a base, measured along the line. */
function chord(b: Body, l: Line): [number, number] | null {
  const g = girth(b), ax = axis(b);
  let lo = Infinity, hi = -Infinity;
  const take = (x: number, y: number, w = 0) => { const m = l.x * y - l.y * x; lo = Math.min(lo, m - w); hi = Math.max(hi, m + w); };
  for (const c of b.hl ? [ax.a, ax.b] : [ax.a]) { const h = g * g - aside(l, c) ** 2; if (h >= 0) take(c.x, c.y, Math.sqrt(h)); }
  if (b.hl) for (const s of [g, -g]) { // the straight sides of an oval
    const wx = (-(ax.b.y - ax.a.y) / (2 * b.hl)) * s, wy = ((ax.b.x - ax.a.x) / (2 * b.hl)) * s;
    const d1 = aside(l, { x: ax.a.x + wx, y: ax.a.y + wy }), d2 = aside(l, { x: ax.b.x + wx, y: ax.b.y + wy }), f = d1 / (d1 - d2);
    if (d1 * d2 <= 0 && d1 !== d2) take(ax.a.x + wx + (ax.b.x - ax.a.x) * f, ax.a.y + wy + (ax.b.y - ax.a.y) * f);
  }
  return lo <= hi ? [lo, hi] : null;
}

const cornerCache = new WeakMap<Pt[], Pt[]>();
/** The corners of an area a line can graze: the ones that point outwards. */
function corners(poly: Pt[]): Pt[] {
  let c = cornerCache.get(poly);
  if (!c) {
    const n = poly.length, area = poly.reduce((t, p, i) => t + p.x * poly[(i + 1) % n].y - poly[(i + 1) % n].x * p.y, 0);
    c = poly.filter((p, i) => { const a = poly[(i + n - 1) % n], b = poly[(i + 1) % n]; return ((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) * area > 1e-9; });
    cornerCache.set(poly, c);
  }
  return c;
}

/** Points all round the edge of a base. */
function rim(b: Body, n = 24): Pt[] {
  const g = girth(b), t = b.hl ? b.rot ?? 0 : 0, c = Math.cos(t), s = Math.sin(t);
  return Array.from({ length: n }, (_, i) => {
    const w = ((i + 0.5) / n) * 2 * Math.PI, x = Math.cos(w) * g + Math.sign(Math.cos(w)) * (b.hl ?? 0), y = Math.sin(w) * g;
    return { x: b.x + x * c - y * s, y: b.y + x * s + y * c };
  });
}

interface Corridor { walls: Seg[]; areas: Pt[][]; sides: (Line & Seg)[]; reaches: (pts: Pt[], r: number) => boolean; along: Pt }

/** Between two bases: the lines along their two sides and what reaches in between. Null when one base lies in the other. */
function corridor(a: Body, b: Body, walls: Seg[], areas: Pt[][]): Corridor | null {
  const A = discs(a), B = discs(b), sides: Corridor['sides'] = [];
  for (const i of A) for (const j of B) for (const l of tangents(i, j).slice(0, 2)) {
    if ([...A, ...B].some((c) => aside(l, c) + c.r > 1e-6) || sides.some((m) => Math.abs(m.x - l.x) + Math.abs(m.y - l.y) < 1e-6)) continue;
    sides.push({ ...l, a: { x: i.x + l.x * i.r, y: i.y + l.y * i.r }, b: { x: j.x + l.x * j.r, y: j.y + l.y * j.r } });
  }
  if (sides.length < 2) return null;
  const D = Math.hypot(b.x - a.x, b.y - a.y), u = { x: (b.x - a.x) / D, y: (b.y - a.y) / D }, on = (p: Pt) => u.x * p.x + u.y * p.y;
  const lo = Math.min(...A.map((c) => on(c) - c.r)), hi = Math.max(...B.map((c) => on(c) + c.r)), [s, t] = sides;
  const reaches = (pts: Pt[], r: number) => {
    let left = false, right = false, after = false, before = false;
    for (const p of pts) { left ||= aside(s, p) < r; right ||= aside(t, p) < r; after ||= on(p) > lo - r; before ||= on(p) < hi + r; }
    return left && right && after && before;
  };
  return { walls: walls.filter((w) => reaches([w.a, w.b], WALL_HALF)), areas: areas.filter((t) => reaches(t, 0)), sides, reaches, along: u };
}

/** Does nothing block the line from p to q? What lies to one side of it as a whole does not. */
function clear(p: Pt, q: Pt, { walls, areas }: Corridor): boolean {
  const dx = q.x - p.x, dy = q.y - p.y, r = WALL_HALF * Math.hypot(dx, dy), off = (t: Pt) => dx * (t.y - p.y) - dy * (t.x - p.x);
  for (const w of walls) {
    const a = off(w.a), b = off(w.b);
    if (Math.min(a, b) < r && Math.max(a, b) > -r && segSegDist({ a: p, b: q }, w) < WALL_HALF) return false;
  }
  for (const t of areas) {
    let lo = 0, hi = 0;
    for (const x of t) { const v = off(x); if (v < lo) lo = v; else if (v > hi) hi = v; }
    if (lo && hi && partsInside(p, q, t).length) return false;
  }
  return true;
}
/** A base pressed against a wall overlaps it a little: the part beyond the wall is not there, it neither sees nor is seen. */
const beyondWall = (b: Body, p: Pt, walls: Seg[]) => walls.some((w) => segsTouch({ a: b, b: p }, w));
const wallsOver = (b: Body, { walls }: Corridor) => walls.filter((w) => segSegDist(axis(b), w) < girth(b) + 1e-6);

/** Points round the edge of a base that it can see from: those beyond or in a wall it is pressed against are not there. */
export function openRim(b: Body, walls: Seg[], n: number): Pt[] {
  const over = walls.filter((w) => segSegDist(axis(b), w) < girth(b) + WALL_HALF);
  const pts = rim(b, n).filter((p) => !beyondWall(b, p, over) && !over.some((w) => pointSegDist(p, w) < WALL_HALF));
  return pts.length ? pts : [{ x: b.x, y: b.y }];
}

/** One wall or one area reaches from side to side: quick to see, and the usual reason why nothing passes. */
function shut({ walls, areas, sides: [s, t] }: Corridor): boolean {
  if (walls.some((w) => segSegDist(s, w) < WALL_HALF && segSegDist(t, w) < WALL_HALF)) return true;
  const inside = ({ a, b }: Seg, poly: Pt[]) => {
    const [w] = partsInside(a, b, poly).sort((x, y) => y[1] - y[0] - (x[1] - x[0])), m = w && (w[0] + w[1]) / 2;
    return w && { x: a.x + (b.x - a.x) * m, y: a.y + (b.y - a.y) * m };
  };
  return areas.some((poly) => {
    const m = inside(s, poly), n = m && inside(t, poly), w = n ? partsInside(m, n, poly) : [];
    return w.length === 1 && w[0][1] - w[0][0] > 1 - 2e-6;
  });
}

/** A line of sight from one base to another, or null. Walls block with their thickness, areas with all of their inside. */
export function sightLine(a: Body, b: Body, walls: Seg[], areas: Pt[][]): Seg | null {
  const c = corridor(a, b, walls, areas);
  if (!c || clear(a, b, c)) return { a, b };
  if (shut(c)) return null;
  const grazed: Disc[] = [...discs(a, HAIR), ...discs(b, HAIR)];
  const add = (p: Pt, r: number) => { if (c.reaches([p], r) && !grazed.some((g) => g.r === r && Math.abs(g.x - p.x) + Math.abs(g.y - p.y) < 0.01)) grazed.push({ x: p.x, y: p.y, r }); };
  for (const w of c.walls) { add(w.a, WALL_HALF + HAIR); add(w.b, WALL_HALF + HAIR); }
  for (const t of c.areas) for (const p of corners(t)) add(p, HAIR);
  const over = new Map([a, b].map((m) => [m, wallsOver(m, c)])), cut = (m: Body, p: Pt) => beyondWall(m, p, over.get(m)!);
  for (const m of [a, b]) if (m.r) { // something lies over the base: a line can also start where its free edge ends
    const pts = rim(m), free = pts.map((p) => !cut(m, p) && !over.get(m)!.some((w) => pointSegDist(p, w) < WALL_HALF) && !c.areas.some((t) => pointInPoly(p, t)));
    pts.forEach((p, i) => { if (free[i] && !(free[(i + 1) % pts.length] && free[(i + pts.length - 1) % pts.length])) add(p, 0); });
  }
  // where a line leaves a base: at its near edge, or at the far one when the near one is beyond a wall
  const end = (m: Body, l: Line, near: number, far: number) => [at(l, near), at(l, far)].find((p) => !cut(m, p));
  for (let i = 1; i < grazed.length; i++) for (let j = 0; j < i; j++) for (const l of tangents(grazed[j], grazed[i])) {
    const p = chord(a, l), q = p && chord(b, l), ahead = l.x * c.along.y - l.y * c.along.x > 0 ? 1 : 0; // does the line run from a to b?
    const from = q && end(a, l, p[ahead], p[1 - ahead]), to = from && end(b, l, q[1 - ahead], q[ahead]);
    if (to && clear(from, to, c)) return { a: from, b: to };
  }
  return null;
}

/** Is every part of `b` that faces `a` seen from some part of it (06.01, fully visible)? The last millimetre of its edge does not count. */
export function seesAll(a: Body, b: Body, walls: Seg[], areas: Pt[][]): boolean {
  const c = corridor(a, b, walls, areas);
  if (!c || (!c.walls.length && !c.areas.length)) return true;
  const A = discs(a), ax = axis(b), g = girth(b), over = wallsOver(b, c);
  const seen = (q: Pt) => beyondWall(b, q, over) || over.some((w) => pointSegDist(q, w) < WALL_HALF) || !!sightLine(a, { ...q, r: 0 }, c.walls, c.areas);
  for (const side of c.sides) {
    const l = { ...side, k: side.k - 2 * HAIR }, e = chord(b, l);
    if (e && !seen(at(l, e[l.x * c.along.y - l.y * c.along.x > 0 ? 0 : 1]))) return false;
  }
  return rim(b).every((q) => {
    if (c.sides.some((l) => aside(l, q) > -2 * HAIR)) return true;
    const f = b.hl ? Math.max(0, Math.min(1, ((q.x - ax.a.x) * (ax.b.x - ax.a.x) + (q.y - ax.a.y) * (ax.b.y - ax.a.y)) / (4 * b.hl * b.hl))) : 0;
    const nx = (q.x - ax.a.x - (ax.b.x - ax.a.x) * f) / g, ny = (q.y - ax.a.y - (ax.b.y - ax.a.y) * f) / g;
    return !A.some((d) => nx * (d.x - q.x) + ny * (d.y - q.y) + d.r > HAIR) || seen(q); // it faces away, or it is seen
  });
}
