// Abilities you use (buttons) or that happen at a moment of the game (triggers):
// "Once per battle, at the start of the Fight phase…", "In your Command phase, this unit heals 3 wounds",
// "Each time this unit ends a Charge move, roll one D6…", "After this unit has shot, select one enemy unit hit…".
// The specs live with the ability in data/abilities/<faction>.json ("act"), so new abilities are data, not code.
import {
  applyMortalWounds, buildFightPools, buildShootPools, expectedDamage, finishAttack, forceDie, onAttackFinished, onAttackStart, onModelKilled, onMortalWounds, rerollOne, resolveAll, startAttack,
  setFreeDamageHook, targetToughness, woundNeed,
} from '../engine/attack';
import { addMod } from '../engine/combatMods';
import { RULES } from '../engine/config';
import { d6, exprAverage, rollExpr, rollN } from '../engine/dice';
import { addCondition, battleShockMod, emit, on, rescueDie, runActionHandlers, shockDice } from '../engine/events';
import { askPick, onPick, openQuestion, type Pick, askSeek } from '../engine/picks';
import {
  abilityOff, abilityRule, activeRules, addTimed, attacksOver, bearersOf, bestLd, cond, DET_RULES, fellOn, fightOnDeathFor, grantsOf, hasAb, isRiled, retaliateFor, rollMods, type Effect, type FreeDieSpec,
  type Incoming, type Limit, tokenUses, unitFlags, unitMatches, wk,
} from './effects';
import { baseDist, bodyAt, bodyTouchesPoly, dist, gap, ptGap } from '../engine/geometry';
import { objName, unitInRange } from '../engine/missions';
import { gainCp, alive, type ReactOn, boardUnits, centreOf, emitReact, engagedEnemies, extractToReserves, hasKw, heroFx, log, notifyAbilityCpGain, onBoard, other, pace, phaseKey, playsItself, pushFx, tableH, tableW, unitById, unitDistance, bySize } from '../engine/state';
import type { AttackSession, GameState, ModelState, MoveKind, PlayerId, ReactCtx, TimedEffect, UnitState } from '../engine/types';
import { unitVisibleTo } from '../engine/visibility';

export type Trigger =
  | 'formation' | 'battleStart' | 'roundStart' | 'commandStart' | 'command' | 'anyCommand' | 'commandEnd'
  | 'movement' | 'endOfNormalMove' | 'movementEnd' | 'opponentMovementEnd' | 'shooting' | 'selectedToShoot' | 'afterShooting' | 'afterShootingButton'
  | 'selectedToFight' | 'fightStart' | 'fightStartButton' | 'afterFighting' | 'endOfCharge'
  | 'anyPhase' | 'opponentTurnEnd' | 'opponentFightEnd' | 'onDeath' | 'friendlyDeath' | 'shotByEnemy' | 'enemyMovedNear' | 'enemyFellBack'
  | 'enemyFallsBack' // an enemy unit engaged with this one is selected to Fall Back: before it moves
  | 'mortalTaken' | 'becameShocked' | 'passengerDisembarks' | 'movementStart' | 'fightEnd' | 'attackStart'
  | 'attacked' | 'friendlyTargeted' | 'fightEndButton' | 'chargeStart' | 'chargeEnd'
  | 'shootingStart' | 'oppShootingStart' | 'eachCommandStart' | 'shootingEnd' | 'charge'
  | 'arrived' // the unit was just set up from Reserves (Deep Strike or ingress)
  | 'oppChargeStart'; // start of the opponent's Charge phase

export type Until = TimedEffect['until'];

export interface TargetSpec {
  side: 'self' | 'friendly' | 'enemy';
  range?: number; // within X" of the ability's models
  rangeBonusIf?: { ability: string; add: number }; // … X" further when the unit also has this ability (Crown of Worms)
  engaged?: boolean; // enemy unit engaged with the ability's unit
  visible?: boolean;
  seenBy?: string[]; // visible to one or more friendly units with these keywords
  units?: string[]; // keyword filters
  notSelf?: boolean;
  hit?: boolean; // enemy unit hit by this unit's attacks this phase
  hitWeapon?: string; // … hit by attacks with this weapon
  shocked?: boolean; // friendly unit that is battle-shocked
  damaged?: boolean; // friendly unit with a wounded model
  each?: boolean; // every unit that qualifies, not one of them
  count?: number | 'round' | 'battleSize'; // up to this many of them (battleSize: 2 / 3 / 4)
  anywhere?: boolean; // units not on the battlefield count too (Declare Battle Formations, start of the battle)
  inReserves?: boolean; // friendly unit in Reserves
  attacker?: boolean; // the unit whose attack destroyed this model
  notLoneOperative?: boolean;
  ctxUnit?: boolean; // the unit the trigger is about ("that unit": the unit disembarking, the friendly unit under attack)
  advanced?: boolean; // a unit that made an Advance move this turn
  movedOver?: boolean; // an enemy unit this unit moved over in its last Normal move
  embarks?: number; // can embark in this TRANSPORT now: wholly within `range`, unengaged, at most this many models (Rapid Embarkation)
  unengaged?: boolean; // a unit not engaged with any enemy unit of its own
  nearCtx?: number; // within X" of the unit the trigger is about, even a destroyed one (Executioner)
  far?: number; // more than X" from every unit of this army (Artillery Support)
}

export interface Action {
  on?: 'self' | 'target' | 'attacker';
  buff?: Effect[]; // timed effect on the unit
  bearerOnly?: boolean; // … on the models that have the ability only ("this model")
  incoming?: Omit<Incoming, 'by'>; // mark: your attacks against that unit get better
  selfOnly?: boolean; // … for this unit's attacks only
  thenEnemy?: { label: string; visible?: boolean; range?: number; do: Action[] }; // then select one enemy unit (seen by this unit); `do` runs with the first pick as the unit using it (Spirit Mark)
  fromThisTransport?: boolean; // … for units that disembarked from this transport this turn
  fromDisembarked?: boolean; // … for units that disembarked from any transport this turn
  until?: Until;
  mark?: string;
  heal?: string; // wounds regained (on the most damaged model)
  revive?: number | string; // destroyed models returned: a number, or dice ("D3")
  reviveW1?: boolean; // with revive: W1 models only (Replenishing Swarms)
  reviveLater?: { on: number; wounds: number; ld?: boolean; woundsRoll?: string; half?: boolean; miracle?: number; own?: boolean; once?: boolean }; // this model rolls at the end of the phase to come back (ld: a Leadership test instead; woundsRoll: with that many wounds; half: with half its Wounds)
  mortals?: string; // mortal wounds
  precisionMortals?: boolean; // mortal wounds can be allocated to a CHARACTER model as Precision
  mortalsVehicle?: string; // … instead, if the unit is a VEHICLE
  mortalsMV?: string; // … instead, if the unit is a MONSTER or VEHICLE
  shock?: number; // battle-shock test with this modifier (negative = harder)
  shockFailEffects?: Effect[]; // timed effects applied to the tested unit only if its test fails
  battleShock?: boolean; // the unit becomes battle-shocked
  unshock?: boolean;
  riled?: boolean; // Orks: riled up until the start of your next turn
  cp?: number;
  miracle?: number; // Adepta Sororitas: gain this many Miracle dice (negative: discard, the lowest first)
  tyr?: 'shadow' | 'tunnel'; // Tyranids: unleash the Shadow in the Warp
  copyOrders?: boolean; // Orders on this unit and on the target affect both (Coordinated Action)
  order?: number; // the OFFICER issues this many Orders now, outside its usual count (picked as the bot would)
  oppCp?: number; // the opponent loses this many CP (negative number; never below 0) (Honourable Combatant)
  reserves?: boolean; // remove the unit and place it into Strategic Reserves
  earlyArrival?: boolean; // the unit may arrive from Reserves this battle round
  move?: string; // an extra Normal move of up to this many inches (dice allowed, "M" = the unit's Move)
  moveIfRiled?: string; // … this distance instead while riled up
  surge?: string; // surge move towards the closest enemy unit
  noCharge?: boolean; // … and the unit cannot declare a charge this turn
  fly?: boolean; // … as if it had FLY
  asMove?: boolean; // … and that move is the unit's move this phase (Pulse Jet)
  spendToken?: string; // one of the unit's free dice of this name is used up (an Aspect Shrine token)
  setQuarry?: boolean; // the target becomes the enemy unit this unit hunts (condition targetQuarry); false: it hunts none any more
  seek?: boolean; // one objective becomes this unit's own until the end of the battle (condition onSeekerObjective); false: none any more
  setSlayer?: string[]; // one of these keywords is picked: this unit's attacks against it get better (Fated Hero)
  oneOf?: { name: string; need?: string[]; if?: string[]; do: Action[] }[]; // "select one of the following" (only those whose `need` holds): a person picks, a bot takes the first whose `if` holds
  secure?: boolean | number; // the objective the unit is on stays yours until the opponent controls it; a number: with at least this Level of Control
  wardObjective?: boolean; // secure controlled objectives and bar enemy Daemons from setting up within 6"
  attacksPerEnemyNear?: { range: number; max: number; weapon?: string };
  sacrifice?: { n: string; name: string }; // destroy this many of these models (That'll Learn Ya)
  shockPerModels?: number; // the battle-shock test gets −1 for every this many models in this unit (Roar of Mork)
  vow?: boolean; // Vowed Target: one objective becomes the army's vowed objective
  tryDatButton?: 1 | 2; // Dread Mob: roll 1 or 2 different D6 on the table (2 = one hazard roll)
  attackMod?: { hit?: number; toughness?: number; noCover?: boolean }; // changes the attack being made right now
  splashMortals?: { expr: string; range: number }; // another enemy unit within X" of the target suffers mortal wounds
  disembark?: 'one' | 'any'; // that many units embarked within this TRANSPORT get out now, towards the closest objective, and cannot charge this turn (SECURE POSITIONS, Pilin’ Out)
  shootFrom?: string; // a friendly unit of these keywords (|) within 6" of this unit shoots the target unit now (VENGEANCE FLARE)
  lovHostile?: boolean; // spend YP down to 6: the army has Hostile Acquisition until its next turn (ADAPTABLE AVARICE)
  edgeArrival?: { edge: number; keep: number }; // from Reserves: wholly within X" of one battlefield edge, more than Y" from enemy units (Imposing Arrival)
  hallowedArrival?: number; // from Deep Strike: wholly within your Hallowed Ground, more than X" from enemy units (Hallowed Beacon)
  surrogate?: boolean; // Surrogate Hosts: the target's NECRONS INFANTRY CHARACTER model is destroyed and this model takes its place (and its unit)
  displace?: number; // Transdimensional Displacement: an Advance of any length, through models, ending more than X" from enemy units
  solarPulse?: number; // one objective marker within X": enemy units in range of it lose cover against this army's attacks (Solar Pulse)
  trap?: boolean; // A Tempting Trap: pick the Trap objective marker the first time (not in the enemy deployment zone)
  vanish?: boolean; // Sigil of Exigence: this unit is set up again elsewhere, the attack on it is called off
  infoslave?: boolean; // INFOSLAVE SKULL: a second Acquisition objective marker
  recallTo?: { kw: string; within: number }; // remove the unit and set it up wholly within X" of a friendly model with that keyword, unengaged (Hyperphasic Recall)
  gateWithin?: number; // the target unit (in Reserves or on the battlefield) is set up again wholly within X" of this unit, unengaged (Eternity Gate)
  seed?: { name: string; n: string; range: number; noShoot?: boolean }; // a new unit of this datasheet (n: a number, D3, or 'models' = this unit's models) set up within range, more than 9" from enemies (Seed Spore Mines)
  armyFlag?: string; // a lasting flag on the army (faction code reads it: YOUR TIME IS NIGH)
  hexReprisal?: boolean; // a D6 per mortal wound the unit suffered this phase: each 2+ is a mortal wound on the target (max 6)
  shootWith?: string; // this unit shoots now with only the weapons whose name has this text, at the enemy unit it hurts most (Servo-sentry)
  shootBack?: boolean; // after the enemy unit has finished its attacks, this unit shoots it (as if it were your Shooting phase)
  // stratagem actions
  if?: string[]; // only when these conditions hold (on the unit using it; "target…" ones on the other unit)
  mortalRoll?: { on: number; max?: number; plus?: number; plusIf?: string[]; all?: boolean; allOn?: boolean; n?: number; more?: number; nWounds?: boolean; dmg?: string; shockIfAny?: number; rerollIf?: string[]; heal?: boolean }; // one D6 per model engaged with the target (or n dice; all: per own model; more: dice on top; allOn: per model of the unit it hits): each X+ is a mortal wound (dmg: that many each; shockIfAny: then a Battle-shock test with this modifier; heal: and a wound back for this unit)
  ldFail?: Effect[]; // the target takes a Leadership test; failed → these effects (until `until`)
  ldBranch?: { pass?: Effect[]; fail?: Effect[] }; // Leadership test branching: pass effects vs fail effects
  decoyTargets?: boolean; // Callidus Assassin replaces a friendly Infantry model, destroying it
  setOath?: boolean; // the target becomes your Oath of Moment target
  pileInRoll?: string; // Pile-in moves up to this many inches (rolled now) this phase
  consolidateRoll?: string; // Consolidation moves up to this many inches (rolled now) this phase
  unshot?: boolean; // the unit's ranged attacks this turn do not stop it being hidden
  moveReroll?: boolean; // re-roll the move distance when it is low
  characterModel?: boolean; // one non-CHARACTER model gains the CHARACTER keyword until your next Command phase
  identifyTerrain?: boolean; // Priority Target Identified: the visible terrain feature with the most enemy points in it is identified
  snare?: boolean; // Mortis Snares: the objective the unit controls becomes snared
  secureDead?: true | 'clear'; // In Sacrifice, Victory: the objective we controlled where the (destroyed) unit fell is secured ('clear': if no enemy unit is in range of it)
  ready?: boolean; // Martial Ka'tah: the unit is readied
  unready?: boolean; // … it used its ka'tah ability and is no longer readied
  fightNext?: boolean; // the unit must be the next one its player selects to fight (Indomitable Guardians)
  fightAgain?: boolean; // the unit is eligible to fight again this phase and must fight next (Helbrute Frenzy)
  idol?: string; // Brazen Idol: this Idols of Khorne ability is the army's active one until your next Command phase
  tithe?: string; // gain this many Blood Tithe points (A Worthy Skull: D3)
  moreBattleUses?: boolean; // its (once per battle) abilities that were used can be used one more time (Gilded Champion)
  splitSingles?: boolean; // the unit splits into units of one model each (Unleash the Lions)
  buffRoll?: { expr: string; fields: ('attacks' | 'strength' | 'move')[]; if?: string[] }; // roll now, then +that to these characteristics (Sacrificial Blessing: D3)
  explodeModels?: { name: string; on: number }; // these models roll a D6 each: on X+ the model is destroyed and the target suffers 1 mortal wound
  shockMortals?: { mod: number; mortals: string }; // the target takes a Battle-shock test; if it fails it also suffers these mortal wounds (Nethershriek Mind-eater)
  phaseEndMortals?: string; // at the end of the phase the unit suffers these mortal wounds (Warpmeld Sacrifice); 'perModel:1': one D6 per model, each 1 is a mortal wound (Flickerjump)
  mutate?: boolean; // Mutate Landscape: the objective the unit controls is mutated (enemy units ending a move on it: 4+ D3 mortal wounds)
  pactTest?: { pass?: Effect[] }; // Desperate Pact: Leadership test; failed → D3 mortal wounds, passed → these effects (until `until`)
  mortalsTable?: { min: number; expr: string }[]; // roll one D6: the highest row it reaches is the mortal wounds the target suffers
  healNear?: { range: number; units?: string[]; heal: string }; // every friendly unit within X" (with these keywords) heals (Delicious Eating Squigs)
  buffNear?: { range?: number; units?: string[]; bonded?: boolean; effects: Effect[] }; // timed effects on friendly units within X" (no range: anywhere; bonded: those its Bondsman ability affects)
  addKeyword?: string; // the unit gains this keyword for the rest of the battle (Daemonic Possession)
  ldFailMortals?: string; // the target takes a Leadership test; failed → it suffers these mortal wounds (Gift of Chaos)
  ldMod?: number; // … with this modifier to the test
  ldModIf?: string[]; // … when these conditions hold for the target
  expend?: string; // Valour's Reward: this Enhancement is expended until the army fulfils an Oath again
  rallyNear?: { range: number; units?: string[]; sure?: boolean }; // Battle-shocked friendly units within X" take a Leadership test: passed, no longer Battle-shocked (Vox-howl); sure: visible ones, without a test (Living Up To Legend)
  shockFail?: Effect[]; // the target takes a Battle-shock test; failed → these effects too (until `until`; Unleash Balefire)
  leash?: boolean; // A Long Leash: two War Dog units count as within range of this unit's auras
  bondFar?: number; // Helm Conditioning: the unit's Bondsman abilities that found no ARMIGER pick one within this range
  thundershock?: boolean; // Thundershock: the target and each other enemy unit within 6" of it, 4+: D3 mortal wounds
  allowCharge?: boolean; // the unit can declare a charge this turn after all (Ceaseless Onslaught: an assault disembark)
  chargeOnlyTarget?: boolean; // the unit's charges this turn must end engaged with the target (Lethal Obsession)
  /** Death Guard rules that pick a place or a Plague (deathGuard.ts); leechspore: a D6 per wound the unit's model lost,
   *  each 5+ is a mortal wound on the target and a wound regained (at most 6) */
  afflictNear?: number; // every enemy unit within X" of this unit is Afflicted until your next turn (Explosive Blight)
  alsoNear?: number; // do this to every other enemy unit within X" of the target too (Spore-laced Shock Waves)
  dg?: 'signalPox' | 'blightedLand' | 'eyestinger' | 'extraPlague' | 'unitPlague' | 'leechspore';
  lov?: number; // Leagues of Votann: spend this many Yield points (negative: gain) (votann.ts)
  cd?: 'flux' | 'eclipseNml' | 'eclipseOpp' | 'eclipseBoth'; // Chaos Daemons: spend a Flux token; IMPOSSIBLE ECLIPSE areas in the Shadow this phase (daemons.ts)
  gc?: 'parasitism'; // Genestealer Cults: Psionic Parasitism (cult.ts)
  nec?: 'reanimate' | 'resurrect'; // Necrons: the target unit's Reanimation Protocols activate (resurrect: D6, one unit per turn)
  dru?: string; // Drukhari: 'empower' / 'gain' / 'wager' (drukhari.ts)
  ae?: string; // Aeldari: 'focus:<manoeuvre>' spends a Battle Focus token (aeldari.ts)
  jumpToDeath?: boolean; // the unit (one model) is set up again where the destroyed model was (Inevitable Death)
  embarkNear?: number; // the target embarks within a friendly TRANSPORT it is wholly within this many inches of (Accomplished Tactician)
  addWounds?: number; // +X to the Wounds characteristic for the rest of the battle (the ability's models; Living Carapace)
  falsehood?: boolean; // one model of the target unit is replaced by this unit's model, which joins it as its Leader (Falsehood)
}

