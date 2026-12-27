import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { game, ORKS, put } from '../../engine/testGame';
import type { GameState, ObjectiveState } from '../../engine/types';
import { fxTags } from '../battle/shared';
import { objectiveFacts, signsOf, squadNumbers, telling, unitFacts, whyNot } from './facts';
import { scoresQuarters } from './Ground';
import { holderOf } from './Objectives';

const words = (f: { text: string }[]) => f.map((x) => x.text);
const MARINES = { id: 'SM', det: 'Gladius Task Force', units: [['Intercessor Squad', 5], ['Intercessor Squad', 5], ['Hellblaster Squad', 5]] } as Parameters<typeof game>[0];

describe('what the map says of a unit', () => {
  it('numbers the squads that share a name, and only those', () => {
    const s = game(MARINES);
    expect([...squadNumbers(s.units)]).toEqual([['p0-x0', 1], ['p0-x1', 2]]);
  });

  it('shows at most two signs, the most pressing first', () => {
    const s = game(MARINES), u = put(s, 'p0-x0', { x: 20, y: 20 });
    expect(signsOf(s, u)).toEqual([]);
    s.players[1].oathTarget = u.id;
    s.pendingActions.push({ player: 0, unitId: u.id, action: 'cleanse', turn: s.turn });
    u.battleShocked = true;
    expect(signsOf(s, u).map((x) => x.icon)).toEqual(['shocked', 'aim']);
    expect(words(unitFacts(s, u))).toEqual(expect.arrayContaining(['Battle-shocked', 'Action: Cleanse']));
  });

  it('tells a unit in terrain is hidden, and from where', () => {
    const s = game(MARINES), plate = s.terrain[0], mid = plate.poly.reduce((a, p) => ({ x: a.x + p.x / plate.poly.length, y: a.y + p.y / plate.poly.length }), { x: 0, y: 0 });
    const u = put(s, 'p0-x0', mid);
    expect(words(unitFacts(s, u)).join()).not.toContain('Hidden');
    plate.category = 'light';
    s.terrain = [...s.terrain];
    expect(words(unitFacts(s, u))).toContain('Hidden beyond 15"');
    expect(signsOf(s, u).map((x) => x.icon)).toContain('hidden');
    u.shotTurn = s.turn;
    expect(words(unitFacts(s, u)).join()).not.toContain('Hidden beyond 15" ');
  });

  it('marks a unit riled up by a rule of its own, not every Ork after a Waaagh!', () => {
    const s = game({ id: 'ORK', det: 'War Horde', units: [['Boyz', 10]] }, { id: 'SM', units: [['Intercessor Squad', 5]] }), u = put(s, 'p0-x0', { x: 20, y: 20 });
    s.players[0].riledUntilTurn = s.turn;
    expect(words(unitFacts(s, u))).toContain('Riled up');
    expect(signsOf(s, u)).toEqual([]);
    s.players[0].riledUntilTurn = -1;
    u.riledUntil = s.turn;
    expect(signsOf(s, u).map((x) => x.icon)).toEqual(['waaagh']);
  });

  it('marks what a card tells apart, not what it says of every enemy or every objective', () => {
    const s = game(MARINES, { ...ORKS, units: [['Boyz', 10], ['Gretchin', 11]] });
    put(s, 'p1-x0', { x: 10, y: 50 }); put(s, 'p1-x1', { x: 30, y: 50 });
    const all = s.objectives.map((o) => o.id), goal = (units: string[], objectives: string[]) => ({ id: 'x', name: 'X', todo: '', units, objectives, areas: [], circles: [] });
    expect(telling(s, 0, [goal(['p1-x0', 'p1-x1'], all)])[0]).toMatchObject({ units: [], objectives: [] });
    expect(telling(s, 0, [goal(['p1-x0'], all.slice(1))])[0]).toMatchObject({ units: ['p1-x0'], objectives: all.slice(1) });
  });

  it('says what an effect does in plain words, a loss apart from a gain', () => {
    expect(fxTags({ attack: 'melee', attacks: 1, reroll: ['hits1', 'wounds'], abilities: ['lethal hits: monster/vehicle'] })).toEqual([
      ['+1 Attacks in melee', true], ['Re-roll Hit rolls of 1 in melee', true], ['Re-roll Wound rolls in melee', true], ['[LETHAL HITS] in melee against MONSTER/VEHICLE', true]]);
    expect(fxTags({ hit: -1, move: 2, defend: { vs: 'ranged', hit: -1, inv: 4 } })).toEqual([
      ['−1 to hit', false], ['+2" Move', true], ['−1 to be hit at range', true], ['4+ invulnerable save at range', true]]);
  });
});

