// What the map says of a unit and of an objective, in words. Labels.tsx decides where the words stand and how they look.
import { MISSIONS, primaryById, RULES } from '../../engine/config';
import { markRuleName } from '../../engine/game';
import { doneNow, markedObjectives } from '../../engine/missions';
import type { SecondaryGoal } from '../../engine/secondaries';
import { alive, boardUnits, other, phaseKey } from '../../engine/state';
import { plural } from '../../engine/text';
import type { GameState, ObjectiveState, OperationMarker, PlayerId, UnitState } from '../../engine/types';
import { coveredAllRound, getUnitLoneOpRange, hiddenBeyond, isHidden } from '../../engine/visibility';
import { effectsFor, isRiled, unitFlags } from '../../rules-engine/effects';
import { fxTags, RITUAL_NAMES } from '../battle/shared';
import type { IconName } from '../icons/Icon';
import { titleCase } from '../library';
import { standsOn } from './armyGround';
import { statusesOf, tagsNow } from './statuses';

export type Tone = 'bad' | 'warn' | 'good' | 'gold';
export interface Fact { text: string; tone?: Tone }

const passengers = (s: GameState, u: UnitState) => (u.transport ? s.units.filter((x) => x.embarkedIn === u.id && x.status === 'embarked') : []);
const allHidden = (s: GameState, u: UnitState) => alive(u).every((m) => isHidden(s, u, m));

/** What the player's cards tell apart on the map: one that names every objective, every enemy unit or half of the terrain marks none of them. */
export const telling = (s: GameState, viewer: PlayerId, goals: SecondaryGoal[]): SecondaryGoal[] => {
  const foes = boardUnits(s, other(viewer));
  return goals.map((g) => ({ ...g, areas: g.areas.length < 5 ? g.areas : [], objectives: g.objectives.length < s.objectives.length ? g.objectives : [], units: foes.length > 1 && foes.every((u) => g.units.includes(u.id)) ? [] : g.units }));
};

/** The few things worth knowing of a unit when the whole table is in view, each as one small sign, the most pressing first. */
export interface Sign { icon: IconName; n?: number; tone?: Tone; /** the arrow points up */ up?: boolean }
export function signsOf(s: GameState, u: UnitState, goals: SecondaryGoal[] = []): Sign[] {
  const inside = passengers(s, u), given = statusesOf(s, u).filter((x) => x.lasts), own = given.filter((x) => x.by === u.owner), out: (Sign | false)[] = [
    u.battleShocked && { icon: 'shocked', tone: 'warn' },
    s.players[other(u.owner)].oathTarget === u.id && { icon: 'aim', tone: 'warn' },
    s.players[other(u.owner)].mission.condemned.includes(u.id) && { icon: 'skull', tone: 'warn' },
    goals.some((g) => g.units.includes(u.id)) && { icon: 'mission', tone: 'gold' },
    s.pendingActions.some((a) => a.unitId === u.id) && { icon: 'flag' },
    // a rule that was used on it: the other side's makes it weaker, its own harder to hurt or stronger
    given.length > own.length && { icon: 'down', tone: 'warn' },
    own.some((x) => x.shield) && { icon: 'defence', tone: 'good' },
    own.some((x) => !x.shield) && { icon: 'down', tone: 'good', up: true },
    // by a rule of its own: after a Waaagh! every unit is
    s.players[u.owner].riledUntilTurn < s.turn && isRiled(s, u) && { icon: 'waaagh', tone: 'good' },
    inside.length > 0 && { icon: 'transport', n: inside.reduce((n, x) => n + alive(x).length, 0) },
    (allHidden(s, u) || getUnitLoneOpRange(s, u) !== null) && { icon: 'hidden' },
  ];
  return out.filter((x): x is Sign => !!x).slice(0, 2);
}

