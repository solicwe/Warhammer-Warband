// The moments of the game an ability belongs to: pressed in its phase, asked about in the enemy's turn, or done by itself.
import { describe, expect, it } from 'vitest';
import { answerReaction, answerWithAct, applyDetachmentStratagem } from '../rules-engine/stratagems';
import { askedActs, freeDiceNow, manualActs, useActByKey } from '../rules-engine/activations';
import { abilityRule, addTimed, unitFlags } from '../rules-engine/effects';
import { buildFightPools, buildShootPools, effectiveInSv, finishAttack, killModel, resolveAll, rollHits, rollWounds, startAttack, stepAttack } from './attack';
import { afterReaction, answerPick, beginMove, canFly, commitCharge, commitMove, embarkUnit, endPhase, validateMove } from './game';
import { alive, engagedEnemies, unitById, unitDistance } from './state';
import { asked, card, game, put, type Side } from './testGame';
import type { GameState, Pt, UnitState } from './types';
import { hasCover } from './visibility';

const SM: Side = { id: 'SM', units: [['Intercessor Squad', 5]] };
const actsAsked = (s: GameState) => (s.window?.kind === 'stratReaction' ? (s.window.acts ?? []).map((a) => a.key) : null);
const shoot = (s: GameState, a: string, t: string) => startAttack(s, 'shoot', a, t, buildShootPools(s, a, t, { mode: 'normal' }).pools);
const inv = (s: GameState, u: UnitState) => effectiveInSv(s, u, alive(u)[0], true, false);
const shift = (u: UnitState, dx: number, dy: number) => new Map<string, Pt[]>(alive(u).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x + dx, y: m.y + dy }]]));
const said = (s: GameState, re: RegExp) => s.log.some((l) => re.test(l.text));
const buttons = (s: GameState, p: 0 | 1) => manualActs(s, p).filter((m) => !m.why).map((m) => m.label);

it('Fortification: an enemy unit engaged with the defence line only can be shot at -1 to Hit, and falls back without Desperate Escape', () => {
  const s = game({ id: 'AM', units: [['Aegis Defence Line', 1], ['Cadian Shock Troops', 10], ['Bullgryn Squad', 3]] }, { id: 'ORK', units: [['Boyz', 10]] });
  put(s, 'p0-x0', { x: 22, y: 20 }); put(s, 'p0-x1', { x: 22, y: 8 });
  const boyz = put(s, 'p1-x0', { x: 22, y: 23.4 });
  expect(engagedEnemies(s, boyz).map((u) => u.id)).toEqual(['p0-x0']);
  s.phase = 'shooting';
  const lasguns = () => buildShootPools(s, 'p0-x1', boyz.id, { mode: 'normal' });
  expect(lasguns().pools.find((x) => /lasgun/i.test(x.weapon))?.hitMod).toBe(-1);
  const alone = structuredClone(s);
  put(s, 'p0-x2', { x: 22, y: 28 }); // engaged with another unit too: the usual rule
  expect(lasguns().error).toContain('engaged');
  const leave = (g: GameState) => { g.active = 1; g.phase = 'movement'; const u = unitById(g, boyz.id); u.battleShocked = true; beginMove(g, u, 'fallback'); commitMove(g, u, 'fallback', shift(u, 0, 6)); return said(g, /Desperate Escape/); };
  expect([leave(alone), leave(s)]).toEqual([false, true]);
});

it.each([['AM', 'Aegis Defence Line'], ['GC', 'Aegis Defence Line'], ['CD', 'Feculent Gnarlmaw'], ['CD', 'Skull Altar'], ['CSM', 'Noctilith Crown'], ['DG', 'Miasmic Malignifier'],
  ['NEC', 'Convergence Of Dominion'], ['ORK', 'Big’ed Bossbunka'], ['TAU', 'Tidewall Shieldline'], ['TAU', 'Tidewall Droneport'], ['TAU', 'Tidewall Gunrig']])('%s %s: a unit behind it has the Benefit of Cover, a unit beside it does not', (id, line) => {
  const s = game({ id, units: [[line, 1]] }, { id: 'SM', units: [['Intercessor Squad', 5], ['Hellblaster Squad', 5]] });
  put(s, 'p0-x0', { x: 22, y: 20 });
  const target = put(s, 'p1-x0', { x: 22, y: 28 }), [gun] = alive(put(s, 'p1-x1', { x: 22, y: 8 }));
  const covered = () => { s.turn++; return hasCover(s, gun, target); };
  expect(covered()).toBe(true);
  put(s, 'p0-x0', { x: 6, y: 40 });
  expect(covered()).toBe(false);
});