/** Embarking by a rule lives with the transports (game.ts registers it): in `into`, else in any friendly one in range. No `why`: only asks. */
let embarkNearHook: ((s: GameState, u: UnitState, range: number, into?: UnitState, why?: string) => boolean) | null = null;
export const setEmbarkNear = (fn: typeof embarkNearHook) => { embarkNearHook = fn; };

export interface ActSpec {
  when: Trigger;
  limit?: Limit;
  per?: 'unit' | 'army';
  uses?: number | 'battleSize' | 'battleSize+1' | 'items'; // battleSize: 1 / 2 / 3 at Incursion / Strike Force / Onslaught (Warp Portals); +1: 2 / 3 / 4 (Gate of Infinity); items: one for each of its item the unit has (Tome-skull)
  usesPer?: number; // one for every N models of the unit at the start of the battle (Plasmacyte)
  usesEnh?: string; // one use more while a unit of the army has this Enhancement (Tome of Forbidden Ways)
  battleUses?: number; // "twice per battle" on top of the limit
  auto?: boolean; // resolves by itself at the trigger (no decision needed or always worth it)
  if?: string[];
  target?: TargetSpec;
  range?: number; // enemyMovedNear / opponentMovementEnd / friendlyDeath: how close the event has to be
  moves?: MoveKind[]; // endOfNormalMove / enemyMovedNear: the kinds of move that count, when the card names others than usual
  deathUnits?: string[]; // friendlyDeath: keywords of the destroyed model's unit
  modelDeath?: boolean; // onDeath: fires when a model with the ability dies (not only when the unit is wiped out)
  needDestroyed?: boolean; // afterFighting/afterShooting: the target unit was destroyed
  needCharacterKill?: boolean; // … an enemy CHARACTER model was destroyed
  needModelsLost?: boolean; // shotByEnemy: models were destroyed, not just wounds lost
  needMelee?: boolean; // onDeath: destroyed by a melee attack
  needUnitDestroyed?: boolean; // friendlyDeath: the whole unit was destroyed
  oppShooting?: boolean; // only in the opponent's Shooting phase
  roll?: string; // e.g. "D6"
  rollCount?: number; // number of dice for a single roll/check
  rollAdd?: 'per5models' | 'warlordInTarget2' | 'shockedEnemies' | 'onControlledObjective' | 'nearEnemyDz12' | 'dzAdvance' | `if:${string}`; // if:<cond>: +1 when the condition holds // dzAdvance: +1 out of your deployment zone, +1 more in the enemy's
  perModel?: boolean; // one die per model of this unit engaged with the target
  each?: { on: number; do: Action[] }; // per die: on X+
  table?: { min: number; max?: number; do: Action[] }[]; // by result
  most?: 'battleSize'; // … for at most this many of the units rolled for (2 / 3 / 4)
  ldTest?: boolean; // Leadership test: pass / fail decide what happens
  pass?: Action[];
  fail?: Action[];
  do?: Action[];
  label?: string; // what the button does, in a few words
  botUse?: 'always' | 'damaged' | 'never' | 'valuable' | 'round2' | 'round3' | 'healthy';
  botIf?: string[]; // the bot only uses it when these conditions hold too (a player may any time)
  botOnly?: boolean; // an automatic trigger only for a bot player (a person uses the button version)
  pickWeapon?: 'ranged' | 'melee'; // "select one ranged weapon equipped by this model": the player picks it (Nova Charge); the buffs then apply to that weapon only
  ask?: boolean; // an automatic ability a person may keep for later ("once per battle, you can …"): they are asked each time
  units?: string[]; // detachment acts: which units have it
  armyWide?: boolean; // detachment acts: one button for the army, not one per unit
}

export interface ActDef { key: string; name: string; holder: UnitState; spec: ActSpec; bearers: ModelState[] }

// ---------- collecting ----------

function specsOf(rule: { act?: unknown } | undefined): ActSpec[] {
  const a = rule?.act;
  if (!a) return [];
  return (Array.isArray(a) ? a : [a]) as ActSpec[];
}

/** Extremis Sanction: these once-per-battle abilities twice per battle, once a battle round. */
const EXTREMIS = ['Overkill', 'Soulless Horror', 'Shieldbreaker'];

export function actsOfUnit(s: GameState, u: UnitState, includeDead = false): ActDef[] {
  const out: ActDef[] = [];
  const seen = new Set<string>();
  for (const a of u.abilities ?? []) {
    // a combined unit can list the same ability twice (two characters with it): one set of buttons
    if (seen.has(a.name)) continue;
    seen.add(a.name);
    const rule = abilityRule(u, a);
    const specs = specsOf(rule);
    if (!specs.length || abilityOff(u, a)) continue;
    const all = bearersOf(u, a, u.models);
    const living = all.filter((m) => !m.dead);
    if (!living.length && !includeDead) continue;
    const twice = EXTREMIS.includes(a.name) && activeRules(s, u.owner).includes('Veiled Blade Elimination Force');
    specs.forEach((spec, i) => out.push({ key: `${a.name}#${i}`, name: a.name, holder: u, spec: twice ? { ...spec, limit: 'round', battleUses: 2 } : spec, bearers: includeDead ? all : living }));
  }
  // Boss Boomer: the Wagon has the Intimidating Motivation / Keep Huntin' of a Warboss riding inside it
  if (u.abilities.some((a) => a.name === 'Boss Boomer')) {
    for (const p of s.units.filter((x) => x.status === 'embarked' && x.embarkedIn === u.id && alive(x).some((m) => m.keywords.includes('WARBOSS')))) {
      for (const a of p.abilities.filter((x) => /^(Intimidating Motivation|Keep Huntin)/.test(x.name))) {
        specsOf(abilityRule(p, a)).forEach((spec, i) => out.push({ key: `${a.name}#${i}`, name: a.name, holder: u, spec, bearers: alive(u) }));
      }
    }
  }
  // abilities the army's rules give this unit ("Friendly CHAPLAIN units have the following ability")
  for (const g of grantsOf(s, u)) {
    const ms = (includeDead ? u.models : alive(u)).filter((m) => !g.models || m.keywords.includes(g.models));
    if (!ms.length) continue;
    specsOf(g.rule).forEach((spec, i) => out.push({ key: `${g.name}#g${i}`, name: g.name, holder: u, spec, bearers: ms }));
  }
  // detachment rules with actions
  for (const name of activeRules(s, u.owner)) {
    const r = DET_RULES[name] as { acts?: ActSpec[] } | undefined;
    (r?.acts ?? []).forEach((spec, i) => {
      if (spec.units && !unitMatches(u, spec.units)) return;
      if (spec.armyWide) {
        const first = s.units.find((x) => x.owner === u.owner && x.status !== 'destroyed' && alive(x).length && unitMatches(x, spec.units));
        if (first?.id !== u.id) return;
      }
      out.push({ key: `${name}#d${i}`, name, holder: u, spec, bearers: alive(u) });
    });
  }
  return out;
}

// ---------- limits ----------

function period(s: GameState, limit?: Limit): string {
  switch (limit) {
    case 'battle': return 'battle';
    case 'round': return `r${s.round}`;
    case 'turn': return `t${s.turn}`;
    case 'phase': return phaseKey(s);
    default: return '';
  }
}

/** Uses in the period that is running: a bag keeps "<period>|<uses>". */
function usedIn(s: GameState, bag: Record<string, string>, key: string, limit: Limit): number {
  const [p, n] = (bag[key] ?? '').split('|');
  return p === period(s, limit) ? Number(n) || 1 : 0;
}
const useUp = (s: GameState, bag: Record<string, string>, key: string, limit: Limit) => { bag[key] = `${period(s, limit)}|${usedIn(s, bag, key, limit) + 1}`; };

function usedBag(s: GameState, def: ActDef) {
  return def.spec.per === 'army' ? (s.players[def.holder.owner].abilityUsed ??= {}) : (def.holder.used ??= {});
}
const baseKey = (def: ActDef) => def.key.split('#')[0];

export function timesUsed(s: GameState, def: ActDef): number {
  return def.spec.limit ? usedIn(s, usedBag(s, def), baseKey(def), def.spec.limit) : 0;
}

/** Librarius: in a battle round a PSYKER unit uses psychic abilities whose levels add up to at most its psyker level. */
const psyLevel = (def: ActDef) => Number(/\(psychic level (\d)\)/i.exec(def.name)?.[1] ?? 0);
function psykerLevel(u: UnitState): number {
  if (!u.abilities.some((a) => a.name === 'Librarius')) return 99;
  return Math.max(0, ...u.abilities.map((a) => Number(/\(psyker level (\d)\)/i.exec(a.name)?.[1] ?? 0)));
}
const psyUsed = (s: GameState, u: UnitState) => {
  const [r, n] = (u.used?.psy ?? '').split('|');
  return Number(r) === s.round ? Number(n) || 0 : 0;
};
export function psykerBudgetOk(s: GameState, def: ActDef): boolean {
  const lv = psyLevel(def);
  return !lv || psyUsed(s, def.holder) + lv <= psykerLevel(def.holder);
}

function markUsed(s: GameState, def: ActDef) {
  const lv = psyLevel(def);
  if (lv) (def.holder.used ??= {}).psy = `${s.round}|${psyUsed(s, def.holder) + lv}`;
  const bag = usedBag(s, def);
  if (def.spec.battleUses) bag[`${baseKey(def)}#n`] = String((Number(bag[`${baseKey(def)}#n`]) || 0) + 1);
  if (def.spec.limit) useUp(s, bag, baseKey(def), def.spec.limit);
}

const usesOf = (s: GameState, def: ActDef) => {
  const u0 = def.spec.uses;
  if (u0 === 'items' || def.spec.usesPer) return tokenUses(def.holder, def.name, def.spec.usesPer);
  const n = u0 === 'battleSize' || u0 === 'battleSize+1' ? bySize(s, def.holder.owner, [1, 2, 3]) + (u0 === 'battleSize+1' ? 1 : 0) : u0 ?? 1;
  const enh = def.spec.usesEnh;
  return n + (enh && s.units.some((x) => x.owner === def.holder.owner && (onBoard(x) || x.status === 'reserves') && x.enhancements?.some((e) => e.name === enh)) ? 1 : 0);
};
export const limitLeft = (s: GameState, def: ActDef) => psykerBudgetOk(s, def) && (!def.spec.limit || timesUsed(s, def) < usesOf(s, def))
  && (!def.spec.battleUses || (Number(usedBag(s, def)[`${baseKey(def)}#n`]) || 0) < def.spec.battleUses);

// ---------- timing of buttons ----------

const QUIET: Trigger[] = ['roundStart', 'commandStart', 'formation', 'battleStart', 'commandEnd', 'movementEnd', 'opponentTurnEnd'];

/** A hero's big ability (once per battle / round, dice, mortal wounds) or anything an EPIC HERO does: an effect on the board. */
function showHeroSkill(s: GameState, def: ActDef) {
  if (QUIET.includes(def.spec.when) || def.spec.armyWide) return;
  const chars = def.bearers.filter((m) => !m.dead && (m.isCharacter || m.keywords.includes('CHARACTER')));
  if (!chars.length) return;
  const epic = chars.some((m) => m.keywords.includes('EPIC HERO'));
  const dos = def.spec.do ?? [];
  const big = def.spec.limit === 'battle' || def.spec.limit === 'round' || !!def.spec.roll || !!def.spec.table
    || dos.some((a) => a.mortals || a.mortalsVehicle || a.mortalsMV || a.mortalRoll || a.surge || a.heal || a.revive);
  if (!epic && !big) return;
  const defensive = dos.some((a) => (a.buff ?? []).some((e) => e.defend?.inv || e.defend?.fnp || e.defend?.hit));
  heroFx(s, def.holder, def.name, defensive, chars, def.spec.limit === 'battle');
}

/** Unleash the Lions (MFM v1.7): one model stays in the unit (a CHARACTER if it is an attached unit), every other model
 *  becomes a unit of its own (starting strength 1) without the original unit's persisting effects; once-per-battle uses
 *  already spent stay spent (the clone keeps them). */
export function splitSingles(s: GameState, u: UnitState, label: string) {
  const ms = alive(u);
  if (ms.length < 2) return;
  const made: string[] = [];
  const first = ms.find((m) => m.isCharacter) ?? ms[0];
  ms.filter((m) => m.id !== first.id).forEach((m, i) => {
    const n: UnitState = structuredClone(u);
    n.timed = [];
    n.id = `${u.id}~${i + 1}`;
    n.models = n.models.filter((x) => x.id === m.id);
    n.sources = [m.source];
    n.name = m.source;
    n.startingStrength = 1;
    n.isWarlordUnit = u.isWarlordUnit && m.isCharacter;
    n.abilities = n.abilities.filter((a) => !a.sheet || a.sheet === m.source);
    n.enhancements = n.enhancements.filter((e) => e.model === m.source);
    s.units.push(n);
    made.push(n.name);
  });
  u.models = u.models.filter((x) => x.id === first.id);
  u.sources = [first.source];
  u.name = first.source;
  u.startingStrength = 1;
  log(s, `${label}: ${u.name} splits into ${made.length + 1} units of one model each`, 'info', u.owner);
}

/** "When a friendly DEATH GUARD unit within 6" of this model is selected as the target of an attack": in the opponent's Shooting phase, or (needMelee) in the Fight phase. */
function friendTargeted(s: GameState, def: ActDef): boolean {
  const at = s.attack, T = at && unitById(s, at.targetId);
  return !!T && !at.free && T.owner === def.holder.owner && T.id !== def.holder.id && (def.spec.needMelee ? at.kind === 'fight' : s.phase === 'shooting' && T.owner !== s.active)
    && unitMatches(T, def.spec.deathUnits) && near(def.bearers, T, def.spec.range ?? 6);
}

const moveCounts = (def: ActDef, kind: string | null) => (def.spec.moves ?? ['normal']).includes(kind as MoveKind);

function timingOk(s: GameState, def: ActDef): string | null {
  const u = def.holder;
  const own = s.active === u.owner;
  switch (def.spec.when) {
    case 'command': return s.phase === 'command' && own ? null : 'Your Command phase only';
    case 'anyCommand': return s.phase === 'command' ? null : 'Command phase only';
    case 'movement': return s.phase === 'movement' && own ? null : 'Your Movement phase only';
    case 'opponentMovementEnd': return s.phase === 'movement' && !own ? null : "At the end of your opponent's Movement phase";
    case 'endOfNormalMove': return s.phase === 'movement' && own && moveCounts(def, u.move) ? null : 'After its move';
    case 'shooting': return s.phase === 'shooting' && own ? null : 'Your Shooting phase only';
    case 'charge': return s.phase === 'charge' && own ? null : 'Your Charge phase only';
    case 'selectedToShoot': return s.phase === 'shooting' && own && !u.selectedToShoot ? null : 'When this unit is selected to shoot';
    case 'afterShootingButton': return s.phase === 'shooting' && own && u.shotTurn === s.turn ? null : 'After this unit has shot';
    case 'selectedToFight': return s.phase === 'fight' && !u.fought && engagedEnemies(s, u).length > 0 ? null : 'When this unit is selected to fight';
    case 'attacked': return s.attack?.targetId === u.id && (!def.spec.oppShooting || (s.phase === 'shooting' && !own)) ? null : def.spec.oppShooting ? "When this unit is attacked in your opponent's Shooting phase" : 'When this unit is attacked';
    case 'friendlyTargeted': return friendTargeted(s, def) ? null : 'When a friendly unit near it is attacked';
    case 'fightStartButton': return s.phase === 'fight' && (s.fight?.step === 'pileIn' || !s.fight?.fought.length) ? null : 'Start of the Fight phase';
    case 'anyPhase': return s.phase !== 'deploy' && s.phase !== 'gameover' && s.phase !== 'scouts' ? null : 'Not yet';
    case 'opponentTurnEnd': return s.phase === 'command' && own && s.turn > 0 ? null : "End of your opponent's turn (start of your Command phase)";
    case 'battleStart': return s.round === 1 && s.phase === 'command' && own ? null : 'In your first Command phase';
    case 'opponentFightEnd': return s.phase === 'fight' && !own && s.fight?.step === 'consolidate' ? null : "End of your opponent's Fight phase";
    case 'fightEndButton': return s.phase === 'fight' && s.fight?.step === 'consolidate' ? null : 'End of the Fight phase';
    default: return 'Automatic';
  }
}

