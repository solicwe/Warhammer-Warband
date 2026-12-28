// Battle flow: setup, deployment, the five phases, objectives and mission scoring.
import { addCondition, arrivalDenied, deepStrikeDistance, deepStrikeKeep, deepStrikeZoneOk, emit, moveBlock, rescueDie, targetBlock } from './events';
import '../factions/index';
import { buildUnits, forChapter, safeUpper, transportFit } from './army';
import { applyMortalWounds, buildShootPools, endUnitShooting, finishAttack, fightRemaining, hazardWounds, hazardTest, killModel, onAttackFinished, onTransportDestroyed, resolveAll, type ShootMode, shootingModes, startAttack } from './attack';
import { deploymentById, dispositionById, dispositionId, LAYOUTS, layoutById, layoutsFor, TEST_RANGE_ID, MISSIONS, primaryById, primaryFor, RULES, secondaryById, type DispositionId } from './config';
import { assignedObjective, modelTouchesObjective, mulberryPick, objectivePolys, objectiveTable, type ObjectiveTable, onMoveEnd, onTurnEnd, onTurnStart, scorePrimary, startOfBattle, unitTouchedObjectives, withFloor, zonePoly as zoneOf } from './missions';
import { assignGuards, bankSecondary, drawCards, dueCards, FULL_CARD } from './secondaries';
import { d6, rollExpr, rollN, rollOff, shuffle } from './dice';
import { axis, baseDist, bodyAt, bodyTouchesPoly, bodyWhollyInPoly, circleTouchesPoly, coherencyProblems, contactAt, dist, EPS, gap, girth, onTable, pointInPoly, pointSegDist, polyCentroid, ptGap, reachOf, segSegDist, type Body, bodyBox } from './geometry';
import { byUse } from './weapons';
import {
  addUnit, alive, boardUnits, canGainCp, canUseStratagem, centreOf, engagedEnemies, extractToReserves, gainCp, hasKw, isEngaged, lastRound, log, modelEngagedWith, numberUnits, onlyFortifications, playsItself, pushFx, onBoard, other, spendStratagem, strength, unitById, unitDistance, emitReact, type ReactOn, heroFx, phaseKey, tableH, tableW,
} from './state';
import RIPPERS from '../../data/extra/ripper-swarms.json';
import type { ArmyList, FactionData, GameState, MissionState, ModelState, MoveKind, ObjectiveState, Phase, PlayerId, Pt, Seg, TerrainPiece, UnitState, Window as Question } from './types';
import { whose } from './text';
import { unitVisibleTo } from './visibility';
import { endSpotBlocked, isMV, pathBlocked, pathLength, settleMove, terrainBars } from './pathing';
import { modelKws, roomFor, unitSpace } from './transport';
import { detOnCommandStart } from '../rules-engine/detachments';
import { askPick, askPickAgain, askSeek, onPick, openQuestion, takePick } from './picks';
import { abilityRule, activeRules, addTimed, applyStaticEffects, canDo, cond, effectsFor, expireTimed, hasAb, isRiled, modelOc, rollMods, unitFlags, unitMatches } from '../rules-engine/effects';
import { arrivalShock, becameShocked, fire, fireAll, fireFor, initAbilityChoices, ldTest, offerDone, offerOpponentMovementEnd, offerReactions, resolveRevivals, setEmbarkNear, rollShock, setGoOn, shockTest, type Trigger } from '../rules-engine/activations';



// ---------- setup ----------

/** A light terrain strip traced with nothing on it (the layouts' ~1" x 3.5" barricade sections): give it its
 *  barricade, a low obstacle along its length, so it doesn't show as an empty plate. */
export function stripBarricade(poly: number[][]): Seg[] {
  if (poly.length !== 4) return [];
  const P = poly.map(([x, y]) => ({ x, y }));
  const e = [0, 1, 2, 3].map((k) => dist(P[k], P[(k + 1) % 4]));
  const k = e[0] + e[2] >= e[1] + e[3] ? 0 : 1; // the long sides are k and k+2
  const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  // the centre line runs between the middles of the two short sides
  const a = mid(P[(k + 1) % 4], P[(k + 2) % 4]), b = mid(P[(k + 3) % 4], P[k]);
  const L = dist(a, b);
  if (L < 1.5) return [];
  const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, inset = 0.35;
  return [{ a: { x: a.x + ux * inset, y: a.y + uy * inset }, b: { x: b.x - ux * inset, y: b.y - uy * inset } }];
}

/** A small solid block traced as its outline: a group of 4+ joined walls (or 6+ loose ones) inside a rectangle
 *  1.5" to 5" a side (plain, stepped or cross-shaped). Returns the smallest such rectangle and the piece's other walls,
 *  or null. */
function outlineBox(walls: number[][], k: number): { box: number[][]; rest: number[][] } | null {
  const ws = walls.map(([x0, y0, x1, y1]) => ({ a: { x: x0, y: y0 }, b: { x: x1, y: y1 } }));
  // the groups of walls that touch each other
  const group = ws.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  const touch = (w: Seg, v: Seg) => [w.a, w.b].some((p) => pointSegDist(p, v) < 0.4 * k) || [v.a, v.b].some((p) => pointSegDist(p, w) < 0.4 * k);
  ws.forEach((w, i) => ws.forEach((v, j) => { if (j > i && touch(w, v)) group[root(i)] = root(j); }));
  // each group, then all the walls at once: an outline traced as a dashed line (6+ dashes) does not join up
  for (const g of [...new Set(ws.map((_, i) => root(i))), -1]) {
    const inG = (i: number) => g < 0 || root(i) === g;
    const gw = ws.filter((_, i) => inG(i));
    if (gw.length < (g < 0 ? 6 : 4)) continue;
    // squared to the direction (a wall's, or the table's) that gives the smallest rectangle
    const pts = gw.flatMap((w) => [w.a, w.b]);
    const frame = (th: number) => {
      const u = { x: Math.cos(th), y: Math.sin(th) }, n = { x: -u.y, y: u.x };
      const pu = pts.map((p) => p.x * u.x + p.y * u.y), pn = pts.map((p) => p.x * n.x + p.y * n.y);
      return { u, n, u0: Math.min(...pu), u1: Math.max(...pu), n0: Math.min(...pn), n1: Math.max(...pn) };
    };
    const area = (f: ReturnType<typeof frame>) => (f.u1 - f.u0) * (f.n1 - f.n0);
    const { u, n, u0, u1, n0, n1 } = [0, ...gw.map((w) => Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x))].map(frame).reduce((x, y) => (area(y) < area(x) - 1e-6 ? y : x));
    if (Math.min(u1 - u0, n1 - n0) < 1.5 * k || Math.max(u1 - u0, n1 - n0) > 5 * k) continue;
    const P = (a: number, b: number): Pt => ({ x: u.x * a + n.x * b, y: u.y * a + n.y * b });
    return {
      box: [P(u0, n0), P(u1, n0), P(u1, n1), P(u0, n1)].map((p) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]),
      rest: walls.filter((_, i) => !inG(i)),
    };
  }
  return null;
}

export function buildTerrain(layoutId: string, tableSize?: { width: number; height: number }): { terrain: TerrainPiece[]; objectives: ObjectiveState[] } {
  const L = deploymentById(layoutId);
  const targetW = tableSize?.width ?? RULES.battlefield.width;
  const targetH = tableSize?.height ?? RULES.battlefield.height;
  const sx = targetW / 44;
  const sy = targetH / 60;
  const seg = (w: number[]): Seg => ({
    a: { x: w[0], y: w[1] },
    b: { x: w[2], y: w[3] },
  });
  // Some layouts trace a plate with a solid block in its middle as three pieces: two plates and a small piece whose
  // rough walls outline the block. That small piece becomes the block itself (its four true edges), and the
  // plates' walls that only mark the block's ends go.
  const blocks: Pt[][] = [];
  const raw = L.terrain.map((t) => {
    const scaledPoly = t.poly.map(([x, y]) => [Math.round(x * sx * 10) / 10, Math.round(y * sy * 10) / 10]);
    const scaledWalls = t.walls.map(([x0, y0, x1, y1]) => [
      Math.round(x0 * sx * 10) / 10,
      Math.round(y0 * sy * 10) / 10,
      Math.round(x1 * sx * 10) / 10,
      Math.round(y1 * sy * 10) / 10,
    ]);
    const scaledObstacles = t.obstacles.map(([x0, y0, x1, y1]) => [
      Math.round(x0 * sx * 10) / 10,
      Math.round(y0 * sy * 10) / 10,
      Math.round(x1 * sx * 10) / 10,
      Math.round(y1 * sy * 10) / 10,
    ]);
    const scaledBox = t.box?.map(([x, y]) => [Math.round(x * sx * 10) / 10, Math.round(y * sy * 10) / 10]);
    // a solid block on the plate traced as its outline stays that block (its four edges), not an L
    const outline = scaledBox ? null : outlineBox(scaledWalls, Math.max(sx, sy));
    const item = { ...t, poly: scaledPoly, walls: outline ? outline.rest : scaledWalls, obstacles: scaledObstacles, ...(scaledBox ?? outline ? { box: scaledBox ?? outline!.box } : {}) };

    if (item.box || item.obstacles.length || item.walls.length < 3 || item.poly.length !== 4) return item;
    const P = item.poly.map(([x, y]) => ({ x, y }));
    if (Math.max(...P.map((p, k) => dist(p, P[(k + 1) % 4]))) > 3.5 * Math.max(sx, sy)) return item;
    const ux = (P[1].x - P[0].x) / (dist(P[0], P[1]) || 1), uy = (P[1].y - P[0].y) / (dist(P[0], P[1]) || 1);
    const ends = item.walls.flatMap(([x0, y0, x1, y1]) => [{ x: x0, y: y0 }, { x: x1, y: y1 }]);
    const us = ends.map((p) => (p.x - P[0].x) * ux + (p.y - P[0].y) * uy), vs = ends.map((p) => -(p.x - P[0].x) * uy + (p.y - P[0].y) * ux);
    const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    const at = (u: number, v: number) => ({ x: P[0].x + ux * u - uy * v, y: P[0].y + uy * u + ux * v });
    const box = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
    blocks.push(box);
    return { ...item, poly: box.map((p) => [p.x, p.y]), walls: [], box: box.map((p) => [p.x, p.y]) };
  });
  // the layouts are point-symmetric about the centre: the two blocks of a mirrored pair get the same size (the bigger
  // trace, as one is more often cut short than too long, if it fits on the other plate), and a block whose mirror was
  // traced as a tangle of walls gets its mirror there
  const mid = (b: number[][]) => ({ x: b.reduce((t, q) => t + q[0], 0) / b.length, y: b.reduce((t, q) => t + q[1], 0) / b.length });
  const size = (b: number[][]) => Math.abs(b.reduce((t, q, i) => t + q[0] * b[(i + 1) % b.length][1] - b[(i + 1) % b.length][0] * q[1], 0)) / 2;
  const flip = (b: number[][]) => b.map(([x, y]) => [Math.round((targetW - x) * 10) / 10, Math.round((targetH - y) * 10) / 10]);
  const pts = (b: number[][]) => b.map(([x, y]) => ({ x, y }));
  const onPlate = (b: number[][], plate: number[][]) => pts(b).every((q) => pointInPoly(q, pts(plate)) || pts(plate).some((v, e, P) => pointSegDist(q, { a: v, b: P[(e + 1) % P.length] }) < 0.3));
  // a block put on a piece: the piece's walls under it or along its sides go (its four edges replace them)
  const setBox = (k: number, box: number[][]) => {
    const B = pts(box);
    const near = (x: number, y: number) => pointInPoly({ x, y }, B) || B.some((q, e) => pointSegDist({ x, y }, { a: q, b: B[(e + 1) % 4] }) < 0.6 * Math.max(sx, sy));
    raw[k] = { ...raw[k], box, walls: raw[k].walls.filter(([x0, y0, x1, y1]) => !(near(x0, y0) && near(x1, y1))) };
  };
  const boxes0 = raw.map((t) => t.box);
  const mirrorOf = (i: number) => boxes0.findIndex((bb, k) => k !== i && bb && dist(mid(boxes0[i]!), { x: targetW - mid(bb).x, y: targetH - mid(bb).y }) < 3 * Math.max(sx, sy));
  boxes0.forEach((ab, i) => {
    if (!ab) return;
    const j = mirrorOf(i);
    if (j < 0) {
      const m = flip(ab);
      const k = raw.findIndex((t, n) => n !== i && !t.box && pointInPoly(mid(m), pts(t.poly)));
      if (k >= 0 && onPlate(m, raw[k].poly)) setBox(k, m);
      return;
    }
    if (j < i) return; // each pair once
    const [w, l] = size(boxes0[j]!) > size(ab) + 0.1 ? [j, i] : [i, j];
    if (onPlate(flip(boxes0[w]!), raw[l].poly)) setBox(l, flip(boxes0[w]!));
    else if (onPlate(flip(boxes0[l]!), raw[w].poly)) setBox(w, flip(boxes0[l]!));
  });
  const nearBlock = (w: number[]) => blocks.some((b) => [{ x: w[0], y: w[1] }, { x: w[2], y: w[3] }].every((p) => b.some((q, k) => pointSegDist(p, { a: q, b: b[(k + 1) % 4] }) < 0.7 * Math.max(sx, sy))));
  const terrain: TerrainPiece[] = raw.map((t0, i) => {
    const t = blocks.length && !t0.box ? { ...t0, walls: t0.walls.filter((w) => !nearBlock(w)) } : t0;
    const box = t.box?.map(([x, y]) => ({ x, y }));
    let walls = t.walls.map(seg);
    if (box) {
      // a solid block (container) on the plate: its outline was traced as several rough, overlapping segments;
      // its four true edges replace them, and walls elsewhere on the plate stay
      const edges = box.map((a, k) => ({ a, b: box[(k + 1) % box.length] }));
      const onBox = (w: Seg) => [w.a, w.b].every((p) => edges.some((e) => pointSegDist(p, e) < 0.6 * Math.max(sx, sy)));
      walls = [...edges, ...walls.filter((w) => !onBox(w))];
    }
    const polyPts = t.poly.map(([x, y]) => ({ x, y }));
    const allPts = [...polyPts, ...walls.flatMap((w) => [w.a, w.b])];
    const bounds = {
      x0: Math.min(...allPts.map((p) => p.x)),
      y0: Math.min(...allPts.map((p) => p.y)),
      x1: Math.max(...allPts.map((p) => p.x)),
      y1: Math.max(...allPts.map((p) => p.y)),
    };
    return {
      id: `t${i}`,
      kind: 'ruin',
      label: walls.length ? 'Ruins (Dense)' : 'Terrain area (Light)',
      // a baseplate with ruin walls is dense (walls block sight); a bare baseplate with obstacles only is light
      category: walls.length ? 'dense' : 'light',
      height: walls.length ? 5 : 1.5,
      poly: polyPts,
      walls,
      obstacles: t.obstacles.length || walls.length ? t.obstacles.map(seg) : stripBarricade(t.poly),
      ...(box ? { box } : {}),
      bounds,
    };
  });
  // two plates that meet were traced with the same wall each: the part of a wall lying along one already kept
  // (parallel, within half an inch) is a copy and goes; what is left of it under half an inch goes too
  const kept: Seg[] = [];
  const trim = (w: Seg, k: Seg): Seg | null => {
    const L = dist(k.a, k.b);
    if (L < EPS) return w;
    const ux = (k.b.x - k.a.x) / L, uy = (k.b.y - k.a.y) / L;
    const off = (p: Pt) => Math.abs((p.x - k.a.x) * uy - (p.y - k.a.y) * ux);
    if (off(w.a) > 0.45 || off(w.b) > 0.45) return w;
    const along = (p: Pt) => (p.x - k.a.x) * ux + (p.y - k.a.y) * uy;
    const [p, q] = along(w.a) <= along(w.b) ? [w.a, w.b] : [w.b, w.a];
    const tp = along(p), tq = along(q);
    if (Math.min(L, tq) - Math.max(0, tp) < 0.3) return w;
    const at = (t: number): Pt => ({ x: p.x + ((q.x - p.x) * (t - tp)) / (tq - tp || 1), y: p.y + ((q.y - p.y) * (t - tp)) / (tq - tp || 1) });
    // the longer of the two bits sticking out past the kept wall's ends
    const before = 0 - tp, after = tq - L;
    if (Math.max(before, after) < 0.5) return null;
    return before >= after ? { a: p, b: at(0) } : { a: at(L), b: q };
  };
  // longest first, so the full wall stays and the short copy is cut
  const cut = new Map<Seg, Seg | null>();
  for (const w0 of terrain.flatMap((t) => t.walls).sort((a, b) => dist(b.a, b.b) - dist(a.a, a.b))) {
    let w: Seg | null = w0;
    for (const k of kept) { if (!w) break; w = trim(w, k); }
    if (w !== w0) cut.set(w0, w);
    if (w) kept.push(w);
  }
  for (const t of terrain) t.walls = t.walls.flatMap((w) => { const c = cut.has(w) ? cut.get(w) : w; return c ? [c] : []; });
  // a thin wall was traced as its outline: two parallel walls about an inch apart (no base fits between them) and
  // short caps closing the ends. On the table that draws as one fat double bar; it becomes one wall down the middle
  for (const t of terrain) {
    const ws = [...t.walls].sort((a, b) => dist(b.a, b.b) - dist(a.a, a.b));
    const gone = new Set<Seg>(), merged: Seg[] = [];
    for (const k of ws) {
      if (gone.has(k)) continue;
      const L = dist(k.a, k.b);
      if (L < 0.8) continue;
      const ux = (k.b.x - k.a.x) / L, uy = (k.b.y - k.a.y) / L;
      const side = (p: Pt) => (p.x - k.a.x) * uy - (p.y - k.a.y) * ux, along = (p: Pt) => (p.x - k.a.x) * ux + (p.y - k.a.y) * uy;
      const mate = ws.find((w) => {
        if (w === k || gone.has(w) || dist(w.a, w.b) < 0.6) return false;
        const sa = side(w.a), sb = side(w.b);
        if (Math.abs(sa - sb) > 0.45 || Math.min(Math.abs(sa), Math.abs(sb)) < 0.3 || Math.max(Math.abs(sa), Math.abs(sb)) > 1.35 || sa * sb < 0) return false;
        const lo = Math.max(0, Math.min(along(w.a), along(w.b))), hi = Math.min(L, Math.max(along(w.a), along(w.b)));
        return hi - lo >= 0.6 * dist(w.a, w.b);
      });
      if (!mate) continue;
      const off = (side(mate.a) + side(mate.b)) / 4; // halfway towards the mate
      const t0 = Math.min(0, along(mate.a), along(mate.b)), t1 = Math.max(L, along(mate.a), along(mate.b));
      const at = (tt: number): Pt => ({ x: k.a.x + ux * tt + uy * off, y: k.a.y + uy * tt - ux * off });
      gone.add(k); gone.add(mate);
      merged.push({ a: at(t0), b: at(t1) });
    }
    if (!merged.length) continue;
    // the caps that closed the pair now cross the middle wall: short walls whose middle sits on a merged wall
    const onMerged = (w: Seg) => dist(w.a, w.b) <= 1.6 && merged.some((m) => pointSegDist({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }, m) < 0.75);
    t.walls = [...merged, ...t.walls.filter((w) => !gone.has(w) && !onMerged(w))];
  }
  // two walls whose ends are within a wall's width of each other are one corner, so a ruin with such a gap (a doorway) is not a tangle
  // and keeps its walls as traced instead of being closed into an L
  const JOIN = 0.6;
  // a ruin whose walls crowd each other (a small one traced as a tangle of stubs is its box, above) is
  // drawn as one clean L: the two sides of its
  // box, along its longest wall, that carried the most of the traced walls
  for (const t of terrain) {
    // crowded: a wall within 1.2" of another without meeting it at a corner
    const meets = (w: Seg, k: Seg) => [w.a, w.b].some((p) => pointSegDist(p, k) < JOIN) || [k.a, k.b].some((p) => pointSegDist(p, w) < JOIN);
    const crowded = t.walls.some((w, i) => t.walls.some((k, j) => j > i && segSegDist(w, k) < 1.2 && !meets(w, k)));
    if (t.box || (t.walls.length < 4 && !crowded)) continue;
    const k = [...t.walls].sort((a, b) => dist(b.a, b.b) - dist(a.a, a.b))[0];
    const L = dist(k.a, k.b);
    const u = { x: (k.b.x - k.a.x) / L, y: (k.b.y - k.a.y) / L }, n = { x: -u.y, y: u.x };
    const pts = t.walls.flatMap((w) => [w.a, w.b]);
    const pu = pts.map((p) => p.x * u.x + p.y * u.y), pn = pts.map((p) => p.x * n.x + p.y * n.y);
    const [u0, u1, n0, n1] = [Math.min(...pu), Math.max(...pu), Math.min(...pn), Math.max(...pn)];
    if ((!crowded && (u1 - u0 > 5 || n1 - n0 > 5)) || u1 - u0 < 1.5 || n1 - n0 < 1.5) continue;
    const P = (a: number, b: number): Pt => ({ x: u.x * a + n.x * b, y: u.y * a + n.y * b });
    // the box's four sides, each scored by how much traced wall lies along it
    const sides = [
      { s: { a: P(u0, n0), b: P(u1, n0) }, along: 'u' }, { s: { a: P(u0, n1), b: P(u1, n1) }, along: 'u' },
      { s: { a: P(u0, n0), b: P(u0, n1) }, along: 'n' }, { s: { a: P(u1, n0), b: P(u1, n1) }, along: 'n' },
    ].map((x) => ({ ...x, score: t.walls.reduce((sum, w) => sum + (pointSegDist(w.a, x.s) < 0.8 && pointSegDist(w.b, x.s) < 0.8 ? dist(w.a, w.b) : 0), 0) }));
    const best = sides.reduce((a, b) => (b.score > a.score ? b : a));
    const cross = sides.filter((x) => x.along !== best.along).reduce((a, b) => (b.score > a.score ? b : a));
    // the box's sides can run past the plate's edge: keep the part over the plate
    const onPlate = (q: Pt) => pointInPoly(q, t.poly) || t.poly.some((v, i) => pointSegDist(q, { a: v, b: t.poly[(i + 1) % t.poly.length] }) < 0.3);
    const clip = (w: Seg): Seg | null => {
      const N = 40, at = (f: number): Pt => ({ x: w.a.x + (w.b.x - w.a.x) * f, y: w.a.y + (w.b.y - w.a.y) * f });
      let best: [number, number] | null = null, from = -1;
      for (let i = 0; i <= N + 1; i++) {
        const inside = i <= N && onPlate(at(i / N));
        if (inside && from < 0) from = i;
        if (!inside && from >= 0) { if (!best || i - 1 - from > best[1] - best[0]) best = [from, i - 1]; from = -1; }
      }
      return best && (best[1] - best[0]) / N * dist(w.a, w.b) >= 1 ? { a: at(best[0] / N), b: at(best[1] / N) } : null;
    };
    const clean = [clip(best.s), clip(cross.s)].filter((w): w is Seg => !!w);
    if (clean.length) t.walls = clean;
  }
  // what is left crowded (a wall within 1.2" of another without meeting it at a corner reads as one clump on the table)
  // keeps its longer walls
  for (const t of terrain) {
    const kept: Seg[] = [];
    const near = (w: Seg, k: Seg, d: number) => [w.a, w.b].some((p) => pointSegDist(p, k) < d) || [k.a, k.b].some((p) => pointSegDist(p, w) < d);
    // a corner: ends within 0.35", or within a wall's width when the two walls neither cross nor run side by side (an angle of 25 degrees or more)
    const angle = (w: Seg, k: Seg) => { const a = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x) - Math.atan2(k.b.y - k.a.y, k.b.x - k.a.x); const d = Math.abs(((a * 180) / Math.PI) % 180); return Math.min(d, 180 - d); };
    const joins = (w: Seg, k: Seg) => near(w, k, 0.35) || (near(w, k, JOIN) && segSegDist(w, k) > 1e-6 && angle(w, k) >= 25);
    for (const w of [...t.walls].sort((a, b) => dist(b.a, b.b) - dist(a.a, a.b))) {
      if (kept.some((k) => segSegDist(w, k) < 1.2 && !joins(w, k))) continue;
      kept.push(w);
    }
    t.walls = kept;
  }
  // a wall stands along the edge of its plate (owner, 2 Dec 2026: "the wall is crooked, it should follow the edge, it only leans inward"):
  // the trace gives a wall a few degrees off the plate's outline, so it drifts away from the edge along its length. A wall that is near an edge
  // and within 15 degrees of it is laid parallel to it, at the distance it stood from it (at most half a wall's width)
  for (const t of terrain) {
    if (t.box) continue;
    const edges = t.poly.map((q, i) => ({ a: q, b: t.poly[(i + 1) % t.poly.length] })).filter((e) => dist(e.a, e.b) >= 1.5);
    t.walls = t.walls.map((w) => {
      const len = dist(w.a, w.b);
      if (len < 2) return w;
      const wa = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
      let best: { e: Seg; score: number } | null = null;
      for (const e of edges) {
        const ea = Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x);
        let da = (Math.abs(wa - ea) * 180) / Math.PI % 180; da = Math.min(da, 180 - da);
        const d = Math.max(pointSegDist(w.a, e), pointSegDist(w.b, e));
        if (da > 15 || d > 1.8) continue;
        const score = d + da / 10;
        if (!best || score < best.score) best = { e, score };
      }
      if (!best) return w;
      const { e } = best;
      const el = dist(e.a, e.b), ux = (e.b.x - e.a.x) / el, uy = (e.b.y - e.a.y) / el;
      const side = (q: Pt) => (q.x - e.a.x) * -uy + (q.y - e.a.y) * ux; // signed distance from the edge's line
      const off = Math.sign(side({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }) || 1) * Math.min(0.5, Math.abs(side({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 })));
      const on = (q: Pt): Pt => { const a = (q.x - e.a.x) * ux + (q.y - e.a.y) * uy; return { x: e.a.x + ux * a - uy * off, y: e.a.y + uy * a + ux * off }; };
      return { a: on(w.a), b: on(w.b) };
    });
    // two walls that met at a corner meet again at the crossing of their new lines (laid on different edges they would cross or part)
    for (let i = 0; i < t.walls.length; i++) for (let j = i + 1; j < t.walls.length; j++) {
      const A = t.walls[i], B = t.walls[j];
      for (const ka of ['a', 'b'] as const) for (const kb of ['a', 'b'] as const) {
        if (dist(A[ka], B[kb]) > 0.8) continue;
        const d1x = A.b.x - A.a.x, d1y = A.b.y - A.a.y, d2x = B.b.x - B.a.x, d2y = B.b.y - B.a.y;
        const den = d1x * d2y - d1y * d2x;
        if (Math.abs(den) < 1e-6 * Math.hypot(d1x, d1y) * Math.hypot(d2x, d2y) * 100) continue;
        const k = ((B.a.x - A.a.x) * d2y - (B.a.y - A.a.y) * d2x) / den;
        const X = { x: A.a.x + d1x * k, y: A.a.y + d1y * k };
        if (dist(X, A[ka]) > 1 || dist(X, B[kb]) > 1) continue;
        A[ka] = { ...X }; B[kb] = { ...X };
      }
    }
  }
  // a short stub that cuts across a wall of the next plate is a trace mark, not a wall (two plates that touch were traced into each other)
  {
    const orient = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const cuts = (s: Seg, w: Seg) => orient(w.a, w.b, s.a) * orient(w.a, w.b, s.b) < -0.3 && orient(s.a, s.b, w.a) * orient(s.a, s.b, w.b) < -0.3;
    for (const t of terrain) t.walls = t.walls.filter((s) => dist(s.a, s.b) >= 1.5 || !terrain.some((o) => o !== t && o.walls.some((w) => dist(w.a, w.b) > dist(s.a, s.b) && cuts(s, w))));
  }
  // a plate traced as one L (a ruin and the plate beside it) is separate pieces on the real table (owner, 14 Dec 2026): each
  // part keeps its place, its own outline, the walls, obstacles and block that stand on it
  splitPlates(terrain, Math.max(sx, sy));
  separateOverlaps(terrain, Math.max(sx, sy));
  trimTabs(terrain, Math.max(sx, sy));
  const objectives: ObjectiveState[] = L.objectives.map((o, i) => {
    const id = o.type === 'home' ? `home-${o.owner === 'attacker' ? 'a' : 'd'}` : `${o.type}-${i}`;
    const ox = Math.round(o.x * sx * 10) / 10;
    const oy = Math.round(o.y * sy * 10) / 10;
    const at = { x: ox, y: oy };
    // an objective on a terrain area is that one baseplate, the same size as its footprint (on two overlapping
    // plates: the one whose centre is closest to the marker)
    const under = terrain.filter((t) => t.kind !== 'objective-area' && (pointInPoly(at, t.poly) || t.poly.some((q, k) => pointSegDist(at, { a: q, b: t.poly[(k + 1) % t.poly.length] }) <= 1.6 * Math.max(sx, sy))));
    const holds = under.filter((t) => pointInPoly(at, t.poly));
    let tp = [...(holds.length ? holds : under)].sort((a, b) => dist(polyCentroid(a.poly), at) - dist(polyCentroid(b.poly), at))[0];
    if (!tp) {
      // objective in the open (no terrain on it): a 40mm marker, in range within 3" of it — a circle of
      // 3" + the marker's radius around its centre, so control works the same way as for terrain objectives
      const R = 3 + 20 / 25.4;
      tp = { id: `obj-t${i}`, kind: 'objective-area', label: 'Objective (40mm marker, range 3")', category: 'exposed', height: 0, walls: [], obstacles: [],
        poly: Array.from({ length: 32 }, (_, k) => ({ x: ox + R * Math.cos((k / 32) * Math.PI * 2), y: oy + R * Math.sin((k / 32) * Math.PI * 2) })) };
      terrain.push(tp);
    }
    tp.objectiveId = id;
    const plates = [tp, ...platesUnder(terrain, at).filter((t) => t !== tp)];
    for (const t of plates) t.objectiveId = id;
    return { id, type: o.type, owner: undefined, x: ox, y: oy, terrainId: tp.id, terrainIds: plates.map((t) => t.id), controller: null, ownerRole: o.owner ?? undefined } as ObjectiveState & { ownerRole?: string };
  });
  symmetrizeWalls(terrain, targetW, targetH);
  squareCorners(terrain, targetW, targetH);
  return { terrain, objectives };
}

/**
 * The two walls of a corner stand square to each other, whatever the slant of the plate's edge (owner, 28 Dec 2026: "straight, 90 degrees, do not follow
 * the plate that much, it makes the wall look small"): the short one turns, and one that ran at a clear slant is at least 3.2" long where the plate has
 * room. Where it runs on into a wall of the next plate the two are one straight line. The corner slides along the long wall, an inch at most, when the
 * turned wall would hang off its plate. The mirrored corner gets the mirror of all this.
 */