describe('asked in the enemy turn', () => {
  it('a save "when attacks are allocated" is offered once the enemy has picked its target, and the attack goes on after it', () => {
    const s = game({ id: 'SM', units: [['Hellblaster Squad', 5]] }, { id: 'SM', units: [['Lion El’jonson', 1]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); const lion = put(s, 'p1-x0', { x: 20, y: 34 });
    s.phase = 'shooting';
    const before = inv(s, lion);
    shoot(s, 'p0-x0', lion.id);
    expect(actsAsked(s)).toEqual(["The Emperor's Shield#0"]);
    expect(answerWithAct(s, lion.id, "The Emperor's Shield#0")).toBeNull();
    expect([before, inv(s, lion)]).toEqual([4, 3]);
    expect(s.window).toBeNull(); // once per battle: nothing left to ask
    expect(s.attack).not.toBeNull();
  });

  it('"in either player\'s Command phase" is asked at the start of the enemy\'s', () => {
    const s = game(SM, { id: 'TYR', units: [['Hive Tyrant', 1]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); const tyrant = put(s, 'p1-x0', { x: 20, y: 40 });
    s.active = 1; s.phase = 'fight'; s.fight = undefined as never;
    for (let i = 0; i < 8 && !s.window; i++) endPhase(s);
    expect([s.active, s.phase, s.window?.player]).toEqual([0, 'command', 1]);
    expect(actsAsked(s)).toHaveLength(1);
    expect(answerWithAct(s, tyrant.id, actsAsked(s)![0])).toBeNull();
    expect(said(s, /Shadow in the Warp/)).toBe(true);
  });

  it('a protection is asked about when the enemy shoots or fights it, not when nothing can reach it', () => {
    const s = game(SM, { id: 'CD', units: [['Daemon Prince of Chaos', 1]] });
    const foe = put(s, 'p0-x0', { x: 20, y: 20 }), prince = put(s, 'p1-x0', { x: 20, y: 34 });
    const names = (on: 'enemyShootingStart' | 'enemyFightStart') => askedActs(s, 1, on).map((m) => m.def.name);
    s.phase = 'shooting';
    expect(names('enemyShootingStart')).toContain('Unholy Vigour');
    prince.status = 'reserves';
    expect(names('enemyShootingStart')).toEqual([]);
    prince.status = 'board';
    s.phase = 'fight';
    expect(names('enemyFightStart')).toEqual([]); // 14" away: no fight for it
    put(s, foe.id, { x: 20, y: 30.5 });
    expect(names('enemyFightStart')).toContain('Unholy Vigour');
  });

  it("Airborne Insertion and Mount Up!: the owner is asked at the end of the enemy's Movement phase, a bot decides", () => {
    const at = () => {
      const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] }, { id: 'AM', units: [['Valkyrie', 1], ['Cadian Shock Troops', 10], ['Stormlord', 1], ['Cadian Shock Troops', 10]] });
      put(s, 'p0-x0', { x: 8, y: 8 }); const plane = put(s, 'p1-x0', { x: 14, y: 40 }), tank = put(s, 'p1-x2', { x: 32, y: 40 }); put(s, 'p1-x3', { x: 32, y: 33 });
      expect(embarkUnit(s, unitById(s, 'p1-x1'), plane, true)).toBeNull();
      s.phase = 'movement';
      return { s, plane, tank };
    };
    const { s, plane, tank } = at();
    endPhase(s);
    expect(actsAsked(s)).toEqual(['Airborne Insertion#0', 'Mount Up!#0']);
    expect(answerWithAct(s, plane.id, 'Airborne Insertion#0')).toBeNull();
    expect(unitById(s, 'p1-x1').status).toBe('board');
    expect(answerWithAct(s, tank.id, 'Mount Up!#0', 'p1-x3')).toBeNull();
    expect(unitById(s, 'p1-x3')).toMatchObject({ status: 'embarked', embarkedIn: tank.id });
    const bot = at().s;
    bot.bots = [1];
    endPhase(bot);
    expect(['stratReaction', 'abilityMove']).not.toContain(bot.window?.kind);
  });

  it('a question from the middle of an attack waits for its end, and never goes round in circles', () => {
    const s = game({ id: 'SM', units: [['Hellblaster Squad', 5]] }, { id: 'AS', det: 'Hallowed Martyrs', units: [['Canoness', 1], ['Battle Sisters Squad', 10]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); const lady = put(s, 'p1-x0', { x: 20, y: 34 }); put(s, 'p1-x1', { x: 30, y: 40 });
    s.phase = 'shooting';
    shoot(s, 'p0-x0', lady.id);
    s.window = null;
    killModel(s, lady, lady.models[0], 'p0-x0');
    expect(s.reactQueue).toHaveLength(1);
    afterReaction(s); // (the old loop put the question back and took it out again for ever)
    expect([s.window, s.reactQueue!.length]).toEqual([null, 1]);
    s.attack = null;
    afterReaction(s);
    expect(asked(s).map((o) => o.name)).toEqual(['DIVINE INTERVENTION']);
  });
});

describe('pressed in its phase', () => {
  it('Spirit Mark: a Wraith Construct hits one enemy unit harder, and only that one', () => {
    const s = game({ id: 'AE', units: [['Spiritseer', 1], ['Wraithguard', 5]] }, { id: 'SM', units: [['Intercessor Squad', 5], ['Hellblaster Squad', 5]] });
    const seer = put(s, 'p0-x0', { x: 14, y: 20 }), guard = put(s, 'p0-x1', { x: 18, y: 22 });
    put(s, 'p1-x0', { x: 14, y: 31 }); put(s, 'p1-x1', { x: 24, y: 31 });
    s.phase = 'movement';
    expect(useActByKey(s, seer.id, 'Spirit Mark (Psychic)#0', guard.id)).toBeNull();
    expect(s.window).toMatchObject({ kind: 'pick', rule: expect.stringMatching(/^Spirit Mark/), by: guard.id });
    answerPick(s, ['p1-x1']);
    s.phase = 'shooting';
    const sustained = (t: string) => buildShootPools(s, guard.id, t, { mode: 'normal' }).pools.some((p) => !!p.sustained);
    expect([sustained('p1-x0'), sustained('p1-x1')]).toEqual([false, true]);
  });

  it('detachment rules a player decides have a button at their moment', () => {
    const cd = game({ id: 'CD', det: 'Legion of Excess', units: [['Daemonettes', 10]] });
    const girls = put(cd, 'p0-x0', { x: 20, y: 20 }); put(cd, 'p1-x0', { x: 20, y: 40 });
    cd.phase = 'charge';
    expect(buttons(cd, 0)).toEqual([]);
    girls.chargedTurn = cd.turn;
    expect(buttons(cd, 0)).toEqual([expect.stringMatching(/^Seductive Gambit: /)]);

    const gk = game({ id: 'GK', det: 'Augurium Task Force', units: [['Strike Squad', 5]] });
    put(gk, 'p0-x0', { x: 20, y: 20 }); put(gk, 'p1-x0', { x: 20, y: 50 });
    gk.phase = 'movement';
    expect(buttons(gk, 0)).toContainEqual(expect.stringMatching(/^Prescient Redeployment: /));
  });

  it('Aerialists: only a unit that can embark in this Venom is offered, and it embarks there', () => {
    const s = game({ id: 'DRU', units: [['Venom', 1], ['Wracks', 5], ['Wracks', 10], ['Wracks', 5], ['Venom', 1]] });
    put(s, 'p0-x0', { x: 20, y: 24 }); put(s, 'p0-x1', { x: 20, y: 28 }); put(s, 'p0-x2', { x: 20, y: 19 }); put(s, 'p0-x3', { x: 34, y: 24 }); put(s, 'p0-x4', { x: 20, y: 31 }); put(s, 'p1-x0', { x: 20, y: 50 });
    s.phase = 'fight'; s.fight = { step: 'consolidate', stepPlayer: 0, chooser: 0, eligible: [], fought: [], forcedNext: null, movedThisStep: [] };
    const m = manualActs(s, 0).find((x) => x.def.holder.id === 'p0-x0')!;
    expect([m.why, m.targets.map((x) => x.id)]).toEqual([null, ['p0-x1']]);
    expect(useActByKey(s, 'p0-x0', m.def.key, 'p0-x1')).toBeNull();
    expect(unitById(s, 'p0-x1')).toMatchObject({ status: 'embarked', embarkedIn: 'p0-x0' });
  });

  it('Warprot Talisman: back into Reserves at the end of the enemy turn', () => {
    const s = game({ id: 'DG', det: 'Death Lord’s Chosen', enh: { 0: 'Warprot Talisman' }, units: [['Lord of Contagion', 1]] });
    const lord = put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 40 });
    const m = manualActs(s, 0).find((x) => x.def.name.startsWith('Warprot'))!;
    expect(m.why).toBeNull();
    expect(useActByKey(s, lord.id, m.def.key)).toBeNull();
    expect(lord.status).toBe('reserves');
  });
});

describe('done by itself', () => {
  it('Ram Jets: +D3" Move from the start of the Movement phase', () => {
    const s = game({ id: 'QI', units: [['Knight Destrier', 1]] });
    const k = put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 45 });
    const before = unitFlags(s, k).move;
    endPhase(s);
    expect(s.phase).toBe('movement');
    expect([1, 2, 3]).toContain(unitFlags(s, k).move - before);
  });

  it('Harpoon Barbs: a D6 when an engaged enemy unit falls back, before it moves', () => {
    const s = game({ id: 'SM', units: [['Hellblaster Squad', 5]] }, { id: 'TYR', units: [['Norn Assimilator', 1]] });
    const u = put(s, 'p0-x0', { x: 20, y: 20 }), norn = put(s, 'p1-x0', { x: 20, y: 24.4 });
    s.phase = 'movement';
    beginMove(s, u, 'normal');
    expect(said(s, /Harpoon Barbs/)).toBe(false);
    beginMove(s, u, 'fallback');
    expect(said(s, /Harpoon Barbs: rolled/)).toBe(true);
    expect(norn.status).toBe('board');
  });

  it('Tripwires: an enemy INFANTRY unit that ends a move or a charge near it, but not a tank', () => {
    const s = game({ id: 'ORK', units: [['Boyz', 10], ['Battlewagon', 1]] }, { id: 'AM', det: 'Recon Element', enh: { 0: 'Tripwires' }, units: [['Cadian Castellan', 1]] });
    const boyz = put(s, 'p0-x0', { x: 14, y: 20 }), wagon = put(s, 'p0-x1', { x: 30, y: 18 });
    put(s, 'p1-x0', { x: 20, y: 34 });
    s.phase = 'movement';
    const rolls = () => s.log.filter((l) => /Tripwires: rolled/.test(l.text)).length;
    commitMove(s, wagon, 'normal', shift(wagon, -6, 8));
    expect(rolls()).toBe(0);
    commitMove(s, boyz, 'normal', shift(boyz, 2, 6));
    expect(rolls()).toBe(1);
  });

  it('Floating Death: a spore that ends up near the enemy blows up, on either side\'s move', () => {
    for (const mover of ['p0-x0', 'p1-x0']) {
      const s = game({ id: 'ORK', units: [['Boyz', 10]] }, { id: 'TYR', units: [['Spore Mines', 3]] });
      s.active = mover.startsWith('p0') ? 0 : 1; s.phase = 'movement';
      const boyz = put(s, 'p0-x0', { x: 20, y: 20 }), mines = put(s, 'p1-x0', { x: 20, y: 30 });
      commitMove(s, unitById(s, mover), 'normal', shift(unitById(s, mover), 0, mover.startsWith('p0') ? 5 : -5));
      expect(alive(mines).length, mover).toBeLessThan(3);
      expect(said(s, /Floating Death/), mover).toBe(true);
      expect(alive(boyz).length).toBeGreaterThan(5);
    }
  });

  it('Grotesque Regeneration: a wounded Beast of Nurgle is whole again at the end of a phase', () => {
    const s = game({ id: 'CD', units: [['Beasts Of Nurgle', 1]] });
    const b = put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 45 });
    b.models[0].wounds = 2;
    endPhase(s);
    expect(b.models[0].wounds).toBe(b.models[0].profile.W);
  });

  it('a unit held down by a Traktor Kannon cannot take to the skies', () => {
    const s = game({ id: 'SM', units: [['Assault Intercessors With Jump Packs', 5]] });
    const u = put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 44 });
    s.phase = 'movement';
    beginMove(s, u, 'normal');
    expect([canFly(s, u), validateMove(s, u, 'normal', shift(u, 0, 8), { fly: true }).errors.length]).toEqual([true, 0]);
    addTimed(s, u, { e: { grounded: true }, label: 'Traktor Kannon', until: 'nextTurnStart', by: 1 });
    expect([canFly(s, u), validateMove(s, u, 'normal', shift(u, 0, 8), { fly: true }).errors.length]).toEqual([false, 1]);
  });

  it('a reaction to a Normal, Advance or Fall Back move is not woken by a charge', () => {
    const s = game({ id: 'ORK', units: [['Boyz', 10]] }, { id: 'SM', units: [['Infiltrator Squad', 5]] });
    const boyz = put(s, 'p0-x0', { x: 20, y: 20 }), inf = put(s, 'p1-x0', { x: 20, y: 33 });
    inf.abilities = [{ name: 'Evade and Survive (Once per phase, per unit)', text: '', type: 'Datasheet' } as never];
    boyz.move = 'normal'; s.phase = 'charge';
    commitCharge(s, boyz, shift(boyz, 0, 6), [inf.id]);
    expect(s.window).toBeNull();
    s.phase = 'movement';
    commitMove(s, boyz, 'normal', shift(boyz, 0, -1));
    expect((s.window as GameState['window'])?.kind).toBe('abilityMove');
  });
});

