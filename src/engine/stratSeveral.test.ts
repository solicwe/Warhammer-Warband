// Stratagems played on more than one unit, with a payment, or that say which enemy unit may be attacked; and snap shooting that hits on more than a 6.
import { describe, expect, it } from 'vitest';
import { applyDetachmentStratagem, stratagemBlock, stratChoices, stratEnemies, stratFoes, stratJoin, stratRuleFor, withChoice } from '../rules-engine/stratagems';
import { addTimed, effectsFor, unitFlags } from '../rules-engine/effects';
import { buildFightPools, buildShootPools, expectedDamage, resolveAll, startAttack } from './attack';
import { targetBlock } from './events';
import { overwatchCandidates, questionUsed, smokescreenCandidates, validateMove } from './game';
import { alive, spendStratagem, unitById, unitDistance } from './state';
import { card, game, ORKS, put, type Side } from './testGame';
import type { GameState, UnitState } from './types';

const names = (us: UnitState[]) => us.map((u) => u.name).sort();
const joins = (s: GameState, name: string, ids: string[], choice?: number) => {
  const st = card(s, 0, name);
  return names(stratJoin(s, 0, st, withChoice(stratRuleFor(s, 0, st), choice), ids.map((id) => unitById(s, id))));
};
const helped = (s: GameState, name: string) => names(s.units.filter((u) => effectsFor(s, u).some((a) => a.label === name)));
/** Every unit of both armies in a row of its own, 12" from the enemy. */
const line = (a: Side, b: Side = ORKS) => {
  const s = game(a, b);
  a.units.forEach((_, i) => put(s, `p0-x${i}`, { x: 6 + i * 9, y: 20 })); b.units.forEach((_, i) => put(s, `p1-x${i}`, { x: 6 + i * 9, y: 34 }));
  return s;
};