/** What changes the unit's numbers now: its own effects and the auras it stands in, a gain green, a loss red. */
function boosts(s: GameState, u: UnitState): Fact[] {
  const riled = isRiled(s, u) ? [['Riled up', true]] as [string, boolean][] : [];
  const auras = effectsFor(s, u).filter((a) => a.from && a.holder.id !== u.id && !a.e.if?.length).flatMap((a) => fxTags(a.e));
  const own = [...(s.players[u.owner].favoured === u.id ? [['Favoured, re-rolls Wounds', true]] as [string, boolean][] : []), ...(u.timed ?? []).flatMap((t) => tagsNow(s, u, t.e))];
  return [...new Map([...riled, ...own, ...auras].map(([text, good]) => [text, { text, tone: good ? 'good' : 'bad' } as Fact])).values()];
}

/** What the ground a unit stands on does for it. */
export function placeFacts(s: GameState, u: UnitState): Fact[] {
  const out: Fact[] = [], lone = getUnitLoneOpRange(s, u), hidden = allHidden(s, u), ground = standsOn(s, u);
  if (u.core.stealth || unitFlags(s, u).stealth) out.push({ text: 'Stealth' });
  else if (coveredAllRound(s, u)) out.push({ text: 'In cover' });
  if (hidden) out.push({ text: `Hidden beyond ${hiddenBeyond(s, u)}"` });
  else if (lone !== null) out.push({ text: `Lone Operative ${lone}"` });
  if (ground) out.push({ text: ground.name, tone: ground.p === u.owner ? undefined : 'bad' });
  return out;
}

/** Everything the state says of a unit, the most pressing first. */
export function unitFacts(s: GameState, u: UnitState, goals: SecondaryGoal[] = []): Fact[] {
  const out: Fact[] = [], say = (text: string, tone?: Tone) => { if (!out.some((f) => f.text === text)) out.push({ text, tone }); };
  const foe = other(u.owner), inside = passengers(s, u);
  if (u.battleShocked) say('Battle-shocked', 'warn');
  if (s.players[foe].oathTarget === u.id) say(markRuleName(s, foe) ?? 'Marked', 'warn');
  if (s.players[foe].mission.condemned.includes(u.id)) say('Condemned', 'warn');
  for (const g of goals) if (g.units.includes(u.id)) say(g.name, 'gold');
  for (const a of s.pendingActions) if (a.unitId === u.id) say(`Action: ${MISSIONS.actions[a.action].name}`);
  if (inside.length) say(`${plural(inside.length, 'unit')} inside`);
  for (const f of placeFacts(s, u)) say(f.text, f.tone);
  if (s.phase === 'shooting') {
    for (const x of s.ftggPairs ?? []) {
      if (x.turn !== s.turn || x.phase !== s.phase) continue;
      if (x.spottedId === u.id) say('Spotted', 'warn');
      if (x.observerId === u.id) say('Observer');
      if (x.guidedId === u.id) say('Guided', 'good');
    }
  }
  const cards = new Set([...s.players.flatMap((P) => P.detachments.flatMap((d) => d.stratagems)), ...RULES.coreStratagems].map((c) => c.name));
  const names = [...u.buffs.map((b) => b.label), ...(u.timed ?? []).map((t) => t.label), ...(u.activeStrats ?? []).filter((x) => x.phaseKey === phaseKey(s)).map((x) => x.name)];
  for (const t of u.timed ?? []) { if (t.mark && RITUAL_NAMES.has(t.mark)) say(t.mark); if (t.label.startsWith('Order: ')) say(t.label); }
  for (const n of names) if (n && cards.has(n)) say(titleCase(n));
  return [...out, ...boosts(s, u)];
}

