// Tabletop companion: the score sheet of a game played on a real table. Pure data and rules, no React.
// Every VP is an entry in one ledger; totals are worked out from the ledger with the official limits (Mission Deck 2026-27:
// 45VP primary, 45VP secondary, 15VP of each per battle round, 20VP per Fixed card, 10VP Battle Ready), so nothing can be
// mis-added by hand and an entry can be removed later.
import { MISSIONS, RULES, mapsPerDeployment, primaryFor, type DispositionId, type LayoutDef, type ScoringRule } from '../../engine/config';

export type Stage = 'players' | 'mission' | 'rolloffs' | 'round' | 'result';
export type SecMode = 'tactical' | 'fixed';
export type PlayerIdx = 0 | 1;
export const SIDES = [0, 1] as const;
/** battle round 1-5; 6 is "end of battle" (not under the per-round limit) */
export const END_OF_BATTLE = 6;

export interface TtPlayer {
  name: string;
  faction: string;
  disposition: DispositionId;
  mode: SecMode;
  fixed: [string, string];
  battleReady: boolean;
  /** tactical deck, top first */
  deck: string[];
  active: string[];
  discarded: string[];
}

export interface TtEntry {
  id: number;
  p: PlayerIdx;
  round: number;
  turn: 0 | 1;
  kind: 'primary' | 'secondary';
  /** the rule row (primary) or the card (secondary) */
  key: string;
  /** the option inside it */
  opt: string;
  /** options of one group replace each other in a turn (an "or" on the card) */
  group?: string;
  label: string;
  vp: number;
}

export interface TtCp { gained: number[]; spent: number[] }

export interface Match {
  v: 1;
  id: string;
  stage: Stage;
  round: number;
  turn: 0 | 1;
  layoutId: string;
  /** who is the Attacker / who takes turn 1 (null until rolled or chosen) */
  attacker: PlayerIdx | null;
  first: PlayerIdx | null;
  players: [TtPlayer, TtPlayer];
  entries: TtEntry[];
  cp: [TtCp, TtCp];
  nextId: number;
  /** the result is in the history as it stands: any change after that takes it back */
  saved: boolean;
  /** round 1 has begun: going back to a setup page and forward again resumes it instead of dealing again */
  started?: boolean;
  updatedAt: number;
  /** each player's cards as they stood at the end of a round, before the scored ones were discarded: going back restores them */
  cardsAt?: Record<number, [TtCards, TtCards]>;
}

export type TtCards = Pick<TtPlayer, 'deck' | 'active' | 'discarded'>;

// ---------- secondary cards: what each scores, as printed in the Mission Deck ----------

export interface ScoreOpt {
  opt: string;
  label: string;
  vp: number;
  /** only in this mode (a card that prints Fixed and Tactical values) */
  mode?: SecMode;
  /** can be scored more than once in a turn (per unit, per model, per objective) */
  repeat?: boolean;
  /** an "or" on the card: scoring one replaces the other in that turn */
  group?: string;
  /** "end of your turn" or "end of your opponent's turn" for cards that print both */
  at?: 'own' | 'opponent';
}
export interface CardScoring { opts: ScoreOpt[]; /** the card's own limit for one scoring (up to 5VP) */ turnCap?: number; fromRound?: number }

