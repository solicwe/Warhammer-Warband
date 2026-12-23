// Reads detachment stratagem text (WHEN / TARGET / EFFECT) so the game can offer them at the right time
// and apply the common effects automatically. Anything it cannot read is still usable: CP is spent and logged.
import acStrats from '../../data/stratagems/AC.json';
import orkStrats from '../../data/stratagems/ORK.json';
import smStrats from '../../data/stratagems/SM.json';
import tsStrats from '../../data/stratagems/TS.json';
import csmStrats from '../../data/stratagems/CSM.json';
import weStrats from '../../data/stratagems/WE.json';
import ecStrats from '../../data/stratagems/EC.json';
import dgStrats from '../../data/stratagems/DG.json';
import qiStrats from '../../data/stratagems/QI.json';
import qtStrats from '../../data/stratagems/QT.json';
import aoiStrats from '../../data/stratagems/AoI.json';
import amStrats from '../../data/stratagems/AM.json';
import tyrStrats from '../../data/stratagems/TYR.json';
import aeStrats from '../../data/stratagems/AE.json';
import asStrats from '../../data/stratagems/AS.json';
import admStrats from '../../data/stratagems/AdM.json';
import cdStrats from '../../data/stratagems/CD.json';
import druStrats from '../../data/stratagems/DRU.json';
import gcStrats from '../../data/stratagems/GC.json';
import gkStrats from '../../data/stratagems/GK.json';
import lovStrats from '../../data/stratagems/LoV.json';
import necStrats from '../../data/stratagems/NEC.json';
import tauStrats from '../../data/stratagems/TAU.json';
import { parseAbilityText } from './abilityText';
import { rollExpr, rollN } from '../engine/dice';
import { addModifier, emit, reactWorth, runStratSpecial, targetFilter } from '../engine/events';
import { askedActs, bestTarget, judgeAct, ldTest, runActions, runDeathQueue, shockTest, useAct, useActByKey, type Action } from './activations';
import { applyMortalWounds, buildShootPools, demiseOf, expectedDamage, onAttackFinished, onAttackStart, onModelKilled, onMortalWounds, shootingModes } from '../engine/attack';
import { addTimed, cond, effectsFor, lastEnemyAct, unitFlags, unitMatches, withRuleCache, type Effect } from './effects';
import { phaseOwners, PHASES, readLimit, readMoments, readNotWith, readSeveral, readTargetConds, readTargetKw, section, WHERE, type CardTarget, type Limit, type NamedUnit, type Several, type Side } from './stratagemCard';
import { afterReaction, autoCharge, setUnleashWrath, placeNear, shootNow, findPlacement, ingressUnit, canEmbarkIn, chargeTargetOptions, declareCharge, disembarkUnit, embarkedIn, validateDisembark } from '../engine/game';
import { baseDist, bodyAt, dist, gap, ptGap } from '../engine/geometry';
import { alive, boardUnits, canUseStratagem, phaseKey, engagedEnemies, lastStood, log, onBoard, other, setReactHook, MidStep, midKey, spendStratagem, stratCost, unitById, unitDistance, type ReactOn, heroFx, playsItself } from '../engine/state';
import type { BuffKind, GameState, Phase, PlayerId, Pt, ReactCtx, StratagemData, StratAsk, UnitState } from '../engine/types';
import { unitVisibleTo } from '../engine/visibility';

/** What a stratagem does, in terms the engine and the bot understand. Hand-written ones live in
 *  data/stratagems/<FACTION>.json (key: the stratagem NAME, or NAME@Detachment); the rest are read from the card. */
export interface StratRule {
  /** quick buffs the dice engine knows (hit+1, enemyAp-1, fnp5 …), put on the target unit */
  buffs?: BuffKind[];
  /** anything the ability effect engine can express (Effect in effects.ts), put on the target unit */
  effects?: Effect[];
  /** one-off actions on the target unit, in the abilities' format (Action in activations.ts):
   *  { "move": "D6" }, { "surge": "D6+1" }, { "mortals": "D3" }, { "heal": "3" }, { "reserves": true }, { "unshock": true } … */
  do?: Action[];
  /** how long: end of the phase (default), end of the turn, or until your next Command phase */
  until?: 'phase' | 'turn' | 'nextCommand';
  /** when the bot considers it: before one of its units attacks, when one is attacked, or never */
  bot?: 'attack' | 'defend' | 'never';
  status?: 'auto' | 'partial' | 'manual';
  /** what the player still does by hand */
  note?: string;
  /** "Select either …": the player picks one option; its buffs / effects / actions are added to the rule's own */
  choice?: StratOption[];
  /** "Select one enemy unit …": the player picks an enemy unit; actions with on:"target" and `enemyEffects` go to it */
  enemy?: EnemyPick;
  /** timed effects put on the picked enemy unit(s) ("that enemy unit is pinned …") */
  enemyEffects?: Effect[];
  /** a mark put on the picked enemy unit (conditions `targetMarked:<mark>` read it: Devoted Duellists) */
  enemyMark?: string;
  /** the TARGET is a unit in Reserves (arriving by Deep Strike this phase), or one destroyed this phase */
  targetFrom?: 'reserves' | 'destroyed' | 'embarked';
  /** played on several units ("Up to two PHOBOS units"): read from the card (readSeveral); data only for what its words leave out */
  several?: Several;
  /** how long `enemyEffects` last (default: as `until`) */
  enemyUntil?: TimedUntil;
  /** the moment (or moments: "has shot or fought") the game offers it at by itself; read from the card unless the data names it */
  react?: ReactOn | ReactOn[];
  /** … and the moments only a person is asked at: the bot has a routine of its own there (BOT_OWN) */
  askAt?: ReactOn[];
  /** what the own TARGET unit must satisfy (conditions of effects.ts cond(); "…Last" ones look at the enemy unit that just acted);
   *  added to what the card's words already say (readTargetConds) */
  unitIf?: string[];
  /** things only the stratagem engine can do: shoot back, charge now, embark, disembark, move the wreck */
  special?: Special[];
  /** the target is within X" of the unit the moment is about: one that was destroyed (RECLAIM BIOMASS), or that destroyed something
   *  (MORTIS PROTOCOLS: that unit itself will do) */
  nearCtx?: number;
  /** keywords of the unit the moment is about, when that is not the target ("a DESTROYER CULT unit destroys …") */
  ctxKw?: string[];
  anyUnit?: boolean; // a reaction any qualifying unit can make, not only the unit the moment is about (EMP Grenades)
  /** FAIL-SAFE DETONATOR: when the model has no Deadly Demise, each unit within `range` takes `expr` mortal wounds on `on`+ */
  noDemise?: { range: number; on: number; expr: string };
  /** a mark on the unit's timed effects (faction code reads it: VOX-RELAY) */
  mark?: string;
  /** the effects go to the CHARACTER models of the unit only; `addWounds`: +X to their Wounds for the rest of the battle (Eye of the Gods) */
  characterOnly?: boolean;
  addWounds?: number;
  /** "You can only use this Stratagem once per turn / battle round / battle" */
  limit?: Limit;
  /** … counted for each unit or model it is used on ("you cannot target the same unit …") */
  limitPer?: 'unit' | 'model';
  /** other stratagems that rule this one out for the same unit in the same phase */
  notWith?: string[];
  /** a faction module uses it by itself at its moment (cult.ts: Cult Ambush markers); never offered as a button */
  code?: boolean;
  /** the TARGET keywords, when the card's wording can't be read ("INFANTRY or MOUNTED") */
  targetKw?: string[];
  /** what must have been destroyed (default: a whole unit): a unit with these keywords (Bloody Example: CHARACTER), or `model`: one model
   *  with them is enough (A WORTHY SKULL); `halved`: a unit brought Below Half-strength counts too (MURDEROUS REANIMATION) */
  killed?: { unit?: string | true; model?: string; halved?: boolean };
  /** reaction to a model's death: the destroyed model must have this keyword (Refusal to Yield: ANCIENT) */
  ctxModel?: string;
  /** … and must not have this keyword (Gift of Change: excluding MONSTER) */
  ctxModelNot?: string;
  /** the bot (only) uses it when these conditions hold on the unit (a person may use it any time) */
  botIf?: string[];
  /** reactions: when the bot uses it (default never) */
  botReact?: 'always' | 'shoot' | 'charge' | 'never';
}

type TimedUntil = 'phase' | 'turn' | 'nextCommand' | 'nextTurnStart' | 'battle';
export type Special = 'deathStrike' | 'maleficSurge' | 'reserveAgain' | 'spawnAtDeath' | 'blessingOne' | 'summonNear' | 'disembarkSurge' | 'shootAt' | 'charge' | 'chargeCap6' | 'chargeWithCallidusWound' | 'embark' | 'embarkEmpty' | 'embarkHeavy' | 'disembarkShoot' | 'disembarkNear6' | 'wreckMove' | 'moveEndDzOrObjective' | 'moveEndObjective' | 'shootAtSnap' | 'raisePledge' | 'putrid' | 'attachNear' | 'mireslick' | 'regimental';

export interface StratOption {
  label: string; buffs?: BuffKind[]; effects?: Effect[]; do?: Action[]; enemyEffects?: Effect[];
  /** only offered when these conditions hold on the target unit */
  if?: string[];
  /** a mark on the timed effects (e.g. "doctrine:tactical" for rules that ask which doctrine a unit is under) */
  mark?: string;
  /** Red Thirst: the unit becomes Battle-shocked */
  shock?: boolean;
  /** this option costs this many CP more (Hulking Brutes: +1CP for -1 to every wound roll) */
  cpExtra?: number;
  /** this option takes several units ("you can spend 2YP and target up to two HERNKYN units"); `once`: done one time, not for each of them */
  several?: Several; once?: Action[]; special?: Special[];
}
export interface EnemyPick {
  range?: number; engaged?: boolean; visible?: boolean; kw?: string[]; notKw?: string[];
  /** a unit it can attack now: in range and sight of a ranged weapon, or engaged with it in the Fight phase */
  canHit?: boolean;
  /** a card played on several units: each of them must be able to pick it (true), or only in the Fight phase */
  each?: true | 'fight';
  /** within X" of a friendly unit with these keywords (Defect Scrutiny) */
  nearOurs?: { range: number; units: string[] };
  /** every enemy unit that fits, nothing to pick */
  all?: boolean;
  /** the enemy unit that just attacked / charged / moved (the last one to act this phase) */
  lastActor?: boolean;
  /** the enemy unit the reaction is about (reaction context: it just failed a Battle-shock test) */
  ctxUnit?: boolean;
  /** the enemy unit that destroyed ours (reaction context) */
  killer?: boolean;
  /** only units this unit hit this phase (optionally: with a weapon whose name matches) */
  hitBy?: boolean | string;
  /** only the enemy unit that inflicted mortal wounds on this unit this phase (HEXWROUGHT REPRISAL) */
  mwFrom?: boolean;
  /** only an enemy unit that Fell Back this turn */
  fellBack?: boolean;
  /** only an enemy unit within Contagion Range of this unit (Aggravus Spasms) */
  contagion?: boolean;
  /** only a Battle-shocked enemy unit (Pterrorshades) */
  shocked?: boolean;
  /** only an enemy unit this unit moved over in its last Normal move (Crushed Like Vermin) */
  movedOver?: boolean;
}