/** What is known of an objective beside who holds it. */
export function objectiveFacts(s: GameState, o: ObjectiveState, goals: SecondaryGoal[] = []): Fact[] {
  const out: Fact[] = [], P = s.players, any = (has: (p: PlayerId) => boolean | undefined) => has(0) || has(1);
  for (const g of goals) if (g.objectives.includes(o.id)) out.push({ text: g.name, tone: 'gold' });
  if (any((p) => P[p].secActive?.includes('a-tempting-target') && P[p].sec?.temptingTarget === o.id) && !out.some((f) => f.text === 'A Tempting Target')) out.push({ text: 'A Tempting Target', tone: 'gold' });
  for (const a of s.pendingActions) if (a.objId === o.id) out.push({ text: `Action: ${MISSIONS.actions[a.action].name}` });
  const marked = (kind: string) => any((p) => markedObjectives(s, p, kind).includes(o));
  const marks: [string, unknown, Tone?][] = [
    ['Secured', o.secured != null], ['Cleansed', any((p) => doneNow(s, p, 'cleanse').some((d) => d.objId === o.id))], ['Consecrated', marked('consecrate')],
    ['Decoyed', marked('decoy')], ['Triangulated', marked('triangulate')], ['Vowed', any((p) => P[p].vowed?.includes(o.id))],
    ['Corrupted', o.corrupted != null], ['Blighted', any((p) => P[p].blight?.some((b) => b.objId === o.id && (b.untilTurn ?? Infinity) >= s.turn)), 'bad'],
    ['Warded, no Daemons within 6"', o.warded != null], ['Mutated ground', o.mutated != null, 'bad'], ['Snared', o.snared != null, 'bad'],
  ];
  for (const [text, on, tone] of marks) if (on) out.push({ text, tone });
  return out;
}

// some missions have a word of their own for what an operation marker does
const MARKED: Record<string, [string, string]> = { trap: ['terrain area', 'trapped'], decoy: ['objective', 'decoyed'], triangulate: ['objective', 'triangulated'], consecrate: ['objective', 'consecrated'] };
/** What an operation marker on the map is. */
export const markerFact = (s: GameState, m: OperationMarker): string => {
  const [what, how] = MARKED[m.kind] ?? [], P = s.players[m.owner];
  return `${what ? `${what[0].toUpperCase()}${what.slice(1)} ${how} by` : 'Operation marker of'} ${P.name} (${primaryById(P.primaryId).name})`;
};
/** A player's operation markers counted: "2 objectives decoyed". */
export const markerCounts = (s: GameState, p: PlayerId): string[] => {
  const n = new Map<string, number>();
  for (const m of s.markers) if (m.owner === p) n.set(MARKED[m.kind] ? m.kind : '', (n.get(MARKED[m.kind] ? m.kind : '') ?? 0) + 1);
  return [...n].map(([kind, k]) => (kind ? `${plural(k, MARKED[kind][0])} ${MARKED[kind][1]}` : plural(k, 'operation marker')));
};

// what is wrong with where a unit on the move stands, in a few words; the sheet says it in full. The first line that fits counts.
const WHY: [RegExp, string][] = [
  [/ moved .+ more than /, 'Too far'], [/through enemy models/, 'Enemy in the way'], [/through a terrain wall/, 'Wall in the way'], [/ends on a wall|container/, 'On a wall'], [/overlaps another/, 'On another model'],
  [/Coherency/, 'Out of coherency'], [/off the battlefield/, 'Off the table'], [/take to the skies/, 'Cannot fly'], [/Advance move/, 'No Advance near here'],
  [/contact with an enemy and/, 'Touches an enemy, cannot move'], [/^Must reach base contact/, 'Must touch the target'], [/closer to the target/, 'Must end closer'], [/stay engaged/, 'Must stay engaged'],
  [/must charge/i, 'Must charge another unit too'], [/^Must end engaged|must be engaged$|must end engaged$/, 'Must end engaged'], [/range of (an|your Acquisition) objective/, 'Must reach an objective'],
  [/within your deployment zone/, 'Outside your zone'], [/before battle round/, 'In the enemy zone'], [/enemy deployment zone/, 'Too near the enemy zone'], [/battlefield edge/, 'Too far from the edge'],
  [/Warded/, 'Too near a Warded objective'], [/Flow of Magic/, 'Outside your Flow of Magic'], [/of a friendly/, 'Too far from a friendly unit'], [/of the transport/, 'Too far from the transport'], [/no disembarking/, 'Nobody can get out now'],
  [/Engagement Range|unengaged|end engaged with|all enemy units|^Cannot be set up within/, 'Too near an enemy'],
];
export const whyNot = (errors: string[]): Fact[] =>
  [...new Set(errors.map((e) => WHY.find(([re]) => re.test(e))?.[1] ?? 'Not allowed here'))].map((text) => ({ text, tone: 'bad' }));
