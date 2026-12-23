import fs from 'node:fs';
import { expect, it } from 'vitest';
import { buildUnits, defaultWargear, pointsOptions } from './army';
import { bestFightChoice, bestShootProfiles, buildFightPools, buildShootPools, expectedDamage } from './attack';
import { createGame, formationAt, placeUnit } from './game';
import { alive, usualModel } from './state';
import type { ArmyList, FactionData } from './types';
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

// the Nob's 3 Wounds stood for every Boy: 1.4 slain Boyz were shown as 0.5, and the bot believed it too
it('the estimate counts the models most of the unit is made of, not its leader', () => {
  const { s, A, T } = face(['SM', 'Intercessor Squad', 5], ['ORK', 'Boyz', 10], 10);
  s.phase = 'shooting';
  expect(alive(T)[0].profile.W).toBeGreaterThan(1);
  const est = buildShootPools(s, A.id, T.id, { mode: 'normal' }).pools.filter((p) => p.damage === '1').map((p) => expectedDamage(s, p, T));
  expect(est.length).toBeGreaterThan(0);
  for (const e of est) expect(e.models).toBeCloseTo(e.unsaved);
});

it('usualModel finds the profile most models have, in every unit of every army', () => {
  const wrong: string[] = [];
  for (const file of fs.readdirSync('public/data/factions')) {
    const fac = load(file.replace('.json', '')) as FactionData;
    for (const d of fac.datasheets) {
      const o = pointsOptions(d)[0];
      if (!o || o.models < 2) continue;
      const e = defaultWargear(d, { uid: 'x', datasheet: d.name, models: o.models, pts: o.pts });
      const u = buildUnits({ name: 't', factionId: fac.id, battleSize: 'strike', detachments: [], units: [e] }, fac, 0)[0];
      const same = (w: number, sv: number) => u.models.filter((m) => m.profile.W === w && m.profile.Sv === sv).length;
      const { W, Sv } = usualModel(u)!.profile;
      if (u.models.some((m) => same(m.profile.W, m.profile.Sv) > same(W, Sv))) wrong.push(`${fac.id} ${d.name}`);
    }
  }
  expect(wrong).toEqual([]);
});
