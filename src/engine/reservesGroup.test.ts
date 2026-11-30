import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { subPointsList } from './allies';
import { deepStrikeGap, validateList } from './army';
import { groupOf, groupRoot, reserveOf } from './armyGroups';
import type { ArmyList, FactionData } from './types';

const SM = JSON.parse(fs.readFileSync('public/data/factions/SM.json', 'utf8')) as FactionData;
const NEC = JSON.parse(fs.readFileSync('public/data/factions/NEC.json', 'utf8')) as FactionData;
const SIZE = { name: 'Strike Force', points: 2000, dp: 3, unitLimit: 6, enhancements: 4 } as unknown as Parameters<typeof validateList>[2];
const list = (units: ArmyList['units']): ArmyList => ({ name: 't', factionId: 'SM', battleSize: 'strike-force', detachments: [], units });

// Owner, 29 Nov 2026: a Terminator squad with its Leader and Support set to Deep Strike counted only the squad (380 of 560 pts) and
// only the squad row showed the Deep Strike mark.
describe('a group in Reserves counts as one unit', () => {
  const units = [
    { uid: 'sq', datasheet: 'Terminator Squad', models: 10, pts: 380, reserve: 'deepstrike' as const },
    { uid: 'lib', datasheet: 'Librarian In Terminator Armour', models: 1, pts: 105, attachTo: 'sq' },
    { uid: 'anc', datasheet: 'Ancient In Terminator Armour', models: 1, pts: 75, attachTo: 'sq' },
  ];
  it('the Reserves total holds the squad, the Leader and the Support', () => {
    const res = subPointsList(list(units), SM, 2000).find((i) => i.id === 'army-reserves');
    expect(res?.spent).toBe(560);
  });
  it('every member of the group starts where the squad starts', () => {
    const l = list(units);
    expect(groupRoot(l, units[1])).toBe(units[0]);
    expect(groupOf(l, units[0]).map((u) => u.uid)).toEqual(['sq', 'lib', 'anc']);
    for (const u of units) expect(reserveOf(l, u)).toBe('deepstrike');
  });
  it('the Reserves limit counts the group too (600 pts in a 1000-pt army: over half)', () => {
    const errs = validateList(list(units), SM, { ...SIZE, points: 1000 } as typeof SIZE);
    expect(errs.some((e) => /Reserves: 560 pts/.test(e))).toBe(true);
  });
  it('Deep Strike needs every unit of the group to have it: a Captain does not, so the group is flagged', () => {
    const withCaptain = [...units, { uid: 'cap', datasheet: 'Captain', models: 1, pts: 80, attachTo: 'sq' }];
    const errs = validateList(list(withCaptain), SM, SIZE);
    expect(errs.some((e) => /set to Deep Strike but Captain has no Deep Strike/.test(e))).toBe(true);
    // all three have Deep Strike: no such error
    expect(validateList(list(units), SM, SIZE).some((e) => /no Deep Strike/.test(e))).toBe(false);
  });
});

// Owner, 30 Nov 2026: some Enhancements give Deep Strike (Osteoclave Fulcrum: every model in the bearer's unit), so a group that
// lacks it on the datasheets is fine with one.
describe('Enhancements that give Deep Strike', () => {
  const nec = (enh?: string): ArmyList => ({ name: 't', factionId: 'NEC', battleSize: 'strike-force', detachments: ['Hypercrypt Legion'], units: [
    { uid: 'sq', datasheet: 'Lychguard', models: 4, pts: 150, reserve: 'deepstrike' },
    { uid: 'ov', datasheet: 'Overlord', models: 1, pts: 85, attachTo: 'sq', enhancement: enh, enhancementPts: enh ? 20 : 0 },
  ] });
  it('without the Enhancement the group has no Deep Strike', () => {
    const l = nec();
    expect(deepStrikeGap(l, NEC, l.units[0]).map((u) => u.datasheet)).toEqual(['Lychguard', 'Overlord']);
    expect(validateList(l, NEC, SIZE).some((e) => /no Deep Strike/.test(e))).toBe(true);
  });
  it('an Enhancement for the bearer\'s whole unit settles the group, the flag goes away', () => {
    const l = nec('Osteoclave Fulcrum');
    expect(deepStrikeGap(l, NEC, l.units[0])).toEqual([]);
    expect(validateList(l, NEC, SIZE).some((e) => /no Deep Strike/.test(e))).toBe(false);
  });
});
