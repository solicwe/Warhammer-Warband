// Battle flow: setup, deployment, the five phases, objectives and mission scoring.
import { addCondition, arrivalDenied, battleShockMod, deepStrikeDistance, deepStrikeKeep, deepStrikeZoneOk, emit, moveBlock, rescueDie, shockDice, targetBlock } from './events';
import '../factions/index';
import { buildUnits, forChapter, safeUpper, transportFit } from './army';
import { applyMortalWounds, buildShootPools, endUnitShooting, finishAttack, fightRemaining, hazardWounds, hazardTest, killModel, onAttackFinished, onTransportDestroyed, resolveAll, startAttack } from './attack';
import { deploymentById, dispositionById, dispositionId, LAYOUTS, layoutById, layoutsFor, TEST_RANGE_ID, MISSIONS, primaryById, primaryFor, RULES, secondaryById, type DispositionId } from './config';
import { assignedObjective, modelTouchesObjective, mulberryPick, objectivePolys, objectiveTable, type ObjectiveTable, onMoveEnd, onTurnEnd, onTurnStart, scorePrimary, startOfBattle, unitTouchedObjectives } from './missions';
import { bankSecondary, drawUpTo, scoreSecondaries } from './secondaries';
import { d6, nextRandom, rollExpr, rollN, rollOff } from './dice';
import { axis, baseDist, bodyAt, bodyTouchesPoly, bodyWhollyInPoly, circleTouchesPoly, coherencyProblems, contactAt, dist, EPS, gap, girth, onTable, pointInPoly, pointSegDist, polyCentroid, ptGap, reachOf, segSegDist, type Body, bodyBox } from './geometry';
import {
  alive, boardUnits, canUseStratagem, centreOf, engagedEnemies, extractToReserves, gainCp, hasKw, isEngaged, lastRound, log, modelEngagedWith, playsItself, pushFx, onBoard, other, spendStratagem, strength, unitById, unitDistance, emitReact, type ReactOn, heroFx, phaseKey, tableH, tableW,
} from './state';
import RIPPERS from '../../data/extra/ripper-swarms.json';
import type { ArmyList, FactionData, GameState, MissionState, ModelState, MoveKind, ObjectiveState, Phase, PlayerId, Pt, Seg, TerrainPiece, TransportInfo, UnitState } from './types';
import { unitVisibleTo } from './visibility';
import { isMelee } from './weapons';
import { endSpotBlocked, isMV, pathBlocked, pathLength, settleMove } from './pathing';
import { detOnCommandStart } from '../rules-engine/detachments';
import { abilityRule, activeRules, addTimed, applyStaticEffects, canDo, cond, effectsFor, expireTimed, isRiled, modelOc, rollMods, unitFlags } from '../rules-engine/effects';
import { arrivalShock, fire, fireAll, fireFor, initAbilityChoices, initSagas, ldTest, offerDone, offerOpponentMovementEnd, offerReactions, resolveRevivals, sagaBoasts, setEmbarkNear, setGoOn, setZoneCheck, shockTest } from '../rules-engine/activations';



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
  return { terrain, objectives };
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
}

export const emptyMission = (): MissionState => ({ trapped: [], decoyed: [], consecrated: [], triangulated: [], condemned: [], consecrationUnits: [], surveilled: [], done: [] });

/** Disposition a list brings: the first detachment's, else Take and Hold. */
/** Every Force Disposition the list's detachments give it (a detachment can count as more than one). */
export function listDispositionOptions(list: ArmyList, faction: FactionData): DispositionId[] {
  const out: DispositionId[] = [];
  for (const n of list.detachments) {
    const d = faction.detachments.find((x) => x.name === n);
    const raw = d?.forceDispositions ?? (d?.forceDisposition ? d.forceDisposition.split(',').map((s) => s.trim()) : []);
    for (const name of raw) {
      const id = dispositionId(name);
      if (id && !out.includes(id)) out.push(id);
    }
  }
  return out;
}

export function listDisposition(list: ArmyList, faction: FactionData): DispositionId {
  const picked = dispositionId(list.disposition);
  if (picked && listDispositionOptions(list, faction).includes(picked)) return picked;
  for (const n of list.detachments) {
    const d = faction.detachments.find((x) => x.name === n);
    const raw = d?.forceDispositions ?? (d?.forceDisposition ? d.forceDisposition.split(',').map((s) => s.trim()) : []);
    for (const name of raw) {
      const id = dispositionId(name);
      if (id) return id;
    }
  }
  return 'take-and-hold';
}

export function createGame(o: NewGameOptions): GameState {
  // a Chapter's own version of a datasheet replaces the generic one of the same name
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
      oathTarget: null, oathWoundBonus: false, waaaghUsed: false, riledUntilTurn: -10,
      secMode: o.secondaryMode ?? 'none', secDeck: [], secActive: [], secVp: 0, secByRound: [0, 0, 0, 0, 0, 0], secFixedVp: {}, secSwapUsed: false,
      armyRules: o.factions[i].armyRules,
      detachments: o.factions[i].detachments.filter((d) => o.lists[i].detachments.includes(d.name)),
      disposition: o.primaryId ? primaryById(o.primaryId).forceDisposition : disp[i], primaryId: o.primaryId ?? primaryFor(disp[i], disp[1 - i]).id, mission: emptyMission(), sec: { guards: [], cleansed: [], plundered: [] },
      subfaction: o.lists[i].subfaction,
      battleSize: o.lists[i].battleSize,
    })) as unknown as GameState['players'],
    units: [...buildUnits(o.lists[0], o.factions[0], 0), ...buildUnits(o.lists[1], o.factions[1], 1)],
    terrain, objectives,
    deploymentId: layoutId,
    attackerPlayer: 0,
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
  log(s, `Roll-off for Attacker / Defender: ${o.names[0]} ${ro.a} – ${o.names[1]} ${ro.b} → ${o.names[ro.winner]} is the Attacker`, 'roll', null);
  s.attackerPlayer = ro.winner;
  pushFx(s, { kind: 'rolloff', title: 'Roll-off: who is the Attacker?', a: ro.a, b: ro.b, winner: ro.winner, result: `${o.names[ro.winner]} is the Attacker, ${o.names[other(ro.winner)]} (Defender) deploys first` });
  s.players[ro.winner].role = 'attacker';
  s.players[other(ro.winner)].role = 'defender';
  pushFx(s, { kind: 'primary' });
  for (const ob of s.objectives as (ObjectiveState & { ownerRole?: string })[]) {
    if (ob.ownerRole) ob.owner = ob.ownerRole === 'attacker' ? s.attackerPlayer : other(s.attackerPlayer);
  }
  for (const u of s.units) if (hasKw(u, 'AIRCRAFT')) { u.status = 'reserves'; }
  const CHAPTERS = ['BLACK TEMPLARS', 'BLOOD ANGELS', 'DARK ANGELS', 'DEATHWATCH', 'SPACE WOLVES'];
  for (const p of [0, 1] as PlayerId[]) {
    const sub = safeUpper(o.lists[p].subfaction);
    s.players[p].oathWoundBonus = !CHAPTERS.includes(sub) && !s.units.some((u) => u.owner === p && u.factionKeywords.some((k) => CHAPTERS.includes(safeUpper(k))));
  }
  s.deployTurn = other(s.attackerPlayer); // Defender deploys first
  for (const p of [0, 1] as PlayerId[]) if (s.players[p].secMode === 'tactical') s.players[p].secDeck = shuffle(s, MISSIONS.secondaries.map((x) => x.id));
  const L = deploymentById(layoutId);
  log(s, `Force Disposition: ${s.players[0].name} ${dispositionById(disp[0]).name} vs ${s.players[1].name} ${dispositionById(disp[1]).name}`, 'info', null);
  for (const p of [0, 1] as PlayerId[]) log(s, `${s.players[p].name}'s Primary Mission: ${primaryById(s.players[p].primaryId).name}`, 'info', p);
  log(s, `Layout: ${L.name}, ${L.matchup.map((m) => dispositionById(m).name).join(' vs ')} #${L.number} (${s.objectives.length} objectives)`, 'info', null);
  // Heirs of Sigismund: Black Templars swap Oath of Moment for Templar Vows
  for (const p of [0, 1] as PlayerId[]) {
    const P = s.players[p];
    if (safeUpper(P.subfaction) !== 'BLACK TEMPLARS' && !s.units.some((u) => u.owner === p && u.factionKeywords.some((k) => safeUpper(k) === 'BLACK TEMPLARS'))) continue;
    if (!P.armyRules.some((r) => safeUpper((r as any)?.name || r) === 'TEMPLAR VOWS')) continue;
    P.armyRules = P.armyRules.filter((r) => safeUpper((r as any)?.name || r) !== 'OATH OF MOMENT');
    for (const u of s.units) if (u.owner === p) u.abilities = u.abilities.filter((a) => safeUpper((a as any)?.name || a) !== 'OATH OF MOMENT');
  }
  // Isolate and sanitize army rules so no third-party or allied bleed-through occurs
  for (const p of [0, 1] as PlayerId[]) {
    const P = s.players[p];
    if (P.factionId === 'CD') P.armyRules = P.armyRules.filter((r) => safeUpper((r as any)?.name || r) !== 'DARK PACTS');
    if (P.factionId === 'DRU') P.armyRules = P.armyRules.filter((r) => !['BATTLE FOCUS', 'DISPARATE PATHS'].includes(safeUpper((r as any)?.name || r)));
    if (P.factionId === 'GC') P.armyRules = P.armyRules.filter((r) => !['SYNAPSE', 'SHADOW IN THE WARP'].includes(safeUpper((r as any)?.name || r)));
    if (P.factionId === 'TS') P.armyRules = P.armyRules.filter((r) => !['OATH OF MOMENT', 'DARK PACTS'].includes(safeUpper((r as any)?.name || r)));
  }
  // oval bases and hulls start pointing from their deployment zone towards the enemy's
  for (const p of [0, 1] as PlayerId[]) {
    const a = polyCentroid(zoneOf(s, p)), b = polyCentroid(zoneOf(s, other(p)));
    for (const u of s.units) if (u.owner === p) for (const m of u.models) if (m.hl) m.rot = Math.atan2(b.y - a.y, b.x - a.x);
  }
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
  // Declare Battle Formations: abilities fixed for the battle, "choose two of these", Master of the Fleet …
  applyStaticEffects(s);
  initAbilityChoices(s);
  fireAll(s, 'formation', 'both');
  // abilities that give a core rule at deployment (Blackwing Shroud, Masters of Misdirection: Infiltrators)
  for (const u of s.units) if (!u.core.infiltrators && unitFlags(s, u).infiltrators) u.core.infiltrators = true;
  emit(s, 'battleSetup', {});
  startOfBattle(s);
  emit(s, 'setup', {});
  return s;
}

