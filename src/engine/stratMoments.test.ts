// The moments of the game a stratagem can answer, and the units it is asked about: each test plays the moment.
import { describe, expect, it } from 'vitest';
import { applyMortalWounds, buildShootPools, endUnitShooting, finishAttack, killModel, resolveAll, startAttack } from './attack';
import { botRapidIngress } from '../ai/botStrats';
import { autoCharge, beginMove, chargeEligibility, commitCharge, commitMove, declareCharge, endPhase, formationAt, homeAt, homes, ingressUnit, rapidIngress, rapidIngressCandidates } from './game';
import { alive, midKey, runStep, stratCost, strength, unitById, unitDistance } from './state';
import { canMakePact, makeDarkPact } from '../factions/darkPacts';
import { answerReaction, applyDetachmentStratagem, stratagemBlock } from '../rules-engine/stratagems';
import { cond } from '../rules-engine/effects';
import { asked, card, game, ORKS, put, take, type Side } from './testGame';
import type { GameState } from './types';

describe('who a card is for', () => {
  it('only the commander of a command squad is a CHARACTER: killing the others is not Assassination', () => {
    const s = game({ id: 'AM', units: [['Cadian Command Squad', 5]] });
    const u = put(s, 'p0-x0', { x: 20, y: 30 });
    const chars = u.models.filter((m) => m.keywords.includes('CHARACTER'));
    expect(chars.map((m) => m.name)).toEqual(['Cadian Commander']);
    s.modelDeaths = [];
    killModel(s, u, u.models.find((m) => !m.isCharacter)!);
    expect(s.modelDeaths.map((d) => d.character)).toEqual([false]);
  });

  it('Houndpack Lance: three WAR DOGS are CHARACTERS, the Warlord and Enhancement bearers first, and Vox-howl is for them', () => {
    const s = game({ id: 'QT', det: 'Houndpack Lance', warlord: 3, enh: { 4: 'Loping Predator' }, units: [['War Dog Brigand', 1], ['War Dog Karnivore', 1], ['War Dog Executioner', 1], ['War Dog Huntsman', 1], ['War Dog Stalker', 1]] });
    const chars = s.units.filter((u) => u.owner === 0 && u.keywords.includes('CHARACTER'));
    expect(chars).toHaveLength(3);
    expect(chars.map((u) => u.id)).toEqual(expect.arrayContaining(['p0-x3', 'p0-x4']));
    put(s, 'p0-x3', { x: 20, y: 30 }); const plain = put(s, s.units.find((u) => u.owner === 0 && !chars.includes(u))!.id, { x: 30, y: 30 });
    put(s, 'p1-x0', { x: 20, y: 36 });
    s.phase = 'shooting';
    expect(stratagemBlock(s, 0, card(s, 0, 'VOX-HOWL'), unitById(s, 'p0-x3'))).toBeNull();
    expect(stratagemBlock(s, 0, card(s, 0, 'VOX-HOWL'), plain)).not.toBeNull();
  });

  it('Grot Shields is asked for the Gretchin near the unit that is shot, not for that unit', () => {
    const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] }, { id: 'ORK', det: 'Runt Swarm', units: [['Boyz', 10], ['Gretchin', 11], ['Gretchin', 11]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); const boyz = put(s, 'p1-x0', { x: 20, y: 34 });
    put(s, 'p1-x1', { x: 20, y: 38.5 }); put(s, 'p1-x2', { x: 36, y: 55 });
    s.phase = 'shooting';
    startAttack(s, 'shoot', 'p0-x0', boyz.id, buildShootPools(s, 'p0-x0', boyz.id, { mode: 'normal' }).pools);
    expect(asked(s).find((o) => o.name === 'GROT SHIELDS')?.units).toEqual(['p1-x1']);
  });

  it('the strength of a unit of one model is counted in wounds', () => {
    const s = game({ id: 'SM', units: [['Redemptor Dreadnought', 1]] });
    const u = put(s, 'p0-x0', { x: 20, y: 30 });
    const has = (c: string) => cond(c, { s, A: u, holder: u });
    expect([strength(u), has('belowStarting'), has('belowHalf')]).toEqual(['full', false, false]);
    u.models[0].wounds -= 1;
    expect([strength(u), has('belowStarting'), has('belowHalf')]).toEqual(['below', true, false]);
    u.models[0].wounds = 3;
    expect([strength(u), has('belowHalf')]).toEqual(['belowHalf', true]);
  });

  it('a list of units may name datasheets: Battle Protocols gives the Kastelan Robots of a maniple their attacks', () => {
    const s = game({ id: 'AdM', units: [['Kastelan Robots', 2]] });
    const u = put(s, 'p0-x0', { x: 20, y: 30 });
    expect(cond('modelKw:KASTELAN ROBOTS', { s, A: u, holder: u, m: alive(u)[0] })).toBe(true);
  });
});