describe('cards played on several units', () => {
  it('"up to two": a second unit of the same kind can be added, and both get the effect', () => {
    const s = line({ id: 'QI', det: 'Gate Warden Lance', units: [['Armiger Warglaive', 1], ['Armiger Helverin', 1], ['Knight Paladin', 1]] });
    s.phase = 'movement';
    expect(joins(s, 'MARSHAL THE DEFENCE', ['p0-x0'])).toEqual(['Armiger Helverin', 'Knight Paladin']);
    expect(joins(s, 'MARSHAL THE DEFENCE', ['p0-x0', 'p0-x1'])).toEqual([]);
    applyDetachmentStratagem(s, 0, card(s, 0, 'MARSHAL THE DEFENCE'), 'p0-x0', { extraIds: ['p0-x2'] });
    expect(helped(s, 'MARSHAL THE DEFENCE')).toEqual(['Armiger Warglaive', 'Knight Paladin']);
    expect(stratagemBlock(s, 0, card(s, 0, 'MARSHAL THE DEFENCE'), unitById(s, 'p0-x2'))).not.toBeNull(); // each counts as targeted this phase
  });

  it('a person who picks one unit gets one; left to the game, the most valuable unit is added', () => {
    const mk = () => { const s = line({ id: 'QI', det: 'Gate Warden Lance', units: [['Armiger Warglaive', 1], ['Armiger Helverin', 1]] }); s.phase = 'movement'; return s; };
    const one = mk(); applyDetachmentStratagem(one, 0, card(one, 0, 'MARSHAL THE DEFENCE'), 'p0-x0', { extraIds: [] });
    const both = mk(); applyDetachmentStratagem(both, 0, card(both, 0, 'MARSHAL THE DEFENCE'), 'p0-x0');
    expect([helped(one, 'MARSHAL THE DEFENCE'), helped(both, 'MARSHAL THE DEFENCE')]).toEqual([['Armiger Warglaive'], ['Armiger Helverin', 'Armiger Warglaive']]);
  });

  it('left to the game, a card that takes units off the table takes one', () => {
    const s = line({ id: 'TYR', det: 'Vanguard Onslaught', units: [['Genestealers', 5], ['Lictor', 1]] });
    s.phase = 'fight'; s.active = 1;
    expect(joins(s, 'INVISIBLE HUNTER', ['p0-x1'])).toEqual(['Genestealers']);
    applyDetachmentStratagem(s, 0, card(s, 0, 'INVISIBLE HUNTER'), 'p0-x1');
    expect(['p0-x0', 'p0-x1'].map((id) => unitById(s, id).status)).toEqual(['board', 'reserves']);
  });

  it('"one REGIMENT unit and one SQUADRON unit": either comes first, the other must follow', () => {
    const mk = (units: [string, number][]) => { const s = line({ id: 'AM', det: 'Combined Arms', units }); s.phase = 'shooting'; return s; };
    const s = mk([['Cadian Shock Troops', 10], ['Leman Russ Battle Tank', 1], ['Cadian Shock Troops', 10]]);
    expect(joins(s, 'FIELDS OF FIRE', ['p0-x0'])).toEqual(['Leman Russ Battle Tank']);
    expect(joins(s, 'FIELDS OF FIRE', ['p0-x1'])).toEqual(['Cadian Shock Troops 1', 'Cadian Shock Troops 2']);
    const alone = mk([['Cadian Shock Troops', 10], ['Cadian Shock Troops', 10]]);
    expect(stratagemBlock(alone, 0, card(alone, 0, 'FIELDS OF FIRE'), unitById(alone, 'p0-x0'))).toBe('No second unit to use it with');
  });

  it('"if that unit is BATTLELINE, you can also target …": only then, and only one within 6"', () => {
    const s = line({ id: 'AdM', det: 'Rad-Zone Corps', units: [['Skitarii Rangers', 10], ['Sicarian Ruststalkers', 5], ['Serberys Raiders', 3]] });
    s.phase = 'movement';
    put(s, 'p0-x1', { x: 11, y: 20 }); put(s, 'p0-x2', { x: 34, y: 20 });
    expect([joins(s, 'AGGRESSOR IMPERATIVE', ['p0-x0']), joins(s, 'AGGRESSOR IMPERATIVE', ['p0-x1'])]).toEqual([['Sicarian Ruststalkers'], []]);
  });

  it('"up to two within your army\'s Shadow of Chaos, or one other": two only where both are in it', () => {
    const s = game({ id: 'CD', det: 'Daemonic Incursion', units: [['Bloodletters', 10], ['Daemonettes', 10], ['Pink Horrors', 10]] });
    s.phase = 'fight'; s.active = 1;
    const home = s.players[0].role === 'attacker' ? 6 : 54, far = 60 - home;
    put(s, 'p0-x0', { x: 10, y: home }); put(s, 'p0-x1', { x: 24, y: home }); put(s, 'p0-x2', { x: 20, y: far }); put(s, 'p1-x0', { x: 40, y: 30 });
    expect([joins(s, 'THE REALM OF CHAOS', ['p0-x0']), joins(s, 'THE REALM OF CHAOS', ['p0-x2'])]).toEqual([['Daemonettes'], []]);
  });

  it('"Alternatively, spend a Flux token": the option brings the second unit, engaged ones too, and is paid once', () => {
    const s = game({ id: 'CD', det: 'Scintillating Legion', units: [['Pink Horrors', 10], ['Flamers', 3]] });
    s.phase = 'fight'; s.active = 1;
    put(s, 'p0-x0', { x: 10, y: 20 }); put(s, 'p0-x1', { x: 30, y: 20 }); put(s, 'p1-x0', { x: 30, y: 23 });
    const st = card(s, 0, 'DELIRIUM UNMADE'), options = (id: string) => stratChoices(s, stratRuleFor(s, 0, st), unitById(s, id)).map((c) => c.i);
    s.players[0].fluxTokens = 0;
    expect([options('p0-x0'), options('p0-x1')]).toEqual([[0], []]);
    s.players[0].fluxTokens = 2;
    expect([options('p0-x1'), joins(s, 'DELIRIUM UNMADE', ['p0-x0'], 0), joins(s, 'DELIRIUM UNMADE', ['p0-x0'], 1)]).toEqual([[1], [], ['Flamers']]);
    applyDetachmentStratagem(s, 0, st, 'p0-x0', { choice: 1, extraIds: ['p0-x1'] });
    expect([s.players[0].fluxTokens, unitById(s, 'p0-x0').status, unitById(s, 'p0-x1').status]).toEqual([1, 'reserves', 'reserves']);
  });
});