/** Checked against the Mission Deck 2026-27 page of Wahapedia (1 Dec 2026); `model.test.ts` ties the numbers to data/missions.json. */
export const SECONDARY_SCORING: Record<string, CardScoring> = {
  'no-prisoners': { turnCap: 5, opts: [{ opt: 'unit', label: 'Enemy unit destroyed', vp: 2, repeat: true }] },
  'overwhelming-force': { turnCap: 5, opts: [{ opt: 'unit', label: 'Enemy unit that started on an objective destroyed', vp: 3, repeat: true }] },
  plunder: { opts: [{ opt: 'plundered', label: 'A terrain area plundered', vp: 5 }] },
  'display-of-might': { opts: [
    { opt: 'own', label: 'More units in No Man\'s Land, end of your turn', vp: 2, at: 'own' },
    { opt: 'opp', label: 'More units in No Man\'s Land, end of opponent\'s turn', vp: 5, at: 'opponent' },
  ] },
  outflank: { opts: [
    { opt: 'edge', label: 'A unit within 6" of a battlefield edge, outside your territory', vp: 3, group: 'edge' },
    { opt: 'edges', label: 'Units near two opposite edges', vp: 5, group: 'edge' },
  ] },
  beacon: { opts: [
    { opt: 'dz', label: 'Beacon unit outside your deployment zone', vp: 3, group: 'beacon' },
    { opt: 'terr', label: 'Beacon unit outside your territory', vp: 5, group: 'beacon' },
  ] },
  cleanse: { opts: [
    { opt: 'one', label: 'One objective cleansed', vp: 2, group: 'cleanse' },
    { opt: 'two', label: 'Two or more objectives cleansed', vp: 5, group: 'cleanse' },
  ] },
  'a-grievous-blow': { turnCap: 5, opts: [
    { opt: 'fixed', label: 'Enemy unit (starting strength 13+) destroyed', vp: 4, mode: 'fixed', repeat: true },
    { opt: 'tactical', label: 'Enemy unit (starting strength 13+) destroyed', vp: 5, mode: 'tactical', repeat: true },
  ] },
  'defend-stronghold': { fromRound: 2, opts: [
    { opt: 'home', label: 'You control your home objective', vp: 3 },
    { opt: 'clear', label: 'No enemy units in your deployment zone (extra)', vp: 2 },
  ] },
  'engage-on-all-fronts': { opts: [
    { opt: 'f3', label: 'Presence in three table quarters', vp: 2, mode: 'fixed', group: 'quarters' },
    { opt: 'f4', label: 'Presence in four table quarters', vp: 4, mode: 'fixed', group: 'quarters' },
    { opt: 't3', label: 'Presence in three table quarters', vp: 3, mode: 'tactical', group: 'quarters' },
    { opt: 't4', label: 'Presence in four table quarters', vp: 5, mode: 'tactical', group: 'quarters' },
  ] },
  'secure-no-mans-land': { opts: [{ opt: 'nml', label: 'You control 2+ objectives in No Man\'s Land', vp: 5 }] },
  'forward-position': { opts: [{ opt: 'fwd', label: 'You control the enemy home and/or every expansion objective', vp: 5 }] },
  'centre-ground': { opts: [
    { opt: 'c3', label: 'Your unit within 3" of the centre, no enemy within 3"', vp: 3, group: 'centre' },
    { opt: 'c6', label: 'Your unit within 3" of the centre, no enemy within 6"', vp: 5, group: 'centre' },
  ] },
  assassination: { opts: [
    { opt: 'char', label: 'Enemy CHARACTER destroyed', vp: 3, mode: 'fixed', repeat: true },
    { opt: 'w4', label: 'That CHARACTER had 4+ Wounds (extra)', vp: 1, mode: 'fixed', repeat: true },
    { opt: 'tac', label: 'An enemy CHARACTER destroyed this turn, or all of them', vp: 5, mode: 'tactical' },
  ] },
  'a-tempting-target': { opts: [{ opt: 'target', label: 'You control your tempting target', vp: 5 }] },
  'behind-enemy-lines': { turnCap: 5, opts: [{ opt: 'unit', label: 'Unit wholly in the enemy deployment zone', vp: 3, repeat: true }] },
  'bring-it-down': { turnCap: 5, opts: [
    { opt: 'fixed', label: 'Enemy model with 10+ Wounds destroyed', vp: 4, mode: 'fixed', repeat: true },
    { opt: 'tactical', label: 'Enemy model with 10+ Wounds destroyed', vp: 5, mode: 'tactical', repeat: true },
  ] },
  'burden-of-trust': { turnCap: 5, opts: [{ opt: 'guard', label: 'Objective guarded and controlled', vp: 2, repeat: true }] },
};

export const secondaryOpts = (cardId: string, mode: SecMode): ScoreOpt[] =>
  (SECONDARY_SCORING[cardId]?.opts ?? []).filter((o) => !o.mode || o.mode === mode);

