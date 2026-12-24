// What a card's effect does on the table: how long it lasts, what it may not touch, and the condition printed with it.
import { describe, expect, it } from 'vitest';
import { answerReaction, applyDetachmentStratagem, stratagemBlock, stratChoices, stratJoin, stratRuleFor } from '../rules-engine/stratagems';
import { freeDiceNow, unitSelected, useActByKey } from '../rules-engine/activations';
import { addTimed, cond, effectsFor, expireTimed, modelDefence, ocOf, rangeNow, type Effect } from '../rules-engine/effects';
import { buildFightPools, buildShootPools, finishAttack, resolveAll, startAttack, stepAttack } from './attack';
import { canFly, maxMoveDistance, settleMove, updateControl } from './game';
import { unitById, unitDistance } from './state';
import { card, game, ORKS, put, take, type Side } from './testGame';
import type { GameState, Pool, TimedEffect, UnitState } from './types';
import { detectionRange } from './visibility';

const SM: Side = { id: 'SM', units: [['Intercessor Squad', 5]] };
const play = (s: GameState, name: string, id: string, use: Parameters<typeof applyDetachmentStratagem>[4] = {}, p: 0 | 1 = 0) => applyDetachmentStratagem(s, p, card(s, p, name), id, use);
const give = (s: GameState, u: UnitState, e: Effect, more: Partial<TimedEffect> = {}) => addTimed(s, u, { e, label: 'test', until: 'phase', by: u.owner, ...more });
const guns = (s: GameState, a: string, t: string) => buildShootPools(s, a, t, { mode: 'normal' }).pools;
const gun = (s: GameState, a: string, t: string, name?: RegExp) => guns(s, a, t).find((p) => !name || name.test(p.weapon))!;
const shoot = (s: GameState, a: string, t: string) => startAttack(s, 'shoot', a, t, guns(s, a, t));
const done = (s: GameState) => { resolveAll(s); finishAttack(s); };
/** Two units facing each other 14" apart, `p`'s Shooting phase. */
const duel = (a: Side, b: Side = ORKS, p: 0 | 1 = 0) => {
  const s = game(a, b);
  for (const u of s.units) put(s, u.id, { x: 8 + +u.id.slice(4) * 12, y: u.owner ? 34 : 20 });
  s.phase = 'shooting'; s.active = p;
  return s;
};

describe('how long an effect lasts', () => {
  it('"until that enemy unit has attacked": Armour of Contempt guards against all attacks of one unit, not against the next', () => {
    const s = duel({ ...SM, det: 'Gladius Task Force' }, { id: 'SM', units: [['Hellblaster Squad', 5], ['Hellblaster Squad', 5]] }, 1);
    const ap = (id: string) => gun(s, id, 'p0-x0').ap, plain = ap('p1-x1');
    play(s, 'ARMOUR OF CONTEMPT', 'p0-x0', { ctx: { killerId: 'p1-x0' } });
    expect(ap('p1-x0')).toBe(plain + 1);
    shoot(s, 'p1-x0', 'p0-x0'); done(s);
    expect(ap('p1-x1')).toBe(plain);
  });

  it('each duration ends at its own moment of the turns that follow', () => {
    const s = game(SM); s.firstPlayer = 0; s.round = 2; s.turn = 3;
    const u = put(s, 'p0-x0', { x: 20, y: 20 }), ends: Record<string, string> = {};
    const untils = ['phase', 'turn', 'round', 'nextTurnStart', 'nextCommand', 'nextMovement', 'nextMovementEnd', 'nextShooting', 'nextTurnEnd', 'endOfNextTurn', 'opponentNextMovementEnd', 'battle'] as const;
    s.phase = 'shooting';
    for (const until of untils) give(s, u, { move: 1 }, { label: until, until });
    const at = (when: string, moment: Parameters<typeof expireTimed>[1], p: 0 | 1, phase: GameState['phase']) => {
      s.phase = phase; expireTimed(s, moment, p);
      for (const x of untils) if (!ends[x] && !u.timed!.some((t) => t.label === x)) ends[x] = when;
    };
    at('this phase', 'phaseEnd', 0, 'shooting'); at('this turn', 'turnEnd', 0, 'fight');
    for (const [who, p] of [['enemy', 1], ['own', 0]] as const) {
      s.turn++;
      at(`${who} turn`, 'turnStart', p, 'command'); at(`${who} Command phase`, 'commandStart', p, 'command'); at(`${who} Movement phase`, 'movementStart', p, 'movement');
      at(`${who} Movement phase ends`, 'phaseEnd', p, 'movement'); at(`${who} Shooting phase`, 'shootingStart', p, 'shooting'); at(`${who} turn ends`, 'turnEnd', p, 'fight');
    }
    expect(ends).toEqual({
      phase: 'this phase', turn: 'this turn', opponentNextMovementEnd: 'enemy Movement phase ends', round: 'enemy turn ends', endOfNextTurn: 'enemy turn ends', nextTurnStart: 'own turn', nextCommand: 'own Command phase',
      nextMovement: 'own Movement phase', nextMovementEnd: 'own Movement phase ends', nextShooting: 'own Shooting phase', nextTurnEnd: 'own turn ends',
    });
  });
});