describe('what an ability may be used on', () => {
  it('Targeting Array: one Hit or Wound roll again, never the Damage roll', () => {
    const s = game({ id: 'TAU', units: [['Hammerhead Gunship', 1]] }, { id: 'ORK', units: [['Battlewagon', 1]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 34 });
    s.phase = 'shooting';
    shoot(s, 'p0-x0', 'p1-x0');
    const seen = new Set<string>();
    for (let i = 0; i < 40 && s.attack; i++) { for (const f of freeDiceNow(s)) if (f.name === 'Targeting Array') seen.add(f.stage); stepAttack(s); }
    expect([...seen].sort()).toEqual(['hit', 'wound']);
  });

  it('Decoy Targets: twice per battle, once a round, never on a model that is engaged', () => {
    const s = game({ id: 'AoI', det: 'Veiled Blade Elimination Force', units: [['Callidus Assassin', 1], ['Inquisitorial Agents', 6], ['Inquisitorial Agents', 6]], enh: { 0: 'Decoy Targets' } });
    put(s, 'p0-x0', { x: 10, y: 14 }); put(s, 'p0-x1', { x: 22, y: 14 }); const held = put(s, 'p0-x2', { x: 34, y: 14 }), foe = put(s, 'p1-x0', { x: 34, y: 24 });
    const gap = unitDistance(held, foe) - 0.8;
    for (const m of foe.models) m.y -= gap;
    s.phase = 'movement';
    const now = () => manualActs(s, 0).find((m) => m.def.name === 'Decoy Targets')!;
    expect(now().targets.map((t) => t.id)).toEqual(['p0-x1']);
    const key = now().def.key, play = () => useActByKey(s, 'p0-x0', key, 'p0-x1');
    expect(play()).toBeNull();
    expect(play()).not.toBeNull(); // not twice in a round
    s.round++; s.turn += 2;
    expect(play()).toBeNull();
    s.round++; s.turn += 2;
    expect(play()).not.toBeNull(); // twice per battle
  });

  it('Extremis Sanction: a once-per-battle ability of an Assassin twice, once a round', () => {
    const s = game({ id: 'AoI', det: 'Veiled Blade Elimination Force', units: [['Culexus Assassin', 1]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 27 });
    const play = () => useActByKey(s, 'p0-x0', 'Soulless Horror#0', 'p1-x0') === null, later = () => { s.round++; s.turn += 2; return play(); };
    expect([play(), play(), later(), later()]).toEqual([true, false, true, false]);
  });

  it('Adaptive Instincts: +1 Toughness counts for the attack that asked for it', () => {
    const s = game({ id: 'SM', units: [['Assault Intercessor Squad', 5]] }, { id: 'TYR', units: [['Tyranid Warriors With Melee Bio-weapons', 3]] });
    const me = put(s, 'p0-x0', { x: 20, y: 20 }), bugs = put(s, 'p1-x0', { x: 20, y: 30 }), gap = unitDistance(me, bugs) - 0.8;
    for (const m of bugs.models) m.y -= gap;
    s.phase = 'fight';
    const need = () => Math.max(...s.attack!.pools.map((p) => p.woundNeed ?? 0));
    startAttack(s, 'fight', me.id, bugs.id, buildFightPools(s, me.id, bugs.id).pools);
    const key = actsAsked(s)!.find((k) => k.startsWith('Adaptive Instincts'))!;
    const before = need();
    expect(answerWithAct(s, bugs.id, key)).toBeNull();
    rollHits(s); rollWounds(s);
    expect([before, need()]).toEqual([4, 5]);
  });

  it('"at the end of your opponent\'s Fight phase": Stasis Bomb slows the enemy unit picked', () => {
    const s = game({ id: 'SM', units: [['Ravenwing Dark Talon', 1]] }, { id: 'SM', units: [['Intercessor Squad', 5], ['Hellblaster Squad', 5]] });
    put(s, 'p0-x0', { x: 22, y: 24 }); put(s, 'p1-x0', { x: 14, y: 36 }); put(s, 'p1-x1', { x: 30, y: 36 });
    s.active = 1; s.phase = 'fight';
    endPhase(s);
    expect(s.window).toMatchObject({ kind: 'pick', rule: 'Stasis Bomb', ids: expect.arrayContaining(['p1-x0', 'p1-x1']) });
    answerPick(s, ['p1-x1']);
    expect(['p1-x0', 'p1-x1'].map((id) => unitFlags(s, unitById(s, id)).slowed)).toEqual([false, true]);
  });
});

it('an Enhancement that two Detachments share by name does what the one of its own Detachment does', () => {
  const what = (det: string) => {
    const u = unitById(game({ id: 'AM', det, enh: { 0: 'Grand Strategist' }, units: [['Cadian Castellan', 1]] }), 'p0-x0');
    return abilityRule(u, u.abilities.find((a) => a.name.startsWith('Grand Strategist'))!)?.note;
  };
  expect(what('Armoured Infantry')).toMatch(/redeployed/);
  expect(what('Combined Arms')).not.toMatch(/redeployed/);
});

describe('after the enemy has shot a unit', () => {
  /** The unit is shot and `wounds` attacks of 1 damage go through its save. */
  const shotBy = (side: Side, wounds: number) => {
    const s = game(side, { id: 'SM', units: [['Hellblaster Squad', 5]] }), u = put(s, 'p0-x0', { x: 20, y: 20 });
    put(s, 'p1-x0', { x: 20, y: 34 });
    s.phase = 'shooting'; s.active = 1;
    startAttack(s, 'shoot', 'p1-x0', 'p0-x0', buildShootPools(s, 'p1-x0', 'p0-x0', { mode: 'normal' }).pools);
    const [pool] = s.attack!.pools;
    Object.assign(pool, { damage: '1', wounds: Array.from({ length: wounds }, () => ({ v: 5, o: 'wound' })) });
    s.attack!.stage = 'save';
    stepAttack(s);
    for (const d of pool.saves) d.v = 1;
    stepAttack(s); finishAttack(s);
    return { s, u };
  };

  it('a surge "if one or more models were destroyed" is not given for a lost wound', () => {
    const BERZERKERS: Side = { id: 'WE', units: [['Khorne Berzerkers', 10]] }; // (2 Wounds a model)
    const one = shotBy(BERZERKERS, 1), dead = shotBy(BERZERKERS, 2);
    expect([alive(one.u).length, one.s.window?.kind]).toEqual([10, undefined]);
    expect([alive(dead.u).length, dead.s.window?.kind]).toEqual([9, 'abilityMove']);
  });

  it('Nanosaturation: snap shooting only, also for a unit under half its strength', () => {
    const { s, u } = shotBy({ id: 'NEC', det: 'Hand of the Dynasty', units: [['Necron Warriors', 10]] }, 6);
    expect(alive(u).length).toBeLessThan(6);
    const offer = asked(s).find((o) => o.name === 'NANOSATURATION');
    expect(offer?.units).toEqual([u.id]);
    answerReaction(s, card(s, 0, 'NANOSATURATION').id, u.id);
    expect(said(s, /NANOSATURATION: Necron Warriors shoots Hellblaster Squad \(snap shooting/)).toBe(true);
  });
});

describe('healing by a rule', () => {
  it('Dark Sacrifice: the Damned lose D3+3 wounds and one Knight heals as many', () => {
    const s = game({ id: 'QT', det: 'Iconoclast Fiefdom', units: [['Cultist Mob', 10], ['War Dog Karnivore', 1], ['War Dog Karnivore', 1]] });
    put(s, 'p0-x0', { x: 20, y: 20 });
    const dogs = ['p0-x1', 'p0-x2'].map((id, i) => put(s, id, { x: 13 + i * 14, y: 24 }));
    for (const d of dogs) d.models[0].wounds = 2;
    applyDetachmentStratagem(s, 0, card(s, 0, 'DARK SACRIFICE'), 'p0-x0', {});
    if (s.window?.kind === 'pick') answerPick(s, [dogs[0].id]);
    const healed = dogs.map((d) => d.models[0].wounds - 2), lost = 10 - alive(unitById(s, 'p0-x0')).length;
    expect(healed.filter((n) => n > 0)).toEqual([lost]);
    expect(lost).toBeGreaterThan(3);
  });

  it('Reverberating Summons brings back one Plaguebearer for each model the bell destroys, in a Death Guard army too', () => {
    for (const [id, det] of [['CD', undefined], ['DG', 'Tallyband Summoners']] as const) {
      const s = game({ id, det, units: [['Great Unclean One', 1, { wargear: [{ opt: 1, choice: 0, count: 1 }] }], ['Plaguebearers', 10]] });
      put(s, 'p0-x0', { x: 20, y: 20 }); const bearers = put(s, 'p0-x1', { x: 28, y: 22 }), boyz = put(s, 'p1-x0', { x: 20, y: 24 });
      for (const m of bearers.models.slice(5)) { m.dead = true; m.wounds = 0; }
      s.phase = 'fight';
      startAttack(s, 'fight', 'p0-x0', boyz.id, buildFightPools(s, 'p0-x0', boyz.id, { weapon: 'Doomsday bell' }).pools);
      resolveAll(s); finishAttack(s);
      const killed = 10 - alive(boyz).length;
      expect([id, killed > 0, alive(bearers).length]).toEqual([id, true, Math.min(10, 5 + killed)]);
    }
  });
});