describe('"it can only target that enemy unit"', () => {
  it('Focused Fire: both units gain AP and may shoot nothing else this phase', () => {
    const s = line({ id: 'TAU', det: 'Mont’ka', units: [['Strike Team', 10], ['Strike Team', 10]] }, { id: 'ORK', units: [['Boyz', 10], ['Nobz', 5]] });
    s.phase = 'shooting';
    applyDetachmentStratagem(s, 0, card(s, 0, 'FOCUSED FIRE'), 'p0-x0', { enemyId: 'p1-x1', extraIds: ['p0-x1'] });
    for (const id of ['p0-x0', 'p0-x1']) {
      expect(buildShootPools(s, id, 'p1-x0', { mode: 'normal' }).pools).toEqual([]);
      const rifle = buildShootPools(s, id, 'p1-x1', { mode: 'normal' }).pools.find((p) => p.weapon === 'Pulse rifle')!;
      expect(rifle.ap).toBe(rifle.profile.AP - 1);
    }
  });

  it('Hungry for Combat: only War Dogs engaged with the same enemy unit are played together', () => {
    const s = game({ id: 'QT', det: 'Houndpack Lance', units: [['War Dog Karnivore', 1], ['War Dog Karnivore', 1], ['War Dog Karnivore', 1]] }, { id: 'ORK', units: [['Boyz', 10], ['Boyz', 10]] });
    s.phase = 'fight';
    const boyz = put(s, 'p1-x0', { x: 14, y: 30 }), others = put(s, 'p1-x1', { x: 34, y: 30 });
    const by = (id: string, foe: UnitState, side: 1 | -1) => { const u = put(s, id, { x: 14, y: 20 }), m = alive(foe).reduce((a, b) => (b.y * side > a.y * side ? b : a)); u.models[0].x = m.x; u.models[0].y = m.y + side * (m.r + u.models[0].r + 0.5); };
    by('p0-x0', boyz, 1); by('p0-x1', boyz, -1); by('p0-x2', others, 1);
    const st = card(s, 0, 'HUNGRY FOR COMBAT'), pair = ['p0-x0', 'p0-x1'].map((id) => unitById(s, id));
    expect(stratJoin(s, 0, st, stratRuleFor(s, 0, st), [pair[0]]).map((u) => u.id)).toEqual(['p0-x1']);
    expect(stratFoes(s, 0, stratRuleFor(s, 0, st), pair).map((e) => e.id)).toEqual(['p1-x0']);
    expect(stratagemBlock(s, 0, st, unitById(s, 'p0-x2'))).toBe('No second unit to use it with');
    applyDetachmentStratagem(s, 0, st, 'p0-x0', { enemyId: 'p1-x0', extraIds: ['p0-x1'] });
    expect([targetBlock(s, pair[0], boyz, 'fight'), targetBlock(s, pair[0], others, 'fight') === null]).toEqual([null, false]);
    expect(buildFightPools(s, 'p0-x0', 'p1-x0').pools.every((p) => p.critHitOn === 5)).toBe(true);
  });
});

describe('snap shooting', () => {
  it('hits on a 6, or on what an ability says, never as a Critical Hit', () => {
    const s = line({ id: 'SM', units: [['Intercessor Squad', 10]] });
    s.phase = 'charge'; s.active = 1;
    const pool = () => buildShootPools(s, 'p0-x0', 'p1-x0', { mode: 'snap' }).pools[0];
    const six = pool(), T = unitById(s, 'p1-x0');
    addTimed(s, unitById(s, 'p0-x0'), { e: { overwatchHitOn: 4 }, label: 'Sentinel Protocols', until: 'phase', by: 0 });
    const four = pool();
    expect([six.hitOnly, four.hitOnly]).toEqual([6, 4]);
    expect(expectedDamage(s, four, T).hits).toBeCloseTo(expectedDamage(s, six, T).hits * 3);
    startAttack(s, 'overwatch', 'p0-x0', 'p1-x0', [four]);
    resolveAll(s);
    expect(s.log.filter((l) => /critical/i.test(l.text))).toEqual([]);
  });

  it('Defensive Stance: Hive Guard hit on a 5, on a 4 while they hold an objective', () => {
    const s = game({ id: 'TYR', units: [['Hive Guard', 3]] });
    const u = put(s, 'p0-x0', { x: 6, y: 20 }), o = s.objectives[0], on = () => unitFlags(s, u).overwatchHitOn;
    expect(on()).toBe(5);
    put(s, 'p0-x0', { x: o.x, y: o.y + 2 }); o.controller = 0;
    expect(on()).toBe(4);
  });
});

