// The traced layouts give walls twice (two plates meeting), as a thin wall's two faces an inch apart, or as a tangle
// of stubs. buildTerrain cleans them, so on the table (walls draw about 0.6" wide with their shadow) no two walls lie
// side by side and none cross another, on any of the 45 layouts.
import { expect, it } from 'vitest';
import { LAYOUTS } from './config';
import { buildTerrain } from './game';
import type { Pt, Seg } from './types';

/** how long a stretch of t runs alongside s within `gap` inches */
const alongside = (s: Seg, t: Seg, gap: number) => {
  const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  const ux = (s.b.x - s.a.x) / L, uy = (s.b.y - s.a.y) / L;
  const side = (p: Pt) => (p.x - s.a.x) * uy - (p.y - s.a.y) * ux;
  if (Math.abs(side(t.a)) > gap || Math.abs(side(t.b)) > gap || Math.abs(side(t.a) - side(t.b)) > 0.45) return 0;
  const along = (p: Pt) => (p.x - s.a.x) * ux + (p.y - s.a.y) * uy;
  return Math.min(L, Math.max(along(t.a), along(t.b))) - Math.max(0, Math.min(along(t.a), along(t.b)));
};
const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const crosses = (s: Seg, t: Seg) => cross(t.a, t.b, s.a) * cross(t.a, t.b, s.b) < -0.3 && cross(s.a, s.b, t.a) * cross(s.a, s.b, t.b) < -0.3;

it('no wall runs alongside or crosses another on any of the 45 layouts', () => {
  const bad: string[] = [];
  for (const L of LAYOUTS) {
    const ws = buildTerrain(L.id).terrain.flatMap((t) => t.walls);
    for (let a = 0; a < ws.length; a++) for (let b = a + 1; b < ws.length; b++) {
      if (alongside(ws[a], ws[b], 1.35) > 0.6 || alongside(ws[b], ws[a], 1.35) > 0.6) bad.push(`${L.id} side by side`);
      else if (crosses(ws[a], ws[b])) bad.push(`${L.id} crossing`);
    }
  }
  expect(LAYOUTS.length).toBe(45);
  expect([...new Set(bad)]).toEqual([]);
});

it('walls stay on their plate', () => {
  const es = (p: Pt[]) => p.map((a, i) => ({ a, b: p[(i + 1) % p.length] }));
  const segDist = (s: Seg, t: Seg) => {
    const pd = (p: Pt, w: Seg) => { const L2 = (w.b.x - w.a.x) ** 2 + (w.b.y - w.a.y) ** 2; const f = L2 ? Math.max(0, Math.min(1, ((p.x - w.a.x) * (w.b.x - w.a.x) + (p.y - w.a.y) * (w.b.y - w.a.y)) / L2)) : 0; return Math.hypot(p.x - w.a.x - f * (w.b.x - w.a.x), p.y - w.a.y - f * (w.b.y - w.a.y)); };
    return crosses(s, t) ? 0 : Math.min(pd(s.a, t), pd(s.b, t), pd(t.a, s), pd(t.b, s));
  };
  const inside = (p: Pt, poly: Pt[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i].y > p.y) !== (poly[j].y > p.y) && p.x < ((poly[j].x - poly[i].x) * (p.y - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) c = !c; return c; };
  const off: string[] = [];
  for (const L of LAYOUTS) {
    const ts = buildTerrain(L.id).terrain.filter((t) => t.kind !== 'objective-area');
    for (const t of ts) for (const w of t.walls) for (const p of [w.a, w.b]) if (!inside(p, t.poly) && Math.min(...es(t.poly).map((e) => segDist({ a: p, b: p }, e))) > 0.35) off.push(`${L.id} ${t.id}`);
  }
  expect(off).toEqual([]);
});

it('every layout has ruin walls on dense terrain and no blank terrain pieces', () => {
  for (const L of LAYOUTS) {
    const { terrain, objectives } = buildTerrain(L.id);
    const totalWalls = terrain.reduce((sum, t) => sum + t.walls.length, 0);
    // the floor guards against a layout that lost its walls; a tangled trace is cleaned to one L (30 Nov 2026: the mirrored
    // purge-the-foe-vs-reconnaissance-1 has 26, the next lowest 30)
    expect(totalWalls, `layout ${L.id} should have adequate walls`).toBeGreaterThanOrEqual(24);

    for (const t of terrain) {
      const hasWalls = t.walls.length > 0;
      const hasObs = (t.obstacles ?? []).length > 0;
      const hasBox = !!t.box;
      expect(hasWalls || hasObs || hasBox, `layout ${L.id} piece ${t.id} must not be blank`).toBe(true);

      if (t.category === 'dense' && !t.box) {
        expect(t.walls.length, `dense ruin ${t.id} in ${L.id} must have walls`).toBeGreaterThan(0);
      }
    }

    // Every central objective placed on a terrain footprint must have walls
    for (const o of objectives) {
      if (o.terrainId) {
        const t = terrain.find((piece) => piece.id === o.terrainId);
        if (t && t.category === 'dense') {
          expect(t.walls.length, `objective ${o.id} in ${L.id} on dense terrain must have walls`).toBeGreaterThan(0);
        }
      }
    }
  }
});

