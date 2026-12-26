// Every weapon ability of the Core Rules (24), played thousands of times by the engine and compared with the average worked out by hand.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { buildFightPools, buildShootPools, finishAttack, resolveAll, startAttack } from './attack';
import { exprAverage, parseDice } from './dice';
import { game, put } from './testGame';
import type { FactionData, GameState, UnitState, WeaponProfileData } from './types';

const N = 1500;
/** One model with one weapon (6 attacks, 3+, S8 AP-2 D2) facing ten models that never die (T8, 3+): 6 x 4/6 x 3/6 x 4/6 x 2 = 2.67 wounds. */
function duel(weapon: Partial<WeaponProfileData>, more: { gap?: number; melee?: boolean; setUp?: (s: GameState, a: UnitState, t: UnitState) => void } = {}) {
  const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] });
  s.phase = more.melee ? 'fight' : 'shooting';
  const a = put(s, 'p0-x0', { x: 22, y: 20 }), t = put(s, 'p1-x0', { x: 22, y: 45 });
  a.models = [a.models[1]]; a.abilities = []; t.abilities = [];
  const profile = { name: 'Test', range: more.melee ? 'Melee' : 24, A: '6', skill: 3, S: 8, AP: -2, D: '2', abilities: [], ...weapon } as WeaponProfileData;
  a.models[0].weapons = [{ name: 'Test', profiles: [profile] }];
  Object.assign(a.models[0], { x: 22, y: 20, wounds: 1e7 });
  t.models.forEach((m, i) => { m.profile = { ...m.profile, T: 8, Sv: 3, InSv: null, W: 1e7 }; m.wounds = 1e7; m.x = 18 + (i % 5) * 1.5; m.y = 20 + (more.melee ? 1.5 : more.gap ?? 10) + a.models[0].r + m.r + (i > 4 ? 1.4 : 0); m.weapons = []; });
  a.maxMoved = 6; a.move = 'normal';
  more.setUp?.(s, a, t);
  return { s, a, t };
}
function average(weapon: Partial<WeaponProfileData>, more: Parameters<typeof duel>[1] = {}, mode: 'normal' | 'indirect' = 'normal') {
  const { s, a, t } = duel(weapon, more);
  const left = () => t.models.reduce((n, m) => n + m.wounds, 0), w0 = left();
  for (let k = 0; k < N; k++) {
    a.weaponsFired = []; s.log = []; s.lastAct = undefined;
    const { pools } = more.melee ? buildFightPools(s, a.id, t.id) : buildShootPools(s, a.id, t.id, { mode });
    if (!pools.length) return 0;
    startAttack(s, more.melee ? 'fight' : 'shoot', a.id, t.id, pools);
    resolveAll(s);
    s.attack = null;
  }
  return (w0 - left()) / N;
}
const hand = ({ A = 6, hit = 4 / 6, wound = 3 / 6, unsaved = 4 / 6, D = 2 } = {}) => A * hit * wound * unsaved * D;
const cover = (_: GameState, __: UnitState, t: UnitState) => { t.buffs.push({ kind: 'cover', until: 'battle' } as never); };
const still = (_: GameState, a: UnitState) => { a.maxMoved = 0; a.move = 'stationary'; };
const charged = (s: GameState, a: UnitState) => { a.chargedTurn = s.turn; };

