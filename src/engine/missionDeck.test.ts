// The Mission Deck 2026-27, card by card where the game once scored something else than the official card.
import { describe, expect, it } from 'vitest';
import { killModel } from './attack';
import { buildTerrain } from './game';
import { polyCentroid } from './geometry';
import { actionOptions, evalCondition, onMoveEnd, onTurnEnd, onTurnStart, scorePrimary, startAction } from './missions';
import { secondaryDead, secondaryGoal, secondaryPreview } from './secondaries';
import { alive, unitById } from './state';
import { game, ORKS, put, type Side } from './testGame';
import type { GameState, Pt } from './types';

const SM: Side = { id: 'SM', units: [['Intercessor Squad', 5], ['Intercessor Squad', 5]] };
/** Destroy a unit, by an attack of `by` if there is one. */
const kill = (s: GameState, id: string, by?: string) => {
  const u = unitById(s, id);
  s.attack = by ? ({ attackerId: by, targetId: id, pools: [], idx: 0 } as never) : null;
  for (const m of alive(u)) killModel(s, u, m);
  s.attack = null;
};
/** Player 0's Primary, with every objective free. */
const primary = (id: string, a: Side = SM, b: Side = ORKS) => {
  const s = game(a, b);
  s.players[0].primaryId = id;
  for (const o of s.objectives) o.controller = null;
  s.controlAtTurnStart = s.objectives.map(() => null);
  return s;
};
/** The models of a unit in a row from `a`, base to base. */
const row = (s: GameState, id: string, a: Pt, along: 'x' | 'y') => alive(unitById(s, id)).forEach((m, i) => { m.x = a.x; m.y = a.y; m[along] += i * (2 * m.r + 0.1); });
const at = (s: GameState, id: string): Pt => { const o = s.objectives.find((x) => x.id === id)!; return { x: o.x, y: o.y }; };
const score = (s: GameState) => { const before = s.players[0].vp; scorePrimary(s, 'endOfYourTurn', 0); return s.players[0].vp - before; };

describe('Primary Missions', () => {
  it('Determined Acquisition: two objectives taken in one turn score its line once', () => {
    const s = primary('determined-acquisition');
    for (const o of s.objectives) if (o.type === 'central') o.controller = 0;
    expect(score(s)).toBe(2);
  });
  it('Purge and Secure: a unit destroyed on an objective by a unit on an objective is one line of the card', () => {
    const s = primary('purge-and-secure');
    put(s, 'p0-x0', at(s, 'central-2')); put(s, 'p1-x0', at(s, 'expansion-4'));
    onTurnStart(s);
    kill(s, 'p1-x0', 'p0-x0');
    expect(score(s)).toBe(3);
  });
  it('Smoke and Mirrors: an objective is decoyed as long as its operation marker lies there', () => {
    const s = primary('smoke-and-mirrors');
    s.players[1].primaryId = 'surveil-the-foe';
    const o = s.objectives.find((x) => x.id === 'expansion-1')!, u = put(s, 'p0-x0', o);
    s.phase = 'shooting';
    startAction(s, actionOptions(s, 0).find((x) => x.unitId === u.id)!);
    o.controller = 0;
    onTurnEnd(s);
    expect(evalCondition(s, 0, 'perDecoyed')).toBe(1);
    onMoveEnd(s, put(s, 'p1-x0', { x: o.x, y: o.y + 4 }), 'normal'); // Surveil the Foe takes the marker away
    expect(s.markers).toEqual([]);
    expect(evalCondition(s, 0, 'perDecoyed')).toBe(0);
    s.turn += 2;
    expect(actionOptions(s, 0).some((x) => x.objId === o.id)).toBe(true); // and it can be decoyed again
  });
  it('Punishment: a condemned unit that goes back to Reserves left the battlefield too', () => {
    const s = primary('punishment');
    const foe = put(s, 'p1-x0', at(s, 'central-3'));
    onTurnStart(s);
    expect(s.players[0].mission.condemned).toEqual([foe.id]);
    expect(evalCondition(s, 0, 'condemnedLeftThisTurn')).toBe(0);
    foe.status = 'reserves';
    expect(evalCondition(s, 0, 'condemnedLeftThisTurn')).toBe(1);
  });
  it('Sabotage: the 2 VP more are for where the unit is, not for the objective it sabotaged', () => {
    const s = primary('sabotage');
    const mine = s.objectives.find((x) => x.id === 'central-2')!, u = put(s, 'p0-x0', at(s, 'central-2'));
    s.phase = 'shooting';
    startAction(s, actionOptions(s, 0).find((x) => x.unitId === u.id && x.objId === mine.id)!);
    mine.controller = 0;
    onTurnEnd(s);
    expect(score(s)).toBe(3);
    row(s, u.id, at(s, 'central-3'), 'x');
    expect(evalCondition(s, 0, 'perSabotageInEnemyTerritory')).toBe(1);
  });
});