describe('modifiers', () => {
  it('pluses and minuses are added up first, then held to +1 / -1', () => {
    const s = duel(SM), a = unitById(s, 'p0-x0'), t = unitById(s, 'p1-x0');
    give(s, a, { hit: 1, wound: 1 }); give(s, a, { hit: 1, wound: 1 }); give(s, t, { defend: { hit: -1, wound: -1 } });
    expect([gun(s, a.id, t.id).hitMod, gun(s, a.id, t.id).woundMod]).toEqual([1, 1]);
  });

  it('a -1 used after the attack was declared does nothing to a unit that ignores modifiers', () => {
    const late = (ignores: boolean) => {
      const s = duel(ORKS, SM), a = unitById(s, 'p0-x0');
      if (ignores) give(s, a, { ignoreHitMods: true });
      shoot(s, a.id, 'p1-x0'); give(s, unitById(s, 'p1-x0'), { defend: { hit: -1 } }); stepAttack(s);
      return s.attack!.pools[0].hitMod;
    };
    expect([late(false), late(true)]).toEqual([-1, 0]);
  });

  it('Stealth or cover given once the targets are picked worsens the BS of that attack', () => {
    /** The BS of the first pool: before the dice, and after the target got `e` in answer to the attack. */
    const late = (e: Effect, { gunner = 'Intercessor Squad', self, before }: { gunner?: string; self?: Effect; before?: Effect } = {}) => {
      const s = duel({ id: 'SM', units: [[gunner, gunner === 'Librarian' ? 1 : 5]] });
      if (self) give(s, unitById(s, 'p0-x0'), self); if (before) give(s, unitById(s, 'p1-x0'), before);
      shoot(s, 'p0-x0', 'p1-x0'); const bs = s.attack!.pools[0].skill;
      give(s, unitById(s, 'p1-x0'), e); stepAttack(s);
      return [bs, s.attack!.pools[0].skill];
    };
    expect(late({ stealth: true })).toEqual([3, 4]);
    expect(late({ defend: { cover: true } })).toEqual([3, 4]);
    expect(late({ stealth: true }, { before: { defend: { cover: true } } })).toEqual([4, 4]); // not twice
    expect(late({ defend: { cover: true } }, { self: { abilities: ['ignores cover'] } })).toEqual([3, 3]);
    expect(late({ stealth: true }, { self: { abilities: ['ignores cover'] } })).toEqual([3, 4]);
    expect(late({ stealth: true }, { gunner: 'Librarian' })).toEqual([3, 3]); // [PSYCHIC]
  });
});

