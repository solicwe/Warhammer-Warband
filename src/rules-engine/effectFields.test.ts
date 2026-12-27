// Every field the rules data can put in an effect, tried on its own on two small armies: something the game works with
// must change. A list of fields in some filter that forgets one makes every rule built on it do nothing, without an error.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import detachments from '../../data/detachment-rules.json';
import { buildFightPools, buildShootPools, effectiveInSv, shootingModes } from '../engine/attack';
import { maxMoveDistance } from '../engine/game';
import { alive, unitById } from '../engine/state';
import { game, put } from '../engine/testGame';
import { detectionRange } from '../engine/visibility';
import { parseAbility } from '../engine/weapons';
import { addTimed, canDo, modelDefence, ocOf, unitFlags, type Effect } from './effects';
import type { GameState } from '../engine/types';

type Obj = Record<string, unknown>;
const books = [detachments, ...['abilities', 'stratagems'].flatMap((d) => fs.readdirSync(`data/${d}`).map((f) => JSON.parse(fs.readFileSync(`data/${d}/${f}`, 'utf8'))))] as unknown[];
/** What says when, on whom or how often, not what. */
const WHEN = ['scope', 'range', 'rangeBonusIf', 'once', 'units', 'if', 'attack', 'weapon', 'weaponAbilities', 'psychic', 'notSelf', 'vs', 'label', 'by'];
/** Read at a moment of its own: a roll, a charge, a death, a stratagem, the start of the battle, getting out of a transport. */
const LATER = {
  effect: ['advanceBonus', 'advanceFixed', 'advanceSix', 'rerollAdvance', 'chargeBonus', 'rerollCharge', 'chargeThroughAll', 'chargeThroughModels', 'throughTerrain', 'rerollShock', 'rerollLd', 'fallBackLdTest', 'fallBackRoll', 'desperateBig', 'desperateMinus',
    'fightOnDeath', 'fightOnDeathRiled', 'fightOnDeathCharBonus', 'fightOnDeathTougher', 'shootOnDeath', 'killDemiseOn', 'demiseSure', 'retaliate', 'onKill', 'ifDied', 'mines', 'moveAfter', 'moveNearMortals', 'freeDie', 'everyTarget',
    'stratDiscount', 'stratRepeat', 'stratTax', 'stratCpChance', 'stratsWhileShocked', 'most', 'statM', 'statW', 'svSet', 'removeKeywords', 'disembarkHazard', 'disembarkRange', 'passengers', 'escapeHazard',
    'coverBehind', 'contagion', 'contagionArmy', 'pactBoth', 'rerollPactLd',
    'ocMin1', 'ocHalve', 'shockedOc'], // need another effect or a Battle-shocked unit
  defend: ['charOnly', 'fnpVs', 'invVs', 'negateUses', 'notPsychic', 'saveMax3', 'coverUnlessWithin', 'reflect6'], // go with another field, a distance or the save dice
  incoming: ['rerollAttacks'],
};

const seen = { effect: new Map<string, Set<string>>(), defend: new Map<string, Set<string>>(), incoming: new Map<string, Set<string>>() };
const add = (kind: keyof typeof seen, o: Obj) => { for (const [k, v] of Object.entries(o)) if (!WHEN.includes(k)) (seen[kind].get(k) ?? seen[kind].set(k, new Set()).get(k)!).add(JSON.stringify(v)); };
const collect = (o: unknown, key = '') => {
  if (Array.isArray(o)) for (const x of o) collect(x, key);
  else if (o && typeof o === 'object') {
    const { defend, incoming, ...rest } = o as { defend?: Obj; incoming?: Obj } & Obj;
    if (['effects', 'enemyEffects', 'buff', 'ldFail', 'shockFail'].includes(key)) add('effect', rest);
    if (defend) add('defend', defend);
    if (incoming) add('incoming', incoming);
    for (const [k, v] of Object.entries(o)) collect(v, k);
  }
};
collect(books);

