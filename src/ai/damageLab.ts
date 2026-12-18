// Damage Lab: put one unit of a roster in front of any number of units of another (or the same) roster and see what they do to it.
// It plays the real attack sequence (the same engine calls a bot game uses: detachment rules, Enhancements, abilities, re-rolls, Feel No Pain)
// a few hundred times with different dice, so the numbers are as honest as the game itself, not a hand-made formula.
import { buildFightPools, buildShootPools, finishAttack, meleeWeapons, startAttack, stepAttack, type ShootOptions } from '../engine/attack';
import { RULES } from '../engine/config';
import { botCommandChoices } from './bot';
import { attackStratagems, botOffensiveStratagem } from './botStrats';
import { applyDetachmentStratagem } from '../rules-engine/stratagems';
import { botAfterShootStratagems } from './botPlus';
import { groupOf, groupRoot } from '../engine/armyGroups';
import { buildUnits, newUid } from '../engine/army';
import { autoCharge, autoPileMove, createGame, formationAt, listDisposition, markRuleName, placeUnit } from '../engine/game';
import { alive, lastRound, phaseKey, unitById, unitDistance } from '../engine/state';
import { cond, DOCTRINES } from '../rules-engine/effects';
import { actTargets, bestTarget, pressableActs, unitSelected, useAct, type ActDef, type ActSpec, type Action } from '../rules-engine/activations';
import type { Effect } from '../rules-engine/effects';
import { detChoices, pickDetChoice } from '../rules-engine/detachments';
import { casters, endRituals, manifestRitual, ritualsLeft, ritualTargets, RITUALS } from '../factions/rituals';
import type { ArmyList, ArmyUnitEntry, BuffKind, FactionData, GameState, ModelState, PlayerId, UnitState, WeaponProfileData } from '../engine/types';

export type LabMode = 'shoot' | 'charge' | 'both';

/** One roster's attackers: the roster, its faction and which of its units (a unit and everything joined to it), each `copies` times. */
export interface LabFire {
  /** ranged weapons that do not fire in the test (by weapon name) */
  off?: string[];
  /** a unit that is not a Monster or Vehicle fires either its pistols or its other guns (24.07): true = the pistols, else the other guns */
  pistols?: boolean;
  /** the melee weapon the unit fights with (a model fights with one; 04.01), by weapon name; else the best for the target */
  melee?: string;
  /** the unit does not attack: it stays on the table for its Auras and abilities (a Psyker next to Sekhetar Robots) */
  support?: boolean;
  /** the profile fired of a weapon that has several (Supercharge, strike or sweep), by weapon name: the index in its profiles */
  profile?: Record<string, number>;
  /** abilities pressed for the test, by key (`ActDef.key`): a once-per-battle boost of a Sorcerer, a Captain's Finest Hour; the rest are left to the bot */
  use?: string[];
}
/** What a player picks in the army rules of a roster for the test: whatever is not set is decided by the bot, as it does on automatic rules. */
export interface LabRules {
  /** the army rules stay off: plain weapons, detachment and unit abilities only */
  off?: boolean;
  /** "pick one" rules (Combat Doctrines, Mission Tactics, a Plague ...) by rule name: the options chosen */
  picks?: Record<string, string[]>;
  /** Thousand Sons: the Rituals that manifest at the start of the Shooting phase, by id in this order (one per Psyker); not set = the bot decides and rolls */
  rituals?: string[];
  /** Thousand Sons: the Rituals picked take effect at their stronger result (10+, 11+, 12+) instead of the normal one; they always manifest */
  full?: boolean;
}
/** What the roster's army rules offer to pick, and what the bot did with the rest (read from the table before the test starts). */
export interface LabRuleInfo {
  choices: { rule: string; /** what the rule's choice is called (Kindred Sorcery for the rule Grand Coven) */ label: string; pick: number; options: { id: string; name: string; text: string; why: string | null }[] }[];
  /** Rituals that can be aimed at an enemy unit, when the roster has a Psyker that casts them */
  rituals: { id: string; name: string; text: string }[];
  /** what the bot decided in the Command phase (Oath of Moment target, WAAAGH!, doctrines, Orders ...) */
  log: string[];
  /** the army rule that marks one enemy unit (Oath of Moment, Focus of Hatred, Vendetta): the lab marks the target, and it can be switched off with the army rules */
  mark: { name: string; text: string } | null;
}
export interface LabGroup {
  name: string; list: ArmyList; faction: FactionData; picks: { uid: string; copies: number }[];
  /** army rules of this roster: picks, or off */
  rules?: LabRules;
  /** which weapons fire and how, by the roster uid of the unit (every copy of it fires the same) */
  fire?: Record<string, LabFire>;
}

