// Chapter Approved 2026-27 primary missions: Force Disposition matchups, objective actions,
// operation markers and the scoring conditions of all 25 primary cards.
import { deploymentById, MISSIONS, primaryById, type ScoringRule } from './config';
import { bodyTouchesPoly, bodyWhollyInPoly, clamp, dist, gap, pointInPoly, polyCentroid, ptGap, reachOf } from './geometry';
import { askPick, onPick, pointOf } from './picks';
import { alive, boardUnits, emitReact, hasKw, isEngaged, lastRound, log, onBoard, other, phaseKey, pushFx, tableH, tableW, unitById } from './state';
import { plural, whose } from './text';
import type { GameState, ModelState, ObjectiveState, OperationMarker, PlayerId, Pt, TerrainPiece, UnitState } from './types';
import { unitVisibleTo } from './visibility';

export const mulberryPick = (seed: number, n: number) => {
  let t = (seed + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return n ? (((t ^ (t >>> 14)) >>> 0) % n) : 0;
};

// ---------- geometry helpers ----------

/** Every area that is the objective: all the plates under its marker (or its 3" circle in the open). */
export function objectivePolys(s: GameState, o: ObjectiveState) {
  return (o.terrainIds ?? [o.terrainId]).map((id) => s.terrain.find((t) => t.id === id)?.poly).filter((p): p is Pt[] => !!p?.length);
}

const areas = new Map<string, Pt[]>();
/** A player's deployment zone or territory at the size of the table in play, to a tenth of an inch like the terrain. */
const areaOf = (s: GameState, p: PlayerId, what: 'zones' | 'territory'): Pt[] => {
  const role = s.players[p]?.role ?? (p === 0 ? 'attacker' : 'defender'), sx = tableW(s) / 44, sy = tableH(s) / 60, key = `${what}|${s.deploymentId}|${role}|${sx}|${sy}`;
  let poly = areas.get(key);
  if (!poly) {
    areas.set(key, (poly = deploymentById(s.deploymentId)[what][role].map(([x, y]) => ({ x: Math.round(x * sx * 10) / 10, y: Math.round(y * sy * 10) / 10 }))));
  }
  return poly;
};
export const zonePoly = (s: GameState, p: PlayerId): Pt[] => areaOf(s, p, 'zones');
export const territoryPoly = (s: GameState, p: PlayerId): Pt[] => areaOf(s, p, 'territory');

/** Ground that some army rules give power to (Flow of Magic, Shadow of Chaos, Hallowed Ground, Power Matrix): always the army's own deployment
 *  zone; No Man's Land, and the opponent's zone, during a phase at whose start it controls at least half of the objectives there. */
export interface HeldGround { nml: boolean; opp: boolean }
/** Is this point in neither deployment zone? */
export const inNoMansLand = (s: GameState, q: Pt) => !pointInPoly(q, zonePoly(s, 0)) && !pointInPoly(q, zonePoly(s, 1));
/** Worked out the first time it is asked in a phase. */
export function groundHeld(s: GameState, p: PlayerId): HeldGround {
  const P = s.players[p], key = phaseKey(s);
  if (P.ground?.key === key) return P.ground;
  const opp = zonePoly(s, other(p));
  const half = (there: ObjectiveState[]) => there.length > 0 && there.filter((o) => o.controller === p).length * 2 >= there.length;
  P.ground = { key, nml: half(s.objectives.filter((o) => inNoMansLand(s, o))), opp: half(s.objectives.filter((o) => pointInPoly(o, opp))) };
  return P.ground;
}
export const onHeldGround = (s: GameState, p: PlayerId, q: Pt, held = groundHeld(s, p)): boolean =>
  pointInPoly(q, zonePoly(s, p)) || (pointInPoly(q, zonePoly(s, other(p))) ? held.opp : held.nml);

const areaBox = new WeakMap<Pt[], [number, number, number, number]>();
/** Is any part of the model on the area? A model clear of the area's box is out without looking at its edges (this runs for every model and objective after every action). */
function modelOnArea(m: ModelState, poly: Pt[]) {
  let b = areaBox.get(poly);
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const q of poly) { b[0] = Math.min(b[0], q.x); b[1] = Math.min(b[1], q.y); b[2] = Math.max(b[2], q.x); b[3] = Math.max(b[3], q.y); }
    areaBox.set(poly, b);
  }
  const r = reachOf(m) + 1e-3;
  return m.x >= b[0] - r && m.x <= b[2] + r && m.y >= b[1] - r && m.y <= b[3] + r && bodyTouchesPoly(m, 0, poly);
}

/** Is any model of the unit within range of the objective (on its terrain area / baseplate, or within 3" of a marker in the open)? */
export function modelTouchesObjective(m: ModelState, o: ObjectiveState, polys: Pt[][]): boolean {
  if (!polys.length) return Math.hypot(m.x - o.x, m.y - o.y) <= 3 + 20 / 25.4 + (m.r ?? 0.6) + 1e-4;
  return polys.some((p) => modelOnArea(m, p));
}

