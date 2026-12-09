// Fight phase choices: a melee weapon with several profiles fights with the one the player picked; a unit left with
// no enemy within 5" (its foe destroyed by another unit) is done on its own, one with an enemy near can Overrun.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { buildFightPools } from './attack';
import { autoPileMove, canOverrun, consolidateEligible, consolidateMode, createGame, endConsolidateStep, endPileInStep, fightCandidates, formationAt, markFought, placeUnit } from './game';
import { alive, unitDistance } from './state';
import type { ArmyList, FactionData, GameState, Pt } from './types';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
const SM = load('SM'), ORK = load('ORK');
const list = (f: string, units: [string, number, number][]): ArmyList => ({ name: 't', factionId: f, battleSize: 'incursion', detachments: [], units: units.map(([d, n, pts], i) => ({ uid: 'x' + i, datasheet: d, models: n, pts })) });

function game(a: [string, number, number][], b: [string, number, number][]): GameState {
  const s = createGame({ lists: [list('SM', a), list('ORK', b)], factions: [SM, ORK], names: ['A', 'B'], deploymentId: 'take-and-hold-vs-purge-the-foe-3', dispositions: ['take-and-hold', 'take-and-hold'], seed: 7 });
  s.terrain = []; // an open board
  for (const u of s.units) u.status = 'reserves';
  s.round = 2; s.turn = 3; s.active = 0; s.phase = 'fight';
  return s;
}
const put = (s: GameState, id: string, c: Pt) => { const u = s.units.find((x) => x.id === id)!; placeUnit(s, u, formationAt(u, c)); return u; };

it('a melee weapon with strike and sweep fights with the profile picked', () => {
  const s = game([['Kaius Konorius', 1, 100]], [['Boyz', 10, 90]]);
  const boyz = put(s, 'p1-x0', { x: 22, y: 30 });
  const k = put(s, 'p0-x0', { x: 22, y: 25 });
  const near = alive(boyz).sort((a, b) => a.y - b.y)[0];
  k.models[0].x = near.x; k.models[0].y = near.y - near.r - k.models[0].r - 0.2;
  const w = k.models[0].weapons.find((x) => x.profiles.length > 1 && x.profiles[0].range === 'Melee')!;
  expect(w.profiles.map((p) => p.name)).toEqual(['strike', 'sweep']);
  expect(buildFightPools(s, k.id, boyz.id).pools[0].profile.name).toBe('strike');
  expect(buildFightPools(s, k.id, boyz.id, { profile: { [w.name]: 1 } }).pools[0].profile.name).toBe('sweep');
});

it('a unit whose foe was destroyed is done on its own when no enemy is within 5", and may Overrun when one is', () => {
  const s = game([['Intercessor Squad', 5, 80], ['Intercessor Squad', 5, 80]], [['Boyz', 10, 90], ['Boyz', 10, 90]]);
  const foe = put(s, 'p1-x0', { x: 22, y: 30 });
  const a = put(s, 'p0-x0', { x: 22, y: 26.4 });
  const b = put(s, 'p0-x1', { x: 22, y: 33.6 });
  const far = put(s, 'p1-x1', { x: 22, y: 50 });
  s.fight = { step: 'pileIn', stepPlayer: 0, chooser: 0, eligible: [], fought: [], forcedNext: null, movedThisStep: [] };
  endPileInStep(s); endPileInStep(s);
  expect(s.fight.eligible).toEqual(expect.arrayContaining([a.id, b.id, foe.id]));
  // a wipes the foe out
  for (const m of foe.models) m.dead = true;
  foe.status = 'destroyed';
  markFought(s, a);
  // b has no enemy within 5": done without anyone picking it, so the fight step ends
  expect(canOverrun(s, b)).toBe(false);
  expect(s.fight.fought).toContain(b.id);
  expect(fightCandidates(s).units).toEqual([]);
  expect(s.fight.step).toBe('consolidate');

  // the same, with another enemy 4" away: b may Overrun, so it is still to pick
  const s2 = game([['Intercessor Squad', 5, 80], ['Intercessor Squad', 5, 80]], [['Boyz', 10, 90], ['Boyz', 10, 90]]);
  const foe2 = put(s2, 'p1-x0', { x: 22, y: 30 });
  const a2 = put(s2, 'p0-x0', { x: 22, y: 26.4 });
  const b2 = put(s2, 'p0-x1', { x: 22, y: 33.6 });
  const near2 = put(s2, 'p1-x1', { x: 22, y: 50 });
  while (unitDistance(b2, near2) > 4) for (const m of near2.models) m.y -= 0.1; // 4" away: beyond engagement, within 5"
  s2.fight = { step: 'pileIn', stepPlayer: 0, chooser: 0, eligible: [], fought: [], forcedNext: null, movedThisStep: [] };
  endPileInStep(s2); endPileInStep(s2);
  for (const m of foe2.models) m.dead = true;
  foe2.status = 'destroyed';
  markFought(s2, a2);
  expect(canOverrun(s2, b2)).toBe(true);
  expect(fightCandidates(s2).units.map((u) => u.id)).toEqual([b2.id]);
  expect(unitDistance(b, far)).toBeGreaterThan(5);
});