export interface LabInput {
  /** attackers from one or more rosters (a roster of another faction too): each roster plays by its own rules, one after the other, on the same target */
  groups: LabGroup[];
  /** the roster of the target and the unit in it */
  target: { list: ArmyList; faction: FactionData; uid: string; /** army rules of the target's roster (WAAAGH! gives its units an invulnerable save) */ rules?: LabRules };
  mode: LabMode;
  /** inches from the target to the shooters (edge to edge, the nearest model) */
  distance: number;
  /** the target stands in cover */
  cover: boolean;
  /** the shooters did not move (Heavy) */
  stationary: boolean;
  /** the bot's detachment stratagems are on (Command points given to the attackers) */
  stratagems: boolean;
  /** Command Re-rolls are on: the bot re-rolls a failed roll for 1CP (owner, 9 Dec 2026: "choose re-rolling to pass, or the
   *  Detachment's stratagems"); undefined = as `stratagems`, the one switch of before */
  rerolls?: boolean;
  /** effects the player adds by hand (owner, 8 Dec 2026: "+1 to hit, +1 to wound ... as extra options"): buffs on every attacker, and on the target */
  extras?: { attack: BuffKind[]; defend: BuffKind[] };
  trials: number;
}

export interface LabWeaponResult { name: string; avgPct: number; avgKilled: number; /** the datasheet that carries it (a Leader or the squad), when known */ owner?: string }
export interface LabAttackerResult { name: string; army: string; copies: number; avgPct: number; avgKilled: number; weapons: LabWeaponResult[] }
export interface LabResult {
  trials: number;
  targetName: string;
  targetModels: number;
  targetWounds: number;
  /** damage as a share of the unit's wounds (0-100): the average, the middle and the spread of the trials; `margin`: the
   *  average is this close to the true one 95 times in 100 (dice luck: two results closer than that are not different) */
  margin: number;
  avgPct: number;
  medianPct: number;
  p10Pct: number;
  p90Pct: number;
  avgKilled: number;
  /** the share of trials where nothing of the unit is left */
  pWipe: number;
  /** trials that left the target with 0-10%, 10-20% ... 90-100% of its wounds lost; the last also holds 100% */
  perAttacker: LabAttackerResult[];
}

/** What `autoShoot` does up to the dice: the bot's stratagem for the attack, the pools, the start of the attack. False when nothing can fire. */
function startShoot(s: GameState, attackerId: string, targetId: string, opt: ShootOptions, own: boolean): boolean {
  const u = unitById(s, attackerId);
  // stratagems ticked in the lab replace the bot's own pick for this unit
  if (!own) botOffensiveStratagem(s, u, 'shoot', [unitById(s, targetId)]);
  const r = buildShootPools(s, attackerId, targetId, opt);
  if (r.error || !r.pools.length) return false;
  startAttack(s, 'shoot', attackerId, targetId, r.pools);
  return !!s.attack;
}

const RANGE_TABLE = { x: 22, y: 30 };
const CP_FOR_STRATAGEMS = 6;

const woundsLeft = (u: UnitState) => alive(u).reduce((a, m) => a + m.wounds, 0);
const woundsMax = (u: UnitState) => u.models.reduce((a, m) => a + (m.profile.W || 1), 0);

/** The attackers' list: the picked units with whatever is joined to them, repeated `copies` times, ready to play in one spot. */
export function attackerList(list: ArmyList, picks: { uid: string; copies: number }[]): { list: ArmyList; roots: { uid: string; name: string; copy: number; src: string }[] } {
  const units: ArmyUnitEntry[] = [];
  const roots: { uid: string; name: string; copy: number; src: string }[] = [];
  let warlord = true;
  for (const p of picks) {
    const root = list.units.find((u) => u.uid === p.uid);
    if (!root) continue;
    const group = groupOf(list, groupRoot(list, root));
    for (let c = 0; c < Math.max(1, p.copies); c++) {
      const map = new Map(group.map((g) => [g.uid, c === 0 ? g.uid : newUid('lab')]));
      for (const g of group) {
        const e: ArmyUnitEntry = { ...structuredClone(g), uid: map.get(g.uid)!, attachTo: g.attachTo ? map.get(g.attachTo) : undefined };
        delete (e as { embarkIn?: string }).embarkIn;
        delete (e as { reserve?: string }).reserve;
        e.warlord = warlord && g.warlord ? true : undefined;
        if (e.warlord) warlord = false;
        units.push(e);
      }
      roots.push({ uid: map.get(groupRoot(list, root).uid)!, name: root.datasheet, copy: c + 1, src: root.uid });
    }
  }
  return { list: { ...list, units, name: list.name || 'Attackers' }, roots };
}

