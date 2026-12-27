// Where the words on the map stand: beside what they name, off the models and off each other. All in pixels of the screen.
import type { Pt } from '../../engine/types';
import type { Fact } from './facts';

export interface Box { x: number; y: number; w: number; h: number }
/** Some words: their size, and the places they may take by their upper left corner, the best first. `must`: shown even where there is no room. */
export interface Words { id: string; w: number; h: number; at: Pt[]; must?: boolean }

const over = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const into = (v: number, from: number, len: number, room: number) => (len > room ? from : Math.min(from + room - len, Math.max(from, v)));

/** The places round a box: above it, below, right, left, then its corners. */
export function around(b: Box, w: number, h: number, gap = 4): Pt[] {
  const mid = b.x + (b.w - w) / 2, up = b.y - h - gap, down = b.y + b.h + gap, right = b.x + b.w + gap, left = b.x - w - gap, level = b.y + (b.h - h) / 2;
  return [[mid, up], [mid, down], [right, level], [left, level], [right, up], [left, up], [right, down], [left, down]].map(([x, y]) => ({ x, y }));
}

/** The places for something that marks a point: on the point, then beside it, further and further. `mid`: its middle within the words. */
export function about(p: Pt, mid: Pt, step = 24): Pt[] {
  const ways = [[0, -1], [0, 1], [1, 0], [-1, 0], [0.7, -0.7], [-0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]];
  return [[0, 0], ...[1, 2, 3].flatMap((k) => ways.map(([x, y]) => [x * k * step, y * k * step]))].map(([x, y]) => ({ x: p.x - mid.x + x, y: p.y - mid.y + y }));
}

/** A place for each, in the order given (the most important first), inside the view. One that would cover other words, or lie on models with
 *  more than a third of itself, is left out, unless it must be shown: then it takes the least bad place. */
export function place(words: Words[], models: Box[], view: Box): Map<string, Pt> {
  const out = new Map<string, Pt>(), taken: Box[] = [];
  for (const { id, w, h, at, must } of words) {
    let best: Pt | null = null, cost = Infinity;
    for (const p of at) {
      const b = { x: into(p.x, view.x, w, view.w), y: into(p.y, view.y, h, view.h), w, h };
      const other = taken.reduce((a, t) => a + over(b, t), 0), on = models.reduce((a, m) => a + over(b, m), 0), c = other * 4 + on;
      if (c < cost && (must || (!other && on <= (w * h) / 3))) { best = { x: b.x, y: b.y }; cost = c; }
      if (!c) break;
    }
    if (best) { out.set(id, best); taken.push({ ...best, w, h }); }
  }
  return out;
}

let pen: CanvasRenderingContext2D | null | undefined;
const known = new Map<string, number>();
/** How wide a text is, in pixels. */
export function widthOf(text: string, size: number, bold = false): number {
  const key = `${bold ? 'b' : ''}${size}${text}`;
  let w = known.get(key);
  if (w !== undefined) return w;
  if (pen === undefined) pen = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (pen) { pen.font = `${bold ? 600 : 400} ${size}px ${getComputedStyle(document.body).fontFamily}`; w = pen.measureText(text).width; } else w = text.length * size * 0.53;
  if (known.size > 3000) known.clear();
  known.set(key, w);
  return w;
}

export const FACT = 12, NAME = 13, LINE = 15, DISC = 22;
/** Facts one after the other with commas, in lines of about that width; the ones past the last line are counted. */
export function linesOf(facts: Fact[], wide = 190, most = 3): Fact[][] {
  const lines: Fact[][] = [];
  let used = 0, left = facts.length;
  for (const f of facts) {
    const w = widthOf(`${f.text}, `, FACT);
    if (!lines.length || used + w > wide) {
      if (lines.length === most) { lines[most - 1].push({ text: `+${left}` }); break; }
      lines.push([]);
      used = 0;
    }
    lines[lines.length - 1].push(f);
    used += w;
    left--;
  }
  return lines;
}
/** The size of some words: a name, or an objective's disc with the score beside it, over its lines of facts. */
export function sizeOf({ name, disc, score }: { name?: string; disc?: unknown; score?: [number, number] }, lines: Fact[][]) {
  const head = disc ? { w: DISC + (score ? 4 + widthOf(score.join(' : '), NAME, true) : 0), h: DISC } : { w: name ? widthOf(name, NAME, true) : 0, h: name ? NAME + 3 : 0 };
  return { head, w: Math.max(head.w, ...lines.map((l) => widthOf(l.map((f) => f.text).join(', '), FACT))) + 4, h: head.h + lines.length * LINE };
}