// ---------- primary rows, read from the mission data ----------

export type RowTiming = 'turn' | 'command' | 'end';
export interface PrimaryOpt { opt: string; label: string; vp: number; repeat?: boolean; group?: string }
export interface PrimaryRow { key: string; text: string; timing: RowTiming; opts: PrimaryOpt[] }

const timingOf = (r: ScoringRule, round: number): RowTiming =>
  r.when === 'endOfBattle' ? 'end'
    : r.when === 'endOfYourCommandPhase' ? (round === 5 && r.round5When ? 'turn' : 'command')
      : 'turn';

const perUnit = (r: ScoringRule) => /^per[A-Z]/.test(r.condition);

/** The scoring rows of this player's Primary Mission that can score in `round` (6 = end of battle). */
export function primaryRows(m: Match, p: PlayerIdx, round: number): PrimaryRow[] {
  const mine = m.players[p].disposition, theirs = m.players[p === 0 ? 1 : 0].disposition;
  const pm = primaryFor(mine, theirs);
  if (!pm) return [];
  const rows: PrimaryRow[] = [];
  pm.scoring.forEach((r, i) => {
    const timing = timingOf(r, round);
    if (round === END_OF_BATTLE ? timing !== 'end' : (timing === 'end' || round < r.rounds[0] || round > r.rounds[1])) return;
    const key = `p${i}`;
    let opts: PrimaryOpt[];
    if (r.tiers?.length) {
      opts = r.tiers.map(([min, vp], t) => {
        const next = r.tiers![t + 1]?.[0];
        return { opt: `t${min}`, label: next ? (next - 1 > min ? `${min}-${next - 1}` : `${min}`) : `${min}+`, vp, group: key };
      });
    } else {
      opts = [{ opt: 'base', label: r.text, vp: r.vp, repeat: perUnit(r) || r.when === 'endOfAnyTurn' }];
      if (r.bonus) opts.push({ opt: 'bonus', label: r.bonusText ? `+${r.bonus.vp} ${r.bonusText.replace(/^\+\d+\s*/, '')}` : `+${r.bonus.vp} bonus`, vp: r.bonus.vp, repeat: true });
    }
    rows.push({ key, text: r.text, timing, opts });
  });
  return rows;
}

// ---------- the ledger ----------

const roundBucket = (e: TtEntry) => (e.round >= END_OF_BATTLE ? 'end' : String(e.round));

export interface Tally {
  primary: number;
  secondary: number;
  battleReady: number;
  total: number;
  /** points that scored on the table but are over a limit and do not count */
  ignored: number;
  /** what each entry really adds after the limits */
  counted: Map<number, number>;
  primaryByRound: number[];
  secondaryByRound: number[];
}

/** Totals with the official limits, applied in the order the points were scored. */
export function tally(m: Match, p: PlayerIdx): Tally {
  const caps = MISSIONS.vpCaps;
  const counted = new Map<number, number>();
  const used = { primary: 0, secondary: 0 };
  const perRound = new Map<string, number>();
  const perCard = new Map<string, number>();
  const perTurnCard = new Map<string, number>();
  const byRound = { primary: [0, 0, 0, 0, 0, 0], secondary: [0, 0, 0, 0, 0, 0] };
  let ignored = 0;
  for (const e of m.entries) {
    if (e.p !== p) continue;
    let room = e.vp;
    const bucket = `${e.kind}|${roundBucket(e)}`;
    const total = e.kind === 'primary' ? caps.primaryTotal : caps.secondaryTotal;
    room = Math.min(room, total - used[e.kind]);
    if (e.round < END_OF_BATTLE) room = Math.min(room, (e.kind === 'primary' ? caps.primaryPerRound : caps.secondaryPerRound) - (perRound.get(bucket) ?? 0));
    if (e.kind === 'secondary') {
      const mode = m.players[p].mode;
      if (mode === 'fixed') room = Math.min(room, caps.fixedPerCard - (perCard.get(e.key) ?? 0));
      const tc = SECONDARY_SCORING[e.key]?.turnCap;
      const tk = `${e.round}|${e.turn}|${e.key}`;
      if (tc) room = Math.min(room, tc - (perTurnCard.get(tk) ?? 0));
      perCard.set(e.key, (perCard.get(e.key) ?? 0) + Math.max(0, room));
      perTurnCard.set(tk, (perTurnCard.get(tk) ?? 0) + Math.max(0, room));
    }
    room = Math.max(0, room);
    counted.set(e.id, room);
    ignored += e.vp - room;
    used[e.kind] += room;
    perRound.set(bucket, (perRound.get(bucket) ?? 0) + room);
    byRound[e.kind][Math.min(e.round, END_OF_BATTLE) - 1] += room;
  }
  const battleReady = m.players[p].battleReady ? RULES.battleReadyVp : 0;
  return {
    primary: used.primary, secondary: used.secondary, battleReady,
    total: used.primary + used.secondary + battleReady, ignored, counted,
    primaryByRound: byRound.primary, secondaryByRound: byRound.secondary,
  };
}