export const scaledPoly = (arr: number[][], w: number, h: number): Pt[] => {
  const sx = w / 44, sy = h / 60;
  return arr.map(([x, y]) => ({ x: Math.round(x * sx * 10) / 10, y: Math.round(y * sy * 10) / 10 }));
};
export const zoneOf = (s: GameState, p: PlayerId) => {
  const w = s.table?.width ?? RULES.battlefield.width;
  const h = s.table?.height ?? RULES.battlefield.height;
  return scaledPoly(deploymentById(s.deploymentId).zones[s.players[p].role], w, h);
};
setZoneCheck((s, u, owner) => alive(u).length > 0 && alive(u).every((m) => bodyWhollyInPoly(m, zoneOf(s, owner))));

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
    // a TITANIC model stands astride ruins: its walls, floors and openings don't stop it ending a move or being set up
    const titanic = m.keywords.includes('TITANIC');
    const spot = endSpotBlocked(s, m, p);
    if (spot === 'wall' && !titanic) { errors.push(`${m.name} ends on a wall`); bad.add(m.id); }
    if (spot === 'objective') { errors.push(`${m.name} cannot end on top of an objective marker`); bad.add(m.id); }
    for (const t of s.terrain) {
      if (t.kind === 'container' && pointInPoly(p, t.poly) && !['INFANTRY', 'BEAST', 'BEASTS', 'SWARM', 'FLY', 'MONSTER'].some((k) => m.keywords.includes(k))) {
        errors.push(`${m.name} cannot end on top of a container (13.06)`); bad.add(m.id);
      }
      // a sealed container: nothing stands inside it or half over its side; some models can end on its roof
      if (t.box && bodyTouchesPoly(bodyAt(m, p), -0.05, t.box)) {
        const roof = bodyWhollyInPoly(bodyAt(m, p), t.box) && ['INFANTRY', 'BEAST', 'BEASTS', 'SWARM', 'FLY', 'MONSTER'].some((k) => m.keywords.includes(k));
        if (!roof) { errors.push(`${m.name} cannot overlap a container (place it beside the container or wholly on its roof)`); bad.add(m.id); }
      }
      // 13.06.01 Solid Terrain: cannot end protruding through doors/windows/openings <= 3"
      if (t.category === 'dense' && t.walls.length && !titanic) {
        const b = bodyAt(m, p);
        for (const w of t.walls) {
          if (segSegDist(axis(b), w) < girth(b) * 0.45) {
            errors.push(`${m.name} cannot end protruding through terrain openings or walls ≤ 3" (13.06.01)`);
            bad.add(m.id);
            break;
          }
        }
      }
    }
  }
  if (models.length > 1) {
    const pts = models.map((m) => pos.get(m.id) ?? m);
    const probs = coherencyProblems(pts, RULES.coherency.near, RULES.coherency.max, models);
    if (probs.length) { errors.push(`Out of Unit Coherency (each model within ${RULES.coherency.near}" of another, all within ${RULES.coherency.max}")`); probs.forEach((i) => bad.add(models[i].id)); }
  }
}

function engagedAt(s: GameState, u: UnitState, pos: Map<string, Pt>, enemy?: UnitState): UnitState[] {
  const enemies = enemy ? [enemy] : boardUnits(s, other(u.owner)).filter((e) => !hasKw(e, 'AIRCRAFT'));
  return enemies.filter((e) => alive(u).some((m) => {
    const p = pos.get(m.id) ?? m;
    const bm = bodyAt(m, p);
    if (alive(e).some((n) => gap(bm, n) <= RULES.engagementRange + 1e-6)) return true;
    return boardUnits(s, u.owner).some((fu) => alive(fu).some((f) => {
      if (f.id === m.id) return false;
      const fp = fu.id === u.id ? (pos.get(f.id) ?? f) : f;
      const bf = bodyAt(f, fp);
      if (gap(bm, bf) > 0.05) return false;
      return alive(e).some((n) => gap(bf, n) <= 0.05);
    }));
  }));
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
  const out = pen && rollMods(s, u).chargeBonus >= 0 && !f.ignoreMoveMods && !f.ignoreMods ? Math.max(0, roll - pen) : roll;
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
  if (opt.fly && ['normal', 'advance', 'fallback'].includes(kind) && !u.core.hover) max -= RULES.flyTakeToSkiesPenalty;
  return Math.max(0, max);
}

/** Can take to the skies: it has FLY and is not grounded (Traktor Kannon). */
export const canFly = (s: GameState, u: UnitState) => hasKw(u, 'FLY') && !unitFlags(s, u).grounded;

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
    if (why === 'wall') { errors.push(`${m.name} cannot move through a terrain wall — release and a way around will be found`); bad.add(m.id); }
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
    const inDz = u.extraMove.endIn === 'dzOrObjective' && at.every((m) => bodyWhollyInPoly(m, zoneOf(s, u.owner)));
    const onObj = s.objectives.some((o) => at.some((m) => ptGap(m, o) <= RULES.objectiveMarkerRange + 1e-6));
    if (!inDz && !onObj) errors.push(u.extraMove.endIn === 'objective' ? 'Must end within range of an objective' : 'Must end wholly within your deployment zone or within range of an objective');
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

/** `only`: check just that model (no coherency, overlap or engagement checks): the quick filter nudgePlacement runs on every trial spot. */
export function validatePlacement(s: GameState, u: UnitState, pos: Map<string, Pt>, how: 'deploy' | 'ingress' | 'deepStrike' | 'infiltrate', only?: string): MoveCheck {
  const W = tableW(s), H = tableH(s);
  const errors: string[] = [];
  const bad = new Set<string>();
  if (!only) endChecks(s, u, pos, errors, bad);
  const enemies = boardUnits(s, other(u.owner));
  const enemyZone = zoneOf(s, other(u.owner));
  const fl = how === 'deploy' ? null : unitFlags(s, u); // worked out once, not per model
  const omnis = how === 'ingress' || how === 'deepStrike' ? enemies.map((e) => ({ e, omni: unitFlags(s, e).omniScrambler })).filter((x) => x.omni) : [];
  for (const m of alive(u)) {
    if (only && m.id !== only) continue;
    const p = pos.get(m.id) ?? m;
    // a Titan's footprint can be wider than a 12" deployment strip: its centre in the zone is enough only if it physically cannot fit wholly
    const zone = zoneOf(s, u.owner);
    const wholly = bodyWhollyInPoly(bodyAt(m, p), zone);
    const titanRear = !wholly && m.keywords.includes('TITANIC')
      && !modelCanFitWhollyInZone(m, zone)
      && Math.min(p.x, p.y, W - p.x, H - p.y) <= (m.r ?? 1) + 0.5
      && pointInPoly(p, zone);
    if (how === 'deploy' && !(wholly || titanRear)) {
      errors.push('Must be set up wholly within your deployment zone'); bad.add(m.id);
    }
    // Teleport Homer: arriving in the opponent's turn (Rapid Ingress, 0CP) is within 3" of its token, and 8" is enough
    const homer = u.homer && how !== 'deploy' && how !== 'infiltrate' && s.active !== u.owner ? u.homer : undefined;
    if (homer && ptGap(bodyAt(m, p), homer) > 3 + EPS) { errors.push('Teleport Homer: must be set up within 3" of the token'); bad.add(m.id); }
    if (how !== 'deploy') {
      const keep = homer ? 8 : how === 'deepStrike' ? deepStrikeDistance(s, u, p, fl!.deepStrikeRange) : Math.min(RULES.reserves.enemyDistance, fl!.ingressRange ?? RULES.reserves.enemyDistance);
      // Death Approaches / Beckoning Blight: closer to some enemy units
      const keepFor = (e: UnitState) => (how === 'deepStrike' ? Math.min(keep, deepStrikeKeep(s, u, e, p, m) ?? keep) : keep);
      if (enemies.some((e) => alive(e).some((n) => gap(bodyAt(m, p), n) <= keepFor(e)))) { errors.push(`Must be more than ${keep}" from all enemy units`); bad.add(m.id); }
      if (hasKw(u, 'DAEMON') && s.objectives.some((o) => o.warded !== undefined && o.warded !== null && o.warded !== u.owner
        && o.controller === o.warded && ptGap({ ...m, ...p }, o) <= 6 + EPS)) {
        errors.push('Cannot set up a DAEMON within 6" of an objective Warded by your opponent');
        bad.add(m.id);
      }
    }
    const dsNear = how === 'deepStrike' ? fl!.deepStrikeNear : undefined;
    if (dsNear && !boardUnits(s, u.owner).some((f) => f.id !== u.id && (hasKw(f, dsNear.kw) || f.factionKeywords.includes(dsNear.kw)) && alive(f).some((n) => ptGap(n, p) + reachOf(m) <= dsNear.range + 1e-6))) { errors.push(`Must be set up wholly within ${dsNear.range}" of a friendly ${dsNear.kw} unit`); bad.add(m.id); }
    if (how === 'deepStrike' && fl!.deepStrikeInFlow && !deepStrikeZoneOk(s, u.owner, p, m.r)) { errors.push('Through the Veil: must be set up wholly within your Flow of Magic'); bad.add(m.id); }
    if (how === 'ingress' || how === 'deepStrike') {
      for (const { e, omni } of omnis) {
        if (alive(e).some((n) => gap(bodyAt(m, p), n) <= omni)) { errors.push(`Cannot be set up within ${omni}" of ${e.name} (Omni-scramblers)`); bad.add(m.id); }
      }
    }
    if (how === 'infiltrate' && bodyTouchesPoly(bodyAt(m, p), RULES.reserves.enemyDistance, enemyZone)) { errors.push(`Infiltrators must be more than ${RULES.reserves.enemyDistance}" from the enemy deployment zone`); bad.add(m.id); }
    if (how === 'ingress') {
      const edge = Math.min(p.x + m.r, p.y + m.r, W - p.x + m.r, H - p.y + m.r);
      if (Math.min(p.x, p.y, W - p.x, H - p.y) + m.r > RULES.reserves.edgeDistance + EPS || edge < 0) { errors.push(`An ingress move must end within ${RULES.reserves.edgeDistance}" of a battlefield edge`); bad.add(m.id); }
      const mastersOfTheVoid = s.units.some((f) => f.owner === u.owner && (f.timed ?? []).some((t) => t.mark === 'mastersOfTheVoid'));
      if (!mastersOfTheVoid && s.round < RULES.reserves.noEnemyZoneBeforeRound && bodyTouchesPoly(bodyAt(m, p), 0, enemyZone)) { errors.push('Cannot be set up in the enemy deployment zone before battle round 3'); bad.add(m.id); }
    }
  }
  if (!only && engagedAt(s, u, pos).length) errors.push('Must be set up unengaged');
  return { ok: !errors.length, errors: [...new Set(errors)], bad: [...bad] };
}

