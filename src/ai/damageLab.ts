// Damage Lab: put one unit of a roster in front of any number of units of another (or the same) roster and see what they do to it.
// It plays the real attack sequence (the same engine calls a bot game uses: detachment rules, Enhancements, abilities, re-rolls, Feel No Pain)
// a few hundred times with different dice, so the numbers are as honest as the game itself, not a hand-made formula.
import { buildFightPools, finishAttack, resolveAll, startAttack } from '../engine/attack';
import { groupOf, groupRoot } from '../engine/armyGroups';
import { newUid } from '../engine/army';
import { autoCharge, autoPileMove, createGame, formationAt, listDisposition, placeUnit } from '../engine/game';
import { alive, lastRound, unitById, unitDistance } from '../engine/state';
import { unitSelected } from '../rules-engine/activations';
import { autoSelectToShoot, autoShoot } from './autoPlay';
import type { ArmyList, ArmyUnitEntry, FactionData, GameState, ModelState, UnitState } from '../engine/types';

export type LabMode = 'shoot' | 'charge' | 'both';

export interface LabInput {
  /** the roster the attackers belong to, and which units of it (a unit and everything joined to it), each as many times as `copies` */
  attackers: { list: ArmyList; faction: FactionData; picks: { uid: string; copies: number }[] };
  /** the roster of the target and the unit in it */
  target: { list: ArmyList; faction: FactionData; uid: string };
  mode: LabMode;
  /** inches from the target to the shooters (edge to edge, about) */
  distance: number;
  /** the target stands in cover */
  cover: boolean;
  /** the shooters did not move (Heavy) */
  stationary: boolean;
  /** the bot's stratagems and Command Re-rolls are on (Command points given to the attackers) */
  stratagems: boolean;
  trials: number;
}

export interface LabAttackerResult { name: string; copies: number; avgPct: number; avgKilled: number }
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
  notes: string[];
}

const RANGE_TABLE = { x: 22, y: 30 };
const CP_FOR_STRATAGEMS = 6;

const woundsLeft = (u: UnitState) => alive(u).reduce((a, m) => a + m.wounds, 0);
const woundsMax = (u: UnitState) => u.models.reduce((a, m) => a + (m.profile.W || 1), 0);

/** The attackers' list: the picked units with whatever is joined to them, repeated `copies` times, ready to play in one spot. */
export function attackerList(list: ArmyList, picks: { uid: string; copies: number }[]): { list: ArmyList; roots: { uid: string; name: string; copy: number }[] } {
  const units: ArmyUnitEntry[] = [];
  const roots: { uid: string; name: string; copy: number }[] = [];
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
      roots.push({ uid: map.get(groupRoot(list, root).uid)!, name: root.datasheet, copy: c + 1 });
    }
  }
  return { list: { ...list, units, name: list.name || 'Attackers' }, roots };
}

