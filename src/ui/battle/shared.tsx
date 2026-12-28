import { KEYS, readText } from '../../services/storage';
import { type ShootMode } from '../../engine/attack';
import { askedActs, type ManualAct, type Trigger } from '../../rules-engine/activations';
import type { Effect, Reroll } from '../../rules-engine/effects';
import { isBot } from '../../ai/botStrats';
import { RITUALS } from '../../factions/rituals';
import { autoPileMove, consolidateEligible, consolidateMode, endConsolidateStep, endPileInStep, pileInEligible } from '../../engine/game';
import { alive, boardUnits } from '../../engine/state';
import type { GameState, PlayerId, Pt, UnitState } from '../../engine/types';
import { type Paths } from '../board/paths';

export const RITUAL_NAMES = new Set(RITUALS.map((r) => r.name));

/** The Ritual being chosen: sorcerer model, Ritual, target unit. */
export interface RitPick { model?: string; ritual?: string; target?: string }

export type FxLevel = 'full' | 'short' | 'off';
export const loadFxLevel = (): FxLevel => { const v = readText(KEYS.fx); return v === 'short' || v === 'off' ? v : 'full'; };

export type Mode =
  | { k: 'place'; unitId: string; how: 'deploy' | 'infiltrate' | 'ingress' | 'deepStrike' | 'disembark'; rapid?: boolean | 'free'; transportId?: string }
  | { k: 'move'; unitId: string; kind: 'normal' | 'advance' | 'fallback' | 'scout' | 'extra' | 'surge'; fly: boolean }
  /** `chosen`: the player has picked or put off a target, so the best one is not offered again */
  | { k: 'shoot'; unitId: string; smode: ShootMode; target: string | null; useCQ: boolean; profile: Record<string, number>; overwatch?: boolean; skip?: string[]; chosen?: boolean }
  | { k: 'charge'; unitId: string; targets: string[]; fly?: boolean; heroic?: 'leap' | 'fray'; chosen?: boolean }
  | { k: 'pile'; unitId: string; kind: 'pileIn' | 'consolidate'; overrun?: boolean }
  | { k: 'fight'; unitId: string; target: string | null; /** the melee weapon of each kind of model */ arms?: Record<string, string>; /** the CHARACTER model of an Epic Challenge */ epic?: string; profile?: Record<string, number>; split?: boolean; chosen?: boolean }
  | { k: 'explosives'; unitId: string; target: string | null }
  /** `at`: where the marker would stand; nothing is done until the main button */
  | { k: 'deathstrike-target'; unitId: string; at: Pt };

/** The abilities each panel lists, by the moment they are for. The others are asked about at their moment (`ACTS_AT`) or happen by themselves. */
export const PRESSED: Record<'command' | 'movement' | 'shooting' | 'firing' | 'charge' | 'fightStart' | 'striking', Trigger[]> = {
  command: ['command', 'anyCommand', 'battleStart', 'opponentTurnEnd', 'anyPhase'],
  movement: ['movement', 'endOfNormalMove', 'anyPhase'],
  shooting: ['shooting', 'afterShootingButton', 'anyPhase'],
  firing: ['selectedToShoot', 'shooting', 'anyPhase'],
  charge: ['charge', 'anyPhase'],
  fightStart: ['fightStartButton', 'anyPhase'],
  striking: ['selectedToFight'],
};

/** The step before the fights (pile in) or after them (consolidate): which units can still move, and whether it goes on by itself (the bot's
 *  side, or nobody left to move and no ability of the start of the phase to press). */
export function pileNow(s: GameState) {
  const step = s.phase === 'fight' ? s.fight?.step : undefined;
  if (step !== 'pileIn' && step !== 'consolidate') return null;
  const kind = step, p = s.fight!.stepPlayer, bot = isBot(s, p), end = kind === 'pileIn' ? endPileInStep : endConsolidateStep;
  const left = (st: GameState) => boardUnits(st, p).filter((u) => !st.fight!.movedThisStep.includes(u.id)
    && (kind === 'pileIn' ? pileInEligible(st, u) : consolidateEligible(st, u) && !!consolidateMode(st, u).mode));
  const all = (st: GameState) => { for (const u of left(st)) autoPileMove(st, u, kind); end(st); };
  const ready = left(s), first = kind === 'pileIn' && !bot ? askedActs(s, p, 'enemyFightStart').map((m) => m.def) : [];
  return { kind, ready, first, all, end, byItself: bot ? all : !ready.length && !(p === s.active && first.length) ? end : null };
}