describe('a bonus with a condition', () => {
  const against = (s: GameState, id: string, edit?: (t: UnitState) => void) => { edit?.(unitById(s, id)); return gun(s, 'p0-x0', id); };
  const lose = (n: number) => (t: UnitState) => t.models.slice(-n).forEach((m) => { m.dead = true; });

  it('Pick Them Off: Hit rolls against a unit that lost models, Wound rolls below half strength', () => {
    const roll = (n: number) => { const s = duel({ id: 'CSM', det: 'Deceptors', units: [['Legionaries', 5]] }); play(s, 'PICK THEM OFF', 'p0-x0'); const p = against(s, 'p1-x0', n ? lose(n) : undefined); return [!!p.rerollAllHits, !!p.rerollAllWounds]; };
    expect([roll(0), roll(1), roll(6)]).toEqual([[false, false], [true, false], [true, true]]);
  });

  it('Vengeful Destruction: only against the Vendetta target', () => {
    const s = duel({ id: 'CSM', det: 'Renegade Warband', units: [['Legionaries', 5]] }, { id: 'ORK', units: [['Boyz', 10], ['Boyz', 10]] });
    put(s, 'p0-x0', { x: 14, y: 21 }); s.players[0].oathTarget = 'p1-x1';
    const wound = () => ['p1-x0', 'p1-x1'].map((id) => against(s, id).woundMod), before = wound();
    play(s, 'VENGEFUL DESTRUCTION', 'p0-x0');
    expect(wound().map((n, i) => n - before[i])).toEqual([0, 1]);
  });

  it('Ruinous Raid: only against a unit on an objective', () => {
    const s = game({ id: 'CSM', det: 'Renegade Raiders', units: [['Legionaries', 5]] }, { id: 'ORK', units: [['Boyz', 10]] });
    const o = s.objectives[0]; s.phase = 'shooting';
    const at = (c: { x: number; y: number }) => { put(s, 'p1-x0', c); put(s, 'p0-x0', { x: c.x, y: c.y + (c.y > 30 ? -14 : 14) }); return !!gun(s, 'p0-x0', 'p1-x0').rerollAllHits; };
    give(s, put(s, 'p0-x0', { x: 20, y: 20 }), {}); play(s, 'RUINOUS RAID', 'p0-x0');
    expect([at(o), at({ x: o.x > 22 ? 8 : 36, y: 30 })]).toEqual([true, false]);
  });

  it('Desperate Pledge does nothing without the contract', () => {
    const s = duel({ id: 'CSM', det: 'Soulforged Warpack', units: [['Forgefiend', 1]] });
    const plain = gun(s, 'p0-x0', 'p1-x0').ap;
    play(s, 'DESPERATE PLEDGE', 'p0-x0');
    const without = gun(s, 'p0-x0', 'p1-x0').ap;
    give(s, unitById(s, 'p0-x0'), {}, { mark: 'contract' });
    expect([without - plain, gun(s, 'p0-x0', 'p1-x0').ap - plain]).toEqual([0, -1]);
  });

  it('Let the Galaxy Burn: Torrent weapons get 6 Attacks, the others keep theirs', () => {
    const s = duel({ id: 'CSM', det: 'Veterans of the Long War', units: [['Chaos Terminator Squad', 5, { wargear: [take('CSM', 'Chaos Terminator Squad', 'Heavy flamer')] }]] });
    put(s, 'p0-x0', { x: 8, y: 24 });
    const attacks = () => Object.fromEntries(guns(s, 'p0-x0', 'p1-x0').map((p) => [p.weapon, p.instances[0].A]));
    const before = attacks();
    play(s, 'LET THE GALAXY BURN', 'p0-x0');
    expect(attacks()).toEqual({ ...before, 'Heavy flamer': '6' });
  });

  it('Thunderstomp: only the feet', () => {
    const s = game({ id: 'QI', det: 'Valourstrike Lance', units: [['Armiger Helverin', 1], ['Knight Paladin', 1]] }); s.phase = 'fight';
    put(s, 'p1-x0', { x: 22, y: 30 }); put(s, 'p0-x0', { x: 18, y: 24 }); put(s, 'p0-x1', { x: 26, y: 24 });
    const melee = (id: string) => { const [p] = buildFightPools(s, id, 'p1-x0').pools; return [p.weapon, p.instances[0].A, p.ap]; };
    const before = melee('p0-x1');
    expect(melee('p0-x0')).toEqual(['Armoured feet', '4', 0]);
    play(s, 'THUNDERSTOMP', 'p0-x0'); play(s, 'THUNDERSTOMP', 'p0-x1');
    expect([melee('p0-x0'), melee('p0-x1')]).toEqual([['Armoured feet', '8', -1], before]);
  });

  it('Strength from Exile: only with no friend within 9"', () => {
    const s = duel({ id: 'QI', det: 'Freeblade Company', units: [['Armiger Helverin', 1], ['Armiger Helverin', 1]] });
    play(s, 'STRENGTH FROM EXILE', 'p0-x0');
    const ones = (x: number) => { put(s, 'p0-x1', { x, y: 20 }); return !!gun(s, 'p0-x0', 'p1-x0').rerollHits1; };
    expect([ones(14), ones(36)]).toEqual([false, true]);
  });

  it('weapons a card leaves out: [BLAST], [ONE SHOT], psychic ones, the blaster of the Hand of the Archon', () => {
    const marked = (s: GameState, has: (p: Pool) => boolean) => Object.fromEntries(guns(s, 'p0-x0', 'p1-x0').map((p) => [p.weapon, has(p)]));
    const brutal = duel({ id: 'SM', det: 'Tacticus Firestorm Force', units: [['Intercessor Squad', 5]] });
    play(brutal, 'POINT-BLANK BRUTALITY', 'p0-x0');
    expect(marked(brutal, (p) => !!p.ignoresCover)).toEqual({ 'Bolt Rifle': true, 'Bolt Pistol': true, 'Grenade Launcher': false });

    const tank = duel({ id: 'AM', det: 'Hammer of the Emperor', units: [['Leman Russ Battle Tank', 1, { wargear: [take('AM', 'Leman Russ Battle Tank', 'Hunter-killer missile')] }]] });
    play(tank, 'FINAL HOUR', 'p0-x0');
    expect(marked(tank, (p) => !!p.hazardous)).toMatchObject({ 'Leman Russ battle cannon': true, 'Hunter-killer missile': false });

    const psyker = duel({ id: 'SM', det: 'Devastator Brethren', units: [['Librarian', 1]], enh: { 0: 'Master-forged Firearms' } });
    put(psyker, 'p0-x0', { x: 8, y: 24 });
    const better = (useCloseQuarters: boolean) => buildShootPools(psyker, 'p0-x0', 'p1-x0', { mode: 'normal', useCloseQuarters }).pools.map((p) => [p.weapon, p.ap - p.profile.AP]);
    expect([better(false), better(true)]).toEqual([[['Smite', 0]], [['Bolt Pistol', -1]]]);

    const hand = duel({ id: 'DRU', units: [['Hand of the Archon', 10]] });
    hand.players[0].empoweredUnits = ['p0-x0'];
    expect(marked(hand, (p) => p.lethal && p.precision)).toEqual({ Blaster: false, 'Dark lance': false, Shardcarbine: true, 'Splinter pistol': true, 'Splinter rifle': true });
  });
});

