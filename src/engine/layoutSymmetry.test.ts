import { expect, it } from 'vitest';
import { buildTerrain } from './game';
import { LAYOUTS } from './config';
import layouts from '../../data/layouts.json';

// The official layouts are point-symmetric about the centre of the 44" x 60" table: every wall has its mirror.
it('every wall of the 45 layouts has a mirror wall of the same length', () => {
  const bad: string[] = [];
  for (const L of LAYOUTS) {
    const segs = buildTerrain(L.id).terrain.flatMap((t) => t.walls);
    const len = (s: { a: { x: number; y: number }; b: { x: number; y: number } }) => Math.hypot(s.a.x - s.b.x, s.a.y - s.b.y);
    for (const s of segs) {
      const m = { a: { x: 44 - s.a.x, y: 60 - s.a.y }, b: { x: 44 - s.b.x, y: 60 - s.b.y } };
      const hit = segs.find((t) => (Math.hypot(t.a.x - m.a.x, t.a.y - m.a.y) < 0.8 && Math.hypot(t.b.x - m.b.x, t.b.y - m.b.y) < 0.8) || (Math.hypot(t.a.x - m.b.x, t.a.y - m.b.y) < 0.8 && Math.hypot(t.b.x - m.a.x, t.b.y - m.a.y) < 0.8));
      if (!hit) bad.push(`${L.id}: a wall without a mirror`);
      else if (Math.abs(len(hit) - len(s)) > 0.35) bad.push(`${L.id}: mirror walls ${len(s).toFixed(1)} and ${len(hit).toFixed(1)}`);
    }
  }
  expect(bad).toEqual([]);
});

// The plates themselves too (owner, 29 Nov 2026: "they must mirror, again and again"): scripts/symmetrize-layouts.mjs makes every
// pair of plates an exact point reflection, so the table looks the same turned half way round.
it('every terrain plate of the 45 layouts is the exact point reflection of its pair', () => {
  const W = 44, H = 60;
  const centre = (p: number[][]) => [p.reduce((t, q) => t + q[0], 0) / p.length, p.reduce((t, q) => t + q[1], 0) / p.length];
  const bad: string[] = [];
  for (const l of layouts.layouts as { id: string; terrain: { poly: number[][]; walls: number[][]; obstacles: number[][] }[] }[]) {
    for (const [i, t] of l.terrain.entries()) {
      const c = centre(t.poly);
      const j = l.terrain.findIndex((u, k) => k !== i && Math.hypot(centre(u.poly)[0] - (W - c[0]), centre(u.poly)[1] - (H - c[1])) < 2);
      if (j < 0) { bad.push(`${l.id}: plate ${i} has no pair`); continue; }
      const m = l.terrain[j];
      const same = (a: number[][], b: number[][]) => a.length === b.length && a.every((q, n) => Math.abs(W - q[0] - b[n][0]) < 0.011 && Math.abs(H - q[1] - b[n][1]) < 0.011);
      // the pair keeps its vertex order reflected from one master, so compare as a set of points
      const set = (a: number[][]) => a.map((q) => `${(W - q[0]).toFixed(2)},${(H - q[1]).toFixed(2)}`).sort().join(' ');
      const raw = (b: number[][]) => b.map((q) => `${q[0].toFixed(2)},${q[1].toFixed(2)}`).sort().join(' ');
      if (set(t.poly) !== raw(m.poly) && !same(t.poly, m.poly)) bad.push(`${l.id}: plates ${i} and ${j} are not mirror images`);
    }
  }
  expect(bad).toEqual([]);
});

// Owner, 2 Dec 2026 ("this one is wrong"): Hammer and Anvil said "Attacker right" while its zones are the top and bottom bands, and the
// preview drew the depth arrows on the wrong sides. A declared deployment edge must be an edge the zone really lies along.
it('every layout deploys from an edge its zone lies along (at least 20")', () => {
  const along = (z: number[][], edge: string) => {
    let len = 0;
    for (let i = 0; i < z.length; i++) {
      const [x0, y0] = z[i], [x1, y1] = z[(i + 1) % z.length];
      if (edge === 'top' && y0 === 0 && y1 === 0) len += Math.abs(x1 - x0);
      if (edge === 'bottom' && y0 === 60 && y1 === 60) len += Math.abs(x1 - x0);
      if (edge === 'left' && x0 === 0 && x1 === 0) len += Math.abs(y1 - y0);
      if (edge === 'right' && x0 === 44 && x1 === 44) len += Math.abs(y1 - y0);
    }
    return len;
  };
  const bad = LAYOUTS.filter((l) => along(l.zones.attacker, l.attackerEdge) < 20 || along(l.zones.defender, l.defenderEdge) < 20).map((l) => `${l.id} ${l.attackerEdge}/${l.defenderEdge}`);
  expect(bad).toEqual([]);
});
