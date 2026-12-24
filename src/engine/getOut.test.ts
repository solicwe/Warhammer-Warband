// Rules that let units out of their transport outside their own move: their player says who, and there is room for whole units.
import { describe, expect, it } from 'vitest';
import { applyDetachmentStratagem } from '../rules-engine/stratagems';
import { offerReactions, useActByKey } from '../rules-engine/activations';
import { answerPick, disembarkMode, disembarkSpots, disembarkUnit, validateDisembark } from './game';
import { ptGap, reachOf } from './geometry';
import { isEngaged, unitById } from './state';
import { card, game, put, type Side } from './testGame';
import type { GameState } from './types';

const MARINES: Side = { id: 'SM', units: [['Intercessor Squad', 5]] };
/** Player 0's transport p0-x0 with every other unit of that army inside, player 1's unit 11" from its centre, in player 1's turn. */
function ride(a: Side, b: Side = MARINES): GameState {
  const s = game(a, b);
  s.active = 1; s.phase = 'shooting';
  put(s, 'p0-x0', { x: 22, y: 20 }); put(s, 'p1-x0', { x: 22, y: 31 });
  for (const u of s.units.filter((x) => x.owner === 0 && x.id !== 'p0-x0')) { u.status = 'embarked'; u.embarkedIn = 'p0-x0'; }
  s.lastAct = { unitId: 'p1-x0', owner: 1, kind: 'attack', turn: s.turn, phase: 'shooting', targets: ['p0-x0'], lost: [] };
  return s;
}
const who = (s: GameState) => { if (s.window?.kind !== 'pick') throw new Error(`no pick: ${JSON.stringify(s.window)}`); return s.window.ids; };
const out = (s: GameState) => s.units.filter((u) => u.owner === 0 && u.id !== 'p0-x0' && u.status === 'board').map((u) => u.id);
const play = (s: GameState, name: string) => applyDetachmentStratagem(s, 0, card(s, 0, name), 'p0-x0', { enemyId: 'p1-x0', ctx: { unitId: 'p1-x0' } });