/** Is any model of the unit within range of the objective (on its terrain area / baseplate, or within 3" of a marker in the open)? */
export const unitInRange = (s: GameState, u: UnitState, o: ObjectiveState) => {
  const polys = objectivePolys(s, o);
  return alive(u).some((m) => modelTouchesObjective(m, o, polys));
};

/** How many OC a model counts (rules that change it are set in by the rules engine); a Battle-shocked unit counts none. */
type OcHook = (s: GameState, u: UnitState) => (m: ModelState) => number;
let ocHook: OcHook = (_s, u) => (m) => (u.battleShocked ? 0 : m.profile.OC ?? 0);
export const setOcHook = (fn: OcHook) => { ocHook = fn; };

export type Touch = { objective: ObjectiveState; count: number; oc: number };

/** The objectives a unit has a model in range of, with how many models and how much OC are there. */
export function unitTouchedObjectives(s: GameState, u: UnitState): Touch[] {
  const result: Touch[] = [];
  const live = alive(u);
  let ocOfModel: ((m: ModelState) => number) | undefined;
  for (const o of s.objectives) {
    const polys = objectivePolys(s, o);
    const on = live.filter((m) => modelTouchesObjective(m, o, polys));
    if (!on.length) continue;
    ocOfModel ??= ocHook(s, u);
    result.push({ objective: o, count: on.length, oc: on.reduce((a, m) => a + ocOfModel!(m), 0) });
  }
  return result;
}

/**
 * A unit that has models on several objectives counts for ONE of them (owner-approved variation, docs/05-tech-debt.md
 * R19). Its player's own pick (`assignedObjective`, the "Counts for" chips) stands while it is still in range. Otherwise,
 * for the whole table at once, the units that have no choice come first, then each unit with a choice (the fewest
 * options first) takes the objective where it does the most for its side:
 *   0. it wins the objective (it is not held without this unit, and is with it)
 *   1. it takes the enemy's hold off it (a tie)
 *   2. a friendly unit holds it already
 *   3. nothing it can do changes it
 * and among equals the one where it has more models, then more OC, then one nobody holds, then the first.
 * So a unit on two objectives holds as many of them as the models there allow, and does not pile onto one a friend holds.
 * The table also holds the levels of control that come out of it (one look at every model, not one per objective).
 */
export type ObjectiveTable = {
  /** the objective each board unit counts for */
  of: Map<string, string | null>;
  /** the OC each side has on each objective, from the units that count for it */
  level: Map<string, [number, number]>;
};
export function objectiveTable(s: GameState): ObjectiveTable {
  const out = new Map<string, string | null>();
  const level = new Map<string, [number, number]>();
  const lv = (o: ObjectiveState) => level.get(o.id) ?? (level.set(o.id, [0, 0]), level.get(o.id)!);
  const choosing: { u: UnitState; touched: Touch[] }[] = [];
  for (const u of boardUnits(s)) {
    const touched = unitTouchedObjectives(s, u);
    const own = u.assignedObjective ? touched.find((x) => x.objective.id === u.assignedObjective) : undefined;
    const fixed = own ?? (touched.length === 1 ? touched[0] : undefined);
    if (fixed) { out.set(u.id, fixed.objective.id); lv(fixed.objective)[u.owner] += fixed.oc; }
    else if (!touched.length) out.set(u.id, null);
    else choosing.push({ u, touched });
  }
  choosing.sort((a, b) => a.touched.length - b.touched.length); // stable: the table's order among equals
  for (const { u, touched } of choosing) {
    const side = u.owner;
    const holds = (o: ObjectiveState, mine: number, theirs: number) => (o.secured === side ? theirs <= mine : mine > theirs);
    const rank = (t: Touch) => {
      const [a, b] = withFloor(t.objective, lv(t.objective));
      const mine = side === 0 ? a : b, theirs = side === 0 ? b : a;
      if (holds(t.objective, mine, theirs)) return 2;
      if (holds(t.objective, mine + t.oc, theirs)) return 0;
      return theirs > mine && mine + t.oc === theirs ? 1 : 3;
    };
    const free = (t: Touch) => t.objective.controller === null && t.objective.secured == null ? 0 : 1;
    let best = touched[0], bestRank = rank(best);
    for (const t of touched.slice(1)) {
      const r = rank(t);
      if (r < bestRank || (r === bestRank && (t.count > best.count || (t.count === best.count && (t.oc > best.oc || (t.oc === best.oc && free(t) < free(best))))))) { best = t; bestRank = r; }
    }
    out.set(u.id, best.objective.id);
    lv(best.objective)[side] += best.oc;
  }
  return { of: out, level };
}

/** The levels of control with what a rule keeps on that objective for one side (`floor`). */
export const withFloor = (o: ObjectiveState, lv: [number, number]): [number, number] =>
  (!o.floor ? lv : o.floor.p === 0 ? [Math.max(lv[0], o.floor.n), lv[1]] : [lv[0], Math.max(lv[1], o.floor.n)]);

/** The objective a unit counts for, or null when it has no model in range of one (see `objectiveTable`). */
export function assignedObjective(s: GameState, u: UnitState): string | null {
  const touched = unitTouchedObjectives(s, u);
  if (!touched.length) return null;
  const own = u.assignedObjective && touched.find((x) => x.objective.id === u.assignedObjective);
  if (own) return own.objective.id;
  if (touched.length === 1) return touched[0].objective.id;
  return objectiveTable(s).of.get(u.id) ?? null;
}