describe('Fall Back, charges and what lies in the way', () => {
  it("Where D'ya Fink You're Going?: a vehicle that falls back from Beast Snaggas makes three more hazard rolls", () => {
    const s = game({ id: 'SM', units: [['Rhino', 1]] }, { id: 'ORK', det: 'Da Big Hunt', units: [['Beast Snagga Boyz', 10]] });
    s.bots = [1];
    const rhino = put(s, 'p0-x0', { x: 20, y: 20 }); const boyz = put(s, 'p1-x0', { x: 20, y: 24.6 });
    alive(boyz).forEach((m, i) => { m.x = rhino.models[0].x + (i - 4.5) * 1.3; m.y = rhino.models[0].y + 3.2 + (Math.abs(i - 4.5) > 1 ? 2 : 0); });
    s.phase = 'movement';
    const back = () => commitMove(s, rhino, 'fallback', new Map(alive(rhino).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x, y: m.y - 8 }]])));
    beginMove(s, rhino, 'fallback');
    expect(s.log.some((l) => l.text.includes("WHERE D'YA FINK YOU'RE GOING?"))).toBe(true);
    back();
    const roll = s.log.find((l) => /Desperate Escape/.test(l.text) && /\[/.test(l.text))!.text;
    expect(/\[([\d\s,+]+)\]/.exec(roll)![1].match(/\d/g)).toHaveLength(4); // one for the model, three for the Beast Snaggas
  });

  it('Minefield: the models of a unit that ends its charge next to the Platoon roll for the mines', () => {
    const s = game(ORKS, { id: 'AM', det: 'Siege Regiment', units: [['Cadian Shock Troops', 10]] });
    const boyz = put(s, 'p0-x0', { x: 20, y: 20 }), guard = put(s, 'p1-x0', { x: 20, y: 28 });
    s.phase = 'charge';
    applyDetachmentStratagem(s, 1, card(s, 1, 'MINEFIELD'), guard.id);
    const paths = new Map(alive(boyz).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x, y: m.y + 5 }]]));
    commitCharge(s, boyz, paths, [guard.id]);
    expect(s.log.some((l) => /MINEFIELD: rolled/.test(l.text))).toBe(true);
  });
});

describe('a unit that dies', () => {
  it('Victory Before Death: the objective it held when it died is secured', () => {
    const s = game({ id: 'AC', det: 'Grav-Assault Force', units: [['Custodian Guard', 4], ['Caladius Grav-Tank', 1]] });
    s.bots = [0];
    const o = s.objectives[0], u = unitById(s, 'p0-x1');
    put(s, 'p0-x1', { x: o.x, y: o.y }); put(s, 'p1-x0', { x: 40, y: 58 });
    o.controller = 0;
    applyMortalWounds(s, u, 99, 'test');
    expect(u.status).toBe('destroyed');
    expect(u.diedOn).toContain(o.id);
    expect(s.log.some((l) => l.text.includes('VICTORY BEFORE DEATH'))).toBe(true);
    expect(o.secured).toBe(0);
  });
});

