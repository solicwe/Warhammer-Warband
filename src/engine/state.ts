import { RULES } from './config';
import { d6 } from './dice';
import { baseDist, bodyTouchesPoly } from './geometry';
import type { FxEvent, GameState, LogEntry, ModelState, PlayerId, PlayerState, ReactCtx, SkillStyle, StepAnswer, StratAsk, UnitState } from './types';

export const unitById = (s: GameState, id: string) => s.units.find((u) => u.id === id)!;

/** The unit's name without the numbers that `numberUnits` gave. */
export const plainName = (u: UnitState) => u.name.replace(/ \d+(?= \+ |$)/g, '');
/** Units of one side whose names begin alike are told apart: "Captain 1 + Intercessor Squad", "Captain 2". Each keeps its number for the battle. */
export function numberUnits(units: UnitState[]) {
  const alike = new Map<string, UnitState[]>(), number = (u: UnitState) => Number(/ (\d+)(?: \+ |$)/.exec(u.name.split(' + ')[0])?.[1] ?? 0);
  for (const u of units) { const k = `${u.owner} ${plainName(u).split(' + ')[0]}`; alike.set(k, [...(alike.get(k) ?? []), u]); }
  for (const same of alike.values()) {
    let n = Math.max(...same.map(number));
    if (same.length > 1) for (const u of same) if (!number(u)) u.name = u.name.replace(/(?= \+ |$)/, ` ${++n}`);
  }
  return units;
}
/** A unit that joins the battle while it runs. */
export function addUnit(s: GameState, u: UnitState) {
  u.name = plainName(u);
  s.units.push(u);
  numberUnits(s.units);
}
export const alive = (u: UnitState) => u.models.filter((m) => !m.dead);
/** A model like most of the unit: sergeants and leaders stand at an end of the list, never in its middle. */
export const usualModel = (u: UnitState): ModelState | undefined => { const ms = alive(u); return ms[ms.length >> 1]; };
export const onBoard = (u: UnitState) => u.status === 'board' && alive(u).length > 0;
/** The models of the unit, or of a destroyed one those that still stood when the last blow came. */
export const lastStood = (u: UnitState) => (alive(u).length ? alive(u) : u.models.filter((m) => u.lastStand?.includes(m.id)));
export const boardUnits = (s: GameState, owner?: PlayerId) => s.units.filter((u) => onBoard(u) && (owner === undefined || u.owner === owner));
export const other = (p: PlayerId): PlayerId => (p === 0 ? 1 : 0);
export const hasKw = (u: UnitState, kw: string) => u.keywords.includes(kw);
/** Where a unit stands: the middle of its models still alive. */
export const centreOf = (u: UnitState) => { const ms = alive(u).length ? alive(u) : u.models; return { x: ms.reduce((a, m) => a + m.x, 0) / ms.length, y: ms.reduce((a, m) => a + m.y, 0) / ms.length }; };
export const everyModelKw = (u: UnitState, kws: string[]) => alive(u).every((m) => kws.some((k) => m.keywords.includes(k)));

type FxInput = FxEvent extends infer E ? (E extends { seq: number } ? Omit<E, 'seq'> : never) : never;
export function pushFx(s: GameState, e: FxInput) {
  s.fxSeq = (s.fxSeq ?? 0) + 1;
  // a unit's arrival is drawn where its models now stand
  const pl = e as { kind: string; unitId?: string; at?: unknown };
  if (pl.kind === 'place' && !pl.at) { const u = s.units.find((x) => x.id === pl.unitId); if (u) e = { ...e, at: centreOf(u) } as FxInput; }
  (s.fx ??= []).push({ ...e, seq: s.fxSeq } as FxEvent);
  if (s.fx.length > 24) s.fx.splice(0, s.fx.length - 24);
}

/** Extract a unit from the battlefield back into Strategic/Deep Strike Reserves with VFX */
export function extractToReserves(s: GameState, u: UnitState, source?: string) {
  if (onBoard(u)) {
    const at = centreOf(u);
    const ms = alive(u).map((m) => ({ x: m.x, y: m.y, r: m.r ?? 0.6, name: m.name }));
    pushFx(s, {
      kind: 'extract',
      unitId: u.id,
      owner: u.owner,
      at,
      models: ms,
    });
  }
  u.status = 'reserves';
  u.move = null;
  // a rule that takes the unit off the battlefield during the battle (not the set-up, not an Aircraft's return): Core 20.02
  if (['command', 'movement', 'shooting', 'charge', 'fight'].includes(s.phase) && !hasKw(u, 'AIRCRAFT')) u.repositioned = true;
}

