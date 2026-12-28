// A rule that says "select one …" asks the player; a bot takes the best. No question hides another, and a phase waits for the answers.
import { describe, expect, it } from 'vitest';
import { applyMortalWounds, buildFightPools, buildShootPools, finishAttack, killModel, resolveAll, startAttack } from './attack';
import { emit, on } from './events';
import { afterReaction, answerPick, answerRoleChoice, canIngress, createGame, declareReserves, endPhase, formationAt, hasDeepStrike, ingressUnit, scoutsOf } from './game';
import { askPick, onPick } from './picks';
import { alive, emitReact, runStep, unitById, unitDistance } from './state';
import { card, game, load, put, type Side } from './testGame';
import type { GameState, PlayerId } from './types';
import { demolitionCharges } from '../factions/demolition';
import { fire, manualActs, unitSelected, useActByKey } from '../rules-engine/activations';
import { modelDefence, modelOc, unitFlags } from '../rules-engine/effects';
import { applyDetachmentStratagem } from '../rules-engine/stratagems';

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
  const start = (id: string, units: Side['units'], det?: string, enh?: string, bots?: PlayerId[]) => {
    const list = (us: Side['units'], f: string, d?: string, e?: string) => ({
      name: f, factionId: f, battleSize: 'incursion' as const, detachments: d ? [d] : [],
      units: us.map(([datasheet, models, more], i) => ({ uid: `x${i}`, datasheet, models, pts: 100, enhancement: i === 0 ? e : undefined, ...more })),
    });
    return createGame({ lists: [list(units, id, det, enh), list([['Boyz', 10]], 'ORK')], factions: [load(id), load('ORK')], names: ['A', 'B'], seed: 7, bots });
  };
  const agents = (bots?: PlayerId[]) => start('AoI', [['Inquisitor', 1], ['Voidsmen-at-arms', 6], ['Imperial Navy Breachers', 10], ['Vigilant Squad', 11], ['Subductor Squad', 11]], 'Imperialis Fleet', 'Clandestine Operation', bots);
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

  it('Marneus Calgar gives one unit Deep Strike: it waits in Reserves and lands anywhere more than 8" from the enemy, from round 2', () => {
    const units: Side['units'] = [['Marneus Calgar', 1], ['Aggressor Squad', 6], ['Intercessor Squad', 10], ['Terminator Squad', 5]];
    const given = (s: GameState) => s.units.filter((u) => u.owner === 0 && hasDeepStrike(s, u) && !u.core.deepStrike).map((u) => u.id);
    const s = start('SM', units), squad = unitById(s, 'p0-x2'), boyz = unitById(s, 'p1-x0');
    expect(pick(s)).toMatchObject({ rule: 'Thunderhawk Insertion', ids: ['p0-x1', 'p0-x2'] }); // Terminators are none of the three kinds
    answerPick(s, ['p0-x2']);
    expect(given(s)).toEqual(['p0-x2']);
    expect(declareReserves(s, 0, ['p0-x2'])).toBeNull();
    s.terrain = []; put(s, 'p1-x0', { x: 22, y: 44 }); s.phase = 'movement'; s.active = 0;
    expect([1, 2].map((round) => { s.round = round; return canIngress(s, squad); })).toEqual([false, true]);
    expect(ingressUnit(s, squad, formationAt(squad, { x: 22, y: 31 })).errors).toEqual(['Must be more than 8" from all enemy units']);
    expect(ingressUnit(s, squad, formationAt(squad, { x: 22, y: 30 })).errors).toEqual([]);
    expect(unitDistance(squad, boyz)).toBeGreaterThan(8);

    const alone = start('SM', [units[0], units[1], units[3]]); // one unit fits: no question
    expect([alone.window?.kind, given(alone)]).toEqual([undefined, ['p0-x1']]);
    expect(given(start('SM', units, undefined, undefined, [0, 1]))).toHaveLength(1); // a bot picks
  });

  const three = (first: Side['units'][0], unit: string, models: number): Side['units'] => [first, [unit, models], [unit, models], [unit, models], [unit, models]];
  it.each([
    ['Cerebrex Logic Engine', 1, 'SM', undefined, [['Caanok Var', 1], ['Intercessor Squad', 5], ['Hellblaster Squad', 5]]],
    ['Ethereal Pathway', 2, 'AE', 'Guardian Battlehost', three(['Farseer', 1], 'Guardian Defenders', 11)],
    ['Informant Network', 3, 'DRU', 'Kabalite Cartel', three(['Archon', 1], 'Kabalite Warriors', 10)],
    ['Student of Kauyon', 3, 'TAU', 'Auxiliary Cadre', three(['Kroot Flesh Shaper', 1], 'Kroot Carnivores', 10)],
    ['Combat Landers', 3, 'AoI', 'Imperialis Fleet', three(['Rogue Trader Entourage', 4], 'Voidsmen-at-arms', 6)],
    ['Deceptors', 2, 'CSM', 'Deceptors', three(['Chaos Lord', 1], 'Legionaries', 5)],
    ['Flyblown Host', 2, 'DG', 'Flyblown Host', three(['Lord of Virulence', 1], 'Plague Marines', 5)],
  ] as [string, number, string, string | undefined, Side['units']][])('%s: the player picks up to %i units before anything is set up, and they alone have it', (rule, n, id, det, units) => {
    const s = start(id, units, det, rule === det ? undefined : rule);
    const have = () => s.units.filter((u) => u.owner === 0 && !u.core.deepStrike && !u.core.infiltrators && (hasDeepStrike(s, u) || unitFlags(s, u).infiltrators || scoutsOf(s, u) === 6)).map((u) => u.id);
    const w = pick(s), before = have(), wanted = w.ids.filter((x) => !before.includes(x)).slice(-n).sort();
    expect([w.rule, w.n ?? 1, wanted.length]).toEqual([rule, n, n]);
    answerPick(s, wanted);
    expect(have().filter((x) => !before.includes(x)).sort()).toEqual(wanted);
  });

  it('Backroom Deals: Infiltrators only while the Rogue Trader leads a unit', () => {
    const inf = (attachTo?: string) => { const s = start('AoI', [['Rogue Trader Entourage', 4, { attachTo }], ['Imperial Navy Breachers', 10]]); return s.units.some((u) => u.owner === 0 && unitFlags(s, u).infiltrators); };
    expect([inf('x1'), inf()]).toEqual([true, false]);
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

  it('Singular Purpose: an enemy unit or an objective; Protean Purpose replaces the selection', () => {
    const s = game({ id: 'TYR', det: 'Talons of the Norn Queen', units: [['Norn Emissary', 1]] }, SM2);
    const norn = put(s, 'p0-x0', { x: 22, y: 20 });
    put(s, 'p1-x0', { x: 14, y: 44 }); put(s, 'p1-x1', { x: 30, y: 44 });
    fire(s, 'battleStart', [norn]);
    expect(Object.keys(pick(s).names!)).toEqual(['0', '1']);
    answerPick(s, ['0']);
    answerPick(s, ['p1-x1']);
    expect([norn.quarry, norn.seekerObjective]).toEqual(['p1-x1', undefined]);
    const again = manualActs(s, 0).find((m) => /Protean Purpose/.test(m.label))!;
    expect(useActByKey(s, norn.id, again.def.key)).toBeNull();
    answerPick(s, ['1']);
    const o = s.objectives.find((x) => x.type !== 'home')!;
    expect([pick(s).of, pick(s).ids.length]).toEqual(['objective', s.objectives.length]);
    answerPick(s, [o.id]);
    expect([norn.quarry, norn.seekerObjective]).toEqual([undefined, o.id]);
    const stats = () => [modelOc(s, norn, norn.models[0]), modelDefence(s, norn, norn.models[0], 'ranged').fnp];
    expect(stats()).not.toEqual([15, 5]);
    put(s, norn.id, o);
    expect(stats()).toEqual([15, 5]);
  });

  it("Archon's Will counts at the objective selected at the start of the battle, not at every one", () => {
    const s = game({ id: 'DRU', units: [['Hand of the Archon', 10]] });
    const hand = put(s, 'p0-x0', { x: 22, y: 20 });
    fire(s, 'battleStart', [hand]);
    const [a, b] = s.objectives;
    answerPick(s, [b.id]);
    const now = () => [modelDefence(s, hand, hand.models[0], 'ranged').inv, modelOc(s, hand, hand.models[0])] as const;
    put(s, hand.id, a); const elsewhere = now();
    put(s, hand.id, b);
    expect([elsewhere[0], now()[0], now()[1]! - elsewhere[1]!]).toEqual([null, 5, 3 - hand.models[0].profile.OC!]);
  });

  it('Iron Ambassador: up to 3 Yield Points, never more than the army has', () => {
    const s = game({ id: 'LoV', det: 'Needgaârd Oathband', units: [['Kâhl', 1]], enh: { 0: 'Iron Ambassador' } });
    const kahl = put(s, 'p0-x0', { x: 22, y: 20 }); put(s, 'p1-x0', { x: 22, y: 32 });
    s.phase = 'shooting'; s.players[0].yieldPoints = 2;
    unitSelected(s, kahl, 'shoot');
    expect(useActByKey(s, kahl.id, 'Iron Ambassador#0')).toBeNull();
    expect(Object.keys(pick(s).names!)).toHaveLength(3);
    expect(pick(s).ids).toEqual(['1', '2']); // 2YP or 1YP
    const damage = () => buildShootPools(s, kahl.id, 'p1-x0', { mode: 'normal' }).pools.map((p) => p.damage);
    const before = damage();
    answerPick(s, ['2']);
    expect(s.players[0].yieldPoints).toBe(1);
    expect(damage()).not.toEqual(before);
  });

  it('Psionic Parasitism: the player says which GENESTEALER CULTS unit pays, or that none does', () => {
    const s = game({ id: 'GC', det: 'Final Day', units: [['Neophyte Hybrids', 10], ['Acolyte Hybrids With Hand Flamers', 5], ['Winged Hive Tyrant', 1], ['Gargoyles', 10]] });
    put(s, 'p0-x0', { x: 14, y: 20 }); put(s, 'p0-x1', { x: 30, y: 20 }); put(s, 'p0-x2', { x: 22, y: 20 }); const gants = put(s, 'p0-x3', { x: 22, y: 27 });
    fire(s, 'movementEnd', [unitById(s, 'p0-x2')]);
    expect([pick(s).optional, pick(s).ids]).toEqual([true, expect.arrayContaining(['p0-x3'])]);
    answerPick(s, ['p0-x3']);
    expect(new Set(pick(s).ids)).toEqual(new Set(['p0-x0', 'p0-x1']));
    answerPick(s, ['p0-x0']);
    expect(alive(unitById(s, 'p0-x0')).length).toBeLessThan(10);
    expect(alive(unitById(s, 'p0-x1'))).toHaveLength(5);
    expect((gants.timed ?? []).some((t) => t.label === 'Psionic Parasitism')).toBe(true);
  });

  it('Demolition Charges: with two enemy units in reach the player picks one, and the Cyclops is spent once', () => {
    const s = game({ id: 'AM', units: [['Cyclops Demolition Vehicle', 1]] }, SM2);
    const c = put(s, 'p0-x0', { x: 22, y: 30 });
    put(s, 'p1-x0', { x: 17, y: 30 }); put(s, 'p1-x1', { x: 27, y: 30 });
    demolitionCharges(s, c); demolitionCharges(s, c);
    expect(alive(c)).toHaveLength(1);
    expect(new Set(pick(s).ids)).toEqual(new Set(['p1-x0', 'p1-x1']));
    answerPick(s, ['p1-x1']);
    while (s.window) answerPick(s, [pick(s).ids[0]]);
    expect(alive(c)).toHaveLength(0);
    expect(s.log.filter((l) => /Demolition Charges: .* is destroyed/.test(l.text)).map((l) => /, (.*) suffers/.exec(l.text)![1])).toEqual(['Hellblaster Squad']);
  });

  it('Strike Swiftly: up to two units, asked before the Scout moves, which wait for the answer', () => {
    const s = game({ id: 'TAU', units: [['Commander In Enforcer Battlesuit', 1], ['Strike Team', 10], ['Breacher Team', 10], ['Kroot Carnivores', 10]], enh: { 0: 'Strike Swiftly' } });
    ['p0-x0', 'p0-x1', 'p0-x2'].forEach((id, i) => put(s, id, { x: 22 + [0, -6, 6][i], y: 8 }));
    s.phase = 'scouts'; s.deployTurn = 0; s.firstPlayer = 0; s.turn = -1; s.round = 1;
    emit(s, 'preBattle', {});
    expect(pick(s)).toMatchObject({ rule: 'Strike Swiftly', n: 2, optional: true });
    expect(new Set(pick(s).ids)).toEqual(new Set(['p0-x1', 'p0-x2']));
    const none = structuredClone(s);
    answerPick(s, ['p0-x2']);
    expect([s.phase, ['p0-x1', 'p0-x2'].map((id) => unitFlags(s, unitById(s, id)).scouts)]).toEqual(['scouts', [0, 6]]);
    answerPick(none, null); // nobody can make a Scout move: the battle starts
    expect(none.phase).toBe('command');
  });

  const play = (s: GameState, name: string, id = 'p0-x0') => applyDetachmentStratagem(s, 0, card(s, 0, name), id);

  it('A Long Leash: up to two War Dogs of the player’s choice are in range of the auras', () => {
    const s = game({ id: 'QT', det: 'Traitoris Lance', units: [['Knight Despoiler', 1], ['War Dog Brigand', 1], ['War Dog Stalker', 1], ['War Dog Karnivore', 1]] });
    put(s, 'p0-x0', { x: 22, y: 8 }); [10, 22, 34].forEach((x, i) => put(s, `p0-x${i + 1}`, { x, y: 40 }));
    const oc = () => [1, 2, 3].map((i) => modelOc(s, unitById(s, `p0-x${i}`), unitById(s, `p0-x${i}`).models[0]));
    const far = oc();
    play(s, 'A LONG LEASH');
    expect(pick(s)).toMatchObject({ n: 2, optional: true });
    answerPick(s, ['p0-x1', 'p0-x3']);
    expect(oc().map((x, i) => x - far[i])).toEqual([1, 0, 1]);
  });

  it('Solar Pulse and A Tempting Trap: the player selects the objective marker', () => {
    const s = game({ id: 'NEC', det: 'Canoptek Court', units: [['Technomancer', 1]] }, SM2);
    const [a, b] = s.objectives;
    s.phase = 'shooting';
    put(s, 'p0-x0', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); put(s, 'p1-x0', a); put(s, 'p1-x1', b);
    play(s, 'SOLAR PULSE');
    expect(pick(s).ids).toEqual(expect.arrayContaining([a.id, b.id]));
    answerPick(s, [b.id]);
    expect(['p1-x0', 'p1-x1'].map((id) => (unitById(s, id).timed ?? []).some((t) => t.e.incoming?.noCover))).toEqual([false, true]);

    const t = game({ id: 'TAU', det: 'Kauyon', units: [['Strike Team', 10]] }, SM2);
    t.phase = 'shooting'; t.round = 3;
    const o = t.objectives.find((x) => x.type !== 'home')!;
    put(t, 'p0-x0', { x: o.x, y: o.y - 10 }); put(t, 'p1-x0', o); put(t, 'p1-x1', { x: o.x + 12, y: o.y });
    play(t, 'A TEMPTING TRAP');
    expect(pick(t).ids.length).toBe(t.objectives.length - 1); // all but the one in the enemy's deployment zone
    answerPick(t, [o.id]);
    const wound = (id: string) => buildShootPools(t, 'p0-x0', id, { mode: 'normal' }).pools[0].woundMod ?? 0;
    expect(wound('p1-x0') - wound('p1-x1')).toBe(1);
    t.turn += 2; t.round = 4;
    play(t, 'A TEMPTING TRAP');
    expect(t.window).toBeNull(); // chosen once for the battle
  });

  it('Unleash Wrath: at the end of the opponent’s Movement phase the player lets the Defiler shoot or charge a unit that arrived', () => {
    const s = game({ id: 'WE', units: [['Defiler', 1]] }, SM2);
    s.active = 1; s.phase = 'movement'; s.turn = 3;
    put(s, 'p0-x0', { x: 22, y: 20 }); put(s, 'p1-x0', { x: 22, y: 32 }).setUpTurn = 3; put(s, 'p1-x1', { x: 10, y: 30 });
    emitReact(s, 0, 'enemyMovementEnd', {});
    expect(Object.values(pick(s).names!)).toEqual(['Shoot Intercessor Squad', 'Declare a charge against Intercessor Squad']);
    const charge = structuredClone(s);
    answerPick(s, ['shoot:p1-x0']);
    expect(s.log.some((l) => /Unleash Wrath: .* shoots Intercessor Squad/.test(l.text))).toBe(true);
    answerPick(charge, ['charge:p1-x0']);
    expect(charge.log.some((l) => /charge/i.test(l.text) && /Defiler/.test(l.text))).toBe(true);
  });

  it('Relentless Rebirth: the Command points of a person are spent by the person', () => {
    const s = game({ id: 'TS', det: 'Ritual of Regeneration', units: [['Exalted Sorcerer', 1]] });
    const u = put(s, 'p0-x0', { x: 22, y: 20 });
    s.autoRules = [0, 1]; s.decides = [0, 1];
    const { ask } = runStep(s, (g) => applyMortalWounds(g, unitById(g, u.id), 3, 'test')) as { ask?: { offers: { stratId: string }[] } };
    expect(ask?.offers.map((o) => o.stratId)).toEqual([card(s, 0, 'RELENTLESS REBIRTH').id]);
    expect(s.players[0].cp).toBe(10);
  });

  it('Screaming Descent and Specimens for the Spider: the player selects who takes the Battle-shock test', () => {
    const s = game({ id: 'CSM', det: 'Dread Talons', units: [['Raptors', 5]] }, SM2);
    s.phase = 'movement';
    put(s, 'p1-x0', { x: 22, y: 20 }); put(s, 'p1-x1', { x: 22, y: 40 });
    const raptors = unitById(s, 'p0-x0'); raptors.status = 'reserves';
    play(s, 'SCREAMING DESCENT');
    expect(ingressUnit(s, raptors, formationAt(raptors, { x: 22, y: 30 })).errors).toEqual([]);
    expect(new Set(pick(s).ids)).toEqual(new Set(['p1-x0', 'p1-x1']));
    answerPick(s, ['p1-x1']);
    expect(s.log.filter((l) => /Battle-shock test/.test(l.text)).map((l) => /: (.*) Battle-shock test/.exec(l.text)![1])).toEqual(['Hellblaster Squad']);

    const c = game({ id: 'CSM', det: 'Creations of Bile', units: [['Possessed', 10]] }, { id: 'SM', units: [['Captain', 1], ['Intercessor Squad', 5], ['Hellblaster Squad', 5]] });
    c.phase = 'fight';
    put(c, 'p0-x0', { x: 22, y: 30 }); put(c, 'p1-x0', { x: 22, y: 33.2 }); put(c, 'p1-x1', { x: 16, y: 35 }); put(c, 'p1-x2', { x: 28, y: 35 });
    unitById(c, 'p1-x0').models[0].wounds = 1;
    play(c, 'SPECIMENS FOR THE SPIDER');
    startAttack(c, 'fight', 'p0-x0', 'p1-x0', buildFightPools(c, 'p0-x0', 'p1-x0').pools);
    resolveAll(c); finishAttack(c);
    expect(alive(unitById(c, 'p1-x0'))).toHaveLength(0);
    expect(new Set(pick(c).ids)).toEqual(new Set(['p1-x1', 'p1-x2']));
  });
});