/** Nudge only invalid models toward nearby legal spots without disturbing already-valid placement. */
export function nudgePlacement(s: GameState, u: UnitState, pos: Map<string, Pt>, how: 'deploy' | 'ingress' | 'deepStrike' | 'infiltrate'): Map<string, Pt> {
  const W = tableW(s), H = tableH(s);
  const out = new Map(pos);
  if (how === 'ingress') {
    const models = alive(u);
    const nearestEdge = models.reduce((best, m) => {
      const p = out.get(m.id) ?? m;
      const edges = [p.x, p.y, W - p.x, H - p.y];
      const edge = edges.indexOf(Math.min(...edges));
      return edges[edge] < best.distance ? { edge, distance: edges[edge] } : best;
    }, { edge: 0, distance: Infinity }).edge;
    const shift = models.reduce((delta, m) => {
      const p = out.get(m.id) ?? m, keep = RULES.reserves.edgeDistance - m.r - EPS;
      if (nearestEdge === 0) return Math.min(delta, keep - p.x);
      if (nearestEdge === 1) return Math.min(delta, keep - p.y);
      if (nearestEdge === 2) return Math.max(delta, W - keep - p.x);
      return Math.max(delta, H - keep - p.y);
    }, nearestEdge < 2 ? 0 : 0);
    for (const m of models) {
      const p = out.get(m.id) ?? m;
      out.set(m.id, nearestEdge % 2 === 0 ? { ...p, x: p.x + shift } : { ...p, y: p.y + shift });
    }
  }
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

/** Formation helper: lay out a unit around a point in rows with 0.5" gaps. */
export function formationAt(u: UnitState, c: Pt, facingUp = true): Map<string, Pt> {
  const ms = alive(u);
  // spacing from each base's extent along x and y (an oval base or hull is longer one way)
  const pad = ms.length > 12 ? 0.3 : 0.6;
  const box = ms.map((m) => bodyBox(bodyAt(m, { x: 0, y: 0 })));
  const stepX = Math.max(...box.map((k) => k.x1 - k.x0)) + pad, stepY = Math.max(...box.map((k) => k.y1 - k.y0)) + pad;
  const perRow = Math.max(1, Math.ceil(Math.sqrt(ms.length)));
  const rows = Math.ceil(ms.length / perRow);
  const slots: Pt[] = ms.map((_, i) => {
    const row = Math.floor(i / perRow), col = i % perRow;
    const inRow = Math.min(perRow, ms.length - row * perRow);
    return { x: c.x + (col - (inRow - 1) / 2) * stepX, y: c.y + (row - (rows - 1) / 2) * stepY * (facingUp ? 1 : -1) };
  });
  // characters and big models take the central slots so casualties don't strand them
  const slotOrder = slots.map((p, i) => i).sort((a, b) => dist(slots[a], c) - dist(slots[b], c));
  const modelOrder = [...ms].sort((a, b) => Number(b.isCharacter) - Number(a.isCharacter) || b.profile.W - a.profile.W);
  const out = new Map<string, Pt>();
  modelOrder.forEach((m, i) => out.set(m.id, slots[slotOrder[i]]));
  return out;
}

/** Compact formation: tightly bunches models with 0.15" gaps to tuck behind ruins and solid walls. */
export function compactFormation(u: UnitState, c: Pt, facingUp = true): Map<string, Pt> {
  const ms = alive(u);
  const pad = 0.15;
  const box = ms.map((m) => bodyBox(bodyAt(m, { x: 0, y: 0 })));
  const stepX = Math.max(...box.map((k) => k.x1 - k.x0)) + pad, stepY = Math.max(...box.map((k) => k.y1 - k.y0)) + pad;
  const perRow = Math.max(1, Math.ceil(Math.sqrt(ms.length)));
  const rows = Math.ceil(ms.length / perRow);
  const slots: Pt[] = ms.map((_, i) => {
    const row = Math.floor(i / perRow), col = i % perRow;
    const inRow = Math.min(perRow, ms.length - row * perRow);
    return { x: c.x + (col - (inRow - 1) / 2) * stepX, y: c.y + (row - (rows - 1) / 2) * stepY * (facingUp ? 1 : -1) };
  });
  const slotOrder = slots.map((p, i) => i).sort((a, b) => dist(slots[a], c) - dist(slots[b], c));
  const modelOrder = [...ms].sort((a, b) => Number(b.isCharacter) - Number(a.isCharacter) || b.profile.W - a.profile.W);
  const out = new Map<string, Pt>();
  modelOrder.forEach((m, i) => out.set(m.id, slots[slotOrder[i]]));
  return out;
}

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

/** Ways to set a unit up round a hull, the side facing `angle` first: the plain packings, then packings round
 *  whatever is in the way (each tried only when the earlier ones were turned down). */
/** Every legal way to set `u` up round its transport, one per direction (16 directions, the side facing the closest enemy
 *  first): the plain packing, then the packing round walls and models in the way. The Around buttons step through them. */
export function disembarkSpots(s: GameState, u: UnitState, t: UnitState): Map<string, Pt>[] {
  const tm = alive(t)[0];
  if (!tm) return [];
  const combat = disembarkMode(s, t, u) === 'combat';
  const within = combat ? 6 : Math.max(3, unitFlags(s, t).disembarkRange);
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
    add(fitFormation(s, u, tm, a, within, combat));
  }
  // in order round the hull, so Around > turns one way and < Around the other
  const turn = (pos: Map<string, Pt>) => { const c = polyCentroid([...pos.values()]); return (Math.atan2(c.y - tm.y, c.x - tm.x) - a0 + 4 * Math.PI) % (2 * Math.PI); };
  return out.sort((x, y) => turn(x) - turn(y));
}

export function* hullSpots(s: GameState, u: UnitState, tm: ModelState, angle: number, within = 3, engage = false): Generator<Map<string, Pt>> {
  const turns = Array.from({ length: 16 }, (_, k) => angle + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8));
  for (const arc of [Math.PI * 0.8, 2 * Math.PI]) for (const a of turns) yield ringFormation(u, tm, a, arc, within);
  for (const a of turns) { const pos = fitFormation(s, u, tm, a, within, engage); if (pos) yield pos; }
}