const unitInTerrain = (u: UnitState, t: TerrainPiece) => alive(u).some((m) => bodyTouchesPoly(m, 0, t.poly));
const isOwnHome = (o: ObjectiveState, p: PlayerId) => o.type === 'home' && o.owner === p;
const isEnemyHome = (o: ObjectiveState, p: PlayerId) => o.type === 'home' && o.owner === other(p);
const objInTerritory = (s: GameState, o: ObjectiveState, p: PlayerId) => pointInPoly(o, territoryPoly(s, p));
const ocOf = (u: UnitState) => (u.battleShocked ? 0 : alive(u).reduce((a, m) => a + (m.profile.OC ?? 0), 0));

/** Does this player control the objective, and does this particular unit contribute? */
const unitControls = (s: GameState, u: UnitState, o: ObjectiveState) => o.controller === u.owner && unitInRange(s, u, o) && assignedObjective(s, u) === o.id;

/** The objectives a player has decoyed, triangulated or consecrated: those with their operation marker of that kind. The mission
 *  deck's FAQ: a marker that is removed takes its status with it. */
export const markedObjectives = (s: GameState, p: PlayerId, kind: string) => s.objectives.filter((o) => s.markers.some((m) => m.owner === p && m.kind === kind && m.objId === o.id));
/** The terrain areas a player has trapped (Booby Trap). */
export const trappedAreas = (s: GameState, p: PlayerId) => s.markers.filter((m) => m.owner === p && m.kind === 'trap').map((m) => m.terrainId!);
const markerAt = (s: GameState, o: ObjectiveState, p?: PlayerId) => s.markers.some((m) => (p === undefined || m.owner === p) && standsAt(m, o));
const standsAt = (m: OperationMarker, o: ObjectiveState) => (m.objId ? m.objId === o.id : (o.terrainIds ?? [o.terrainId]).includes(m.terrainId!));
/** The actions of this kind a player's units completed this turn. */
export const doneNow = (s: GameState, p: PlayerId, action: string) => s.players[p].mission.done.filter((d) => d.action === action && d.turn === s.turn);

// ---------- bookkeeping hooks called by the game ----------

/** The start of the battle: a Teleport Homer token for each unit that has one, and the five operation markers of Locate and Deny. */
export function startOfBattle(s: GameState) {
  for (const p of [0, 1] as PlayerId[]) {
    const zone = zonePoly(s, p), home = polyCentroid(zone), byHome = (a: Pt, b: Pt) => dist(a, home) - dist(b, home);
    // a token goes on the own side of the nearest objective of No Man's Land, the next one's at the next objective
    const field = s.objectives.filter((o) => inNoMansLand(s, o)).sort(byHome);
    s.units.filter((u) => u.owner === p && !u.homer && u.status !== 'destroyed' && u.abilities.some((a) => a.name.startsWith('Teleport Homer'))).forEach((u, i) => {
      const o = field[i % field.length], k = 3 / dist(o, home), at = { x: o.x + (home.x - o.x) * k, y: o.y + (home.y - o.y) * k };
      u.homer = at;
      if (u.status === 'reserves') askPick(s, { rule: 'Teleport Homer', key: 'homer', player: p, by: u.id, of: 'point', ids: [`${at.x},${at.y}`], text: 'Move its token with the stick, a finger or a tap. With Rapid Ingress it arrives within 3" of it for 1 CP less' });
    });
    if (s.players[p].primaryId !== 'locate-and-deny' || s.markers.some((m) => m.owner === p && m.kind === 'locate')) continue;
    // the last marker left is the one that scores: the nearest areas are the easiest to hold
    const free = s.terrain.filter((t) => t.kind !== 'objective-area' && !pointInPoly(polyCentroid(t.poly), zone)).sort((a, b) => byHome(polyCentroid(a.poly), polyCentroid(b.poly)));
    askPick(s, { rule: 'Locate and Deny', key: 'locate', player: p, of: 'area', ids: free.map((t) => t.id), n: 5, exact: true, text: 'Put one of your operation markers in five terrain areas. When only one is left and you hold its area, it scores' });
  }
}
onPick('homer', (s, [at], { by }) => {
  const u = unitById(s, by!), q = pointOf(at);
  u.homer = { x: clamp(q.x, 0, tableW(s)), y: clamp(q.y, 0, tableH(s)) };
  log(s, `Teleport Homer: the token of ${u.name} is set up`, 'info', u.owner);
});
onPick('locate', (s, ids, { player }) => {
  for (const id of ids) addMarker(s, player, 'locate', { terrainId: id, at: polyCentroid(s.terrain.find((t) => t.id === id)!.poly) });
  log(s, `Locate and Deny: ${s.players[player].name} places ${plural(ids.length, 'operation marker')}`, 'info', player);
});

