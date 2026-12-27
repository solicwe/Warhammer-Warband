// The search for a line of sight (sight.ts) against a slow and simple check: every line between 25 points of one base and 25 of the other.
import { describe, expect, it } from 'vitest';
import { LAYOUTS } from './config';
import { buildTerrain } from './game';
import { axis, girth, pointInPoly, pointSegDist, segCrossesPoly, segSegDist, segsTouch } from './geometry';
import type { Body } from './geometry';
import { seesAll, sightLine, WALL_HALF } from './sight';
import type { Pt, Seg } from './types';

const base = (x: number, y: number, r = 0.63): Body => ({ x, y, r });
const block = (x0: number, y0: number, x1: number, y1: number): Pt[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const sees = (a: Body, b: Body, walls: Seg[], areas: Pt[][]) => !!sightLine(a, b, walls, areas);

describe('a line from any part of one base to any part of the other (06.01)', () => {
  it('sees past a corner with the very edge of the base, and not when even that is behind it', () => {
    expect(sees(base(5, 20), base(25, 20), [], [block(10, 0, 20, 20.55)])).toBe(true);
    expect(sees(base(5, 20), base(25, 20), [], [block(10, 0, 20, 20.7)])).toBe(false);
  });

  it('sees through a gap only a slanted line passes', () => {
    expect(sees(base(5, 20), base(25, 20), [], [block(10, 0, 12, 20.1), block(18, 19.9, 20, 40)])).toBe(true);
    expect(sees(base(5, 20), base(25, 20), [], [block(10, 0, 12, 20.1), block(12.2, 19.9, 20, 40)])).toBe(false);
  });

  it('a wall blocks as thick as it is drawn, its end too', () => {
    const wall = (y: number): Seg[] => [{ a: { x: 15, y: 0 }, b: { x: 15, y } }];
    expect(sees(base(5, 20), base(25, 20), wall(20.63 - WALL_HALF - 0.05), [])).toBe(true);
    expect(sees(base(5, 20), base(25, 20), wall(20.63), [])).toBe(false);
  });
});

describe('every part that faces the viewer is seen (06.01, fully visible)', () => {
  const tank: Body = { x: 25, y: 20, r: 2.2, hl: 1.4, hw: 1.6, rot: Math.PI / 2 };
  it('a tank with only its nose behind a ruin is seen, but not all of it', () => {
    expect(sees(base(5, 20), tank, [], [block(10, 0, 20, 18.2)])).toBe(true);
    expect(seesAll(base(5, 20), tank, [], [block(10, 0, 20, 18.2)])).toBe(false);
    expect(seesAll(base(5, 20), tank, [], [block(10, 0, 20, 17)])).toBe(true);
  });
});

describe('on the official layouts', () => {
  const rim = (m: Body): Pt[] => [m, ...Array.from({ length: 24 }, (_, i) => {
    const w = (i / 24) * 2 * Math.PI, ax = axis(m), end = Math.cos(w - (m.rot ?? 0)) >= 0 ? ax.b : ax.a;
    return { x: end.x + Math.cos(w) * girth(m), y: end.y + Math.sin(w) * girth(m) };
  })];
  const on = (m: Body, p: Pt) => pointSegDist(p, axis(m)) <= girth(m) + 1e-6;
  let seed = 11;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  it('finds a line whenever there is one, and only lines nothing blocks', () => {
    let seen = 0, asked = 0;
    for (const { id } of LAYOUTS.filter((_, i) => i % 6 === 0)) {
      const { terrain } = buildTerrain(id), walls = terrain.flatMap((t) => (t.category === 'dense' ? t.walls : []));
      const place = (): Body => {
        for (;;) {
          const m: Body = { ...(rnd() < 0.7 ? { r: 0.63 } : { r: 2.2, hl: 1.4, hw: 1.6 }), x: 3 + rnd() * 38, y: 3 + rnd() * 54, rot: rnd() * 6.28 };
          if (walls.every((w) => segSegDist(axis(m), w) >= girth(m) * 0.85)) return m;
        }
      };
      for (let k = 0; k < 40; k++) {
        const a = place(), b = place();
        if (Math.hypot(a.x - b.x, a.y - b.y) < 6) continue;
        const areas = terrain.filter((t) => t.category !== 'exposed' && !pointInPoly(a, t.poly) && !pointInPoly(b, t.poly)).map((t) => t.poly);
        const open = (p: Pt, q: Pt, slack = 0) => walls.every((w) => segSegDist({ a: p, b: q }, w) >= WALL_HALF - slack) && areas.every((t) => !segCrossesPoly({ a: p, b: q }, t));
        const real = (m: Body) => rim(m).filter((p) => !walls.some((w) => segsTouch({ a: m, b: p }, w)));
        const line = sightLine(a, b, walls, areas), where = `${id}: ${a.x.toFixed(2)},${a.y.toFixed(2)} to ${b.x.toFixed(2)},${b.y.toFixed(2)}`;
        asked++;
        if (line) {
          seen++;
          expect(open(line.a, line.b, 1e-6), where).toBe(true);
          expect(on(a, line.a) && on(b, line.b), where).toBe(true);
        } else {
          const to = real(b);
          expect(real(a).some((p) => to.some((q) => open(p, q))), where).toBe(false);
        }
      }
    }
    expect(asked).toBeGreaterThan(250);
    expect(seen).toBeGreaterThan(40);
  });
});