export interface LabWeapon { name: string; melee: boolean; /** a [CLOSE-QUARTERS] (pistol) ranged weapon */ pistol: boolean; /** carried by a Monster or Vehicle, which fires pistols and guns together */ mv: boolean; /** the datasheet of the models that carry it */ owner: string; /** how many models of the unit carry it */ models: number; profiles: { name: string; stats: string }[] }
const stats = (p: WeaponProfileData) => `${p.range === 'Melee' || p.range === null ? '' : `${p.range}" `}A${p.A} ${p.skill ? `${p.skill}+ ` : ''}S${p.S ?? '-'} AP${p.AP} D${p.D}${p.abilities.length ? ` ${p.abilities.join(', ')}` : ''}`;
/** The weapons a unit of the roster (with whoever is joined to it) brings, as the game would give them to its models: what the test may turn off. */
export function unitWeapons(list: ArmyList, faction: FactionData, uid: string): LabWeapon[] {
  const { list: one } = attackerList(list, [{ uid, copies: 1 }]);
  const u = buildUnits(one, faction, 0)[0];
  const out = new Map<string, LabWeapon>();
  for (const m of u?.models ?? []) {
    const melee = new Set(meleeWeapons(m).map((w) => w.name));
    for (const w of m.weapons) {
      const row = out.get(w.name) ?? { name: w.name, melee: melee.has(w.name), pistol: w.profiles.some((p) => /close-quarters/i.test(p.abilities.join(' '))), mv: (m.keywords ?? []).some((k) => k === 'MONSTER' || k === 'VEHICLE'), owner: m.source, models: 0, profiles: w.profiles.map((p) => ({ name: p.name, stats: stats(p) })) };
      row.models++;
      if (!row.owner.split(' + ').includes(m.source)) row.owner += ` + ${m.source}`; // the same weapon on a Captain and a Lieutenant: both are named
      out.set(w.name, row);
    }
  }
  return [...out.values()];
}

/** An ability a player presses (the page lists them for each attacker). */
export interface LabAbility { key: string; name: string; label: string; /** the ability's full rule text, when the unit's datasheet has it */ text?: string; /** once per battle / round / turn */ limit?: string; /** used in the Fight phase (else before it shoots) */ fight: boolean; /** why it does nothing at this distance, when known */ why: string | null }
/** An attack stratagem the unit could use: ticked by its key in `LabFire.use`. */
export interface LabStratagem { key: string; name: string; cp: number; label: string; text: string }
export interface LabAttacker { id: string; name: string; army: string; copy: number; /** the unit's uid in its roster */ src: string; fire?: LabFire; acts: LabAbility[]; stratagems: LabStratagem[] }
/** One game state per roster of attackers, each with the target and that roster's attackers laid out on a flat, empty table. Every trial starts from copies of them. */
export interface LabBase { groups: { s: GameState; attackers: LabAttacker[]; rules: LabRuleInfo; use: LabRules }[]; targetId: string; targetRules: LabRuleInfo; /** the bot's own detachment stratagems */ dets: boolean; /** Command Re-rolls */ rerolls: boolean }