const BOOKS: Record<string, Record<string, StratRule>> = {
  SM: (smStrats as unknown as { rules: Record<string, StratRule> }).rules,
  AC: (acStrats as unknown as { rules: Record<string, StratRule> }).rules,
  ORK: (orkStrats as unknown as { rules: Record<string, StratRule> }).rules,
  TS: (tsStrats as unknown as { rules: Record<string, StratRule> }).rules,
  CSM: (csmStrats as unknown as { rules: Record<string, StratRule> }).rules,
  WE: (weStrats as unknown as { rules: Record<string, StratRule> }).rules,
  EC: (ecStrats as unknown as { rules: Record<string, StratRule> }).rules,
  DG: (dgStrats as unknown as { rules: Record<string, StratRule> }).rules,
  QI: (qiStrats as unknown as { rules: Record<string, StratRule> }).rules,
  QT: (qtStrats as unknown as { rules: Record<string, StratRule> }).rules,
  AoI: (aoiStrats as unknown as { rules: Record<string, StratRule> }).rules,
  AM: (amStrats as unknown as { rules: Record<string, StratRule> }).rules,
  TYR: (tyrStrats as unknown as { rules: Record<string, StratRule> }).rules,
  AE: (aeStrats as unknown as { rules: Record<string, StratRule> }).rules,
  AS: (asStrats as unknown as { rules: Record<string, StratRule> }).rules,
  AdM: (admStrats as unknown as { rules: Record<string, StratRule> }).rules,
  CD: (cdStrats as unknown as { rules: Record<string, StratRule> }).rules,
  DRU: (druStrats as unknown as { rules: Record<string, StratRule> }).rules,
  GC: (gcStrats as unknown as { rules: Record<string, StratRule> }).rules,
  GK: (gkStrats as unknown as { rules: Record<string, StratRule> }).rules,
  LoV: (lovStrats as unknown as { rules: Record<string, StratRule> }).rules,
  NEC: (necStrats as unknown as { rules: Record<string, StratRule> }).rules,
  TAU: (tauStrats as unknown as { rules: Record<string, StratRule> }).rules,
};

const OFFENCE_BUFFS: BuffKind[] = ['hit+1', 'wound+1', 'rerollHits', 'rerollHits1', 'rerollWounds', 'rerollWounds1', 'ap+1', 'lethal', 'sustained1', 'devastating', 'ignoresCover'];
const DEFENCE_BUFFS: BuffKind[] = ['enemyHit-1', 'enemyWound-1', 'enemyAp-1', 'damage-1', 'fnp4', 'fnp5', 'fnp6', 'cover', 'save+1'];

/** Is a rule's effect about its own attacks, about being attacked, or neither? */
function botUseOf(r0: StratRule): StratRule['bot'] {
  const r = { ...r0, effects: [...(r0.effects ?? []), ...(r0.choice ?? []).flatMap((o) => o.effects ?? [])], buffs: [...(r0.buffs ?? []), ...(r0.choice ?? []).flatMap((o) => o.buffs ?? [])] };
  const fx = r.effects;
  if ((r.buffs ?? []).some((k) => OFFENCE_BUFFS.includes(k)) || fx.some((e) => e.hit || e.wound || e.ap || e.strength || e.attacks || e.damage || e.reroll || e.abilities?.length || e.critHitOn)) return 'attack';
  if ((r.buffs ?? []).some((k) => DEFENCE_BUFFS.includes(k)) || fx.some((e) => e.defend)) return 'defend';
  return 'never';
}

