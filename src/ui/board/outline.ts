// One line round several bases: a unit on the table, or the ground within some inches of a group of models.
import { bodyBox, gap, girth, ptGap, type Body } from '../../engine/geometry';
import type { Pt } from '../../engine/types';

export type Shape = Body & { hull?: boolean };

/** How far a point is from a base as it is drawn (a hull is a rectangle with round corners); negative inside. */
function edgeGap(b: Shape, p: Pt): number {
  if (!b.hull || !b.hl) return ptGap(b, p);
  const w = girth(b), r = w * 0.45, c = Math.cos(b.rot ?? 0), s = Math.sin(b.rot ?? 0), dx = p.x - b.x, dy = p.y - b.y;
  const x = Math.abs(dx * c + dy * s) - b.hl - w + r, y = Math.abs(dy * c - dx * s) - w + r;
  return Math.hypot(Math.max(x, 0), Math.max(y, 0)) + Math.min(Math.max(x, y), 0) - r;
}

/** Two bases near each other, as one shape: the band between them. */
const band = (a: Shape, b: Shape): Shape => ({
  x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: 0, hw: Math.min(girth(a), girth(b)), hl: Math.hypot(b.x - a.x, b.y - a.y) / 2, rot: Math.atan2(b.y - a.y, b.x - a.x),
});

/** The closed lines round everything within `grow` of a base (one distance, or one for each), each as its points. With `join`, bases no further apart than that are
 *  tied together, and holes between them are left out: the line round a unit. */
export function outlines(bases: Shape[], grow: number | number[], join = 0): Pt[][] {
  if (!bases.length) return [];
  const shapes = [...bases], far = (i: number) => (typeof grow === 'number' ? grow : grow[i]), grows = [grow].flat();
  if (join) bases.forEach((a, i) => bases.slice(0, i).forEach((b) => { if (gap(a, b) <= join) shapes.push(band(a, b)); }));
  // how far each point of a grid is outside: every shape writes the points near it
  const step = Math.min(0.5, Math.max(0.2, (Math.min(...bases.map(girth)) + Math.min(...grows)) / 6)), all = bases.map(bodyBox), pad = Math.max(...grows) + step * 2;
  const x0 = Math.min(...all.map((b) => b.x0)) - pad, y0 = Math.min(...all.map((b) => b.y0)) - pad;
  const nx = Math.ceil((Math.max(...all.map((b) => b.x1)) + pad - x0) / step) + 1, ny = Math.ceil((Math.max(...all.map((b) => b.y1)) + pad - y0) / step) + 1;
  const v = new Float32Array(nx * ny).fill(step);
  shapes.forEach((b, k) => {
    const q = bodyBox(b), reach = far(k) + step * 1.5;
    for (let j = Math.max(0, Math.floor((q.y0 - reach - y0) / step)); j < ny && y0 + j * step <= q.y1 + reach; j++) {
      for (let i = Math.max(0, Math.floor((q.x0 - reach - x0) / step)); i < nx && x0 + i * step <= q.x1 + reach; i++) {
        v[j * nx + i] = Math.min(v[j * nx + i], edgeGap(b, { x: x0 + i * step, y: y0 + j * step }) - far(k));
      }
    }
  });
  // marching squares: round each cell, the line leaves over a side where the ground ends and comes in over the next where it begins
  const next = new Map<number, number>();
  for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    const n = j * nx + i, at = [n, n + 1, n + nx + 1, n + nx], side = [n * 2, (n + 1) * 2 + 1, (n + nx) * 2, n * 2 + 1], inside = at.map((k) => v[k] < 0);
    for (let k = 0; k < 4; k++) {
      if (!inside[k] || inside[(k + 1) % 4]) continue;
      let e = (k + 1) % 4;
      while (inside[e] || !inside[(e + 1) % 4]) e = (e + 1) % 4;
      next.set(side[k], side[e]);
    }
  }
  const point = (edge: number): Pt => {
    const n = edge >> 1, down = edge & 1, m = n + (down ? nx : 1), t = v[n] / (v[n] - v[m]), i = n % nx, j = (n - i) / nx;
    return { x: x0 + (i + (down ? 0 : t)) * step, y: y0 + (j + (down ? t : 0)) * step };
  };
  const out: Pt[][] = [];
  for (const start of next.keys()) {
    const loop: Pt[] = [];
    for (let e: number | undefined = start; e !== undefined && next.has(e);) { loop.push(point(e)); const to: number = next.get(e)!; next.delete(e); e = to; }
    if (loop.length > 2 && !(join && turn(loop) < 0)) out.push(loop);
  }
  return out;
}

/** Twice the area of a loop: positive round an island, negative round a hole. */
const turn = (l: Pt[]) => l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + p.x * q.y - p.y * q.x; }, 0);

/** Smooth closed lines through the loops, as an SVG path. */
export const pathOf = (loops: Pt[][]): string => loops.map((l) => {
  const mid = (i: number) => { const a = l[i % l.length], b = l[(i + 1) % l.length]; return `${((a.x + b.x) / 2).toFixed(2)} ${((a.y + b.y) / 2).toFixed(2)}`; };
  return `M${mid(0)}${l.map((_, i) => { const p = l[(i + 1) % l.length]; return `Q${p.x.toFixed(2)} ${p.y.toFixed(2)} ${mid(i + 1)}`; }).join('')}Z`;
}).join('');
