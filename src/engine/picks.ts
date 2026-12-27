// Questions to a person. Every one goes through openQuestion, so none hides another: it opens now, or after the question
// or the attack that is open (afterReaction in game.ts). "Select one enemy unit …" is askPick: a person picks, a bot (or
// a person with nothing to choose from) gets the first ids.
import { dist } from './geometry';
import { alive, log, phaseKey, playsItself, unitById } from './state';
import type { GameState, Pt, UnitState, Window } from './types';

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

/** The answer to a question about a point of the table. */
export const pointOf = (id: string): Pt => { const [x, y] = id.split(',').map(Number); return { x, y }; };
/** What a terrain area is called while a question about some of them is open, in the sheet and on the map. */
export const areaLetter = (ids: string[], id: string) => String.fromCharCode(65 + ids.indexOf(id));

/** Ask for up to `n` (1) of `ids`, the best first. `optional`: the rule says "you can" or "up to". */
export function askPick(s: GameState, w: Pick) {
  const n = w.n ?? 1;
  if (!w.ids.length) return;
  if (playsItself(s, w.player) || (!w.optional && w.of !== 'point' && w.ids.length <= n)) ruleOf(w).picked(s, w.ids.slice(0, n), w);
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
  const picked = (ids ?? []).filter((id) => w.of === 'point' || w.ids.includes(id)).slice(0, w.n ?? 1);
  if (w.exact ? picked.length < w.n! : !picked.length && !w.optional) return; // the rule must be followed: the question stays
  s.window = null;
  if (!picked.length) return;
  const at = phaseKey(s);
  s.picked = [...(s.picked ?? []).filter((x) => x.at === at), { at, q: w, ids: picked }];
  ruleOf(w).picked(s, picked, w);
}

/** "Select one objective": this unit's own until the end of the battle (Vulkan He'stan, the Norn Emissary; condition onSeekerObjective). */
export function askSeek(s: GameState, u: UnitState, rule: string) {
  const at = alive(u)[0] ?? { x: 0, y: 0 };
  const near = [...s.objectives].sort((a, b) => Number(a.type === 'home') - Number(b.type === 'home') || dist(a, at) - dist(b, at));
  askPick(s, { rule, key: 'seek', player: u.owner, by: u.id, text: `The objective ${u.name} fights for until the end of the battle`, of: 'objective', ids: near.map((o) => o.id) });
}
onPick('seek', (s, [id], { rule, by }) => {
  const u = unitById(s, by!);
  u.seekerObjective = id;
  log(s, `${rule}: ${u.name} picks objective ${s.objectives.findIndex((o) => o.id === id) + 1}`, 'info', u.owner);
});
