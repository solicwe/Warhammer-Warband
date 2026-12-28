import { describe, expect, it } from 'vitest';
import { LAYOUTS } from '../../engine/config';
import { buildTerrain } from '../../engine/game';
import { pointInPoly, pointSegDist } from '../../engine/geometry';
import type { GameState, ModelState, Pt } from '../../engine/types';
import { hasLos, screensAround } from '../../engine/visibility';
import { eyes, seenFrom } from './shade';

const model = (id: string, x: number, y: number, r = 0.63) => ({ id, x, y, r, keywords: ['INFANTRY'] }) as unknown as ModelState;
const table = (terrain: GameState['terrain'], models: ModelState[]) => ({ terrain, units: [{ id: 'u', models }] }) as unknown as GameState;

describe('shade', () => {
  it('leaves the ground light where the unit has a line of sight to it, on real tables', () => {
    let asked = 0, off = 0, light = 0;
    for (const layout of LAYOUTS.filter((_, i) => i % 9 === 0)) {
      const { terrain } = buildTerrain(layout.id);
      for (const [x, y] of [[8, 10], [22, 24], [36, 47]]) {
        const squad = Array.from({ length: 5 }, (_, i) => model(`m${i}`, x + (i % 3) * 1.7, y + Math.floor(i / 3) * 1.7)), s = table(terrain, squad);
        const around = squad.map((m) => screensAround(s, m)), walls = around[0].walls, lit = (p: Pt) => seen.some((shape) => pointInPoly(p, shape));
        const seen = squad.flatMap((m, i) => eyes(m, walls, 5).flatMap((o) => seenFrom(o, around[i], 44, 60)));
        for (let i = 0; i < 120; i++) {
          const p = { x: 1 + ((i * 7.31 + x) % 42), y: 1 + ((i * 11.17 + y) % 58) };
          if (walls.some((w) => pointSegDist(p, w) < 0.2)) continue; // in a wall
          const sees = squad.some((m) => hasLos(s, m, model('p', p.x, p.y, 0.05)));
          asked++; if (sees) light++;
          if (sees !== lit(p)) off++;
        }
      }
    }
    expect(light / asked).toBeGreaterThan(0.1);
    expect(light / asked).toBeLessThan(0.9);
    expect(off / asked).toBeLessThan(0.02);
  });

  it('is dark behind a wall and light beyond its end', () => {
    const s = table([], [model('m', 10, 10)]), wall = { walls: [{ a: { x: 8, y: 14 }, b: { x: 12, y: 14 } }], blocks: [], areas: [] };
    const seen = eyes(s.units[0].models[0], wall.walls).flatMap((o) => seenFrom(o, wall, 44, 60)), lit = (x: number, y: number) => seen.some((shape) => pointInPoly({ x, y }, shape));
    expect(lit(10, 13)).toBe(true);
    expect(lit(10, 17)).toBe(false);
    expect(lit(16, 17)).toBe(true);
  });

  it('shows the ground in an area that hides, and not what is beyond it', () => {
    const ruin = [{ x: 8, y: 14 }, { x: 12, y: 14 }, { x: 12, y: 18 }, { x: 8, y: 18 }];
    const seen = eyes({ x: 10, y: 10, r: 0.63 }, []).flatMap((o) => seenFrom(o, { walls: [], blocks: [], areas: [{ poly: ruin, within: [0] }] }, 44, 60));
    const lit = (x: number, y: number) => seen.some((shape) => pointInPoly({ x, y }, shape));
    expect(lit(10, 16)).toBe(true);
    expect(lit(10, 22)).toBe(false);
  });
});
