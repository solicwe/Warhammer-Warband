import { autoCharges, autoDeclareCharge, autoDue, autoEndMovement, autoSelectToShoot, autoShoot, autoStep, decides, onAuto } from '../ai/autoPlay';
import { pathBlocked, routeAround } from '../engine/pathing';
import { KEYS, readText, writeText, saveBattleLog, type BattleRecord } from '../services/storage';
import { compressReplayTimeline } from '../services/replay';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { abilityRuleText, RuleText } from './RuleText';
import { modelPortraitKey, modelPortraitKeyFor } from './portraits';
import { unitAttachedSummary, unitDisplayName, unitKitSignature, unitSubDetails, unitWeaponsSummary } from './loadout';
import { WeaponFireModePanel } from './WeaponFireModePanel';
import { Em } from './Em';
import {
  applyMortalWounds, buildFightPools, buildShootPools, expectedDamage, fightCanSplit, fightRemaining, finishAttack, forceDie, meleeWeapons, rerollOne, resolveAll, shootingModes, startAttack, stepAttack,
  type ShootMode,
} from '../engine/attack';
import { hasRisenRubricae, risenRubricaeCandidates, toggleRisenRubricae } from '../factions/thousandSons';
import { performActOfFaith } from '../factions/sororitas';
import { useFateDie } from '../factions/aeldari';
import { deploymentById, dispositionById, MISSIONS, primaryById, RULES, secondaryById, type DispositionId } from '../engine/config';
import { rollN } from '../engine/dice';
import {
  autoApproach, autoPileMove, bestLd, canIngress, chargeEligibility, chargeTargetOptions, closeWindow, commitCharge, commitMove, consolidateEligible, consolidateMode, counteroffensiveCandidates, crushingImpact, declareCharge, answerDiscard, answerRoleChoice, concludeFight, deployUnit, endConsolidateStep, endPhase, endPileInStep, fightCandidates, findPlacement, formationAt, heroicCandidates, heroicModes, ingressUnit, markFought, maxMoveDistance, nudgePlacement, objectiveTerrain, openCounteroffensive, overwatchCandidates, overwatchTargets, pileInEligible, rapidIngressCandidates, remainStationary, rerollCharge, rollAdvance, rollBattleShock, rerollBattleShock, declareReserves, armyPoints, reservesPoints, smokescreenCandidates, useCounteroffensive, validateMove, validatePlacement, chargeReach, type MoveCheck, hasArmyRule, markRuleLabel, markRuleName, setOathTarget, callWaaagh, isRiledUp, unitHasAbility, canEmbarkIn, embarkUnit, disembarkLabel, disembarkMode, disembarkSpots, disembarkUnit, validateDisembark, embarkedIn, scoutUnits, scoutReserves, scoutFromReserves, scoutsOf, endScouts, transportSpaceUsed, claimSecondary, swapSecondary, chooseFixedSecondaries, settleMove, canDetReroll, detReroll, beginMove, hasDeepStrike, setOathBackup, arrivalRound, pileDistance, endRedeploy, redeployCandidates, redeployUnit, zoneOf, rotateUnit, turnUnit, unitTouchedObjectives, assignedObjective, updateControl,
} from '../engine/game';
import {
  abilityChoices, acceptOffer, closeOffers, manualActs, pickAbilities, resolvePickUnit, useActByKey, useFreeDie, type Trigger,
} from '../rules-engine/activations';
import { effectsFor, isRiled, loneOperativeNow, unitFlags, withRuleCache, type Effect } from '../rules-engine/effects';
import { activeIds, applyPick, BLESSINGS, blessingById, rerollBlessings } from '../factions/blessings';
import { botPledge, setPledge } from '../factions/emperorsChildren';
import { botConqueror, setConqueror } from '../factions/tau';
import { BlessingsPanel } from './Blessings';
import { detChoices, detSummary, pickDetChoice } from '../rules-engine/detachments';
import { autoActions, botAct, botShouldAct, botStep } from '../ai/bot';
import { advantage, applyStyle, lookBudget, setLookahead, styleChosen, type Intent } from '../ai/botLook';
import LookWorker from './lookWorker?worker&inline';
import { actionOptions, startAction } from '../engine/missions';
import { Icon } from './Icon';
import { DiceFace } from './DiceFace';
import { Joystick } from './Joystick';
import { TurnDial } from './TurnDial';
import { RollOverlay, roundsText, SecondaryCard } from './RollOverlay';
import { InlineErrorBoundary } from './InlineErrorBoundary';
import { casters, RITUALS, ritualsLeft, reopenRituals, ritualsPending, ritualsReopenable, ritualTargets } from '../factions/rituals';
const RITUAL_NAMES = new Set(RITUALS.map((r) => r.name));
import { beaconCandidates, guardOptions, objLocationDesc, secondaryDead, secondaryGoal, secondaryPreview, setBeacon, setGuard, setTemptingTarget, temptingTargetCandidates } from '../engine/secondaries';
import { EFFECT_LABEL, stratagemBlock, stratagemsNow, applyDetachmentStratagem, answerReaction, stratCandidates, stratRuleFor } from '../rules-engine/stratagems';
import { StratUseCard } from './StratUse';
import { declineReroll, effectiveInSv, endUnitShooting, rerollAttackCount, setPrecisionTarget, toggleRerollPick, unfiredWeaponNames } from '../engine/attack';
import { officersOf, ordersRemaining, canOfficerTarget, officerAllowedOrders, currentOrders, issueOrder } from '../factions/orders';
import { dist, polyCentroid } from '../engine/geometry';
import { smartPlacement } from '../ai/deploy';
import {
  alive, boardUnits, canUseStratagem, engagedEnemies, hasKw, isEngaged, lastRound, onBoard, other, spendStratagem, strength, unitById, unitDistance,
} from '../engine/state';
import type {
  BuffKind, GameState, ModelState, MoveKind, PlayerId, Pool, Pt, UnitState, WeaponData,
} from '../engine/types';
import { hasCover, hasLos, isHidden, modelVisible, unitVisibleTo } from '../engine/visibility';
import { baseDist } from '../engine/geometry';
import { Portrait, unitToken } from './Tokens';
import { isMelee, hasAbility } from '../engine/weapons';
import { Board, placementRings, type Paths, type Ring } from './Board';
import { replayFrameDuration } from './BattleFx';
import { DiceTray } from './DiceTray';
import { Coach, loadCoach, saveCoach, tipsNow } from './Coach';
import { crTestDone, crTestReroll } from '../factions/crTests';
import { answerCpAsk } from '../factions/cult';
import { RitualPanel, type RitPick } from './RitualPanel';
import { canMakePact, madePact, makeDarkPact, type PactPick } from '../factions/darkPacts';
import { UnitView } from './Sheet';
import { useGame } from './store';
import { AttackReport } from './AttackReport';
import { AdvantageBar, RoundSummary, SideScore, tally, type RoundTally } from './Hud';
import { play, setSoundOn, soundOn } from './sfx';
import { type VoiceEvent } from './voice';
import { getPlayerFactionTheme } from './factionColors';
import { canDesignateDeathstrike, canFireDeathstrike, designateDeathstrikeTarget, fireDeathstrikeWarhead, hasDeathstrikeMissile } from '../factions/deathstrike';

type FxLevel = 'full' | 'short' | 'off';
const loadFxLevel = (): FxLevel => { const v = readText(KEYS.fx); return v === 'short' || v === 'off' ? v : 'full'; };

/** The models that can throw Explosives: those with the EXPLOSIVES/GRENADES keyword, else (the unit has it) every model. */
const explosiveModels = (u: UnitState) => {
  const ms = alive(u);
  const kw = ms.filter((m) => m.keywords.some((k) => k === 'GRENADES' || k === 'EXPLOSIVES'));
  return kw.length ? kw : ms;
};

type Mode =
  | { k: 'place'; unitId: string; how: 'deploy' | 'infiltrate' | 'ingress' | 'deepStrike' | 'disembark'; rapid?: boolean | 'free'; transportId?: string }
  | { k: 'move'; unitId: string; kind: 'normal' | 'advance' | 'fallback' | 'scout' | 'extra' | 'surge'; fly: boolean }
  | { k: 'shoot'; unitId: string; smode: ShootMode; target: string | null; useCQ: boolean; profile: Record<string, number>; overwatch?: boolean; skip?: string[] }
  | { k: 'charge'; unitId: string; targets: string[]; fly?: boolean; heroic?: 'leap' | 'fray' }
  | { k: 'pile'; unitId: string; kind: 'pileIn' | 'consolidate'; overrun?: boolean }
  | { k: 'fight'; unitId: string; target: string | null; weapon?: string; epic: boolean; profile?: Record<string, number>; split?: boolean }
  | { k: 'explosives'; unitId: string; target: string | null }
  | { k: 'crush'; unitId: string }
  | { k: 'deathstrike-target'; unitId: string };

const PHASE_TH: Record<string, string> = {
  deploy: 'DEPLOYMENT', command: 'COMMAND', movement: 'MOVEMENT', shooting: 'SHOOTING', charge: 'CHARGE', fight: 'FIGHT', gameover: 'GAME OVER', formations: 'FORMATIONS',
};

const BUFFS: { kind: BuffKind; label: string }[] = [
  { kind: 'hit+1', label: '+1 Hit' }, { kind: 'hit-1', label: '−1 Hit' }, { kind: 'rerollHits1', label: 'Re-roll Hit 1' }, { kind: 'rerollHits', label: 'Re-roll Hits' },
  { kind: 'wound+1', label: '+1 Wound' }, { kind: 'rerollWounds1', label: 'Re-roll Wound 1' }, { kind: 'rerollWounds', label: 'Re-roll Wounds' },
  { kind: 'ap+1', label: '+1 AP' }, { kind: 'lethal', label: 'Lethal Hits' }, { kind: 'sustained1', label: 'Sustained 1' }, { kind: 'devastating', label: 'Dev Wounds' },
  { kind: 'ignoresCover', label: 'Ignores Cover' }, { kind: 'save+1', label: '+1 Save' }, { kind: 'fnp5', label: 'FNP 5+' }, { kind: 'fnp6', label: 'FNP 6+' }, { kind: 'damage-1', label: '−1 Damage' },
];

const startPaths = (u: UnitState): Paths => new Map(alive(u).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x, y: m.y }]]));
const placePaths = (pos: Map<string, Pt>): Paths => new Map([...pos].map(([id, p]) => [id, [p]]));
const lastPos = (d: Paths): Map<string, Pt> => new Map([...d].map(([id, p]) => [id, p[p.length - 1]]));
const mergePaths = (base: Paths, add: Paths): Paths => { const o = new Map(base); for (const [k, v] of add) o.set(k, v); return o; };
const pName = (s: GameState, p: PlayerId) => {
  const pl = s.players[p];
  if (!pl) return p === 0 ? 'Side 1' : 'Side 2';
  if (pl.listName && pl.listName.trim()) return pl.listName;
  if (pl.name && !/^Player [12]$/i.test(pl.name) && !/^(Red|Blue) Bot$/i.test(pl.name)) return pl.name.replace(/ \(Bot\)$/, '').replace(/ Bot$/, '');
  return pl.factionName || (p === 0 ? 'Side 1' : 'Side 2');
};
/** What the look worker answers: progress while it plays the ways out, then the style. */
type LookMsg = { id: number; name?: string; values?: Record<string, number>; intents?: Intent[]; progress?: { name: string; value: number; done: number; total: number } };

const sg = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);
/** Short "+1 Hit" tags for an effect on a unit, and whether it helps that unit. */
function fxTags(e: Effect): [string, boolean][] {
  const o: [string, boolean][] = [];
  const att = e.attack === 'melee' ? ' melee' : e.attack === 'ranged' ? ' shoot' : '';
  const num = (v: number | undefined, name: string, goodUp = true) => { if (v) o.push([`${sg(v)} ${name}`, (v > 0) === goodUp]); };
  num(e.hit, `Hit${att}`); num(e.wound, `Wound${att}`); num(e.ap, 'AP'); num(e.strength, 'S'); num(e.attacks, 'A'); num(e.damage, 'D');
  num(e.move, 'M'); num(e.ld, 'Ld'); num(e.oc, 'OC'); num(e.toughness, 'T'); num(e.chargeBonus, 'Charge');
  if (e.reroll) o.push([`Re-roll${att}`, true]);
  for (const a of e.abilities ?? []) if (a !== 'psychic') o.push([a.replace(/\b\w/g, (c) => c.toUpperCase()), true]);
  const d = e.defend;
  if (d) {
    if (d.hit) o.push([`${sg(d.hit)} to be hit`, d.hit < 0]);
    if (d.wound) o.push([`${sg(d.wound)} to be wounded`, d.wound < 0]);
    if (d.ap) o.push([`AP ${sg(-d.ap)} vs it`, d.ap > 0]);
    if (d.damage) o.push(['−1 D vs it', true]);
    if (d.inv) o.push([`${d.inv}+ inv`, true]);
    if (d.fnp) o.push([`FNP ${d.fnp}+`, true]);
    if (d.save) o.push([`${sg(d.save)} Sv`, d.save > 0]);
    if (d.cover) o.push(['Cover', true]);
  }
  if (e.fightsFirst) o.push(['Fights first', true]);
  if (e.stealth) o.push(['Stealth', true]);
  if (e.loneOperative) o.push(['Lone Op', true]);
  if (e.cannotFallBack) o.push(['No Fall Back', false]);
  if (e.noOverwatch) o.push(['No Overwatch', false]);
  if (e.grounded) o.push(['Grounded', false]);
  if (e.fightOnDeath) o.push([`Fight on death ${e.fightOnDeath}+`, true]);
  if (e.pileIn) o.push([`Pile in ${e.pileIn}"`, true]);
  if (e.critHitOn) o.push([`Crit hit ${e.critHitOn}+`, true]);
  return o;
}
const PACT_BONUSES = 'Pact bonuses: 1+ re-roll Hit 1s · 3+ re-roll Wound 1s · 5+ [LETHAL HITS] + [SUSTAINED HITS 1] in melee · 7+ Critical Hits on 5+';
const BUFF_TAG: Partial<Record<BuffKind, [string, boolean]>> = {
  'hit+1': ['+1 Hit', true], 'hit-1': ['−1 Hit', false], 'wound+1': ['+1 Wound', true], 'wound-1': ['−1 Wound', false],
  rerollHits1: ['Re-roll Hit 1s', true], rerollHits: ['Re-roll Hits', true], rerollWounds1: ['Re-roll Wound 1s', true], rerollWounds: ['Re-roll Wounds', true],
  'ap+1': ['+1 AP', true], lethal: ['Lethal Hits', true], sustained1: ['Sustained 1', true], devastating: ['Dev Wounds', true], ignoresCover: ['Ignores Cover', true],
  fnp4: ['FNP 4+', true], fnp5: ['FNP 5+', true], fnp6: ['FNP 6+', true], 'save+1': ['+1 Sv', true], 'damage-1': ['−1 D vs it', true], smoke: ['Smoke', true],
  'enemyHit-1': ['−1 to be hit', true], 'enemyWound-1': ['−1 to be wounded', true], 'enemyAp-1': ['AP −1 vs it', true], cover: ['Cover', true],
  fightsFirst: ['Fights first', true], 'advanceCharge+1': ['+1 Adv/Charge', true],
};

