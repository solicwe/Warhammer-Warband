import fs from 'node:fs';
import { expect, it } from 'vitest';
import { autoCharge, chargeBlockers, chargeTargetOptions, createGame, formationAt, placeUnit } from './game';
import { alive } from './state';
import type { ArmyList } from './types';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8'));
const list = (f: string, units: [string, number][]): ArmyList => ({ name: 't', factionId: f, battleSize: 'strike', detachments: [], units: units.map(([d, n], i) => ({ uid: 'x' + i, datasheet: d, models: n, pts: 0 })) } as never);

// The owner's screen (22 Dec 2026): 5" rolled, the Iron Priest 3.7" away, but the Wulfen Dreadnought stands just behind
// them, so touching the Priest means ending near the Dreadnought too, which is out of reach and so cannot be a target
it('names the unit that blocks a charge on a target in reach', () => {
  const s = createGame({ lists: [list('TS', [['Sekhetar Robots', 4]]), list('SM', [['Iron Priest', 1], ['Wulfen Dreadnought', 1]])], factions: [load('TS'), load('SM')], names: ['a', 'b'] });
  s.terrain = []; s.phase = 'charge'; s.round = 1; s.active = 0;
  const [robots, priest, dread] = s.units;
  const P = alive(priest)[0], D = alive(dread)[0], R = alive(robots)[0];
  placeUnit(s, priest, formationAt(priest, { x: 22, y: 30 }));
  placeUnit(s, robots, formationAt(robots, { x: 22, y: 30 + P.r + R.r * 2 + 3.7 }));
  const at = (behind: number) => placeUnit(s, dread, formationAt(dread, { x: 22, y: 30 - P.r - D.r - behind }));
  robots.declaredCharge = true; robots.chargeRoll = 5;
  at(0.4);
  expect(chargeTargetOptions(s, robots).map((u) => u.name)).toEqual([priest.name]);
  expect(chargeBlockers(s, robots, priest).map((u) => u.name)).toEqual([dread.name]);
  expect(autoCharge(s, robots, [priest.id])).toBe(false);
  at(3); // room to touch the Priest and stay more than 2" from the Dreadnought
  expect(chargeBlockers(s, robots, priest)).toEqual([]);
  expect(autoCharge(s, robots, [priest.id])).toBe(true);
});