/** VP a single fixed card has scored (for its 20VP limit). */
export const cardTotal = (m: Match, p: PlayerIdx, card: string): number => {
  const t = tally(m, p);
  return m.entries.filter((e) => e.p === p && e.kind === 'secondary' && e.key === card).reduce((a, e) => a + (t.counted.get(e.id) ?? 0), 0);
};

export const nameOf = (m: Match, p: PlayerIdx) => m.players[p].name || `Player ${p + 1}`;

/** The official maps of this pairing, one for each deployment, and the one that is played (the first until one is picked). */
export const mapsOf = (m: Match): LayoutDef[] => mapsPerDeployment(m.players[0].disposition, m.players[1].disposition);
export const mapOf = (m: Match): LayoutDef => {
  const maps = mapsOf(m);
  return maps.find((l) => l.id === m.layoutId) ?? maps[0];
};

export const cpOf = (m: Match, p: PlayerIdx) => m.cp[p].gained.reduce((a, b) => a + b, 0) - m.cp[p].spent.reduce((a, b) => a + b, 0);

// ---------- changes (each returns a new match) ----------

const touch = (m: Match): Match => ({ ...m, saved: false, updatedAt: Date.now() });
/** Turning a page changes nothing in the ledger, so a saved game stays saved. */
const turnTo = (m: Match): Match => ({ ...m, updatedAt: Date.now() });

export interface NewEntry { p: PlayerIdx; kind: 'primary' | 'secondary'; key: string; opt: string; group?: string; label: string; vp: number; repeat?: boolean; round?: number }

/** Score a row. An option that is not repeatable is scored once per turn; one of a group replaces the other. */
export function addEntry(m: Match, n: NewEntry): Match {
  const round = n.round ?? m.round;
  const same = (e: TtEntry) => e.p === n.p && e.kind === n.kind && e.key === n.key && e.round === round && e.turn === m.turn;
  let entries = m.entries;
  if (n.group) entries = entries.filter((e) => !(same(e) && e.group === n.group && e.opt !== n.opt));
  if (!n.repeat && entries.some((e) => same(e) && e.opt === n.opt)) return { ...m, entries };
  const e: TtEntry = { id: m.nextId, p: n.p, round, turn: m.turn, kind: n.kind, key: n.key, opt: n.opt, group: n.group, label: n.label, vp: n.vp };
  return touch({ ...m, entries: [...entries, e], nextId: m.nextId + 1 });
}

/** Take back the last point of this option in this turn. */
export function removeLast(m: Match, p: PlayerIdx, kind: 'primary' | 'secondary', key: string, opt: string, round = m.round): Match {
  const i = [...m.entries].map((e, k) => [e, k] as const).reverse().find(([e]) => e.p === p && e.kind === kind && e.key === key && e.opt === opt && e.round === round && e.turn === m.turn)?.[1];
  if (i === undefined) return m;
  return touch({ ...m, entries: m.entries.filter((_, k) => k !== i) });
}

export const removeEntry = (m: Match, id: number): Match => touch({ ...m, entries: m.entries.filter((e) => e.id !== id) });

