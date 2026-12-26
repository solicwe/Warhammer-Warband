// Explosives (15.06): the model that throws is the one that must see the enemy and be close enough.
import { describe, expect, it } from 'vitest';
import { botExplosives } from '../ai/botStrats';
import { game, put, type Side } from '../engine/testGame';
import { alive } from '../engine/state';
import type { TerrainPiece } from '../engine/types';
import { canThrow, explosivesTargets, throwExplosives } from './explosives';

const OWN: Side = { id: 'SM', units: [['Intercessor Squad', 5]] }, FOE: Side = { id: 'ORK', units: [['Nobz', 5]] };
const ready = () => {
  const s = game(OWN, FOE);
  s.phase = 'shooting';
  return { s, u: put(s, 'p0-x0', { x: 20, y: 20 }), t: put(s, 'p1-x0', { x: 20, y: 28 }) };
};

describe('Explosives', () => {
  it('needs one model with explosives that is within 8" and sees the enemy itself', () => {
    const { s, u, t } = ready();
    expect(explosivesTargets(s, u).map((x) => x.id)).toEqual([t.id]);
    // one model steps out: it alone sees past the ruin, but from more than 8" away
    const [scout, ...rest] = alive(u);
    const poly = [{ x: 8, y: 23 }, { x: 32, y: 23 }, { x: 32, y: 25 }, { x: 8, y: 25 }];
    s.terrain = [...s.terrain, { id: 'ruin', kind: 'ruin', label: 'ruin', category: 'dense', height: 5, poly, walls: [] } as unknown as TerrainPiece];
    Object.assign(scout, { x: 35, y: 26 });
    expect(rest.length).toBe(4);
    expect(explosivesTargets(s, u)).toEqual([]);
    expect(botExplosives(s, u)).toBe(false);
    expect(s.players[0].cp).toBe(10);
  });

  it('is thrown once: six dice, a command point, and each 4+ is a mortal wound', () => {
    const { s, u, t } = ready();
    expect(canThrow(s, u)).toBe(true);
    const left = () => t.models.reduce((n, m) => n + (m.dead ? 0 : m.wounds), 0), before = left();
    const { dice, wounds } = throwExplosives(s, u, t);
    expect(dice).toHaveLength(6);
    expect(wounds).toBe(dice.filter((x) => x >= 4).length);
    expect(before - left()).toBe(wounds);
    expect(s.players[0].cp).toBe(9);
    expect(canThrow(s, u)).toBe(false);
  });

  it('not after an Advance, nor while engaged', () => {
    const { s, u } = ready();
    u.move = 'advance';
    expect(canThrow(s, u)).toBe(false);
    u.move = null;
    put(s, 'p1-x0', { x: 20, y: 23 });
    expect(canThrow(s, u)).toBe(false);
  });
});