function squareCorners(terrain: TerrainPiece[], W: number, H: number) {
  const over = (w: Seg, k: number): Pt => ({ x: w.a.x + (w.b.x - w.a.x) * k, y: w.a.y + (w.b.y - w.a.y) * k }), flip = (p: Pt): Pt => ({ x: W - p.x, y: H - p.y });
  const sides = (P: Pt[]) => P.map((a, i) => ({ a, b: P[(i + 1) % P.length] }));
  const plates = terrain.map((t) => ({ t, edges: sides(t.poly), free: t.walls.filter((w) => !(t.box && sides(t.box).some((e) => pointSegDist(w.a, e) < 0.1 && pointSegDist(w.b, e) < 0.1))) }));
  type Plate = (typeof plates)[number];
  const held = (w: Seg, on: Plate[]) => Array.from({ length: 13 }, (_, i) => over(w, i / 12)).every((q) => on.some(({ t, edges }) => pointInPoly(q, t.poly) || edges.some((e) => pointSegDist(q, e) < 0.25)));
  const all = terrain.flatMap((t) => t.walls), done = new Set<Seg>();
  /** Lays walls anew, and their mirrors with them. */
  const lay = (news: [Seg, Seg][]) => {
    const twins = news.map(([w]) => {
      const A = flip(w.a), B = flip(w.b), off = (o: Seg) => Math.min(Math.max(dist(o.a, A), dist(o.b, B)), Math.max(dist(o.a, B), dist(o.b, A)));
      const o = all.filter((x) => !news.some(([y]) => y === x)).sort((x, y) => off(x) - off(y))[0];
      return o && off(o) < 0.8 ? o : undefined;
    });
    news.forEach(([w, to], i) => { Object.assign(w, to); done.add(w); const o = twins[i]; if (o) { Object.assign(o, { a: flip(to.a), b: flip(to.b) }); done.add(o); } });
  };
  for (const me of plates) for (const long of me.free) for (const short of me.free) for (const i of ['a', 'b'] as const) for (const j of ['a', 'b'] as const) {
    const L = dist(long.a, long.b), M = dist(short.a, short.b), far = i === 'a' ? 'b' : 'a', end = j === 'a' ? 'b' : 'a';
    if (long === short || M > L || done.has(short) || dist(long[i], short[j]) > 0.1) continue;
    const u = { x: (long[i].x - long[far].x) / L, y: (long[i].y - long[far].y) / L }, v = { x: (short[end].x - short[j].x) / M, y: (short[end].y - short[j].y) / M };
    const off = Math.abs(90 - (Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y))) * 180) / Math.PI);
    if (off > 30) continue;
    const side = Math.sign(-u.y * v.x + u.x * v.y), n = { x: -u.y * side, y: u.x * side };
    // the wall of the next plate this one runs on into, and its far end
    const on = plates.filter((o) => o !== me).flatMap((o) => o.free.flatMap((w) => (['a', 'b'] as const).map((k) => ({ o, w, tip: w[k === 'a' ? 'b' : 'a'], at: w[k] }))))
      .find(({ w, tip, at }) => pointSegDist(short[end], w) < 0.6 && dist(at, short[end]) < 1 && ((tip.x - at.x) * n.x + (tip.y - at.y) * n.y) / dist(tip, at) > 0.85);
    if (on ? off < 0.5 && Math.abs((on.tip.x - long[i].x) * u.x + (on.tip.y - long[i].y) * u.y) < 0.1 : off < 0.5) continue;
    const rest = all.filter((w) => w !== long && w !== short && w !== on?.w);
    if (rest.some((w) => pointSegDist(short[end], w) < 0.6)) continue; // it ends at a wall that goes another way
    const N = on ? (on.tip.x - long[i].x) * n.x + (on.tip.y - long[i].y) * n.y : 0;
    const at = (slide: number, len: number) => { const c = { x: long[i].x + u.x * slide, y: long[i].y + u.y * slide }; return { c, w: { a: c, b: { x: c.x + n.x * len, y: c.y + n.y * len } } }; };
    const fits = (slide: number, len: number) => { const { c, w } = at(slide, len); return held(w, on ? [me, on.o] : [me]) && held({ a: long[far], b: c }, [me]) && !rest.some((r) => segSegDist(r, w) < 1.2 && segSegDist(r, w) < segSegDist(r, short)); };
    const slides = Array.from({ length: 21 }, (_, k) => (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.1);
    const want = on ? N : off < 6 ? M : Math.max(M, 3.2), lens = on ? [N] : Array.from({ length: Math.round((want - M) / 0.2) + 1 }, (_, k) => want - k * 0.2);
    const pick = lens.flatMap((len) => slides.map((slide) => ({ slide, len }))).find((x) => fits(x.slide, x.len));
    if (!pick) continue;
    const { c, w } = at(pick.slide, pick.len), join = on ? at(pick.slide, M).w.b : w.b;
    lay([[long, { a: long[far], b: c }], [short, { a: c, b: join }], ...(on ? [[on.w, { a: join, b: w.b }] as [Seg, Seg]] : [])]);
  }
}

/** Cut a plate with a re-entrant corner into convex parts: from the corner, along the edge that runs into it, to the far side. */
export function splitPoly(P: Pt[], minArea: number, depth = 3, stands: (part: Pt[]) => boolean = () => true, tol = 0.4): Pt[][] {
  const m = P.length;
  const sgn = Math.sign(P.reduce((a, q, i) => a + q.x * P[(i + 1) % m].y - P[(i + 1) % m].x * q.y, 0)) || 1;
  const areaOf = (Q: Pt[]) => Math.abs(Q.reduce((a, q, i) => a + q.x * Q[(i + 1) % Q.length].y - Q[(i + 1) % Q.length].x * q.y, 0)) / 2;
  if (depth <= 0 || m < 5) return [P];
  // the slack below is only for a deeply notched shape: on a strip with a rough edge it would cut the strip in two
  const by = [...P].sort((p, q) => p.x - q.x || p.y - q.y);
  const half = (L: Pt[]) => L.reduce((h: Pt[], q) => { while (h.length > 1 && (h[h.length - 1].x - h[h.length - 2].x) * (q.y - h[h.length - 2].y) <= (h[h.length - 1].y - h[h.length - 2].y) * (q.x - h[h.length - 2].x)) h.pop(); h.push(q); return h; }, []).slice(0, -1);
  const reach = areaOf(P) / areaOf([...half(by), ...half([...by].reverse())]) < 0.82 ? tol : 0;
  let best: { a: Pt[]; b: Pt[]; len: number } | null = null;
  for (let i = 0; i < m; i++) {
    const pv = P[(i + m - 1) % m], v = P[i], nx = P[(i + 1) % m];
    const c = (v.x - pv.x) * (nx.y - v.y) - (v.y - pv.y) * (nx.x - v.x);
    if (Math.sign(c) === sgn || Math.abs(c) < 0.8) continue; // a corner that turns inward
    const sq = (a: Pt, b: Pt) => { const x = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y) || 1; return Math.abs((a.x * b.x + a.y * b.y) / x) < 0.26; }; // within 15 degrees of a right angle
    if (!sq({ x: v.x - pv.x, y: v.y - pv.y }, { x: nx.x - v.x, y: nx.y - v.y })) continue; // only an L corner: the cut leaves two plain plates
    for (const d of [{ x: v.x - pv.x, y: v.y - pv.y }, { x: v.x - nx.x, y: v.y - nx.y }]) {
      let hit: { j: number; t: number; H: Pt } | null = null;
      for (let j = 0; j < m; j++) {
        if (j === i || (j + 1) % m === i) continue;
        const A = P[j], B = P[(j + 1) % m], e = { x: B.x - A.x, y: B.y - A.y };
        const den = d.x * e.y - d.y * e.x;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((A.x - v.x) * e.y - (A.y - v.y) * e.x) / den, u = ((A.x - v.x) * d.y - (A.y - v.y) * d.x) / den;
        // the traced edges are a few degrees off, so a ray along one can pass just beyond the end of the edge it is aimed at
        const slack = reach / (Math.hypot(e.x, e.y) || 1), w = Math.max(0, Math.min(1, u));
        if (t > 1e-6 && u >= -slack && u <= 1 + slack && sq(d, e) && (!hit || t < hit.t)) hit = { j, t, H: { x: A.x + e.x * w, y: A.y + e.y * w } };
      }
      if (!hit) continue;
      const a: Pt[] = [v], b: Pt[] = [hit.H];
      for (let k = (i + 1) % m; ; k = (k + 1) % m) { a.push(P[k]); if (k === hit.j) break; }
      a.push(hit.H);
      for (let k = (hit.j + 1) % m; ; k = (k + 1) % m) { b.push(P[k]); if (k === i) break; }
      const len = Math.hypot(hit.H.x - v.x, hit.H.y - v.y);
      if (areaOf(a) < minArea || areaOf(b) < minArea || !stands(a) || !stands(b)) continue;
      if (!best || len < best.len) best = { a, b, len };
    }
  }
  return best ? [...splitPoly(best.a, minArea, depth - 1, stands, tol), ...splitPoly(best.b, minArea, depth - 1, stands, tol)] : [P];
}

/** Keep the part of a polygon on one side of the line through `o` with normal `n` (Sutherland-Hodgman against a half-plane). */
function clipHalf(P: Pt[], o: Pt, n: Pt): Pt[] {
  const d = (q: Pt) => (q.x - o.x) * n.x + (q.y - o.y) * n.y;
  const out: Pt[] = [];
  P.forEach((a, i) => {
    const b = P[(i + 1) % P.length], da = d(a), db = d(b);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
  });
  return out;
}

/**
 * A plate's outline can carry a thin tab: a strip under 0.6" wide and over 1.5" long that runs beside the next plate (a trace
 * mark, owner: "a piece sticks out on the left"). The two corners of its tip are dropped, so the plate ends where its body does.
 */
export function trimTabs(terrain: TerrainPiece[], k: number) {
  for (const t of terrain) {
    // an obstacle stroke under 1.2" that joins no other stroke is the end of the neighbour's barricade, caught in the trace
    if (t.obstacles) {
      const all = [...t.walls, ...t.obstacles];
      t.obstacles = t.obstacles.filter((o) => dist(o.a, o.b) >= 1.2 * k || all.some((w) => w !== o && [w.a, w.b].some((q) => dist(q, o.a) < 0.5 * k || dist(q, o.b) < 0.5 * k)));
    }
    for (let again = true; again && t.poly.length >= 5;) {
      again = false;
      const P = t.poly, n = P.length;
      for (let i = 0; i < n; i++) {
        const a = P[i], b = P[(i + 1) % n], c = P[(i + 2) % n], d = P[(i + 3) % n];
        const e1 = { x: b.x - a.x, y: b.y - a.y }, e2 = { x: d.x - c.x, y: d.y - c.y };
        const l1 = Math.hypot(e1.x, e1.y), l2 = Math.hypot(e2.x, e2.y), tip = dist(b, c);
        if (tip > 0.6 * k || l1 < 1.5 * k || l2 < 1.5 * k || (e1.x * e2.x + e1.y * e2.y) / (l1 * l2) > -0.97) continue;
        const keep = new Set([b, c]);
        const walls = t.walls.some((w) => [w.a, w.b].some((q) => Math.min(pointSegDist(q, { a, b }), pointSegDist(q, { a: c, b: d }), pointSegDist(q, { a: b, b: c })) < 0.35 * k));
        if (walls) continue;
        t.poly = P.filter((q) => !keep.has(q));
        again = true;
        break;
      }
    }
    // a corner sharper than 20 degrees is a tick where the trace ran along the next plate's outline, not a corner of the plate
    for (let i = 0; t.poly.length > 3 && i < t.poly.length; i++) {
      const n = t.poly.length, v = t.poly[i], a = t.poly[(i + n - 1) % n], b = t.poly[(i + 1) % n];
      const u = { x: a.x - v.x, y: a.y - v.y }, w = { x: b.x - v.x, y: b.y - v.y }, l = Math.hypot(u.x, u.y) * Math.hypot(w.x, w.y);
      // (a long sharp corner is a real one, the tips of the two centre halves, unless its two sides nearly coincide: a hair-thin tail)
      const [near, far] = dist(v, a) < dist(v, b) ? [a, b] : [b, a];
      if ((l && (u.x * w.x + u.y * w.y) / l < 0.94) || (dist(v, near) > 1.6 * k && pointSegDist(near, { a: v, b: far }) >= 0.35 * k)) continue;
      t.poly = t.poly.filter((_, j) => j !== i);
      i = -1;
    }
  }
}

/**
 * Two plates traced over each other (six layouts have a lens of 11 to 13 sq in between two dense plates at the centre) cannot
 * overlap on a real table: each keeps the side nearer its own centre, so they touch along one line and stay where the layout
 * puts them (owner: plates that touch stay touching). A pair is left alone when a wall, obstacle or block would then lie outside.
 */
function separateOverlaps(terrain: TerrainPiece[], k: number) {
  const step = 0.2 * k;
  // the lens the two plates share: its area and its centre; the cut runs along its long axis, so it works for a sliver along a diagonal as for a fat lens
  const lens = (A: Pt[], B: Pt[]) => {
    const x0 = Math.max(Math.min(...A.map((p) => p.x)), Math.min(...B.map((p) => p.x))), x1 = Math.min(Math.max(...A.map((p) => p.x)), Math.max(...B.map((p) => p.x)));
    const y0 = Math.max(Math.min(...A.map((p) => p.y)), Math.min(...B.map((p) => p.y))), y1 = Math.min(Math.max(...A.map((p) => p.y)), Math.max(...B.map((p) => p.y)));
    const pts: Pt[] = [];
    for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) if (pointInPoly({ x, y }, A) && pointInPoly({ x, y }, B)) pts.push({ x, y });
    return pts;
  };
  // a wall end may lie 0.3 in off its plate (wallOverlap.test.ts holds it to 0.35), an obstacle or block corner 0.6 in
  const near = (q: Pt, P: Pt[], d = 0.3) => pointInPoly(q, P) || P.some((v, e) => pointSegDist(q, { a: v, b: P[(e + 1) % P.length] }) < d * k);
  const fits = (t: TerrainPiece, P: Pt[]) => t.walls.every((w) => near(w.a, P) && near(w.b, P)) && [...(t.obstacles ?? []).flatMap((o) => [o.a, o.b]), ...(t.box ?? [])].every((q) => near(q, P, 0.6));
  for (let i = 0; i < terrain.length; i++) for (let j = i + 1; j < terrain.length; j++) {
    const A = terrain[i], B = terrain[j];
    const pts = lens(A.poly, B.poly);
    if (pts.length * step * step < 0.3 * k * k) continue;
    const m = { x: pts.reduce((a, q) => a + q.x, 0) / pts.length, y: pts.reduce((a, q) => a + q.y, 0) / pts.length };
    let sxx = 0, sxy = 0, syy = 0;
    for (const q of pts) { sxx += (q.x - m.x) ** 2; sxy += (q.x - m.x) * (q.y - m.y); syy += (q.y - m.y) ** 2; }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy) + Math.PI / 2; // the short axis of the lens
    let n = { x: Math.cos(ang), y: Math.sin(ang) };
    const ca = polyCentroid(A.poly), cb = polyCentroid(B.poly);
    if (n.x * (cb.x - ca.x) + n.y * (cb.y - ca.y) < 0) n = { x: -n.x, y: -n.y };
    // the cut goes through the lens; where a wall end would lie on it, turn it a few degrees or slide it (up to 1 in) towards one plate
    let cut: { pa: Pt[]; pb: Pt[]; A2: TerrainPiece; B2: TerrainPiece } | null = null;
    search: for (const turn of [0, 4, -4, 8, -8, 12, -12, 16, -16]) for (const off of [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.8, -0.8, 1, -1]) {
      const c = Math.cos((turn * Math.PI) / 180), sn = Math.sin((turn * Math.PI) / 180);
      const nn = { x: n.x * c - n.y * sn, y: n.x * sn + n.y * c };
      const o = { x: m.x + nn.x * off * k, y: m.y + nn.y * off * k };
      const pa = clipHalf(A.poly, o, { x: -nn.x, y: -nn.y }), pb = clipHalf(B.poly, o, nn);
      if (pa.length < 3 || pb.length < 3) continue;
      // a wall that stands in the other plate's part (a mirrored wall can land on the wrong plate) goes to that plate
      const wa = A.walls.filter((w) => !near(w.a, pa) || !near(w.b, pa)), wb = B.walls.filter((w) => !near(w.a, pb) || !near(w.b, pb));
      const toB = wa.filter((w) => near(w.a, pb) && near(w.b, pb)), toA = wb.filter((w) => near(w.a, pa) && near(w.b, pa));
      const A2 = { ...A, walls: [...A.walls.filter((w) => !toB.includes(w)), ...toA] }, B2 = { ...B, walls: [...B.walls.filter((w) => !toA.includes(w)), ...toB] };
      if (fits(A2, pa) && fits(B2, pb)) { cut = { pa, pb, A2, B2 }; break search; }
    }
    if (!cut) continue;
    const { pa, pb, A2, B2 } = cut;
    for (const [t, poly, walls] of [[A, pa, A2.walls], [B, pb, B2.walls]] as const) {
      const all = [...poly, ...walls.flatMap((w) => [w.a, w.b])];
      t.poly = poly; t.walls = walls;
      t.bounds = { x0: Math.min(...all.map((p) => p.x)), y0: Math.min(...all.map((p) => p.y)), x1: Math.max(...all.map((p) => p.x)), y1: Math.max(...all.map((p) => p.y)) };
    }
  }
}

function splitPlates(terrain: TerrainPiece[], k: number) {
  const out: TerrainPiece[] = [];
  const near = (q: Pt, P: Pt[]) => (pointInPoly(q, P) ? 0 : Math.min(...P.map((v, e) => pointSegDist(q, { a: v, b: P[(e + 1) % P.length] }))));
  const mid = (s: Seg) => ({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 });
  // thinner than any real piece (the thinnest strip on the cards is 2.3"): a mark of the trace, not a plate
  const thin = (P: Pt[]) => P.some((a, i) => {
    const b = P[(i + 1) % P.length], l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 0.5 * k) return false;
    const d = P.map((q) => ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / l);
    return Math.max(...d) - Math.min(...d) < 2 * k;
  });
  for (const t of terrain) {
    // a part is a piece of its own when something stands on it, and no wall that stands on it sticks out past it
    const stands = (P: Pt[]) => !thin(P)
      && ([...t.walls, ...(t.obstacles ?? [])].some((w) => near(mid(w), P) < 0.1 * k) || !!t.box && pointInPoly(polyCentroid(t.box), P))
      && t.walls.every((w) => near(mid(w), P) >= 0.1 * k || (near(w.a, P) < 0.6 * k && near(w.b, P) < 0.6 * k));
    // the smallest real piece is a short strip, about 15 sq in: a smaller part is the end of a long strip with a rough edge
    const parts = t.kind === 'ruin' ? splitPoly(t.poly, 11 * k * k, 3, stands, 0.4 * k) : [t.poly];
    if (parts.length < 2) { out.push(t); continue; }
    const owner = (q: Pt) => {
      let bi = 0, bd = Infinity;
      parts.forEach((P, i) => { const d = near(q, P); if (d < bd) { bd = d; bi = i; } });
      return bi;
    };
    parts.forEach((poly, i) => {
      const walls = t.walls.filter((w) => owner(mid(w)) === i);
      const pts = [...poly, ...walls.flatMap((w) => [w.a, w.b])];
      out.push({
        ...t, id: i ? `${t.id}${'bcd'[i - 1]}` : t.id, poly, walls,
        obstacles: (t.obstacles ?? []).filter((o) => owner(mid(o)) === i),
        box: t.box && owner(polyCentroid(t.box)) === i ? t.box : undefined,
        category: walls.length ? 'dense' : 'light', height: walls.length ? 5 : 1.5, label: walls.length ? 'Ruins (Dense)' : 'Terrain area (Light)',
        bounds: { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) },
      });
    });
  }
  terrain.splice(0, terrain.length, ...out);
}

/**
 * The official layouts are point-symmetric about the centre, but they are traced from pictures, so a wall can come out a
 * little longer or shorter than its mirror, or lack one. Every wall gets its mirror, the same length as the longer of
 * the two (docs/05-tech-debt.md: the owner saw crooked, unequal walls).
 */
export function symmetrizeWalls(terrain: TerrainPiece[], W: number, H: number) {
  const mirror = (s: Seg): Seg => ({ a: { x: W - s.a.x, y: H - s.a.y }, b: { x: W - s.b.x, y: H - s.b.y } });
  const len = (s: Seg) => Math.hypot(s.a.x - s.b.x, s.a.y - s.b.y);
  const k = W / 44;
  const tol = 0.8 * k;
  const same = (s: Seg, m: Seg) => (dist(s.a, m.a) < tol && dist(s.b, m.b) < tol) || (dist(s.a, m.b) < tol && dist(s.b, m.a) < tol);
  const all = () => terrain.flatMap((t) => t.walls.map((w) => ({ t, w })));
  // a change must not put a wall alongside or across another one (the clean-up above removed those on purpose)
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const crosses = (s: Seg, t: Seg) => cross(t.a, t.b, s.a) * cross(t.a, t.b, s.b) < -0.3 && cross(s.a, s.b, t.a) * cross(s.a, s.b, t.b) < -0.3;
  const alongside = (s: Seg, t: Seg) => {
    const L = len(s);
    if (L < 1e-6) return false;
    const ux = (s.b.x - s.a.x) / L, uy = (s.b.y - s.a.y) / L;
    const side = (p: Pt) => (p.x - s.a.x) * uy - (p.y - s.a.y) * ux;
    if (Math.abs(side(t.a)) > 1.35 * k || Math.abs(side(t.b)) > 1.35 * k || Math.abs(side(t.a) - side(t.b)) > 0.45 * k) return false;
    const along = (p: Pt) => (p.x - s.a.x) * ux + (p.y - s.a.y) * uy;
    return Math.min(L, Math.max(along(t.a), along(t.b))) - Math.max(0, Math.min(along(t.a), along(t.b))) > 0.6 * k;
  };
  const clear = (c: Seg, except: Seg[]) => all().every(({ w }) => except.includes(w) || (!crosses(c, w) && !alongside(c, w) && !alongside(w, c)));
  const done = new Set<Seg>();
  for (const { w } of all()) {
    if (done.has(w)) continue;
    done.add(w);
    const m = mirror(w);
    const partner = all().find((x) => x.w !== w && !done.has(x.w) && same(x.w, m));
    if (!partner) {
      // no mirror: the piece the mirrored wall would stand in gets it, when it fits among the other walls
      const c = { x: (m.a.x + m.b.x) / 2, y: (m.a.y + m.b.y) / 2 };
      const host = terrain.filter((x) => x.kind !== 'objective-area' && x.poly.length > 2).sort((p, q) => dist(polyCentroid(p.poly), c) - dist(polyCentroid(q.poly), c))[0];
      if (host && clear(m, [w])) { host.walls.push(m); done.add(m); }
      continue;
    }
    done.add(partner.w);
    if (Math.abs(len(w) - len(partner.w)) > 0.3 * k) {
      // keep the longer one and make its mirror exactly its opposite (when that fits)
      const keep = len(w) >= len(partner.w) ? w : partner.w, other = keep === w ? partner.w : w;
      const m2 = mirror(keep);
      const flip = dist(other.a, m2.a) <= dist(other.a, m2.b);
      const next: Seg = flip ? { a: m2.a, b: m2.b } : { a: m2.b, b: m2.a };
      if (clear(next, [other, keep])) { other.a = next.a; other.b = next.b; }
    }
  }
}

export interface NewGameOptions {
  lists: [ArmyList, ArmyList];
  factions: [FactionData, FactionData];
  names: [string, string];
  /** terrain layout id; when omitted a random official layout for the two dispositions is used */
  deploymentId?: string;
  /** each player's Force Disposition (from one of their detachments) */
  dispositions?: [DispositionId, DispositionId];
  seed?: number;
  secondaryMode?: 'none' | 'tactical' | 'fixed';
  /** a short game: battle rounds before it ends (default 5) */
  maxRounds?: number;
  /** override primary mission id */
  primaryId?: string;
  /** the players the computer plays: they are not asked, everybody else is */
  bots?: PlayerId[];
}

export const emptyMission = (): MissionState => ({ condemned: [], consecrationUnits: [], done: [] });

/** Every Force Disposition the list's detachments give it (a detachment can count as more than one). */
export function listDispositionOptions(list: ArmyList, faction: FactionData): DispositionId[] {
  const out: DispositionId[] = [];
  for (const n of list.detachments) {
    const d = faction.detachments.find((x) => x.name === n);
    for (const name of d?.forceDisposition?.split(',') ?? []) {
      const id = dispositionId(name);
      if (id && !out.includes(id)) out.push(id);
    }
  }
  return out;
}

/** The Force Disposition a list brings: the one picked, else its first detachment's, else Take and Hold. */
export function listDisposition(list: ArmyList, faction: FactionData): DispositionId {
  const picked = dispositionId(list.disposition), options = listDispositionOptions(list, faction);
  return picked && options.includes(picked) ? picked : options[0] ?? 'take-and-hold';
}

export function createGame(o: NewGameOptions): GameState {
  o = { ...o, factions: [forChapter(o.factions[0], o.lists[0].subfaction), forChapter(o.factions[1], o.lists[1].subfaction)] };
  const disp: [DispositionId, DispositionId] = o.dispositions ?? [listDisposition(o.lists[0], o.factions[0]), listDisposition(o.lists[1], o.factions[1])];
  let layoutId = o.deploymentId;
  if (!layoutId || !layoutById(layoutId)) {
    const opts = layoutsFor(disp[0], disp[1]);
    const r = mulberryPick((o.seed ?? Date.now()) >>> 0, opts.length);
    layoutId = (opts[r] ?? LAYOUTS[0]).id;
  }
  const own = layoutById(layoutId)?.table; // the test range has its own small table
  const tableWidth = own?.width ?? RULES.battlefield.width;
  const tableHeight = own?.height ?? RULES.battlefield.height;

  const { terrain, objectives } = buildTerrain(layoutId, { width: tableWidth, height: tableHeight });
  const s: GameState = {
    version: 3,
    rng: (o.seed ?? Date.now()) >>> 0,
    round: 0,
    ...(o.maxRounds && o.maxRounds < RULES.battleRounds ? { maxRounds: o.maxRounds } : {}),
    turn: -1,
    firstPlayer: 0,
    active: 0,
    phase: 'deploy',
    deployTurn: 0,
    players: [0, 1].map((i) => ({
      name: o.names[i], listName: o.lists[i]?.name, factionId: o.factions[i].id, factionName: o.factions[i].name,
      cp: RULES.startingCP, vp: 0, vpByRound: [0, 0, 0, 0, 0, 0], role: 'attacker', stratagemsUsed: [], insaneBraveryUsed: false,
      oathTarget: null, waaaghUsed: false, riledUntilTurn: -10,
      secMode: o.secondaryMode ?? 'none', secDeck: [], secActive: [], secVp: 0, secByRound: [0, 0, 0, 0, 0, 0], secFixedVp: {}, secSwapUsed: false,
      armyRules: o.factions[i].armyRules,
      detachments: o.factions[i].detachments.filter((d) => o.lists[i].detachments.includes(d.name)),
      disposition: o.primaryId ? primaryById(o.primaryId).forceDisposition : disp[i], primaryId: o.primaryId ?? primaryFor(disp[i], disp[1 - i]).id, mission: emptyMission(), sec: { guards: [] },
      subfaction: o.lists[i].subfaction,
      battleSize: o.lists[i].battleSize,
    })) as unknown as GameState['players'],
    units: numberUnits([...buildUnits(o.lists[0], o.factions[0], 0), ...buildUnits(o.lists[1], o.factions[1], 1)]),
    terrain, objectives,
    deploymentId: layoutId,
    attackerPlayer: 0,
    ...(o.bots ? { bots: o.bots } : {}),
    table: { width: tableWidth, height: tableHeight },
    window: null, attack: null, fight: null, shockTests: [],
    destroyedByTurn: [], controlAtTurnStart: [], log: [], winner: null,
    markers: [], pendingActions: [], turnStart: null, modelDeaths: [],
  };
  for (const i of [0, 1] as const) {
    if (!s.players[i].detachments.some((d) => d.stratagems.some((st) => /Tzeentch Chaos Spawn/i.test(st.text)))) continue;
    s.players[i].spawnTemplate = buildUnits({ ...o.lists[i], units: [{ uid: 'gift-spawn', datasheet: 'Chaos Spawn', models: 1, pts: 0 }] }, o.factions[i], i)[0];
  }
  // Seed Spore Mines, Seed Mucolids, Spore Mine Cysts: units a Tyranid army adds during the battle
  for (const i of [0, 1] as const) {
    if (!o.lists[i].units.some((u) => o.factions[i].datasheets.find((d) => d.name === u.datasheet)?.abilities.some((a) => /^(Seed Spore Mines|Seed Mucolids|Spore Mine Cysts)$/.test(a.name)))) continue;
    for (const [name, n] of [['Spore Mines', 6], ['Mucolid Spores', 1]] as const) {
      const t = buildUnits({ ...o.lists[i], units: [{ uid: 'spore', datasheet: name, models: n, pts: 0 }] }, o.factions[i], i)[0];
      if (t) (s.players[i].sporeTemplates ??= {})[name] = t;
    }
  }
  // Parasitic Infection (Parasite of Mortrex): new Ripper Swarms units (GC armies borrow the Tyranid datasheet)
  for (const i of [0, 1] as const) {
    if (!o.lists[i].units.some((u) => o.factions[i].datasheets.find((d) => d.name === u.datasheet)?.abilities.some((a) => a.name === 'Parasitic Infection'))) continue;
    const F = o.factions[i].datasheets.some((d) => d.name === 'Ripper Swarms') ? o.factions[i] : { ...o.factions[i], datasheets: [...o.factions[i].datasheets, RIPPERS as unknown as FactionData['datasheets'][number]] };
    const t = buildUnits({ ...o.lists[i], units: [{ uid: 'rippers', datasheet: 'Ripper Swarms', models: 3, pts: 0 }] }, F, i)[0];
    if (t) (s.players[i].sporeTemplates ??= {})['Ripper Swarms'] = t;
  }
  // Numberless Horde (Shamblerot Vectorium): Poxwalkers units of 10 that join the army in later battle rounds (Battleline)
  for (const i of [0, 1] as const) {
    if (!o.lists[i].detachments.includes('Shamblerot Vectorium') || !o.factions[i].datasheets.some((d) => d.name === 'Poxwalkers')) continue;
    const t = buildUnits({ ...o.lists[i], units: [{ uid: 'horde', datasheet: 'Poxwalkers', models: 10, pts: 0 }] }, o.factions[i], i)[0];
    if (!t) continue;
    t.keywords = [...new Set([...t.keywords, 'BATTLELINE'])];
    t.models.forEach((m) => { m.keywords = [...new Set([...m.keywords, 'BATTLELINE'])]; });
    s.players[i].poxTemplate = t;
  }
  const ro = rollOff(s);
  s.attackerPlayer = ro.winner;
  // the winner decides who is the Attacker: a person is asked, a bot stays it
  const chooses = !!o.bots && !playsItself(s, ro.winner);
  const result = chooses ? `${o.names[ro.winner]} won and may choose` : `${o.names[ro.winner]} is the Attacker, ${o.names[other(ro.winner)]} deploys first`;
  log(s, `Roll-off for Attacker and Defender: ${o.names[0]} ${ro.a}, ${o.names[1]} ${ro.b}. ${result}`, 'roll', null);
  pushFx(s, { kind: 'rolloff', title: 'Roll-off: Attacker or Defender?', a: ro.a, b: ro.b, winner: ro.winner, result });
  s.players[ro.winner].role = 'attacker';
  s.players[other(ro.winner)].role = 'defender';
  pushFx(s, { kind: 'primary' });
  for (const ob of s.objectives as (ObjectiveState & { ownerRole?: string })[]) {
    if (ob.ownerRole) ob.owner = ob.ownerRole === 'attacker' ? s.attackerPlayer : other(s.attackerPlayer);
  }
  for (const u of s.units) if (hasKw(u, 'AIRCRAFT')) { u.status = 'reserves'; }
  s.deployTurn = other(s.attackerPlayer); // Defender deploys first
  for (const p of [0, 1] as PlayerId[]) if (s.players[p].secMode === 'tactical') s.players[p].secDeck = shuffle(s, MISSIONS.secondaries.map((x) => x.id));
  const L = deploymentById(layoutId);
  log(s, `Force Disposition: ${s.players[0].name} ${dispositionById(disp[0]).name} vs ${s.players[1].name} ${dispositionById(disp[1]).name}`, 'info', null);
  for (const p of [0, 1] as PlayerId[]) log(s, `${whose(s.players[p].name)} Primary Mission: ${primaryById(s.players[p].primaryId).name}`, 'info', p);
  log(s, `Layout: ${L.name}, ${L.matchup.map((m) => dispositionById(m).name).join(' vs ')} #${L.number} (${s.objectives.length} objectives)`, 'info', null);
  // Isolate and sanitize army rules so no third-party or allied bleed-through occurs
  for (const p of [0, 1] as PlayerId[]) {
    const P = s.players[p];
    if (P.factionId === 'CD') P.armyRules = P.armyRules.filter((r) => safeUpper((r as any)?.name || r) !== 'DARK PACTS');
    if (P.factionId === 'DRU') P.armyRules = P.armyRules.filter((r) => !['BATTLE FOCUS', 'DISPARATE PATHS'].includes(safeUpper((r as any)?.name || r)));
    if (P.factionId === 'GC') P.armyRules = P.armyRules.filter((r) => !['SYNAPSE', 'SHADOW IN THE WARP'].includes(safeUpper((r as any)?.name || r)));
    if (P.factionId === 'TS') P.armyRules = P.armyRules.filter((r) => safeUpper((r as any)?.name || r) !== 'DARK PACTS');
  }
  faceEnemy(s);
  // Declare Battle Formations: units that start the battle embarked (chosen in the army builder)
  for (const p of [0, 1] as PlayerId[]) {
    for (const e of o.lists[p].units) {
      if (!e.embarkIn || e.attachTo) continue;
      const t = s.units.find((x) => x.id === `p${p}-${e.embarkIn}`);
      if (!t) continue;
      for (const u of s.units.filter((x) => x.id === `p${p}-${e.uid}` || x.id === `p${p}-${e.uid}-b`)) {
        const why = canEmbarkIn(s, u, t);
        if (why) { log(s, `${u.name} cannot embark in ${t.name}: ${why}`, 'info', p); continue; }
        u.status = 'embarked';
        u.embarkedIn = t.id;
        log(s, `${u.name} starts the battle embarked in ${t.name}`, 'info', p);
      }
    }
  }
  if (chooses) openQuestion(s, { kind: 'roleChoice', player: s.attackerPlayer });
  // Declare Battle Formations: abilities fixed for the battle, "choose two of these", Master of the Fleet …
  applyStaticEffects(s);
  initAbilityChoices(s);
  fireAll(s, 'formation', 'both');
  emit(s, 'battleSetup', {});
  emit(s, 'setup', {});
  return s;
}