/** The look of a hero's ability effect (.claude/skills/vfx): from what it does and who uses it, so abilities of
 *  different armies and kinds never look alike. */
export function skillStyle(u: UnitState, name: string, defensive = false): SkillStyle {
  const kw = (k: string) => hasKw(u, k);
  const fk = (k: string) => u.factionKeywords.includes(k) || kw(k);
  if (defensive) return 'shield';
  if (kw('PSYKER') || /psych|warp|smite|witch|null|soul/i.test(name)) return 'psychic';
  if (fk('ORKS')) return 'waaagh';
  if (fk('NECRONS')) return 'necron';
  if (fk('NURGLE') || fk('DEATH GUARD') || /plague|contagion|rot|blight|pox/i.test(name)) return 'plague';
  if (fk('KHORNE') || fk('WORLD EATERS') || /blood|rage|fury|berserk|skull/i.test(name)) return 'fury';
  if (fk('CHAOS') || fk('HERETIC ASTARTES')) return 'chaos';
  if (kw('TECHMARINE') || kw('VEHICLE') || fk('ADEPTUS MECHANICUS') || fk('T’AU EMPIRE') || fk("T'AU EMPIRE") || fk('LEAGUES OF VOTANN') || /servo|machine|forge|tech|markerlight|protocol/i.test(name)) return 'tech';
  if (/order|command|oath|rites|tactic|doctrine|voice|strateg|plan|lead|banner|warlord|honour/i.test(name)) return 'command';
  return 'holy';
}

/** A hero (CHARACTER) used a big ability: show it on the board. EPIC HERO models get the bigger version. */
/** grand = a once-per-battle moment (the big show); everything else gets a light touch */
export function heroFx(s: GameState, u: UnitState, name: string, defensive = false, ms?: ModelState[], grand = false) {
  const who = (ms?.length ? ms : alive(u)).filter((m) => !m.dead);
  if (!who.length || !onBoard(u)) return;
  const hero = who.find((m) => m.keywords.includes('EPIC HERO')) ?? who.find((m) => m.isCharacter) ?? who[0];
  pushFx(s, { kind: 'skill', unitId: u.id, owner: u.owner, at: { x: hero.x, y: hero.y }, name: name.replace(/\s*\((?:Once|Aura)[^)]*\)/gi, ''), who: hero.name,
    style: skillStyle(u, name, defensive), epic: who.some((m) => m.keywords.includes('EPIC HERO')), grand });
}

export function log(s: GameState, text: string, kind?: LogEntry['kind'], player: PlayerId | null = s.active) {
  s.log.push({ turn: s.turn, round: s.round, player, text, kind });
  if (s.log.length > 600) s.log.splice(0, s.log.length - 600);
}

const cpGained = (P: PlayerState, round: number) => (P.cpGain?.round === round ? P.cpGain.n : 0);
/** May this player still gain a CP besides the Core CP in this battle round? */
export const canGainCp = (s: GameState, p: PlayerId) => cpGained(s.players[p], s.round) < RULES.maxExtraCpPerRound;
/** Gain CP from anything but the Command phase's Core CP: at most 1 per battle round (Event Companion, Generating Command Points).
 *  Returns what was really gained. */
export function gainCp(s: GameState, p: PlayerId, n: number): number {
  const P = s.players[p], used = cpGained(P, s.round), got = Math.max(0, Math.min(n, RULES.maxExtraCpPerRound - used));
  P.cpGain = { round: s.round, n: used + got };
  P.cp += got;
  if (got < n) log(s, `${P.name}: ${n - got}CP not gained (at most ${RULES.maxExtraCpPerRound}CP per battle round besides Core CP)`, 'cp', p);
  return got;
}

/** Resolve Autodivinator (Canoptek Court) after ability-generated CP; its own refund cannot trigger another refund.
 * (Coteaz's Spy Network did the same until MFM v1.7 replaced it with Tactical Leader.) */
export function notifyAbilityCpGain(s: GameState, p: PlayerId, amount: number, source: string) {
  for (const c of boardUnits(s, other(p)).filter((u) => u.abilities.some((a) => a.name === 'Autodivinator'))) {
    for (let i = 0; i < amount; i++) {
      const roll = d6(s);
      if (roll >= 2) gainCp(s, c.owner, 1);
      log(s, `${c.name} - Autodivinator: ${source} gained ${amount}CP, rolled ${roll}${roll >= 2 ? ' -> +1CP' : ''}`, 'roll', c.owner);
    }
  }
}

