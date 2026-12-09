// Munitorum Field Manual v1.7 (9 Dec 2026): the engine changes that are not plain data.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { createGame, formationAt, placeUnit } from './game';
import { buildShootPools, resolveAll, startAttack, finishAttack } from './attack';
import { alive } from './state';
import { subPointsList } from './allies';
import { validateList } from './army';
import type { ArmyList } from './types';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8'));
const list = (f: string, units: [string, number, number][]): ArmyList => ({ name: 't', factionId: f, battleSize: 'strike', detachments: [], units: units.map(([d, n, pts], i) => ({ uid: 'x' + i, datasheet: d, models: n, pts })) } as never);

// Grot Shields: one hit at a time becomes 1 mortal wound on the Gretchin; once they are destroyed the other hits go on
it('Grot Shields takes hits only until the Gretchin are destroyed', () => {
  const s = createGame({ lists: [list('SM', [['Intercessor Squad', 10, 170]]), list('ORK', [['Boyz', 10, 85], ['Gretchin', 10, 45]])], factions: [load('SM'), load('ORK')], names: ['A', 'B'], seed: 4 } as never);
  s.round = 2; s.turn = 2; s.phase = 'shooting'; s.active = 0; s.terrain = [];
  const A = s.units.find((u) => u.owner === 0)!, B = s.units.find((u) => u.owner === 1 && u.name.includes('Boyz'))!, G = s.units.find((u) => u.owner === 1 && u.name.includes('Gretchin'))!;
  for (const u of s.units) u.status = 'reserves';
  for (const u of [A, B, G]) u.status = 'board';
  placeUnit(s, A, formationAt(A, { x: 20, y: 16 }));
  placeUnit(s, B, formationAt(B, { x: 20, y: 26 }));
  placeUnit(s, G, formationAt(G, { x: 20, y: 32 }));
  G.timed = [...(G.timed ?? []), { e: { shieldsNear: 3 }, label: 'Grot Shields', until: 'phase', by: 1 } as never];
  for (const m of alive(G).slice(1)) { m.dead = true; m.wounds = 0; } // one Gretchin left: it takes one hit
  const bBefore = alive(B).length;
  const r = buildShootPools(s, A.id, B.id, { mode: 'normal' });
  startAttack(s, 'shoot', A.id, B.id, r.pools);
  resolveAll(s); finishAttack(s);
  expect(alive(G).length).toBe(0);
  expect(s.log.some((l) => /Grot Shields: .* takes 1 of \d+ hit/.test(l.text))).toBe(true);
  expect(alive(B).length).toBeLessThan(bBefore);
});

// Deathwatch Support: one Kill Team and one Character (no 500 points cap)
it('Deathwatch Allies count units, not points', () => {
  const SM = load('SM');
  const kt = SM.datasheets.find((d: { name: string }) => /Kill Team/.test(d.name)).name;
  const l = { name: 'sm', factionId: 'SM', battleSize: 'strike_force', detachments: ['Deathwatch Support'], units: [{ uid: 'a', datasheet: kt, models: 5, pts: 100 }, { uid: 'b', datasheet: kt, models: 5, pts: 100 }] } as never;
  const kill = subPointsList(l, SM, 2000).find((x) => x.id === 'deathwatch-kill-team')!;
  expect([kill.spent, kill.cap, kill.over]).toEqual([2, 1, true]);
});

// A Class of Their Own: an Acastus Knight takes no Enhancement
it('an Acastus Knight cannot take an Enhancement', () => {
  const QI = load('QI');
  const det = QI.detachments[0];
  const l = { name: 'qi', factionId: 'QI', battleSize: 'strike_force', detachments: [det.name], units: [{ uid: 'a', datasheet: 'Acastus Knight Porphyrion', models: 1, pts: 700, enhancement: det.enhancements[0].name }] } as never;
  expect(validateList(l, QI, { points: 2000, dp: 3, unitLimit: 3, enhancements: 3 }).some((e) => /A Class of Their Own/.test(e))).toBe(true);
});

// Power from Pain: 2 Pain tokens at the start of the battle
it('Drukhari start the battle with 2 Pain tokens', async () => {
  const { drukhariBattleStart } = await import('../factions/drukhari');
  const s = createGame({ lists: [list('DRU', [['Kabalite Warriors', 10, 100]]), list('ORK', [['Boyz', 10, 85]])], factions: [load('DRU'), load('ORK')], names: ['A', 'B'], seed: 4 } as never);
  s.players[0].painTokens = undefined;
  drukhariBattleStart(s);
  expect(s.players[0].painTokens).toBe(2);
});

// Acrobatic Escape (Starweaver): +1 to the hazard rolls of an Emergency Disembark, as rule data (escapeHazard)
it('a destroyed Starweaver gives +1 to its passengers\' Emergency Disembark hazard rolls', async () => {
  const { emergencyDisembark } = await import('./game');
  const s = createGame({ lists: [list('AE', [['Starweaver', 1, 80], ['Troupe', 5, 85]]), list('ORK', [['Boyz', 10, 85]])], factions: [load('AE'), load('ORK')], names: ['A', 'B'], seed: 4 } as never);
  const sw = s.units.find((u) => u.owner === 0 && u.name.includes('Starweaver'))!, tr = s.units.find((u) => u.owner === 0 && u.name.includes('Troupe'))!;
  placeUnit(s, sw, formationAt(sw, { x: 20, y: 16 }));
  tr.status = 'embarked'; tr.embarkedIn = sw.id;
  const m = alive(sw)[0]; m.dead = true; m.wounds = 0;
  emergencyDisembark(s, sw, m);
  expect(s.log.some((l) => /^Emergency Disembark .*: hazard \[[\d ]+\] \+1/.test(l.text))).toBe(true);
});
