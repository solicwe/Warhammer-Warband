import fs from 'node:fs';
import { expect, it } from 'vitest';
import { autoApproach, autoCharge, chargeReach, createGame, formationAt, placeUnit, validateMove } from './game';
import { PRESETS } from '../ui/presets';
import { unitDistance } from './state';

// Owner decision (20 Nov 2026): a charge reaches base contact first, and only then is Engagement Range counted. A roll
// that stops 2" short of the target (the Engagement Range) does not make the charge.
it('a charge needs the rolled distance to reach the target\'s base, not only its Engagement Range', () => {
  const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8'));
  const s = createGame({ lists: [PRESETS.SM, PRESETS.ORK], factions: [load('SM'), load('ORK')], names: ['A', 'B'], seed: 5 });
  s.round = 2; s.turn = 2; s.phase = 'charge'; s.active = 0;
  s.terrain = s.terrain.filter((t) => t.objectiveId); s.terrain.forEach((t) => (t.walls = []));
  const A = s.units.find((u) => u.owner === 0)!, T = s.units.find((u) => u.owner === 1)!;
  placeUnit(s, T, formationAt(T, { x: 22, y: 20 }));
  placeUnit(s, A, formationAt(A, { x: 22, y: 20 + 7.93 + 8.2 }));
  const gap = unitDistance(A, T);
  const tries = (roll: number) => {
    A.chargeRoll = roll; A.declaredCharge = true;
    const paths = new Map(A.models.filter((m) => !m.dead).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x, y: m.y }]]));
    for (const [k, v] of autoApproach(s, A, [T], chargeReach(s, A, [T]))) paths.set(k, v);
    return validateMove(s, A, 'charge', paths, { targets: [T.id] });
  };
  expect(tries(Math.floor(gap) - 2).ok).toBe(false);
  expect(tries(Math.floor(gap) - 1).ok).toBe(false); // inside Engagement Range but not touching
  expect(tries(Math.ceil(gap) + 1).ok).toBe(true);
});

// Owner, 29 Nov 2026: with two targets selected, Auto said it must touch both. One base contact is enough; the other target
// needs only Engagement Range.
it('a charge on two targets needs base contact with one of them and Engagement Range with the other', () => {
  const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8'));
  const s = createGame({ lists: [PRESETS.SM, PRESETS.ORK], factions: [load('SM'), load('ORK')], names: ['A', 'B'], seed: 5 });
  s.round = 2; s.turn = 2; s.phase = 'charge'; s.active = 0;
  s.terrain = s.terrain.filter((t) => t.objectiveId); s.terrain.forEach((t) => (t.walls = []));
  const A = s.units.find((u) => u.owner === 0)!;
  const [T1, T2] = s.units.filter((u) => u.owner === 1).slice(0, 2);
  // one model each, so no second model of the charger can touch the other target
  for (const u of [A, T1, T2]) u.models.slice(1).forEach((m) => { m.dead = true; });
  placeUnit(s, T1, formationAt(T1, { x: 18, y: 20 }));
  placeUnit(s, T2, formationAt(T2, { x: 28, y: 20 }));
  const d = unitDistance(T1, T2);
  placeUnit(s, T2, formationAt(T2, { x: 28 - (d - 3), y: 20 })); // the two targets stand 3" apart (edge to edge)
  placeUnit(s, A, formationAt(A, { x: 18 + (10 - (d - 3)) / 2, y: 20 + 12 }));
  A.chargeRoll = 12; A.declaredCharge = true;
  const probe = new Map([...A.models.filter((m) => !m.dead).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x, y: m.y }]] as [string, { x: number; y: number }[]]), ...autoApproach(s, A, [T1, T2], chargeReach(s, A, [T1, T2]))]);
  const why = validateMove(s, A, 'charge', probe, { targets: [T1.id, T2.id] }).errors.join(' | ');
  const ok = autoCharge(s, A, [T1.id, T2.id]);
  const near = (t: typeof T1) => unitDistance(A, t);
  expect(ok, `${why} :: A ended ${near(T1).toFixed(2)}" from the first target and ${near(T2).toFixed(2)}" from the second`).toBe(true);
  expect(Math.min(near(T1), near(T2))).toBeLessThan(0.06); // touching one
  expect(Math.max(near(T1), near(T2))).toBeLessThan(2.01); // engaged with the other
});