export function unitDistance(a: UnitState, b: UnitState): number {
  const ma = alive(a);
  const mb = alive(b);
  if (!ma.length || !mb.length) return Infinity;
  let best = Infinity;
  for (let i = 0; i < ma.length; i++) {
    const m = ma[i];
    const mr = m.hl ? Math.max(m.r, m.hw ?? m.r) + (m.hl ?? 0) : m.r;
    for (let j = 0; j < mb.length; j++) {
      const n = mb[j];
      const nr = n.hl ? Math.max(n.r, n.hw ?? n.r) + (n.hl ?? 0) : n.r;
      const maxR = mr + nr;
      const dx = Math.abs(m.x - n.x);
      if (dx - maxR >= best) continue;
      const dy = Math.abs(m.y - n.y);
      if (dy - maxR >= best) continue;
      const d = baseDist(m, n);
      if (d < best) best = d;
    }
  }
  return best;
}

/** The battle round the game ends after (5, or fewer in a short game). */
/** The battlefield of this game: big battles use a bigger table than the 44" x 60" default. */
export const tableW = (s: GameState) => s.table?.width ?? RULES.battlefield.width;
export const tableH = (s: GameState) => s.table?.height ?? RULES.battlefield.height;
/** A number a rule gives per battle size, as the cards print it: [Incursion, Strike Force, Onslaught]. The cards name no
 *  bigger size, so War Zone (4000) and Apocalypse (5000) use the Onslaught number. */
export const bySize = <T,>(s: GameState, p: PlayerId, [inc, sf, ons]: [T, T, T]): T => {
  const pts = RULES.battleSizes.find((b) => b.id === s.players[p].battleSize)?.points ?? 2000;
  return pts <= 1000 ? inc : pts <= 2000 ? sf : ons;
};
export const lastRound = (s: GameState) => Math.max(s.round, s.maxRounds ?? RULES.battleRounds);
/** How far into the battle this is, as the round of a full 5-round game (a short game's rounds count for more). */
export const pace = (s: GameState) => (s.maxRounds ? (s.round * RULES.battleRounds) / s.maxRounds : s.round);

export const modelEngagedWith = (m: ModelState, u: UnitState) => {
  const mr = m.hl ? Math.max(m.r, m.hw ?? m.r) + (m.hl ?? 0) : m.r;
  const er = RULES.engagementRange + 1e-6;
  return alive(u).some((n) => {
    const nr = n.hl ? Math.max(n.r, n.hw ?? n.r) + (n.hl ?? 0) : n.r;
    const maxR = mr + nr + er;
    if (Math.abs(m.x - n.x) > maxR || Math.abs(m.y - n.y) > maxR) return false;
    return baseDist(m, n) <= er;
  });
};

export function engagedEnemies(s: GameState, u: UnitState): UnitState[] {
  if (!onBoard(u)) return [];
  const foes = boardUnits(s, other(u.owner)).filter((e) => !hasKw(e, 'AIRCRAFT'));
  const mine = alive(u);
  let mates: ModelState[] | undefined; // friends one of its models touches
  return foes.filter((e) => {
    if (mine.some((m) => modelEngagedWith(m, e))) return true;
    mates ??= boardUnits(s, u.owner).flatMap(alive).filter((f) => mine.some((m) => m.id !== f.id && baseDist(m, f) <= 0.05));
    return mates.some((f) => alive(e).some((n) => baseDist(f, n) <= 0.05));
  });
}
export const isEngaged = (s: GameState, u: UnitState) => engagedEnemies(s, u).length > 0;
/** Fortification: a unit engaged only with FORTIFICATIONS can still be shot, at -1 to Hit, and falls back without Desperate Escape. */
export const onlyFortifications = (foes: UnitState[]) => foes.length > 0 && foes.every((e) => hasKw(e, 'FORTIFICATION'));

/** Starting strength / half-strength (01.02.01). */
export function strength(u: UnitState): 'full' | 'below' | 'half' | 'belowHalf' {
  const a = alive(u);
  if (u.startingStrength === 1) {
    const m = u.models[0];
    if (m.dead) return 'belowHalf';
    if (m.wounds * 2 < m.profile.W) return 'belowHalf';
    if (m.wounds * 2 === m.profile.W) return 'half';
    return m.wounds < m.profile.W ? 'below' : 'full';
  }
  if (a.length * 2 < u.startingStrength) return 'belowHalf';
  if (a.length * 2 === u.startingStrength) return 'half';
  return a.length < u.startingStrength ? 'below' : 'full';
}

export const phaseKey = (s: GameState) => `${s.turn}:${s.phase}`;

/** CP discount (+) or tax (−) for using a stratagem on a unit (Rites of Battle, Unorthodox Strategist …) and what happens
 *  once it is paid (limited uses, CP refunds); registered by effects.ts so this module stays free of rules. */
