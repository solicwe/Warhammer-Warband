import { describe, expect, it } from 'vitest';
import { FX_MS, type ActiveFx } from '../BattleFx';
import { game, put } from '../../engine/testGame';
import { outOfReach } from './outOfReach';
import { falling, recoil, shownWounds } from './struck';

describe('a model under fire', () => {
  const s = game({ id: 'SM', units: [['Redemptor Dreadnought', 1]] }), u = put(s, 'p0-x0', { x: 20, y: 20 }), m = u.models[0], full = m.wounds;
  const hit = (dead: boolean): ActiveFx[] => [{ t0: 0, e: { seq: 1, kind: 'attack', from: { x: 20, y: 40 }, to: { x: 20, y: 20 }, targetId: u.id, dmg: 5, hits: 3, killed: dead ? 1 : 0, deadIds: dead ? [m.id] : [] } } as unknown as ActiveFx];
  const at = (f: number) => f * FX_MS.attack;

  it('keeps the Wounds it had until the blow lands, and is thrown back, away from the shooter', () => {
    m.wounds = full - 5;
    expect([shownWounds(u, m, hit(false), at(0.2)).wounds, shownWounds(u, m, hit(false), at(0.6)).wounds]).toEqual([full, full - 5]);
    const max = Math.min(...Array.from({ length: 30 }, (_, i) => recoil(u, m, hit(false), at(0.1 + i * 0.015))?.y ?? 0));
    expect(max).toBeLessThan(-0.1);
    expect(recoil(u, m, hit(false), at(0.9))).toBeUndefined();
  });

  it('falls after the blow, not before the dice are shown', () => {
    m.dead = true; m.wounds = 0;
    expect([falling(u, m, hit(true), at(0.3)), falling(u, m, hit(true), at(0.8))]).toEqual([true, false]);
    expect(shownWounds(u, m, hit(true), at(0.65)).fading).toBeGreaterThan(0);
    m.dead = false; m.wounds = full;
  });
});

describe('enemies out of reach', () => {
  it('are those the picked unit has no target in; before the Shooting phase none', () => {
    const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] }, { id: 'ORK', units: [['Boyz', 10], ['Gretchin', 11]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 30 }); const far = put(s, 'p1-x1', { x: 20, y: 56 });
    s.phase = 'movement';
    expect(outOfReach(s, 0, 'p0-x0', []).size).toBe(0);
    s.phase = 'shooting';
    const out = outOfReach(s, 0, 'p0-x0', ['p1-x0']);
    expect([out.size, far.models.every((x) => out.has(x.id))]).toEqual([far.models.length, true]);
  });

  it('with no unit picked, are those only a nearer unit could target: a hidden unit', () => {
    const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] }, { id: 'ORK', units: [['Boyz', 10], ['Gretchin', 11]] });
    s.terrain = [{ id: 'a', kind: 'ruin', label: '', category: 'light', height: 2, walls: [], poly: [{ x: 10, y: 44 }, { x: 30, y: 44 }, { x: 30, y: 58 }, { x: 10, y: 58 }] }];
    put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 40, y: 50 }); const hidden = put(s, 'p1-x1', { x: 20, y: 51 });
    s.phase = 'shooting';
    expect([...outOfReach(s, 0, null, [])].sort()).toEqual(hidden.models.map((m) => m.id).sort());
    hidden.shotTurn = s.turn - 1;
    expect(outOfReach(s, 0, null, []).size).toBe(0);
  });
});
