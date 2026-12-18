// Damage Lab: the real attack sequence played many times for one target and any number of attackers.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildShootPools, expectedDamage } from '../engine/attack';
import { defaultWargear, pointsOptions } from '../engine/army';
import { attackerList, labBase, runLab, unitWeapons, type LabInput, type LabRules } from './damageLab';
import { pressableActs, useAct } from '../rules-engine/activations';
import { unitById } from '../engine/state';
import type { ArmyList, FactionData } from '../engine/types';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
const SM = load('SM'), TS = load('TS'), ORK = load('ORK');
const marines: ArmyList = { name: 'SM', factionId: 'SM', battleSize: 'strike-force', detachments: ['Gladius Task Force'], units: [
  { uid: 'h', datasheet: 'Hellblaster Squad', models: 10, pts: 220 },
  { uid: 'i', datasheet: 'Intercessor Squad', models: 10, pts: 160 },
  { uid: 'c', datasheet: 'Captain', models: 1, pts: 80, attachTo: 'i', warlord: true },
  { uid: 'a', datasheet: 'Assault Intercessor Squad', models: 10, pts: 140 },
] };
const sons: ArmyList = { name: 'TS', factionId: 'TS', battleSize: 'strike-force', detachments: ['Warpforged Cabal'], units: [{ uid: 'r', datasheet: 'Rubric Marines', models: 10, pts: 190 }] };

const input = (over: Partial<LabInput> = {}, picks = [{ uid: 'i', copies: 1 }]): LabInput => ({
  groups: [{ name: 'Marines', list: marines, faction: SM, picks }], target: { list: sons, faction: TS, uid: 'r' },
  mode: 'shoot', distance: 24, cover: false, stationary: true, stratagems: false, trials: 150, ...over,
});

describe('a Leader gives its unit Lethal Hits', () => {
  it('Galvanic Field: a Tech-priest Manipulus (the Imperial Knights\' and the Mechanicus\' copy) gives the Skitarii it leads [LETHAL HITS]', () => {
    for (const fid of ['AdM', 'QI']) {
      const F = load(fid);
      const body = F.datasheets.find((d) => d.name === 'Skitarii Rangers')!;
      const run = (leader: boolean) => {
        const units = [{ uid: 'b', datasheet: 'Skitarii Rangers', models: 10, pts: 80 }, ...(leader ? [{ uid: 'l', datasheet: 'Tech-priest Manipulus', models: 1, pts: 60, attachTo: 'b' }] : [])];
        const list: ArmyList = { name: 'A', factionId: fid, battleSize: 'strike-force', detachments: [], units } as ArmyList;
        const base = labBase({ ...input({ distance: 6 }), groups: [{ name: 'A', list, faction: F, picks: [{ uid: 'b', copies: 1 }] }] });
        const g = base.groups[0];
        return buildShootPools(g.s, g.attackers[0].id, base.targetId, { mode: 'normal' } as never).pools.filter((p) => !/arc pistol|arc rifle/i.test('') && body.weapons.some((w) => w.name === p.weapon));
      };
      expect(run(false).every((p) => !p.lethal), fid).toBe(true);
      const withLeader = run(true);
      expect(withLeader.length, fid).toBeGreaterThan(0);
      expect(withLeader.every((p) => p.lethal), fid).toBe(true);
    }
  });
});

describe('extras added by hand', () => {
  it('+1 to hit and +1 to wound raise the damage, Feel No Pain on the target lowers it', () => {
    const run = (extras?: LabInput['extras']) => runLab({ ...input({ trials: 250, distance: 12 }), ...(extras ? { extras } : {}) }).avgPct;
    const none = run();
    expect(run({ attack: ['hit+1', 'wound+1'], defend: [] })).toBeGreaterThan(none + 2);
    expect(run({ attack: [], defend: ['fnp4'] })).toBeLessThan(none - 2);
  });
});