function groupState(input: LabInput, g: LabGroup): { s: GameState; attackers: LabAttacker[]; targetId: string; rules: LabRuleInfo; targetRules: LabRuleInfo } {
  const { list: aList, roots } = attackerList(g.list, g.picks);
  const targetEntry = input.target.list.units.find((u) => u.uid === input.target.uid);
  if (!targetEntry) throw new Error('The target unit is not in its army');
  const tGroup = groupOf(input.target.list, groupRoot(input.target.list, targetEntry));
  const tList: ArmyList = { ...input.target.list, units: tGroup.map((x) => { const e = structuredClone(x); delete (e as { embarkIn?: string }).embarkIn; delete (e as { reserve?: string }).reserve; return e; }) };
  const s = createGame({
    lists: [aList, tList], factions: [g.faction, input.target.faction], names: ['Attackers', 'Target'], seed: 1,
    dispositions: [listDisposition(aList, g.faction), listDisposition(tList, input.target.faction)],
  });
  // a flat table: no ruin walls, nothing to hide behind
  s.terrain = [];
  s.objectives = [];
  s.round = 2; s.turn = 2; s.active = 0; s.phase = input.mode === 'shoot' ? 'shooting' : 'fight';
  s.bots = [0, 1]; s.botPlayer = null; s.decides = []; s.autoRules = [0, 1];
  const rerolls = input.rerolls ?? input.stratagems;
  s.players[0].cp = input.stratagems || rerolls ? CP_FOR_STRATAGEMS : 0;
  // the bot spends a Command point on a stratagem only when it is worth more than the point is worth later: on the last turn of the
  // battle a point not spent is lost, so the stratagems that add damage are all used (the most a person could do with the points)
  if (input.stratagems || rerolls) { s.round = lastRound(s); s.firstPlayer = 1; }
  s.players[1].cp = 0;
  const T = s.units.find((u) => u.owner === 1)!;
  placeUnit(s, T, formationAt(T, RANGE_TABLE, false));
  T.setUpTurn = -10;
  const mine = s.units.filter((u) => u.owner === 0);
  const attackers: LabAttacker[] = [];
  // the attackers stand round the target on an arc, every one `distance` inches (edge to edge) from it; a shorter arc than the
  // table is wide is not needed, so the arc may run past the table edge: only the shooting is played here
  const radius = (u: UnitState) => Math.max(...alive(u).map((m) => Math.hypot(m.x - unitCenter(u).x, m.y - unitCenter(u).y) + (m.r ?? 0.6)));
  const R0 = input.distance + radius(T) + 2;
  const step = mine.length > 1 ? Math.min(8 / R0, (Math.PI * 2) / mine.length) : 0;
  mine.forEach((u, i) => {
    const root = roots.find((r) => `p0-${r.uid}` === u.id);
    attackers.push({ id: u.id, name: root?.name ?? u.name, army: g.name, copy: root?.copy ?? 1, src: root?.src ?? '', fire: g.fire?.[root?.src ?? ''], acts: [], stratagems: [] });
    const ang = Math.PI / 2 + (i - (mine.length - 1) / 2) * step;
    const at = (d: number) => ({ x: RANGE_TABLE.x + Math.cos(ang) * d, y: RANGE_TABLE.y + Math.sin(ang) * d });
    // the unit's front rank faces the target (a grid left as it is would give an off-centre unit one corner model in range)
    const form = (d: number) => faceTarget(formationAt(u, at(d), true), at(d), ang - Math.PI / 2);
    let d = R0 + radius(u);
    for (let k = 0; k < 4; k++) {
      placeUnit(s, u, form(d));
      d -= unitDistance(u, T) - input.distance;
    }
    placeUnit(s, u, form(d));
    u.setUpTurn = -10;
    u.move = input.stationary ? 'stationary' : 'normal';
    // Heavy reads how far the unit moved, not its move kind: without this a unit that did not stand still kept Heavy +1
    u.maxMoved = input.stationary ? 0 : RULES.heavyMaxMove + 1;
  });
  if (input.cover) T.buffs.push({ kind: 'cover', until: 'phase' } as never);
  for (const k of input.extras?.defend ?? []) T.buffs.push({ kind: k, until: 'battle' });
  for (const u of mine) for (const k of input.extras?.attack ?? []) u.buffs.push({ kind: k, until: 'battle' });
  // the army rules of both rosters, once the units stand where they will fight (an Oath of Moment target is chosen by what is near)
  const rules = armyRules(s, 0, g.rules, 'attack');
  const targetRules = armyRules(s, 1, input.target.rules, 'defend');
  for (const a of attackers) { a.acts = abilitiesOf(s, unitById(s, a.id)); a.stratagems = stratagemsOf(s, unitById(s, a.id)); }
  return { s, attackers, targetId: T.id, rules, targetRules };
}

const stKey = (id: string, choice?: number) => `st|${id}|${choice ?? ''}`;
/** The attack stratagems a unit can use, as the sheet lists them (the points are lent for the listing: the table starts with none). */
function stratagemsOf(s: GameState, u: UnitState): LabStratagem[] {
  const cp = s.players[0].cp;
  s.players[0].cp = 99;
  try {
    return attackStratagems(s, u).map(({ st, rule, choice }) => ({
      key: stKey(st.id, choice), name: st.name, cp: st.cp, label: choice === undefined ? '' : rule.choice?.[choice]?.label ?? '', text: st.text,
    }));
  } finally { s.players[0].cp = cp; }
}

/** Plays the stratagems ticked for a unit before it attacks, paying their points. True when any were ticked (the bot then adds none of its own). */
function pressStratagems(s: GameState, a: LabAttacker, targetId: string): boolean {
  const ticked = (a.fire?.use ?? []).filter((k) => k.startsWith('st|'));
  if (!ticked.length) return false;
  const u = unitById(s, a.id);
  for (const k of ticked) {
    s.players[0].cp += 99;
    const hit = attackStratagems(s, u).find((x) => stKey(x.st.id, x.choice) === k);
    if (hit) applyDetachmentStratagem(s, 0, hit.st, u.id, { choice: hit.choice, enemyId: targetId });
    s.players[0].cp -= 99;
  }
  return true;
}