describe('getting out of a transport by a rule', () => {
  it.each([['ORK', 'Trukk', 'Boyz', 10], ['WE', 'Chaos Rhino', 'Khorne Berzerkers', 10]] as const)('%s %s: an enemy unit comes close, the player says whether the unit inside gets out', (id, transport, squad, n) => {
    const s = ride({ id, units: [[transport, 1], [squad, n]] });
    s.phase = 'movement';
    s.autoRules = [0, 1]; s.decides = [0, 1]; // as the app sets every person
    const near = (g: GameState) => offerReactions(g, 'enemyMovedNear', unitById(g, 'p1-x0'), { move: 'normal' });
    const bot = structuredClone(s); bot.bots = [0];
    const far = structuredClone(bot); far.objectives = [];
    near(s); near(bot); near(far);
    expect(who(s)).toEqual(['p0-x0']); // the transport: use it or not
    const stay = structuredClone(s);
    answerPick(stay, null); answerPick(s, ['p0-x0']);
    expect(out(stay)).toEqual([]);
    expect(out(s)).toEqual(['p0-x1']);
    expect([out(bot).length, out(far).length]).toEqual([bot.objectives.some((o) => Math.hypot(o.x - 22, o.y - 20) <= 8) ? 1 : 0, 0]);
  });

  it('Burning Vengeance: the unit the player picks gets out and shoots the enemy unit that shot', () => {
    const s = ride({ id: 'SM', det: "Forgefather’s Seekers", units: [['Rhino', 1], ['Intercessor Squad', 5], ['Hellblaster Squad', 5]] });
    play(s, 'BURNING VENGEANCE');
    expect(who(s)).toEqual(['p0-x2', 'p0-x1']); // the best shooters first
    answerPick(s, ['p0-x1']);
    expect(out(s)).toEqual(['p0-x1']);
    expect(s.log.map((l) => l.text)).toContain('BURNING VENGEANCE: Intercessor Squad shoots Intercessor Squad');
  });

  it('Fury Unleashed: ten Khorne Berzerkers get out and surge', () => {
    const s = ride({ id: 'WE', det: 'Goretrack Onslaught', units: [['Chaos Rhino', 1], ['Khorne Berzerkers', 10]] });
    play(s, 'FURY UNLEASHED');
    expect(out(s)).toEqual(['p0-x1']);
    expect(unitById(s, 'p0-x1').extraMove).toMatchObject({ kind: 'surge', label: 'FURY UNLEASHED' });
  });

  it('Reactive Disembarkation: within 6" of the transport and not engaged; the longer distance is for one unit', () => {
    const s = ride({ id: 'EC', det: 'Rapid Evisceration', units: [['Chaos Rhino', 1], ['Infractors', 5], ['Tormentors', 5]] });
    play(s, 'REACTIVE DISEMBARKATION');
    answerPick(s, [who(s)[1]]);
    expect(out(s)).toHaveLength(1);
    expect(isEngaged(s, unitById(s, out(s)[0]))).toBe(false);
    expect((unitById(s, 'p0-x0').timed ?? []).some((x) => x.e.disembarkRange)).toBe(false);
  });

  it('Aggressive Disembarkation: the player sets the unit up, within 6" and engaged, in the own Movement phase', () => {
    const s = ride({ id: 'WE', det: 'Goretrack Onslaught', units: [['Chaos Rhino', 1], ['Khorne Berzerkers', 5]] });
    s.active = 0; s.phase = 'movement';
    const u = unitById(s, 'p0-x1'), t = unitById(s, 'p0-x0');
    put(s, 'p1-x0', { x: 22, y: 28.5 });
    const engaging = () => disembarkSpots(s, u, t).filter((pos) => { const g = structuredClone(s); disembarkUnit(g, unitById(g, u.id), unitById(g, t.id), pos); return isEngaged(g, unitById(g, u.id)); });
    expect(engaging()).toEqual([]);
    play(s, 'AGGRESSIVE DISEMBARKATION');
    const [pos] = engaging();
    expect(pos).toBeDefined();
    disembarkUnit(s, u, t, pos);
    expect(u.cantCharge).toBe(false);
    expect((t.timed ?? []).some((x) => x.e.disembarkRange)).toBe(false);
  });

  it('Speed of the Kill: Wyches get out of a Raider within 6", Kabalites within 3"', () => {
    const s = ride({ id: 'DRU', units: [['Raider', 1], ['Wyches', 5], ['Kabalite Warriors', 5]] });
    s.active = 0; s.phase = 'movement';
    const t = unitById(s, 'p0-x0');
    t.abilityPicks = { pool: ['Speed of the Kill', 'Aethersails'], on: ['Speed of the Kill'] };
    const [wyches, kabalites] = ['p0-x1', 'p0-x2'].map((id) => unitById(s, id));
    const furthest = (u: typeof t) => Math.max(...disembarkSpots(s, u, t).flatMap((pos) => u.models.map((m) => ptGap(t.models[0], pos.get(m.id)!) + reachOf(m))));
    expect(furthest(kabalites)).toBeLessThanOrEqual(3.02);
    expect(furthest(wyches)).toBeGreaterThan(3.5);
    // a spot of the Wyches for the Kabalites: too far
    const spot = disembarkSpots(s, wyches, t)[0], at = [...spot.values()];
    expect(validateDisembark(s, wyches, t, spot).errors).toEqual([]);
    expect(validateDisembark(s, kabalites, t, new Map(kabalites.models.map((m, i) => [m.id, at[i]]))).errors).toEqual(['Must be set up wholly within 3" of the transport']);
  });

  it('an engaged transport: ten models get out on the free side, no hazard rolls', () => {
    const s = ride({ id: 'SM', units: [['Rhino', 1], ['Intercessor Squad', 10]] });
    s.active = 0; s.phase = 'movement';
    put(s, 'p1-x0', { x: 22, y: 25 });
    expect(isEngaged(s, unitById(s, 'p0-x0'))).toBe(true);
    expect(disembarkMode(s, unitById(s, 'p0-x0'), unitById(s, 'p0-x1'))).toBe('tactical');
    expect(disembarkSpots(s, unitById(s, 'p0-x1'), unitById(s, 'p0-x0')).length).toBeGreaterThan(0);
  });

  it('Airborne Insertion: any number of the units inside', () => {
    const s = ride({ id: 'AM', units: [['Valkyrie', 1], ['Kasrkin', 5], ['Tempestus Scions', 5]] });
    s.phase = 'movement';
    const key = 'Airborne Insertion#0';
    expect(useActByKey(s, 'p0-x0', key)).toBeNull();
    answerPick(s, who(s));
    expect(out(s)).toEqual(['p0-x1', 'p0-x2']);
  });
});
