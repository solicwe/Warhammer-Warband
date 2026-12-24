// Healing (Core Rules 02.02.04) and models that come back (01.02.03).
import { describe, expect, it } from 'vitest';
import { killModel } from './attack';
import { coherencyProblems, gap } from './geometry';
import { heal, healUnit, revive } from './healing';
import { alive, engagedEnemies, unitById, unitDistance } from './state';
import { game, put, type Side } from './testGame';
import type { GameState, ModelState } from './types';

const AGGRESSORS: Side = { id: 'SM', units: [['Aggressor Squad', 6]] }; // (3 Wounds each)
const fell = (s: GameState, m: ModelState) => { killModel(s, unitById(s, 'p0-x0'), m); return m; };
const start = (a = AGGRESSORS) => { const s = game(a); put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 40, y: 56 }); return { s, u: unitById(s, 'p0-x0') }; };

describe('healing', () => {
  it('"one model regains N wounds": the one that gains the most, and what is left over is lost', () => {
    const { s, u } = start(), [a, b, c] = u.models;
    a.wounds = 2; b.wounds = 1; fell(s, c);
    expect(heal(s, u, 3)).toBe(2);
    expect([a.wounds, b.wounds, c.dead]).toEqual([2, 3, true]);
  });

  it('"your unit heals N wounds": wound by wound, then a destroyed model is back with one wound', () => {
    const { s, u } = start(), [a, b, c] = u.models;
    a.wounds = 2; fell(s, b); fell(s, c);
    expect(healUnit(s, u, 3, 'test')).toBe(3);
    expect(a.wounds).toBe(3);
    expect(alive(u)).toHaveLength(5);
    expect([b, c].filter((m) => !m.dead).map((m) => m.wounds)).toEqual([2]); // the second wound came back with it, the third healed it
    expect(healUnit(s, u, 99, 'test')).toBe(4);
    expect(alive(u).map((m) => m.wounds)).toEqual([3, 3, 3, 3, 3, 3]);
  });

  it('a CHARACTER does not come back', () => {
    const { s, u } = start({ id: 'SM', units: [['Intercessor Squad', 5], ['Captain', 1, { attachTo: 'x0' }]] });
    const cap = u.models.find((m) => m.isCharacter)!;
    fell(s, cap);
    expect([healUnit(s, u, 3, 'test'), revive(s, u, 1), cap.dead]).toEqual([0, 0, true]);
  });
});

describe('a model that comes back', () => {
  it('stands in coherency, on no other model, and engages no enemy its unit does not fight', () => {
    const { s, u } = start(), m = u.models[0], left = u.models.slice(1).sort((a, b) => a.x - b.x)[0];
    const at = { x: left.x - 2 * m.r - 1.9, y: left.y }; // it stood 1.9" out of its squad
    Object.assign(m, at); fell(s, m);
    const boyz = put(s, 'p1-x0', { x: at.x - 12, y: at.y });
    while (unitDistance(u, boyz) > 2.2) for (const x of boyz.models) x.x += 0.1; // Orks where it fell, just out of Engagement Range
    expect(boyz.models.some((o) => gap(o, { ...m, ...at }) < 0)).toBe(true);
    expect(revive(s, u, 1)).toBe(1);
    expect([m.wounds, engagedEnemies(s, u).length]).toEqual([3, 0]);
    expect(coherencyProblems(alive(u).map((x) => ({ x: x.x, y: x.y })), 2, 9, alive(u).map((x) => x.r))).toHaveLength(0);
    for (const o of s.units.flatMap(alive)) if (o !== m) expect(gap(o, m)).toBeGreaterThan(-0.02);
  });

  it('may stand next to an enemy its unit is already engaged with', () => {
    const { s, u } = start(), m = u.models[0];
    const boyz = put(s, 'p1-x0', { x: 20, y: 28 }), d = unitDistance(u, boyz) - 0.5;
    for (const x of boyz.models) x.y -= d;
    fell(s, m);
    expect(engagedEnemies(s, u).map((e) => e.id)).toEqual([boyz.id]);
    expect([revive(s, u, 1), engagedEnemies(s, u).length]).toEqual([1, 1]);
  });

  it('needs room in the transport its unit is in', () => {
    const inside = (models: number) => {
      const s = game({ id: 'SM', units: [['Rhino', 1], ['Intercessor Squad', models]] }), rhino = put(s, 'p0-x0', { x: 20, y: 20 }), u = unitById(s, 'p0-x1');
      killModel(s, u, u.models[0]);
      Object.assign(u, { status: 'embarked', embarkedIn: rhino.id });
      return { s, u, rhino };
    };
    const a = inside(10);
    expect(revive(a.s, a.u, 1)).toBe(1);
    const b = inside(10);
    b.rhino.transport!.capacity = 9;
    expect([revive(b.s, b.u, 1), alive(b.u).length]).toEqual([0, 9]);
  });
});