const armies = () => {
  const s = game({ id: 'SM', units: [['Hellblaster Squad', 5], ['Intercessor Squad', 5], ['Librarian', 1], ['Rhino', 1], ['Intercessor Squad', 5]] }, { id: 'ORK', units: [['Boyz', 10], ['Trukk', 1]] });
  put(s, 'p0-x0', { x: 10, y: 20 }); put(s, 'p0-x1', { x: 24, y: 20 }); put(s, 'p0-x2', { x: 17, y: 20 }); put(s, 'p0-x3', { x: 32, y: 26 }); put(s, 'p1-x0', { x: 12, y: 32 }); put(s, 'p1-x1', { x: 24, y: 32 });
  Object.assign(unitById(s, 'p0-x4'), { status: 'embarked', embarkedIn: 'p0-x3' });
  s.phase = 'shooting';
  return s;
};
/** As text, without the names of the effects themselves (a pool's key and notes). */
const text = (o: unknown) => JSON.stringify(o, (k, v) => (k === 'key' || k.endsWith('Note') ? undefined : v));
/** Everything the game works with: flags, characteristics, saves, moves, visibility and the dice of every attack. */
const table = (s: GameState) => text([['p0-x0', 'p1-x0', 'p1-x1'], ['p0-x1', 'p1-x0'], ['p0-x2', 'p1-x0'], ['p0-x3', 'p1-x1'], ['p1-x0', 'p0-x0']].map(([id, foe, tank]) => {
  const u = unitById(s, id), T = unitById(s, foe), m = alive(u)[0];
  return [unitFlags(s, u), u.keywords, m.profile, ocOf(s, u)(m), detectionRange(s, alive(T)[0], u, m), effectiveInSv(s, u, m, true, false), effectiveInSv(s, u, m, false, false),
    (['ranged', 'melee', 'mortal'] as const).flatMap((k) => [modelDefence(s, u, m, k, false, T), modelDefence(s, u, m, k, true, T)]),
    (['normal', 'charge', 'pileIn', 'consolidate'] as const).map((k) => maxMoveDistance(s, u, k, m)), (['shootAfterAdvance', 'shootAfterFallBack', 'chargeAfterAdvance', 'chargeAfterFallBack'] as const).map((x) => canDo(s, u, x)),
    [foe, tank ?? foe].map((t) => [buildShootPools(s, id, t, { mode: 'normal' }).pools, buildFightPools(s, id, t).pools])];
}));

it.each(['effect', 'defend', 'incoming'] as const)('every field of an %s does something by itself, or has a moment of its own', (kind) => {
  const plain = table(armies());
  const works = (field: string, value: unknown) => {
    const s = armies(), e = (kind === 'effect' ? { [field]: value } : { [kind]: { by: 0, [field]: value } }) as Effect;
    for (const u of s.units) if (u.status === 'board' && (u.owner || kind === 'effect')) addTimed(s, u, { e, label: 'test', until: 'battle', by: 0 });
    return table(s) !== plain;
  };
  const silent = [...seen[kind]].filter(([field, values]) => !LATER[kind].includes(field as never) && ![...values].slice(0, 4).some((v) => works(field, JSON.parse(v)))).map(([field]) => field);
  expect(silent).toEqual([]);
  expect((LATER[kind] as string[]).filter((f) => !seen[kind].has(f))).toEqual([]);
});

it('every weapon ability a rule can give changes some attack', () => {
  // open ground at half range, engaged after a charge, after an Advance, behind a wall
  const fields = [
    (s: GameState) => put(s, 'p1-x0', { x: 12, y: 29 }),
    (s: GameState) => { put(s, 'p1-x0', { x: 12, y: 23.5 }); unitById(s, 'p0-x0').chargedTurn = s.turn; },
    (s: GameState) => { put(s, 'p1-x0', { x: 12, y: 29 }); unitById(s, 'p0-x0').move = 'advance'; },
    (s: GameState) => { put(s, 'p1-x0', { x: 12, y: 36 }); s.terrain = [{ ...s.terrain[0], height: 6, category: 'dense', walls: [{ a: { x: 0, y: 28 }, b: { x: 44, y: 28 } }] }]; },
  ];
  const changes = (ability: string) => fields.some((set) => {
    const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] }, { id: 'ORK', units: [['Boyz', 10]] }), u = put(s, 'p0-x0', { x: 12, y: 20 }), T = unitById(s, 'p1-x0'), { cond } = parseAbility(ability);
    s.phase = 'shooting'; u.maxMoved = ability === 'heavy' ? 0 : 9; set(s);
    if (ability === 'cleave +1') { // raises the Cleave of a weapon that has it
      u.models = structuredClone(u.models);
      for (const m of u.models) for (const w of m.weapons) if (w.profiles[0].range === 'Melee') w.profiles[0].abilities.push('cleave 1');
    }
    if (cond && !cond.neg) T.keywords = [...T.keywords, ...cond.kws];
    addTimed(s, T, { e: { defend: { cover: true } }, label: 'cover', until: 'battle', by: 1 });
    const dice = () => text([shootingModes(s, u).map((mode) => [mode, buildShootPools(s, u.id, T.id, { mode }).pools]), buildFightPools(s, u.id, T.id).pools]), before = dice();
    addTimed(s, u, { e: { abilities: [ability] }, label: 'test', until: 'battle', by: 0 });
    return dice() !== before;
  });
  const given = [...new Set([...seen.effect.get('abilities')!, ...seen.incoming.get('abilities')!].flatMap((v) => JSON.parse(v) as string[]))];
  expect(given.length).toBeGreaterThan(40);
  expect(given.filter((x) => !changes(x))).toEqual([]);
});