describe('what the map says of an objective', () => {
  const o = (x: Partial<ObjectiveState>) => ({ id: 'o', x: 1, y: 1, terrainId: 't', controller: null, type: 'central', ...x }) as ObjectiveState;
  it('is held by the side with more on it, and a secured one stays with its holder until the other has more', () => {
    expect([holderOf(o({}), [3, 1]), holderOf(o({}), [2, 2]), holderOf(o({}), [0, 0])]).toEqual([0, null, null]);
    expect([holderOf(o({ secured: 1 }), [0, 0]), holderOf(o({ secured: 1 }), [2, 2]), holderOf(o({ secured: 1 }), [3, 2])]).toEqual([1, 1, 0]);
  });
  it('carries what was done to it', () => {
    const s = game(MARINES), x = s.objectives[0];
    expect(objectiveFacts(s, x)).toEqual([]);
    x.secured = 0; x.warded = 0; x.mutated = 1; s.players[0].vowed = [x.id];
    expect(words(objectiveFacts(s, x))).toEqual(['Secured', 'Vowed', 'Warded, no Daemons within 6"', 'Mutated ground']);
  });
  it('the quarters of the table are drawn only for a player whose card counts them', () => {
    const s = { round: 1, players: [{ primaryId: 'reconnaissance-sweep' }, { primaryId: 'meatgrinder' }] } as unknown as GameState;
    expect([scoresQuarters(s, 0), scoresQuarters(s, 1)]).toEqual([true, false]);
    s.round = 6;
    expect(scoresQuarters(s, 0)).toBe(false);
  });
});

describe('why a unit cannot stand there', () => {
  it('has a short reason for every text of the engine', () => {
    const code = fs.readFileSync('src/engine/game.ts', 'utf8');
    const texts = [...code.matchAll(/errors(?:\.push\(|: \[)(`[^`]*|'[^']*)/g)].map((m) => m[1].slice(1).replace(/\$\{[^}]*\}/g, 'engaged')).filter((t) => t && t !== 'engaged engaged' && !t.startsWith('This unit'));
    expect(texts.length).toBeGreaterThan(30);
    expect(texts.filter((t) => whyNot([t])[0].text === 'Not allowed here')).toEqual([]);
  });
  it('and it is the right one', () => {
    const why: [string, string][] = [
      ['Boy ends on a wall', 'On a wall'], ['Boy is in base contact with an enemy and cannot move', 'Touches an enemy, cannot move'], ['Must charge Boyz too (it must end engaged with it)', 'Must charge another unit too'],
      ['Must end engaged with the target Boyz', 'Must end engaged'], ['Cannot end engaged with a unit that was not a target (Boyz)', 'Too near an enemy'], ['Cannot end within Engagement Range (2") of an enemy', 'Too near an enemy'],
      ['Must be more than 8" from all enemy units', 'Too near an enemy'], ['Infiltrators must be more than 8" from the enemy deployment zone', 'Too near the enemy zone'], ['Must be set up wholly within your deployment zone', 'Outside your zone'],
      ['Cannot be set up in the enemy deployment zone before battle round 3', 'In the enemy zone'], ['Must be set up wholly within 3" of the transport', 'Too far from the transport'], ['After a pile-in move the unit must be engaged', 'Must end engaged'],
    ];
    for (const [text, short] of why) expect([text, whyNot([text])[0].text]).toEqual([text, short]);
    expect(words(whyNot(['Boy moved 7.0", more than 6.0"', 'Nob moved 8.0", more than 6.0"', 'Boy overlaps another model']))).toEqual(['Too far', 'On another model']);
  });
});