export function GameScreen({ initial, onExit, onWatchReplay, replay = false, replayIndex = 0, replayCount = 1, replayStates, onReplaySeek }: { initial: GameState; onExit: () => void; onWatchReplay?: (frames: GameState[]) => void; replay?: boolean; replayIndex?: number; replayCount?: number; replayStates?: GameState[]; onReplaySeek?: (index: number) => void }) {
  const replayFrames = useRef(replay ? [] : [structuredClone(initial)]);
  const recordReplayCommit = useCallback((next: GameState, undone: boolean) => {
    if (replay) return;
    if (undone) {
      if (replayFrames.current.length > 1) replayFrames.current.pop();
    } else replayFrames.current.push(structuredClone(next));
  }, [replay]);
  const { state: s, act, undo, canUndo } = useGame(initial, !replay, replay, recordReplayCommit);
  const [discardPick, setDiscardPick] = useState<string[]>([]);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const replayEvents = useMemo(() => {
    if (!replayStates || replayIndex === 0) return [];
    const previous = replayStates[replayIndex - 1];
    return (replayStates[replayIndex]?.fx ?? []).filter((e) => e.seq > (previous?.fxSeq ?? 0));
  }, [replayIndex, replayStates]);
  const replayDelay = replayFrameDuration(replayEvents);
  useEffect(() => {
    if (!replayPlaying || replayIndex + 1 >= replayCount) {
      if (replayIndex + 1 >= replayCount) setReplayPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => onReplaySeek?.(replayIndex + 1), replayDelay);
    return () => window.clearTimeout(timer);
  }, [replayPlaying, replayIndex, replayCount, onReplaySeek, replayDelay]);
  // idle lives in the game itself (both sides in s.bots), so saves, dice and reactions all go to the bot and it
  // survives leaving and continuing the battle
  const autoPlay = !!s.idleBots;
  const bots: PlayerId[] = useMemo(() => s.bots ?? (s.botPlayer != null ? [s.botPlayer] : []), [s.bots, s.botPlayer]);
  const spectate = bots.length === 2;
  const actingBot = replay ? null : bots.find((b) => botShouldAct(s, b)) ?? null;
  const [speed, setSpeed] = useState<0 | 1 | 2>(autoPlay ? 2 : 1); // bot-vs-bot: pause / normal / fast
  // the player hurries the bot's turn along: shorter pauses between its steps, results-only reports
  const [rush, setRush] = useState(autoPlay);
  const abortThinkingRef = useRef<(() => void) | null>(null);
  const [coach, setCoachRaw] = useState(loadCoach);
  const setCoach = (c: ReturnType<typeof loadCoach>) => { setCoachRaw(c); saveCoach(c); };
  const [showMenu, setShowMenu] = useState(false);
  const [pickedAct, setPickedAct] = useState<string | null>(null); // a mission action chosen but not yet confirmed (Plunder ...)
  const [showCards, setShowCards] = useState(false);
  const [cardSide, setCardSide] = useState<PlayerId | null>(null); // whose cards the card viewer shows
  const [showGoals, setShowGoals] = useState(true);
  const [showMissions, setShowMissions] = useState(false);
  const traySwipeStart = useRef<{ id: number; y: number } | null>(null);
  // how much the screen tells about each attack (the player's choice, kept on this device), and sound on/off
  const [fxLevel, setFxLevelRaw] = useState<FxLevel>(loadFxLevel);
  const setFxLevel = (v: FxLevel) => { setFxLevelRaw(v); writeText(KEYS.fx, v); };
  const [sound, setSound] = useState(soundOn());
  const [fastShooting, setFastShootingRaw] = useState<boolean>(() => readText(KEYS.fastShooting) === 'true');
  const setFastShooting = (v: boolean) => {
    setFastShootingRaw(v);
    writeText(KEYS.fastShooting, String(v));
    act((g) => { g.defenderRolls = !v; g.pickRerolls = !v; });
  };

  useEffect(() => {
    if (fastShooting && s.defenderRolls !== false) {
      act((g) => { g.defenderRolls = false; }, true);
    }
  }, [fastShooting, s.defenderRolls]);

  // outside Fast mode a person chooses their ability re-rolls (which dice, or none); in Fast mode they resolve at once
  useEffect(() => {
    if (!spectate && s.pickRerolls !== !fastShooting) act((g) => { g.pickRerolls = !fastShooting; }, true);
  }, [fastShooting, s.pickRerolls, spectate]);

  useEffect(() => {
    const charged = new Set(s.units.filter((u) => u.declaredCharge).map((u) => `${s.turn}:${u.id}`));
    setCrushDeclined((previous) => {
      const next = new Set([...previous].filter((key) => charged.has(key)));
      return next.size === previous.size && [...previous].every((key) => next.has(key)) ? previous : next;
    });
  }, [s.turn, s.units]);

  useEffect(() => {
    // Fast mode resolves an attack at once, but not while the target's player is being asked about a stratagem ("just after
    // an enemy unit has selected its targets": before any dice); it carries on when the question is answered
    if (fastShooting && s.attack && s.window?.kind !== 'stratReaction') {
      const at = s.attack;
      const attacker = s.units.find((u) => u.id === at.attackerId);
      act((g) => {
        resolveAll(g);
        finishAttack(g);
        if (at.kind === 'overwatch') closeWindow(g);
        if (at.kind === 'fight' && attacker) {
          concludeFight(g, attacker.id);
        }
      }, true);
      setMode(null);
      if (!spectate && at.kind === 'shoot' && attacker && !unfiredWeaponNames(attacker).length) setSel(null);
    }
  }, [fastShooting, s.attack, s.window?.kind]);
  const [shake, setShake] = useState(0);
  const [reporting, setReporting] = useState(false); // an attack is being told on screen: the bot waits for it
  const [summary, setSummary] = useState<RoundTally | null>(null); // the round just played, in numbers
  // what the bot means to attack in its coming turn (from thinking during the player's turn), shown on request
  // Faction voice lines / barks disabled to eliminate clutter and unwanted re-renders
  const speak = (_p?: PlayerId, _ev?: VoiceEvent, _names?: { u?: string; t?: string }) => {};

  // engine errors become a message instead of a crash
  useEffect(() => {
    const onErr = (e: Event) => flash(`Not allowed: ${(e as CustomEvent).detail}`);
    const onSave = () => flash('This battle could not be saved on this device (storage full or blocked): finish it before closing');
    window.addEventListener('game-error', onErr);
    window.addEventListener('save-error', onSave);
    return () => { window.removeEventListener('game-error', onErr); window.removeEventListener('save-error', onSave); };
  }, []);

  // single-player: let the bot take its steps one at a time so the board animates
  const [rolling, setRolling] = useState(false); // a big dice roll is on screen: the bot waits for it
  // the bot looks ahead (plays its turn a few ways on copies) in a worker; the main thread never rolls out itself
  const [thinking, setThinking] = useState(false);
  const [explain, setExplain] = useState<string | null>(null); // the ability whose rule text is open
  const [stepping, setStepping] = useState(false); // the worker is working out the bot's next step
  const stepOnMain = useRef(false); // the worker failed once: the bot thinks on the main thread from then on
  const styleRef = useRef<{ p: PlayerId; name: string } | null>(null); // the style the bot picked for this turn
  const sRef = useRef(s);
  sRef.current = s;
  const worker = useMemo(() => {
    setLookahead(false);
    try { return new LookWorker(); } catch { return null; }
  }, []);
  useEffect(() => () => worker?.terminate(), [worker]);
  const isMobileScreen = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)')?.matches;
  // the player is reading (mission cards, the menu, a rule): the game waits instead of moving under them
  const viewing = showCards || showMissions || showMenu || !!explain || !!summary;
  useEffect(() => {
    if (replay || !bots.length || rolling || reporting || thinking || stepping || viewing || s.phase === 'gameover' || (spectate && speed === 0)) return;
    const who = actingBot;
    // start of a bot's Movement phase: pick how to play the turn before moving anything
    if (who !== null && s.phase === 'movement' && s.active === who && !styleChosen(s)) {
      const done = (name: string, intents: Intent[] = []) => {
        abortThinkingRef.current = null;
        setThinking(false);
        styleRef.current = { p: who, name };
        act((g) => { if (!styleChosen(g)) applyStyle(g, who, name); }, true);
        // the commander says how it plays the turn, then what it goes for first
        speak(who, name as VoiceEvent);
        const first = intents.find((x) => s.units.some((u) => u.id === x.targetId && onBoard(u)));
        if (first) window.setTimeout(() => speak(who, 'target', { t: unitById(sRef.current, first.targetId).name }), 2400);
      };
      abortThinkingRef.current = () => {
        if (worker) worker.onmessage = null;
        done('steady');
      };
      const effectiveBudget = rush || isMobileScreen ? 0 : Math.min(lookBudget(s, who), 250);
      if (effectiveBudget <= 0) {
        done('steady');
        return;
      }
      if (!worker) { done('steady'); return; }
      setThinking(true);
      speak(who, 'think');
      const id = Math.random();
      // the worker stops looking by itself when the level's thinking time is up; this only catches a worker that hangs
      const fallback = window.setTimeout(() => { worker.onmessage = null; done('steady'); }, effectiveBudget + 600);
      worker.onmessage = (e: MessageEvent<LookMsg>) => {
        if (e.data.id !== id) return;
        if (e.data.progress) {
          const pr = e.data.progress;
          play('think', pr.done % 6);
          return;
        }
        window.clearTimeout(fallback);
        worker.onmessage = null;
        done(e.data.name ?? 'steady', e.data.intents);
      };
      worker.onerror = () => { window.clearTimeout(fallback); worker.onmessage = null; done('steady'); };
      try { worker.postMessage({ state: s, p: who, id, budget: effectiveBudget }); } catch { window.clearTimeout(fallback); done('steady'); }
      return;
    }
    // bot-vs-bot: nobody "has" the step (e.g. ending the fight phase) — let the driver move the game on
    const drive = who === null && spectate && !s.attack;
    if (who === null && !drive) return;
    const quick = s.phase === 'deploy' || s.phase === 'scouts' || s.phase === 'command' || s.window != null;
    // Asynchronous Staggered Queue: maintain smooth cadence, scaled by autoSpeed multiplier
    const autoMult = (s as any).autoSpeed === 4 ? 3.2 : (s as any).autoSpeed === 2 ? 1.8 : 1;
    const delay = (quick ? 40 : Math.max(80, Math.min(250, 220 / (spectate && speed === 2 ? 1.5 : 1) / (rush ? 1.6 : 1)))) / autoMult;
    const onMain = () => {
      act((g) => {
        if (who === null) {
          if (botShouldAct(g, g.active)) botStep(g, g.active);
          else botAct(g);
        } else {
          // Asynchronous single-unit step: process exactly 1 unit per tick so animations and dice rolls resolve smoothly
          botStep(g, who);
        }
        return g;
      }, true);
    };
    const t = window.setTimeout(() => {
      // the bot's thinking (a unit's move can take a second or more on a phone) runs in the worker: the screen stays live
      if (!worker || stepOnMain.current) { onMain(); return; }
      const sent = s;
      const id = Math.random();
      setStepping(true);
      // a slow phone can take many seconds over a big unit's move in a 2000+ point game: only a worker that hangs is given
      // up on (giving up early switched the bot to the screen's thread for good, and that froze the game)
      const giveUp = window.setTimeout(() => { worker.onmessage = null; setStepping(false); stepOnMain.current = true; if (sRef.current === sent) onMain(); }, 90000);
      worker.onmessage = (e: MessageEvent<{ id: number; state: GameState | null; error?: string | null }>) => {
        if (e.data.id !== id) return;
        window.clearTimeout(giveUp);
        worker.onmessage = null;
        setStepping(false);
        if (sRef.current !== sent) return; // the game changed meanwhile (undo …): the next round of this effect asks again
        const next = e.data.state;
        if (!next) { stepOnMain.current = true; onMain(); return; }
        act((g) => { Object.assign(g, next); }, true);
      };
      worker.onerror = () => { window.clearTimeout(giveUp); worker.onmessage = null; setStepping(false); stepOnMain.current = true; if (sRef.current === sent) onMain(); };
      try { worker.postMessage({ kind: 'step', state: s, who, id, style: styleRef.current ?? undefined }); }
      catch { window.clearTimeout(giveUp); worker.onmessage = null; setStepping(false); stepOnMain.current = true; onMain(); }
    }, delay);
    return () => window.clearTimeout(t);
  }, [s, actingBot, act, rolling, reporting, thinking, stepping, viewing, worker, speed, spectate, bots.length, rush, replay]); // eslint-disable-line react-hooks/exhaustive-deps
  // the hurry lasts for the bot's turn only
  useEffect(() => { if (actingBot === null && !spectate) setRush(false); }, [actingBot, spectate]);
  useEffect(() => { stepOnMain.current = false; }, [s.turn, s.phase]);
  // what happens on the table, in the bot commander's words: kills and losses, objectives changing hands, charges
  const heard = useRef({ fx: s.fxSeq ?? 0, log: s.log.length, ctrl: s.objectives.map((o) => o.controller) });
  useEffect(() => {
    const h = heard.current;
    if (!bots.length) return;
    if ((s.fxSeq ?? 0) < h.fx) h.fx = s.fxSeq ?? 0;
    if (s.log.length < h.log) h.log = s.log.length;
    for (const e of s.fx ?? []) {
      if (e.seq <= h.fx || e.kind !== 'attack' || !e.report?.destroyed) continue;
      const victim = (1 - e.owner) as PlayerId;
      if (bots.includes(e.owner)) speak(e.owner, 'kill', { t: e.report.target });
      else if (bots.includes(victim)) speak(victim, 'loss', { u: e.report.target });
    }
    h.fx = Math.max(h.fx, s.fxSeq ?? 0);
    s.objectives.forEach((o, i) => {
      const was = h.ctrl[i];
      if (o.controller === was || o.type === 'home' || s.round < 1 || s.phase === 'deploy' || s.phase === 'scouts') return;
      if (o.controller !== null && bots.includes(o.controller)) speak(o.controller, 'objective');
      else if (was !== null && was !== undefined && bots.includes(was)) speak(was, 'objectiveLost');
    });
    h.ctrl = s.objectives.map((o) => o.controller);
    for (const l of s.log.slice(h.log)) {
      const m = /^(.+?) charges successfully/.exec(l.text);
      if (m && l.player !== null && bots.includes(l.player)) speak(l.player, 'charge', { u: m[1] });
    }
    h.log = s.log.length;
  }, [s]);

  // between battle rounds: the round just played, in numbers (and the commander sizes up the battle)
  const vpNow = (): [number, number] => [s.players[0].vp + s.players[0].secVp, s.players[1].vp + s.players[1].secVp];
  const roundStart = useRef<{ round: number; vp: [number, number] }>({ round: s.round, vp: vpNow() });
  useEffect(() => {
    const r = roundStart.current;
    if (s.round < r.round) { roundStart.current = { round: s.round, vp: vpNow() }; return; }
    if (s.phase === 'gameover' || s.round <= r.round || (s.phase !== 'command' && s.phase !== 'movement')) return;
    if (r.round >= 1 && fxLevel !== 'off') setSummary(tally(s, r.round, r.vp));
    roundStart.current = { round: s.round, vp: vpNow() };
    for (const b of bots) speak(b, (advantage(s) >= 0.5) === (b === 0) ? 'ahead' : 'behind');
  }, [s.round, s.phase]); // eslint-disable-line react-hooks/exhaustive-deps
  // bot against bot: the summary goes away by itself
  useEffect(() => { if (!summary || !spectate) return; const tm = window.setTimeout(() => setSummary(null), 4000); return () => window.clearTimeout(tm); }, [summary, spectate]);
  const [finalSeen, setFinalSeen] = useState(replay);
  const loggedRef = useRef(replay || initial.phase === 'gameover');
  useEffect(() => {
    if (replay || s.phase !== 'gameover') return;
    for (const b of bots) speak(b, s.winner === b ? 'win' : 'lose');
    play(s.winner !== null && s.winner !== 'draw' && !bots.includes(s.winner) ? 'vp' : 'turn');

    if (!loggedRef.current) {
      loggedRef.current = true;
      const record: BattleRecord = {
        id: 'battle-' + Date.now(),
        timestamp: Date.now(),
        mode: 'simulator',
        players: ([0, 1] as const).map((p) => ({
          name: pName(s, p),
          faction: s.players[p].factionId ?? s.players[p].name,
          score: s.players[p].vp + (s.players[p].secVp ?? 0),
          cp: s.players[p].cp,
          isWinner: s.winner === p,
        })),
        turn: s.turn,
        maxTurns: s.maxRounds ?? 5,
        layoutName: s.deploymentId ? ('Layout ' + s.deploymentId) : 'Standard Layout',
        summary: 'Final VP: ' + (s.players[0].vp + (s.players[0].secVp ?? 0)) + ' - ' + (s.players[1].vp + (s.players[1].secVp ?? 0)),
        replayState: {
          seed: s.rng,
        },
      };
      saveBattleLog(record);
      const timeline = [...replayFrames.current];
      if (timeline.at(-1)?.phase !== 'gameover') timeline.push(structuredClone(s));
      void compressReplayTimeline(timeline).then((encoded) => {
        saveBattleLog({ ...record, replayState: { seed: s.rng, timeline: encoded } });
        window.dispatchEvent(new CustomEvent('battle-logs-updated'));
      }).catch((error: unknown) => {
        console.error('Could not save replay timeline', error);
        window.dispatchEvent(new CustomEvent('game-error', { detail: error instanceof Error ? error.message : String(error) }));
      });
    }
  }, [s.phase, replay]); // eslint-disable-line react-hooks/exhaustive-deps

  // auto rules: the player only moves and shoots; the app takes every other decision of theirs as it comes up
  const autoWho = ([0, 1] as PlayerId[]).find((p) => autoDue(s, p)) ?? null;
  useEffect(() => {
    if (replay || autoWho === null || rolling || thinking || viewing) return;
    const t = window.setTimeout(() => {
      act((g) => {
        let count = 0;
        while (count < 3 && onAuto(g, autoWho) && g.phase !== 'gameover' && !g.attack && !g.window) {
          autoStep(g, autoWho);
          count++;
        }
      }, true);
    }, s.phase === 'fight' ? 700 : 300);
    return () => window.clearTimeout(t);
  }, [s, autoWho, rolling, thinking, viewing, replay]); // eslint-disable-line react-hooks/exhaustive-deps
  // Pile-in and Consolidation are chosen in the phase panel (the bot's side does them by itself).
  const pileKey = s.fight && (s.fight.step === 'pileIn' || s.fight.step === 'consolidate') ? `${s.turn}:${s.fight.step}:${s.fight.stepPlayer}` : null;
  useEffect(() => {
    if (replay || !pileKey || s.manualPile || s.fight?.step === 'consolidate' || s.fight?.step === 'pileIn' || s.attack || s.window) return;
    const f = s.fight!;
    if (bots.includes(f.stepPlayer) || onAuto(s, f.stepPlayer)) return;
    const kind = f.step === 'pileIn' ? 'pileIn' : 'consolidate';
    const t = window.setTimeout(() => {
      const res = act((g) => {
        const gf = g.fight!;
        const units = boardUnits(g, gf.stepPlayer).filter((u) => !gf.movedThisStep.includes(u.id)
          && (kind === 'pileIn' ? pileInEligible(g, u) : consolidateEligible(g, u) && consolidateMode(g, u).mode));
        const moved = units.filter((u) => autoPileMove(g, u, kind)).map((u) => u.name);
        const waiting = kind === 'pileIn' && manualActs(g, gf.stepPlayer).some((m) => ['fightStartButton'].includes(m.def.spec.when));
        if (!waiting) { if (kind === 'pileIn') endPileInStep(g); else endConsolidateStep(g); }
        return { moved, waiting };
      });
      if (res.moved.length) flash(`${kind === 'pileIn' ? 'Pile-in' : 'Consolidate'} (auto): ${res.moved.join(', ')}`);
    }, 450);
    return () => window.clearTimeout(t);
  }, [pileKey, replay]); // eslint-disable-line react-hooks/exhaustive-deps

  const [sel, setSel] = useState<string | null>(null);
  const selUnit = sel ? s.units.find((u) => u.id === sel) ?? null : null;
  const [orderOfficerId, setOrderOfficerId] = useState<string | null>(null);
  const [orderTargetId, setOrderTargetId] = useState<string | null>(null);
  const [mode, setModeRaw] = useState<Mode | null>(null);
  const [draft, setDraft] = useState<Paths | null>(null);
  const [drawerMin, setDrawerMin] = useState(false); // phone: the bottom sheet folded down to its handle
  const [rrCollapsed, setRrCollapsed] = useState(false); // Risen Rubricae candidate drawer collapsed state
  // the joystick's loop outlives a render: it settles the latest draft when let go
  const draftRef = useRef<Paths | null>(null);
  draftRef.current = draft;
  const [check, setCheck] = useState<MoveCheck | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [sheetModel] = useState<string | undefined>();
  const taps = useRef<{ unitId?: string; modelId?: string; t: number[] }>({ t: [] });
  const [fly, setFly] = useState(false);
  const [showStrats, setShowStrats] = useState(false);
  const [crushDeclined, setCrushDeclined] = useState<Set<string>>(() => new Set());
  const [stratUnit, setStratUnit] = useState<string>('');
  const [stratPick, setStratPick] = useState<{ p: PlayerId; ids: string[] } | null>(null); // choosing a stratagem's unit on the map
  const [stratPlayer, setStratPlayer] = useState<PlayerId | null>(null); // whose stratagems the sheet shows (null = who acts now)
  // the bot decides its own CP: against the bot the sheet always shows the player's own stratagems
  const human: PlayerId | null = bots.length === 1 ? (bots[0] === 0 ? 1 : 0) : null;
  const openStrats = (p: PlayerId | null = null) => {
    const who = p !== null && !bots.includes(p) ? p : human ?? p;
    setStratPlayer(who); setStratUnit(sel && s.units.find((u) => u.id === sel)?.owner === (who ?? actor) ? sel : ''); setShowStrats(true);
  };
  const [freeAdvRR, setFreeAdvRR] = useState<string | null>(null);
  const [actPick, setActPick] = useState<string | null>(null);
  const [focusUnit, setFocusUnit] = useState<string | null>(null);

  interface UnitGroup {
    key: string;
    name: string;
    sample: UnitState;
    units: UnitState[];
    count: number;
  }

  const groupUnits = (units: UnitState[]): UnitGroup[] => {
    const map = new Map<string, UnitGroup>();
    for (const u of units) {
      const key = `${u.name}|${u.startingStrength}|${u.owner}|${unitKitSignature(u)}`;
      const cur = map.get(key);
      if (cur) {
        cur.units.push(u);
        cur.count++;
      } else {
        map.set(key, { key, name: u.name, sample: u, units: [u], count: 1 });
      }
    }
    return [...map.values()];
  };


  const setMode = (m: Mode | null, d: Paths | null = null) => { setModeRaw(m); setDraft(d); setCheck(null); joyOff.current = { x: 0, y: 0 }; turnRef.current = 0; setTurnState(0); };
  // moving without a finger over the models: the joystick walks the unit (how far it has gone from where it stood)
  const joyOff = useRef<Pt>({ x: 0, y: 0 });
  // the turn dial: the unit's formation is turned this far (radians) round its centre on top of the joystick's slide
  const [turn, setTurnState] = useState(0);
  const turnRef = useRef(0);
  const setTurn = (v: number) => { turnRef.current = v; setTurnState(v); };
  // how far the player turned the moving unit's long bases, so Cancel can turn them back
  const turned = useRef(0);
  const recheck = useRef(false);
  // ending a phase where nothing was done needs a second tap (protects against mis-taps)
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => { if (!armed) return; const tm = window.setTimeout(() => setArmed(null), 3500); return () => window.clearTimeout(tm); }, [armed]);
  /** The phase's way out: what is left undone shows under it, and ending with nothing done asks once more. */
  const endButton = (key: string, label: string, idle: boolean, why: string, note?: string) => {
    return (
      <div className="sticky-act">
        <button
          className={`btn primary big wide end-btn ${armed === key ? 'armed' : ''}`}
          onClick={() => {
              if (idle && armed !== key) { setArmed(key); flash(`${why} — tap again to confirm`); return; }
              setArmed(null);
              play('turn');
              setSel(null);
              setMode(null);
              setDraft(null);
              setCheck(null);
              setActPick(null);
              setStratPick(null);
              setTape({ on: false });
              act((g) => { if (g.phase === 'movement') autoEndMovement(g, g.active); endPhase(g); });
            }}
          >
            <span className="end-l">{armed === key ? `Confirm ${label}?` : label} <Icon name="next" /></span>
            {note && armed !== key && <span className="end-note">{note}</span>}
          </button>
      </div>
    );
  };
  const flashTimer = useRef<number | null>(null);
  const flash = (t: string) => {
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    setToast(t);
    flashTimer.current = window.setTimeout(() => {
      setToast((x) => (x === t ? null : x));
      flashTimer.current = null;
    }, 2600);
  };
  const shakeTimer = useRef<number | null>(null);
  const triggerShake = (lv: number) => {
    if (!lv) return;
    if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
    setShake(lv);
    shakeTimer.current = window.setTimeout(() => {
      setShake(0);
      shakeTimer.current = null;
    }, 420 + lv * 80);
  };
  useEffect(() => {
    return () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
      if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
    };
  }, []);
  // on a computer: Escape closes the sheet on top (or cancels what is being done), Ctrl+Z undoes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (e.key === 'Escape') {
        if (summary) setSummary(null);
        else if (showMenu) setShowMenu(false);
        else if (showStrats) setShowStrats(false);
        else if (showCards) setShowCards(false);
        else if (showMissions) setShowMissions(false);
        else if (sheet) setSheet(null);
        else if (tape.on) setTape({ on: false });
        else if (mode) setMode(null);
        else if (sel) setSel(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && canUndo) {
        e.preventDefault();
        undo(); setMode(null); flash('Undone one step');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const U = (id: string) => unitById(s, id);

  // Who has to act right now (hotseat hand-off).
  const fc = s.phase === 'fight' && s.fight?.step === 'fight' ? fightCandidates(s) : null;
  const actor: PlayerId = s.window ? s.window.player
    : s.phase === 'deploy' ? s.deployTurn
    : s.phase === 'fight' && s.fight ? (s.fight.step === 'fight' ? fc?.player ?? s.active : s.fight.stepPlayer)
    : s.active;

  const modeUnit = mode ? U(mode.unitId) : null;

  // ---------- board interaction ----------

  const chargeOpts = useMemo(() => {
    if (mode?.k !== 'charge') return [];
    const u = U(mode.unitId);
    return chargeTargetOptions(s, u, mode.heroic === 'leap' ? { onlyChargedThisPhase: true } : mode.heroic === 'fray' ? { within: 6 } : {}).map((x) => x.id);
  }, [s, mode]);

  const shootTargets = useMemo(() => {
    if (mode?.k !== 'shoot') return [];
    const u = U(mode.unitId);
    // Fire Overwatch: only a unit that moved or was set up this turn
    const pool = mode.overwatch ? overwatchTargets(s, u.owner) : boardUnits(s, other(u.owner));
    return pool.filter((t) => {
      if (mode.smode === 'closeQuarters') return engagedEnemies(s, u).includes(t) || alive(u).some((m) => m.keywords.includes('VEHICLE') || m.keywords.includes('MONSTER'));
      if (mode.smode === 'indirect') return true;
      if (mode.smode === 'snap' && unitDistance(u, t) > RULES.snapShooting.range) return false;
      return alive(u).some((m) => unitVisibleTo(s, m, t));
    }).filter((t) => {
      const r = buildShootPools(s, u.id, t.id, { mode: mode.smode, useCloseQuarters: mode.useCQ, profile: mode.profile });
      return !r.error && r.pools.length > 0;
    }).map((t) => t.id);
  }, [s, mode]);

  const fightTargets = useMemo(() => mode?.k === 'fight' ? fightRemaining(s, U(mode.unitId)).map((t) => t.id) : [], [s, mode]);
  const explosiveTargets = useMemo(() => {
    if (mode?.k !== 'explosives') return [];
    const u = U(mode.unitId);
    const flags = unitFlags(s, u);
    const maxRange = flags.gheistskull && !u.used?.['Gheistskull'] ? 18 : 8;
    // 15.05: one EXPLOSIVES/GRENADES model of the unit must be within range of the target and see it
    return boardUnits(s, other(u.owner)).filter((t) => !isEngaged(s, t) && explosiveModels(u).some((m) => alive(t).some((e) => baseDist(m, e) <= maxRange + 1e-6) && unitVisibleTo(s, m, t))).map((t) => t.id);
  }, [s, mode]);
  const crushTargets = useMemo(() => mode?.k === 'crush' ? engagedEnemies(s, U(mode.unitId)).map((t) => t.id) : [], [s, mode]);

  const eligibleChargeUnits = useMemo(() => {
    if (s.phase !== 'charge') return new Set<string>();
    const activeUnits = s.units.filter((u) => u.owner === s.active && onBoard(u) && !u.declaredCharge);
    const set = new Set<string>();
    for (const u of activeUnits) {
      if (!chargeEligibility(s, u)) set.add(u.id);
    }
    return set;
  }, [s.phase, s.turn, s.active, s.units]);

  // Thousand Sons: the player picks their Rituals at the start of the Shooting phase (sorcerer, Ritual, target, Channel)
  const [rit, setRit] = useState<RitPick>({});
  const disAt = useRef(-1); // which spot around the transport the draft is on (Auto place / the arrows step through them)
  const disSpots = useRef<{ key: string; spots: Map<string, Pt>[] }>({ key: '', spots: [] });
  const ritualOn = !mode && s.phase === 'shooting' && decides(s, s.active) && !bots.includes(s.active) && ritualsPending(s, s.active);
  const ritCasters = useMemo(() => (ritualOn ? casters(s, s.active) : []), [s, ritualOn]);
  const ritActiveCaster = useMemo(() => ritCasters.find((x) => x.model.id === rit.model) ?? null, [ritCasters, rit.model]);
  const ritActiveLeft = useMemo(() => (ritActiveCaster ? ritualsLeft(s, s.active, ritActiveCaster) : []), [s, ritActiveCaster]);
  const ritActiveRitual = useMemo(() => (ritActiveLeft.find((x) => x.id === rit.ritual) ?? null), [ritActiveLeft, rit.ritual]);
  const ritActiveTargets = useMemo(() => (ritActiveCaster && ritActiveRitual ? ritualTargets(s, ritActiveCaster, ritActiveRitual) : []), [s, ritActiveCaster, ritActiveRitual]);

  // on the map: the sorcerers glow until one is picked, then the units its Ritual can target
  const ritMap = useMemo(() => {
    if (!ritualOn) return null;
    const cs = ritCasters;
    const c = ritActiveCaster;
    const r = ritActiveRitual;
    const tg = ritActiveTargets.map((t) => t.id);
    return { cs, c, tg, targets: c && r ? tg : [...new Set(cs.map((x) => x.unit.id))], picked: c && r ? (rit.target ? [rit.target] : []) : c ? [c.unit.id] : [] };
  }, [ritualOn, ritCasters, ritActiveCaster, ritActiveRitual, ritActiveTargets, rit.target]);
  // who may fire overwatch, worked out once per game state (the board redraws many times per state while it animates)
  const owNow = useMemo(() => (s.window?.kind === 'fireOverwatch' ? overwatchCandidates(s, s.window.player) : []), [s]);
  const heroicWindow = !mode && s.window?.kind === 'heroicIntervention' ? s.window : null;
  const heroicPick = heroicWindow ? heroicCandidates(s, heroicWindow.player) : [];
  const heroicNumbers = Object.fromEntries(heroicPick.map((u, i) => [u.id, i + 1]));
  const actTargets = actPick ? (manualActs(s, actor).find((m) => `${m.def.holder.id}|${m.def.key}` === actPick)?.targets.map((t) => t.id) ?? []) : [];
  const targets = s.window?.kind === 'pickUnit' ? s.window.units
    : stratPick ? stratPick.ids
    : actPick ? actTargets
    : (!mode && s.window?.kind === 'fireOverwatch' && s.window.player === actor) ? owNow.map((u) => u.id)
    : ritMap ? ritMap.targets
    : heroicPick.length ? heroicPick.map((u) => u.id)
    : mode?.k === 'shoot' ? shootTargets
    : mode?.k === 'charge' ? chargeOpts
    : mode?.k === 'fight' ? fightTargets
    : mode?.k === 'explosives' ? explosiveTargets
    : mode?.k === 'crush' ? crushTargets
    : [];
  const destinyRuinTargets = s.phase === 'shooting'
    ? s.units.filter((u) => u.owner !== s.active && u.timed?.some((t) => t.mark === "Destiny's Ruin" && t.by === s.active && t.turn === s.turn)).map((u) => u.id)
    : [];
  const picked = ritMap ? ritMap.picked : mode?.k === 'shoot' || mode?.k === 'fight' || mode?.k === 'explosives' ? (mode.target ? [mode.target] : []) : mode?.k === 'charge' ? mode.targets : [];

  const onTapUnit = (unitId: string, modelId?: string) => {
    // tap on a model / unit: select on battlefield (full datasheet is opened via the > arrow button)
    const now = performance.now(), tp = taps.current;
    const same = (tp.unitId === unitId) && (!modelId || !tp.modelId || tp.modelId === modelId);
    tp.t = same ? [...tp.t.filter((t) => now - t < 700), now] : [now];
    tp.unitId = unitId;
    tp.modelId = modelId;
    if (tape.on) {
      const m = U(unitId).models.find((x) => x.id === modelId && !x.dead) ?? alive(U(unitId))[0];
      if (m) measureTap({ x: m.x, y: m.y }, { u: unitId, m: m.id });
      return;
    }
    if (spectate || replay) {
      setSel(sel === unitId ? null : unitId);
      if (sel !== unitId) setFocusUnit(unitId);
      return;
    }
    if (actPick) {
      const actEntry = manualActs(s, actor).find((m) => `${m.def.holder.id}|${m.def.key}` === actPick);
      if (actEntry && actEntry.targets.some((t) => t.id === unitId)) {
        const hid = actEntry.def.holder.id;
        const res = act((g) => {
          const err = useActByKey(g, hid, actEntry.def.key, unitId);
          const gu = unitById(g, hid);
          return { err, move: gu.extraMove && gu.extraMove.phase === `${g.turn}:${g.phase}` && !g.window ? gu.extraMove.kind : null };
        });
        setActPick(null);
        if (res.err) flash(res.err);
        else flash(`${actEntry.def.holder.name}: ${actEntry.label}`);
        return;
      }
    }
    if (s.window?.kind === 'fireOverwatch' && s.window.player === actor) {
      const ows = overwatchCandidates(s, s.window.player);
      if (ows.some((c) => c.id === unitId)) {
        setSel(unitId);
        setMode({ k: 'shoot', unitId, smode: 'snap', target: null, useCQ: false, profile: {}, overwatch: true });
        flash(`Fire Overwatch: select target for ${U(unitId).name}`);
        return;
      }
    }
    if (stratPick) {
      if (stratPick.ids.includes(unitId)) { setSel(unitId); setStratPlayer(stratPick.p); setStratUnit(unitId); setShowStrats(true); setStratPick(null); }
      else flash('Tap a highlighted unit (or Cancel)');
      return;
    }
    if (ritMap) {
      // a Ritual target, or a sorcerer (tapping its unit again cycles through the sorcerers in it)
      if (ritMap.tg.includes(unitId)) { setRit({ ...rit, target: unitId }); setSel(unitId); return; }
      const inUnit = ritMap.cs.filter((x) => x.unit.id === unitId);
      if (inUnit.length) {
        const c = inUnit.find((x) => x.model.id === modelId) ?? inUnit[(inUnit.findIndex((x) => x.model.id === rit.model) + 1) % inUnit.length];
        setRit({ model: c.model.id });
        setSel(unitId);
        return;
      }
    }
    if (mode && targets.includes(unitId)) {
      if (mode.k === 'charge') {
        // one tap: the models are moved in by themselves as a draft; the player can drag any model to fix it
        // (an auto move can drop a model off an objective), then confirms
        const ch = mode;
        const cu = U(ch.unitId);
        const targetsNow = ch.targets.includes(unitId) ? ch.targets : [...ch.targets, unitId];
        const roll = cu.chargeRoll ?? chargeReach(s, cu, targetsNow);
        let pth = mergePaths(startPaths(cu), autoApproach(s, cu, targetsNow.map(U), roll));
        pth = settleMove(s, cu, 'charge', pth, { targets: targetsNow, fly: ch.fly, maxFor: () => roll });
        setModeRaw({ ...ch, targets: targetsNow });
        setDraft(pth);
        const chk = validateMove(s, cu, 'charge', pth, { targets: targetsNow, fly: ch.fly });
        setCheck(chk.ok ? null : chk);
        setSel(cu.id);
        flash(chk.ok ? 'Models moved in: drag any model to adjust, then confirm' : 'Could not move in automatically: drag the models');
      }
      else if (mode.k === 'crush') {
        const u = U(mode.unitId);
        if (!hasKw(u, 'MONSTER') && !hasKw(u, 'VEHICLE')) {
          setMode(null);
          return;
        }
        const blocked = canUseStratagem(s, u.owner, 'crushing-impact', u);
        if (blocked) flash(blocked);
        else { const rolls = act((g) => crushingImpact(g, unitById(g, mode.unitId), unitId)); flash(`Crushing Impact: [${rolls.join(' ')}]`); setMode(null); }
      }
      else if (mode.k === 'shoot' || mode.k === 'fight' || mode.k === 'explosives') setModeRaw({ ...mode, target: unitId });
      return;
    }
    if (mode?.k === 'deathstrike-target') {
      const targetM = U(unitId)?.models.find((x) => x.id === modelId) ?? U(unitId)?.models[0];
      if (targetM) {
        act((g) => {
          const gu = unitById(g, mode.unitId);
          designateDeathstrikeTarget(g, gu, { x: targetM.x, y: targetM.y });
        });
        flash(`Deathstrike marker placed at (${targetM.x.toFixed(1)}, ${targetM.y.toFixed(1)})`);
        setMode(null);
        return;
      }
    }
    if (mode?.k === 'shoot') {
      const friendlyU = U(unitId);
      if (friendlyU && friendlyU.owner === s.active && friendlyU.id !== mode.unitId) {
        const smodes = shootingModes(s, friendlyU);
        if (!friendlyU.selectedToShoot && (smodes.length > 0 || hasDeathstrikeMissile(friendlyU))) {
          setSel(unitId);
          setFocusUnit(unitId);
          if (smodes.length > 0 && !hasDeathstrikeMissile(friendlyU)) {
            act((g) => autoSelectToShoot(g, unitById(g, unitId)));
            setMode({ k: 'shoot', unitId, smode: smodes[0], target: null, useCQ: false, profile: {} });
          } else {
            setMode(null);
          }
          return;
        } else if (friendlyU.selectedToShoot) {
          flash(`${friendlyU.name} has already shot this turn`);
          return;
        } else {
          flash(`${friendlyU.name} cannot shoot (no valid weapons or advanced)`);
          return;
        }
      }
    }
    if (!mode) {
      if (s.phase === 'shooting') {
        const targetU = U(unitId);
        const smodes = shootingModes(s, targetU);
        if (targetU.owner === s.active && !targetU.selectedToShoot && (smodes.length > 0 || hasDeathstrikeMissile(targetU))) {
          setSel(unitId);
          setFocusUnit(unitId);
          if (smodes.length > 0 && !hasDeathstrikeMissile(targetU)) {
            act((g) => autoSelectToShoot(g, unitById(g, unitId)));
            setMode({ k: 'shoot', unitId, smode: smodes[0] ?? 'normal', target: null, useCQ: false, profile: {} });
          }
          return;
        }
      }
      setSel(sel === unitId ? null : unitId);
      if (sel !== unitId) setFocusUnit(unitId);
    }
  };

  const measureTap = (p: Pt, ref?: { u: string; m: string }) => {
    setTape((tp) => (!tp.a || tp.b ? { on: true, a: p, ma: ref } : { ...tp, b: p, mb: ref }));
  };
  const onTapBoard = (p: Pt) => {
    if (tape.on) { measureTap(p); return; }
    if (mode?.k === 'deathstrike-target') {
      act((g) => {
        const gu = unitById(g, mode.unitId);
        designateDeathstrikeTarget(g, gu, p);
      });
      flash(`Deathstrike marker placed at (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`);
      setMode(null);
      return;
    }
    if (mode?.k === 'place') {
      const u = U(mode.unitId);
      // getting out: the legal spot round the transport nearest the tap (walls and enemies are already kept clear of)
      if (mode.how === 'disembark' && mode.transportId) {
        const spots = disembarkChoices(u, U(mode.transportId));
        if (spots.length) {
          const at = (q: Map<string, Pt>) => { const c = polyCentroid([...q.values()]); return Math.hypot(c.x - p.x, c.y - p.y); };
          let best = 0;
          spots.forEach((q, i) => { if (at(q) < at(spots[best])) best = i; });
          disAt.current = best;
          setDraft(placePaths(spots[best])); setCheck(null);
          return;
        }
      }
      let pos = formationAt(u, p, s.players[u.owner].role === 'defender');
      if (mode.how !== 'disembark') pos = nudgePlacement(s, u, pos, mode.how);
      setDraft(placePaths(pos));
      const chk = mode.how !== 'disembark' && mode.how !== 'ingress' ? validatePlacement(s, u, pos, mode.how) : null;
      setCheck(chk?.ok ? null : chk);
      return;
    }
    // a mission marker (Booby Trap, operation marker, Consecrated) says what it is when tapped
    const mk = !mode && s.markers.find((m) => Math.hypot(m.x - p.x, m.y - p.y) <= 1.2);
    if (mk) {
      const who = s.players[mk.owner].name;
      const what = mk.kind === 'trap'
        ? `Booby Trap (${who}): this terrain area is trapped. Its owner scores for an enemy unit destroyed after starting a turn in it (Death Trap).`
        : mk.kind === 'locate'
        ? `Operation marker (${who}, Locate and Deny): its owner scores 4VP when only one of their markers is left, held by their unit with no enemies in that terrain area.`
        : mk.kind === 'consecrate'
        ? `Consecrated objective (${who}): counts for the Consecrate primary, 1-2 consecrated = 3VP, 3+ = 6VP each turn.`
        : `${mk.kind} marker (${who})`;
      flash(what);
      return;
    }
    if (!mode) setSel(null);
  };

  const maxFor = (id: string) => {
    if (!mode || !modeUnit) return Infinity;
    const m = modeUnit.models.find((x) => x.id === id)!;
    if (mode.k === 'move') return maxMoveDistance(s, modeUnit, mode.kind, m, { fly: mode.fly });
    if (mode.k === 'charge') return chargeReach(s, modeUnit, mode.targets);
    if (mode.k === 'pile') return pileDistance(s, U(mode.unitId), mode.kind);
    return Infinity;
  };
  const draftKind: MoveKind | null = mode?.k === 'move' ? mode.kind : mode?.k === 'charge' ? 'charge' : mode?.k === 'pile' ? mode.kind : null;
  const draftOpts = mode?.k === 'move' ? { fly: mode.fly } : mode?.k === 'charge' ? { targets: mode.targets, fly: mode.fly } : {};
  /** While dragging: a model walks its route — a wall it can't cross is gone around (the detour counts against its
   *  move) or it stops where it can't go on; it never jumps through. */
  const walkDraft = (id: string, path: Pt[]): Pt[] => {
    if (!modeUnit || !draftKind || path.length < 2) return path;
    const m = modeUnit.models.find((x) => x.id === id);
    if (!m) return path;
    const opt = { fly: (mode?.k === 'move' || mode?.k === 'charge') ? mode.fly : undefined };
    if (!pathBlocked(s, modeUnit, draftKind, m, path, opt)) return path;
    return routeAround(s, modeUnit, draftKind, m, path[0], path[path.length - 1], maxFor(id), opt) ?? [path[0], path[0]];
  };
  /** After a drag: route around what can't be crossed and slide overlapping models back to base contact. */
  const settleDraft = (d: Paths): Paths => (modeUnit && draftKind
    ? settleMove(s, modeUnit, draftKind, d, { fly: (mode?.k === 'move' || mode?.k === 'charge') ? mode.fly : undefined, targets: mode?.k === 'charge' ? mode.targets : undefined, maxFor: (m) => maxFor(m.id) })
    : d);
  const onDragEnd = (d: Paths) => {
    if (mode?.k === 'place' && modeUnit && mode.how !== 'disembark') {
      // a model dragged into a wall, a ruin it can't stand in or another model shuffles to the nearest legal spot
      const pos = nudgePlacement(s, modeUnit, lastPos(d), mode.how);
      setDraft(placePaths(pos));
      const chk = validatePlacement(s, modeUnit, pos, mode.how);
      setCheck(chk.ok ? null : chk);
      return;
    }
    if (!modeUnit || !draftKind) return;
    const st = settleDraft(d);
    setDraft(st);
    const chk = validateMove(s, modeUnit, draftKind, st, draftOpts);
    setCheck(chk.ok ? null : chk);
  };
  // a turn lands in the next state: re-check the drafted spot with the new facing once it is there
  useEffect(() => {
    if (!recheck.current) return;
    recheck.current = false;
    if (draftRef.current) onDragEnd(draftRef.current);
  }, [s]);
  useEffect(() => { turned.current = 0; disAt.current = -1; }, [mode]);
  const turnDraft = (d: number) => {
    if (!modeUnit) return;
    act((g) => turnUnit(g, modeUnit.id, d, mode?.k === 'move'));
    turned.current += d;
    recheck.current = true;
  };
  const unTurn = () => {
    if (modeUnit && turned.current) act((g) => turnUnit(g, modeUnit.id, -turned.current, false));
    turned.current = 0;
  };
  const turnButtons = () => modeUnit && alive(modeUnit).some((m) => m.hl) ? (
    <>
      <button className="btn small" title="Turn 15° counter-clockwise" onClick={() => turnDraft(-Math.PI / 12)} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="rotateCcw" size={14} /></button>
      <button className="btn small" title="Turn 15° clockwise" onClick={() => turnDraft(Math.PI / 12)} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="rotateCw" size={14} /></button>
    </>
  ) : null;
  /** The furthest every model of the moving unit may go. */
  const slideMax = () => (modeUnit ? Math.min(...alive(modeUnit).map((m) => maxFor(m.id))) : 0);
  /**
   * Joystick: the unit walks the way the knob is pushed, never further than it may move. Pushed all the way it crosses
   * its whole move in about half a second (at least 14" a second); a light push creeps, for fine placing.
   */
  const joyMove = (x: number, y: number, dt: number) => {
    // setting a unit up: the stick slides the whole unit (no move limit); it settles clear of walls on release
    if (mode?.k === 'place' && draftRef.current) {
      const push = Math.min(1, Math.hypot(x, y));
      if (push <= 0) return;
      const step = 10 * Math.pow(push, 1.6) * dt;
      const d = draftRef.current;
      setDraft(new Map([...d].map(([id, p]) => { const q = p[p.length - 1]; return [id, [{ x: q.x + (x / push) * step, y: q.y + (y / push) * step }]]; })));
      if (check) setCheck(null);
      return;
    }
    if (!modeUnit || !draftKind) return;
    const max = slideMax();
    const push = Math.min(1, Math.hypot(x, y));
    if (push <= 0) return;
    const speed = Math.max(14, max / 0.5) * Math.pow(push, 1.6);
    let o = { x: joyOff.current.x + (x / push) * speed * dt, y: joyOff.current.y + (y / push) * speed * dt };
    const L = Math.hypot(o.x, o.y);
    if (L > max) o = { x: (o.x / L) * max, y: (o.y / L) * max };
    joyOff.current = o;
    setDraft(slidePaths(o, turnRef.current));
    if (check) setCheck(null);
  };
  /** Every model slides by `o` and the formation turns `th` radians round the unit's centre; the path bends along the turn. */
  const slidePaths = (o: Pt, th: number): Paths => {
    const ms = modeUnit ? alive(modeUnit) : [];
    const cx = ms.reduce((a, m) => a + m.x, 0) / (ms.length || 1), cy = ms.reduce((a, m) => a + m.y, 0) / (ms.length || 1);
    const steps = th === 0 ? 1 : 5;
    return new Map(ms.map((m) => {
      const pts = [{ x: m.x, y: m.y }];
      for (let k = 1; k <= steps; k++) {
        const a = (th * k) / steps, c = Math.cos(a), sn = Math.sin(a), f = k / steps;
        pts.push({ x: cx + (m.x - cx) * c - (m.y - cy) * sn + o.x * f, y: cy + (m.x - cx) * sn + (m.y - cy) * c + o.y * f });
      }
      return [m.id, pts];
    }));
  };
  // the last committed move can be reopened ("move further / fix it") while nothing else has happened since
  const [lastMove, setLastMove] = useState<{ mode: Mode; paths: Paths; after: GameState; label: string } | null>(null);
  const reopenMove = lastMove && lastMove.after === s && !s.window && U(lastMove.mode.unitId).owner === s.active ? lastMove : null;
  const redoButton = () => reopenMove && (
    <button className="btn small" onClick={() => { const lm = reopenMove; undo(); setLastMove(null); setSel(lm.mode.unitId); setMode(lm.mode, lm.paths); }}>
      <Icon name="undo" size={16} /> Adjust: {reopenMove.label}
    </button>
  );

  // Cover / Hidden badges and line-of-sight lines while choosing a shooting target
  const me: PlayerId = human ?? actor;
  const goals = useMemo(() => {
    return showGoals && s.phase !== 'deploy' ? s.players[me].secActive.map((id) => secondaryGoal(s, me, id)) : [];
  }, [showGoals, s, me]);

  const baseBadges = useMemo(() => {
    const b: Record<string, string[]> = {};
    for (const g of goals) for (const id of g.units) (b[id] ??= []).push(`Target: ${g.name}`);
    for (const u of s.units) for (const t of u.timed ?? []) if (t.mark && RITUAL_NAMES.has(t.mark) && onBoard(u)) (b[u.id] ??= []).push(t.mark);
    for (const u of s.units) {
      if (!onBoard(u)) continue;
      for (const t of u.timed ?? []) {
        if (t.label.startsWith('Order: ')) (b[u.id] ??= []).push(`[Order: ${t.label.slice(7)}]`);
      }
    }
    if (s.phase === 'shooting') {
      for (const pair of s.ftggPairs ?? []) {
        if (pair.turn === s.turn && pair.phase === s.phase) {
          (b[pair.spottedId] ??= []).push('[SPOTTED +1 BS]');
          (b[pair.observerId] ??= []).push('[OBSERVER]');
          (b[pair.guidedId] ??= []).push('[GUIDED]');
        }
      }
    }
    const stratNames = new Set([
      ...s.players.flatMap((P) => P.detachments.flatMap((d) => d.stratagems.map((st) => st.name))),
      ...RULES.coreStratagems.map((st) => st.name),
    ]);
    const currentPhaseKey = `${s.turn}:${s.phase}`;
    for (const u of s.units) {
      if (!onBoard(u)) continue;
      const ls = new Set([
        ...u.buffs.map((buff) => buff.label),
        ...(u.timed ?? []).map((x) => x.label),
        ...(u.activeStrats ?? []).filter((x) => x.phaseKey === currentPhaseKey).map((x) => x.name),
      ].filter((l): l is string => !!l && stratNames.has(l)));
      for (const l of ls) (b[u.id] ??= []).push(l);
    }
    return b;
  }, [goals, s]);

  // temporary buffs / debuffs (abilities, stratagems, marks) as "+1 Hit" / "−2\" M" tags under each unit
  // worked out once per game state (every unit's rules are read: costly to redo on each render)
  const { buffTags, riled, armyChips } = useMemo(() => withRuleCache(() => {
    const buffTags: Record<string, [string, boolean][]> = {};
    const riled: string[] = [];
    // buffs every unit of an army has (detachment rules, WAAAGH!) go on one card above the map, not on each unit
    const armyChips: [Map<string, { target: string; tags: string[] }>, Map<string, { target: string; tags: string[] }>] = [new Map(), new Map()];
    const chip = (p: PlayerId, label: string, target: string, tags: string[]) => {
      const m = armyChips[p];
      const existing = m.get(label);
      if (existing) {
        existing.tags = [...new Set([...existing.tags, ...tags])];
        if (existing.target === 'Every unit' && target !== 'Every unit') {
          existing.target = target;
        }
      } else {
        m.set(label, { target, tags });
      }
    };
    const formatTarget = (e: any, bearers?: any[]) => {
      if (e?.units && e.units.length > 0) {
        const clean = (e.units as string[]).map((u: string) => {
          return u
            .split('|')
            .map((part) => part.replace(/^name:/, '').trim())
            .join(' / ');
        }).join(', ');
        if (clean) return clean;
      }
      if (bearers && bearers.length > 0) {
        const names = [...new Set(bearers.map((m: any) => m.name || m.keywords?.find((k: string) => k === 'WARBOSS' || k === 'CHARACTER') || 'Character'))];
        return names.join(', ');
      }
      return 'Every unit';
    };
    for (const u of s.units) {
      if (!onBoard(u)) continue;
      // plus auras of other units that always apply (a conditional one only matters at the moment it holds)
      const auras = effectsFor(s, u).filter((a) => a.from && a.holder.id !== u.id && !a.e.if?.length).flatMap((a) => fxTags(a.e));
      // army-wide buffs on this unit: detachment rules and choices, doctrines, Blessings of Khorne (always-on parts)
      const own = new Set(u.abilities.map((a) => a.name));
      for (const a of effectsFor(s, u)) {
        if (a.from || a.holder.id !== u.id || own.has(a.label) || BLESSINGS.some((b) => b.name === a.label) || u.timed?.some((t) => t.label === a.label) || a.e.if?.length) continue;
        // Never put enemy debuffs or plagues into a player's army buffs
        const isEnemyDebuff = a.label === 'Afflicted' || a.label === 'Rattlejoint Ague' || a.label === 'Skullsquirm Blight' || a.label === 'Scabrous Soulrot';
        if (isEnemyDebuff) continue;
        const allTags = fxTags(a.e);
        if (allTags.some(([, good]) => !good)) continue;
        const t = allTags.map(([x]) => x);
        if (t.length) chip(u.owner, a.label, formatTarget(a.e, a.bearers), t);
      }
      const waaagh = u.abilities.some((a) => a.name === 'Waaagh!') && s.players[u.owner].riledUntilTurn >= s.turn;
      if (waaagh) chip(u.owner, 'WAAAGH!', 'Every unit', ['5+ inv', 'Assault', 'Adv & Charge']);
      const riledTags: [string, boolean][] = isRiled(s, u) && !waaagh ? [['5+ inv', true], ['Assault', true], ['Adv & Charge', true]] : [];
      if (s.players[u.owner].favoured === u.id) riledTags.push(['Favoured: re-roll Wounds', true]);
      const tags = [...riledTags, ...u.buffs.map((b) => BUFF_TAG[b.kind]).filter((x): x is [string, boolean] => !!x), ...(u.timed ?? []).flatMap((t) => fxTags(t.e)), ...auras];
      const seen = new Set<string>();
      const uniq = tags.filter(([t]) => !seen.has(t) && !!seen.add(t));
      if (uniq.length) buffTags[u.id] = uniq;
      if (u.abilities.some((a) => a.name === 'Waaagh!') || u.riledUntil !== undefined || u.timed?.some((t) => t.e.riled)) if (isRiled(s, u)) riled.push(u.id);
    }
    return { buffTags, riled, armyChips };
  }), [s]);

  const { badges, losLines, noLos } = useMemo(() => {
    const badges: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(baseBadges)) {
      badges[k] = [...v];
    }
    const losLines: { a: Pt; b: Pt; cover: boolean }[] = [];
    const noLos: string[] = [];
    if (mode?.k === 'shoot' && modeUnit) {
      const shooters = alive(modeUnit);
      for (const id of shootTargets.filter((x) => x === mode.target)) {
        const T = U(id);
        const b: string[] = [];
        if (shooters.some((m) => hasCover(s, m, T))) b.push('Cover −1 BS');
        if (alive(T).some((m) => isHidden(s, T, m))) b.push('Hidden');
        if (b.length) badges[id] = b;
      }
      for (const id of shootTargets) badges[id] = [`${unitDistance(modeUnit, U(id)).toFixed(1)}"`, ...(badges[id] ?? [])];
      if (mode.target) {
        const T = U(mode.target);
        for (const m of shooters) {
          const vis = alive(T).filter((t) => modelVisible(s, m, T, t));
          if (!vis.length) { noLos.push(m.id); continue; }
          const t = vis.reduce((x, y) => (baseDist(m, x) <= baseDist(m, y) ? x : y));
          losLines.push({ a: m, b: t, cover: hasCover(s, m, T) });
        }
      }
    }
    if (modeUnit && (mode?.k === 'charge' || mode?.k === 'fight' || mode?.k === 'explosives')) {
      for (const id of targets) badges[id] = [`${unitDistance(modeUnit, U(id)).toFixed(1)}"`, ...(badges[id] ?? [])];
    }
    return { badges, losLines, noLos };
  }, [baseBadges, mode, modeUnit, shootTargets, targets, s]);

  const quickActions = useMemo(() => {
    if (!sel || !selUnit) return undefined;
    if (spectate || replay) return undefined;
    // in the Fight phase the side whose pick it is acts, whoever's turn it is (the defender fights back)
    const picksNow = !!fc && !!selUnit && fc.player === selUnit.owner && fc.units.includes(selUnit);
    if (selUnit.owner !== s.active && !picksNow) return undefined;
    const actions: { label: string; icon?: string; primary?: boolean; onClick: () => void }[] = [];
    if (s.phase === 'movement' && onBoard(selUnit)) {
      if (selUnit.move && reopenMove && reopenMove.mode.unitId === selUnit.id) {
        actions.push({
          label: 'Undo Move',
          primary: true,
          onClick: () => {
            const lm = reopenMove;
            undo();
            setLastMove(null);
            setSel(lm.mode.unitId);
            setMode(lm.mode, lm.paths);
          },
        });
      } else if (!selUnit.move) {
        if (!isEngaged(s, selUnit)) {
          const mDist = (alive(selUnit)[0]?.profile.M ?? 0) + unitFlags(s, selUnit).move;
          actions.push({
            label: `Move ${mDist}"`,
            primary: true,
            onClick: () => {
              const ok = act((g) => {
                const gu = unitById(g, selUnit.id);
                if (!beginMove(g, gu, 'normal')) return false;
                return true;
              });
              if (ok) setMode({ k: 'move', unitId: selUnit.id, kind: 'normal', fly: fly && hasKw(selUnit, 'FLY') }, startPaths(selUnit));
              else flash(`${selUnit.name} must Remain Stationary`);
            },
          });
        } else {
          actions.push({
            label: 'Fall back',
            primary: true,
            onClick: () => {
              const ok = act((g) => {
                const gu = unitById(g, selUnit.id);
                if (!beginMove(g, gu, 'fallback')) return false;
                return true;
              });
              if (ok) setMode({ k: 'move', unitId: selUnit.id, kind: 'fallback', fly: fly && hasKw(selUnit, 'FLY') }, startPaths(selUnit));
            },
          });
        }
      }
    } else if (s.phase === 'charge' && onBoard(selUnit) && !selUnit.declaredCharge && !chargeEligibility(s, selUnit)) {
      actions.push({
        label: 'Charge',
        primary: true,
        onClick: () => {
          act((g) => autoDeclareCharge(g, unitById(g, selUnit.id), fly));
          setMode({ k: 'charge', unitId: selUnit.id, targets: [], fly }, startPaths(selUnit));
        },
      });
    } else if (s.phase === 'fight' && onBoard(selUnit) && !selUnit.fought && (isEngaged(s, selUnit) || selUnit.chargedTurn === s.turn)) {
      actions.push({
        label: 'Fight',
        primary: true,
        onClick: () => {
          const eng = fightRemaining(s, selUnit).map((e) => e.id);
          const tgt = eng.length === 1 ? eng[0] : (selUnit.chargeTargets?.length === 1 ? selUnit.chargeTargets[0] : null);
          setModeRaw({ k: 'fight', unitId: selUnit.id, target: tgt, epic: false });
        },
      });
    }
    // the unit's sheet opens from the unit bar; the map keeps only the phase's action
    return actions.length > 0 ? { unitId: selUnit.id, actions } : undefined;
  }, [sel, selUnit, s, fly, reopenMove, fc, spectate, replay]);

  // tape measure: tap two points on the board
  const [tape, setTape] = useState<{ on: boolean; a?: Pt; b?: Pt; ma?: { u: string; m: string }; mb?: { u: string; m: string } }>({ on: false });
  // between two models the tape measures base to base (how ranges work) and checks line of sight through terrain
  const tapeInfo = useMemo(() => {
    if (!tape.a || !tape.b) return null;
    const mOf = (r?: { u: string; m: string }) => (r ? s.units.find((u) => u.id === r.u)?.models.find((x) => x.id === r.m && !x.dead) : undefined);
    const ma = mOf(tape.ma), mb = mOf(tape.mb);
    const centre = Math.hypot(tape.a.x - tape.b.x, tape.a.y - tape.b.y);
    if (!ma || !mb) {
      const pt = (p: Pt) => ({ ...p, r: 0.01, keywords: [] } as unknown as ModelState);
      return { text: `${centre.toFixed(1)}"`, line: `Distance ${centre.toFixed(1)}" (point to point) · ${hasLos(s, pt(tape.a), pt(tape.b)) ? 'clear of obscuring terrain' : 'crosses obscuring terrain'}`, los: hasLos(s, pt(tape.a), pt(tape.b)) };
    }
    const tu = U(tape.mb!.u);
    const au = U(tape.ma!.u);
    const los = hasLos(s, ma, mb);
    const diffUnit = tape.ma!.u !== tape.mb!.u;
    const vis = diffUnit && modelVisible(s, ma, tu, mb);
    const otherVisibleInUnit = diffUnit && !vis && alive(tu).some((om) => om.id !== mb.id && (modelVisible(s, ma, tu, om) || alive(au).some((oa) => modelVisible(s, oa, tu, om))));
    let why = '';
    if (!los) {
      why = 'Not visible: obscured by terrain/wall';
      if (otherVisibleInUnit) why += ' · (Unit is targetable via other visible squadmates)';
    } else if (vis || !diffUnit) {
      why = 'Visible (in line of sight)';
    } else if (isHidden(s, tu, mb)) {
      why = 'In line of sight but Hidden: get within detection range';
      if (otherVisibleInUnit) why += ' · (Unit is targetable via other visible squadmates)';
    } else {
      why = 'Not visible';
      if (otherVisibleInUnit) why += ' · (Unit is targetable via other visible squadmates)';
    }
    return { text: `${baseDist(ma, mb).toFixed(1)}"`, line: `Base to base ${baseDist(ma, mb).toFixed(1)}" (centre to centre ${centre.toFixed(1)}") · ${why}`, los: los && (vis || !diffUnit) };
  }, [tape, s]);

  const rings: Ring[] = useMemo(() => {
    const r: Ring[] = [];
    if (mode?.k === 'charge' && modeUnit) {
      for (const m of alive(modeUnit)) r.push({ c: m, r: (modeUnit.chargeRoll ?? 0) + m.r, color: 'rgba(245,184,61,0.5)', dash: true });
    }
    // Keep-out distance while arriving or infiltrating: model circles mark enemy ranges.
    if (mode?.k === 'place' && modeUnit && (mode.how === 'deepStrike' || mode.how === 'ingress' || mode.how === 'infiltrate')) {
      const keep = mode.how === 'deepStrike' ? unitFlags(s, modeUnit).deepStrikeRange : RULES.reserves.enemyDistance;
      r.push(...placementRings(s, boardUnits(s, other(modeUnit.owner)), keep, mode.how !== 'infiltrate'));
    }
    // Disembark: the area the models may stand in, 3" round the transport (6" for a combat disembark)
    if (mode?.k === 'place' && mode.how === 'disembark' && mode.transportId) {
      const tr = s.units.find((x) => x.id === mode.transportId);
      if (tr) for (const m of alive(tr)) r.push({ c: m, r: (m.hl ? Math.max(m.r, m.hw ?? 0) + m.hl : m.r) + (disembarkMode(s, tr) === 'combat' ? 6 : 3), color: 'rgba(34,197,94,0.65)', dash: true });
    }
    return r;
  }, [mode, modeUnit, s]);
  const zoneGuide = mode?.k === 'place' && mode.how === 'infiltrate' && modeUnit
    ? { poly: zoneOf(s, other(modeUnit.owner)), distance: RULES.reserves.enemyDistance }
    : undefined;

  // ---------- generic confirm helpers ----------

  const confirmMove = (kind: 'normal' | 'advance' | 'fallback' | 'scout' | 'extra' | 'surge' | 'charge' | 'pileIn' | 'consolidate', after?: () => void) => {
    if (!mode || !draft) return;
    const u = U(mode.unitId);
    const opts = mode.k === 'move' ? { fly: mode.fly } : mode.k === 'charge' ? { targets: mode.targets, fly: mode.fly } : {};
    const d = settleDraft(draft);
    const chk = validateMove(s, u, kind, d, opts);
    if (!chk.ok) { setDraft(d); setCheck(chk); return; }
    const was = mode;
    const next = kind === 'charge'
      ? act((g) => { commitCharge(g, unitById(g, u.id), d, (was as { targets: string[] }).targets); return g; })
      : act((g) => { commitMove(g, unitById(g, u.id), kind, d); if (g.fight && (kind === 'pileIn' || kind === 'consolidate')) g.fight.movedThisStep.push(u.id); return g; });
    if (next) setLastMove({ mode: was, paths: d, after: next, label: `${u.name} (${kind})` });
    setMode(null);
    after?.();
  };

  const confirmPlace = () => {
    if (mode?.k !== 'place' || !draft) return;
    let pos = lastPos(draft);
    const u = U(mode.unitId);
    let nudged = false;
    if (mode.how === 'ingress' || mode.how === 'deepStrike' || mode.how === 'infiltrate') {
      const original = pos;
      const adjusted = nudgePlacement(s, u, original, mode.how);
      nudged = [...adjusted].some(([id, p]) => dist(p, original.get(id) ?? p) > 0.001);
      if (nudged) { pos = adjusted; setDraft(placePaths(pos)); }
    }
    // a spot that breaks a rule (against a board edge, on a wall, too close to an enemy): slide to the nearest legal one
    if (mode.how !== 'disembark' && !validatePlacement(s, u, pos, mode.how).ok) {
      const mid = (m: Map<string, Pt>) => { const q = [...m.values()]; return { x: q.reduce((a, p) => a + p.x, 0) / q.length, y: q.reduce((a, p) => a + p.y, 0) / q.length }; };
      const near = mid(pos);
      const fit = findPlacement(s, u, mode.how, near);
      // only a small slide: a spot far away is not what the player chose
      if (fit && dist(mid(fit), near) <= 6) {
        pos = fit;
        setDraft(placePaths(fit));
        flash(nudged ? 'Moved models to a legal position' : 'Moved to the nearest legal spot');
      }
    } else if (nudged) flash('Moved models to keep the required distance');
    if (mode.how === 'disembark') {
      const t = U(mode.transportId!);
      const chk = validateDisembark(s, u, t, pos);
      if (!chk.ok) { setCheck(chk); return; }
      act((g) => disembarkUnit(g, unitById(g, u.id), unitById(g, t.id), pos));
      setMode(null);
      return;
    }
    if (mode.how === 'deploy' && s.phase === 'scouts') {
      const chk = act((g) => scoutFromReserves(g, unitById(g, u.id), pos));
      if (!chk.ok) { setCheck(chk); return; }
    } else if (mode.how === 'deploy' || mode.how === 'infiltrate') {
      const chk = act((g) => deployUnit(g, u.id, pos, mode.how as 'deploy' | 'infiltrate'));
      if (!chk.ok) { setCheck(chk); return; }
    } else {
      const chk = validatePlacement(s, u, pos, mode.how);
      if (!chk.ok) { setCheck(chk); return; }
      act((g) => {
        const gu = unitById(g, u.id);
        if (mode.rapid === true) spendStratagem(g, gu.owner, 'rapid-ingress', gu);
        if (mode.rapid) g.window = null;
        ingressUnit(g, gu, pos);
      });
    }
    setMode(null);
    setSel(null);
  };

  /** The legal spots round a transport, worked out once per transport and turn (the arrows and taps only pick one). */
  const disembarkChoices = (u: UnitState, t: UnitState) => {
    const key = `${u.id}|${t.id}|${s.turn}|${s.phase}|${alive(t).map((m) => `${m.x.toFixed(1)},${m.y.toFixed(1)}`).join(';')}`;
    if (disSpots.current.key !== key) disSpots.current = { key, spots: disembarkSpots(s, u, t) };
    return disSpots.current.spots;
  };

  /** Disembark: every legal way to stand around the transport, turning round it in steps (the side facing the closest enemy first). */
  const stepDisembark = (dir: 1 | -1) => {
    if (mode?.k !== 'place' || mode.how !== 'disembark') return;
    const spots = disembarkChoices(U(mode.unitId), U(mode.transportId!));
    if (!spots.length) { flash('No legal spot around this transport: tap to place'); return; }
    disAt.current = (disAt.current + dir + spots.length) % spots.length;
    setDraft(placePaths(spots[disAt.current])); setCheck(null);
  };

  const autoPlace = () => {
    if (mode?.k !== 'place') return;
    if (mode.how === 'disembark') { stepDisembark(1); return; }
    const near = draft ? polyCentroid([...lastPos(draft).values()]) : undefined;
    const pos = (mode.how === 'deploy' ? smartPlacement(s, U(mode.unitId), { near }) : null) ?? findPlacement(s, U(mode.unitId), mode.how, near);
    if (pos) { setDraft(placePaths(pos)); setCheck(null); } else flash('No automatic spot found: tap to place');
  };

  // ---------- attack tray ----------

  const onTrayClose = () => {
    const at = s.attack!;
    const attacker = U(at.attackerId);
    act((g) => {
      finishAttack(g);
      if (at.kind === 'overwatch') closeWindow(g);
      if (at.kind === 'fight') concludeFight(g, attacker.id);
    });
    setMode(null);
    if (!spectate && at.kind === 'shoot' && !unfiredWeaponNames(attacker).length) setSel(null);
  };

  const onReroll = (stage: 'hit' | 'wound' | 'save', i: number) => {
    act((g) => {
      const at = g.attack!;
      const u = unitById(g, stage === 'save' ? at.targetId : at.attackerId);
      spendStratagem(g, u.owner, 'command-reroll', u);
      rerollOne(g, stage, i);
    });
  };

  const onActOfFaith = (stage: 'hit' | 'wound' | 'save', index: number, value: number, isDefender: boolean, isFate: boolean) => {
    act((g) => {
      const at = g.attack;
      if (!at) return;
      const u = unitById(g, isDefender ? at.targetId : at.attackerId);
      const substitutedVal = isFate
        ? useFateDie(g, u, value, undefined, `${stage.toUpperCase()} roll`)
        : performActOfFaith(g, u, value, undefined, `${stage.toUpperCase()} roll`);
      if (substitutedVal !== null) {
        forceDie(g, stage, index, substitutedVal);
      }
    });
  };

  // ---------- render helpers ----------

  const unitLeadModel = (u: UnitState) => u.models.find((m) => m.isCharacter && !m.dead) ?? u.models.find((m) => m.isCharacter) ?? alive(u)[0] ?? u.models[0];
  const unitPortraitDatasheet = (u: UnitState) => {
    const lead = unitLeadModel(u);
    if (!lead) return undefined;
    return modelPortraitKeyFor(lead) ?? (lead.name && lead.name !== lead.source ? modelPortraitKey(lead.source, lead.name) : lead.source);
  };

  const unitPill = (u: UnitState, done: boolean, onClick?: () => void) => {
    const canMove = s.phase === 'movement' && !done && u.owner === s.active && !u.move;
    const canCharge = s.phase === 'charge' && !done && u.owner === s.active && !u.declaredCharge && eligibleChargeUnits.has(u.id);
    return (
      <button key={u.id} className={`unit-pill ${done ? 'done' : ''} ${sel === u.id ? 'sel' : ''} ${canMove || canCharge ? 'can-move' : ''} ${u.battleShocked ? 'shock' : ''}`} onClick={onClick ?? (() => { setSel(u.id); })}>
      {(() => {
        // the unit's picture (its leader's when it has one), so a unit is found by sight, not by name
        const lead = unitLeadModel(u);
        return lead ? <span className="pill-face" aria-hidden="true"><Portrait kind={unitToken(u)} owner={u.owner} character={u.models.some((m) => m.isCharacter)} size={26}
          datasheet={unitPortraitDatasheet(u)} fallback={lead.source} /></span>
          : <span className={`side-dot s${u.owner}`} aria-hidden="true" />;
      })()} {u.name.length > 26 ? u.name.slice(0, 25) + '…' : u.name}
      <span className="muted"> {alive(u).length}/{u.startingStrength}</span>
      {u.enhancements?.length > 0 && (
        <span className="pill-enh" style={{ color: 'var(--accent)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
          <Icon name="enhancement" size={11} />{u.enhancements.map((e) => e.name).join(' · ')}
        </span>
      )}
      {canMove && <span className="muted" style={{ color: 'var(--accent)', fontWeight: 700 }}> · {(alive(u)[0]?.profile.M ?? 0) + unitFlags(s, u).move}"</span>}
      {u.battleShocked ? ' ' : ''}
      {s.players[1 - u.owner].oathTarget === u.id && <span className="oath-tag">{markRuleLabel(s, u.owner === 0 ? 1 : 0)}</span>}
      {s.ftggPairs?.some((p) => p.spottedId === u.id && p.turn === s.turn && p.phase === s.phase) && <span className="oath-tag spotted-tag">SPOTTED</span>}
      {s.ftggPairs?.some((p) => p.observerId === u.id && p.turn === s.turn && p.phase === s.phase) && <span className="oath-tag observer-tag">OBSERVER</span>}
      {s.ftggPairs?.some((p) => p.guidedId === u.id && p.turn === s.turn && p.phase === s.phase) && <span className="oath-tag guided-tag">GUIDED</span>}
      {s.players[1 - u.owner].machineVengeanceTarget === u.id && <span className="oath-tag" style={{ background: '#7f1d1d', color: '#fca5a5' }}>MACHINE VENGEANCE</span>}
      {s.players[u.owner].empoweredUnits?.includes(u.id) && <span className="oath-tag" style={{ background: '#134e4a', color: '#5eead4' }}>EMPOWERED</span>}
    </button>
  ); };

  const unitCard = (u: UnitState) => {
    const m = alive(u)[0];
    if (!m) return null;
    const st = strength(u);
    const lead = u.models.find((x) => x.isCharacter && !x.dead) ?? m;
    const flags = [
      (st === 'half' || st === 'belowHalf') && (st === 'half' ? 'Half-strength' : 'Below half'),
      u.battleShocked && 'Battle-shocked',
      u.chargedTurn === s.turn && 'Fights First',
      isRiledUp(s, u) && 'Riled up 5++',
      s.players[other(u.owner)].oathTarget === u.id && `${markRuleName(s, other(u.owner)) ?? 'Marked'} target`,
      ...u.buffs.map((b) => (b.label && !BUFFS.some((x) => x.kind === b.kind) ? `${EFFECT_LABEL[b.kind] ?? b.kind} (${b.label})` : BUFFS.find((x) => x.kind === b.kind)?.label ?? EFFECT_LABEL[b.kind] ?? b.kind)),
    ].filter(Boolean) as string[];
    const attachedText = unitAttachedSummary(u);
    const weaponsText = unitWeaponsSummary(u);
    return (
      <div className="row unit-card" style={{ flexWrap: 'nowrap', gap: 10 }}>
        <Portrait kind={unitToken(u)} owner={u.owner} character={u.models.some((x) => x.isCharacter && !x.dead)} size={40} datasheet={unitPortraitDatasheet(u)} fallback={[lead.name && lead.name !== lead.source ? modelPortraitKey(lead.source, lead.name) : lead.source, lead.source]} />
        <div className="grow">
          <div style={{ fontWeight: 700, color: getPlayerFactionTheme(s, u.owner).primary }}>{u.name} <span className="muted tiny">{alive(u).length}/{u.startingStrength}</span></div>
          {u.enhancements.length > 0 && (
            <div className="tiny" style={{ color: '#eab308', fontWeight: 600, marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
              <Icon name="enhancement" size={12} />
              <span>{u.enhancements.map((e) => e.name).join(' · ')}</span>
            </div>
          )}
          {attachedText && (
            <div className="tiny muted" style={{ marginTop: 1 }}>
              {attachedText}
            </div>
          )}
          <div className="statline">
            M <b>{m.profile.M !== undefined && m.profile.M !== null ? m.profile.M + unitFlags(s, u).move : '-'}"</b> · T <b>{m.profile.T}</b> · Sv <b>{m.profile.Sv}+</b>{m.profile.InSv ? <> · <b>{m.profile.InSv}++</b></> : null} · W <b>{m.wounds}/{m.profile.W}</b> · Ld <b>{bestLd(u, s)}+</b> · OC <b>{u.battleShocked ? '-' : m.profile.OC ?? '-'}</b>
          </div>
          {weaponsText && (
            <div className="tiny" style={{ color: 'var(--text-2)', marginTop: 1 }}>
              Weapons: <span style={{ color: 'var(--text)' }}>{weaponsText}</span>
            </div>
          )}
          {flags.length > 0 && <div className="tiny" style={{ color: 'var(--warn)' }}>{flags.join(' · ')}</div>}
          {(() => {
            const touchedObjs = unitTouchedObjectives(s, u);
            if (touchedObjs.length <= 1) return null;
            const assignedObjId = assignedObjective(s, u);
            return (
              <div className="row wrap tiny" style={{ marginTop: 4, alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 600, color: 'var(--accent)' }}>Contesting:</span>
                {touchedObjs.map((t) => {
                  const isChosen = assignedObjId === t.objective.id;
                  const objIndex = s.objectives.findIndex((o) => o.id === t.objective.id);
                  return (
                    <button
                      key={t.objective.id}
                      type="button"
                      className={`chip ${isChosen ? 'on' : ''}`}
                      style={{ cursor: 'pointer', padding: '2px 8px', fontSize: 11 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        act((g) => {
                          const gu = unitById(g, u.id);
                          gu.assignedObjective = t.objective.id;
                          updateControl(g);
                        });
                      }}
                    >
                      OBJ {objIndex + 1} ({t.count} models)
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="View Datasheet"
          title="View Datasheet"
          style={{ padding: '6px 8px', alignSelf: 'center', color: 'var(--text-2)', fontSize: '18px', fontWeight: 700 }}
          onClick={(e) => {
            e.stopPropagation();
            setSheet(u.id);
          }}
        >
          ›
        </button>
      </div>
    );
  };

  const joystick = () => {
    if (mode?.k === 'place' && modeUnit && mode.how !== 'disembark') {
      if (!draft) return <div className="tiny muted">Tap the map to set the unit down, then fine-tune it with the stick.</div>;
      return (
        <div className="move-joy" data-coach="joy">
          <Joystick onMove={joyMove} onEnd={() => { if (draftRef.current) onDragEnd(draftRef.current); }} />
        </div>
      );
    }
    if (mode?.k !== 'move' || !modeUnit) return null;
    const max = slideMax();
    if (!Number.isFinite(max) || max <= 0) return null;
    const moved = draft ? Math.max(0, ...[...draft.values()].map((p) => (p.length > 1 ? Math.hypot(p[p.length - 1].x - p[0].x, p[p.length - 1].y - p[0].y) : 0))) : 0;
    return (
      <div className="move-joy" data-coach="joy">
        <Joystick onMove={joyMove} onEnd={() => { if (draftRef.current) onDragEnd(draftRef.current); }} />
        <div className="move-joy-info">
          <span className="move-joy-d">{moved.toFixed(1)}" <span className="tiny muted">/ {max.toFixed(1)}"</span></span>
        </div>
        <TurnDial value={turn} onChange={(v) => { setTurn(v); setDraft(slidePaths(joyOff.current, v)); if (check) setCheck(null); }} onEnd={() => { if (draftRef.current) onDragEnd(draftRef.current); }} />
      </div>
    );
  };

  const moveControls = (kind: string, onConfirm: () => void, extra?: React.ReactNode) => (
    <>
      {/* Confirm / Cancel first: the sheet is short while moving, so anything below the stick can sit off screen */}
      <div className="row">
        <button className="btn" onClick={() => { unTurn(); setMode(null); }}>Cancel</button>
        <button className="btn small" onClick={() => { unTurn(); setDraft(modeUnit ? startPaths(modeUnit) : null); setCheck(null); joyOff.current = { x: 0, y: 0 }; setTurn(0); }}>Reset</button>
        {turnButtons()}
        {extra}
        <button className="btn primary grow" onClick={onConfirm}><Icon name="check" /> Confirm {kind}</button>
      </div>
      {check && !check.ok && <div className="err">{check.errors.slice(0, 4).map((e) => <div key={e}>{e}</div>)}</div>}
      {joystick()}
    </>
  );

  // ---------- datasheet abilities you press ----------

  /** "Assault Doctrine: charge after Advancing (this unit)" → "Assault Doctrine" */
  const optLabel = (l: string) => (l.split(':')[0] || l).replace(/\s*\(.*\)\s*$/, '').trim();
  const shortName = (n: string) => n.replace(/\s*\((?:once|psychic|psyker|first)[^)]*\)\s*$/i, '').replace(/\s*\(Aura\)\s*$/i, '');
  /** Buttons for abilities player p can use right now ("Once per battle, in your Command phase …"). */
  const actRuleText = (u: UnitState, name: string) => abilityRuleText(s, u, name);
  const abilityBar = (p: PlayerId, only: { unitId?: string; whens?: Trigger[] } = {}) => {
    if (bots.includes(p)) return null;
    const list = manualActs(s, p).filter((m) => (!only.unitId || m.def.holder.id === only.unitId) && (!only.whens || only.whens.includes(m.def.spec.when)));
    if (!list.length) return null;
    return (
      <div className="ab-bar">
        <div className="tiny muted"><Icon name="ability" size={13} /> Abilities you can use now</div>
        {[...new Set(list.map((m) => m.def.holder.id))].map((hid) => {
          const mine = list.filter((m) => m.def.holder.id === hid);
          const holder = mine[0].def.holder;
          const names = [...new Set(mine.map((m) => m.def.name))];
          return (
            <div key={hid} className="ab-unit">
              {!only.unitId && <div className="ab-unit-name"><b>{holder.name}</b></div>}
              {names.map((name) => {
                const opts = mine.filter((m) => m.def.name === name);
                const ek = `${hid}|${name}`;
                const text = actRuleText(holder, name);
                const limit = opts[0].def.spec.limit;
                return (
                  <div key={ek} className="ab-item">
                    <span className="ab-name">{shortName(name)}</span>
                    {opts.map((m) => {
                      const k = `${hid}|${m.def.key}`;
                      const t = m.def.spec.target;
                      const pickOne = !!t && t.side !== 'self' && !t.each && m.targets.length > 1;
                      // "select one ranged weapon equipped by this model" (Nova Charge): the player picks the weapon
                      const pw = m.def.spec.pickWeapon;
                      const weaponsToPick = pw ? [...new Set(alive(holder).flatMap((mm) => mm.weapons).filter((w) => w.profiles?.length && isMelee(w.profiles[0]) === (pw === 'melee')).map((w) => w.name))] : [];
                      const use = (targetId?: string, weapon?: string) => {
                        const res = act((g) => {
                          const err = useActByKey(g, hid, m.def.key, targetId, weapon);
                          const gu = unitById(g, hid);
                          return { err, move: gu.extraMove && gu.extraMove.phase === `${g.turn}:${g.phase}` && !g.window ? gu.extraMove.kind : null };
                        });
                        setActPick(null);
                        if (res.err) flash(res.err);
                        else flash(`${holder.name}: ${opts.length > 1 ? optLabel(m.label) : shortName(name)}`);
                      };
                      return (
                        <span key={k} className="ab-opt">
                          <button className={`btn small ${actPick === k ? 'on' : ''}`} disabled={!!m.why} title={m.why ?? m.label} onClick={() => (pickOne || weaponsToPick.length > 1 ? setActPick(actPick === k ? null : k) : use(m.targets[0]?.id, weaponsToPick[0]))}>
                            {opts.length > 1 ? optLabel(m.label) : 'Use'}
                          </button>
                          {actPick === k && weaponsToPick.length > 1 && (
                            <div className="row wrap" style={{ marginTop: 4, gap: 4 }}>
                              <span className="tiny muted">Weapon:</span>
                              {weaponsToPick.map((w) => <button key={w} type="button" className="btn small" onClick={() => use(m.targets[0]?.id, w)}>{w}</button>)}
                              <button className="btn small ghost" onClick={() => setActPick(null)}>Cancel</button>
                            </div>
                          )}
                          {actPick === k && !weaponsToPick.length && (
                            <div className="unit-strip" style={{ marginTop: 4, gap: 4, alignItems: 'center' }}>
                              <span className="tiny muted" style={{ marginRight: 2 }}>Target:</span>
                              {m.targets.map((x) => unitPill(x, false, () => use(x.id)))}
                              <button className="btn small" style={{ minHeight: 26, fontSize: 11, padding: '1px 8px' }} onClick={() => setActPick(null)}>Cancel</button>
                            </div>
                          )}
                        </span>
                      );
                    })}
                    <button className={`ab-info ${explain === ek ? 'on' : ''}`} aria-label={`What is ${shortName(name)}?`} onClick={() => setExplain(explain === ek ? null : ek)}>?</button>
                    {explain === ek && (
                      <div className="ab-explain">
                        <div className="ab-explain-title">{name} <span className="tiny muted">· {holder.name}</span></div>
                        {text ? <RuleText text={text} /> : null}
                        {opts.map((m) => <div key={m.def.key} className="tiny muted">• {m.why ? `${m.label} — now: ${m.why}` : m.label}</div>)}
                        {limit && <div className="tiny muted">{limit === 'battle' ? 'Once per battle' : limit === 'round' ? 'Once per battle round' : limit === 'turn' ? 'Once per turn' : 'Once per phase'}</div>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    );
  };

  /** A move granted by an ability (reaction move, surge move, move after shooting). */
  const extraMovePanel = () => {
    if (mode?.k !== 'move' || !modeUnit || (mode.kind !== 'extra' && mode.kind !== 'surge')) return null;
    const em = modeUnit.extraMove;
    return (
      <>
        <div style={{ fontWeight: 700, padding: '4px 0', color: 'var(--text)' }}><b>{modeUnit.name}</b>{em?.label ? ` · ${em.label}` : ''}</div>
        {moveControls(mode.kind === 'surge' ? 'surge move' : 'move', () => confirmMove(mode.kind as 'extra' | 'surge', () => setSel(null)))}
      </>
    );
  };

  // ---------- windows (reactions of the non-active player) ----------

  const windowPanel = () => {
    const w = s.window!;
    const p = w.player;
    const skip = <button className="btn" onClick={() => { act((g) => closeWindow(g)); setMode(null); }}>Decline</button>;
    if (w.kind === 'fireOverwatch') {
      if (mode?.k === 'shoot' && mode.overwatch) return shootPanel();
      return (
        <>
          <div className="handoff">{pName(s, p)}: use Fire Overwatch (1CP)?</div>
          <div className="unit-strip">{owNow.map((u) => unitPill(u, false, () => setMode({ k: 'shoot', unitId: u.id, smode: 'snap', target: null, useCQ: false, profile: {}, overwatch: true })))}</div>
          {skip}
        </>
      );
    }
    if (w.kind === 'rapidIngress') {
      if (mode?.k === 'place') return placePanel();
      return (
        <>
          <div className="handoff">{pName(s, p)}: use Rapid Ingress (1CP)?</div>
          <div className="unit-strip">{rapidIngressCandidates(s, p).map((u) => unitPill(u, false, () => setMode({ k: 'place', unitId: u.id, how: hasDeepStrike(s, u) ? 'deepStrike' : 'ingress', rapid: unitFlags(s, u).oppMoveIngress ? 'free' : true })))}</div>
          {skip}
        </>
      );
    }
    if (w.kind === 'blessings') {
      return (
        <BlessingsPanel title={`${pName(s, p)}: ${w.extra?.label ?? 'Blessings of Khorne'}`} dice={w.dice} picks={w.picks} rerolls={w.rerolls ?? 0} rerollFrom={w.rerollFrom}
          onReroll={(idx) => { const e = act((g) => rerollBlessings(g, idx)); if (e) flash(e); }}
          onPick={(pk) => act((g) => { if (g.window?.kind === 'blessings') applyPick(g, g.window.player, pk, g.window.extra); })} />
      );
    }
    if (w.kind === 'pledge') {
      return (
        <>
          <div className="handoff">{pName(s, p)}: Pledges to the Dark Prince</div>
          <div className="row wrap">{Array.from({ length: w.max + 1 }, (_, n) => <button key={n} type="button" className={`btn ${n === botPledge(s, p) ? 'primary' : ''}`} onClick={() => act((g) => setPledge(g, p, n))}>{n}</button>)}</div>
        </>
      );
    }
    if (w.kind === 'conqueror') {
      return (
        <>
          <div className="handoff">{pName(s, p)}: Strategic Conqueror</div>
          <div className="small">Pick one objective marker. Friendly T’AU EMPIRE models in range of it have +1 Objective Control while the bearer is on the battlefield.</div>
          <div className="row wrap">{s.objectives.map((o, i) => <button key={o.id} type="button" className={`btn ${o.id === botConqueror(s, p) ? 'primary' : ''}`} onClick={() => act((g) => setConqueror(g, p, o.id))}>{`Objective ${i + 1}${o.type === 'home' ? ' (home)' : ''}`}</button>)}</div>
        </>
      );
    }
    if (w.kind === 'roleChoice') {
      return (
        <>
          <div className="handoff">{pName(s, p)} won the roll-off</div>
          <div className="small">Choose your role. The roll-off is already rolled; you won it.</div>
          <div className="row" style={{ alignItems: 'stretch' }}>
            <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <button className="btn primary" onClick={() => act((g) => answerRoleChoice(g, true))}>Attacker</button>
              <div className="tiny muted">Deploys second, but redeploys first.</div>
            </div>
            <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <button className="btn" onClick={() => act((g) => answerRoleChoice(g, false))}>Defender</button>
              <div className="tiny muted">Deploys first.</div>
            </div>
          </div>
        </>
      );
    }
    if (w.kind === 'discardCards') {
      const P = s.players[w.player];
      return (
        <>
          <div className="handoff">{pName(s, p)}: discard cards?</div>
          <div className="small">Discarding gains 1CP (once). Each card says what it asks you to do.</div>
          {P.secActive.map((id) => {
            const d = secondaryById(id);
            const on = discardPick.includes(id);
            return (
              <div key={id} className={`discard-card ${on ? 'on' : ''}`}>
                <div className="row">
                  <b className="grow">{d.name}</b>
                  <button type="button" className={`btn small ${on ? 'primary' : ''}`} onClick={() => setDiscardPick((x) => x.includes(id) ? x.filter((y) => y !== id) : [...x, id])}>{on ? 'Discarding' : 'Discard'}</button>
                </div>
                {secondaryDead(s, w.player, id) && <div className="tiny err">Cannot score any more</div>}
                <div className="tiny muted">{d.when}</div>
                <div className="small"><Em text={d.text} /></div>
              </div>
            );
          })}
          <button className="btn primary grow" onClick={() => { const e = act((g) => answerDiscard(g, discardPick)); if (e) flash(e); setDiscardPick([]); }}>{discardPick.length ? `Discard ${discardPick.length}, +1CP` : 'Keep all'}</button>
        </>
      );
    }
    if (w.kind === 'cpAsk') {
      const why = canUseStratagem(s, w.player, w.stratId, w.unitId ? U(w.unitId) : undefined, w.cp);
      return (
        <>
          <div className="handoff">{pName(s, p)}: {w.name}</div>
          <div className="small">{w.label}</div>
          {why && <div className="small muted">Cannot use it: {why}</div>}
          <div className="row">
            <button className="btn" onClick={() => act((g) => answerCpAsk(g, false))}>No</button>
            <button className="btn primary grow" disabled={!!why} onClick={() => { const e = act((g) => answerCpAsk(g, true)); if (e) flash(e); }}>Use ({w.cp}CP)</button>
          </div>
        </>
      );
    }
    if (w.kind === 'crTest') {
      const rrWhy = canUseStratagem(s, w.player, 'command-reroll');
      const can = !rrWhy && !w.rerolled;
      return (
        <>
          <div className="handoff">{pName(s, p)}: {w.label}</div>
          <div className="dice">
            {w.dice.map((v, i) => (
              <button key={i} type="button" className={`die ${w.rerolled ? 'rr' : ''} ${can ? 'pick' : ''}`} disabled={!can}
                title={rrWhy ?? 'Command Re-roll 1CP: re-roll this die'}
                onClick={() => { const e = act((g) => crTestReroll(g, i)); if (e) flash(e); }}>{v}</button>
            ))}
          </div>
          <div className="small muted">{can ? 'This roll went badly. Tap a die to Command Re-roll it (1CP), or carry on.' : w.rerolled ? 'Command Re-roll used.' : `No Command Re-roll: ${rrWhy}`}</div>
          <button className="btn primary" onClick={() => act((g) => crTestDone(g))}>Carry on</button>
        </>
      );
    }
    if (w.kind === 'pickUnit') {
      return (
        <>
          <div className="handoff">{pName(s, p)}: {w.label}</div>
          <div className="unit-strip">{w.units.map((id) => unitPill(U(id), false, () => act((g) => resolvePickUnit(g, id))))}</div>
          <button className="btn" onClick={() => act((g) => resolvePickUnit(g, null))}>Skip</button>
        </>
      );
    }
    if (w.kind === 'abilityMove') {
      if (mode?.k === 'move') return extraMovePanel();
      return (
        <>
          <div className="handoff">{pName(s, p)}: {w.label}</div>
          {w.offers.map((o) => {
            const u = U(o.unitId);
            return (
              <div key={o.unitId + o.key} className="row card" style={{ padding: 8 }}>
                <div className="grow small"><b>{u.name}</b></div>
                <button className="btn small primary" onClick={() => {
                  const res = act((g) => { const err = acceptOffer(g, o.unitId, o.key); return { err, kind: unitById(g, o.unitId).extraMove?.kind ?? 'extra' }; });
                  if (res.err) { flash(res.err); return; }
                  setSel(o.unitId);
                  setMode({ k: 'move', unitId: o.unitId, kind: res.kind, fly: false }, startPaths(u));
                }}>Move</button>
              </div>
            );
          })}
          <button className="btn" onClick={() => { act((g) => closeOffers(g)); setMode(null); }}>Decline / Done</button>
        </>
      );
    }
    if (w.kind === 'smokescreen') {
      return (
        <>
          <div className="handoff">{pName(s, p)}: use Smokescreen (1CP)?</div>
          <div className="unit-strip">{smokescreenCandidates(s, p).map((u) => unitPill(u, false, () => act((g) => {
            const gu = unitById(g, u.id);
            spendStratagem(g, p, 'smokescreen', gu);
            gu.buffs.push({ kind: 'smoke', until: 'phase', label: 'Smokescreen' });
            g.window = null;
          })))}</div>
          {skip}
        </>
      );
    }
    if (w.kind === 'heroicIntervention') {
      if (mode?.k === 'charge') return chargePanel();
      return (
        <>
          <div className="handoff">{pName(s, p)}: use Heroic Intervention?</div>
          {heroicPick.map((u, i) => {
            const modes = heroicModes(s, p, u);
            const go = (how: 'leap' | 'fray') => {
              act((g) => { const gu = unitById(g, u.id); spendStratagem(g, p, 'heroic-intervention', gu, how === 'fray' ? 2 : undefined); declareCharge(g, gu, false, how === 'fray' ? 6 : undefined); });
              setMode({ k: 'charge', unitId: u.id, targets: [], heroic: how }, startPaths(u));
            };
            return (
              <div key={u.id} className="row wrap">
                <span className="grow small"><b>{i + 1}. {u.name}</b></span>
                {modes.includes('leap') && <button className="btn small" onClick={() => go('leap')}>Leap to Defend · 1CP</button>}
                {modes.includes('fray') && <button className="btn small" onClick={() => go('fray')}>Into the Fray · 2CP</button>}
                {!modes.length && <span className="tiny muted">No target in reach</span>}
              </div>
            );
          })}
          {skip}
        </>
      );
    }
    if (w.kind === 'stratReaction') {
      const P = s.players[p];
      const strats = P.detachments.flatMap((d) => d.stratagems.map((st) => ({ st, d: d.name })));
      return (
        <>
          <div className="handoff">{pName(s, p)}: {w.label} — use a Stratagem? ({P.cp} CP)</div>
          {w.offers.map((o) => {
            const x = strats.find((q) => q.st.id === o.stratId);
            if (!x) return null;
            return (
              <StratUseCard key={o.stratId} s={s} p={p} st={x.st} rule={stratRuleFor(s, p, x.st)} detachment={x.d} react ctx={w.ctx}
                units={o.units.map((id) => U(id))}
                auto={P.autoStrats?.includes(o.stratId)}
                onAuto={() => act((g) => { const GP = g.players[p]; GP.autoStrats = GP.autoStrats?.includes(o.stratId) ? GP.autoStrats.filter((q) => q !== o.stratId) : [...(GP.autoStrats ?? []), o.stratId]; })}
                onUse={(unitId, use) => { act((g) => answerReaction(g, o.stratId, unitId, use)); flash(`Used ${x.st.name}`); }} />
            );
          })}
          <button className="btn" onClick={() => act((g) => answerReaction(g, null))}>Decline</button>
        </>
      );
    }
    if (w.kind === 'counteroffensive') {
      return (
        <>
          <div className="handoff">{pName(s, p)}: use Counteroffensive (2CP) so one of your units fights next?</div>
          <div className="unit-strip">{counteroffensiveCandidates(s, p).map((u) => unitPill(u, false, () => act((g) => useCounteroffensive(g, unitById(g, u.id)))))}</div>
          <button className="btn" onClick={() => act((g) => { g.window = null; })}>Decline</button>
        </>
      );
    }
    return null;
  };

  // ---------- phase panels ----------

  const placePanel = () => {
    if (mode?.k !== 'place') return null;
    const u = U(mode.unitId);
    return (
      <>
        <div className="small"><b>{u.name}</b></div>
        {mode.how === 'deepStrike' && <div className="small muted">Deep Strike: set up more than {unitFlags(s, u).deepStrikeRange}" from enemy units.</div>}
        <div className="row">
          <button className="btn" onClick={() => { unTurn(); setMode(null); }}>Cancel</button>
          <button className="btn small" onClick={autoPlace}>Auto place</button>
          {mode.how === 'disembark' && <><button className="btn small" aria-label="Turn the unit round the transport (back)" onClick={() => stepDisembark(-1)}>&lt; Around</button><button className="btn small" aria-label="Turn the unit round the transport (forward)" onClick={() => stepDisembark(1)}>Around &gt;</button></>}
          {draft && turnButtons()}
          <button className="btn primary grow" disabled={!draft} onClick={confirmPlace}><Icon name="check" /> Confirm{mode.rapid ? ' (Rapid Ingress 1CP)' : ''}</button>
        </div>
        {check && !check.ok && <div className="err">{check.errors.slice(0, 4).map((e) => <div key={e}>{e}</div>)}</div>}
        {joystick()}
      </>
    );
  };

  const deployPanel = () => {
    if (mode?.k === 'place') return placePanel();
    const p = s.deployTurn;
    const pending = s.units.filter((u) => u.owner === p && u.status === 'pending');
    const rd = s.redeploy;
    if (rd && rd.player === p && !pending.length) {
      const candidates = redeployCandidates(s);
      const selCand = sel ? candidates.find((c) => c.id === sel) : null;
      return (
        <>
          <div className="handoff">{rd.source}: {pName(s, p)} can redeploy {rd.left} more unit(s){rd.infantryOnly ? ' (INFANTRY)' : ''}</div>
          <div className="small muted">Pick a unit on the board or list to set it up again, or move it into Strategic Reserves, then tap Done</div>
          {selCand && rd.left > 0 && (
            <div className="card redeploy-sel-card" style={{ padding: 10, border: '2px solid var(--accent)', background: 'var(--surface, rgba(255,255,255,0.06))', borderRadius: 8, margin: '8px 0' }}>
              <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
                <Portrait kind={unitToken(selCand)} owner={selCand.owner} character={selCand.models.some((m) => m.isCharacter)} size={38} datasheet={unitPortraitDatasheet(selCand)} fallback={unitLeadModel(selCand)?.source} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text)' }}>
                    {unitDisplayName(selCand)}
                  </div>
                  <div className="small muted">
                    {selCand.status === 'reserves' ? 'In Strategic Reserves' : 'Deployed on battlefield'} · {alive(selCand).length} model(s) · {selCand.pts} pts
                  </div>
                  {unitSubDetails(selCand).text && (
                    <div className="tiny muted" style={{ marginTop: 2 }}>{unitSubDetails(selCand).text}</div>
                  )}
                </div>
              </div>
              {selCand.status === 'board' && (
                <div className="row" style={{ marginTop: 10, gap: 8 }}>
                  <button className="btn primary grow" onClick={() => {
                    const e = act((g) => redeployUnit(g, selCand.id, false));
                    if (e) flash(e);
                  }}>
                    <Icon name="move" /> Set up again
                  </button>
                  <button className="btn grow" onClick={() => {
                    const e = act((g) => redeployUnit(g, selCand.id, true));
                    if (e) flash(e);
                    setSel(null);
                  }}>
                    <Icon name="reserves" /> To Reserves
                  </button>
                </div>
              )}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '6px 0 10px 0' }}>
            {rd.left > 0 && candidates.map((x) => {
              const isSel = sel === x.id;
              const sub = unitSubDetails(x);
              const dispName = unitDisplayName(x);
              return (
                <div
                  key={x.id}
                  className={`card-row ${isSel ? 'sel' : ''}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: isSel ? '2px solid var(--accent)' : '1px solid var(--line-2, rgba(255,255,255,0.1))',
                    background: isSel ? 'var(--accent-soft)' : 'var(--surface)',
                    cursor: 'pointer',
                  }}
                  onClick={() => {
                    setSel(x.id);
                    setFocusUnit(x.id);
                  }}
                >
                  <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div className="row" style={{ alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 auto' }}>
                      <Portrait kind={unitToken(x)} owner={x.owner} character={x.models.some((m) => m.isCharacter)} size={32} datasheet={unitPortraitDatasheet(x)} fallback={unitLeadModel(x)?.source} />
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                          {dispName}{x.status === 'reserves' ? ' (Reserves)' : ''}
                        </div>
                        <div className="tiny muted">
                          {x.status === 'reserves' ? 'In Reserves' : 'On battlefield'} · {alive(x).length} model(s) · {x.pts} pts
                          {sub.text ? ` · ${sub.text}` : ''}
                        </div>
                      </div>
                    </div>
                    {x.status === 'board' && (
                      <div className="row" style={{ gap: 4, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                        <button className="btn small" onClick={() => { const e = act((g) => redeployUnit(g, x.id, false)); if (e) flash(e); }}>
                          Set up again
                        </button>
                        <button className="btn small" onClick={() => { const e = act((g) => redeployUnit(g, x.id, true)); if (e) flash(e); setSel(null); }}>
                          To Reserves
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <button className="btn primary" onClick={() => { const e = act((g) => endRedeploy(g)); if (e) flash(e); }}><Icon name="check" /> Done</button>
        </>
      );
    }
    // battle formation first: which units start in Reserves is declared once, before anything is set up
    if (!bots.includes(p) && !(s.autoDeploy ?? []).includes(p) && !(s.reservesDeclared ?? []).includes(p) && pending.length) {
      const cap = Math.floor(armyPoints(s, p) * RULES.reserves.maxPointsFraction);
      const inRes = reservesPoints(s, p) + pending.filter((x) => resPick.includes(x.id) && !hasKw(x, 'AIRCRAFT')).reduce((a, x) => a + x.pts, 0);
      const focusResUnit = pending.find((x) => x.id === (focusUnit ?? resPick[resPick.length - 1]));
      return (
        <>
          <div className="handoff">{pName(s, p)}: which units start in Reserves?</div>
          <div className="small muted">Deep Strike and Strategic Reserves are declared now, before anything is set up, and cannot be changed later.</div>
          <div className="unit-strip" style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
            {pending.map((x) => {
              const isSelected = resPick.includes(x.id);
              const sub = unitSubDetails(x);
              const dispName = unitDisplayName(x);
              return (
                <button
                  key={x.id}
                  className={`unit-pill ${isSelected ? 'res-active' : ''} ${sub.text ? 'has-sub' : ''}`}
                  aria-pressed={isSelected}
                  style={{
                    width: '100%',
                    maxWidth: '100%',
                    boxSizing: 'border-box',
                    textAlign: 'left',
                    padding: '10px 14px',
                    borderRadius: 8,
                    border: isSelected ? '2px solid var(--accent)' : '1px solid var(--line-2)',
                    borderLeft: isSelected ? '5px solid var(--accent)' : '1px solid var(--line-2)',
                    background: isSelected ? 'var(--surface-2)' : 'var(--surface)',
                    color: 'var(--text)',
                    boxShadow: isSelected ? '0 2px 8px var(--accent-soft)' : undefined,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    cursor: 'pointer',
                  }}
                  onClick={() => {
                    setFocusUnit(x.id);
                    setResPick((cur) => (cur.includes(x.id) ? cur.filter((i) => i !== x.id) : [...cur, x.id]));
                  }}
                >
                  <span className="unit-pill-main" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
                      <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {dispName}
                      </span>
                      <span className="muted" style={{ fontSize: 12, color: 'var(--text-2)', flexShrink: 0 }}>
                        {x.pts} pts{x.core.deepStrike ? ' · Deep Strike' : ''}{x.reserve ? (x.reserve === 'deepstrike' ? ' · (Pre-set Deep Strike)' : ' · (Pre-set Reserves)') : ''}
                      </span>
                    </span>
                    {isSelected ? (
                      <span
                        className="reserves-tag sel"
                        style={{
                          flexShrink: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '3px 10px',
                          borderRadius: 4,
                          background: 'var(--accent)',
                          color: 'var(--on-fill)',
                          fontSize: 11.5,
                          fontWeight: 800,
                          letterSpacing: '0.04em',
                          boxShadow: '0 1px 4px var(--accent-soft)',
                        }}
                      >
                        <Icon name="check" size={13} /> IN RESERVES
                      </span>
                    ) : (
                      <span
                        className="reserves-tag"
                        style={{
                          flexShrink: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          padding: '3px 8px',
                          borderRadius: 4,
                          border: '1px solid var(--line-2)',
                          color: 'var(--text-3)',
                          fontSize: 11,
                          fontWeight: 600,
                        }}
                      >
                        Deploy on board
                      </span>
                    )}
                  </span>
                  {sub.text && (
                    <span
                      className="unit-pill-sub"
                      style={{
                        fontSize: 12,
                        lineHeight: 1.35,
                        color: 'var(--text-2)',
                        marginTop: 2,
                        whiteSpace: 'normal',
                        wordBreak: 'break-word',
                        maxWidth: '100%',
                      }}
                    >
                      {sub.enh && (
                        <span className="pill-enh" style={{ color: 'var(--accent)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <Icon name="enhancement" size={12} />
                          {sub.enh}
                        </span>
                      )}
                      {sub.enh && (sub.attached || sub.weapons) && <span> · </span>}
                      {sub.attached && <span className="pill-att" style={{ color: 'var(--text)', fontWeight: 600 }}>{sub.attached}</span>}
                      {sub.attached && sub.weapons && <span> · </span>}
                      {sub.weapons && <span className="pill-wep" style={{ color: 'var(--text-2)' }}>{sub.weapons}</span>}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className={`small ${inRes > cap ? 'err' : 'muted'}`}>In Reserves: {inRes} / {cap} pts</div>
          {focusResUnit && unitCard(focusResUnit)}
          <button className="btn primary" disabled={inRes > cap} onClick={() => { const e = act((g) => declareReserves(g, p, resPick)); if (e) flash(e); else { setResPick([]); setSel(null); setFocusUnit(null); } }}>
            <Icon name="check" /> {resPick.length ? `Confirm: ${resPick.length} unit${resPick.length > 1 ? 's' : ''} in Reserves` : 'No Reserves: set everything up'}
          </button>
        </>
      );
    }
    const u = selUnit && pending.includes(selUnit) ? selUnit : null;
    return (
      <>
        <div className="handoff">{pName(s, p)} ({s.players[p].role === 'attacker' ? 'Attacker' : 'Defender'}) deploys: players alternate one unit at a time</div>
        {(() => {
          if (!hasRisenRubricae(s, p)) return null;
          const cands = risenRubricaeCandidates(s, p);
          if (cands.length === 0) return null;
          const sel = cands.filter((c) => c.selected);
          // If the player has made their selection and ALL selected units have already been placed on the board:
          if (sel.length > 0 && sel.every((c) => c.unit.status === 'board')) {
            return null;
          }
          // If all eligible candidate units in the entire army are already placed on the board:
          if (cands.every((c) => c.unit.status === 'board')) {
            return null;
          }

          const selBl = sel.filter((c) => c.kind === 'battleline').length;
          const selOth = sel.filter((c) => c.kind === 'other').length;
          const countText = selOth > 0 ? '1 / 1 Terminators selected' : `${selBl} / 2 Rubric Marines selected`;

          return (
            <div
              className="card"
              style={{
                padding: '10px 12px',
                marginBottom: 8,
                border: '1.5px solid var(--accent)',
                background: 'var(--surface-2)',
                borderRadius: 8,
                boxSizing: 'border-box',
                maxWidth: '100%',
                overflow: 'hidden',
              }}
            >
              <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between', marginBottom: rrCollapsed ? 0 : 6 }}>
                <div className="small" style={{ color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <b style={{ color: 'var(--accent)' }}>Risen Rubricae (Infiltrators)</b>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="tiny" style={{ fontWeight: 700, color: 'var(--text-2)' }}>
                    {countText}
                  </span>
                  <button
                    type="button"
                    className="btn ghost small"
                    style={{ minHeight: 24, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}
                    onClick={() => setRrCollapsed((v) => !v)}
                  >
                    {rrCollapsed ? 'Show' : 'Hide'}
                  </button>
                </div>
              </div>
              {!rrCollapsed && (
                <>
                  <div className="tiny muted" style={{ marginBottom: 8, lineHeight: 1.35 }}>
                    Select either <b>2 Rubric Marines</b> (Battleline) or <b>1 Scarab Occult Terminators</b> to gain Infiltrators:
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}>
                    {cands.map((c) => {
                      const isSel = c.selected;
                      const isPlaced = c.unit.status === 'board';
                      const sub = unitSubDetails(c.unit);
                      const lead = unitLeadModel(c.unit);
                      return (
                        <button
                          key={c.unit.id}
                          className={`unit-pill ${isSel ? 'sel' : ''}`}
                          aria-pressed={isSel}
                          disabled={isPlaced}
                          style={{
                            width: '100%',
                            maxWidth: '100%',
                            minHeight: 52,
                            padding: '10px 12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            whiteSpace: 'normal',
                            textAlign: 'left',
                            boxSizing: 'border-box',
                            borderRadius: 8,
                            background: isSel ? 'var(--accent)' : 'var(--surface)',
                            borderColor: isSel ? 'var(--accent)' : 'var(--line-2)',
                            color: isSel ? 'var(--on-fill)' : 'var(--text)',
                            opacity: isPlaced ? 0.65 : 1,
                            cursor: isPlaced ? 'default' : 'pointer',
                          }}
                          onClick={() => {
                            if (isPlaced) {
                              flash('This unit is already deployed on the board');
                              return;
                            }
                            const e = act((g) => toggleRisenRubricae(g, p, c.unit.id));
                            if (e) flash(e);
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0, flex: '1 1 auto' }}>
                            <Portrait
                              kind={unitToken(c.unit)}
                              owner={c.unit.owner}
                              character={c.unit.models.some((m) => m.isCharacter)}
                              size={36}
                              datasheet={unitPortraitDatasheet(c.unit)}
                              fallback={lead?.source}
                            />
                            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: '1 1 auto' }}>
                              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                                <span style={{ fontWeight: 700, fontSize: 13.5, lineHeight: 1.3, wordBreak: 'break-word', color: isSel ? 'var(--on-fill)' : 'var(--text)' }}>
                                  {c.unit.name}
                                </span>
                                {c.bearer && (
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 2,
                                      padding: '1px 6px',
                                      borderRadius: 4,
                                      background: isSel ? 'rgba(0,0,0,0.3)' : 'var(--accent-soft)',
                                      color: isSel ? 'var(--on-fill)' : 'var(--accent)',
                                      fontSize: 10.5,
                                      fontWeight: 800,
                                      textTransform: 'uppercase',
                                      letterSpacing: '0.04em',
                                    }}
                                  >
                                    Bearer
                                  </span>
                                )}
                              </div>
                              <span className="tiny" style={{ color: isSel ? 'var(--on-fill)' : 'var(--text-3)', opacity: isSel ? 0.85 : 1, marginTop: 2 }}>
                                {c.kind === 'other' ? 'Terminators' : 'Battleline'} · {alive(c.unit).length} model(s) · {c.unit.pts} pts
                              </span>
                              {sub.enh ? (
                                <div
                                  style={{
                                    color: isSel ? 'var(--on-fill)' : 'var(--accent)',
                                    fontWeight: 800,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    marginTop: 3,
                                    fontSize: 12,
                                  }}
                                >
                                  <Icon name="enhancement" size={13} />
                                  <span>{sub.enh}</span>
                                </div>
                              ) : (
                                <div
                                  style={{
                                    color: isSel ? 'var(--on-fill)' : 'var(--text-3)',
                                    fontStyle: 'italic',
                                    fontSize: 11.5,
                                    marginTop: 3,
                                    opacity: isSel ? 0.85 : 0.8,
                                  }}
                                >
                                  No Enhancement
                                </div>
                              )}
                              {sub.weapons && (
                                <span
                                  className="tiny"
                                  style={{
                                    color: isSel ? 'var(--on-fill)' : 'var(--text-2)',
                                    opacity: isSel ? 0.85 : 0.9,
                                    marginTop: 2,
                                    whiteSpace: 'normal',
                                    wordBreak: 'break-word',
                                  }}
                                >
                                  {sub.weapons}
                                </span>
                              )}
                            </div>
                          </div>
                          {isPlaced ? (
                            <span
                              style={{
                                flexShrink: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '4px 9px',
                                borderRadius: 4,
                                border: '1px solid var(--line-2)',
                                color: isSel ? 'var(--on-fill)' : 'var(--text-3)',
                                background: isSel ? 'rgba(0,0,0,0.2)' : 'var(--surface-2)',
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              <Icon name="check" size={12} /> Placed
                            </span>
                          ) : isSel ? (
                            <span
                              style={{
                                flexShrink: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '4px 9px',
                                borderRadius: 4,
                                background: 'rgba(0,0,0,0.25)',
                                color: 'var(--on-fill)',
                                fontSize: 11.5,
                                fontWeight: 800,
                                textTransform: 'uppercase',
                              }}
                            >
                              <Icon name="check" size={13} /> Infiltrator
                            </span>
                          ) : (
                            <span
                              style={{
                                flexShrink: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '4px 9px',
                                borderRadius: 4,
                                border: '1px solid var(--line-2)',
                                color: 'var(--text-3)',
                                fontSize: 11.5,
                                fontWeight: 600,
                              }}
                            >
                              Select
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })()}
        <div className="unit-strip">
          {groupUnits(pending).map((g) => {
            const isSelected = selUnit && g.units.some((u) => u.id === selUnit.id);
            const activeUnit = isSelected ? selUnit! : g.units[0];
            const sub = unitSubDetails(activeUnit);
            const dispName = unitDisplayName(activeUnit);
            return (
              <button
                key={g.key}
                className={`unit-pill ${isSelected ? 'sel' : ''} ${sub.text ? 'has-sub' : ''}`}
                onClick={() => {
                  if (isSelected) {
                    const idx = g.units.findIndex((u) => u.id === selUnit!.id);
                    const nextU = g.units[(idx + 1) % g.units.length];
                    setSel(nextU.id);
                    setFocusUnit(nextU.id);
                  } else {
                    setSel(g.units[0].id);
                    setFocusUnit(g.units[0].id);
                  }
                }}
              >
                <span className="unit-pill-main">
                  <span className="pill-face" aria-hidden="true">
                    <Portrait kind={unitToken(activeUnit)} owner={activeUnit.owner} character={activeUnit.models.some((m) => m.isCharacter)} size={26} datasheet={unitPortraitDatasheet(activeUnit)} fallback={unitLeadModel(activeUnit)?.source} />
                  </span>
                  <span style={{ fontWeight: 600 }}>{dispName.length > 22 ? dispName.slice(0, 21) + '…' : dispName}</span>
                  <span className="muted"> {alive(activeUnit).length}/{activeUnit.startingStrength}</span>
                  {g.count > 1 && <span className="unit-pill-count">[×{g.count}]</span>}
                </span>
                {sub.text && (
                  <span className="unit-pill-sub">
                    {sub.enh && <span className="pill-enh"><Icon name="enhancement" size={11} />{sub.enh}</span>}
                    {sub.enh && (sub.attached || sub.weapons) && <span> · </span>}
                    {sub.attached && <span className="pill-att">{sub.attached}</span>}
                    {sub.attached && sub.weapons && <span> · </span>}
                    {sub.weapons && <span className="pill-wep">{sub.weapons}</span>}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {u ? (
          <div className="row">
            <button className="btn primary" onClick={() => setMode({ k: 'place', unitId: u.id, how: 'deploy' })}>Set up in deployment zone</button>
            {(u.core.infiltrators || unitFlags(s, u).infiltrators) && <button className="btn" onClick={() => setMode({ k: 'place', unitId: u.id, how: 'infiltrate' })}>Infiltrate</button>}
            {s.units.filter((t) => t.owner === p && t.transport && (t.status === 'board' || t.status === 'pending') && !canEmbarkIn(s, u, t)).map((t) => (
              <button key={t.id} className="btn" onClick={() => { const e = act((g) => embarkUnit(g, unitById(g, u.id), unitById(g, t.id), true)); if (e) flash(e); else setSel(null); }}>Embark in {t.name} ({transportSpaceUsed(s, t)}/{t.transport!.capacity})</button>
            ))}
          </div>
        ) : <div className="muted small">Select a unit to set up</div>}
        {s.units.filter((t) => t.owner === p && t.transport && t.keywords.includes('DEDICATED TRANSPORT') && t.status !== 'destroyed' && !embarkedIn(s, t).length).map((t) => (
          <div key={t.id} className="tiny err"><Icon name="transport" size={14} /> {t.name} is empty: a Dedicated Transport must start the battle with a unit embarked or it is destroyed (select a unit and tap "Embark")</div>
        ))}
        {u && unitCard(u)}
      </>
    );
  };

  const [detPick, setDetPick] = useState<string[]>([]);
  const [resPick, setResPick] = useState<string[]>([]); // units being declared into Reserves before deployment
  const [initResPlayers, setInitResPlayers] = useState<number[]>([]);

  useEffect(() => {
    if (s.phase === 'deploy') {
      const p = s.deployTurn;
      if (!bots.includes(p) && !(s.autoDeploy ?? []).includes(p) && !(s.reservesDeclared ?? []).includes(p) && !initResPlayers.includes(p)) {
        setInitResPlayers((cur) => [...cur, p]);
        const pre = s.units.filter((u) => u.owner === p && u.status === 'pending' && u.reserve).map((u) => u.id);
        if (pre.length > 0) {
          setResPick(pre);
        }
      }
    } else if (initResPlayers.length > 0) {
      setInitResPlayers([]);
    }
  }, [s.phase, s.deployTurn, s.reservesDeclared, s.units, initResPlayers, bots, s.autoDeploy]);
  const AUTO_LABEL: Record<string, React.ReactNode> = { full: <><Icon name="check" size={13} /> Automated</>, partial: <><Icon name="partial" size={13} /> Mostly automated</>, manual: <><Icon name="hand" size={13} /> Manual</>, none: <><Icon name="hand" size={13} /> Not supported (read the rule)</> };
  /** Detachment rules of player p: what the app applies, and "pick one" choices such as Combat Doctrines. */
  const detPanel = (p: PlayerId) => {
    // only a detachment rule that needs a pick now (a Combat Doctrine...) is shown: the rest just run
    const choices = detChoices(s, p);
    const summary = detSummary(s, p).filter((d) => choices.some((c) => c.rule === d.name && c.open));
    if (!summary.length) return null;
    return (
      <div className="card det-card">
        {summary.map((d) => {
          const ch = choices.find((c) => c.rule === d.name);
          const need = ch?.choice.pick ?? 1;
          const pick = (ids: string[]) => { const e = act((g) => pickDetChoice(g, p, d.name, ids)); if (e) flash(e); else { setDetPick([]); flash(`${ch!.choice.name}: ${ids.map((id) => { const o = ch!.choice.options.find((x) => x.id === id); return o ? `${o.name} — ${o.text}` : id; }).join(' · ')}`); } };
          return (
            <div key={d.name} className="det-row">
              <div className="small"><b>Detachment: {d.name}</b> <span className={`det-auto ${d.auto}`}>{AUTO_LABEL[d.auto]}</span></div>
              {d.active.length > 0 && <div className="small"><span className="chip on">Active: {d.active.join(' + ')}</span>{(() => { const txt = d.active.map((n) => ch?.choice.options.find((o) => o.name === n)?.text).filter(Boolean); return txt.length ? <span className="tiny"> — {txt.join(' · ')}</span> : null; })()}</div>}
              {ch && ch.open && (
                <div className="det-choice">
                  <div className="tiny muted">{ch.choice.name} — select {need}{ch.choice.when === 'command' ? ' (until your next Command phase)' : ch.choice.when === 'round' ? ' (for the battle round)' : ' (for the battle)'}{ch.choice.uses === 'eachOnce' ? ' · each once per battle' : ch.choice.uses === 'limit' ? ` · ${ch.choice.limit} uses (${(ch.choice.limit ?? 1) - ch.state.count} left)` : ''}</div>
                  <div className="det-opts">
                    {ch.options.map(({ o, why }) => (
                      <button key={o.id} className={`btn small ${detPick.includes(o.id) ? 'on' : ''}`} disabled={!!why} title={why ?? o.text}
                        onClick={() => (need === 1 ? pick([o.id]) : setDetPick((cur) => (cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id].slice(-need))))}>
                        <b>{o.name}</b><span className="tiny"> {why ?? (ch.state.used.includes(o.id) ? `extra use (${d.name}) — ${o.text}` : o.text)}</span>
                      </button>
                    ))}
                  </div>
                  {need > 1 && <button className="btn small primary" disabled={detPick.length !== need} onClick={() => pick(detPick)}>Confirm ({detPick.length}/{need})</button>}
                </div>
              )}
              {d.manual && <div className="tiny muted">Manual: {d.manual}</div>}
            </div>
          );
        })}
      </div>
    );
  };

  const commandPanel = () => {
    const tests = s.shockTests;
    const pending = tests.filter((t) => t.passed === null);
    return (
      <>
        <div className="handoff">Command phase · {pName(s, s.active)} · both players gain 1CP</div>
        {selUnit && hasDeathstrikeMissile(selUnit) && selUnit.owner === s.active && (
          <div className="card" style={{ padding: 10, background: 'rgba(234, 88, 12, 0.12)', border: '1.5px solid #ea580c', margin: '6px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ fontWeight: 800, color: '#fb923c' }}><Icon name="objective" size={14} /> {selUnit.name} · Deathstrike Target Marker</span>
              <span className="tiny muted">{selUnit.dsMarker ? `Marker: (${selUnit.dsMarker.x.toFixed(1)}", ${selUnit.dsMarker.y.toFixed(1)}")` : 'No marker on battlefield'}</span>
            </div>
            <div className="tiny muted" style={{ marginBottom: 6 }}>
              Designate or adjust target coordinates anywhere on the battlefield during Command phase (6" blast radius).
            </div>
            <button
              type="button"
              className="btn small primary"
              disabled={!canDesignateDeathstrike(s, selUnit)}
              onClick={() => {
                setMode({ k: 'deathstrike-target', unitId: selUnit.id });
              }}
            >
              <Icon name="objective" size={14} /> {selUnit.dsMarker ? 'Adjust Target Marker' : 'Designate Target Marker'}
            </button>
          </div>
        )}
        {!selUnit && boardUnits(s, s.active).some(hasDeathstrikeMissile) && (
          <div className="tiny muted" style={{ margin: '4px 0 6px 0' }}>Tap a Deathstrike on the battlefield map to place or adjust its target marker.</div>
        )}
        {markRuleName(s, s.active) && (
          <div className="card" style={{ padding: 8 }}>
            <div className="small"><b>{markRuleName(s, s.active)}</b> — select one enemy unit: attacks against it re-roll the Hit roll{s.players[s.active].oathWoundBonus ? ' and get +1 to wound' : ''}{markRuleName(s, s.active) !== 'Oath of Moment' ? ' (HERETIC ASTARTES, not DAMNED)' : ''} until your next Command phase</div>
            <div className="unit-strip" style={{ marginTop: 6 }}>
              {boardUnits(s, other(s.active)).map((e) => (
                <button key={e.id} className={`unit-pill ${s.players[s.active].oathTarget === e.id ? 'sel' : ''}`} onClick={() => { act((g) => setOathTarget(g, g.active, e.id)); setSel(e.id); flash(`${markRuleName(s, s.active)} → ${e.name}`); }}>
                  <span className={`side-dot s${e.owner}`} aria-hidden="true" /> {e.name}
                  {s.players[s.active].oathTarget === e.id && <span className="oath-tag">{markRuleLabel(s, s.active)}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        {hasArmyRule(s, s.active, 'Oath of Moment') && s.players[s.active].oathTarget && boardUnits(s, s.active).some((x) => unitFlags(s, x).oathBackup) && (
          <div className="card" style={{ padding: 8 }}>
            <div className="small"><b>Master of Battle</b> — backup target: if the Oath of Moment target is destroyed, this unit becomes the target</div>
            <div className="unit-strip" style={{ marginTop: 6 }}>
              {boardUnits(s, other(s.active)).filter((e) => e.id !== s.players[s.active].oathTarget).map((e) => (
                <button key={e.id} className={`unit-pill ${s.players[s.active].oathBackup === e.id ? 'sel' : ''}`} onClick={() => act((g) => setOathBackup(g, g.active, e.id))}>
                  <span className={`side-dot s${e.owner}`} aria-hidden="true" /> {e.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {!bots.includes(s.active) && beaconCandidates(s, s.active).length > 0 && (
          <div className="card" style={{ padding: 8, marginBottom: 8 }}>
            <div className="small"><b>Beacon</b> — select the beacon unit (3VP outside your deployment zone, 5VP outside your territory)</div>
            <div className="unit-strip">
              {beaconCandidates(s, s.active).map((u) => {
                const sub = unitSubDetails(u);
                return (
                  <button
                    key={u.id}
                    className={`unit-pill ${s.players[s.active].sec.beacon === u.id ? 'sel' : ''}`}
                    aria-pressed={s.players[s.active].sec.beacon === u.id}
                    onClick={() => { const e = act((g) => setBeacon(g, g.active, u.id)); if (e) flash(e); }}
                  >
                    {u.name}
                    {sub.enh && (
                      <span className="pill-enh" style={{ color: 'var(--accent)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
                        <Icon name="enhancement" size={11} />{sub.enh}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {!bots.includes(s.active) && s.players[s.active].secActive.includes('burden-of-trust') && (
          <div className="card" style={{ padding: 8, marginBottom: 8 }}>
            <div className="small"><b>Burden of Trust</b> — assign 1 guarding unit per objective (2VP per objective still guarded at end of opponent's turn)</div>
            {guardOptions(s, s.active).map((opt) => {
              if (opt.candidates.length === 0 && !opt.guardUnitId) return null;
              const assignedUnit = opt.guardUnitId ? s.units.find((u) => u.id === opt.guardUnitId) : null;
              return (
                <div key={opt.objId} style={{ marginTop: 6, padding: '4px 6px', background: 'rgba(255,255,255,0.03)', borderRadius: 6 }}>
                  <div className="tiny" style={{ fontWeight: 600, marginBottom: 4 }}>
                    {opt.objName}: {assignedUnit ? <span style={{ color: 'var(--accent)' }}>Guarded by {assignedUnit.name}</span> : <span className="muted">No unit guarding</span>}
                  </div>
                  <div className="unit-strip">
                    {opt.candidates.map((u) => {
                      const isAssigned = opt.guardUnitId === u.id;
                      const sub = unitSubDetails(u);
                      return (
                        <button
                          key={u.id}
                          className={`unit-pill ${isAssigned ? 'sel' : ''}`}
                          aria-pressed={isAssigned}
                          onClick={() => {
                            const e = act((g) => setGuard(g, g.active, opt.objId, isAssigned ? null : u.id));
                            if (e) flash(e);
                          }}
                        >
                          {u.name}
                          {sub.enh && (
                            <span className="pill-enh" style={{ color: 'var(--accent)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
                              <Icon name="enhancement" size={11} />{sub.enh}
                            </span>
                          )}
                          {isAssigned && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 4 }}><Icon name="check" size={13} /> (Guarding)</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!bots.includes(s.active) && s.players[s.active].secActive.includes('a-tempting-target') && (
          <div className="card" style={{ padding: '10px 12px', marginBottom: 8, border: '1.5px solid var(--accent)', background: 'var(--surface-2)' }}>
            <div className="small" style={{ marginBottom: 6 }}>
              <b>A Tempting Target</b> — select the decoy objective in No Man's Land (5VP if controlled):
            </div>
            <div className="unit-strip" style={{ gap: 6, flexWrap: 'wrap' }}>
              {temptingTargetCandidates(s, s.active).map(({ obj, index }) => {
                const isSel = s.players[s.active].sec.temptingTarget === obj.id;
                const loc = objLocationDesc(s, obj);
                return (
                  <button
                    key={obj.id}
                    className={`unit-pill ${isSel ? 'sel' : ''}`}
                    style={isSel ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--on-fill)', fontWeight: 700 } : {}}
                    aria-pressed={isSel}
                    onClick={() => {
                      const e = act((g) => setTemptingTarget(g, g.active, obj.id));
                      if (e) flash(e);
                      else flash(`Target set: Objective ${index + 1} (${loc})`);
                    }}
                  >
                    <span>Objective {index + 1} <small style={{ opacity: 0.85 }}>({loc})</small></span>
                    {isSel && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 6, fontWeight: 800 }}><Icon name="crosshair" size={13} /> Target</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {abilityChoices(s, s.active).filter((c) => onBoard(c.unit)).map((c) => (
          <div key={c.unit.id + c.name} className="card" style={{ padding: 8 }}>
            <div className="small"><b>{c.name}</b> · {c.unit.name} — select {c.pick} (until your next Command phase)</div>
            <div className="det-opts">
              {c.options.map((o) => (
                <button key={o} className={`btn small ${c.on.includes(o) ? 'on' : ''}`} onClick={() => {
                  const on = c.on.includes(o) ? c.on.filter((x) => x !== o) : [...c.on, o].slice(-c.pick);
                  act((g) => pickAbilities(g, c.unit.id, on));
                }}><span className={`radio-mark ${c.on.includes(o) ? 'on' : ''}`} aria-hidden="true" />{o}
                  {/* what the option does, from the datasheet, so the choice is not made blind */}
                  {c.on.includes(o) && c.unit.abilities.find((a) => a.name === o)?.text && <span className="tiny" style={{ display: 'block', fontWeight: 400 }}>{c.unit.abilities.find((a) => a.name === o)!.text}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
        {selUnit && selUnit.owner === s.active && abilityBar(selUnit.owner, { unitId: selUnit.id, whens: ['command', 'anyCommand', 'battleStart', 'opponentTurnEnd', 'anyPhase'] })}
        {hasArmyRule(s, s.active, 'Waaagh!') && (
          <div className="card row" style={{ padding: 8 }}>
            <div className="grow small"><b>WAAAGH!</b> (once per battle) — Orks are riled up: 5+ invulnerable save, ranged weapons have [ASSAULT], can charge after advancing, until the end of the next turn</div>
            {s.players[s.active].riledUntilTurn >= s.turn ? <span className="chip warn">WAAAGH! active</span>
              : <button className="btn small primary" disabled={s.players[s.active].waaaghUsed} onClick={() => act((g) => callWaaagh(g, g.active))}>{s.players[s.active].waaaghUsed ? 'Used' : 'WAAAGH!!!'}</button>}
          </div>
        )}
        {hasArmyRule(s, s.active, 'Voice of Command') && (() => {
          const officers = officersOf(s, s.active);
          if (!officers.length) return null;
          const activeOfficer = officers.find((o) => o.id === orderOfficerId) ?? officers.find((o) => ordersRemaining(s, o) > 0) ?? officers[0];
          const targets = activeOfficer ? boardUnits(s, s.active).filter((t) => canOfficerTarget(activeOfficer, t, s)) : [];
          const activeTarget = targets.find((t) => t.id === orderTargetId) ?? targets[0];
          const allowed = activeOfficer ? officerAllowedOrders(activeOfficer, s) : [];
          return (
            <div className="card" style={{ padding: 8 }}>
              <div className="small"><b>Voice of Command</b> — select an Officer, an eligible friendly unit, and an Order to issue until your next Command phase</div>
              <div style={{ marginTop: 6, marginBottom: 4 }} className="tiny muted">Officers:</div>
              <div className="unit-strip">
                {officers.map((o) => {
                  const rem = ordersRemaining(s, o);
                  return (
                    <button key={o.id} className={`unit-pill ${activeOfficer?.id === o.id ? 'sel' : ''}`} onClick={() => { setOrderOfficerId(o.id); setOrderTargetId(null); }}>
                      <span className={`side-dot s${o.owner}`} aria-hidden="true" /> {o.name} {rem > 0 ? `(${rem} left)` : '(done)'}
                    </button>
                  );
                })}
              </div>
              {activeOfficer && ordersRemaining(s, activeOfficer) > 0 && targets.length > 0 && (
                <>
                  <div style={{ marginTop: 8, marginBottom: 4 }} className="tiny muted">Eligible Targets ({activeOfficer.name}):</div>
                  <div className="unit-strip">
                    {targets.map((t) => {
                      const cur = currentOrders(t);
                      return (
                        <button key={t.id} className={`unit-pill ${activeTarget?.id === t.id ? 'sel' : ''}`} onClick={() => setOrderTargetId(t.id)}>
                          <span className={`side-dot s${t.owner}`} aria-hidden="true" /> {t.name} {cur.length ? `[${cur.join(', ')}]` : ''}
                        </button>
                      );
                    })}
                  </div>
                  {activeTarget && (
                    <>
                      <div style={{ marginTop: 8, marginBottom: 4 }} className="tiny muted">Issue Order to {activeTarget.name}:</div>
                      <div className="det-opts">
                        {allowed.map((ord) => (
                          <button key={ord} className="btn small" onClick={() => {
                            act((g) => issueOrder(g, activeOfficer.id, activeTarget.id, ord));
                            flash(`${activeOfficer.name} issued ${ord} to ${activeTarget.name}`);
                          }}>
                            {ord}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          );
        })()}
        {detPanel(s.active)}
        {tests.length === 0 && <div className="muted small">No Battle-shock tests needed</div>}
        {tests.map((t) => {
          const u = U(t.unitId);
          const ib = canUseStratagem(s, u.owner, 'insane-bravery', u);
          return (
            <div key={t.unitId} className="row card shock-row" style={{ padding: 8 }}>
              <div className="grow small"><b>{u.name}</b><div className="tiny muted">{u.battleShocked ? 'Battle-shocked' : 'Below Half-strength'} · needs 2D6 ≥ {bestLd(u, s)}</div></div>
              {t.passed === null ? (
                <>
                  <button className="btn small" disabled={!!ib} onClick={() => act((g) => rollBattleShock(g, u.id, true))}>Insane Bravery 1CP</button>
                  <button className="btn small primary" onClick={() => act((g) => rollBattleShock(g, u.id))}>Roll</button>
                </>
              ) : (
                <>
                  <span className={t.passed ? 'p0' : 'err'}>{t.auto ? 'Passed (Insane Bravery)' : `${t.result} ${t.passed ? 'Passed' : 'Battle-shocked!'}`}</span>
                  {t.passed === false && !t.auto && !t.rerolled && !canUseStratagem(s, u.owner, 'command-reroll') && (
                    <button className="btn small" onClick={() => { const e = act((g) => rerollBattleShock(g, u.id)); if (e) flash(e); }}>Command Re-roll 1CP</button>
                  )}
                </>
              )}
            </div>
          );
        })}
        <div className="sticky-act"><button className="btn primary big wide" disabled={pending.length > 0} onClick={() => {
          setSel(null);
          setMode(null);
          setDraft(null);
          setCheck(null);
          setActPick(null);
          setStratPick(null);
          setTape({ on: false });
          play('turn');
          act((g) => endPhase(g));
        }}>{pending.length ? `Roll the Battle-shock tests first (${pending.length})` : 'To Movement'}</button></div>
      </>
    );
  };

  const movementPanel = () => {
    if (mode?.k === 'place') return placePanel();
    if (mode?.k === 'move' && modeUnit) {
      const advRR = mode.kind === 'advance' ? canUseStratagem(s, modeUnit.owner, 'command-reroll', modeUnit) : 'x';
      return (
        <>
          <div style={{ fontWeight: 700, padding: '4px 0', color: 'var(--text)' }}><b>{modeUnit.name}</b> · {mode.kind === 'normal' ? 'Normal Move' : mode.kind === 'advance' ? `Advance (M + ${modeUnit.advanceRoll})` : 'Fall Back'}</div>
          {moveControls(mode.kind, () => confirmMove(mode.kind),
            mode.kind === 'advance' && unitHasAbility(modeUnit, 'Waaagh!') && freeAdvRR !== modeUnit.id ? <button className="btn small" onClick={() => { act((g) => rollAdvance(g, unitById(g, modeUnit.id))); setFreeAdvRR(modeUnit.id); setDraft(startPaths(modeUnit)); }}>Re-roll advance (Waaagh!, free)</button>
            : mode.kind === 'advance' && canDetReroll(s, modeUnit, 'advance') ? <button className="btn small" onClick={() => { act((g) => detReroll(g, unitById(g, modeUnit.id), 'advance')); setDraft(startPaths(modeUnit)); }}>Re-roll advance (Detachment, free)</button>
            : mode.kind === 'advance' && !advRR ? <button className="btn small" onClick={() => { act((g) => { const gu = unitById(g, modeUnit.id); spendStratagem(g, gu.owner, 'command-reroll', gu); rollAdvance(g, gu); }); setDraft(startPaths(modeUnit)); }}>Re-roll advance 1CP</button> : undefined)}
        </>
      );
    }
    const mine = s.units.filter((u) => u.owner === s.active && (onBoard(u) || u.status === 'reserves' || u.status === 'embarked'));
    const offBoard = mine.filter((x) => x.status === 'reserves' || x.status === 'embarked');
    const u = selUnit && mine.includes(selUnit) && !selUnit.move ? selUnit : null;
    const moved = selUnit && mine.includes(selUnit) && selUnit.move && ['normal', 'advance', 'fallback'].includes(selUnit.move) ? selUnit : null;
    const rides = moved ? s.units.filter((t) => t.owner === s.active && t.transport && onBoard(t) && !canEmbarkIn(s, moved, t)) : [];
    return (
      <>

        {offBoard.length > 0 && (
          <div className="offboard-tray" style={{ marginBottom: 8 }}>
            <div className="tiny muted" style={{ marginBottom: 4 }}>Reserves & Embarked Units:</div>
            <div className="unit-strip">
              {groupUnits(offBoard).map((g) => {
                const isSelected = selUnit && g.units.some((u) => u.id === selUnit.id);
                const unacted = g.units.filter((u) => !u.move);
                const activeUnit = isSelected ? selUnit! : (unacted[0] ?? g.units[0]);
                const allDone = g.units.every((u) => !!u.move);
                const sub = unitSubDetails(activeUnit);
                const dispName = unitDisplayName(activeUnit);
                return (
                  <button
                    key={g.key}
                    className={`unit-pill ${allDone ? 'done' : ''} ${isSelected ? 'sel' : ''} ${sub.text ? 'has-sub' : ''}`}
                    onClick={() => {
                      if (isSelected) {
                        const idx = g.units.findIndex((u) => u.id === selUnit!.id);
                        const nextU = g.units[(idx + 1) % g.units.length];
                        setSel(nextU.id);
                        setFocusUnit(nextU.id);
                      } else {
                        setSel(activeUnit.id);
                        setFocusUnit(activeUnit.id);
                      }
                    }}
                  >
                    <span className="unit-pill-main">
                      <span className="pill-face" aria-hidden="true">
                        <Portrait kind={unitToken(activeUnit)} owner={activeUnit.owner} character={activeUnit.models.some((m) => m.isCharacter)} size={26} datasheet={unitPortraitDatasheet(activeUnit)} fallback={unitLeadModel(activeUnit)?.source} />
                      </span>
                      <span style={{ fontWeight: 600 }}>{dispName.length > 22 ? dispName.slice(0, 21) + '…' : dispName}</span>
                      <span className="muted"> {alive(activeUnit).length}/{activeUnit.startingStrength}</span>
                      {g.count > 1 && <span className="unit-pill-count">[×{g.count}]</span>}
                    </span>
                    {sub.text && (
                      <span className="unit-pill-sub">
                        {sub.enh && <span className="pill-enh"><Icon name="enhancement" size={11} />{sub.enh}</span>}
                        {sub.enh && (sub.attached || sub.weapons) && <span> · </span>}
                        {sub.attached && <span className="pill-att">{sub.attached}</span>}
                        {sub.attached && sub.weapons && <span> · </span>}
                        {sub.weapons && <span className="pill-wep">{sub.weapons}</span>}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {(() => {
          const rigs = s.units.filter((t) => t.owner === s.active && t.transport && onBoard(t));
          if (!rigs.length) return null;
          return (
            <div className="transport-box">
              {rigs.map((t) => {
                const pax = s.units.filter((x) => x.embarkedIn === t.id && x.status === 'embarked');
                const dm = disembarkLabel(s, t);
                return (
                  <div key={t.id} className="small">
                    <b>{t.name}</b> <span className="muted">· capacity {transportSpaceUsed(s, t)}/{t.transport!.capacity}</span>
                    {pax.length ? pax.map((x) => (
                      <button key={x.id} className="btn small" disabled={!dm || !!x.move} onClick={() => { setSel(x.id); setMode({ k: 'place', unitId: x.id, how: 'disembark', transportId: t.id }); }}>
                        Disembark: {x.name}{dm ? ` (${dm})` : ''}
                      </button>
                    )) : <span className="muted"> · empty (units ending a move within 3" can embark)</span>}
                  </div>
                );
              })}
            </div>
          );
        })()}
        {u && u.status === 'embarked' && (() => {
          const t = U(u.embarkedIn!);
          const dm = disembarkLabel(s, t, u);
          const what: Record<string, string> = { Tactical: 'Tactical: can still move', Rapid: 'Rapid: cannot charge', Shock: 'Shock: cannot charge', Assault: 'Assault: can still charge', Combat: 'Combat: hazard + Battle-shocked' };
          return dm
            ? <button className="btn primary" onClick={() => setMode({ k: 'place', unitId: u.id, how: 'disembark', transportId: t.id })}>Disembark from {t.name} ({what[dm]})</button>
            : <div className="muted small">The transport Advanced / Fell Back: no disembarking this phase</div>;
        })()}
        {rides.map((t) => {
          // embark: after a Normal / Advance / Fall Back move, every model内的 3" of the transport
          const far = alive(moved!).filter((m) => !alive(t).some((n) => baseDist(m, n) <= 3 + 1e-6)).length;
          return (
            <button key={t.id} className="btn" disabled={far > 0} onClick={() => { const e = act((g) => embarkUnit(g, unitById(g, moved!.id), unitById(g, t.id))); if (e) flash(e); else setSel(null); }}>
              Embark in {t.name} ({transportSpaceUsed(s, t)}/{t.transport!.capacity}){far ? ` — ${far} model(s) still more than 3" away` : ''}
            </button>
          );
        })}
        {u && u.status === 'reserves' && (
          canIngress(s, u)
            ? <button className="btn primary" onClick={() => setMode({ k: 'place', unitId: u.id, how: hasDeepStrike(s, u) ? 'deepStrike' : 'ingress' })}>Arrive ({hasDeepStrike(s, u) ? 'Deep Strike' : 'Ingress'})</button>
            : <div className="muted small">Can arrive from Battle Round {arrivalRound(s, u)}</div>
        )}
        {u && onBoard(u) && (() => {
          const canFly = hasKw(u, 'FLY') && !unitFlags(s, u).grounded;
          const flyNow = fly && canFly;
          // the Advance dice were rolled (and the move then cancelled): the unit is committed to that Advance, with that
          // roll; no Normal move, no staying put, and no fresh roll by pressing Advance again
          const advanced = u.advanceRoll != null;
          const start = (kind: 'normal' | 'advance' | 'fallback') => {
            if (advanced) { setMode({ k: 'move', unitId: u.id, kind: 'advance', fly: flyNow }, startPaths(u)); return; }
            const ok = act((g) => {
              const gu = unitById(g, u.id);
              if (!beginMove(g, gu, kind)) return false;
              if (kind === 'advance') rollAdvance(g, gu);
              return true;
            });
            if (!ok) { flash(`${u.name} must Remain Stationary`); setSel(null); return; }
            setMode({ k: 'move', unitId: u.id, kind, fly: flyNow }, startPaths(u));
          };
          return (
            <>
              <div className="row acts sticky-action-bar">
                {advanced ? (
                  <button className="btn primary" onClick={() => start('advance')}><Icon name="advance" /> Advance (M + {u.advanceRoll}")</button>
                ) : (
                  <>
                    {!isEngaged(s, u) && <button className="btn primary" data-coach="normal" onClick={() => start('normal')}><Icon name="move" /> Normal {(alive(u)[0].profile.M ?? 0) + unitFlags(s, u).move}"</button>}
                    {!isEngaged(s, u) && <button className="btn" onClick={() => start('advance')}><Icon name="advance" /> Advance</button>}
                    {isEngaged(s, u) && <button className="btn" onClick={() => start('fallback')}><Icon name="fallback" /> Fall back</button>}
                    <button className="btn" onClick={() => { act((g) => remainStationary(g, unitById(g, u.id))); setSel(null); }}><Icon name="hold" /> Remain Stationary</button>
                  </>
                )}
                {canFly && <button className={`btn small ${fly ? 'on' : ''}`} onClick={() => setFly(!fly)}>Fly (−2")</button>}
                {alive(u).some((m) => m.hl) && (
                  <>
                    <button className="btn small" title="Pivot counter-clockwise 15°" onClick={() => { const res = act((g) => rotateUnit(g, u.id, -Math.PI / 12)); if (res?.reason) flash(res.reason); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Icon name="rotateCcw" size={13} /> −15°</button>
                    <button className="btn small" title="Pivot clockwise 15°" onClick={() => { const res = act((g) => rotateUnit(g, u.id, Math.PI / 12)); if (res?.reason) flash(res.reason); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Icon name="rotateCw" size={13} /> +15°</button>
                  </>
                )}
              </div>
              {unitCard(u)}
            </>
          );
        })()}
        {selUnit && selUnit.owner === s.active && abilityBar(selUnit.owner, { unitId: selUnit.id, whens: ['movement', 'endOfNormalMove', 'anyPhase'] })}
        {selUnit && selUnit.owner !== s.active && unitCard(selUnit)}
        {redoButton()}
        {(() => {
          const board = boardUnits(s, s.active);
          const moved = board.filter((x) => x.move).length;
          const left = board.length - moved;
          return endButton('movement', 'End Movement', board.length > 0 && board.every((x) => !x.move) && !s.units.some((x) => x.owner === s.active && x.status === 'reserves' && x.move), 'No unit has moved yet',
            left ? `${moved} of ${board.length} moved · the rest stay where they are` : 'Every unit has moved');
        })()}
      </>
    );
  };

  // Dark Pacts for a player who decides: before the attacks, Lethal Hits or Sustained Hits 1 (a Leadership test first)
  const pactRow = (u: UnitState) => {
    if (madePact(s, u)) return <div className="tiny pact-made"><Icon name="check" size={13} /> Dark Pact made this phase</div>;
    if (!decides(s, u.owner) || bots.includes(u.owner) || !canMakePact(s, u)) return null;
    const pact = (pick: PactPick) => act((g) => makeDarkPact(g, unitById(g, u.id), pick));
    return (
      <div className="row pact-row">
        <span className="tiny grow"><b>Dark Pact</b> · Leadership test (failed: D3 mortal wounds)</span>
        <button className="btn small" onClick={() => pact('lethal hits')}>Lethal Hits</button>
        <button className="btn small" onClick={() => pact('sustained hits 1')}>Sustained Hits 1</button>
      </div>
    );
  };

  const ritualPanel = () => (
    <RitualPanel s={s} act={act} flash={flash} setSel={setSel} rit={rit} setRit={setRit} casters={ritCasters}
      caster={ritActiveCaster} left={ritActiveLeft} ritual={ritActiveRitual} targets={ritActiveTargets} rolling={rolling} />
  );

  /** Every attack this weapon makes together: a plain total when the numbers are fixed, else the dice ("3 x D6 + 2"). */
  const attacksText = (ps: Pool[]) => {
    let fixed = 0;
    const dice = new Map<string, number>();
    for (const x of ps) for (const i of x.instances) {
      fixed += i.flat + (x.attackBonus ?? 0);
      for (const e of [i.A, ...i.extras]) {
        if (/^\d+$/.test(e.trim())) fixed += Number(e);
        else dice.set(e.trim().toUpperCase(), (dice.get(e.trim().toUpperCase()) ?? 0) + 1);
      }
    }
    if (!dice.size) return `${fixed} attack${fixed === 1 ? '' : 's'}`;
    return 'A ' + [...[...dice].map(([e, n]) => `${n > 1 ? n + ' x ' : ''}${e}`), ...(fixed ? [String(fixed)] : [])].join(' + ');
  };

  const shootPanel = () => {
    if (ritualOn) return ritualPanel();
    if (mode?.k === 'explosives' && modeUnit) {
      const flags = unitFlags(s, modeUnit);
      const gheist = flags.gheistskull && !modeUnit.used?.['Gheistskull'];
      const maxRange = gheist ? 18 : 8;
      const threshold = flags.esotericExplosives ? 3 : 4;
      return (
        <>
          <div className="small"><b>Explosives</b> ({modeUnit.name}): tap an enemy within {maxRange}" that a grenade model sees{gheist ? ' (Gheistskull)' : ''}</div>
          <div className="row">
            <button className="btn" onClick={() => setMode(null)}>Cancel</button>
            <button className="btn primary grow" disabled={!mode.target} onClick={() => {
              const res = act((g) => {
                const gu = unitById(g, modeUnit.id);
                spendStratagem(g, gu.owner, 'explosives', gu);
                const tgt = unitById(g, mode.target!);
                if (gheist && !explosiveModels(gu).some((m) => alive(tgt).some((e) => baseDist(m, e) <= 8 + 1e-6))) {
                  (gu.used ??= {})['Gheistskull'] = `battle|${g.round}`;
                }
                const r = rollN(g, 6);
                const n = r.filter((x) => x >= threshold).length;
                if (n) applyMortalWounds(g, tgt, n, 'Explosives');
                return { r, n };
              });
              flash(`Explosives: [${res.r.join(' ')}] ${res.n} MW`);
              setMode(null);
            }}>Throw (6D6, {threshold}+)</button>
          </div>
        </>
      );
    }
    if (mode?.k === 'shoot' && modeUnit) {
      const opt = { mode: mode.smode, useCloseQuarters: mode.useCQ, profile: mode.profile, skipWeapons: mode.skip };
      const remaining = unfiredWeaponNames(modeUnit);
      const firedAny = (modeUnit.weaponsFired?.length ?? 0) > 0;
      const res = mode.target ? buildShootPools(s, modeUnit.id, mode.target, opt) : null;
      // Collect all distinct ranged multi-profile weapons across ALL alive models
      const multiMap = new Map<string, WeaponData>();
      for (const m of alive(modeUnit)) {
        for (const w of m.weapons ?? []) {
          if (!w.profiles?.length) continue;
          if (!isMelee(w.profiles[0]) && w.profiles.length > 1 && !multiMap.has(w.name)) {
            multiMap.set(w.name, w);
          }
        }
      }
      const allMulti = [...multiMap.values()];

      // Collect CQ (pistols) and non-CQ ranged weapons
      const cqWeapons = new Map<string, WeaponData>();
      const nonCqWeapons = new Map<string, WeaponData>();
      for (const m of alive(modeUnit)) {
        for (const w of m.weapons ?? []) {
          if (!w.profiles?.length || isMelee(w.profiles[0])) continue;
          if (hasAbility(w.profiles[0], 'close-quarters')) {
            if (!cqWeapons.has(w.name)) cqWeapons.set(w.name, w);
          } else {
            if (!nonCqWeapons.has(w.name)) nonCqWeapons.set(w.name, w);
          }
        }
      }
      const hasCQ = cqWeapons.size > 0 && nonCqWeapons.size > 0;

      // Filter multi-profile weapons relevant to current selection
      const multi = allMulti.filter((w) => {
        if (!w.profiles?.length) return false;
        const isCq = hasAbility(w.profiles[0], 'close-quarters');
        if (mode.useCQ) return isCq;
        if (!isCq) return true;
        return alive(modeUnit).some((m) => m.weapons?.some((mw) => mw.name === w.name) && !m.weapons?.some((mw) => mw.profiles?.length && !isMelee(mw.profiles[0]) && !hasAbility(mw.profiles[0], 'close-quarters')));
      });

      // Rules that change a weapon (an Enhancement's +1 Damage) show on its card: pools of the picked target, else of the first in reach
      const previewTarget = mode.target ?? (targets.length ? targets[0] : undefined);
      const previewPools = res?.pools ?? (previewTarget ? buildShootPools(s, modeUnit.id, previewTarget, opt).pools : undefined);
      const plain = [...(mode.useCQ ? cqWeapons : nonCqWeapons).values()].filter((w) => w.profiles.length === 1);

      // Filter remaining weapons to only those that can actually fire in this mode
      const activeRemaining = remaining.filter((wName) => {
        const isCq = cqWeapons.has(wName);
        if (mode.useCQ) return isCq;
        if (!isCq) return true;
        return alive(modeUnit).some((m) => m.weapons?.some((mw) => mw.name === wName) && !m.weapons?.some((mw) => mw.profiles?.length && !isMelee(mw.profiles[0]) && !hasAbility(mw.profiles[0], 'close-quarters')));
      });

      return (
        <>
          {pactRow(modeUnit)}
          {hasDeathstrikeMissile(modeUnit) && (
            <div className="card deathstrike-control-panel" style={{
              background: 'linear-gradient(135deg, rgba(234, 88, 12, 0.18) 0%, rgba(15, 23, 42, 0.95) 100%)',
              border: '1.5px solid #f97316',
              borderRadius: 8,
              padding: '10px 14px',
              margin: '8px 0',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, color: '#fb923c', fontSize: '13.5px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <Icon name="objective" size={16} /> Deathstrike Missile System
                </div>
                {modeUnit.dsMarker ? (
                  <span style={{ background: 'rgba(234, 88, 12, 0.25)', border: '1px solid #f97316', color: '#fed7aa', padding: '2px 8px', borderRadius: 4, fontSize: '11px', fontWeight: 700 }}>
                    Target: ({modeUnit.dsMarker.x.toFixed(1)}", {modeUnit.dsMarker.y.toFixed(1)}")
                  </span>
                ) : (
                  <span style={{ background: 'rgba(239, 68, 68, 0.2)', border: '1px solid #ef4444', color: '#fca5a5', padding: '2px 8px', borderRadius: 4, fontSize: '11px', fontWeight: 700 }}>
                    No Target Marker
                  </span>
                )}
              </div>
              <div style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: 1.4 }}>
                {modeUnit.dsMarker
                  ? 'Target marker active. If this unit Remained Stationary this turn and did not designate/adjust this phase, launch the Plasma Warhead to hit every unit within 6"!'
                  : 'Place a Deathstrike Target marker anywhere on the battlefield. When launched, the Plasma Warhead deals 2D6 + Blast attacks to every unit within 6"!'}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn small"
                  style={{ background: '#1e293b', borderColor: '#475569', color: '#f8fafc', fontWeight: 700 }}
                  disabled={!canDesignateDeathstrike(s, modeUnit)}
                  onClick={() => setMode({ k: 'deathstrike-target', unitId: modeUnit.id })}
                >
                  <Icon name="objective" size={14} />
                  {modeUnit.dsMarker ? 'Adjust Target Marker' : 'Designate Target Marker'}
                </button>
                <button
                  type="button"
                  className="btn small primary"
                  style={{
                    background: canFireDeathstrike(s, modeUnit) ? 'linear-gradient(180deg, #ea580c 0%, #c2410c 100%)' : undefined,
                    borderColor: canFireDeathstrike(s, modeUnit) ? '#f97316' : undefined,
                    color: '#fff',
                    fontWeight: 800,
                  }}
                  disabled={!canFireDeathstrike(s, modeUnit)}
                  onClick={() => {
                    act((g) => {
                      const gu = unitById(g, modeUnit.id);
                      fireDeathstrikeWarhead(g, gu);
                    });
                    flash(`Plasma Warhead detonated at target marker!`);
                  }}
                >
                  <Icon name="shoot" size={14} />
                  Launch Warhead (6" Blast)
                </button>
              </div>
              {!canFireDeathstrike(s, modeUnit) && (
                <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                  {!hasDeathstrikeMissile(modeUnit) ? 'Warhead already spent this battle.'
                    : !modeUnit.dsMarker ? 'Place a target marker on the battlefield first.'
                    : (modeUnit.used ?? {})['dsDesignated'] === `${s.turn}:${s.phase}` ? 'Target designated/adjusted this phase — can launch in a later phase.'
                    : modeUnit.move && modeUnit.move !== 'stationary' ? 'Unit moved this turn — must Remain Stationary to launch.'
                    : ''}
                </div>
              )}
            </div>
          )}
          <div className="small"><b>{modeUnit.name}</b> <span className="muted">· {mode.smode === 'snap' ? 'Snap Shooting' : mode.smode === 'normal' || mode.smode === 'assault' ? 'Shoot' : mode.smode === 'closeQuarters' ? 'Close-quarters' : mode.smode}{mode.target ? <> <Icon name="target" size={14} /> {U(mode.target).name}</> : targets.length ? ` · tap a target (${targets.length} in reach)` : ' · no enemy in range and sight'}</span></div>
          {mode.target && unitCard(U(mode.target))}
          {!mode.target && shootTargets.length > 0 && (
            <div className="pick-list" role="group" aria-label="Targets in range">
              <div className="pick-list-head">Pick a target</div>
              {shootTargets.map((id) => (
                <button key={id} className="pick-row" onClick={() => onTapUnit(id)}>
                  <b>{U(id).name}</b>
                  <span className="pick-gap">{unitDistance(modeUnit, U(id)).toFixed(1)}" away</span>
                  <span className="pick-chev" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          <div className={mode.target ? '' : 'fire-early'}>
          <WeaponFireModePanel
            hasCQ={hasCQ}
            smode={mode.smode}
            firedAny={firedAny}
            useCQ={Boolean(mode.useCQ)}
            nonCqWeapons={nonCqWeapons}
            cqWeapons={cqWeapons}
            multi={multi}
            plain={plain}
            pools={previewPools}
            profileChoices={mode.profile ?? {}}
            onSelectCQ={(useCQ) => setModeRaw({ ...mode, useCQ })}
            onSelectProfile={(weaponName, idx, profileName) => {
              setModeRaw({ ...mode, profile: { ...mode.profile, [weaponName]: idx } });
              flash(`${weaponName} → ${profileName}`);
            }}
          />
          </div>
          {!mode.overwatch && activeRemaining.length > 1 && (
            <div className="row wrap" style={{ alignItems: 'center', gap: '0.4rem', margin: '0.35rem 0' }}>
              <span className="label" style={{ fontSize: '0.78rem', color: 'var(--text-2)', fontWeight: 600 }}>Weapons shooting this target:</span>
              {activeRemaining.map((n) => {
                const off = (mode.skip ?? []).includes(n);
                return (
                  <button
                    key={n}
                    type="button"
                    className={`btn small ${off ? '' : 'on'}`}
                    aria-pressed={!off}
                    onClick={() => setModeRaw({ ...mode, skip: off ? (mode.skip ?? []).filter((x) => x !== n) : [...(mode.skip ?? []), n] })}
                  >
                    {!off && <Icon name="check" size={14} />}{n}
                  </button>
                );
              })}
            </div>
          )}
          {!mode.overwatch && abilityBar(modeUnit.owner, { unitId: modeUnit.id, whens: ['selectedToShoot', 'shooting'] })}
          {res?.error && <div className="err">{res.error}</div>}
          {res && !res.error && (() => {
            // one row per weapon profile; cover can differ per shooter, so pools are merged for display
            const T = U(mode.target!);
            const tFlags = unitFlags(s, T);
            const tHasStealth = !!(T.core.stealth || tFlags.stealth || T.buffs?.some((b) => b.kind === 'smoke'));
            const tHasLoneOp = !!((!T.sources || T.sources.length <= 1) && (T.core.loneOperative || loneOperativeNow(s, T) || tFlags.loneOperative));
            const tHasCover = res.pools.some((p) => p.skillNote?.includes('Cover')) || !!(T.buffs?.some((b) => b.kind === 'cover' || b.kind === 'smoke'));
            const groups = new Map<string, typeof res.pools>();
            for (const p of res.pools) { const k = p.weapon + '|' + p.profile.name; groups.set(k, [...(groups.get(k) ?? []), p]); }
            let total = 0, slain = 0;
            const rows = [...groups.values()].map((ps) => {
              const p = ps[0];
              const ev = ps.reduce((a, x) => a + expectedDamage(s, x, T).unsaved, 0);
              slain += ps.reduce((a, x) => a + expectedDamage(s, x, T).models, 0);
              total += ev;
              const models = ps.reduce((a, x) => a + x.models, 0);
              const covered = ps.filter((x) => x.skillNote.includes('Cover')).reduce((a, x) => a + x.models, 0);
              return (
                <div key={p.key} className="small">
                  <b>{p.weapon}{p.profile.name !== p.weapon ? ` – ${p.profile.name}` : ''}</b> <span className="muted">×{models}</span>
                  <span className="muted"> · {attacksText(ps)}</span>
                  <div className="statline">
                    Hit <b>{p.autoHit ? 'auto' : p.hitOn6Only ? '6' : `${p.skill}+`}</b>{p.hitMod ? ` (${p.hitMod > 0 ? '+' : ''}${p.hitMod})` : ''} · Wound <b>{p.woundNeed}+</b>{p.woundMod ? ` (+${p.woundMod})` : ''} · AP <b>{p.ap}</b> · D <b>{p.damage}</b>
                    {covered ? ` · cover ${covered}/${models}` : ''}
                    {p.rerollAllHits && <span className="oath-tag" style={{ background: 'rgba(217,119,6,0.18)', borderColor: '#d97706', color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 3 }}><Icon name="reroll" size={12} /> Re-roll Hits</span>}
                    {p.rerollHits1 && !p.rerollAllHits && !(p.rerollHits1 && p.rerollWounds1) && <span className="oath-tag" style={{ background: 'rgba(217,119,6,0.18)', borderColor: '#d97706', color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 3 }}><Icon name="reroll" size={12} /> Re-roll Hit 1s</span>}
                    {p.skillNote?.includes('For the Greater Good +1 BS') && <span className="oath-tag guided-tag"><Icon name="crosshair" size={12} /> Guided +1 BS</span>}
                    {p.skillNote?.includes('For the Greater Good (non-spotted)') && <span className="oath-tag" style={{ background: '#c62828' }}><Icon name="shock" size={12} /> Non-spotted −1 BS</span>}
                    {p.rerollHits1 && p.rerollWounds1 && <span className="oath-tag observer-tag"><Icon name="radar" size={12} /> Spotter 1s</span>}
                  </div>
                  {(() => {
                    // what changes this weapon's rolls: the army's rules, stratagems, abilities and the target's cover
                    const lines = [...new Set(ps.flatMap((x) => [x.attackNote, x.skillNote, x.hitNote, x.woundNote]).flatMap((n) => (n ?? '').split(' · ')).map((n) => n.trim()).filter((n) => n && !/^\d+ models? × A/.test(n) && !/^S\d+ vs T\d+/.test(n)))];
                    return lines.length ? <ul className="roll-notes">{lines.map((n) => <li key={n}>{n}</li>)}</ul> : null;
                  })()}
                </div>
              );
            });
            // what the target saves with against this attack: its armour save and its invulnerable save, which can differ against ranged and melee
            const dm = alive(T)[0];
            const invR = dm ? effectiveInSv(s, T, dm, true, false, modeUnit) : null, invM = dm ? effectiveInSv(s, T, dm, false, false, modeUnit) : null;
            const defLine = dm ? `Save ${dm.profile.Sv}+ · Invulnerable ${invR === null && invM === null ? 'none' : invR === invM ? `${invR}+` : `${invR === null ? 'none' : invR + '+'} vs ranged, ${invM === null ? 'none' : invM + '+'} vs melee`}` : '';
            return (
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {defLine && <div className="small muted">{T.name}: {defLine}</div>}
                {(tHasStealth || tHasCover || tHasLoneOp) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingBottom: 6, borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
                    {tHasStealth && (
                      <span className="oath-tag" style={{ background: 'var(--accent-soft)', borderColor: 'var(--accent)', color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 800 }}>
                        <Icon name="stealth" size={13} /> Stealth (−1 to Hit)
                      </span>
                    )}
                    {tHasCover && (
                      <span className="oath-tag" style={{ background: '#090d16', borderColor: '#4ade80', color: '#4ade80', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 800 }}>
                        <Icon name="shield" size={13} /> Benefit of Cover (−1 BS)
                      </span>
                    )}
                    {tHasLoneOp && (
                      <span className="oath-tag" style={{ background: '#090d16', borderColor: '#fbbf24', color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 800 }}>
                        <Icon name="radar" size={13} /> Lone Operative (12")
                      </span>
                    )}
                  </div>
                )}
                {rows}
                <div className="expect"><b className="num">≈ {slain < 0.95 ? slain.toFixed(1) : Math.round(slain)}</b> of {alive(T).length} {alive(T).length === 1 ? 'model' : 'models'} slain on average <span className="muted">({total.toFixed(1)} wounds through the saves)</span></div>
              </div>
            );
          })()}
          {res && !res.error && res.notes.map((n) => <div key={n} className="err">{n}</div>)}
          <div className="row">
            <button className="btn" onClick={() => setMode(null)}>Cancel</button>
            {mode.target && <button className="btn" onClick={() => setSheet(mode.target!)}>Datasheet</button>}
            <button className="btn primary grow" data-coach="fire" disabled={!res || !res.pools.length} onClick={() => {
              const skip = fastShooting || bots.includes(modeUnit.owner);
              act((g) => {
                const gu = unitById(g, modeUnit.id);
                if (mode.overwatch) spendStratagem(g, gu.owner, 'fire-overwatch', gu);
                if (skip) { autoShoot(g, gu.id, mode.target!, opt, !!mode.overwatch); return; }
                const r = buildShootPools(g, gu.id, mode.target!, opt);
                startAttack(g, mode.overwatch ? 'overwatch' : 'shoot', gu.id, mode.target!, r.pools);
              });
              // the unit has shot: its buttons go away so the board (and the shot) can be seen
              setMode(null);
              if (skip) setSel(null);
            }}>Shoot!{mode.overwatch ? ' (1CP)' : ''}</button>
          </div>
        </>
      );
    }
    const actKey = (o: ReturnType<typeof actionOptions>[number]) => o.unitId + o.action + (o.objId ?? '') + (o.terrainId ?? '') + (o.targetId ?? '');
    // a picked action waits for a second tap, so two units with the same name cannot be mixed up
    const confirmAct = () => {
      const o = actionOptions(s).find((x) => actKey(x) === pickedAct);
      if (!o) return null;
      const au = s.units.find((x) => x.id === o.unitId);
      const lead = au ? unitLeadModel(au) : undefined;
      return (
        <div className="row" style={{ marginTop: 6, gap: 6, alignItems: 'center' }}>
          {au && lead && <Portrait kind={unitToken(au)} owner={au.owner} character={au.models.some((m) => m.isCharacter && !m.dead)} size={34} datasheet={unitPortraitDatasheet(au)} fallback={[lead.name && lead.name !== lead.source ? modelPortraitKey(lead.source, lead.name) : lead.source, lead.source]} />}
          <span className="small grow">{o.label}</span>
          <button className="btn primary small" onClick={() => { act((g) => startAction(g, o)); flash(`${o.name}: started`); setPickedAct(null); setSel(o.unitId); }}>Confirm</button>
          <button className="btn small" onClick={() => setPickedAct(null)}>Cancel</button>
        </div>
      );
    };
    const mine = boardUnits(s, s.active);
    const u = selUnit && mine.includes(selUnit) ? selUnit : null;
    const modes = u ? shootingModes(s, u) : [];
    const canExplode = u && !u.selectedToShoot && !isEngaged(s, u) && u.move !== 'advance' && u.move !== 'fallback' && (hasKw(u, 'GRENADES') || hasKw(u, 'EXPLOSIVES')) && !canUseStratagem(s, u.owner, 'explosives', u);
    return (
      <>
        {!bots.includes(s.active) && ritualsReopenable(s, s.active) && (
          <button className="btn small" style={{ marginBottom: 6 }} onClick={() => act((g) => reopenRituals(g, g.active))}>Rituals (psychic tests)</button>
        )}
        {actionOptions(s).length > 0 && (
          <div style={{ background: 'rgba(37, 99, 235, 0.15)', border: '1px solid rgba(59, 130, 246, 0.5)', borderRadius: 8, padding: '8px 12px', margin: '6px 0' }}>
            <div style={{ fontWeight: 700, color: '#93c5fd', fontSize: '0.85rem', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Icon name="objective" size={15} /> Mission Actions Available:
            </div>
            {/* the same choice the bot makes for itself: an action where it is worth more than that unit's shooting */}
            <button className="btn small" style={{ marginBottom: 6 }} onClick={() => { const n = act((g) => autoActions(g, g.active)); flash(n ? `${n} mission action${n > 1 ? 's' : ''} started` : 'Shooting is worth more for every unit this turn'); }}>
              <Icon name="objective" size={14} /> Pick the best actions for me
            </button>
            <div className="row wrap" style={{ gap: 6 }}>
              {actionOptions(s).map((o) => {
                // the unit's picture first: the label names it, but several squads read alike and a face is found faster
                const au = s.units.find((x) => x.id === o.unitId);
                const lead = au ? unitLeadModel(au) : undefined;
                return (
                  <button
                    key={actKey(o)}
                    className={`btn small ${pickedAct === actKey(o) ? 'primary' : ''}`}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 8, textAlign: 'left', maxWidth: '100%' }}
                    onClick={() => { setPickedAct(actKey(o)); setSel(o.unitId); }}
                  >
                    {au && lead && <Portrait kind={unitToken(au)} owner={au.owner} character={au.models.some((m) => m.isCharacter && !m.dead)} size={34} datasheet={unitPortraitDatasheet(au)} fallback={[lead.name && lead.name !== lead.source ? modelPortraitKey(lead.source, lead.name) : lead.source, lead.source]} />}
                    <span>{o.label}</span>
                  </button>
                );
              })}
            </div>
            {confirmAct()}
          </div>
        )}
        {u && (
          <>
            <div className="row acts sticky-action-bar">
              {modes.length > 0 && (
                <button className="btn primary" data-coach="shoot" onClick={() => {
                  act((g) => autoSelectToShoot(g, unitById(g, u.id)));
                  setMode({ k: 'shoot', unitId: u.id, smode: modes[0], target: null, useCQ: false, profile: {} });
                }}>
                  <Icon name="shoot" /> Shoot
                </button>
              )}
              {hasDeathstrikeMissile(u) && (
                <button
                  type="button"
                  className="btn primary"
                  disabled={!canFireDeathstrike(s, u)}
                  style={{
                    background: canFireDeathstrike(s, u) ? 'linear-gradient(180deg, #ea580c 0%, #c2410c 100%)' : undefined,
                    borderColor: canFireDeathstrike(s, u) ? '#f97316' : undefined,
                    color: '#fff',
                    fontWeight: 800,
                  }}
                  onClick={() => {
                    act((g) => fireDeathstrikeWarhead(g, unitById(g, u.id)));
                    play('plasma');
                    flash('Deathstrike Warhead launched!');
                  }}
                >
                  <Icon name="shoot" /> Launch Warhead
                </button>
              )}
              {hasDeathstrikeMissile(u) && (
                <button
                  type="button"
                  className="btn"
                  disabled={!canDesignateDeathstrike(s, u)}
                  onClick={() => {
                    setMode({ k: 'deathstrike-target', unitId: u.id });
                    flash('Tap battlefield to place Deathstrike target marker (6" radius)');
                  }}
                >
                  <Icon name="objective" /> {u.dsMarker ? 'Relocate Marker' : 'Designate Target'}
                </button>
              )}
              {modes.length === 0 && !hasDeathstrikeMissile(u) && <span className="muted small">{u.selectedToShoot ? 'Already shot' : u.move === 'fallback' ? 'Fell Back: cannot shoot' : u.move === 'advance' ? 'Advanced (no Assault weapons)' : 'Cannot shoot'}</span>}
              {canExplode && <button className="btn small" onClick={() => setMode({ k: 'explosives', unitId: u.id, target: null })}>Explosives 1CP</button>}
              {u.weaponsFired.length > 0 && !u.selectedToShoot && <button className="btn small ghost" onClick={() => act((g) => endUnitShooting(unitById(g, u.id)))}>Done shooting with this unit</button>}
            </div>
            {hasDeathstrikeMissile(u) && u.dsMarker && (
              <div className="tiny muted" style={{ margin: '4px 0 6px 0', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Icon name="objective" size={13} /> Target Marker: ({u.dsMarker.x.toFixed(1)}", {u.dsMarker.y.toFixed(1)}") · 6" Blast Zone
              </div>
            )}
            {unitCard(u)}
            {u.weaponsFired.length > 0 && !u.selectedToShoot && <div className="tiny muted">Already fired: {u.weaponsFired.join(', ')} · its other weapons can shoot another target</div>}
            {actionOptions(s).filter((o) => o.unitId === u.id).length > 0 && (
              <div className="action-box">
                <div className="tiny"><b>Mission action</b> — instead of shooting (this unit cannot shoot or charge this turn)</div>
                {actionOptions(s).filter((o) => o.unitId === u.id).map((o) => (
                  <button key={actKey(o)} className={`btn small ${pickedAct === actKey(o) ? 'primary' : ''}`} onClick={() => setPickedAct(actKey(o))}>{o.label}</button>
                ))}
                {confirmAct()}
              </div>
            )}
          </>
        )}
        {!u && actionOptions(s).length > 0 && <div className="tiny muted">{new Set(actionOptions(s).map((o) => o.unitId)).size} unit(s) can start a mission action ({[...new Set(actionOptions(s).map((o) => o.name))].join(', ')}) — tap a unit to see it</div>}
        {s.pendingActions.filter((a) => a.player === s.active).length > 0 && <div className="tiny"><Icon name="wait" size={13} /> Actions completing at the end of the turn: {s.pendingActions.filter((a) => a.player === s.active).map((a) => `${MISSIONS.actions[a.action].name} (${U(a.unitId).name})`).join(', ')}</div>}
        {u && abilityBar(u.owner, { unitId: u.id, whens: ['shooting', 'afterShootingButton', 'anyPhase'] })}
        {selUnit && selUnit.owner !== s.active && unitCard(selUnit)}
        {(() => {
          const can = mine.filter((x) => shootingModes(s, x).length > 0 || hasDeathstrikeMissile(x)).length;
          return endButton('shooting', 'End Shooting', can > 0 && !mine.some((x) => x.shotTurn === s.turn || x.selectedToShoot), 'No unit has shot yet',
            can ? `${can} unit${can > 1 ? 's' : ''} can still shoot` : 'No unit left to shoot');
        })()}
      </>
    );
  };

  const chargePanel = () => {
    if (mode?.k === 'charge' && modeUnit) {
      const roll = modeUnit.chargeRoll ?? 0;
      const nearest = boardUnits(s, other(modeUnit.owner))
        .filter((e) => !hasKw(e, 'AIRCRAFT') || hasKw(modeUnit, 'FLY'))
        .map((e) => unitDistance(modeUnit, e))
        .sort((a, b) => a - b)[0];
      const cr = canUseStratagem(s, modeUnit.owner, 'command-reroll', modeUnit);
      const finish = () => {
        if (!mode.heroic) return;
        // Countercharge (Champions of Fenris) lets another CHARACTER intervene in the same phase
        act((g) => { const p = modeUnit.owner; g.window = heroicCandidates(g, p).length ? { kind: 'heroicIntervention', player: p } : null; });
      };
      return (
        <>
          <div className="big-result"><span>Charge roll:</span> <b className="big-num">{roll}"</b></div>
          {mode.targets.map((t) => <div key={t} className="charge-picked">{unitCard(U(t))}</div>)}
          {chargeOpts.length > 0 && (
            <div className="pick-list" role="group" aria-label="Enemy units in reach">
              <div className="pick-list-head">Enemy units in reach</div>
              {chargeOpts.map((id) => (
                <button key={id} className={`pick-row ${mode.targets.includes(id) ? 'on' : ''}`} aria-pressed={mode.targets.includes(id)} onClick={() => onTapUnit(id)}>
                  <span className="pick-radio" />
                  <b>{U(id).name}</b>
                  <span className="pick-gap">{unitDistance(modeUnit, U(id)).toFixed(1)}" to base</span>
                </button>
              ))}
            </div>
          )}
          {!chargeOpts.length && <div className="small">No target within the rolled distance: the charge fails{nearest !== undefined ? ` · nearest enemy ${nearest.toFixed(1)}" away; need ${nearest.toFixed(1)}" to touch bases` : ''}</div>}
          {mode.targets.length > 0 && moveControls('charge', () => confirmMove('charge', finish), <button className="btn small" onClick={() => {
            const add = autoApproach(s, modeUnit, mode.targets.map(U), roll);
            let pth = mergePaths(startPaths(modeUnit), add);
            pth = settleMove(s, modeUnit, 'charge', pth, { targets: mode.targets, fly: mode.fly, maxFor: () => roll });
            setDraft(pth);
            const chk = validateMove(s, modeUnit, 'charge', pth, { targets: mode.targets, fly: mode.fly });
            setCheck(chk.ok ? null : chk);
          }}>Auto</button>)}
          {check && !check.ok && <div className="tiny muted">Doesn't fit? Tap Auto, or "Cancel charge" (counts as a failed charge), then End Charge → Fight</div>}
          <div className="row">
            {canDetReroll(s, modeUnit, 'charge') && <button className="btn small" onClick={() => { act((g) => detReroll(g, unitById(g, modeUnit.id), 'charge', false, mode.heroic === 'fray' ? 6 : undefined)); setModeRaw({ ...mode, targets: [] }); setDraft(startPaths(modeUnit)); }}>Re-roll charge (Detachment, free)</button>}
            {!cr && <button className="btn small" onClick={() => { act((g) => rerollCharge(g, unitById(g, modeUnit.id), false, mode.heroic === 'fray' ? 6 : undefined)); setModeRaw({ ...mode, targets: [] }); setDraft(startPaths(modeUnit)); }}>Re-roll charge 1CP</button>}
            <button className="btn grow" onClick={() => { setMode(null); finish(); flash(`${modeUnit.name}: charge failed`); }}>{mode.targets.length ? 'Cancel charge' : 'Charge failed / Continue'}</button>
          </div>
        </>
      );
    }
    if (mode?.k === 'crush' && modeUnit) {
      if (!hasKw(modeUnit, 'MONSTER') && !hasKw(modeUnit, 'VEHICLE')) {
        setMode(null);
        return null;
      }
      const blocked = canUseStratagem(s, modeUnit.owner, 'crushing-impact', modeUnit);
      const tVal = alive(modeUnit)[0]?.profile.T ?? 4;
      return (
        <div style={{ padding: '0.4rem 0' }}>
          <div className="small" style={{ marginBottom: '0.35rem' }}>
            <b style={{ color: '#fca5a5' }}>Charge successful!</b> Use <b>Crushing Impact (1CP)</b>?
          </div>
          <div style={{ fontSize: '0.82rem', color: '#cbd5e1', marginBottom: '0.5rem' }}>
            Roll {tVal}D6 for {modeUnit.name} (T{tVal}): each 5+ deals 1 mortal wound to target (max 6), each 1 deals 1 mortal wound to {modeUnit.name}.
          </div>
          {crushTargets.length > 0 && (
            <div className="row wrap" style={{ gap: '0.4rem', marginBottom: '0.6rem' }}>
              {crushTargets.map((id) => {
                const target = U(id);
                return (
                  <button
                    key={id}
                    className="btn primary"
                    disabled={!!blocked}
                    onClick={() => {
                      const rolls = act((g) => crushingImpact(g, unitById(g, modeUnit.id), id));
                      flash(`Crushing Impact vs ${target.name}: [${rolls.join(' ')}]`);
                      setMode(null);
                    }}
                  >
                    Crush {target.name} ({tVal}D6)
                  </button>
                );
              })}
            </div>
          )}
          {blocked && <div className="tiny muted" style={{ marginBottom: '0.4rem' }}>{blocked}</div>}
          {!crushTargets.length && <div className="tiny muted" style={{ marginBottom: '0.4rem' }}>No engaged enemy unit can be targeted.</div>}
          <div className="row" style={{ marginTop: '0.5rem' }}>
            <button
              type="button"
              className="btn"
              style={{ minWidth: '150px' }}
              onClick={() => setMode(null)}
            >
              Cancel / Decline (Save 1CP)
            </button>
          </div>
        </div>
      );
    }
    const mine = boardUnits(s, s.active);
    const u = selUnit && mine.includes(selUnit) ? selUnit : null;
    const why = u ? chargeEligibility(s, u) : null;
    return (
      <>

        {u && (
          <>
            {why ? <div className="muted small" style={{ marginBottom: 6 }}>Cannot charge: {why}</div> : (
              <div className="row sticky-action-bar">
                <button className="btn primary" data-coach="charge" onClick={() => { act((g) => autoDeclareCharge(g, unitById(g, u.id), fly)); setMode({ k: 'charge', unitId: u.id, targets: [], fly }, startPaths(u)); }}>Declare charge (2D6)</button>
                {hasKw(u, 'FLY') && <button className={`btn small ${fly ? 'on' : ''}`} onClick={() => setFly(!fly)}>Fly (−2")</button>}
              </div>
            )}
            {unitCard(u)}
            {u.declaredCharge && isEngaged(s, u) && (hasKw(u, 'MONSTER') || hasKw(u, 'VEHICLE')) && !crushDeclined.has(`${s.turn}:${u.id}`) && (() => {
              const blocked = canUseStratagem(s, u.owner, 'crushing-impact', u);
              const enemies = engagedEnemies(s, u);
              const tVal = alive(u)[0]?.profile.T ?? 4;
              return (
                <div style={{ marginTop: '0.5rem', padding: '0.6rem 0.8rem', background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                    <span style={{ fontWeight: 800, color: '#fca5a5', fontSize: '0.9rem' }}>Crushing Impact (1CP)</span>
                    <span style={{ fontSize: '0.8rem', color: '#fecaca' }}>T{tVal} ({tVal}D6)</span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#cbd5e1', marginBottom: '0.45rem' }}>
                    Roll {tVal}D6: each 5+ deals 1 mortal wound to target (max 6), each 1 deals 1 mortal wound to {u.name}.
                  </div>
                  {blocked ? (
                    <div className="tiny muted">{blocked}</div>
                  ) : (
                    <div className="row wrap" style={{ gap: '0.4rem' }}>
                      {enemies.map((t) => (
                        <button
                          key={t.id}
                          className="btn small primary"
                          onClick={() => {
                            const rolls = act((g) => crushingImpact(g, unitById(g, u.id), t.id));
                            flash(`Crushing Impact vs ${t.name}: [${rolls.join(' ')}]`);
                            setCrushDeclined((previous) => new Set(previous).add(`${s.turn}:${u.id}`));
                          }}
                        >
                          Crush {t.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className="btn small"
                    style={{ marginTop: '0.45rem' }}
                    onClick={() => setCrushDeclined((previous) => new Set(previous).add(`${s.turn}:${u.id}`))}
                  >
                    Continue without Crushing Impact
                  </button>
                </div>
              );
            })()}
          </>
        )}
        {onAuto(s, s.active) && eligibleChargeUnits.size > 0 && (
          <button className="btn" onClick={() => {
            // what happened, unit by unit: who made it in, who rolled too short
            const res = act((g) => {
              const before = new Set(boardUnits(g, g.active).filter((x) => x.declaredCharge).map((x) => x.id));
              autoCharges(g);
              const now = boardUnits(g, g.active).filter((x) => x.declaredCharge && !before.has(x.id));
              const madeUnits = now.filter((x) => isEngaged(g, x)).map((x) => x.id);
              return { n: now.length, made: madeUnits, short: now.filter((x) => !isEngaged(g, x)).map((x) => `${x.name} rolled ${x.chargeRoll}"`) };
            });
            setSel(res?.made[0] ?? null);
            if (res) flash(!res.n ? 'No unit has a fair chance to reach an enemy' : `${res.made.length} of ${res.n} charge${res.n > 1 ? 's' : ''} made it in${res.short.length ? ` · ${res.short.join(', ')}` : ''}`);
          }}>Charge for me</button>
        )}
        {selUnit && selUnit.owner === s.active && abilityBar(selUnit.owner, { unitId: selUnit.id, whens: ['anyPhase'] })}
        {selUnit && selUnit.owner !== s.active && unitCard(selUnit)}
        {redoButton()}
        {(() => {
          const can = eligibleChargeUnits.size;
          return endButton('charge', 'End Charge → Fight', can > 0 && !mine.some((x) => x.declaredCharge), 'Some units can still charge',
            can ? `${can} unit${can > 1 ? 's' : ''} can still charge` : 'No unit in charge range');
        })()}
      </>
    );
  };

  const pilePanel = () => {
    if (mode?.k !== 'pile' || !modeUnit) return null;
    const u = modeUnit;
    const cm = mode.kind === 'consolidate' ? consolidateMode(s, u) : null;
    const pileTargets = isEngaged(s, u) ? engagedEnemies(s, u) : boardUnits(s, other(u.owner)).filter((e) => unitDistance(u, e) <= RULES.pileIn.targetRange);
    const auto = () => {
      let add: Paths;
      if (cm?.mode === 'objective' && cm.objective) add = autoApproach(s, u, [], pileDistance(s, u, 'consolidate'), { objective: polyCentroid(objectiveTerrain(s, cm.objective).poly) });
      else add = autoApproach(s, u, cm ? cm.enemies : pileTargets, pileDistance(s, u, mode.kind));
      setDraft(mergePaths(startPaths(u), add));
      setCheck(null);
    };
    return (
      <>
        <div className="small"><b>{u.name}</b> · {mode.kind === 'pileIn' ? `Pile-in ${pileDistance(s, u, 'pileIn')}"${mode.overrun ? ' (Overrun)' : ''}` : `Consolidate ${pileDistance(s, u, 'consolidate')}" — mode: ${cm?.mode ?? '-'}`}</div>
        {moveControls(mode.kind === 'pileIn' ? 'pile-in' : 'consolidate', () => confirmMove(mode.kind, () => {
          if (mode.kind === 'consolidate') act((g) => { if (g.fight?.pendingConsolidate) endConsolidateStep(g); });
          if (!mode.overrun) return;
          const eng = act((g) => {
            const gu = unitById(g, u.id);
            const e = engagedEnemies(g, gu).map((x) => x.id);
            if (!e.length) markFought(g, gu, false);
            return e;
          });
          if (eng.length) setModeRaw({ k: 'fight', unitId: u.id, target: eng.length === 1 ? eng[0] : null, epic: false });
        }), <button className="btn small" onClick={auto}>Auto</button>)}
      </>
    );
  };

  const fightPanel = () => {
    const f = s.fight!;
    if (mode?.k === 'pile') return pilePanel();
    if (f.step === 'pileIn') {
      // the bot's side piles in on its own; a person picks which units pile in (a unit that just charged included) before anything fights
      const p = f.stepPlayer;
      const ready = boardUnits(s, p).filter((x) => pileInEligible(s, x) && !f.movedThisStep.includes(x.id));
      if (bots.includes(p) || onAuto(s, p) || !ready.length) {
        setTimeout(() => act((g) => {
          if (g.fight?.step !== 'pileIn' || g.fight.stepPlayer !== p) return;
          for (const u of boardUnits(g, p).filter((x) => pileInEligible(g, x) && !g.fight!.movedThisStep.includes(x.id))) autoPileMove(g, u, 'pileIn');
          endPileInStep(g);
        }, true), 0);
        return null;
      }
      return (
        <>
          <div className="handoff">{pName(s, p)} · Pile in: units that charged or are engaged may move up to 3" towards the enemy, then the fighting starts</div>
          <div className="unit-strip">{ready.map((u) => unitPill(u, false, () => { setSel(u.id); setMode({ k: 'pile', unitId: u.id, kind: 'pileIn' }, startPaths(u)); }))}</div>
          <div className="row">
            <button className="btn" onClick={() => act((g) => { for (const u of boardUnits(g, p).filter((x) => pileInEligible(g, x) && !g.fight!.movedThisStep.includes(x.id))) autoPileMove(g, u, 'pileIn'); endPileInStep(g); })}>Pile in all (auto)</button>
            <button className="btn primary grow" onClick={() => act((g) => endPileInStep(g))}>Done <Icon name="next" /></button>
          </div>
        </>
      );
    }
    if (f.step === 'consolidate') {
      // the bot's side consolidates on its own; a player picks which of their units consolidate, and how
      const p = f.stepPlayer;
      const ready = boardUnits(s, p).filter((x) => consolidateEligible(s, x) && consolidateMode(s, x).mode && !f.movedThisStep.includes(x.id));
      if (bots.includes(p) || !ready.length) {
        setTimeout(() => act((g) => {
          if (g.fight?.step !== 'consolidate' || g.fight.stepPlayer !== p) return;
          if (bots.includes(p)) for (const u of boardUnits(g, p).filter((x) => consolidateEligible(g, x) && consolidateMode(g, x).mode)) autoPileMove(g, u, 'consolidate');
          endConsolidateStep(g);
        }, true), 0);
        return null;
      }
      return (
        <>
          <div className="handoff">{pName(s, p)} · Consolidate: units that fought may move up to 3" towards an enemy or an objective</div>
          <div className="unit-strip">{ready.map((u) => unitPill(u, false, () => { setSel(u.id); setMode({ k: 'pile', unitId: u.id, kind: 'consolidate' }, startPaths(u)); }))}</div>
          <button className="btn primary" onClick={() => act((g) => endConsolidateStep(g))}>Done <Icon name="next" /></button>
        </>
      );
    }
    // fight step
    if (mode?.k === 'fight' && modeUnit) {
      const u = modeUnit;
      // a choice only for models that carry more than one melee weapon; every other model just fights with its own
      const own = (m: ModelState) => meleeWeapons(m).filter((w) => w.profiles?.length && !hasAbility(w.profiles[0], 'extra-attacks'));
      const weapons = [...new Map(alive(u).filter((m) => own(m).length > 1).flatMap(own).map((w) => [w.name, w])).values()];
      const chars = alive(u).filter((m) => m.isCharacter);
      const ec = canUseStratagem(s, u.owner, 'epic-challenge', u);
      // melee weapons with several profiles (strike / sweep): the player picks one, as when shooting
      const multi = [...new Map(alive(u).flatMap(own).filter((w) => w.profiles.length > 1).map((w) => [w.name, w])).values()];
      const res = mode.target ? buildFightPools(s, u.id, mode.target, { weapon: mode.weapon, epicChallengeModel: mode.epic ? chars[0]?.id : undefined, profile: mode.profile, split: mode.split }) : null;
      // every melee weapon of the unit as a card like the Shooting panel's; a rule that changes one (an Enhancement's +1 Damage) shows in colour
      const plain = [...new Map(alive(u).flatMap((m) => meleeWeapons(m)).filter((w) => w.profiles?.length === 1).map((w) => [w.name, w])).values()];
      const previewPools = res ? undefined : fightTargets.length ? buildFightPools(s, u.id, fightTargets[0], { profile: mode.profile }).pools : undefined;
      // a weapon the build did not use (the models fight with the Power claw, the card of the Close combat weapon still shows the +1 WS of an aura): its own pools
      const cardTarget = mode.target ?? fightTargets[0];
      const cardPools = (() => {
        const base = res?.pools ?? previewPools ?? [];
        if (!cardTarget) return base;
        const have = new Set(base.map((x) => x.weapon));
        const extra = [...plain, ...multi, ...weapons].filter((w, i, a) => !have.has(w.name) && a.findIndex((x) => x.name === w.name) === i)
          .flatMap((w) => buildFightPools(s, u.id, cardTarget, { weapon: w.name, profile: mode.profile }).pools);
        return extra.length ? [...base, ...extra] : base;
      })();
      return (
        <>
          <div className="small"><b>{u.name}</b>{fightTargets.length > 1 ? ' · tap a target' : ''}{weapons.length > 1 ? ' · pick the weapon for models that carry several' : ''}</div>
          {mode.target && unitCard(unitById(s, mode.target))}
          {pactRow(u)}
          <div className="row">
            {weapons.length > 1 && weapons.map((w) => <button key={w.name} className={`btn small ${mode.weapon === w.name ? 'on' : ''}`} onClick={() => setModeRaw({ ...mode, weapon: w.name })}>{w.name}</button>)}
            {mode.target && fightCanSplit(s, u, unitById(s, mode.target)) && <button className={`btn small ${mode.split ? 'on' : ''}`} onClick={() => setModeRaw({ ...mode, split: !mode.split })} title="Half of each such model's attacks go here, the rest to the next unit">Split attacks</button>}
            {chars.length > 0 && !ec && <button className={`btn small ${mode.epic ? 'on' : ''}`} onClick={() => setModeRaw({ ...mode, epic: !mode.epic })}>Epic Challenge 1CP</button>}
          </div>
          <WeaponFireModePanel hasCQ={false} smode="fight" firedAny={false} useCQ={false} nonCqWeapons={new Map()} cqWeapons={new Map()} multi={multi} plain={plain} pools={cardPools}
            profileChoices={mode.profile ?? {}} onSelectProfile={(name, idx, pName) => { setModeRaw({ ...mode, profile: { ...mode.profile, [name]: idx } }); flash(`${name} → ${pName}`); }} onSelectCQ={() => {}} />
          {abilityBar(u.owner, { unitId: u.id, whens: ['selectedToFight', 'fightStartButton'] })}
          {res?.pools.map((p) => <div key={p.key} className="tiny">{p.weapon}: {p.attackNote} · Hit {p.skill}+ · Wound {p.woundNeed}+ ({p.woundNote}) · AP{p.ap} D{p.damage}</div>)}
          {res?.notes.map((n) => <div key={n} className="err">{n}</div>)}
          <div className="row">
            <button className="btn primary grow" disabled={!res || !res.pools.length} onClick={() => {
              const skip = fastShooting;
              act((g) => {
                const gu = unitById(g, u.id);
                if (mode.epic) spendStratagem(g, gu.owner, 'epic-challenge', gu);
                const r = buildFightPools(g, gu.id, mode.target!, { weapon: mode.weapon, epicChallengeModel: mode.epic ? chars[0]?.id : undefined, profile: mode.profile, split: mode.split });
                startAttack(g, 'fight', gu.id, mode.target!, r.pools);
                if (skip && g.window?.kind !== 'stratReaction') { // a stratagem question for the target waits first
                  resolveAll(g);
                  finishAttack(g);
                  concludeFight(g, gu.id);
                }
              });
              setMode(null);
              if (skip) setSel(null);
            }}>Fight!</button>
            {/* nothing to hit (out of reach, no model engaged): the unit can still be passed over so the phase moves on */}
            {(!mode.target || !res?.pools.length) && <button className="btn small" onClick={() => { act((g) => markFought(g, unitById(g, u.id), false)); setMode(null); setSel(null); }}>Does not fight</button>}
          </div>
        </>
      );
    }
    const cands = fc!;
    const overrunReady = selUnit && cands.units.includes(selUnit) && !isEngaged(s, selUnit) && selUnit.chargedTurn !== s.turn;
    return (
      <>
        {cands.player !== null && <div className="handoff">{pName(s, cands.player)} selects a unit to fight{cands.units.some((u) => u.chargedTurn === s.turn || u.core.fightsFirst || u.foughtFirstUntilTurn === s.turn) ? ' (Fights First units first)' : ''}</div>}

        {selUnit && cands.units.includes(selUnit) && unitCard(selUnit)}
        {selUnit && cands.units.includes(selUnit) && (isEngaged(s, selUnit) || selUnit.chargedTurn === s.turn) && selUnit.owner === cands.player && (
          <div className="row">
            <button className="btn primary grow" onClick={() => {
              const eng = fightRemaining(s, selUnit).map((e) => e.id);
              const tgt = eng.length === 1 ? eng[0] : (selUnit.chargeTargets?.length === 1 ? selUnit.chargeTargets[0] : null);
          setModeRaw({ k: 'fight', unitId: selUnit.id, target: tgt, epic: false });
            }}><Icon name="fight" /> Fight with {selUnit.name}</button>
            {!isEngaged(s, selUnit) && <button className="btn small" onClick={() => act((g) => markFought(g, unitById(g, selUnit.id), false))}>Skip (does not fight)</button>}
            {selUnit.fightPart?.key === `${s.turn}:${s.phase}` && <button className="btn small" onClick={() => act((g) => { markFought(g, unitById(g, selUnit.id)); openCounteroffensive(g, selUnit.owner); })}>Done fighting</button>}
          </div>
        )}
        {overrunReady && selUnit!.owner === cands.player && (
          <div className="row">
            <span className="small grow">{selUnit!.name} is no longer engaged</span>
            <button className="btn primary small" onClick={() => setMode({ k: 'pile', unitId: selUnit!.id, kind: 'pileIn', overrun: true }, startPaths(selUnit!))}><Icon name="fight" /> Overrun (pile in {pileDistance(s, selUnit!, 'pileIn')}")</button>
            <button className="btn small" onClick={() => act((g) => markFought(g, unitById(g, selUnit!.id), false))}>Skip (does not fight)</button>
          </div>
        )}
        {cands.units.length === 0 && <div className="muted small">No units can fight</div>}
      </>
    );
  };

  const scoutsPanel = () => {
    if (mode?.k === 'place') return placePanel();
    if (mode?.k === 'move' && modeUnit) {
      return (
        <>
          <div className="small"><b>{modeUnit.name}</b> · Scout move up to {scoutsOf(s, modeUnit)}" · must end more than {RULES.reserves.enemyDistance}" from enemies</div>
          {moveControls('scout', () => confirmMove('scout'))}
        </>
      );
    }
    const p = s.deployTurn;
    const list = scoutUnits(s, p);
    const reserved = scoutReserves(s, p);
    return (
      <>
        <div className="handoff">Pre-battle · Scouts · {pName(s, p)}</div>
        <div className="unit-strip">{list.map((u) => unitPill(u, false, () => { setSel(u.id); setMode({ k: 'move', unitId: u.id, kind: 'scout', fly: false }, startPaths(u)); }))}</div>
        {reserved.length > 0 && <div className="small muted">In Reserves with Scouts: set up in your deployment zone</div>}
        <div className="unit-strip">{reserved.map((u) => unitPill(u, false, () => { setSel(u.id); setMode({ k: 'place', unitId: u.id, how: 'deploy' }); }))}</div>
        {!list.length && !reserved.length && <div className="muted small">No Scouts units left to move</div>}
        <button className="btn primary" onClick={() => { act((g) => endScouts(g)); setSel(null); }}>Done <Icon name="next" /></button>
      </>
    );
  };

  const missionsSheet = () => {
    const L = deploymentById(s.deploymentId);
    const whenTh: Record<string, string> = { endOfYourTurn: 'end of your turn', endOfYourCommandPhase: 'end of your Command phase (last round: end of turn)', endOfBattle: 'end of the battle', endOfAnyTurn: 'end of every turn' };
    return (
      <div className="tray-backdrop" onClick={() => setShowMissions(false)}>
        <div className="tray has-swipe-handle" onClick={(e) => e.stopPropagation()}>
          <button className="tray-swipe-zone" aria-label="Close mission sheet" onClick={() => setShowMissions(false)} onPointerDown={(e) => {
            if (e.pointerType === 'mouse') return;
            traySwipeStart.current = { id: e.pointerId, y: e.clientY };
            e.currentTarget.setPointerCapture(e.pointerId);
          }} onPointerUp={(e) => {
            const start = traySwipeStart.current;
            traySwipeStart.current = null;
            if (start?.id === e.pointerId && e.clientY - start.y > 55) setShowMissions(false);
          }} onPointerCancel={() => { traySwipeStart.current = null; }} />
          <div className="sheet-title">Mission</div>
          <div className="small muted">{L.name} · Layout {L.matchup.map((m) => dispositionById(m).name).join(' vs ')} #{L.number} · {s.objectives.length} objectives</div>
          {s.players.map((P, i) => {
            const p = i as PlayerId;
            const prim = primaryById(P.primaryId);
            const disp = dispositionById(P.disposition as DispositionId);
            const M = P.mission;
            const notes = [
              M?.trapped?.length ? `trapped ${M.trapped.length}` : null,
              M?.decoyed?.length ? `decoyed ${M.decoyed.length}` : null,
              M?.consecrated?.length ? `consecrated ${M.consecrated.length}` : null,
              M?.triangulated?.length ? `triangulated ${M.triangulated.length}` : null,
              M?.condemned?.length ? `condemned: ${M.condemned.map((id) => U(id).name).join(', ')}` : null,
              s.markers?.filter((m) => m.owner === p).length ? `operation marker ${s.markers.filter((m) => m.owner === p).length}` : null,
            ].filter(Boolean);
            const act0 = prim.action ? MISSIONS.actions[prim.action] : undefined;
            return (
              <div key={i} className={`card side ${i ? 's1' : ''}`}>
                <div className="row">
                  <span className="disp-chip" style={{ background: disp.color }}>{disp.name}</span>
                  <b className="grow">{P.name}</b>
                  <span className="small">{P.vp} / 45 VP</span>
                </div>
                <div style={{ fontWeight: 700 }}>Primary: {prim.name}</div>
                {prim.scoring.map((r) => (
                  <div key={r.text + r.rounds} className="small prim-row">
                    <span className="tiny muted">{roundsText(r.rounds, lastRound(s))} · {whenTh[r.when]}</span>
                    <div>{r.text} {r.tiers ? '' : r.vp > 0 ? <b>{r.vp}VP</b> : null}{r.bonus ? <span className="muted"> {r.bonusText ?? ''} (+{r.bonus.vp})</span> : null}</div>
                  </div>
                ))}
                {act0 && <div className="tiny"><b>Action: {act0.name}</b> — {act0.text}</div>}
                {notes.length > 0 && <div className="tiny muted">Status: {notes.join(' · ')}</div>}
                {P.secMode !== 'none' && (() => {
                  const fixedPicking = P.secMode === 'fixed' && P.secActive.length < 2;
                  return (
                    <div className="sec-block">
                      <div className="row"><b className="grow">Secondary ({P.secMode === 'tactical' ? 'Tactical' : 'Fixed'})</b><span className="small">{P.secVp} VP</span></div>
                      {fixedPicking && !bots.includes(p) && (
                        <>
                          <div className="small muted">Select 2 Fixed Missions (for the whole battle)</div>
                          <div className="row wrap">
                            {MISSIONS.secondaries.filter((x) => x.fixed).map((x) => (
                              <button key={x.id} className="btn small" onClick={() => act((g) => chooseFixedSecondaries(g, p, [...g.players[p].secActive, x.id]))} disabled={P.secActive.includes(x.id)}>{x.name}</button>
                            ))}
                          </div>
                        </>
                      )}
                      {!fixedPicking && P.secActive.length === 0 && <div className="small muted">{P.secMode === 'tactical' ? 'Cards are drawn up to 2 at the start of your Command phase' : '—'}</div>}
                      {!fixedPicking && P.secActive.map((id) => {
                        const d = secondaryById(id);
                        const extra = id === 'beacon' && P.sec.beacon ? `beacon: ${U(P.sec.beacon).name}` : id === 'a-tempting-target' && P.sec.temptingTarget ? `tempting target: objective ${s.objectives.findIndex((o) => o.id === P.sec.temptingTarget) + 1}` : id === 'burden-of-trust' ? `guarding ${P.sec.guards.length} objective(s)` : '';
                        return (
                          <div key={id} className="sec-card">
                            <div className="row"><b className="grow">{d.name}</b><span className="tiny muted">{d.when}</span></div>
                            <div className="small"><Em text={d.text} /></div>
                            {extra && <div className="tiny muted">{extra}</div>}
                            <div className="row" style={{ marginTop: 6 }}>
                              <span className="tiny muted grow">Scored automatically{P.secMode === 'fixed' ? ` · ${P.secFixedVp[id] ?? 0}/20 so far` : ''}</span>
                              {P.secMode === 'tactical' && !bots.includes(p) && !P.secSwapUsed && s.active === p && s.phase === 'command' && P.cp >= 1 && <button className="btn small ghost" onClick={() => act((g) => swapSecondary(g, p, id))}>New Orders 1CP</button>}
                            </div>
                            {!bots.includes(p) && (
                              <details className="tiny">
                                <summary>Score manually (if the app could not check it)</summary>
                                <div className="row wrap">{[1, 2, 3, 4, 5].map((v) => <button key={v} className="btn small ghost" onClick={() => { const got = act((g) => claimSecondary(g, p, id, v)); flash(`+${got} VP`); }}>+{v}</button>)}</div>
                              </details>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            );
          })}
          <div className="tiny muted">Primary: up to 15 VP per round, 45 total · Secondary: up to 15 VP per round, 45 total (Fixed: up to 20 per card)</div>
          <button className="btn" onClick={() => setShowMissions(false)}>Close</button>
        </div>
      </div>
    );
  };

  const panel = () => {
    if (replay) return (
      <div className="replay-controls">
        <div className="row wrap">
          <div className="grow">Replay · Round {s.round} · {PHASE_TH[s.phase]}</div>
          <button className="btn" disabled={replayIndex <= 0} onClick={() => onReplaySeek?.(Math.max(0, replayIndex - 1))} aria-label="Previous step">◀</button>
          <button
            className="btn primary"
            aria-label={replayPlaying ? 'Pause replay' : 'Play replay'}
            onClick={() => {
              if (replayIndex + 1 >= replayCount) onReplaySeek?.(0);
              setReplayPlaying((playing) => !playing);
            }}
          >
            {replayPlaying ? 'Pause' : 'Play'}
          </button>
          <button className="btn" disabled={replayIndex + 1 >= replayCount} onClick={() => onReplaySeek?.(Math.min(replayCount - 1, replayIndex + 1))} aria-label="Next step">▶</button>
          <button className="btn" onClick={onExit}>History</button>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(0, replayCount - 1)}
          value={Math.min(replayIndex, replayCount - 1)}
          aria-label="Seek replay"
          className="replay-seek"
          onChange={(e) => onReplaySeek?.(Number(e.currentTarget.value))}
        />
        <div className="row tiny muted"><span>Action {replayIndex + 1} / {replayCount}</span><span>{PHASE_TH[s.phase]}</span></div>
      </div>
    );
    if (s.phase === 'gameover') return (
      <div className="row">
        <div className="handoff grow">{s.winner === 'draw' ? 'The battle ends in a draw' : `${pName(s, s.winner as PlayerId)} wins`}</div>
        {onWatchReplay && replayFrames.current.length > 0 && (
          <button className="btn" onClick={() => onWatchReplay(replayFrames.current)}>Watch Replay</button>
        )}
        <button className="btn" onClick={() => setFinalSeen(false)}>Result</button>
        <button className="btn primary" onClick={onExit}>Home</button>
      </div>
    );
    if (spectate) return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
        {selUnit && (
          <div style={{ position: 'relative' }}>
            {unitCard(selUnit)}
            <button
              className="btn icon-only small"
              onClick={(e) => { e.stopPropagation(); setSel(null); }}
              style={{ position: 'absolute', top: 4, right: 4, padding: '2px 6px', fontSize: 11, background: 'rgba(0,0,0,0.4)', borderRadius: 4, zIndex: 2 }}
              title="Close inspection"
            >
              ✕
            </button>
          </div>
        )}
        <div className="row">
          {/* idle and bot-vs-bot: what was just done, not only who is playing */}
          <div className="bot-act spec grow"><span className={`bot-dot s${actingBot ?? 0}`} /><span className="spec-text"><b>{actingBot !== null ? pName(s, actingBot) : 'Between turns'}</b>{s.log.length ? <span>{s.log[s.log.length - 1].text}</span> : null}</span></div>
          <div className="seg spec-speed" role="radiogroup" aria-label="Speed">
            <button role="radio" aria-checked={speed === 0} className={speed === 0 ? 'on' : ''} onClick={() => setSpeed(0)}>Pause</button>
            <button role="radio" aria-checked={speed === 1} className={speed === 1 ? 'on' : ''} onClick={() => setSpeed(1)}>Normal</button>
            <button role="radio" aria-checked={speed === 2} className={speed === 2 ? 'on' : ''} onClick={() => setSpeed(2)}>Fast</button>
          </div>
        </div>
      </div>
    );
    if (s.window && (!actingBot || s.window.player !== actingBot)) return windowPanel();
    // the bot's turn: what it just did, in a line (the commander above says why)
    if (actingBot !== null) return (
      <div className="bot-act">
        <span className={`bot-dot s${actingBot}`} />
        <span
          className="grow"
          onClick={() => { if (thinking && abortThinkingRef.current) abortThinkingRef.current(); }}
          style={{ cursor: thinking ? 'pointer' : 'default' }}
          title={thinking ? 'Tap to skip thinking and move now' : undefined}
        >
          {thinking ? `${pName(s, actingBot)} is weighing its turn… (tap to move)` : `${pName(s, actingBot)} is playing…`}
        </span>
        {thinking && (
          <button
            className="btn small primary"
            onClick={() => { if (abortThinkingRef.current) abortThinkingRef.current(); }}
            title="Force bot to move immediately without waiting"
            style={{ fontWeight: 700 }}
          >
            Move Now
          </button>
        )}
        <button
          className={`btn small ff ${rush ? 'on' : ''}`}
          aria-pressed={rush}
          onClick={() => {
            if (thinking && abortThinkingRef.current) abortThinkingRef.current();
            setRush((v) => !v);
          }}
          title="Speed up the bot's turn: shorter pauses, results only"
        >
          <Icon name="advance" size={16} /> {rush ? 'Fast' : 'Faster'}
        </button>
      </div>
    );
    if (s.phase === 'scouts') return scoutsPanel();
    if (mode?.k === 'move' && (mode.kind === 'extra' || mode.kind === 'surge')) return extraMovePanel();
    if (s.window) return windowPanel();
    if (s.phase === 'deploy') return deployPanel();
    if (s.phase === 'command') return commandPanel();
    if (s.phase === 'movement') return movementPanel();
    if (s.phase === 'shooting') return shootPanel();
    if (s.phase === 'charge') return chargePanel();
    if (s.phase === 'fight') return fightPanel();
    return null;
  };

  const draftUnit = mode && (mode.k === 'move' || mode.k === 'place' || mode.k === 'charge' || mode.k === 'pile') ? mode.unitId : null;
  // the sides as the player thinks of them: army name
  const armyName = (p: PlayerId) => pName(s, p);
  const sideLabel = (p: PlayerId) => (bots.length === 1 && bots.includes(p) ? `${armyName(p)} (Bot)` : armyName(p));
  const turnText = s.phase === 'deploy' ? 'Deploy'
    : s.phase === 'scouts' ? 'Scouts'
    : s.phase === 'gameover' ? 'Battle over'
    : `${armyName(s.active)} Turn`;
  const final = s.phase === 'gameover' && !finalSeen;
  // first battles against the bot: a tip at each new thing to do, with the control to use ringed
  const ownSel = !!selUnit && selUnit.owner === human && onBoard(selUnit);
  const tip = human !== null && !coach.off && !viewing && !sheet && !showStrats && !reporting && !rolling && !final && !tape.on
    ? tipsNow({
      s, me: human, botActing: actingBot !== null,
      mode: mode ? { k: mode.k, kind: 'kind' in mode ? String(mode.kind) : undefined, target: 'target' in mode ? (mode.target as string | null) : undefined } : null,
      selFresh: ownSel && (s.phase !== 'movement' || !selUnit!.move) && (s.phase !== 'shooting' || !selUnit!.selectedToShoot),
      selCanShoot: ownSel && s.phase === 'shooting' && shootingModes(s, selUnit!).length > 0,
      selCanCharge: ownSel && s.phase === 'charge' && !chargeEligibility(s, selUnit!),
    }).find((t) => !coach.seen.includes(t.id)) ?? null
    : null;

  // army-wide buff cards of one side
  const buffCards = (p: PlayerId) => [
    ...[...armyChips[p]].map(([label, { target, tags }]) => (
      <div key={`a${p}${label}`} className={`buffcard p${p}`}>
        <b>{label}</b>
        <span>{target ? `${target}: ` : ''}{tags.join(' · ')}</span>
      </div>
    )),
    ...activeIds(s, p).map((id) => { const b = blessingById(id)!; return <div key={`${p}${id}`} className={`buffcard p${p}`}><b>{b.name}</b><span>{b.text}</span></div>; }),
    ...(s.players[p].pledge?.round === s.round || s.players[p].pactPoints
      ? [<div key={`pact${p}`} className={`buffcard p${p}`}><b>{s.players[p].pledge?.round === s.round ? `Pledge ${s.players[p].pledge!.n} · ` : ''}Pact {s.players[p].pactPoints ?? 0}</b><span>{PACT_BONUSES}</span></div>]
      : []),
    ...(s.players[p].miracleDice && s.players[p].miracleDice!.length > 0
      ? [<div key={`miracle${p}`} className={`buffcard p${p}`}>
          <b>Miracle Dice ({s.players[p].miracleDice!.length})</b>
          <div className="dice-pool-row">
            <span className="tiny muted">Pool:</span>
            <div className="dice-list">
              {s.players[p].miracleDice!.slice().sort((a, b) => b - a).map((d, i) => (
                <DiceFace key={i} value={d} size={22} variant="miracle" />
              ))}
            </div>
          </div>
        </div>]
      : []),
    ...(s.players[p].fateDice && s.players[p].fateDice!.length > 0
      ? [<div key={`fate${p}`} className={`buffcard p${p}`}>
          <b>Fate Dice ({s.players[p].fateDice!.length})</b>
          <div className="dice-pool-row">
            <span className="tiny muted">Pool:</span>
            <div className="dice-list">
              {s.players[p].fateDice!.slice().sort((a, b) => b - a).map((d, i) => (
                <DiceFace key={i} value={d} size={22} variant="fate" />
              ))}
            </div>
          </div>
        </div>]
      : []),
    ...(s.players[p].battleFocusTokens !== undefined && s.players[p].battleFocusTokens! > 0
      ? [<div key={`bf${p}`} className={`buffcard p${p}`}><b>Battle Focus</b><span>Tokens: {s.players[p].battleFocusTokens}</span></div>]
      : []),
    ...(s.players[p].votannAbility
      ? [<div key={`votann${p}`} className={`buffcard p${p}`}><b>Prioritised Efficiency ({s.players[p].yieldPoints ?? 0} YP)</b><span>Active: <b>{s.players[p].votannAbility}</b>{s.players[p].votannAbility === 'Hostile Acquisition' ? ' (+1 Hit vs objective targets, re-roll Advance & Charge)' : ' (+1 Hit from controlled objectives, −1 to Wound if S > T)'}</span></div>]
      : []),
    ...(s.players[p].admechImperative
      ? [<div key={`admech${p}`} className={`buffcard p${p}`}><b>Doctrina Imperatives</b><span>Active: <b>{s.players[p].admechImperative}</b>{s.players[p].admechImperative.startsWith('Protector') ? ' (Ranged [HEAVY], +1 BS; near Battleline: −1 to be hit in melee)' : ' (Ranged [ASSAULT], +1 WS; near Battleline: +1 AP to all attacks)'}</span></div>]
      : []),
    ...(s.players[p].painTokens !== undefined
      ? [<div key={`drukhari${p}`} className={`buffcard p${p}`}><b>Power from Pain ({s.players[p].painTokens} Tokens)</b><span>Spend 1 Pain token to Empower a unit{s.players[p].drukhariWagerWinning ? ` · Reaper's Wager: ${s.players[p].drukhariWagerWinning} winning` : ''}</span></div>]
      : []),
  ];
  // where an army's buff column goes: beside its own deployment zone (left / right, or top / bottom of the left side)
  const buffSide = (p: PlayerId): 'left' | 'right' | 'top' | 'bottom' => {
    const mid = (q: PlayerId) => { const z = zoneOf(s, q); return { x: z.reduce((a, v) => a + v.x, 0) / z.length, y: z.reduce((a, v) => a + v.y, 0) / z.length }; };
    const a = mid(p), o = mid((1 - p) as PlayerId);
    return Math.abs(a.x - o.x) > Math.abs(a.y - o.y) ? (a.x < o.x ? 'left' : 'right') : a.y < o.y ? 'top' : 'bottom';
  };
  // army-wide buffs lie on the table beside the battlefield, next to each army's deployment zone; not on phones: the
  // strips would shrink the battlefield and iOS Safari draws the cards (HTML in the SVG) as empty boxes
  const sideCards = s.phase === 'deploy' || isMobileScreen ? [] : ([0, 1] as PlayerId[]).map((p) => ({ p, at: buffSide(p), cards: buffCards(p) }));
  const p0Theme = getPlayerFactionTheme(s, 0);
  const p1Theme = getPlayerFactionTheme(s, 1);

  return (
    <div
      className={`game ${(reporting || rolling) && actingBot === null ? 'telling' : ''}`}
      style={{
        '--p0': p0Theme.primary,
        '--p0-accent': p0Theme.secondary,
        '--p0-soft': p0Theme.soft,
        '--p0-glow': p0Theme.glow,
        '--p1': p1Theme.primary,
        '--p1-accent': p1Theme.secondary,
        '--p1-soft': p1Theme.soft,
        '--p1-glow': p1Theme.glow,
      } as React.CSSProperties}
    >
      <header className="game-top">
        <div className="topbar">
          <button className="icon-btn" onClick={() => setShowMenu(true)} aria-label="Menu"><Icon name="menu" size={24} /></button>
          <SideScore s={s} p={0} label={sideLabel(0)} onOpen={() => { setCardSide(0); setShowCards(true); }} />
          <div className="round-box" aria-label="Battle status">
            <span className="rb-round">{s.phase === 'deploy' ? 'Deployment' : s.phase === 'scouts' ? 'Pre-battle' : `Round ${s.round}/${Math.max(s.round, lastRound(s))}`}</span>
            <span className={`rb-turn ${s.active ? 'p1' : 'p0'}`}>{turnText}</span>
          </div>
          <SideScore s={s} p={1} label={sideLabel(1)} onOpen={() => { setCardSide(1); setShowCards(true); }} />
          {/* iPhone and Android skins: one pill with both scores (the two side scores above are hidden there) */}
          <button className="score-pill" onClick={() => { setCardSide(null); setShowCards(true); }} aria-label={`Score: ${sideLabel(0)} ${s.players[0].vp + s.players[0].secVp}, ${sideLabel(1)} ${s.players[1].vp + s.players[1].secVp}. Open the mission cards`}>
            <i className="sp-dot s0" aria-hidden="true" /><b className="num">{s.players[0].vp + s.players[0].secVp}</b><span aria-hidden="true">:</span><b className="num">{s.players[1].vp + s.players[1].secVp}</b><i className="sp-dot s1" aria-hidden="true" />
          </button>
          {/* the tools stay together: when the bar is too narrow they take a second row instead of going off screen */}
          <div className="tb-tools">
          <button className="tb-tool" onClick={() => { setCardSide(null); setShowCards(true); }} aria-label="Mission cards">
            <span className="tb-ico"><Icon name="cards" size={20} />{s.players[me].secActive.length > 0 && <i className="tb-badge">{s.players[me].secActive.length}</i>}</span>
            <span className="tb-lbl">Mission</span>
          </button>
          <button className="tb-tool" onClick={() => openStrats()} aria-label="Stratagems">
            <span className="tb-ico"><Icon name="strat" size={20} /></span>
            <span className="tb-lbl">Strat</span>
          </button>
          <button
            className={`tb-tool idle-btn ${autoPlay ? 'active' : ''}`}
            onClick={() => {
              const next = !autoPlay;
              if (next) {
                setSpeed(2);
                setRush(true);
                act((g) => {
                  g.idleBots = g.bots ?? (g.botPlayer != null ? [g.botPlayer] : []);
                  g.bots = [0, 1];
                  if (g.phase === 'deploy') {
                    g.autoDeploy = [0, 1];
                    g.deployAllOnField = [0, 1];
                  }
                });
                flash('Idle: AI bot takes over');
              } else {
                setRush(false);
                act((g) => { g.bots = g.idleBots; delete g.idleBots; });
                flash('Idle off: your turn to play');
              }
            }}
            aria-label="Toggle Idle Auto-Play"
            title="Toggle Autonomous Idle Mode"
            style={autoPlay ? { color: '#4ade80' } : undefined}
          >
            <span className="tb-ico"><Icon name="bot" size={20} /></span>
            <span className="tb-lbl">{autoPlay ? 'Idle on' : 'Idle'}</span>
          </button>
          {canUndo && (
            <button
              className="tb-tool undo-tool"
              onClick={() => { undo(); setMode(null); flash('Undone one step'); }}
              aria-label="Undo action"
              title="Undo last action (Ctrl+Z)"
              style={{ color: '#f59e0b' }}
            >
              <span className="tb-ico"><Icon name="undo" size={20} /></span>
              <span className="tb-lbl">Undo</span>
            </button>
          )}
          </div>
        </div>
        {s.phase !== 'deploy' && <AdvantageBar share={advantage(s)} names={[s.players[0].name, s.players[1].name]} colors={[getPlayerFactionTheme(s, 0).primary, getPlayerFactionTheme(s, 1).primary]} />}
        {['command', 'movement', 'shooting', 'charge', 'fight'].includes(s.phase) && (
          <div className={`phasebar a${s.active}`}>
            {(['command', 'movement', 'shooting', 'charge', 'fight'] as const).map((ph) => (
              <span key={ph} className={s.phase === ph ? 'on' : ['command', 'movement', 'shooting', 'charge', 'fight'].indexOf(ph) < ['command', 'movement', 'shooting', 'charge', 'fight'].indexOf(s.phase) ? 'done' : ''}>{PHASE_TH[ph][0]}{PHASE_TH[ph].slice(1).toLowerCase()}</span>
            ))}
          </div>
        )}
      </header>

      <div className={`board-wrap ${shake ? `shake-${shake}` : ''}`}>
        <InlineErrorBoundary name="Battlefield Board" onRecover={() => { setSel(null); setMode(null); setDraft(null); }}>
          <Board
            s={s}
            viewer={actor}
            selected={sel}
            focusUnit={focusUnit}
            movable={
              s.phase === 'movement' && !mode ? s.units.filter((u) => u.owner === s.active && onBoard(u) && !u.move).map((u) => u.id)
              : (!mode && s.window?.kind === 'fireOverwatch' && s.window.player === actor) ? owNow.map((u) => u.id)
              : undefined
            }
            draftUnit={draftUnit}
            draft={draft}
            unitNumbers={heroicNumbers}
            edgeGuide={mode?.k === 'place' && mode.how === 'ingress' ? RULES.reserves.edgeDistance : undefined}
            zoneGuide={zoneGuide}
            maxFor={mode?.k === 'place' ? undefined : maxFor}
            walk={mode?.k === 'place' ? undefined : walkDraft}
            animateMoves={replay ? [0, 1] : bots.length ? bots : undefined}
            bad={check?.bad}
            errors={check?.errors}
            targets={targets}
            marked={destinyRuinTargets}
            picked={picked}
            rings={rings}
            badges={badges}
            buffTags={buffTags}
            riled={riled}
            goals={goals}
            losLines={losLines}
            noLos={noLos}
            quickActions={quickActions}
            onTapUnit={onTapUnit}
            measure={tape.on ? { a: tape.a, b: tape.b, label: tapeInfo?.text, los: tapeInfo?.los } : undefined}
            onTapBoard={onTapBoard}
            onDraft={(d) => {
              setDraft(d);
              if (mode?.k === 'place' && modeUnit && (mode.how === 'ingress' || mode.how === 'deepStrike' || mode.how === 'infiltrate')) {
                const chk = validatePlacement(s, modeUnit, lastPos(d), mode.how);
                setCheck(chk.ok ? null : chk);
              } else { setCheck(null); }
            }}
            onMoveDeathstrikeMarker={(unitId, pt) => {
              act((g) => {
                const gu = unitById(g, unitId);
                designateDeathstrikeTarget(g, gu, pt);
              });
              flash(`Deathstrike marker moved to (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
            }}
            onTapDeathstrikeMarker={(unitId) => {
              setSel(unitId);
              setFocusUnit(unitId);
              setMode({ k: 'deathstrike-target', unitId });
              flash('Deathstrike target marker selected — drag marker or tap board to relocate');
            }}
            onDragEnd={onDragEnd}
            side={sideCards}
          />
        </InlineErrorBoundary>
        <AttackReport s={s} level={((spectate && speed === 2) || (rush && actingBot !== null)) && fxLevel === 'full' ? 'short' : fxLevel} quick={(o) => spectate || rush || bots.includes(o)} onBusy={setReporting}
          onShake={triggerShake} />

        {toast && <div className="toast">{toast}</div>}
        {/* on the board, under the phase bar: it never covers the tabs or takes a tap */}
        {tape.on && (
          <div className="tape-bar">
            <span>{tapeInfo ? tapeInfo.line : tape.a ? 'Tap the second point (tap a model = base to base + line of sight)' : 'Tape measure: tap a model or a first point'}</span>
            <button className="btn small" onClick={() => setTape({ on: false })}>Close</button>
          </div>
        )}
        {stratPick && (
          <div className="tape-bar">
            <span>Stratagem: tap the unit that uses it</span>
            <button className="btn small" onClick={() => setStratPick(null)}>Cancel</button>
          </div>
        )}
        {mode?.k === 'deathstrike-target' && (
          <div className="tape-bar" style={{ background: '#1c1917', borderColor: '#ea580c' }}>
            <span style={{ color: '#fdba74', fontWeight: 700 }}>Tap anywhere on battlefield to place Deathstrike target marker (6" blast)</span>
            <button className="btn small" onClick={() => setMode(null)}>Cancel</button>
          </div>
        )}




      </div>
      <aside className={`game-side draggable-drawer ${(reporting || rolling) && actingBot === null ? 'tucked' : ''} ${drawerMin ? 'mini' : ''} ${mode ? 'moving' : ''}`}>
        <button className="drawer-handle" aria-label={drawerMin ? 'Show the panel' : 'Fold the panel down'} aria-expanded={!drawerMin} onClick={() => setDrawerMin((v) => !v)}>
          <span className="drawer-grip" aria-hidden="true" />
        </button>
        <div className={`panel ${actor ? 's1' : ''}`}>
          {bots.length === 0 && s.phase !== 'deploy' && s.phase !== 'gameover' && !s.window && <div className="label"><span className={`side-dot s${actor}`} aria-hidden="true" /> {pName(s, actor)} to act</div>}
          <InlineErrorBoundary name={`Phase: ${s.phase}`} onRecover={() => { setSel(null); setMode(null); setDraft(null); setCheck(null); }}>
            {panel()}
          </InlineErrorBoundary>
        </div>
      </aside>

      <Coach tip={tip} onSeen={(id) => setCoachRaw((c) => { if (c.seen.includes(id)) return c; const n = { ...c, seen: [...c.seen, id] }; saveCoach(n); return n; })} onOff={() => setCoach({ ...coach, off: true })} />
      <RollOverlay s={s} onBusy={setRolling} quick={spectate || (rush && actingBot !== null)} />
      {s.attack && (
        <DiceTray
          s={s}
          onStrat={(pl) => openStrats(pl)}
          stratFor={([0, 1] as PlayerId[]).filter((p) => !bots.includes(p))}
          botSides={bots}
          onStep={() => act((g) => stepAttack(g))}
          onReroll={onReroll}
          onActOfFaith={onActOfFaith}
          onFree={(k, i) => { const e = act((g) => useFreeDie(g, k, i)); if (e) flash(e); }}
          onPrecision={(id) => act((g) => setPrecisionTarget(g, id))}
          onSkip={() => {
            const at = s.attack;
            if (!at) return;
            const attacker = s.units.find((u) => u.id === at.attackerId);
            act((g) => {
              resolveAll(g);
              finishAttack(g);
              if (at.kind === 'overwatch') closeWindow(g);
              if (at.kind === 'fight' && attacker) {
                concludeFight(g, attacker.id);
              }
            });
            setMode(null);
            if (!spectate && at.kind === 'shoot' && attacker && !unfiredWeaponNames(attacker).length) setSel(null);
          }}
          onClose={onTrayClose}
          onPick={(i) => act((g) => toggleRerollPick(g, i))}
          onKeep={() => act((g) => declineReroll(g))}
          onCR={(what) => {
            const e = act((g) => {
              const at = g.attack!;
              if (what === 'attacks') return rerollAttackCount(g, at.idx);
              const p = at.pools[at.idx];
              p.crDamage = !p.crDamage;
              return null;
            });
            if (e) flash(e);
          }}
          auto={!!s.attack.defenderRolls && bots.includes(U(s.attack.attackerId).owner)}
        />
      )}

      {sheet && (
        <div className="tray-backdrop" onClick={() => setSheet(null)}>
          <div className="tray" onClick={(e) => e.stopPropagation()}>
            <div className="tray-head"><span className="grow" /><button className="icon-btn" aria-label="Close" onClick={() => setSheet(null)}><Icon name="close" /></button></div>
            {(() => {
              const targetU = U(sheet);
              const sameNameUnits = targetU ? s.units.filter((x) => x.owner === targetU.owner && x.name === targetU.name) : [];
              const squadNum = sameNameUnits.length > 1 && targetU ? sameNameUnits.findIndex((x) => x.id === targetU.id) + 1 : undefined;
              return <UnitView u={targetU} model={sheetModel} squadNum={squadNum} sub={s.players[targetU.owner]?.subfaction} />;
            })()}
            {abilityBar(U(sheet).owner, { unitId: sheet })}
          </div>
        </div>
      )}

      {showMissions && missionsSheet()}
      {showCards && (() => {
        const p = cardSide ?? me;
        const P = s.players[p];
        const prim = primaryById(P.primaryId);
        const disp = dispositionById(P.disposition as DispositionId);
        const act0 = prim.action ? MISSIONS.actions[prim.action] : undefined;
        const whenTh: Record<string, string> = { endOfYourTurn: 'end of your turn', endOfYourCommandPhase: 'end of your Command phase', endOfBattle: 'end of the battle', endOfAnyTurn: 'end of every turn' };
        const rounds = (r: number[]) => roundsText(r, lastRound(s));
        return (
          <div className="tray-backdrop" onClick={() => setShowCards(false)}>
            <div className="tray mc has-swipe-handle" onClick={(e) => e.stopPropagation()}>
              <button className="tray-swipe-zone" aria-label="Close mission cards" onClick={() => setShowCards(false)} onPointerDown={(e) => {
                if (e.pointerType === 'mouse') return;
                traySwipeStart.current = { id: e.pointerId, y: e.clientY };
                e.currentTarget.setPointerCapture(e.pointerId);
              }} onPointerUp={(e) => {
                const start = traySwipeStart.current;
                traySwipeStart.current = null;
                if (start?.id === e.pointerId && e.clientY - start.y > 55) setShowCards(false);
              }} onPointerCancel={() => { traySwipeStart.current = null; }} />
              <div className="row">
                <div className="sheet-title grow">Mission cards</div>
                <button className="btn small ghost" onClick={() => setShowCards(false)}>Close</button>
              </div>
              <div className="mc-tabs" role="tablist">
                {([me, other(me)] as PlayerId[]).map((q) => (
                  <button key={q} role="tab" aria-selected={q === p} className={`mc-tab ${q === p ? 'on' : ''} ${q ? 'p1' : 'p0'}`} onClick={() => setCardSide(q)}>
                    {s.players[q].name}<span className="mc-tab-vp">{s.players[q].vp + s.players[q].secVp} VP</span>
                  </button>
                ))}
              </div>
              <div className="mc-score">
                <div><span>Primary</span><b>{P.vp}<small>/45</small></b></div>
                <div><span>Secondary</span><b>{P.secVp}</b></div>
                <div><span>CP</span><b>{P.cp}</b></div>
              </div>

              <section className="mc-sec">
                <div className="mc-head">
                  <span className="mc-kicker">Primary Mission</span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span className="prim-status-pill">Active · Round {s.round}/{Math.max(s.round, lastRound(s))}</span>
                    <span className="disp-chip" style={{ background: disp.color }}>{disp.name}</span>
                  </div>
                </div>
                <div className="mc-prim">
                  <div className="mc-prim-name">{prim.name}</div>
                  {prim.scoring.map((r) => (
                    <div key={r.text + r.rounds} className="mc-rule">
                      <div className="mc-rule-when"><span className="mc-round">{rounds(r.rounds)}</span> {whenTh[r.when] ?? r.when}</div>
                      <div className="mc-rule-body"><span className="grow">{r.text}{r.bonus ? <span className="muted"> · {r.bonusText ?? ''} (+{r.bonus.vp})</span> : null}</span>{!r.tiers && r.vp > 0 && <span className="mc-vp">{r.vp} VP</span>}</div>
                    </div>
                  ))}
                  {act0 && <div className="mc-action"><b>Action · {act0.name}</b><div>{act0.text}</div></div>}
                </div>
              </section>

              {P.secMode !== 'none' && (
                <section className="mc-sec">
                  <div className="mc-head">
                    <span className="mc-kicker">Secondary · {P.secMode === 'tactical' ? 'Tactical' : 'Fixed'}{P.secMode === 'tactical' && <span className="mc-deck"> · {P.secDeck.length} left in deck</span>}</span>
                    <button className={`btn small mc-map ${showGoals ? 'on' : ''}`} onClick={() => setShowGoals((x) => !x)}><Icon name="objective" size={15} /> {showGoals ? 'Shown on map' : 'Hidden on map'}</button>
                  </div>
                  {P.secActive.length === 0 && <div className="small muted">{P.secMode === 'tactical' ? `No cards yet: ${P.name} draws up to 2 at the start of their Command phase` : 'Not selected yet'}</div>}
                  <div className="sec-list">
                    {P.secActive.map((id) => {
                      const vp = secondaryPreview(s, p, id);
                      const goal = secondaryGoal(s, p, id);
                      const dead = P.secMode === 'tactical' && secondaryDead(s, p, id);
                      return (
                        <div key={id} className="sec-slot">
                          <SecondaryCard
                            id={id}
                            owner={p}
                            dead={dead}
                            vp={vp}
                            progress={dead ? 'Cannot be achieved any more: discard it' : vp ? `If the turn ended now: +${vp} VP` : `To do: ${goal.todo}`}
                          />
                          {id === 'beacon' && (
                            <div style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', background: 'var(--surface)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 12 }}>
                              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                                Beacon: {P.sec.beacon ? <span style={{ color: 'var(--accent)' }}>{s.units.find((u) => u.id === P.sec.beacon)?.name}</span> : <span className="muted">None selected</span>}
                              </div>
                              {!bots.includes(p) && (
                                <div className="unit-strip" style={{ maxHeight: 90, overflowY: 'auto' }}>
                                  {beaconCandidates(s, p, true).map((u) => {
                                    const sub = unitSubDetails(u);
                                    return (
                                      <button
                                        key={u.id}
                                        className={`unit-pill ${P.sec.beacon === u.id ? 'sel' : ''}`}
                                        style={{ minHeight: 32, fontSize: 12, padding: '2px 8px' }}
                                        onClick={() => { const e = act((g) => setBeacon(g, p, u.id, true)); if (e) flash(e); }}
                                      >
                                        {u.name}
                                        {sub.enh && (
                                          <span className="pill-enh" style={{ color: 'var(--accent)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
                                            <Icon name="enhancement" size={11} />{sub.enh}
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                          {id === 'burden-of-trust' && (
                            <div style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', background: 'var(--surface)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 12 }}>
                              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                                Guards ({P.sec.guards?.length ?? 0} assigned):
                              </div>
                              {!bots.includes(p) && guardOptions(s, p).map((opt) => {
                                const assignedUnit = opt.guardUnitId ? s.units.find((u) => u.id === opt.guardUnitId) : null;
                                return (
                                  <div key={opt.objId} style={{ marginTop: 4, padding: 4, background: 'rgba(255,255,255,0.03)', borderRadius: 4 }}>
                                    <div className="tiny" style={{ fontWeight: 600 }}>
                                      {opt.objName}: {assignedUnit ? <span style={{ color: 'var(--accent)' }}>{assignedUnit.name}</span> : <span className="muted">None</span>}
                                    </div>
                                    {opt.candidates.length > 0 ? (
                                      <div className="unit-strip" style={{ marginTop: 2 }}>
                                        {opt.candidates.map((u) => {
                                          const isAssigned = opt.guardUnitId === u.id;
                                          const sub = unitSubDetails(u);
                                          return (
                                            <button
                                              key={u.id}
                                              className={`unit-pill ${isAssigned ? 'sel' : ''}`}
                                              style={{ minHeight: 28, fontSize: 11, padding: '2px 6px' }}
                                              onClick={() => {
                                                const e = act((g) => setGuard(g, p, opt.objId, isAssigned ? null : u.id));
                                                if (e) flash(e);
                                              }}
                                            >
                                              {u.name}
                                              {sub.enh && (
                                                <span className="pill-enh" style={{ color: 'var(--accent)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
                                                  <Icon name="enhancement" size={11} />{sub.enh}
                                                </span>
                                              )}
                                              {isAssigned && <Icon name="check" size={12} style={{ marginLeft: 4, verticalAlign: -1 }} />}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <div className="tiny muted">No friendly unit in range</div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          {id === 'a-tempting-target' && (
                            <div style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', background: 'var(--surface)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 12 }}>
                              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                                Decoy Target: {P.sec.temptingTarget ? (() => {
                                  const idx = s.objectives.findIndex((o) => o.id === P.sec.temptingTarget);
                                  const obj = s.objectives[idx];
                                  return (
                                    <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                                      Objective {idx + 1} {obj ? `(${objLocationDesc(s, obj)})` : ''}
                                    </span>
                                  );
                                })() : <span className="muted">None selected</span>}
                              </div>
                              {!bots.includes(p) && (
                                <div className="unit-strip" style={{ gap: 4, flexWrap: 'wrap' }}>
                                  {temptingTargetCandidates(s, p).map(({ obj, index }) => {
                                    const isSel = P.sec.temptingTarget === obj.id;
                                    const loc = objLocationDesc(s, obj);
                                    return (
                                      <button
                                        key={obj.id}
                                        className={`unit-pill ${isSel ? 'sel' : ''}`}
                                        style={isSel ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--on-fill)', fontWeight: 700, minHeight: 30, fontSize: 12, padding: '2px 8px' } : { minHeight: 30, fontSize: 12, padding: '2px 8px' }}
                                        onClick={() => {
                                          const e = act((g) => setTemptingTarget(g, p, obj.id));
                                          if (e) flash(e);
                                          else flash(`Target set: Objective ${index + 1} (${loc})`);
                                        }}
                                      >
                                        Obj {index + 1} ({loc}) {isSel && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 4, fontWeight: 700 }}><Icon name="crosshair" size={12} /> Target</span>}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                          {id === 'cleanse' && (
                            <div style={{ width: '100%', padding: '6px 8px', background: 'var(--surface)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 11 }}>
                              <div style={{ fontWeight: 600, marginBottom: 2 }}>Cleanse:</div>
                              <div className="muted">Perform action in Shooting phase with an eligible unit on a non-home objective.</div>
                              {P.sec.cleansed && P.sec.cleansed.filter((x) => x.turn === s.turn).length > 0 && (
                                <div style={{ color: 'var(--accent)', marginTop: 2 }}>
                                  Cleansed this turn: {P.sec.cleansed.filter((x) => x.turn === s.turn).length} objective(s)
                                </div>
                              )}
                            </div>
                          )}
                          {id === 'plunder' && (
                            <div style={{ width: '100%', padding: '6px 8px', background: 'var(--surface)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 11 }}>
                              <div style={{ fontWeight: 600, marginBottom: 2 }}>Plunder:</div>
                              <div className="muted">Perform action in Shooting phase with an eligible unit in terrain outside your territory.</div>
                              {P.sec.plundered && P.sec.plundered.some((x) => x.turn === s.turn) && (
                                <div style={{ color: 'var(--accent)', marginTop: 2 }}>
                                  Plundered this turn: Yes (5VP)
                                </div>
                              )}
                            </div>
                          )}
                          {P.secMode === 'tactical' && !bots.includes(p) && (
                            <>
                              {!P.secSwapUsed && s.active === p && s.phase === 'command' && P.cp >= 1 && (
                                <button className="btn small sec-discard" onClick={() => act((g) => swapSecondary(g, p, id))}><Icon name="reroll" size={16} /> New Orders (1CP, once)</button>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          </div>
        );
      })()}
      {showMenu && (
        <div className="tray-backdrop" onClick={() => setShowMenu(false)}>
          <div className="tray" onClick={(e) => e.stopPropagation()}>
            <div className="tray-head"><span className="sheet-title grow">Menu</span><button className="icon-btn" aria-label="Close menu" onClick={() => setShowMenu(false)}><Icon name="close" /></button></div>
            <div className="menu-grid">
              <button className="menu-item" disabled={!canUndo} onClick={() => { undo(); setMode(null); setShowMenu(false); flash('Undone one step'); }}>
                <Icon name="undo" size={22} /><span><b>Undo</b><small>Take back the last step{typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches ? ' · Ctrl+Z' : ''}</small></span>
              </button>
              <button className="menu-item" onClick={() => { setShowMenu(false); setTape({ on: true }); }}>
                <Icon name="ruler" size={22} /><span><b>Tape measure</b><small>Distance and line of sight</small></span>
              </button>
              <button className="menu-item" onClick={() => { setShowMenu(false); setShowMissions(true); }}>
                <Icon name="objective" size={22} /><span><b>Mission rules</b><small>Scoring for both sides, manual scoring</small></span>
              </button>
            </div>
            <div className="field">
              <span id="fx-level">Attack reports</span>
              <div className="seg" role="radiogroup" aria-labelledby="fx-level">
                {([['full', 'Full'], ['short', 'Result only'], ['off', 'Off']] as const).map(([k, l]) => (
                  <button key={k} role="radio" aria-checked={fxLevel === k} className={fxLevel === k ? 'on' : ''} onClick={() => setFxLevel(k)}>{l}</button>
                ))}
              </div>
              <span className="field-note">{fxLevel === 'full' ? 'Each attack counts up: shots, hits, wounds, through the saves — and what changed the odds' : fxLevel === 'short' ? 'Only what each attack destroyed' : 'No reports (the board still shows the shots)'}</span>
            </div>
            <div className="field">
              <span id="shooting-dice-setting">Combat & Shooting resolution</span>
              <div className="seg" role="radiogroup" aria-labelledby="shooting-dice-setting">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!fastShooting}
                  className={!fastShooting ? 'on' : ''}
                  onClick={() => {
                    setFastShooting(false);
                    flash('Combat: Dice tray enabled');
                  }}
                >
                  <Icon name="dice" size={14} /> Dice tray
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={fastShooting}
                  className={fastShooting ? 'on' : ''}
                  onClick={() => {
                    setFastShooting(true);
                    flash('Combat: Fast skip enabled');
                  }}
                >
                  Fast / Skip
                </button>
              </div>
              <span className="field-note">
                {!fastShooting
                  ? 'Roll hit, wound, and save dice step-by-step in the dice tray'
                  : 'Fast mode: instantly roll all shooting & melee dice without opening the tray'}
              </span>
            </div>
            {bots.length === 1 && (
              <div className="field">
                <span id="tips">Tips for a first battle</span>
                <div className="seg" role="radiogroup" aria-labelledby="tips">
                  <button role="radio" aria-checked={!coach.off} className={!coach.off ? 'on' : ''} onClick={() => setCoach({ ...coach, off: false })}>On</button>
                  <button role="radio" aria-checked={coach.off} className={coach.off ? 'on' : ''} onClick={() => setCoach({ ...coach, off: true })}>Off</button>
                </div>
                {coach.seen.length > 0 && <button className="linkish small" onClick={() => { setCoach({ off: false, seen: [] }); setShowMenu(false); }}>Show every tip again</button>}
              </div>
            )}
            <div className="field">
              <span id="bot-diff-menu">AI Difficulty Level</span>
              <div className="seg" role="radiogroup" aria-labelledby="bot-diff-menu">
                {(['easy', 'normal', 'hard', 'expert'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    role="radio"
                    aria-checked={(s.botLevel ?? 'normal') === lvl}
                    className={(s.botLevel ?? 'normal') === lvl ? 'on' : ''}
                    onClick={() => {
                      act((g) => { g.botLevel = lvl; g.botLevels = [lvl, lvl]; });
                      flash(`AI Level: ${lvl.toUpperCase()}`);
                    }}
                  >
                    {lvl.toUpperCase()}
                  </button>
                ))}
              </div>
              <span className="field-note">
                Tournament AI planning depth and lookahead tactical search budget.
              </span>
            </div>
            <div className="field">
              <span id="snd">Sound</span>
              <div className="seg" role="radiogroup" aria-labelledby="snd">
                <button role="radio" aria-checked={sound} className={sound ? 'on' : ''} onClick={() => { setSoundOn(true); setSound(true); play('gem'); }}>On</button>
                <button role="radio" aria-checked={!sound} className={!sound ? 'on' : ''} onClick={() => { setSoundOn(false); setSound(false); }}>Off</button>
              </div>
            </div>

            <button className="btn danger" onClick={onExit}>Exit to home <span className="muted small">· the battle is saved</span></button>
          </div>
        </div>
      )}
      {showStrats && (() => {
        const p = stratPlayer ?? actor;
        const P = s.players[p];
        const all = stratagemsNow(s, p);
        const tgtUnit = stratUnit ? s.units.find((u) => u.id === stratUnit && onBoard(u)) : undefined;
        const rows = all.map((x) => ({ ...x, why: stratagemBlock(s, p, x.st, tgtUnit) }));
        const timingOk = (why: string | null) => !why || /Select a target|Must be one of your units|Select an enemy unit|Not enough CP|TARGET|does not qualify|No enemy unit/.test(why);
        const now = rows.filter((r) => timingOk(r.why));
        const later = rows.filter((r) => !timingOk(r.why));
        const card = (r: typeof rows[number]) => (
          <StratUseCard key={r.st.id + (stratUnit || '')} s={s} p={p} st={r.st} rule={r.rule} detachment={r.detachment} bot={bots.includes(p)}
            units={(r.plan.target === 'own' ? stratCandidates(s, p, r.st) : r.plan.target === 'enemy' && !r.rule.enemy ? boardUnits(s, other(p)) : []).filter((u) => !tgtUnit || u.id === tgtUnit.id || u.owner !== tgtUnit.owner)}
            auto={P.autoStrats?.includes(r.st.id)}
            onAuto={r.rule.react ? () => act((g) => { const GP = g.players[p]; GP.autoStrats = GP.autoStrats?.includes(r.st.id) ? GP.autoStrats.filter((q) => q !== r.st.id) : [...(GP.autoStrats ?? []), r.st.id]; }) : undefined}
            onUse={(unitId, use) => {
              const eff = act((g) => applyDetachmentStratagem(g, p, r.st, unitId, use));
              const on = unitId ? s.units.find((u) => u.id === unitId)?.name : undefined;
              flash(`${r.st.name}${on ? ` → ${on}` : ''}${eff && eff.length ? `: ${eff.map((k) => EFFECT_LABEL[k] ?? k).join(', ')}` : ''}`);
              if (unitId) setSel(unitId);
              setShowStrats(false);
            }} />
        );
        return (
          <div className="tray-backdrop" onClick={() => setShowStrats(false)}>
            <div className="tray" onClick={(e) => e.stopPropagation()}>
              <div className="row">
                <div className="sheet-title grow"><span className={p ? 'p1' : 'p0'}>Stratagems</span></div>
                <span className="chip">{P.cp} CP</span>
              </div>
              {bots.length === 0 && (
                <div className="seg">
                  {[0, 1].map((i) => <button key={i} className={p === i ? 'on' : ''} onClick={() => { setStratPlayer(i as PlayerId); setStratUnit(''); }}>{s.players[i].name}</button>)}
                </div>
              )}
              {!bots.includes(p) && (
                <div className="row">
                  <span className="small grow">{tgtUnit ? <>Target: <b>{tgtUnit.name}</b></> : 'Select target unit'}</span>
                  <button className="btn small" onClick={() => { setShowStrats(false); setStratPick({ p, ids: boardUnits(s, p).map((u) => u.id) }); }}>
                    {tgtUnit ? 'Change unit' : 'Pick a unit on the map'}
                  </button>
                </div>
              )}
              <div className="small muted">{PHASE_TH[s.phase] ?? s.phase} · {s.active === p ? 'your turn' : "opponent's turn"} — pick a unit and tap Use: the CP is spent and the effect applied for you (until the end of the phase / turn as written)</div>
              <div className="card-title">Usable now ({now.length})</div>
              {now.length ? now.map(card) : <div className="small muted">No Detachment Stratagems can be used right now</div>}
              {later.length > 0 && (
                <details>
                  <summary className="small">Not usable now ({later.length})</summary>
                  {later.map(card)}
                </details>
              )}
              <div className="card-title">Core Stratagems</div>
              <div className="tiny muted">Offered automatically when the moment comes (Command Re-roll in the dice tray, Fire Overwatch / Heroic Intervention / Smokescreen / Rapid Ingress at the end of a phase, Insane Bravery at Battle-shock …)</div>
              {RULES.coreStratagems.map((st) => <div key={st.id} className="small"><b>{st.name}</b> ({st.cp}CP) — {st.when}: <Em text={st.text} /></div>)}
              <button className="btn" onClick={() => setShowStrats(false)}>Close</button>
            </div>
          </div>
        );
      })()}

      {summary && !final && <RoundSummary s={s} t={summary} onClose={() => setSummary(null)} />}
      {final && (
        <RoundSummary s={s} t={tally(s, null)} final onClose={() => setFinalSeen(true)}
          actions={<>
            {onWatchReplay && replayFrames.current.length > 0 && (
              <button className="btn" onClick={(e) => { e.stopPropagation(); onWatchReplay(replayFrames.current); }}>Watch Replay</button>
            )}
            <button className="btn" onClick={(e) => { e.stopPropagation(); setFinalSeen(true); }}>See the board</button>
            <button className="btn primary" onClick={(e) => { e.stopPropagation(); onExit(); }}>Back to home</button>
          </>} />
      )}

    </div>
  );
}