describe('weapon abilities given or taken', () => {
  /** The unit engaged with the Boyz: what it can fire at them, with the Hit modifier. */
  const pointBlank = (side: Side, name: string, y: number) => {
    const s = duel(side), fire = () => Object.fromEntries(buildShootPools(s, 'p0-x0', 'p1-x0', { mode: 'closeQuarters' }).pools.map((p) => [p.weapon, p.hitMod]));
    put(s, 'p1-x0', { x: 8, y });
    const before = fire();
    play(s, name, 'p0-x0');
    return [before, fire()];
  };

  it('[CLOSE-QUARTERS] from a card: the weapons it names fire at the unit in contact too', () => {
    const seekers = (unit: string) => pointBlank({ id: 'SM', det: 'Forgefather’s Seekers', units: [[unit, 5]] }, 'FORGED IN FIRE', 24);
    expect(seekers('Infernus Squad')).toEqual([{ 'Bolt Pistol': 0 }, { 'Bolt Pistol': 0, Pyreblaster: 0 }]);
    expect(seekers('Intercessor Squad')).toEqual([{ 'Bolt Pistol': 0 }, { 'Bolt Pistol': 0 }]); // (Torrent weapons only)
    expect(pointBlank({ id: 'AE', det: 'Guardian Battlehost', units: [['Dire Avengers', 5]] }, 'BLADES OF ASURYAN', 24)).toEqual([{}, { 'Avenger shuriken catapult': 0 }]);
  });

  it('[BLAST] taken away, or allowed at point-blank range: a Knight fires its Blast guns at the unit it is fighting', () => {
    const blast = (name: string, det: string, unit: string) => pointBlank({ id: 'QI', det, units: [[unit, 1]] }, name, 27).map((x) => Object.entries(x).filter(([w]) => /cannon|missile|harpoon|siegebreaker/i.test(w)));
    expect(blast('FOEBREAKER FIRESTORM', 'Dominus Foebreakers', 'Knight Castellan')).toEqual([[['Shieldbreaker missile launcher', -1]], [['Shieldbreaker missile launcher', -1], ['Twin siegebreaker cannon', -1]]]);
    expect(blast('POINT‑BLANK BARRAGE', 'Freeblade Company', 'Knight Crusader')).toEqual([[['Avenger gatling cannon', -1]], [['Avenger gatling cannon', 0], ['Thermal cannon', 0]]]);
  });

  it('[HAZARDOUS] from an answer card: the Psychic attack it answers takes the hazard roll, no other weapon does', () => {
    const rolls = (side: Side, name: string, weapon: RegExp) => {
      const s = duel({ id: 'SM', units: [['Librarian', 1, { wargear: [] }]] }, side), smite = buildShootPools(s, 'p0-x0', 'p1-x0', { mode: 'normal' }).pools.concat(buildShootPools(s, 'p0-x0', 'p1-x0', { mode: 'normal', useCloseQuarters: true }).pools).filter((p) => weapon.test(p.weapon)).slice(0, 1);
      startAttack(s, 'shoot', 'p0-x0', 'p1-x0', smite);
      expect(s.window?.kind === 'stratReaction' && s.window.offers.map((o) => o.stratId)).toContain(card(s, 1, name).id);
      answerReaction(s, card(s, 1, name).id, 'p1-x0');
      resolveAll(s); const n = s.attack!.pools.filter((p) => p.hazardous).length; finishAttack(s);
      return n;
    };
    const wards: Side = { id: 'AoI', det: 'Ordo Malleus Daemon Hunters', units: [['Inquisitor Coteaz', 1]] }, dominion: Side = { id: 'TS', det: 'Grand Coven', units: [['Rubric Marines', 5]] };
    expect([rolls(wards, 'HEXAGRAMMIC WARDS', /smite/i), rolls(wards, 'HEXAGRAMMIC WARDS', /pistol/i)]).toEqual([1, 0]);
    expect([rolls(dominion, 'PSYCHIC DOMINION', /smite/i), rolls(dominion, 'PSYCHIC DOMINION', /pistol/i)]).toEqual([1, 0]);
  });

  it('a condition about a weapon ability holds whatever its number, and under its older name', () => {
    const s = duel({ id: 'AE', units: [['Fire Dragons', 5]] }), u = unitById(s, 'p0-x0'), p = u.models[0].weapons[0].profiles[0];
    const has = (own: string, asked: string) => cond(`weaponHas:${asked}`, { s, A: u, p: { ...p, abilities: [own] } });
    expect([has('melta 2', 'melta'), has('blast 1', 'blast'), has('anti-infantry 4+', 'anti'), has('close-quarters', 'pistol'), has('sustained hits 2', 'sustained hits'), has('assault', 'melta')]).toEqual([true, true, true, true, true, false]);
  });

  it('more Range only for the weapons the rule names', () => {
    const reach = (s: GameState, id: string) => { const u = unitById(s, id), T = unitById(s, 'p1-x0'); return Object.fromEntries(u.models.flatMap((m) => m.weapons.filter((w) => w.profiles[0].range !== 'Melee').map((w) => [w.name, rangeNow(s, u, m, T, w, w.profiles[0]) - Number(w.profiles[0].range)]))); };
    const s = duel({ id: 'TS', det: 'Grand Coven', units: [['Rubric Marines', 5]] });
    play(s, 'DEVASTATING SORCERY', 'p0-x0');
    expect(reach(s, 'p0-x0')).toEqual({ 'Malefic Curse': 9, 'Soulreaper cannon': 0, 'Warpflame pistol': 0, Warpflamer: 0 });
    const tau = duel({ id: 'TAU', units: [['Pathfinder Team', 10, { wargear: [take('TAU', 'Pathfinder Team', 'Pulse accelerator drone')] }]] });
    expect(reach(tau, 'p0-x0')).toEqual({ 'Pulse carbine': 6, 'Pulse pistol': 0 });
  });
});

