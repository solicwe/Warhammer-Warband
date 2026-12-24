// An ability that comes with an item works for the models that carry it, tokens are used once each, and what a card
// prints under its weapons (places, masters, two Leaders, gods) holds in the list and on the table.
import { describe, expect, it } from 'vitest';
import { freeDiceNow, manualActs, useActByKey, useFreeDie, type FreeDie } from '../rules-engine/activations';
import { ocOf } from '../rules-engine/effects';
import { canBeObserver } from '../factions/tau';
import { attachOptions, buildUnits, embarkCheck, listPoints, validateList } from './army';
import { bestFightChoice, bestShootProfiles, buildFightPools, buildShootPools, finishAttack, killModel, shootingModes, startAttack, stepAttack } from './attack';
import { embarkUnit } from './game';
import { alive, unitById } from './state';
import { transportSpaceUsed } from './transport';
import { game, load, put, take } from './testGame';
import type { ArmyList, ArmyUnitEntry, GameState } from './types';

const at = (y: number) => ({ x: 22, y });
const pools = (s: GameState, a: string, t: string) => buildShootPools(s, a, t, { mode: shootingModes(s, unitById(s, a))[0] ?? 'normal' });
const guns = (s: GameState, a: string, t: string) => pools(s, a, t).pools.map((p) => p.weapon);
const fire = (s: GameState, a: string, t: string, weapon?: string) => {
  startAttack(s, 'shoot', a, t, pools(s, a, t).pools.filter((p) => !weapon || p.weapon === weapon));
  while (s.attack!.stage !== 'done') stepAttack(s);
  finishAttack(s);
};
const NONE = { wargear: [] }; // the plain card, not the loadout a new unit starts with
const list = (factionId: string, units: [string, number, Partial<ArmyUnitEntry>?][], detachments: string[] = []): ArmyList =>
  ({ name: 'x', factionId, battleSize: 'strike', detachments, units: units.map(([datasheet, models, more], i) => ({ uid: `x${i}`, datasheet, models, pts: 100, ...more })) });
const build = (id: string, ...units: [string, number, Partial<ArmyUnitEntry>?][]) => buildUnits(list(id, units), load(id), 0);
const faults = (l: ArmyList) => validateList(l, load(l.factionId), { points: 9999, dp: 3, unitLimit: 3, enhancements: 3 }).filter((x) => !/Warlord/.test(x));

describe('an item and its ability', () => {
  it('a Vexilla gives +1 OC to the unit that bought it, until its bearer dies', () => {
    const s = game({ id: 'AC', units: [['Custodian Wardens', 3, NONE], ['Custodian Wardens', 3, { wargear: [take('AC', 'Custodian Wardens', 'Vexilla')] }]] });
    const oc = (id: string) => ocOf(s, unitById(s, id))(alive(unitById(s, id))[0]);
    expect([oc('p0-x0'), oc('p0-x1')]).toEqual([2, 3]);
    const u = unitById(s, 'p0-x1');
    killModel(s, u, u.models.find((m) => m.gear?.includes('Vexilla'))!);
    expect(oc('p0-x1')).toBe(2);
  });

  it('a Storm Shield gives its bearer a 4+ invulnerable save, not the unit', () => {
    const [u] = build('SM', ['Thunderwolf Cavalry', 3, { wargear: [take('SM', 'Thunderwolf Cavalry', 'Storm Shield', 2)] }]);
    expect(u.models.map((m) => m.profile.InSv).sort()).toEqual([4, 4, null]);
  });

  it.each([[5, 1], [10, 2]])('Dire Avengers of %i: %i shrine token(s), on a Hit or a Wound roll', (models, tokens) => {
    const s = game({ id: 'AE', units: [['Dire Avengers', models]] }, { id: 'ORK', units: [['Boyz', 20]] });
    put(s, 'p0-x0', at(20)); put(s, 'p1-x0', at(34));
    s.phase = 'shooting';
    startAttack(s, 'shoot', 'p0-x0', 'p1-x0', pools(s, 'p0-x0', 'p1-x0').pools);
    const token = (stage: FreeDie['stage']) => freeDiceNow(s).find((x) => x.name === 'Aspect Shrine Token' && x.stage === stage);
    stepAttack(s);
    expect([token('hit'), token('wound')]).toEqual([expect.anything(), expect.anything()]);
    let used = 0;
    for (let f; (f = token('hit')); used++) expect(useFreeDie(s, f.key, used)).toBeNull();
    expect(used).toBe(tokens);
  });

  it('each Tome-skull is used once', () => {
    const s = game({ id: 'AoI', units: [['Inquisitorial Agents', 11, { wargear: [take('AoI', 'Inquisitorial Agents', 'Tome-skull', 2)] }]] }, { id: 'ORK', units: [['Boyz', 10], ['Gretchin', 10]] });
    put(s, 'p0-x0', at(20)); put(s, 'p1-x0', { x: 16, y: 25 }); put(s, 'p1-x1', { x: 28, y: 25 });
    const skull = () => manualActs(s, 0).find((a) => a.def.name === 'Tome-skull' && !a.why && a.targets.some((t) => t.id.startsWith('p1')));
    let n = 0;
    for (let a; (a = skull()) && n < 5; n++) expect(useActByKey(s, 'p0-x0', a.def.key, a.targets[0].id)).toBeNull();
    expect(n).toBe(2);
  });
});