// Owner, 30 Nov 2026: "11 inches rolled, the model is 0.1 inch short, it should reach": the move limit allows 0.02" of play (validateMove),
// Auto must use it instead of stopping a hair short.
it('Auto uses the 0.02" of play of the charge distance when the base is a hair beyond the roll', () => {
  const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8'));
  const s = createGame({ lists: [PRESETS.SM, PRESETS.ORK], factions: [load('SM'), load('ORK')], names: ['A', 'B'], seed: 5 });
  s.round = 2; s.turn = 2; s.phase = 'charge'; s.active = 0;
  s.terrain = s.terrain.filter((t) => t.objectiveId); s.terrain.forEach((t) => (t.walls = []));
  const A = s.units.find((u) => u.owner === 0)!, T = s.units.find((u) => u.owner === 1)!;
  for (const u of [A, T]) u.models.slice(1).forEach((m) => { m.dead = true; });
  placeUnit(s, T, formationAt(T, { x: 22, y: 12 }));
  placeUnit(s, A, formationAt(A, { x: 22, y: 30 }));
  const g0 = unitDistance(A, T);
  placeUnit(s, A, formationAt(A, { x: 22, y: 30 - (g0 - 11.01) })); // the target's base is 11.01" away
  expect(Math.abs(unitDistance(A, T) - 11.01)).toBeLessThan(0.005);
  A.chargeRoll = 11; A.declaredCharge = true;
  expect(autoCharge(s, A, [T.id])).toBe(true);
  expect(unitDistance(A, T)).toBeLessThan(0.06);
});

// Owner, 30 Nov 2026 (twice): Auto left the charge red, "stops 0.28 in short" against a Rogal Dorn Commander with 12" rolled. Its base is an
// oval; the path check and the contact search treated it as a circle of its mean radius. A lone model, 96 places round the tank, roll 12.
it('Auto reaches an oval-based vehicle from every side', () => {
  const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8'));
  const list = (f: string, units: [string, number, number][]) => ({ name: 't', factionId: f, battleSize: 'strike-force', detachments: [], units: units.map(([d, n, p], i) => ({ uid: `x${i}`, datasheet: d, models: n, pts: p })) });
  const fails: string[] = [];
  let tried = 0;
  for (const D of [5, 7, 9, 11]) for (let a = 0; a < 360; a += 15) {
    const s = createGame({ lists: [list('SM', [['Intercessor Squad', 5, 80]]), list('AM', [['Rogal Dorn Commander', 1, 290]])] as never, factions: [load('SM'), load('AM')], names: ['A', 'B'], seed: 5 });
    s.round = 2; s.turn = 2; s.phase = 'charge'; s.active = 0;
    s.terrain = s.terrain.filter((t) => t.objectiveId); s.terrain.forEach((t) => (t.walls = []));
    const A = s.units.find((u) => u.owner === 0)!, T = s.units.find((u) => u.owner === 1)!;
    A.models.slice(1).forEach((m) => { m.dead = true; });
    placeUnit(s, T, formationAt(T, { x: 22, y: 30 }));
    const rad = (a * Math.PI) / 180;
    placeUnit(s, A, formationAt(A, { x: 22 + Math.cos(rad) * (D + 3), y: 30 + Math.sin(rad) * (D + 3) }));
    A.chargeRoll = 12; A.declaredCharge = true;
    const g = unitDistance(A, T);
    if (g > 11.5 || g < 2.5) continue;
    tried++;
    if (!autoCharge(s, A, [T.id])) fails.push(`D${D} a${a} gap ${g.toFixed(2)}`);
  }
  expect(tried).toBeGreaterThan(80);
  expect(fails).toEqual([]);
});
