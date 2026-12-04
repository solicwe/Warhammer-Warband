// Damage Lab: put one unit of a roster in front of any number of units of another (or the same) roster and see what they do to it.
// It plays the real attack sequence (the same engine calls a bot game uses: detachment rules, Enhancements, abilities, re-rolls, Feel No Pain)
// a few hundred times with different dice, so the numbers are as honest as the game itself, not a hand-made formula.
import { buildFightPools, buildShootPools, finishAttack, meleeWeapons, startAttack, stepAttack, type ShootOptions } from '../engine/attack';
import { botOffensiveStratagem } from './botStrats';
import { botAfterShootStratagems } from './botPlus';
import { groupOf, groupRoot } from '../engine/armyGroups';
import { buildUnits, newUid } from '../engine/army';
import { autoCharge, autoPileMove, createGame, formationAt, listDisposition, placeUnit } from '../engine/game';
import { alive, lastRound, unitById, unitDistance } from '../engine/state';
import { unitSelected } from '../rules-engine/activations';
import { autoSelectToShoot } from './autoPlay';
import type { ArmyList, ArmyUnitEntry, FactionData, GameState, ModelState, UnitState, WeaponProfileData } from '../engine/types';

export type LabMode = 'shoot' | 'charge' | 'both';

/** One roster's attackers: the roster, its faction and which of its units (a unit and everything joined to it), each `copies` times. */
export interface LabFire {
  /** ranged weapons that do not fire in the test (by weapon name) */
  off?: string[];
  /** the melee weapon the unit fights with (a model fights with one; 04.01), by weapon name; else the best for the target */
  melee?: string;
  /** the unit does not attack: it stays on the table for its Auras and abilities (a Psyker next to Sekhetar Robots) */
  support?: boolean;
  /** the profile fired of a weapon that has several (Supercharge, strike or sweep), by weapon name: the index in its profiles */
  profile?: Record<string, number>;
}
export interface LabGroup {
  name: string; list: ArmyList; faction: FactionData; picks: { uid: string; copies: number }[];
  /** the round these attackers act in (0 = the first): a later round finds the target as the earlier ones left it; units shoot again each round */
  round?: number;
  /** which weapons fire and how, by the roster uid of the unit (every copy of it fires the same) */
  fire?: Record<string, LabFire>;
}

export interface LabInput {
  /** attackers from one or more rosters (a roster of another faction too): each roster plays by its own rules, one after the other, on the same target */
  groups: LabGroup[];
  /** the roster of the target and the unit in it */
  target: { list: ArmyList; faction: FactionData; uid: string };
  mode: LabMode;
  /** inches from the target to the shooters (edge to edge, the nearest model) */
  distance: number;
  /** the target stands in cover */
  cover: boolean;
  /** the shooters did not move (Heavy) */
  stationary: boolean;
  /** the bot's stratagems and Command Re-rolls are on (Command points given to the attackers) */
  stratagems: boolean;
  trials: number;
}

export interface LabWeaponResult { name: string; avgPct: number; avgKilled: number }
export interface LabAttackerResult { name: string; army: string; round: number; copies: number; avgPct: number; avgKilled: number; weapons: LabWeaponResult[] }
export interface LabResult {
  trials: number;
  targetName: string;
  targetModels: number;
  targetWounds: number;
  /** damage as a share of the unit's wounds (0-100): the average, the middle and the spread of the trials */
  avgPct: number;
  medianPct: number;
  p10Pct: number;
  p90Pct: number;
  avgKilled: number;
  /** the share of trials where nothing of the unit is left */
  pWipe: number;
  /** trials that left the target with 0-10%, 10-20% ... 90-100% of its wounds lost; the last also holds 100% */
  histogram: number[];
  perAttacker: LabAttackerResult[];
  /** the average damage and models killed after each round (from the first round on): what is left to do before the next one */
  rounds: { round: number; avgPct: number; avgKilled: number }[];
  notes: string[];
}

