// A unit put down over the edge of its deployment zone slides back in as one, flush with that edge (owner, 28 Dec 2026).
import { expect, it } from 'vitest';
import { formationAt, nudgePlacement, slideIn, validatePlacement } from './game';
import { alive } from './state';
import { game } from './testGame';

it.each([['front', 18, 1], ['table edge', 0, -1]] as const)('%s: any distance over it, the rows stay as they were and touch the edge', (_, line, out) => {
  const s = game({ id: 'SM', units: [['Intercessor Squad', 10]] }), u = s.units[0];
  s.terrain = [];
  for (const past of [-2, 0, 1, 4]) {
    const from = formationAt(u, { x: 22, y: line + out * past }), to = nudgePlacement(s, u, slideIn(s, u, from, 'deploy'), 'deploy');
    expect(validatePlacement(s, u, to, 'deploy').ok).toBe(true);
    expect(Math.min(...alive(u).map((m) => out * (line - to.get(m.id)!.y) - m.r))).toBeCloseTo(0, 1);
    const by = alive(u).map((m) => to.get(m.id)!.y - from.get(m.id)!.y);
    expect(Math.max(...by) - Math.min(...by)).toBeLessThan(0.01);
  }
});
it('one model dragged far over the edge comes back alone', () => {
  const s = game({ id: 'SM', units: [['Intercessor Squad', 10]] }), u = s.units[0], at = formationAt(u, { x: 22, y: 14 });
  s.terrain = [];
  const m = alive(u).reduce((a, b) => (at.get(b.id)!.y > at.get(a.id)!.y ? b : a)), p = at.get(m.id)!;
  const to = nudgePlacement(s, u, new Map([...at, [m.id, { x: p.x, y: 24 }]]), 'deploy');
  expect(to.get(m.id)!.y + m.r).toBeCloseTo(18, 1);
  for (const [id, q] of at) if (id !== m.id) expect(to.get(id)).toEqual(q);
});