const CASES: [string, number, () => number][] = [
  ['no ability', hand(), () => average({})],
  ['melta 2 within half range', hand({ D: 4 }), () => average({ abilities: ['melta 2'] })],
  ['melta 2 on D3+2 damage within half range', hand({ D: 6 }), () => average({ D: 'D3+2', abilities: ['melta 2'] })],
  ['melta 4 on D6 damage within half range', hand({ D: 7.5 }), () => average({ D: 'D6', abilities: ['melta 4'] })],
  ['melta 2 beyond half range', hand({ D: 4 }), () => average({ D: 'D3+2', abilities: ['melta 2'] }, { gap: 18 })],
  ['rapid fire 3 within half range', hand({ A: 9 }), () => average({ abilities: ['rapid fire 3'] })],
  ['rapid fire D3 within half range', hand({ A: 8 }), () => average({ abilities: ['rapid fire d3'] })],
  ['rapid fire 3 beyond half range', hand(), () => average({ abilities: ['rapid fire 3'] }, { gap: 18 })],
  ['blast against ten models', hand({ A: 8 }), () => average({ abilities: ['blast'] })],
  ['blast 2 against ten models', hand({ A: 10 }), () => average({ abilities: ['blast 2'] })],
  ['torrent', hand({ hit: 1 }), () => average({ abilities: ['torrent'] })],
  ['twin-linked', hand({ wound: 3 / 4 }), () => average({ abilities: ['twin-linked'] })],
  ['heavy, standing still', hand({ hit: 5 / 6 }), () => average({ abilities: ['heavy'] }, { setUp: still })],
  ['heavy, after a move of 6"', hand(), () => average({ abilities: ['heavy'] })],
  ['sustained hits 1', hand({ hit: 5 / 6 }), () => average({ abilities: ['sustained hits 1'] })],
  ['sustained hits D3', hand({ hit: 1 }), () => average({ abilities: ['sustained hits d3'] })],
  ['lethal hits', hand({ hit: 1, wound: (3 / 6) * (3 / 6) + 1 / 6 }), () => average({ abilities: ['lethal hits'] })],
  ['devastating wounds', hand({ wound: 1, unsaved: 1 / 6 + (2 / 6) * (4 / 6) }), () => average({ abilities: ['devastating wounds'] })],
  ['anti-infantry 2+', hand({ wound: 5 / 6 }), () => average({ abilities: ['anti-infantry 2+'] })],
  ['anti-vehicle 2+ against infantry', hand(), () => average({ abilities: ['anti-vehicle 2+'] })],
  ['two anti abilities that both apply: the better one', hand({ wound: 5 / 6 }), () => average({ abilities: ['anti-battleline 5+', 'anti-infantry 2+'] })],
  ['anti-infantry 4+ with devastating wounds', hand({ wound: 3 / 6, unsaved: 1 }), () => average({ S: 1, abilities: ['anti-infantry 4+', 'devastating wounds'] })],
  ['a target in cover', hand({ hit: 3 / 6 }), () => average({}, { setUp: cover })],
  ['ignores cover', hand(), () => average({ abilities: ['ignores cover'] }, { setUp: cover })],
  ['psychic: cover does not worsen it', hand(), () => average({ abilities: ['psychic'] }, { setUp: cover })],
  ['indirect fire that moved: only a 6 hits', hand({ A: 24, hit: 1 / 6 }), () => average({ A: '24', abilities: ['indirect fire'] }, {}, 'indirect')],
  ['a keyword after the ability: lethal hits: vehicle against infantry', hand(), () => average({ abilities: ['lethal hits: vehicle'] })],
  ['melee, no ability', hand(), () => average({}, { melee: true })],
  ['lance after a charge', hand({ wound: 4 / 6 }), () => average({ abilities: ['lance'] }, { melee: true, setUp: charged })],
  ['lance without a charge', hand(), () => average({ abilities: ['lance'] }, { melee: true })],
  ['cleave 1 against ten models', hand({ A: 8 }), () => average({ abilities: ['cleave 1'] }, { melee: true })],
];
it.each(CASES)('%s: %f', (_, expected, play) => {
  expect(Math.abs(play() / expected - 1)).toBeLessThan(0.06);
});

it('hazardous: one roll for the weapon after it has fired, a 1 or 2 costs the bearer', () => {
  const { s, a, t } = duel({ abilities: ['hazardous'] });
  s.players[0].cp = 0; // nobody is asked for a Command Re-roll
  let hurt = 0;
  for (let k = 0; k < 900; k++) {
    a.weaponsFired = []; s.log = []; const w = a.models[0].wounds;
    startAttack(s, 'shoot', a.id, t.id, buildShootPools(s, a.id, t.id, { mode: 'normal' }).pools);
    resolveAll(s); finishAttack(s);
    if (a.models[0].wounds < w) hurt++;
  }
  expect(Math.abs(hurt / 900 - 1 / 3)).toBeLessThan(0.05);
});

it('every Attacks and Damage value on every card is one the dice can roll, also with Melta added', () => {
  const unread: string[] = [];
  for (const { id } of JSON.parse(fs.readFileSync('public/data/index.json', 'utf8')).factions as { id: string }[]) {
    const f = JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
    for (const d of f.datasheets) for (const w of d.weapons) for (const p of w.profiles) for (const x of [p.A, p.D]) {
      if (!/^(\d*D[36](\+\d+)?|\d+)$/i.test(String(x)) || (exprAverage(x) <= 0 && String(x) !== '0')) unread.push(`${id} ${d.name} ${w.name} ${x}`);
    }
  }
  expect(unread).toEqual([]);
  expect([parseDice('D3+2+2'), parseDice('2D6-1')]).toEqual([{ n: 1, sides: 3, add: 4 }, { n: 2, sides: 6, add: -1 }]);
});