const FIGHT_TIMED = ['selectedToFight', 'fightStartButton', 'fightEndButton', 'opponentFightEnd'];
const fightTimed = (d: ActDef) => FIGHT_TIMED.includes(d.spec.when);
/** The buttons a unit has (once-per-battle boosts and the like), as the sheet lists them. */
function abilitiesOf(s: GameState, u: UnitState): LabAbility[] {
  // a button whose conditions do not hold on this table cannot be pressed in this test either, so it is not offered (fight-time ones depend on the melee, which is not set up yet)
  const holds = (d: ActDef) => fightTimed(d) || (d.spec.if ?? []).every((c) => cond(c, { s, A: u, holder: u, bearers: d.bearers }));
  return pressableActs(s, u).filter((d) => actHelps(d.spec) && holds(d)).map((d) => ({
    key: d.key, name: d.name, label: d.spec.label ?? '', text: u.abilities.find((a) => a.name === d.name)?.text, limit: d.spec.limit, fight: fightTimed(d),
    why: !fightTimed(d) && d.spec.target && d.spec.target.side !== 'self' && !actTargets(s, d).length ? 'No target in range at this distance' : null,
  }));
}

/** Presses the abilities the test asks for, as a player would before the unit attacks (fight ones in the Fight phase, the others before the first attack). */
function pressAbilities(s: GameState, a: LabAttacker, kind: 'shoot' | 'fight', done: Set<string>) {
  if (!a.fire?.use?.length) return;
  const u = unitById(s, a.id);
  for (const def of pressableActs(s, u)) {
    const k = `${a.id}|${def.key}`;
    if (!a.fire.use.includes(def.key) || done.has(k) || (fightTimed(def) && kind === 'shoot')) continue;
    done.add(k);
    const t = def.spec.target;
    useAct(s, def, t && t.side !== 'self' && !t.each ? bestTarget(s, def, actTargets(s, def)) : undefined);
  }
}

const OFFENCE: (keyof Effect)[] = ['hit', 'wound', 'ap', 'strength', 'attacks', 'damage', 'critWoundAp', 'critWoundApSet', 'skill', 'skillSet', 'rapidFireAttacks', 'reroll', 'critHitOn',
  'ignoreHitMods', 'ignoreWoundMods', 'rapidFireFullRange', 'mortalPerWound', 'killDemiseOn', 'halfRangeAlways', 'attacksPerEmbarked'];
/** Does the effect add damage or help the attack (or, for the target, soften it)? Movement, charge and the like do not count; [ASSAULT] needs an Advance, which the lab never makes. */
function helps(e: Effect, side: 'attack' | 'defend'): boolean {
  if (side === 'defend') return !!e.defend;
  return !!e.incoming || OFFENCE.some((k) => e[k] !== undefined && e[k] !== 0 && e[k] !== false) || !!e.abilities?.some((a) => a !== 'assault');
}
const DAMAGE_ACTIONS: (keyof Action)[] = ['mortals', 'mortalsVehicle', 'mortalsMV', 'mortalRoll', 'mortalsTable', 'shockMortals', 'ldFailMortals', 'explodeModels', 'thundershock', 'splashMortals', 'buffRoll',
  'attacksPerEnemyNear', 'attackMod', 'setOath', 'shootWith', 'shootFrom', 'solarPulse'];
/** An ability that adds damage or helps the attack: a buff or mark on the attacks, mortal wounds, extra shooting. */
function actHelps(spec: ActSpec): boolean {
  const list = (a: Action[] | undefined) => a ?? [];
  const all = [...list(spec.do), ...list(spec.each?.do), ...list(spec.pass), ...list(spec.fail), ...(spec.table ?? []).flatMap((r) => r.do)];
  return all.some((a) => DAMAGE_ACTIONS.some((k) => a[k] !== undefined && a[k] !== false) || [...(a.buff ?? []), ...(a.buffNear?.effects ?? []), ...(a.shockFail ?? []), ...(a.ldFail ?? [])].some((e) => helps(e, 'attack')) || !!a.incoming);
}

/** What the army rules of player p offer to pick, then what is picked: the picks first, the bot decides the rest as it does in its Command phase
 *  (Oath of Moment, WAAAGH!, doctrines, Orders, abilities). Played once on the table the trials start from. */