describe('"regardless of any other uses of that stratagem this phase"', () => {
  it('Veiling Smoke: each Rhino makes smoke for 0CP, and another unit still may after them', () => {
    const s = line({ id: 'SM', units: [['Rhino', 1], ['Rhino', 1], ['Land Raider', 1]] });
    s.phase = 'shooting'; s.active = 1; s.players[0].cp = 1;
    s.window = { kind: 'smokescreen', player: 0 };
    const smoke = (id: string) => { spendStratagem(s, 0, 'smokescreen', unitById(s, id)); questionUsed(s); return [s.players[0].cp, smokescreenCandidates(s, 0).map((u) => u.id), s.window?.kind]; };
    expect(smoke('p0-x0')).toEqual([1, ['p0-x1', 'p0-x2'], 'smokescreen']);
    expect(smoke('p0-x2')).toEqual([0, ['p0-x1'], 'smokescreen']);
    expect(smoke('p0-x1')).toEqual([0, [], undefined]);
  });

  it('Sentinel Protocols: Firestrike Servo-turrets fire Overwatch after another unit did; an ordinary unit does not', () => {
    const s = line({ id: 'SM', units: [['Intercessor Squad', 5], ['Firestrike Servo-turrets', 1], ['Intercessor Squad', 5]] });
    s.phase = 'movement'; s.active = 1;
    unitById(s, 'p1-x0').move = 'normal';
    spendStratagem(s, 0, 'fire-overwatch', unitById(s, 'p0-x0'));
    expect(overwatchCandidates(s, 0).map((u) => u.id)).toEqual(['p0-x1']);
  });
});

it('a longer Consolidation move only where its card allows: Priority Reclamation ends on the Acquisition objective', () => {
  const s = game({ id: 'AdM', det: 'Explorator Maniple', units: [['Skitarii Rangers', 10]] });
  const o = s.objectives[0], u = put(s, 'p0-x0', { x: o.x, y: o.y + 9 });
  put(s, 'p1-x0', { x: o.x, y: o.y + 30 });
  s.players[0].acquisitionId = o.id;
  s.phase = 'fight';
  addTimed(s, u, { e: { consolidate: 6, consolidateEnd: 'onAcquisition' }, label: 'PRIORITY RECLAMATION', until: 'phase', by: 0 });
  const go = (dy: number) => validateMove(s, u, 'consolidate', new Map(alive(u).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x, y: m.y + dy }]]))).errors.filter((e) => /Acquisition/.test(e));
  expect([go(-5).length, go(5).length, go(2).length]).toEqual([0, 1, 0]);
});

it('Raid and Fade: both Kabalite units are offered their move, one after the other', () => {
  const s = game({ id: 'DRU', det: 'Realspace Raiders', units: [['Kabalite Warriors', 10], ['Kabalite Warriors', 10], ['Wyches', 10]] });
  put(s, 'p0-x0', { x: 14, y: 20 }); put(s, 'p0-x1', { x: 28, y: 20 }); put(s, 'p0-x2', { x: 21, y: 12 }); put(s, 'p1-x0', { x: 20, y: 48 });
  s.phase = 'shooting';
  s.window = null;
  applyDetachmentStratagem(s, 0, card(s, 0, 'RAID AND FADE'), 'p0-x0', { extraIds: ['p0-x1'] });
  expect(s.window).toMatchObject({ kind: 'abilityMove', player: 0 });
  expect((s.window as unknown as { offers: { unitId: string }[] }).offers.map((o) => o.unitId)).toEqual(['p0-x0', 'p0-x1']);
  expect(s.players[0].cp).toBe(8); // paid once
});

it('Taken Alive: the Contract unit dies to these attacks, every enemy unit is tested, for at most 3 Pain tokens', () => {
  const s = game({ id: 'DRU', det: 'Kabalite Cartel', units: [['Incubi', 10]] }, { id: 'ORK', units: [['Boyz', 10], ['Boyz', 10], ['Boyz', 10], ['Gretchin', 11], ['Gretchin', 11]] });
  const mine = put(s, 'p0-x0', { x: 20, y: 20 }), foe = put(s, 'p1-x0', { x: 20, y: 24 });
  for (const [i, x] of [8, 20, 32].entries()) put(s, `p1-x${i + 1}`, { x, y: 48 });
  for (const m of foe.models.slice(1)) m.dead = true;
  s.phase = 'fight'; s.players[0].contract = { kind: 'fear', unitId: foe.id }; s.players[0].painTokens = 0;
  applyDetachmentStratagem(s, 0, card(s, 0, 'TAKEN ALIVE'), mine.id);
  const { pools } = buildFightPools(s, mine.id, foe.id);
  expect(pools.length).toBeGreaterThan(0);
  startAttack(s, 'fight', mine.id, foe.id, pools);
  resolveAll(s);
  expect(foe.status).toBe('destroyed');
  expect(s.log.filter((l) => /Taken Alive/.test(l.text))).toHaveLength(3);
  expect(s.players[0].painTokens).toBeLessThanOrEqual(1 + 3); // 1 for the kill
});

