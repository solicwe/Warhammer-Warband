// What a rule that was used on a unit gives it for a while (a Stratagem, an ability, an Order, a mark of the other side), whoever plays it.
import { boardUnits, centreOf, phaseKey, skillStyle } from '../../engine/state';
import type { BuffKind, FxEvent, GameState, PlayerId, UnitState } from '../../engine/types';
import { cond, type Effect } from '../../rules-engine/effects';
import { fxTags } from '../battle/shared';
import type { ActiveFx } from '../BattleFx';
import { titleCase } from '../library';

export interface Status {
  name: string;
  /** in words, a gain or a loss of each of its numbers */
  gives: string[];
  by: PlayerId;
  /** it makes the unit harder to hurt */
  shield: boolean;
  turn: number;
  /** for a time that ends; what holds all battle long, or only once, is no sign on the map */
  lasts: boolean;
}

const SHIELDS = new Set<BuffKind>(['smoke', 'cover', 'fnp4', 'fnp5', 'fnp6', 'enemyHit-1', 'enemyWound-1', 'enemyAp-1']);
/** A rule's name as it is shown: no capitals, nothing about how often or whose. */
const nameOf = (label: string) => { const name = label.replace(/\s*\((?:Once|Aura|Psychic)[^)]*\)/gi, ''); return name === name.toUpperCase() ? titleCase(name) : name; };

const OF_ATTACK = /target|weapon|model|range|any|attack|closest|armed/i; // conditions nobody can answer before there is an attack
/** What an effect given to the unit does for it now: nothing while a condition about the unit itself does not hold. */
export const tagsNow = (s: GameState, u: UnitState, e: Effect) => ((e.if ?? []).every((c) => OF_ATTACK.test(c) || cond(c, { s, A: u, holder: u })) ? fxTags(e) : []);

export function statusesOf(s: GameState, u: UnitState): Status[] {
  const out = new Map<string, Status>();
  const add = (label: string, x: Omit<Status, 'name'>) => {
    const name = nameOf(label), had = out.get(name);
    out.set(name, had ? { ...had, ...x, gives: [...new Set([...had.gives, ...x.gives])], shield: had.shield || x.shield, lasts: had.lasts || x.lasts } : { name, ...x });
  };
  for (const x of u.activeStrats ?? []) if (x.phaseKey === phaseKey(s)) add(x.name, { gives: [], by: u.owner, shield: false, turn: s.turn, lasts: false });
  for (const b of u.buffs) if (b.label) add(b.label, { gives: b.kind === 'smoke' ? ['In cover'] : [], by: u.owner, shield: SHIELDS.has(b.kind), turn: s.turn, lasts: b.until !== 'battle' });
  for (const t of u.timed ?? []) {
    const { defend, stealth, loneOperative } = t.e;
    add(t.label, { gives: tagsNow(s, u, t.e).map(([text]) => text), by: t.by, shield: !!(defend || stealth || loneOperative), turn: t.turn, lasts: t.until !== 'battle' });
  }
  return [...out.values()];
}

export type Held = Map<string, Map<string, number>>;
/** Which statuses every unit has, and since which turn. */
export const heldBy = (s: GameState): Held => new Map(boardUnits(s).map((u) => [u.id, new Map(statusesOf(s, u).map((x) => [x.name, x.turn]))]));

let made = 0; // events made here count down, those of the engine count up
const MOST = 3; // units that show one and the same rule at once: an army-wide one would cover the map with words

/** The events to draw, with one for every status given since `had`. The engine reports only the ones a hero uses: these get the words. */
export function withStatuses(had: Held, s: GameState, fresh: FxEvent[]): Omit<ActiveFx, 't0'>[] {
  const out: Omit<ActiveFx, 't0'>[] = fresh.map((e) => ({ e: e.kind === 'skill' ? { ...e, name: nameOf(e.name) } : e })), units = boardUnits(s), shown = new Map<string, number>();
  for (const u of units) for (const x of statusesOf(s, u)) {
    if (x.turn !== s.turn || had.get(u.id)?.get(x.name) === x.turn || fresh.some((e) => e.kind === 'ritual' && nameOf(e.name) === x.name)) continue;
    const gives = x.gives.slice(0, 3).join(', '), told = out.find(({ e }) => e.kind === 'skill' && e.unitId === u.id && e.name === x.name);
    if (told) { told.gives = gives; continue; }
    const n = (shown.get(x.name) ?? 0) + 1;
    shown.set(x.name, n);
    if (n > MOST) continue;
    const giver = x.by === u.owner ? u : units.find((o) => o.owner === x.by) ?? u;
    out.push({ gives, e: { seq: --made, kind: 'skill', unitId: u.id, owner: x.by, at: centreOf(u), name: x.name, who: u.name, style: skillStyle(giver, x.name, x.shield), epic: false } });
  }
  return out;
}