describe('stratagems picked one by one', () => {
  it('lists the attack stratagems of the roster, and a ticked one is played and raises the damage', () => {
    const tac: ArmyList = { ...marines, detachments: ['Tacticus Attack Force'] };
    const base = labBase({ ...input({ distance: 12 }), groups: [{ name: 'Marines', list: tac, faction: SM, picks: [{ uid: 'i', copies: 1 }] }] });
    const list = base.groups[0].attackers[0].stratagems;
    expect(list.length).toBeGreaterThan(0);
    expect(base.groups[0].s.players[0].cp).toBe(0); // the points are only lent for the listing
    const run = (use?: string[]) => runLab({ ...input({ trials: 250, distance: 12 }), groups: [{ name: 'Marines', list: tac, faction: SM, picks: [{ uid: 'i', copies: 1 }], ...(use ? { fire: { i: { use } } } : {}) }] }).avgPct;
    const none = run();
    const gains = list.map((x) => run([x.key]) - none);
    expect(Math.max(...gains)).toBeGreaterThan(5); // Relentless Assault, first option: +10 points of the target's wounds measured
  });
});

describe('attackers of the lab', () => {
  it('what is not ticked does not count: a weapon switched off adds nothing, and no ability is used unless ticked', () => {
    const ws = unitWeapons(marines, SM, 'i').filter((w) => !w.melee).map((w) => w.name);
    const keep = ws[0];
    const r = runLab({ ...input({ trials: 40, distance: 12 }), groups: [{ name: 'Marines', list: marines, faction: SM, picks: [{ uid: 'i', copies: 1 }], fire: { i: { off: ws.filter((n) => n !== keep) } } }] });
    const fired = r.perAttacker.flatMap((a) => a.weapons).filter((w) => w.avgPct > 0).map((w) => w.name);
    expect(fired.every((n) => n === keep || n.startsWith(`${keep} (`))).toBe(true);
    // the Sorcerer's once-per-battle Twisted Sorceries: left unticked, the bot does not press it for the player
    const cabal: ArmyList = { name: 'TS', factionId: 'TS', battleSize: 'strike-force', detachments: ['Warpforged Cabal'], units: [{ uid: 'o', datasheet: 'Sorcerer', models: 1, pts: 100 }] };
    const run = () => runLab({ ...input({ distance: 12, trials: 60 }), groups: [{ name: 'TS', list: cabal, faction: TS, picks: [{ uid: 'o', copies: 1 }], rules: { off: true } }], target: { list: marines, faction: SM, uid: 'i' } });
    const base = labBase({ ...input({ distance: 12 }), groups: [{ name: 'TS', list: cabal, faction: TS, picks: [{ uid: 'o', copies: 1 }] }] });
    const key = base.groups[0].attackers[0].acts.find((a) => a.name.startsWith('Twisted Sorceries') && !a.fight)!.key;
    const ticked = runLab({ ...input({ distance: 12, trials: 60 }), groups: [{ name: 'TS', list: cabal, faction: TS, picks: [{ uid: 'o', copies: 1 }], fire: { o: { use: [key] } }, rules: { off: true } }], target: { list: marines, faction: SM, uid: 'i' } });
    expect(ticked.avgPct).toBeGreaterThan(run().avgPct * 1.5);
  });
  it('a unit comes with its joined Leader, copies get their own ids and only one Warlord is kept', () => {
    const { list, roots } = attackerList(marines, [{ uid: 'i', copies: 3 }]);
    expect(list.units.length).toBe(6); // 3 x (squad + Captain)
    expect(new Set(list.units.map((u) => u.uid)).size).toBe(6);
    expect(list.units.filter((u) => u.warlord).length).toBe(1);
    expect(roots.map((r) => r.copy)).toEqual([1, 2, 3]);
    for (const u of list.units.filter((x) => x.datasheet === 'Captain')) expect(list.units.some((x) => x.uid === u.attachTo)).toBe(true);
  });
  it('units set to Reserves or a transport are on the table, ready to shoot', () => {
    const l: ArmyList = { ...marines, units: [{ ...marines.units[1], reserve: 'deepstrike' }] };
    const { groups } = labBase(input({ groups: [{ name: 'Marines', list: l, faction: SM, picks: [{ uid: 'i', copies: 1 }] }] }));
    expect(groups[0].s.units.find((u) => u.id === groups[0].attackers[0].id)!.status).toBe('board');
  });
});

