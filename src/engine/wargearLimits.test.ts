import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildUnits, defaultWargear, pointsOptions, syncWargear, wargearMax, wargearProblems } from './army';
import type { DatasheetData, FactionData, WargearPick } from './types';

// owner, 22 Dec 2026: "fix it, and not only Catachan, so no other unit cheats": footnotes and "equipped with X" conditions
const faction = (id: string): FactionData => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8'));
const sheetOf = (id: string, name: string) => faction(id).datasheets.find((d) => d.name === name)!;
const entry = (sheet: DatasheetData, models: number, wargear?: WargearPick[]) => ({ uid: 'x', datasheet: sheet.name, models, pts: 0, wargear });
/** option whose text has `part`, choice that gains `item` */
const pick = (sheet: DatasheetData, part: string, item: string, count = 1): WargearPick => {
  const opt = sheet.wargearOptions!.findIndex((o) => o.text.includes(part) && o.choices.some((c) => c.includes(item)));
  return { opt, choice: sheet.wargearOptions![opt].choices.findIndex((c) => c.includes(item)), count };
};
const problems = (sheet: DatasheetData, models: number, ...w: WargearPick[]) => wargearProblems(sheet, entry(sheet, models, w));

describe('wargear limits written on the card', () => {
  const cata = sheetOf('AM', 'Catachan Command Squad');
  const flamers = (n: number) => pick(cata, 'have their lasgun replaced', 'Heavy flamer', n);
  const gear = (item: string) => pick(cata, 'equipped with a lasgun', item);

  it('a new Catachan Command Squad is legal: one of each special weapon, one piece of gear a model, gear keeps its lasgun', () => {
    const e = defaultWargear(cata, entry(cata, 5));
    expect(wargearProblems(cata, e)).toEqual([]);
    const models = buildUnits({ name: 'x', factionId: 'AM', battleSize: 'strikeForce', detachments: [], units: [e] } as never, faction('AM'), 0).flatMap((u) => u.models);
    expect(models.filter((m) => m.weapons.some((w) => w.name === 'Heavy flamer'))).toHaveLength(1);
    for (const m of models) {
      const g = (m.gear ?? []).filter((x) => /vox|medi|standard/i.test(x));
      expect(g.length).toBeLessThanOrEqual(1);
      if (g.length) expect(m.weapons.map((w) => w.name)).toContain('Lasgun');
    }
  });

  it('"once per unit", "one of these options" and "equipped with a lasgun" are refused', () => {
    expect(problems(cata, 5, flamers(2))).not.toEqual([]);
    expect(problems(cata, 5, flamers(1), gear('Master vox'), gear('Medi-pack'), gear('Regimental standard'))).toEqual([]);
    // four special weapons leave no lasgun for the vox
    const four = ['Flamer', 'Meltagun', 'Plasma gun', 'Sniper rifle'].map((w) => pick(cata, 'have their lasgun replaced', w));
    expect(problems(cata, 5, ...four)).toEqual([]);
    expect(problems(cata, 5, ...four, gear('Master vox'))).not.toEqual([]);
    expect(wargearMax(cata, cata.wargearOptions![gear('Master vox').opt], { models: 5 }, four)).toBe(0);
  });

  it('a list saved with the old loadout is brought back to what the card allows', () => {
    const e = syncWargear(cata, entry(cata, 5, [flamers(4), gear('Master vox'), gear('Medi-pack')]));
    expect(wargearProblems(cata, e)).toEqual([]);
    expect(e.wargear!.find((p) => p.choice === flamers(1).choice && p.opt === flamers(1).opt)!.count).toBe(1);
  });

  it('twice per unit only in a big enough squad', () => {
    const krieg = sheetOf('AM', 'Death Korps of Krieg');
    const two = pick(krieg, 'lasgun replaced', 'Flamer', 2);
    expect(problems(krieg, 10, two)).not.toEqual([]);
    expect(problems(krieg, 20, two)).toEqual([]);
  });

  it('a weapon the condition needs must be taken first; two cannons the card keeps apart', () => {
    const dc = sheetOf('SM', 'Death Company Marines');
    const launcher = pick(dc, 'equipped with 1 Bolt Rifle', 'Grenade Launcher');
    expect(problems(dc, 5, launcher)).not.toEqual([]);
    expect(problems(dc, 5, { opt: 0, choice: 0, count: 5 }, launcher)).toEqual([]);
    const tyrant = sheetOf('TYR', 'Hive Tyrant');
    expect(problems(tyrant, 1, { opt: 0, choice: 1, count: 1 }, { opt: 1, choice: 0, count: 1 })).not.toEqual([]);
  });

  it('every datasheet of every faction starts with a legal loadout', () => {
    const bad: string[] = [];
    for (const file of fs.readdirSync('public/data/factions')) {
      for (const d of faction(file.slice(0, -5)).datasheets) {
        for (const o of pointsOptions(d)) bad.push(...wargearProblems(d, defaultWargear(d, entry(d, o.models))));
      }
    }
    expect(bad).toEqual([]);
  }, 120000);
});