function addMarker(s: GameState, owner: PlayerId, kind: string, o: { objId?: string; terrainId?: string; at: Pt }) {
  // the id comes from a counter in the game, not the clock: the same seed and moves give the same game
  s.markerSeq = (s.markerSeq ?? 0) + 1;
  // in the middle of a terrain area; at an objective beside its number, and beside the marker of the other side
  s.markers.push({ id: `mk${s.markerSeq}`, owner, kind, objId: o.objId, terrainId: o.terrainId, x: o.at.x + (o.objId ? (owner ? 0.9 : -0.9) : 0), y: o.at.y + (o.objId ? 1.2 : 0) });
}

/** Start of a player's turn: snapshot positions (for "started the turn within …" conditions) and Punishment's condemned units. */
export function onTurnStart(s: GameState) {
  const snap = { turn: s.turn, inRangeObj: [] as string[], inRangeCentral: [] as string[], inTerrain: {} as Record<string, string[]> };
  for (const u of boardUnits(s)) {
    if (s.objectives.some((o) => unitInRange(s, u, o))) snap.inRangeObj.push(u.id);
    if (s.objectives.some((o) => o.type === 'central' && unitInRange(s, u, o))) snap.inRangeCentral.push(u.id);
    snap.inTerrain[u.id] = s.terrain.filter((t) => t.kind !== 'objective-area' && unitInTerrain(u, t)).map((t) => t.id);
  }
  s.turnStart = snap;
  const p = s.active, M = s.players[p].mission;
  if (s.players[p].primaryId !== 'punishment') return;
  // Punishment: up to three enemy units on objectives and/or that destroyed our units last turn, else any one
  const killers = new Set(s.destroyedByTurn.filter((d) => d.turn === s.turn - 1 && d.owner === p).map((d) => d.killerId));
  const foes = boardUnits(s, other(p)), some = foes.filter((u) => killers.has(u.id) || s.objectives.some((o) => unitInRange(s, u, o)));
  // it pays when one leaves the battlefield: AIRCRAFT do by themselves, then those with the fewest wounds left
  const leaves = (u: UnitState) => (hasKw(u, 'AIRCRAFT') ? 0 : alive(u).reduce((a, m) => a + m.wounds, 0));
  M.condemned = [];
  askPick(s, { rule: 'Punishment', key: 'condemn', player: p, of: 'unit', ids: (some.length ? some : foes).sort((a, b) => leaves(a) - leaves(b)).map((u) => u.id), n: some.length ? 3 : 1, text: 'Condemned until your next turn. 5 VP at the end of a turn in which one of them left the battlefield' });
}
onPick('condemn', (s, ids, { player }) => {
  s.players[player].mission.condemned = ids;
  log(s, `Punishment: ${ids.map((id) => unitById(s, id).name).join(', ')} condemned until the start of the next turn`, 'info', player);
});

/** Record who destroyed a unit (Consecrate, Purge and Secure). */
export function onUnitDestroyed(s: GameState, victim: UnitState, killerId?: string) {
  const rec = s.destroyedByTurn[s.destroyedByTurn.length - 1];
  if (!rec || rec.unitId !== victim.id || !killerId) return;
  const k = s.units.find((u) => u.id === killerId);
  if (!k || k.owner === victim.owner) return;
  rec.killerId = killerId;
  rec.killerNearObj = onBoard(k) && s.objectives.some((o) => unitInRange(s, k, o));
  const P = s.players[k.owner];
  if (P.primaryId === 'consecrate' && !P.mission.consecrationUnits.includes(k.id)) P.mission.consecrationUnits.push(k.id);
}

/** A unit finished a move: pending actions fail; Surveil the Foe removes the opponent's markers near the objective it reached. */
export function onMoveEnd(s: GameState, u: UnitState, kind: string) {
  if (kind !== 'pileIn' && kind !== 'consolidate') {
    const before = s.pendingActions.length;
    s.pendingActions = s.pendingActions.filter((a) => a.unitId !== u.id);
    if (s.pendingActions.length < before) log(s, `${u.name} moved: action failed`, 'info', u.owner);
  }
  if (s.players[u.owner].primaryId === 'surveil-the-foe') {
    for (const o of s.objectives) {
      if (!markerAt(s, o, other(u.owner)) || !unitInRange(s, u, o)) continue;
      s.markers = s.markers.filter((m) => m.owner === u.owner || !standsAt(m, o));
      log(s, `Surveil the Foe: ${u.name} removes the opponent's operation marker from objective ${objName(s, o)}`, 'info', u.owner);
    }
  }
}

// ---------- objective actions ----------

export interface ActionOption {
  action: string; name: string; unitId: string; objId?: string; terrainId?: string; targetId?: string;
  /** where or at whom, in words: "objective 2" */
  at: string;
}

/** Abilities that let units start actions while engaged / after advancing, or shoot after starting one (registered by effects.ts). */
type EligHook = (s: GameState, u: UnitState, what: 'actionWhileEngaged' | 'actionWhileShocked' | 'actionAfterAdvance' | 'actionAfterFallBack' | 'shootAfterAction' | 'actionAfterShooting') => boolean;
let eligHook: EligHook | null = null;
export const setActionEligibilityHook = (fn: EligHook) => { eligHook = fn; };
const may = (s: GameState, u: UnitState, what: Parameters<EligHook>[2]) => !!eligHook?.(s, u, what);

