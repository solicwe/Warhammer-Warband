// Damage Lab: the real attack sequence played many times for one target and any number of attackers.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildShootPools, expectedDamage } from '../engine/attack';
import { attackerList, labState, runLab, type LabInput } from './damageLab';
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
  attackers: { list: marines, faction: SM, picks }, target: { list: sons, faction: TS, uid: 'r' },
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
    const { s, attackers } = labState(input({ attackers: { list: l, faction: SM, picks: [{ uid: 'i', copies: 1 }] } }));
    expect(s.units.find((u) => u.id === attackers[0].id)!.status).toBe('board');
  });
});

describe('damage lab numbers', () => {
  it('agree with the expected damage of the attack pools (Orks: no army rule that is on by itself)', () => {
    const orks: ArmyList = { name: 'ORK', factionId: 'ORK', battleSize: 'strike-force', detachments: [], units: [{ uid: 'b', datasheet: 'Boyz', models: 20, pts: 160 }] };
    const inp: LabInput = { ...input({ trials: 300, distance: 12 }), attackers: { list: orks, faction: ORK, picks: [{ uid: 'b', copies: 1 }] } };
    const r = runLab(inp);
    const base = labState(inp);
    const T = base.s.units.find((u) => u.id === base.targetId)!;
    const exp = base.attackers.reduce((a, at) => a + buildShootPools(base.s, at.id, base.targetId, { mode: 'normal' }).pools.reduce((b, p) => b + expectedDamage(base.s, p, T).models, 0), 0);
    expect(exp).toBeGreaterThan(0.3);
    // the formula leaves out Feel No Pain and the leftover damage of a wound that does not kill: the lab is within 30% of it
    expect(r.avgKilled).toBeGreaterThan(exp * 0.7);
    expect(r.avgKilled).toBeLessThan(exp * 1.3);
    expect(r.pWipe).toBe(0);
  });
  it('an army rule that picks its own target (Oath of Moment) shows in the lab: Marines beat the plain formula', () => {
    const r = runLab(input({ trials: 200 }));
    const base = labState(input());
    const T = base.s.units.find((u) => u.id === base.targetId)!;
    const exp = base.attackers.reduce((a, at) => a + buildShootPools(base.s, at.id, base.targetId, { mode: 'normal' }).pools.reduce((b, p) => b + expectedDamage(base.s, p, T).models, 0), 0);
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
  it('the histogram holds every trial and the spread is ordered', () => {
    const r = runLab(input({ trials: 100 }));
    expect(r.histogram.reduce((a, b) => a + b, 0)).toBe(100);
    expect(r.p10Pct).toBeLessThanOrEqual(r.medianPct);
    expect(r.medianPct).toBeLessThanOrEqual(r.p90Pct);
  });
});