/** Oval bases and hulls start pointing from their deployment zone towards the enemy's. */
function faceEnemy(s: GameState) {
  for (const p of [0, 1] as PlayerId[]) {
    const a = polyCentroid(zoneOf(s, p)), b = polyCentroid(zoneOf(s, other(p)));
    for (const u of s.units) if (u.owner === p) for (const m of u.models) if (m.hl) m.rot = Math.atan2(b.y - a.y, b.x - a.x);
  }
}

export { zonePoly as zoneOf } from './missions';

// ---------- placement / movement validation ----------

export interface MoveCheck { ok: boolean; errors: string[]; bad: string[] }

export { canCrossDense, isMV, pathLength, settleMove, routeAround } from './pathing';

function endChecks(s: GameState, u: UnitState, pos: Map<string, Pt>, errors: string[], bad: Set<string>) {
  const W = tableW(s), H = tableH(s);
  const models = alive(u);
  const all = s.units.filter((x) => onBoard(x) || x.id === u.id).flatMap((x) => alive(x).map((m) => ({ m, owner: x.owner, unit: x.id })));
  for (const m of models) {
    const p = pos.get(m.id) ?? m;
    if (!onTable(bodyAt(m, p), W, H, EPS)) { errors.push(`${m.name} is off the battlefield`); bad.add(m.id); }
    for (const o of all) {
      if (o.m.id === m.id) continue;
      const op = o.unit === u.id ? pos.get(o.m.id) ?? o.m : o.m;
      if (gap(bodyAt(m, p), bodyAt(o.m, op)) < -0.02) { errors.push(`${m.name} overlaps another model`); bad.add(m.id); break; }
    }
    const why = terrainBars(s, m, p);
    if (why) { errors.push(`${m.name} ${why}`); bad.add(m.id); }
  }
  if (models.length > 1) {
    const pts = models.map((m) => pos.get(m.id) ?? m);
    const probs = coherencyProblems(pts, RULES.coherency.near, RULES.coherency.max, models);
    if (probs.length) { errors.push(`Out of Unit Coherency (each model within ${RULES.coherency.near}" of another, all within ${RULES.coherency.max}")`); probs.forEach((i) => bad.add(models[i].id)); }
  }
}

function engagedAt(s: GameState, u: UnitState, pos: Map<string, Pt>, enemy?: UnitState): UnitState[] {
  const enemies = enemy ? [enemy] : boardUnits(s, other(u.owner)).filter((e) => !hasKw(e, 'AIRCRAFT'));
  const mine = alive(u).map((m) => bodyAt(m, pos.get(m.id) ?? m));
  let mates: Body[] | undefined; // friends one of its models would touch
  return enemies.filter((e) => {
    const foes = alive(e);
    if (mine.some((m) => foes.some((n) => gap(m, n) <= RULES.engagementRange + 1e-6))) return true;
    mates ??= boardUnits(s, u.owner).filter((f) => f.id !== u.id).flatMap(alive).filter((f) => mine.some((m) => gap(m, f) <= 0.05));
    return mates.some((f) => foes.some((n) => gap(f, n) <= 0.05));
  });
}

export interface MoveOptions { fly?: boolean; targets?: string[]; maxOverride?: number }

/** The charge distance against these targets: Siegecraft takes 2 off when one of them has it (not on top of other
 *  negative modifiers to the roll). */
export function chargeReach(s: GameState, u: UnitState, targets: (string | UnitState)[] = []): number {
  const ts = targets.map((t) => (typeof t === 'string' ? unitById(s, t) : t));
  const f = unitFlags(s, u);
  // Eager for Vengeance: +X when the focus of hatred is one of the targets
  const roll = (u.chargeRoll ?? 0) + (f.chargeBonusVsOath && ts.some((t) => s.players[u.owner].oathTarget === t.id) ? f.chargeBonusVsOath : 0);
  const pen = Math.max(0, ...ts.map((t) => unitFlags(s, t).chargedMinus));
  const out = pen && rollMods(s, u).chargeBonus >= 0 && !f.ignoreMoveMods ? Math.max(0, roll - pen) : roll;
  return f.moveHalve ? Math.floor(out / 2) : out; // Gravitic Pulse
}

/** How far a Pile-in / Consolidation move may go (3", or more with stratagems such as Shock Onslaught). */
export function pileDistance(s: GameState, u: UnitState, kind: 'pileIn' | 'consolidate'): number {
  const f = unitFlags(s, u);
  const base = kind === 'pileIn' ? Math.max(RULES.pileIn.distance, f.pileIn) : Math.max(RULES.consolidate.distance, f.consolidate);
  // Dacatarai (Dread Host): enemy units engaged with that unit move less
  const minus = Math.max(0, ...engagedEnemies(s, u).map((e) => unitFlags(s, e).enemyPileMinus));
  return Math.max(0, base - minus);
}

export function maxMoveDistance(s: GameState, u: UnitState, kind: MoveKind, m: ModelState, opt: MoveOptions = {}): number {
  if (opt.maxOverride !== undefined) return opt.maxOverride;
  const fl = unitFlags(s, u);
  const M0 = Math.max(1, (fl.moveSet || (m.profile.M ?? 0)) + fl.move);
  const M = fl.moveHalve ? M0 / 2 : M0; // Gravitic Pulse: halve the Move characteristic and Advance rolls
  let max = 0;
  if (kind === 'normal' || kind === 'fallback') max = M;
  else if (kind === 'advance') max = M + (fl.moveHalve ? Math.floor((u.advanceRoll ?? 0) / 2) : (u.advanceRoll ?? 0));
  else if (kind === 'charge') max = chargeReach(s, u, opt.targets);
  else if (kind === 'pileIn' || kind === 'consolidate') max = pileDistance(s, u, kind);
  else if (kind === 'scout') max = scoutsOf(s, u);
  else if (kind === 'extra' || kind === 'surge') max = u.extraMove?.max ?? 0;
  if (opt.fly && ['normal', 'advance', 'fallback', 'extra'].includes(kind) && !u.core.hover) max -= RULES.flyTakeToSkiesPenalty;
  return Math.max(0, max);
}

/** Can take to the skies: it has FLY (for this move at least) and is not grounded (Traktor Kannon). */
export const canFly = (s: GameState, u: UnitState) => (hasKw(u, 'FLY') || !!u.extraMove?.fly) && !unitFlags(s, u).grounded;

export function validateMove(s: GameState, u: UnitState, kind: MoveKind, paths: Map<string, Pt[]>, opt: MoveOptions = {}): MoveCheck {
  const errors: string[] = [];
  const bad = new Set<string>();
  const pos = new Map<string, Pt>();
  for (const [id, path] of paths) pos.set(id, path[path.length - 1]);
  const enemyModels = boardUnits(s, other(u.owner)).filter((e) => !hasKw(e, 'AIRCRAFT')).flatMap(alive);
  if (opt.fly && !canFly(s, u)) errors.push(`${u.name} cannot take to the skies`);

  for (const m of alive(u)) {
    const path = paths.get(m.id);
    if (!path || path.length < 2) continue;
    const len = pathLength(path);
    const max = maxMoveDistance(s, u, kind, m, opt);
    if (len > max + 0.02) { errors.push(`${m.name} moved ${len.toFixed(1)}", more than ${max.toFixed(1)}"`); bad.add(m.id); }
    const blocked = moveBlock(s, u, m, path[0], path[path.length - 1], kind);
    if (blocked) { errors.push(blocked); bad.add(m.id); }
    const why = pathBlocked(s, u, kind, m, path, opt);
    if (why === 'enemy') { errors.push(`${m.name} cannot move through enemy models`); bad.add(m.id); }
    if (why === 'wall') { errors.push(`${m.name} cannot move through a terrain wall`); bad.add(m.id); }
  }
  endChecks(s, u, pos, errors, bad);
  const eng = engagedAt(s, u, pos);
  if (kind === 'scout') {
    const enemiesNear = boardUnits(s, other(u.owner)).some((e) => alive(u).some((m) => { const p = pos.get(m.id) ?? m; return alive(e).some((n) => gap(bodyAt(m, p), n) <= RULES.reserves.enemyDistance); }));
    if (enemiesNear) errors.push(`A Scout move must end more than ${RULES.reserves.enemyDistance}" from all enemy units`);
  }
  if (kind === 'surge') {
    // 21.02: the surge target is the closest enemy unit; the unit may end engaged with it (and should, if it can) but not with any other enemy unit
    const target = boardUnits(s, other(u.owner)).sort((x, y) => unitDistance(u, x) - unitDistance(u, y))[0];
    if (eng.some((e) => e.id !== target?.id)) errors.push('A surge move cannot end engaged with an enemy unit other than the closest one (the surge target)');
  } else if (['normal', 'advance', 'fallback', 'ingress', 'extra'].includes(kind) && eng.length) { errors.push(`Cannot end within Engagement Range (${RULES.engagementRange}") of an enemy`); }
  // Rigid Discipline: the move must end wholly in the deployment zone or within range of an objective
  if (kind === 'extra' && u.extraMove?.endIn) {
    const at = alive(u).map((m) => { const pth = paths.get(m.id); return { ...m, ...(pth ? pth[pth.length - 1] : {}) }; });
    if (!s.objectives.some((o) => at.some((m) => ptGap(m, o) <= RULES.objectiveMarkerRange + 1e-6))) errors.push('Must end within range of an objective');
  }
  if (kind === 'charge' || kind === 'heroic' as MoveKind) {
    const targets = (opt.targets ?? []).map((id) => unitById(s, id));
    for (const t of targets) if (!eng.includes(t)) errors.push(`Must end engaged with the target ${t.name}`);
    // owner decision (20 Nov 2026): a charge reaches base contact first, and only then is Engagement Range counted: the unit
    // must touch a target (or a friendly model that touches it); stopping 2" short is not enough. With several targets
    // (owner, 29 Nov 2026: "it says it must touch both, that is a bug") one contact is enough; the others only need Engagement Range
    if (kind === 'charge' && targets.length) {
      const at = (m: ModelState) => bodyAt(m, pos.get(m.id) ?? m);
      const touchesTarget = (t: UnitState) => alive(u).some((m) => alive(t).some((n) => gap(at(m), n) <= 0.05))
        || boardUnits(s, u.owner).some((f) => f.id !== u.id && alive(f).some((fm) => alive(t).some((n) => baseDist(fm, n) <= 0.05)) && alive(u).some((m) => alive(f).some((fm) => gap(at(m), fm) <= 0.05)));
      if (targets.every((t) => eng.includes(t)) && !targets.some(touchesTarget)) {
        // how far the closest model stops from a target's base: 0.3" short is a drag away from legal, and the circles drawn on the board are bigger than the bases
        const short = Math.min(...targets.flatMap((t) => alive(u).flatMap((m) => alive(t).map((n) => gap(at(m), n)))));
        errors.push(`Must reach base contact with ${targets.length > 1 ? 'one of the targets' : `the target ${targets[0].name}`} first (the closest model stops ${short.toFixed(short < 1 ? 2 : 1)}" short of its base; within Engagement Range is not enough)`);
      }
    }
    if (kind === 'charge' && u.chargeMust?.turn === s.turn && !targets.some((t) => t.id === u.chargeMust!.id)) errors.push(`Must charge ${unitById(s, u.chargeMust.id).name} too (it must end engaged with it)`);
    if (kind === 'charge' && unitFlags(s, u).chargeMustEngaged && !targets.some((t) => engagedEnemies(s, t).some((f) => f.id !== u.id))) errors.push('Refusal to be Outdone: must charge an enemy unit that is already engaged');
    for (const e of eng) if (!targets.includes(e)) errors.push(`Cannot end engaged with a unit that was not a target (${e.name})`);
    for (const m of alive(u)) {
      const path = paths.get(m.id);
      if (!path || path.length < 2 || pathLength(path) < 0.01) continue;
      const before = Math.min(...targets.flatMap((t) => alive(t).map((n) => baseDist(m, n))));
      const after = Math.min(...targets.flatMap((t) => alive(t).map((n) => gap(bodyAt(m, path[path.length - 1]), n))));
      if (after > before + 1e-6) { errors.push(`${m.name} must end closer to the target`); bad.add(m.id); }
    }
  }
  if (kind === 'pileIn' || kind === 'consolidate') {
    const engagedBefore = engagedEnemies(s, u);
    for (const m of alive(u)) {
      const path = paths.get(m.id);
      if (!path || path.length < 2 || pathLength(path) < 0.01) continue;
      if (enemyModels.some((e) => baseDist(m, e) <= 0.05)) { errors.push(`${m.name} is in base contact with an enemy and cannot move`); bad.add(m.id); }
      for (const e of engagedBefore) if (modelEngagedWith(m, e)) {
        const p = path[path.length - 1];
        if (!alive(e).some((n) => gap(bodyAt(m, p), n) <= RULES.engagementRange + 1e-6)) { errors.push(`${m.name} must stay engaged with ${e.name}`); bad.add(m.id); }
      }
    }
    if (kind === 'pileIn' && !eng.length) errors.push('After a pile-in move the unit must be engaged');
    const must = kind === 'consolidate' && unitFlags(s, u).consolidateEnd;
    if (must && alive(u).some((m) => pathLength(paths.get(m.id) ?? []) > 3 + 1e-6)
      && !(must === 'engaged' ? eng.length : cond(must, { s, A: { ...u, models: u.models.map((m) => ({ ...m, ...paths.get(m.id)?.at(-1) })) }, holder: u }))) errors.push(`A Consolidation of more than 3" must end ${must === 'engaged' ? 'engaged' : 'within range of your Acquisition objective'}`);
  }
  return { ok: errors.length === 0, errors: [...new Set(errors)], bad: [...bad] };
}

export function modelCanFitWhollyInZone(m: Body, zone: Pt[]): boolean {
  const xs = zone.map((p) => p.x), ys = zone.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  for (let y = minY + 1; y <= maxY - 1; y += 2) {
    for (let x = minX + 1; x <= maxX - 1; x += 2) {
      if (!pointInPoly({ x, y }, zone)) continue;
      for (const rot of [0, Math.PI / 2, m.rot ?? 0]) {
        if (bodyWhollyInPoly(bodyAt(m, { x, y, rot }), zone)) return true;
      }
    }
  }
  return false;
}

type Arrival = 'ingress' | 'deepStrike' | 'infiltrate';
/** How far from enemy units it must be set up, before what depends on the very spot and on the enemy. */
const setUpRange = (s: GameState, u: UnitState, how: Arrival, fl = unitFlags(s, u)): number =>
  how === 'deepStrike' ? fl.deepStrikeRange : Math.min(RULES.reserves.enemyDistance, fl.ingressRange ?? Infinity);
/** The same against one enemy unit, for the map to show: a jammer of its own can ask for more. */
export const keepAway = (s: GameState, u: UnitState, e: UnitState, how: Arrival): number => Math.max(setUpRange(s, u, how), how === 'infiltrate' ? 0 : unitFlags(s, e).omniScrambler);

/** A base that does not fit into the 6" along an edge at all (Defiler, Monolith, Titans): it is set up touching the edge,
 *  and its unit neither shoots nor charges that turn (Core Rules 03.02.02; AIRCRAFT may). */
const tooWide = (m: Body) => 2 * girth(m) > RULES.reserves.edgeDistance + EPS;

/** What the rules ask of each model of `u` set up this way, worked out once for many trial spots: every reason why `m`
 *  may not be set up at `p` (a caller in a hurry stops at the first). */
function setUpFaults(s: GameState, u: UnitState, how: 'deploy' | Arrival): (m: ModelState, p: Pt) => Generator<string> {
  const W = tableW(s), H = tableH(s);
  const zone = zoneOf(s, u.owner), enemyZone = zoneOf(s, other(u.owner));
  const enemies = boardUnits(s, other(u.owner)).map((e) => ({ e, models: alive(e) }));
  const fl = how === 'deploy' ? null : unitFlags(s, u);
  const base = how === 'deploy' ? 0 : setUpRange(s, u, how, fl!);
  const omnis = how === 'ingress' || how === 'deepStrike' ? enemies.map((x) => ({ ...x, omni: unitFlags(s, x.e).omniScrambler })).filter((x) => x.omni) : [];
  const wards = how !== 'deploy' && hasKw(u, 'DAEMON') ? s.objectives.filter((o) => o.warded !== undefined && o.warded !== null && o.warded !== u.owner && o.controller === o.warded) : [];
  const dsNear = how === 'deepStrike' ? fl!.deepStrikeNear : undefined;
  const hosts = dsNear ? boardUnits(s, u.owner).filter((f) => f.id !== u.id && (hasKw(f, dsNear.kw) || f.factionKeywords.includes(dsNear.kw))).flatMap(alive) : [];
  const noEnemyZone = how === 'ingress' && s.round < RULES.reserves.noEnemyZoneBeforeRound
    && !s.units.some((f) => f.owner === u.owner && (f.timed ?? []).some((t) => t.mark === 'mastersOfTheVoid'));
  const roomy = new Map<string, boolean>(); // can this Titan stand wholly in the zone at all, as it faces now
  const fitsZone = (m: ModelState) => { const k = `${m.id}|${m.rot}`; if (!roomy.has(k)) roomy.set(k, modelCanFitWhollyInZone(m, zone)); return roomy.get(k)!; };
  return function* (m, p) {
    const b = bodyAt(m, p), edge = Math.min(p.x, p.y, W - p.x, H - p.y);
    if (how === 'deploy') {
      // a Titan's footprint can be wider than a 12" deployment strip: its centre in the zone is enough only if it physically cannot fit wholly
      if (!bodyWhollyInPoly(b, zone) && !(m.keywords.includes('TITANIC') && edge <= (m.r ?? 1) + 0.5 && pointInPoly(p, zone) && !fitsZone(m))) yield 'Must be set up wholly within your deployment zone';
      return;
    }
    const keep = how === 'deepStrike' ? deepStrikeDistance(s, u, p, base) : base;
    // Death Approaches / Beckoning Blight: closer to some enemy units
    const keepFor = (e: UnitState) => (how === 'deepStrike' ? Math.min(keep, deepStrikeKeep(s, u, e, p, m) ?? keep) : keep);
    if (enemies.some(({ e, models }) => { const k = keepFor(e); return models.some((n) => gap(b, n) <= k); })) yield `Must be more than ${keep}" from all enemy units`;
    if (wards.some((o) => ptGap(b, o) <= 6 + EPS)) yield 'Cannot set up a DAEMON within 6" of an objective Warded by your opponent';
    if (dsNear && !hosts.some((n) => ptGap(n, p) + reachOf(m) <= dsNear.range + 1e-6)) yield `Must be set up wholly within ${dsNear.range}" of a friendly ${dsNear.kw} unit`;
    if (how === 'deepStrike' && fl!.deepStrikeInFlow && !deepStrikeZoneOk(s, u.owner, p, m.r)) yield 'Through the Veil: must be set up wholly within your Flow of Magic';
    for (const { e, models, omni } of omnis) if (models.some((n) => gap(b, n) <= omni)) yield `Cannot be set up within ${omni}" of ${e.name}`;
    if (how === 'infiltrate' && bodyTouchesPoly(b, RULES.reserves.enemyDistance, enemyZone)) yield `Infiltrators must be more than ${RULES.reserves.enemyDistance}" from the enemy deployment zone`;
    if (how === 'ingress') {
      const k = bodyBox(b), big = tooWide(m);
      if (big && Math.min(k.x0, k.y0, W - k.x1, H - k.y1) > 0.1) yield 'An ingress move must end touching a battlefield edge';
      if (!big && Math.min(k.x1, k.y1, W - k.x0, H - k.y0) > RULES.reserves.edgeDistance + EPS) yield `An ingress move must end wholly within ${RULES.reserves.edgeDistance}" of a battlefield edge`;
      if (noEnemyZone && bodyTouchesPoly(b, 0, enemyZone)) yield 'Cannot be set up in the enemy deployment zone before battle round 3';
    }
  };
}

/** `only`: check just that model (no coherency, overlap or engagement checks): the quick filter nudgePlacement runs on every trial spot. */
export function validatePlacement(s: GameState, u: UnitState, pos: Map<string, Pt>, how: 'deploy' | Arrival, only?: string): MoveCheck {
  const errors: string[] = [];
  const bad = new Set<string>();
  if (!only) endChecks(s, u, pos, errors, bad);
  const faults = setUpFaults(s, u, how);
  for (const m of alive(u)) if (!only || m.id === only) for (const why of faults(m, pos.get(m.id) ?? m)) { errors.push(why); bad.add(m.id); }
  if (!only && engagedAt(s, u, pos).length) errors.push('Must be set up unengaged');
  return { ok: !errors.length, errors: [...new Set(errors)], bad: [...bad] };
}

/** The places slid back until every base is on the table. */
export function ontoTable(s: GameState, u: UnitState, pos: Map<string, Pt>): Map<string, Pt> {
  const boxes = alive(u).map((m) => bodyBox(bodyAt(m, pos.get(m.id) ?? m)));
  const back = (lo: number[], hi: number[], len: number) => Math.max(0, -Math.min(...lo)) - Math.max(0, Math.max(...hi) - len);
  const x = back(boxes.map((k) => k.x0), boxes.map((k) => k.x1), tableW(s)), y = back(boxes.map((k) => k.y0), boxes.map((k) => k.y1), tableH(s));
  return new Map([...pos].map(([id, p]) => [id, { ...p, x: p.x + x, y: p.y + y }]));
}

/**
 * A unit put down over an edge, a wall or another unit: every model takes the free spot nearest to where it was put, the ones furthest over first, so
 * the unit packs itself against the edge or into the corner it was pushed into. What already fits stays as it is. Behind a wall from the middle of the
 * unit counts as further away: a push against a wall does not tear the unit in two. `alone`: only that model gives way.
 */
export function settlePlacement(s: GameState, u: UnitState, put: Map<string, Pt>, how: 'deploy' | Arrival, alone?: string): Map<string, Pt> {
  const ms = alive(u), W = tableW(s), H = tableH(s);
  const start = how === 'ingress' && !alone ? toEdge(s, u, put) : put, area = how === 'deploy' ? zoneOf(s, u.owner) : [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
  const c = polyCentroid(ms.map((m) => start.get(m.id) ?? m)), by = alone || pointInPoly(c, area) ? { x: 0, y: 0 } : wayIn(c, area);
  const want = new Map(ms.map((m) => { const p = start.get(m.id) ?? m; return [m.id, { x: p.x + by.x, y: p.y + by.y }]; })), mid = { x: c.x + by.x, y: c.y + by.y };
  if (validatePlacement(s, u, want, how).ok) return want;
  const others = boardUnits(s).filter((x) => x.id !== u.id).flatMap(alive).map((m) => bodyAt(m, m)), faults = setUpFaults(s, u, how);
  const walls = alone ? [] : s.terrain.flatMap((t) => t.walls).filter((w) => pointSegDist(mid, w) < 15);
  const stands = (m: ModelState, p: Pt, near: Body[]) => {
    const b = bodyAt(m, p);
    return onTable(b, W, H) && [...others, ...near].every((o) => gap(b, o) >= -0.01) && faults(m, p).next().done === true && !terrainBars(s, m, p);
  };
  /** The nearest free spot for this model beside those in `near`, and how far that is. */
  const spot = (m: ModelState, near: Body[], linked: boolean): { p: Pt; cost: number } | null => {
    const to = want.get(m.id)!;
    const free = (p: Pt) => stands(m, p, near) && (!linked || !near.length || near.some((o) => gap(bodyAt(m, p), o) <= RULES.coherency.near));
    const cost = (p: Pt) => dist(p, to) + (walls.some((w) => segSegDist({ a: mid, b: p }, w) < 1e-6) ? 3 : 0);
    let best: { p: Pt; cost: number } | null = null;
    for (let d = 0; d <= 9 && !(best && d >= best.cost); d += 0.25) for (let i = 0, n = d ? Math.max(12, Math.round(d * 12)) : 1; i < n; i++) {
      const p = { x: to.x + Math.cos((i / n) * Math.PI * 2) * d, y: to.y + Math.sin((i / n) * Math.PI * 2) * d };
      if (best && d >= best.cost || !free(p)) continue;
      const k = cost(p);
      if (!best || k < best.cost) best = { p, cost: k };
    }
    // flush: closer in ever smaller steps
    for (const step of best?.cost ? [0.2, 0.1, 0.05, 0.02, 0.01] : []) for (let moved = true; moved;) {
      moved = false;
      for (let i = 0; i < 8; i++) {
        const p: Pt = { x: best!.p.x + Math.cos((i / 4) * Math.PI) * step, y: best!.p.y + Math.sin((i / 4) * Math.PI) * step }, k = cost(p);
        if (k < best!.cost - 1e-4 && free(p)) { best = { p, cost: k }; moved = true; }
      }
    }
    return best;
  };
  const settle = (order: ModelState[], linked: boolean) => {
    const out = new Map(want), near = alone ? ms.filter((m) => m.id !== alone).map((m) => bodyAt(m, want.get(m.id)!)) : [];
    for (const m of order) { const p = spot(m, near, linked)?.p ?? want.get(m.id)!; out.set(m.id, p); near.push(bodyAt(m, p)); }
    return out;
  };
  const over = new Map(ms.map((m) => [m.id, alone ? 0 : spot(m, [], false)?.cost ?? 99]));
  const first = settle(alone ? ms.filter((m) => m.id === alone) : [...ms].sort((a, b) => over.get(b.id)! - over.get(a.id)!), false);
  if (validatePlacement(s, u, first, how).ok) return first;
  if (!alone) {
    const linked = settle([...ms].sort((a, b) => dist(want.get(a.id)!, mid) - dist(want.get(b.id)!, mid)), true);
    if (validatePlacement(s, u, linked, how).ok) return linked;
  }
  const nudged = nudgePlacement(s, u, first, how);
  return (!alone && !validatePlacement(s, u, nudged, how).ok && findPlacement(s, u, how, mid, undefined, 6)) || nudged;
}

/** The way from a point outside an area to the nearest point on its edge. */
function wayIn(p: Pt, area: Pt[]): Pt {
  const on = area.map((a, i) => {
    const b = area[(i + 1) % area.length], x = b.x - a.x, y = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)));
    return { x: a.x + x * t - p.x, y: a.y + y * t - p.y };
  });
  return on.reduce((a, b) => (Math.hypot(b.x, b.y) < Math.hypot(a.x, a.y) ? b : a));
}

/** Arriving from Reserves: the unit slid toward the edge that asks for the shortest way, until every base is where it has to be or the
 *  unit is at the edge. */
export function toEdge(s: GameState, u: UnitState, pos: Map<string, Pt>): Map<string, Pt> {
  const W = tableW(s), H = tableH(s);
  const boxes = alive(u).map((m) => ({ big: tooWide(m), k: bodyBox(bodyAt(m, pos.get(m.id) ?? m)) }));
  const way = (near: (k: typeof boxes[0]['k']) => number, far: (k: typeof boxes[0]['k']) => number) => Math.max(0, ...boxes.map(({ big, k }) => (big ? near(k) : far(k) - RULES.reserves.edgeDistance)));
  const [by, dx, dy] = [
    [way((k) => k.x0, (k) => k.x1), -1, 0], [way((k) => k.y0, (k) => k.y1), 0, -1],
    [way((k) => W - k.x1, (k) => W - k.x0), 1, 0], [way((k) => H - k.y1, (k) => H - k.y0), 0, 1],
  ].sort((a, b) => a[0] - b[0])[0];
  return ontoTable(s, u, new Map(alive(u).map((m) => { const p = pos.get(m.id) ?? m; return [m.id, { ...p, x: p.x + dx * by, y: p.y + dy * by }]; })));
}

/** Nudge only invalid models toward nearby legal spots without disturbing already-valid placement. */
export function nudgePlacement(s: GameState, u: UnitState, pos: Map<string, Pt>, how: 'deploy' | 'ingress' | 'deepStrike' | 'infiltrate'): Map<string, Pt> {
  const out = how === 'ingress' ? toEdge(s, u, pos) : new Map(pos);
  // a full check costs time in proportion to the unit, so a big squad gets fewer tries (a 30-model unit took 1-2 s per tap)
  let budget = Math.max(60, Math.floor(2400 / alive(u).length));
  const stuck = new Set<string>(); // models no spot nearby fixed: not searched again
  for (let pass = 0; pass < alive(u).length && budget > 0; pass++) {
    const before = validatePlacement(s, u, out, how);
    if (before.ok) break;
    const bad = new Set(before.bad);
    let changed = false;
    for (const m of alive(u)) {
      if (!bad.has(m.id) || stuck.has(m.id)) continue;
      const start = out.get(m.id) ?? m;
      // a hull or oval base also turns to find an angle that fits (between walls, inside a ruin), nearest spot first
      const rot0 = m.rot ?? 0;
      const turns = m.hl ? [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2] : [0];
      search: for (let step = 0; step <= 12; step++) for (const t of turns) for (let i = 0; i < (step ? 16 : 1); i++) {
        if (!step && !t) continue;
        const a = (i / 16) * Math.PI * 2, d = step * 0.25;
        const trial = new Map(out);
        trial.set(m.id, { x: start.x + Math.cos(a) * d, y: start.y + Math.sin(a) * d });
        if (m.hl) m.rot = rot0 + t;
        if (validatePlacement(s, u, trial, how, m.id).bad.length) continue; // fails on its own: no need to check the whole unit
        if (--budget < 0) break search;
        const check = validatePlacement(s, u, trial, how);
        if (!check.bad.includes(m.id) && check.bad.length < before.bad.length && check.bad.every((id) => bad.has(id))) {
          out.set(m.id, trial.get(m.id)!);
          changed = true;
          break search;
        }
      }
      if (!changed && m.hl) m.rot = rot0;
      if (!changed) stuck.add(m.id);
      if (changed) break;
    }
    if (!changed) break;
  }
  return out;
}