/** Why this unit cannot start an action (core rules 16), or null. */
export function actionBlock(s: GameState, u: UnitState): string | null {
  if (!onBoard(u)) return 'Not on the battlefield';
  if (hasKw(u, 'AIRCRAFT') || hasKw(u, 'FORTIFICATION')) return 'AIRCRAFT/FORTIFICATION';
  if (u.battleShocked && !may(s, u, 'actionWhileShocked')) return 'battle-shocked';
  if (!ocOf(u)) return 'OC is 0';
  if (isEngaged(s, u) && !hasKw(u, 'TITANIC') && !may(s, u, 'actionWhileEngaged')) return 'engaged';
  if (u.move === 'advance' && !may(s, u, 'actionAfterAdvance')) return 'Advanced';
  if (u.move === 'fallback' && !may(s, u, 'actionAfterFallBack')) return 'Fell Back';
  if (u.shotTurn === s.turn && !may(s, u, 'actionAfterShooting')) return 'Already shot this phase';
  if (s.pendingActions.some((a) => a.unitId === u.id) || s.players[u.owner].mission.done.some((d) => d.unitId === u.id && d.turn === s.turn)) return 'Already performed an action this turn';
  return null;
}

/** Actions the active player can start right now (their Shooting phase). */
export function actionOptions(s: GameState, p: PlayerId = s.active): ActionOption[] {
  if (s.phase !== 'shooting' || s.active !== p) return [];
  const P = s.players[p];
  const ids = [primaryById(P.primaryId).action, ...P.secActive.map((x) => MISSIONS.secondaries.find((d) => d.id === x)?.action)].filter((x): x is string => !!x && !!MISSIONS.actions[x]);
  return ids.flatMap((id) => actionOptionsFor(s, p, id));
}

function actionOptionsFor(s: GameState, p: PlayerId, id: string): ActionOption[] {
  const def = MISSIONS.actions[id];
  if (s.round < def.fromRound) return [];
  const started = s.pendingActions.filter((a) => a.player === p && a.action === id && a.turn === s.turn), done = doneNow(s, p, id);
  if (def.limit === 'oncePerTurn' && started.length + done.length) return [];
  const out: ActionOption[] = [];
  for (const u of boardUnits(s, p)) {
    if (actionBlock(s, u) || u.selectedToShoot) continue;
    const offer = (at: string, to: Pick<ActionOption, 'objId' | 'terrainId' | 'targetId'>) => out.push({ action: id, name: def.name, unitId: u.id, ...to, at });
    const place = (o: ObjectiveState) => `objective ${s.objectives.indexOf(o) + 1}`;
    switch (id) {
      case 'booby-trap': {
        const trapped = trappedAreas(s, p), zone = zonePoly(s, p);
        for (const o of s.objectives) if (!isOwnHome(o, p) && !trapped.includes(o.terrainId) && unitInRange(s, u, o)) offer(place(o), { terrainId: o.terrainId, objId: o.id });
        for (const t of s.terrain) {
          if (t.kind === 'objective-area' || t.objectiveId || trapped.includes(t.id) || pointInPoly(polyCentroid(t.poly), zone) || !unitInTerrain(u, t)) continue;
          offer('this terrain area', { terrainId: t.id });
        }
        break;
      }
      case 'plunder': {
        const mine = territoryPoly(s, p);
        for (const t of s.terrain) {
          if (t.kind === 'objective-area' || pointInPoly(polyCentroid(t.poly), mine) || !unitInTerrain(u, t)) continue;
          offer('this terrain area', { terrainId: t.id });
        }
        break;
      }
      case 'cleanse':
      case 'decoy':
      case 'triangulate':
      case 'extract-intelligence':
      case 'secure-asset':
      case 'sabotage': {
        for (const o of s.objectives) {
          if (isOwnHome(o, p) || !unitInRange(s, u, o)) continue;
          if ((id === 'decoy' || id === 'triangulate' || id === 'extract-intelligence') && markerAt(s, o, p)) continue;
          if (started.some((a) => a.objId === o.id)) continue;
          offer(place(o), { objId: o.id });
        }
        break;
      }
      case 'sensor-sweep':
      case 'maintain-control': {
        if (id === 'sensor-sweep' && s.markers.length <= 1) break;
        for (const o of s.objectives) {
          if (o.type === 'central' && unitInRange(s, u, o)) offer(place(o), { objId: o.id });
        }
        break;
      }
      case 'surveil': {
        for (const e of boardUnits(s, other(p))) {
          if (done.some((d) => d.targetId === e.id) || !alive(u).some((m) => alive(e).some((n) => gap(m, n) <= 18) && unitVisibleTo(s, m, e))) continue;
          offer(e.name, { targetId: e.id });
        }
        break;
      }
      case 'vanguard-operation': {
        const terr = territoryPoly(s, other(p));
        for (const t of s.terrain) {
          if (t.kind === 'objective-area' || !pointInPoly(polyCentroid(t.poly), terr) || !unitInTerrain(u, t)) continue;
          offer('this terrain area', { terrainId: t.id });
        }
        break;
      }
    }
  }
  return out;
}