describe('weapons a card holds back', () => {
  it('DS8 Support Turret: only once the unit has Remained Stationary', () => {
    const s = game({ id: 'TAU', units: [['Strike Team', 10, NONE]] });
    const u = put(s, 'p0-x0', at(20)); put(s, 'p1-x0', at(34));
    s.phase = 'shooting';
    u.move = 'normal'; u.lastStationaryTurn = undefined;
    expect(guns(s, u.id, 'p1-x0')).not.toContain('Support turret');
    expect([...pools(s, u.id, 'p1-x0').held!]).toEqual([['Support turret', 'Only after the unit Remained Stationary']]);
    u.move = 'stationary';
    expect(guns(s, u.id, 'p1-x0')).toContain('Support turret');
  });

  it('Powers of the C’tan: two a phase, none in the enemy turn', () => {
    const s = game({ id: 'NEC', units: [['Tesseract Vault', 1]] }, { id: 'ORK', units: [['Boyz', 20], ['Boyz', 20]] });
    const u = put(s, 'p0-x0', at(20)); put(s, 'p1-x0', { x: 14, y: 34 }); put(s, 'p1-x1', { x: 32, y: 34 });
    s.phase = 'shooting';
    const powers = () => guns(s, u.id, 'p1-x1').filter((n) => /Antimatter Meteor|Cosmic Fire|Time’s Arrow/.test(n));
    expect(powers()).toHaveLength(2);
    expect([...pools(s, u.id, 'p1-x1').held!.keys()]).toHaveLength(1); // the third, unless another is switched off
    fire(s, u.id, 'p1-x0', powers()[0]);
    expect(powers()).toHaveLength(1);
    fire(s, u.id, 'p1-x0', powers()[0]);
    expect(powers()).toEqual([]);
    u.weaponsFired = []; u.selectedToShoot = false;
    s.active = 1;
    expect(powers()).toEqual([]);
  });

  it('after a Fall Back only the Commander with the support system shoots, not the squad it leads', () => {
    const suit = 'Commander In Coldstar Battlesuit';
    const s = game({ id: 'TAU', units: [['Crisis Sunforge Battlesuits', 3], [suit, 1, { attachTo: 'x0', wargear: [{ ...take('TAU', suit, 'Battlesuit support system'), opt: 2 }] }]] });
    const u = put(s, 'p0-x0', at(20)); put(s, 'p1-x0', at(30));
    s.phase = 'shooting';
    u.move = 'fallback';
    const by = pools(s, u.id, 'p1-x0').pools.flatMap((p) => p.fromIds ?? []);
    expect([...new Set(by)].map((id) => u.models.find((m) => m.id === id)!.source)).toEqual([suit]);
  });

  it('a Droneport attacks every enemy it can see, each of them once', () => {
    const s = game({ id: 'TAU', units: [['Tidewall Droneport', 1]] }, { id: 'ORK', units: [['Boyz', 10], ['Boyz', 10]] });
    const u = put(s, 'p0-x0', at(20)); put(s, 'p1-x0', { x: 14, y: 32 }); put(s, 'p1-x1', { x: 30, y: 32 });
    s.phase = 'shooting';
    fire(s, u.id, 'p1-x0');
    expect(guns(s, u.id, 'p1-x0')).toEqual([]);
    expect(guns(s, u.id, 'p1-x1')).toEqual(['Drone defenders']);
    fire(s, u.id, 'p1-x1');
    expect(shootingModes(s, u)).toEqual([]);
  });

  it('an Observer must be eligible to shoot; a Marker drone observes after an Advance too', () => {
    const drone = { wargear: [take('TAU', 'Strike Team', 'Marker drone')] };
    const s = game({ id: 'TAU', units: [['Strike Team', 10, NONE], ['Strike Team', 10, drone]] });
    const a = put(s, 'p0-x0', at(20)), b = put(s, 'p0-x1', at(10)); put(s, 'p1-x0', at(40));
    s.phase = 'shooting';
    expect([a, b].map((u) => canBeObserver(s, u))).toEqual([true, true]);
    a.move = b.move = 'advance';
    expect([a, b].map((u) => canBeObserver(s, u))).toEqual([false, true]);
  });
});