// Owner, 2 Dec 2026 ("the game does not match the layout picture"): a tilted ruin with a doorway gap (ends 0.35" apart) was taken for a
// tangle of stubs and closed into one long L, with two of its four traced walls gone and the L running 4" past the traced wall.
it('a ruin whose walls only leave a doorway keeps the walls as traced', () => {
  const L = LAYOUTS.find((l) => l.id === 'take-and-hold-vs-disruption-2')!;
  const i = L.terrain.findIndex((t) => t.poly.some(([x, y]) => Math.abs(x - 3.78) < 0.01 && Math.abs(y - 47.3) < 0.01));
  expect(i).toBeGreaterThanOrEqual(0);
  const built = buildTerrain(L.id).terrain.filter((t) => t.kind !== 'objective-area')[i];
  expect(built.walls.length).toBe(L.terrain[i].walls.length);
  for (const [x0, y0, x1, y1] of L.terrain[i].walls) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    expect(built.walls.some((w) => Math.hypot(w.a.x - x0, w.a.y - y0) + Math.hypot(w.b.x - x1, w.b.y - y1) < 0.6 || Math.hypot(w.a.x - x1, w.a.y - y1) + Math.hypot(w.b.x - x0, w.b.y - y0) < 0.6), `wall of ${len.toFixed(1)}" as traced`).toBe(true);
  }
});

// Owner, 2 Dec 2026 ("the wall is crooked, it should follow the edge, it only leans inward"): the trace puts a wall a few degrees off the
// outline of its plate; buildTerrain lays a wall that stands near an edge (within 1.8", within 15 degrees) parallel to it.
it('a wall that stands along a plate edge is parallel to that edge', () => {
  const bad: string[] = [];
  let checked = 0;
  for (const L of LAYOUTS) {
    for (const t of buildTerrain(L.id).terrain.filter((x) => x.kind !== 'objective-area' && !x.box)) {
      const edges = t.poly.map((p, i) => ({ a: p, b: t.poly[(i + 1) % t.poly.length] })).filter((e) => Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) >= 1.5);
      for (const w of t.walls) {
        if (Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) < 2) continue;
        const wa = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
        const pd = (p: Pt, e: Seg) => { const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y; const f = Math.max(0, Math.min(1, ((p.x - e.a.x) * dx + (p.y - e.a.y) * dy) / (dx * dx + dy * dy))); return Math.hypot(p.x - e.a.x - f * dx, p.y - e.a.y - f * dy); };
        let best: number | null = null, bestScore = Infinity;
        for (const e of edges) {
          let da = (Math.abs(wa - Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x)) * 180) / Math.PI % 180; da = Math.min(da, 180 - da);
          const d = Math.max(pd(w.a, e), pd(w.b, e));
          if (da > 15 || d > 1.8) continue;
          if (d + da / 10 < bestScore) { bestScore = d + da / 10; best = da; }
        }
        if (best === null) continue;
        checked++;
        if (best > 3) bad.push(`${L.id} ${t.id} ${best.toFixed(1)} deg`);
      }
    }
  }
  expect(checked).toBeGreaterThan(500);
  expect(bad.length / checked).toBeLessThan(0.1); // a wall at a bend of the outline lies along one side only
});

it('a corner is square, and one that leaned along the edge of its plate has a leg to stand behind (owner, 28 Dec 2026)', () => {
  const walls = buildTerrain('take-and-hold-vs-purge-the-foe-3').terrain.flatMap((t) => t.walls);
  const up = walls.find((w) => Math.abs(w.a.x - w.b.x) < 0.3 && Math.abs(w.a.x - 16) < 0.3 && Math.max(w.a.y, w.b.y) < 15)!;
  const foot = up.a.y > up.b.y ? up.a : up.b, leg = walls.find((w) => w !== up && [w.a, w.b].some((p) => Math.hypot(p.x - foot.x, p.y - foot.y) < 0.01))!;
  expect(Math.abs((up.a.x - up.b.x) * (leg.a.x - leg.b.x) + (up.a.y - up.b.y) * (leg.a.y - leg.b.y))).toBeLessThan(0.1);
  expect(Math.hypot(leg.a.x - leg.b.x, leg.a.y - leg.b.y)).toBeGreaterThan(3); // 2.1 as traced
});

it('a wall that runs on across two plates is one straight line (owner, 28 Dec 2026)', () => {
  for (const id of ['disruption-mirror-1', 'priority-assets-vs-reconnaissance-1', 'take-and-hold-vs-disruption-2', 'take-and-hold-vs-disruption-3', 'take-and-hold-vs-reconnaissance-1', 'take-and-hold-vs-reconnaissance-3']) {
    const T = buildTerrain(id).terrain, ends = (w: Seg) => [[w.a, w.b], [w.b, w.a]];
    const joins = T.flatMap((t) => T.filter((o) => o !== t).flatMap((o) => t.walls.flatMap((v) => o.walls.flatMap((w) => ends(v).flatMap(([p, p2]) => ends(w).filter(([q]) => Math.hypot(p.x - q.x, p.y - q.y) < 0.6)
      .map(([q, q2]) => ((p.x - p2.x) * (q2.x - q.x) + (p.y - p2.y) * (q2.y - q.y)) / Math.hypot(p.x - p2.x, p.y - p2.y) / Math.hypot(q.x - q2.x, q.y - q2.y)))))));
    expect(joins.filter((cos) => cos > 0.7).length, id).toBe(4); // two joins, seen from each side
    expect(joins.filter((cos) => cos > 0.7).every((cos) => cos > 0.9999), id).toBe(true);
  }
});
