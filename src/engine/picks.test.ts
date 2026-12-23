// A rule that says "select one …" asks the player; a bot takes the best. No question hides another, and a phase waits for the answers.
import { describe, expect, it } from 'vitest';
import { buildFightPools, buildShootPools, finishAttack, killModel, resolveAll, startAttack } from './attack';
import { on } from './events';
import { afterReaction, answerPick, answerRoleChoice, createGame, endPhase } from './game';
import { askPick, onPick } from './picks';
import { alive, unitById } from './state';
import { game, load, put, type Side } from './testGame';
import type { GameState, PlayerId } from './types';
import { fire, unitSelected, useActByKey } from '../rules-engine/activations';
import { unitFlags } from '../rules-engine/effects';

const SM2: Side = { id: 'SM', units: [['Intercessor Squad', 5], ['Hellblaster Squad', 5]] };
const pick = (s: GameState) => { if (s.window?.kind !== 'pick') throw new Error(`no pick: ${JSON.stringify(s.window)}`); return s.window; };
const marks = (s: GameState, id: string) => (unitById(s, id).timed ?? []).map((t) => t.mark).filter(Boolean);
/** The other player's turn ends and player 0's Command phase starts. */
const nextTurn = (s: GameState, bots: PlayerId[] = []) => { s.bots = bots; s.active = 1; s.phase = 'fight'; endPhase(s); return s; };

describe('who is asked', () => {
  const necrons = (foes: Side) => {
    const s = game({ id: 'NEC', det: 'Obeisance Phalanx', units: [['Necron Warriors', 10]] }, foes);
    put(s, 'p0-x0', { x: 22, y: 12 }); put(s, 'p1-x0', { x: 14, y: 44 }); if (foes.units[1]) put(s, 'p1-x1', { x: 30, y: 44 });
    return s;
  };
  it('a person picks, a bot takes the best, one unit to choose from is no question', () => {
    const s = nextTurn(necrons(SM2));
    expect(pick(s)).toMatchObject({ player: 0, of: 'unit', ids: expect.arrayContaining(['p1-x0', 'p1-x1']) });
    expect(pick(s).optional).toBeFalsy();
    answerPick(s, null);
    expect(s.window).not.toBeNull(); // "select one enemy unit": it cannot be skipped
    const second = pick(s).ids[1];
    answerPick(s, [second]);
    expect(s.window).toBeNull();
    expect(marks(s, second)).toEqual(['Worthy Foe']);
    expect(marks(s, second === 'p1-x0' ? 'p1-x1' : 'p1-x0')).toEqual([]);
    const bot = nextTurn(necrons(SM2), [0]);
    expect(bot.window).toBeNull();
    expect(['p1-x0', 'p1-x1'].filter((id) => marks(bot, id).length)).toHaveLength(1);
    const one = nextTurn(necrons({ id: 'SM', units: [['Intercessor Squad', 5]] }));
    expect(one.window).toBeNull();
    expect(marks(one, 'p1-x0')).toEqual(['Worthy Foe']);
  });
});

describe('questions wait for each other', () => {
  const got: string[] = [];
  onPick('First', (_s, ids) => { got.push(`first ${ids}`); });
  onPick('Second', (_s, ids) => { got.push(`second ${ids}`); });
  const field = () => { const s = game(SM2, SM2); put(s, 'p1-x0', { x: 14, y: 44 }); put(s, 'p1-x1', { x: 30, y: 44 }); got.length = 0; return s; };
  const ask = (s: GameState, rule: string) => askPick(s, { rule, player: 0, of: 'unit', ids: ['p1-x0', 'p1-x1'] });

  it('the second one opens when the first is answered, without a unit that is gone by then', () => {
    const s = field();
    ask(s, 'First'); ask(s, 'Second'); ask(s, 'Second');
    expect(pick(s).rule).toBe('First');
    answerPick(s, ['p1-x1']); afterReaction(s);
    expect(pick(s).rule).toBe('Second');
    unitById(s, 'p1-x0').status = 'destroyed';
    answerPick(s, ['p1-x1']); afterReaction(s); // the third one has one unit left: nothing to ask
    expect(s.window).toBeNull();
    expect(got).toEqual(['first p1-x1', 'second p1-x1', 'second p1-x1']);
  });

  it('one asked in the middle of an attack opens when the attack is over', () => {
    const s = field(), me = put(s, 'p0-x0', { x: 14, y: 30 });
    s.phase = 'shooting';
    startAttack(s, 'shoot', me.id, 'p1-x0', buildShootPools(s, me.id, 'p1-x0', { mode: 'normal' }).pools);
    ask(s, 'First');
    expect(s.window).toBeNull();
    resolveAll(s); finishAttack(s); afterReaction(s);
    expect(pick(s).rule).toBe('First');
  });
});