/** A unit in rows round `c`, every base as wide as it is, `pad` apart (one big base must not spread a whole mob out of
 *  coherency). Characters and big models take the middle, so casualties don't strand them. */
export const formationAt = (u: UnitState, c: Pt, facingUp = true, pad = alive(u).length > 12 ? 0.3 : 0.6) =>
  inRows(alive(u), Math.max(1, Math.ceil(Math.sqrt(alive(u).length))), c, pad, facingUp ? 1 : -1);

/** Rows of `perRow` round `c`, along x, the first one at the low y end (`up` -1: at the high end). */
export function inRows(ms: ModelState[], perRow: number, c: Pt, pad: number, up: 1 | -1 = 1): Map<string, Pt> {
  const size = new Map(ms.map((m) => { const k = bodyBox(bodyAt(m, { x: 0, y: 0 })); return [m.id, { x: k.x1 - k.x0, y: k.y1 - k.y0 }]; }));
  const stepX = Math.max(...[...size.values()].map((k) => k.x)) + pad, stepY = Math.max(...[...size.values()].map((k) => k.y)) + pad;
  const rows = Math.ceil(ms.length / perRow);
  const far = (i: number) => {
    const row = Math.floor(i / perRow), inRow = Math.min(perRow, ms.length - row * perRow);
    return Math.hypot(((i % perRow) - (inRow - 1) / 2) * stepX, (row - (rows - 1) / 2) * stepY);
  };
  const places = ms.map((_, i) => i).sort((a, b) => far(a) - far(b));
  const at: ModelState[] = [];
  [...ms].sort((a, b) => Number(b.isCharacter) - Number(a.isCharacter) || b.profile.W - a.profile.W).forEach((m, i) => { at[places[i]] = m; });
  const lines = Array.from({ length: rows }, (_, r) => at.slice(r * perRow, (r + 1) * perRow));
  const out = new Map<string, Pt>();
  const deep = lines.map((row) => Math.max(...row.map((m) => size.get(m.id)!.y)));
  let y = -(deep.reduce((a, d) => a + d + pad, 0) - pad) / 2;
  lines.forEach((row, r) => {
    let x = -(row.reduce((a, m) => a + size.get(m.id)!.x + pad, 0) - pad) / 2;
    for (const m of row) {
      const w = size.get(m.id)!.x;
      out.set(m.id, { x: c.x + x + w / 2, y: c.y + (y + deep[r] / 2) * up });
      x += w + pad;
    }
    y += deep[r] + pad;
  });
  return out;
}

/** The same bunched up (0.15" gaps), to tuck behind ruins and solid walls. */
export const compactFormation = (u: UnitState, c: Pt, facingUp = true) => formationAt(u, c, facingUp, 0.15);

/**
 * The unit packed as tight as it goes: each next model (characters and big bases first) touches one already set down, at the
 * spot nearest the middle, and overlaps none. Around `c`.
 */
export function tightFormation(u: UnitState, c: Pt): Map<string, Pt> {
  const order = [...alive(u)].sort((a, b) => Number(b.isCharacter) - Number(a.isCharacter) || b.profile.W - a.profile.W);
  const placed: { id: string; b: Body }[] = [];
  const fits = (b: Body) => placed.every((q) => gap(q.b, b) >= 0.005);
  for (const m of order) {
    if (!placed.length) { placed.push({ id: m.id, b: bodyAt(m, c) }); continue; }
    let best: { d: number; b: Body } | null = null;
    for (const q of placed) for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2, at = (d: number) => bodyAt(m, { x: q.b.x + Math.cos(a) * d, y: q.b.y + Math.sin(a) * d });
      // from clear of it, come in until the next step would touch (round bases reach that at once)
      let d = reachOf(q.b) + reachOf(m) + 0.01;
      while (d > 0.05 && gap(q.b, at(d - 0.05)) >= 0.01) d -= 0.05;
      const b = at(d), far = Math.hypot(b.x - c.x, b.y - c.y);
      if ((!best || far < best.d - 1e-6) && fits(b)) best = { d: far, b };
    }
    placed.push({ id: m.id, b: best ? best.b : bodyAt(m, { x: c.x, y: c.y }) });
  }
  const mid = { x: placed.reduce((a, q) => a + q.b.x, 0) / placed.length, y: placed.reduce((a, q) => a + q.b.y, 0) / placed.length };
  return new Map(placed.map((q) => [q.id, { x: q.b.x + c.x - mid.x, y: q.b.y + c.y - mid.y }]));
}

/** Models hugging a transport's hull on the side facing `angle`: up to two rings, so a whole squad fits wholly within
 *  3" (a grid of 10 would stick out too far). Characters take the middle of the arc. */
/**
 * The unit set up next to a hull (getting out of a transport), on the side `angle` points to, every model wholly
 * within `within`" of the hull: a compact block, two rows deep where the bases fit inside the distance, filled from
 * the middle of that side outwards — not a ring round the whole vehicle. Falls back to arcs when the block can't fit.
 */
export function ringFormation(u: UnitState, tm: ModelState, angle: number, maxArc = 2 * Math.PI, within = 3): Map<string, Pt> {
  return packFormation(u, tm, angle, within) ?? arcFormation(u, tm, angle, maxArc);
}

/**
 * Getting out next to a hull with something in the way (walls, other units, the enemy; objective markers do not block): the same
 * packing as ringFormation, but each model only takes a spot it may end on. Null when the unit doesn't fit that side.
 */
export function fitFormation(s: GameState, u: UnitState, tm: ModelState, angle: number, within = 3, engage = false): Map<string, Pt> | null {
  const W = tableW(s), H = tableH(s);
  const reach = tm.r + within + 2;
  const others = s.units.filter((x) => x.id !== u.id && onBoard(x)).flatMap((x) => alive(x).map((m) => ({ m, foe: x.owner !== u.owner && !hasKw(x, 'AIRCRAFT') })))
    .filter(({ m }) => ptGap(m, tm) <= reach + 1);
  const walls = s.terrain.flatMap((t) => t.walls).filter((w) => pointSegDist(tm, w) <= reach + 1);
  const boxes = s.terrain.filter((t) => (t.box || t.kind === 'container') && t.poly.some((q) => dist(q, tm) <= reach + 12));
  const free = (m: ModelState, p: Pt) => {
    if (!onTable(bodyAt(m, p), W, H)) return false;
    for (const o of others) {
      const g = gap(bodyAt(m, p), o.m);
      if (g < 0.02 || (o.foe && !engage && g <= RULES.engagementRange + 0.02)) return false;
    }
    if (walls.some((w) => pointSegDist(p, w) < m.r * 0.85 + 0.02)) return false;
    const walker = ['INFANTRY', 'BEAST', 'BEASTS', 'SWARM', 'FLY', 'MONSTER'].some((k) => m.keywords.includes(k));
    for (const t of boxes) {
      if (t.kind === 'container' && pointInPoly(p, t.poly) && !walker) return false;
      if (t.box && bodyTouchesPoly(bodyAt(m, p), -0.05, t.box) && !(walker && bodyWhollyInPoly(bodyAt(m, p), t.box))) return false;
    }
    return true;
  };
  return packFormation(u, tm, angle, within, free);
}

/** Every legal way to set `u` up round its transport, one per direction (16 directions, the side facing the closest enemy
 *  first): the plain packing, then the packing round walls and models in the way. The Around buttons step through them. */
export function disembarkSpots(s: GameState, u: UnitState, t: UnitState): Map<string, Pt>[] {
  const tm = alive(t)[0];
  if (!tm) return [];
  const flags = unitFlags(s, t), combat = disembarkMode(s, t, u) === 'combat';
  const within = disembarkReach(s, t, u);
  const foes = boardUnits(s, other(u.owner)).flatMap(alive);
  const near = foes.length ? foes.reduce((x, m) => (dist(m, tm) < dist(x, tm) ? m : x)) : null;
  const a0 = near ? Math.atan2(near.y - tm.y, near.x - tm.x) : 0;
  const out: Map<string, Pt>[] = [];
  const same = (a: Map<string, Pt>, b: Map<string, Pt>) => [...a].every(([id, p]) => { const q = b.get(id); return !!q && dist(p, q) < 0.5; });
  const dirs = Array.from({ length: 16 }, (_, k) => a0 + k * (Math.PI / 8));
  const add = (pos: Map<string, Pt> | null | undefined) => { if (pos && validateDisembark(s, u, t, pos).ok && !out.some((p) => same(p, pos))) { out.push(pos); return true; } return false; };
  // the plain packings all round first (cheap); the packing round walls and models only where that found nothing,
  // and only while there are few spots (a side blocked by the enemy is not worth a slow search)
  const open = dirs.map((a) => add(ringFormation(u, tm, a, Math.PI * 0.8, within)) || add(ringFormation(u, tm, a, 2 * Math.PI, within)));
  for (const [k, a] of dirs.entries()) {
    if (open[k] || out.length >= 6) continue;
    add(fitFormation(s, u, tm, a, within, combat || flags.disembarkEngaged));
  }
  // in order round the hull, so Around > turns one way and < Around the other
  const turn = (pos: Map<string, Pt>) => { const c = polyCentroid([...pos.values()]); return (Math.atan2(c.y - tm.y, c.x - tm.x) - a0 + 4 * Math.PI) % (2 * Math.PI); };
  return out.sort((x, y) => turn(x) - turn(y));
}

/** Ways to set a unit up round a hull, the side facing `angle` first: the plain packings, then packings round
 *  whatever is in the way (each tried only when the earlier ones were turned down). */
export function* hullSpots(s: GameState, u: UnitState, tm: ModelState, angle: number, within = 3, engage = false): Generator<Map<string, Pt>> {
  const turns = Array.from({ length: 16 }, (_, k) => angle + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8));
  for (const arc of [Math.PI * 0.8, 2 * Math.PI]) for (const a of turns) yield ringFormation(u, tm, a, arc, within);
  for (const a of turns) { const pos = fitFormation(s, u, tm, a, within, engage); if (pos) yield pos; }
}