function armyRules(s: GameState, p: PlayerId, use: LabRules | undefined, side: 'attack' | 'defend'): LabRuleInfo {
  const keep = { phase: s.phase, active: s.active };
  s.phase = 'command'; s.active = p;
  // only the rules whose options add damage or help the attacks (for the target: soften them); doctrines about moving are not shown
  const choices = detChoices(s, p).filter((c) => c.open && (c.rule === DOCTRINES || c.options.some(({ o }) => o.effects.some((e) => helps(e, side))))).map((c) => ({ rule: c.rule, label: c.choice.name || c.rule, pick: c.choice.pick ?? 1, options: c.options.map(({ o, why }) => ({ id: o.id, name: o.name, text: o.text, why })) }));
  const rituals = casters(s, p).length ? RITUALS.filter((r) => r.side === 'enemy').map(({ id, name, text }) => ({ id, name, text })) : [];
  const from = s.log.length;
  if (!use?.off) {
    for (const [rule, ids] of Object.entries(use?.picks ?? {})) pickDetChoice(s, p, rule, ids); // a pick that cannot be made is left to the bot
    botCommandChoices(s, p);
  }
  const log = s.log.slice(from).map((l) => l.text);
  s.phase = keep.phase; s.active = keep.active;
  const markName = markRuleName(s, p);
  return { choices, rituals, log, mark: markName ? { name: markName, text: 'the target is marked: attacks against it re-roll the Hit roll' } : null };
}

/** Rituals at the start of the Shooting phase: the ones picked manifest (each by the first caster that can reach the target, normal or full); none picked, none cast. */
function castRituals(s: GameState, use: LabRules, targetId: string, target: () => UnitState, credit: (unitId: string, what: string, lost: number, killed: number) => void) {
  const keep = { phase: s.phase, active: s.active };
  s.phase = 'shooting'; s.active = 0;
  // only the Rituals ticked are cast (owner, 6 Dec 2026: a Ritual left unticked must not count)
  {
    for (const id of use.rituals ?? []) {
      const r = RITUALS.find((x) => x.id === id);
      if (!r) continue;
      for (const c of casters(s, 0)) {
        if (!ritualsLeft(s, 0, c).some((x) => x.id === id) || !ritualTargets(s, c, r).some((u) => u.id === targetId)) continue;
        const w0 = woundsLeft(target()), m0 = alive(target()).length;
        if (manifestRitual(s, 0, c.model.id, id, targetId, !!use.full)) continue;
        credit(c.unit.id, `${r.name} (Ritual)`, w0 - woundsLeft(target()), m0 - alive(target()).length);
        break;
      }
    }
  }
  endRituals(s, 0);
  s.phase = keep.phase; s.active = keep.active;
}

export function labBase(input: LabInput): LabBase {
  const used = input.groups.filter((g) => g.picks.length);
  const built = used.map((g) => groupState(input, g));
  if (!built.length) throw new Error('Pick at least one attacker');
  return { groups: built.map((b, i) => ({ s: b.s, attackers: b.attackers, rules: b.rules, use: used[i].rules ?? {} })), targetId: built[0].targetId, targetRules: built[0].targetRules, dets: input.stratagems, rerolls: input.rerolls ?? input.stratagems };
}

/** A formation turned about its centre by `a` radians. */
function faceTarget(m: Map<string, { x: number; y: number }>, c: { x: number; y: number }, a: number) {
  const co = Math.cos(a), si = Math.sin(a);
  return new Map([...m].map(([k, p]) => [k, { x: c.x + (p.x - c.x) * co - (p.y - c.y) * si, y: c.y + (p.x - c.x) * si + (p.y - c.y) * co }]));
}

const unitCenter = (u: UnitState) => { const ms = alive(u); return { x: ms.reduce((a, m) => a + m.x, 0) / ms.length, y: ms.reduce((a, m) => a + m.y, 0) / ms.length }; };

/** Put each attacker round the target, close enough to fight: the models that can reach it fight (a pile-in first, as in the game). */
function engage(s: GameState, attackers: { id: string }[], targetId: string, charged: boolean) {
  const T = unitById(s, targetId);
  const c = unitCenter(T);
  const reach = Math.max(...T.models.map((m) => Math.hypot(m.x - c.x, m.y - c.y) + (m.r ?? 0.6)));
  attackers.forEach((a, i) => {
    const u = unitById(s, a.id);
    const ang = Math.PI / 2 + (i / Math.max(1, attackers.length)) * Math.PI * 2;
    const ur = Math.max(...u.models.map((m) => Math.hypot(m.x - unitCenter(u).x, m.y - unitCenter(u).y) + (m.r ?? 0.6)));
    const d = reach + ur + 1;
    // a few inches off, as a charge starts, then the unit charges with a roll that reaches (every model goes into contact by itself)
    placeUnit(s, u, formationAt(u, { x: c.x + Math.cos(ang) * (d + 4), y: c.y + Math.sin(ang) * (d + 4) }, true));
    u.setUpTurn = -10;
    u.chargeRoll = 12; u.declaredCharge = true;
    if (!autoCharge(s, u, [T.id])) placeUnit(s, u, formationAt(u, { x: c.x + Math.cos(ang) * d, y: c.y + Math.sin(ang) * d }, true));
    if (charged) { u.chargedTurn = s.turn; u.move = 'stationary'; }
  });
  for (const a of attackers) autoPileMove(s, unitById(s, a.id), 'pileIn');
}