export const objName = (s: GameState, o: ObjectiveState) => `${s.objectives.indexOf(o) + 1} (${o.type === 'home' ? 'home' : o.type})`;

/** Start an action. Immediate ones resolve now; the rest complete at the end of the turn. */
export function startAction(s: GameState, opt: ActionOption) {
  const u = unitById(s, opt.unitId);
  const p = u.owner;
  const P = s.players[p];
  const def = MISSIONS.actions[opt.action];
  emitReact(s, p, 'actionStart', { unitId: u.id }); // BY THOUGHT ALONE
  // cannot shoot (or charge) after starting an action; a TITANIC unit can still shoot (16.01)
  if (!may(s, u, 'shootAfterAction') && !hasKw(u, 'TITANIC')) u.selectedToShoot = true;
  u.cantCharge = true;
  // on screen as a card, like a roll: the player sees the action happen
  pushFx(s, { kind: 'roll', owner: p, title: `${def.name}, ${u.name}`, dice: [], result: def.completes === 'immediately' ? 'Action done' : 'Action started, completes at the end of the turn', good: true });
  if (def.completes === 'immediately') {
    P.mission.done.push({ action: opt.action, unitId: u.id, turn: s.turn, objId: opt.objId, terrainId: opt.terrainId, targetId: opt.targetId });
    if (opt.action === 'booby-trap') addMarker(s, p, 'trap', { objId: opt.objId, terrainId: opt.terrainId, at: polyCentroid(s.terrain.find((x) => x.id === opt.terrainId)!.poly) });
    log(s, opt.targetId ? `${u.name} surveils ${opt.at}` : `${def.name}: ${u.name} ${opt.action === 'plunder' ? 'plunders' : 'traps'} ${opt.objId ? opt.at : 'a terrain area'}`, 'info', p);
    return;
  }
  s.pendingActions.push({ player: p, unitId: u.id, action: opt.action, turn: s.turn, objId: opt.objId, terrainId: opt.terrainId });
  log(s, `${u.name} starts ${def.name}, ${opt.at}`, 'info', p);
}

/** End of the active player's turn: complete actions, consecrate objectives. Called before scoring. */
export function onTurnEnd(s: GameState) {
  const p = s.active;
  const P = s.players[p];
  for (const a of s.pendingActions.filter((x) => x.player === p)) {
    const u = s.units.find((x) => x.id === a.unitId);
    const def = MISSIONS.actions[a.action];
    // Core FAQ: battle-shocked after starting stops the action, unless a rule lets the unit start one while battle-shocked
    if (!u || !onBoard(u) || (u.battleShocked && !may(s, u, 'actionWhileShocked'))) { log(s, `${def.name} failed`, 'info', p); continue; }
    const o = a.objId ? s.objectives.find((x) => x.id === a.objId) : undefined;
    let ok = false;
    if (def.completes === 'endOfTurnIfControl') ok = !!o && unitControls(s, u, o);
    if (def.completes === 'endOfTurnIfNoEnemyInArea') {
      const t = s.terrain.find((x) => x.id === a.terrainId);
      ok = !!t && !boardUnits(s, other(p)).some((e) => unitInTerrain(e, t));
    }
    if (!ok) { log(s, `${whose(u.name)} ${def.name} failed: ${o ? 'it does not control the objective' : 'an enemy unit is in the terrain area'}`, 'info', p); continue; }
    P.mission.done.push({ action: a.action, unitId: u.id, turn: s.turn, objId: a.objId, terrainId: a.terrainId });
    if (o && ['decoy', 'triangulate', 'extract-intelligence', 'maintain-control'].includes(a.action)) addMarker(s, p, a.action, { objId: o.id, at: o });
    log(s, `${u.name}: ${def.name} completed`, 'info', p);
    if (a.action === 'sensor-sweep') askPick(s, {
      rule: def.name, key: 'sweep', player: p, by: u.id, of: 'area', text: 'Take one operation marker off the battlefield. When only one is left, it scores for the side that holds its area',
      // one in an area the player holds stays the longest
      ids: s.markers.flatMap((m) => m.terrainId ?? []).sort((x, y) => Number(holdsArea(s, p, x)) - Number(holdsArea(s, p, y))),
    });
  }
  s.pendingActions = s.pendingActions.filter((x) => x.player !== p);
  if (P.primaryId === 'consecrate') {
    for (const id of [...P.mission.consecrationUnits]) {
      const u = s.units.find((x) => x.id === id);
      if (!u || !onBoard(u)) continue;
      const o = s.objectives
        .filter((x) => !isOwnHome(x, p) && !markerAt(s, x, p) && unitInRange(s, u, x))
        .sort((a, b) => Number(isEnemyHome(b, p)) - Number(isEnemyHome(a, p)))[0];
      if (!o) continue;
      P.mission.consecrationUnits = P.mission.consecrationUnits.filter((x) => x !== id);
      addMarker(s, p, 'consecrate', { objId: o.id, at: o });
      log(s, `${u.name} consecrates objective ${objName(s, o)}`, 'info', p);
    }
  }
}

