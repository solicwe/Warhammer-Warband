import { describe, expect, it } from 'vitest';
import { LAYOUTS } from './config';
import { buildTerrain, OBJECTIVE_PLATE_GAP, trimTabs } from './game';
import { pointInPoly, pointSegDist } from './geometry';

// two plates of terrain cannot stand on each other on a real table: no layout has two plates sharing more than a sliver
describe('terrain plates do not overlap', () => {
  it('every layout, at most 0.7 sq in shared by two plates', () => {
    const bad: string[] = [];
    for (const L of LAYOUTS) {
      const { terrain } = buildTerrain(L.id);
      for (let i = 0; i < terrain.length; i++) for (let j = i + 1; j < terrain.length; j++) {
        const A = terrain[i].poly, B = terrain[j].poly;
        const x0 = Math.max(Math.min(...A.map((p) => p.x)), Math.min(...B.map((p) => p.x))), x1 = Math.min(Math.max(...A.map((p) => p.x)), Math.max(...B.map((p) => p.x)));
        const y0 = Math.max(Math.min(...A.map((p) => p.y)), Math.min(...B.map((p) => p.y))), y1 = Math.min(Math.max(...A.map((p) => p.y)), Math.max(...B.map((p) => p.y)));
        let n = 0;
        for (let x = x0; x <= x1; x += 0.1) for (let y = y0; y <= y1; y += 0.1) if (pointInPoly({ x, y }, A) && pointInPoly({ x, y }, B)) n++;
        if (n * 0.01 > 0.7) bad.push(`${L.id} ${terrain[i].id}/${terrain[j].id} ${(n * 0.01).toFixed(1)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

// a thin strip left on a plate beside its neighbour looks like a piece sticking out (owner, take-and-hold-vs-purge-the-foe-2)
describe('plates carry no thin tab', () => {
  it('trimming a built layout changes no outline', () => {
    const changed: string[] = [];
    for (const L of LAYOUTS) {
      const { terrain } = buildTerrain(L.id);
      const before = terrain.map((t) => t.poly.length);
      trimTabs(terrain, 1);
      terrain.forEach((t, i) => { if (t.poly.length !== before[i]) changed.push(`${L.id} ${t.id}`); });
    }
    expect(changed).toEqual([]);
  });
});

// the plate that carries an objective stands apart from every other plate (owner, 21 Dec 2026: "the terrain with the objective must not touch the other one")
describe('objective plates keep a gap', () => {
  it('every layout, at least the gap (less a hair for the mirror) between an objective plate and any other plate', () => {
    const near: string[] = [];
    for (const L of LAYOUTS) {
      const { terrain, objectives } = buildTerrain(L.id);
      const carriers = new Set(objectives.flatMap((o) => o.terrainIds ?? [o.terrainId]));
      const gapOf = (A: { x: number; y: number }[], B: { x: number; y: number }[]) => Math.min(...A.flatMap((p) => B.map((q, i) => pointSegDist(p, { a: q, b: B[(i + 1) % B.length] }))), ...B.flatMap((p) => A.map((q, i) => pointSegDist(p, { a: q, b: A[(i + 1) % A.length] }))));
      for (const t of terrain) if (carriers.has(t.id) && t.kind !== 'objective-area') for (const u of terrain) {
        if (u === t || u.kind === 'objective-area') continue;
        const g = gapOf(t.poly, u.poly);
        if (g < OBJECTIVE_PLATE_GAP - 0.1) near.push(`${L.id} ${t.id}/${u.id} ${g.toFixed(2)}`);
      }
    }
    expect(near).toEqual([]);
  });
});