/** One game state with the target and the attackers laid out on a flat, empty table. Every trial starts from a copy of it. */
export function labState(input: LabInput): { s: GameState; attackers: { id: string; name: string; copy: number }[]; targetId: string } {
  const { list: aList, roots } = attackerList(input.attackers.list, input.attackers.picks);
  const targetEntry = input.target.list.units.find((u) => u.uid === input.target.uid);
  if (!targetEntry) throw new Error('The target unit is not in its army');
  const tGroup = groupOf(input.target.list, groupRoot(input.target.list, targetEntry));
  const tList: ArmyList = { ...input.target.list, units: tGroup.map((g) => { const e = structuredClone(g); delete (e as { embarkIn?: string }).embarkIn; delete (e as { reserve?: string }).reserve; return e; }) };
  const s = createGame({
    lists: [aList, tList], factions: [input.attackers.faction, input.target.faction], names: ['Attackers', 'Target'], seed: 1,
    dispositions: [listDisposition(aList, input.attackers.faction), listDisposition(tList, input.target.faction)],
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
  const attackers: { id: string; name: string; copy: number }[] = [];
  // the attackers stand round the target on an arc, every one `distance` inches (edge to edge) from it; a shorter arc than the
  // table is wide is not needed, so the arc may run past the table edge: only the shooting is played here
  const radius = (u: UnitState) => Math.max(...alive(u).map((m) => Math.hypot(m.x - unitCenter(u).x, m.y - unitCenter(u).y) + (m.r ?? 0.6)));
  const R0 = input.distance + radius(T) + 2;
  const step = mine.length > 1 ? Math.min(8 / R0, (Math.PI * 2) / mine.length) : 0;
  mine.forEach((u, i) => {
    const root = roots.find((r) => `p0-${r.uid}` === u.id);
    attackers.push({ id: u.id, name: root?.name ?? u.name, copy: root?.copy ?? 1 });
    const ang = Math.PI / 2 + (i - (mine.length - 1) / 2) * step;
    const at = (d: number) => ({ x: RANGE_TABLE.x + Math.cos(ang) * d, y: RANGE_TABLE.y + Math.sin(ang) * d });
    let d = R0 + radius(u);
    for (let k = 0; k < 4; k++) {
      placeUnit(s, u, formationAt(u, at(d), true));
      d -= unitDistance(u, T) - input.distance;
    }
    placeUnit(s, u, formationAt(u, at(d), true));
    u.setUpTurn = -10;
    u.move = input.stationary ? 'stationary' : 'normal';
  });
  if (input.cover) T.buffs.push({ kind: 'cover', until: 'phase' } as never);
  return { s, attackers, targetId: T.id };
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

/** The shooting and the fighting of one trial. Returns what each attacker took off the target. */
export function playTrial(base: GameState, attackers: { id: string }[], targetId: string, mode: LabMode, seed: number): { lost: number[]; killedBy: number[] } {
  const s = structuredClone(base);
  s.rng = (seed * 2654435761) >>> 0 || 1;
  const T = () => unitById(s, targetId);
  const lost: number[] = attackers.map(() => 0);
  const killed: number[] = attackers.map(() => 0);
  const track = (i: number, before: { w: number; m: number }) => { lost[i] += before.w - woundsLeft(T()); killed[i] += before.m - alive(T()).length; };
  if (mode !== 'charge') {
    s.phase = 'shooting';
    attackers.forEach((a, i) => {
      if (!alive(T()).length) return;
      const u = unitById(s, a.id);
      const before = { w: woundsLeft(T()), m: alive(T()).length };
      autoSelectToShoot(s, u);
      autoShoot(s, u.id, targetId, { mode: 'normal' });
      track(i, before);
    });
  }
  if (mode !== 'shoot' && alive(T()).length) {
    s.phase = 'fight';
    engage(s, attackers, targetId, true);
    attackers.forEach((a, i) => {
      if (!alive(T()).length) return;
      const u = unitById(s, a.id);
      const before = { w: woundsLeft(T()), m: alive(T()).length };
      unitSelected(s, u, 'fight');
      const r = buildFightPools(s, u.id, targetId);
      if (r.error || !r.pools.length) return;
      startAttack(s, 'fight', u.id, targetId, r.pools);
      if (!s.attack) return;
      resolveAll(s);
      finishAttack(s);
      track(i, before);
    });
  }
  return { lost, killedBy: killed };
}

const pct = (xs: number[], q: number) => { const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0; };

/** Runs `input.trials` trials (a chunk at a time, so the page can show progress) and sums them up. */
export function summarize(input: LabInput, base: ReturnType<typeof labState>, runs: { lost: number[]; killedBy: number[] }[]): LabResult {
  const T = unitById(base.s, base.targetId);
  const W = woundsMax(T);
  const totals = runs.map((r) => Math.min(W, r.lost.reduce((a, b) => a + b, 0)));
  const killed = runs.map((r) => r.killedBy.reduce((a, b) => a + b, 0));
  const pcts = totals.map((t) => (100 * t) / W);
  const histogram = Array.from({ length: 10 }, () => 0);
  for (const p of pcts) histogram[Math.min(9, Math.floor(p / 10))]++;
  const n = runs.length || 1;
  const perAttacker: LabAttackerResult[] = [];
  base.attackers.forEach((a, i) => {
    const existing = perAttacker.find((x) => x.name === a.name);
    const avgPct = (100 * runs.reduce((acc, r) => acc + r.lost[i], 0)) / n / W;
    const avgKilled = runs.reduce((acc, r) => acc + r.killedBy[i], 0) / n;
    if (existing) { existing.copies++; existing.avgPct += avgPct; existing.avgKilled += avgKilled; } else perAttacker.push({ name: a.name, copies: 1, avgPct, avgKilled });
  });
  const notes: string[] = [];
  if (input.mode !== 'shoot') notes.push('Charge: every attacker is set round the target and piles in; the target does not hit back.');
  if (!input.stratagems) notes.push('No Command points: no stratagems or Command Re-rolls are used.');
  return {
    trials: runs.length, targetName: T.name, targetModels: T.models.length, targetWounds: W,
    avgPct: pcts.reduce((a, b) => a + b, 0) / n, medianPct: pct(pcts, 0.5), p10Pct: pct(pcts, 0.1), p90Pct: pct(pcts, 0.9),
    avgKilled: killed.reduce((a, b) => a + b, 0) / n,
    pWipe: pcts.filter((p) => p >= 99.99).length / n,
    histogram, perAttacker, notes,
  };
}

/** The whole job in one go (tests and scripts). The page uses `labState`, `playTrial` and `summarize` itself to stay responsive. */
export function runLab(input: LabInput): LabResult {
  const base = labState(input);
  const runs: { lost: number[]; killedBy: number[] }[] = [];
  for (let t = 0; t < input.trials; t++) runs.push(playTrial(base.s, base.attackers, base.targetId, input.mode, t + 1));
  return summarize(input, base, runs);
}

export type { ModelState };