onPick('sweep', (s, [id]) => { s.markers = s.markers.filter((m) => m.terrainId !== id); });

// ---------- scoring conditions ----------

/** Units of this player in the terrain area and none of the enemy. */
const holdsArea = (s: GameState, p: PlayerId, id: string) => {
  const t = s.terrain.find((x) => x.id === id)!, there = (q: PlayerId) => boardUnits(s, q).some((u) => unitInTerrain(u, t));
  return there(p) && !there(other(p));
};
/** The only operation marker left of `owner` lies in an area this player holds. */
function markerHeld(s: GameState, p: PlayerId, owner: PlayerId): boolean {
  const left = s.markers.filter((m) => m.owner === owner);
  return left.length === 1 && !!left[0].terrainId && holdsArea(s, p, left[0].terrainId);
}

export function tableQuarters(s: GameState, p: PlayerId, counts = (_: UnitState) => true): number {
  const W = tableW(s), H = tableH(s);
  const c = { x: W / 2, y: H / 2 };
  const quarters = new Set<number>();
  for (const u of boardUnits(s, p)) {
    const ms = alive(u);
    if (!counts(u) || ms.some((m) => ptGap(m, c) <= 6)) continue;
    const q = (m: Pt) => (m.x < W / 2 ? 0 : 1) + (m.y < H / 2 ? 0 : 2);
    const q0 = q(ms[0]);
    if (ms.every((m) => q(m) === q0 && (Math.abs(m.x - W / 2) >= m.r) && (Math.abs(m.y - H / 2) >= m.r))) quarters.add(q0);
  }
  return quarters.size;
}

export function evalCondition(s: GameState, p: PlayerId, c: string): number {
  const mine = s.objectives.filter((o) => o.controller === p);
  const theirs = s.objectives.filter((o) => o.controller === other(p));
  const M = s.players[p].mission;
  const killsThisTurn = s.destroyedByTurn.filter((d) => d.turn === s.turn && d.owner === other(p));
  const lossesLastTurn = s.destroyedByTurn.filter((d) => d.turn === s.turn - 1 && d.owner === p).length;
  const snap = s.turnStart && s.turnStart.turn === s.turn ? s.turnStart : null;
  const done = (action: string) => doneNow(s, p, action), marked = (kind: string) => markedObjectives(s, p, kind);
  switch (c) {
    case 'controlMoreThanOpponent': return mine.length > theirs.length ? 1 : 0;
    case 'perObjectiveControlled': return mine.length;
    case 'perObjectiveControlledExclHome': return mine.filter((o) => !isOwnHome(o, p)).length;
    case 'perNonHomeIfHomeControlled': return mine.some((o) => isOwnHome(o, p)) ? mine.filter((o) => !isOwnHome(o, p)).length : 0;
    case 'controlCentral': return mine.some((o) => o.type === 'central') ? 1 : 0;
    case 'control2Plus': return mine.length >= 2 ? 1 : 0;
    case 'control3Plus': return mine.length >= 3 ? 1 : 0;
    case 'control4Plus': return mine.length >= 4 ? 1 : 0;
    case 'controlAnyExclHome': return mine.some((o) => !isOwnHome(o, p)) ? 1 : 0;
    case 'controlAnyExclHomes': return mine.some((o) => o.type !== 'home') ? 1 : 0;
    case 'controlEnemyHome': return mine.some((o) => isEnemyHome(o, p)) ? 1 : 0;
    case 'controlCentralAndExpansion': return mine.some((o) => o.type === 'central') && mine.some((o) => o.type === 'expansion') ? 1 : 0;
    case 'perControlledInEnemyTerritory': return mine.filter((o) => objInTerritory(s, o, other(p))).length;
    case 'newObjectiveThisTurnExclHome': return s.objectives.some((o, i) => !isOwnHome(o, p) && o.controller === p && s.controlAtTurnStart[i] !== p) ? 1 : 0;
    case 'enemyUnitDestroyedThisTurn': return killsThisTurn.length ? 1 : 0;
    case 'perEnemyDestroyedThisTurn': return killsThisTurn.length;
    case 'moreKillsThanLossesLastTurn': return killsThisTurn.length > lossesLastTurn ? 1 : 0;
    case 'killAtObjective': return killsThisTurn.some((d) => d.killerNearObj || snap?.inRangeObj.includes(d.unitId)) ? 1 : 0;
    case 'killStartedInRangeOfObjective': return killsThisTurn.some((d) => snap?.inRangeObj.includes(d.unitId)) ? 1 : 0;
    case 'killStartedInRangeOfCentral': return killsThisTurn.some((d) => snap?.inRangeCentral.includes(d.unitId)) ? 1 : 0;
    case 'killStartedInTerrain': return killsThisTurn.some((d) => (snap?.inTerrain[d.unitId] ?? []).length > 0) ? 1 : 0;
    case 'killStartedInTrapped': return killsThisTurn.some((d) => (snap?.inTerrain[d.unitId] ?? []).some((t) => trappedAreas(s, p).includes(t))) ? 1 : 0;
    // destroyed, or on the battlefield when the turn began and now inside a transport or back in Reserves
    case 'condemnedLeftThisTurn': return M.condemned.some((id) => killsThisTurn.some((d) => d.unitId === id) || (snap?.inTerrain[id] && !onBoard(unitById(s, id)))) ? 1 : 0;
    case 'consecratedCount': return marked('consecrate').length;
    case 'enemyHomeConsecrated': return marked('consecrate').some((o) => isEnemyHome(o, p)) ? 1 : 0;
    case 'perTrappedThisTurn': return done('booby-trap').length;
    case 'perTrappedThisTurnObjective': return done('booby-trap').filter((d) => d.objId).length;
    case 'perDecoyed': return marked('decoy').length;
    case 'perDecoyedInEnemyTerritory': return marked('decoy').filter((o) => objInTerritory(s, o, other(p))).length;
    case 'decoyed4Plus': return marked('decoy').length >= 4 ? 1 : 0;
    case 'onlyOneOwnMarkerHeld': return markerHeld(s, p, p) ? 1 : 0;
    case 'onlyOneOpponentMarkerHeld': return markerHeld(s, p, other(p)) ? 1 : 0;
    case 'tableQuarters': return tableQuarters(s, p);
    case 'triangulatedCount': return marked('triangulate').length;
    case 'surveilledUnprotected': {
      const safe = (u: UnitState) => onBoard(u) && s.objectives.some((o) => markerAt(s, o) && unitInRange(s, u, o));
      return done('surveil').some((d) => d.targetId && !safe(unitById(s, d.targetId))) ? 1 : 0;
    }
    case 'noOpponentMarkers': return s.markers.some((m) => m.owner === other(p)) ? 0 : 1;
    case 'perExtractThisTurn': return done('extract-intelligence').length;
    case 'ownMarkers3Plus': return s.markers.filter((m) => m.owner === p).length >= 3 ? 1 : 0;
    case 'ownMarkerAtEnemyHome': return s.objectives.some((o) => isEnemyHome(o, p) && markerAt(s, o, p)) ? 1 : 0;
    case 'noEnemyInYourTerritory': { const terr = territoryPoly(s, p); return boardUnits(s, other(p)).some((u) => alive(u).every((m) => bodyWhollyInPoly(m, terr))) ? 0 : 1; }
    case 'securedAssetThisTurn': return done('secure-asset').length ? 1 : 0;
    case 'ownMarkersAtControlledCentral': return s.markers.filter((m) => m.owner === p && mine.some((o) => o.type === 'central' && standsAt(m, o))).length;
    case 'sensorSweepThisTurn': return done('sensor-sweep').length ? 1 : 0;
    case 'vanguardThisTurn': return done('vanguard-operation').length ? 1 : 0;
    case 'perSabotageThisTurn': return done('sabotage').length;
    // the card asks where the unit is, not which objective it sabotaged
    case 'perSabotageInEnemyTerritory': {
      const there = s.objectives.filter((o) => objInTerritory(s, o, other(p)));
      return done('sabotage').filter((d) => { const u = unitById(s, d.unitId); return onBoard(u) && there.some((o) => unitInRange(s, u, o)); }).length;
    }
    default: return 0;
  }
}

