import { describe, expect, it } from 'vitest';
import { groundHeld } from '../../engine/missions';
import { game, put } from '../../engine/testGame';
import { armyGround } from './armyGround';

const boyz = { id: 'ORK', units: [['Boyz', 10]] } as Parameters<typeof game>[1];

describe("the ground an army's rule gives power to", () => {
  it('is named after the rule, for the four armies that have one', () => {
    const name = (id: string, det: string, unit: string, n: number) => armyGround(game({ id, det, units: [[unit, n]] }, boyz), 0)?.name;
    expect(name('TS', 'Hexwarp Thrallband', 'Rubric Marines', 5)).toBe('Flow of Magic');
    expect(name('TS', 'Grand Coven', 'Rubric Marines', 5)).toBeUndefined();
    expect(name('CD', 'Daemonic Incursion', 'Bloodletters', 10)).toBe('Shadow of Chaos');
    expect(name('GK', 'Warpbane Task Force', 'Purifier Squad', 5)).toBe('Hallowed Ground');
    expect(name('NEC', 'Canoptek Court', 'Necron Warriors', 10)).toBe('Power Matrix');
    expect(name('NEC', 'Awakened Dynasty', 'Necron Warriors', 10)).toBeUndefined();
  });

  it("holds No Man's Land for the phase at whose start the army controls half of the objectives there", () => {
    const s = game({ id: 'NEC', det: 'Canoptek Court', units: [['Necron Warriors', 10]] }, boyz);
    s.phase = 'movement';
    s.objectives.forEach((o) => { o.controller = 1; });
    expect(groundHeld(s, 0)).toMatchObject({ nml: false, opp: false });
    s.objectives.forEach((o) => { o.controller = 0; });
    expect(armyGround(s, 0)?.held).toMatchObject({ nml: false, opp: false }); // won in the middle of the phase
    s.phase = 'shooting';
    expect(armyGround(s, 0)?.held).toMatchObject({ nml: true, opp: true });
  });

  it('reaches 6" round Purifier Squads', () => {
    const s = game({ id: 'GK', det: 'Warpbane Task Force', units: [['Purifier Squad', 5]] }, boyz), u = put(s, 'p0-x0', { x: 20, y: 30 });
    expect(armyGround(s, 0)?.near).toHaveLength(5);
    expect(armyGround(s, 0)?.near[0].r).toBeCloseTo(u.models[0].r + 6);
  });
});