describe('Secondary Missions', () => {
  const tactical = (a: Side, b: Side = ORKS) => { const s = game(a, b); s.players[0].secMode = 'tactical'; return s; };
  it('Assassination, Tactical: 5 VP for the last CHARACTER, and still 5 VP for a card drawn after that', () => {
    const s = tactical(SM, { id: 'ORK', units: [['Boyz', 10], ['Warboss', 1]] });
    put(s, 'p1-x0', { x: 20, y: 50 }); put(s, 'p1-x1', { x: 30, y: 50 });
    expect(secondaryPreview(s, 0, 'assassination')).toBe(0);
    kill(s, 'p1-x1');
    expect(secondaryPreview(s, 0, 'assassination')).toBe(5);
    s.turn += 2;
    expect(secondaryPreview(s, 0, 'assassination')).toBe(5);
  });
  it('a unit that comes back was destroyed all the same', () => {
    const s = tactical(SM, { id: 'GC', units: [['Neophyte Hybrids', 10]] });
    s.players[1].resurgencePoints = 10;
    const neo = put(s, 'p1-x0', { x: 20, y: 45 });
    kill(s, neo.id);
    expect([neo.status, neo.cultAmbush]).toEqual(['reserves', true]);
    expect(secondaryPreview(s, 0, 'no-prisoners')).toBe(2);
  });
  // player 0 has the zone y 0 to 18 and the territory y 0 to 30
  it('Outflank: a unit with one base on its own territory is within it', () => {
    const s = tactical(SM);
    put(s, 'p0-x0', { x: 3, y: 36 });
    expect(secondaryPreview(s, 0, 'outflank')).toBe(3);
    row(s, 'p0-x0', { x: 3, y: 30.4 }, 'y');
    expect(secondaryPreview(s, 0, 'outflank')).toBe(0);
  });
  it('Beacon: any part of a base on the zone or the territory counts as within it', () => {
    const s = tactical(SM);
    const u = put(s, 'p0-x0', { x: 20, y: 36 });
    s.players[0].sec.beacon = u.id;
    const from = (y: number) => { row(s, u.id, { x: 20, y }, 'y'); return secondaryPreview(s, 0, 'beacon'); };
    expect([from(36), from(30.4), from(20), from(18.4)]).toEqual([5, 3, 3, 0]);
  });
  it('Defend Stronghold: an enemy base over the edge of your zone is an enemy unit within it', () => {
    const s = tactical(SM);
    s.objectives.find((o) => o.id === 'home-a')!.controller = 0;
    put(s, 'p1-x0', { x: 30, y: 40 });
    expect(secondaryPreview(s, 0, 'defend-stronghold')).toBe(5);
    row(s, 'p1-x0', { x: 25, y: 18.3 }, 'x');
    expect(secondaryPreview(s, 0, 'defend-stronghold')).toBe(3);
  });
  it('a card is dead only when it can never score again', () => {
    const s = tactical(SM, { id: 'ORK', units: [['Boyz', 20], ['Warboss', 1], ['Deff Dread', 1]] });
    const dead = (id: string) => secondaryDead(s, 0, id);
    put(s, 'p1-x1', { x: 30, y: 50 });
    s.players[0].sec.beacon = put(s, 'p0-x0', { x: 20, y: 36 }).id;
    // the Boyz and the Deff Dread wait in Reserves: they can still be destroyed later
    expect(['a-grievous-blow', 'assassination', 'behind-enemy-lines', 'beacon'].map(dead)).toEqual([false, false, false, false]);
    kill(s, 'p1-x0'); kill(s, 'p1-x1'); kill(s, 'p0-x0');
    // no unit of 13 left; Assassination pays 5 VP now that every CHARACTER is gone; a destroyed Beacon unit is not replaced
    expect(['a-grievous-blow', 'assassination', 'beacon'].map(dead)).toEqual([true, false, true]);
    expect(secondaryDead(tactical(SM), 0, 'assassination')).toBe(true); // an army without a CHARACTER
  });
  it('Plunder points at the terrain areas outside your territory, Outflank at the edges there', () => {
    const s = tactical(SM);
    s.terrain = buildTerrain(s.deploymentId).terrain;
    const plunder = secondaryGoal(s, 0, 'plunder'), flank = secondaryGoal(s, 0, 'outflank');
    expect(plunder.areas).toHaveLength(8);
    expect(plunder.areas.every((a) => polyCentroid(a).y > 30)).toBe(true);
    expect(flank.areas.map((a) => polyCentroid(a)).map((c) => [Math.round(c.x), Math.round(c.y)])).toEqual([[3, 45], [41, 45], [22, 57]]);
  });
});