describe('questions in the middle of a step', () => {
  const start = () => {
    const s = game({ id: 'SM', det: "Medusa's Wrath", units: [['Redemptor Dreadnought', 1]] });
    put(s, 'p0-x0', { x: 20, y: 30 }); put(s, 'p1-x0', { x: 20, y: 36 });
    return s;
  };
  const kill = (s: GameState) => applyMortalWounds(s, unitById(s, 'p0-x0'), 99, 'test');
  /** Runs the step to its end, answering every question with `use` (the card to play, or nothing). */
  const play = (s: GameState, use: string | null) => {
    const seen: string[] = [];
    for (let r = runStep(s, kill); ;) {
      if ('next' in r) return { next: r.next, seen };
      const { ask, given } = r, o = ask.offers.find((x) => x.stratId === (use && card(s, 0, use).id));
      seen.push(midKey(ask.on, ask.ctx));
      r = runStep(s, kill, [...given, { key: midKey(ask.on, ask.ctx), stratId: o?.stratId ?? null, unitId: o?.units[0] }]);
    }
  };

  it('stops, leaves the game as it was, and carries on with the answer', () => {
    const s = start(), before = JSON.stringify(s);
    const { next, seen } = play(s, 'VENGEFUL ANIMUS');
    expect(seen.length).toBeGreaterThan(0);
    expect(JSON.stringify(s)).toBe(before);
    expect(next.log.some((l) => l.text.includes('VENGEFUL ANIMUS'))).toBe(true);
    expect(next.players[0].cp).toBeLessThan(s.players[0].cp);
  });
  it('asks each question once when the answer is no', () => {
    const { next, seen } = play(start(), null);
    expect(new Set(seen).size).toBe(seen.length);
    expect(next.log.some((l) => l.text.includes('VENGEFUL ANIMUS'))).toBe(false);
    expect(unitById(next, 'p0-x0').status).toBe('destroyed');
  });
});

describe('Dark Pacts of a Shadow Legion', () => {
  it('UNDIVIDED units may make one, and Be’lakor passes without a roll', () => {
    const s = game({ id: 'CD', det: 'Shadow Legion', units: [['Be’lakor', 1], ['Bloodletters', 10]] });
    const lord = put(s, 'p0-x0', { x: 20, y: 30 }); put(s, 'p1-x0', { x: 20, y: 40 });
    s.phase = 'shooting';
    expect(canMakePact(s, lord)).toBe(true);
    const w = lord.models[0].wounds;
    expect(makeDarkPact(s, lord, 'lethal' as never).passed).toBe(true);
    expect(lord.models[0].wounds).toBe(w);
  });
});

describe('after the shooting of a unit', () => {
  it('the owner of a unit that was shot is asked once, when all of the attacks are done', () => {
    const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] }, { id: 'SM', det: 'Devastator Brethren', units: [['Intercessor Squad', 10]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 36 });
    s.phase = 'shooting';
    const pools = buildShootPools(s, 'p0-x0', 'p1-x0', { mode: 'normal' }).pools;
    const names: string[][] = [];
    for (const pool of pools) {
      alive(unitById(s, 'p1-x0')).forEach((m) => { m.wounds = 1; });
      startAttack(s, 'shoot', 'p0-x0', 'p1-x0', [pool]);
      while (s.window) { names.push(asked(s).map((o) => o.name)); answerReaction(s, null); }
      resolveAll(s); finishAttack(s);
      while (s.window) { names.push(asked(s).map((o) => o.name)); answerReaction(s, null); }
    }
    endUnitShooting(s, unitById(s, 'p0-x0'));
    while (s.window) { names.push(asked(s).map((o) => o.name)); answerReaction(s, null); }
    expect(names.filter((n) => n.includes('HAIL OF VENGEANCE')).length).toBeLessThanOrEqual(1);
  });
});