function packFormation(u: UnitState, tm: ModelState, angle: number, within: number, free?: (m: ModelState, p: Pt) => boolean): Map<string, Pt> | null {
  const ms = [...alive(u)].sort((a, b) => Number(b.isCharacter) - Number(a.isCharacter) || b.r - a.r);
  const placed: Body[] = [];
  const out = new Map<string, Pt>();
  const ax = { x: Math.cos(angle), y: Math.sin(angle) };
  // every spot round the hull for a model of this kind, the middle of the chosen side first, then outwards; whether the hull,
  // walls and other units leave it free is looked up once, when it is reached
  const kinds = new Map<string, { p: Pt; score: number; ok?: boolean }[]>();
  const spotsFor = (m: ModelState) => {
    const kind = `${m.name}|${m.r}|${m.hl ?? ''}|${m.rot ?? ''}`, known = kinds.get(kind);
    if (known) return known;
    const spots: { p: Pt; score: number; ok?: boolean }[] = [];
    // a hull is longer one way: search from its narrowest to its widest reach
    const rIn = girth(tm) + girth(m) + 0.08, rOut = reachOf(tm) + within - girth(m) - 0.03;
    for (let R = rIn; R <= rOut + 1e-9; R += 0.12) {
      const step = 0.05 / Math.max(1, R / 3);
      for (let k = 0; k * step <= Math.PI; k++) for (const sgn of k ? [1, -1] : [1]) {
        const a = angle + sgn * k * step, x = Math.cos(a) * R, y = Math.sin(a) * R;
        const side = Math.abs(((a - angle + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * R;
        spots.push({ p: { x: tm.x + x, y: tm.y + y }, score: side - (x * ax.x + y * ax.y) * 0.15 });
      }
    }
    kinds.set(kind, spots.sort((p, q) => p.score - q.score));
    return spots;
  };
  // clear of the hull, the whole base within `within`
  const open = (m: ModelState, p: Pt) => !(tm.hl && (gap(bodyAt(m, p), tm) < 0.08 || ptGap(tm, p) + reachOf(m) > within - 0.03)) && (!free || free(m, p));
  for (const m of ms) {
    let best: { p: Pt; score: number } | null = null;
    for (const c of spotsFor(m)) {
      if (best && c.score >= best.score) break;
      let near = 0;
      if (placed.length) {
        // clear of the models already out, in coherency (within 2" of one of them); further from the hull only when it packs tighter
        const b = bodyAt(m, c.p), gaps = placed.map((q) => gap(q, b));
        if (gaps.some((g) => g < 0.06) || !gaps.some((g) => g <= 1.9)) continue;
        near = Math.min(...placed.map((q) => dist(q, c.p))) * 0.3;
      }
      if (best && c.score + near >= best.score) continue;
      if (c.ok ??= open(m, c.p)) best = { p: c.p, score: c.score + near };
    }
    if (!best) return null;
    placed.push(bodyAt(m, best.p));
    out.set(m.id, best.p);
  }
  return out;
}

/** Fallback: rings round the hull, each ring's arc at most `maxArc` radians wide. */
function arcFormation(u: UnitState, tm: ModelState, angle: number, maxArc: number): Map<string, Pt> {
  const ms = [...alive(u)].sort((a, b) => Number(b.isCharacter) - Number(a.isCharacter) || b.r - a.r);
  const rMax = Math.max(...ms.map((m) => m.r));
  const out = new Map<string, Pt>();
  let placed = 0;
  // each ring hugs the hull with every base at its own size (a Lieutenant's 40mm next to Intercessors' 32mm); as many as
  // fit go on the inner ring (the one inside 3" of the hull): coherency only needs one friend within 2" and the whole
  // unit within 9" (between bases), so one arc is fine while its ends stay that close
  for (let ring = 0; placed < ms.length && ring < 4; ring++) {
    const gap = 0.12 + ring * (2 * rMax + 0.08);
    const rad = (m: ModelState) => tm.r + m.r + gap;
    const width = (m: ModelState) => 2 * Math.asin(Math.min(1, (m.r + 0.06) / rad(m)));
    const R = tm.r + rMax + gap;
    const spanMax = (RULES.coherency.max + 2 * rMax) / (2 * R) >= 1 ? 2 * Math.PI : 2 * Math.asin((RULES.coherency.max + 2 * rMax) / (2 * R));
    const take: ModelState[] = [];
    let total = 0;
    for (const m of ms.slice(placed)) {
      const w = width(m);
      if (take.length && (total + w > Math.min(2 * Math.PI, maxArc) + 1e-6 || total + w / 2 > spanMax + width(take[0]) / 2)) break;
      take.push(m); total += w;
    }
    // the first in the middle of the arc, then alternately to each side
    let left = -width(take[0]) / 2, right = width(take[0]) / 2;
    take.forEach((m, k) => {
      const w = width(m);
      let a = 0;
      if (k > 0 && k % 2) { a = right + w / 2; right += w; } else if (k > 0) { a = left - w / 2; left -= w; }
      out.set(m.id, { x: tm.x + Math.cos(angle + a) * rad(m), y: tm.y + Math.sin(angle + a) * rad(m) });
    });
    placed += take.length;
  }
  return out;
}

/** DEPLOYMENT (Convergence of Dominion): when first set up its models need no coherency, and from then on each is a separate unit. */
function splitIntoSeparateUnits(s: GameState, u: UnitState) {
  const ms = alive(u);
  if (ms.length < 2) return;
  const each = Math.round(u.pts / ms.length);
  const rest = ms.slice(1);
  rest.forEach((m, i) => {
    const c = structuredClone(u);
    c.id = `${u.id}-sep${i + 1}`;
    c.models = [m];
    c.startingStrength = 1;
    c.pts = each;
    addUnit(s, c);
  });
  u.models = [ms[0], ...u.models.filter((m) => m.dead)];
  u.startingStrength = 1;
  u.pts = u.pts - each * rest.length;
  log(s, `${u.name}: each model is now a separate unit`, 'info', u.owner);
}

export function placeUnit(s: GameState, u: UnitState, pos: Map<string, Pt>) {
  const first = u.status !== 'board' && u.abilities.some((a) => /treated as a separate unit/i.test(a.text ?? ''));
  for (const m of alive(u)) { const p = pos.get(m.id)!; m.x = p.x; m.y = p.y; }
  u.status = 'board';
  if (first) splitIntoSeparateUnits(s, u);
  u.setUpTurn = s.turn;
  if (s.phase !== 'deploy' && s.phase !== 'scouts') arrivalShock(s, u);
  // Seeker of the Unfound: one objective, the first time it is set up
  if (!u.seekerObjective && unitHasAbility(u, 'Seeker of the Unfound')) askSeek(s, u, 'Seeker of the Unfound');
}

export function reservesPoints(s: GameState, p: PlayerId) {
  return s.units.filter((u) => u.owner === p && u.status === 'reserves' && !hasKw(u, 'AIRCRAFT')).reduce((a, u) => a + u.pts, 0);
}
export function armyPoints(s: GameState, p: PlayerId) {
  return s.units.filter((u) => u.owner === p).reduce((a, u) => a + u.pts, 0);
}

/** Battle formation: before setting anything up, a player declares which units start in Reserves (Strategic Reserves
 *  or Deep Strike), all at once. It cannot be changed afterwards; deployment then only sets units up. */
export function declareReserves(s: GameState, p: PlayerId, ids: string[]): string | null {
  if ((s.reservesDeclared ?? []).includes(p)) return 'Reserves are already declared';
  const units = s.units.filter((u) => ids.includes(u.id) && u.owner === p && u.status === 'pending');
  const pts = reservesPoints(s, p) + units.filter((u) => !hasKw(u, 'AIRCRAFT')).reduce((a, u) => a + u.pts, 0);
  if (pts > armyPoints(s, p) * RULES.reserves.maxPointsFraction) return `Reserves cannot exceed ${RULES.reserves.maxPointsFraction * 100}% of the army's points`;
  for (const u of units) {
    u.status = 'reserves';
    log(s, `${u.name} starts in Strategic Reserves${hasDeepStrike(s, u) ? ' (Deep Strike)' : ''}`, 'info', p);
  }
  s.reservesDeclared = [...(s.reservesDeclared ?? []), p];
  emit(s, 'reservesChanged', { p });
  if (!s.units.some((u) => u.owner === p && u.status === 'pending')) nextDeployer(s);
  return null;
}

export function deployUnit(s: GameState, unitId: string, pos: Map<string, Pt>, how: 'deploy' | 'infiltrate' = 'deploy'): MoveCheck {
  const u = unitById(s, unitId);
  const chk = validatePlacement(s, u, pos, how);
  if (!chk.ok) return chk;
  placeUnit(s, u, pos);
  // Infiltrators and Scouts don't stack: a unit set up outside its zone by Infiltrators gives up its Scout move
  const zone = zoneOf(s, u.owner);
  u.infiltrated = how === 'infiltrate' && !alive(u).every((m) => bodyWhollyInPoly(m, zone));
  log(s, `Deployed ${u.name}${u.infiltrated ? ' (Infiltrators)' : ''}`, 'info', u.owner);
  // Event Companion, Deploy Armies: setting up a TITANIC unit means skipping your next turn to set up a unit
  if (hasKw(u, 'TITANIC') && s.units.some((x) => x.owner === other(u.owner) && x.status === 'pending')) { s.deploySkip = u.owner; log(s, `${u.name} is TITANIC: ${s.players[u.owner].name} skips their next set-up turn`, 'info', u.owner); }
  nextDeployer(s);
  return chk;
}

export function sendToReserves(s: GameState, unitId: string): string | null {
  const u = unitById(s, unitId);
  if (reservesPoints(s, u.owner) + u.pts > armyPoints(s, u.owner) * RULES.reserves.maxPointsFraction) return `Strategic Reserves cannot exceed ${RULES.reserves.maxPointsFraction * 100}% of the army's points`;
  u.status = 'reserves';
  log(s, `${u.name} is in Strategic Reserves${hasDeepStrike(s, u) ? ' (Deep Strike)' : ''}`, 'info', u.owner);
  emit(s, 'reservesChanged', { p: u.owner });
  nextDeployer(s);
  return null;
}

export function nextDeployer(s: GameState) {
  const pending = (p: PlayerId) => s.units.some((u) => u.owner === p && u.status === 'pending');
  if (s.redeploy) return; // re-deploying: the player says when they are done
  const o = other(s.deployTurn);
  if (s.deploySkip === o && pending(s.deployTurn)) { s.deploySkip = undefined; return; } // o set up a TITANIC unit: this player goes again
  if (pending(o)) s.deployTurn = o;
  else if (!pending(s.deployTurn)) finishDeployment(s);
}

// the army's own units (Space Marines, Adeptus Custodes) — not allies
const isAstartes = (u: UnitState) => ['ADEPTUS ASTARTES', 'ADEPTUS CUSTODES', 'THOUSAND SONS', 'WORLD EATERS', 'HERETIC ASTARTES', 'EMPEROR’S CHILDREN'].some((k) => u.factionKeywords.includes(k) || hasKw(u, k));

/** Abilities that let a player redeploy units once both armies are deployed: how many, and of which kind. */
const REDEPLOY: { name: string; n: number; infantryOnly: boolean; units?: string[]; imperiumBattleline?: boolean; rollD3?: boolean; textHas?: string }[] = [
  { name: 'Strategic Slaughter', n: 3, infantryOnly: false, units: ['JAKHALS', 'GOREMONGERS'] }, // World Eaters: Cult of Blood
  { name: 'Tactical Perfection', n: 2, infantryOnly: false, units: ['EMPEROR’S CHILDREN'] }, // Emperor's Children: Mercurial Host
  { name: 'Master of Deceit', n: 3, infantryOnly: true },
  { name: 'Grand Illusion', n: 3, infantryOnly: false, units: ['NECRONS'] }, // Necrons: C'tan Shard of the Deceiver
  { name: 'Strategium Command', n: 3, infantryOnly: false },
  // Enhancements that redeploy (2026 Codex)
  { name: 'Cyber-familiar', n: 3, infantryOnly: true },
  { name: 'Defensive Mastery', n: 3, infantryOnly: true },
  { name: 'Hunter’s Guile', n: 3, infantryOnly: false },
  { name: "Hunter's Guile", n: 3, infantryOnly: false },
  { name: 'Chariots of the Storm', n: 3, infantryOnly: false },
  { name: "Castellan's Mark", n: 3, infantryOnly: false }, // Adeptus Custodes
  { name: 'Scryer of Fates (Psychic)', n: 3, infantryOnly: false }, // Thousand Sons: Ahriman
  { name: 'Duplicitous Malediction', n: 3, infantryOnly: false },
  { name: 'Fleet Command', n: 3, infantryOnly: false }, // Chaos Space Marines: Masters of the Maelstrom
  { name: "Kaptin's Hat", n: 3, infantryOnly: true }, // Orks: Wreckas enhancement
  { name: 'Liber Heresius', n: 3, infantryOnly: false },
  { name: 'Solid-image Projection Unit', n: 3, infantryOnly: false, units: ['T’AU EMPIRE'] }, // T'au: Kauyon
  { name: 'Kroot Ambush', n: 2, infantryOnly: false, units: ['KROOT'] }, // T'au: Kroot Trail Shaper (its unit and one more)
  { name: 'Warrant of Trade', n: 3, infantryOnly: false, imperiumBattleline: true, rollD3: true },
  { name: 'Prince of Corsairs', n: 3, infantryOnly: false, units: ['AELDARI'] }, // Aeldari: Prince Yriel
  { name: 'Shedskin Raiment', n: 3, infantryOnly: false, units: ['HARLEQUINS'] },
  { name: 'Veiled Hunter', n: 3, infantryOnly: true, units: ['SKITARII'] }, // Adeptus Mechanicus
  { name: 'Precognisant', n: 3, infantryOnly: false, units: ['DRUKHARI'] }, // Drukhari: Lady Malys
  { name: 'The Collegiate Astrolex', n: 3, infantryOnly: false, units: ['ASTRA MILITARUM'] }, // Astra Militarum: Lord Solar Leontus
  { name: 'Guerrilla Honours', n: 3, infantryOnly: true, units: ['ASTRA MILITARUM'] },
  { name: 'Grand Strategist', n: 2, infantryOnly: false, units: ['REGIMENT', 'SQUADRON'], textHas: 'redeploy' }, // the Armoured Infantry one (Combined Arms' gives an Order)
];

function redeployFor(s: GameState, p: PlayerId) {
  const mine = s.units.filter((u) => u.owner === p && (u.status === 'board' || u.status === 'embarked'));
  return REDEPLOY.filter((r) => mine.some((u) => unitHasAbility(u, r.name) && (!r.textHas || [...u.abilities, ...u.enhancements].some((a) => a.name === r.name && a.text?.includes(r.textHas!))))).sort((a, b) => b.n - a.n)[0];
}

/** Units a player may pick up to redeploy now. */
export function redeployCandidates(s: GameState): UnitState[] {
  const r = s.redeploy;
  if (!r) return [];
  return s.units.filter((u) => u.owner === r.player && (u.status === 'board' || u.status === 'reserves')
    && (r.source === 'Warrant of Trade'
      ? hasKw(u, 'BATTLELINE') && (hasKw(u, 'IMPERIUM') || u.factionKeywords.includes('IMPERIUM'))
      : r.source === 'Liber Heresius'
      ? hasKw(u, 'AGENTS OF THE IMPERIUM') || u.factionKeywords.includes('AGENTS OF THE IMPERIUM')
      : r.units ? true : isAstartes(u))
    && (!r.infantryOnly || hasKw(u, 'INFANTRY')) && (!r.units || r.units.some((k) => hasKw(u, k) || u.factionKeywords.includes(k))) && !u.transport);
}

/** Pick a unit up: it is placed again (deployment rules) or, with toReserves, goes into Strategic Reserves (no limit). */
export function redeployUnit(s: GameState, unitId: string, toReserves: boolean): string | null {
  const r = s.redeploy;
  const u = unitById(s, unitId);
  if (!r || r.left <= 0 || !redeployCandidates(s).includes(u)) return 'This unit cannot be redeployed';
  r.left--;
  if (toReserves) {
    if (reservesPoints(s, u.owner) + u.pts > armyPoints(s, u.owner) * RULES.reserves.maxPointsFraction) return `Strategic Reserves cannot exceed ${RULES.reserves.maxPointsFraction * 100}% of the army's points`;
    extractToReserves(s, u, r.source);
  } else {
    u.status = 'pending';
  }
  log(s, `${r.source}: ${u.name} ${toReserves ? 'moved into Strategic Reserves' : 'picked up to be set up again'}`, 'info', u.owner);
  return null;
}

/** The re-deploying player is done (every unit picked up has been placed again). */
export function endRedeploy(s: GameState): string | null {
  const r = s.redeploy;
  if (!r) return null;
  if (s.units.some((u) => u.owner === r.player && u.status === 'pending')) return 'Set up the units you picked up first';
  s.redeploy = { ...r, left: 0, done: [...r.done, r.player] };
  finishDeployment(s);
  return null;
}

function finishDeployment(s: GameState) {
  // redeploy abilities, the attacker first; each player once
  const doneP = s.redeploy?.done ?? [];
  const order: PlayerId[] = s.attackerPlayer != null ? [s.attackerPlayer, other(s.attackerPlayer)] : [0, 1];
  for (const p of order) {
    if (doneP.includes(p)) continue;
    const r = redeployFor(s, p);
    if (!r) continue;
    const left = r.rollD3 ? rollExpr(s, 'D3').total : r.n;
    s.redeploy = { player: p, left, infantryOnly: r.infantryOnly, source: r.name, done: doneP, units: r.units };
    s.deployTurn = p;
    log(s, `${r.name}: ${s.players[p].name} can redeploy ${left} unit(s)${r.infantryOnly ? ' (INFANTRY)' : ''}: set up again or move into Strategic Reserves`, 'info', p);
    return;
  }
  s.redeploy = undefined;
  // a DEDICATED TRANSPORT with nobody inside at the start of the battle is not deployed: it counts as destroyed (18)
  for (const t of s.units) {
    if (!t.transport || !hasKw(t, 'DEDICATED TRANSPORT') || t.status === 'destroyed' || !alive(t).length) continue;
    if (s.units.some((u) => u.embarkedIn === t.id && u.status === 'embarked')) continue;
    t.status = 'destroyed';
    for (const m of t.models) { m.dead = true; m.wounds = 0; }
    log(s, `${t.name} (Dedicated Transport) has no unit embarked → not set up, counts as destroyed`, 'kill', t.owner);
  }
  const ro = rollOff(s);
  s.firstPlayer = ro.winner;
  pushFx(s, { kind: 'rolloff', title: 'Roll-off: who goes first?', a: ro.a, b: ro.b, winner: ro.winner, result: `${s.players[ro.winner].name} goes first` });
  log(s, `Roll-off for first turn: ${s.players[0].name} ${ro.a} – ${s.players[1].name} ${ro.b} → ${s.players[ro.winner].name} goes first`, 'roll', null);
  s.round = 1;
  s.turn = -1;
  // Scout moves, the first player first; a player with none to make is not asked
  s.phase = 'scouts';
  s.deployTurn = ro.winner;
  emit(s, 'preBattle', {});
  if (canScout(s, 0) || canScout(s, 1)) log(s, 'Pre-battle: Scout moves (first player first)', 'info', null);
  if (!waits(s) && !canScout(s, ro.winner)) endScouts(s);
}

const ownScouts = (s: GameState, u: UnitState) => Math.max(u.core.scouts ?? 0, unitFlags(s, u).scouts);
export const scoutsOf = (s: GameState, u: UnitState) => {
  if (u.infiltrated) return 0;
  const own = ownScouts(s, u);
  if (own || s.turn >= 0 || !u.transport || !hasKw(u, 'DEDICATED TRANSPORT') || u.status !== 'board') return own;
  // 24.31: a DEDICATED TRANSPORT wholly within its deployment zone can make a Scout move when every unit embarked in it has Scouts
  const pax = s.units.filter((x) => x.embarkedIn === u.id && x.status === 'embarked');
  if (!pax.length || !pax.every((x) => ownScouts(s, x) > 0) || !alive(u).every((m) => bodyWhollyInPoly(bodyAt(m, m), zoneOf(s, u.owner)))) return 0;
  return Math.min(...pax.map((x) => ownScouts(s, x)));
};
export const hasDeepStrike = (s: GameState, u: UnitState) => !!u.core.deepStrike || unitFlags(s, u).deepStrike;
export const scoutUnits = (s: GameState, p: PlayerId) => s.units.filter((u) => u.owner === p && u.status === 'board' && scoutsOf(s, u) > 0 && !u.scoutDone);

/** Units with Scouts in Strategic Reserves can be set up now, wholly within their deployment zone (24.31). */
export const scoutReserves = (s: GameState, p: PlayerId) => s.phase !== 'scouts' ? [] : s.units.filter((u) => u.owner === p && u.status === 'reserves' && !hasKw(u, 'AIRCRAFT') && !u.cultAmbush && !u.scoutDone && ownScouts(s, u) > 0);

export function scoutFromReserves(s: GameState, u: UnitState, pos: Map<string, Pt>): MoveCheck {
  if (!scoutReserves(s, u.owner).includes(u)) return { ok: false, errors: ['This unit cannot be set up from Reserves with Scouts now'], bad: [] };
  const chk = validatePlacement(s, u, pos, 'deploy');
  if (!chk.ok) return chk;
  placeUnit(s, u, pos);
  u.scoutDone = true;
  log(s, `${u.name} (Scouts) is set up from Strategic Reserves in its deployment zone`, 'info', u.owner);
  emit(s, 'reservesChanged', { p: u.owner });
  return chk;
}

const canScout = (s: GameState, p: PlayerId) => scoutUnits(s, p).length + scoutReserves(s, p).length > 0;

export function endScouts(s: GameState) {
  if (s.deployTurn === s.firstPlayer) { s.deployTurn = other(s.firstPlayer); if (canScout(s, s.deployTurn)) return; }
  startTurn(s, s.firstPlayer);
}

// ---------- turn structure ----------

function resetTurnFlags(s: GameState) {
  for (const u of s.units) {
    u.move = null; u.advanceRoll = null; u.maxMoved = 0; u.selectedToShoot = false; u.declaredCharge = false;
    u.chargeRoll = null; u.chargeTargets = []; u.fought = false; u.weaponsFired = []; u.gunsLeft = undefined; u.cantCharge = false;
    u.buffs = u.buffs.filter((b) => b.until === 'battle');
  }
}

export function startTurn(s: GameState, p: PlayerId) {
  s.turn += 1;
  s.active = p;
  expireTimed(s, 'turnStart', p);
  resetTurnFlags(s);
  emit(s, 'turnBegin', { p });
  s.controlAtTurnStart = s.objectives.map((o) => o.controller);
  if (s.turn === 0) startOfBattle(s);
  onTurnStart(s);
  log(s, `Battle Round ${s.round}, ${whose(s.players[p].name)} turn`, 'info', p);
  detOnCommandStart(s, p, p === s.firstPlayer);
  if (s.turn === 0) { emit(s, 'battleStart', {}); fireAll(s, 'battleStart', 'both'); }
  if (p === s.firstPlayer) {
    emit(s, 'roundStart', {});
    fireAll(s, 'roundStart', 'both');
  }
  emit(s, 'turnStart', { p });
  startCommand(s);
}

function startCommand(s: GameState) {
  s.phase = 'command';
  s.ordersUsed = {};
  expireTimed(s, 'commandStart', s.active);
  // Instant of Grace / Birth of a Saga end
  for (const t of (s.tempCharacters ?? []).filter((x) => x.by === s.active)) {
    const m = s.units.find((u) => u.id === t.unitId)?.models.find((x) => x.id === t.modelId);
    if (m) { m.isCharacter = false; m.keywords = m.keywords.filter((k) => k !== 'CHARACTER'); }
  }
  if (s.tempCharacters) s.tempCharacters = s.tempCharacters.filter((x) => x.by !== s.active);
  for (const p of [0, 1] as PlayerId[]) {
    s.players[p].cp += RULES.cpPerCommandPhase;
  }
  log(s, `+${RULES.cpPerCommandPhase}CP to both players (${s.players[0].cp} / ${s.players[1].cp})`, 'cp', null);
  emit(s, 'commandStart', { p: s.active });
  fireFor(s, 'commandStart', s.active);
  fireFor(s, 'eachCommandStart', 'both');
  if (s.players[s.active].secActive.includes('burden-of-trust')) assignGuards(s, s.active);
  if (s.players[s.active].secMode === 'tactical') drawCards(s, s.active, 2);
  emitReact(s, other(s.active), 'enemyCommandStart', {});
  // Creeping Dread (Null Maiden Vigil): enemy PSYKER units and units below starting strength near it test at -1
  const dreads = boardUnits(s, other(s.active)).filter((e) => unitFlags(s, e).creepingDread > 0);
  const dreaded = (u: UnitState) => onBoard(u) && (hasKw(u, 'PSYKER') || alive(u).length < u.startingStrength)
    && dreads.some((e) => unitDistance(u, e) <= unitFlags(s, e).creepingDread + 1e-6);
  // Terror Descends / Terror Made Manifest: enemy units below Starting Strength near them must test
  const terrorSrc = boardUnits(s, other(s.active)).filter((e) => unitFlags(s, e).terrorBelow > 0);
  const terror = (u: UnitState) => onBoard(u) && alive(u).length < u.startingStrength ? terrorSrc.filter((e) => unitDistance(u, e) <= unitFlags(s, e).terrorBelow + 1e-6) : [];
  const terrorMod = (u: UnitState) => Math.min(0, ...terror(u).map((e) => unitFlags(s, e).terrorBelowMod + (hasKw(u, 'PSYKER') ? unitFlags(s, e).terrorPsykerMod : 0)));
  s.shockTests = s.units
    .filter((u) => u.owner === s.active && u.status !== 'destroyed' && u.status !== 'pending' && alive(u).length)
    .filter((u) => u.battleShocked || strength(u) === 'half' || strength(u) === 'belowHalf' || dreaded(u) || terror(u).length > 0)
    .map((u) => ({ unitId: u.id, result: null, passed: null, ...(dreaded(u) ? { mod: -1 } : terrorMod(u) ? { mod: terrorMod(u) } : {}) }));
}

export function rollBattleShock(s: GameState, unitId: string, insaneBravery = false) {
  const t = s.shockTests.find((x) => x.unitId === unitId)!;
  const u = unitById(s, unitId);
  if (insaneBravery) {
    spendStratagem(s, u.owner, 'insane-bravery', u);
    t.result = 0; t.passed = true; t.auto = true;
  } else {
    const { result, passed } = rollShock(s, u, t.mod ?? 0, 'Battle-shock step');
    t.result = result ?? 0; t.passed = passed; t.auto = result === null;
  }
  const was = u.battleShocked;
  u.battleShocked = !t.passed;
  if (was && t.passed) log(s, `${u.name} is no longer Battle-shocked`, 'info', u.owner);
  if (!was && !t.passed) becameShocked(s, u);
  emit(s, 'shockResult', { u, passed: t.passed });
}

/** The bot's decisions at the end of a phase of the other player (Echo of the Ravenspire …), set by botPlus.ts. */
let phaseEndHook: ((s: GameState, phase: Phase) => void) | null = null;
export const setPhaseEndHook = (h: (s: GameState, phase: Phase) => void) => { phaseEndHook = h; };

type EndStep = [name: string, run: () => void];
const endReacts = (s: GameState, on: ReactOn, ...ps: PlayerId[]) => ps.map((p): EndStep => [`${on}${p}`, () => emitReact(s, p, on, {})]);
const endActs = (s: GameState, when: Trigger, who: PlayerId | 'both'): EndStep => [when, () => fireFor(s, when, who)];

/** What happens at the end of this phase, in order. */
function endSteps(s: GameState): EndStep[] {
  const me = s.active, opp = other(me);
  const steps: Partial<Record<Phase, EndStep[]>> = {
    command: [endActs(s, 'commandEnd', me)],
    movement: [...endReacts(s, 'enemyMovementEnd', opp), ['opponentMovementEnd', () => offerOpponentMovementEnd(s)], endActs(s, 'movementEnd', me), ['movementOver', () => emit(s, 'movementEnd', { p: me })],
      coreAsk(s, 'fireOverwatch'), coreAsk(s, 'rapidIngress')],
    shooting: [...endReacts(s, 'shootingPhaseEnd', opp, me), endActs(s, 'shootingEnd', 'both')],
    charge: [...endReacts(s, 'enemyChargePhaseEnd', opp), ['saviour', () => miraculousSaviour(s)], endActs(s, 'chargeEnd', me), coreAsk(s, 'heroicIntervention')],
    fight: [...endReacts(s, 'fightPhaseEnd', opp, me), endActs(s, 'fightEnd', 'both')],
  };
  return steps[s.phase] ? [...endReacts(s, 'anyPhaseEnd', opp, me), ...steps[s.phase]!] : [];
}

/** Runs the steps one after the other, each once. False: a question one of them asked is open; its answer goes on from here (afterReaction). */
function stepsDone(s: GameState, steps: EndStep[], ending: GameState['ending'] = true): boolean {
  const done = (s.reactDone ??= []), at = phaseKey(s);
  s.ending = ending;
  for (const [name, run] of steps) {
    if (waits(s) || phaseKey(s) !== at) return false;
    const key = `${at}:${name}`;
    if (done.includes(key)) continue;
    done.push(key);
    if (done.length > 40) done.splice(0, done.length - 40);
    run();
  }
  if (waits(s) || phaseKey(s) !== at) return false;
  s.ending = false;
  return true;
}

export function endPhase(s: GameState) {
  const L = s.lastAct;
  if (s.phase === 'shooting' && L?.kind === 'attack' && L.turn === s.turn && L.phase === s.phase) endUnitShooting(s, unitById(s, L.unitId)); // the last unit to shoot kept some weapons back
  if (!waits(s)) updateControl(s);
  if (!stepsDone(s, endSteps(s))) return;
  // Rise to the Challenge: a unit gets to fight once more before the phase ends
  // (only while it is still alive and able to fight: a unit destroyed after Frenzy does not hold the phase open)
  if (s.fight?.forcedNext && s.fight.eligible.includes(s.fight.forcedNext) && fightEligibleNow(s, unitById(s, s.fight.forcedNext))) return;
  if (s.phase === 'fight' && !stepsDone(s, [endActs(s, 'opponentFightEnd', other(s.active))])) return;
  updateControl(s);
  if (s.phase === 'movement') {
    // Uphold the Honour of the Emperor (Vow-sworn Crusaders): objectives INFANTRY control now are secured
    for (const u of boardUnits(s, s.active)) {
      if (!unitFlags(s, u).secureAtMovementEnd || !hasKw(u, 'INFANTRY')) continue;
      for (const o of s.objectives) if (o.controller === s.active && assignedObjective(s, u) === o.id && alive(u).some((m) => ptGap(m, o) <= RULES.objectiveMarkerRange + 1e-6)) o.secured = s.active;
    }
  }
  emit(s, 'phaseEnd', { phase: s.phase });
  resolveRevivals(s);
  expireTimed(s, 'phaseEnd', s.active);
  if (s.phase === 'command') {
    emit(s, 'commandEnd', { p: s.active });
    scoreTiming(s, 'endOfYourCommandPhase');
    s.phase = 'movement';
    expireTimed(s, 'movementStart', s.active);
    fireFor(s, 'movementStart', s.active);
    emit(s, 'movementStart', { p: s.active });
    // Falsehood: the hidden Chaos Lord in Reserves can take a Legionary's place now
    fire(s, 'movementStart', s.units.filter((u) => u.owner === s.active && u.status === 'reserves' && u.enhancements.some((e) => e.name === 'Falsehood')));
    s.engagedAtStart = boardUnits(s).filter((u) => isEngaged(s, u)).map((u) => u.id);
    emitReact(s, other(s.active), 'enemyMovementStart', {});
  } else if (s.phase === 'movement') {
    for (const u of boardUnits(s, s.active)) if (!u.move) { u.move = 'stationary'; u.lastStationaryTurn = s.turn; }
    s.phase = 'shooting';
    expireTimed(s, 'shootingStart', s.active);
    // "at the start of your (opponent's) Shooting phase" (Marked by Fate, Treason of Tzeentch …)
    emit(s, 'shootingStart', { p: s.active });
    askCore(s, 'smokescreen');
    fireFor(s, 'shootingStart', s.active);
    fireFor(s, 'oppShootingStart', other(s.active));
    emitReact(s, other(s.active), 'enemyShootingStart', {});
  } else if (s.phase === 'shooting') {
    s.phase = 'charge';
    fireFor(s, 'chargeStart', s.active);
    fireFor(s, 'oppChargeStart', other(s.active));
    emitReact(s, other(s.active), 'enemyChargePhaseStart', {});
  } else if (s.phase === 'charge') {
    s.phase = 'fight';
    startFight(s);
    emitReact(s, other(s.active), 'enemyFightStart', {});
  } else if (s.phase === 'fight') {
    phaseEndHook?.(s, 'fight');
    s.fight = null;
    endTurn(s);
  }
  s.units.forEach((u) => { if (u.buffs) u.buffs = u.buffs.filter((b) => b.until !== 'phase'); u.weaponsFired = []; u.gunsLeft = undefined; });
}

/** The End of Turn step (07.02): first the rules of the units, then both players consult their mission, the active player first. */
function endTurn(s: GameState) {
  const me = s.active, opp = other(me);
  const steps: EndStep[] = [
    ['turnOver', () => turnOver(s)],
    ['actions', () => onTurnEnd(s)],
    ['primary', () => { scoreTiming(s, 'endOfYourTurn'); for (const p of [me, opp]) scorePrimary(s, 'endOfAnyTurn', p); }],
    ...[me, opp].map((p): EndStep => [`cards${p}`, () => scoreCards(s, p)]),
  ];
  if (stepsDone(s, steps, 'turn')) finishTurn(s);
}

/** Secondary Missions at the end of a turn (Event Companion): score what is due, then discard Tactical cards for 1CP in the own turn.
 *  A person is asked where there is something to decide: a card that would pay less than it can, a CP to gain. */
function scoreCards(s: GameState, p: PlayerId) {
  const P = s.players[p], mine = s.active === p, tactical = P.secMode === 'tactical', last = s.round === lastRound(s) && s.active !== s.firstPlayer;
  const asks = tactical && !last && !playsItself(s, p);
  for (const c of dueCards(s, p)) if (!asks || c.vp >= FULL_CARD) bankSecondary(s, p, c.id, c.vp);
  if (asks) {
    const score = dueCards(s, p);
    if (score.length || (mine && P.secActive.length && canGainCp(s, p))) openQuestion(s, { kind: 'discardCards', player: p, score });
  } else if (mine && tactical) discardCards(s, p, endOfTurnDiscardHook?.(s, p) ?? []);
}

function turnOver(s: GameState) {
  expireTimed(s, 'turnEnd', s.active);
  // Regaining coherency (03.03)
  for (const u of boardUnits(s)) {
    let models = alive(u);
    let probs = coherencyProblems(models, RULES.coherency.near, RULES.coherency.max, models);
    while (probs.length && models.length > 1) {
      const c = polyCentroid(models);
      // controlling player's choice: drop ordinary, low-wound models first, furthest from the group
      const worst = probs.map((i) => models[i]).sort((a, b) => Number(a.isCharacter) - Number(b.isCharacter) || a.profile.W - b.profile.W || dist(b, c) - dist(a, c))[0];
      killModel(s, u, worst);
      log(s, `${u.name}: ${worst.name} removed (out of Unit Coherency)`, 'info', u.owner);
      models = alive(u);
      probs = coherencyProblems(models, RULES.coherency.near, RULES.coherency.max, models);
    }
  }
  // Aircraft return to reserves at the end of the opponent's turn
  for (const u of boardUnits(s, other(s.active))) if (hasKw(u, 'AIRCRAFT')) extractToReserves(s, u, 'Aircraft');
  updateControl(s);
  emit(s, 'turnEnd', { p: s.active });
}

/** The rest of the turn's end: next turn, or the end of the battle round. */
function finishTurn(s: GameState) {
  const second = s.active !== s.firstPlayer;
  if (!second) { s.phase = 'command'; startTurn(s, other(s.active)); return; }
  // end of battle round
  emit(s, 'roundEnd', {});
  if (s.round >= RULES.reserves.destroyedAfterRound) {
    for (const u of s.units) if (u.status === 'reserves' && !hasKw(u, 'AIRCRAFT') && !u.cultAmbush && !u.repositioned) {
      u.status = 'destroyed';
      log(s, `${u.name} did not arrive from Reserves by battle round ${s.round} → destroyed`, 'kill', u.owner);
    }
  }
  if (s.round >= lastRound(s)) { endBattle(s); return; }
  s.round += 1;
  startTurn(s, s.firstPlayer);
}

export function endBattle(s: GameState) {
  for (const p of [s.firstPlayer, other(s.firstPlayer)] as PlayerId[]) scoreTiming(s, 'endOfBattle', p);
  // Event Companion, Determine Victor: each player scores 10VP if their army is painted to a Battle Ready standard
  // (the models on screen are all painted)
  if (!s.battleReadyScored) {
    s.battleReadyScored = true;
    for (const p of [0, 1] as PlayerId[]) { s.players[p].vp += RULES.battleReadyVp; log(s, `${s.players[p].name}: Battle Ready army +${RULES.battleReadyVp}VP`, 'vp', p); }
  }
  s.phase = 'gameover';
  const [a, b] = [s.players[0].vp + (s.players[0].secVp ?? 0), s.players[1].vp + (s.players[1].secVp ?? 0)];
  s.winner = a === b ? 'draw' : a > b ? 0 : 1;
  log(s, `Battle over: ${s.players[0].name} ${a} VP – ${s.players[1].name} ${b} VP → ${s.winner === 'draw' ? 'draw' : s.players[s.winner].name + ' wins!'}`, 'vp', null);
}

// ---------- movement phase actions ----------

export function rollAdvance(s: GameState, u: UnitState) {
  const det = rollMods(s, u);
  if (det.advanceFixed) {
    // Full Throttle / Target Sighted: no Advance roll, a fixed bonus instead
    u.advanceRoll = det.advanceFixed;
    log(s, `${u.name} Advance: no roll, +${det.advanceFixed}"`, 'info', u.owner);
    return;
  }
  let raw = det.advanceSix ? 6 : d6(s);
  if (raw < 4) {
    const rescued = rescueDie(s, u, 'advance', { need: 4 });
    if (rescued !== null) raw = rescued.v;
  }
  const bonus = det.advanceBonus;
  u.advanceRoll = raw + bonus;
  pushFx(s, { kind: 'roll', owner: u.owner, title: `Advance, ${u.name}`, dice: [raw], result: `Advance +${u.advanceRoll}"`, good: u.advanceRoll >= 4, unitId: u.id, at: centreOf(u) });
  log(s, `${u.name} Advance: rolled ${u.advanceRoll}${det.advanceSix ? ' (Detachment rule: counts as 6)' : ''}`, 'roll', u.owner);
}

/** Free re-roll of an Advance or Charge roll from a detachment rule (once per roll). */
export function canDetReroll(s: GameState, u: UnitState, what: 'advance' | 'charge'): boolean {
  const r = rollMods(s, u);
  return (what === 'advance' ? r.rerollAdvance && !r.advanceSix : r.rerollCharge) && u.detRerolled !== `${s.turn}:${what}`;
}
export function detReroll(s: GameState, u: UnitState, what: 'advance' | 'charge', fly = false, cap?: number) {
  u.detRerolled = `${s.turn}:${what}`;
  log(s, `${u.name}: re-roll ${what === 'advance' ? 'Advance' : 'Charge'} for free (Detachment rule)`, 'info', u.owner);
  if (what === 'advance') rollAdvance(s, u);
  else {
    // Snarling Protector: that re-roll means ending engaged with an enemy unit engaged with the friendly PSYKER
    if (u.abilities.some((a) => a.name === 'Snarling Protector')) {
      const psy = boardUnits(s, u.owner).filter((f) => f.id !== u.id && hasKw(f, 'PSYKER') && unitDistance(u, f) <= 12 + 1e-6);
      u.chargeOnly = { turn: s.turn, ids: psy.flatMap((f) => engagedEnemies(s, f).map((e) => e.id)) };
    }
    u.declaredCharge = false; declareCharge(s, u, fly, cap);
  }
}

/** Enemy units the unit's models passed over during this move. */
function movedOverUnits(s: GameState, u: UnitState, paths: Map<string, Pt[]>): UnitState[] {
  const segs = alive(u).flatMap((m) => { const p = paths.get(m.id) ?? []; return p.slice(1).map((q, i) => ({ a: p[i], b: q, r: girth(m) })); });
  if (!segs.length) return [];
  return s.units.filter((e) => e.owner !== u.owner && onBoard(e) && alive(e).some((n) => segs.some((g) => segSegDist(axis(n), g) <= girth(n) + g.r)));
}

/** A facing within 20 degrees of straight along or across the table snaps to it, so a squad driven slightly askew lines up square. */
export function squareUp(rot: number) {
  const q = Math.round(rot / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(rot - q) <= Math.PI / 9 ? q : rot;
}

/** An oval base or hull turns to face the way it last travelled, the way a vehicle drives — only when the turned
 *  base still fits (on the table, clear of other models and walls) and is engaged with exactly the same enemy models. */
function faceTravel(s: GameState, m: ModelState, from: Pt) {
  const W = tableW(s), H = tableH(s);
  if (dist(from, m) < 0.3) return;
  const turned = { ...bodyAt(m, m), rot: squareUp(Math.atan2(m.y - from.y, m.x - from.x)) };
  const others = s.units.filter((x) => onBoard(x)).flatMap(alive).filter((o) => o.id !== m.id);
  const engaged = (b: Body) => others.map((o) => gap(b, o) <= RULES.engagementRange + 1e-6).join();
  if (!onTable(turned, W, H) || endSpotBlocked(s, turned, turned) || others.some((o) => gap(turned, o) < -0.02) || engaged(turned) !== engaged(m)) return;
  m.rot = turned.rot;
}

/** Turn a unit's long bases in place while it is being moved or set up: the facing applies wherever the move ends
 *  (the end-of-move checks test it there) and the move keeps it. `keep` false when undoing a turn on Cancel. */
export function turnUnit(s: GameState, unitId: string, to: (rot: number, m: ModelState) => number | undefined, keep = true) {
  for (const m of s.units.find((x) => x.id === unitId)?.models ?? []) if (m.hl && !m.dead) { m.rot = to(m.rot ?? 0, m); if (keep) m.keepRot = true; else delete m.keepRot; }
}

export function commitMove(s: GameState, u: UnitState, kind: MoveKind, given: Map<string, Pt[]>) {
  // copy the points first: a path may start at the model object itself, which is about to move
  const paths = new Map([...given].map(([id, p]) => [id, p.map((q) => ({ x: q.x, y: q.y }))]));
  let maxMoved = 0;
  const engagedBefore = kind === 'fallback' ? engagedEnemies(s, u) : [];
  // Savage Frenzy / Judgement of the Weak / Cut Off Their Escape: falling back from these units forces Desperate Escape
  // (a MONSTER or VEHICLE only where the rule names it, with rolls of its own: WHERE D'YA FINK YOU'RE GOING?)
  const big = alive(u).every(isMV), engaged = engagedBefore.map((e) => ({ e, fx: effectsFor(s, e).map((a) => a.e).filter((x) => x.forceDesperate && (!big || x.desperateBig)) })).filter((x) => x.fx.length);
  const forced = engaged.map((x) => x.e), extraRolls = big ? Math.max(0, ...engaged.flatMap((x) => x.fx.map((f) => f.desperateBig!.n * engagedBefore.filter((e) => hasKw(e, f.desperateBig!.kw)).length))) : 0;
  for (const m of alive(u)) {
    const path = paths.get(m.id);
    const keep = m.keepRot;
    delete m.keepRot;
    if (!path || path.length < 2) continue;
    maxMoved = Math.max(maxMoved, pathLength(path));
    const end = path[path.length - 1];
    m.x = end.x; m.y = end.y;
    if (!keep && m.hl) faceTravel(s, m, path[path.length - 2]);
  }
  if (['normal', 'advance', 'fallback'].includes(kind)) emit(s, 'moved', { u, kind, paths });
  if (['normal', 'advance', 'fallback', 'stationary', 'ingress'].includes(kind)) u.move = kind;
  if (['normal', 'advance', 'fallback'].includes(kind)) s.lastAct = { unitId: u.id, owner: u.owner, kind: 'move', turn: s.turn, phase: s.phase, targets: [], lost: [] };
  const reactAfterMove = ['normal', 'advance', 'fallback'].includes(kind) && u.owner === s.active && s.phase === 'movement';
  if (kind === 'extra' && u.extraMove?.asMove) u.move = 'normal';
  if (kind === 'extra' || kind === 'surge') u.extraMove = undefined;
  if (kind === 'scout') u.scoutDone = true;
  u.maxMoved = Math.max(u.maxMoved, maxMoved);
  if (kind === 'fallback' && ((u.battleShocked && !onlyFortifications(engagedBefore)) || forced.length)) {
    // Desperate Escape: hazard roll per model, made before moving (resolved here for simplicity)
    // forced by an ability while also battle-shocked: −1 to each test; Repulsed by Weakness (Favoured Champions): −1 more
    const worse = (forced.length && u.battleShocked ? 1 : 0) + Math.max(0, ...forced.flatMap((e) => effectsFor(s, e).filter((a) => a.e.desperateMinus && (a.e.if ?? []).every((c) => cond(c, { s, A: e, T: u, holder: a.holder }))).map((a) => a.e.desperateMinus!)));
    const { fails } = hazardTest(s, u, alive(u).length + extraRolls, `Desperate Escape${forced.length ? ` (forced by ${forced.map((f) => f.name).join(', ')})` : ''}`, worse);
    if (fails) applyMortalWounds(s, u, fails * (alive(u).every(isMV) ? RULES.hazard.mortalWoundsMonsterVehicle : RULES.hazard.mortalWounds), 'Desperate Escape');
  }
  const moved = alive(u).filter((m) => (paths.get(m.id)?.length ?? 0) > 1 && pathLength(paths.get(m.id)!) > 0.01);
  if (moved.length) pushFx(s, { kind: 'move', unitId: u.id, owner: u.owner, moveKind: kind, paths: moved.map((m) => [m.id, paths.get(m.id)!.map((q) => ({ x: q.x, y: q.y }))]) });
  const label: Record<string, string> = { scout: 'Scout move', normal: 'Normal move', advance: 'Advance', fallback: 'Fall back', charge: 'Charge move', pileIn: 'Pile-in', consolidate: 'Consolidate', ingress: 'Ingress' };
  if (['normal', 'advance', 'fallback'].includes(kind)) {
    // "each time this model ends a Normal move, select one enemy unit it moved over" (Flame-wreathed, Slashing Dive)
    u.movedOver = { key: phaseKey(s), ids: movedOverUnits(s, u, paths).map((e) => e.id) };
    fire(s, 'endOfNormalMove', [u]);
  }
  onMoveEnd(s, u, kind);
  homerLost(s, u);
  if (label[kind]) log(s, `${u.name}: ${label[kind]}${maxMoved ? ` (${maxMoved.toFixed(1)}")` : ''}`, 'info', u.owner);
  // Shokk-boosta: a hazard roll for each model after the Advance
  if (kind === 'advance' && unitFlags(s, u).advanceHazard) {
    const { fails } = hazardTest(s, u, alive(u).length, 'After Advancing');
    if (fails) applyMortalWounds(s, u, fails * (alive(u).every(isMV) ? RULES.hazard.mortalWoundsMonsterVehicle : RULES.hazard.mortalWounds), 'Hazard');
  }
  // reactions of the other player: "if an enemy unit ends a move within 8" of this unit …", "… Falls Back, this unit can make a Normal move"
  if (u.owner === s.active && (kind === 'charge' || (s.phase === 'movement' && ['normal', 'advance', 'fallback', 'ingress'].includes(kind)))) {
    offerReactions(s, 'enemyMovedNear', u, { move: kind });
    if (kind === 'fallback' && engagedBefore.length) offerReactions(s, 'enemyFellBack', u, { by: engagedBefore.filter((e) => !isEngaged(s, e)) });
  }
  // remember whom it fell back from ("an enemy unit that was engaged with your unit ends a Fall Back move")
  if (kind === 'fallback' && s.lastAct?.unitId === u.id) s.lastAct.fellBackFrom = engagedBefore.map((e) => e.id);
  if (['normal', 'advance', 'fallback', 'charge'].includes(kind)) {
    trapCheck(s, u);
    emit(s, 'unitMoved', { u });
  }
  emit(s, 'moveEnded', { u });
  // stratagems: "just after an enemy unit ends a Normal, Advance or Fall Back move" (Squad Tactics …)
  if (reactAfterMove && onBoard(u)) emitReact(s, other(u.owner), 'enemyMoved', { unitId: u.id });
  delete u.assignedObjective;
  if (kind === 'extra' || kind === 'surge') offerDone(s, u.id); // last: the phase that waited for this move goes on
}

/** Teleport Homer: the token goes when an enemy unit ends a move within 1" of it. */
function homerLost(s: GameState, u: UnitState) {
  for (const h of s.units) if (h.homer && h.owner !== u.owner && alive(u).some((m) => ptGap(m, h.homer!) <= 1 + 1e-6)) {
    h.homer = undefined;
    log(s, `Teleport Homer: ${u.name} reached the token of ${h.name}, it is removed`, 'info', h.owner);
  }
}

/** A trapped objective (Mortis Snares, Mutate Landscape): an enemy unit that ends a move on it may suffer mortal wounds. */
function trapCheck(s: GameState, u: UnitState) {
  for (const o of s.objectives) {
    // Mortis Snares: one trap, sprung by the first enemy unit that ends a move in range
    if (o.snared !== undefined && o.snared !== null && o.snared !== u.owner && alive(u).some((m) => ptGap(m, o) <= RULES.objectiveMarkerRange + 1e-6)) {
      const by = o.snared;
      o.snared = null;
      const r = d6(s);
      const mw = r >= 2 ? rollExpr(s, 'D6').total : 0;
      log(s, `Mortis Snares: ${u.name} moved onto the snared objective — rolled ${r}${mw ? ` → ${mw} mortal wounds` : ', no effect'}`, 'roll', by);
      if (mw) applyMortalWounds(s, u, mw, 'Mortis Snares');
      if (!onBoard(u)) return;
    }
    if (o.mutated !== undefined && o.mutated !== null && o.mutated !== u.owner && o.controller === o.mutated && alive(u).some((m) => ptGap(m, o) <= RULES.objectiveMarkerRange + 1e-6)) {
      const r = d6(s);
      const mw = r >= 4 ? rollExpr(s, 'D3').total : 0;
      log(s, `Mutate Landscape: ${u.name} ended a move on the mutated objective — rolled ${r}${mw ? ` → ${mw} mortal wounds` : ''}`, 'roll', o.mutated);
      if (mw) applyMortalWounds(s, u, mw, 'Mutate Landscape');
      if (!onBoard(u)) return;
    }
  }
}

/** A unit is selected to make a Normal / Advance / Fall Back move: rules that happen at that moment
 *  (Transfixing Gaze's Leadership test, Stasis Bomb's slowed roll). Returns false if it must Remain Stationary instead,
 *  or while the other player is asked about a stratagem (`s.window`): begin the move again after the answer. */
export function beginMove(s: GameState, u: UnitState, kind: 'normal' | 'advance' | 'fallback'): boolean {
  const held = kind === 'fallback' && unitFlags(s, u).noFallBack;
  if (held) { log(s, `${held}: ${u.name} cannot Fall Back`, 'info', u.owner); remainStationary(s, u); return false; }
  if (kind === 'fallback' && u.owner === s.active && (u.used ??= {}).fallBack !== String(s.turn)) {
    u.used.fallBack = String(s.turn);
    s.lastAct = { unitId: u.id, owner: u.owner, kind: 'move', turn: s.turn, phase: s.phase, targets: [], lost: [] };
    fire(s, 'enemyFallsBack', engagedEnemies(s, u), { targetId: u.id });
    if (!onBoard(u)) return false;
    emitReact(s, other(u.owner), 'enemyFallBack', { unitId: u.id });
    if (s.window) return false;
  }
  const f = unitFlags(s, u);
  if (f.mustStay) { log(s, `${u.name} must Remain Stationary this turn`, 'info', u.owner); remainStationary(s, u); return false; }
  if (kind === 'fallback' && f.fallBackLdTest && !ldTest(s, u, 'Transfixing Gaze')) { remainStationary(s, u); return false; }
  if (kind === 'fallback' && f.fallBackRoll < 7 && !hasKw(u, 'TITANIC')) {
    const r = rollN(s, 1)[0];
    log(s, `Grasping Tendrils: ${u.name} rolled ${r} to Fall Back (${f.fallBackRoll}+ holds it)`, 'roll', u.owner);
    if (r >= f.fallBackRoll) { remainStationary(s, u); return false; }
  }
  if (f.slowed && (u.used ??= {}).slowed !== String(s.turn)) {
    u.used.slowed = String(s.turn);
    const r = d6(s);
    const mw = rollExpr(s, r <= 4 ? 'D3' : '2D3').total;
    addTimed(s, u, { e: { move: r <= 4 ? -2 : -3 }, label: 'Slowed', until: 'turn', by: other(u.owner) });
    log(s, `Slowed: ${u.name} rolled ${r} → −${r <= 4 ? 2 : 3}"`, 'roll', u.owner);
    applyMortalWounds(s, u, mw, 'Slowed (Stasis Bomb)');
  }
  if (f.graviticFly) {
    const r = d6(s);
    log(s, `Gravitic Pulse: ${u.name} rolled ${r}${r >= 4 ? ' → D3 mortal wounds' : ''}`, 'roll', u.owner);
    if (r >= 4) applyMortalWounds(s, u, rollExpr(s, 'D3').total, 'Gravitic Pulse');
  }
  if (f.snared) {
    const mw = rollN(s, alive(u).length).filter((r) => r === 1).length;
    log(s, `Snared: ${u.name} moves through the web → ${mw} mortal wound(s)`, 'roll', u.owner);
    if (mw) applyMortalWounds(s, u, mw, 'Snared');
  }
  return onBoard(u);
}

export function remainStationary(s: GameState, u: UnitState) {
  u.move = 'stationary';
  u.lastStationaryTurn = s.turn;
  log(s, `${u.name}: Remain stationary`, 'info', u.owner);
}

export function ingressUnit(s: GameState, u: UnitState, pos: Map<string, Pt>): MoveCheck {
  const how = hasDeepStrike(s, u) ? 'deepStrike' : 'ingress';
  const chk = validatePlacement(s, u, pos, how);
  if (!chk.ok) return chk;
  const denied = how === 'ingress' ? arrivalDenied(s, u) : null;
  if (denied) return { ok: false, errors: [denied] } as MoveCheck;
  // Meteoric Descent: set up closer than usual, then no charge this turn
  const closest = Math.min(99, ...boardUnits(s, other(u.owner)).flatMap((e) => alive(e).flatMap((n) => alive(u).map((m) => { const p = pos.get(m.id) ?? m; return gap(bodyAt(m, p), n); }))));
  u.move = 'ingress'; // before placing: rules on arrival (Dread Reputation) read it
  placeUnit(s, u, pos);
  pushFx(s, { kind: 'place', unitId: u.id, owner: u.owner, deepStrike: how === 'deepStrike' });
  const fl = unitFlags(s, u);
  // a rule that lets it arrive closer than normal takes its charge away, unless the card says otherwise
  const crawls = how === 'ingress' && !hasKw(u, 'AIRCRAFT') && alive(u).some(tooWide);
  const noCharge = crawls || fl.arriveCharge === false || (!fl.arriveCharge && closest < RULES.reserves.enemyDistance - 0.05
    && Math.min(fl.deepStrikeRange, fl.ingressRange ?? 99) < RULES.reserves.enemyDistance);
  if (noCharge) u.noChargeTurn = s.turn;
  if (crawls) u.noShootTurn = s.turn;
  log(s, `${u.name} arrives (${how === 'deepStrike' ? 'Deep Strike' : 'Ingress'})${crawls ? ', too large to shoot or charge this turn' : noCharge ? ' → cannot charge this turn' : ''}`, 'info', u.owner);
  if (u.owner === s.active && s.phase === 'movement') {
    s.lastAct = { unitId: u.id, owner: u.owner, kind: 'move', turn: s.turn, phase: s.phase, targets: [], lost: [] };
    offerReactions(s, 'enemyMovedNear', u, { move: 'ingress' });
    emit(s, 'unitMoved', { u });
    emitReact(s, other(u.owner), 'enemyArrived', { unitId: u.id });
  }
  homerLost(s, u);
  fire(s, 'arrived', [u]);
  emit(s, 'arrived', { u });
  if (unitHasAbility(u, 'Drop Pod Assault') || unitHasAbility(u, 'Aerial Seeding')) dropPodAssault(s, u);
  return chk;
}

/** Drop Pod Assault: the units inside get out at once, more than 8" from every enemy model (done by itself: they
 *  must). Tried all round the pod; the side away from the enemy first. */
function dropPodAssault(s: GameState, pod: UnitState) {
  const hull = alive(pod)[0];
  if (!hull) return;
  const enemies = boardUnits(s, other(pod.owner)).flatMap(alive);
  const ec = enemies.length ? polyCentroid(enemies) : { x: tableW(s) / 2, y: tableH(s) / 2 };
  const away = Math.atan2(hull.y - ec.y, hull.x - ec.x);
  for (const p of s.units.filter((x) => x.status === 'embarked' && x.embarkedIn === pod.id)) {
    let done = false;
    for (const pos of hullSpots(s, p, hull, away)) {
      const far = alive(p).every((m) => { const q = pos.get(m.id)!; return enemies.every((n) => gap(bodyAt(m, q), n) > 8); });
      if (far && validateDisembark(s, p, pod, pos).ok) { disembarkUnit(s, p, pod, pos); done = true; break; }
    }
    log(s, done ? `${unitHasAbility(pod, 'Aerial Seeding') ? 'Aerial Seeding' : 'Drop Pod Assault'}: ${p.name} disembarks from ${pod.name} (more than 8" from enemies)` : `Drop Pod Assault: no room for ${p.name} more than 8" from enemies — it stays in the pod`, 'info', pod.owner);
  }
}

/** Reserves can arrive from battle round 2, earlier with abilities (Drop Pod Assault, High King of Fenris, Da Jump …). */
export const arrivalRound = (s: GameState, u: UnitState) => Math.min(RULES.reserves.firstRound, unitFlags(s, u).arriveFromRound, u.arriveEarly ?? 99);
export const canIngress = (s: GameState, u: UnitState) => u.status === 'reserves' && s.round >= arrivalRound(s, u) && !u.move;

// ---------- charge phase ----------

// ---------- army rules: the marked enemy / Waaagh! ----------

export const hasArmyRule = (s: GameState, p: PlayerId, name: string) => s.players[p].armyRules.some((r) => r.name === name);
/** The rule that has the player pick one enemy unit in their Command phase (kept in `oathTarget`): the Chaos Space
 *  Marines' focus of hatred (Veterans of the Long War) / Vendetta target (Renegade Warband). */
export function markRuleName(s: GameState, p: PlayerId): string | null {
  const r = activeRules(s, p);
  return r.includes('Veterans of the Long War') ? 'Focus of Hatred' : r.includes('Renegade Warband') ? 'Vendetta' : null;
}
export const unitHasAbility = (u: UnitState, name: string) => u.abilities.some((a) => a.name === name) || u.enhancements.some((e) => e.name === name);
export const isRiledUp = (s: GameState, u: UnitState) => isRiled(s, u);

export function setOathTarget(s: GameState, p: PlayerId, targetId: string) {
  s.players[p].oathTarget = targetId;
  log(s, `${markRuleName(s, p) ?? 'Marked'}: ${unitById(s, targetId).name}`, 'info', p);
}

export function callWaaagh(s: GameState, p: PlayerId) {
  s.players[p].waaaghUsed = true;
  s.players[p].riledUntilTurn = s.turn + 1;
  log(s, `WAAAGH! Every Ork unit is riled up: 5+ invulnerable save, ranged weapons have [ASSAULT], can charge after advancing (until the end of the next turn)`, 'info', p);
  const boss = boardUnits(s, p).find((u) => u.isWarlordUnit) ?? boardUnits(s, p).find((u) => alive(u).some((m) => m.isCharacter));
  if (boss) heroFx(s, boss, 'WAAAGH!', false, undefined, true); // once per battle
}

export function chargeEligibility(s: GameState, u: UnitState): string | null {
  if (!onBoard(u)) return 'Not on the battlefield';
  if (u.declaredCharge) return 'Already declared a charge';
  if (hasKw(u, 'AIRCRAFT')) return 'AIRCRAFT cannot charge';
  if (isEngaged(s, u)) return 'Engaged';
  if (u.move === 'fallback' && !canDo(s, u, 'chargeAfterFallBack')) return 'Fell Back this turn';
  if (u.cantCharge) return 'Disembarked (Rapid / Combat) or used an ability that prevents charging this turn';
  if (u.noChargeTurn === s.turn) return 'The rule it arrived with does not let it charge this turn';
  // Orion Assault Dropship: an Adeptus Custodes unit that disembarked from it this turn can Advance and still charge
  const droppedBy = u.disembarkedFrom && u.disembarkedTurn === s.turn ? s.units.find((x) => x.id === u.disembarkedFrom) : undefined;
  const dropship = !!droppedBy && u.factionKeywords.includes('ADEPTUS CUSTODES') && droppedBy.abilities.some((a) => /advance move does not prevent that unit from being eligible to declare a charge/i.test(a.text));
  const canChargeAdv = isRiledUp(s, u) || canDo(s, u, 'chargeAfterAdvance') || dropship;
  if (u.move === 'advance' && !canChargeAdv) return 'Advanced this turn';
  if (!boardUnits(s, other(u.owner)).some((e) => !hasKw(e, 'AIRCRAFT') && unitDistance(u, e) <= RULES.charge.declareRange)) return `No enemy within ${RULES.charge.declareRange}"`;
  return null;
}

addCondition('canCharge', (_c, { s, A }) => !chargeEligibility(s, A));

/** What a charge has to cover: the distance to the nearest enemy it may charge, base to base (owner, 20 Nov 2026), and what is added to the 2D6. */
export function chargeNeed(s: GameState, u: UnitState, fly = false): { near: number; bonus: number } {
  const near = Math.max(0, Math.min(...boardUnits(s, other(u.owner)).filter((e) => !hasKw(e, 'AIRCRAFT') || hasKw(u, 'FLY')).map((e) => unitDistance(u, e)), 99));
  return { near, bonus: rollMods(s, u).chargeBonus - (fly && !u.core.hover ? RULES.flyTakeToSkiesPenalty : 0) };
}

export function declareCharge(s: GameState, u: UnitState, fly = false, cap?: number) {
  u.declaredCharge = true;
  u.chargeFly = fly;
  s.lastAct = { unitId: u.id, owner: u.owner, kind: 'charge', turn: s.turn, phase: s.phase, targets: [], lost: [] };
  const declaredInOwnTurn = u.owner === s.active && s.phase === 'charge';
  const r = rollN(s, 2);
  const { near, bonus } = chargeNeed(s, u, fly);
  if (r[0] + r[1] + bonus < near) {
    const higher = Math.max(r[0], r[1]);
    const needOnOther = near - higher - bonus;
    if (needOnOther <= 6) {
      const rescued = rescueDie(s, u, 'charge', { need: needOnOther });
      if (rescued !== null) {
        if (r[0] <= r[1]) r[0] = rescued.v; else r[1] = rescued.v;
      }
    }
  }
  let total = r[0] + r[1];
  if (cap !== undefined) total = Math.min(total, cap);
  total += rollMods(s, u).chargeBonus;
  u.chargeRoll = Math.max(0, total - (fly && !u.core.hover ? RULES.flyTakeToSkiesPenalty : 0));
  pushFx(s, { kind: 'roll', owner: u.owner, title: `Charge, ${u.name}`, dice: r, result: `Charge ${u.chargeRoll}"`, good: u.chargeRoll + 1e-6 >= near, unitId: u.id, at: centreOf(u) });
  log(s, `${u.name} declares a charge: 2D6 [${r.join('+')}] = ${r[0] + r[1]}${fly ? ' (Fly −2)' : ''}${cap !== undefined && r[0] + r[1] > cap ? ` → capped at ${cap}` : ''}`, 'roll', u.owner);
  // Fortress of Intimidation: charging near that Knight means a Battle-shock test first
  const fort = boardUnits(s, other(u.owner)).find((e) => unitFlags(s, e).chargedShock !== null && unitDistance(u, e) <= 12 + 1e-6);
  if (fort) shockTest(s, u, unitFlags(s, fort).chargedShock!, fort.name);
  // the units it may charge are the targets of the charge (for "a charge that targets your unit" reactions)
  if (s.lastAct?.unitId === u.id) s.lastAct.targets = boardUnits(s, other(u.owner)).filter((e) => unitDistance(u, e) <= RULES.charge.declareRange + 1e-6).map((e) => e.id);
  if (declaredInOwnTurn) emitReact(s, other(u.owner), 'enemyChargeDeclared', { unitId: u.id });
  if (declaredInOwnTurn) emergencyEmbark(s, u);
  return r;
}

/**
 * Emergency Combat Embarkation (Repulsor, once per turn): an ADEPTUS ASTARTES unit the charge can reach, not in
 * combat, with every model within 3" of the Repulsor, gets in before the charge move. Done by itself when the charge
 * would cost it more than a quarter of what it is worth (approximation: every unit in reach counts as a target).
 */
function emergencyEmbark(s: GameState, charger: UnitState) {
  const p = other(charger.owner);
  for (const t of boardUnits(s, p).filter((x) => (unitHasAbility(x, 'Combat Embarkation') || unitHasAbility(x, 'Emergency Combat Embarkation')) && x.transport)) {
    const key = `${s.turn}:${t.id}`;
    if ((t.oncePerTurnUsed ??= []).includes(key)) continue;
    const cands = boardUnits(s, p).filter((x) => x.id !== t.id && isAstartes(x) && !isEngaged(s, x)
      && unitDistance(charger, x) <= (charger.chargeRoll ?? 0) + 1e-6
      && alive(x).every((m) => alive(t).some((n) => baseDist(m, n) <= 3 + 1e-6)) && !canEmbarkIn(s, x, t));
    const worth = (x: UnitState) => (x.pts * alive(x).length) / Math.max(1, x.startingStrength);
    const best = cands.sort((a, b) => worth(b) - worth(a))[0];
    if (!best) continue;
    t.oncePerTurnUsed.push(key);
    best.status = 'embarked';
    best.embarkedIn = t.id;
    log(s, `Emergency Combat Embarkation: ${best.name} embarks in ${t.name} before ${charger.name}'s charge`, 'info', p);
  }
}

/** Miraculous Saviour (the Sanguinor, once per battle): at the end of the opponent's Charge phase it comes in from Reserves,
 *  engaged with a unit that charged; its player picks which, a bot the one that is worth the most. */
const SAVIOUR = 'Miraculous Saviour';
function besideEnemy(s: GameState, u: UnitState, e: UnitState): Map<string, Pt> | null {
  const m = alive(u)[0];
  for (const n of alive(e)) for (let k = 0; k < 12; k++) {
    const pos = new Map([[m.id, contactAt(m, n, (k / 12) * Math.PI * 2, 0.4)]]), errors: string[] = [];
    endChecks(s, u, pos, errors, new Set());
    if (!errors.length) return pos;
  }
  return null;
}
function miraculousSaviour(s: GameState) {
  const p = other(s.active), u = s.units.find((x) => x.owner === p && x.status === 'reserves' && alive(x).length && x.abilities.some((a) => a.name.startsWith(SAVIOUR)) && !x.onceUsed?.includes(SAVIOUR));
  if (!u || s.round <= 1) return;
  const worth = (e: UnitState) => e.pts * alive(e).length / Math.max(1, e.startingStrength);
  const chargers = boardUnits(s, s.active).filter((e) => e.chargedTurn === s.turn && besideEnemy(s, u, e)).sort((a, b) => worth(b) - worth(a));
  askPick(s, { rule: SAVIOUR, player: p, by: u.id, text: `${u.name} comes in from Reserves, engaged with it`, of: 'unit', ids: chargers.map((e) => e.id), optional: true });
}
onPick(SAVIOUR, (s, [id], { by, player }) => {
  const u = unitById(s, by!), e = unitById(s, id), pos = besideEnemy(s, u, e);
  if (!pos) return;
  (u.onceUsed ??= []).push(SAVIOUR);
  placeUnit(s, u, pos);
  u.move = 'ingress';
  pushFx(s, { kind: 'place', unitId: u.id, owner: u.owner });
  log(s, `${SAVIOUR}: ${u.name} is set up engaged with ${e.name}`, 'info', player);
});

/** Stabilised Disembarkation (Repulsor): shot in the opponent's Shooting phase and down to half its wounds or less,
 *  it lets the units inside get out (within 6") before it is lost with them aboard. */
onAttackFinished((s, at) => {
  if (at.kind !== 'shoot' || s.phase !== 'shooting') return;
  const t = unitById(s, at.targetId);
  if (t.owner === s.active || !onBoard(t) || !unitHasAbility(t, 'Stabilised Disembarkation')) return;
  const hull = alive(t)[0];
  if (!hull || hull.wounds * 2 > hull.profile.W) return;
  const enemies = boardUnits(s, s.active).flatMap(alive);
  const ec = enemies.length ? polyCentroid(enemies) : { x: tableW(s) / 2, y: tableH(s) / 2 };
  const away = Math.atan2(hull.y - ec.y, hull.x - ec.x);
  for (const p of s.units.filter((x) => x.status === 'embarked' && x.embarkedIn === t.id)) {
    for (const pos of hullSpots(s, p, hull, away, 6)) {
      const errors: string[] = [], bad = new Set<string>();
      endChecks(s, p, pos, errors, bad);
      if (errors.length || engagedAt(s, p, pos).length) continue;
      placeUnit(s, p, pos);
      p.embarkedIn = null;
      p.disembarkedTurn = s.turn;
      log(s, `Stabilised Disembarkation: ${p.name} disembarks from the damaged ${t.name}`, 'info', t.owner);
      break;
    }
  }
});

export function rerollCharge(s: GameState, u: UnitState, fly = false, cap?: number) {
  spendStratagem(s, u.owner, 'command-reroll', u);
  u.declaredCharge = false;
  return declareCharge(s, u, fly, cap);
}

export function chargeTargetOptions(s: GameState, u: UnitState, opts: { onlyChargedThisPhase?: boolean; within?: number } = {}): UnitState[] {
  const out = boardUnits(s, other(u.owner)).filter((e) => {
    if (hasKw(e, 'AIRCRAFT') && !hasKw(u, 'FLY')) return false;
    const d = unitDistance(u, e);
    const reach = chargeReach(s, u, [e]);
    const friendsInContact = boardUnits(s, u.owner).filter((fu) => fu.id !== u.id && alive(fu).some((f) => alive(e).some((n) => baseDist(f, n) <= 0.05)));
    const canReachFriend = friendsInContact.some((fu) => unitDistance(u, fu) <= reach + 0.05);
    if (d > RULES.charge.declareRange || (!canReachFriend && d > reach + 1e-6)) return false;
    if (opts.within !== undefined && d > opts.within) return false;
    if (u.chargeOnly?.turn === s.turn && !u.chargeOnly.ids.includes(e.id)) return false;
    if (opts.onlyChargedThisPhase && e.chargedTurn !== s.turn) return false;
    if (targetBlock(s, u, e, 'charge')) return false;
    const by = unitFlags(s, u).chargeNeedEngagedBy;
    if (by && (u.move === 'advance' || u.move === 'fallback') && !engagedEnemies(s, e).some((f) => hasKw(f, by) || f.factionKeywords.includes(by))) return false;
    return true;
  });
  // Lethal Obsession / Refusal to be Outdone: no charge at all when the unit it must reach is out of reach
  if (u.chargeMust?.turn === s.turn && !out.some((e) => e.id === u.chargeMust!.id)) return [];
  if (unitFlags(s, u).chargeMustEngaged && !out.some((e) => engagedEnemies(s, e).length > 0)) return [];
  return out;
}

/** The units that make a charge on `target` impossible: every spot within the distance that touches its base is also
 *  within Engagement Range of an enemy that is not a target. Empty when such a spot exists (or a friend already touches
 *  it, or something else is in the way): the screen says who blocks instead of letting the player drag for nothing. */
export function chargeBlockers(s: GameState, u: UnitState, target: UnitState, chosen: string[] = [], reach = chargeReach(s, u, [target])): UnitState[] {
  const friends = boardUnits(s, u.owner).filter((f) => f.id !== u.id).flatMap(alive);
  if (friends.some((f) => alive(target).some((e) => baseDist(f, e) <= 0.05))) return [];
  const foes = boardUnits(s, other(u.owner)).filter((e) => e.id !== target.id && !chosen.includes(e.id) && !hasKw(e, 'AIRCRAFT'));
  const others = s.units.filter((x) => x.id !== u.id && onBoard(x)).flatMap((x) => alive(x).map((m) => bodyAt(m, m)));
  const by = new Set<UnitState>();
  for (const m of alive(u)) for (const e of alive(target)) for (let k = 0; k < 72; k++) {
    const c = contactAt(m, e, (k / 72) * Math.PI * 2, 0.02);
    if (dist(m, c) > reach + 1e-6) continue;
    const b = bodyAt(m, c);
    if (!onTable(b, tableW(s), tableH(s)) || endSpotBlocked(s, b, b) || others.some((o) => gap(o, b) < -0.01)) continue;
    const hit = foes.filter((f) => alive(f).some((n) => gap(b, n) <= RULES.engagementRange + 1e-6));
    if (!hit.length) return [];
    for (const f of hit) by.add(f);
  }
  return [...by];
}

export function commitCharge(s: GameState, u: UnitState, paths: Map<string, Pt[]>, targets: string[]) {
  commitMove(s, u, 'charge', paths);
  u.chargedTurn = s.turn;
  u.chargeTargets = targets;
  for (const t of targets) emit(s, 'targetChosen', { attackerId: u.id, targetId: t });
  if (s.lastAct?.unitId === u.id && s.lastAct.kind === 'charge') s.lastAct.targets = [...targets];
  log(s, `${u.name} charges successfully → ${targets.map((t) => unitById(s, t).name).join(', ')} (Fights First)`, 'info', u.owner);
  fire(s, 'endOfCharge', [u], { targetId: targets[0] });
  // MINEFIELD: a D6 for each model of a unit that ends its charge engaged with the unit behind it
  for (const { e: { mines }, label } of engagedEnemies(s, u).flatMap((e) => effectsFor(s, e))) if (mines && onBoard(u)) {
    const dice = rollN(s, alive(u).length), hits = Math.min(mines.max, dice.filter((d) => d >= mines.on).length);
    log(s, `${label}: rolled [${dice.join(' ')}] → ${u.name} suffers ${hits} mortal wounds`, 'roll', other(u.owner));
    if (hits) applyMortalWounds(s, u, hits, label);
  }
  if (u.owner === s.active && s.phase === 'charge') {
    emitReact(s, u.owner, 'chargeMoveEnd', { unitId: u.id });
    emitReact(s, other(u.owner), 'enemyChargeMoveEnd', { unitId: u.id });
  }
}

export function crushingImpact(s: GameState, u: UnitState, targetId: string): { dice: number[]; hits: number; self: number } | null {
  const why = canUseStratagem(s, u.owner, 'crushing-impact', u);
  if (why) { log(s, `Crushing Impact: ${why}`, 'info', u.owner); return null; }
  spendStratagem(s, u.owner, 'crushing-impact', u);
  const t = unitById(s, targetId);
  // the player selects the engaged model: the toughest one rolls the most dice, and hurts the enemy more than itself
  const engaged = alive(u).filter((x) => modelEngagedWith(x, t));
  const m = (engaged.length ? engaged : alive(u)).reduce((a, b) => (b.profile.T > a.profile.T ? b : a));
  const dice = rollN(s, m.profile.T);
  const hits = Math.min(6, dice.filter((r) => r >= 5).length);
  const self = Math.min(6, dice.filter((r) => r === 1).length);
  log(s, `Crushing Impact: ${m.profile.T}D6 [${dice.join(' ')}] → enemy ${hits} MW, own unit ${self} MW`, 'roll', u.owner);
  if (hits) applyMortalWounds(s, t, hits, 'Crushing Impact');
  if (self) applyMortalWounds(s, u, self, 'Crushing Impact');
  return { dice, hits, self };
}

/** Auto-place models towards target units (charge / pile-in / consolidation helper).
 *  1) shift the whole unit as a block (keeps coherency), 2) pull individual models into base contact if the unit stays coherent. */
export function autoApproach(s: GameState, u: UnitState, targets: UnitState[], maxDist: number, opts: { objective?: Pt } = {}): Map<string, Pt[]> {
  const W = tableW(s), H = tableH(s);
  const ms = alive(u);
  const others = s.units.filter((x) => x.id !== u.id && onBoard(x)).flatMap((x) => alive(x).map((m) => bodyAt(m, m)));
  const enemyModels = targets.flatMap(alive);
  const avoid = boardUnits(s, other(u.owner)).filter((e) => !targets.includes(e) && !hasKw(e, 'AIRCRAFT')).flatMap(alive);
  const clearOfOthers = (b: Body) => avoid.every((e) => gap(b, e) > RULES.engagementRange + 0.05);
  const pos = new Map<string, Pt>(ms.map((m) => [m.id, { x: m.x, y: m.y }]));
  // a sealed container: no model ends in it or half over it (the roof is left to the player)
  const boxes = s.terrain.filter((t) => t.box).map((t) => t.box!);
  const offBox = (b: Body) => boxes.every((q) => !bodyTouchesPoly(b, -0.05, q));
  const free = (id: string, b: Body) => onTable(b, W, H) && offBox(b)
    && others.every((o) => gap(o, b) >= -0.01)
    && ms.every((m) => m.id === id || gap(bodyAt(m, pos.get(m.id)!), b) >= -0.01)
    && !endSpotBlocked(s, b, b) && clearOfOthers(b);
  const coherent = () => coherencyProblems(ms.map((m) => pos.get(m.id)!), RULES.coherency.near, RULES.coherency.max, ms).length === 0;
  const gapTo = (m: ModelState, p: Pt) => Math.min(...enemyModels.map((e) => gap(bodyAt(m, p), e)));
  // each model goes in a straight line from where it stands: that line must not pass through an enemy model (FLY can move over enemy models)
  const foesAll = boardUnits(s, other(u.owner)).filter((e) => !hasKw(e, 'AIRCRAFT')).flatMap(alive);
  const clearLine = (m: ModelState, p: Pt) => hasKw(u, 'FLY') || foesAll.every((e) => segSegDist(axis(e), { a: { x: m.x, y: m.y }, b: p }) >= girth(e) + girth(m) - 0.03);
  const inContact = (m: ModelState) => enemyModels.some((e) => baseDist(m, e) <= 0.05);

  // 1) block shift
  let dir: Pt | null = null;
  let need = maxDist;
  if (enemyModels.length) {
    let best = { m: ms[0], e: enemyModels[0], d: Infinity };
    for (const m of ms) for (const e of enemyModels) { const d = baseDist(m, e); if (d < best.d) best = { m, e, d }; }
    const L = dist(best.m, best.e);
    dir = { x: (best.e.x - best.m.x) / L, y: (best.e.y - best.m.y) / L };
    need = Math.min(maxDist, Math.max(0, best.d - 0.02));
  } else if (opts.objective) {
    const c = polyCentroid(ms);
    const L = dist(c, opts.objective);
    if (L > 0.01) { dir = { x: (opts.objective.x - c.x) / L, y: (opts.objective.y - c.y) / L }; need = Math.min(maxDist, L); }
  }
  if (dir && !ms.some(inContact)) {
    for (let k = need; k > 0.05; k -= 0.25) {
      const trial = new Map<string, Pt>();
      // front models first, each clear of its squad mates (moved ones where they went, the rest where they stand):
      // a model held back by a wall must not be driven into by the one behind it
      const ahead = (m: ModelState) => m.x * dir!.x + m.y * dir!.y;
      for (const m of [...ms].sort((a, b) => ahead(b) - ahead(a))) {
        let bestP = { x: m.x, y: m.y };
        const mates = ms.filter((o) => o.id !== m.id).map((o) => bodyAt(o, trial.get(o.id) ?? o));
        for (let sub = k; sub >= 0; sub -= 0.5) {
          const cand = { x: m.x + dir!.x * sub, y: m.y + dir!.y * sub };
          if (sub > 0 && mates.some((o) => gap(bodyAt(m, cand), o) < -0.01)) continue;
          if (onTable(bodyAt(m, cand), W, H) && offBox(bodyAt(m, cand)) && others.every((o) => gap(bodyAt(m, cand), o) >= -0.01)
            && !endSpotBlocked(s, m, cand) && clearOfOthers(bodyAt(m, cand)) && clearLine(m, cand)) {
            bestP = cand;
            break;
          }
        }
        trial.set(m.id, bestP);
      }
      const trialPts = ms.map((m) => trial.get(m.id)!);
      if (coherencyProblems(trialPts, RULES.coherency.near, RULES.coherency.max, ms).length === 0) {
        if (ms.some((m) => dist(m, trial.get(m.id)!) > 0.1)) {
          for (const [id, p] of trial) pos.set(id, p);
          break;
        }
      }
    }
  }
  // 2) individual refinement: each model tries spots all round the nearest enemy models (base contact first, then just
  //    inside engagement range), shortest trip first, keeping the unit coherent; a second pass lets a model use the room
  //    or the coherency link a squad mate made
  if (enemyModels.length) for (let pass = 0; pass < 2; pass++) {
    const order = [...ms].sort((a, b) => gapTo(a, pos.get(a.id)!) - gapTo(b, pos.get(b.id)!));
    for (const m of order) {
      const cur = pos.get(m.id)!;
      const g0 = gapTo(m, cur);
      // several targets: a charge must end engaged with every one of them, so a spot that leaves a target out (that no
      // other model covers) ranks last, and a model already touching one target still moves to cover another: a single
      // model then stands between two targets, touching one and inside Engagement Range of the other
      const missing = (c: Pt) => targets.length < 2 ? 0 : targets.filter((tg) => !alive(tg).some((e) => gap(bodyAt(m, c), e) <= RULES.engagementRange + 1e-6)
        && !ms.some((o) => o.id !== m.id && alive(tg).some((e) => gap(bodyAt(o, pos.get(o.id)!), e) <= RULES.engagementRange + 1e-6))).length;
      const miss0 = missing(cur);
      if (g0 <= 0.05 && miss0 === 0) continue;
      const nearFoes = [...enemyModels].sort((a, b) => dist(cur, a) - dist(cur, b)).slice(0, 5);
      const spots: { p: Pt; g: number; t: number }[] = [];
      for (const e of nearFoes) for (const clear of [0.02, 0.5, 0.95]) for (let k = 0; k < 24; k++) {
        const c = contactAt(m, e, (k / 24) * Math.PI * 2, clear);
        const t = dist(m, c);
        if (t > maxDist + 1e-6) continue;
        const g = gapTo(m, c);
        if ((g < g0 - 0.05 || (miss0 > 0 && g <= 0.05 && missing(c) < miss0)) && g <= RULES.engagementRange) spots.push({ p: c, g: Math.max(g, 0.05), t });
      }
      const inContact = (b: Body) => enemyModels.some((e) => baseDist(b, e) <= 0.05);
      const otherFriends: Body[] = boardUnits(s, u.owner).filter((fu) => fu.id !== u.id).flatMap(alive).filter((f) => inContact(f));
      // squad mates in base contact with enemy are valid 2nd-rank contact points, but direct enemy engagement is preferred
      const squadFriends: Body[] = ms.filter((f) => f.id !== m.id && pos.has(f.id)).map((f) => bodyAt(f, pos.get(f.id)!)).filter((b) => inContact(b));
      const friendsInContact = [...otherFriends, ...squadFriends];
      for (const f of friendsInContact) for (let k = 0; k < 24; k++) {
        const c = contactAt(m, f, (k / 24) * Math.PI * 2, 0.02);
        const t = dist(m, c);
        if (t > maxDist + 1e-6) continue;
        const g = gapTo(m, c);
        if (g < g0 - 0.05) spots.push({ p: c, g: g <= RULES.engagementRange ? Math.max(g, 0.04) : 1.05, t });
      }
      const miss = new Map(spots.map((sp) => [sp, missing(sp.p)]));
      spots.sort((a, b) => (miss.get(a)! - miss.get(b)!) || a.g - b.g || a.t - b.t);
      let placed = false, tries = 0;
      for (const c of spots) {
        if (!free(m.id, bodyAt(m, c.p)) || !clearLine(m, c.p)) continue;
        pos.set(m.id, c.p);
        if (coherent()) { placed = true; break; }
        pos.set(m.id, cur);
        if (++tries >= 40) break;
      }
      if (placed) continue;
      // no base contact within reach: get as close as it can (inside engagement range still fights)
      const near = enemyModels.reduce((a, e) => (ptGap(e, cur) < ptGap(a, cur) ? e : a));
      const L = dist(cur, near);
      if (L < 0.01) continue;
      const step = { x: (near.x - cur.x) / L, y: (near.y - cur.y) / L };
      const most = Math.min(maxDist - dist(m, cur), L - girth(near) - girth(m) - 0.02);
      // down to 0.02": a model that has 0.1" of its move left and is 0.11" from the base must still take that last step
      for (let k = most; k > 0.02; k -= 0.25) {
        const c = { x: cur.x + step.x * k, y: cur.y + step.y * k };
        if (dist(m, c) > maxDist + 1e-6 || !free(m.id, bodyAt(m, c)) || !clearLine(m, c)) continue;
        pos.set(m.id, c);
        if (coherent()) break;
        pos.set(m.id, cur);
      }
    }
  }
  // 3) contact: when no model touches yet (an oval hull is not a circle, so the shift and the spots above can stop a few
  //    tenths short or aim at the centre of a long hull), the model nearest to a target walks straight at the closest point
  //    of its base until the bases just touch (0.02" apart), as far as its move allows
  if (enemyModels.length && !ms.some((m) => gapTo(m, pos.get(m.id)!) <= 0.05)) {
    const nearest = (cur: Pt) => {
      let best: { q: Pt; d: number } | null = null;
      for (const e of enemyModels) {
        const { a, b } = axis(e);
        const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy;
        const f = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((cur.x - a.x) * vx + (cur.y - a.y) * vy) / l2));
        const q = { x: a.x + vx * f, y: a.y + vy * f };
        const d = dist(cur, q);
        if (!best || d < best.d) best = { q, d };
      }
      return best!;
    };
    const order = [...ms].sort((x, y) => gapTo(x, pos.get(x.id)!) - gapTo(y, pos.get(y.id)!));
    for (const m of order.slice(0, 3)) {
      const cur = pos.get(m.id)!;
      const room = maxDist + 0.015 - dist(m, cur);
      if (room < 0.01) continue;
      const { q, d } = nearest(cur);
      if (d < 0.01) continue;
      const step = { x: (q.x - cur.x) / d, y: (q.y - cur.y) / d };
      const at = (k: number) => ({ x: cur.x + step.x * k, y: cur.y + step.y * k });
      let lo = 0, hi = Math.min(room, d);
      if (gapTo(m, at(hi)) <= 0.02) { for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (gapTo(m, at(mid)) > 0.02) lo = mid; else hi = mid; } hi = lo; }
      for (let k = hi; k > 0.02; k -= 0.05) {
        const c = at(k);
        if (!free(m.id, bodyAt(m, c)) || !clearLine(m, c)) continue;
        pos.set(m.id, c);
        if (coherent()) break;
        pos.set(m.id, cur);
      }
      if (gapTo(m, pos.get(m.id)!) <= 0.05) break;
    }
  }
  const paths = new Map<string, Pt[]>();
  for (const m of ms) {
    const p = pos.get(m.id)!;
    if (dist(p, m) > 0.01) paths.set(m.id, [{ x: m.x, y: m.y }, p]);
  }
  return paths;
}

// ---------- fight phase ----------

function startFight(s: GameState) {
  s.fight = { step: 'pileIn', stepPlayer: s.active, chooser: s.active, eligible: [], fought: [], pendingConsolidate: null, consolidated: [], forcedNext: null, movedThisStep: [] };
  emit(s, 'fightStart', {});
  // Acheron's Duty, Unrestrained Terror, Nightmare's Master: enemy units engaged with them take a Battle-shock test
  // (one test each, however many of those units it is engaged with)
  for (const e of boardUnits(s)) {
    const by = engagedEnemies(s, e).flatMap((u) => { const mod = unitFlags(s, u).fightStartShock; return mod === null ? [] : [{ mod, name: u.name }]; });
    if (by.length) shockTest(s, e, Math.min(...by.map((x) => x.mod)), by[0].name);
  }
  fireFor(s, 'fightStart', s.active);
  fireFor(s, 'fightStart', other(s.active));
}

export function pileInEligible(s: GameState, u: UnitState) {
  return onBoard(u) && (isEngaged(s, u) || u.chargedTurn === s.turn);
}

export function endPileInStep(s: GameState) {
  const f = s.fight!;
  if (f.stepPlayer === s.active) { f.stepPlayer = other(s.active); f.movedThisStep = []; return; }
  f.step = 'fight';
  f.eligible = boardUnits(s).filter((u) => isEngaged(s, u) || u.chargedTurn === s.turn).map((u) => u.id);
  f.chooser = s.active;
  f.movedThisStep = [];
  dropStranded(s);
  if (!fightCandidates(s).units.length) startConsolidate(s);
}

/** An unengaged unit still eligible to fight can make an Overrun fight: a pile-in towards an enemy within 5", then fight. */
export const canOverrun = (s: GameState, u: UnitState) => boardUnits(s, other(u.owner)).some((e) => !hasKw(e, 'AIRCRAFT') && unitDistance(u, e) <= RULES.pileIn.targetRange);

/** Eligible units that are no longer engaged and have no enemy within 5" cannot fight at all: they are done, so no one
 *  has to pick them only to skip them. */
function dropStranded(s: GameState) {
  const f = s.fight!;
  f.consolidated ??= [];
  for (const u of boardUnits(s)) if (fightEligibleNow(s, u) && !isEngaged(s, u) && !canOverrun(s, u)) {
    f.fought.push(u.id); f.consolidated.push(u.id); u.fought = true;
  }
}

export const isFightsFirst = (s: GameState, u: UnitState) => !unitFlags(s, u).noFightsFirst && (u.chargedTurn === s.turn || !!u.core.fightsFirst || u.foughtFirstUntilTurn === s.turn || unitFlags(s, u).fightsFirst);

export function fightEligibleNow(s: GameState, u: UnitState) {
  const f = s.fight!;
  return onBoard(u) && !f.fought.includes(u.id) && (f.eligible.includes(u.id) || isEngaged(s, u));
}

/** Who picks next and which units they may pick (12.04). */
export function fightCandidates(s: GameState): { player: PlayerId | null; units: UnitState[] } {
  const f = s.fight!;
  const elig = boardUnits(s).filter((u) => fightEligibleNow(s, u));
  if (!elig.length) return { player: null, units: [] };
  if (f.forcedNext) {
    const u = unitById(s, f.forcedNext);
    if (fightEligibleNow(s, u)) return { player: u.owner, units: [u] };
    f.forcedNext = null;
  }
  const ff = elig.filter((u) => isFightsFirst(s, u));
  const pool = ff.length ? ff : elig;
  const mine = pool.filter((u) => u.owner === f.chooser);
  if (mine.length) return { player: f.chooser, units: mine };
  return { player: other(f.chooser), units: pool.filter((u) => u.owner !== f.chooser) };
}

/** After one part of a fight (04.02): the unit is finished when no model of it can still attack an engaged enemy (or its
 *  player stops here: `now`); otherwise it stays selected so its other models can fight the next target. True when the fight is over. */
export function concludeFight(s: GameState, attackerId: string, now = false): boolean {
  const u = unitById(s, attackerId);
  if (!now && onBoard(u) && !u.fought && fightRemaining(s, u).length) return false;
  markFought(s, u);
  emit(s, 'attacksDone', { u, kind: 'fight' });
  emitReact(s, u.owner, 'ownAttacked', { unitId: u.id });
  emitReact(s, other(u.owner), 'enemyFought', { unitId: u.id });
  openCounteroffensive(s, u.owner);
  return true;
}

export function markFought(s: GameState, u: UnitState, canConsolidate = true) {
  const f = s.fight!;
  f.fought.push(u.id);
  u.fought = true;
  if (f.forcedNext === u.id) f.forcedNext = null;
  f.chooser = other(u.owner);
  dropStranded(s);
  if (!canConsolidate) {
    f.consolidated ??= [];
    if (!f.consolidated.includes(u.id)) f.consolidated.push(u.id);
  }
  if (!fightCandidates(s).units.length) startConsolidate(s);
  else if (canConsolidate && onBoard(u) && consolidateMode(s, u).mode) {
    f.step = 'consolidate';
    f.stepPlayer = u.owner;
    f.pendingConsolidate = u.id;
    f.movedThisStep = [];
  }
}

export function startConsolidate(s: GameState) {
  const f = s.fight!;
  f.step = 'consolidate';
  f.stepPlayer = s.active;
  f.pendingConsolidate = null;
  f.consolidated ??= [];
  f.movedThisStep = [];
}

export function consolidateMode(s: GameState, u: UnitState): { mode: 'ongoing' | 'engaging' | 'objective' | null; enemies: UnitState[]; objective?: ObjectiveState } {
  const nearestObjective = () => s.objectives.slice().sort((a, b) => {
    const centreA = polyCentroid(objectiveTerrain(s, a).poly);
    const centreB = polyCentroid(objectiveTerrain(s, b).poly);
    const distance = (p: Pt) => Math.min(...alive(u).map((m) => dist(m, p)));
    return distance(centreA) - distance(centreB);
  })[0];
  const eng = engagedEnemies(s, u);
  // Establish Supremacy: an objective consolidation even while engaged
  if (eng.length && unitFlags(s, u).objConsolidate) {
    const objective = nearestObjective();
    if (objective) return { mode: 'objective', enemies: [], objective };
  }
  if (eng.length) return { mode: 'ongoing', enemies: eng };
  const enemies = boardUnits(s, other(u.owner)).filter((e) => !hasKw(e, 'AIRCRAFT'));
  if (enemies.length) return { mode: 'engaging', enemies };
  const objective = nearestObjective();
  if (objective) return { mode: 'objective', enemies: [], objective };
  return { mode: null, enemies: [] };
}

export const consolidateEligible = (s: GameState, u: UnitState) => onBoard(u) && !!s.fight
  && (s.fight.pendingConsolidate ? s.fight.pendingConsolidate === u.id
    : !s.fight.consolidated?.includes(u.id) && (s.fight.fought.includes(u.id) || s.fight.eligible.includes(u.id)));

export function endConsolidateStep(s: GameState) {
  const f = s.fight!;
  if (f.pendingConsolidate) {
    const id = f.pendingConsolidate;
    f.pendingConsolidate = null;
    f.consolidated ??= [];
    if (!f.consolidated.includes(id)) f.consolidated.push(id);
    f.step = 'fight';
    f.movedThisStep = [];
    // 12.08 (MFM v1.7): an engaged enemy unit that has not fought this phase is selected to fight now
    const chosen = f.forcedNext; // a stratagem already chose who fights next
    const waiting = engagedEnemies(s, unitById(s, id)).find((e) => fightEligibleNow(s, e));
    if (waiting && !chosen) f.forcedNext = waiting.id;
    if (!fightCandidates(s).units.length) startConsolidate(s);
    else if (!chosen) openCounteroffensive(s, unitById(s, id).owner);
    return;
  }
  // 12.08 (MFM v1.7): enemy units a consolidation engaged that have not fought this phase are selected to fight
  const waiting = fightCandidates(s).units;
  if (waiting.length) {
    f.step = 'fight';
    f.forcedNext = waiting[0].id;
    f.movedThisStep = [];
    return;
  }
  if (f.stepPlayer === s.active) { f.stepPlayer = other(s.active); f.movedThisStep = []; return; }
  endPhase(s);
}

// ---------- reaction windows ----------

/** The enemy units Fire Overwatch may shoot at the end of the Movement phase: those that made a Normal, Advance or
 *  Fall Back move, or were set up, this turn. A unit that stayed where it was is not a target. */
export function overwatchTargets(s: GameState, p: PlayerId): UnitState[] {
  return boardUnits(s, other(p)).filter((e) => e.move === 'normal' || e.move === 'advance' || e.move === 'fallback' || e.setUpTurn === s.turn);
}

/** Has this unit a gun that reaches that enemy unit, which one of its models sees? */
const canShoot = (s: GameState, u: UnitState, e: UnitState, mode: ShootMode) => alive(u).some((m) => unitVisibleTo(s, m, e)) && buildShootPools(s, u.id, e.id, { mode }).pools.length > 0;

// a question is asked only of units it can do something for: each one that cannot is a press for nothing
export function overwatchCandidates(s: GameState, p: PlayerId): UnitState[] {
  const targets = overwatchTargets(s, p);
  return !targets.length ? [] : boardUnits(s, p).filter((u) => !canUseStratagem(s, p, 'fire-overwatch', u) && !isEngaged(s, u) && !hasKw(u, 'TITANIC') && !unitFlags(s, u).noOverwatch
    && targets.some((e) => unitDistance(u, e) <= RULES.snapShooting.range && canShoot(s, u, e, 'snap')));
}

export function heroicCandidates(s: GameState, p: PlayerId): UnitState[] {
  return boardUnits(s, p).filter((u) => !canUseStratagem(s, p, 'heroic-intervention', u) && !isEngaged(s, u) && (!hasKw(u, 'VEHICLE') || hasKw(u, 'CHARACTER') || hasKw(u, 'WALKER'))
    && heroicModes(s, p, u).length > 0);
}

/** The modes worth offering this unit now: Leap to Defend (1CP) at enemy units that charged, Into the Fray (2CP) for the others within 6". Against
 *  one that charged it would only cost more and cap the roll (owner, 28 Dec 2026: "it takes 2 for the unit that charged"). */
export function heroicModes(s: GameState, p: PlayerId, u: UnitState): ('leap' | 'fray')[] {
  const foes = boardUnits(s, other(p));
  const out: ('leap' | 'fray')[] = [];
  if (foes.some((e) => e.chargedTurn === s.turn && unitDistance(u, e) <= RULES.charge.declareRange)) out.push('leap');
  if (!canUseStratagem(s, p, 'heroic-intervention', u, 2) && foes.some((e) => e.chargedTurn !== s.turn && unitDistance(u, e) <= 6)) out.push('fray');
  return out;
}

export function counteroffensiveCandidates(s: GameState, p: PlayerId): UnitState[] {
  // 15.12: only in the Fight step of the opponent's Fight phase (so never by the player whose turn it is)
  if (!s.fight || s.fight.step !== 'fight' || p === s.active) return [];
  return boardUnits(s, p).filter((u) => fightEligibleNow(s, u) && !canUseStratagem(s, p, 'counteroffensive', u));
}

export function smokescreenCandidates(s: GameState, p: PlayerId): UnitState[] {
  return boardUnits(s, p).filter((u) => hasKw(u, 'SMOKE') && !canUseStratagem(s, p, 'smokescreen', u)
    && boardUnits(s, other(p)).some((e) => shootingModes(s, e).some((mode) => canShoot(s, e, u, mode))));
}

export function useSmokescreen(s: GameState, u: UnitState) {
  spendStratagem(s, u.owner, 'smokescreen', u);
  u.buffs.push({ kind: 'smoke', until: 'phase', label: 'Smokescreen' });
}

export function rapidIngressCandidates(s: GameState, p: PlayerId): UnitState[] {
  // abilities such as Deff from the Shadows arrive at the end of the opponent's Movement phase for free
  const free = s.units.filter((u) => u.owner === p && u.status === 'reserves' && !u.move && unitFlags(s, u).oppMoveIngress && s.round >= arrivalRound(s, u));
  if (s.round < 2) return free;
  // units in Cult Ambush cannot be targeted with Rapid Ingress (MFM v1.7)
  return [...new Set([...s.units.filter((u) => u.owner === p && u.status === 'reserves' && !hasKw(u, 'AIRCRAFT') && !u.cultAmbush && !canUseStratagem(s, p, 'rapid-ingress', u, homes(s, u).length ? 0 : undefined)), ...free])];
}

/** Where Rapid Ingress costs a unit 1 CP less: at its own Teleport Homer token, and at a friendly unit with a Homing Beacon (once per battle). */
export const homes = (s: GameState, u: UnitState): { name: string; by: UnitState; at: Body[] }[] => [
  ...(u.homer ? [{ name: 'Teleport Homer', by: u, at: [{ ...u.homer, r: 0 }] }] : []),
  ...boardUnits(s, u.owner).filter((b) => hasAb(b, 'Homing Beacon') && !b.used?.homing).map((by) => ({ name: 'Homing Beacon', by, at: alive(by) })),
];
/** The one this place makes use of: the unit within 3" of it, and no enemy unit within 8". */
export function homeAt(s: GameState, u: UnitState, pos: Map<string, Pt>) {
  const ms = alive(u).map((m) => bodyAt(m, pos.get(m.id) ?? m)), near = (bs: Body[], reach: number) => bs.some((b) => ms.some((m) => gap(m, b) <= reach + EPS));
  return near(boardUnits(s, other(u.owner)).flatMap(alive), 8) ? undefined : homes(s, u).find((h) => near(h.at, 3));
}
/** Rapid Ingress: the unit arrives here, for the price of this place. */
export function rapidIngress(s: GameState, u: UnitState, pos: Map<string, Pt>): MoveCheck {
  const home = homeAt(s, u, pos), cost = home && 0;
  const why = canUseStratagem(s, u.owner, 'rapid-ingress', u, cost);
  const chk = why ? { ok: false, errors: [why], bad: [] } : validatePlacement(s, u, pos, hasDeepStrike(s, u) ? 'deepStrike' : 'ingress');
  if (!chk.ok) return chk;
  spendStratagem(s, u.owner, 'rapid-ingress', u, cost);
  if (home) {
    if (home.by === u) u.homer = undefined; else (home.by.used ??= {}).homing = 'battle';
    log(s, `${home.name}: ${u.name} arrives there for 1 CP less`, 'cp', u.owner);
  }
  return ingressUnit(s, u, pos);
}

/** The Stratagems of the core rules a player is asked about in the opponent's turn, and the units each can be used on. */
const CORE_ASKS = { fireOverwatch: overwatchCandidates, rapidIngress: rapidIngressCandidates, smokescreen: smokescreenCandidates, heroicIntervention: heroicCandidates };
type CoreAsk = keyof typeof CORE_ASKS;
const askCore = (s: GameState, kind: CoreAsk) => { const player = other(s.active); if (CORE_ASKS[kind](s, player).length) openQuestion(s, { kind, player }); };
const coreAsk = (s: GameState, kind: CoreAsk): EndStep => [kind, () => askCore(s, kind)];

export function closeWindow(s: GameState) {
  if (!s.window) return;
  s.window = null;
  afterReaction(s);
}

/** A unit used the stratagem the question is about: ask on while another unit still may ("that use does not prevent any uses of that stratagem on other units"). */
export function questionUsed(s: GameState) {
  const w = s.window;
  if (!w || !CORE_ASKS[w.kind as CoreAsk]?.(s, w.player).length) closeWindow(s);
}

/** A question that waited is asked, if there is still something to ask. */
function askAgain(s: GameState, w: Question) {
  if (w.kind === 'pick') askPickAgain(s, w);
  else if (w.kind === 'counteroffensive') { if (!s.fight?.forcedNext) openCounteroffensive(s, other(w.player)); }
  else if (w.kind in CORE_ASKS) askCore(s, w.kind as CoreAsk);
  else if (w.kind === 'abilityMove') {
    const offers = w.offers.filter((o) => { const u = unitById(s, o.unitId); return onBoard(u) && (o.key || u.extraMove); });
    if (offers.length) openQuestion(s, { ...w, offers });
  } else openQuestion(s, w);
}

/** Is there something to answer or roll first? The next question that waited opens when none is open. */
function waits(s: GameState): boolean {
  if (!s.window) {
    const due = s.reactQueue ?? [];
    s.reactQueue = []; // (what cannot be asked yet, because an attack is open, goes back in it)
    while (due.length && !s.window) {
      const q = due.shift()!;
      if ('ask' in q) askAgain(s, q.ask);
      else if (q.turn === s.turn && q.phase === s.phase) emitReact(s, q.player, q.on as ReactOn, q.ctx);
    }
    s.reactQueue.push(...due);
  }
  return !!s.window || !!s.attack;
}

/** A question was answered or an attack is over: the next one that waits opens, else a phase that was ending ends. */
export function afterReaction(s: GameState) {
  if (waits(s)) return;
  if (s.ending) (s.ending === 'turn' ? endTurn : endPhase)(s);
  else if (s.phase === 'scouts' && !canScout(s, s.deployTurn)) endScouts(s);
}
setGoOn(afterReaction);

/** The player answers a rule that says "select one …" (null: none). */
export function answerPick(s: GameState, ids: string[] | null) {
  takePick(s, ids);
  afterReaction(s);
}

/** The roll-off winner decides (Event Companion, Attacker and Defender): the game made them the Attacker; Defender swaps. */
export function answerRoleChoice(s: GameState, attacker: boolean): string | null {
  const w = s.window;
  if (w?.kind !== 'roleChoice') return 'No role question is open';
  s.window = null;
  if (attacker || s.units.some((u) => u.status === 'board')) return null;
  const winner = w.player;
  s.attackerPlayer = other(winner);
  s.players[winner].role = 'defender';
  s.players[other(winner)].role = 'attacker';
  for (const ob of s.objectives as (ObjectiveState & { ownerRole?: string })[]) if (ob.ownerRole) ob.owner = ob.ownerRole === 'attacker' ? s.attackerPlayer : other(s.attackerPlayer);
  s.deployTurn = other(s.attackerPlayer); // the Defender deploys first
  faceEnemy(s);
  log(s, `${s.players[winner].name} won the roll-off and chose to be the Defender`, 'info', winner);
  return null;
}

export function openCounteroffensive(s: GameState, attackerOwner: PlayerId) {
  const p = other(attackerOwner);
  if (s.fight?.step !== 'fight' || !counteroffensiveCandidates(s, p).length) return;
  openQuestion(s, { kind: 'counteroffensive', player: p });
}

export function useCounteroffensive(s: GameState, u: UnitState): string | null {
  const why = !s.fight ? 'Only in the Fight phase' : canUseStratagem(s, u.owner, 'counteroffensive', u);
  if (why) return why;
  spendStratagem(s, u.owner, 'counteroffensive', u);
  u.foughtFirstUntilTurn = s.turn;
  s.fight!.forcedNext = u.id;
  s.window = null;
  return null;
}

// ---------- objectives & scoring ----------

export { objectivePolys, unitTouchedObjectives, assignedObjective, objectiveTable };

export function objectiveTerrain(s: GameState, o: ObjectiveState) {
  return s.terrain.find((t) => t.id === o.terrainId)!;
}

/** The baseplates a 40mm marker stands on or touches. */
export function platesUnder(terrain: TerrainPiece[], at: { x: number; y: number }) {
  return terrain.filter((t) => t.kind !== 'objective-area' && t.poly?.length && circleTouchesPoly(at, 20 / 25.4, t.poly));
}

/** `table`: `objectiveTable(s)`, when the levels of several objectives are asked at once (one look at the table, not one per objective). */
export function levelOfControl(s: GameState, o: ObjectiveState, table?: ObjectiveTable): [number, number] {
  if (table) return withFloor(o, table.level.get(o.id) ?? [0, 0]);
  const polys = objectivePolys(s, o);
  const lv: [number, number] = [0, 0];
  for (const u of boardUnits(s)) {
    const on = alive(u).filter((m) => modelTouchesObjective(m, o, polys));
    if (!on.length || assignedObjective(s, u) !== o.id) continue;
    for (const m of on) lv[u.owner] += modelOc(s, u, m);
  }
  return withFloor(o, lv);
}

/** Level of control of every objective. */
export function controlLevels(s: GameState): [number, number][] {
  const table = objectiveTable(s);
  return s.objectives.map((o) => levelOfControl(s, o, table));
}

/** `live`: refresh who holds each objective while units move (the screen shows it); a secured objective keeps its flag until the phase ends. */
export function updateControl(s: GameState, live = false) {
  const levels = controlLevels(s);
  for (let i = 0; i < s.objectives.length; i++) {
    const o = s.objectives[i];
    const [a, b] = levels[i];
    let c: PlayerId | null = a > b ? 0 : b > a ? 1 : null;
    // "secured" objectives (Objective Secured …) stay yours until the opponent controls them
    if (o.secured !== undefined && o.secured !== null) {
      const mine = o.secured === 0 ? a : b, theirs = o.secured === 0 ? b : a;
      if (theirs > mine) { if (!live) o.secured = null; } else c = o.secured;
    }
    if (!live && o.floor && levels[i][other(o.floor.p)] > levels[i][o.floor.p]) o.floor = undefined;
    o.controller = c;
    if (!live && o.warded != null && c === other(o.warded)) o.warded = null;
  }
}

export function scoreTiming(s: GameState, timing: 'endOfYourCommandPhase' | 'endOfYourTurn' | 'endOfBattle', player: PlayerId = s.active) {
  scorePrimary(s, timing, player);
}

/** The legal place for the whole unit nearest `near` (by default the front of its zone when deploying, its own side when
 *  arriving), in one of the ready shapes. `accept` can turn a place down; nothing farther than `reach` from `near` is tried. */
export function findPlacement(s: GameState, u: UnitState, how: 'deploy' | Arrival, near?: Pt, accept?: (pos: Map<string, Pt>) => boolean, reach = Infinity): Map<string, Pt> | null {
  const W = tableW(s), H = tableH(s), ms = alive(u);
  if (!ms.length) return null;
  const zone = zoneOf(s, u.owner), enemyZone = zoneOf(s, other(u.owner));
  const ref = near ?? polyCentroid(how === 'deploy' ? enemyZone : zone), up = s.players[u.owner].role === 'defender';
  const cands: (Pt & { d: number })[] = [];
  // a fine grid: a coarser one misses the few legal spots near a Teleport Homer
  for (let y = 1; y < H; y += 1.5) for (let x = 1; x < W; x += 1.5) { const d = dist({ x, y }, ref); if (d <= reach) cands.push({ x, y, d }); }
  cands.sort((a, b) => a.d - b.d);
  // most spots fall at the first model that may not stand there: no need to check the whole unit, nor to say why
  const faults = setUpFaults(s, u, how), others = boardUnits(s).filter((x) => x.id !== u.id).flatMap(alive);
  const free = (m: ModelState, p: Pt) => {
    const b = bodyAt(m, p);
    return onTable(b, W, H, EPS) && !others.some((o) => gap(b, o) < -0.02) && faults(m, p).next().done === true && !terrainBars(s, m, p);
  };
  // arriving from Strategic Reserves means wholly within 6" of an edge: a block laid along each edge fits where a square does not
  const edges = how === 'ingress' && ms.length > 1 ? [{ near: (c: Pt) => c.y, at: { x: 0, y: 0 }, alongX: true }, { near: (c: Pt) => H - c.y, at: { x: 0, y: H }, alongX: true },
    { near: (c: Pt) => c.x, at: { x: 0, y: 0 }, alongX: false }, { near: (c: Pt) => W - c.x, at: { x: W, y: 0 }, alongX: false }] : [];
  // hulls and oval bases (bikes, cavalry) as they face now, then square to the table both ways (a facing left from moving
  // is often at an odd angle; a row along an edge needs the long side along it; a long hull may fit turned a quarter)
  const long = ms.filter((m) => m.hull || m.hl), rot0 = long.map((m) => m.rot ?? 0);
  const turns = (long.length ? [null, 0, Math.PI / 2] : [null]).map((turn) => {
    const rot = rot0.map((r) => turn ?? r);
    long.forEach((m, i) => { m.rot = rot[i]; });
    // a spot too near an edge moves in until the whole shape is on the table (a big base leaves little room in the 6" strip)
    const square = formationAt(u, { x: 0, y: 0 }, up), box = ms.map((m) => bodyBox(bodyAt(m, square.get(m.id)!)));
    const x0 = -Math.min(...box.map((k) => k.x0)), x1 = W - Math.max(...box.map((k) => k.x1)), y0 = -Math.min(...box.map((k) => k.y0)), y1 = H - Math.max(...box.map((k) => k.y1));
    const shapes = [{ pos: square, at: (c: Pt): Pt | null => ({ x: Math.min(x1, Math.max(x0, c.x)), y: Math.min(y1, Math.max(y0, c.y)) }) },
      ...edges.map((e) => ({ pos: wideFormation(s, u, e.at, e.alongX), at: (c: Pt): Pt | null => (e.near(c) > 1.5 ? null : e.alongX ? { x: c.x, y: 0 } : { x: 0, y: c.y }) }))] // once per place along the edge: from the first row of spots
      .filter(({ pos }) => !coherencyProblems(ms.map((m) => pos.get(m.id)!), RULES.coherency.near, RULES.coherency.max, ms).length);
    return { rot, shapes };
  });
  for (const c of cands) for (const { rot, shapes } of turns) {
    long.forEach((m, i) => { m.rot = rot[i]; });
    for (const shape of shapes) {
      const o = shape.at(c);
      if (!o) continue;
      const spot = (m: ModelState) => { const p = shape.pos.get(m.id)!; return { x: p.x + o.x, y: p.y + o.y }; };
      if (!ms.every((m) => free(m, spot(m)))) continue;
      const pos = new Map(ms.map((m) => [m.id, spot(m)]));
      if ((!accept || accept(pos)) && validatePlacement(s, u, pos, how).ok) return pos;
    }
  }
  long.forEach((m, i) => { m.rot = rot0[i]; });
  return null;
}

/** A tight block no deeper than 6", flush with the nearest edge, its rows along x (or along y) round `c`: for setting up
 *  a big unit within 6" of a board edge. Rows are added until the block is about square or the 6" are full. */
export function wideFormation(s: GameState, u: UnitState, c: Pt, alongX: boolean): Map<string, Pt> {
  const PAD = 0.05, DEEP = RULES.reserves.edgeDistance;
  // the deepest bases share the row at the edge
  const ms = alive(u).map((m) => {
    const k = bodyBox(bodyAt(m, { x: 0, y: 0 })), x = k.x1 - k.x0, y = k.y1 - k.y0;
    return { id: m.id, char: m.isCharacter, round: !m.hl, wide: alongX ? x : y, deep: alongX ? y : x };
  }).sort((a, b) => b.deep - a.deep || Number(b.char) - Number(a.char));
  const block = (rows: number) => {
    const per = Math.ceil(ms.length / rows), at: { id: string; along: number; in: number }[] = [];
    let mid = 0, edge = 0, width = 0, shift = -0.25;
    for (let i = 0; i < ms.length; i += per) {
      const row = ms.slice(i, i + per), before = ms.slice(Math.max(0, i - per), i), step = row[0].wide + PAD;
      // two rows of the same round bases sit closer, each base in the gap between two of the row before
      const nest = before.length > 0 && [...before, ...row].every((m) => m.round && Math.abs(m.deep - row[0].deep) < 1e-6);
      mid = nest ? mid + step * 0.87 : edge + PAD + row[0].deep / 2;
      if (nest && (row.length - before.length) % 2 === 0) shift = -shift;
      const w = row.reduce((a, m) => a + m.wide + PAD, 0) - PAD;
      let along = -w / 2 + (row.every((m) => m.wide === row[0].wide) ? shift * step : 0);
      for (const m of row) { at.push({ id: m.id, along: along + m.wide / 2, in: mid }); along += m.wide + PAD; }
      edge = mid + row[0].deep / 2;
      width = Math.max(width, w);
    }
    return { at, deep: edge, width };
  };
  let best = block(1);
  for (let rows = 2; rows <= ms.length && best.width > DEEP; rows++) { const b = block(rows); if (b.deep > DEEP) break; best = b; }
  const W = tableW(s), H = tableH(s);
  return new Map(best.at.map((q) => [q.id, alongX ? { x: c.x + q.along, y: c.y < H / 2 ? q.in : H - q.in } : { x: c.x < W / 2 ? q.in : W - q.in, y: c.y + q.along }]));
}

// ---------- secondary missions (Chapter Approved 2026-27) ----------

export function chooseFixedSecondaries(s: GameState, p: PlayerId, ids: string[]) {
  // only real mission cards, each once: a bad id from a save or a screen is dropped, not stored
  ids = [...new Set(ids)].filter((x) => MISSIONS.secondaries.some((c) => c.id === x));
  s.players[p].secActive = ids.slice(0, 2);
  log(s, `${s.players[p].name} selects Fixed Missions: ${ids.map((x) => secondaryById(x).name).join(', ')}`, 'info', p);
}

let endOfTurnDiscardHook: ((s: GameState, p: PlayerId) => string[]) | null = null;
/** The bot picks which Tactical cards to discard at the end of its own turn. */
export const setEndOfTurnDiscardHook = (h: (s: GameState, p: PlayerId) => string[]) => { endOfTurnDiscardHook = h; };

/** Tactical, end of your own turn after scoring (Event Companion): discard one or more active cards; doing so gains 1CP (once, not per card). */
export function discardCards(s: GameState, p: PlayerId, ids: string[]): string | null {
  const P = s.players[p], cards = [...new Set(ids)].filter((id) => P.secActive.includes(id));
  if (ids.length && s.active !== p) return 'Cards can only be discarded at the end of your own turn';
  if (!cards.length) return null;
  P.secActive = P.secActive.filter((x) => !cards.includes(x));
  const got = gainCp(s, p, 1);
  log(s, `${P.name} discards ${cards.map((id) => secondaryById(id).name).join(', ')}${got ? ', +1CP' : ''}`, 'cp', p);
  return null;
}

/** A person's answer at the end of a turn: the due cards to score now and the cards to discard. The others stay in play. */
export function answerCards(s: GameState, score: string[], drop: string[]): string | null {
  const w = s.window;
  if (w?.kind !== 'discardCards') return 'No card question is open';
  for (const c of w.score) if (score.includes(c.id)) bankSecondary(s, w.player, c.id, c.vp);
  const err = discardCards(s, w.player, drop);
  if (err) return err;
  s.window = null;
  afterReaction(s);
  return null;
}

/** Once per battle, end of your Command phase: pay 1CP to replace one active card. */
export function swapSecondary(s: GameState, p: PlayerId, id: string): string | null {
  const P = s.players[p];
  if (!P.secActive.includes(id)) return 'That card is not active';
  if (P.secSwapUsed) return 'Already swapped a card this battle';
  if (P.cp < 1) return 'Not enough CP';
  P.cp -= 1;
  P.secSwapUsed = true;
  P.secActive = P.secActive.filter((x) => x !== id);
  drawCards(s, p, 1);
  return null;
}

// ---------- transports ----------

export function canEmbarkIn(s: GameState, u: UnitState, t: UnitState): string | null {
  const T = t.transport;
  if (!T || t.owner !== u.owner || t.id === u.id) return 'Not a transport';
  if (hasKw(u, 'TRANSPORT') && !T.pools?.some((p) => p.allowTransport)) return 'A TRANSPORT cannot embark';
  // every model has to fit the transport's rules (what it carries, what it can't, "excluding …")
  const inquisitorsUsingBodyguardTransport = u.sources.length > 1
    ? new Set(u.abilities.filter((a) => a.name === 'Authority of the Inquisition' && a.sheet !== u.sources[0]).map((a) => a.sheet))
    : new Set<string>();
  for (const m of alive(u)) {
    if (inquisitorsUsingBodyguardTransport.has(m.source)) continue;
    const why = transportFit(T, modelKws(u, m)).why;
    if (why) return `${m.name}: ${why}`;
  }
  const sharedAlliance = u.keywords.some((k) => ['IMPERIUM', 'CHAOS', 'AELDARI'].includes(k.toUpperCase()) && t.keywords.some((tk) => tk.toUpperCase() === k.toUpperCase()));
  const sharesFaction = u.factionKeywords.some((k) => t.factionKeywords.includes(k));
  if (!sharesFaction && !sharedAlliance && !inquisitorsUsingBodyguardTransport.size && !u.abilities.some((a) => a.name === 'Authority of the Inquisition')) return 'Different faction';
  const need = unitSpace(T, u);
  const { used, capacity } = roomFor(s, t, u);
  if (used + need > capacity) return `Not enough room (${used}+${need}/${capacity})`;
  return null;
}

/** Embark during deployment (Declare Battle Formations) or after a normal/advance/fall-back move (18.02). */
export function embarkUnit(s: GameState, u: UnitState, t: UnitState, duringDeploy = false, byRule = false): string | null {
  const why = canEmbarkIn(s, u, t);
  if (why) return why;
  if (!duringDeploy && !byRule) {
    if (unitFlags(s, t).noEmbark) return 'Cannot embark in this transport once the battle has begun';
    if (unitFlags(s, u).noEmbark) return 'This unit cannot embark this turn';
    if (!['normal', 'advance', 'fallback'].includes(u.move ?? '')) return 'Must make a Normal / Advance / Fall Back move to embark';
    if (u.setUpTurn === s.turn) return 'A unit set up this turn cannot embark';
    if (!alive(u).every((m) => alive(t).some((n) => baseDist(m, n) <= 3 + 1e-6))) return 'Every model must be within 3" of the transport';
  }
  u.status = 'embarked';
  u.embarkedIn = t.id;
  log(s, `${u.name} embarks in ${t.name}`, 'info', u.owner);
  if (duringDeploy) nextDeployer(s);
  return null;
}

// a rule embarks a unit within a friendly transport it is wholly within X" of (Accomplished Tactician, Onto the Next)
const embarkNear = (s: GameState, u: UnitState, range: number, into?: UnitState, why?: string) => {
  const t = (into ? [into] : boardUnits(s, u.owner)).find((x) => x.transport && x.id !== u.id && alive(u).every((m) => alive(x).some((n) => baseDist(m, n) <= range + 1e-6)) && !canEmbarkIn(s, u, x));
  if (t && why && !embarkUnit(s, u, t, false, true)) log(s, `${why}: ${u.name} embarks within ${t.name}`, 'info', u.owner);
  return !!t;
};
setEmbarkNear(embarkNear);
addCondition('canEmbark', (_c, { s, A }) => embarkNear(s, A, 3));

export const embarkedIn = (s: GameState, t: UnitState) => s.units.filter((u) => u.embarkedIn === t.id && u.status === 'embarked');

/** Can `u` be set up wholly within 3" of its transport without being engaged? Then an engaged transport still allows a Tactical disembark (18.04). */
const unengagedCache = new WeakMap<GameState, Map<string, boolean>>();
export function canSetUpUnengaged(s: GameState, u: UnitState, t: UnitState): boolean {
  // asked for every spot the player tries: worked out once while the transport and the enemy near it stay where they are
  const tms = alive(t);
  const foes = boardUnits(s, other(u.owner)).flatMap(alive).filter((m) => tms.some((x) => dist(x, m) <= 16));
  const key = `${s.turn}|${s.phase}|${u.id}|${tms.map((m) => `${m.x.toFixed(2)},${m.y.toFixed(2)}`).join(';')}|${foes.map((m) => `${m.x.toFixed(1)},${m.y.toFixed(1)}`).join(';')}`;
  let cache = unengagedCache.get(s);
  if (!cache) unengagedCache.set(s, (cache = new Map()));
  const known = cache.get(key);
  if (known !== undefined) return known;
  const res = canSetUpUnengagedNow(s, u, t);
  cache.set(key, res);
  return res;
}

/** How far from its transport a unit may be set up: wholly within 3", further by a rule, 6" for a Combat Disembark. */
const unengagedReach = (s: GameState, t: UnitState, u: UnitState) => Math.max(3, ...effectsFor(s, t).filter(({ e }) => !e.passengers || unitMatches(u, e.passengers)).map(({ e }) => e.disembarkRange ?? 0));
export const disembarkReach = (s: GameState, t: UnitState, u: UnitState) => (disembarkMode(s, t, u) === 'combat' ? 6 : unengagedReach(s, t, u));

function canSetUpUnengagedNow(s: GameState, u: UnitState, t: UnitState): boolean {
  const range = unengagedReach(s, t, u);
  for (const tm of alive(t)) for (const pos of hullSpots(s, u, tm, 0, range)) {
    const errs: string[] = [];
    endChecks(s, u, pos, errs, new Set());
    if (!errs.length && !engagedAt(s, u, pos).length && alive(u).every((m) => ptGap(tm, pos.get(m.id)!) + reachOf(m) <= range + 0.02)) return true;
  }
  return false;
}

/** The name of the disembark move a unit would make (18.04 Rapid / Tactical / Combat; 18.06 Assault and 18.07 Shock after Universal Rules Updates). */
export function disembarkLabel(s: GameState, t: UnitState, u?: UnitState): 'Rapid' | 'Tactical' | 'Combat' | 'Assault' | 'Shock' | null {
  const m = disembarkMode(s, t, u);
  if (m === 'rapid') return t.move === 'advance' ? 'Shock' : (unitFlags(s, t).assaultDisembark || (u && unitFlags(s, u).assaultDisembark)) ? 'Assault' : 'Rapid';
  return m === 'tactical' ? 'Tactical' : m === 'combat' ? 'Combat' : null;
}

export function disembarkMode(s: GameState, t: UnitState, u?: UnitState): 'rapid' | 'tactical' | 'combat' | null {
  if (t.move === 'advance' && unitFlags(s, t).disembarkAfterAdvance) return 'rapid';
  if (t.move === 'advance' || t.move === 'fallback') return null;
  if (isEngaged(s, t)) return u && (unitFlags(s, t).disembarkEngaged || canSetUpUnengaged(s, u, t)) ? 'tactical' : 'combat';
  if (t.move === 'normal' || t.move === 'ingress') return 'rapid';
  return 'tactical';
}

export function validateDisembark(s: GameState, u: UnitState, t: UnitState, pos: Map<string, Pt>): MoveCheck {
  const mode = disembarkMode(s, t, u);
  const errors: string[] = [];
  const bad = new Set<string>();
  if (!mode) return { ok: false, errors: ['The transport Advanced / Fell Back: no disembarking this phase'], bad: [] };
  const flags = unitFlags(s, t);
  const range = disembarkReach(s, t, u);
  endChecks(s, u, pos, errors, bad);
  // Aggressive Disembarkation: within the set-up distance is enough, not wholly within
  const loose = unitFlags(s, u).looseDisembark;
  for (const m of alive(u)) {
    const p = pos.get(m.id) ?? m;
    const tm = alive(t).reduce((a, b) => (dist(p, a) <= dist(p, b) ? a : b));
    if ((loose ? gap(tm, bodyAt(m, p)) : ptGap(tm, p) + reachOf(m)) > range + 0.02) { errors.push(loose ? `Must be set up within ${range}" of the transport` : `Must be set up wholly within ${range}" of the transport`); bad.add(m.id); }
  }
  if (mode !== 'combat' && !flags.disembarkEngaged && engagedAt(s, u, pos).length) errors.push('Disembarking units must be set up unengaged');
  return { ok: !errors.length, errors: [...new Set(errors)], bad: [...bad] };
}

/** A rule lets `u` out of `t`: on the side of `towards`, else of the closest objective. */
export function getOut(s: GameState, u: UnitState, t: UnitState, towards?: Pt): boolean {
  const at = alive(t)[0], goal = towards ?? [...s.objectives].sort((a, b) => dist(a, at) - dist(b, at))[0] ?? at;
  const [best] = disembarkSpots(s, u, t).map((pos) => ({ pos, d: dist(polyCentroid([...pos.values()]), goal) })).sort((a, b) => a.d - b.d);
  return !!best && disembarkUnit(s, u, t, best.pos).ok;
}

/** What a rule adds to the hazard rolls a unit makes for getting out of a transport (Aerialist Reactions). */
const outBonus = (s: GameState, u: UnitState) => effectsFor(s, u).reduce((n, { e }) => n + (e.disembarkHazard ?? 0), 0);

export function disembarkUnit(s: GameState, u: UnitState, t: UnitState, pos: Map<string, Pt>): MoveCheck {
  const chk = validateDisembark(s, u, t, pos);
  if (!chk.ok) return chk;
  const mode = disembarkMode(s, t, u)!;
  const label = disembarkLabel(s, t, u)!;
  if (mode === 'combat') {
    const { fails } = hazardTest(s, u, alive(u).length, 'Combat Disembark', -outBonus(s, u));
    if (fails) applyMortalWounds(s, u, fails * hazardWounds(u), 'Combat Disembark');
    u.battleShocked = true;
  }
  for (const m of alive(u)) { const p = pos.get(m.id)!; m.x = p.x; m.y = p.y; }
  u.status = 'board';
  u.embarkedIn = null;
  u.setUpTurn = s.turn;
  u.disembarkedTurn = s.turn;
  const assault = mode === 'rapid' && t.move !== 'advance' && (unitFlags(s, t).assaultDisembark || unitFlags(s, u).assaultDisembark); // Raid Leader: the passenger's own
  if (mode === 'tactical') u.move = null; // may still make a normal or advance move
  else { u.move = 'stationary'; u.cantCharge = !assault; }
  u.disembarkedFrom = t.id;
  t.timed = t.timed?.filter((x) => !x.e.disembarkRange); // (that card lets one unit out)
  log(s, `${u.name} disembarks (${assault ? 'Assault: can still charge' : label} Disembark)`, 'info', u.owner);
  arrivalShock(s, u);
  fire(s, 'passengerDisembarks', [t], { targetId: u.id });
  emit(s, 'disembarked', { u, t });
  return chk;
}

/** Model by model: each model on the free spot nearest `c` that is still within 3" of the transport (Emergency Disembark). */
function packAround(u: UnitState, c: Pt, tm: Body): Map<string, Pt> {
  const spots: Pt[] = [];
  const R = reachOf(tm) + 3.5;
  for (let x = tm.x - R; x <= tm.x + R; x += 0.5) for (let y = tm.y - R; y <= tm.y + R; y += 0.5) spots.push({ x, y });
  spots.sort((a, b) => dist(a, c) - dist(b, c));
  const out = new Map<string, Pt>();
  const done: { p: Pt; r: number }[] = [];
  for (const m of alive(u)) {
    const r = reachOf(m);
    const spot = spots.find((p) => ptGap(tm, p) >= r && ptGap(tm, p) + r <= 3 && done.every((d) => dist(d.p, p) >= d.r + r + 0.05));
    if (!spot) return out; // not every model fits: the caller's checks reject a short map
    out.set(m.id, spot);
    done.push({ p: spot, r });
  }
  return out;
}

/** Emergency disembark when a transport is destroyed (18.05). */
export function emergencyDisembark(s: GameState, t: UnitState, tm: ModelState) {
  for (const u of embarkedIn(s, t)) {
    // a bonus from the destroyed transport's own rule data (Acrobatic Escape, Starweaver, MFM v1.7): read its
    // abilities, since a destroyed unit's effects no longer apply
    const { fails } = hazardTest(s, u, alive(u).length, 'Emergency Disembark', -outBonus(s, u) - t.abilities.reduce((n, a) => n + (abilityRule(t, a)?.effects ?? []).reduce((k, e) => k + (e.escapeHazard ?? 0), 0), 0), false); // in the middle of an attack: no window
    // 18.05: unengaged, wholly within 3" (owner, 12 Dec 2026, as the December 2026 clip says) and as close as possible; only if that is not possible, engaged (still within 3"); else destroyed
    let placed: Map<string, Pt> | null = null;
    for (const unengaged of [true, false]) {
      for (let ring = 0; ring < 24 && !placed; ring++) {
        for (let a = 0; a < 24 && !placed; a++) {
          const ang = (a / 24) * Math.PI * 2;
          const d = 0.2 + ring * 0.5; // half-inch steps: a 3" limit leaves little room
          const c = { x: tm.x + Math.cos(ang) * d, y: tm.y + Math.sin(ang) * d };
          for (const lay of [formationAt, compactFormation, (x: UnitState, at: Pt) => packAround(x, at, tm)]) { // a loose grid, a tight bunch, then model by model anywhere within 3"
            if (placed) break;
            const pos = lay(u, c);
            if (alive(u).some((m) => !pos.has(m.id))) continue;
            const errs: string[] = [];
            endChecks(s, u, pos, errs, new Set());
            const within = alive(u).every((m) => { const p = pos.get(m.id)!; return ptGap(tm, p) + reachOf(m) <= 3 + 0.02; });
            if (!errs.length && within && (!unengaged || !engagedAt(s, u, pos).length)) placed = pos;
          }
        }
      }
      if (placed) break;
    }
    u.embarkedIn = null;
    if (!placed) {
      for (const m of alive(u)) killModel(s, u, m);
      log(s, `${u.name} could not escape the destroyed transport → destroyed`, 'kill', u.owner);
      continue;
    }
    for (const m of alive(u)) { const p = placed.get(m.id)!; m.x = p.x; m.y = p.y; }
    u.status = 'board';
    u.battleShocked = true;
    u.cantCharge = true;
    u.disembarkedTurn = s.turn; // Core FAQ: any disembark move (Emergency too) means the unit disembarked this turn
    u.disembarkedFrom = t.id;
    log(s, `Emergency Disembark ${u.name}: battle-shocked`, 'roll', u.owner);
    if (fails) applyMortalWounds(s, u, fails * hazardWounds(u), 'Emergency Disembark');
  }
}

/** The pilot of Canis Rex, printed on the knight's own card. */
export const SIR_HEKHTUR: Pick<ModelState, 'profile' | 'weapons'> = {
  profile: { name: 'Sir Hekhtur', M: 6, T: 3, Sv: 4, InSv: null, W: 3, Ld: 5, OC: 1, base: { w: 25, h: 25, text: '25mm' } },
  weapons: [
    { name: "Hekhtur's pistol", profiles: [{ name: "Hekhtur's pistol", range: 12, A: '1', skill: 2, S: 5, AP: -1, D: '2', abilities: ['pistol'] }] },
    { name: 'Close combat weapon', profiles: [{ name: 'Close combat weapon', range: 'Melee', A: '2', skill: 2, S: 3, AP: 0, D: '1', abilities: [] }] },
  ],
};

function spawnSirHekhtur(s: GameState, canis: UnitState, m: ModelState) {
  (canis.used ??= {}).hekhturSpawned = '1';
  const id = `${canis.id}-hekhtur`;
  if (s.units.some((x) => x.id === id)) return;
  const r = 25 / 2 / 25.4;
  const kws = ['INFANTRY', 'CHARACTER', 'EPIC HERO', 'IMPERIUM', 'SIR HEKHTUR'];
  const hekhtur: UnitState = {
    id,
    owner: canis.owner,
    name: 'Sir Hekhtur',
    sources: ['Sir Hekhtur'],
    keywords: kws,
    factionKeywords: ['IMPERIUM', 'IMPERIAL KNIGHTS'],
    models: [
      {
        id: `${id}-m0`,
        name: 'Sir Hekhtur',
        source: 'Sir Hekhtur',
        isCharacter: true,
        isBodyguard: false,
        x: m.x,
        y: m.y,
        r,
        wounds: 3,
        dead: false,
        ...structuredClone(SIR_HEKHTUR),
        keywords: kws,
        gear: [],
      },
    ],
    startingStrength: 1,
    abilities: [
      { name: 'Lone Operative', type: 'Core', text: '', sheet: 'Sir Hekhtur', faction: 'QI' },
      {
        name: 'Using Sir Hekhtur',
        type: 'Datasheet',
        text: 'If your Canis Rex model is destroyed, this model is treated as a model disembarking from a destroyed TRANSPORT and must perform an Emergency Disembarkation. Sir Hekhtur cannot be selected as the target of any of your Stratagems other than Core Stratagems. Your Canis Rex unit is not considered to be destroyed until Sir Hekhtur is also destroyed.',
        sheet: 'Sir Hekhtur',
        faction: 'QI',
      },
    ],
    core: { loneOperative: 12 },
    pts: 0,
    status: 'embarked',
    embarkedIn: canis.id,
    transport: null,
    weaponsFired: [],
    cantCharge: false,
    scoutDone: false,
    battleShocked: false,
    isWarlordUnit: canis.isWarlordUnit,
    warlordSource: canis.isWarlordUnit ? 'Sir Hekhtur' : undefined,
    enhancements: [],
    move: null,
    advanceRoll: null,
    maxMoved: 0,
    setUpTurn: s.turn,
    shotTurn: -10,
    selectedToShoot: false,
    declaredCharge: false,
    chargeRoll: null,
    chargedTurn: -10,
    chargeTargets: [],
    fought: false,
    foughtFirstUntilTurn: -10,
    stratagemPhase: null,
    oneShotUsed: [],
    buffs: [],
  };
  addUnit(s, hekhtur);
  emergencyDisembark(s, canis, m);
}

onTransportDestroyed((s, u, m) => {
  if (u.keywords.includes('CANIS REX') && !u.used?.hekhturSpawned) spawnSirHekhtur(s, u, m);
  if (u.transport && embarkedIn(s, u).length) emergencyDisembark(s, u, m);
});

// ---------- one-tap moves (the player's "go in" buttons and the bot share these) ----------

const stayPaths = (u: UnitState) => new Map(alive(u).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x, y: m.y }]]));