describe('Feel No Pain', () => {
  it('Disdain for the Weak: 6+, and 5+ against a Battle-shocked unit', () => {
    const s = duel({ id: 'QT', det: 'Traitoris Lance', units: [['War Dog Karnivore', 1]] }, { id: 'ORK', units: [['Nobz', 5]] }, 1);
    const dog = unitById(s, 'p0-x0'), nobz = unitById(s, 'p1-x0');
    play(s, 'DISDAIN FOR THE WEAK', dog.id);
    const fnp = (shocked: boolean) => { nobz.battleShocked = shocked; return modelDefence(s, dog, dog.models[0], 'melee', false, nobz).fnp; };
    expect([fnp(false), fnp(true)]).toEqual([6, 5]);
  });

  it('Failure Is Not an Option: the squad an Ethereal leads has it on 5+', () => {
    const s = duel({ id: 'TAU', units: [['Strike Team', 10], ['Ethereal', 1, { attachTo: 'x0' }]] });
    const u = s.units.find((x) => x.owner === 0 && x.status === 'board')!;
    expect(modelDefence(s, u, u.models[0], 'ranged').fnp).toBe(5);
  });
});

describe('Aspect Shrine tokens', () => {
  it('one spent on a stratagem is gone', () => {
    const s = duel({ id: 'AE', det: 'Aspect Host', units: [['Dire Avengers', 5]] });
    const u = unitById(s, 'p0-x0'), rule = stratRuleFor(s, 0, card(s, 0, 'PRETERNATURAL PRECISION'));
    const offered = () => stratChoices(s, rule, u).map((c) => c.o.label);
    expect(offered()).toHaveLength(6);
    play(s, 'PRETERNATURAL PRECISION', u.id, { choice: 3 });
    const p = gun(s, u.id, 'p1-x0');
    expect([!!p.lethal, p.sustained]).toEqual([true, '1']);
    expect(offered()).toEqual(['[LETHAL HITS]', '[SUSTAINED HITS 1]', '[IGNORES COVER]']);
    shoot(s, u.id, 'p1-x0'); stepAttack(s);
    expect(freeDiceNow(s).filter((d) => /Aspect Shrine/.test(d.name))).toEqual([]);
  });
});