describe('cards that name an enemy unit but are played on one of ours', () => {
  /** The enemy unit makes this move; what the player is asked then. */
  const after = (s: GameState, kind: 'normal' | 'fallback', dy: number) => {
    s.phase = 'movement'; s.active = 1;
    const foe = unitById(s, 'p1-x0');
    beginMove(s, foe, kind);
    commitMove(s, foe, kind, new Map(alive(foe).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x, y: m.y + dy }]])));
    return asked(s);
  };

  it('Whirligig Evasion: an unengaged Deffkoptas unit within 8" of the enemy that moved', () => {
    const s = game({ id: 'ORK', det: 'Flyboyz', units: [['Deffkoptas', 3]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 32 });
    expect(after(s, 'normal', -4)).toContainEqual({ name: 'WHIRLIGIG EVASION', units: ['p0-x0'] });
  });

  it('A Challenge Met: only for a WYCH CULT unit', () => {
    const s = game({ id: 'DRU', det: 'Spectacle of Spite', units: [['Wyches', 10], ['Kabalite Warriors', 10]] });
    put(s, 'p0-x0', { x: 16, y: 20 }); put(s, 'p0-x1', { x: 26, y: 20 }); put(s, 'p1-x0', { x: 21, y: 32 });
    expect(after(s, 'normal', -4.5)).toContainEqual({ name: 'A CHALLENGE MET', units: ['p0-x0'] });
  });

  it('Duty Unending: the unit the enemy fell back from', () => {
    const s = game({ id: 'GK', det: 'Brotherhood Strike', units: [['Strike Squad', 5]] });
    const a = put(s, 'p0-x0', { x: 20, y: 20 }), foe = put(s, 'p1-x0', { x: 20, y: 27 }), gap = unitDistance(a, foe) - 0.8;
    for (const m of foe.models) m.y -= gap;
    expect(after(s, 'fallback', 5.5)).toContainEqual({ name: 'DUTY UNENDING', units: ['p0-x0'] });
  });

  it('Exact Punishment: the unit next to the one that was shot dead', () => {
    const s = game({ id: 'AoI', det: 'Ordo Hereticus Purgation Force', units: [['Inquisitorial Agents', 6], ['Inquisitorial Agents', 6]] }, { id: 'SM', units: [['Intercessor Squad', 10]] });
    const dead = put(s, 'p0-x0', { x: 17, y: 20 }); put(s, 'p0-x1', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 18, y: 36 });
    for (const m of dead.models.slice(1)) { m.dead = true; m.wounds = 0; }
    s.phase = 'shooting'; s.active = 1;
    startAttack(s, 'shoot', 'p1-x0', dead.id, buildShootPools(s, 'p1-x0', dead.id, { mode: 'normal' }).pools);
    resolveAll(s); finishAttack(s); endUnitShooting(s, unitById(s, 'p1-x0'));
    expect(dead.status).toBe('destroyed');
    expect(asked(s)).toContainEqual({ name: 'EXACT PUNISHMENT', units: ['p0-x1'] });
  });

  it('Archdisruptor Darts: a VEHICLE the charge ended engaged with', () => {
    const s = game({ id: 'DRU', det: 'Exhibition of Slaughter', units: [['Wyches', 10]] }, { id: 'ORK', units: [['Battlewagon', 1]] });
    const wyches = put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 30 });
    s.phase = 'charge';
    declareCharge(s, wyches); wyches.chargeRoll = 12;
    expect(autoCharge(s, wyches, ['p1-x0'])).toBe(true);
    expect(asked(s)).toContainEqual({ name: 'ARCHDISRUPTOR DARTS', units: ['p0-x0'] });
  });

  it('Blazing Earth: a unit with [MELTA] weapons as well as one with [TORRENT] ones', () => {
    const s = game({ id: 'SM', det: "Forgefather’s Seekers", units: [['Infernus Squad', 5], ['Eradicator Squad with Melta Rifles', 3], ['Intercessor Squad', 5]] });
    put(s, 'p0-x0', { x: 14, y: 20 }); put(s, 'p0-x1', { x: 22, y: 20 }); put(s, 'p0-x2', { x: 30, y: 20 }); put(s, 'p1-x0', { x: 22, y: 28 });
    s.phase = 'shooting'; s.active = 1;
    endPhase(s);
    expect(asked(s).find((o) => o.name === 'BLAZING EARTH')?.units.sort()).toEqual(['p0-x0', 'p0-x1']);
  });

  it('From Beyond the Veil: a unit in Reserves arrives at the end of the enemy Movement phase, also in round 1', () => {
    const s = game({ id: 'CD', det: 'Cavalcade of Chaos', units: [['Bloodcrushers', 3]] });
    const u = unitById(s, 'p0-x0');
    u.status = 'reserves'; s.round = 1; s.phase = 'movement'; s.active = 1;
    expect(rapidIngressCandidates(s, 0)).toEqual([]);
    applyDetachmentStratagem(s, 0, card(s, 0, 'FROM BEYOND THE VEIL'), u.id);
    expect(rapidIngressCandidates(s, 0)).toEqual([u]);
  });

  it('a unit that a card sets up more than 6" away charges only if that card lets it', () => {
    const chargeAfter = (side: Side, name: string, y: number) => {
      const s = game(side), u = unitById(s, 'p0-x0');
      put(s, 'p1-x0', { x: 22, y: 40 });
      u.status = 'reserves'; s.phase = 'movement';
      applyDetachmentStratagem(s, 0, card(s, 0, name), u.id);
      const r = ingressUnit(s, u, formationAt(u, { x: 22, y }));
      expect(r.ok, r.errors?.join()).toBe(true);
      s.phase = 'charge';
      return chargeEligibility(s, u);
    };
    expect(chargeAfter({ id: 'CD', det: 'Daemonic Incursion', units: [['Bloodletters', 10]] }, 'DENIZENS OF THE WARP', 28)).toBeNull();
    expect(chargeAfter({ id: 'NEC', det: 'Hypercrypt Legion', units: [['Canoptek Wraiths', 3]] }, 'COSMIC PRECISION', 28)).toMatch(/does not let it charge/);
  });
});

