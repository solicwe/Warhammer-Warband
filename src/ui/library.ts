// The player's army lists, kept in this browser: any number of them, each with its own id. The home screen lists
// them; a battle picks one for each side.
import { newUid } from '../engine/army';
import { phaseKey } from '../engine/state';
import { KEYS, readJSON, writeJSON } from '../services/storage';
import type { ArmyList, BotLevel, GameState, PlayerId } from '../engine/types';

export type Army = ArmyList & { id: string; updatedAt?: number };

/** A keyword as a name: "BLOOD ANGELS" is "Blood Angels". */
export const titleCase = (k: string) => k.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

const withId = (l: ArmyList): Army => ({ ...l, id: l.id ?? newUid('a'), updatedAt: l.updatedAt ?? Date.now() });
const valid = (l: unknown): l is ArmyList => !!l && typeof l === 'object' && Array.isArray((l as ArmyList).units) && typeof (l as ArmyList).factionId === 'string';

/** The saved armies; the first time, the two lists of the old two-player screen move in. */
export function loadArmies(): Army[] {
  try {
    const v = readJSON<unknown>(KEYS.armies);
    // the ready-made "(Quick)" lists are gone from the app
    if (Array.isArray(v)) return v.filter(valid).filter((a) => !/\(Quick\)$/.test(a.name ?? '')).map(withId);
  } catch { /* fall through */ }
  let start: ArmyList[] = [];
  try {
    const old = readJSON<unknown>(KEYS.oldPair);
    if (Array.isArray(old) && old.every(valid)) start = old;
  } catch { /* start empty */ }
  return start.map((l) => withId(structuredClone(l)));
}

export function saveArmies(armies: Army[]) {
  writeJSON(KEYS.armies, armies);
}

/** A side's army in a battle: one of the player's own, or the ready-made one of a faction (by the faction's id). */
export type ArmyRef = { kind: 'list' | 'ready'; id: string };
export type BattleMode = 'bot' | 'hotseat' | 'botbot';
export interface BattlePrefs {
  mode: BattleMode;
  sides: [ArmyRef, ArmyRef];
  names: [string, string];
  secMode: 'none' | 'tactical' | 'fixed';
  layoutPick: string;
  /** how hard the bot plays */
  level: BotLevel;
  /** battle rounds: the full 5, or a short game of 3 */
  rounds: 3 | 5;
}

export function loadBattlePrefs(armies: Army[]): BattlePrefs {
  const own = (i: number): ArmyRef | null => (armies[i] ? { kind: 'list', id: armies[i].id } : null);
  const base: BattlePrefs = {
    mode: 'bot', names: ['Player 1', 'Player 2'], layoutPick: '',
    // a side without an army of its own takes a ready-made one, so a battle can always start
    sides: [own(0) ?? { kind: 'ready', id: 'SM' }, own(1) ?? { kind: 'ready', id: armies[0]?.factionId === 'ORK' ? 'SM' : 'ORK' }],
    // who has no army yet is new here: a short battle against an easy bot, with the Primary Mission only
    ...(armies.length ? { secMode: 'tactical', level: 'hard', rounds: 5 } : { secMode: 'none', level: 'easy', rounds: 3 }),
  };
  try {
    const v = readJSON<Partial<BattlePrefs>>(KEYS.battlePrefs);
    if (!v) return base;
    const ok = (r?: ArmyRef): r is ArmyRef => !!r && (r.kind === 'ready' || armies.some((a) => a.id === r.id));
    return {
      ...base, ...v,
      sides: [ok(v.sides?.[0]) ? v.sides![0] : base.sides[0], ok(v.sides?.[1]) ? v.sides![1] : base.sides[1]],
      names: Array.isArray(v.names) && v.names.length === 2 ? v.names as [string, string] : base.names,
      level: ['easy', 'normal', 'hard', 'expert'].includes(v.level as string) ? v.level as BotLevel : base.level,
      rounds: v.rounds === 3 ? 3 : 5,
    };
  } catch { return base; }
}

export function saveBattlePrefs(p: BattlePrefs) {
  writeJSON(KEYS.battlePrefs, p);
}

/** Idle ends: the bots are the ones from before it, and a person's units are no longer set up for them. */
export function endIdle(s: GameState) {
  if (!s.idleBots) return;
  s.bots = s.idleBots;
  delete s.idleBots;
  const bots = s.bots ?? [];
  if (s.autoDeploy) s.autoDeploy = s.autoDeploy.filter((p) => bots.includes(p));
  if (s.deployAllOnField) s.deployAllOnField = s.deployAllOnField.filter((p) => bots.includes(p));
}

/** Every player who is not a bot plays with automatic rules: they only move and pick shooting targets. */
export function withAutoRules(s: GameState): GameState {
  // Idle does not outlive leaving the battle: a person who left and comes back plays their own side again (owner,
  // 7 Dec 2026: "I played, left, pressed Continue and it was bot against bot")
  endIdle(s);
  if (!s.autoRules) s.autoRules = ([0, 1] as PlayerId[]).filter((p) => !(s.bots ?? []).includes(p));
  // people make every choice themselves (stratagem prompts, reactions, Rituals, Blessings); bots make their own
  s.decides = ([0, 1] as PlayerId[]).filter((p) => !(s.bots ?? []).includes(p));
  // battles saved before faction fixes still carry army rules that are not theirs
  if (['pickUnit', 'conqueror'].includes(s.window?.kind as string)) s.window = null; // questions the game no longer asks this way
  if (s.window?.kind === 'discardCards' && !s.window.score) { // saved before 28 Dec 2026: everything had scored
    s.window.score = [];
    s.ending = 'turn';
    s.reactDone = ['turnOver', 'primary', 'cards0', 'cards1'].map((x) => `${phaseKey(s)}:${x}`);
  }
  for (const P of s.players) {
    const cleanName = (r: unknown) => (typeof r === 'string' ? r : (r as any)?.name)?.trim();
    if (P.factionId === 'TS') P.armyRules = P.armyRules.filter((r) => cleanName(r) !== 'Dark Pacts');
    if (P.factionId === 'CD') P.armyRules = P.armyRules.filter((r) => cleanName(r) !== 'Dark Pacts');
    if (P.factionId === 'DRU') P.armyRules = P.armyRules.filter((r) => { const n = cleanName(r); return n !== 'Battle Focus' && n !== 'Disparate Paths'; });
    if (P.factionId === 'GC') P.armyRules = P.armyRules.filter((r) => { const n = cleanName(r); return n !== 'Synapse' && n !== 'Shadow in the Warp'; });
  }
  return s;
}
