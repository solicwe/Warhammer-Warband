import fs from 'node:fs';
import { expect, it } from 'vitest';
import { bestFightChoice, bestShootProfiles, buildFightPools } from './attack';
import { createGame, formationAt, placeUnit } from './game';
import { alive } from './state';
import type { ArmyList } from './types';
import { hasAbility } from './weapons';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8'));
const list = (f: string, units: [string, number][]): ArmyList => ({ name: 't', factionId: f, battleSize: 'strike', detachments: [], units: units.map(([d, n], i) => ({ uid: 'x' + i, datasheet: d, models: n, pts: 0 })) } as never);
/** the first unit of each side, `gap` inches apart on an empty table */
function face(a: [string, string, number], b: [string, string, number], gap: number) {
  const s = createGame({ lists: [list(a[0], [[a[1], a[2]]]), list(b[0], [[b[1], b[2]]])], factions: [load(a[0]), load(b[0])], names: ['a', 'b'] });
  s.terrain = []; s.phase = 'fight'; s.round = 1; s.active = 0;
  const [A, T] = s.units;
  placeUnit(s, T, formationAt(T, { x: 22, y: 30 }));
  const low = Math.max(...alive(T).map((m) => m.y + m.r));
  placeUnit(s, A, formationAt(A, { x: 22, y: 40 }));
  const up = Math.min(...alive(A).map((m) => m.y - m.r)) - low - gap;
  placeUnit(s, A, new Map(alive(A).map((m) => [m.id, { x: m.x, y: m.y - up }])));
  return { s, A, T };
}

// owner, 22 Dec 2026: some units showed the Close combat weapon picked though they carry something better
it('starts a fight with the better melee weapon, not the Close combat weapon', () => {
  // here the biker with the Power fist is out of reach: the pick is what the others really fight with
  const { s, A, T } = face(['CSM', 'Chaos Bikers', 3], ['SM', 'Intercessor Squad', 5], 0.5);
  const got = bestFightChoice(s, A.id, T.id);
  expect(got.weapon).toBe('Astartes chainsword');
  expect(buildFightPools(s, A.id, T.id, got).pools.map((p) => p.weapon)).toContain('Astartes chainsword');
});

it('starts shooting with the profile that suits the target, and never with a hazardous one over a safe one', () => {
  const picked = (target: [string, string, number]) => {
    const { s, A, T } = face(['SM', 'Ballistus Dreadnought', 1], target, 10);
    s.phase = 'shooting';
    return { A, got: bestShootProfiles(s, A.id, T.id, { mode: 'normal' }) };
  };
  const nameOf = (r: ReturnType<typeof picked>, weapon: RegExp) => {
    const w = r.A.models.flatMap((m) => m.weapons).find((x) => weapon.test(x.name))!;
    return w.profiles[r.got[w.name]].name;
  };
  expect(nameOf(picked(['ORK', 'Boyz', 20]), /missile/i)).toMatch(/frag/i);
  expect(nameOf(picked(['SM', 'Redemptor Dreadnought', 1]), /missile/i)).toMatch(/krak/i);
  const h = face(['SM', 'Hellblaster Squad', 5], ['SM', 'Redemptor Dreadnought', 1], 10);
  h.s.phase = 'shooting';
  for (const [name, i] of Object.entries(bestShootProfiles(h.s, h.A.id, h.T.id, { mode: 'normal' }))) {
    const w = h.A.models.flatMap((m) => m.weapons).find((x) => x.name === name)!;
    expect(hasAbility(w.profiles[i], 'hazardous')).toBe(false);
  }
});