/** Charge `targetIds` with the distance rolled: every model is moved in by itself. False when no legal move was found. */
export function autoCharge(s: GameState, u: UnitState, targetIds: string[]): boolean {
  const targets = targetIds.map((id) => unitById(s, id));
  const reach = chargeReach(s, u, targets);
  const fly = !!u.chargeFly;
  let paths = new Map([...stayPaths(u), ...autoApproach(s, u, targets, reach)]);
  if (!validateMove(s, u, 'charge', paths, { targets: targetIds, fly }).ok) {
    // straight lines that cross a wall or end on another model: route and settle them as a dragged charge is
    paths = settleMove(s, u, 'charge', paths, { targets: targetIds, fly, maxFor: () => reach });
    if (!validateMove(s, u, 'charge', paths, { targets: targetIds, fly }).ok) return false;
  }
  commitCharge(s, u, paths, targetIds);
  return true;
}

/** Pile-in or consolidate a unit by itself (towards the enemy, or onto the objective when that is the mode). */
export function autoPileMove(s: GameState, u: UnitState, kind: 'pileIn' | 'consolidate'): boolean {
  const cm = kind === 'consolidate' ? consolidateMode(s, u) : null;
  if (cm && !cm.mode) return false;
  const targets = isEngaged(s, u) ? engagedEnemies(s, u) : cm ? cm.enemies : boardUnits(s, other(u.owner)).filter((e) => unitDistance(u, e) <= RULES.pileIn.targetRange);
  const add = cm?.mode === 'objective' && cm.objective
    ? autoApproach(s, u, [], pileDistance(s, u, 'consolidate'), { objective: polyCentroid(objectiveTerrain(s, cm.objective).poly) })
    : autoApproach(s, u, targets, pileDistance(s, u, kind));
  const paths = new Map([...stayPaths(u), ...add]);
  if (!validateMove(s, u, kind, paths).ok) return false;
  commitMove(s, u, kind, paths);
  if (s.fight && !s.fight.movedThisStep.includes(u.id)) s.fight.movedThisStep.push(u.id);
  return true;
}

