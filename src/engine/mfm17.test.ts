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

// What a datasheet prints about mustering is read from the card
it.each([
  ['AE', ['Troupe Master', 'Troupe Master'], 'Troupe Master: maximum 1 per army'],
  ['GC', ['Patriarch', 'Patriarch'], 'Patriarch: maximum 1 per army'],
  ['AE', ['Yvraine', 'Asurmen'], 'Yvraine and Asurmen cannot be in the same army'],
  ['AE', ['Yvraine', 'The Visarch'], null],
  ['TAU', ['Commander Farsight', 'Ethereal'], 'Commander Farsight and Ethereal cannot be in the same army'],
  ['AM', ['Commissar Graves', 'Commissar Graves on Foot'], 'Commissar Graves or Commissar Graves on Foot: only one of them per army'],
  ['AM', ['Commissar Graves on Foot', 'Cadian Shock Troops'], null],
] as const)('%s %s', (id, units, error) => {
  const errs = validateList(list(id, units.map((u) => [u, 1, 50])), load(id), { points: 2000, dp: 3, unitLimit: 3, enhancements: 3 }).filter((e) => /maximum|same army|only one of them/.test(e));
  expect(errs).toEqual(error ? [error] : []);
});

// A Class of Their Own: an Acastus Knight takes no Enhancement
it('an Acastus Knight cannot take an Enhancement', () => {
  const QI = load('QI');
  const det = QI.detachments[0];
  const l = { name: 'qi', factionId: 'QI', battleSize: 'strike_force', detachments: [det.name], units: [{ uid: 'a', datasheet: 'Acastus Knight Porphyrion', models: 1, pts: 700, enhancement: det.enhancements[0].name }] } as never;
  expect(validateList(l, QI, { points: 2000, dp: 3, unitLimit: 3, enhancements: 3 }).some((e) => /cannot be given Enhancements/.test(e))).toBe(true);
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

// Thousand Sons Defiler, Destroyer of Futures (v1.7): Fire Overwatch or Counteroffensive on it is -1CP, with no once-per-phase limit
it('the Thousand Sons Defiler makes Fire Overwatch and Counteroffensive 1CP cheaper', async () => {
  const { stratCost } = await import('./state');
  const s = createGame({ lists: [list('TS', [['Defiler', 1, 300]]), list('SM', [['Intercessor Squad', 10, 170]])], factions: [load('TS'), load('SM')], names: ['A', 'B'], seed: 4 } as never);
  const D = s.units.find((u) => u.owner === 0)!;
  expect(D.abilities.some((a) => a.name === 'Destroyer of Futures')).toBe(true);
  for (const id of ['fire-overwatch', 'counteroffensive']) expect(stratCost(s, id, D)).toBe(stratCost(s, id) - 1);
});

// Auxiliary Cadre stratagems were lost in the build (a line break in their flavour text); Guided by Unity gives
// [LETHAL HITS] only against a target within 9" of a friendly KROOT / VESPID STINGWINGS unit
it('Guided by Unity gives Lethal Hits only near a friendly Kroot unit', async () => {
  const { applyDetachmentStratagem } = await import('../rules-engine/stratagems');
  const tl = { ...list('TAU', [['Strike Team', 10, 75], ['Kroot Carnivores', 10, 65]]), detachments: ['Auxiliary Cadre'] };
  const lethalWith = (krootGap: number) => {
    const s = createGame({ lists: [tl, list('SM', [['Intercessor Squad', 5, 80]])], factions: [load('TAU'), load('SM')], names: ['A', 'B'], seed: 4 } as never);
    s.round = 2; s.turn = 2; s.phase = 'shooting'; s.active = 0; s.terrain = []; s.players[0].cp = 5;
    const ST = s.units.find((u) => u.name.includes('Strike'))!, K = s.units.find((u) => u.name.includes('Kroot'))!, E = s.units.find((u) => u.owner === 1)!;
    for (const u of s.units) u.status = 'reserves';
    for (const u of [ST, K, E]) u.status = 'board';
    placeUnit(s, E, formationAt(E, { x: 22, y: 30 }));
    placeUnit(s, ST, formationAt(ST, { x: 22, y: 16 }));
    placeUnit(s, K, formationAt(K, { x: 8, y: 30 + krootGap }));
    const st = s.players[0].detachments.flatMap((d) => d.stratagems).find((x) => x.name === 'GUIDED BY UNITY')!;
    expect(st).toBeTruthy();
    applyDetachmentStratagem(s, 0, st, ST.id);
    return buildShootPools(s, ST.id, E.id, { mode: 'normal' }).pools.every((p) => p.lethal);
  };
  expect(lethalWith(0)).toBe(true);
  expect(lethalWith(14)).toBe(false);
});

// Unique tags (MFM v1.7): Phobos Shadow Force and Phobos Shock Force are both PHOBOS, so not in one army
it('two detachments with the same unique tag are an army error', () => {
  const SM = load('SM');
  const l = (dets: string[]) => ({ name: 'sm', factionId: 'SM', battleSize: 'onslaught', detachments: dets, units: [] } as never);
  const size = { points: 3000, dp: 4, unitLimit: 99, enhancements: 9 };
  expect(validateList(l(['Phobos Shadow Force', 'Phobos Shock Force']), SM, size).some((e) => /both PHOBOS/.test(e))).toBe(true);
  expect(validateList(l(['Phobos Shadow Force', 'Gravis Siege Force']), SM, size).some((e) => /both/.test(e))).toBe(false);
});