describe('damage lab numbers', () => {
  it('agree with the expected damage of the attack pools (Orks: no army rule that is on by itself)', () => {
    const orks: ArmyList = { name: 'ORK', factionId: 'ORK', battleSize: 'strike-force', detachments: [], units: [{ uid: 'b', datasheet: 'Boyz', models: 20, pts: 160 }] };
    const inp: LabInput = { ...input({ trials: 300, distance: 12 }), groups: [{ name: 'Orks', list: orks, faction: ORK, picks: [{ uid: 'b', copies: 1 }] }] };
    const r = runLab(inp);
    const base = labBase(inp).groups[0];
    const T = base.s.units.find((u) => u.owner === 1)!;
    const exp = base.attackers.reduce((a, at) => a + buildShootPools(base.s, at.id, T.id, { mode: 'normal' }).pools.reduce((b, p) => b + expectedDamage(base.s, p, T).models, 0), 0);
    expect(exp).toBeGreaterThan(0.3);
    // the formula leaves out Feel No Pain and the leftover damage of a wound that does not kill: the lab is within 30% of it
    expect(r.avgKilled).toBeGreaterThan(exp * 0.7);
    expect(r.avgKilled).toBeLessThan(exp * 1.3);
    expect(r.pWipe).toBe(0);
  });
  it('an army rule that picks its own target (Oath of Moment) shows in the lab: Marines beat the plain formula', () => {
    const r = runLab(input({ trials: 200 }));
    const base = labBase(input()).groups[0];
    const T = base.s.units.find((u) => u.owner === 1)!;
    const exp = base.attackers.reduce((a, at) => a + buildShootPools(base.s, at.id, T.id, { mode: 'normal' }).pools.reduce((b, p) => b + expectedDamage(base.s, p, T).models, 0), 0);
    expect(r.avgKilled).toBeGreaterThan(exp * 0.9);
  });
  it('the same input gives the same result', () => {
    expect(runLab(input({ trials: 40 })).avgPct).toBe(runLab(input({ trials: 40 })).avgPct);
  });
  it('more attackers do more, and cover takes some away', () => {
    const one = runLab(input({ trials: 150 }));
    const three = runLab(input({ trials: 150 }, [{ uid: 'i', copies: 3 }]));
    expect(three.avgPct).toBeGreaterThan(one.avgPct * 1.8);
    const covered = runLab(input({ trials: 150, cover: true }));
    expect(covered.avgPct).toBeLessThan(one.avgPct);
    expect(three.perAttacker.map((a) => a.copies)).toEqual([3]);
  });
  it('a charge fights with the melee weapons: Assault Intercessors hurt in melee, Hellblasters hardly', () => {
    const fists = runLab(input({ mode: 'charge', trials: 80 }, [{ uid: 'a', copies: 1 }]));
    const guns = runLab(input({ mode: 'charge', trials: 80 }, [{ uid: 'h', copies: 1 }]));
    expect(fists.avgPct).toBeGreaterThan(guns.avgPct);
    expect(fists.avgPct).toBeGreaterThan(5);
  });
  it('stratagems on: the bot spends the attackers\' Command points on the stratagems that add damage', () => {
    const picks = [{ uid: 'i', copies: 1 }, { uid: 'h', copies: 1 }];
    const off = runLab(input({ trials: 120, distance: 18, stratagems: false }, picks));
    const on = runLab(input({ trials: 120, distance: 18, stratagems: true }, picks));
    expect(on.avgPct).toBeGreaterThan(off.avgPct);
  });
  it('attackers from two rosters (even two factions) hit the same target, each by its own rules', () => {
    const orks: ArmyList = { name: 'ORK', factionId: 'ORK', battleSize: 'strike-force', detachments: [], units: [{ uid: 'b', datasheet: 'Boyz', models: 10, pts: 80 }] };
    const ints = runLab(input({ trials: 100, distance: 12 }));
    const boyz = runLab({ ...input({ trials: 100, distance: 12 }), groups: [{ name: 'Orks', list: orks, faction: ORK, picks: [{ uid: 'b', copies: 1 }] }] });
    const both = runLab({ ...input({ trials: 100, distance: 12 }), groups: [
      { name: 'Marines', list: marines, faction: SM, picks: [{ uid: 'i', copies: 1 }] },
      { name: 'Orks', list: orks, faction: ORK, picks: [{ uid: 'b', copies: 1 }] },
    ] });
    expect(both.avgPct).toBeGreaterThan(Math.max(ints.avgPct, boyz.avgPct));
    expect(both.avgPct).toBeLessThanOrEqual(ints.avgPct + boyz.avgPct + 0.01); // never more than the two alone: what one takes the other finds gone
    expect(both.perAttacker.map((a) => a.army)).toEqual(['Marines', 'Orks']);
  });
  it('an Enhancement put on a Leader counts in the fight (against a target with no invulnerable save: AP -2 becomes -3)', () => {
    const withEnh: ArmyList = { ...marines, units: marines.units.map((u) => (u.uid === 'c' ? { ...u, enhancement: 'Laurels of Triumph', enhancementPts: 20 } : u)) };
    const run = (list: ArmyList) => runLab({ ...input({ mode: 'charge', trials: 150 }), groups: [{ name: 'Marines', list, faction: SM, picks: [{ uid: 'i', copies: 1 }] }], target: { list: marines, faction: SM, uid: 'a' } });
    expect(run(withEnh).avgPct).toBeGreaterThan(run(marines).avgPct);
  });
  it('shows what each weapon took off the target, and a weapon turned off does not fire', () => {
    const picks = [{ uid: 'h', copies: 1 }];
    const all = runLab(input({ trials: 100, distance: 18 }, picks));
    const weapons = all.perAttacker[0].weapons;
    expect(weapons.length).toBeGreaterThanOrEqual(1);
    // what the weapons took adds up to what the unit took
    expect(weapons.reduce((a, w) => a + w.avgPct, 0)).toBeCloseTo(all.perAttacker[0].avgPct, 5);
    const off = runLab({ ...input({ trials: 100, distance: 18 }, picks), groups: [{ name: 'Marines', list: marines, faction: SM, picks, fire: { h: { off: weapons.map((w) => w.name.replace(/ \(.*\)$/, '')) } } }] });
    expect(off.avgPct).toBe(0);
  });
  it('a weapon set to another profile fires that profile, and a chosen melee weapon is the one that fights', () => {
    const picks = [{ uid: 'h', copies: 1 }];
    const sc = runLab({ ...input({ trials: 60, distance: 18 }, picks), groups: [{ name: 'Marines', list: marines, faction: SM, picks, fire: { h: { profile: { 'Plasma Incinerator': 1 } } } }] });
    expect(sc.perAttacker[0].weapons.some((w) => /supercharge/i.test(w.name))).toBe(true);
    const cap = [{ uid: 'i', copies: 1 }];
    const fist = runLab({ ...input({ mode: 'charge', trials: 60 }, cap), groups: [{ name: 'Marines', list: marines, faction: SM, picks: cap, fire: { i: { melee: 'Power Fist' } } }] });
    expect(fist.perAttacker[0].weapons.some((w) => w.name === 'Power Fist')).toBe(true);
    expect(unitWeapons(marines, SM, 'i').filter((w) => w.melee).map((w) => w.name)).toEqual(expect.arrayContaining(['Power Fist', 'Master-crafted Power Weapon']));
  });
  it('an Aura that needs a Psyker near (Sekhetar Cohort) works: a Psyker that only supports adds its +1 WS to the Robots', () => {
    const cohort: ArmyList = { name: 'TS', factionId: 'TS', battleSize: 'strike-force', detachments: ['Sekhetar Cohort'], units: [
      { uid: 'k', datasheet: 'Sekhetar Robots', models: 4, pts: 175 },
      { uid: 's', datasheet: 'Sorcerer', models: 1, pts: 100 },
    ] };
    const run = (picks: { uid: string; copies: number }[]) => runLab({ ...input({ mode: 'charge', trials: 150 }), groups: [{ name: 'TS', list: cohort, faction: TS, picks, fire: { s: { support: true } } }], target: { list: marines, faction: SM, uid: 'a' } });
    const alone = run([{ uid: 'k', copies: 1 }]);
    const withPsyker = run([{ uid: 'k', copies: 1 }, { uid: 's', copies: 1 }]);
    expect(withPsyker.avgPct).toBeGreaterThan(alone.avgPct + 3);
    expect(withPsyker.perAttacker.find((a) => a.name === 'Sorcerer')!.avgPct).toBe(0); // it supports: it does not attack
    // two detachments at once (2 + 1 DP): the Aura of the second still runs
    const two = { ...cohort, detachments: ['Warpforged Cabal', 'Sekhetar Cohort'] };
    const runTwo = (picks: { uid: string; copies: number }[]) => runLab({ ...input({ mode: 'charge', trials: 150 }), groups: [{ name: 'TS', list: two, faction: TS, picks, fire: { s: { support: true } } }], target: { list: marines, faction: SM, uid: 'a' } });
    expect(runTwo([{ uid: 'k', copies: 1 }, { uid: 's', copies: 1 }]).avgPct).toBeGreaterThan(runTwo([{ uid: 'k', copies: 1 }]).avgPct + 3);
  });
  it('Thousand Sons Rituals can be picked: Doombolt adds damage and its share shows as its own line, none picked equals the army rules off', () => {
    const cabal: ArmyList = { name: 'TS', factionId: 'TS', battleSize: 'strike-force', detachments: ['Warpforged Cabal'], units: [
      { uid: 'r', datasheet: 'Rubric Marines', models: 10, pts: 190 }, { uid: 'a', datasheet: 'Ahriman', models: 1, pts: 100 },
    ] };
    const run = (rules?: LabRules) => runLab({ ...input({ trials: 150, distance: 18 }), groups: [{ name: 'TS', list: cabal, faction: TS, picks: [{ uid: 'r', copies: 1 }, { uid: 'a', copies: 1 }], rules }], target: { list: marines, faction: SM, uid: 'i' } });
    const none = run({ rituals: [] });
    expect(none.avgPct).toBeCloseTo(run({ off: true }).avgPct, 5);
    const bolt = run({ rituals: ['doombolt'] });
    expect(bolt.avgPct).toBeGreaterThan(none.avgPct + 2);
    const line = bolt.perAttacker.flatMap((a) => a.weapons).find((w) => w.name === 'Doombolt (Ritual)');
    expect(line!.avgPct).toBeGreaterThan(1);
    // Destiny's Ruin helps the guns instead of hurting by itself
    const ruin = run({ rituals: ['destinys-ruin'] });
    expect(ruin.avgPct).toBeGreaterThan(none.avgPct);
    // Full: the stronger result (Doombolt D3+3 instead of D3), and no dice: it always manifests
    const full = run({ rituals: ['doombolt'], full: true });
    expect(full.avgPct).toBeGreaterThan(bolt.avgPct + 3);
    // nothing ticked, nothing cast (owner, 6 Dec 2026: what is not ticked does not count)
    expect(run().avgPct).toBeCloseTo(none.avgPct, 5);
    expect(labBase(input({ groups: [{ name: 'TS', list: cabal, faction: TS, picks: [{ uid: 'a', copies: 1 }] }] })).groups[0].rules.rituals.map((r) => r.id)).toEqual(expect.arrayContaining(['doombolt', 'twist-of-fate', 'destinys-ruin']));
  });
  it('an ability can be pressed for the test: a Sorcerer\'s once-per-battle Twisted Sorceries adds +3 S and +3 A to its psychic weapon', () => {
    const cabal: ArmyList = { name: 'TS', factionId: 'TS', battleSize: 'strike-force', detachments: ['Warpforged Cabal'], units: [{ uid: 'o', datasheet: 'Sorcerer', models: 1, pts: 100 }] };
    const base = labBase({ ...input({ distance: 12 }), groups: [{ name: 'TS', list: cabal, faction: TS, picks: [{ uid: 'o', copies: 1 }] }] });
    const acts = base.groups[0].attackers[0].acts;
    const key = acts.find((a) => a.name.startsWith('Twisted Sorceries') && !a.fight)!.key;
    expect(acts.find((a) => a.key === key)!.limit).toBe('battle');
    const run = (use?: string[]) => runLab({ ...input({ distance: 12, trials: 200 }), groups: [{ name: 'TS', list: cabal, faction: TS, picks: [{ uid: 'o', copies: 1 }], fire: use ? { o: { use } } : undefined, rules: { off: true } }], target: { list: marines, faction: SM, uid: 'i' } });
    expect(run([key]).avgPct).toBeGreaterThan(run().avgPct * 1.5);
  });
  it('several armies attack with every ability pressed: no crash, and no listed ability fails on its conditions on this table', () => {
    const cabal: ArmyList = { name: 'TS', factionId: 'TS', battleSize: 'strike-force', detachments: ['Warpforged Cabal'], units: [{ uid: 'o', datasheet: 'Sorcerer', models: 1, pts: 100 }, { uid: 'r', datasheet: 'Rubric Marines', models: 10, pts: 190 }] };
    const orks: ArmyList = { name: 'ORK', factionId: 'ORK', battleSize: 'strike-force', detachments: [], units: [{ uid: 'b', datasheet: 'Boyz', models: 20, pts: 160 }] };
    const groups = [
      { name: 'Marines', list: marines, faction: SM, picks: [{ uid: 'i', copies: 1 }, { uid: 'h', copies: 1 }] },
      { name: 'Sons', list: cabal, faction: TS, picks: [{ uid: 'o', copies: 1 }, { uid: 'r', copies: 1 }] },
    ];
    const target = { list: orks, faction: ORK, uid: 'b' };
    const base = labBase({ ...input({ distance: 12 }), groups, target });
    const pressed = groups.map((g, gi) => ({ ...g, fire: Object.fromEntries(base.groups[gi].attackers.map((a, i) => [g.picks[i].uid, { use: a.acts.map((x) => x.key) }])) }));
    const r = runLab({ ...input({ distance: 12, trials: 60 }), groups: pressed, target });
    expect(Number.isFinite(r.avgPct)).toBe(true);
    expect(r.perAttacker.length).toBe(4);
    for (const g of base.groups) for (const a of g.attackers) for (const act of a.acts.filter((x) => !x.fight)) {
      const def = pressableActs(g.s, unitById(g.s, a.id)).find((d) => d.key === act.key)!;
      expect(useAct(structuredClone(g.s), def)).not.toBe('Conditions not met');
    }
  });
  it('army rules of any faction run: WAAAGH! is called for the Orks (and helps an Ork target), a doctrine can be picked, Orders are issued', () => {
    const orks: ArmyList = { name: 'ORK', factionId: 'ORK', battleSize: 'strike-force', detachments: [], units: [{ uid: 'b', datasheet: 'Boyz', models: 20, pts: 160 }] };
    const base = labBase({ ...input({ distance: 12 }), groups: [{ name: 'Orks', list: orks, faction: ORK, picks: [{ uid: 'b', copies: 1 }] }] });
    expect(base.groups[0].rules.log.join(' ')).toMatch(/WAAAGH/);
    const shoot = (rules?: LabRules) => runLab({ ...input({ trials: 250, distance: 12 }), target: { list: orks, faction: ORK, uid: 'b', rules } });
    expect(shoot().avgPct).toBeLessThan(shoot({ off: true }).avgPct - 2); // the riled Orks have a 5+ invulnerable save
    const picked = labBase(input({ groups: [{ name: 'Marines', list: marines, faction: SM, picks: [{ uid: 'i', copies: 1 }], rules: { picks: { 'Combat Doctrines': ['devastator'] } } }] }));
    expect(picked.groups[0].rules.log.join(' ')).toMatch(/Devastator/);
    // Combat Doctrines are offered although most of their options only move: some abilities depend on the doctrine (owner, 8 Dec 2026)
    expect(picked.groups[0].rules.choices.map((c) => c.rule)).toContain('Combat Doctrines');
    const mech: ArmyList = { name: 'AdM', factionId: 'AdM', battleSize: 'strike-force', detachments: [], units: [{ uid: 's', datasheet: 'Skitarii Rangers', models: 10, pts: 80 }] };
    const adm = labBase({ ...input(), groups: [{ name: 'AdM', list: mech, faction: load('AdM'), picks: [{ uid: 's', copies: 1 }] }] });
    expect(adm.groups[0].rules.choices.map((c) => c.rule)).toContain('Doctrina Imperatives');
  });
  it('every faction plays its army rules in the lab without a crash', () => {
    for (const id of ['AM', 'AdM', 'CSM', 'DG', 'EC', 'NEC', 'TYR', 'AE', 'CD', 'QI', 'TAU', 'WE']) {
      const f = load(id);
      const d = f.datasheets.find((x) => pointsOptions(x)[0] && x.models.length > 0 && !/aircraft|titan/i.test(x.keywords.join(' ')))!;
      const o = pointsOptions(d)[0];
      const list: ArmyList = { name: id, factionId: id, battleSize: 'strike-force', detachments: [f.detachments[0]?.name].filter(Boolean) as string[], units: [defaultWargear(d, { uid: 'u', datasheet: d.name, models: o.models, pts: o.pts })] };
      const r = runLab({ ...input({ trials: 6, mode: 'both', distance: 12 }), groups: [{ name: id, list, faction: f, picks: [{ uid: 'u', copies: 1 }] }] });
      expect(r.trials, id).toBe(6);
    }
  });
  it('the spread is ordered', () => {
    const r = runLab(input({ trials: 100 }));
    expect(r.trials).toBe(100);
    expect(r.p10Pct).toBeLessThanOrEqual(r.medianPct);
    expect(r.medianPct).toBeLessThanOrEqual(r.p90Pct);
  });
});