describe('moves', () => {
  it('Displacer Field: once that enemy unit is done, a 6" move as if it had FLY, unless engaged', () => {
    const s = duel({ id: 'AoI', det: 'Imperialis Fleet', units: [['Inquisitorial Agents', 12]] }, { id: 'SM', units: [['Hellblaster Squad', 5]] }, 1);
    const u = unitById(s, 'p0-x0');
    shoot(s, 'p1-x0', u.id);
    play(s, 'DISPLACER FIELD', u.id, { ctx: { killerId: 'p1-x0' } });
    expect(u.extraMove).toBeUndefined();
    done(s);
    expect([u.extraMove?.max, canFly(s, u), maxMoveDistance(s, u, 'extra', u.models[0], { fly: true })]).toEqual([6, true, 4]);
  });

  it('Ethereal Phantasm: 6" near Thousand Sons, else D6"', () => {
    const far = (x: number) => {
      const s = duel({ id: 'TS', det: 'Changehost of Deceit', units: [['Screamers', 3], ['Rubric Marines', 5]] }, ORKS, 1);
      put(s, 'p0-x1', { x, y: 20 }); s.rng = 1;
      const rolled = [...Array(12)].map((_, i) => { const g = structuredClone(s); g.rng = 1000 + 7919 * i; play(g, 'ETHEREAL PHANTASM', 'p0-x0'); return unitById(g, 'p0-x0').extraMove?.max; });
      return [...new Set(rolled)].length;
    };
    expect([far(12), far(36) > 1]).toEqual([1, true]);
  });

  it('a card that gives MOBILE lets the unit through a wall, that phase only', () => {
    const s = game({ id: 'QT', det: 'Helhunt Lance', units: [['Knight Abominant', 1], ['War Dog Karnivore', 1]] });
    s.phase = 'movement'; put(s, 'p0-x0', { x: 10, y: 34 }); const dog = put(s, 'p0-x1', { x: 18, y: 30 }), [m] = dog.models;
    s.terrain = [{ ...s.terrain[0], height: 6, category: 'dense', walls: [{ a: { x: 25, y: 4 }, b: { x: 25, y: 56 } }] }];
    const reaches = () => settleMove(s, dog, 'normal', new Map([[m.id, [{ x: m.x, y: m.y }, { x: 31, y: 30 }]]]), { maxFor: () => 30 }).get(m.id)!.at(-1)!.x > 28;
    expect(reaches()).toBe(false);
    play(s, 'FLUSH THE QUARRY', 'p0-x0', { extraIds: ['p0-x1'] });
    expect([reaches(), dog.keywords.includes('MOBILE')]).toEqual([true, true]);
    expireTimed(s, 'phaseEnd', 0);
    expect([reaches(), dog.keywords.includes('MOBILE')]).toEqual([false, false]);
  });

  it('Flush the Quarry is played on a TITANIC Knight, for up to three War Dogs within 9"', () => {
    const s = game({ id: 'QT', det: 'Helhunt Lance', units: [['Knight Abominant', 1], ['War Dog Karnivore', 1], ['War Dog Karnivore', 1], ['War Dog Karnivore', 1], ['War Dog Brigand', 1], ['War Dog Brigand', 1]] });
    s.phase = 'movement'; put(s, 'p0-x0', { x: 22, y: 30 });
    [[14, 24], [14, 34], [22, 38], [30, 34], [40, 50]].forEach(([x, y], i) => put(s, `p0-x${i + 1}`, { x, y }));
    const st = card(s, 0, 'FLUSH THE QUARRY'), rule = stratRuleFor(s, 0, st), join = (...ids: string[]) => stratJoin(s, 0, st, rule, ids.map((id) => unitById(s, id))).map((u) => u.id);
    expect(join('p0-x0')).toEqual(['p0-x1', 'p0-x2', 'p0-x3', 'p0-x4']);
    expect(join('p0-x0', 'p0-x1', 'p0-x2', 'p0-x3')).toEqual([]);
    expect([stratagemBlock(s, 0, st, unitById(s, 'p0-x0')), !!stratagemBlock(s, 0, st, unitById(s, 'p0-x1'))]).toEqual([null, true]);
    play(s, st.name, 'p0-x0', { extraIds: ['p0-x1', 'p0-x2'] });
    expect(s.units.filter((u) => u.keywords.includes('MOBILE')).map((u) => u.id)).toEqual(['p0-x1', 'p0-x2']);
  });
});