it('offers consolidation after a unit fights, then returns to the next fight without offering it twice', () => {
  const s = game([['Intercessor Squad', 5, 80], ['Intercessor Squad', 5, 80]], [['Boyz', 10, 90], ['Boyz', 10, 90]]);
  const foe = put(s, 'p1-x0', { x: 22, y: 30 });
  const a = put(s, 'p0-x0', { x: 22, y: 26.4 });
  put(s, 'p0-x1', { x: 22, y: 33.6 });
  put(s, 'p1-x1', { x: 22, y: 38 });
  s.fight = { step: 'fight', stepPlayer: 0, chooser: 0, eligible: s.units.map((u) => u.id), fought: [], forcedNext: null, movedThisStep: [] };
  for (const m of foe.models) m.dead = true;
  foe.status = 'destroyed';

  markFought(s, a);

  expect(s.fight.step).toBe('consolidate');
  expect(s.fight.pendingConsolidate).toBe(a.id);
  expect(consolidateEligible(s, a)).toBe(true);

  endConsolidateStep(s);

  expect(s.fight.step).toBe('fight');
  expect(s.fight.pendingConsolidate).toBeNull();
  expect(consolidateEligible(s, a)).toBe(false);
  expect(fightCandidates(s).player).toBe(1);
});

it('does not offer consolidation for a unit that skipped fighting', () => {
  const s = game([['Intercessor Squad', 5, 80], ['Intercessor Squad', 5, 80]], [['Boyz', 10, 90], ['Boyz', 10, 90]]);
  const a = put(s, 'p0-x0', { x: 22, y: 26.4 });
  put(s, 'p0-x1', { x: 22, y: 33.6 });
  put(s, 'p1-x0', { x: 22, y: 30 });
  put(s, 'p1-x1', { x: 22, y: 38 });
  s.fight = { step: 'fight', stepPlayer: 0, chooser: 0, eligible: s.units.map((u) => u.id), fought: [], forcedNext: null, movedThisStep: [] };

  markFought(s, a, false);

  expect(s.fight.step).toBe('fight');
  expect(s.fight.pendingConsolidate).toBeUndefined();
  expect(consolidateEligible(s, a)).toBe(false);
});

it('lets a fought unit consolidate toward an enemy farther than 3"', () => {
  const s = game([['Intercessor Squad', 1, 80]], [['Boyz', 1, 90]]);
  const u = put(s, 'p0-x0', { x: 22, y: 22 });
  const enemy = put(s, 'p1-x0', { x: 22, y: 28 });
  for (const m of u.models.slice(1)) m.dead = true;
  for (const m of enemy.models.slice(1)) m.dead = true;
  const before = unitDistance(u, enemy);
  s.fight = { step: 'consolidate', stepPlayer: 0, chooser: 0, eligible: [u.id], fought: [u.id], forcedNext: null, movedThisStep: [] };

  expect(before).toBeGreaterThan(3);
  expect(consolidateMode(s, u)).toEqual({ mode: 'engaging', enemies: [enemy] });
  expect(autoPileMove(s, u, 'consolidate')).toBe(true);
  expect(unitDistance(u, enemy)).toBeLessThan(before);
});

it('lets a fought unit consolidate toward an objective after all enemies are destroyed', () => {
  const s = game([['Intercessor Squad', 1, 80]], [['Boyz', 1, 90]]);
  const u = put(s, 'p0-x0', { x: 22, y: 22 });
  const enemy = s.units.find((x) => x.owner === 1)!;
  enemy.status = 'destroyed';
  for (const m of enemy.models) m.dead = true;
  const objective = s.objectives[0];
  s.objectives = [objective];
  s.terrain = [{
    id: objective.terrainId, kind: 'objective-area', label: 'Objective', category: 'exposed', height: 0,
    poly: [{ x: 30, y: 30 }, { x: 31, y: 30 }, { x: 31, y: 31 }, { x: 30, y: 31 }], walls: [],
  }];
  s.fight = { step: 'consolidate', stepPlayer: 0, chooser: 0, eligible: [u.id], fought: [u.id], forcedNext: null, movedThisStep: [] };

  expect(consolidateMode(s, u)).toMatchObject({ mode: 'objective', objective });
});

it('12.08 (MFM v1.7): an enemy unit a consolidation engaged that has not fought this phase is selected to fight', () => {
  const s = game([['Intercessor Squad', 5, 80]], [['Boyz', 10, 90]]);
  const a = put(s, 'p0-x0', { x: 22, y: 26.4 });
  const boyz = put(s, 'p1-x0', { x: 22, y: 40 });
  s.fight = { step: 'consolidate', stepPlayer: 0, chooser: 0, eligible: [a.id], fought: [a.id], consolidated: [], pendingConsolidate: null, forcedNext: null, movedThisStep: [] };
  // the consolidation ends with the Boyz engaged: they have not fought this phase
  while (unitDistance(a, boyz) > 1.5) for (const m of boyz.models) m.y -= 0.1;
  endConsolidateStep(s);
  expect(s.fight.step).toBe('fight');
  expect(fightCandidates(s).units.map((u) => u.id)).toEqual([boyz.id]);
  markFought(s, boyz);
  expect(s.fight.step).toBe('consolidate');
  endConsolidateStep(s); endConsolidateStep(s);
  expect(s.phase).not.toBe('fight');
});