// owner, 9 Dec 2026: "choose between re-rolling to pass and the Detachment's stratagems"
describe('Command Re-roll and the Detachment stratagems are separate switches', () => {
  it('Command Re-roll alone adds damage (hazard and damage rolls re-rolled), and the result says how big the dice luck is', () => {
    const list: ArmyList = { name: 'SM', factionId: 'SM', battleSize: 'strike-force', detachments: ['Gladius Task Force'], units: [{ uid: 'e', datasheet: 'Eradicator Squad with Melta Rifles', models: 3, pts: 110 }, { uid: 'h', datasheet: 'Hellblaster Squad', models: 10, pts: 220 }] };
    const run = (rerolls: boolean) => runLab({ ...input({ mode: 'both', distance: 9, trials: 120 }), groups: [{ name: 'A', list, faction: SM, picks: [{ uid: 'e', copies: 1 }, { uid: 'h', copies: 1 }] }], rerolls });
    const off = run(false), on = run(true);
    expect(on.avgPct).toBeGreaterThan(off.avgPct);
    expect(off.margin).toBeGreaterThan(0);
    expect(off.margin).toBeLessThan(5);
  });
});

describe('Stand still gives Heavy', () => {
  it('a unit that did not stand still shoots its Heavy weapons without +1 to hit', () => {
    const hit = (stationary: boolean) => {
      const base = labBase(input({ stationary }));
      const g = base.groups[0];
      return buildShootPools(g.s, g.attackers[0].id, base.targetId, { mode: 'normal' } as never).pools.map((p) => p.hitMod);
    };
    expect(hit(true).some((m) => m > 0)).toBe(true);
    expect(hit(false).every((m) => m <= 0)).toBe(true);
  });
});

describe('a rule that marks an enemy unit', () => {
  const CSM = load('CSM');
  const csm = (det: string[]): ArmyList => ({ name: 'CSM', factionId: 'CSM', battleSize: 'strike-force', detachments: det, units: [{ uid: 'l', datasheet: 'Legionaries', models: 10, pts: 190 }] } as ArmyList);
  const run = (det: string[], rules?: LabRules) => ({ ...input({ mode: 'charge', trials: 300, distance: 12 }), groups: [{ name: 'C', list: csm(det), faction: CSM, picks: [{ uid: 'l', copies: 1 }], ...(rules ? { rules } : {}) }] }) as LabInput;
  it('Veterans of the Long War (Focus of Hatred) is listed, re-rolls hits against the target, and switches off with the army rules', () => {
    expect(labBase(run(['Veterans of the Long War'])).groups[0].rules?.mark?.name).toBe('Focus of Hatred');
    expect(labBase(run([])).groups[0].rules?.mark ?? null).toBeNull();
    const on = runLab(run(['Veterans of the Long War'])).avgPct, off = runLab(run(['Veterans of the Long War'], { off: true })).avgPct;
    expect(on).toBeGreaterThan(off + 5);
  });
});
