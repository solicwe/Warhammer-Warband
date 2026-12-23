// Aerial Seeding: the carrier arrives from battle round 1; its passengers get out at once, more than 8" from enemies (dropPodAssault in game.ts).
import { expect, it } from 'vitest';
import { abilityRule } from '../rules-engine/effects';
import { load } from './testGame';

it('Aerial Seeding lets every carrier arrive from round 1', () => {
  const carriers = ['TYR', 'GC'].flatMap((id) => load(id).datasheets.flatMap((d) => d.abilities.filter((a) => a.name === 'Aerial Seeding').map((a) => ({ id, d, a }))));
  expect(carriers.map((c) => `${c.id} ${c.d.name}`)).toEqual(['TYR Tyrannocyte', 'GC Tyrannocyte']);
  for (const { id, d, a } of carriers) expect(abilityRule({ sources: [d.name], models: [] } as never, { ...a, sheet: d.name, faction: id })).toMatchObject({ status: 'auto', effects: [{ arriveFromRound: 1 }] });
});