describe('printed under the weapons', () => {
  it.each([['LoV', 'Grimnyr', 3, 'Grimnyr'], ['LoV', 'Brôkhyr Iron-master', 5, 'Brôkhyr Iron-master'], ['NEC', 'The Silent King', 3, 'Szarekh – EPIC HERO']])('%s %s: its escort goes with it', (id, unit, n, master) => {
    const s = game({ id, units: [[unit, n]] });
    const u = put(s, 'p0-x0', at(20));
    killModel(s, u, alive(u).find((m) => m.name !== master)!);
    expect(alive(u)).toHaveLength(n - 1);
    killModel(s, u, alive(u).find((m) => m.name === master)!);
    expect(alive(u)).toEqual([]);
  });

  it('a Crewed Platform stays until the last Guardian dies', () => {
    const s = game({ id: 'AE', units: [['Guardian Defenders', 11]] });
    const u = put(s, 'p0-x0', at(20)), crew = alive(u).filter((m) => m.name !== 'Heavy Weapon Platform');
    crew.slice(1).forEach((m) => killModel(s, u, m));
    expect(alive(u)).toHaveLength(2);
    killModel(s, u, crew[0]);
    expect(alive(u)).toEqual([]);
  });

  it.each([
    ['AM', 'Cadian Heavy Weapons Squad', 3, 'Chimera', 6], ['AM', 'Krieg Heavy Weapons Squad', 4, 'Chimera', 7], ['LoV', 'Grimnyr', 3, 'Hekaton Land Fortress', 1],
    ['LoV', 'Brôkhyr Iron-master', 5, 'Hekaton Land Fortress', 2], ['ORK', 'Gretchin', 10, 'Trukk', 5], ['SM', 'Chaplain Grimaldus', 4, 'Rhino', 1], ['AoI', 'Aquila Kill Team', 10, 'Imperial Rhino', 12],
  ] as const)('%s %s of %i takes the same room in a %s in the list and in the battle: %i', (id, unit, n, transport, room) => {
    const l = list(id, [[unit, n], [transport, 1]]);
    const s = game({ id, units: [[unit, n], [transport, 1]] }), t = put(s, 'p0-x1', at(20));
    embarkUnit(s, unitById(s, 'p0-x0'), t, true);
    expect([embarkCheck(l, load(id), 'x0', 'x1').need, transportSpaceUsed(s, t)]).toEqual([room, room]);
  });

  it('Tidewall Shieldline: the defence platform is a 20 point item, 15 Wounds and room for 22', () => {
    const on = { wargear: [take('TAU', 'Tidewall Shieldline', 'Tidewall defence platform')], pts: 85, wargearPts: 20 };
    const [bare, deck] = build('TAU', ['Tidewall Shieldline', 1], ['Tidewall Shieldline', 1, on]);
    expect([bare, deck].map((u) => [u.models.length, u.models[0].profile.W, u.transport!.capacity])).toEqual([[1, 10, 11], [1, 15, 22]]);
    const l = list('TAU', [['Tidewall Shieldline', 1, on]]);
    expect([listPoints(l, load('TAU')), faults(l)]).toEqual([105, []]);
  });

  it('two Leaders only where the card allows them', () => {
    const led = (id: string, body: [string, number], ...leaders: [string, number][]) => faults(list(id, [body, ...leaders.map(([n, k]): [string, number, Partial<ArmyUnitEntry>] => [n, k, { attachTo: 'x0' }])]));
    expect(led('AM', ['Cadian Shock Troops', 10], ['Cadian Command Squad', 5], ['Commissar', 1])).toEqual([]);
    expect(led('AM', ['Cadian Shock Troops', 10], ['Cadian Command Squad', 5], ['Cadian Command Squad', 5])).toEqual([expect.stringMatching(/only one Command Squad/)]);
    expect(led('TAU', ['Kroot Carnivores', 20], ['Kroot War Shaper', 1], ['Kroot Flesh Shaper', 1])).toEqual([]);
    expect(led('TAU', ['Kroot Carnivores', 20], ['Kroot War Shaper', 1], ['Kroot War Shaper', 1])).toEqual([expect.stringMatching(/two different Leaders/)]);
    expect(led('TAU', ['Kroot Carnivores', 10], ['Kroot War Shaper', 1], ['Kroot Flesh Shaper', 1])).toEqual([expect.stringMatching(/only one Leader/)]);
  });

  it('Cryptothralls join a squad that a Cryptek leads, one retinue a squad, and keep that Cryptek alive on 4+', () => {
    const units: [string, number, Partial<ArmyUnitEntry>?][] = [['Necron Warriors', 10], ['Chronomancer', 1, { attachTo: 'x0' }], ['Cryptothralls', 2], ['Canoptek Tomb Crawlers', 2], ['Immortals', 5]];
    const l = list('NEC', units), may = (i: number) => attachOptions(l, load('NEC'), l.units[i]).map((u) => u.uid);
    expect([may(2), may(3)]).toEqual([['x0'], ['x0']]);
    l.units[2].attachTo = 'x0';
    expect([may(3), faults(l)]).toEqual([[], []]);
    l.units[2].attachTo = 'x4';
    expect(faults(l)).toEqual([expect.stringMatching(/a Cryptek leads/)]);
    const s = game({ id: 'NEC', units: units.map(([n, k, m], i) => [n, k, i === 2 ? { attachTo: 'x0' } : m]) }), u = put(s, 'p0-x0', at(20));
    expect(alive(u).filter((m) => m.isBodyguard)).toHaveLength(12);
    expect(u.sources).toContain('Cryptothralls');
  });

  it('a Hunter mode attacks Monsters and Vehicles only, whatever was picked', () => {
    const s = game({ id: 'ORK', units: [['Tankbustas', 6, NONE], ['Beast Snagga Boyz', 10, NONE]] }, { id: 'SM', units: [['Intercessor Squad', 5], ['Rhino', 1]] });
    const all = { 'Busta Rokkit Launcha': 1, Choppa: 1 }, MARINES = 'p1-x0', RHINO = 'p1-x1';
    const modes = (r: { pools: { weapon: string; profile: { name: string } }[] }) => [...new Set(r.pools.filter((p) => p.weapon in all).map((p) => p.profile.name))];
    put(s, 'p0-x0', at(20)); put(s, MARINES, { x: 14, y: 25 }); put(s, RHINO, { x: 26, y: 26 });
    const mode = shootingModes(s, unitById(s, 'p0-x0'))[0] ?? 'normal';
    const shot = (t: string, profile: Record<string, number>) => modes(buildShootPools(s, 'p0-x0', t, { mode, profile }));
    expect([shot(MARINES, all), shot(RHINO, all), shot(RHINO, {})]).toEqual([['Standard'], ['Hunter'], ['Standard']]);
    expect([MARINES, RHINO].map((t) => bestShootProfiles(s, 'p0-x0', t, { mode })['Busta Rokkit Launcha'])).toEqual([0, 1]);
    put(s, 'p0-x0', at(50)); put(s, 'p0-x1', at(20));
    for (const [t, far, name, i] of [[MARINES, RHINO, 'Standard', 0], [RHINO, MARINES, 'Hunter', 1]] as const) {
      put(s, far, { x: 4, y: 40 }); put(s, t, at(24));
      expect(modes(buildFightPools(s, 'p0-x1', t, { profile: all }))).toEqual([name]);
      expect(bestFightChoice(s, 'p0-x1', t).profile.Choppa).toBe(i);
    }
  });

  it('a Soul Grinder carries the weapon of the god it serves', () => {
    const extra = (mark?: string) => { const [u] = build('CD', ['Soul Grinder', 1, { mark }]); return [u.models[0].weapons.at(-1)!.name, u.keywords.filter((k) => /KHORNE|NURGLE|SLAANESH|TZEENTCH/.test(k)).join()]; };
    expect([undefined, 'KHORNE', 'TZEENTCH', 'SLAANESH'].map(extra)).toEqual([['Phlegm bombardment', 'NURGLE'], ['Torrent of burning blood', 'KHORNE'], ['Warp gaze', 'TZEENTCH'], ['Scream of despair', 'SLAANESH']]);
  });
});