/** What `autoShoot` does up to the dice: the bot's stratagem for the attack, the pools, the start of the attack. False when nothing can fire. */
function startShoot(s: GameState, attackerId: string, targetId: string, opt: ShootOptions): boolean {
  const u = unitById(s, attackerId);
  botOffensiveStratagem(s, u, 'shoot', [unitById(s, targetId)]);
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

export interface LabWeapon { name: string; melee: boolean; /** how many models of the unit carry it */ models: number; profiles: { name: string; stats: string }[] }
const stats = (p: WeaponProfileData) => `${p.range === 'Melee' || p.range === null ? '' : `${p.range}" `}A${p.A} ${p.skill ? `${p.skill}+ ` : ''}S${p.S ?? '-'} AP${p.AP} D${p.D}${p.abilities.length ? ` · ${p.abilities.join(', ')}` : ''}`;
/** The weapons a unit of the roster (with whoever is joined to it) brings, as the game would give them to its models: what the test may turn off. */
export function unitWeapons(list: ArmyList, faction: FactionData, uid: string): LabWeapon[] {
  const { list: one } = attackerList(list, [{ uid, copies: 1 }]);
  const u = buildUnits(one, faction, 0)[0];
  const out = new Map<string, LabWeapon>();
  for (const m of u?.models ?? []) {
    const melee = new Set(meleeWeapons(m).map((w) => w.name));
    for (const w of m.weapons) {
      const row = out.get(w.name) ?? { name: w.name, melee: melee.has(w.name), models: 0, profiles: w.profiles.map((p) => ({ name: p.name, stats: stats(p) })) };
      row.models++;
      out.set(w.name, row);
    }
  }
  return [...out.values()];
}

export interface LabAttacker { id: string; name: string; army: string; round: number; copy: number; /** the unit's uid in its roster */ src: string; fire?: LabFire }
/** One game state per roster of attackers, each with the target and that roster's attackers laid out on a flat, empty table. Every trial starts from copies of them. */
export interface LabBase { groups: { s: GameState; attackers: LabAttacker[]; round: number }[]; targetId: string }

function groupState(input: LabInput, g: LabGroup): { s: GameState; attackers: LabAttacker[]; targetId: string } {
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
  s.players[0].cp = input.stratagems ? CP_FOR_STRATAGEMS : 0;
  // the bot spends a Command point on a stratagem only when it is worth more than the point is worth later: on the last turn of the
  // battle a point not spent is lost, so the stratagems that add damage are all used (the most a person could do with the points)
  if (input.stratagems) { s.round = lastRound(s); s.firstPlayer = 1; }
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
    attackers.push({ id: u.id, name: root?.name ?? u.name, army: g.name, round: g.round ?? 0, copy: root?.copy ?? 1, src: root?.src ?? '', fire: g.fire?.[root?.src ?? ''] });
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
  });
  if (input.cover) T.buffs.push({ kind: 'cover', until: 'phase' } as never);
  return { s, attackers, targetId: T.id };
}