type DiscountHook = (s: GameState, u: UnitState, id: string) => number;
type SpentHook = (s: GameState, u: UnitState, id: string, cost?: number) => void;
type RepeatHook = (s: GameState, u: UnitState, id: string) => boolean; // may be used again this phase (Countercharge)
let discountHook: DiscountHook | null = null;
let spentHook: SpentHook | null = null;
let repeatHook: RepeatHook | null = null;
let blockHook: ((s: GameState, u: UnitState) => string | null) | null = null;
/** Something on the battlefield stops this unit being the target of its player's stratagems (Coronal Susurrant). */
let shockedHook: ((s: GameState, u: UnitState) => boolean) | null = null;
export const setStratShockedHook = (h: (s: GameState, u: UnitState) => boolean) => { shockedHook = h; };
export const setStratBlockHook = (h: (s: GameState, u: UnitState) => string | null) => { blockHook = h; };
export const setStratHooks = (discount: DiscountHook, spent: SpentHook, repeat?: RepeatHook) => { discountHook = discount; spentHook = spent; repeatHook = repeat ?? null; };
export const stratCost = (s: GameState, id: string, unit?: UnitState, cost?: number) => {
  const def = RULES.coreStratagems.find((x) => x.id === id);
  let base = cost ?? def?.cp ?? 1;
  // Striding Colossus (Titans), Air Caste Colossus (Manta): "you must spend N times that Stratagem's stated CP cost"
  const sc = unit?.abilities.find((a) => /spend (?:twice|(?:two|three|four) times) that stratagem/i.test(a.text));
  if (sc) {
    const mult = /four times/i.test(sc.text) ? 4 : /three times/i.test(sc.text) ? 3 : 2;
    base *= mult;
  }
  return unit && discountHook ? Math.max(0, base - discountHook(s, unit, id)) : base;
};

export function canUseStratagem(s: GameState, player: PlayerId, id: string, unit?: UnitState, cost?: number): string | null {
  const cp = stratCost(s, id, unit, cost);
  const p = s.players[player];
  if (p.cp < cp) return 'Not enough CP';
  if ((p.stratagemsUsed ?? []).includes(`${phaseKey(s)}:${id}`) && !(unit && repeatHook?.(s, unit, id))) return 'This Stratagem was already used this phase';
  if (unit) {
    if (unit.battleShocked && !shockedHook?.(s, unit)) return 'A Battle-shocked unit cannot be targeted by Stratagems';
    const blocked = blockHook?.(s, unit);
    if (blocked) return blocked;
    if (unit.stratagemPhase === phaseKey(s)) return 'This unit was already targeted by a Stratagem this phase';
    if (hasKw(unit, 'SIR HEKHTUR') && !RULES.coreStratagems.some((x) => x.id === id)) {
      return 'Sir Hekhtur can only be targeted by Core Stratagems';
    }
  }
  if (id === 'insane-bravery' && p.insaneBraveryUsed) return 'Once per battle';
  if (id === 'crushing-impact' && unit && !hasKw(unit, 'MONSTER') && !hasKw(unit, 'VEHICLE')) return 'Only MONSTER or VEHICLE units can use Crushing Impact';
  return null;
}

export function spendStratagem(s: GameState, player: PlayerId, id: string, unit?: UnitState, cost?: number) {
  const def = RULES.coreStratagems.find((x) => x.id === id);
  const cp = stratCost(s, id, unit, cost);
  s.players[player].cp -= cp;
  s.players[player].stratagemsUsed.push(`${phaseKey(s)}:${id}`);
  if (unit) {
    unit.stratagemPhase = phaseKey(s);
    const stratName = def?.name ?? id;
    (unit.activeStrats ??= []).push({ name: stratName, phaseKey: phaseKey(s) });
  }
  if (id === 'insane-bravery') s.players[player].insaneBraveryUsed = true;
  // detachment stratagems are logged by name (with their effect) by the caller
  if (def) log(s, `${def.name} (−${cp}CP)${unit ? ' on ' + unit.name : ''}`, 'cp', player);
  if (unit && spentHook) spentHook(s, unit, id, cost);
}

/** Rolls a player can have the Command Re-roll used on without stopping to ask (set in the game menu). */
export type AutoReroll = 'hazard' | 'damage' | 'attacks' | 'test';

/**
 * Should `player` spend a Command Re-roll on this roll right now? Never when it can't be used. The game decides for
 * the bots and automatic rules; it keeps 1CP spare until the last round. A person is never re-rolled for without asking.
 */
