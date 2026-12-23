import { autoDue, autoEndMovement, autoSelectToShoot, autoStep, decides, onAuto } from '../../ai/autoPlay';
import { pathBlocked, routeAround } from '../../engine/pathing';
import { KEYS, readText, writeText, saveBattleLog, type BattleRecord } from '../../services/storage';
import { compressReplayTimeline } from '../../services/replay';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { unitKitSignature } from '../loadout';
import { bestFightChoice, bestShootProfiles, buildFightPools, buildShootPools, expectedDamage, type ShootMode, fightRemaining, finishAttack, forceDie, rerollOne, resolveAll, shootingModes } from '../../engine/attack';
import { performActOfFaith } from '../../factions/sororitas';
import { useFateDie } from '../../factions/aeldari';
import { RULES } from '../../engine/config';
import { assignedObjective, autoApproach, beginMove, canFly, chargeBlockers, chargeEligibility, chargeReach, chargeTargetOptions, closeWindow, commitCharge, commitMove, concludeFight, counteroffensiveCandidates, deployUnit, disembarkMode, disembarkSpots, disembarkUnit, endPhase, fightCandidates, findPlacement, formationAt, heroicCandidates, ingressUnit, isRiledUp, markRuleName, maxMoveDistance, nudgePlacement, overwatchCandidates, overwatchTargets, pileDistance, questionUsed, rapidIngressCandidates, rollAdvance, scoutFromReserves, settleMove, smokescreenCandidates, tightFormation, turnUnit, unitTouchedObjectives, updateControl, validateDisembark, validateMove, validatePlacement, zoneOf, type MoveCheck } from '../../engine/game';
import { guards, manualActs, useActByKey, type ManualAct, type Trigger } from '../../rules-engine/activations';
import { effectsFor, isRiled, unitFlags, withRuleCache } from '../../rules-engine/effects';
import { activeIds, BLESSINGS, blessingById } from '../../factions/blessings';
import { botAct, botShouldAct, botStep } from '../../ai/bot';
import { perModel } from '../../ai/botEval';
import { advantage, applyStyle, lookBudget, setLookahead, styleChosen, type Intent } from '../../ai/botLook';
import LookWorker from '../lookWorker?worker&inline';
import { Icon } from '../Icon';
import { DiceFace } from '../DiceFace';
import { Joystick } from '../Joystick';
import { TurnDial } from '../TurnDial';
import { casters, ritualsLeft, ritualsPending, ritualTargets } from '../../factions/rituals';
import { secondaryGoal } from '../../engine/secondaries';
import { actId, answerWithAct, EFFECT_LABEL, stratagemsNow, stratEnemies } from '../../rules-engine/stratagems';
import { unfiredWeaponNames } from '../../engine/attack';
import { dist, polyCentroid } from '../../engine/geometry';
import { smartPlacement } from '../../ai/deploy';
import { alive, boardUnits, engagedEnemies, isEngaged, lastRound, onBoard, other, spendStratagem, strength, unitById, unitDistance } from '../../engine/state';
import { GameState, ModelState, MoveKind, PlayerId, Pool, Pt, StepAnswer, StratAsk, UnitState } from '../../engine/types';
import { hasCover, hasLos, isHidden, modelVisible, unitVisibleTo } from '../../engine/visibility';
import { baseDist } from '../../engine/geometry';
import type { NextTime } from '../StratUse';
import { UnitFace, UnitTile } from '../UnitTile';
import { placementRings, type Paths, type Ring } from '../Board';
import { replayFrameDuration } from '../BattleFx';
import { loadCoach, saveCoach, tipsNow } from '../Coach';
import { endIdle } from '../library';
import type { Dock } from './dock';
import type { MainAction } from './MainButton';
import { useGame } from '../store';
import { tally, type RoundTally } from '../Hud';
import { play, soundOn } from '../sfx';
import { type VoiceEvent } from '../voice';
import { getPlayerFactionTheme } from '../factionColors';
import { designateDeathstrikeTarget, hasDeathstrikeMissile } from '../../factions/deathstrike';
import { RITUAL_NAMES, FxLevel, loadFxLevel, type RitPick, explosiveModels, Mode, BUFFS, pileNow, startPaths, placePaths, lastPos, mergePaths, pName, actNames, shortName, abilitiesLeft, LookMsg, fxTags, PACT_BONUSES, BUFF_TAG } from './shared';

export type GameScreenProps = { initial: GameState; onExit: () => void; onWatchReplay?: (frames: GameState[]) => void; replay?: boolean; replayIndex?: number; replayCount?: number; replayStates?: GameState[]; onReplaySeek?: (index: number) => void };

export type Battle = ReturnType<typeof useBattle>;

