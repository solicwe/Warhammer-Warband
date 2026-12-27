import { describe, expect, it } from 'vitest';
import { cond, inPowerMatrix } from '../rules-engine/effects';
import { keepAway, validatePlacement } from './game';
import { game, put, type Side } from './testGame';
import { alive } from './state';

// the table of testGame: player 0's zone is y 0 to 18, player 1's 42 to 60
const CAPTAIN: Side = { id: 'SM', units: [['Captain', 1]] };

describe('zones and what is within them', () => {
  it('a unit is within a zone when any part of a base is', () => {
    const s = game(CAPTAIN), u = put(s, 'p0-x0', { x: 20, y: 18.5 }), is = (c: string, y: number) => { u.models[0].y = y; return cond(c, { s, A: u, holder: u, T: u }); };
    expect(u.models[0].r).toBeCloseTo(0.79, 1);
    expect([is('inOwnDz', 17), is('inOwnDz', 18.5), is('inOwnDz', 19)]).toEqual([true, true, false]);
    expect([is('targetInOwnDz', 18.5), is('targetInOwnDz', 19)]).toEqual([true, false]);
    expect([is('inEnemyDz', 41), is('inEnemyDz', 41.5), is('inEnemyDz', 43)]).toEqual([false, true, true]);
  });

  it('Tactical Alchemy: an objective the army controls outside its deployment zone, wherever the rest of the unit stands', () => {
    const s = game({ id: 'LoV', units: [['Hearthkyn Warriors', 10]] }), out = s.objectives.find((o) => o.y > 18 && o.y < 25)!, home = s.objectives.find((o) => o.y < 18)!;
    const u = put(s, 'p0-x0', { x: out.x, y: 18 }), holds = () => cond('onControlledOutsideOwnDz', { s, A: u, holder: u });
    s.objectives.forEach((o) => { o.controller = null; });
    expect(holds()).toBe(false);
    out.controller = 0;
    expect(alive(u).some((m) => m.y < 18)).toBe(true);
    expect(holds()).toBe(true);
    out.controller = null; home.controller = 0;
    put(s, 'p0-x0', home);
    expect(holds()).toBe(false);
  });

  it('Power Matrix: a unit across No Man’s Land and the enemy zone is in it while the army holds both', () => {
    const s = game({ id: 'NEC', det: 'Canoptek Court', units: [['Necron Warriors', 10]] }), u = put(s, 'p0-x0', { x: 12, y: 42 }), hold = (nml: number | null, opp: number | null, phase: 'movement' | 'shooting') => {
      s.objectives.forEach((o) => { o.controller = (o.y > 42 ? opp : o.y > 18 ? nml : null) as 0 | null; });
      s.phase = phase;
      return inPowerMatrix(s, u);
    };
    expect([alive(u).some((m) => m.y < 42), alive(u).some((m) => m.y > 42)]).toEqual([true, true]);
    expect(hold(0, null, 'movement')).toBe(false);
    expect(hold(0, 0, 'shooting')).toBe(true);
  });

  it('the distance the map shows for an arriving unit is the one its placement is checked with', () => {
    const s = game({ id: 'SM', units: [['Assault Intercessors With Jump Packs', 5]] }, { id: 'TAU', units: [['Darkstrider', 1], ['Breacher Team', 10]] });
    const u = s.units.find((x) => x.id === 'p0-x0')!, jammer = put(s, 'p1-x0', { x: 10, y: 50 }), plain = put(s, 'p1-x1', { x: 34, y: 50 });
    s.phase = 'movement';
    expect([keepAway(s, u, plain, 'ingress'), keepAway(s, u, plain, 'deepStrike'), keepAway(s, u, jammer, 'deepStrike'), keepAway(s, u, jammer, 'infiltrate')]).toEqual([8, 8, 12, 8]);
    const [m] = jammer.models, model = u.models[0];
    const errors = (gap: number) => validatePlacement(s, u, new Map([[model.id, { x: m.x, y: m.y - m.r - gap - model.r }]]), 'deepStrike', model.id).errors.join();
    expect(errors(11.8)).toBe('Cannot be set up within 12" of Darkstrider');
    expect(errors(12.2)).toBe('');
  });
});