describe('units nearby', () => {
  const helped = (s: GameState, label: string) => s.units.filter((u) => effectsFor(s, u).some((a) => a.label === label && (a.e.if ?? []).every((c) => cond(c, { s, A: u, holder: a.holder })))).map((u) => u.id);
  /** The card is played on the first unit; the second stands 4" from it, the third far away. */
  const near = (id: string, det: string, name: string, own: string, ...others: [string, number][]) => {
    const s = game({ id, det, units: [[own, own === 'Zephyrim Squad' ? 5 : 1, { wargear: [] }], ...others] }); s.phase = 'movement';
    s.units.filter((u) => !u.owner).forEach((u, i) => put(s, u.id, { x: [10, 15, 38][i], y: 20 }));
    play(s, name, 'p0-x0');
    return helped(s, name);
  };

  it('a card that names the units around its own unit helps those too, and no unit out of its reach', () => {
    const wardens: [string, number] = ['Custodian Wardens', 4], sisters: [string, number] = ['Battle Sisters Squad', 10], gaunts: [string, number] = ['Hormagaunts', 10], guard: [string, number] = ['Cadian Shock Troops', 10];
    expect(near('AC', 'Might of the Moritoi', 'HONOURED INTERRED', 'Contemptor-Achillus Dreadnought', wardens, wardens)).toEqual(['p0-x0', 'p0-x1']);
    expect(near('AS', 'Army of Faith', 'LIGHT OF THE EMPEROR', 'Zephyrim Squad', sisters, sisters)).toEqual(['p0-x0', 'p0-x1']);
    expect(near('AS', 'Army of Faith', 'LIGHT OF THE EMPEROR', 'Canoness', sisters, sisters)).toEqual(['p0-x0']); // only a JUMP PACK unit shares it
    expect(near('TYR', 'Subterranean Assault', 'SWARMING ASSAULT', 'Winged Hive Tyrant', gaunts, gaunts)).toEqual(['p0-x0', 'p0-x1']);
    expect(near('AM', 'Armoured Infantry', 'ORDER THE ADVANCE', 'Cadian Castellan', guard, guard)).toEqual(['p0-x0', 'p0-x1']);
  });

  it('Thin Their Ranks: the Armigers under the Bondsman ability of the Knight, or the one Armiger it is played on', () => {
    const play1 = (id: string) => {
      const s = game({ id: 'QI', det: 'Spearhead-At-Arms', units: [['Knight Crusader', 1], ['Armiger Helverin', 1], ['Armiger Helverin', 1]] }); s.phase = 'shooting';
      put(s, 'p0-x0', { x: 10, y: 14 }); const ward = put(s, 'p0-x1', { x: 20, y: 14 }); put(s, 'p0-x2', { x: 30, y: 14 });
      addTimed(s, ward, { e: {}, label: 'Bondsman', mark: 'bond:p0-x0', until: 'phase', by: 0 });
      play(s, 'THIN THEIR RANKS', id);
      return helped(s, 'THIN THEIR RANKS');
    };
    expect([play1('p0-x0'), play1('p0-x2')]).toEqual([['p0-x1'], ['p0-x2']]);
  });

  it('"within Engagement Range" is 2", and an Objective Control that is cut stops at 1', () => {
    const oc = (unit: string, gap: number) => {
      const s = game({ id: 'NEC', units: [['Canoptek Scarab Swarms', 3]] }, { id: 'ORK', units: [[unit, 10]] });
      const bugs = put(s, 'p0-x0', { x: 20, y: 20 }), foe = put(s, 'p1-x0', { x: 20, y: 32 }), move = unitDistance(bugs, foe) - gap;
      for (const m of foe.models) m.y -= move;
      return ocOf(s, foe)(foe.models[0]);
    };
    expect([oc('Boyz', 2.3), oc('Boyz', 1.8), oc('Gretchin', 1.8)]).toEqual([2, 1, 1]);
  });
});

