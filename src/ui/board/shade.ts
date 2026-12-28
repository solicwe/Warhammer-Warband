// The ground a unit cannot see from where it stands. From points on the edge of its bases one looks in every direction: past the end of
// each wall and the corner of each area, where what is seen changes, so the edges of the shade are true.
import { bodyBox, type Body } from '../../engine/geometry';
import { openRim, WALL_HALF } from '../../engine/sight';
import type { Pt, Seg } from '../../engine/types';
import type { screensAround } from '../../engine/visibility';

type Screens = ReturnType<typeof screensAround>;
/** The parts of a line of view that are seen: from, to, from, to ... in inches from the eye. */
type Seen = number[];
/** A wall, or a side of a block or an area, as an eye at (0, 0) has it: from which direction on, and how far round, it stands in view. */
interface Side { a: Pt; b: Pt; from: number; wide: number; area: number }
const WALL = -2, BLOCK = -1; // instead of the number of an area

const ROUND = 2 * Math.PI;
const turned = (a: number) => ((a % ROUND) + ROUND) % ROUND;

function sidesFor(o: Pt, { walls, blocks, areas }: Screens): Side[] {
  const out: Side[] = [];
  const add = (p: Pt, q: Pt, area: number, half: number) => {
    const a = { x: p.x - o.x, y: p.y - o.y }, b = { x: q.x - o.x, y: q.y - o.y }, round = a.x * b.y - a.y * b.x >= 0, [s, e] = round ? [a, b] : [b, a];
    const width = (c: Pt) => { const d = Math.hypot(c.x, c.y); return half ? (d > half ? Math.asin(half / d) : Math.PI / 2) : 0; };
    const start = Math.atan2(s.y, s.x), span = turned(Math.atan2(e.y, e.x) - start), ws = width(s), we = width(e);
    const lo = Math.min(-ws, span - we), hi = Math.max(ws, span + we);
    out.push({ a, b, from: turned(start + lo), wide: hi - lo, area });
  };
  for (const w of walls) add(w.a, w.b, WALL, WALL_HALF);
  [...blocks, ...areas.map((x) => x.poly)].forEach((poly, k) => poly.forEach((p, i) => add(p, poly[(i + 1) % poly.length], k < blocks.length ? BLOCK : k - blocks.length, 0)));
  return out;
}

/** What is seen along a direction past the sides that stand in it, up to `far` inches. */
function look(angle: number, far: number, sides: Side[], areas: Screens['areas']): Seen {
  const dx = Math.cos(angle), dy = Math.sin(angle), cuts: [number, number][] = [];
  let end = far;
  for (const { a, b, area } of sides) {
    const ca = dx * a.y - dy * a.x, cb = dx * b.y - dy * b.x, across = ca > 0 !== cb > 0;
    let t = Infinity;
    if (across) { const u = ca / (ca - cb); t = dx * (a.x + u * (b.x - a.x)) + dy * (a.y + u * (b.y - a.y)); if (t < 0) t = Infinity; }
    if (area === WALL) {
      if (Math.abs(ca) < WALL_HALF) { const e = dx * a.x + dy * a.y; if (e > 0 && e < t) t = e; }
      if (Math.abs(cb) < WALL_HALF) { const e = dx * b.x + dy * b.y; if (e > 0 && e < t) t = e; }
    }
    if (area < 0) { if (t < end) end = t; } else if (t < Infinity) cuts.push([t, area]);
  }
  if (!cuts.length) return [0, end];
  cuts.sort((x, y) => x[0] - y[0]);
  // an odd number of its sides ahead: the eye is in the area, which hides from the start
  const inNow = new Set<number>(), passed = new Set<number>(), out: Seen = [];
  for (const [, k] of cuts) if (inNow.has(k)) inNow.delete(k); else inNow.add(k);
  inNow.forEach((k) => passed.add(k));
  let from = 0;
  const add = (to: number) => {
    if (to - from > 1e-6 && [...passed].every((k) => areas[k].within.some((i) => inNow.has(i)))) {
      if (out.length && from - out[out.length - 1] < 1e-6) out[out.length - 1] = to; else out.push(from, to);
    }
    from = to;
  };
  for (const [t, k] of cuts) { if (t >= end) break; add(t); if (inNow.has(k)) inNow.delete(k); else { inNow.add(k); passed.add(k); } }
  add(end);
  return out;
}