describe('a question at the end of a phase', () => {
  let ends = 0;
  on('phaseEnd', () => { ends++; });

  it('holds the phase, which ends once when it is answered', () => {
    const fight = (answer: string[] | null) => {
      const s = game({ id: 'EC', det: 'Peerless Bladesmen', units: [['Lord Exultant', 1]], enh: { 0: 'Rise to the Challenge' } }, { id: 'ORK', units: [['Boyz', 10]] });
      const lord = put(s, 'p0-x0', { x: 22, y: 30 }); put(s, 'p1-x0', { x: 22, y: 32.5 });
      s.phase = 'fight'; s.fight = { step: 'fight', stepPlayer: 0, chooser: 0, eligible: [lord.id], fought: [lord.id], forcedNext: null, movedThisStep: [] };
      ends = 0;
      endPhase(s);
      expect(pick(s)).toMatchObject({ rule: 'Rise to the Challenge', of: 'option', optional: true, by: lord.id });
      expect([s.phase, ends]).toEqual(['fight', 0]);
      answerPick(s, answer); afterReaction(s);
      return { s, lord };
    };
    const no = fight(null);
    expect([no.s.phase === 'fight', ends]).toEqual([false, 1]);
    const { s, lord } = fight(['0']);
    expect([s.phase, ends, s.fight!.forcedNext]).toEqual(['fight', 0, lord.id]); // it fights once more, with what was picked
    expect(buildFightPools(s, lord.id, 'p1-x0').pools.some((p) => p.lethal)).toBe(true);
    expect(s.window).toBeNull();
    s.fight!.eligible = []; s.fight!.forcedNext = null;
    endPhase(s);
    expect(ends).toBe(1);
  });
});

describe('a unit is selected to shoot or fight', () => {
  it('"select one enemy unit hit": one question when the unit has made all its attacks, and one unit is marked', () => {
    const s = game({ id: 'LoV', det: 'Persecution Prospect', units: [['Hernkyn Pioneers', 3]] }, SM2);
    const me = put(s, 'p0-x0', { x: 22, y: 24 }); put(s, 'p1-x0', { x: 14, y: 38 }); put(s, 'p1-x1', { x: 30, y: 38 });
    s.phase = 'shooting';
    unitSelected(s, me, 'shoot');
    const shoot = (t: string, weapons: (n: string) => boolean) => {
      const pools = buildShootPools(s, me.id, t, { mode: 'normal' }).pools.filter((p) => weapons(p.weapon));
      expect(pools.length).toBeGreaterThan(0);
      startAttack(s, 'shoot', me.id, t, pools);
      for (const p of s.attack!.pools) p.autoHit = true;
      resolveAll(s); finishAttack(s); afterReaction(s);
    };
    const first = buildShootPools(s, me.id, 'p1-x0', { mode: 'normal' }).pools[0].weapon;
    shoot('p1-x0', (n) => n === first);
    expect(s.window).toBeNull(); // it still has guns to fire
    shoot('p1-x1', (n) => n !== first);
    endPhase(s);
    expect(new Set(pick(s).ids)).toEqual(new Set(['p1-x0', 'p1-x1']));
    expect([marks(s, 'p1-x0'), marks(s, 'p1-x1')]).toEqual([[], []]);
    answerPick(s, ['p1-x1']);
    expect([marks(s, 'p1-x0'), marks(s, 'p1-x1')]).toEqual([[], ['assailed']]);
  });

  it('"[LETHAL HITS] or [SUSTAINED HITS 1]" when a War Dog is selected, while there is a Marked Prey', () => {
    const s = game({ id: 'QT', det: 'Houndpack Lance', units: [['War Dog Brigand', 1]] }, SM2);
    const dog = put(s, 'p0-x0', { x: 22, y: 24 }); put(s, 'p1-x0', { x: 14, y: 38 }); put(s, 'p1-x1', { x: 30, y: 38 });
    const has = (t: string) => { const q = buildShootPools(s, dog.id, t, { mode: 'normal' }).pools; return [q.some((p) => p.lethal), q.some((p) => !!p.sustained)]; };
    nextTurn(s);
    expect(pick(s)).toMatchObject({ rule: 'Marked Prey', ids: expect.arrayContaining(['p1-x0', 'p1-x1']) });
    answerPick(s, ['p1-x1']); afterReaction(s);
    s.phase = 'shooting';
    const plain = has('p1-x1');
    unitSelected(s, dog, 'shoot');
    expect(Object.values(pick(s).names!)).toEqual(['[LETHAL HITS]', '[SUSTAINED HITS 1]']);
    answerPick(s, ['0']);
    expect(plain[0]).toBe(false);
    expect([has('p1-x0')[0], has('p1-x1')[0]]).toEqual([false, true]);
    unitSelected(s, dog, 'shoot');
    expect(s.window).toBeNull(); // once each time it is selected
  });

  it('Wrath of Khorne: +1 AP or [CLEAVE 1] for the CHARACTER models only', () => {
    const s = game({ id: 'WE', det: 'Vessels of Wrath', units: [['Master of Executions', 1], ['Khorne Berzerkers', 10]] }, { id: 'ORK', units: [['Boyz', 20]] });
    const lord = put(s, 'p0-x0', { x: 22, y: 30 }); put(s, 'p1-x0', { x: 22, y: 33 });
    s.phase = 'fight';
    const ap = () => buildFightPools(s, lord.id, 'p1-x0').pools.map((p) => p.ap);
    const attacks = () => buildFightPools(s, lord.id, 'p1-x0').pools.reduce((n, p) => n + p.instances.reduce((x, i) => x + i.flat, 0), 0);
    const [ap0, n0] = [ap(), attacks()];
    unitSelected(s, lord, 'fight');
    expect(pick(s).names).toEqual({ 0: '+1 AP', 1: '[CLEAVE 1]' });
    answerPick(s, ['1']);
    expect(ap()).toEqual(ap0);
    expect(attacks() - n0).toBe(4); // one more attack for every five models of the target
  });
});

