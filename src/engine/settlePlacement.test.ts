// A unit pushed over the edge of its zone, or into the corner of a ruin, packs itself there model by model (owner, 28 Dec 2026).
import { expect, it } from 'vitest';
import { formationAt, settlePlacement, validatePlacement } from './game';
import { pointSegDist } from './geometry';
import { alive } from './state';
import { game } from './testGame';

const squad = () => { const s = game({ id: 'SM', units: [['Intercessor Squad', 10]] }); s.terrain = []; return { s, u: s.units[0] }; };

it.each([['front', 18, 1], ['table edge', 0, -1]] as const)('%s: any distance over it, the models over it touch the edge and what fitted stays', (_, line, out) => {
  const { s, u } = squad();
  for (const [past, touching] of [[-2, 2], [-1, 2], [0, 4], [1, 4], [4, 4]]) {
    const from = formationAt(u, { x: 22, y: line + out * past }), to = settlePlacement(s, u, from, 'deploy');
    expect(validatePlacement(s, u, to, 'deploy').ok).toBe(true);
    const gaps = alive(u).map((m) => out * (line - to.get(m.id)!.y) - m.r).sort((a, b) => a - b);
    expect(gaps[touching - 1]).toBeLessThan(0.05);
  }
});
it('the corner of a ruin: models stand against both walls, none behind them, and the ones with room stay', () => {
  const { s, u } = squad();
  const walls = [{ a: { x: 20, y: 16 }, b: { x: 30, y: 16 } }, { a: { x: 30, y: 16 }, b: { x: 30, y: 4 } }];
  s.terrain = [{ ...game({ id: 'SM', units: [['Captain', 1]] }).terrain[0], poly: [{ x: 18, y: 4 }, { x: 30, y: 4 }, { x: 30, y: 16 }, { x: 18, y: 16 }], walls, box: undefined }];
  const from = formationAt(u, { x: 28.5, y: 14.5 }), to = settlePlacement(s, u, from, 'deploy'), at = alive(u).map((m) => ({ ...to.get(m.id)!, r: m.r }));
  expect(validatePlacement(s, u, to, 'deploy').ok).toBe(true);
  expect(at.every((p) => p.x < 30 && p.y < 16)).toBe(true);
  const near = walls.map((w) => at.filter((p) => pointSegDist(p, w) - p.r < 0.05).length);
  expect(near[0]).toBeGreaterThan(0);
  expect(near[1]).toBeGreaterThan(1);
  expect(alive(u).filter((m) => to.get(m.id)!.x === from.get(m.id)!.x).length).toBeGreaterThan(1);
});
it('one model dragged far over the edge comes back alone', () => {
  const { s, u } = squad(), at = formationAt(u, { x: 22, y: 14 });
  const m = alive(u).reduce((a, b) => (at.get(b.id)!.y > at.get(a.id)!.y ? b : a)), p = at.get(m.id)!;
  const to = settlePlacement(s, u, new Map([...at, [m.id, { x: p.x, y: 24 }]]), 'deploy', m.id);
  expect(to.get(m.id)!.y + m.r).toBeCloseTo(18, 1);
  for (const [id, q] of at) if (id !== m.id) expect(to.get(id)).toEqual(q);
});
