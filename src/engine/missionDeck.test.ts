// The Mission Deck 2026-27, card by card where the game once scored something else than the official card.
import { describe, expect, it } from 'vitest';
import { LAYOUTS } from './config';
import { killModel } from './attack';
import { answerCards, answerPick, buildTerrain, discardCards, endPhase } from './game';
import { pointInPoly, polyCentroid } from './geometry';
import { actionOptions, evalCondition, onMoveEnd, onTurnEnd, onTurnStart, scorePrimary, startAction, startOfBattle, territoryPoly } from './missions';
import { assignGuards, bankSecondary, beaconCandidates, drawCards, secondaryDead, secondaryGoal, secondaryPreview, setBeacon, setGuard } from './secondaries';
import { alive, unitById } from './state';
import { game, ORKS, put, type Side } from './testGame';
import type { GameState, PlayerId, Pt } from './types';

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
    expect(s.players[0].mission.condemned).toEqual([foe.id]); // nothing to choose from: nothing asked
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

const tactical = (a: Side, b: Side = ORKS) => { const s = game(a, b); s.players[0].secMode = 'tactical'; return s; };

describe('Secondary Missions', () => {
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
    const from = (y: number) => { row(s, u.id, { x: 20, y }, 'y'); return secondaryPreview(s, 0, 'beacon', 1); };
    expect([from(36), from(30.4), from(20), from(18.4)]).toEqual([5, 3, 3, 0]);
  });
  it('Defend Stronghold: an enemy base over the edge of your zone is an enemy unit within it', () => {
    const s = tactical(SM);
    s.objectives.find((o) => o.id === 'home-a')!.controller = 0;
    put(s, 'p1-x0', { x: 30, y: 40 });
    expect([secondaryPreview(s, 0, 'defend-stronghold'), secondaryPreview(s, 0, 'defend-stronghold', 1)]).toEqual([0, 5]); // it scores at the end of the opponent's turn
    row(s, 'p1-x0', { x: 25, y: 18.3 }, 'x');
    expect(secondaryPreview(s, 0, 'defend-stronghold', 1)).toBe(3);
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
    expect([flank.areas.length, flank.at]).toEqual([1, { x: 22, y: 57 }]);
  });
  // owner, 28 Dec 2026: three strips lay over each other and their lines ran across the board
  it('Outflank draws one band: exactly the ground that scores, on every layout', () => {
    const wrong: string[] = [];
    for (const l of LAYOUTS) for (const p of [0, 1] as const) {
      const s = tactical(SM);
      s.deploymentId = l.id;
      const { areas: [band], at } = secondaryGoal(s, p, 'outflank'), home = territoryPoly(s, p);
      for (let x = 0.37; x < 44; x += 0.9) for (let y = 0.41; y < 60; y += 0.9) {
        if (pointInPoly({ x, y }, band) !== (Math.min(x, y, 44 - x, 60 - y) <= 6 && !pointInPoly({ x, y }, home))) wrong.push(`${l.id} ${p} ${x.toFixed(1)},${y.toFixed(1)}`);
      }
      if (!pointInPoly(at!, band)) wrong.push(`${l.id} ${p} name`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('Tactical cards', () => {
  /** Player 0 with these cards in play and this deck, at the end of a turn of `turn`. */
  const hand = (cards: string[], turn: PlayerId = 0, deck = ['centre-ground', 'secure-no-mans-land', 'display-of-might']) => {
    const s = tactical(SM, { id: 'ORK', units: [['Boyz', 20], ['Boyz', 10], ['Boyz', 10]] });
    s.players[0].secActive = [...cards]; s.players[0].secDeck = [...deck];
    s.firstPlayer = 0; s.active = turn; s.phase = 'fight';
    return s;
  };
  it('every Command phase brings two new cards, however many were kept', () => {
    const s = hand(['engage-on-all-fronts', 'outflank', 'behind-enemy-lines'], 1);
    endPhase(s);
    expect([s.active, s.phase, s.round]).toEqual([0, 'command', 3]);
    expect(s.players[0].secActive).toEqual(['engage-on-all-fronts', 'outflank', 'behind-enemy-lines', 'centre-ground', 'secure-no-mans-land']);
  });
  it('a card that pays its 5 VP scores at once; one that would pay less can be kept for later', () => {
    const s = hand(['no-prisoners', 'a-grievous-blow', 'outflank']), P = s.players[0];
    kill(s, 'p1-x0');
    endPhase(s);
    expect(P.secVp).toBe(5);
    expect(s.window).toMatchObject({ kind: 'discardCards', player: 0, score: [{ id: 'no-prisoners', vp: 2 }] });
    expect(answerCards(s, [], ['outflank'])).toBeNull();
    expect([P.secVp, P.secActive, P.cp]).toEqual([5, ['no-prisoners'], 12]); // 1CP for the card, 1 for the next Command phase
    expect([s.active, s.phase]).toEqual([1, 'command']); // the turn went on from the question
    // the end of the opponent's turn: the kept card can score, nothing can be discarded
    kill(s, 'p1-x1'); kill(s, 'p1-x2');
    s.phase = 'fight';
    endPhase(s);
    expect(s.window).toMatchObject({ player: 0, score: [{ id: 'no-prisoners', vp: 4 }] });
    expect(answerCards(s, ['no-prisoners'], [])).toBeNull();
    expect(P.secVp).toBe(9);
    expect([s.active, s.phase, s.round]).toEqual([0, 'command', 3]);
  });
  it('what happened before the question happens once: the Primary is not scored again after it', () => {
    const s = hand(['outflank']), P = s.players[0];
    P.primaryId = 'purge-and-secure';
    put(s, 'p0-x0', at(s, 'central-2')); put(s, 'p1-x1', at(s, 'expansion-4'));
    onTurnStart(s);
    kill(s, 'p1-x1', 'p0-x0');
    endPhase(s);
    const vp = P.vp;
    expect(vp).toBeGreaterThan(0);
    expect(s.window?.kind).toBe('discardCards');
    answerCards(s, [], []);
    expect([P.vp, P.secActive, s.active]).toEqual([vp, ['outflank'], 1]);
  });
  it('nothing is asked when no card is due and no CP can be gained this round', () => {
    const s = hand(['outflank']);
    s.players[0].cpGain = { round: s.round, n: 1 };
    endPhase(s);
    expect([s.window, s.active]).toEqual([null, 1]);
  });
  it('a card the limit of 15 VP a round leaves nothing for stays in play', () => {
    const s = hand(['no-prisoners']);
    s.players[0].secByRound[s.round] = 15;
    expect(bankSecondary(s, 0, 'no-prisoners', 2)).toBe(0);
    expect(s.players[0].secActive).toEqual(['no-prisoners']);
  });
  it('cards are discarded only in the own turn', () => {
    expect(discardCards(hand(['outflank'], 1), 0, ['outflank'])).toMatch(/own turn/);
  });
  it('Defend Stronghold drawn in the first battle round goes back into the deck for another card', () => {
    const s = hand([], 0, ['defend-stronghold', 'centre-ground', 'outflank']);
    s.round = 1;
    drawCards(s, 0, 1);
    expect(s.window).toBeNull();
    expect([s.players[0].secActive, [...s.players[0].secDeck].sort()]).toEqual([['centre-ground'], ['defend-stronghold', 'outflank']]);
  });
  it('Plunder and Cleanse drawn together: a person may change one of them, a bot does', () => {
    const draw = (bots: PlayerId[] = []) => { const s = hand([], 0, ['plunder', 'cleanse', 'centre-ground', 'outflank']); s.bots = bots; drawCards(s, 0, 2); return s; };
    const s = draw(), P = s.players[0];
    expect(s.window).toMatchObject({ kind: 'pick', rule: 'Plunder', ids: ['new', 'keep'] });
    answerPick(s, ['new']);
    expect([s.window, P.secActive, [...P.secDeck].sort()]).toEqual([null, ['cleanse', 'centre-ground'], ['outflank', 'plunder']]);
    const kept = draw();
    answerPick(kept, ['keep']);
    expect(kept.window).toMatchObject({ kind: 'pick', rule: 'Cleanse' });
    answerPick(kept, ['keep']);
    expect([kept.window, kept.players[0].secActive]).toEqual([null, ['plunder', 'cleanse']]);
    expect(draw([0]).players[0].secActive).toEqual(['cleanse', 'centre-ground']);
  });
  it('A Grievous Blow with no unit of 13 or more on the battlefield is discarded for another card', () => {
    const s = hand([], 0, ['a-grievous-blow', 'centre-ground', 'outflank']);
    drawCards(s, 0, 1); // the 20 Boyz are in Reserves
    answerPick(s, ['new']);
    expect([s.players[0].secActive, s.players[0].secDeck]).toEqual([['centre-ground'], ['outflank']]);
    const big = hand([], 0, ['a-grievous-blow', 'centre-ground']);
    put(big, 'p1-x0', { x: 20, y: 50 });
    drawCards(big, 0, 1);
    expect([big.window, big.players[0].secActive]).toEqual([null, ['a-grievous-blow']]);
  });
});

describe('What a card lets a player select', () => {
  const orks = (...units: [string, number][]): Side => ({ id: 'ORK', units });
  it('Punishment: up to three enemy units on objectives or that destroyed a unit, those that leave the soonest first; else any one', () => {
    const start = (bots: PlayerId[] = []) => {
      const s = primary('punishment', SM, orks(['Boyz', 20], ['Dakkajet', 1], ['Warboss', 1], ['Boyz', 10], ['Deff Dread', 1]));
      s.bots = bots;
      put(s, 'p1-x0', at(s, 'central-3')); put(s, 'p1-x1', at(s, 'home-d')); put(s, 'p1-x2', at(s, 'central-2'));
      put(s, 'p1-x3', { x: 4, y: 56 }); put(s, 'p1-x4', { x: 40, y: 30 });
      put(s, 'p0-x0', { x: 40, y: 25 });
      s.turn -= 1; kill(s, 'p0-x0', 'p1-x4'); s.turn += 1;
      onTurnStart(s);
      return s;
    };
    const s = start();
    expect(s.window).toMatchObject({ kind: 'pick', player: 0, rule: 'Punishment', of: 'unit', n: 3, ids: ['p1-x1', 'p1-x2', 'p1-x4', 'p1-x0'] });
    answerPick(s, ['p1-x0']);
    expect([s.window, s.players[0].mission.condemned]).toEqual([null, ['p1-x0']]);
    expect(start([0]).players[0].mission.condemned).toEqual(['p1-x1', 'p1-x2', 'p1-x4']);
    const none = primary('punishment', SM, orks(['Boyz', 10], ['Boyz', 20]));
    put(none, 'p1-x0', { x: 4, y: 56 }); put(none, 'p1-x1', { x: 16, y: 56 });
    onTurnStart(none);
    expect(none.window).toMatchObject({ n: 1, ids: ['p1-x0', 'p1-x1'] });
  });
  it('Locate and Deny: five terrain areas outside the own deployment zone, not fewer', () => {
    const start = (bots: PlayerId[] = []) => {
      const s = primary('locate-and-deny');
      s.terrain = buildTerrain(s.deploymentId).terrain; s.bots = bots;
      startOfBattle(s);
      return s;
    };
    const s = start(), ids = (s.window as { ids: string[] }).ids;
    expect(s.window).toMatchObject({ kind: 'pick', rule: 'Locate and Deny', of: 'area', n: 5 });
    expect(ids.every((id) => polyCentroid(s.terrain.find((t) => t.id === id)!.poly).y > 18)).toBe(true);
    answerPick(s, ids.slice(0, 4));
    expect([s.window?.kind, s.markers.length]).toEqual(['pick', 0]);
    answerPick(s, ids.slice(2, 7));
    expect([s.window, s.markers.map((m) => m.terrainId)]).toEqual([null, ids.slice(2, 7)]);
    expect(start([0]).markers.map((m) => m.terrainId)).toEqual(ids.slice(0, 5));
  });
  it('Sensor Sweep: the player says which marker goes, and the Primary Mission scores after that', () => {
    const s = primary('locate-and-deny');
    s.terrain = buildTerrain(s.deploymentId).terrain;
    const [a, b] = s.terrain.filter((t) => t.kind !== 'objective-area' && !t.objectiveId && polyCentroid(t.poly).y > 18);
    s.markers = [a, b].map((t, i) => ({ id: `m${i}`, kind: 'locate', owner: 0, terrainId: t.id, ...polyCentroid(t.poly) }));
    const sweeper = put(s, 'p0-x0', at(s, 'central-2'));
    put(s, 'p0-x1', polyCentroid(a.poly)); // it holds the area of the first marker
    s.objectives.find((o) => o.id === 'central-2')!.controller = 0;
    s.phase = 'shooting';
    startAction(s, actionOptions(s, 0).find((x) => x.unitId === sweeper.id && x.action === 'sensor-sweep')!);
    s.phase = 'fight';
    endPhase(s);
    expect(s.window).toMatchObject({ kind: 'pick', rule: 'Sensor Sweep', of: 'area', ids: [b.id, a.id] });
    expect([s.markers.length, s.players[0].vp]).toEqual([2, 0]);
    answerPick(s, [b.id]);
    expect([s.markers.map((m) => m.terrainId), s.players[0].vp, s.active]).toEqual([[a.id], 4, 1]);
  });
  it('A Tempting Target: the opponent selects it, the objective that is the hardest to reach first', () => {
    const draw = (bots: PlayerId[] = []) => {
      const s = tactical(SM);
      s.bots = bots; s.players[0].secDeck = ['a-tempting-target'];
      put(s, 'p0-x0', { x: 38, y: 16 });
      drawCards(s, 0, 1);
      return s;
    };
    const s = draw();
    expect(s.window).toMatchObject({ kind: 'pick', player: 1, rule: 'A Tempting Target', of: 'objective', ids: ['expansion-4', 'central-3', 'central-2', 'expansion-1'] });
    answerPick(s, ['central-2']);
    expect(s.players[0].sec.temptingTarget).toBe('central-2');
    expect(draw([1]).players[0].sec.temptingTarget).toBe('expansion-4');
  });
  it('Burden of Trust: every objective has a guard, near or far, and the player changes them in the own Command phase only', () => {
    const s = tactical(SM), P = s.players[0], guard = (id: string) => P.sec.guards.find((g) => g.objId === id)?.unitId;
    P.secActive = ['burden-of-trust'];
    put(s, 'p0-x0', at(s, 'home-a')); put(s, 'p0-x1', { x: 30, y: 24 });
    assignGuards(s, 0);
    expect(s.objectives.map((o) => guard(o.id))).toEqual(s.objectives.map((o) => (o.id === 'home-a' ? 'p0-x0' : 'p0-x1')));
    expect(setGuard(s, 0, 'home-a', 'p0-x1')).toBeNull(); // it is on its way there
    expect([guard('home-a'), guard('expansion-1')]).toEqual(['p0-x1', 'p0-x1']);
    expect(setGuard(s, 0, 'home-a', 'p1-x0')).toMatch(/on the battlefield/);
    s.objectives.find((o) => o.id === 'home-a')!.controller = 0;
    const worth = () => secondaryPreview(s, 0, 'burden-of-trust', 1);
    expect(worth()).toBe(0);
    put(s, 'p0-x1', at(s, 'home-a'));
    expect(worth()).toBe(2);
    s.phase = 'movement';
    expect(setGuard(s, 0, 'home-a', 'p0-x0')).toMatch(/Command phase/);
  });
  it('Beacon: a unit on the battlefield or in a transport there, in the Command phase in which the card is drawn', () => {
    const s = tactical({ id: 'SM', units: [['Intercessor Squad', 5], ['Rhino', 1], ['Intercessor Squad', 5], ['Rhino', 1], ['Intercessor Squad', 5], ['Intercessor Squad', 5]] });
    const ride = (id: string, on: string) => { const u = unitById(s, id); u.status = 'embarked'; u.embarkedIn = on; };
    put(s, 'p0-x0', { x: 10, y: 10 }); put(s, 'p0-x1', { x: 20, y: 10 });
    ride('p0-x2', 'p0-x1'); ride('p0-x4', 'p0-x3'); // the second Rhino waits in Reserves
    s.players[0].secDeck = ['beacon'];
    drawCards(s, 0, 1);
    expect(s.players[0].sec.beacon).toBe('p0-x1'); // the fastest, until the player says otherwise
    expect(beaconCandidates(s, 0).map((u) => u.id)).toEqual(['p0-x0', 'p0-x1', 'p0-x2']);
    expect(setBeacon(s, 0, 'p0-x2')).toBeNull();
    s.phase = 'movement';
    expect(setBeacon(s, 0, 'p0-x0')).not.toBeNull();
    s.phase = 'command'; s.turn += 2;
    expect([beaconCandidates(s, 0), s.players[0].sec.beacon]).toEqual([[], 'p0-x2']);
  });
});