describe('the start of the battle and of a round', () => {
  const agents = (bots?: PlayerId[]) => {
    const list = (units: [string, number][], id: string, det?: string, enh?: string) => ({
      name: id, factionId: id, battleSize: 'incursion' as const, detachments: det ? [det] : [],
      units: units.map(([datasheet, models], i) => ({ uid: `x${i}`, datasheet, models, pts: 100, enhancement: i === 0 ? enh : undefined })),
    });
    return createGame({
      lists: [list([['Inquisitor', 1], ['Voidsmen-at-arms', 6], ['Imperial Navy Breachers', 10], ['Vigilant Squad', 11], ['Subductor Squad', 11]], 'AoI', 'Imperialis Fleet', 'Clandestine Operation'), list([['Boyz', 10]], 'ORK')],
      factions: [load('AoI'), load('ORK')], names: ['A', 'B'], seed: 7, bots,
    });
  };
  const hidden = (s: GameState) => s.units.filter((u) => u.owner === 0 && unitFlags(s, u).infiltrators).map((u) => u.id);

  it('Clandestine Operation: up to three units have Infiltrators, picked in the Declare Battle Formations step', () => {
    const s = agents();
    expect(pick(s)).toMatchObject({ rule: 'Clandestine Operation', n: 3 });
    answerPick(s, ['p0-x1', 'p0-x4']);
    expect(hidden(s)).toEqual(['p0-x1', 'p0-x4']);
    expect(hidden(agents([0, 1]))).toHaveLength(3); // a bot takes three
  });

  it('who attacks is asked before it', () => {
    const s = agents([1]);
    if (s.window?.kind === 'roleChoice') { expect(answerRoleChoice(s, true)).toBeNull(); afterReaction(s); }
    expect(pick(s).rule).toBe('Clandestine Operation');
  });
});

