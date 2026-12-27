import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildUnits, syncList, validateList, wargearProblems } from '../engine/army';
import { RULES } from '../engine/config';
import type { ArmyList, FactionData } from '../engine/types';
import { PRESETS, readyArmy } from './presets';

const read = (file: string) => JSON.parse(readFileSync(`public/data/${file}.json`, 'utf8'));
const faction = (id: string): FactionData => read(`factions/${id}`);

/** One line for each unit. */
const line = (x: object) => JSON.stringify(x, null, 1).replace(/\n */g, ' ');
const text = (lists: ArmyList[]) => `[\n${lists.map(({ units, ...l }) => `  ${line(l).slice(0, -2)}, "units": [\n${units.map((u) => `    ${line({ ...u, wargear: undefined, wargearPts: undefined })}`).join(',\n')}\n  ] }`).join(',\n')}\n]\n`;

describe('the ready-made armies', () => {
  it('are there for every faction a player can pick', () => {
    const playable = read('index').factions.filter((f: { datasheets: number; detachments: number }) => f.datasheets > 0 && f.detachments > 0).map((f: { id: string }) => f.id);
    expect(Object.keys(PRESETS).sort()).toEqual(playable.sort());
  });

  it.each(Object.keys(PRESETS))('%s can be played as it is', (id) => {
    const f = faction(id), army = readyArmy(f), size = RULES.battleSizes.find((b) => b.id === army.battleSize)!;
    expect(validateList(army, f, size)).toEqual([]);
    expect(army.units.flatMap((u) => wargearProblems(f.datasheets.find((d) => d.name === u.datasheet)!, u))).toEqual([]);
    expect(buildUnits(army, f, 0).length).toBeGreaterThan(3);
  });

  // after new points: npx vitest run src/ui/presets.test.ts -u
  it('are written with today\'s prices', async () => {
    await expect(text(Object.values(PRESETS).map((l) => syncList(l, faction(l.factionId))))).toMatchFileSnapshot('../../data/ready-armies.json');
  });
});