describe('the core Stratagems of the opponent\'s turn are asked about only when they can do something', () => {
  /** The question at the end of this phase of the Orks, whose Boyz stand `away` inches (centre to centre) from one Space Marine unit. */
  const question = (sheet: string, models: number, away: number, phase: 'movement' | 'charge', change: (s: GameState) => void = () => {}) => {
    const s = game({ id: 'SM', units: [[sheet, models]] }, { id: 'ORK', units: [['Boyz', 10]] });
    put(s, 'p0-x0', { x: 22, y: 12 }); put(s, 'p1-x0', { x: 22, y: 12 + away });
    s.active = 1; s.phase = phase;
    change(s);
    endPhase(s);
    return s.window?.kind;
  };
  const boyz = (s: GameState) => unitById(s, 'p1-x0');

  it('Fire Overwatch: a gun reaches a unit that moved', () => {
    const moved = (s: GameState) => { boyz(s).move = 'normal'; };
    expect(question('Assault Intercessor Squad', 5, 16, 'movement', moved)).toBe('fireOverwatch');
    expect(question('Assault Intercessor Squad', 5, 23, 'movement', moved)).toBeUndefined(); // pistols: 18"
    expect(question('Intercessor Squad', 5, 23, 'movement', moved)).toBe('fireOverwatch');
  });

  it('Smokescreen: an enemy unit can shoot the SMOKE unit', () => {
    expect(question('Rhino', 1, 14, 'movement')).toBe('smokescreen');
    expect(question('Rhino', 1, 45, 'movement')).toBeUndefined();
    expect(question('Rhino', 1, 14, 'movement', (s) => { boyz(s).move = 'fallback'; s.players[0].cp = 0; })).toBeUndefined();
  });

  it('Heroic Intervention: a unit that charged is within 12", or any is within 6" for 2 CP', () => {
    const charged = (s: GameState) => { boyz(s).chargedTurn = s.turn; };
    expect(question('Intercessor Squad', 5, 13, 'charge', charged)).toBe('heroicIntervention');
    expect(question('Intercessor Squad', 5, 13, 'charge')).toBeUndefined();
    expect(question('Intercessor Squad', 5, 8, 'charge')).toBe('heroicIntervention');
    expect(question('Intercessor Squad', 5, 8, 'charge', (s) => { s.players[0].cp = 1; })).toBeUndefined();
  });
});