export function sanitizeGameState(s: GameState): GameState {
  if (!s) return s;
  if (!Array.isArray(s.units)) s.units = [];
  for (const u of s.units) {
    if (!u) continue;
    if (!u.sources || !Array.isArray(u.sources) || u.sources.length === 0) {
      u.sources = [u.name || 'Unit'];
    }
    if (!u.buffs || !Array.isArray(u.buffs)) u.buffs = [];
    if (!u.enhancements || !Array.isArray(u.enhancements)) u.enhancements = [];
    if (!u.weaponsFired || !Array.isArray(u.weaponsFired)) u.weaponsFired = [];
    if (!u.keywords || !Array.isArray(u.keywords)) u.keywords = [];
    if (!u.factionKeywords || !Array.isArray(u.factionKeywords)) u.factionKeywords = [];
    if (!u.abilities || !Array.isArray(u.abilities)) u.abilities = [];
    if (Array.isArray(u.models)) {
      for (const m of u.models) {
        if (!m) continue;
        if (!m.weapons || !Array.isArray(m.weapons)) m.weapons = [];
        for (const w of m.weapons) {
          if (!w) continue;
          if (!w.profiles || !Array.isArray(w.profiles)) w.profiles = [];
          for (const p of w.profiles) {
            if (!p) continue;
            if (!p.abilities || !Array.isArray(p.abilities)) p.abilities = [];
          }
        }
        m.weapons = byUse(m.weapons.filter(Boolean)); // a battle saved before 28 Dec 2026
      }
    }
  }
  numberUnits(s.units.filter((u) => u?.name)); // a battle saved before 27 Dec 2026
  if (s.window?.kind === 'crTest' && !s.window.hz) s.window = null; // saved before 28 Dec 2026, when more rolls than hazard rolls waited in it
  if (Array.isArray(s.players)) {
    for (const p of s.players) {
      if (!p) continue;
      if (!p.secActive || !Array.isArray(p.secActive)) p.secActive = [];
      if (!p.secDeck || !Array.isArray(p.secDeck)) p.secDeck = [];
      if (!p.mission) p.mission = emptyMission();
      else {
        p.mission.condemned ??= [];
        p.mission.consecrationUnits ??= [];
        p.mission.done ??= [];
      }
      p.sec ??= { guards: [] };
      p.sec.guards ??= [];
    }
  }
  if (Array.isArray(s.objectives) && Array.isArray(s.terrain)) {
    const R = 3 + 20 / 25.4;
    for (let i = 0; i < s.objectives.length; i++) {
      const o = s.objectives[i];
      // an objective already on its terrain plate (or circle) keeps it: only a save with none gets the 3" circle
      let tp = s.terrain.find((t) => t.id === o.terrainId);
      // older saves moved every objective onto a circle: put it back on the plate under its marker
      const plate = s.terrain.filter((t) => t.kind !== 'objective-area' && t.poly?.length && pointInPoly(o, t.poly))
        .sort((a, b) => dist(polyCentroid(a.poly), o) - dist(polyCentroid(b.poly), o))[0];
      if (plate && (!tp || tp.kind === 'objective-area')) {
        if (tp) delete tp.objectiveId;
        plate.objectiveId = o.id;
        o.terrainId = plate.id;
        tp = plate;
      }
      // saves from before multi-plate objectives: every plate under the marker belongs to it
      if (tp && tp.kind !== 'objective-area' && !o.terrainIds) {
        const plates = [tp, ...platesUnder(s.terrain, o).filter((t) => t !== tp)];
        for (const t of plates) t.objectiveId = o.id;
        o.terrainIds = plates.map((t) => t.id);
      }
      if (!tp) {
        const objId = `obj-t${i}`;
        tp = s.terrain.find((t) => t.id === objId);
        if (!tp) {
          tp = {
            id: objId,
            kind: 'objective-area',
            label: `Objective ${i + 1} (40mm marker, range 3")`,
            category: 'exposed',
            height: 0,
            walls: [],
            obstacles: [],
            poly: Array.from({ length: 32 }, (_, k) => ({
              x: Math.round((o.x + R * Math.cos((k / 32) * Math.PI * 2)) * 10) / 10,
              y: Math.round((o.y + R * Math.sin((k / 32) * Math.PI * 2)) * 10) / 10,
            })),
            objectiveId: o.id,
          };
          s.terrain.push(tp);
        }
        o.terrainId = tp.id;
      }
    }
  }

  if (s.table && s.deploymentId !== TEST_RANGE_ID) {
    s.table.width = Math.max(RULES.battlefield.width, s.table.width || RULES.battlefield.width);
    s.table.height = Math.max(RULES.battlefield.height, s.table.height || RULES.battlefield.height);
  }
  return s;
}