export function labBase(input: LabInput): LabBase {
  const built = input.groups.filter((g) => g.picks.length).map((g) => groupState(input, g));
  if (!built.length) throw new Error('Pick at least one attacker');
  return { groups: built.map((b, i) => ({ s: b.s, attackers: b.attackers, round: input.groups.filter((g) => g.picks.length)[i].round ?? 0 })), targetId: built[0].targetId };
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
  const offset = base.groups.map((_, gi) => base.groups.slice(0, gi).reduce((n, g) => n + g.attackers.length, 0));
  const pass = (kind: 'shoot' | 'fight', round: number) => {
    states.forEach((s, gi) => {
      if (base.groups[gi].round !== round) return;
      let at = offset[gi];
      takeOver(gi);
      s.phase = kind === 'shoot' ? 'shooting' : 'fight';
      if (kind === 'fight' && alive(T(gi)).length) engage(s, base.groups[gi].attackers, base.targetId, true);
      base.groups[gi].attackers.forEach((a) => {
        const idx = at++;
        if (!alive(T(gi)).length || a.fire?.support) return;
        const u = unitById(s, a.id);
        const before = { w: woundsLeft(T(gi)), m: alive(T(gi)).length };
        if (kind === 'shoot') {
          autoSelectToShoot(s, u);
          const opt = { mode: 'normal' as const, skipWeapons: a.fire?.off, profile: a.fire?.profile };
          // the attack is played step by step so each weapon's share can be written down (autoShoot would roll it all at once)
          if (!startShoot(s, u.id, base.targetId, opt)) return;
          resolveTracked(s, () => T(gi), weapons[idx]);
          finishAttack(s);
          if (!s.window && !s.attack) botAfterShootStratagems(s, unitById(s, a.id));
        } else {
          unitSelected(s, u, 'fight');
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
  // round by round: every roster of a round shoots, then charges; the next round finds the target as that one left it
  for (const round of [...new Set(base.groups.map((g) => g.round))].sort((a, b) => a - b)) {
    if (mode !== 'charge') pass('shoot', round);
    if (mode !== 'shoot') pass('fight', round);
  }
  return { lost, killedBy: killed, weapons };
}

const pct = (xs: number[], q: number) => { const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0; };

/** Sums the trials up. */
export function summarize(input: LabInput, base: LabBase, runs: TrialResult[]): LabResult {
  const T = unitById(base.groups[0].s, base.targetId);
  const W = woundsMax(T);
  const totals = runs.map((r) => Math.min(W, r.lost.reduce((a, b) => a + b, 0)));
  const killed = runs.map((r) => Math.min(T.models.length, r.killedBy.reduce((a, b) => a + b, 0)));
  const pcts = totals.map((x) => (100 * x) / W);
  const histogram = Array.from({ length: 10 }, () => 0);
  for (const p of pcts) histogram[Math.min(9, Math.floor(p / 10))]++;
  const n = runs.length || 1;
  const perAttacker: LabAttackerResult[] = [];
  base.groups.flatMap((g) => g.attackers).forEach((a, i) => {
    const avgPct = (100 * runs.reduce((acc, r) => acc + r.lost[i], 0)) / n / W;
    const avgKilled = runs.reduce((acc, r) => acc + r.killedBy[i], 0) / n;
    const names = [...new Set(runs.flatMap((r) => Object.keys(r.weapons[i])))];
    const weapons = names.map((name) => ({ name, avgPct: (100 * runs.reduce((acc, r) => acc + (r.weapons[i][name]?.lost ?? 0), 0)) / n / W, avgKilled: runs.reduce((acc, r) => acc + (r.weapons[i][name]?.killed ?? 0), 0) / n }));
    const existing = perAttacker.find((x) => x.name === a.name && x.army === a.army && x.round === a.round);
    if (existing) {
      existing.copies++; existing.avgPct += avgPct; existing.avgKilled += avgKilled;
      for (const w of weapons) { const e = existing.weapons.find((x) => x.name === w.name); if (e) { e.avgPct += w.avgPct; e.avgKilled += w.avgKilled; } else existing.weapons.push(w); }
    } else perAttacker.push({ name: a.name, army: a.army, round: a.round, copies: 1, avgPct, avgKilled, weapons });
  });
  // what the target has lost after each round (the damage of the attackers of that round and the ones before)
  const all = base.groups.flatMap((g) => g.attackers);
  const rounds = [...new Set(all.map((a) => a.round))].sort((x, y) => x - y).map((round) => {
    const upTo = (r: TrialResult) => ({ lost: Math.min(W, all.reduce((acc, a, i) => acc + (a.round <= round ? r.lost[i] : 0), 0)), killed: Math.min(T.models.length, all.reduce((acc, a, i) => acc + (a.round <= round ? r.killedBy[i] : 0), 0)) });
    return { round, avgPct: (100 * runs.reduce((acc, r) => acc + upTo(r).lost, 0)) / n / W, avgKilled: runs.reduce((acc, r) => acc + upTo(r).killed, 0) / n };
  });
  const notes: string[] = [];
  if (rounds.length > 1) notes.push('Rounds: each round the units act again; a later round finds the target as the earlier ones left it.');
  if (input.mode !== 'shoot') notes.push('Charge: every attacker is set round the target and piles in; the target does not hit back.');
  if (base.groups.length > 1) notes.push('Several armies: each plays by its own detachment and rules, shooting in the order listed; what one takes off the target the next finds gone.');
  if (!input.stratagems) notes.push('No Command points: no stratagems or Command Re-rolls are used.');
  return {
    trials: runs.length, targetName: T.name, targetModels: T.models.length, targetWounds: W,
    avgPct: pcts.reduce((a, b) => a + b, 0) / n, medianPct: pct(pcts, 0.5), p10Pct: pct(pcts, 0.1), p90Pct: pct(pcts, 0.9),
    avgKilled: killed.reduce((a, b) => a + b, 0) / n,
    pWipe: pcts.filter((p) => p >= 99.99).length / n,
    histogram, perAttacker, rounds, notes,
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