export function wantsCR(s: GameState, player: PlayerId, _what: AutoReroll, unit?: UnitState): boolean {
  if (!playsItself(s, player)) return false; // a person spends their own CP: nothing is re-rolled for them without asking
  if (canUseStratagem(s, player, 'command-reroll', unit)) return false;
  return s.players[player].cp - 1 >= (s.round >= lastRound(s) ? 0 : 1);
}

/** The bots' and automatic rules' version of the same test: a bad roll is re-rolled when a CP can be spared. */
export function crTest(s: GameState, player: PlayerId, label: string, dice: number[], bad: (sum: number) => boolean): number[] {
  if (!bad(dice.reduce((a, b) => a + b, 0)) || !wantsCR(s, player, 'test')) return dice;
  spendStratagem(s, player, 'command-reroll');
  const again = dice.map(() => d6(s));
  log(s, `Command Re-roll: ${label} [${dice.join('+')}] → [${again.join('+')}]`, 'roll', player);
  return again;
}

export function withinTerrain(s: GameState, m: ModelState, categories: string[] = ['exposed', 'light', 'dense']) {
  return s.terrain.filter((t) => categories.includes(t.category) && bodyTouchesPoly(m, 0, t.poly));
}

// ---------- stratagem reactions ----------
/** Moments a stratagem can react to (stratagems.ts registers the handler; the engine only reports the moment). */
export type ReactOn = 'enemyCommandStart' | 'enemyMovementStart' | 'enemyFallBack' | 'enemyMoved' | 'enemyArrived' | 'enemyMovementEnd' | 'enemyShootingStart' | 'targeted' | 'enemyShot'
  | 'enemyChargePhaseStart' | 'enemyChargeDeclared' | 'enemyChargeMoveEnd' | 'enemyChargePhaseEnd' | 'enemyFightStart' | 'enemyFought' | 'enemyShockFailed' | 'enemyDeadlyDemise' | 'enemyWarlordDestroyed' | 'oathDestroyed'
  | 'actionStart' | 'surgeStart' | 'ownShocked' | 'chargeMoveEnd' | 'ownMortal' | 'ownAttacked' | 'ownKilled' | 'shootingPhaseEnd' | 'fightPhaseEnd' | 'anyPhaseEnd' | 'ownDestroyed' | 'modelDestroyed' | 'deadlyDemise' | 'deadlyDemiseSix';
type ReactHook = (s: GameState, p: PlayerId, on: ReactOn, ctx: ReactCtx) => boolean;
let reactHook: ReactHook | null = null;
export const setReactHook = (fn: ReactHook) => { reactHook = fn; };
/** Tell the reaction system a moment has come for player p. True when p used a stratagem / a prompt was opened. */
export const emitReact = (s: GameState, p: PlayerId, on: ReactOn, ctx: ReactCtx = {}) => (reactHook ? reactHook(s, p, on, ctx) : false);

/** A question from the middle of a step, where the game cannot stop and wait (a model explodes, mortal wounds land). */
export class MidStep extends Error { constructor(readonly ask: StratAsk) { super(ask.label); } }
export const midKey = (on: string, ctx: ReactCtx) => [on, ctx.unitId, ctx.modelId].join(':');
/** Run a step on a copy of the game, for a player who can be asked. When a question comes up the copy is thrown away: put it to the
 *  player, then run the same step again with the answer added to `given`. The dice are seeded, so it comes to the same point. */
export function runStep<T>(prev: GameState, fn: (s: GameState) => T, given: StepAnswer[] = []): { next: GameState; out: T } | { ask: StratAsk; given: StepAnswer[] } {
  const next = structuredClone(prev);
  next.answers = [...given];
  try {
    const out = fn(next);
    delete next.answers;
    return { next, out };
  } catch (e) {
    if (!(e instanceof MidStep)) throw e;
    return { ask: e.ask, given: given.slice(0, given.length - (next.answers?.length ?? 0)) };
  }
}


/** The game makes this player's choices: a bot, or a person who left the rules to the app (not one who decides). */
export const playsItself = (s: GameState, p: PlayerId) => (s.bots ?? []).includes(p) || ((s.autoRules ?? []).includes(p) && !(s.decides ?? []).includes(p));

/**
 * A faction rule's own state on a unit, a player or the game, kept under the rule's name instead of a new field on the
 * core types (docs/05-tech-debt.md S6). The first call creates it: `ext(u, 'Blood Tithe', () => ({ points: 0 })).points += 1`.
 */
export function ext<T extends object>(holder: { ext?: Record<string, unknown> }, key: string, init: () => T): T {
  const bag = (holder.ext ??= {});
  return (bag[key] ??= init()) as T;
}