// ---------- targets ----------

const from = (def: ActDef) => (def.bearers.some((b) => !b.dead) ? def.bearers.filter((b) => !b.dead) : alive(def.holder).length ? alive(def.holder) : def.bearers);
const near = (ms: ModelState[], u: UnitState, r: number) => ms.some((b) => alive(u).some((m) => baseDist(b, m) <= r + 1e-6));

export function actTargets(s: GameState, def: ActDef, ctx: FireCtx = {}): UnitState[] {
  const t = def.spec.target;
  const u = def.holder;
  if (!t || t.side === 'self') return [u];
  if (t.attacker) { const k = ctx.killerId ? unitById(s, ctx.killerId) : undefined; return k && onBoard(k) ? [k] : []; }
  const side = t.side === 'enemy' ? other(u.owner) : u.owner;
  const about = ctx.targetId ?? (def.spec.when === 'friendlyTargeted' ? s.attack?.targetId : undefined);
  const pool = t.ctxUnit ? s.units.filter((x) => x.id === about)
    : t.inReserves ? s.units.filter((x) => x.owner === side && x.status === 'reserves')
    : t.anywhere || def.spec.when === 'formation' ? s.units.filter((x) => x.owner === side && x.status !== 'destroyed' && alive(x).length)
    : boardUnits(s, side);
  // a unit off the battlefield measures nothing and sees nobody, unless its rule measures from the transport it is in
  const ride = u.status === 'embarked' && def.spec.if?.includes('embarked') ? unitById(s, u.embarkedIn!) : null;
  if (!ride && (u.status === 'embarked' || u.status === 'reserves') && (t.range !== undefined || t.visible || t.engaged)) return [];
  const ms = ride ? alive(ride) : from(def);
  const out = pool.filter((x) => {
    if (t.notSelf && x.id === u.id) return false;
    if (!unitMatches(x, t.units)) return false;
    if (t.range !== undefined && x.id !== u.id && !near(ms, x, t.range + (t.rangeBonusIf && u.abilities.some((a) => a.name === t.rangeBonusIf!.ability) ? t.rangeBonusIf.add : 0))) return false;
    if (t.engaged && !engagedEnemies(s, u).some((e) => e.id === x.id)) return false;
    if (t.visible && !ms.some((m) => unitVisibleTo(s, m, x))) return false;
    if (t.seenBy && !boardUnits(s, u.owner).some((f) => unitMatches(f, t.seenBy) && alive(f).some((m) => unitVisibleTo(s, m, x)))) return false;
    if (t.embarks && (alive(x).length > t.embarks || engagedEnemies(s, x).length || !embarkNearHook?.(s, x, t.range!, u))) return false;
    if (t.far !== undefined && boardUnits(s, u.owner).some((f) => unitDistance(f, x) <= t.far!)) return false;
    if (t.shocked && !x.battleShocked) return false;
    if (t.damaged && !alive(x).some((m) => m.wounds < m.profile.W) && !(x.models.some((m) => m.dead))) return false;
    if (t.advanced && x.move !== 'advance') return false;
    if (t.movedOver && !(u.movedOver?.key === phaseKey(s) && u.movedOver.ids.includes(x.id))) return false;
    if (t.unengaged && engagedEnemies(s, x).length) return false;
    if (t.nearCtx !== undefined) { const k = ctx.targetId ? unitById(s, ctx.targetId) : undefined; if (!k || x.id === k.id || !near(k.models, x, t.nearCtx)) return false; }
    if (t.notLoneOperative && (x.core.loneOperative || unitFlags(s, x).loneOperative) && x.sources.length === 1) return false;
    if (t.hit) {
      const h = u.lastHits;
      if (!h || h.key !== phaseKey(s) || !h.ids.includes(x.id)) return false;
      if (t.hitWeapon && !(h.byWeapon?.[x.id] ?? []).some((w) => wk(w).includes(wk(t.hitWeapon!)))) return false;
    }
    return true;
  });
  return out;
}

/** How many units the ability goes to: every one, up to a number, or one. */
function takes(s: GameState, { spec: { target: t }, holder }: ActDef): number {
  if (t?.count !== undefined) return t.count === 'round' ? s.round : t.count === 'battleSize' ? bySize(s, holder.owner, [2, 3, 4]) : t.count;
  return t?.each ? s.units.length : 1;
}

/** The units an ability can go to, the best pick first: a bot takes it, a person sees them in this order. */
export function rankTargets(s: GameState, def: ActDef, ctx: FireCtx = {}): UnitState[] {
  const out = actTargets(s, def, ctx), t = def.spec.target, acts = def.spec.do ?? [];
  if (out.length < 2 || !t) return out;
  const foes = boardUnits(s, other(def.holder.owner));
  const near = (u: UnitState) => (onBoard(u) && foes.length ? -Math.min(...foes.map((e) => unitDistance(u, e))) : -99);
  const hurt = (u: UnitState) => alive(u).reduce((a, m) => a + (m.profile.W - m.wounds), 0) + u.models.filter((m) => m.dead).length * 2;
  const perModel = (u: UnitState) => u.pts / Math.max(1, alive(u).length);
  // a mark only this unit's attacks use (Marked by Fate): what it would do to the enemy unit by shooting it
  const kills = (e: UnitState) => {
    const r = buildShootPools(s, def.holder.id, e.id, { mode: 'normal' });
    return r.error ? 0 : r.pools.reduce((x, p) => x + expectedDamage(s, p, e).models, 0) * (e.pts / Math.max(1, e.startingStrength));
  };
  const by: ((u: UnitState) => number)[] = t.side === 'enemy' ? [...(s.phase === 'shooting' && acts.some((a) => a.incoming && a.selfOnly) ? [kills] : []), perModel]
    : t.count !== undefined ? [near, (u) => u.pts]
    : t.shocked ? [(u) => Number(u.battleShocked)]
    : acts.some((a) => a.riled || a.surrogate) ? [(u) => Number(u.battleShocked), near]
    : [hurt, (u) => u.pts];
  const v = new Map(out.map((u) => [u.id, [Number(u.id === ctx.targetId), ...by.map((f) => f(u))]]));
  return out.sort((a, b) => v.get(b.id)!.reduce((d, x, i) => d || x - v.get(a.id)![i], 0));
}

// ---------- doing it ----------

export interface FireCtx {
  targetId?: string; killerId?: string; destroyed?: string[];
  killedCharacter?: boolean; modelsKilled?: number; melee?: boolean; deadModelId?: string;
  weapon?: string; // the weapon the player picked for a `pickWeapon` ability: its buffs apply to that weapon only
  option?: number; // the one picked of `oneOf`
}

export function heal(s: GameState, u: UnitState, n: number) {
  let left = n;
  const ms = alive(u).filter((m) => m.wounds < m.profile.W).sort((a, b) => b.profile.W - a.profile.W);
  for (const m of ms) {
    const k = Math.min(left, m.profile.W - m.wounds);
    m.wounds += k;
    left -= k;
    if (!left) break;
  }
  if (n - left > 0) pushFx(s, { kind: 'heal', unitId: u.id, owner: u.owner, at: centreOf(u), n: n - left });
  return n - left;
}

/** Put a destroyed model back next to where it should be, not within Engagement Range of enemies. */
export function setBackUp(s: GameState, u: UnitState, m: ModelState, at: { x: number; y: number }): boolean {
  const enemies = boardUnits(s, other(u.owner)).flatMap(alive);
  const others = s.units.filter((x) => onBoard(x) || x.id === u.id).flatMap(alive).filter((o) => o.id !== m.id);
  const ok = (p: { x: number; y: number }) => p.x - m.r >= 0 && p.y - m.r >= 0 && p.x + m.r <= tableW(s) && p.y + m.r <= tableH(s)
    && others.every((o) => dist(o, p) >= o.r + m.r - 0.01) && enemies.every((e) => gap(e, bodyAt(m, p)) > RULES.engagementRange + 0.02);
  if (ok(at)) { m.x = at.x; m.y = at.y; return true; }
  for (let ring = 1; ring <= 16; ring++) {
    for (let k = 0; k < 16; k++) {
      const ang = (k / 16) * Math.PI * 2;
      const p = { x: at.x + Math.cos(ang) * ring * 0.5, y: at.y + Math.sin(ang) * ring * 0.5 };
      if (ok(p)) { m.x = p.x; m.y = p.y; return true; }
    }
  }
  return false;
}

function revive(s: GameState, u: UnitState, n: number, w1 = false) {
  let k = 0;
  for (const m of u.models) {
    if (k >= n) break;
    if (!m.dead || m.isCharacter || (w1 && m.profile.W !== 1)) continue;
    const anchor = alive(u)[0];
    if (!anchor) break;
    m.dead = false;
    m.wounds = m.profile.W;
    if (!setBackUp(s, u, m, { x: anchor.x + anchor.r + m.r + 0.1, y: anchor.y })) { m.dead = true; m.wounds = 0; break; }
    k += 1;
  }
  if (k) pushFx(s, { kind: 'heal', unitId: u.id, owner: u.owner, at: centreOf(u), n: k, revive: true });
  return k;
}

/** The modifiers to a test of this unit; one that can ignore them keeps the good ones. */
const testMods = (s: GameState, u: UnitState, mods: number[]) => mods.reduce((a, x) => a + (unitFlags(s, u).ignoreTestMods ? Math.max(0, x) : x), 0);

/** What a Battle-shock test of this unit takes: `n` dice (3 in Synapse Range) plus `add` must reach `ld`. */
export function shockNeeds(s: GameState, u: UnitState, mod = 0) {
  const f = unitFlags(s, u), add = testMods(s, u, [mod, battleShockMod(s, u), f.shockBonus, f.testBonus]);
  return { ld: bestLd(u, s), n: shockDice(s, u), add, by: add ? ` ${add > 0 ? '+' : '−'} ${Math.abs(add)}` : '' };
}

/** One Battle-shock test of this unit: `why` asked for it, `result` is the total (null: passed without a roll). */
export function rollShock(s: GameState, u: UnitState, mod: number, why: string): { result: number | null; passed: boolean } {
  if (unitFlags(s, u).autoPassShock) { log(s, `${u.name}: Battle-shock test passed automatically`, 'info', u.owner); return { result: null, passed: true }; }
  const { ld, n, add, by } = shockNeeds(s, u, mod);
  let dice = rollN(s, n);
  const total = () => dice.reduce((a, x) => a + x, add);
  if (total() < ld && rollMods(s, u).rerollShock) { log(s, `${u.name}: re-roll Battle-shock (ability)`, 'info', u.owner); dice = rollN(s, n); }
  const saved = total() < ld ? rescueDie(s, u, 'shock', { need: ld - total() + dice[0] }) : null;
  if (saved) dice[0] = saved.v;
  const result = total(), passed = result >= ld;
  pushFx(s, { kind: 'roll', owner: u.owner, title: `Battle-shock, ${u.name}`, dice, result: `${result} vs Ld ${ld}+ → ${passed ? 'passed' : 'failed!'}`, good: passed });
  log(s, `${why}: ${u.name} Battle-shock test [${dice.join('+')}]${by} = ${result} vs Ld ${ld}+ → ${passed ? 'passed' : 'failed'}`, 'roll', u.owner);
  return { result, passed };
}

/** The unit failed a test and was not Battle-shocked before: what its abilities and its player's stratagems do then. */
export function becameShocked(s: GameState, u: UnitState) {
  fire(s, 'becameShocked', [u]);
  emitReact(s, u.owner, 'ownShocked', { unitId: u.id });
}

/** Battle-shock test forced by a rule, outside the Battle-shock step. */
export function shockTest(s: GameState, u: UnitState, mod: number, why: string): boolean {
  if (!onBoard(u)) return true;
  const { passed } = rollShock(s, u, mod, why);
  if (!passed && !u.battleShocked) { u.battleShocked = true; pushFx(s, { kind: 'shock', unitId: u.id, owner: u.owner, at: centreOf(u) }); becameShocked(s, u); }
  emit(s, 'shockResult', { u, passed });
  return passed;
}
// Tome of Bounteous Blessings: a passed test heals D3 wounds (a Battleline unit gets D3 models back instead)
on('shockResult', (s, { u, passed }) => {
  if (!passed || !onBoard(u) || !unitFlags(s, u).shockPassHeal) return;
  const n = rollExpr(s, 'D3').total, line = hasKw(u, 'BATTLELINE') && u.models.some((m) => m.dead), k = line ? revive(s, u, n) : heal(s, u, n);
  if (k) log(s, `${u.name}: ${k} ${line ? 'model(s) return' : 'wound(s) regained'} (Tome of Bounteous Blessings)`, 'info', u.owner);
});

/** Leadership test for an ability: 2D6 >= the best Ld of the unit. */
export function ldTest(s: GameState, u: UnitState, why: string, mod = 0): boolean {
  const r = rollN(s, 2);
  const ld = bestLd(u, s);
  const sum = r.reduce((a, b) => a + b, 0) + testMods(s, u, [mod, unitFlags(s, u).testBonus]);
  const ok = sum >= ld;
  pushFx(s, { kind: 'roll', owner: u.owner, title: `Leadership, ${u.name}`, dice: r, result: `${sum} vs ${ld}+ → ${ok ? 'passed' : 'failed'}`, good: ok });
  log(s, `${why}: Leadership test ${u.name} [${r.join('+')}] = ${sum} vs ${ld}+ → ${ok ? 'passed' : 'failed'}`, 'roll', u.owner);
  return ok;
}

/** These keywords, the one the enemy army has the most points of first. */
function slayerKeywords(s: GameState, p: PlayerId, from: string[]): string[] {
  const score = (kw: string) => s.units.filter((x) => x.owner !== p && x.status !== 'destroyed' && hasKw(x, kw)).reduce((a, x) => a + x.pts, 0);
  return [...from].sort((a, b) => score(b) - score(a));
}
/** "Select one enemy unit: it must take a Battle-shock test." */
export const askShock = (s: GameState, rule: string, player: PlayerId, units: UnitState[]) => askPick(s, { rule, key: 'shockOne', player, text: 'It must take a Battle-shock test', of: 'unit', ids: dearest(units) });
onPick('shockOne', (s, [id], { rule }) => { shockTest(s, unitById(s, id), 0, rule); });
onPick('splash', (s, [id], { rule, player, data }) => {
  const v = unitById(s, id), n = rollExpr(s, data!).total;
  log(s, `${rule}: ${v.name} suffers ${n} mortal wounds`, 'roll', player);
  applyMortalWounds(s, v, n, rule);
});
onPick('vow', (s, [id], { rule, player }) => { s.players[player].vowed = [id]; log(s, `${rule}: objective ${objName(s, s.objectives.find((o) => o.id === id)!)}`, 'info', player); });
onPick('slayer', (s, [kw], { by, player, rule }) => { (s.players[player].slayer ??= {})[by!] = kw; log(s, `${rule}: ${kw}`, 'info', player); });