/** A base that looks, and what stands around it: an area it is in hides nothing from it, though it may from the rest of its unit. */
export interface Looker { base: Body; screens: Screens }
/** The points it looks from: more round each base, the fewer bases the unit has. */
export const eyes = (base: Body, walls: Seg[], bases = 1): Pt[] => openRim(base, walls, Math.max(3, Math.min(12, Math.ceil(36 / bases))));

const STEP = 0.07;
/** What one eye sees of a table, as closed shapes, all turning the same way (they may overlap). */
export function seenFrom(o: Pt, screens: Screens, W: number, H: number): Pt[][] {
  const { areas } = screens, sides = sidesFor(o, screens), far = Math.hypot(Math.max(o.x, W - o.x), Math.max(o.y, H - o.y)) + 1;
  // the directions in which something comes into view or leaves it; between two of them the same sides stand in the way
  const dirs = [...new Set([0, ...sides.flatMap((x) => [x.from, turned(x.from + x.wide)])])].sort((a, b) => a - b), n = dirs.length;
  const there: Side[][] = dirs.map(() => []), rank = new Map(dirs.map((d, i) => [d, i]));
  for (const x of sides) for (let i = rank.get(x.from)!, k = 0; k < n && turned(dirs[i] - x.from) < x.wide - 1e-9; i = (i + 1) % n, k++) there[i].push(x);
  const fan: Pt[] = [], out: Pt[][] = [fan], at = (a: number, d: number): Pt => ({ x: o.x + Math.cos(a) * d, y: o.y + Math.sin(a) * d });
  const sector = (a: number, b: number, A: Seen, B: Seen, by: Side[], deep: number) => {
    if (A.length !== B.length && deep < 4) { const m = (a + b) / 2, M = look(m, far, by, areas); sector(a, m, A, M, by, deep + 1); sector(m, b, M, B, by, deep + 1); return; }
    fan.push(at(a, A[0] === 0 ? A[1] : 0), at(b, B[0] === 0 ? B[1] : 0));
    for (let i = A[0] === 0 ? 2 : 0; i < Math.min(A.length, B.length); i += 2) out.push([at(a, A[i]), at(a, A[i + 1]), at(b, B[i + 1]), at(b, B[i])]);
  };
  for (let i = 0; i < n; i++) {
    const a = dirs[i] + 1e-5, b = (i + 1 < n ? dirs[i + 1] : ROUND) - 1e-5;
    if (b - a < 1e-5) continue;
    const parts = Math.ceil((b - a) / STEP);
    let A = look(a, far, there[i], areas);
    for (let k = 1; k <= parts; k++) { const x = a + ((b - a) * (k - 1)) / parts, y = a + ((b - a) * k) / parts, B = look(y, far, there[i], areas); sector(x, y, A, B, there[i], 0); A = B; }
  }
  return out;
}

const PPI = 6; // few pixels to the inch: the browser smooths them, so the shade has a soft edge
/** The picture of the shade: dark where none of them sees the ground. Worked out a few milliseconds at a time, so that the page never
 *  waits for it; nothing comes of it once `stop` says so. */
export async function shadePicture(lookers: Looker[], W: number, H: number, stop: () => boolean): Promise<string> {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d');
  canvas.width = W * PPI; canvas.height = H * PPI;
  if (!c) return '';
  let since = performance.now();
  c.scale(PPI, PPI);
  c.fillStyle = '#0a0d12';
  c.fillRect(0, 0, W, H);
  c.globalCompositeOperation = 'destination-out';
  for (const { base, screens } of lookers) for (const o of eyes(base, screens.walls, lookers.length)) {
    if (performance.now() - since > 8) {
      await new Promise((go) => { setTimeout(go); });
      if (stop()) return '';
      since = performance.now();
    }
    c.beginPath();
    for (const shape of seenFrom(o, screens, W, H)) { shape.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath(); }
    c.fill();
  }
  for (const b of lookers.map((l) => bodyBox(l.base))) c.clearRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
  const picture = new Image();
  picture.src = canvas.toDataURL();
  await picture.decode().catch(() => undefined); // ready to be drawn when it is put on the map
  return picture.src;
}