type WeaponTally = Record<string, { lost: number; killed: number }>;
export interface TrialResult { lost: number[]; killedBy: number[]; weapons: WeaponTally[] }

/** Plays the attack to its end, and writes down what each weapon took off the target (the damage of a step belongs to the pool being rolled). */
function resolveTracked(s: GameState, target: () => UnitState, into: WeaponTally) {
  while (s.attack && s.attack.stage !== 'done') {
    const at = s.attack;
    const pool = at.pools[at.idx];
    const w0 = woundsLeft(target()), m0 = alive(target()).length;
    stepAttack(s);
    if (!pool) continue;
    const name = pool.profile.name && pool.profile.name !== pool.weapon ? `${pool.weapon} (${pool.profile.name})` : pool.weapon;
    const row = (into[name] ??= { lost: 0, killed: 0 });
    row.lost += w0 - woundsLeft(target());
    row.killed += m0 - alive(target()).length;
  }
}

/** The shooting and the fighting of one trial: every roster shoots in turn, then every roster charges; what one took off the target the next finds gone. */
export function playTrial(base: LabBase, mode: LabMode, seed: number): TrialResult {
  const states = base.groups.map((g, gi) => { const s = structuredClone(g.s); s.rng = ((seed * 2654435761 + gi * 40503) >>> 0) || 1; return s; });
  const all = base.groups.flatMap((g) => g.attackers);
  const lost: number[] = all.map(() => 0);
  const killed: number[] = all.map(() => 0);
  const weapons: WeaponTally[] = all.map(() => ({}));
  const T = (gi: number) => unitById(states[gi], base.targetId);
  let carry: { wounds: number; dead: boolean }[] | null = null;
  const takeOver = (gi: number) => { if (!carry) return; T(gi).models.forEach((m, i) => { m.wounds = carry![i].wounds; m.dead = carry![i].dead; }); };
  const keep = (gi: number) => { carry = T(gi).models.map((m) => ({ wounds: m.wounds, dead: m.dead })); };
  const first: number[] = []; // where each roster's attackers start in `all`
  base.groups.forEach((g, gi) => { first[gi] = gi ? first[gi - 1] + base.groups[gi - 1].attackers.length : 0; });
  const cast = new Set<number>();
  const pressed = new Set<string>();
  const pass = (kind: 'shoot' | 'fight') => {
    let at = 0;
    states.forEach((s, gi) => {
      takeOver(gi);
      // Rituals come first, once: at the start of the Shooting phase (Destiny's Ruin and Twist of Fate also help the charge that follows)
      if (!cast.has(gi) && !base.groups[gi].use.off) {
        cast.add(gi);
        castRituals(s, base.groups[gi].use, base.targetId, () => T(gi), (unitId, what, w, m) => {
          const i = first[gi] + Math.max(0, base.groups[gi].attackers.findIndex((a) => a.id === unitId));
          lost[i] += w; killed[i] += m;
          const row = (weapons[i][what] ??= { lost: 0, killed: 0 });
          row.lost += w; row.killed += m;
        });
        keep(gi);
      }
      s.phase = kind === 'shoot' ? 'shooting' : 'fight';
      // Command Re-rolls off: the stratagem counts as used this phase, so the bot cannot spend a point on one
      if (!base.rerolls) (s.players[0].stratagemsUsed ??= []).push(`${phaseKey(s)}:command-reroll`);
      if (kind === 'fight' && alive(T(gi)).length) engage(s, base.groups[gi].attackers, base.targetId, true);
      // abilities first, all of the roster's (a supporting unit's boost is on before the others attack)
      for (const a of base.groups[gi].attackers) pressAbilities(s, a, kind, pressed);
      base.groups[gi].attackers.forEach((a) => {
        const idx = at++;
        if (!alive(T(gi)).length || a.fire?.support) return;
        const u = unitById(s, a.id);
        const before = { w: woundsLeft(T(gi)), m: alive(T(gi)).length };
        if (kind === 'shoot') {
          // selected without the bot's own ability presses: only the abilities ticked in the lab are used (pressAbilities above)
          unitSelected(s, u, 'shoot');
          const opt = { mode: 'normal' as const, skipWeapons: a.fire?.off, profile: a.fire?.profile, useCloseQuarters: a.fire?.pistols };
          // the attack is played step by step so each weapon's share can be written down (autoShoot would roll it all at once)
          if (!startShoot(s, u.id, base.targetId, opt, pressStratagems(s, a, base.targetId) || !base.dets)) return;
          resolveTracked(s, () => T(gi), weapons[idx]);
          finishAttack(s);
          if (base.dets && !s.window && !s.attack) botAfterShootStratagems(s, unitById(s, a.id));
        } else {
          unitSelected(s, u, 'fight');
          // the bot's own fight stratagem, as in a game (it was only used for the shooting)
          if (!pressStratagems(s, a, base.targetId) && base.dets) botOffensiveStratagem(s, u, 'fight', [T(gi)]);
          const r = buildFightPools(s, u.id, base.targetId, { profile: a.fire?.profile, weapon: a.fire?.melee });
          if (r.error || !r.pools.length) return;
          startAttack(s, 'fight', u.id, base.targetId, r.pools);
          if (!s.attack) return;
          resolveTracked(s, () => T(gi), weapons[idx]);
          finishAttack(s);
        }
        lost[idx] += before.w - woundsLeft(T(gi));
        killed[idx] += before.m - alive(T(gi)).length;
      });
      keep(gi);
    });
  };
  if (mode !== 'charge') pass('shoot');
  if (mode !== 'shoot') pass('fight');
  return { lost, killedBy: killed, weapons };
}