describe('rules that used to pick for the player', () => {
  it('Shield of Prophecy: "once per battle, at the start of the battle round, can": kept for later when the player says not now', () => {
    const s = game({ id: 'GK', det: 'Augurium Task Force', units: [['Brother-captain', 1]], enh: { 0: 'Shield of Prophecy' } });
    const cap = put(s, 'p0-x0', { x: 22, y: 20 }); put(s, 'p1-x0', { x: 22, y: 44 });
    s.firstPlayer = 0;
    const round = () => { s.active = 1; s.phase = 'fight'; endPhase(s); };
    round();
    expect(pick(s)).toMatchObject({ rule: 'Shield of Prophecy', optional: true, ids: [cap.id] });
    answerPick(s, null); afterReaction(s);
    expect(unitFlags(s, cap).toughness ?? 0).toBe(0);
    round();
    expect(pick(s).rule).toBe('Shield of Prophecy');
    answerPick(s, [cap.id]); afterReaction(s);
    expect((cap.timed ?? []).some((t) => t.e.toughness === 2)).toBe(true);
    round();
    expect(s.window).toBeNull(); // used
  });

  it('a quarry the card renews is asked for when it is destroyed, among the units left', () => {
    const s = game({ id: 'SM', units: [['Wolf Guard Headtakers', 3]] }, { id: 'ORK', units: [['Boyz', 10], ['Nobz', 5], ['Warboss', 1]] });
    const hunters = put(s, 'p0-x0', { x: 22, y: 20 });
    ['p1-x0', 'p1-x1', 'p1-x2'].forEach((id, i) => put(s, id, { x: 10 + i * 12, y: 44 }));
    s.turn = 0; hunters.quarry = 'p1-x0';
    for (const m of alive(unitById(s, 'p1-x0'))) killModel(s, unitById(s, 'p1-x0'), m, hunters.id);
    afterReaction(s);
    expect(new Set(pick(s).ids)).toEqual(new Set(['p1-x1', 'p1-x2']));
    answerPick(s, ['p1-x2']);
    expect(hunters.quarry).toBe('p1-x2');
  });

  it('Melancholic Miasma: the enemy unit picked takes its Battle-shock test at the start of the Command phase', () => {
    const play = (bots: PlayerId[]) => {
      const s = game({ id: 'CD', det: 'Plague Legion', units: [['Plaguebearers', 10]] }, SM2);
      put(s, 'p0-x0', { x: 22, y: 30 }); put(s, 'p1-x0', { x: 14, y: 34 }); put(s, 'p1-x1', { x: 30, y: 34 });
      return nextTurn(s, bots);
    };
    const tests = (s: GameState) => s.log.filter((l) => /^Melancholic Miasma: .*Battle-shock test/.test(l.text)).map((l) => l.text);
    expect(tests(play([0]))).toHaveLength(1);
    const s = play([]);
    expect(tests(s)).toEqual([]);
    expect(pick(s)).toMatchObject({ rule: 'Melancholic Miasma', player: 0 });
    answerPick(s, ['p1-x1']);
    expect(tests(s)).toEqual([expect.stringContaining('Hellblaster Squad')]);
  });

  it('Fear of the Unseen: an enemy unit below its Starting Strength near the Deathleaper must test in its Command phase', () => {
    const s = game(SM2, { id: 'TYR', units: [['Deathleaper', 1]] });
    const near = put(s, 'p0-x0', { x: 14, y: 30 }); put(s, 'p0-x1', { x: 34, y: 30 }); put(s, 'p1-x0', { x: 14, y: 35 });
    const tested = () => { nextTurn(s); return s.shockTests.map((t) => t.unitId); };
    expect(tested()).toEqual([]);
    near.models[0].dead = true; near.models[0].wounds = 0;
    expect(tested()).toEqual([near.id]);
  });

  it('Vowed objective: the player picks it, and only enemies near it are wounded more easily', () => {
    const s = game({ id: 'SM', det: 'Inner Circle Task Force', units: [['Deathwing Terminator Squad', 5]] }, SM2);
    put(s, 'p0-x0', { x: 22, y: 30 });
    const [a, b] = [...s.objectives].sort((p, q) => p.y - q.y || p.x - q.x);
    put(s, 'p1-x0', a); put(s, 'p1-x1', b);
    const bonus = (t: string) => buildShootPools(s, 'p0-x0', t, { mode: 'normal' }).pools.map((p) => p.woundMod ?? 0);
    nextTurn(s);
    const q = pick(s);
    expect([q.of, q.optional ?? false, new Set(q.ids)]).toEqual(['objective', false, new Set(s.objectives.map((o) => o.id))]);
    answerPick(s, [a.id]); afterReaction(s);
    s.phase = 'shooting';
    expect([Math.max(...bonus('p1-x0')), Math.max(...bonus('p1-x1'))]).toEqual([1, 0]);
  });

  it("Slayer's Oath: one enemy CHARACTER, MONSTER or VEHICLE unit, picked at the start of the battle", () => {
    const s = game({ id: 'SM', units: [['Ulrik The Slayer', 1]] }, { id: 'ORK', units: [['Boyz', 10], ['Warboss', 1], ['Battlewagon', 1]] });
    const ulrik = put(s, 'p0-x0', { x: 22, y: 30 });
    ['p1-x0', 'p1-x1', 'p1-x2'].forEach((id, i) => put(s, id, { x: 10 + i * 12, y: 44 }));
    fire(s, 'battleStart', [ulrik]);
    expect(new Set(pick(s).ids)).toEqual(new Set(['p1-x1', 'p1-x2']));
    answerPick(s, ['p1-x1']);
    expect(ulrik.quarry).toBe('p1-x1');
  });

  it('an ability on every unit in reach goes to all of them from its button', () => {
    const s = game({ id: 'AoI', units: [['Culexus Assassin', 1]] }, SM2);
    const dog = put(s, 'p0-x0', { x: 22, y: 30 });
    put(s, 'p1-x0', { x: 19, y: 33 }); put(s, 'p1-x1', { x: 25, y: 33 });
    s.phase = 'command';
    const n = s.log.length;
    expect(useActByKey(s, dog.id, 'Soulless Horror#0', 'p1-x0')).toBeNull();
    expect(s.log.slice(n).filter((l) => l.text.includes('Battle-shock test'))).toHaveLength(2);
  });
});