export function ruleActive(r: ScoringRule, round: number, timing: string, last = 5): boolean {
  const minRound = Math.min(...r.rounds);
  const maxRound = Math.max(...r.rounds);
  if (round < minRound || round > maxRound) return false;
  if (timing === 'endOfBattle') return r.when === 'endOfBattle';
  if (r.when === 'endOfAnyTurn') return timing === 'endOfAnyTurn';
  if (round === last && r.round5When) return r.round5When === timing;
  return r.when === timing;
}

/** VP a rule is worth right now (before caps). */
export function ruleValue(s: GameState, p: PlayerId, r: ScoringRule): number {
  const n = evalCondition(s, p, r.condition);
  let vp = 0;
  if (r.tiers) {
    for (const [min, v] of r.tiers) if (n >= min) vp = v;
  } else vp = n * r.vp;
  if (vp && r.bonus) vp += evalCondition(s, p, r.bonus.condition) * r.bonus.vp;
  return vp;
}

export function scorePrimary(s: GameState, timing: 'endOfYourCommandPhase' | 'endOfYourTurn' | 'endOfBattle' | 'endOfAnyTurn', player: PlayerId) {
  const P = s.players[player];
  const prim = primaryById(P.primaryId);
  for (const r of prim.scoring) {
    if (!ruleActive(r, s.round, timing, lastRound(s))) continue;
    let vp = ruleValue(s, player, r);
    if (!vp) continue;
    const roundCap = timing === 'endOfBattle' ? Infinity : MISSIONS.vpCaps.primaryPerRound - P.vpByRound[s.round];
    vp = Math.max(0, Math.min(vp, roundCap, MISSIONS.vpCaps.primaryTotal - P.vp));
    if (!vp) continue;
    P.vp += vp;
    if (timing !== 'endOfBattle') P.vpByRound[s.round] += vp;
    log(s, `${P.name} +${vp} VP (${prim.name}: ${r.text})`, 'vp', player);
  }
}