/** How far the average of these trials may be from the true one by the luck of the dice (95%: twice the standard error). */
const margin95 = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return 1.96 * Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) / xs.length);
};
const pct = (xs: number[], q: number) => { const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0; };

/** Sums the trials up. */
export function summarize(input: LabInput, base: LabBase, runs: TrialResult[]): LabResult {
  const T = unitById(base.groups[0].s, base.targetId);
  const W = woundsMax(T);
  const totals = runs.map((r) => Math.min(W, r.lost.reduce((a, b) => a + b, 0)));
  const killed = runs.map((r) => Math.min(T.models.length, r.killedBy.reduce((a, b) => a + b, 0)));
  const pcts = totals.map((x) => (100 * x) / W);
  const n = runs.length || 1;
  const perAttacker: LabAttackerResult[] = [];
  base.groups.flatMap((g) => g.attackers).forEach((a, i) => {
    const avgPct = (100 * runs.reduce((acc, r) => acc + r.lost[i], 0)) / n / W;
    const avgKilled = runs.reduce((acc, r) => acc + r.killedBy[i], 0) / n;
    const names = [...new Set(runs.flatMap((r) => Object.keys(r.weapons[i])))];
    const carried = new Map<string, string>();
    for (const m of unitById(base.groups.find((g) => g.attackers.includes(a))!.s, a.id).models) for (const w of m.weapons) { const c = carried.get(w.name); if (!c) carried.set(w.name, m.source); else if (!c.split(' + ').includes(m.source)) carried.set(w.name, `${c} + ${m.source}`); }
    const weapons = names.map((name) => ({ name, owner: carried.get(name) ?? carried.get(name.replace(/ \(.*\)$/, '')), avgPct: (100 * runs.reduce((acc, r) => acc + (r.weapons[i][name]?.lost ?? 0), 0)) / n / W, avgKilled: runs.reduce((acc, r) => acc + (r.weapons[i][name]?.killed ?? 0), 0) / n }));
    const existing = perAttacker.find((x) => x.name === a.name && x.army === a.army);
    if (existing) {
      existing.copies++; existing.avgPct += avgPct; existing.avgKilled += avgKilled;
      for (const w of weapons) { const e = existing.weapons.find((x) => x.name === w.name); if (e) { e.avgPct += w.avgPct; e.avgKilled += w.avgKilled; } else existing.weapons.push(w); }
    } else perAttacker.push({ name: a.name, army: a.army, copies: 1, avgPct, avgKilled, weapons });
  });
  return {
    trials: runs.length, targetName: T.name, targetModels: T.models.length, targetWounds: W,
    avgPct: pcts.reduce((a, b) => a + b, 0) / n, medianPct: pct(pcts, 0.5), p10Pct: pct(pcts, 0.1), p90Pct: pct(pcts, 0.9),
    margin: margin95(pcts),
    avgKilled: killed.reduce((a, b) => a + b, 0) / n,
    pWipe: pcts.filter((p) => p >= 99.99).length / n,
    perAttacker,
  };
}

/** The whole job in one go (tests and scripts). The page uses `labBase`, `playTrial` and `summarize` itself to stay responsive. */
export function runLab(input: LabInput): LabResult {
  const base = labBase(input);
  const runs: TrialResult[] = [];
  for (let t = 0; t < input.trials; t++) runs.push(playTrial(base, input.mode, t + 1));
  return summarize(input, base, runs);
}

export type { ModelState };