describe('who sees whom, who holds what', () => {
  it('Deadshot: hidden enemies are found 15" further away, the Vindicare itself is not easier to see', () => {
    const s = duel({ id: 'AoI', units: [['Vindicare Assassin', 1]] }), me = unitById(s, 'p0-x0'), foe = unitById(s, 'p1-x0');
    const both = () => [detectionRange(s, me.models[0], foe, foe.models[0]), detectionRange(s, foe.models[0], me, me.models[0])], [far, seen] = both();
    unitSelected(s, me, 'shoot');
    expect(useActByKey(s, me.id, 'Deadshot#0')).toBeNull();
    expect(both()).toEqual([far + 15, seen]);
  });

  it('Claimed for the Dark Gods: the objective is held with 5 when nobody stands on it', () => {
    const s = game({ id: 'QT', det: 'Lords of Dread', units: [['Knight Abominant', 1]] }, { id: 'ORK', units: [['Boyz', 10], ['Boyz', 10]] }), o = s.objectives[0];
    s.phase = 'movement'; put(s, 'p0-x0', o); updateControl(s);
    play(s, 'CLAIMED FOR THE DARK GODS', 'p0-x0');
    put(s, 'p0-x0', { x: 22, y: 56 });
    const foe = put(s, 'p1-x0', { x: o.x, y: o.y }), holds = (n: number) => { foe.models.forEach((m, i) => { m.dead = i >= n; }); updateControl(s); return o.controller; };
    expect([holds(2), holds(3)]).toEqual([0, 1]); // 2 Boyz have 4, 3 have 6
  });
});

it('Damaged as a Core ability of the card (24.39): an Ork Battlewagon has -1 to Hit at 6 Wounds or fewer', () => {
  const s = duel({ id: 'ORK', units: [['Battlewagon', 1]] }, { id: 'SM', units: [['Intercessor Squad', 5]] }), wagon = unitById(s, 'p0-x0').models[0];
  const at = (wounds: number) => { wagon.wounds = wounds; return gun(s, 'p0-x0', 'p1-x0').hitMod; };
  expect([at(7), at(6)]).toEqual([0, -1]);
});