describe('Rapid Ingress costs what the place costs', () => {
  const TERMINATORS: Side = { id: 'SM', units: [['Terminator Squad', 5]] };
  /** Player 0's unit in Reserves with its token at (20, 30), in the opponent's turn. */
  const token = (side: Side, foe = { x: 40, y: 5 }, cp = 0) => {
    const s = game(side), u = unitById(s, 'p0-x0');
    u.status = 'reserves'; u.homer = { x: 20, y: 30 };
    put(s, 'p1-x0', foe);
    s.active = 1; s.phase = 'movement'; s.players[0].cp = cp;
    return { s, u };
  };
  it('Teleport Homer: free with one model within 3" of the token, 1 CP anywhere else', () => {
    const arrive = (y: number, cp: number, foe?: { x: number; y: number }) => {
      const { s, u } = token(TERMINATORS, foe, cp), pos = formationAt(u, { x: 20, y });
      return [rapidIngressCandidates(s, 0).includes(u), !!homeAt(s, u, pos), rapidIngress(s, u, pos).ok, s.players[0].cp, u.status, !!u.homer];
    };
    expect(arrive(34, 0)).toEqual([true, true, true, 0, 'board', false]); // its other models are farther away
    expect(arrive(44, 1)).toEqual([true, false, true, 0, 'board', true]);
    expect(arrive(44, 0)).toEqual([true, false, false, 0, 'reserves', true]);
    expect(arrive(32, 1, { x: 20, y: 24 })).toEqual([true, false, false, 1, 'reserves', true]); // an enemy unit within 8" of the token
  });
  it('the token leaves the other discounts of the unit alone', () => {
    const { s, u } = token({ id: 'SM', det: 'Saga of the Great Wolf', units: [['Terminator Squad', 5], ['Captain In Terminator Armour', 1, { attachTo: 'x0' }]], enh: { 1: "Grimnar's Mark" } });
    const cost = () => stratCost(s, 'rapid-ingress', u), at = formationAt(u, { x: 20, y: 33 });
    expect(cost()).toBe(0); // Grimnar's Mark, once per battle round
    expect(rapidIngress(s, u, at).ok).toBe(true);
    expect([u.homer, cost()]).toEqual([undefined, 0]);
    u.status = 'reserves'; s.turn += 1; // another phase of the same round
    expect(rapidIngress(s, u, at).ok).toBe(true);
    expect(cost()).toBe(1);
  });
  it('Homing Beacon: any unit, once per battle, near a unit whose bearer lives', () => {
    const s = game({ id: 'TAU', units: [['Stealth Battlesuits', 5, { wargear: [take('TAU', 'Stealth Battlesuits', 'Homing beacon')] }], ['Crisis Starscythe Battlesuits', 3], ['Crisis Sunforge Battlesuits', 3], ['Stealth Battlesuits', 5, { wargear: [] }]] });
    const suits = put(s, 'p0-x0', { x: 20, y: 30 }), crisis = unitById(s, 'p0-x1');
    put(s, 'p0-x3', { x: 36, y: 30 }); put(s, 'p1-x0', { x: 40, y: 5 });
    s.active = 1; s.phase = 'movement'; s.players[0].cp = 0;
    expect(homes(s, crisis).map((h) => h.by.id)).toEqual([suits.id]);
    expect(rapidIngress(s, crisis, formationAt(crisis, { x: 36, y: 34 })).errors).toEqual(['Not enough CP']); // that unit has no beacon
    expect(rapidIngress(s, crisis, formationAt(crisis, { x: 20, y: 35 })).ok).toBe(true);
    expect([s.players[0].cp, homes(s, unitById(s, 'p0-x2'))]).toEqual([0, []]);
    suits.used = {};
    suits.models.forEach((m) => { if (m.gear?.includes('Homing beacon')) m.dead = true; });
    expect(homes(s, crisis)).toEqual([]);
  });
  it('a bot without a Command point arrives at the token, and stays in Reserves without one', () => {
    for (const homer of [true, false]) {
      const { s, u } = token(TERMINATORS, { x: 20, y: 42 });
      s.bots = [0];
      if (!homer) u.homer = undefined;
      expect(botRapidIngress(s, 0)).toBe(homer);
      expect([u.status, u.homer, s.players[0].cp]).toEqual([homer ? 'board' : 'reserves', undefined, 0]);
    }
  });
});