export function shootNow(s: GameState, u: UnitState, target: UnitState, label: string, mode: 'normal' | 'snap' = 'normal', skipWeapons?: string[]) {
  if (!onBoard(u) || !onBoard(target)) return;
  const r = buildShootPools(s, u.id, target.id, { mode, skipWeapons });
  if (r.error || !r.pools.length) { log(s, `${label}: ${u.name} cannot shoot ${target.name} (${r.error ?? 'no weapon in range'})`, 'info', u.owner); return; }
  const fired = [...u.weaponsFired];
  log(s, `${label}: ${u.name} shoots ${target.name}${mode === 'snap' ? ' (snap shooting, only 6s hit)' : ''}`, 'info', u.owner);
  startAttack(s, 'shoot', u.id, target.id, r.pools, { free: true });
  resolveAll(s);
  finishAttack(s);
  u.weaponsFired = fired; // shooting out of phase does not use up its own Shooting phase
}

/** Set a unit up (from Reserves or the battlefield) wholly within `range` of `anchor`'s models, unengaged, as close to
 *  `towards` as possible (Eternity Gate). Returns false when there is no room. */
export function setUpNear(s: GameState, u: UnitState, anchor: UnitState, range: number, towards: Pt | null): boolean {
  const c = alive(anchor)[0];
  if (!c) return false;
  for (const pos of hullSpots(s, u, c, towards ? Math.atan2(towards.y - c.y, towards.x - c.x) : 0, range)) {
    const errors: string[] = [];
    endChecks(s, u, pos, errors, new Set());
    if (errors.length || engagedAt(s, u, pos).length) continue;
    if (!alive(u).every((m) => alive(anchor).some((n) => ptGap(n, pos.get(m.id)!) + reachOf(m) <= range + 0.02))) continue;
    for (const m of alive(u)) { const p = pos.get(m.id)!; m.x = p.x; m.y = p.y; }
    u.status = 'board'; u.setUpTurn = s.turn; u.move = 'ingress';
    return true;
  }
  return false;
}

/** Set a unit up anywhere on the battlefield more than `keep`" from every enemy unit, closest to `prefer`
 *  (`ok` narrows the spots, e.g. wholly within 8" of an edge). Sigil of Exigence, Imposing Arrival. */
export function setUpAway(s: GameState, u: UnitState, keep: number, prefer: Pt, ok: (pos: Map<string, Pt>) => boolean = () => true): boolean {
  const W = tableW(s), H = tableH(s);
  const enemies = boardUnits(s, other(u.owner)).flatMap(alive);
  let best: { pos: Map<string, Pt>; d: number } | null = null;
  for (let x = 2; x < W - 1; x += 2) for (let y = 2; y < H - 1; y += 2) {
    const d = dist({ x, y }, prefer);
    if (best && d >= best.d) continue;
    const pos = formationAt(u, { x, y });
    if (![...pos.entries()].every(([id, p]) => { const m = u.models.find((q) => q.id === id)!; return onTable(bodyAt(m, p), W, H) && enemies.every((e) => gap(bodyAt(m, p), e) > keep + EPS); })) continue;
    const errors: string[] = [];
    endChecks(s, u, pos, errors, new Set());
    if (errors.length || !ok(pos)) continue;
    best = { pos, d };
  }
  if (!best) return false;
  for (const m of alive(u)) { const p = best.pos.get(m.id); if (p) { m.x = p.x; m.y = p.y; } }
  u.status = 'board'; u.setUpTurn = s.turn;
  return true;
}
