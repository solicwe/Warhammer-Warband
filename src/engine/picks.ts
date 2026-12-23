// Questions to a person. Every one goes through openQuestion, so none hides another: it opens now, or after the question
// or the attack that is open (afterReaction in game.ts). "Select one enemy unit …" is askPick: a person picks, a bot (or
// a person with nothing to choose from) gets the first ids.
import { phaseKey, playsItself, unitById } from './state';
import type { GameState, Window } from './types';

export type Pick = Omit<Extract<Window, { kind: 'pick' }>, 'kind'>;
interface PickRule {
  /** what happens with the ids picked */
  picked: (s: GameState, ids: string[], w: Pick) => void;
  /** the ids that can still be picked when the question had to wait (default: units not destroyed) */
  still?: (s: GameState, w: Pick) => string[];
}

const rules = new Map<string, PickRule>();
export const onPick = (rule: string, picked: PickRule['picked'], still?: PickRule['still']) => { rules.set(rule, { picked, still }); };
/** `act`: an ability of data/abilities; `acts`: actions of a rule; else `key`, or the rule's own name. */
const ruleOf = (w: Pick) => rules.get(w.act ? 'act' : w.acts ? 'acts' : w.key ?? w.rule)!;

/** Opens a question, or lets it wait for the one that is open. True: it is on screen now. */
export function openQuestion(s: GameState, w: Window): boolean {
  if (!s.window && !s.attack) { s.window = w; return true; }
  (s.reactQueue ??= []).push({ ask: w });
  return false;
}

/** Ask for up to `n` (1) of `ids`, the best first. `optional`: the rule says "you can" or "up to". */
export function askPick(s: GameState, w: Pick) {
  const n = w.n ?? 1;
  if (!w.ids.length) return;
  if (playsItself(s, w.player) || (!w.optional && w.ids.length <= n)) ruleOf(w).picked(s, w.ids.slice(0, n), w);
  else openQuestion(s, { kind: 'pick', ...w });
}

/** A pick that waited: what can no longer be picked is left out. */
export function askPickAgain(s: GameState, w: Pick) {
  const still = ruleOf(w).still?.(s, w) ?? (w.of === 'unit' ? w.ids.filter((id) => unitById(s, id).status !== 'destroyed') : w.ids);
  askPick(s, { ...w, ids: w.ids.filter((id) => still.includes(id)) });
}

/** The person's answer (null: none). */
export function takePick(s: GameState, ids: string[] | null) {
  const w = s.window;
  if (w?.kind !== 'pick') return;
  const picked = (ids ?? []).filter((id) => w.ids.includes(id)).slice(0, w.n ?? 1);
  if (!picked.length && !w.optional) return; // the rule must be followed: the question stays
  s.window = null;
  if (!picked.length) return;
  const at = phaseKey(s);
  s.picked = [...(s.picked ?? []).filter((x) => x.at === at), { at, q: w, ids: picked }];
  ruleOf(w).picked(s, picked, w);
}