function packFormation(u: UnitState, tm: ModelState, angle: number, within: number, free?: (m: ModelState, p: Pt) => boolean): Map<string, Pt> | null {
  const ms = [...alive(u)].sort((a, b) => Number(b.isCharacter) - Number(a.isCharacter) || b.r - a.r);
  const placed: { x: number; y: number; r: number }[] = [];
  const out = new Map<string, Pt>();
  const ax = { x: Math.cos(angle), y: Math.sin(angle) };
  for (const m of ms) {
    // a hull is longer one way: search from its narrowest to its widest reach, keeping each spot clear of the hull and
    // the whole base within `within`
    const rIn = girth(tm) + girth(m) + 0.08, rOut = reachOf(tm) + within - girth(m) - 0.03;
    if (rOut < rIn) return null;
    let best: { p: Pt; score: number } | null = null;
    for (let R = rIn; R <= rOut + 1e-9; R += 0.12) {
      const step = 0.05 / Math.max(1, R / 3);
      for (let k = 0; k * step <= Math.PI; k++) {
        for (const sgn of k ? [1, -1] : [1]) {
          const a = angle + sgn * k * step;
          const p = { x: tm.x + Math.cos(a) * R, y: tm.y + Math.sin(a) * R };
          if (tm.hl && (gap(bodyAt(m, p), tm) < 0.08 || ptGap(tm, p) + reachOf(m) > within - 0.03)) continue;
          if (placed.some((q) => gap(q, bodyAt(m, p)) < 0.06)) continue;
          if (free && !free(m, p)) continue;
          // stay in coherency with the models already out (within 2" of one of them)
          if (placed.length && !placed.some((q) => gap(q, bodyAt(m, p)) <= 1.9)) continue;
          // the middle of the chosen side first, then outwards; a model further from the hull only when it packs tighter
          const side = Math.abs(((a - angle + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * R;
          const toward = (p.x - tm.x) * ax.x + (p.y - tm.y) * ax.y;
          const score = side * 1.0 - toward * 0.15 + (placed.length ? Math.min(...placed.map((q) => Math.hypot(q.x - p.x, q.y - p.y))) * 0.3 : 0);
          if (!best || score < best.score) best = { p, score };
        }
      }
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
    s.units.push(c);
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
  if (s.phase !== 'deploy' && s.phase !== 'scouts') { arrivalShock(s, u); unleashWrathHook?.(s, u); }
  // Seeker of the Unfound: the first time it is set up, it picks an objective (the nearest one out in the field)
  if (!u.seekerObjective && unitHasAbility(u, 'Seeker of the Unfound') && s.objectives.length) {
    const c = polyCentroid(alive(u));
    const field = s.objectives.filter((o) => o.type !== 'home');
    const o = (field.length ? field : s.objectives).reduce((a, b) => (dist(b, c) < dist(a, c) ? b : a));
    u.seekerObjective = o.id;
    log(s, `Seeker of the Unfound: ${u.name} picks objective ${s.objectives.indexOf(o) + 1}`, 'info', u.owner);
  }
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
/** Unleash Wrath (stratagems.ts registers it: it shoots or charges, which lives there). */
let unleashWrathHook: ((s: GameState, u: UnitState) => void) | null = null;
export const setUnleashWrath = (fn: (s: GameState, u: UnitState) => void) => { unleashWrathHook = fn; };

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
  emit(s, 'preBattle', {});
  // Scout moves, the first player first; a player with none to make is not asked
  s.phase = 'scouts';
  s.deployTurn = ro.winner;
  if (canScout(s, 0) || canScout(s, 1)) log(s, 'Pre-battle: Scout moves (first player first)', 'info', null);
  if (!canScout(s, ro.winner)) endScouts(s);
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
    u.chargeRoll = null; u.chargeTargets = []; u.fought = false; u.weaponsFired = []; u.cantCharge = false;
    u.hasFiredThisTurn = false;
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
  onTurnStart(s);
  log(s, `Battle Round ${s.round}, ${s.players[p].name}'s turn`, 'info', p);
  detOnCommandStart(s, p, p === s.firstPlayer);
  if (s.turn === 0) { initSagas(s); emit(s, 'battleStart', {}); fireAll(s, 'battleStart', 'both'); }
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
  drawUpTo(s, s.active);
  emitReact(s, other(s.active), 'enemyCommandStart', {});
  // Terrifying Proficiency: enemy units near the marked unit must test too (−1 when Below Half-strength)
  const terrors = boardUnits(s, other(s.active)).filter((e) => unitFlags(s, e).forceShockAura > 0);
  const forced = (u: UnitState) => terrors.some((e) => unitDistance(u, e) <= unitFlags(s, e).forceShockAura + 1e-6);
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
    .filter((u) => u.battleShocked || strength(u) === 'half' || strength(u) === 'belowHalf' || (onBoard(u) && forced(u)) || dreaded(u) || terror(u).length > 0)
    .map((u) => ({ unitId: u.id, result: null, passed: null, ...((forced(u) && strength(u) === 'belowHalf') || dreaded(u) ? { mod: -1 } : terrorMod(u) ? { mod: terrorMod(u) } : {}) }));
}

export function bestLd(u: UnitState, s?: GameState) {
  const base = Math.min(...alive(u).map((m) => m.profile.Ld));
  if (!s) return base;
  const f = unitFlags(s, u);
  if (f.ignoreLdMods) return Math.min(base, f.ldSet); // Vexilla: modifiers to its Ld are ignored
  return Math.min(base, f.ldSet) - f.ld;
}

export function rollBattleShock(s: GameState, unitId: string, insaneBravery = false) {
  const t = s.shockTests.find((x) => x.unitId === unitId)!;
  const u = unitById(s, unitId);
  t.was ??= u.battleShocked; // the state before the first roll, for a Command Re-roll
  if (insaneBravery) {
    spendStratagem(s, u.owner, 'insane-bravery', u);
    t.result = 0; t.passed = true; t.auto = true;
  } else {
    const ld = bestLd(u, s);
    const dMod = battleShockMod(s, u);
    const noLd = unitFlags(s, u).ignoreLdMods;
    const mod = (unitFlags(s, u).ignoreMods || noLd ? 0 : t.mod ?? 0) + (noLd ? 0 : dMod);
    if (unitFlags(s, u).autoPassShock) { t.result = 12; t.passed = true; t.auto = true; log(s, `${u.name}: Battle-shock test passed automatically`, 'info', u.owner); return; }
    const nDice = shockDice(s, u);
    let r = rollN(s, nDice);
    t.result = r.reduce((a, b) => a + b, 0) + mod;
    t.passed = t.result >= ld;
    if (!t.passed && rollMods(s, u).rerollShock) {
      log(s, `${u.name}: re-roll Battle-shock (ability)`, 'info', u.owner);
      r = rollN(s, nDice);
      t.result = r.reduce((a, b) => a + b, 0) + mod;
      t.passed = t.result >= ld;
    }
    if (!t.passed) {
      const needOnDie = ld - mod - r[1];
      const rescued = rescueDie(s, u, 'shock', { need: needOnDie });
      if (rescued !== null) {
        r[0] = rescued.v;
        t.result = r.reduce((a, b) => a + b, 0) + mod;
        t.passed = t.result >= ld;
      }
    }
    pushFx(s, { kind: 'roll', owner: u.owner, title: `Battle-shock, ${u.name}`, dice: r, result: `${t.result} vs Ld ${ld}+ → ${t.passed ? 'passed' : 'failed!'}`, good: t.passed });
    log(s, `Battle-shock ${u.name}: ${r.length}D6 [${r.join('+')}] = ${t.result} vs Ld ${ld}+ → ${t.passed ? 'passed' : 'failed'}`, 'roll', u.owner);
  }
  const was = u.battleShocked;
  u.battleShocked = !t.passed;
  if (was && t.passed) log(s, `${u.name} is no longer Battle-shocked`, 'info', u.owner);
  if (!was && !t.passed) { fire(s, 'becameShocked', [u]); }
  emit(s, 'shockResult', { u, passed: t.passed });
}

/** Command Re-roll (1CP) on a failed Battle-shock test: roll it again, once. */
export function rerollBattleShock(s: GameState, unitId: string): string | null {
  const t = s.shockTests.find((x) => x.unitId === unitId);
  if (!t || t.passed !== false || t.auto || t.rerolled) return 'No failed test to re-roll';
  const u = unitById(s, unitId);
  // not targeted at the unit: a Battle-shocked unit cannot be targeted by Stratagems, and it is the failed test that shocked it
  const why = canUseStratagem(s, u.owner, 'command-reroll');
  if (why) return why;
  spendStratagem(s, u.owner, 'command-reroll');
  log(s, `Command Re-roll: ${u.name} re-rolls its Battle-shock test (${t.result})`, 'roll', u.owner);
  u.battleShocked = t.was ?? false;
  t.passed = null; t.rerolled = true;
  rollBattleShock(s, unitId);
  return null;
}

/** The bot's decisions at the end of a phase of the other player (Echo of the Ravenspire …), set by botPlus.ts. */
let phaseEndHook: ((s: GameState, phase: Phase) => void) | null = null;
export const setPhaseEndHook = (h: (s: GameState, phase: Phase) => void) => { phaseEndHook = h; };

export function endPhase(s: GameState) {
  if (s.phase === 'shooting' && s.lastAct?.kind === 'attack' && s.lastAct.turn === s.turn && s.lastAct.phase === s.phase) {
    endUnitShooting(s, unitById(s, s.lastAct.unitId)); // the last unit to shoot kept some weapons back
    if (s.window?.kind === 'stratReaction') s.window.resume = 'endPhase';
    if (s.window) return;
  }
  // "end of any phase" stratagems (HEXWROUGHT REPRISAL): offered once, before the phase's own end
  if (s.phase !== 'deploy' && s.phase !== 'scouts' && s.phase !== 'gameover' && phaseEndReactions(s, 'anyPhaseEnd', [other(s.active), s.active])) return;
  if (s.phase === 'movement' && (phaseEndReactions(s, 'enemyMovementEnd', [other(s.active)]) || offerOpponentMovementEnd(s))) return;
  updateControl(s);
  if (s.phase === 'movement') {
    fireFor(s, 'movementEnd', s.active);
    emit(s, 'movementEnd', { p: s.active });
    updateControl(s);
    // Uphold the Honour of the Emperor (Vow-sworn Crusaders): objectives INFANTRY control now are secured
    for (const u of boardUnits(s, s.active)) {
      if (!unitFlags(s, u).secureAtMovementEnd || !hasKw(u, 'INFANTRY')) continue;
      for (const o of s.objectives) if (o.controller === s.active && assignedObjective(s, u) === o.id && alive(u).some((m) => ptGap(m, o) <= RULES.objectiveMarkerRange + 1e-6)) o.secured = s.active;
    }
  }
  emit(s, 'phaseEnd', { phase: s.phase });
  resolveRevivals(s);
  if (s.window?.kind === 'abilityMove') s.window = null;
  expireTimed(s, 'phaseEnd', s.active);
  if (s.phase === 'command') {
    fireFor(s, 'commandEnd', s.active);
    emit(s, 'commandEnd', { p: s.active });
    // Uphold the Honour of the Emperor (Templar Vows): objectives held now stay yours
    for (const u of boardUnits(s, s.active)) {
      if (!unitFlags(s, u).secureAtCommandEnd || !hasKw(u, 'INFANTRY')) continue;
      for (const o of s.objectives) if (o.controller === s.active && assignedObjective(s, u) === o.id && alive(u).some((m) => ptGap(m, o) <= RULES.objectiveMarkerRange + 1e-6)) o.secured = s.active;
    }
    sagaBoasts(s, 'commandEnd');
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
    // "at the start of your (opponent's) Shooting phase" (Marked by Fate, Treason of Tzeentch …)
    emit(s, 'shootingStart', { p: s.active });
    fireFor(s, 'shootingStart', s.active);
    fireFor(s, 'oppShootingStart', other(s.active));
    openWindow(s, 'endOfMovement');
    if (!s.window) openWindow(s, 'startOfShooting');
    emitReact(s, other(s.active), 'enemyShootingStart', {});
  } else if (s.phase === 'shooting') {
    if (phaseEndReactions(s, 'shootingPhaseEnd', [other(s.active), s.active])) return;
    fireFor(s, 'shootingEnd', 'both');
    s.phase = 'charge';
    fireFor(s, 'chargeStart', s.active);
    fireFor(s, 'oppChargeStart', other(s.active));
    emitReact(s, other(s.active), 'enemyChargePhaseStart', {});
  } else if (s.phase === 'charge') {
    if (phaseEndReactions(s, 'enemyChargePhaseEnd', [other(s.active)])) return;
    miraculousSaviour(s);
    fireFor(s, 'chargeEnd', s.active);
    s.phase = 'fight';
    startFight(s);
    openWindow(s, 'endOfCharge');
    emitReact(s, other(s.active), 'enemyFightStart', {});
  } else if (s.phase === 'fight') {
    if (phaseEndReactions(s, 'fightPhaseEnd', [other(s.active), s.active])) return;
    fireFor(s, 'fightEnd', 'both');
    // Rise to the Challenge: a unit gets to fight once more before the phase ends
    // (only while it is still alive and able to fight: a unit destroyed after Frenzy does not hold the phase open)
    if (s.fight?.forcedNext && s.fight.eligible.includes(s.fight.forcedNext) && fightEligibleNow(s, unitById(s, s.fight.forcedNext))) return;
    if (s.fight) s.fight.forcedNext = null;
    phaseEndHook?.(s, 'fight');
    fireFor(s, 'opponentFightEnd', other(s.active));
    s.fight = null;
    endTurn(s);
  }
  s.units.forEach((u) => { if (u.buffs) u.buffs = u.buffs.filter((b) => b.until !== 'phase'); u.weaponsFired = []; });
}

/** Stratagems used "at the end of the … phase": offered once, before the phase actually ends. True = wait for a prompt. */
function phaseEndReactions(s: GameState, on: ReactOn, players: PlayerId[]): boolean {
  const key = `${s.turn}:${s.phase}:${on}`;
  const done = (s.reactDone ??= []);
  if (done.includes(key)) return false;
  done.push(key);
  if (done.length > 12) done.splice(0, done.length - 12);
  for (const [i, p] of players.entries()) {
    emitReact(s, p, on, {});
    if (s.window) {
      for (const q of players.slice(i + 1)) (s.reactQueue ??= []).push({ player: q, on, ctx: {}, turn: s.turn, phase: s.phase });
      if (s.window.kind === 'stratReaction' || s.window.kind === 'abilityMove') s.window.resume = 'endPhase';
      return true;
    }
  }
  return false;
}

function endTurn(s: GameState) {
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
  sagaBoasts(s, 'turnEnd');
  onTurnEnd(s);
  scoreTiming(s, 'endOfYourTurn');
  for (const p of [0, 1] as PlayerId[]) scorePrimary(s, 'endOfAnyTurn', p);
  scoreSecondaries(s, s.round === lastRound(s) && s.active !== s.firstPlayer);
  // Event Companion: after scoring, in your own turn, Tactical cards may be discarded (once per turn that gains 1CP)
  const P = s.players[s.active];
  if (P.secMode === 'tactical' && P.secActive.length) {
    if (!playsItself(s, s.active)) { s.window = { kind: 'discardCards', player: s.active }; return; }
    const ids = endOfTurnDiscardHook?.(s, s.active) ?? [];
    if (ids.length) discardCards(s, s.active, ids);
  }
  finishTurn(s);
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
  const bonus = (u.buffs.some((b) => b.kind === 'advanceCharge+1') ? 1 : 0) + det.advanceBonus;
  u.advanceRoll = raw + bonus;
  pushFx(s, { kind: 'roll', owner: u.owner, title: `Advance, ${u.name}`, dice: [raw], result: `M + ${u.advanceRoll}"${bonus ? ` (+${bonus})` : ''}${det.advanceSix ? ' (Detachment: 6)' : ''}`, good: u.advanceRoll >= 4 });
  log(s, `${u.name} Advance: rolled ${u.advanceRoll}${det.advanceSix ? ' (Detachment rule: counts as 6)' : ''}`, 'roll', u.owner);
  if (det.advanceSelfMortals && !u.detAdvanceHurt?.startsWith(`${s.turn}:`)) {
    u.detAdvanceHurt = `${s.turn}:advance`;
    const mw = rollExpr(s, det.advanceSelfMortals).total;
    applyMortalWounds(s, u, mw, 'Detachment rule (Advance)');
  }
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

/** Rotate / pivot a unit's models (especially oval bases / vehicles) by angleDelta radians.
 *  Checks that the rotated footprint remains fully on the table, clear of blocking walls and other models. */
export function rotateUnit(s: GameState, unitId: string, angleDelta: number): { ok: boolean; reason?: string } {
  const W = tableW(s), H = tableH(s);
  const u = s.units.find((x) => x.id === unitId);
  if (!u || !onBoard(u)) return { ok: false, reason: 'Unit is not on the battlefield' };
  const others = s.units.filter((x) => onBoard(x) && x.id !== u.id).flatMap(alive);
  const models = alive(u);

  for (const m of models) {
    const curRot = m.rot ?? 0;
    const newRot = ((curRot + angleDelta) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    const turned = { ...bodyAt(m, m), rot: newRot };
    if (!onTable(turned, W, H)) return { ok: false, reason: 'Rotation would push unit off the battlefield' };
    if (endSpotBlocked(s, turned, turned)) return { ok: false, reason: 'Rotation would clip inside terrain walls' };
    if (others.some((o) => gap(turned, o) < -0.02)) return { ok: false, reason: 'Rotation would overlap another model' };
  }

  for (const m of models) {
    const curRot = m.rot ?? 0;
    m.rot = ((curRot + angleDelta) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  }
  return { ok: true };
}

/** Turn a unit's long bases in place while it is being moved or set up: the facing applies wherever the move ends
 *  (the end-of-move checks test it there) and the move keeps it. `keep` false when undoing a turn on Cancel. */
export function turnUnit(s: GameState, unitId: string, delta: number, keep = true) {
  const u = s.units.find((x) => x.id === unitId);
  if (!u) return;
  for (const m of alive(u)) if (m.hl) { m.rot = (m.rot ?? 0) + delta; if (keep) m.keepRot = true; else delete m.keepRot; }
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
  if (['normal', 'advance', 'fallback'].includes(kind)) s.lastAct = { unitId: u.id, owner: u.owner, kind: 'move', turn: s.turn, phase: s.phase, targets: [], lost: [], halved: [] };
  const reactAfterMove = ['normal', 'advance', 'fallback'].includes(kind) && u.owner === s.active && s.phase === 'movement';
  if (kind === 'extra' && u.extraMove?.asMove) u.move = 'normal';
  if (kind === 'extra' || kind === 'surge') u.extraMove = undefined;
  if (kind === 'scout') u.scoutDone = true;
  u.maxMoved = Math.max(u.maxMoved, maxMoved);
  if (kind === 'fallback' && (u.battleShocked || forced.length)) {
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
    sabotageCheck(s, u);
    emit(s, 'unitMoved', { u });
  }
  emit(s, 'moveEnded', { u });
  // stratagems: "just after an enemy unit ends a Normal, Advance or Fall Back move" (Squad Tactics …)
  if (reactAfterMove && onBoard(u)) emitReact(s, other(u.owner), 'enemyMoved', { unitId: u.id });
  delete u.assignedObjective;
  if (kind === 'extra' || kind === 'surge') offerDone(s, u.id); // last: the phase that waited for this move goes on
}

/** A Deadly Prize: an enemy unit ending a move on a Sabotaged objective rolls a D6, on 2+ it suffers D3 mortal wounds. */
function sabotageCheck(s: GameState, u: UnitState) {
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
    if (o.sabotaged === undefined || o.sabotaged === null || o.sabotaged === u.owner || o.controller !== o.sabotaged) continue;
    if (!alive(u).some((m) => ptGap(m, o) <= RULES.objectiveMarkerRange + 1e-6)) continue;
    const r = d6(s);
    const mw = r >= 2 ? rollExpr(s, 'D3').total : 0;
    log(s, `A Deadly Prize: ${u.name} ended a move on the sabotaged objective — rolled ${r}${mw ? ` → ${mw} mortal wounds` : ''}`, 'roll', o.sabotaged);
    if (mw) applyMortalWounds(s, u, mw, 'A Deadly Prize');
  }
}

/** A unit is selected to make a Normal / Advance / Fall Back move: rules that happen at that moment
 *  (Transfixing Gaze's Leadership test, Stasis Bomb's slowed roll). Returns false if it must Remain Stationary instead,
 *  or while the other player is asked about a stratagem (`s.window`): begin the move again after the answer. */
export function beginMove(s: GameState, u: UnitState, kind: 'normal' | 'advance' | 'fallback'): boolean {
  if (kind === 'fallback' && u.owner === s.active && (u.used ??= {}).fallBack !== String(s.turn)) {
    u.used.fallBack = String(s.turn);
    s.lastAct = { unitId: u.id, owner: u.owner, kind: 'move', turn: s.turn, phase: s.phase, targets: [], lost: [], halved: [] };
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
  pushFx(s, { kind: 'place', unitId: u.id, owner: u.owner });
  const fl = unitFlags(s, u);
  const closerReserves = (fl.deepStrikeRange && fl.deepStrikeRange < 8.9) || (fl.ingressRange && fl.ingressRange < 8.9) || fl.deepStrikeInFlow;
  if (closerReserves && closest < (RULES.reserves.enemyDistance - 0.05)) u.noChargeTurn = s.turn;
  log(s, `${u.name} arrives (${how === 'deepStrike' ? 'Deep Strike' : 'Ingress'})${closerReserves && closest < (RULES.reserves.enemyDistance - 0.05) ? ' within 9" of the enemy → cannot charge this turn' : ''}`, 'info', u.owner);
  if (u.owner === s.active && s.phase === 'movement') {
    s.lastAct = { unitId: u.id, owner: u.owner, kind: 'move', turn: s.turn, phase: s.phase, targets: [], lost: [], halved: [] };
    offerReactions(s, 'enemyMovedNear', u, { move: 'ingress' });
    emit(s, 'unitMoved', { u });
    emitReact(s, other(u.owner), 'enemyArrived', { unitId: u.id });
  }
  fire(s, 'arrived', [u]);
  emit(s, 'arrived', { u });
  if (unitHasAbility(u, 'Drop Pod Assault') || unitHasAbility(u, 'Aerial Seeding')) dropPodAssault(s, u);
  if (u.homer && s.active !== u.owner) { log(s, `Teleport Homer: ${u.name} arrives at the token (token removed)`, 'info', u.owner); u.homer = undefined; }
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

// ---------- army rules: Oath of Moment / Waaagh! ----------

export const hasArmyRule = (s: GameState, p: PlayerId, name: string) => s.players[p].armyRules.some((r) => r.name === name);
/** The rule that has the player pick one enemy unit in their Command phase (kept in `oathTarget`): Oath of Moment, or the
 *  Chaos Space Marines' focus of hatred (Veterans of the Long War) / Vendetta target (Renegade Warband). */
export function markRuleName(s: GameState, p: PlayerId): string | null {
  if (hasArmyRule(s, p, 'Oath of Moment')) return 'Oath of Moment';
  const r = activeRules(s, p);
  return r.includes('Veterans of the Long War') ? 'Focus of Hatred' : r.includes('Renegade Warband') ? 'Vendetta' : null;
}
export const markRuleLabel = (s: GameState, p: PlayerId) => markRuleName(s, p)?.split(' ')[0].toUpperCase() ?? 'MARK';
export const unitHasAbility = (u: UnitState, name: string) => u.abilities.some((a) => a.name === name) || u.enhancements.some((e) => e.name === name);
export const isRiledUp = (s: GameState, u: UnitState) => isRiled(s, u);

export function setOathTarget(s: GameState, p: PlayerId, targetId: string) {
  s.players[p].oathTarget = targetId;
  log(s, `${markRuleName(s, p) ?? 'Oath of Moment'}: ${unitById(s, targetId).name}`, 'info', p);
}

/** Master of Battle: the second enemy unit that becomes the Oath of Moment target if the first one is destroyed. */
export function setOathBackup(s: GameState, p: PlayerId, targetId: string) {
  s.players[p].oathBackup = targetId;
  log(s, `Master of Battle: backup target ${unitById(s, targetId).name}`, 'info', p);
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
  if (u.noChargeTurn === s.turn) return 'Arrived closer to the enemy than normal (Meteoric Descent): cannot charge this turn';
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
  return { near, bonus: (u.buffs.some((b) => b.kind === 'advanceCharge+1') ? 1 : 0) + rollMods(s, u).chargeBonus - (fly && !u.core.hover ? RULES.flyTakeToSkiesPenalty : 0) };
}

export function declareCharge(s: GameState, u: UnitState, fly = false, cap?: number) {
  u.declaredCharge = true;
  u.chargeFly = fly;
  s.lastAct = { unitId: u.id, owner: u.owner, kind: 'charge', turn: s.turn, phase: s.phase, targets: [], lost: [], halved: [] };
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
  if (u.buffs.some((b) => b.kind === 'advanceCharge+1')) total += 1;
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

/** Miraculous Saviour (the Sanguinor, once per battle): at the end of the opponent's Charge phase it drops in, engaged
 *  with the unit that charged and is worth the most. */
function miraculousSaviour(s: GameState) {
  const p = other(s.active);
  if (s.round <= 1) return;
  for (const u of s.units.filter((x) => x.owner === p && (unitHasAbility(x, 'Miraculous Savior') || unitHasAbility(x, 'Miraculous Saviour')) && (x.status === 'reserves' || (onBoard(x) && !isEngaged(s, x))))) {
    if ((u.onceUsed ??= []).includes('Miraculous Saviour')) continue;
    const chargers = boardUnits(s, s.active).filter((e) => e.chargedTurn === s.turn)
      .sort((a, b) => b.pts * alive(b).length / Math.max(1, b.startingStrength) - a.pts * alive(a).length / Math.max(1, a.startingStrength));
    const m = alive(u)[0];
    if (!m || !chargers.length) continue;
    for (const e of chargers) {
      let pos: Map<string, Pt> | null = null;
      for (const n of alive(e)) {
        for (let k = 0; k < 12 && !pos; k++) {
          const q = new Map([[m.id, contactAt(m, n, (k / 12) * Math.PI * 2, 0.4)]]);
          const errors: string[] = [], bad = new Set<string>();
          endChecks(s, u, q, errors, bad);
          if (!errors.length) pos = q;
        }
        if (pos) break;
      }
      if (!pos) continue;
      u.onceUsed.push('Miraculous Saviour');
      placeUnit(s, u, pos);
      u.move = 'ingress';
      pushFx(s, { kind: 'place', unitId: u.id, owner: u.owner });
      log(s, `Miraculous Saviour: ${u.name} is set up engaged with ${e.name}`, 'info', p);
      break;
    }
  }
}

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
    const only = unitFlags(s, u).onlyTargetMarked;
    if (only && (u.move === 'advance' || u.move === 'fallback') && !(e.timed ?? []).some((t) => t.mark === only && t.by === u.owner)) return false;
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

export function crushingImpact(s: GameState, u: UnitState, targetId: string): number[] {
  const why = canUseStratagem(s, u.owner, 'crushing-impact', u);
  if (why) { log(s, `Crushing Impact: ${why}`, 'info', u.owner); return []; }
  spendStratagem(s, u.owner, 'crushing-impact', u);
  const t = unitById(s, targetId);
  const m = alive(u).find((x) => modelEngagedWith(x, t)) ?? alive(u)[0];
  const rolls = rollN(s, m.profile.T);
  const hits = Math.min(6, rolls.filter((r) => r >= 5).length);
  const self = rolls.filter((r) => r === 1).length;
  log(s, `Crushing Impact: ${m.profile.T}D6 [${rolls.join(' ')}] → enemy ${hits} MW, own unit ${self} MW`, 'roll', u.owner);
  if (hits) applyMortalWounds(s, t, hits, 'Crushing Impact');
  if (self) applyMortalWounds(s, u, self, 'Crushing Impact');
  return rolls;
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
  for (const u of boardUnits(s)) {
    const mod = unitFlags(s, u).fightStartShock;
    if (mod === null) continue;
    for (const e of engagedEnemies(s, u)) shockTest(s, e, mod, `${u.name}`);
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

export const isFightsFirst = (s: GameState, u: UnitState) => !unitFlags(s, u).noFightsFirst && (u.chargedTurn === s.turn || !!u.core.fightsFirst || u.foughtFirstUntilTurn === s.turn || u.buffs.some((b) => b.kind === 'fightsFirst') || unitFlags(s, u).fightsFirst);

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

export function overwatchCandidates(s: GameState, p: PlayerId): UnitState[] {
  const targets = overwatchTargets(s, p);
  return !targets.length ? [] : boardUnits(s, p).filter((u) => !canUseStratagem(s, p, 'fire-overwatch', u) && !isEngaged(s, u) && !hasKw(u, 'TITANIC') && !unitFlags(s, u).noOverwatch
    && alive(u).some((m) => m.weapons.some((w) => !isMelee(w.profiles[0])))
    && targets.some((e) => unitDistance(u, e) <= RULES.snapShooting.range && alive(u).some((m) => unitVisibleTo(s, m, e))));
}

export function heroicCandidates(s: GameState, p: PlayerId): UnitState[] {
  return boardUnits(s, p).filter((u) => !canUseStratagem(s, p, 'heroic-intervention', u) && !isEngaged(s, u) && (!hasKw(u, 'VEHICLE') || hasKw(u, 'CHARACTER') || hasKw(u, 'WALKER'))
    && boardUnits(s, other(p)).some((e) => unitDistance(u, e) <= RULES.charge.declareRange));
}

/** Which Heroic Intervention a unit should use: Leap to Defend (1CP) when an enemy unit that just charged is in
 *  reach, else Into the Fray (2CP) when any enemy is within 6"; null when neither applies. */
/** Every mode this unit can use now (the player chooses): Leap to Defend 1CP, Into the Fray 2CP. */
export function heroicModes(s: GameState, p: PlayerId, u: UnitState): ('leap' | 'fray')[] {
  const foes = boardUnits(s, other(p));
  const out: ('leap' | 'fray')[] = [];
  if (foes.some((e) => e.chargedTurn === s.turn && unitDistance(u, e) <= RULES.charge.declareRange)) out.push('leap');
  if (!canUseStratagem(s, p, 'heroic-intervention', u, 2) && foes.some((e) => unitDistance(u, e) <= 6)) out.push('fray');
  return out;
}

export function heroicMode(s: GameState, p: PlayerId, u: UnitState): 'leap' | 'fray' | null {
  const foes = boardUnits(s, other(p));
  if (foes.some((e) => e.chargedTurn === s.turn && unitDistance(u, e) <= RULES.charge.declareRange)) return 'leap';
  if (!canUseStratagem(s, p, 'heroic-intervention', u, 2) && foes.some((e) => unitDistance(u, e) <= 6)) return 'fray';
  return null;
}

export function counteroffensiveCandidates(s: GameState, p: PlayerId): UnitState[] {
  // 15.12: only in the Fight step of the opponent's Fight phase (so never by the player whose turn it is)
  if (!s.fight || s.fight.step !== 'fight' || p === s.active) return [];
  return boardUnits(s, p).filter((u) => fightEligibleNow(s, u) && !canUseStratagem(s, p, 'counteroffensive', u));
}

export function smokescreenCandidates(s: GameState, p: PlayerId): UnitState[] {
  return boardUnits(s, p).filter((u) => hasKw(u, 'SMOKE') && !canUseStratagem(s, p, 'smokescreen', u));
}

export function rapidIngressCandidates(s: GameState, p: PlayerId): UnitState[] {
  // abilities such as Deff from the Shadows arrive at the end of the opponent's Movement phase for free
  const free = s.units.filter((u) => u.owner === p && u.status === 'reserves' && !u.move && unitFlags(s, u).oppMoveIngress && s.round >= arrivalRound(s, u));
  if (s.round < 2) return free;
  // units in Cult Ambush cannot be targeted with Rapid Ingress (MFM v1.7)
  return [...new Set([...s.units.filter((u) => u.owner === p && u.status === 'reserves' && !hasKw(u, 'AIRCRAFT') && !u.cultAmbush && !canUseStratagem(s, p, 'rapid-ingress', u)), ...free])];
}

function openWindow(s: GameState, at: 'endOfMovement' | 'startOfShooting' | 'endOfCharge') {
  const opp = other(s.active);
  if (at === 'endOfMovement') {
    // windows at the end of the opponent's movement phase; phase already set to shooting, keep it as "movement" for stratagem bookkeeping
    if (overwatchCandidates(s, opp).length) s.window = { kind: 'fireOverwatch', player: opp };
    else if (rapidIngressCandidates(s, opp).length) s.window = { kind: 'rapidIngress', player: opp };
  } else if (at === 'startOfShooting') {
    if (smokescreenCandidates(s, opp).length) s.window = { kind: 'smokescreen', player: opp };
  } else if (at === 'endOfCharge') {
    if (heroicCandidates(s, opp).length) s.window = { kind: 'heroicIntervention', player: opp };
  }
}

export function closeWindow(s: GameState) {
  const w = s.window;
  s.window = null;
  if (!w) return;
  if (w.kind === 'stratReaction') { afterReaction(s, w.resume); return; }
  if (w.kind === 'fireOverwatch' && rapidIngressCandidates(s, w.player).length) { s.window = { kind: 'rapidIngress', player: w.player }; return; }
  if (w.kind === 'fireOverwatch' || w.kind === 'rapidIngress') openWindow(s, 'startOfShooting');
  afterReaction(s);
}

/** A unit used the stratagem the question is about: ask on while another unit still may ("that use does not prevent any uses of that stratagem on other units"). */
export function questionUsed(s: GameState) {
  const w = s.window, again = w?.kind === 'fireOverwatch' ? overwatchCandidates : w?.kind === 'smokescreen' ? smokescreenCandidates : null;
  if (!w || !again?.(s, w.player).length) closeWindow(s);
}

/** A prompt was answered: show the next waiting stratagem question, else carry on with what was paused. */
export function afterReaction(s: GameState, resume?: 'endPhase') {
  if (s.window) return;
  const due = s.reactQueue ?? [];
  s.reactQueue = []; // (what cannot be asked yet, because an attack is open, goes back in it)
  while (due.length) {
    const q = due.shift()!;
    if (q.turn !== s.turn || q.phase !== s.phase) continue;
    if (q.on !== 'counteroffensive') emitReact(s, q.player, q.on as ReactOn, q.ctx);
    else if (!s.fight?.forcedNext) openCounteroffensive(s, other(q.player));
    const w = s.window as GameState['window'];
    if (w) {
      if (resume && (w.kind === 'stratReaction' || w.kind === 'abilityMove')) w.resume = resume;
      s.reactQueue.push(...due);
      return;
    }
  }
  if (resume === 'endPhase') endPhase(s);
}
setGoOn(afterReaction);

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
  log(s, `${s.players[winner].name} won the roll-off and chose to be the Defender`, 'info', winner);
  return null;
}

export function openCounteroffensive(s: GameState, attackerOwner: PlayerId) {
  const p = other(attackerOwner);
  if (s.fight?.step !== 'fight' || !counteroffensiveCandidates(s, p).length) return;
  if (s.window) (s.reactQueue ??= []).push({ player: p, on: 'counteroffensive', ctx: {}, turn: s.turn, phase: s.phase });
  else s.window = { kind: 'counteroffensive', player: p };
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
  if (table) return table.level.get(o.id) ?? [0, 0];
  const polys = objectivePolys(s, o);
  const lv: [number, number] = [0, 0];
  for (const u of boardUnits(s)) {
    const on = alive(u).filter((m) => modelTouchesObjective(m, o, polys));
    if (!on.length || assignedObjective(s, u) !== o.id) continue;
    for (const m of on) lv[u.owner] += modelOc(s, u, m);
  }
  return lv;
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
      if (theirs > mine) { if (!live) { o.secured = null; o.sabotaged = null; } } else c = o.secured;
    }
    o.controller = c;
    if (!live && o.warded != null && c === other(o.warded)) o.warded = null;
  }
}

export function scoreTiming(s: GameState, timing: 'endOfYourCommandPhase' | 'endOfYourTurn' | 'endOfBattle', player: PlayerId = s.active) {
  scorePrimary(s, timing, player);
}

/** Find a legal spot for a whole unit (used by "auto place" during deployment / ingress). */
export function findPlacement(s: GameState, u: UnitState, how: 'deploy' | 'ingress' | 'deepStrike' | 'infiltrate', near?: Pt, accept?: (pos: Map<string, Pt>) => boolean): Map<string, Pt> | null {
  const W = tableW(s), H = tableH(s);
  const zone = how === 'deploy' ? zoneOf(s, u.owner) : null;
  const cands: Pt[] = [];
  // a fine grid: the full checks are capped below, and a coarser one misses the few legal spots near a Teleport Homer
  for (let y = 1; y < H; y += 1.5) for (let x = 1; x < W; x += 1.5) cands.push({ x, y });
  const enemyZone = zoneOf(s, other(u.owner));
  const ec = polyCentroid(enemyZone);
  const ref = near ?? (zone ? ec : polyCentroid(zoneOf(s, u.owner)));
  cands.sort((a, b) => dist(a, ref) - dist(b, ref));
  const up = s.players[u.owner].role === 'defender';
  // arriving: spots whose centre is already too close to an enemy model are skipped before the full check (the
  // formation is built around its centre, so that model would break the distance anyway)
  const keep = how === 'deploy' ? 0 : Math.min(u.homer ? 8 : 99, how === 'deepStrike' ? unitFlags(s, u).deepStrikeRange : RULES.reserves.enemyDistance);
  const foes = keep ? boardUnits(s, other(u.owner)).flatMap(alive) : [];
  const r0 = Math.min(...alive(u).map((m) => m.r));
  const earlyNoEnemyZone = how !== 'deploy' && s.round < RULES.reserves.noEnemyZoneBeforeRound
    && !s.units.some((f) => f.owner === u.owner && (f.timed ?? []).some((t) => t.mark === 'mastersOfTheVoid'));
  let tested = 0;
  // a lone model is cheap to check, so a Titan or a Knight gets a wider search than a big squad
  const maxTests = how === 'deepStrike' ? 60 : alive(u).length === 1 ? 600 : how === 'ingress' ? 300 : 150;
  // a long hull that doesn't fit one way (a Warlord Titan in a 12" deep zone) may fit turned a quarter
  const hulls = alive(u).filter((m) => m.hull || m.hl); // hulls and oval bases (bikes, cavalry)
  const rot0 = hulls.map((m) => m.rot ?? 0);
  // as they face now, then square to the table both ways (a facing left from moving is often at an odd angle, and a
  // row along a table edge needs the long side along it)
  const turns: (number | null)[] = hulls.length ? [null, 0, Math.PI / 2] : [null];
  for (const c of cands) {
    if (zone && !circleTouchesPoly(c, 0, zone)) continue;
    if (keep && foes.some((n) => dist(c, n) - n.r - r0 <= keep)) continue;
    // Strategic Reserves: a spot further than 6" from every edge can never be legal (the edge rows are tried below)
    if (how === 'ingress' && Math.min(c.x, c.y, W - c.x, H - c.y) > RULES.reserves.edgeDistance) continue;
    // …and before round 3 nor can a spot in the enemy deployment zone (a near miss is still left to the full check)
    if (earlyNoEnemyZone && pointInPoly(c, enemyZone)) continue;
    // the cap bounds the costly full checks only: cheap rejections above must not use it up
    if (tested++ > maxTests) break;
    // a unit arriving from Strategic Reserves has to fit within 6" of an edge: try it in long rows along the edge too
    // (three bikes on long bases already spread too deep in the usual formation)
    for (const turn of turns) {
      hulls.forEach((m, i) => { m.rot = turn === null ? rot0[i] : turn; });
      // built after the facing is set: the spacing follows each base's extent as it now faces
      const tries = how === 'ingress' && alive(u).length > 1 ? [formationAt(u, c, up), wideFormation(s, u, c, true), wideFormation(s, u, c, false)] : [formationAt(u, c, up)];
      for (const pos of tries) if (validatePlacement(s, u, pos, how).ok && (!accept || accept(pos))) return pos;
    }
  }
  hulls.forEach((m, i) => { m.rot = rot0[i]; });
  return null;
}

/** A tight block no deeper than 6" (as few rows as fit), centred on `c`, its rows along x (or along y): for setting up
 *  a big unit within 6" of a board edge. */
export function wideFormation(s: GameState, u: UnitState, c: Pt, alongX: boolean): Map<string, Pt> {
  const W = tableW(s), H = tableH(s);
  const ms = [...alive(u)].sort((a, b) => Number(b.isCharacter) - Number(a.isCharacter));
  // each base's real extent along the row and across it, as it faces now (a bike lying along the edge is narrow
  // across); round bases are staggered half a base along, so the rows sit closer
  const box = ms.map((m) => bodyBox(bodyAt(m, { x: 0, y: 0 })));
  const ex = Math.max(...box.map((k) => k.x1 - k.x0)), ey = Math.max(...box.map((k) => k.y1 - k.y0));
  const along = alongX ? ex : ey, across = alongX ? ey : ex;
  const round = !ms.some((m) => m.hl);
  const step = along + 0.05, rowStep = round ? step * 0.87 : across + 0.05;
  const r = across / 2;
  const rowsMax = Math.max(1, Math.floor((6 - 2 * r - 0.1) / rowStep) + 1);
  const perRow = Math.ceil(ms.length / rowsMax);
  const rows = Math.ceil(ms.length / perRow);
  // flush against the nearest edge across the rows
  const hd = ((rows - 1) / 2) * rowStep + r + 0.05;
  c = alongX ? { x: c.x, y: c.y < H / 2 ? hd : H - hd } : { x: c.x < W / 2 ? hd : W - hd, y: c.y };
  const out = new Map<string, Pt>();
  ms.forEach((m, i) => {
    const row = Math.floor(i / perRow), col = i % perRow;
    const inRow = Math.min(perRow, ms.length - row * perRow);
    const a = (col - (inRow - 1) / 2 + (round ? (row % 2 ? 0.25 : -0.25) : 0)) * step, b = (row - (rows - 1) / 2) * rowStep;
    out.set(m.id, alongX ? { x: c.x + a, y: c.y + b } : { x: c.x + b, y: c.y + a });
  });
  return out;
}

// ---------- secondary missions (Chapter Approved 2026-27) ----------

function shuffle<T>(s: GameState, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(nextRandom(s) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function drawSecondaries(s: GameState, p: PlayerId, n: number) {
  drawUpTo(s, p, Math.max(n, s.players[p].secActive.length + n));
}

export function chooseFixedSecondaries(s: GameState, p: PlayerId, ids: string[]) {
  // only real mission cards, each once: a bad id from a save or a screen is dropped, not stored
  ids = [...new Set(ids)].filter((x) => MISSIONS.secondaries.some((c) => c.id === x));
  s.players[p].secActive = ids.slice(0, 2);
  log(s, `${s.players[p].name} selects Fixed Missions: ${ids.map((x) => secondaryById(x).name).join(', ')}`, 'info', p);
}

/** Manual override: claim VP from an active secondary when the automatic check cannot see it. */
export function claimSecondary(s: GameState, p: PlayerId, id: string, vp: number): number {
  return bankSecondary(s, p, id, vp);
}

let endOfTurnDiscardHook: ((s: GameState, p: PlayerId) => string[]) | null = null;
/** The bot picks which Tactical cards to discard at the end of its own turn. */
export const setEndOfTurnDiscardHook = (h: (s: GameState, p: PlayerId) => string[]) => { endOfTurnDiscardHook = h; };

/** Tactical, end of your own turn after scoring (Event Companion): discard one or more active cards; doing so gains 1CP (once, not per card). */
export function discardCards(s: GameState, p: PlayerId, ids: string[]): string | null {
  const P = s.players[p];
  if (s.active !== p) return 'Cards can only be discarded at the end of your own turn';
  const cards = [...new Set(ids)].filter((id) => P.secActive.includes(id));
  if (!cards.length) return null;
  P.secActive = P.secActive.filter((x) => !cards.includes(x));
  const got = gainCp(s, p, 1);
  log(s, `${P.name} discards ${cards.map((id) => secondaryById(id).name).join(', ')}${got ? ' → +1CP' : ''}`, 'cp', p);
  return null;
}

/** The discard window of a person at the end of their turn was answered: the turn ends. */
export function answerDiscard(s: GameState, ids: string[]): string | null {
  const w = s.window;
  if (w?.kind !== 'discardCards') return 'No card question is open';
  const err = discardCards(s, w.player, ids);
  if (err) return err;
  s.window = null;
  finishTurn(s);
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
  drawSecondaries(s, p, 1);
  return null;
}

// ---------- transports ----------

const modelKws = (u: UnitState, m: ModelState) => [...m.keywords, ...u.factionKeywords, m.source];
const modelSpace = (t: TransportInfo, u: UnitState, m: ModelState) => {
  const killTeam = u.abilities.some((a) => a.name === 'Kill Team');
  const kws = modelKws(u, m).filter((k) => !killTeam || k.toUpperCase() !== 'GRAVIS');
  const space = transportFit(t, kws).space || 1;
  return killTeam && m.name === 'Gravis Veteran' ? Math.max(2, space) : space;
};

/** Transport space a unit takes (Downtrodden: every 2 Gretchin take the space of 1 model). */
function unitSpace(t: TransportInfo, u: UnitState) {
  if (t.unitCapacity) return 1;
  const ms = alive(u);
  if (!u.abilities.some((a) => a.name === 'Downtrodden')) return ms.reduce((b, m) => b + modelSpace(t, u, m), 0);
  const grots = ms.filter((m) => /gretchin/i.test(m.name)).length;
  return Math.ceil(grots / 2) + ms.filter((m) => !/gretchin/i.test(m.name)).reduce((b, m) => b + modelSpace(t, u, m), 0);
}

/** The pool (Manta: infantry, vehicles, Battlesuits) a unit rides in: that of its first model. */
const poolOf = (t: TransportInfo, u: UnitState) => { const m = alive(u)[0]; return m ? transportFit(t, modelKws(u, m)).pool ?? 0 : 0; };

export function transportSpaceUsed(s: GameState, t: UnitState, pool?: number) {
  return s.units.filter((u) => u.embarkedIn === t.id && u.status === 'embarked' && (pool === undefined || poolOf(t.transport!, u) === pool)).reduce((a, u) => a + unitSpace(t.transport!, u), 0);
}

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
  const pool = poolOf(T, u);
  const capacity = (T.pools?.[pool] ?? T).capacity;
  const used = transportSpaceUsed(s, t, T.pools ? pool : undefined);
  if (used + need > capacity) return `Not enough room (${used}+${need}/${capacity})`;
  return null;
}

/** Embark during deployment (Declare Battle Formations) or after a normal/advance/fall-back move (18.02). */
export function embarkUnit(s: GameState, u: UnitState, t: UnitState, duringDeploy = false, byRule = false): string | null {
  const why = canEmbarkIn(s, u, t);
  if (why) return why;
  if (!duringDeploy && !byRule) {
    if (unitFlags(s, t).noEmbark) return 'Cannot embark in this transport once the battle has begun';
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

function canSetUpUnengagedNow(s: GameState, u: UnitState, t: UnitState): boolean {
  const range = Math.max(3, unitFlags(s, t).disembarkRange);
  for (const tm of alive(t)) {
    for (let ring = 0; ring < 4; ring++) {
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const pos = formationAt(u, { x: tm.x + Math.cos(ang) * (tm.r + 1.2 + ring), y: tm.y + Math.sin(ang) * (tm.r + 1.2 + ring) });
        const errs: string[] = [];
        endChecks(s, u, pos, errs, new Set());
        const within = alive(u).every((m) => { const p = pos.get(m.id)!; return alive(t).some((x) => ptGap(x, p) + reachOf(m) <= range + 0.02); });
        if (!errs.length && within && !engagedAt(s, u, pos).length) return true;
      }
    }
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
  if (isEngaged(s, t)) return u && canSetUpUnengaged(s, u, t) ? 'tactical' : 'combat';
  if (t.move === 'normal' || t.move === 'ingress') return 'rapid';
  return 'tactical';
}

export function validateDisembark(s: GameState, u: UnitState, t: UnitState, pos: Map<string, Pt>): MoveCheck {
  const mode = disembarkMode(s, t, u);
  const errors: string[] = [];
  const bad = new Set<string>();
  if (!mode) return { ok: false, errors: ['The transport Advanced / Fell Back: no disembarking this phase'], bad: [] };
  const range = Math.max(mode === 'combat' ? 6 : 3, unitFlags(s, t).disembarkRange); // SECURE POSITIONS: within 6"
  endChecks(s, u, pos, errors, bad);
  // Aggressive Disembarkation: within the set-up distance is enough, not wholly within
  const loose = unitFlags(s, u).looseDisembark;
  for (const m of alive(u)) {
    const p = pos.get(m.id) ?? m;
    const tm = alive(t).reduce((a, b) => (dist(p, a) <= dist(p, b) ? a : b));
    if ((loose ? gap(tm, bodyAt(m, p)) : ptGap(tm, p) + reachOf(m)) > range + 0.02) { errors.push(loose ? `Must be set up within ${range}" of the transport` : `Must be set up wholly within ${range}" of the transport`); bad.add(m.id); }
  }
  if (mode !== 'combat' && engagedAt(s, u, pos).length) errors.push('Disembarking units must be set up unengaged');
  return { ok: !errors.length, errors: [...new Set(errors)], bad: [...bad] };
}

export function disembarkUnit(s: GameState, u: UnitState, t: UnitState, pos: Map<string, Pt>): MoveCheck {
  const chk = validateDisembark(s, u, t, pos);
  if (!chk.ok) return chk;
  const mode = disembarkMode(s, t, u)!;
  const label = disembarkLabel(s, t, u)!;
  if (mode === 'combat') {
    const { fails } = hazardTest(s, u, alive(u).length, 'Combat Disembark');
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
  log(s, `${u.name} disembarks (${assault ? 'Assault: can still charge' : label} Disembark)`, 'info', u.owner);
  arrivalShock(s, u);
  unleashWrathHook?.(s, u);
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
    const { fails } = hazardTest(s, u, alive(u).length, 'Emergency Disembark', -t.abilities.reduce((n, a) => n + (abilityRule(t, a)?.effects ?? []).reduce((k, e) => k + (e.escapeHazard ?? 0), 0), 0), false); // in the middle of an attack: no window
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
        profile: { name: 'Sir Hekhtur', M: 6, T: 3, Sv: 4, InSv: null, W: 3, Ld: 5, OC: 1, base: { w: 25, h: 25, text: '25mm' } },
        weapons: [
          {
            name: "Hekhtur's pistol",
            profiles: [{ name: "Hekhtur's pistol", range: 12, A: '1', skill: 2, S: 5, AP: -1, D: '2', abilities: ['pistol'] }],
          },
          {
            name: 'Close combat weapon',
            profiles: [{ name: 'Close combat weapon', range: 'Melee', A: '2', skill: 2, S: 3, AP: 0, D: '1', abilities: [] }],
          },
        ],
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
  s.units.push(hekhtur);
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
      }
    }
  }
  if (Array.isArray(s.players)) {
    for (const p of s.players) {
      if (!p) continue;
      if (!p.secActive || !Array.isArray(p.secActive)) p.secActive = [];
      if (!p.secDeck || !Array.isArray(p.secDeck)) p.secDeck = [];
      if (!p.mission) p.mission = emptyMission();
      else {
        p.mission.trapped ??= [];
        p.mission.decoyed ??= [];
        p.mission.consecrated ??= [];
        p.mission.triangulated ??= [];
        p.mission.condemned ??= [];
        p.mission.consecrationUnits ??= [];
        p.mission.surveilled ??= [];
        p.mission.done ??= [];
      }
      if (!p.sec) p.sec = { guards: [], cleansed: [], plundered: [] };
      else {
        p.sec.guards ??= [];
        p.sec.cleansed ??= [];
        p.sec.plundered ??= [];
      }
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

/** Somewhere near the transport to put a unit (`range` from its hull), as close to `towards` as possible. */
export function placeNear(s: GameState, u: UnitState, t: UnitState, range: number, towards: Pt | null, ok: (pos: Map<string, Pt>) => boolean): Map<string, Pt> | null {
  const c = alive(t)[0];
  if (!c) return null;
  let best: { pos: Map<string, Pt>; d: number } | null = null;
  for (let ring = 0; ring <= 4; ring++) {
    const r = c.r + 1 + ring * (range / 4);
    for (let a = 0; a < 16; a++) {
      const ang = (a / 24) * Math.PI * 2;
      const pos = formationAt(u, { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r });
      if (!ok(pos)) continue;
      const mid = [...pos.values()].reduce((q, p2) => ({ x: q.x + p2.x / pos.size, y: q.y + p2.y / pos.size }), { x: 0, y: 0 });
      const d = towards ? dist(mid, towards) : ring;
      if (!best || d < best.d) best = { pos, d };
    }
  }
  return best?.pos ?? null;
}


export function shootNow(s: GameState, u: UnitState, target: UnitState, label: string, mode: 'normal' | 'snap' = 'normal', skipWeapons?: string[]) {
  if (!onBoard(u) || !onBoard(target)) return;
  const r = buildShootPools(s, u.id, target.id, { mode, skipWeapons });
  if (r.error || !r.pools.length) { log(s, `${label}: ${u.name} cannot shoot ${target.name} (${r.error ?? 'no weapon in range'})`, 'info', u.owner); return; }
  const fired = [...u.weaponsFired];
  log(s, `${label}: ${u.name} shoots ${target.name}`, 'info', u.owner);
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
  let best: { pos: Map<string, Pt>; d: number } | null = null;
  for (let ring = 0; ring <= 4; ring++) for (let a = 0; a < 16; a++) {
    const r = c.r + 1 + (ring * Math.max(0, range - 2)) / 4, ang = (a / 24) * Math.PI * 2;
    const pos = formationAt(u, { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r });
    const errors: string[] = [];
    endChecks(s, u, pos, errors, new Set());
    if (errors.length || engagedAt(s, u, pos).length) continue;
    if (![...pos.entries()].every(([id, p]) => { const m = u.models.find((x) => x.id === id)!; return alive(anchor).some((n) => ptGap(n, p) + reachOf(m) <= range + 0.02); })) continue;
    const mid = [...pos.values()][0];
    const d = towards ? dist(mid, towards) : ring;
    if (!best || d < best.d) best = { pos, d };
  }
  if (!best) return false;
  for (const m of alive(u)) { const p = best.pos.get(m.id); if (p) { m.x = p.x; m.y = p.y; } }
  u.status = 'board'; u.setUpTurn = s.turn; u.move = 'ingress';
  return true;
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