function doActions(s: GameState, def: ActDef, acts: Action[], target: UnitState | null, ctx: FireCtx) {
  const u = def.holder;
  for (const a of acts) {
    const on = a.on === 'self' || !target ? u : a.on === 'attacker' && ctx.killerId ? unitById(s, ctx.killerId) : target;
    if (!on) continue;
    if (a.if && !a.if.every((c) => cond(c, { s, A: u, T: target ?? undefined, holder: u, bearers: def.bearers }))) continue;
    const token = a.spendToken && freeDice(s, on).find((d) => d.name === a.spendToken);
    if (token) useUp(s, (on.used ??= {}), token.bag, token.f.limit);
    if (a.mortalRoll) {
      const q = a.mortalRoll;
      const n = q.nWounds ? Math.min(q.max ?? 99, alive(u).reduce((x, m) => x + m.wounds, 0)) : q.n ?? (q.allOn ? alive(on).length : q.all ? alive(u).length : alive(u).filter((m) => alive(on).some((e) => baseDist(m, e) <= RULES.engagementRange + 1e-6)).length);
      const plus = q.plus && (q.plusIf ?? []).every((c) => cond(c, { s, A: u, T: on, holder: u })) ? q.plus : 0;
      let dice = rollN(s, Math.max(1, n + (q.more ?? 0)));
      // Cluster Caltrops: failed dice are rolled again
      if (q.rerollIf?.every((c) => cond(c, { s, A: u, T: on, holder: u }))) dice = dice.map((v) => (v + plus >= q.on ? v : rollN(s, 1)[0]));
      const succ = dice.filter((v) => v + plus >= q.on).length;
      const hits = Math.min(q.max ?? 99, q.dmg ? Array.from({ length: succ }, () => rollExpr(s, q.dmg!).total).reduce((x, y) => x + y, 0) : succ);
      log(s, `${def.name}: rolled [${dice.join(' ')}]${plus ? ` +${plus}` : ''} → ${on.name} suffers ${hits} mortal wounds`, 'roll', u.owner);
      if (q.heal && succ) log(s, `${def.name}: ${u.name} regains ${heal(s, u, succ)} wounds`, 'info', u.owner);
      if (hits) applyMortalWounds(s, on, hits, def.name);
      if (hits && q.shockIfAny !== undefined && onBoard(on)) shockTest(s, on, q.shockIfAny, def.name);
    }
    if (a.ldFail && !ldTest(s, on, def.name)) for (const e of a.ldFail) addTimed(s, on, { e, label: def.name, until: a.until ?? 'turn', by: u.owner });
    if (a.ldBranch) {
      const ok = ldTest(s, on, def.name);
      const effects = ok ? (a.ldBranch.pass ?? []) : (a.ldBranch.fail ?? []);
      for (const e of effects) addTimed(s, on, { e, label: def.name, until: a.until ?? 'phase', by: u.owner });
    }
    if (a.decoyTargets && target) {
      const victim = alive(target).find((m) => !m.isCharacter && m.keywords.includes('INFANTRY'));
      if (victim) {
        victim.dead = true; victim.wounds = 0;
        const callidusModel = alive(u)[0];
        if (callidusModel) {
          callidusModel.x = victim.x;
          callidusModel.y = victim.y;
        }
        log(s, `${def.name}: ${victim.name} is replaced by ${u.name}`, 'info', u.owner);
      }
    }
    if (a.ldFailMortals && !ldTest(s, on, def.name, a.ldMod && (a.ldModIf ?? []).every((c) => cond(c, { s, A: u, T: on, holder: u })) ? a.ldMod : 0)) { const n = rollExpr(s, a.ldFailMortals).total; log(s, `${def.name}: ${on.name} suffers ${n} mortal wound(s)`, 'roll', u.owner); applyMortalWounds(s, on, n, def.name); }
    if (a.addWounds) for (const m of (def.bearers?.length ? def.bearers : alive(on)).filter((m) => !m.dead)) { m.profile = { ...m.profile, W: m.profile.W + a.addWounds }; m.wounds += a.addWounds; }
    if (a.falsehood && target && u.status === 'reserves') {
      const foes = boardUnits(s, other(u.owner)).flatMap(alive);
      const gap = (m: ModelState) => Math.min(99, ...foes.map((e) => baseDist(m, e)));
      const victim = alive(target).filter((m) => !m.isCharacter).sort((x, y) => gap(x) - gap(y))[0];
      if (victim) {
        victim.dead = true; victim.wounds = 0; // destroyed ignoring rules triggered by a model being destroyed
        for (const m of alive(u)) { m.x = victim.x; m.y = victim.y; m.isBodyguard = false; }
        target.models.push(...u.models);
        target.sources.push(...u.sources);
        target.abilities.push(...u.abilities);
        target.enhancements.push(...u.enhancements);
        target.keywords = [...new Set([...target.keywords, ...u.keywords])];
        target.pts += u.pts;
        target.isWarlordUnit ||= u.isWarlordUnit;
        target.name = `${u.name} + ${target.name}`;
        s.units = s.units.filter((x) => x.id !== u.id);
        log(s, `${def.name}: the traitor is revealed — ${u.sources[0]} takes ${victim.name}'s place and leads ${target.name}`, 'info', u.owner);
      }
    }
    if (a.healNear) for (const f of boardUnits(s, on.owner).filter((f) => unitDistance(f, on) <= a.healNear!.range + 1e-6 && (!a.healNear!.units || unitMatches(f, a.healNear!.units)))) { heal(s, f, rollExpr(s, a.healNear.heal).total); log(s, `${def.name}: ${f.name} heals`, 'info', u.owner); }
    const helped = a.buffNear;
    if (helped) for (const f of boardUnits(s, on.owner).filter((f) => unitDistance(f, on) <= (helped.range ?? 99) + 1e-6 && unitMatches(f, helped.units) && (!helped.bonded || f.timed?.some((t) => t.mark === `bond:${on.id}`)))) {
      for (const e of helped.effects) addTimed(s, f, { e, label: def.name, until: a.until ?? 'phase', by: u.owner });
    }
    if (a.pactTest) {
      if (!ldTest(s, on, `${def.name} (Desperate Pact)`)) applyMortalWounds(s, on, rollExpr(s, 'D3').total, 'Desperate Pact');
      else for (const e of a.pactTest.pass ?? []) addTimed(s, on, { e, label: def.name, until: a.until ?? 'phase', by: u.owner });
    }
    if (a.mortalsTable) {
      const r = d6(s);
      const row = [...a.mortalsTable].sort((x, y) => y.min - x.min).find((x) => r >= x.min);
      const n = row ? rollExpr(s, row.expr).total : 0;
      log(s, `${def.name}: rolled ${r} → ${on.name} suffers ${n} mortal wound(s)`, 'roll', u.owner);
      if (n) applyMortalWounds(s, on, n, def.name);
    }
    if (a.addKeyword && !on.keywords.includes(a.addKeyword)) {
      on.keywords.push(a.addKeyword);
      for (const m of on.models) if (!m.keywords.includes(a.addKeyword)) m.keywords = [...m.keywords, a.addKeyword];
      log(s, `${def.name}: ${on.name} gains ${a.addKeyword}`, 'info', u.owner);
    }
    if (a.setOath) { s.players[u.owner].oathTarget = on.id; log(s, `${def.name}: ${on.name} is the Oath of Moment target`, 'info', u.owner); }
    if (a.pileInRoll) {
      const n = rollExpr(s, a.pileInRoll).total;
      addTimed(s, on, { e: { pileIn: n }, label: def.name, until: 'phase', by: u.owner });
      log(s, `${def.name}: ${on.name} can pile in ${n}"`, 'roll', u.owner);
    }
    if (a.consolidateRoll) {
      const n = rollExpr(s, a.consolidateRoll).total;
      addTimed(s, on, { e: { consolidate: n }, label: def.name, until: 'phase', by: u.owner });
      log(s, `${def.name}: ${on.name} can consolidate ${n}"`, 'roll', u.owner);
    }
    if (a.ready && !on.readied) { on.readied = true; log(s, `${def.name}: ${on.name} is readied`, 'info', u.owner); }
    if (a.unready) on.readied = false;
    if (a.idol) {
      const st = ((s.players[u.owner].det ??= {})['Cult of Blood'] ??= { active: [], used: [], count: 0 });
      st.active = [a.idol];
      log(s, `${def.name}: ${a.idol === 'rage' ? 'Idol of Infinite Rage' : a.idol === 'wrath' ? 'Idol of Burning Wrath' : 'Idol of Blessed Blood'} is active`, 'info', u.owner);
    }
    if (a.tithe) {
      const n = rollExpr(s, a.tithe).total;
      s.players[u.owner].tithe = (s.players[u.owner].tithe ?? 0) + n;
      log(s, `${def.name}: +${n} Blood Tithe points (${s.players[u.owner].tithe})`, 'info', u.owner);
    }
    if (a.fightAgain && s.fight && alive(on).length) {
      on.fought = false;
      s.fight.fought = s.fight.fought.filter((id) => id !== on.id);
      if (!s.fight.eligible.includes(on.id)) s.fight.eligible.push(on.id);
      s.fight.forcedNext = on.id;
      // "the bearer can fight one additional time": only the ability's models fight
      if (a.bearerOnly && def.bearers.length) on.fightOnly = { key: phaseKey(s), models: def.bearers.map((m) => m.id) };
      log(s, `${def.name}: ${on.name} fights again next`, 'info', u.owner);
    }
    if (a.fightNext && s.fight) { s.fight.forcedNext = on.id; log(s, `${def.name}: ${on.name} must be the next unit to fight`, 'info', u.owner); }
    if (a.moreBattleUses) {
      for (const d of actsOfUnit(s, on).filter((x) => x.spec.limit === 'battle' && timesUsed(s, x) > 0)) {
        const bag = usedBag(s, d);
        const k = baseKey(d);
        const n = timesUsed(s, d) - 1;
        if (n > 0) bag[k] = `battle|${n}`; else delete bag[k];
      }
      log(s, `${def.name}: ${on.name} can use its (Once per battle) ability again`, 'info', u.owner);
    }
    if (a.splitSingles) splitSingles(s, on, def.name);
    if (a.rallyNear) for (const f of boardUnits(s, on.owner).filter((x) => x.battleShocked && unitMatches(x, a.rallyNear!.units) && unitDistance(x, on) <= a.rallyNear!.range + 1e-6)) if (a.rallyNear.sure ? alive(on).some((m) => unitVisibleTo(s, m, f)) : ldTest(s, f, def.name)) { f.battleShocked = false; log(s, `${f.name} is no longer Battle-shocked`, 'info', f.owner); }
    if (a.shockFail && !shockTest(s, on, 0, def.name)) for (const e of a.shockFail) addTimed(s, on, { e, label: def.name, until: a.until ?? 'phase', by: u.owner });
    if (a.thundershock && target) {
      for (const e of [target, ...boardUnits(s, target.owner).filter((x) => x.id !== target.id && unitDistance(x, target) <= 6 + 1e-6)]) {
        const r = d6(s);
        if (r < 4) { log(s, `${def.name}: ${e.name} rolled ${r}`, 'roll', u.owner); continue; }
        const n = rollExpr(s, 'D3').total;
        log(s, `${def.name}: ${e.name} rolled ${r} → struck by arcing energies, ${n} mortal wound(s)`, 'roll', u.owner);
        applyMortalWounds(s, e, n, def.name);
      }
    }
    if (a.buffRoll) {
      const n = rollExpr(s, a.buffRoll.expr).total;
      const e: Effect = { if: a.buffRoll.if };
      for (const f of a.buffRoll.fields) e[f] = n;
      addTimed(s, on, { e, label: def.name, until: a.until ?? 'phase', by: u.owner, models: a.bearerOnly ? def.bearers.map((m) => m.id) : undefined });
      log(s, `${def.name}: rolled ${n} → +${n} ${a.buffRoll.fields.join(' and ')}`, 'roll', u.owner);
    }
    if (a.explodeModels && target) {
      const ms = alive(u).filter((m) => wk(m.name).includes(wk(a.explodeModels!.name)));
      const dice = rollN(s, ms.length);
      let n = 0;
      dice.forEach((v, i) => { if (v >= a.explodeModels!.on) { ms[i].dead = true; ms[i].wounds = 0; n++; } });
      if (ms.length) log(s, `${def.name}: [${dice.join(' ')}] → ${n} model(s) explode, ${target.name} suffers ${n} mortal wounds`, 'roll', u.owner);
      if (n) applyMortalWounds(s, target, n, def.name);
    }
    if (a.unshot) { on.shotTurn = -99; on.hasFiredThisTurn = false; log(s, `${def.name}: ${on.name} can still be Hidden although it shot`, 'info', u.owner); }
    if (a.characterModel) {
      const m = alive(on).find((x) => !x.isCharacter && /sergeant|leader|champion|headtaker/i.test(x.name)) ?? alive(on).find((x) => !x.isCharacter);
      if (m) {
        m.isCharacter = true;
        if (!m.keywords.includes('CHARACTER')) m.keywords = [...m.keywords, 'CHARACTER'];
        (s.tempCharacters ??= []).push({ unitId: on.id, modelId: m.id, by: u.owner });
        log(s, `${def.name}: ${m.name} has the CHARACTER keyword until your next Command phase`, 'info', u.owner);
      }
    }
    const models = a.bearerOnly ? def.bearers.map((m) => m.id) : undefined;
    const ends = { until: a.until ?? 'phase', of: ctx.killerId ?? u.id, by: u.owner };
    for (const e of a.buff ?? []) addTimed(s, on, { e: ctx.weapon ? { ...e, weapon: ctx.weapon } : e, label: ctx.weapon ? `${def.name} (${ctx.weapon})` : def.name, ...ends, mark: a.mark, models });
    // a bare mark ("buff": []) still has to be placed so `marked:` conditions can see it
    if (a.mark && a.buff && !a.buff.length) addTimed(s, on, { e: {}, label: def.name, ...ends, mark: a.mark, models });
    if (a.incoming) {
      const inc: Incoming = { ...a.incoming, by: u.owner };
      if (a.selfOnly) inc.units = [...(inc.units ?? []), `id:${u.id}`];
      if (a.fromThisTransport) inc.fromTransport = u.id;
      if (a.fromDisembarked) inc.disembarked = true;
      addTimed(s, on, { e: { incoming: inc }, label: def.name, ...ends, mark: a.mark ?? def.name });
    }
    if (a.attacksPerEnemyNear) {
      const q = a.attacksPerEnemyNear;
      const ms = def.bearers.filter((m) => !m.dead);
      const n = Math.min(q.max, boardUnits(s, other(u.owner)).filter((e) => near(ms, e, q.range)).length);
      if (n) addTimed(s, on, { e: { attack: 'melee', weapon: q.weapon, attacks: n }, label: def.name, until: a.until ?? 'phase', by: u.owner, models });
      log(s, `${def.name}: +${n} A`, 'info', u.owner);
    }
    if (a.heal) { const n = heal(s, on, rollExpr(s, a.heal).total); log(s, `${def.name}: ${on.name} regains ${n} wounds`, 'info', u.owner); }
    if (a.mutate) {
      for (const o of s.objectives) {
        if (o.controller === u.owner && (unitInRange(s, on, o) || alive(on).some((m) => ptGap(m, o) <= 3 + 1e-6))) { o.mutated = u.owner; o.secured = u.owner; log(s, `${def.name}: objective ${o.id} is mutated`, 'info', u.owner); }
      }
    }
    if (a.revive) { const n = revive(s, on, rollExpr(s, String(a.revive)).total, a.reviveW1); if (n) log(s, `${def.name}: ${n} model(s) returned to ${on.name}`, 'info', u.owner); }
    if (a.reviveLater && ctx.deadModelId) {
      const m = on.models.find((x) => x.id === ctx.deadModelId);
      const onceKey = `revived:${def.name}:${m?.id}`;
      if (m && a.reviveLater.once && (on.used ?? {})[onceKey]) log(s, `${def.name}: ${m.name} has already returned once this battle`, 'info', u.owner);
      else if (m) {
        if (a.reviveLater.once) (on.used ??= {})[onceKey] = 'yes';
        // Divine Intervention: Miracle dice discarded for +1 wound each (as many as can still matter)
        const pool = s.players[u.owner].miracleDice ?? [];
        const bonus = a.reviveLater.miracle ? Math.min(a.reviveLater.miracle, pool.length, Math.max(0, m.profile.W - 2)) : 0;
        if (bonus) { pool.sort((x, y) => y - x).splice(-bonus, bonus); log(s, `${def.name}: ${bonus} Miracle dice discarded`, 'info', u.owner); }
        (s.revivals ??= []).push({ unitId: on.id, modelId: m.id, label: def.name, on: a.reviveLater.on, wounds: a.reviveLater.half ? Math.ceil(m.profile.W / 2) : a.reviveLater.wounds, x: m.x, y: m.y, ld: a.reviveLater.ld, woundsRoll: a.reviveLater.woundsRoll, bonus, own: a.reviveLater.own });
        log(s, `${def.name}: ${m.name} ${a.reviveLater.ld ? 'takes a Leadership test' : `rolls (${a.reviveLater.on}+)`} to return at the end of the phase`, 'info', u.owner);
      }
    }
    if (a.mortals || a.mortalsVehicle || a.mortalsMV) {
      const expr = a.mortalsMV && (hasKw(on, 'VEHICLE') || hasKw(on, 'MONSTER')) ? a.mortalsMV : a.mortalsVehicle && hasKw(on, 'VEHICLE') ? a.mortalsVehicle : a.mortals!;
      const n = rollExpr(s, expr).total;
      log(s, `${def.name}: ${on.name} suffers ${n} mortal wounds`, 'roll', u.owner);
      applyMortalWounds(s, on, n, def.name, undefined, a.precisionMortals);
    }
    if (a.phaseEndMortals) (s.phaseMortals ??= []).push({ unitId: on.id, expr: a.phaseEndMortals, label: def.name });
    if (a.shockMortals && !shockTest(s, on, a.shockMortals.mod, def.name)) {
      const n = rollExpr(s, a.shockMortals.mortals).total;
      log(s, `${def.name}: ${on.name} failed — ${n} mortal wounds`, 'roll', u.owner);
      applyMortalWounds(s, on, n, def.name);
    }
    if (a.shock !== undefined) {
      const passed = shockTest(s, on, a.shock - (a.shockPerModels ? Math.floor(alive(u).length / a.shockPerModels) : 0), def.name);
      if (!passed) for (const e of a.shockFailEffects ?? []) addTimed(s, on, { e, label: def.name, until: a.until ?? 'phase', by: u.owner });
    }
    if (a.battleShock && !on.battleShocked) { on.battleShocked = true; log(s, `${def.name}: ${on.name} battle-shocked`, 'info', u.owner); }
    if (a.sacrifice) {
      const n = rollExpr(s, a.sacrifice.n).total;
      const victims = alive(on).filter((m) => wk(m.name).includes(wk(a.sacrifice!.name))).slice(0, n);
      for (const m of victims) { m.dead = true; m.wounds = 0; }
      log(s, `${def.name}: ${on.name} loses ${victims.length} ${a.sacrifice.name}`, 'info', u.owner);
    }
    if (a.unshock && on.battleShocked) { on.battleShocked = false; log(s, `${def.name}: ${on.name} is no longer Battle-shocked`, 'info', u.owner); }
    if (a.riled) { on.riledUntil = s.turn + (s.active === u.owner ? 1 : 0); log(s, `${def.name}: ${on.name} riled up`, 'info', u.owner); }
    if (a.oppCp) { const O = s.players[other(u.owner)]; const n = Math.min(O.cp, -a.oppCp); if (n > 0) { O.cp -= n; log(s, `${def.name}: ${O.name} loses ${n}CP`, 'cp', u.owner); } }
    if (a.cp) { const got = gainCp(s, u.owner, a.cp); if (got) { log(s, `+${got}CP (${def.name})`, 'cp', u.owner); notifyAbilityCpGain(s, u.owner, got, def.name); } }
    if (a.reserves) {
      extractToReserves(s, on, def.name);
      if (a.earlyArrival) on.arriveEarly = s.round;
      log(s, `${def.name}: ${on.name} is placed into Strategic Reserves`, 'info', u.owner);
    } else if (a.earlyArrival) {
      on.arriveEarly = s.round;
      log(s, `${def.name}: ${on.name} can arrive this battle round`, 'info', u.owner);
    }
    if (a.move) {
      const expr = a.moveIfRiled && isRiled(s, on) ? a.moveIfRiled : a.move;
      const roll = expr === 'M' ? { total: Math.max(0, ...alive(on).map((m) => m.profile.M ?? 0)) + unitFlags(s, on).move, dice: [] } : rollExpr(s, expr);
      let max = roll.total;
      if (roll.dice.length) {
        pushFx(s, { kind: 'roll', owner: u.owner, title: `${def.name}, ${on.name}`, dice: roll.dice, result: `Move up to ${max}"`, good: max >= 3, unitId: on.id, at: centreOf(on) });
      }
      if (a.moveReroll && expr !== 'M' && max < 4) {
        const again = rollExpr(s, expr);
        log(s, `${def.name}: move distance re-rolled ${max} → ${again.total}`, 'roll', u.owner);
        max = again.total;
        if (again.dice.length) {
          pushFx(s, { kind: 'roll', owner: u.owner, title: `${def.name} (Re-roll), ${on.name}`, dice: again.dice, result: `Move up to ${max}"`, good: max >= 3, unitId: on.id, at: centreOf(on) });
        }
      }
      on.extraMove = { max, label: def.name, kind: 'extra', phase: phaseKey(s), ...(a.asMove ? { asMove: true } : {}), ...(a.fly ? { fly: true } : {}) };
      if (a.noCharge) on.cantCharge = true;
      log(s, `${def.name}: ${on.name} can move ${max}"${a.noCharge ? ' (cannot charge this turn)' : ''}`, 'info', u.owner);
      offerExtraMove(s, on, `${def.name}: move ${max}"`);
    }
    if (a.surge) {
      emitReact(s, on.owner, 'surgeStart', { unitId: on.id }); // Synaptic Goading
      const fixed = unitFlags(s, on).surgeFixed;
      const roll = fixed ? { total: fixed, dice: [] } : rollExpr(s, a.surge);
      let max = roll.total;
      if (roll.dice.length) {
        pushFx(s, { kind: 'roll', owner: u.owner, title: `${def.name}, ${on.name}`, dice: roll.dice, result: `Surge up to ${max}"`, good: max >= 3, unitId: on.id, at: centreOf(on) });
      }
      // Forwards, for Blood!: a low surge distance is rolled again
      if (unitFlags(s, on).surgeReroll && max < 5 && /D6/i.test(a.surge)) {
        const again = rollExpr(s, a.surge);
        log(s, `${def.name}: surge distance re-rolled ${max} → ${again.total}`, 'roll', u.owner);
        max = again.total;
        if (again.dice.length) {
          pushFx(s, { kind: 'roll', owner: u.owner, title: `${def.name} (Re-roll), ${on.name}`, dice: again.dice, result: `Surge up to ${max}"`, good: max >= 3, unitId: on.id, at: centreOf(on) });
        }
      }
      on.extraMove = { max, label: def.name, kind: 'surge', phase: phaseKey(s) };
      log(s, `${def.name}: ${on.name} can surge ${on.extraMove.max}" (towards the closest enemy)`, 'info', u.owner);
      offerExtraMove(s, on, `${def.name}: surge ${on.extraMove.max}"`);
    }
    if (a.allowCharge) { on.cantCharge = false; log(s, `${def.name}: ${on.name} can still charge this turn`, 'info', u.owner); }
    if (a.chargeOnlyTarget && target) { u.chargeMust = { turn: s.turn, id: target.id }; log(s, `${def.name}: ${u.name}'s charge must end engaged with ${target.name}`, 'info', u.owner); }
    if (a.embarkNear) embarkNearHook?.(s, on, a.embarkNear, u.transport ? u : undefined, def.name);
    if (a.jumpToDeath && ctx.deadModelId && alive(on).length === 1) {
      const dm = s.units.flatMap((x) => x.models).find((x) => x.id === ctx.deadModelId);
      const m = alive(on)[0];
      const was = { x: m.x, y: m.y };
      if (dm && setBackUp(s, on, m, { x: dm.x, y: dm.y })) { pushFx(s, { kind: 'place', unitId: on.id, owner: on.owner }); log(s, `${def.name}: ${on.name} is set up where ${dm.name} fell`, 'info', on.owner); } else { m.x = was.x; m.y = was.y; }
    }
    if (a.oneOf) {
      const o = a.oneOf[ctx.option ?? Number(optionsOf(s, def)[0])];
      log(s, `${def.name}: ${o.name}`, 'info', u.owner);
      doActions(s, def, o.do, target, ctx);
    }
    if (a.setQuarry === false) u.quarry = undefined;
    if (a.setQuarry && target) { u.quarry = target.id; log(s, `${def.name}: target ${target.name}`, 'info', u.owner); }
    if (a.setSlayer) {
      askPick(s, { rule: def.name, key: 'slayer', player: u.owner, of: 'option', ids: slayerKeywords(s, u.owner, a.setSlayer), names: Object.fromEntries(a.setSlayer.map((k) => [k, k.charAt(0) + k.slice(1).toLowerCase()])), by: u.id });
    }
    if (a.secure) {
      for (const o of s.objectives) {
        if (o.controller === u.owner && (unitInRange(s, on, o) || alive(on).some((m) => ptGap(m, o) <= 3 + 1e-6))) {
          o.secured = u.owner;
          if (typeof a.secure === 'number') o.floor = { p: u.owner, n: a.secure };
          log(s, `${def.name}: objective ${o.id} is secured`, 'info', u.owner);
        }
      }
    }
    if (a.wardObjective) {
      for (const o of s.objectives) {
        if (o.controller === u.owner && (unitInRange(s, on, o) || alive(on).some((m) => ptGap(m, o) <= 3 + 1e-6))) {
          o.warded = u.owner;
          o.secured = u.owner;
          log(s, `${def.name}: objective ${o.id} is Warded`, 'info', u.owner);
        }
      }
    }
    if (a.identifyTerrain) {
      // the terrain feature this unit can see that holds the most enemy points (hidden units first)
      const foes = boardUnits(s, other(u.owner));
      let best: { id: string; v: number } | null = null;
      for (const t of s.terrain.filter((q) => q.category !== 'exposed')) {
        const v = foes.filter((e) => alive(e).some((m) => bodyTouchesPoly(m, 0, t.poly))).reduce((a2, e) => a2 + e.pts, 0);
        if (v > (best?.v ?? 0)) best = { id: t.id, v };
      }
      if (best) { (s.identified ??= []).push({ terrainId: best.id, by: u.owner, turn: s.turn }); log(s, `${def.name}: terrain ${best.id} identified (enemies within it +3" detection range)`, 'info', u.owner); }
    }
    if (a.snare) {
      for (const o of s.objectives) {
        if (o.controller === u.owner && (unitInRange(s, on, o) || alive(on).some((m) => ptGap(m, o) <= 3 + 1e-6))) { o.snared = u.owner; log(s, `${def.name}: objective ${o.id} is snared`, 'info', u.owner); }
      }
    }
    if (a.secureDead) {
      for (const o of fellOn(s, on, a.secureDead === 'clear')) { o.controller = o.secured = u.owner; log(s, `${def.name}: objective ${o.id} is secured`, 'info', u.owner); }
    }
    if (a.seek === false) u.seekerObjective = undefined;
    if (a.seek) askSeek(s, u, def.name);
    if (a.vow) {
      const worth = (o: GameState['objectives'][number]) => boardUnits(s, other(u.owner)).filter((e) => unitInRange(s, e, o)).reduce((n, e) => n + e.pts, 0);
      askPick(s, { rule: def.name, key: 'vow', player: u.owner, text: 'Your vowed objective until your next Command phase', of: 'objective', ids: [...s.objectives].sort((x, y) => worth(y) - worth(x)).map((o) => o.id) });
    }
    if (a.tryDatButton) {
      const rows: { name: string; e: Effect }[] = [{ name: '+1 A', e: { attacks: 1 } }, { name: '+2 S', e: { strength: 2 } }, { name: '+1 AP', e: { ap: 1 } }];
      const dice: number[] = [];
      while (dice.length < a.tryDatButton) { const v = d6(s); if (!dice.includes(v)) dice.push(v); }
      const got = [...new Set(dice.map((v) => (v <= 2 ? 0 : v <= 4 ? 1 : 2)))];
      for (const i of got) addTimed(s, on, { e: rows[i].e, label: def.name, until: 'phase', by: u.owner });
      log(s, `${def.name}: rolled [${dice.join(' ')}] → ${got.map((i) => rows[i].name).join(', ')}`, 'roll', u.owner);
      if (a.tryDatButton === 2) {
        const h = d6(s);
        log(s, `${def.name}: hazard roll ${h}${h <= RULES.hazard.failOn ? ' → mortal wound' : ''}`, 'roll', u.owner);
        if (h <= RULES.hazard.failOn) applyMortalWounds(s, on, alive(on).every((m) => m.keywords.includes('VEHICLE') || m.keywords.includes('MONSTER')) ? RULES.hazard.mortalWoundsMonsterVehicle : RULES.hazard.mortalWounds, 'Hazard');
      }
    }
    if (a.attackMod && s.attack) {
      const T = unitById(s, s.attack.targetId);
      for (const p of s.attack.pools) {
        if (a.attackMod.hit && !p.autoHit) { addMod(p, 'hit', a.attackMod.hit); p.hitNote = [p.hitNote, `${def.name}: +${a.attackMod.hit} hit`].filter(Boolean).join(', '); }
        if (a.attackMod.noCover && /Cover/.test(p.skillNote) && p.skill !== null) { p.skill -= 1; p.skillNote = p.skillNote.replace(/Cover −1 BS/, `${def.name}: no cover`); }
        if (a.attackMod.toughness) { p.woundNeed = woundNeed(p.effS ?? p.profile.S ?? 1, Math.max(1, targetToughness(T, s) + a.attackMod.toughness)); p.woundNote = [p.woundNote, `${def.name}: T${a.attackMod.toughness}`].join(', '); }
      }
      log(s, `${def.name}: ${a.attackMod.hit ? '+1 hit' : a.attackMod.noCover ? 'target has no cover' : `target T${a.attackMod.toughness}`} (this attack)`, 'info', u.owner);
    }
    // the attacker, or (Hypersensory Abilities) the enemy unit the ability picked
    const shootAtId = a.shootBack ? ctx.killerId ?? (target && target.owner !== u.owner ? target.id : undefined) : undefined;
    if (shootAtId) {
      const k = unitById(s, shootAtId);
      // "that unit can shoot" (Inflamed Reprisal): the friendly unit that was targeted, not the ability's own unit
      const by = a.on === 'target' ? on : u;
      if (onBoard(k)) {
        (s.deathQueue ??= []).push({ unitId: by.id, modelIds: alive(by).map((m) => m.id), targetId: k.id, kind: 'shoot', label: def.name, alive: true });
        log(s, `${def.name}: ${by.name} will shoot back at ${k.name} after its attacks`, 'info', u.owner);
        if (!s.attack) runDeathQueue(s); // not during an attack: it shoots now
      }
    }
    if (a.afflictNear) {
      const hit = boardUnits(s, other(u.owner)).filter((e) => unitDistance(u, e) <= a.afflictNear! + 1e-6);
      for (const e of hit) addTimed(s, e, { e: {}, label: def.name, until: 'nextTurnStart', by: u.owner, mark: 'Afflicted' });
      if (hit.length) log(s, `${def.name}: ${hit.map((e) => e.name).join(', ')} are Afflicted until your next turn`, 'info', u.owner);
    }
    if (a.alsoNear && target) {
      for (const e of boardUnits(s, target.owner).filter((x) => x.id !== target.id && unitDistance(x, target) <= a.alsoNear! + 1e-6)) doActions(s, def, [{ ...a, alsoNear: undefined }], e, ctx);
    }
    // faction mechanics (Bondsman, Plagues ...): src/factions/index.ts
    runActionHandlers(s, a, { label: def.name, u, on, target });
    if (a.splashMortals) {
      const others = boardUnits(s, on.owner).filter((x) => x.id !== on.id && alive(x).some((m) => alive(on).some((n) => baseDist(m, n) <= a.splashMortals!.range + 1e-6)));
      askPick(s, { rule: def.name, key: 'splash', player: u.owner, text: `It suffers ${a.splashMortals.expr} mortal wounds`, of: 'unit', ids: dearest(others), data: a.splashMortals.expr });
    }
    if (a.thenEnemy) {
      const q = a.thenEnemy, ms = from(def);
      const foes = boardUnits(s, other(u.owner)).filter((e) => (q.range === undefined || near(ms, e, q.range)) && (!q.visible || ms.some((m) => unitVisibleTo(s, m, e))));
      offerPickUnit(s, on, def.name, q.label, foes, q.do);
    }
  }
}