export function useBattle({ initial, onExit, onWatchReplay, replay = false, replayIndex = 0, replayCount = 1, replayStates, onReplaySeek }: GameScreenProps) {
  const replayFrames = useRef(replay ? [] : [structuredClone(initial)]);
  const recordReplayCommit = useCallback((next: GameState, undone: boolean) => {
    if (replay) return;
    if (undone) {
      if (replayFrames.current.length > 1) replayFrames.current.pop();
    } else replayFrames.current.push(structuredClone(next));
  }, [replay]);
  const { state: s, act, undo, canUndo, askMid, midAnswers, answerMid } = useGame(initial, !replay, replay, recordReplayCommit);
  const [discardPick, setDiscardPick] = useState<string[]>([]);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1); // 0.5, 1, 2 or 4 times as fast (owner, 14 Dec 2026)
  const replayEvents = useMemo(() => {
    if (!replayStates || replayIndex === 0) return [];
    const previous = replayStates[replayIndex - 1];
    return (replayStates[replayIndex]?.fx ?? []).filter((e) => e.seq > (previous?.fxSeq ?? 0));
  }, [replayIndex, replayStates]);
  const replayDelay = replayFrameDuration(replayEvents) / replaySpeed;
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
  const [coach, setCoach] = useState(loadCoach);
  useEffect(() => saveCoach(coach), [coach]);
  const [showMenu, setShowMenu] = useState(false);
  const [pickedAct, setPickedAct] = useState<string | null>(null); // a mission action chosen but not yet confirmed (Plunder ...)
  const [showCards, setShowCards] = useState(false);
  const [cardSide, setCardSide] = useState<PlayerId | null>(null); // whose cards the card viewer shows
  const [showGoals, setShowGoals] = useState(true);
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
        if (at.kind === 'overwatch') questionUsed(g);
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
  // made in an effect, not a useMemo: StrictMode (dev) runs the cleanup once at start, and a memoised worker was
  // terminated for good while the bot still waited on it
  const [worker, setWorker] = useState<InstanceType<typeof LookWorker> | null>(null);
  const [workerReady, setWorkerReady] = useState(false);
  const workerAlive = useRef(false); // the worker has answered at least once: before that it is given 8 s, not 90
  useEffect(() => {
    setLookahead(false);
    let w: InstanceType<typeof LookWorker> | null = null;
    try { w = new LookWorker(); } catch { w = null; }
    workerAlive.current = false;
    setWorker(w);
    setWorkerReady(true);
    return () => { w?.terminate(); };
  }, []);
  const isMobileScreen = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)')?.matches;
  const [showStrats, setShowStrats] = useState(false);
  // the player is reading (mission cards, the menu, the Stratagem list, a rule): the game waits instead of moving under them
  const viewing = showCards || showMenu || showStrats || !!summary;
  useEffect(() => {
    if (replay || !workerReady || !bots.length || rolling || reporting || thinking || stepping || viewing || s.phase === 'gameover' || (spectate && speed === 0)) return;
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
        workerAlive.current = true;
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
      const giveUp = window.setTimeout(() => { worker.onmessage = null; setStepping(false); stepOnMain.current = true; if (sRef.current === sent) onMain(); }, workerAlive.current ? 90000 : 8000);
      worker.onmessage = (e: MessageEvent<{ id: number; state?: GameState; ask?: StratAsk; given?: StepAnswer[]; error?: string }>) => {
        if (e.data.id !== id) return;
        workerAlive.current = true;
        window.clearTimeout(giveUp);
        worker.onmessage = null;
        setStepping(false);
        if (sRef.current !== sent) return; // the game changed meanwhile (undo …): the next round of this effect asks again
        if (e.data.ask) { askMid(e.data.ask, e.data.given ?? []); return; } // the answer shows the same state again: this effect sends the step with it
        const next = e.data.state;
        if (!next) { stepOnMain.current = true; onMain(); return; }
        act((g) => { Object.assign(g, next); }, true);
      };
      worker.onerror = () => { window.clearTimeout(giveUp); worker.onmessage = null; setStepping(false); stepOnMain.current = true; if (sRef.current === sent) onMain(); };
      try { worker.postMessage({ kind: 'step', state: s, who, id, style: styleRef.current ?? undefined, given: midAnswers() }); }
      catch { window.clearTimeout(giveUp); worker.onmessage = null; setStepping(false); stepOnMain.current = true; onMain(); }
    }, delay);
    return () => window.clearTimeout(t);
  }, [s, actingBot, act, rolling, reporting, thinking, stepping, viewing, worker, workerReady, speed, spectate, bots.length, rush, replay]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const roundSeen = useRef(s.round);
  useEffect(() => {
    const r = roundSeen.current;
    if (s.round < r) { roundSeen.current = s.round; return; }
    if (s.phase === 'gameover' || s.round <= r || (s.phase !== 'command' && s.phase !== 'movement')) return;
    if (r >= 1 && fxLevel !== 'off') setSummary(tally(s, r));
    roundSeen.current = s.round;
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
        // `turn` holds battle rounds (the History list shows it as rounds; s.turn counts player turns)
        turn: Math.min(s.round, lastRound(s)),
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
  const [sel, setSel] = useState<string | null>(null);
  const selUnit = sel ? s.units.find((u) => u.id === sel) ?? null : null;
  const [orderOfficerId, setOrderOfficerId] = useState<string | null>(null);
  const [orderTargetId, setOrderTargetId] = useState<string | null>(null);
  const [mode, setModeRaw] = useState<Mode | null>(null);
  const [draft, setDraft] = useState<Paths | null>(null);
  const [drawerMin, setDrawerMin] = useState(false); // phone: the bottom sheet folded down to its handle
  // the joystick's loop outlives a render: it settles the latest draft when let go
  const draftRef = useRef<Paths | null>(null);
  draftRef.current = draft;
  const [check, setCheck] = useState<MoveCheck | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [sheetModel] = useState<string | undefined>();
  const taps = useRef<{ unitId?: string; modelId?: string; t: number[] }>({ t: [] });
  const [fly, setFly] = useState(false);
  const [stratOpen, setStratOpen] = useState(''); // the stratagem opened from the list
  const [crushDeclined, setCrushDeclined] = useState<Set<string>>(() => new Set());
  // the units each open stratagem card has picked (ringed on the map) and a unit tapped on the map for the cards to pick
  const [stratMarkBy, setStratMarkBy] = useState<Record<string, string[]>>({});
  const stratMarks = useMemo(() => Object.values(stratMarkBy).flat(), [stratMarkBy]);
  const markStrat = useCallback((key: string, ids: string[]) => setStratMarkBy((cur) => {
    if ((cur[key] ?? []).join(',') === ids.join(',')) return cur;
    const next = { ...cur };
    if (ids.length) next[key] = ids; else delete next[key];
    return next;
  }), []);
  const [mapPick, setMapPick] = useState<{ id: string; n: number } | null>(null);
  const [stratPlayer, setStratPlayer] = useState<PlayerId | null>(null); // whose stratagems the list shows (null = who acts now)
  useEffect(() => { if (!showStrats) { setStratOpen(''); setStratPlayer(null); } }, [showStrats]);
  const [nextTime, setNextTime] = useState<NextTime>('ask'); // picked in a stratagem's prompt, kept with the answer
  // a question of the game comes before the list
  useEffect(() => { if (s.window) setShowStrats(false); setNextTime('ask'); }, [s.window]);
  // the bot decides its own CP: against the bot the sheet always shows the player's own stratagems
  const human: PlayerId | null = bots.length === 1 ? (bots[0] === 0 ? 1 : 0) : null;
  const openStrats = (p: PlayerId | null = null) => {
    const who = p !== null && !bots.includes(p) ? p : human ?? p;
    setStratPlayer(who); setStratOpen(''); setShowStrats(true);
  };
  const [freeAdvRR, setFreeAdvRR] = useState<string | null>(null);
  const [actPick, setActPick] = useState<string | null>(null);
  const [focusUnit, setFocusUnit] = useState<string | null>(null);
  // a list row that names units (data-spot="id,id") points at them on the map when it is pressed, hovered or focused
  const [spot, setSpot] = useState<string[]>([]);
  // a press or focus also brings the camera to them; a mouse passing over a row only draws the ring
  const [spotLook, setSpotLook] = useState(false);
  const spotTimer = useRef(0);
  const clearSpot = () => { window.clearTimeout(spotTimer.current); setSpot([]); setSpotLook(false); };
  const pointAt = (ids: string[], look: boolean) => {
    setSpot((cur) => (cur.join(',') === ids.join(',') ? [...cur] : ids));
    setSpotLook(look);
    window.clearTimeout(spotTimer.current);
    spotTimer.current = window.setTimeout(() => { setSpot([]); setSpotLook(false); }, 5000);
  };
  const pointRef = useRef({ pointAt, clearSpot });
  pointRef.current = { pointAt, clearSpot };
  useEffect(() => {
    const point = (e: Event) => {
      const target = e.target as Element | null;
      const el = target?.closest?.<HTMLElement>('[data-spot]');
      // a press on a button of a sheet that is no list row (Cancel, Auto, Done) takes the ring away
      if (!el) { if (e.type === 'pointerdown' && target?.closest?.('button') && target.closest('.game-side, .tray')) pointRef.current.clearSpot(); return; }
      if (e.type === 'mouseover' && (e as MouseEvent).relatedTarget && el.contains((e as MouseEvent).relatedTarget as Node)) return;
      // a row that is picked already: pressing it picks it off again, so no ring (focus follows the press: same)
      if (el.matches('.sel')) { if (e.type !== 'mouseover') pointRef.current.clearSpot(); return; }
      const ids = (el.dataset.spot ?? '').split(',').filter(Boolean);
      if (!ids.length) return;
      pointRef.current.pointAt(ids, e.type !== 'mouseover');
    };
    const opts = { capture: true } as const;
    document.addEventListener('pointerdown', point, opts);
    document.addEventListener('focusin', point, opts);
    document.addEventListener('mouseover', point, opts);
    return () => { window.clearTimeout(spotTimer.current); document.removeEventListener('pointerdown', point, opts); document.removeEventListener('focusin', point, opts); document.removeEventListener('mouseover', point, opts); };
  }, []);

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
  // ending a phase where nothing was done, or with an ability left unused, needs a second tap
  const [armed, setArmed] = useState<string | null>(null);
  const [reminded, setReminded] = useState(''); // the phase the unused abilities were named in: once in each
  const named = useRef(new Set<string>()); // once-per-battle abilities are named once in the whole battle
  useEffect(() => { if (!armed) return; const tm = window.setTimeout(() => setArmed(null), 3500); return () => window.clearTimeout(tm); }, [armed]);
  /** The way out of a phase as the main button: quiet while something can still be done. It asks once more when nothing was done, or when
   *  an ability of this phase (`acts`) was not used: it names it and opens the row it is in. What another phase can still use is left out. */
  const endAction = (label: string, o: { idle: boolean; why: string; left: number; note?: string; acts: Trigger[] }): MainAction => {
    const sure = armed === s.phase;
    const unused = acts.filter((m) => !m.why && o.acts.includes(m.def.spec.when) && !m.def.spec.when.startsWith('any') && !guards(m.def) && !s.players[actor].mutedStrats?.includes(actId(m.def.name)));
    const names = actNames(unused);
    return {
      label: sure ? `${label}?` : label,
      note: sure ? 'Tap again to confirm' : [o.note, abilitiesLeft(names.length)].filter(Boolean).join(', '),
      quiet: (o.left > 0 || names.length > 0) && !sure,
      armed: sure,
      coach: 'end',
      onClick: () => {
        const again = reminded === `${s.turn}:${s.phase}` ? [] : unused.filter((m) => m.def.spec.limit !== 'battle' || !named.current.has(m.def.holder.id + m.def.name));
        if (!sure && (o.idle || again.length)) {
          for (const m of again) named.current.add(m.def.holder.id + m.def.name);
          if (again.length) setReminded(`${s.turn}:${s.phase}`);
          setArmed(s.phase);
          flash([o.idle && o.why, again.length > 0 && `Not used: ${actNames(again).join(', ')}`].filter(Boolean).join('. '));
          return;
        }
        setArmed(null);
        play('turn');
        setSel(null);
        setMode(null);
        setActPick(null);
        setTape({ on: false });
        act((g) => { if (g.phase === 'movement') autoEndMovement(g, g.active); endPhase(g); });
      },
    };
  };
  /** Idle: the bot plays both sides until the player takes over again. */
  const toggleIdle = () => {
    if (autoPlay) {
      setRush(false);
      act((g) => { endIdle(g); });
      flash('Idle off: your turn to play');
      return;
    }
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
  // the abilities a person can press now, worked out once for each state of the game
  const acts = useMemo(() => (replay || spectate || bots.includes(actor) ? [] : manualActs(s, actor)), [s, actor, replay, spectate]); // eslint-disable-line react-hooks/exhaustive-deps
  // pile-in and consolidate: the bot's units move by themselves, and a step with nothing left to do goes on
  const pile = useMemo(() => (replay || spectate ? null : pileNow(s)), [s, replay, spectate]);
  useEffect(() => {
    if (pile?.byItself && !s.window && !s.attack && !showCards && !showStrats && actingBot === null && mode?.k !== 'pile') act(pile.byItself, true);
  }, [pile, showCards, showStrats, actingBot, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Press an ability, or answer the game's question with it. A move it gives starts right away. */
  const pressAbility = (m: ManualAct, targetId?: string, weapon?: string) => {
    const res = act((g) => {
      const err = (g.window?.kind === 'stratReaction' ? answerWithAct : useActByKey)(g, m.def.holder.id, m.def.key, targetId, weapon), w = g.window;
      const move = !err && w?.kind === 'abilityMove' && w.offers.length === 1 && !w.offers[0].key ? w.offers[0].unitId : null;
      return { err, move, kind: (move && unitById(g, move).extraMove?.kind) || 'extra' as const };
    });
    setActPick(null);
    const [option, effect] = m.label.split(': ');
    flash(res?.err ?? `${m.def.holder.name}: ${effect ? option : shortName(m.def.name)}`);
    if (res?.move) { setSel(res.move); setMode({ k: 'move', unitId: res.move, kind: res.kind, fly: false }, startPaths(U(res.move))); }
  };

  const modeUnit = mode ? U(mode.unitId) : null;

  // ---------- board interaction ----------

  const chargeOpts = useMemo(() => {
    if (mode?.k !== 'charge') return [];
    const u = U(mode.unitId);
    return chargeTargetOptions(s, u, mode.heroic === 'leap' ? { onlyChargedThisPhase: true } : mode.heroic === 'fray' ? { within: 6 } : {}).map((x) => x.id);
  }, [s, mode]);

  /** Can this unit hit that enemy in this fire mode (range, sight, a weapon that may fire)? */
  const canHit = (u: UnitState, e: UnitState, smode: ShootMode, useCQ = false, profile: Record<string, number> = {}) => {
    if (smode === 'closeQuarters' ? !(engagedEnemies(s, u).includes(e) || alive(u).some((m) => m.keywords.includes('VEHICLE') || m.keywords.includes('MONSTER')))
      : smode === 'snap' ? unitDistance(u, e) > RULES.snapShooting.range || !alive(u).some((m) => unitVisibleTo(s, m, e))
      : smode !== 'indirect' && !alive(u).some((m) => unitVisibleTo(s, m, e))) return false;
    const r = buildShootPools(s, u.id, e.id, { mode: smode, useCloseQuarters: useCQ, profile });
    return !r.error && r.pools.length > 0;
  };
  const shootTargets = useMemo(() => {
    if (mode?.k !== 'shoot') return [];
    const u = U(mode.unitId);
    // Fire Overwatch: only a unit that moved or was set up this turn
    const foes = mode.overwatch ? overwatchTargets(s, u.owner) : boardUnits(s, other(u.owner));
    return foes.filter((e) => canHit(u, e, mode.smode, mode.useCQ, mode.profile)).map((e) => e.id);
  }, [s, mode]);
  // the units of the player's Shooting phase that have nothing in reach: they are named, not offered
  const idleGuns = useMemo(() => {
    const out = new Set<string>();
    if (s.phase !== 'shooting' || bots.includes(s.active)) return out;
    const foes = boardUnits(s, other(s.active));
    for (const u of boardUnits(s, s.active)) {
      const modes = shootingModes(s, u);
      if (!modes.length || hasDeathstrikeMissile(u)) continue;
      const near = [...foes].sort((a, b) => unitDistance(u, a) - unitDistance(u, b));
      if (!modes.some((m) => near.some((e) => canHit(u, e, m) || (m === 'normal' && canHit(u, e, m, true))))) out.add(u.id);
    }
    return out;
  }, [s]);

  const fightTargets = useMemo(() => mode?.k === 'fight' ? fightRemaining(s, U(mode.unitId)).map((t) => t.id) : [], [s, mode]);
  // what a sheet starts with: the melee weapon and the profiles that do the most to the picked target (or the first in reach)
  const best = useMemo((): { weapon?: string; profile: Record<string, number> } => {
    if (mode?.k === 'shoot' && mode.target) return { profile: bestShootProfiles(s, mode.unitId, mode.target, { mode: mode.smode, useCloseQuarters: mode.useCQ, skipWeapons: mode.skip }) };
    const t = mode?.k === 'fight' ? mode.target ?? fightTargets[0] : undefined;
    return mode?.k === 'fight' && t ? bestFightChoice(s, mode.unitId, t) : { profile: {} };
  }, [s, mode, fightTargets]);
  // models slain on average by the unit that shoots or fights, per enemy in reach, with its best weapons
  const oddsKey = mode?.k === 'shoot' ? `s|${mode.unitId}|${mode.smode}|${mode.useCQ}|${mode.skip ?? ''}|${shootTargets}` : mode?.k === 'fight' ? `f|${mode.unitId}|${fightTargets}` : '';
  const odds = useMemo(() => {
    const out: Record<string, number> = {};
    if (!oddsKey) return out;
    const id = mode && 'unitId' in mode ? mode.unitId : '';
    for (const t of mode?.k === 'shoot' ? shootTargets : fightTargets) {
      const o = mode?.k === 'shoot' ? { mode: mode.smode, useCloseQuarters: mode.useCQ, skipWeapons: mode.skip } : null;
      const { pools } = o ? buildShootPools(s, id, t, { ...o, profile: bestShootProfiles(s, id, t, o) }) : buildFightPools(s, id, t, bestFightChoice(s, id, t));
      out[t] = Math.min(alive(U(t)).length, pools.reduce((a, p) => a + expectedDamage(s, p, U(t)).models, 0));
    }
    return out;
  }, [s, oddsKey]);
  // the enemy that loses the most points is picked to start with (like the weapons); a tap on another one changes it
  useEffect(() => {
    if ((mode?.k !== 'shoot' && mode?.k !== 'fight') || mode.target || mode.chosen) return;
    const ids = Object.keys(odds);
    if (!ids.length) return;
    const worth = (id: string) => odds[id] * perModel(U(id));
    setModeRaw({ ...mode, target: ids.reduce((a, b) => (worth(b) > worth(a) ? b : a)), chosen: true });
  }, [mode, odds]);
  // a charge with a single enemy in reach needs no pick either: once the dice have landed the models move in, to be confirmed
  useEffect(() => {
    if (mode?.k === 'charge' && !mode.targets.length && chargeOpts.length === 1 && !rolling) onTapUnit(chargeOpts[0]);
  }, [mode, chargeOpts, rolling]);
  const explosiveTargets = useMemo(() => {
    if (mode?.k !== 'explosives') return [];
    const u = U(mode.unitId);
    const flags = unitFlags(s, u);
    const maxRange = flags.gheistskull && !u.used?.['Gheistskull'] ? 18 : 8;
    // 15.05: one EXPLOSIVES/GRENADES model of the unit must be within range of the target and see it
    return boardUnits(s, other(u.owner)).filter((t) => !isEngaged(s, t) && explosiveModels(u).some((m) => alive(t).some((e) => baseDist(m, e) <= maxRange + 1e-6) && unitVisibleTo(s, m, t))).map((t) => t.id);
  }, [s, mode]);

  const eligibleChargeUnits = useMemo(() => {
    if (s.phase !== 'charge') return new Set<string>();
    const activeUnits = s.units.filter((u) => u.owner === s.active && onBoard(u) && !u.declaredCharge);
    const set = new Set<string>();
    for (const u of activeUnits) {
      if (!chargeEligibility(s, u)) set.add(u.id);
    }
    return set;
  }, [s.phase, s.turn, s.active, s.units]);

  /** Can this unit of the active player still do something this phase (move, shoot, charge)? The unit strips and the board's blue rings both read it. */
  const canAct = (u: UnitState) => {
    if (u.owner !== s.active || !onBoard(u)) return false;
    if (s.phase === 'movement') return !u.move;
    if (s.phase === 'shooting') return !u.selectedToShoot && u.shotTurn !== s.turn && !idleGuns.has(u.id) && (shootingModes(s, u).length > 0 || hasDeathstrikeMissile(u));
    if (s.phase === 'charge') return !u.declaredCharge && eligibleChargeUnits.has(u.id);
    return false;
  };

  /** A move that starts with a choice, a roll or a loss (engaged, Snared, Slowed...): the sheet asks which one before anything happens. */
  const asksFirst = (u: UnitState) => {
    const f = unitFlags(s, u);
    return isEngaged(s, u) || !!(f.mustStay || f.slowed || f.snared || f.graviticFly);
  };
  /** Picks a unit in the Movement phase; an ordinary one starts its Normal move at once. */
  const pickToMove = (u: UnitState) => {
    setSel(u.id);
    setFocusUnit(u.id);
    if (u.move || !onBoard(u) || asksFirst(u)) { setMode(null); return; }
    setMode({ k: 'move', unitId: u.id, kind: u.advanceRoll != null ? 'advance' : 'normal', fly: fly && canFly(s, u) }, startPaths(u));
  };
  /** Normal, Advance or Fall Back as the player chose it; an Advance rolled before keeps its roll. */
  const startMove = (u: UnitState, kind: 'normal' | 'advance' | 'fallback') => {
    const flying = fly && canFly(s, u);
    if (u.advanceRoll != null) { setMode({ k: 'move', unitId: u.id, kind: 'advance', fly: flying }, startPaths(u)); return; }
    const ok = act((g) => {
      const gu = unitById(g, u.id);
      if (!beginMove(g, gu, kind)) return g.window ? null : false; // (the other player is asked first: choose the move again after)
      if (kind === 'advance') rollAdvance(g, gu);
      return true;
    });
    if (ok === false) { flash(`${u.name} must Remain Stationary`); setMode(null); setSel(null); }
    if (!ok) return;
    setMode({ k: 'move', unitId: u.id, kind, fly: flying }, startPaths(u));
  };

  /** Takes a unit in hand to set it up: a tap on the map places it. */
  const pickToDeploy = (u: UnitState) => { setSel(u.id); setMode({ k: 'place', unitId: u.id, how: 'deploy' }); };
  // deployment: the next unit is always in hand, so setting one up is a tap on the map and Confirm
  useEffect(() => {
    const p = s.deployTurn;
    if (s.phase !== 'deploy' || mode || s.window || spectate || replay || actingBot !== null || bots.includes(p) || (s.autoDeploy ?? []).includes(p) || !(s.reservesDeclared ?? []).includes(p)) return;
    const mine = s.units.filter((x) => x.owner === p && x.status === 'pending');
    if (mine.length) pickToDeploy(mine.find((x) => x.id === sel) ?? mine[0]);
  }, [s, mode]);

  /** Picks a unit in the Shooting phase and opens its guns at once, in the first fire mode that reaches an enemy. */
  const pickToShoot = (u: UnitState) => {
    setSel(u.id);
    setFocusUnit(u.id);
    const modes = shootingModes(s, u);
    if (!modes.length) { setMode(null); return; }
    const foes = boardUnits(s, other(u.owner));
    act((g) => autoSelectToShoot(g, unitById(g, u.id)));
    setMode({ k: 'shoot', unitId: u.id, smode: modes.find((m) => foes.some((e) => canHit(u, e, m))) ?? modes[0], target: null, useCQ: false, profile: {} });
  };
  /** Picks a unit to fight; one that is no longer engaged is only picked: its sheet asks (Overrun or not). */
  const pickToFight = (u: UnitState) => {
    setSel(u.id);
    setFocusUnit(u.id);
    if (!isEngaged(s, u) && u.chargedTurn !== s.turn) { setMode(null); return; }
    const eng = fightRemaining(s, u).map((e) => e.id);
    setMode({ k: 'fight', unitId: u.id, target: eng.length === 1 ? eng[0] : u.chargeTargets?.length === 1 ? u.chargeTargets[0] : null, epic: false });
  };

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
  // a prompt that asks for a unit: the ones that can be picked, as tiles and ringed on the map (worked out once per state)
  const askUnits = useMemo((): UnitState[] => {
    const w = s.window;
    if (!w || bots.includes(w.player)) return [];
    switch (w.kind) {
      case 'fireOverwatch': return overwatchCandidates(s, w.player);
      case 'rapidIngress': return rapidIngressCandidates(s, w.player);
      case 'heroicIntervention': return heroicCandidates(s, w.player);
      case 'smokescreen': return smokescreenCandidates(s, w.player);
      case 'counteroffensive': return counteroffensiveCandidates(s, w.player);
      default: return [];
    }
  }, [s]);
  // what is picked in the prompt on screen (a unit, a stratagem, an option) before its main button is pressed
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => { setPick(null); }, [s.window?.kind, s.window?.player, s.turn]);
  // a rule that says "select one …": the best is picked until the player taps another
  const asks = s.window?.kind === 'pick' && !bots.includes(s.window.player) ? s.window : null;
  const [picks, setPicks] = useState({ q: '', ids: [] as string[] });
  const asked = asks ? `${s.turn}${s.phase}${JSON.stringify(asks)}` : '';
  const chosen = asks ? (picks.q === asked ? picks.ids : asks.ids.slice(0, asks.n ?? 1)) : [];
  const choose = (id: string) => setPicks({ q: asked, ids: (asks?.n ?? 1) === 1 ? [id] : chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id].slice(-asks!.n!) });
  const actTargets = actPick ? (acts.find((m) => `${m.def.holder.id}|${m.def.key}` === actPick)?.targets.map((t) => t.id) ?? []) : [];
  const stratOwner = stratPlayer ?? human ?? actor;
  const stratRows = useMemo(() => (replay || spectate ? [] : stratagemsNow(s, stratOwner)), [s, stratOwner, replay, spectate]);
  // a Charge phase in which nobody can charge and nothing else can be used is over before it starts
  useEffect(() => {
    const p = s.active;
    if (s.phase !== 'charge' || s.window || s.attack || replay || spectate || autoPlay || viewing || bots.includes(p) || stratOwner !== p || eligibleChargeUnits.size) return;
    if (s.units.some((u) => u.owner === p && u.declaredCharge) || stratRows.some((r) => !r.why && !r.asks) || acts.some((a) => !a.why && !guards(a.def))) return;
    flash('No unit can charge');
    act((g) => endPhase(g), true);
  }, [s, viewing]); // eslint-disable-line react-hooks/exhaustive-deps
  // a stratagem being used, from the list or at its moment: the units it can pick are ringed, and a tap on one picks it there
  const stratUnits = useMemo(() => {
    const w = s.window;
    if (w?.kind === 'stratReaction' && !showStrats && !bots.includes(w.player)) return [...new Set(w.offers.flatMap((o) => o.units))];
    const r = showStrats && stratRows.find((x) => x.st.id === stratOpen);
    if (!r) return [];
    const foes = r.rule.enemy && !r.rule.enemy.all ? r.units.flatMap((u) => stratEnemies(s, stratOwner, r.rule, u)) : [];
    return [...new Set([...r.units, ...foes].map((u) => u.id))];
  }, [s, bots, showStrats, stratOpen, stratRows, stratOwner]);
  const targets = asks?.of === 'unit' ? asks.ids
    : !mode && askUnits.length ? askUnits.map((u) => u.id)
    : actPick ? actTargets
    : ritMap ? ritMap.targets
    : stratUnits.length ? stratUnits
    : mode?.k === 'shoot' ? shootTargets
    : mode?.k === 'charge' ? chargeOpts
    : mode?.k === 'fight' ? fightTargets
    : mode?.k === 'explosives' ? explosiveTargets
    : [];
  const destinyRuinTargets = s.phase === 'shooting'
    ? s.units.filter((u) => u.owner !== s.active && u.timed?.some((t) => t.mark === "Destiny's Ruin" && t.by === s.active && t.turn === s.turn)).map((u) => u.id)
    : [];
  const picked = asks?.of === 'unit' ? chosen : !mode && pick && askUnits.length ? [pick] : ritMap ? ritMap.picked : mode?.k === 'shoot' || mode?.k === 'fight' || mode?.k === 'explosives' ? (mode.target ? [mode.target] : []) : mode?.k === 'charge' ? mode.targets : stratMarks;

  // an arrow from the unit that shoots, charges, fights, casts or uses a stratagem to each enemy it picked
  const aims = ((): [string, string][] => {
    const cast = s.players[s.active].rituals?.pending;
    const from = s.attack ? s.attack.attackerId : cast ? cast.unitId : ritMap ? ritMap.c?.unit.id
      : mode && 'unitId' in mode ? mode.unitId : stratMarks.find((id) => U(id).owner === stratOwner);
    if (!from) return [];
    const to = s.attack ? [s.attack.targetId] : cast ? [cast.targetId] : picked;
    return [...new Set(to)].filter((id) => U(id).owner !== U(from).owner).map((id) => [from, id]);
  })();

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
      const actEntry = acts.find((m) => `${m.def.holder.id}|${m.def.key}` === actPick);
      if (actEntry && actEntry.targets.some((t) => t.id === unitId)) {
        pressAbility(actEntry, unitId);
        return;
      }
    }
    if (asks?.of === 'unit' && asks.ids.includes(unitId)) { choose(unitId); return; }
    if (!mode && askUnits.some((u) => u.id === unitId)) { setPick(unitId); return; }
    if (stratUnits.includes(unitId)) {
      setMapPick({ id: unitId, n: (mapPick?.n ?? 0) + 1 });
      if (stratMarks.includes(unitId)) clearSpot(); else pointAt([unitId], false); // a picked unit tapped again comes off: no ring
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
        // no legal spot at all: leave the models where they are, the sheet says who is in the way
        const stuck = targetsNow.every((t) => chargeBlockers(s, cu, U(t), targetsNow, roll).length);
        let pth = mergePaths(startPaths(cu), stuck ? new Map() : autoApproach(s, cu, targetsNow.map(U), roll));
        if (!stuck) pth = settleMove(s, cu, 'charge', pth, { targets: targetsNow, fly: ch.fly, maxFor: () => roll });
        setModeRaw({ ...ch, targets: targetsNow });
        setDraft(pth);
        const chk = validateMove(s, cu, 'charge', pth, { targets: targetsNow, fly: ch.fly });
        setCheck(chk.ok || stuck ? null : chk);
        setSel(cu.id);
        if (!stuck) flash(chk.ok ? 'Models moved in: drag any model to adjust, then confirm' : 'Could not move in automatically: drag the models');
      }
      else if (mode.k === 'shoot' || mode.k === 'fight' || mode.k === 'explosives') { setModeRaw({ ...mode, target: mode.target === unitId ? null : unitId, ...(mode.k === 'explosives' ? {} : { chosen: true }) } as Mode); if (mode.target === unitId) clearSpot(); }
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
    if (s.phase === 'shooting' && !s.window && U(unitId).owner === s.active && (!mode || (mode.k === 'shoot' && mode.unitId !== unitId))) {
      const u = U(unitId);
      if (!u.selectedToShoot && (shootingModes(s, u).length || hasDeathstrikeMissile(u))) { pickToShoot(u); return; }
      if (mode) { flash(u.selectedToShoot ? `${u.name} has already shot this turn` : `${u.name} cannot shoot`); return; }
    }
    if (s.phase === 'fight' && !s.window && fc && fc.player === U(unitId).owner && !bots.includes(fc.player) && fc.units.includes(U(unitId)) && (!mode || (mode.k === 'fight' && mode.unitId !== unitId))) {
      pickToFight(U(unitId));
      return;
    }
    // Movement: a tap picks the unit and starts its move; a move already under way is finished or cancelled first
    if (s.phase === 'movement' && !s.window && U(unitId).owner === s.active && (!mode || mode.k === 'move') && canAct(U(unitId))) {
      if (mode?.k === 'move' && (mode.unitId === unitId || drafted > 0.05 || turnRef.current)) {
        if (mode.unitId !== unitId) flash('Finish this move first: Done or Cancel');
        return;
      }
      pickToMove(U(unitId));
      return;
    }
    if (!mode) {
      setSel(sel === unitId ? null : unitId);
      if (sel !== unitId) setFocusUnit(unitId);
    }
  };

  const measureTap = (p: Pt, ref?: { u: string; m: string }) => {
    setTape((tp) => (!tp.a || tp.b ? { on: true, a: p, ma: ref } : { ...tp, b: p, mb: ref }));
  };
  const onTapBoard = (p: Pt) => {
    if (tape.on) { measureTap(p); return; }
    if (asks?.of === 'objective') {
      const near = s.objectives.filter((o) => asks.ids.includes(o.id)).sort((a, b) => dist(a, p) - dist(b, p))[0];
      if (dist(near, p) < 6) choose(near.id);
      return;
    }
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
    // moving: the unit goes to the tapped spot, as far as its move allows
    if (mode?.k === 'move' && modeUnit) {
      const c = polyCentroid(alive(modeUnit)), max = slideMax(), L = Math.hypot(p.x - c.x, p.y - c.y);
      if (!Number.isFinite(max) || max <= 0 || L < 0.1) return;
      const k = Math.min(1, max / L);
      joyOff.current = { x: (p.x - c.x) * k, y: (p.y - c.y) * k };
      onDragEnd(slidePaths(joyOff.current, turnRef.current));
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
  /** Setting a unit up: turn the drafted formation round its middle (a hull also turns where it stands). */
  const turnPlace = (d: number) => {
    const at = draftRef.current && lastPos(draftRef.current);
    if (!at || !modeUnit) return;
    const c = polyCentroid([...at.values()]), cos = Math.cos(d), sin = Math.sin(d);
    const next = placePaths(new Map([...at].map(([id, p]) => [id, { x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin, y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos }])));
    draftRef.current = next;
    setDraft(next);
    if (alive(modeUnit).some((m) => m.hl)) turnDraft(d); else onDragEnd(next);
  };
  /** Setting a unit up: the models as close together as their bases allow, where they stand now. */
  const packTight = () => {
    const at = draftRef.current && lastPos(draftRef.current);
    if (mode?.k !== 'place' || !at || !modeUnit) return;
    onDragEnd(placePaths(tightFormation(modeUnit, polyCentroid([...at.values()]))));
  };
  /** Turn buttons, 15 degrees a tap: a move turns the whole formation, a set-up the drafted one, a hull where it stands. */
  const turnButtons = (turnBy: (rad: number) => void) => (
    <>
      <button type="button" className="round-btn" aria-label="Turn 15 degrees counter-clockwise" onClick={() => turnBy(-Math.PI / 12)}><Icon name="rotateCcw" size={18} /></button>
      <button type="button" className="round-btn" aria-label="Turn 15 degrees clockwise" onClick={() => turnBy(Math.PI / 12)}><Icon name="rotateCw" size={18} /></button>
    </>
  );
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
    <button type="button" className="chip-pick" onClick={() => { const lm = reopenMove; undo(); setLastMove(null); setSel(lm.mode.unitId); setMode(lm.mode, lm.paths); }}>Adjust {reopenMove.label}</button>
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
      return { text: `${centre.toFixed(1)}"`, line: `Distance ${centre.toFixed(1)}" (point to point), ${hasLos(s, pt(tape.a), pt(tape.b)) ? 'clear of obscuring terrain' : 'crosses obscuring terrain'}`, los: hasLos(s, pt(tape.a), pt(tape.b)) };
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
      if (otherVisibleInUnit) why += ', (Unit is targetable via other visible squadmates)';
    } else if (vis || !diffUnit) {
      why = 'Visible (in line of sight)';
    } else if (isHidden(s, tu, mb)) {
      why = 'In line of sight but Hidden: get within detection range';
      if (otherVisibleInUnit) why += ', (Unit is targetable via other visible squadmates)';
    } else {
      why = 'Not visible';
      if (otherVisibleInUnit) why += ', (Unit is targetable via other visible squadmates)';
    }
    return { text: `${baseDist(ma, mb).toFixed(1)}"`, line: `Base to base ${baseDist(ma, mb).toFixed(1)}" (centre to centre ${centre.toFixed(1)}"), ${why}`, los: los && (vis || !diffUnit) };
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
        ingressUnit(g, gu, pos);
        if (g.window?.kind === 'rapidIngress' && !rapidIngressCandidates(g, gu.owner).length) closeWindow(g);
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
      if (at.kind === 'overwatch') questionUsed(g);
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

  const unitTile = (u: UnitState, onClick: () => void, tag?: string, on = sel === u.id) => <UnitTile key={u.id} u={u} on={on} tag={tag} onClick={onClick} />;

  const unitCard = (u: UnitState) => {
    const m = alive(u)[0];
    if (!m) return null;
    const st = strength(u);
    const flags = [
      (st === 'half' || st === 'belowHalf') && (st === 'half' ? 'Half-strength' : 'Below half'),
      u.battleShocked && 'Battle-shocked',
      u.chargedTurn === s.turn && 'Fights First',
      isRiledUp(s, u) && 'Riled up 5++',
      s.players[other(u.owner)].oathTarget === u.id && `${markRuleName(s, other(u.owner)) ?? 'Marked'} target`,
      s.players[other(u.owner)].machineVengeanceTarget === u.id && 'Machine Vengeance target',
      s.players[u.owner].empoweredUnits?.includes(u.id) && 'Empowered',
      ...(s.ftggPairs ?? []).filter((x) => x.turn === s.turn && x.phase === s.phase).map((x) => (x.spottedId === u.id ? 'Spotted' : x.observerId === u.id ? 'Observer' : x.guidedId === u.id && 'Guided')),
      ...u.buffs.map((b) => (b.label && !BUFFS.some((x) => x.kind === b.kind) ? `${EFFECT_LABEL[b.kind] ?? b.kind} (${b.label})` : BUFFS.find((x) => x.kind === b.kind)?.label ?? EFFECT_LABEL[b.kind] ?? b.kind)),
    ].filter(Boolean) as string[];
    const models = alive(u).length, objs = unitTouchedObjectives(s, u), counts = assignedObjective(s, u);
    return (
      <>
        <div className="mv-head">
          <UnitFace u={u} size={40} />
          <button type="button" className="mv-text" onClick={() => setSheet(u.id)} aria-label={`${u.name}: datasheet`}>
            <b>{u.name}</b>
            <span>{models} {models === 1 ? 'model' : 'models'}, {alive(u).reduce((n, x) => n + x.wounds, 0)} wounds, Move {m.profile.M == null ? '-' : m.profile.M + unitFlags(s, u).move}"{u.enhancements.map((e) => `, ${e.name}`)}</span>
            {flags.length > 0 && <span className="mv-flags">{flags.join(', ')}</span>}
          </button>
          <button type="button" className="round-btn" aria-label="Close" onClick={() => { setSel(null); setMode(null); }}><Icon name="close" size={18} /></button>
        </div>
        {objs.length > 1 && (
          // on two objectives at once: the player says which one the unit counts for
          <div className="chip-picks" role="group" aria-label="Counts for">
            {objs.map((o) => (
              <button key={o.objective.id} type="button" className={`chip-pick ${counts === o.objective.id ? 'on' : ''}`} aria-pressed={counts === o.objective.id}
                onClick={() => act((g) => { unitById(g, u.id).assignedObjective = o.objective.id; updateControl(g); })}>
                Objective {s.objectives.findIndex((x) => x.id === o.objective.id) + 1}, {o.count} {o.count === 1 ? 'model' : 'models'}
              </button>
            ))}
          </div>
        )}
      </>
    );
  };

  /** The stick or the dial was let go: check where the unit stands now. Long bases take the turn of the formation too. */
  const settleNow = () => {
    const d = turnRef.current - turned.current;
    if (mode?.k === 'move' && modeUnit && Math.abs(d) > 1e-6 && alive(modeUnit).some((m) => m.hl)) { turnDraft(d); return; }
    if (draftRef.current) onDragEnd(draftRef.current);
  };
  /** Turns the moving formation by a step; the dial and the buttons share one angle. */
  const stepTurn = (rad: number) => {
    const v = Math.max(-Math.PI, Math.min(Math.PI, turnRef.current + rad));
    setTurn(v);
    draftRef.current = slidePaths(joyOff.current, v);
    setDraft(draftRef.current);
    settleNow();
  };
  /** Over the map while a unit moves or is set up: the stick under the left thumb, the dial under the right one. */
  const stickFloat = () => {
    if (!modeUnit) return null;
    if (mode?.k === 'place') return draft && mode.how !== 'disembark' ? <div data-coach="joy"><Joystick onMove={joyMove} onEnd={settleNow} /></div> : null;
    if (mode?.k !== 'move') return null;
    const max = slideMax();
    if (!Number.isFinite(max) || max <= 0) return null;
    return (
      <>
        <div data-coach="joy"><Joystick onMove={joyMove} onEnd={settleNow} /></div>
        <TurnDial value={turn} onChange={(v) => { setTurn(v); setDraft(slidePaths(joyOff.current, v)); if (check) setCheck(null); }} onEnd={settleNow} />
      </>
    );
  };
  /** How far the model that went furthest has gone in the draft. */
  const drafted = draft ? Math.max(0, ...[...draft.values()].map((p) => (p.length > 1 ? Math.hypot(p[p.length - 1].x - p[0].x, p[p.length - 1].y - p[0].y) : 0))) : 0;
  const draftErrors = () => check && !check.ok && <div className="err" role="alert">{check.errors.slice(0, 3).map((e) => <div key={e}>{e}</div>)}</div>;

  const cancelMove = () => { unTurn(); setMode(null); };
  /** A move being made: how far it went in the sheet, the stick over the map, Cancel and Done in the bar. */
  const moveDock = (title: React.ReactNode, onConfirm: () => void, o: { hint?: React.ReactNode; options?: React.ReactNode; main?: MainAction; back?: Dock['back'] } = {}): Dock => {
    const max = mode?.k === 'move' ? slideMax() : 0;
    const stick = Number.isFinite(max) && max > 0;
    return {
      float: stickFloat(),
      body: (
        <>
          {draftErrors()}
          <div className="mv-head">
            <span className="mv-text">
              <b>{title}</b>
              {o.hint && !(stick && drafted > 0.05) ? <span>{o.hint}</span> : stick && <span className="num">{drafted.toFixed(1)}" of {max.toFixed(1).replace(/\.0$/, '')}"</span>}
            </span>
            {stick && turnButtons(stepTurn)}
          </div>
          {stick && <progress className="move-bar" value={Math.min(drafted, max)} max={max} aria-label="Distance moved" />}
          {o.options}
        </>
      ),
      back: o.back ?? { label: 'Cancel', onClick: cancelMove },
      main: o.main ?? { label: 'Done', onClick: onConfirm, coach: 'done' },
    };
  };

  // ---------- datasheet abilities you press ----------

  /** "Assault Doctrine: charge after Advancing (this unit)" → "Assault Doctrine" */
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
  /** Detachment rules of player p: what the app applies, and "pick one" choices such as Combat Doctrines. */
  // Dark Pacts for a player who decides: before the attacks, Lethal Hits or Sustained Hits 1 (a Leadership test first)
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








  const draftUnit = mode && (mode.k === 'move' || mode.k === 'place' || mode.k === 'charge' || mode.k === 'pile') ? mode.unitId : null;
  // the sides as the player thinks of them: army name
  const armyName = (p: PlayerId) => pName(s, p);
  const sideLabel = (p: PlayerId) => (bots.length === 1 && bots.includes(p) ? `${armyName(p)} (Bot)` : armyName(p));
  const turnText = s.phase === 'deploy' ? 'Deploy'
    : s.phase === 'scouts' ? 'Scouts'
    : s.phase === 'gameover' ? 'Battle over'
    : `${armyName(s.active)}'s turn`;
  const final = s.phase === 'gameover' && !finalSeen;
  // first battles against the bot: a tip at each new thing to do, with the control to use outlined
  const tip = human !== null && !coach.off && !viewing && !sheet && !showStrats && !reporting && !rolling && !final && !tape.on
    ? tipsNow({
      s, me: human, botActing: actingBot !== null, drafted: !!draft,
      mode: mode ? { k: mode.k, target: 'target' in mode ? (mode.target as string | null) : undefined } : null,
    }).find((t) => !coach.seen.includes(t.id)) ?? null
    : null;

  // army-wide buff cards of one side
  const buffCards = (p: PlayerId) => [
    ...[...armyChips[p]].map(([label, { target, tags }]) => (
      <div key={`a${p}${label}`} className={`buffcard p${p}`}>
        <b>{label}</b>
        <span>{target ? `${target}: ` : ''}{tags.join(', ')}</span>
      </div>
    )),
    ...activeIds(s, p).map((id) => { const b = blessingById(id)!; return <div key={`${p}${id}`} className={`buffcard p${p}`}><b>{b.name}</b><span>{b.text}</span></div>; }),
    ...(s.players[p].pledge?.round === s.round || s.players[p].pactPoints
      ? [<div key={`pact${p}`} className={`buffcard p${p}`}><b>{s.players[p].pledge?.round === s.round ? `Pledge ${s.players[p].pledge!.n}, ` : ''}Pact {s.players[p].pactPoints ?? 0}</b><span>{PACT_BONUSES}</span></div>]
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
      ? [<div key={`drukhari${p}`} className={`buffcard p${p}`}><b>Power from Pain ({s.players[p].painTokens} Tokens)</b><span>Spend 1 Pain token to Empower a unit{s.players[p].drukhariWagerWinning ? `, Reaper's Wager: ${s.players[p].drukhariWagerWinning} winning` : ''}</span></div>]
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
  // the buff cards sit beside the board only in the side-panel layout (1000px and up); below it the sheet and pills float over the board
  const floating = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 999px)')?.matches;
  const sideCards = s.phase === 'deploy' || floating ? [] : ([0, 1] as PlayerId[]).map((p) => ({ p, at: buffSide(p), cards: buffCards(p) }));
  const p0Theme = getPlayerFactionTheme(s, 0);
  const p1Theme = getPlayerFactionTheme(s, 1);

  return {
    replayFrames,
    s,
    pile,
    act,
    undo,
    canUndo,
    answerMid,
    nextTime,
    setNextTime,
    discardPick,
    setDiscardPick,
    replayPlaying,
    setReplayPlaying,
    replaySpeed,
    setReplaySpeed,
    autoPlay,
    bots,
    spectate,
    actingBot,
    speed,
    setSpeed,
    rush,
    setRush,
    abortThinkingRef,
    coach,
    setCoach,
    showMenu,
    setShowMenu,
    pickedAct,
    setPickedAct,
    showCards,
    setShowCards,
    cardSide,
    setCardSide,
    showGoals,
    setShowGoals,
    fxLevel,
    setFxLevel,
    sound,
    setSound,
    fastShooting,
    setFastShooting,
    shake,
    reporting,
    setReporting,
    summary,
    setSummary,
    rolling,
    setRolling,
    thinking,
    explain,
    setExplain,
    setFinalSeen,
    sel,
    setSel,
    selUnit,
    orderOfficerId,
    setOrderOfficerId,
    orderTargetId,
    setOrderTargetId,
    mode,
    setModeRaw,
    draft,
    setDraft,
    drawerMin,
    setDrawerMin,
    check,
    setCheck,
    toast,
    sheet,
    setSheet,
    sheetModel,
    fly,
    setFly,
    showStrats,
    stratOpen,
    setStratOpen,
    setShowStrats,
    crushDeclined,
    setCrushDeclined,
    stratOwner,
    stratRows,
    setStratPlayer,
    openStrats,
    freeAdvRR,
    setFreeAdvRR,
    actPick,
    setActPick,
    acts,
    pressAbility,
    reminded,
    focusUnit,
    setFocusUnit,
    spot,
    spotLook,
    markStrat,
    mapPick,
    groupUnits,
    setMode,
    turn,
    endAction,
    pickToMove,
    startMove,
    pickToShoot,
    pickToFight,
    idleGuns,
    odds,
    flash,
    triggerShake,
    U,
    fc,
    actor,
    modeUnit,
    chargeOpts,
    shootTargets,
    fightTargets,
    explosiveTargets,
    eligibleChargeUnits,
    rit,
    setRit,
    ritualOn,
    ritCasters,
    ritActiveCaster,
    ritActiveLeft,
    ritActiveRitual,
    ritActiveTargets,
    askUnits,
    pick,
    setPick,
    asks,
    chosen,
    choose,
    pickToDeploy,
    toggleIdle,
    targets,
    destinyRuinTargets,
    picked,
    onTapUnit,
    onTapBoard,
    maxFor,
    walkDraft,
    onDragEnd,
    turnDraft,
    unTurn,
    turnButtons,
    redoButton,
    me,
    goals,
    buffTags,
    riled,
    badges,
    losLines,
    aims,
    best,
    noLos,
    tape,
    setTape,
    tapeInfo,
    rings,
    zoneGuide,
    confirmMove,
    confirmPlace,
    stepDisembark,
    autoPlace,
    onTrayClose,
    onReroll,
    onActOfFaith,
    unitTile,
    canAct,
    unitCard,
    stickFloat,
    turnPlace,
    packTight,
    drafted,
    draftErrors,
    moveDock,
    detPick,
    setDetPick,
    resPick,
    setResPick,
    attacksText,
    draftUnit,
    sideLabel,
    turnText,
    final,
    tip,
    sideCards,
    p0Theme,
    p1Theme,
    onExit,
    onWatchReplay,
    replay,
    replayIndex,
    replayCount,
    onReplaySeek,
  };
}