/** "a CHARACTER unit", "a unit within 9"", "that unit" … after "attacks that target" → conditions, or null. */
function targetIf(t?: string): string[] | null {
  if (!t) return [];
  const x = t.trim().replace(/^(?:an? |that |the )/, '');
  if (/^(?:enemy )?unit$/.test(x)) return [];
  if (/^character unit$/.test(x)) return ['targetCharacter'];
  if (/^(?:monster or vehicle|vehicle or monster) unit$/.test(x)) return ['targetMV'];
  if (/^(?:monster|vehicle|infantry|psyker|fly) unit$/.test(x)) return [x === 'infantry unit' ? 'targetInfantry' : `targetKw:${x.split(' ')[0].toUpperCase()}`];
  if (/^battle-shocked unit$/.test(x)) return ['targetBattleShocked'];
  let m: RegExpExecArray | null;
  if ((m = /^unit within (\d+)"$/.exec(x))) return [`within:${m[1]}`];
  if ((m = /^unit (?:that is )?more than (\d+)" away$/.exec(x))) return [`beyond:${m[1]}`];
  if (/^unit within range of (?:an |one or more )?objective(?: markers?)?$/.test(x)) return ['targetOnObjective'];
  return null;
}

/** The 11th edition's short wording: "Your unit's melee attacks have [LANCE].", "Your unit has +2" M.",
 *  "Attacks that target your unit have -1 AP." … One sentence → effects, or null. */
function compactAction(c: string): Action[] | null {
  let m: RegExpExecArray | null;
  const dist = (x: string) => x.toUpperCase().replace(/"$/, '');
  if ((m = /^your unit can (?:immediately )?make a normal move of up to (d6|d3\+\d|\d+)"?$/.exec(c))) return [{ move: dist(m[1]) }];
  if ((m = /^your unit can (?:immediately )?make a surge move of up to (d6\+\d|d6|d3\+\d|\d+)"?$/.exec(c))) return [{ surge: dist(m[1]) }];
  if ((m = /^your unit suffers (d3|d6|\d+) mortal wounds?$/.exec(c))) return [{ mortals: m[1].toUpperCase() }];
  if ((m = /^your unit heals (d3\+\d|d3|\d+) wounds?$/.exec(c))) return [{ heal: m[1].toUpperCase() }];
  if (/^(?:remove your unit from the battlefield and )?place (?:your unit|it) (?:in|into) strategic reserves$/.test(c)) return [{ reserves: true }];
  if (/^your unit is no longer battle-shocked$/.test(c)) return [{ unshock: true }];
  return null;
}

function compactSentence(c: string): Effect[] | null {
  let m: RegExpExecArray | null;
  const kind = (w?: string) => (w ? { attack: w.trim() as 'ranged' | 'melee' } : {});
  // "your unit's ranged attacks (that target …) have [LETHAL HITS] / +1 S / +1 A and S / +1 AP"
  if ((m = /^your unit's (ranged |melee )?attacks(?: that target (.+?))? have:? (?:• )?(.+)$/.exec(c))) {
    const iff = targetIf(m[2]);
    if (iff === null) return null;
    const what = m[3].replace(/\s*• or:.*$/, '').replace(/\.$/, '').trim();
    const e: Effect = { ...kind(m[1]), ...(iff.length ? { if: iff } : {}) };
    const tags = [...what.matchAll(/\[([^\]]+)\]/g)].map((x) => x[1].toLowerCase());
    if (tags.length && /^(?:\[[^\]]+\](?:,| and| or)?\s*)+$/.test(what)) return [{ ...e, abilities: tags }];
    let k: RegExpExecArray | null;
    if ((k = /^\+(\d) (a|s|ap|d)(?: and (a|s|ap))?$/.exec(what))) {
      const key = (w: string) => (w === 'a' ? 'attacks' : w === 's' ? 'strength' : w === 'ap' ? 'ap' : 'damage');
      return [{ ...e, [key(k[2])]: Number(k[1]), ...(k[3] ? { [key(k[3])]: Number(k[1]) } : {}) }];
    }
    return null;
  }
  // "your unit's attacks (that target …) can (re-roll:) • re-roll hit rolls of 1" / "can re-roll wound rolls of 1"
  if ((m = /^your unit's (ranged |melee )?attacks(?: that target (.+?))? can(?: re-roll)?:? (?:• )?(?:can )?re-roll (hit|wound) rolls(?: of 1)?/.exec(c))) {
    const iff = targetIf(m[2]);
    if (iff === null) return null;
    const ones = / of 1/.test(c.slice(m.index, m.index + m[0].length + 6));
    return [{ ...kind(m[1]), reroll: m[3] === 'hit' ? (ones ? 'hits1' : 'hits') : (ones ? 'wounds1' : 'wounds'), ...(iff.length ? { if: iff } : {}) }];
  }
  if ((m = /^your unit has feel no pain (\d)\+( against mortal wounds)?$/.exec(c))) return [{ defend: { fnp: Number(m[1]), ...(m[2] ? { fnpVs: 'mortal' } : {}) } }];
  if ((m = /^your unit has (\d)\+ (?:insv|invulnerable save)$/.exec(c))) return [{ defend: { inv: Number(m[1]) } }];
  if (/^your unit has mobile$/.test(c)) return [{ mobile: true }];
  if (/^your unit has stealth$/.test(c)) return [{ stealth: true }];
  if (/^your unit is riled up(?: until .+)?$/.test(c)) return [{ riled: true }];
  if ((m = /^your unit has \+(\d)" m$/.exec(c))) return [{ move: Number(m[1]) }];
  if ((m = /^your unit has \+(\d) to (advance|charge) rolls$/.exec(c))) return [{ [m[2] === 'advance' ? 'advanceBonus' : 'chargeBonus']: Number(m[1]) }];
  if ((m = /^your unit has \+(\d) (t|oc)(?: until the end of the turn)?$/.exec(c))) return [{ [m[2] === 't' ? 'toughness' : 'oc']: Number(m[1]) }];
  if ((m = /^your unit can re-roll (charge|advance) rolls$/.exec(c))) return [{ [m[1] === 'charge' ? 'rerollCharge' : 'rerollAdvance']: true }];
  // attacks against the unit
  if ((m = /^(ranged |melee )?attacks that target your unit(?: with a s greater than your unit's t)? have -1 (ap|to wound rolls?|to hit rolls?|d)(?: until .+)?$/.exec(c))) {
    const stronger = / with a s greater than/.test(c);
    const d = m[2] === 'ap' ? { ap: 1 } : m[2] === 'd' ? { damage: -1 } : /hit/.test(m[2]) ? { hit: -1 } : stronger ? { woundIfStronger: -1 } : { wound: -1 };
    return [{ defend: { ...d, ...(m[1] ? { vs: m[1].trim() as 'ranged' | 'melee' } : {}) } }];
  }
  return null;
}

/** All sentences of the effect in the short wording, or null when one of them isn't understood. */
function compactEffects(t: string): { effects: Effect[]; acts: Action[] } | null {
  const sents = t.split(/(?<=\.)\s+(?!•)/).map((x) => x.replace(/\.$/, '').trim()).filter((x) => x.length > 3);
  const effects: Effect[] = [];
  const acts: Action[] = [];
  for (const sn of sents) {
    const fx = compactSentence(sn);
    const ac = fx ? null : compactAction(sn);
    if (!fx && !ac) return null;
    effects.push(...(fx ?? []));
    acts.push(...(ac ?? []));
  }
  return effects.length || acts.length ? { effects, acts } : null;
}

const readMemo = new Map<string, StratRule>();

/** Read a stratagem from its card: the quick-buff patterns, then the EFFECT sentences through the ability reader. */
function readStratagem(st: StratagemData): StratRule {
  const key = `${st.name}\n${st.text}`;
  const hit = readMemo.get(key);
  if (hit) return hit;
  const plan = planStratagem(st);
  let t = section(st.text, 'EFFECT').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
  const until: StratRule['until'] = /^until the end of the turn/.test(t) ? 'turn' : /^until the start of your next command phase/.test(t) ? 'nextCommand' : 'phase';
  t = t.replace(/^until (?:the end of the (?:phase|turn)|the attacking unit has finished making its attacks|the start of your next command phase), /, '');
  const compact = plan.target === 'own' && t ? compactEffects(t) : null;
  t = t.replace(/\byour unit\b/g, 'this unit').replace(/\bthat unit of yours\b/g, 'this unit');
  const parsed = plan.target === 'own' && t && !compact ? parseAbilityText(st.name, t) : undefined;
  const effects = compact?.effects.length ? compact.effects : parsed?.effects?.length ? parsed.effects : undefined;
  let r: StratRule;
  if (compact) r = { ...(compact.effects.length ? { effects: compact.effects } : {}), ...(compact.acts.length ? { do: compact.acts } : {}), until, status: 'auto' };
  else if (plan.full) r = { buffs: plan.effects, until, status: 'auto' };
  else if (effects && parsed!.status !== 'partial') r = { effects, until, status: 'auto' };
  else if (plan.effects.length) r = { buffs: plan.effects, until, status: 'partial', note: 'The app applies what it can read; do the rest as written' };
  else if (effects) r = { effects, until, status: 'partial', note: 'The app applies what it can read; do the rest as written' };
  else r = { status: 'manual', note: 'Resolve it as written' };
  r.bot = botUseOf(r);
  readMemo.set(key, r);
  return r;
}

/** The detachment a player's stratagem comes from. */
export const stratDetachment = (s: GameState, p: PlayerId, st: StratagemData) => s.players[p].detachments.find((d) => d.stratagems.some((x) => x.id === st.id))?.name;

/** The starts and ends of phases, where the bot weighs all its cards by itself, for both players (botUtility) … */
const BOT_WEIGHS = new Set<ReactOn>(['enemyCommandStart', 'enemyMovementStart', 'enemyShootingStart', 'enemyFightStart', 'anyPhaseEnd']);
/** … and the moments of an attack it has a routine for (botStrats, botPlus), unless the data says how it answers the question (`botReact`). */
const BOT_OWN = new Set<ReactOn>(['targeted', 'ownMortal', 'ownAttacked']);
const ruleMemo = new Map<string, StratRule>();

/** What this stratagem does: the faction's hand-written book first, else read from the card. When it is offered, what its target must
 *  have gone through and how often it may be used come from the card's own words either way (stratagemCard.ts). */
export function stratRule(st: StratagemData, factionId?: string, detachment?: string): StratRule {
  const key = `${factionId}\n${detachment}\n${st.name}\n${st.text}`;
  const hit = ruleMemo.get(key);
  if (hit) return hit;
  const base = bookRule(st, factionId, detachment), on = base.react ? [base.react].flat() : readMoments(st);
  const own = on.filter((x) => BOT_WEIGHS.has(x) || (BOT_OWN.has(x) && !base.botReact)), both = on.filter((x) => !own.includes(x));
  const rule: StratRule = { ...readLimit(st), notWith: readNotWith(st), several: readSeveral(st), ...base, react: both.length ? both : undefined, askAt: own.length ? own : undefined, unitIf: [...new Set([...readTargetConds(st, on), ...(base.unitIf ?? [])])] };
  // an entry marked 'never' still gets the attack / defend use its effects call for (the bot measures whether it pays), unless it is asked at its moment
  if (!base.bot || (base.bot === 'never' && !both.length)) rule.bot = botUseOf(base);
  if (onlyMoves(rule, st)) rule.unitIf = [...new Set(['!engaged', ...rule.unitIf!])];
  ruleMemo.set(key, rule);
  return rule;
}

function bookRule(st: StratagemData, factionId?: string, detachment?: string): StratRule {
  const book = factionId ? BOOKS[factionId] : undefined;
  const norm = (s: string) => s.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[’‘]/g, "'");
  const det = detachment ? norm(detachment) : undefined;
  const name = norm(st.name);
  const own = book?.[`${st.name}@${detachment}`] ?? book?.[st.name] ?? (det ? book?.[`${name}@${det}`] : undefined) ?? book?.[name];
  if (!own) return readStratagem(st);
  // an entry that only corrects the target or the moment: what the card does is still read from it
  return { status: 'auto', ...(DOES.some((k) => own[k] !== undefined) ? {} : readStratagem(st)), ...own };
}

/** The parts of a rule that make something happen. */
export const DOES = ['buffs', 'effects', 'do', 'choice', 'enemy', 'enemyEffects', 'enemyMark', 'special', 'mark', 'code', 'addWounds', 'noDemise', 'note', 'status'] as const satisfies (keyof StratRule)[];

export const stratRuleFor = (s: GameState, p: PlayerId, st: StratagemData) => stratRule(st, s.players[p].factionId, stratDetachment(s, p, st));

export interface StratagemPlan {
  phases: Phase[] | 'any';
  turn: Side;
  /** whose phase each named one must be ("Your opponent's Shooting phase or the Fight phase") */
  owners: Partial<Record<Phase, Side>>;
  target: 'own' | 'enemy' | 'none';
  effects: BuffKind[];
  until: 'phase' | 'turn';
  /** true when every sentence of the effect was understood */
  full: boolean;
}

const OFFENSE: [RegExp, BuffKind][] = [
  [/add 1 to the hit roll/, 'hit+1'],
  [/add 1 to the wound roll/, 'wound+1'],
  [/re-roll a hit roll of 1/, 'rerollHits1'],
  [/re-roll the hit roll/, 'rerollHits'],
  [/re-roll a wound roll of 1/, 'rerollWounds1'],
  [/re-roll the wound roll/, 'rerollWounds'],
  [/improve the armour penetration characteristic of (?:that|those|the) (?:attack|weapon)s? by 1/, 'ap+1'],
  [/\[lethal hits\]/, 'lethal'],
  [/\[sustained hits 1\]/, 'sustained1'],
  [/\[devastating wounds\]/, 'devastating'],
  [/\[ignores cover\]/, 'ignoresCover'],
  // 2026 Codex wording ("Your unit's attacks have +1 to hit rolls", "can re-roll wound rolls of 1")
  [/attacks (?:have|get) \+1 to hit rolls/, 'hit+1'],
  [/attacks (?:have|get) \+1 to wound rolls/, 'wound+1'],
  [/re-roll hit rolls of 1/, 'rerollHits1'],
  [/re-roll hit rolls(?! of)/, 'rerollHits'],
  [/re-roll wound rolls of 1/, 'rerollWounds1'],
  [/re-roll wound rolls(?! of)/, 'rerollWounds'],
  [/attacks have \+1 ap/, 'ap+1'],
];
const DEFENSE: [RegExp, BuffKind][] = [
  [/subtract 1 from the hit roll/, 'enemyHit-1'],
  [/subtract 1 from the wound roll/, 'enemyWound-1'],
  [/worsen the armour penetration characteristic of (?:that|the) attack by 1/, 'enemyAp-1'],
  [/subtract 1 from the damage characteristic/, 'damage-1'],
  [/feel no pain 4\+/, 'fnp4'],
  [/feel no pain 5\+/, 'fnp5'],
  [/feel no pain 6\+/, 'fnp6'],
  [/benefit of cover/, 'cover'],
  [/add 1 to the armour saving throw|improve the save characteristic .* by 1/, 'save+1'],
  [/target your unit have -1 ap/, 'enemyAp-1'],
  [/target your unit have -1 d\b/, 'damage-1'],
  [/target your unit have -1 to hit rolls/, 'enemyHit-1'],
  [/target your unit have -1 to wound rolls/, 'enemyWound-1'],
];
const OTHER: [RegExp, BuffKind][] = [
  [/fights first/, 'fightsFirst'],
  [/add 1 to (?:advance and charge rolls|the advance and charge rolls)/, 'advanceCharge+1'],
];

export const EFFECT_LABEL: Partial<Record<BuffKind, string>> = {
  'hit+1': '+1 Hit', 'wound+1': '+1 Wound', rerollHits1: 'Re-roll Hit 1', rerollHits: 'Re-roll Hits', rerollWounds1: 'Re-roll Wound 1', rerollWounds: 'Re-roll Wounds',
  'ap+1': 'AP +1', lethal: 'Lethal Hits', sustained1: 'Sustained Hits 1', devastating: 'Devastating Wounds', ignoresCover: 'Ignores Cover',
  'enemyHit-1': 'enemy −1 to Hit', 'enemyWound-1': 'enemy −1 to Wound', 'enemyAp-1': 'enemy −1 AP', 'damage-1': '−1 Damage', fnp4: 'FNP 4+', fnp5: 'FNP 5+', fnp6: 'FNP 6+',
  cover: 'Benefit of Cover', 'save+1': '+1 Save', fightsFirst: 'Fights First', 'advanceCharge+1': '+1 Advance/Charge',
};

export function planStratagem(st: StratagemData): StratagemPlan {
  const owners = phaseOwners(st), named = PHASES.filter((p) => owners[p]);
  const phases: Phase[] | 'any' = named.length ? named : /any phase/i.test(st.phase) ? 'any' : PHASES.filter((p) => st.phase.toLowerCase().includes(p));
  const tt = st.turn.toLowerCase();
  const turn: Side = /any of your phases/i.test(st.text) || tt.startsWith('your') ? 'your' : tt.startsWith('opponent') ? 'opponent' : 'either';
  const tgt = section(st.text, 'TARGET').toLowerCase();
  const target = /from your army/.test(tgt) ? 'own' : /enemy unit/.test(tgt) ? 'enemy' : tgt ? 'own' : 'none';
  const eff = section(st.text, 'EFFECT').toLowerCase().replace(/’/g, "'");
  const effects: BuffKind[] = [];
  for (const [re, k] of [...OFFENSE, ...DEFENSE, ...OTHER]) if (re.test(eff) && !effects.includes(k)) effects.push(k);
  // "re-roll the hit roll" also matches inside "re-roll a hit roll of 1" phrasing variants; keep the stronger one only
  if (effects.includes('rerollHits') && effects.includes('rerollHits1')) effects.splice(effects.indexOf('rerollHits1'), 1);
  if (effects.includes('rerollWounds') && effects.includes('rerollWounds1')) effects.splice(effects.indexOf('rerollWounds1'), 1);
  const until = /end of the turn|start of your next/.test(eff) ? 'turn' : 'phase';
  const sentences = eff.split(/(?<=\.)\s+/).filter((x) => x.length > 3);
  const full = effects.length > 0 && sentences.length <= 2 && !/select|instead|mortal wound|d6|roll one|set up|move/.test(eff);
  return { phases, turn, owners, target, effects, until, full };
}

const wordMemo = new Map<string, string[]>();
/** "Thunderwolf Cavalry" as words to compare: capitals, and no plural S ("JUMP PACKS" is the keyword JUMP PACK). */
const wordsOf = (x: string) => {
  let w = wordMemo.get(x);
  if (!w) wordMemo.set(x, w = x.toUpperCase().replace(/[’`]/g, "'").replace(/[^\p{Lu}0-9' ]+/gu, ' ').replace(/S\b/g, '').split(/\s+/).filter(Boolean));
  return w;
};

/** "Thousand Sons Psyker": every word belongs to one of the unit's keywords ("THOUSAND SONS", "PSYKER"), together covering the phrase. */
function phraseCovered(phrase: string, kws: string[]): boolean {
  const words = wordsOf(phrase), keys = kws.map(wordsOf);
  const covers = (i: number): boolean => i >= words.length || keys.some((k) => k.length > 0 && k.length <= words.length - i && k.every((w, j) => words[i + j] === w) && covers(i + k.length));
  return words.length > 0 && covers(0);
}

const fitsName = (n: NamedUnit, kws: string[]) => (!n.any.length || n.any.some((x) => phraseCovered(x, kws))) && !n.not.some((x) => phraseCovered(x, kws));
const cardKws = (u: UnitState) => [...u.keywords, ...u.factionKeywords, ...(u.sources ?? [u.name])];
const targetMemo = new Map<string, CardTarget>();
/** Does the unit (or, for a card played on a model, that model) have the keywords the TARGET line asks for? */
export function stratTargetOk(st: StratagemData, u: UnitState, modelId?: string): boolean {
  let t = targetMemo.get(st.text);
  if (!t) targetMemo.set(st.text, t = readTargetKw(st));
  const m = t.model && modelId ? u.models.find((x) => x.id === modelId) : undefined;
  const kws = m ? [...m.keywords, ...u.factionKeywords, m.source] : cardKws(u);
  if (kws.includes('EXPLOSIVES')) kws.push('GRENADES'); // (one keyword, two names in the books)
  return t.all.every((ways) => ways.some((w) => fitsName(w, kws)));
}

/** Units a stratagem can be used on: on the battlefield, or (for some) in Reserves / just destroyed. */
export function stratCandidates(s: GameState, p: PlayerId, st: StratagemData, ctx: ReactCtx = {}): UnitState[] {
  const rule = stratRuleFor(s, p, st);
  if (rule.targetFrom === 'destroyed') return ctx.unitId ? [unitById(s, ctx.unitId)].filter((u) => u.owner === p) : [];
  if (rule.targetFrom === 'reserves') return s.units.filter((u) => u.owner === p && u.status === 'reserves');
  if (rule.targetFrom === 'embarked') return s.units.filter((u) => u.owner === p && u.status === 'embarked');
  return boardUnits(s, p);
}

/** A unit it can attack now. Sight is asked first (it is remembered; the dice pools are not). */
function canHit(s: GameState, u: UnitState, e: UnitState): boolean {
  if (s.phase === 'fight') return engagedEnemies(s, u).some((x) => x.id === e.id);
  const [mode, more] = shootingModes(s, u);
  const reach = 12 + Math.max(0, ...alive(u).flatMap((m) => m.weapons.map((w) => Number(w.profiles[0].range) || 0))); // (12": more than any ability adds)
  return !!mode && unitDistance(u, e) <= reach && (!!more || alive(u).some((m) => unitVisibleTo(s, m, e))) && [mode, ...(more ? [more] : [])].some((x) => buildShootPools(s, u.id, e.id, { mode: x }).pools.length > 0);
}

/** Enemy units the stratagem may pick for this own unit. `one`: the first that fits will do. */
export function stratEnemies(s: GameState, p: PlayerId, rule: StratRule, u: UnitState | undefined, ctx: ReactCtx = {}, one = false): UnitState[] {
  const q = rule.enemy;
  if (!q) return [];
  if (q.killer) return ctx.killerId ? [unitById(s, ctx.killerId)].filter(onBoard) : [];
  if (q.ctxUnit) return ctx.unitId ? [unitById(s, ctx.unitId)].filter((e) => onBoard(e) && e.owner !== p) : [];
  if (q.lastActor) { const L = lastEnemyAct(s, p); return L && onBoard(L.u) && !(q.fellBack && L.u.move !== 'fallback') && !q.notKw?.some((k) => L.u.keywords.includes(k)) ? [L.u] : []; }
  const fits = (e: UnitState) => {
    if (q.kw && !q.kw.some((k) => e.keywords.includes(k) || e.factionKeywords.includes(k))) return false;
    if (q.notKw && q.notKw.some((k) => e.keywords.includes(k))) return false;
    if (q.fellBack && e.move !== 'fallback') return false;
    if (q.mwFrom && !(u?.used?.mwTaken ?? '').endsWith(`|${e.id}`)) return false;
    if (q.shocked && !e.battleShocked) return false;
    if (!u || !onBoard(u)) return !(q.range || q.engaged || q.visible || q.hitBy);
    if (q.engaged && !engagedEnemies(s, u).some((x) => x.id === e.id)) return false;
    if (q.canHit && !canHit(s, u, e)) return false;
    if (q.nearOurs && !boardUnits(s, p).some((f) => unitMatches(f, q.nearOurs!.units) && unitDistance(f, e) <= q.nearOurs!.range + 1e-6)) return false;
    if (q.contagion && !targetFilter('contagion', s, u, e)) return false;
    if (q.movedOver && !(u.movedOver?.key === `${s.turn}:${s.phase}` && u.movedOver.ids.includes(e.id))) return false;
    if (q.range !== undefined && unitDistance(u, e) > q.range + 1e-6) return false;
    if (q.visible && !alive(u).some((m) => unitVisibleTo(s, m, e))) return false;
    if (q.hitBy) {
      const h = (ctx.unitId && unitById(s, ctx.unitId).owner === p ? unitById(s, ctx.unitId) : u).lastHits;
      if (!h || h.key !== `${s.turn}:${s.phase}` || !h.ids.includes(e.id)) return false;
      if (typeof q.hitBy === 'string' && !(h.byWeapon?.[e.id] ?? []).some((w) => new RegExp(q.hitBy as string, 'i').test(w))) return false;
    }
    return true;
  };
  const foes = boardUnits(s, other(p));
  if (one && q.canHit && u && foes.length > 1) foes.sort((a, b) => unitDistance(u, a) - unitDistance(u, b)); // (the closest is the likeliest)
  return one ? [foes.find(fits)].filter((e) => !!e) : foes.filter(fits);
}

/** … and for a group of units: what any of them may pick, or where the card says so ("visible to both") only what every one of them may. */
export function stratFoes(s: GameState, p: PlayerId, rule: StratRule, us: UnitState[], ctx: ReactCtx = {}): UnitState[] {
  const own = (us.length ? us : [undefined]).map((u) => stratEnemies(s, p, rule, u, ctx)), each = rule.enemy?.each;
  return each === true || (each && s.phase === 'fight') ? own[0].filter((e) => own.every((l) => l.includes(e))) : [...new Set(own.flat())];
}

/** Units that can be picked on top of `picked` (the card's own target first) for a card played on several, the most expensive first. */
export function stratJoin(s: GameState, p: PlayerId, st: StratagemData, rule: StratRule, picked: UnitState[], ctx: ReactCtx = {}, one = false): UnitState[] {
  const q = rule.several, u = picked[0];
  if (!q || !u || picked.length >= q.max || (q.lead && !u.keywords.includes(q.lead))) return [];
  const is = (x: UnitState, n: NamedUnit) => fitsName(n, cardKws(x)), [a, b] = q.of;
  const kind = (x: UnitState) => (q.within ? is(x, a) : b ? (is(u, a) && is(x, b)) || (is(u, b) && is(x, a)) : [...picked, x].every((y) => is(y, a)));
  const able = (x: UnitState) => (q.within ? !x.battleShocked && unitDistance(u, x) <= q.within + 1e-6 : !stratagemBlock(s, p, st, x, { ctx, joins: true }));
  const fits = (x: UnitState) => !picked.includes(x) && kind(x) && (q.if ?? []).every((c) => [...picked, x].every((y) => cond(c, { s, A: y, holder: y }))) && able(x)
    && (!rule.enemy?.each || stratFoes(s, p, rule, [...picked, x], ctx).length > 0);
  const pool = (q.within ? boardUnits(s, p) : stratCandidates(s, p, st, ctx)).sort((x, y) => y.pts - x.pts);
  return one ? [pool.find(fits)].filter((x) => !!x) : pool.filter(fits);
}

/** Every entry must hold (an entry may list alternatives with |, or exclude with a leading !). */
const targetKwOk = (s: GameState, kws: string[], u: UnitState) => kws.every((k) => cond(k.startsWith('!') ? `!kw:${k.slice(1)}` : `kw:${k}`, { s, A: u }));

// "each time a model in your unit makes an attack, it can only target that enemy unit" (Focused Fire)
addModifier('targetBlock', (s, A, T, kind) => {
  const how = kind === 'shoot' ? 'ranged' : 'melee';
  return kind !== 'charge' && effectsFor(s, A).some(({ e }) => e.onlyTargets && (e.attack ?? how) === how && !cond(e.onlyTargets, { s, A, T, holder: A }))
    ? `${A.name} can only attack the unit its Stratagem was used against` : null;
});

const LIMIT_TEXT: Record<Limit, string> = { turn: 'Once per turn', round: 'Once per battle round', battle: 'Once per battle' };
const limitKey = (st: StratagemData, rule: StratRule, u?: UnitState, ctx?: ReactCtx) => (rule.limitPer && u ? `${st.id}:${(rule.limitPer === 'model' && ctx?.modelId) || u.id}` : st.id);
function limitUsed(s: GameState, p: PlayerId, st: StratagemData, rule: StratRule, u?: UnitState, ctx?: ReactCtx): boolean {
  const last = rule.limit && s.players[p].stratLimits?.[limitKey(st, rule, u, ctx)];
  return last !== undefined && (rule.limit === 'battle' || last === (rule.limit === 'turn' ? s.turn : s.round));
}

/** "Only in your opponent's Shooting phase or the Fight phase" */
function timeText(plan: StratagemPlan): string {
  const name = (side: Side, ph: string) => `${side === 'your' ? 'your' : side === 'opponent' ? "your opponent's" : 'the'} ${ph}`;
  return `Only in ${plan.phases === 'any' || !plan.phases.length ? name(plan.turn, 'turn')
    : plan.phases.map((ph) => name(plan.owners[ph] ?? plan.turn, `${ph[0].toUpperCase()}${ph.slice(1)} phase`)).join(' or ')}`;
}

/** Why nobody can use it at this point of the battle: the phase, whose turn it is, or a limit already reached. */
function timingBlock(s: GameState, p: PlayerId, st: StratagemData, plan: StratagemPlan, rule: StratRule): string | null {
  if (s.phase === 'deploy' || s.phase === 'scouts' || s.phase === 'gameover') return 'The battle has not started';
  if (rule.code) return 'Used by itself when its moment comes';
  const side = plan.owners[s.phase] ?? plan.turn;
  if ((plan.phases !== 'any' && plan.phases.length && !plan.phases.includes(s.phase)) || side === (s.active === p ? 'opponent' : 'your')) return timeText(plan);
  return limitUsed(s, p, st, rule) ? LIMIT_TEXT[rule.limit!] : null;
}

/** Everything the card can do is one of these actions. */
const does = (r: StratRule, only: (a: Action) => unknown) => {
  const acts = [r, ...(r.choice ?? [])].flatMap((x) => x.do ?? []);
  return acts.length > 0 && acts.every(only) && ![r, ...(r.choice ?? [])].some((x) => x.effects?.length || x.buffs?.length || x.enemyEffects?.length) && !r.enemy && !r.targetFrom;
};
/** Nothing but putting models or wounds back: no use to a unit that has lost none. */
const onlyMends = (r: StratRule) => !r.special?.length && does(r, (a) => a.heal || a.revive || a.nec === 'reanimate');
/** Nothing but a Normal or surge move, which only an unengaged unit can make (Core Rules 09, 21.01); a card that also lets an engaged unit Fall Back says so. */
const onlyMoves = (r: StratRule, st: StratagemData) => !r.special?.some((x) => !x.startsWith('moveEnd')) && does(r, (a) => (a.move || a.surge || a.lov) && !a.if) && !/fall[- ]back move/i.test(section(st.text, 'EFFECT'));

/** Why the stratagem cannot be used right now (timing / CP / once per phase / target), or null. `ctx`: the moment it is offered at;
 *  `joins`: asked for a unit that comes on top of the first one. */
export function stratagemBlock(s: GameState, p: PlayerId, st: StratagemData, unit?: UnitState, opt: { ctx?: ReactCtx; joins?: boolean } = {}): string | null {
  const plan = planStratagem(st);
  const rule = stratRuleFor(s, p, st);
  const late = timingBlock(s, p, st, plan, rule);
  if (late) return late;
  if (plan.target === 'own' && !unit) return 'Select a target unit first';
  if (unit && plan.target === 'own' && unit.owner !== p) return 'Must be one of your units';
  if (unit && plan.target === 'own' && unit.owner === p && !(rule.targetKw ? targetKwOk(s, rule.targetKw, unit) : stratTargetOk(st, unit, opt.ctx?.modelId))) return "This unit does not match the Stratagem's TARGET";
  if (unit && plan.target === 'enemy' && unit.owner === p && !rule.enemy) return 'Select an enemy unit';
  if (unit && unit.owner === p) {
    const V = opt.ctx?.victimId ? unitById(s, opt.ctx.victimId) : undefined, T = V && V.owner !== p ? V : lastEnemyAct(s, p)?.u;
    for (const c of rule.unitIf ?? []) if (!cond(c, { s, A: unit, T, holder: unit })) return `This unit does not qualify (${condText(c)})`;
    const twin = unit.activeStrats?.find((x) => x.phaseKey === phaseKey(s) && rule.notWith?.includes(x.name));
    if (twin) return `Not on a unit that used ${twin.name} this phase`;
    if (rule.limitPer && limitUsed(s, p, st, rule, unit, opt.ctx)) return `${LIMIT_TEXT[rule.limit!]} for each ${rule.limitPer}`;
    if (onlyMends(rule) && unit.models.every((m) => !m.dead && m.wounds >= m.profile.W)) return 'This unit has lost nothing';
    if (!opt.joins && rule.enemy && !rule.enemy.all && !stratEnemies(s, p, rule, unit, opt.ctx, true).length) return 'No enemy unit can be selected';
    if (!opt.joins && rule.several && rule.several.min > 1 && !stratJoin(s, p, st, rule, [unit], opt.ctx, true).length) return 'No second unit to use it with';
  }
  // no points limit here: the 50% of Core 20.01 is for Declare Battle Formations, and units placed in Strategic Reserves in the battle may exceed it (Core FAQ)
  return canUseStratagem(s, p, st.id, plan.target === 'own' && unit?.owner === p && rule.targetFrom !== 'destroyed' ? unit : undefined, st.cp);
}

const COND_TH: Record<string, string> = {
  targetOfLast: 'must be the target of the enemy unit that just attacked', lostToLast: 'must have lost models to that attack', halvedByLast: 'must be Below Half-strength after that attack',
  woundedByLast: 'must have lost a wound to that attack', hitByLast: 'must have been hit by that attack', engagedWithLast: 'must be engaged with that enemy unit', engagedAtStart: 'must have been engaged when the phase began',
  yetToShoot: 'has already been selected to shoot', yetToFight: 'has already been selected to fight', yetToMove: 'has already moved', yetToCharge: 'has already declared a charge',
  canFight: 'must be able to fight and not have fought yet', wasFighting: 'must have been eligible to fight this phase', diedOnObjective: 'must have fallen on an objective you controlled', setUpThisTurn: 'must have been set up this turn',
  '!engaged': 'must be unengaged', engaged: 'must be engaged', belowStarting: 'must be below Starting Strength', onObjective: 'must be within range of an objective', charged: 'must have charged this turn',
  killedThisPhase: 'must have destroyed an enemy unit this phase', disembarkedThisTurn: 'must have disembarked this turn', entrenched: 'must be ENTRENCHED',
  inFlow: "every model must be wholly within your army's Flow of Magic (your deployment zone, plus No Man's Land or the enemy zone while you hold half its objectives)", onControlledObjective: 'must control an objective', objInFlow: "must be in range of an objective you control that is wholly within your Flow of Magic", hasEmbarkedBattleline: 'must have a BATTLELINE unit embarked', fellBackFromLast: 'the enemy unit must have Fallen Back from this unit',
};
const condText = (c: string) => COND_TH[c] ?? (c.startsWith('nearLast:') ? `must be within ${c.slice(9)}" of that enemy unit`
  : c.startsWith('nearEdge:') ? `must be wholly within ${c.slice(9)}" of a battlefield edge` : c.startsWith('edgeWithin:') ? `must be within ${c.slice(11)}" of a battlefield edge` : c);

export interface StratUse { choice?: number; enemyId?: string; extraIds?: string[]; ctx?: ReactCtx }

/** The rule with the chosen option folded in. */
export function withChoice(rule: StratRule, choice?: number): StratRule & { mark?: string; shock?: boolean; cpExtra?: number; once?: Action[] } {
  const o = choice !== undefined ? rule.choice?.[choice] : undefined;
  if (!o) return rule;
  return {
    ...rule,
    buffs: [...(rule.buffs ?? []), ...(o.buffs ?? [])],
    effects: [...(rule.effects ?? []), ...(o.effects ?? [])],
    do: [...(rule.do ?? []), ...(o.do ?? [])],
    enemyEffects: [...(rule.enemyEffects ?? []), ...(o.enemyEffects ?? [])],
    mark: o.mark ?? rule.mark, shock: o.shock, cpExtra: o.cpExtra, several: o.several ?? rule.several, once: o.once, special: [...(rule.special ?? []), ...(o.special ?? [])],
  };
}

/** Options of a "select either …" stratagem the unit may take (some need a condition, e.g. MOUNTED). */
export const stratChoices = (s: GameState, rule: StratRule, u?: UnitState) =>
  (rule.choice ?? []).map((o, i) => ({ o, i })).filter(({ o }) => !o.if || (u && o.if.every((c) => cond(c, { s, A: u, holder: u }))));

/** Spend CP, log, and apply the stratagem to the target unit. Returns the quick buffs applied. */
export function applyDetachmentStratagem(s: GameState, p: PlayerId, st: StratagemData, unitId?: string, use: StratUse = {}): BuffKind[] {
  const plan = planStratagem(st);
  const base = stratRuleFor(s, p, st);
  const rule = withChoice(base, use.choice ?? (base.choice?.length ? stratChoices(s, base, unitId ? unitById(s, unitId) : undefined)[0]?.i : undefined));
  const u = unitId ? unitById(s, unitId) : undefined;
  // a card played on several units: the bot (and "just use it") adds the most valuable ones, those that can hit the picked enemy unit first;
  // when the card moves units or takes them off the table, only as many as it needs
  const most = (rule.do ?? []).some((a) => a.move || a.reserves) ? rule.several?.min ?? 1 : rule.several?.max ?? 1;
  const own = [u, ...(use.extraIds ?? []).map((id) => unitById(s, id))].filter((x): x is UnitState => !!x && x.owner === p);
  if (!use.extraIds) for (let more; own.length < most && (more = stratJoin(s, p, st, rule, own, use.ctx)).length;) {
    own.push(more.find((x) => use.enemyId && stratEnemies(s, p, { enemy: { canHit: true } }, x).some((e) => e.id === use.enemyId)) ?? more[0]);
  }
  const costUnit = plan.target === 'own' && u?.owner === p && rule.targetFrom !== 'destroyed' ? u : undefined;
  const cp = stratCost(s, st.id, costUnit, st.cp);
  spendStratagem(s, p, st.id, costUnit, st.cp);
  if (rule.cpExtra) { s.players[p].cp -= rule.cpExtra; log(s, `${st.name}: +${rule.cpExtra}CP for that option`, 'cp', p); }
  if (rule.limit) (s.players[p].stratLimits ??= {})[limitKey(st, rule, u, use.ctx)] = rule.limit === 'turn' ? s.turn : s.round;
  const buffs = rule.buffs ?? [];
  const until = rule.until === 'turn' || rule.until === 'nextCommand' ? 'turn' : 'phase';
  const enemies = rule.enemy
    ? (rule.enemy.all ? stratEnemies(s, p, rule, u, use.ctx) : [stratFoes(s, p, rule, own, use.ctx).find((e) => e.id === use.enemyId) ?? stratFoes(s, p, rule, own, use.ctx)[0]].filter((e): e is UnitState => !!e))
    : u && u.owner !== p ? [u] : [];
  for (const x of own) {
    if (costUnit) x.stratagemPhase = phaseKey(s);
    (x.activeStrats ??= []).push({ name: st.name, phaseKey: phaseKey(s) });
    for (const k of buffs) x.buffs.push({ kind: k, until, label: st.name });
    const chars = rule.characterOnly ? alive(x).filter((m) => m.isCharacter || m.keywords.includes('CHARACTER')).map((m) => m.id) : undefined;
    for (const e of rule.effects ?? []) {
      const applied = e.incoming && enemies.length
        ? { ...e, incoming: { ...e.incoming, by: enemies[0].owner, units: enemies.map((enemy) => `id:${enemy.id}`) } }
        : e;
      addTimed(s, x, { e: applied, label: st.name, until: rule.until ?? 'phase', by: p, mark: rule.mark, models: chars });
    }
    // a mark with nothing else (MASTERS OF THE VOID, VOX-RELAY): faction / engine code reads it
    if (rule.mark && !(rule.effects ?? []).length) addTimed(s, x, { e: {}, label: st.name, until: rule.until ?? 'phase', by: p, mark: rule.mark });
    // Berzerker's Wrath after the surge was already offered: that move is now up to 8"
    const fixed = Math.max(0, ...(rule.effects ?? []).map((e) => e.surgeFixed ?? 0));
    if (fixed && x.extraMove?.kind === 'surge') x.extraMove.max = fixed;
    if (rule.addWounds) for (const m of alive(x).filter((m) => chars?.includes(m.id) ?? true)) { m.profile = { ...m.profile, W: m.profile.W + rule.addWounds }; m.wounds += rule.addWounds; }
    if (rule.shock && !x.battleShocked) { x.battleShocked = true; log(s, `${st.name}: ${x.name} gives in to the Red Thirst → Battle-shocked`, 'info', p); }
  }
  // a charge already rolled (the reaction comes after the roll): the modifier changes that roll
  for (const e of enemies) for (const fx0 of rule.enemyEffects ?? []) if (fx0.chargeBonus && e.declaredCharge && e.chargeRoll != null && e.chargedTurn !== s.turn) e.chargeRoll = Math.max(0, e.chargeRoll + fx0.chargeBonus);
  for (const e of enemies) (e.activeStrats ??= []).push({ name: st.name, phaseKey: phaseKey(s) });
  const dead = use.ctx?.modelId && use.ctx.unitId ? unitById(s, use.ctx.unitId).models.find((m) => m.id === use.ctx!.modelId) : undefined;
  for (const e of enemies) for (const fx0 of (rule.enemyEffects ?? []).filter((x) => !x.ifDied || (dead && new RegExp(x.ifDied, 'i').test(dead.name)))) addTimed(s, e, { e: fx0.incoming ? { ...fx0, incoming: { ...fx0.incoming, by: p } } : fx0, label: st.name, until: rule.enemyUntil ?? rule.until ?? 'phase', by: p, ...(rule.enemyMark ? { mark: rule.enemyMark } : {}) });
  if (rule.enemyMark && !(rule.enemyEffects ?? []).length) for (const e of enemies) addTimed(s, e, { e: {}, label: st.name, until: rule.enemyUntil ?? rule.until ?? 'phase', by: p, mark: rule.enemyMark });
  // one-off actions: on the own unit, or on the enemy unit for stratagems that pick one
  const holder = own[0] ?? s.units.find((x) => x.owner === p && x.status === 'board');
  if (rule.once && holder) runActions(s, st.name, holder, rule.once, holder);
  if (rule.do?.length && holder) {
    for (const x of own.length ? own : [holder]) {
      const ctx = { deadModelId: use.ctx?.modelId };
      if (enemies.length) for (const e of enemies) runActions(s, st.name, x, rule.do, e, ctx);
      else runActions(s, st.name, x, rule.do, x, ctx);
    }
  }
  for (const sp of rule.special ?? []) runSpecial(s, p, sp, st.name, own[0] ?? holder, enemies[0], use.ctx ?? {});
  // a stratagem on an EPIC HERO (or a 2CP one on a character): the hero's moment on the board
  const hero = own.find((x) => alive(x).some((m) => m.keywords.includes('EPIC HERO') || (st.cp >= 2 && m.isCharacter)));
  if (hero) heroFx(s, hero, st.name, buffs.some((k) => /^enemy|fnp|damage-|save|cover/.test(k)) || (rule.effects ?? []).some((e) => !!e.defend), undefined, rule.limit === 'battle');
  const what = [...buffs.map((k) => EFFECT_LABEL[k] ?? k), ...(base.choice?.length && use.choice !== undefined ? [base.choice[use.choice].label] : []), ...(rule.effects?.length && !base.choice ? ['applied'] : [])].join(', ');
  log(s, `${s.players[p].name} uses ${st.name} (${cp}CP)${u ? ` → ${(own.length ? own : [u]).map((x) => x.name).join(' and ')}` : ''}${enemies.length ? `, enemy: ${enemies.map((e) => e.name).join(', ')}` : ''}${what ? `: ${what}` : ''}${rule.status === 'auto' || !rule.status ? '' : ' — resolve the rest as written'}`, 'cp', p);
  return buffs;
}

// ---------- special actions ----------

/** Shoot `target` with `u` right now, as if it were its Shooting phase (dice rolled automatically). */

function runSpecial(s: GameState, p: PlayerId, sp: Special, label: string, u: UnitState | undefined, enemy: UnitState | undefined, ctx: ReactCtx) {
  if (!u) return;
  // faction mechanics (Malefic Surge, Skulls for the Skull Throne ...): src/factions/index.ts
  if (runStratSpecial(s, sp, { p, u, enemy, label })) return;
  switch (sp) {
    case 'shootAt': if (enemy) shootNow(s, u, enemy, label); return;
    // Animalistic Rage: the destroyed unit shoots (or fights) the unit that destroyed it before it is removed
    case 'deathStrike': if (ctx.killerId) { (s.deathQueue ??= []).push({ unitId: u.id, modelIds: u.models.map((m) => m.id), targetId: ctx.killerId, kind: s.phase === 'fight' ? 'fight' : 'shoot', label }); runDeathQueue(s); } return;
    // Profane Symbiosis: the unit makes a Malefic Surge now
    // Power of the Machine Spirit: snap shooting, or normal shooting once the unit is at or below half-strength
    case 'shootAtSnap': if (enemy) shootNow(s, u, enemy, label, alive(u).length * 2 <= u.startingStrength || alive(u).reduce((a, m) => a + m.wounds, 0) * 2 <= u.models.reduce((a, m) => a + m.profile.W, 0) ? 'normal' : 'snap'); return;
    case 'charge': case 'chargeCap6': case 'chargeWithCallidusWound': {
      // a charge out of turn (Leonine Aggression …): only at the enemy units it was allowed to pick, no charge bonus
      // (Selfless Service: a charge roll above 6 counts as 6)
      declareCharge(s, u, false, sp === 'chargeCap6' ? 6 : undefined);
      const opts = chargeTargetOptions(s, u).filter((e) => !enemy || e.id === enemy.id || unitDistance(u, e) <= 6);
      const t = (enemy && opts.find((e) => e.id === enemy.id)) ?? opts[0];
      if (!t || !autoCharge(s, u, [t.id])) { log(s, `${label}: ${u.name}'s charge fails`, 'info', p); u.declaredCharge = false; return; }
      u.chargedTurn = -1; // no Charge bonus (Fights First, Lance …) this turn
      if (sp === 'chargeWithCallidusWound') addTimed(s, u, { e: {}, label, until: 'turn', by: p, mark: 'ensnaringTrapCharged' });
      return;
    }
    // Skulls for the Skull Throne!: one more Blessing of Khorne until the end of the battle round
    // Death Guard
    case 'putrid': u.putrid = true; return;
    case 'mireslick': {
      if (enemy && !ldTest(s, enemy, label)) { addTimed(s, enemy, { e: { mustStay: true }, label, until: 'turn', by: p }); log(s, `${label}: ${enemy.name} must Remain Stationary`, 'info', p); }
      return;
    }
    // Summoned by Slaughter: the Bloodletters unit in Reserves arrives within 9" of the destroyed unit, more than 6" from enemies
    case 'summonNear': {
      const dead = ctx.victimId ? unitById(s, ctx.victimId) : undefined;
      const spot = dead?.models[dead.models.length - 1];
      if (!spot) return;
      addTimed(s, u, { e: { deepStrike: true, deepStrikeRange: 6 }, label, until: 'phase', by: p });
      const pos = findPlacement(s, u, 'deepStrike', spot, (q) => [...q.values()].every((pt) => dist(pt, spot) <= 9 + 1e-6));
      if (!pos || !ingressUnit(s, u, pos).ok) { log(s, `${label}: no room for ${u.name}`, 'info', p); return; }
      log(s, `${label}: ${u.name} is summoned where ${dead!.name} fell`, 'info', p);
      return;
    }
    // Fury Unleashed: the Berzerkers inside jump out and surge D6+2" at the enemy
    case 'disembarkSurge': {
      const x = embarkedIn(s, u).find((y) => y.keywords.includes('KHORNE BERZERKERS') || y.sources.includes('Khorne Berzerkers'));
      if (!x) { log(s, `${label}: no Khorne Berzerkers embarked`, 'info', p); return; }
      const foe = boardUnits(s, other(p)).sort((a, b) => unitDistance(u, a) - unitDistance(u, b))[0];
      const pos = placeNear(s, x, u, 3, foe ? alive(foe)[0] : null, (q) => validateDisembark(s, x, u, q).ok);
      if (!pos) { log(s, `${label}: no room to disembark`, 'info', p); return; }
      disembarkUnit(s, x, u, pos);
      runActions(s, label, x, [{ on: 'self', surge: 'D6+2' }], null);
      return;
    }
    // Gift of Change: a Chaos Spawn appears where the character died, at the end of the phase
    case 'spawnAtDeath': {
      const m = ctx.unitId && ctx.modelId ? unitById(s, ctx.unitId).models.find((x) => x.id === ctx.modelId) : undefined;
      if (m && s.players[p].spawnTemplate) { (s.spawns ??= []).push({ owner: p, x: m.x, y: m.y, label }); log(s, `${label}: a Chaos Spawn will appear at the end of the phase`, 'info', p); }
      return;
    }
    // Infested War Zone: the destroyed unit comes back, whole, in Strategic Reserves
    case 'reserveAgain': {
      for (const m of u.models) { m.dead = false; m.wounds = m.profile.W; }
      u.status = 'reserves'; u.battleShocked = false;
      log(s, `${label}: a new ${u.name} waits in Strategic Reserves`, 'info', p);
      return;
    }
    case 'embark': case 'embarkEmpty': case 'embarkHeavy': {
      const ts = boardUnits(s, p).filter((t) => t.transport && !canEmbarkIn(s, u, t) && (sp !== 'embarkHeavy' || Math.max(...t.models.map((m) => m.profile.W)) >= 14)
        && (sp !== 'embarkEmpty' || !embarkedIn(s, t).length)
        && alive(u).every((m) => alive(t).some((n) => baseDist(m, n) <= 6 + 1e-6)));
      const t = ts.sort((a, b) => unitDistance(u, a) - unitDistance(u, b))[0];
      if (!t) { log(s, `${label}: no transport to embark within 6"`, 'info', p); return; }
      u.status = 'embarked'; u.embarkedIn = t.id;
      log(s, `${label}: ${u.name} embarks in ${t.name}`, 'info', p);
      return;
    }
    case 'disembarkShoot': {
      // Burning Vengeance: one unit gets out of the transport (best shooter) and shoots the attacker
      const inside = embarkedIn(s, u);
      if (!inside.length || !enemy) { log(s, `${label}: no unit embarked`, 'info', p); return; }
      const score = (x: UnitState) => {
        const r = buildShootPools(s, x.id, enemy.id, { mode: 'normal' });
        return r.pools.reduce((a, q) => a + expectedDamage(s, q, enemy).models, 0);
      };
      const x = [...inside].sort((a, b) => score(b) - score(a))[0];
      const pos = placeNear(s, x, u, 3, alive(enemy)[0] ?? null, (q) => validateDisembark(s, x, u, q).ok);
      if (!pos) { log(s, `${label}: no room for ${x.name} to disembark`, 'info', p); return; }
      disembarkUnit(s, x, u, pos);
      shootNow(s, x, enemy, label);
      return;
    }
    case 'disembarkNear6': {
      // Uncompromising Egress: set up wholly within 6" of the Land Raider, even in Engagement Range
      const inside = embarkedIn(s, u);
      const x = inside[0];
      if (!x) { log(s, `${label}: no unit embarked`, 'info', p); return; }
      const foe = boardUnits(s, other(p)).sort((a, b) => unitDistance(u, a) - unitDistance(u, b))[0];
      const pos = placeNear(s, x, u, 6, foe ? alive(foe)[0] : null, (q) => [...q.entries()].every(([id, pt]) => {
        const m = x.models.find((mm) => mm.id === id)!;
        return pt.x >= m.r && pt.y >= m.r && alive(u).some((n) => ptGap(n, pt) + m.r <= 6 + 1e-6)
          && !s.units.some((o) => o.id !== x.id && onBoard(o) && alive(o).some((n) => gap(bodyAt(m, pt), n) < -0.01));
      }));
      if (!pos) { log(s, `${label}: no room to disembark`, 'info', p); return; }
      for (const m of alive(x)) { const q = pos.get(m.id)!; m.x = q.x; m.y = q.y; }
      x.status = 'board'; x.embarkedIn = null; x.setUpTurn = s.turn; x.disembarkedTurn = s.turn; x.disembarkedFrom = u.id;
      log(s, `${label}: ${x.name} disembarks from ${u.name} within 6"`, 'info', p);
      return;
    }
    case 'wreckMove': {
      // Machine Wrath: the wreck moves before it blows up, to catch as many enemy units as it can
      const m = u.models.find((x) => x.id === ctx.modelId) ?? u.models[0];
      const M = m.profile.M ?? 0;
      const val = (pt: Pt) => s.units.filter((v) => v.id !== u.id && onBoard(v) && alive(v).some((n) => gap(n, bodyAt(m, pt)) <= 6))
        .reduce((a, v) => a + (v.owner === p ? -1.5 : 1) * v.pts, 0);
      let best = { pt: { x: m.x, y: m.y }, v: val(m) };
      for (let a = 0; a < 16; a++) for (const f of [0.5, 1]) {
        const pt = { x: m.x + Math.cos((a / 16) * Math.PI * 2) * M * f, y: m.y + Math.sin((a / 16) * Math.PI * 2) * M * f };
        const v = val(pt);
        if (v > best.v) best = { pt, v };
      }
      if (best.pt.x !== m.x || best.pt.y !== m.y) { m.x = best.pt.x; m.y = best.pt.y; log(s, `${label}: ${u.name} lurches towards the enemy before exploding`, 'info', p); }
      return;
    }
    case 'moveEndObjective':
      if (u.extraMove) u.extraMove.endIn = 'objective';
      return;
    case 'moveEndDzOrObjective':
      if (u.extraMove) u.extraMove.endIn = 'dzOrObjective';
      return;
  }
}

// ---------- reactions: the game offers a stratagem at its moment ----------

/** Moments in the middle of a step, where the game cannot stop and wait: a person is asked through MidStep (state.ts). */
const MID_STEP = new Set<ReactOn>(['deadlyDemise', 'deadlyDemiseSix', 'enemyDeadlyDemise', 'surgeStart', 'ownMortal']);
const momentsOf = (rule: StratRule) => [rule.react ?? [], rule.askAt ?? []].flat();
export const reactsTo = (rule: StratRule, on: ReactOn) => momentsOf(rule).includes(on);
/** Moments that are about one unit of ours, which is then the only possible target ("that unit"). */
const ABOUT_ONE = new Set<ReactOn>(['deadlyDemise', 'deadlyDemiseSix', 'modelDestroyed', 'chargeMoveEnd', 'ownAttacked', 'ownKilled', 'ownMortal', 'actionStart', 'targeted', 'surgeStart']);
const kwOf = (m: { keywords: string[] }, kws: string) => kws.split('|').some((k) => m.keywords.includes(k));

export interface ReactOffer { st: StratagemData; rule: StratRule; units: UnitState[] }

/** False when every effect of the card is for the other kind of attack (Stealth, shoot on death: ranged; fight on death: melee). */
export function fitsAttack(rule: StratRule, kind: 'shoot' | 'fight' | 'overwatch'): boolean {
  const effects = rule.effects ?? [];
  if (!effects.length || rule.buffs?.length || rule.do?.length || rule.enemyEffects?.length || rule.special?.length || rule.choice?.length) return true;
  const ranged = kind !== 'fight';
  return effects.some((e) => {
    const forKind = e.fightOnDeath ? 'melee' : (e.stealth || e.shootOnDeath || e.detection) ? 'ranged' : null;
    return !forKind || (forKind === 'ranged') === ranged;
  });
}

/** Detachment stratagems of `p` that react to this moment, with the units they could be used on. */
export function reactionOffers(s: GameState, p: PlayerId, on: ReactOn, ctx: ReactCtx = {}): ReactOffer[] {
  const out: ReactOffer[] = [];
  for (const d of s.players[p].detachments) for (const st of d.stratagems) {
    const rule = stratRule(st, s.players[p].factionId, d.name);
    if (!reactsTo(rule, on)) continue;
    // a card that only helps against ranged attacks (Stealth) or only against melee (fight on death) is not asked for the other kind
    if (on === 'targeted' && s.attack && !fitsAttack(rule, s.attack.kind)) continue;
    if ((on === 'ownKilled' || rule.killed) && ctx.victimId) {
      const V = unitById(s, ctx.victimId), { unit = !rule.killed?.model, model, halved } = rule.killed ?? {};
      if (!(halved && ctx.halved) && !(unit && !alive(V).length && (unit === true || V.models.some((m) => kwOf(m, unit)))) && !(model && V.models.some((m) => ctx.killed?.includes(m.id) && kwOf(m, model)))) continue;
    }
    if (rule.ctxKw && !(ctx.unitId && targetKwOk(s, rule.ctxKw, unitById(s, ctx.unitId)))) continue;
    if (rule.ctxModel && ctx.modelId) {
      const m = ctx.unitId ? unitById(s, ctx.unitId).models.find((x) => x.id === ctx.modelId) : undefined;
      if (!m || !(m.keywords.includes(rule.ctxModel) || new RegExp(rule.ctxModel, 'i').test(m.name))) continue;
      if (rule.ctxModelNot && m.keywords.includes(rule.ctxModelNot)) continue;
    }
    if (on === 'deadlyDemise' && !rule.noDemise) {
      const u = unitById(s, ctx.unitId!), m = u.models.find((x) => x.id === ctx.modelId);
      if (!m || !demiseOf(u, m)) continue;
    }
    const it = ctx.unitId ? unitById(s, ctx.unitId) : undefined;
    const units = (!rule.anyUnit && !rule.nearCtx && (rule.targetFrom ? rule.targetFrom === 'destroyed' : ABOUT_ONE.has(on)) ? (it ? [it] : []) : stratCandidates(s, p, st, ctx))
      .filter((u) => u.owner === p && !stratagemBlock(s, p, st, u, { ctx }))
      .filter((u) => !rule.nearCtx || (!!it && (ctx.modelId ? it.models.filter((m) => m.id === ctx.modelId) : lastStood(it)).some((m) => alive(u).some((n) => baseDist(n, m) <= rule.nearCtx! + 1e-6))));
    if (units.length) out.push({ st, rule, units });
  }
  return out;
}

/** Bot (or "use automatically"): which unit and enemy it would use the stratagem with, and whether it is worth it. */
function autoPick(s: GameState, p: PlayerId, o: ReactOffer, ctx: ReactCtx, auto: boolean): { u: UnitState; enemyId?: string; choice?: number } | null {
  const cost = o.st.cp;
  if (!auto && o.rule.botReact === 'never') return null;
  if (!auto && reactsTo(o.rule, 'targeted') && o.rule.bot === 'defend') return null; // the bot weighs defences against the attack itself (botStrats)
  if (!auto && !o.rule.botReact) {
    // moves and redeploys: worth it when the planner finds somewhere better for the unit
    const kind = o.rule.do?.some((a) => a.reserves) ? 'reserves' : o.rule.do?.some((a) => a.surge) ? 'surge' : o.rule.do?.some((a) => a.move) ? 'move'
      : o.rule.special?.some((x) => x.startsWith('embark')) ? 'embark' : null;
    // reactions that help without a move (a defence, mortal wounds, a mark on the enemy unit): used like 'always'
    const r = o.rule;
    const useful = !!r.buffs?.length || !!r.enemyEffects?.length || !!r.special?.length
      || (r.effects ?? []).some((e) => e.surgeReroll || e.defend || e.fightOnDeath || e.shootOnDeath || e.stealth || e.targetableWithin || e.eligible)
      || (r.do ?? []).some((a) => a.mortals || a.mortalRoll || a.mortalsTable || a.shock !== undefined || a.heal || a.revive || a.reviveLater || a.secure || a.nec);
    if (!kind && useful) return autoPick(s, p, { ...o, rule: { ...r, botReact: 'always' } }, ctx, auto);
    if (!kind || o.rule.enemy) return null;
    const u = o.units.find((x) => (o.rule.botIf ?? []).every((c) => cond(c, { s, A: x, holder: x })) && reactWorth(s, x, o.st, kind));
    return u ? { u, choice: stratChoices(s, o.rule, u)[0]?.i } : null;
  }
  if (!auto) {
    if (s.players[p].cp < cost + (momentsOf(o.rule).some((on) => MID_STEP.has(on)) ? 0 : 1)) return null;
  }
  let best: { u: UnitState; enemyId?: string; v: number } | null = null;
  for (const u of o.units) {
    if (!auto && !(o.rule.botIf ?? []).every((c) => cond(c, { s, A: u, holder: u }))) continue;
    const es = o.rule.enemy ? stratEnemies(s, p, o.rule, u, ctx) : [];
    if (o.rule.enemy && !o.rule.enemy.all && !es.length) continue;
    let v = 1;
    let enemyId = es[0]?.id;
    if (o.rule.botReact === 'shoot' || o.rule.special?.includes('shootAt') || o.rule.special?.includes('shootAtSnap')) {
      v = 0;
      for (const e of es) {
        const r = buildShootPools(s, u.id, e.id, { mode: 'normal' });
        const ev = r.pools.reduce((a, q) => a + expectedDamage(s, q, e).models, 0) * (e.pts / Math.max(1, e.startingStrength));
        if (ev > v) { v = ev; enemyId = e.id; }
      }
      if (!auto && v < 6 * cost) continue; // a free volley is worth a lot
    } else if (o.rule.botReact === 'charge' || o.rule.special?.includes('charge') || o.rule.special?.includes('chargeCap6')) {
      const near = boardUnits(s, other(p)).filter((e) => unitDistance(u, e) <= 12).sort((a, b) => unitDistance(u, a) - unitDistance(u, b))[0];
      if (!near) continue;
      v = 12 - unitDistance(u, near);
      enemyId = near.id;
    } else if (es.length > 1) {
      enemyId = [...es].sort((a, b) => b.pts * alive(b).length / b.startingStrength - a.pts * alive(a).length / a.startingStrength)[0].id;
    }
    if (!best || v > best.v) best = { u, enemyId, v };
  }
  return best ? { u: best.u, enemyId: best.enemyId, choice: stratChoices(s, o.rule, best.u)[0]?.i } : null;
}

function handleReact(s: GameState, p: PlayerId, on: ReactOn, ctx: ReactCtx): boolean {
  if (s.phase === 'deploy' || s.phase === 'scouts' || s.phase === 'gameover') return false;
  if (on === 'enemyMoved') pilinOut(s, p, ctx);
  const bot = playsItself(s, p);
  const acts = askedActs(s, p, on, ctx).filter((m) => bot || !s.players[p].mutedStrats?.includes(actId(m.def.name)));
  if (bot) for (const m of acts) if (judgeAct(s, m)) useAct(s, m.def, m.def.spec.target ? bestTarget(s, m.def, m.targets) : undefined);
  const offers = reactionOffers(s, p, on, ctx);
  if (!offers.length && (bot || !acts.length)) return false;
  const autos = s.players[p].autoStrats ?? [];
  for (const o of offers) {
    const isAuto = !bot && autos.includes(o.st.id);
    if (!bot && !isAuto) continue;
    if (bot && o.rule.askAt?.includes(on)) continue; // the bot weighs these itself (BOT_OWN)
    const pick = autoPick(s, p, o, ctx, isAuto);
    if (!pick) continue;
    applyDetachmentStratagem(s, p, o.st, pick.u.id, { enemyId: pick.enemyId, choice: pick.choice, ctx });
    return true;
  }
  if (bot) return false;
  const left = offers.filter((o) => !autos.includes(o.st.id) && !s.players[p].mutedStrats?.includes(o.st.id));
  if (!left.length && !acts.length) return false;
  const ask: StratAsk = { kind: 'stratReaction', player: p, on, ctx, offers: left.map((o) => ({ stratId: o.st.id, units: o.units.map((u) => u.id) })),
    ...(acts.length ? { acts: acts.map((m) => ({ unitId: m.def.holder.id, key: m.def.key })) } : {}),
    label: momentText(s, p, on, ctx) };
  if (MID_STEP.has(on)) {
    const no = `${s.turn}:${s.phase}:${on}:${ctx.unitId}:${s.attack?.attackerId ?? ''}`; // one attack can deal mortal wounds many times: declined once
    if (!s.answers || s.reactDone?.includes(no)) return false;
    const a = s.answers[0];
    if (a?.key !== midKey(on, ctx)) throw new MidStep(ask);
    s.answers.shift();
    if (a.next) setAsking(s, p, a.next.stratId, a.next.how);
    const st = left.find((o) => o.st.id === a.stratId)?.st;
    if (st) applyDetachmentStratagem(s, p, st, a.unitId, { ...a.use, ctx });
    else (s.reactDone ??= []).push(no);
    return !!st;
  }
  // 'targeted' is asked while the attack is open, before any dice: the player answers, then the attack goes on
  if (on === 'targeted' && s.window) return false;
  if (s.window || (s.attack && on !== 'targeted')) {
    (s.reactQueue ??= []).push({ player: p, on, ctx, turn: s.turn, phase: s.phase });
    return false;
  }
  s.window = ask;
  return true;
}

/** Pilin' Out (Trukk): an enemy unit ends a move within 8" → the passengers get out (rapid disembark: no charge this
 *  turn). Done for the bot and for players on automatic rules, when the passengers are melee units that want to fight. */
function pilinOut(s: GameState, p: PlayerId, ctx: ReactCtx) {
  const e = ctx.unitId ? unitById(s, ctx.unitId) : undefined;
  if (!e || !onBoard(e) || !((s.bots ?? []).includes(p) || (s.autoRules ?? []).includes(p))) return;
  // Pilin' Out (Orks), Meet Any Challenge (World Eaters Rhino): passengers jump out when an enemy unit ends a move within 8"
  for (const t of boardUnits(s, p).filter((x) => x.abilities.some((a) => a.name === 'Pilin’ Out' || a.name === "Pilin' Out" || a.name === 'Meet Any Challenge') && unitDistance(x, e) <= 8 + 1e-6)) {
    const meet = t.abilities.some((a) => a.name === 'Meet Any Challenge');
    for (const x of embarkedIn(s, t)) {
      const pos = placeNear(s, x, t, 3, alive(e)[0] ?? null, (q) => validateDisembark(s, x, t, q).ok);
      if (!pos) continue;
      disembarkUnit(s, x, t, pos);
      if (!meet) x.cantCharge = true;
      log(s, `${meet ? 'Meet Any Challenge' : "Pilin' Out"}: ${x.name} jumps out of ${t.name}`, 'info', p);
    }
  }
}

/** Unleash Wrath (Defiler): an enemy unit set up within 12" of it — it shoots that unit, or charges it when it can't. */
export function unleashWrath(s: GameState, arrived: UnitState) {
  if (s.round < 1 || !onBoard(arrived)) return;
  for (const d of boardUnits(s, other(arrived.owner)).filter((x) => x.abilities.some((a) => a.name === 'Unleash Wrath') && unitDistance(x, arrived) <= 12 + 1e-6)) {
    if ((d.used ??= {}).unleashWrath === String(s.turn)) continue;
    d.used.unleashWrath = String(s.turn);
    const r = buildShootPools(s, d.id, arrived.id, { mode: 'normal' });
    if (!r.error && r.pools.length) shootNow(s, d, arrived, 'Unleash Wrath');
    else if (!engagedEnemies(s, d).length) runSpecial(s, d.owner, 'charge', 'Unleash Wrath', d, arrived, {});
  }
}

/** The moment a stratagem is asked at, as the prompt and the list say it. */
export const REACT_LABEL: Record<ReactOn, string> = {
  targeted: 'An enemy unit selects your unit as its target', enemyShot: 'An enemy unit has just shot', enemyMoved: 'An enemy unit just ended a move', enemyArrived: 'An enemy unit just arrived from Reserves',
  enemyMovementStart: "Start of your opponent's Movement phase", enemyMovementEnd: "End of your opponent's Movement phase", enemyShootingStart: "Start of your opponent's Shooting phase", enemyFightStart: 'Start of the Fight phase', enemyFought: 'An enemy unit has just fought',
  enemyFallBack: 'An enemy unit is about to Fall Back', enemyChargePhaseStart: "Start of your opponent's Charge phase", enemyChargeDeclared: 'An enemy unit just declared a charge', enemyChargeMoveEnd: 'An enemy unit just made a Charge move',
  enemyChargePhaseEnd: "End of your opponent's Charge phase", enemyCommandStart: "Your opponent's Command phase", enemyShockFailed: 'An enemy unit just failed a Battle-shock test', enemyWarlordDestroyed: "Your opponent's Warlord was just destroyed",
  enemyDeadlyDemise: 'An enemy model explodes', oathDestroyed: 'The Oath of Moment target was destroyed',
  ownMortal: 'Your unit is about to suffer mortal wounds', actionStart: 'Your unit just started an action', shootingPhaseEnd: 'End of the Shooting phase', chargeMoveEnd: 'Your unit just made a Charge move', surgeStart: 'Your unit is about to make a surge move',
  fightPhaseEnd: 'End of the Fight phase', anyPhaseEnd: 'End of the phase', ownAttacked: 'Your unit has just attacked', ownKilled: 'Your unit just destroyed an enemy unit',
  ownDestroyed: 'Your unit was destroyed', modelDestroyed: 'Your model was destroyed', deadlyDemise: 'Your model rolls for Deadly Demise', deadlyDemiseSix: 'Your model explodes',
};

/** The same with the names of the units it is about: "Hellblaster Squad selects Lion El'Jonson as its target". */
const momentText = (s: GameState, p: PlayerId, on: ReactOn, ctx: ReactCtx) => {
  const units = [ctx.unitId, ctx.killerId, ctx.victimId].map((id) => s.units.find((u) => u.id === id));
  const mine = units.find((u) => u?.owner === p)?.name, foe = units.find((u) => u && u.owner !== p)?.name;
  return REACT_LABEL[on].replace(/^An enemy unit/, (x) => foe ?? x).replace(/^Your unit|your unit/, (x) => mine ?? x)
    .replace(/mortal wounds$/, (x) => (ctx.n === 1 ? 'a mortal wound' : ctx.n ? `${ctx.n} ${x}` : x));
};

setReactHook(handleReact);
onMortalWounds((s, u, n) => { if (!playsItself(s, u.owner)) handleReact(s, u.owner, 'ownMortal', { unitId: u.id, n }); }); // (a bot: botStrats)
setUnleashWrath(unleashWrath);

// "just after an enemy unit has selected its targets": the target's side may answer before any dice
onAttackStart((s, at) => { if (!at.free && (at.kind === 'fight' || s.phase === 'shooting')) handleReact(s, unitById(s, at.targetId).owner, 'targeted', { unitId: at.targetId, killerId: at.attackerId }); });

// the attack sequence: "just after an enemy unit has shot", "after your unit has shot / fought"
onAttackFinished((s, at, info) => {
  const A = unitById(s, at.attackerId);
  // Onslaught of Fire / Strike from the Shadows: models destroyed → that unit takes a Battle-shock test
  const T = unitById(s, at.targetId);
  if (info.modelsKilled > 0 && onBoard(T) && unitFlags(s, A).shockOnKill && (T.used ??= {}).shockOnKill !== `${s.turn}:${s.phase}`) {
    T.used.shockOnKill = `${s.turn}:${s.phase}`;
    shockTest(s, T, 0, 'Stratagem');
  }
  if (at.free) return;
  // "just after a unit from your army destroys an enemy unit" (Bloody Example, Sadistic Display, Eye of the Gods), or a model of one
  if (info.modelsKilled || info.halved) handleReact(s, A.owner, 'ownKilled', { unitId: A.id, victimId: T.id, halved: info.halved, killed: T.models.filter((m) => m.dead && at.aliveBefore?.includes(m.id)).map((m) => m.id) });
  // prompts that waited for the attack to finish (a unit destroyed during it …)
  afterReaction(s);
});

// a model was destroyed: faction reactions after the core ones (src/factions/index.ts)
onModelKilled((s, u, m, killerId) => emit(s, 'modelKilled', { u, m, killerId }));

// deaths: "when a friendly DEATH COMPANY unit is destroyed", "just after an ANCIENT model is destroyed", "your Oath target is destroyed"
onModelKilled((s, u, m, killerId) => {
  const queue = (p: PlayerId, on: ReactOn, ctx: ReactCtx) => {
    if (!reactionOffers(s, p, on, ctx).length) return;
    if (s.attack) (s.reactQueue ??= []).push({ player: p, on, ctx, turn: s.turn, phase: s.phase });
    else handleReact(s, p, on, ctx);
  };
  queue(u.owner, 'modelDestroyed', { unitId: u.id, modelId: m.id, killerId });
  // FAIL-SAFE DETONATOR on a model without Deadly Demise (killModel asks for one with it)
  const ctx = { unitId: u.id, modelId: m.id }, blast = demiseOf(u, m) ? undefined : reactionOffers(s, u.owner, 'deadlyDemise', ctx).find((o) => o.rule.noDemise);
  if (blast) {
    const q = blast.rule.noDemise!, near = s.units.filter((v) => v.id !== u.id && onBoard(v) && alive(v).some((n) => baseDist(n, m) <= q.range + 1e-6));
    if (near.some((v) => v.owner !== u.owner) && handleReact(s, u.owner, 'deadlyDemise', ctx))
      for (const v of near) if (rollN(s, 1)[0] >= q.on) applyMortalWounds(s, v, rollExpr(s, q.expr).total, blast.st.name);
  }
  if (!alive(u).length) {
    queue(u.owner, 'ownDestroyed', { unitId: u.id, victimId: u.id, killerId });
    if (s.players[other(u.owner)].oathTarget === u.id) queue(other(u.owner), 'oathDestroyed', { unitId: u.id });
  }
});

/** What happens the next time a stratagem's moment comes: the game asks, uses it without asking, or leaves it alone. */
export function setAsking(s: GameState, p: PlayerId, stratId: string, how: 'ask' | 'always' | 'never') {
  const P = s.players[p], put = (list: string[] = [], on: boolean) => [...list.filter((x) => x !== stratId), ...(on ? [stratId] : [])];
  P.autoStrats = put(P.autoStrats, how === 'always');
  P.mutedStrats = put(P.mutedStrats, how === 'never');
}
/** The same for an ability asked about at its moment, by its name. */
export const actId = (name: string) => `act:${name}`;
export const askingOf = (s: GameState, p: PlayerId, stratId: string) => (s.players[p].autoStrats?.includes(stratId) ? 'always' : s.players[p].mutedStrats?.includes(stratId) ? 'never' : 'ask');

/** Answer a stratagem prompt: use one of the offered stratagems (or `null` to pass). */
export function answerReaction(s: GameState, stratId: string | null, unitId?: string, use: StratUse = {}) {
  const w = s.window;
  if (w?.kind !== 'stratReaction') return;
  s.window = null;
  if (stratId) {
    const st = s.players[w.player].detachments.flatMap((d) => d.stratagems).find((x) => x.id === stratId);
    if (st) applyDetachmentStratagem(s, w.player, st, unitId, { ...use, ctx: w.ctx });
  }
  if (!s.window) afterReaction(s, w.resume);
  else if ((s.window as GameState['window'])?.kind === 'abilityMove') (s.window as unknown as StratAsk).resume = w.resume;
}

/** Use an ability the game asked about; the question comes back for whatever is left of it. */
export function answerWithAct(s: GameState, unitId: string, key: string, targetId?: string, weapon?: string): string | null {
  const w = s.window;
  if (w?.kind !== 'stratReaction') return 'Nothing was asked';
  s.window = null;
  const err = useActByKey(s, unitId, key, targetId, weapon);
  if (err) { s.window = w; return err; }
  (s.reactQueue ??= []).unshift({ player: w.player, on: w.on, ctx: w.ctx, turn: s.turn, phase: s.phase });
  const open = s.window as GameState['window']; // the ability gave a move: made first
  if (open?.kind === 'abilityMove') open.resume = w.resume;
  else if (!open) afterReaction(s, w.resume);
  return null;
}

/**
 * Every stratagem of the player's detachments: the units that can use it this moment, or `why` nobody can.
 * `asks`: the game asks at its moment, so it is never pressed.
 */
export const stratagemsNow = (s: GameState, p: PlayerId) => withRuleCache(() => s.players[p].detachments.flatMap((d) => d.stratagems.map((st) => {
    const rule = stratRule(st, s.players[p].factionId, d.name), plan = planStratagem(st);
    const own = plan.target === 'own', foe = plan.target === 'enemy' && !rule.enemy;
    const moments = momentsOf(rule), late = timingBlock(s, p, st, plan, rule), turn: Side = s.active === p ? 'your' : 'opponent';
    // asked now, or pressed: "Start of the Command phase" is a question in the opponent's turn and a button in yours
    const asks = !!rule.code || (moments.length > 0 && (!!late || moments.some((on) => (WHERE[on].phase ?? s.phase) === s.phase && (WHERE[on].turn ?? turn) === turn)));
    const pool = asks || late ? [] : own ? stratCandidates(s, p, st) : foe ? boardUnits(s, other(p)) : [];
    const blocks = pool.map((u) => stratagemBlock(s, p, st, u));
    const units = pool.filter((_, i) => !blocks[i]);
    const why = late ?? (asks ? null : !own && !foe ? stratagemBlock(s, p, st)
      : units.length ? null : (blocks.find((b) => b && !b.endsWith('TARGET')) ?? 'None of your units fits it').replace(/^This unit does not qualify \((.*)\)$/, 'Your unit $1'));
    return { st, rule, detachment: d.name, units, why, asks, moment: moments.map((on) => REACT_LABEL[on]).join(', or ') };
  })));
export type StratNow = ReturnType<typeof stratagemsNow>[number];