export function adjustCp(m: Match, p: PlayerIdx, which: 'gained' | 'spent', round: number, delta: number): Match {
  const cp = m.cp.map((c) => ({ gained: [...c.gained], spent: [...c.spent] })) as [TtCp, TtCp];
  cp[p][which][round - 1] = Math.max(0, cp[p][which][round - 1] + delta);
  return touch({ ...m, cp });
}

const shuffled = (a: string[]): string[] => {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
};

const setPlayer = (m: Match, p: PlayerIdx, f: (x: TtPlayer) => TtPlayer): Match => {
  const players = [m.players[0], m.players[1]] as [TtPlayer, TtPlayer];
  players[p] = f(players[p]);
  return touch({ ...m, players });
};

export const patchPlayer = (m: Match, p: PlayerIdx, patch: Partial<TtPlayer>): Match => setPlayer(m, p, (x) => ({ ...x, ...patch }));

/** Draw one tactical card; when the deck is out, the discards are shuffled back. */
export function drawCard(m: Match, p: PlayerIdx): Match {
  return setPlayer(m, p, (x) => {
    if (x.active.length >= 2) return x;
    let deck = x.deck, discarded = x.discarded;
    if (!deck.length) { deck = shuffled(discarded.length ? discarded : MISSIONS.secondaries.map((s) => s.id).filter((id) => !x.active.includes(id))); discarded = []; }
    const [card, ...rest] = deck;
    return card ? { ...x, deck: rest, active: [...x.active, card], discarded } : x;
  });
}

/** Take a card that was picked by hand out of the deck (a card drawn from a real deck). */
export function pickCard(m: Match, p: PlayerIdx, card: string): Match {
  return setPlayer(m, p, (x) => (x.active.includes(card) || x.active.length >= 2 ? x : { ...x, deck: x.deck.filter((c) => c !== card), active: [...x.active, card], discarded: x.discarded.filter((c) => c !== card) }));
}

export function dropCard(m: Match, p: PlayerIdx, card: string): Match {
  return setPlayer(m, p, (x) => ({ ...x, active: x.active.filter((c) => c !== card), deck: x.deck.includes(card) ? x.deck : [...x.deck, card] }));
}

/** The player discards a tactical card (it scored, or they chose to). Command points are theirs to change. */
export function discardCard(m: Match, p: PlayerIdx, card: string): Match {
  return setPlayer(m, p, (x) => ({ ...x, active: x.active.filter((c) => c !== card), discarded: x.discarded.includes(card) ? x.discarded : [...x.discarded, card] }));
}

const blankPlayer = (name: string, faction: string, fixed: [string, string]): TtPlayer => ({
  name, faction, disposition: 'take-and-hold', mode: 'tactical', fixed, battleReady: false,
  deck: shuffled(MISSIONS.secondaries.map((s) => s.id)), active: [], discarded: [],
});

export function newMatch(): Match {
  return {
    v: 1, id: `tt-${Date.now()}`, stage: 'players', round: 1, turn: 0, layoutId: '', attacker: null, first: null,
    players: [blankPlayer('Player 1', 'SM', ['assassination', 'bring-it-down']), blankPlayer('Player 2', 'TYR', ['engage-on-all-fronts', 'a-grievous-blow'])],
    entries: [], cp: [{ gained: [0, 0, 0, 0, 0], spent: [0, 0, 0, 0, 0] }, { gained: [0, 0, 0, 0, 0], spent: [0, 0, 0, 0, 0] }],
    nextId: 1, saved: false, updatedAt: Date.now(),
  };
}

/** The setup is done: Fixed cards are face up, a Tactical player draws their own cards, and round 1 starts. */
export function startBattle(m: Match): Match {
  const deal = (x: TtPlayer): TtPlayer => (x.mode === 'fixed'
    ? { ...x, active: [...x.fixed], deck: [], discarded: [] }
    : { ...x, deck: shuffled(MISSIONS.secondaries.map((s) => s.id)), active: [], discarded: [] });
  const players: [TtPlayer, TtPlayer] = [deal(m.players[0]), deal(m.players[1])];
  return touch({ ...m, players, stage: 'round', round: 1, turn: 0, entries: [], nextId: 1, started: true });
}

