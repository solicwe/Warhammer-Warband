// Every Battle-shock test is the same roll: in the Battle-shock step or forced by a rule, with the same dice and modifiers.
import { describe, expect, it } from 'vitest';
import { rollBattleShock } from './game';
import { alive, unitById } from './state';
import { asked, card, game, put, type Side } from './testGame';
import type { GameState } from './types';
import { addTimed, bestLd } from '../rules-engine/effects';
import { shockNeeds, shockTest } from '../rules-engine/activations';
import { answerReaction, applyDetachmentStratagem } from '../rules-engine/stratagems';

/** The dice and the total of a test of this unit, rolled on a copy: in the Battle-shock step, then forced by a rule. */
function tests(s: GameState, id: string, mod = 0) {
  const roll = (forced: boolean) => {
    const c = structuredClone(s);
    c.shockTests = [{ unitId: id, result: null, passed: null, ...(mod ? { mod } : {}) }];
    if (forced) shockTest(c, unitById(c, id), mod, 'test'); else rollBattleShock(c, id);
    const fx = c.fx!.filter((f) => f.kind === 'roll').at(-1);
    if (fx?.kind !== 'roll') return null;
    return { dice: fx.dice.length, add: Number(/^-?\d+/.exec(fx.result!)![0]) - fx.dice.reduce((a, x) => a + x, 0), need: Number(/Ld (\d+)/.exec(fx.result!)![1]) };
  };
  const step = roll(false), told = shockNeeds(s, unitById(s, id), mod); // what the Command sheet says it takes
  expect([roll(true), { dice: told.n, add: told.add, need: told.ld }]).toEqual([step, step]);
  return step;
}
const facing = (a: Side, b: Side) => { const s = game(a, b); put(s, 'p0-x0', { x: 22, y: 20 }); put(s, 'p1-x0', { x: 22, y: 28 }); return s; };

describe('one Battle-shock roll for every test', () => {
  it('Mindshock Pod: -1 to the test, once, and the Leadership on the card stays', () => {
    const s = facing({ id: 'AE', units: [['Hemlock Wraithfighter', 1]] }, { id: 'SM', units: [['Intercessor Squad', 5]] });
    expect([tests(s, 'p1-x0'), bestLd(unitById(s, 'p1-x0'), s)]).toEqual([{ dice: 2, add: -1, need: 6 }, 6]);
    put(s, 'p0-x0', { x: 4, y: 4 });
    expect(tests(s, 'p1-x0')!.add).toBe(0);
  });

  it('in Synapse Range every Battle-shock test is 3D6', () => {
    const s = facing({ id: 'TYR', units: [['Termagants', 10], ['Winged Hive Tyrant', 1]] }, { id: 'SM', units: [['Intercessor Squad', 5]] });
    expect(tests(s, 'p0-x0')!.dice).toBe(2);
    put(s, 'p0-x1', { x: 22, y: 14 });
    expect(tests(s, 'p0-x0')!.dice).toBe(3);
  });

  it('a unit that ignores the modifiers to its tests keeps the good ones; one that ignores those to its Leadership still takes the others', () => {
    const s = facing({ id: 'SM', units: [['Intercessor Squad', 5]] }, { id: 'AE', units: [['Hemlock Wraithfighter', 1]] });
    const u = unitById(s, 'p0-x0'), give = (e: object) => addTimed(s, u, { e, label: 't', until: 'phase', by: 0 });
    expect(tests(s, u.id, -1)!.add).toBe(-2);
    give({ ignoreLdMods: true }); give({ ld: -1 });
    expect(tests(s, u.id, -1)).toEqual({ dice: 2, add: -2, need: 6 });
    give({ shockBonus: 1 }); give({ ignoreTestMods: true });
    expect(tests(s, u.id, -1)!.add).toBe(1);
  });

  it('a re-roll and an automatic pass work for a test a rule forces', () => {
    const s = facing({ id: 'SM', units: [['Intercessor Squad', 5]] }, { id: 'AE', units: [['Hemlock Wraithfighter', 1]] });
    const u = unitById(s, 'p0-x0');
    addTimed(s, u, { e: { rerollShock: true }, label: 't', until: 'phase', by: 0 });
    expect(shockTest(s, u, -20, 'test')).toBe(false);
    expect(s.log.some((l) => /re-roll Battle-shock/.test(l.text))).toBe(true);
    addTimed(s, u, { e: { autoPassShock: true }, label: 't', until: 'phase', by: 0 });
    expect(shockTest(s, u, -20, 'test')).toBe(true);
  });

  it('Tome of Bounteous Blessings heals after a passed test in the Battle-shock step too', () => {
    const s = facing({ id: 'DG', units: [['Plague Marines', 5]] }, { id: 'SM', units: [['Intercessor Squad', 5]] });
    const u = unitById(s, 'p0-x0');
    u.keywords = u.keywords.filter((k) => k !== 'BATTLELINE');
    u.models[0].wounds = 1; // of 2
    addTimed(s, u, { e: { shockPassHeal: true, shockBonus: 20 }, label: 't', until: 'phase', by: 0 });
    s.shockTests = [{ unitId: u.id, result: null, passed: null }];
    rollBattleShock(s, u.id);
    expect(u.models[0].wounds).toBe(2);
  });

  it('Mob Mentality: one visible ORKS unit within 12", the one the player selects, passes its tests', () => {
    const s = game({ id: 'ORK', det: 'Green Tide', units: [['Boyz', 20], ['Boyz', 10], ['Gretchin', 11]] });
    put(s, 'p0-x0', { x: 22, y: 20 }); put(s, 'p0-x1', { x: 14, y: 20 }); put(s, 'p0-x2', { x: 30, y: 20 });
    applyDetachmentStratagem(s, 0, card(s, 0, 'MOB MENTALITY'), 'p0-x0', { enemyId: 'p0-x2' });
    expect(['p0-x1', 'p0-x2'].map((id) => shockTest(s, unitById(s, id), -20, 'test'))).toEqual([false, true]);
  });

  it("Breakin' Heads: asked when an attached ORKS INFANTRY unit becomes Battle-shocked, in the step or by a rule", () => {
    const s = game({ id: 'ORK', det: 'War Horde', units: [['Boyz', 10], ['Boyz', 10]] }, { id: 'SM', units: [['Intercessor Squad', 5]] });
    const mob = put(s, 'p0-x0', { x: 14, y: 20 }), alone = put(s, 'p0-x1', { x: 30, y: 20 });
    mob.sources = ['Boyz', 'Warboss'];
    shockTest(s, alone, -20, 'test');
    expect(asked(s)).toEqual([]);
    for (const fail of [() => shockTest(s, mob, -20, 'test'), () => { s.turn += 2; s.shockTests = [{ unitId: mob.id, result: null, passed: null, mod: -20 }]; rollBattleShock(s, mob.id); }]) {
      const before = alive(mob).length;
      fail();
      expect([asked(s), mob.battleShocked]).toEqual([[{ name: "BREAKIN' HEADS", units: ['p0-x0'] }], true]);
      answerReaction(s, card(s, 0, "BREAKIN' HEADS").id, 'p0-x0');
      expect([mob.battleShocked, alive(mob).length < before]).toEqual([false, true]);
    }
    mob.battleShocked = true; s.turn += 2; // it already was: it does not become so
    shockTest(s, mob, -20, 'test');
    expect(asked(s)).toEqual([]);
  });
});