/** A unit got a move from an ability: its player gets a prompt to drag it (or skip). */
function offerExtraMove(s: GameState, u: UnitState, label: string) {
  if (!onBoard(u)) return;
  offerMoves(s, u.owner, [{ unitId: u.id, key: '', label }], label);
}

/** Moves a player may make now: they join the prompt that is open for them, or get their own. */
function offerMoves(s: GameState, player: PlayerId, offers: { unitId: string; key: string; label: string }[], label: string) {
  const w = s.window;
  if (w?.kind !== 'abilityMove' || w.player !== player) openQuestion(s, { kind: 'abilityMove', player, offers, label });
  else w.offers.push(...offers.filter((o) => !w.offers.some((x) => x.unitId === o.unitId && (x.key === o.key || !o.key))));
}

/** What goes on once a prompt of this file is answered (game.ts): the next waiting question, or the phase that was ending. */
let goOn: (s: GameState) => void = () => {};
export const setGoOn = (fn: typeof goOn) => { goOn = fn; };

/** The most expensive unit first: what a bot takes when a rule says "select one" and nothing else decides. */
export const dearest = (units: UnitState[]) => [...units].sort((a, b) => b.pts - a.pts).map((u) => u.id);

/** A rule asks for one unit, and these actions go to it. */
const offerPickUnit = (s: GameState, holder: UnitState, rule: string, text: string, units: UnitState[], acts: Action[], optional = false) =>
  askPick(s, { rule, player: holder.owner, text, of: 'unit', ids: dearest(units), by: holder.id, acts, optional });
onPick('acts', (s, ids, w) => {
  log(s, `${w.rule}: ${ids.map((id) => unitById(s, id).name).join(', ')}`, 'info', w.player);
  for (const id of ids) runActions(s, w.rule, unitById(s, w.by!), w.acts!, unitById(s, id));
});

/** The ability a question is about. */
export const actAsked = (s: GameState, w: Pick) => actsOfUnit(s, unitById(s, w.by!), !!w.ctx?.deadModelId).find((d) => d.key === w.act);
onPick('act', (s, ids, w) => { const def = actAsked(s, w); if (def) useAct(s, def, w.of === 'unit' ? ids : undefined, w.of === 'unit' ? w.ctx : { ...w.ctx, option: Number(ids[0]) }); },
  (s, w) => { const def = actAsked(s, w); return !def ? [] : w.of === 'unit' ? actTargets(s, def, w.ctx).map((u) => u.id) : w.ids; });

/** What an ability lets its player select ("select one of the following"), and the numbers of these options: those a bot would take first. */
const choiceOf = (def: ActDef) => def.spec.do?.find((a) => a.oneOf)?.oneOf ?? [];
function optionsOf(s: GameState, def: ActDef): string[] {
  const fits = (list: string[] = []) => list.every((c) => cond(c, { s, A: def.holder, holder: def.holder, bearers: def.bearers }));
  const all = choiceOf(def).map((o, i) => ({ i, ok: fits(o.need), v: Number(fits(o.if)) }));
  return all.filter((o) => o.ok).sort((a, b) => b.v - a.v || a.i - b.i).map((o) => String(o.i));
}

/** After this unit has shot / fought, once: what one attack of it earned came right after that attack. */
on('attacksDone', (s, { u, kind }) => {
  for (const x of boardUnits(s, other(u.owner))) for (const t of x.timed ?? []) if (t.e.moveAfter && t.of === u.id) {
    const move = t.e.moveAfter;
    t.e = { ...t.e, moveAfter: undefined };
    runActions(s, t.label, x, [{ if: ['!engaged'], move, fly: true }], x);
  }
  attacksOver(s, u.id);
  fire(s, kind === 'shoot' ? 'afterShooting' : 'afterFighting', [u], {}, 'unit');
  const hit = kind === 'shoot' && u.lastHits?.key === phaseKey(s) ? u.lastHits.ids.map((id) => unitById(s, id)).filter(onBoard) : [];
  if (!hit.length) return;
  const f = unitFlags(s, u);
  if (f.afterShootNoCover) offerPickUnit(s, u, 'Scouring Warpflame', 'It cannot have the Benefit of Cover this phase', hit, [{ on: 'target', incoming: { attack: 'ranged', noCover: true }, until: 'phase' }]);
  if (f.suppressOnHit) offerPickUnit(s, u, 'Unleash Hell', 'It is suppressed (−1 to Hit) until your next turn', hit, [{ on: 'target', buff: [{ hit: -1 }], until: 'nextTurnStart', mark: 'suppressed' }]);
});