/** Has the battle begun (a saved match from before the flag counts by what it holds). */
export const isStarted = (m: Match): boolean => !!m.started || m.entries.length > 0 || m.round > 1 || m.stage === 'result';

/** The player whose turn it is: turn 0 is the one who goes first. */
export const turnPlayer = (m: Match): PlayerIdx => ((m.first ?? 0) === 0) === (m.turn === 0) ? 0 : 1;

/** The next step of the battle: the other player's turn in the same round, and only after both have played the next round (owner, 7 Dec 2026). */
export function nextStep(m: Match): Match {
  if (m.turn === 0 && m.round < END_OF_BATTLE) return turnTo({ ...m, turn: 1 });
  return nextRound(m);
}

/** One step back: the first player's turn of the same round, then the second player's turn of the round before. */
export function prevStep(m: Match): Match {
  if (m.stage !== 'result' && m.turn === 1) return turnTo({ ...m, turn: 0 });
  return prevRound(m);
}

/** Show a player's turn (the tabs of the round page): the same state the Next and Back buttons move. */
export const showPlayer = (m: Match, p: PlayerIdx): Match => turnTo({ ...m, turn: (m.first ?? 0) === p ? 0 : 1 });

const cardsOf = (x: TtPlayer): TtCards => ({ deck: x.deck, active: x.active, discarded: x.discarded });

/** Next battle round (after round 5 the result). The players press their own turns: the sheet only knows rounds.
 *  A Tactical card that scored this round is discarded by itself (owner, 7 Dec 2026); going back brings it back. */
export function nextRound(m: Match): Match {
  if (m.round >= 5) return turnTo({ ...m, stage: 'result', round: END_OF_BATTLE, turn: 0 });
  const cardsAt = { ...m.cardsAt, [m.round]: [cardsOf(m.players[0]), cardsOf(m.players[1])] as [TtCards, TtCards] };
  const done = (x: TtPlayer, p: PlayerIdx) => {
    if (x.mode !== 'tactical') return x;
    const scored = x.active.filter((id) => m.entries.some((e) => e.p === p && e.kind === 'secondary' && e.key === id && e.round === m.round));
    return scored.length ? { ...x, active: x.active.filter((id) => !scored.includes(id)), discarded: [...x.discarded.filter((id) => !scored.includes(id)), ...scored] } : x;
  };
  const players: [TtPlayer, TtPlayer] = [done(m.players[0], 0), done(m.players[1], 1)];
  return turnTo({ ...m, players, cardsAt, round: m.round + 1, turn: 0 });
}

export function prevRound(m: Match): Match {
  if (m.stage === 'result') return turnTo({ ...m, stage: 'round', round: 5, turn: 1 });
  if (m.round <= 1) return m;
  const round = m.round - 1, was = m.cardsAt?.[round];
  const players = was ? [{ ...m.players[0], ...was[0] }, { ...m.players[1], ...was[1] }] as [TtPlayer, TtPlayer] : m.players;
  return turnTo({ ...m, players, round, turn: 1 });
}

export const winner = (m: Match): PlayerIdx | null => {
  const a = tally(m, 0).total, b = tally(m, 1).total;
  return a === b ? null : a > b ? 0 : 1;
};

// ---------- saving ----------

const KEY = 'w40k11-tabletop';

export function loadMatch(): Match | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const m = JSON.parse(raw) as Match;
    if (m?.v !== 1 || !Array.isArray(m.entries) || m.players?.length !== 2) return null;
    // the map and the Secondary Missions had pages of their own until December 2026
    return ['map', 'secondaries'].includes(m.stage) ? { ...m, stage: 'mission' } : m;
  } catch { return null; }
}

export function saveMatch(m: Match | null) {
  try { if (m) localStorage.setItem(KEY, JSON.stringify(m)); else localStorage.removeItem(KEY); } catch { /* storage full or blocked: the match stays on screen */ }
}