describe('"Select one friendly unit": the player picks which one', () => {
  /** One unit with two friends next to it, all of them 1.2" apart. */
  const three = (side: Side) => {
    const s = game(side), [a, b, c] = [put(s, 'p0-x0', { x: 14, y: 20 }), put(s, 'p0-x1', { x: 14, y: 26 }), put(s, 'p0-x2', { x: 24, y: 20 })];
    put(s, 'p1-x0', { x: 40, y: 56 });
    const up = unitDistance(a, b) - 1.2, left = unitDistance(a, c) - 1.2;
    for (const m of b.models) m.y -= up;
    for (const m of c.models) m.x -= left;
    return { s, a, b, c };
  };
  const picks = (s: GameState, name: string, u: UnitState) => stratEnemies(s, 0, stratRuleFor(s, 0, card(s, 0, name)), u).map((x) => x.id).sort();

  it('Neural Lash is played on the TITANIC Knight, for a Battle-shocked ARMIGER', () => {
    const { s, a, b, c } = three({ id: 'QI', det: 'Throne-Bonded Outriders', units: [['Knight Paladin', 1], ['Armiger Warglaive', 1], ['Armiger Warglaive', 1]] });
    const st = card(s, 0, 'NEURAL LASH');
    expect(stratagemBlock(s, 0, st, a)).toBe('No friendly unit can be selected');
    b.battleShocked = c.battleShocked = true;
    expect(stratagemBlock(s, 0, st, a)).toBeNull();
    expect(stratagemBlock(s, 0, st, b)).not.toBeNull();
    applyDetachmentStratagem(s, 0, st, a.id, { enemyId: c.id });
    expect([b.battleShocked, c.battleShocked]).toEqual([true, false]);
  });

  it('Daemontide brings models back to the picked unit only: up to D6 of them', () => {
    const { s, a, b, c } = three({ id: 'WE', det: 'Khorne Daemonkin', units: [['Khorne Berzerkers', 10], ['Bloodletters', 10], ['Bloodletters', 10]] });
    expect(picks(s, 'DAEMONTIDE', a)).toEqual([]);
    for (const u of [b, c]) for (const m of u.models.slice(0, 8)) { m.dead = true; m.wounds = 0; }
    expect(picks(s, 'DAEMONTIDE', a)).toEqual(['p0-x1', 'p0-x2']);
    applyDetachmentStratagem(s, 0, card(s, 0, 'DAEMONTIDE'), a.id, { enemyId: c.id });
    expect(alive(b)).toHaveLength(2);
    expect(alive(c).length).toBeGreaterThan(2); expect(alive(c).length).toBeLessThanOrEqual(8);
  });

  it('Mobile Vector: the CHARACTER joins the unit that was picked', () => {
    const { s, a, b, c } = three({ id: 'DG', det: 'Champions of Contagion', units: [['Foul Blightspawn', 1], ['Plague Marines', 5], ['Plague Marines', 5]] });
    s.phase = 'movement';
    applyDetachmentStratagem(s, 0, card(s, 0, 'MOBILE VECTOR'), a.id, { enemyId: c.id });
    expect([alive(b).length, alive(c).length, s.units.includes(a)]).toEqual([5, 6, false]);
  });
});

it('"up to D3 destroyed models" is a roll, not all of them', () => {
  const back = [1, 2, 3, 4, 5, 6].map((seed) => {
    const s = game({ id: 'CD', det: 'Plague Legion', units: [['Plaguebearers', 10]] }), u = put(s, 'p0-x0', { x: 20, y: 30 });
    s.rng = seed * 7919;
    for (const m of u.models.slice(0, 9)) { m.dead = true; m.wounds = 0; }
    applyDetachmentStratagem(s, 0, card(s, 0, 'FOETID RESURGENCE'), u.id);
    return alive(u).length - 1;
  });
  expect(Math.min(...back)).toBeGreaterThanOrEqual(1); expect(Math.max(...back)).toBeLessThanOrEqual(3);
});