/** Actions of a rule that is not an ability (a stratagem's "your unit can make a Normal move of up to D6"" …). */
export function runActions(s: GameState, name: string, holder: UnitState, acts: Action[], target: UnitState | null, ctx: FireCtx = {}) {
  doActions(s, { key: `rule:${name}`, name, holder, spec: { when: 'anyPhase' } as ActSpec, bearers: alive(holder) }, acts, target, ctx);
}

/** Use an ability now (button, or automatically at its trigger) on these units. None given: a person is asked if there is something to choose or
 *  to keep for later, else the best are taken. Returns an error message or null. */
export function useAct(s: GameState, def: ActDef, picked?: string | string[], ctx: FireCtx = {}): string | null {
  const u = def.holder, at = s.attack;
  if (at && (def.spec.when === 'attacked' || def.spec.when === 'friendlyTargeted')) ctx = { killerId: at.attackerId, ...ctx };
  if (!limitLeft(s, def)) return 'Already used';
  if (!(def.spec.if ?? []).every((c) => cond(c, { s, A: u, holder: u, bearers: def.bearers }))) return 'Conditions not met';
  const units = rankTargets(s, def, ctx), person = !playsItself(s, u.owner), optional = def.spec.ask || !def.spec.auto;
  if (!units.length) return 'No valid target';
  if (person && choiceOf(def).length && ctx.option === undefined) {
    openQuestion(s, { kind: 'pick', rule: def.name, player: u.owner, of: 'option', ids: optionsOf(s, def), names: Object.fromEntries(choiceOf(def).map((o, i) => [i, o.name])), optional, by: u.id, act: def.key, ctx });
    return null;
  }
  const n = Math.min(takes(s, def), units.length), every = def.spec.target?.each && def.spec.target.count === undefined;
  const wanted = every ? [] : units.filter((x) => [picked].flat().includes(x.id));
  const toTarget = ctx.option === undefined || choiceOf(def)[ctx.option].do.some((a) => a.on !== 'self');
  if (!picked && person && toTarget && (units.length > n || (def.spec.ask && ctx.option === undefined))) {
    openQuestion(s, { kind: 'pick', rule: def.name, player: u.owner, of: 'unit', ids: units.map((x) => x.id), n, optional, by: u.id, act: def.key, ctx });
    return null;
  }
  const targets = toTarget ? (wanted.length ? wanted : units).slice(0, n) : [u];
  markUsed(s, def);
  log(s, `${def.holder.name}: ${def.name}${targets.length && targets[0].id !== def.holder.id ? ` → ${targets.map((x) => x.name).join(', ')}` : ''}`, 'info', def.holder.owner);
  showHeroSkill(s, def);
  let left = def.spec.most ? bySize(s, u.owner, [2, 3, 4]) : Infinity;
  for (const tg of targets) {
    if (def.spec.roll || def.spec.perModel) {
      const n = def.spec.perModel ? alive(def.holder).filter((m) => alive(tg).some((e) => baseDist(m, e) <= RULES.engagementRange + 1e-6)).length : def.spec.rollCount ?? 1;
      if (def.spec.perModel && !n) continue;
      const dice = rollN(s, Math.max(1, n));
      // Warphead: the Weirdboy re-rolls a psychic roll of 1 (the Perils result)
      if (/psychic/i.test(def.name) && dice[0] === 1 && def.holder.enhancements?.some((e) => e.name === 'Warphead')) { dice[0] = rollN(s, 1)[0]; log(s, `Warphead: psychic roll of 1 re-rolled → ${dice[0]}`, 'roll', def.holder.owner); }
      let add = 0;
      if (def.spec.rollAdd === 'dzAdvance') add = (cond('whollyInOwnDz', { s, A: def.holder, holder: def.holder }) ? 0 : 1) + (cond('inEnemyDz', { s, A: def.holder, holder: def.holder }) ? 1 : 0);
      if (def.spec.rollAdd?.startsWith('if:')) add = cond(def.spec.rollAdd.slice(3), { s, A: def.holder, T: tg, holder: def.holder }) ? 1 : 0;
      if (def.spec.rollAdd === 'per5models') add = Math.floor(alive(def.holder).length / 5);
      if (def.spec.rollAdd === 'warlordInTarget2' && tg.isWarlordUnit) add = 2;
      if (def.spec.rollAdd === 'shockedEnemies') add = boardUnits(s, other(def.holder.owner)).filter((e) => e.battleShocked).length;
      if (def.spec.rollAdd === 'onControlledObjective' || def.spec.rollAdd === 'nearEnemyDz12') add = cond(def.spec.rollAdd === 'nearEnemyDz12' ? 'nearEnemyDz:12' : 'onControlledObjective', { s, A: def.holder, holder: def.holder }) ? 1 : 0;
      log(s, `${def.name}: rolled [${dice.join(' ')}]${add ? ` +${add}` : ''}`, 'roll', def.holder.owner);
      if (def.spec.each) {
        const ok = dice.filter((v) => v + add >= def.spec.each!.on).length;
        for (let k = 0; k < ok; k++) doActions(s, def, def.spec.each.do, tg, ctx);
      }
      if (def.spec.table) {
        const v = dice[0] + add;
        const row = def.spec.table.find((r) => v >= r.min && (r.max === undefined || v <= r.max));
        if (row && left-- > 0) doActions(s, def, row.do, tg, ctx);
      }
    }
    if (def.spec.ldTest) doActions(s, def, (ldTest(s, def.holder, def.name) ? def.spec.pass : def.spec.fail) ?? [], tg, ctx);
    if (def.spec.do) doActions(s, def, def.spec.do, tg, ctx);
  }
  return null;
}

// ---------- automatic triggers ----------

function eventOk(def: ActDef, ctx: FireCtx): boolean {
  const sp = def.spec;
  if (sp.needDestroyed && !(ctx.destroyed ?? []).length) return false;
  if (sp.needCharacterKill && !ctx.killedCharacter) return false;
  if (sp.needModelsLost && !(ctx.modelsKilled ?? 0)) return false;
  if (sp.needMelee && !ctx.melee) return false;
  return true;
}

/** What one attack earns ("if an enemy unit was destroyed by those attacks"): right after it. The rest waits until the unit has made all its attacks. */
const ofAttack = ({ needDestroyed, needCharacterKill, needModelsLost, target }: ActSpec) => !!(needDestroyed || needCharacterKill || needModelsLost || target?.nearCtx);

/** Run every automatic ability of these units for this trigger; `part`: only what comes after one attack / after all of the unit's attacks. */
export function fire(s: GameState, trigger: Trigger, units: UnitState[], ctx: FireCtx = {}, part?: 'attack' | 'unit') {
  for (const u of units) {
    for (const def of actsOfUnit(s, u, trigger === 'onDeath')) {
      if (def.spec.when !== trigger || !def.spec.auto || (trigger === 'endOfNormalMove' && !moveCounts(def, u.move))) continue;
      if (part && ofAttack(def.spec) !== (part === 'attack')) continue;
      const bot = playsItself(s, u.owner);
      if (def.spec.botOnly && !bot) continue;
      if (bot && !(def.spec.botIf ?? []).every((c) => cond(c, { s, A: u, holder: u, bearers: def.bearers }))) continue;
      if (trigger === 'onDeath') {
        // "when this model is destroyed": only the model that died; otherwise only when the whole unit is gone
        if (def.spec.modelDeath ? !def.bearers.some((b) => b.id === ctx.deadModelId) : alive(u).length > 0) continue;
      }
      if (eventOk(def, ctx)) useAct(s, def, undefined, ctx);
    }
  }
}

// ---------- buttons ----------

export interface ManualAct { def: ActDef; targets: UnitState[]; why: string | null; label: string }

const AUTO_ONLY: Trigger[] = ['formation', 'roundStart', 'commandStart', 'commandEnd', 'movementEnd', 'fightStart', 'afterShooting', 'afterFighting', 'endOfCharge',
  'onDeath', 'friendlyDeath', 'shotByEnemy', 'enemyMovedNear', 'enemyFellBack', 'mortalTaken', 'becameShocked', 'passengerDisembarks', 'movementStart', 'fightEnd', 'attackStart',
  'enemyFallsBack', 'chargeStart', 'shootingStart', 'oppShootingStart', 'eachCommandStart', 'chargeEnd', 'shootingEnd', 'arrived', 'oppChargeStart'];

/** The abilities of a unit that a player presses as a button, whatever the phase and whether they are used up (the Damage Lab lists them); moves are left out. */
export function pressableActs(s: GameState, u: UnitState): ActDef[] {
  return actsOfUnit(s, u).filter((def) => !def.spec.auto && !AUTO_ONLY.includes(def.spec.when) && !def.spec.do?.some((a) => a.move || a.surge || a.reserves || a.asMove));
}

/** Abilities player p can use by pressing a button right now. */
export function manualActs(s: GameState, p: PlayerId): ManualAct[] {
  const out: ManualAct[] = [];
  for (const u of s.units.filter((x) => x.owner === p && (onBoard(x) || x.status === 'reserves' || x.status === 'embarked'))) {
    for (const def of actsOfUnit(s, u)) {
      if (def.spec.auto || AUTO_ONLY.includes(def.spec.when)) continue;
      if (!onBoard(u) && def.spec.when !== 'command' && !def.spec.if?.includes('embarked')) continue;
      if (timingOk(s, def)) continue;
      if (!limitLeft(s, def)) continue;
      const condOk = (def.spec.if ?? []).every((c) => cond(c, { s, A: u, holder: u, bearers: def.bearers }));
      const targets = actTargets(s, def);
      const why = !condOk ? 'Conditions not met' : def.spec.target && def.spec.target.side !== 'self' && !targets.length ? 'No target in range' : null;
      out.push({ def, targets, why, label: def.spec.label ?? '' });
    }
  }
  return out;
}

/** Only a protection for the rest of the phase ("At the start of any phase …: 3+ invulnerable save"). */
export const guards = (def: ActDef) => {
  const acts = def.spec.do ?? [];
  return acts.every((a) => a.buff?.every((e) => e.defend)) && acts.some((a) => a.buff?.length && (a.until ?? 'phase') === 'phase');
};
/** Wounds the ability can give back ("At the end of any phase … resurrects", "heals D3+3 wounds"); null: it does not heal. */
export function healable(def: ActDef, targets: UnitState[]): number | null {
  const a = def.spec.do?.find((x) => x.heal || x.nec === 'resurrect');
  if (!a) return null;
  return Math.max(0, ...targets.map((t) => (a.bearerOnly ? def.bearers : t.models).reduce((n, m) => n + (m.dead ? (a.nec ? m.profile.W : 0) : m.profile.W - m.wounds), 0)));
}

/** Can the unit be in the fighting of this phase: engaged, or an enemy unit can still pile in to it? */
const inFight = (s: GameState, u: UnitState) => boardUnits(s, other(u.owner)).some((e) => unitDistance(u, e) <= RULES.pileIn.targetRange);

/** The moments abilities are asked at together with the stratagems, because the player has no panel of their own open then. In their own
 *  turn the panels list them: the start of a phase is a row there, not a question. */
const ACTS_AT: Partial<Record<ReactOn, (s: GameState, m: ManualAct, ctx: ReactCtx) => boolean>> = {
  targeted: (_s, { def }, ctx) => def.spec.when === 'friendlyTargeted' || (def.spec.when === 'attacked' && def.holder.id === ctx.unitId),
  enemyCommandStart: (_s, { def, targets }) => def.spec.when === 'anyCommand' && (healable(def, targets) ?? 3) >= 3,
  enemyMovementEnd: (_s, { def }) => def.spec.when === 'opponentMovementEnd' && !def.spec.do?.some((a) => a.move), // (a move has its own prompt: offerOpponentMovementEnd)
  enemyShootingStart: (s, { def }) => def.spec.when === 'anyPhase' && guards(def) && boardUnits(s, other(def.holder.owner)).some((e) => !engagedEnemies(s, e).length && alive(e).some((m) => unitVisibleTo(s, m, def.holder))),
  enemyFightStart: (s, { def }) => (def.spec.when === 'fightStartButton' || (def.spec.when === 'anyPhase' && guards(def))) && inFight(s, def.holder),
  shootingPhaseEnd: (s, { def, targets }) => s.active !== def.holder.owner && def.spec.when === 'anyPhase' && (healable(def, targets) ?? 0) >= 3,
  fightPhaseEnd: (_s, { def, targets }) => ['fightEndButton', 'opponentFightEnd'].includes(def.spec.when) || (def.spec.when === 'anyPhase' && (healable(def, targets) ?? 0) >= 3),
};
export const askedActs = (s: GameState, p: PlayerId, on: ReactOn, ctx: ReactCtx = {}): ManualAct[] => {
  const fits = ACTS_AT[on];
  return fits ? manualActs(s, p).filter((m) => !m.why && fits(s, m, ctx)) : [];
};

/** Press an ability button (by its key) for a unit. */
export function useActByKey(s: GameState, unitId: string, key: string, targetId?: string, weapon?: string): string | null {
  const u = unitById(s, unitId);
  const def = actsOfUnit(s, u).find((d) => d.key === key);
  if (!def) return 'No such ability';
  return useAct(s, def, targetId, weapon ? { weapon } : {});
}

/** The bot's own view of an ability now (src/ai/botStrats.ts); undefined: it has none, and the data's `botUse` / `botIf` decide. */
let judge: (s: GameState, m: ManualAct) => boolean | undefined = () => undefined;
export const setActJudge = (fn: typeof judge) => { judge = fn; };
export const judgeAct = (s: GameState, m: ManualAct) => judge(s, m);

/** The bot presses the buttons that are worth it. */
export function botUseActs(s: GameState, p: PlayerId, when?: Trigger[], unitId?: string) {
  for (const m of manualActs(s, p)) {
    if (m.why || (when && !when.includes(m.def.spec.when)) || (unitId && m.def.holder.id !== unitId)) continue;
    const use = m.def.spec.botUse ?? 'always';
    if (use === 'never' || judge(s, m) === false) continue;
    if (use === 'damaged' && !m.targets.some((t) => alive(t).some((x) => x.wounds < x.profile.W) || t.models.some((x) => x.dead))) continue;
    if (use === 'valuable' && !(engagedEnemies(s, m.def.holder).some((e) => e.pts >= 100) || pace(s) >= 4)) continue;
    if (use === 'round2' && s.round < 2) continue;
    if (use === 'round3' && pace(s) < 3) continue;
    // a once-per-battle shooting boost is kept for a turn when the enemy is close, not spent on long-range potshots
    if (use === 'always' && (m.def.spec.limit === 'battle' || m.def.spec.battleUses) && ['selectedToShoot', 'shooting'].includes(m.def.spec.when)
      && pace(s) < 4 && !boardUnits(s, other(p)).some((e) => unitDistance(m.def.holder, e) <= 12)) continue;
    if (use === 'healthy' && alive(m.def.holder).reduce((a, x) => a + x.wounds, 0) * 2 <= m.def.holder.models.reduce((a, x) => a + x.profile.W, 0)) continue;
    // Pulse Jet: a long move instead of its own, taken while the enemy is still far off (the move is planned in botWindow)
    const longMove = m.def.spec.do?.some((a) => a.asMove);
    if (longMove && boardUnits(s, other(p)).some((e) => unitDistance(m.def.holder, e) <= 14)) continue;
    if (!longMove && m.def.spec.do?.some((a) => a.move || a.surge || a.reserves)) continue; // moves need a plan the bot does not make
    if (!(m.def.spec.botIf ?? []).every((c) => cond(c, { s, A: m.def.holder, holder: m.def.holder, bearers: m.def.bearers }))) continue;
    // "select one ranged weapon": the bot takes the one with the most damage per volley
    const pw = m.def.spec.pickWeapon;
    const ws = pw ? alive(m.def.holder).flatMap((x) => x.weapons).filter((w) => w.profiles?.length && (w.profiles[0].range === 'Melee') === (pw === 'melee')) : [];
    const weapon = ws.length ? [...ws].sort((a, b) => exprAverage(b.profiles[0].A) * exprAverage(b.profiles[0].D) - exprAverage(a.profiles[0].A) * exprAverage(a.profiles[0].D))[0].name : undefined;
    useAct(s, m.def, undefined, weapon ? { weapon } : {});
  }
}

/** A unit is selected to shoot / fight: abilities that happen "when this unit is selected to …". */
export function unitSelected(s: GameState, u: UnitState, kind: 'shoot' | 'fight') {
  const key = `sel:${kind}`;
  if ((u.used ??= {})[key] === phaseKey(s)) return;
  u.used[key] = phaseKey(s);
  // Dark Pacts: made here for bots and players who leave their rules to the app; a player who decides picks it on screen
  emit(s, 'unitSelected', { u, kind });
  fire(s, kind === 'shoot' ? 'selectedToShoot' : 'selectedToFight', [u]);
}

// ---------- reactions: "if an enemy unit ends a move within 8" of this unit, this unit can make a Normal move" ----------