export const abilitiesLeft = (n: number) => n > 0 && `${n} ${n === 1 ? 'ability' : 'abilities'} left`;

/** An ability's name without its "(Once per battle, per unit)". */
export const shortName = (n: string) => n.replace(/\s*\((?:once|psychic|psyker|first|aura)[^)]*\)\s*$/i, '');
const together = <T,>(xs: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]); return [...m]; };
/** A list of abilities as the rows show it: one entry an ability, with the options each unit that has it can press now. A detachment rule
 *  with one button goes by the name on the button ("Seductive Gambit: ..."), not by the detachment's. */
export function actGroups(list: ManualAct[]) {
  const each = together(list, (m) => `${m.def.holder.id}|${m.def.name}`).map(([, opts]) => opts);
  return together(each, (opts) => [opts[0].def.name, ...opts.map((m) => m.label)].join('|')).map(([key, units]) => {
    const [{ def, label }] = units[0], [first, rest] = label.split(': ');
    return { key, units, title: units[0].length === 1 && /#d\d+$/.test(def.key) && rest && !first.includes(def.name) ? first : shortName(def.name) };
  });
}
/** What one press does, by name: "Da Jump", or the option of an ability that offers several. */
export const actName = (list: ManualAct[], m: ManualAct) => {
  const own = actGroups(list.filter((x) => x.def.holder.id === m.def.holder.id && x.def.name === m.def.name))[0];
  return own && own.units[0].length === 1 ? own.title : optionName(m.label);
};
export const optionName = (label: string) => (label.split(':')[0] || label).replace(/\s*\(.*\)\s*$/, '').trim();
export const actNames = (list: ManualAct[]) => [...new Set(actGroups(list).map((g) => g.title))];

export const phaseName = (phase: string) => phase[0].toUpperCase() + phase.slice(1);

export const startPaths = (u: UnitState): Paths => new Map(alive(u).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x, y: m.y }]]));
export const placePaths = (pos: Map<string, Pt>): Paths => new Map([...pos].map(([id, p]) => [id, [p]]));
export const lastPos = (d: Paths): Map<string, Pt> => new Map([...d].map(([id, p]) => [id, p[p.length - 1]]));
export const mergePaths = (base: Paths, add: Paths): Paths => { const o = new Map(base); for (const [k, v] of add) o.set(k, v); return o; };
export const pName = (s: GameState, p: PlayerId) => {
  const pl = s.players[p];
  if (!pl) return p === 0 ? 'Side 1' : 'Side 2';
  if (pl.listName && pl.listName.trim()) return pl.listName;
  if (pl.name && !/^Player [12]$/i.test(pl.name) && !/^(Red|Blue) Bot$/i.test(pl.name)) return pl.name.replace(/ \(Bot\)$/, '').replace(/ Bot$/, '');
  return pl.factionName || (p === 0 ? 'Side 1' : 'Side 2');
};
export const sg = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);
const REROLLS: Record<Reroll, string> = {
  hits1: 'Hit rolls of 1', hits: 'Hit rolls', wounds1: 'Wound rolls of 1', wounds12: 'Wound rolls of 1 and 2', wounds: 'Wound rolls', damage: 'Damage rolls', damageOne: 'one Damage roll', damage1: 'Damage rolls of 1',
};
/** What an effect does to a unit, in a few words each, and whether it helps that unit. */
export function fxTags(e: Effect): [string, boolean][] {
  const out: [string, boolean][] = [], against = (x?: 'melee' | 'ranged') => (x === 'melee' ? ' in melee' : x === 'ranged' ? ' at range' : ''), how = against(e.attack);
  const add = (v: number | undefined, what: string, up = true) => { if (v) out.push([`${sg(v)}${what[0] === '"' ? '' : ' '}${what}`, v > 0 === up]); }, say = (text: string, good = true) => out.push([text, good]);
  add(e.hit, `to hit${how}`); add(e.wound, `to wound${how}`); add(e.ap, `AP${how}`); add(e.strength, `Strength${how}`); add(e.attacks, `Attacks${how}`); add(e.damage, `Damage${how}`);
  add(e.skill, `${e.attack ? '' : 'Weapon and '}${e.attack === 'melee' ? 'Weapon' : 'Ballistic'} Skill`); add(e.rangeBonus, '" Range'); add(e.detection, '" detection range', false);
  add(e.move, '" Move'); add(e.ld, 'Leadership'); add(e.oc, 'OC'); add(e.toughness, 'Toughness'); add(e.chargeBonus, 'to charge');
  for (const r of [e.reroll ?? []].flat()) out.push([`Re-roll ${REROLLS[r]}${how}`, true]);
  for (const a of e.abilities ?? []) if (a !== 'psychic') { const [name, foe] = a.toUpperCase().split(': '); out.push([`[${name}]${how}${foe ? ` against ${foe}` : ''}`, true]); }
  const d = e.defend;
  if (d) {
    const on = against(d.vs), tell = (text: string, good = true) => out.push([text + on, good]);
    add(d.hit, `to be hit${on}`, false); add(d.wound, `to be wounded${on}`, false); add(d.save, `to its saves${on}`);
    if (d.woundIfStronger) tell(`${sg(d.woundIfStronger)} to be wounded if S is above T`);
    if (d.ap) tell(`${sg(-d.ap)} AP of attacks on it`, d.ap > 0);
    if (d.damage) tell('−1 Damage taken');
    if (d.halveDamage) tell('Damage taken halved');
    if (d.inv) tell(`${d.inv}+ invulnerable save`);
    if (d.fnp) tell(`Feel No Pain ${d.fnp}+`);
    if (d.cover) tell('In cover');
  }
  const i = e.incoming; // a mark: what attacks against it have
  if (i) for (const [text] of fxTags({ attack: i.attack, hit: i.hit, wound: i.wound, ap: i.ap, strength: i.strength, damage: i.damage, reroll: i.reroll, abilities: i.abilities, critHitOn: i.critHitOn })) say(`${text} against it`, false);
  if (i?.noCover) say('No cover', false);
  if (e.fightsFirst) say('Fights First');
  if (e.stealth) say('Stealth');
  if (e.loneOperative) say('Lone Operative');
  if (e.targetableWithin) say(`No target beyond ${e.targetableWithin}"`);
  if (e.deepStrike) say('Deep Strike');
  if (e.throughTerrain) say('Moves through terrain');
  for (const [after, words] of [['AfterAdvance', 'Advances'], ['AfterFallBack', 'Falls Back']] as const) {
    const can = (['shoot', 'charge'] as const).filter((x) => e.eligible?.includes(`${x}${after}`));
    if (can.length) say(`Can ${can.join(' and ')} after it ${words}`);
  }
  if (e.advanceFixed) say(`Advances ${e.advanceFixed}"`);
  if (e.rerollAdvance) say('Re-roll Advance rolls');
  if (e.rerollCharge) say('Re-roll Charge rolls');
  if (e.attacksTo) say(`${e.attacksTo} Attacks${how}`);
  if (e.ignoreMods || e.ignoreHitMods) say(`Ignores modifiers${e.ignoreMods ? '' : ' to hit'}`);
  if (e.chargedMinus) say(`${sg(-e.chargedMinus)} to charge it`);
  if (e.noOverwatch) say('No Fire Overwatch', false);
  if (e.forceDesperate) say('Desperate Escape when it Falls Back', false);
  if (e.mustStay) say('Must Remain Stationary', false);
  if (e.grounded) say('Cannot fly', false);
  if (e.fightOnDeath) say(`Fights when destroyed ${e.fightOnDeath}+`);
  if (e.pileIn) say(`Pile-in ${e.pileIn}"`);
  if (e.critHitOn) say(`Critical Hits on ${e.critHitOn}+`);
  return out;
}
export const PACT_BONUSES = 'Pact bonuses: 1+ re-roll Hit 1s, 3+ re-roll Wound 1s, 5+ [LETHAL HITS] + [SUSTAINED HITS 1] in melee, 7+ Critical Hits on 5+';
