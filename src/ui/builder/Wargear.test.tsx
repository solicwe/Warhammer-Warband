// The wargear part asks one short question per option, and offers only what the card allows with the picks made so far.
import fs from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { ArmyUnitEntry, FactionData } from '../../engine/types';
import { Wargear } from './Wargear';

const SM = JSON.parse(fs.readFileSync('public/data/factions/SM.json', 'utf8')) as FactionData;
const lt = SM.datasheets.find((d) => d.name === 'Lieutenant')!;
const chips = (wargear: ArmyUnitEntry['wargear']) => {
  const html = renderToStaticMarkup(<Wargear sheet={lt} u={{ uid: 'u', datasheet: 'Lieutenant', models: 1, pts: 0, wargear }} onChange={() => {}} />).replace(/<svg.*?<\/svg>/g, '');
  return [...html.matchAll(/<div class="chips">(.*?)<\/div>/g)].map((m) => [...m[1].matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].filter((b) => !b[1].includes('disabled')).map((b) => b[2]));
};

it('the Lieutenant picks weapon by weapon, and a Storm Shield only with the Neo-volkite Pistol', () => {
  const plain = chips([]);
  expect(plain).toContainEqual(['Keep', 'Heavy Bolt Pistol']);
  expect(plain.every((r) => r.length <= 5)).toBe(true);
  expect(plain.flat()).not.toContain('Storm Shield');
  const swap = lt.wargearOptions!.findIndex((o) => o.choices.some((c) => c.includes('Neo-volkite Pistol')));
  const volkite = chips([{ opt: swap, choice: 0, count: 1 }]);
  expect(volkite.flat()).toContain('Storm Shield');
  expect(volkite.flat(), 'the Bolt Pistol is gone').not.toContain('Heavy Bolt Pistol');
});
