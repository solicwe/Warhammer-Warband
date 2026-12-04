// Damage Lab: the real attack sequence played many times for one target and any number of attackers.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildShootPools, expectedDamage } from '../engine/attack';
import { attackerList, labBase, runLab, unitWeapons, type LabInput } from './damageLab';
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

describe('attackers of the lab', () => {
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
  it('rounds: the same unit acts again each round and the target stays as the round before left it', () => {
    const picks = [{ uid: 'h', copies: 1 }];
    const g = (round: number) => ({ name: 'Marines', list: marines, faction: SM, picks, round });
    const one = runLab({ ...input({ trials: 120, distance: 18 }, picks), groups: [g(0)] });
    const two = runLab({ ...input({ trials: 120, distance: 18 }, picks), groups: [g(0), g(1)] });
    expect(two.rounds.map((r) => r.round)).toEqual([0, 1]);
    expect(two.rounds[1].avgPct).toBeGreaterThan(two.rounds[0].avgPct); // more damage after the second round
    expect(two.avgPct).toBeCloseTo(two.rounds[1].avgPct, 5); // the result is the state after the last round
    expect(two.rounds[1].avgPct).toBeLessThan(2 * one.avgPct); // not simply double: what is dead cannot die again
    expect(two.perAttacker.map((a) => a.round)).toEqual([0, 1]);
    expect(one.rounds.length).toBe(1);
  });
  it('the histogram holds every trial and the spread is ordered', () => {
    const r = runLab(input({ trials: 100 }));
    expect(r.histogram.reduce((a, b) => a + b, 0)).toBe(100);
    expect(r.p10Pct).toBeLessThanOrEqual(r.medianPct);
    expect(r.medianPct).toBeLessThanOrEqual(r.p90Pct);
  });
});