/** After a unit of the active player moved: abilities of the other player's units happen (`auto`), or their player gets a prompt. */
export function offerReactions(s: GameState, trigger: 'enemyMovedNear' | 'enemyFellBack' | 'shotByEnemy', mover: UnitState, o: { by?: UnitState[]; move?: MoveKind } = {}) {
  const p = other(mover.owner);
  const offers: { unitId: string; key: string; label: string }[] = [];
  for (const u of o.by ?? boardUnits(s, p)) {
    if (!onBoard(u)) continue;
    for (const def of actsOfUnit(s, u)) {
      if (def.spec.when !== trigger || !limitLeft(s, def)) continue;
      if (trigger === 'enemyMovedNear' && !((def.spec.moves ?? ['normal', 'advance', 'fallback', 'ingress']).includes(o.move!)
        && alive(mover).length && near(from(def), mover, def.spec.range ?? 8))) continue;
      if (!(def.spec.if ?? []).every((c) => cond(c, { s, A: u, holder: u, bearers: def.bearers }))) continue;
      if (def.spec.auto) { useAct(s, def, undefined, { targetId: mover.id }); continue; }
      const mv = def.spec.do?.find((a) => a.move)?.move ?? def.spec.do?.find((a) => a.surge)?.surge ?? '';
      const kind = def.spec.do?.some((a) => a.surge) ? 'surge' : 'move';
      offers.push({ unitId: u.id, key: def.key, label: `${def.name}: ${kind} ${mv === 'M' ? 'Normal move' : `${mv}"`}` });
    }
  }
  if (!offers.length) return;
  offerMoves(s, p, offers, `${mover.name} moved close`);
  log(s, `${s.players[p].name}: reaction abilities available (${offers.map((o) => o.label).join(', ')})`, 'info', p);
}

/** Offer out-of-turn movement abilities whose window is the end of the opponent's Movement phase. */
export function offerOpponentMovementEnd(s: GameState) {
  const p = other(s.active);
  const foes = boardUnits(s, s.active);
  const offers: { unitId: string; key: string; label: string }[] = [];
  for (const u of boardUnits(s, p)) {
    for (const def of actsOfUnit(s, u)) {
      const move = def.spec.do?.find((a) => a.move)?.move;
      if (def.spec.when !== 'opponentMovementEnd' || !move || !limitLeft(s, def)) continue; // (one that moves nobody: askedActs)
      const offeredKey = `${baseKey(def)}:offered`;
      if ((u.used ??= {})[offeredKey] === phaseKey(s)) continue;
      if (!(def.spec.if ?? []).every((c) => cond(c, { s, A: u, holder: u, bearers: def.bearers }))) continue;
      if (def.spec.range !== undefined && !foes.some((e) => near(from(def), e, def.spec.range!))) continue;
      u.used[offeredKey] = phaseKey(s);
      offers.push({ unitId: u.id, key: def.key, label: `${def.name}: move ${move === 'M' ? 'Normal move' : `${move}"`}` });
    }
  }
  if (offers.length) offerMoves(s, p, offers, `${s.players[s.active].name} finished moving`);
}

/** Accept one offer of the reaction prompt: the ability is used and the unit gets its move (then the player drags it). */
export function acceptOffer(s: GameState, unitId: string, key: string): string | null {
  const u = unitById(s, unitId);
  if (key) {
    const def = actsOfUnit(s, u).find((d) => d.key === key);
    if (!def) return 'No such ability';
    const err = useAct(s, def);
    if (err) return err;
  }
  const w = s.window;
  if (w?.kind === 'abilityMove') {
    w.offers = w.offers.filter((o) => o.unitId !== unitId);
    if (u.extraMove) w.offers.push({ unitId, key: '', label: `${u.extraMove.label}: move ${u.extraMove.max}"` });
  }
  return u.extraMove ? null : 'No extra move';
}

/** A move from the prompt was made (or let go): drop its offer, close the prompt when nothing is left. */
export function offerDone(s: GameState, unitId: string) {
  const w = s.window;
  if (w?.kind !== 'abilityMove') return;
  w.offers = w.offers.filter((o) => o.unitId !== unitId);
  if (!w.offers.length) closeOffers(s);
}

/** Close the reaction prompt; moves that were not made are lost. */
export function closeOffers(s: GameState) {
  const w = s.window;
  if (w?.kind !== 'abilityMove') return;
  for (const o of w.offers) { const u = unitById(s, o.unitId); if (!o.key) u.extraMove = undefined; }
  s.window = null;
  goOn(s);
}

// ---------- free dice from abilities (Armorium Cherub, Aquilon Optics) ----------

export interface FreeDie { key: string; label: string; kind: 'reroll' | 'setSix'; stage: 'hit' | 'wound'; bag: string; limit: Limit; name: string }

/** The free dice a unit still has in the period that is running: from its abilities, its army's rules and effects on it. */
function freeDice(s: GameState, u: UnitState): { name: string; bag: string; f: FreeDieSpec }[] {
  const out: { name: string; bag: string; f: FreeDieSpec }[] = [];
  const add = (name: string, tag: string, fs: FreeDieSpec | FreeDieSpec[] = []) => [fs].flat().forEach((f, i) => {
    const bag = `free:${name}#${tag}${i}`;
    if (f.units && !unitMatches(u, f.units)) return;
    if (usedIn(s, u.used ?? {}, bag, f.limit) < (f.uses || f.usesPer ? tokenUses(u, name, f.usesPer) : 1)) out.push({ name, bag, f });
  });
  for (const a of u.abilities) if (!abilityOff(u, a) && bearersOf(u, a).length) add(a.name, '', abilityRule(u, a)?.freeDie);
  for (const name of activeRules(s, u.owner)) add(name, 'd', DET_RULES[name].freeDie);
  for (const t of u.timed ?? []) add(t.label, 't', t.e.freeDie);
  return out;
}

/** The unit still has a free die of that name ("freeDie:Aspect Shrine Token": a token to spend). */
addCondition(/^freeDie:/, (c, { s, A }) => freeDice(s, A).some((d) => d.name === c.slice(8)));

/** Free re-rolls / "change to a 6" the attacking unit can use on the dice of the attack being made. */
export function freeDiceNow(s: GameState): FreeDie[] {
  const at = s.attack;
  if (!at) return [];
  return attackerDice(s).flatMap(({ name, bag, f }) => (f.stage === 'any' || f.stage === 'hitOrWound' ? ['hit', 'wound'] as const : f.stage === 'hit' || f.stage === 'wound' ? [f.stage] : [])
    .map((stage) => ({ key: `${bag}:${stage}`, label: `${name}: ${f.kind === 'setSix' ? 'change to a 6' : 're-roll'} (${stage === 'hit' ? 'Hit' : 'Wound'})`, kind: f.kind, stage, bag, limit: f.limit, name })));
}

/** The attacker's free dice that fit the weapon being rolled for. */
function attackerDice(s: GameState) {
  const at = s.attack!;
  const A = unitById(s, at.attackerId);
  const kind = at.kind === 'fight' ? 'melee' : 'ranged';
  const x = { s, A, T: unitById(s, at.targetId), m: A.models.find((m) => at.pools[at.idx]?.fromIds?.includes(m.id)), holder: A };
  return freeDice(s, A).filter(({ f }) => (!f.attack || f.attack === kind) && (f.if ?? []).every((c) => cond(c, x)));
}

/** The damage side of "re-roll one hit, wound or damage roll": a free die (stage any / damage) still unused this period. */
setFreeDamageHook((s) => {
  const d = s.attack && attackerDice(s).find(({ f }) => f.kind === 'reroll' && (f.stage === 'any' || f.stage === 'damage'));
  if (!d) return false;
  const A = unitById(s, s.attack!.attackerId);
  useUp(s, (A.used ??= {}), d.bag, d.f.limit);
  log(s, `${d.name}: re-roll one Damage roll`, 'info', A.owner);
  return true;
});

/** "change one saving throw to a 6" (Artisan, Altered Reality): used by the defending unit on its first failed save
 *  of a multi-damage attack (or of any attack on a one-model unit), once per its period. */
export function freeSaveDie(s: GameState) {
  const at = s.attack;
  const p = at?.pools[at.idx];
  if (!at || !p) return;
  const T = unitById(s, at.targetId);
  const k = p.saves.findIndex((d) => d.o !== 'pass');
  if (k < 0 || (exprAverage(p.damage) < 2 && alive(T).length > 1)) return;
  const d = freeDice(s, T).find(({ f }) => f.kind === 'setSix' && (f.stage === 'any' || f.stage === 'save') && (f.if ?? []).every((c) => cond(c, { s, A: T, holder: T })));
  if (!d) return;
  useUp(s, (T.used ??= {}), d.bag, d.f.limit);
  forceDie(s, 'save', k, 6);
  log(s, `${d.name}: a failed saving throw becomes a 6 (${T.name})`, 'info', T.owner);
}

export function useFreeDie(s: GameState, key: string, index: number): string | null {
  const f = freeDiceNow(s).find((x) => x.key === key);
  if (!f) return 'No longer available';
  const A = unitById(s, s.attack!.attackerId);
  useUp(s, (A.used ??= {}), f.bag, f.limit);
  if (f.kind === 'setSix') forceDie(s, f.stage, index, 6); else rerollOne(s, f.stage, index);
  log(s, `${f.name}: ${f.kind === 'setSix' ? 'die changed to a 6' : 'one die re-rolled'}`, 'info', A.owner);
  return null;
}

// ---------- "choose N of these abilities" (Author of the Codex …) ----------

export interface AbilityChoiceNow { unit: UnitState; name: string; pick: number; options: string[]; on: string[] }

export function abilityChoices(s: GameState, p: PlayerId): AbilityChoiceNow[] {
  const out: AbilityChoiceNow[] = [];
  for (const u of s.units.filter((x) => x.owner === p && x.status !== 'destroyed' && alive(x).length)) {
    for (const a of u.abilities) {
      const ch = abilityRule(u, a)?.choice;
      if (!ch) continue;
      if (ch.if && !ch.if.every((c) => cond(c, { s, A: u, holder: u }))) continue;
      // picked in the army builder (Daemonic Allegiance: the god keyword the unit was given) — not a choice in the battle
      const fixed = ch.options.filter((o) => {
        const oUpper = String(o || '').toUpperCase();
        return u.keywords.some((k) => (typeof k === 'string' ? k.toUpperCase() : String((k as any)?.name || (k as any)?.id || '').toUpperCase()) === oUpper);
      });
      if (fixed.length >= ch.pick) { u.abilityPicks ??= { pool: ch.options, on: fixed.slice(0, ch.pick) }; continue; }
      out.push({ unit: u, name: ch.name, pick: ch.pick, options: ch.options, on: u.abilityPicks?.on ?? ch.options.slice(0, ch.pick) });
    }
  }
  return out;
}

export function pickAbilities(s: GameState, unitId: string, on: string[]) {
  const u = unitById(s, unitId);
  const ch = abilityChoices(s, u.owner).find((c) => c.unit.id === unitId);
  if (!ch) return;
  u.abilityPicks = { pool: ch.options, on: on.slice(0, ch.pick) };
  log(s, `${u.name}, ${ch.name}: ${u.abilityPicks.on.join(' + ')}`, 'info', u.owner);
}

/** Before the battle: every "choose N" ability starts with its first options so nothing counts twice. */
export function initAbilityChoices(s: GameState) {
  for (const p of [0, 1] as PlayerId[]) for (const c of abilityChoices(s, p)) if (!c.unit.abilityPicks) c.unit.abilityPicks = { pool: c.options, on: c.options.slice(0, c.pick) };
}

// ---------- hooks from the attack sequence ----------

/** Destroyed models that fight / shoot back before they are removed ("Heroic Last Stand", "For the Chapter!"). */
export function runDeathQueue(s: GameState) {
  const queue = s.deathQueue ?? [];
  if (!queue.length || s.attack) return;
  s.deathQueue = [];
  for (const q of queue) {
    const u = unitById(s, q.unitId);
    let T = unitById(s, q.targetId);
    if (!onBoard(T) && q.kind === 'shoot') {
      const alt = boardUnits(s, other(u.owner)).sort((a, b) => unitDistance(u, a) - unitDistance(u, b))[0];
      if (!alt) continue;
      T = alt;
    }
    if (!onBoard(T)) continue;
    const r = q.kind === 'fight' ? buildFightPools(s, u.id, T.id, { models: q.modelIds }) : buildShootPools(s, u.id, T.id, { mode: 'normal', models: q.modelIds });
    if (r.error || !r.pools.length) { log(s, `${q.label}: no weapon can target ${T.name}`, 'info', u.owner); continue; }
    log(s, q.alive ? `${q.label}: ${u.name} shoots back at ${T.name}` : `${q.label}: ${u.models.filter((m) => q.modelIds.includes(m.id)).map((m) => m.name).join(', ')} ${q.kind === 'fight' ? 'fights' : 'shoots'} before being removed → ${T.name}`, 'info', u.owner);
    const fired = [...u.weaponsFired];
    startAttack(s, q.kind, u.id, T.id, r.pools);
    s.attack!.free = true;
    if (q.kind === 'shoot' && !q.alive) for (const p of s.attack!.pools) p.hazardous = false;
    resolveAll(s);
    finishAttack(s);
    u.weaponsFired = fired; // shooting out of phase does not use up the unit's own shooting
  }
}

function retaliate(s: GameState, at: AttackSession, A: UnitState, T: UnitState) {
  for (const [id, n] of Object.entries(at.allocated ?? {})) {
    const m = T.models.find((x) => x.id === id);
    if (!m || !n) continue;
    const r = retaliateFor(s, T, m);
    if (!r) continue;
    const dice = rollN(s, Math.min(n, r.max));
    const hits = dice.filter((v) => v >= r.on).length;
    log(s, `${r.label}: ${m.name} rolled [${dice.join(' ')}] → ${hits} MW on ${A.name}`, 'roll', T.owner);
    if (hits && onBoard(A)) applyMortalWounds(s, A, hits, r.label);
  }
}

onAttackFinished((s, at, info) => {
  const A = unitById(s, at.attackerId);
  const T = unitById(s, at.targetId);
  // remember who this unit hit this phase (for "select one enemy unit hit by those attacks")
  const key = phaseKey(s);
  if (!A.lastHits || A.lastHits.key !== key) A.lastHits = { key, ids: [], byWeapon: {} };
  if (info.hits > 0 && !A.lastHits.ids.includes(T.id)) A.lastHits.ids.push(T.id);
  if (info.hits > 0) A.lastHits.byWeapon![T.id] = [...new Set([...(A.lastHits.byWeapon![T.id] ?? []), ...info.hitWeapons])];
  const ctx: FireCtx = { targetId: T.id, destroyed: info.destroyed ? [T.id] : [], killedCharacter: info.killedCharacter, modelsKilled: info.modelsKilled };
  if (info.destroyed) { (A.used ??= {}).killedUnit = key; A.used.everKilled = 'yes'; }
  // Strikes of Retribution: melee attacks allocated to this model hurt the attackers
  if (at.kind === 'fight' && at.allocated) retaliate(s, at, A, T);
  const dm = deathMW.get(A.id);
  if (dm) { deathMW.delete(A.id); log(s, `${T.name}: ${dm} of its dying models curse ${A.name} → ${dm} mortal wound(s)`, 'roll', T.owner); if (onBoard(A)) applyMortalWounds(s, A, dm, 'Selfless Demise'); }
  // Specimens for the Spider: enemy CHARACTER models died → Battle-shock nearby (the WARLORD: every enemy unit within range)
  const cks = unitFlags(s, A).charKillShock;
  if (cks && info.killedCharacter && at.kind === 'fight') {
    const near = boardUnits(s, T.owner).filter((e) => unitDistance(A, e) <= cks + 1e-6);
    const all = T.isWarlordUnit && T.models.some((x) => x.dead && x.isCharacter);
    if (all) for (const e of near) shockTest(s, e, 0, 'Specimens for the Spider');
    else askShock(s, 'Specimens for the Spider', A.owner, near);
  }
  if (!at.free) {
    if (at.kind === 'shoot' && s.phase === 'shooting' && A.owner === s.active) fire(s, 'afterShooting', [A], ctx, 'attack');
    if (at.kind === 'fight') fire(s, 'afterFighting', [A], ctx, 'attack');
  }
  if (at.kind !== 'fight' && info.woundsLost > 0 && T.owner !== s.active && onBoard(T)) {
    fire(s, 'shotByEnemy', [T], { targetId: A.id, modelsKilled: info.modelsKilled });
    offerReactions(s, 'shotByEnemy', A, { by: [T] }); // Fade Back: a move the player chooses to make
  }
  // Styrix's Duty: once per phase, one enemy unit it hit takes a Battle-shock test (−1)
  const sa = unitFlags(s, A).shockAfterAttack;
  if (sa !== null && info.hits > 0 && onBoard(T) && (A.used ??= {}).styrix !== phaseKey(s)) { A.used.styrix = phaseKey(s); shockTest(s, T, sa, 'Styrix’s Duty'); }
  emit(s, 'attackDone', { A, T });
  // Conquerors Without Mercy: it destroyed an enemy unit this phase — every enemy unit within 6" takes a Battle-shock test
  const ksa = unitFlags(s, A).killShockAura;
  if (ksa && at.kind === 'fight' && info.destroyed && (A.used ??= {}).conquer !== phaseKey(s)) { A.used.conquer = phaseKey(s); for (const e of boardUnits(s, T.owner).filter((x) => unitDistance(A, x) <= ksa + 1e-6)) shockTest(s, e, 0, 'Conquerors Without Mercy'); }
  runDeathQueue(s);
});

onAttackStart((s, at) => {
  if (at.free) return;
  const A = unitById(s, at.attackerId);
  const T = unitById(s, at.targetId);
  if (at.kind === 'shoot') fire(s, 'attackStart', [A], { targetId: T.id });
  // the target reacts ("when an enemy unit targets this unit …")
  fire(s, 'attacked', [T], { targetId: A.id, killerId: A.id, melee: at.kind === 'fight' });
  // friendly units nearby react
  for (const f of boardUnits(s, T.owner)) for (const def of actsOfUnit(s, f)) if (def.spec.when === 'friendlyTargeted' && def.spec.auto && friendTargeted(s, def)) useAct(s, def);
});

/** Set up on the battlefield during the battle: Screaming Descent / Dread Reputation make enemy units nearby test. */
export function arrivalShock(s: GameState, u: UnitState) {
  if (s.round < 1 || !onBoard(u)) return;
  const f = unitFlags(s, u);
  const seen = (e: UnitState) => alive(u).some((m) => unitVisibleTo(s, m, e));
  if (f.arriveShockAll) for (const e of boardUnits(s, other(u.owner)).filter((e) => unitDistance(u, e) <= f.arriveShockAll + 1e-6)) shockTest(s, e, 0, `${u.name} arrives`);
  else if (f.arriveShock) askShock(s, 'Screaming Descent', u.owner, boardUnits(s, other(u.owner)).filter((e) => (hasKw(e, 'INFANTRY') || hasKw(e, 'MOUNTED')) && unitDistance(u, e) <= f.arriveShock + 1e-6 && seen(e)));
}

// Accomplished Tactician: in the opponent's Shooting phase, a unit near the bearer that was hit can embark within a
// friendly transport it is wholly within 6" of (once per turn). The bot does it when the unit lost wounds.
onAttackFinished((s, at, info) => {
  if (at.kind !== 'shoot' || !info.hits) return;
  const T = unitById(s, at.targetId);
  if (!onBoard(T) || T.owner === s.active || engagedEnemies(s, T).length || hasKw(T, 'TRANSPORT')) return;
  const holder = boardUnits(s, T.owner).find((h) => h.abilities.some((a) => a.name === 'Accomplished Tactician') && unitDistance(h, T) <= 9 + 1e-6 && (h.used ?? {}).tactician !== String(s.turn));
  if (!holder) return;
  const t = boardUnits(s, T.owner).find((x) => x.transport && alive(T).every((m) => alive(x).some((n) => baseDist(m, n) <= 6 + 1e-6)));
  if (!t) return;
  if (playsItself(s, T.owner) && !info.woundsLost) return;
  (holder.used ??= {}).tactician = String(s.turn);
  offerPickUnit(s, holder, 'Accomplished Tactician', `${T.name} can embark within ${t.name}`, [T], [{ embarkNear: 6 }], true);
});

onPick('Weaponised Hatred', (s, [id], { by, player }) => { unitById(s, by!).used!.retarget = String(s.round); s.players[player].oathTarget = id; log(s, `Weaponised Hatred: new Vendetta target → ${unitById(s, id).name}`, 'info', player); });

/** "Each time this unit's quarry (mark, prey, victim …) is destroyed, select a new one": the card's words say if there is one. */
function newQuarry(s: GameState, f: UnitState) {
  const def = f.abilities.some((a) => /(quarry|mark|prey|foe|victim|hunted unit) is destroyed, (you can )?select (a|one) /i.test(a.text)) && actsOfUnit(s, f).find((d) => d.spec.do?.some((a) => a.setQuarry));
  if (def) askPick(s, { rule: def.name, player: f.owner, text: 'The one it hunted is destroyed: pick a new one', of: 'unit', ids: rankTargets(s, def).map((x) => x.id), by: f.id, acts: def.spec.do });
}

onModelKilled((s, u) => {
  if (alive(u).length) return;
  const p = other(u.owner);
  const P = s.players[p];
  const mine = boardUnits(s, p);
  const isMark = P.oathTarget === u.id;
  for (const f of mine) {
    const fl = unitFlags(s, f);
    if (isMark && fl.cpOnOathKill <= 6) { const r = d6(s); log(s, `${f.name}: focus of hatred destroyed, rolled ${r} (${fl.cpOnOathKill}+)${r >= fl.cpOnOathKill ? ' → +1CP' : ''}`, 'roll', p); if (r >= fl.cpOnOathKill && gainCp(s, p, 1)) notifyAbilityCpGain(s, p, 1, f.name); }
    if (fl.cpOnKillNear && unitDistance(f, u) <= fl.cpOnKillNear.range + 1e-6) { const r = d6(s); log(s, `${f.name}: enemy unit destroyed nearby, rolled ${r} (${fl.cpOnKillNear.on}+)${r >= fl.cpOnKillNear.on ? ' → +1CP' : ''}`, 'roll', p); if (r >= fl.cpOnKillNear.on && gainCp(s, p, 1)) notifyAbilityCpGain(s, p, 1, f.name); }
  }
  for (const f of s.units) if (f.owner === p && alive(f).length && f.quarry === u.id) newQuarry(s, f);
  if (isMark) {
    const hunter = mine.find((f) => unitFlags(s, f).retargetOath && (f.used ??= {}).retarget !== String(s.round));
    const seen = hunter ? boardUnits(s, u.owner).filter((e) => alive(hunter).some((m) => unitVisibleTo(s, m, e))).sort((a, b) => unitDistance(hunter, a) - unitDistance(hunter, b)) : [];
    askPick(s, { rule: 'Weaponised Hatred', player: p, text: 'Your new Vendetta target', of: 'unit', ids: seen.map((e) => e.id), by: hunter?.id });
  }
});

// World Eaters: Bloodshed points (Icon of Khorne) and Blood Tithe points (Khorne Daemonkin) when a unit is wiped out
onModelKilled((s, u, m, killerId) => {
  // Blood-forged Armour: the bearer dying gives a Blood Tithe point
  if (u.enhancements.some((e) => e.name === 'Blood-forged Armour' && (e.model === m.source)) && activeRules(s, u.owner).includes('Khorne Daemonkin')) {
    s.players[u.owner].tithe = (s.players[u.owner].tithe ?? 0) + 1;
    log(s, 'Blood-forged Armour: +1 Blood Tithe point', 'info', u.owner);
  }
  if (alive(u).length || !killerId) return;
  const k = unitById(s, killerId);
  if (k.owner === u.owner) return;
  const P = s.players[k.owner];
  if (hasAb(k, 'Icon of Khorne')) {
    P.bloodshed = (P.bloodshed ?? 0) + 1;
    log(s, `${k.name}: Icon of Khorne → +1 Bloodshed point (${P.bloodshed})`, 'info', k.owner);
  }
  if (activeRules(s, k.owner).includes('Khorne Daemonkin') && k.factionKeywords.some((x) => x === 'WORLD EATERS' || x === 'BLOOD LEGIONS')) {
    // Blade of Endless Bloodshed: a melee kill always gives the point
    const sure = s.attack?.kind === 'fight' && k.enhancements.some((e) => e.name === 'Blade of Endless Bloodshed');
    const r = sure ? 6 : d6(s);
    if (r >= 3) P.tithe = (P.tithe ?? 0) + 1;
    log(s, `Blood Tithe: ${k.name} destroyed ${u.name}${sure ? '' : `, rolled ${r} (3+)`}${r >= 3 ? ` → +1 BTP (${P.tithe})` : ''}`, 'roll', k.owner);
  }
});

// Selfless Demise / Glut of Souls: counted while the attack runs, resolved when it is over
const deathMW = new Map<string, number>();
onModelKilled((s, u, m, killerId) => {
  const killer0 = killerId ? unitById(s, killerId) : undefined;
  if (s.attack && killer0 && killer0.owner !== u.owner) {
    (killer0.used ??= {}).killedModel = phaseKey(s);
    const on = unitFlags(s, u).deathRetaliate;
    if (on <= 6 && d6(s) >= on) deathMW.set(killer0.id, (deathMW.get(killer0.id) ?? 0) + 1);
    // Curse of the Walking Pox / Reverberating Summons: the dead come back
    const kf = unitFlags(s, killer0);
    if (kf.reviveOnKill && !m.keywords.includes('MONSTER') && !m.keywords.includes('VEHICLE')) {
      const back = killer0.models.find((x) => x.dead && x.source === 'Poxwalkers' && !x.isCharacter);
      if (back) { back.dead = false; back.wounds = back.profile.W; log(s, `Curse of the Walking Pox: a Poxwalker returns to ${killer0.name}`, 'info', killer0.owner); }
    }
    if (kf.summonsOnKill && /doomsday bell/i.test(s.attack.pools[s.attack.idx]?.weapon ?? '')) {
      const pb = boardUnits(s, killer0.owner).find((f) => f.sources.includes('Plaguebearers') && f.models.some((x) => x.dead) && unitDistance(f, killer0) <= 12 + 1e-6);
      const back = pb?.models.find((x) => x.dead);
      if (pb && back) { back.dead = false; back.wounds = back.profile.W; log(s, `Reverberating Summons: a Plaguebearer returns to ${pb.name}`, 'info', killer0.owner); }
    }
    const h = kf.healOnKill;
    const key = `glut:${phaseKey(s)}`;
    const used = Number((killer0.used ??= {})[key] ?? 0);
    if (h && used < h.max && d6(s) >= h.on) {
      const w = alive(killer0).filter((x) => x.wounds < x.profile.W).sort((a, b) => a.wounds - b.wounds)[0];
      if (w) { w.wounds += 1; killer0.used[key] = String(used + 1); log(s, `${killer0.name} regains 1 wound (a soul devoured)`, 'info', killer0.owner); }
    }
  }
});

onModelKilled((s, u, m, killerId) => {
  const at = s.attack;
  const melee = at?.kind === 'fight';
  const killer = killerId ? unitById(s, killerId) : undefined;
  // fights / shoots on death
  if (at && !at.free && killer && killer.owner !== u.owner) {
    const fod = fightOnDeathFor(s, u, m);
    if (fod.fight && melee && !u.fought && !(s.fight?.fought ?? []).includes(u.id)) {
      const r = d6(s);
      const ok = r >= fod.fight.on;
      log(s, `${fod.fight.label}: ${m.name} rolled ${r} (${fod.fight.on}+) → ${ok ? 'not removed yet: fights after the enemy has fought' : 'failed'}`, 'roll', u.owner);
      if (ok) (s.deathQueue ??= []).push({ unitId: u.id, modelIds: [m.id], targetId: killer.id, kind: 'fight', label: fod.fight.label });
    } else if (fod.shoot) {
      const r = d6(s);
      const ok = r >= fod.shoot.on;
      log(s, `${fod.shoot.label}: ${m.name} rolled ${r} (${fod.shoot.on}+) → ${ok ? 'shoots before being removed' : 'failed'}`, 'roll', u.owner);
      if (ok) {
        const q = (s.deathQueue ??= []).find((x) => x.unitId === u.id && x.kind === 'shoot' && x.targetId === killer.id);
        if (q) q.modelIds.push(m.id); else s.deathQueue.push({ unitId: u.id, modelIds: [m.id], targetId: killer.id, kind: 'shoot', label: fod.shoot.label });
      }
    }
  }
  const ctx: FireCtx = { killerId, deadModelId: m.id, melee };
  fire(s, 'onDeath', [u], ctx);
  // friendly models nearby react (Vengeance of the Omnissiah)
  for (const f of boardUnits(s, u.owner)) {
    if (f.id === u.id) continue;
    for (const def of actsOfUnit(s, f)) {
      if (def.spec.when !== 'friendlyDeath' || !def.spec.auto || !limitLeft(s, def) || !unitMatches(u, def.spec.deathUnits)) continue;
      if (def.spec.needUnitDestroyed && alive(u).length) continue;
      if (def.spec.oppShooting && !(s.phase === 'shooting' && f.owner !== s.active)) continue;
      if (!def.bearers.some((b) => baseDist(b, m) <= (def.spec.range ?? 12) + 1e-6)) continue;
      useAct(s, def, undefined, ctx);
    }
  }
});

onMortalWounds((s, u) => { fire(s, 'mortalTaken', [u]); });

/** End of a phase: mortal wounds that were promised for now (Warpmeld Sacrifice). */
function resolvePhaseMortals(s: GameState) {
  const list = s.phaseMortals ?? [];
  s.phaseMortals = [];
  for (const q of list) {
    const u = unitById(s, q.unitId);
    if (!onBoard(u)) continue;
    const per = /^perModel:(\d)$/.exec(q.expr);
    const n = per ? rollN(s, alive(u).length).filter((r) => r <= Number(per[1])).length : rollExpr(s, q.expr).total;
    log(s, `${q.label}: ${u.name} suffers ${n} mortal wounds at the end of the phase`, 'roll', u.owner);
    applyMortalWounds(s, u, n, q.label);
  }
}

/** End of a phase: models that roll to come back (Armour of Fate). */
export function resolveRevivals(s: GameState) {
  resolvePhaseMortals(s);
  for (const sp of s.spawns ?? []) {
    const tpl = s.players[sp.owner].spawnTemplate;
    if (!tpl) continue;
    const u: UnitState = structuredClone(tpl);
    u.id = `spawn${s.units.length}`;
    u.models.forEach((m, i) => { m.id = `${u.id}-m${i}`; });
    s.units.push(u);
    if (!setBackUp(s, u, u.models[0], sp)) { s.units.pop(); log(s, `${sp.label}: no room for the Chaos Spawn`, 'info', sp.owner); continue; }
    u.status = 'board'; u.setUpTurn = s.turn;
    pushFx(s, { kind: 'place', unitId: u.id, owner: u.owner });
    log(s, `${sp.label}: a Tzeentch Chaos Spawn is set up`, 'info', sp.owner);
  }
  s.spawns = [];
  const list = s.revivals ?? [];
  if (!list.length) return;
  s.revivals = [];
  for (const r of list) {
    const u = unitById(s, r.unitId);
    const m = u.models.find((x) => x.id === r.modelId);
    if (!m || !m.dead) continue;
    if (r.ld) {
      const t = rollN(s, 2);
      log(s, `${r.label}: ${m.name} Leadership test [${t.join('+')}] = ${t[0] + t[1]} vs ${m.profile.Ld}+`, 'roll', u.owner);
      if (t[0] + t[1] < m.profile.Ld) continue;
    } else {
      const v = d6(s);
      log(s, `${r.label}: ${m.name} rolled ${v} (${r.on}+)`, 'roll', u.owner);
      if (v < r.on) continue;
    }
    m.dead = false;
    m.wounds = Math.min(m.profile.W, (r.woundsRoll ? rollExpr(s, r.woundsRoll).total : r.wounds) + (r.bonus ?? 0));
    // Divine Intervention: it comes back as a unit of its own (starting strength 1), not in the unit it led
    let home = u;
    if (r.own && u.models.length > 1) {
      home = structuredClone({ ...u, models: [] }) as UnitState;
      home.id = `${u.id}-r${s.turn}`; home.models = [m]; home.startingStrength = 1; home.sources = [m.source]; home.name = m.name; home.status = 'board';
      u.models = u.models.filter((x) => x !== m);
      s.units.push(home);
    }
    if (!setBackUp(s, home, m, { x: r.x, y: r.y })) { m.dead = true; m.wounds = 0; log(s, `${r.label}: no room to set it up`, 'info', u.owner); continue; }
    if (home.status === 'destroyed') { home.status = 'board'; s.destroyedByTurn = s.destroyedByTurn.filter((d) => d.unitId !== home.id); }
    pushFx(s, { kind: 'place', unitId: home.id, owner: u.owner });
    log(s, `${r.label}: ${m.name} returns with ${m.wounds} wounds!`, 'info', u.owner);
  }
}

/** Start-of-phase helper: automatic abilities of these units. */
export const fireFor = (s: GameState, trigger: Trigger, p: PlayerId | 'both', ctx: FireCtx = {}) =>
  fire(s, trigger, s.units.filter((u) => (p === 'both' || u.owner === p) && onBoard(u)), ctx);

/** Triggers that also cover units in Reserves / not yet deployed (start of the battle or battle round, Declare Battle Formations). */
export const fireAll = (s: GameState, trigger: Trigger, p: PlayerId | 'both') =>
  fire(s, trigger, s.units.filter((u) => (p === 'both' || u.owner === p) && u.status !== 'destroyed' && alive(u).length > 0));

// All Is Rot: each wound lost by an enemy unit engaged with that Plague Legions unit: 5+ = 1 mortal wound to it
onAttackFinished((s, at) => {
  const T = s.units.find((x) => x.id === at.targetId);
  if (!T) return;
  const lost = (at.woundsBefore ?? 0) - alive(T).reduce((a, m) => a + m.wounds, 0);
  if (lost <= 0) return;
  const rot = boardUnits(s, other(T.owner)).find((f) => (f.timed ?? []).some((t) => t.e.allIsRot) && alive(f).some((m) => alive(T).some((n) => baseDist(m, n) <= 1 + 1e-6)));
  if (!rot) return;
  const dice = rollN(s, lost);
  const n = dice.filter((v) => v >= 5).length;
  log(s, `All Is Rot: ${T.name} lost ${lost} wound(s) — rolled [${dice.join(' ')}] → ${rot.name} suffers ${n} mortal wound(s)`, 'roll', rot.owner);
  if (n) applyMortalWounds(s, rot, n, 'All Is Rot');
});
