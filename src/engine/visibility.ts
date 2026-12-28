// Line of sight on a 2D board (06.01, 13.07-13.11).
// Terrain areas with light/dense features are obscuring; dense walls are Solid at ground level.
import { RULES } from './config';
import { baseDist, bodyBox, bodyTouchesPoly, bodyWhollyInPoly, pointInPoly, pointSegDist } from './geometry';
import { seesAll, sightLine } from './sight';
import { alive } from './state';
import type { GameState, ModelState, Pt, Seg, TerrainPiece, UnitState } from './types';

/** Rules from abilities that change visibility (registered by effects.ts so this module stays dependency-free). */
export interface VisibilityHooks {
  loneOperative?: (s: GameState, u: UnitState) => boolean;
  detection?: (s: GameState, u: UnitState) => number;
  /** extra detection range the observing model brings (Servants of Change: MUTANT units shooting) */
  spotting?: (s: GameState, observer: ModelState, u: UnitState) => number;
  cannotBeHidden?: (s: GameState, u: UnitState) => boolean;
}
let hooks: VisibilityHooks = {};
export const setVisibilityHooks = (h: VisibilityHooks) => { hooks = h; };

interface Box { x0: number; y0: number; x1: number; y1: number }
const boxes = new WeakMap<TerrainPiece, Box>();
function boxOf(t: TerrainPiece): Box {
  if (t.bounds) return t.bounds;
  let b = boxes.get(t);
  if (!b) {
    const pts = [...t.poly, ...t.walls.flatMap((w) => [w.a, w.b])];
    b = { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) };
    boxes.set(t, b);
  }
  return b;
}

export const coverUnitPairCache = new Map<string, boolean>();
let losCachePhaseTag = '';

export function checkPhaseCache(s: GameState) {
  const currentTag = `${s.turn}:${s.phase}`;
  if (losCachePhaseTag !== currentTag) {
    coverUnitPairCache.clear();
    losCachePhaseTag = currentTag;
  }
}

/** Where a unit's living models are: part of a cache key, so a move or a casualty never reuses an old answer. */
export function unitSig(u: UnitState) {
  let x = 0, y = 0, n = 0;
  for (const m of u.models) if (!m.dead) { x += m.x; y += m.y; n++; }
  return `${n}:${x.toFixed(2)}:${y.toFixed(2)}`;
}

export function clearLosCache() {
  coverUnitPairCache.clear();
  losCachePhaseTag = '';
}

/** Two terrain areas whose footprints all but touch (a hairline left between them where the layout was traced):
 *  the crack between them is closed, so no line of sight slips through a corner the two pieces share. */
interface Bridge { poly: Pt[]; box: Box; of: [TerrainPiece, TerrainPiece]; dense: boolean }
const BRIDGE_GAP = 0.6;
const bridgeCache = new Map<string, Bridge[]>();
function polyDist(p: Pt, poly: Pt[]): number {
  if (pointInPoly(p, poly)) return 0;
  return Math.min(...poly.map((q, i) => pointSegDist(p, { a: q, b: poly[(i + 1) % poly.length] })));
}
function edgePoints(poly: Pt[], step = 0.25): Pt[] {
  const out: Pt[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  });
  return out;
}
function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Pt[] = [], up: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}
const bridgeByList = new WeakMap<TerrainPiece[], Bridge[]>();
function bridgesOf(s: GameState): Bridge[] {
  const hit = bridgeByList.get(s.terrain);
  if (hit) return hit;
  const key = s.terrain.map((t) => `${t.id}:${t.category}:${t.poly[0]?.x},${t.poly[0]?.y}`).join('|');
  let out = bridgeCache.get(key);
  if (out) { bridgeByList.set(s.terrain, out); return out; }
  out = [];
  const obs = s.terrain.filter((t) => t.category !== 'exposed');
  for (let i = 0; i < obs.length; i++) for (let j = i + 1; j < obs.length; j++) {
    const A = obs[i], B = obs[j], qa = boxOf(A), qb = boxOf(B);
    if (qa.x0 > qb.x1 + BRIDGE_GAP || qb.x0 > qa.x1 + BRIDGE_GAP || qa.y0 > qb.y1 + BRIDGE_GAP || qb.y0 > qa.y1 + BRIDGE_GAP) continue;
    const near = [...edgePoints(A.poly).filter((p) => polyDist(p, B.poly) <= BRIDGE_GAP), ...edgePoints(B.poly).filter((p) => polyDist(p, A.poly) <= BRIDGE_GAP)];
    // pieces that overlap need no bridge; a real gap (one sees between them) is wider than BRIDGE_GAP
    if (near.length < 3 || near.some((p) => pointInPoly(p, A.poly) && pointInPoly(p, B.poly))) continue;
    const poly = hull(near);
    if (poly.length >= 3) out.push({ poly, of: [A, B], dense: A.category === 'dense' && B.category === 'dense',
      box: { x0: Math.min(...poly.map((p) => p.x)), y0: Math.min(...poly.map((p) => p.y)), x1: Math.max(...poly.map((p) => p.x)), y1: Math.max(...poly.map((p) => p.y)) } });
  }
  if (bridgeCache.size > 50) bridgeCache.clear();
  bridgeCache.set(key, out);
  bridgeByList.set(s.terrain, out);
  return out;
}

const wallsByList = new WeakMap<TerrainPiece[], Seg[]>();
/** The walls of dense terrain: solid at ground level (13.11). */
function wallsOf(s: GameState): Seg[] {
  let w = wallsByList.get(s.terrain);
  if (!w) wallsByList.set(s.terrain, (w = s.terrain.flatMap((t) => (t.category === 'dense' ? t.walls : []))));
  return w;
}

const meet = (p: Box, q: Box) => p.x1 >= q.x0 && p.x0 <= q.x1 && p.y1 >= q.y0 && p.y0 <= q.y1;

const joinedByList = new WeakMap<TerrainPiece[], Map<TerrainPiece, TerrainPiece[]>>();
const overlap = (x: TerrainPiece, y: TerrainPiece) => meet(boxOf(x), boxOf(y)) && (x.poly.some((p) => pointInPoly(p, y.poly)) || y.poly.some((p) => pointInPoly(p, x.poly)));
/** The pieces that make one ruin with each piece: they touch or all but touch, or stand round the same objective. */
function joinedTo(s: GameState, t: TerrainPiece): TerrainPiece[] {
  let map = joinedByList.get(s.terrain);
  if (!map) {
    const pairs = bridgesOf(s).map((b) => b.of), one = (x: TerrainPiece, y: TerrainPiece) => (!!x.objectiveId && x.objectiveId === y.objectiveId)
      || (x.category !== 'exposed' && y.category !== 'exposed' && overlap(x, y)) || pairs.some((p) => p.includes(x) && p.includes(y));
    map = new Map(s.terrain.map((x) => [x, s.terrain.filter((y) => y !== x && one(x, y))]));
    joinedByList.set(s.terrain, map);
  }
  return map.get(t) ?? [];
}

const placeCache = new WeakMap<ModelState, { terrain: TerrainPiece[]; x: number; y: number; rot?: number; areas: Set<TerrainPiece> }>();
/** The obscuring areas a model is within, which is any part of its base (01.04.01), each with the pieces joined to it. */
function areasOf(s: GameState, m: ModelState): Set<TerrainPiece> {
  const c = placeCache.get(m);
  if (c && c.terrain === s.terrain && c.x === m.x && c.y === m.y && c.rot === m.rot) return c.areas;
  const areas = new Set<TerrainPiece>(), box = bodyBox(m);
  for (const t of s.terrain) if (t.category !== 'exposed' && meet(box, boxOf(t)) && bodyTouchesPoly(m, 0, t.poly)) { areas.add(t); joinedTo(s, t).forEach((x) => areas.add(x)); }
  for (const b of bridgesOf(s)) if (bodyTouchesPoly(m, 0, b.poly)) b.of.forEach((x) => areas.add(x));
  placeCache.set(m, { terrain: s.terrain, x: m.x, y: m.y, rot: m.rot, areas });
  return areas;
}

/** High above the ruins: walls do not stand between an AIRCRAFT and anyone (owner, 28 Dec 2026). */
const aloft = (m: ModelState) => !!m.keywords?.includes('AIRCRAFT');

/** What is in the way between two models: the solid walls, and the obscuring areas neither of the two is within (13.10), wherever the rest
 *  of their units stand. A solid block hides whatever is not wholly in it. */
function inTheWay(s: GameState, a: ModelState, b: ModelState, denseOnly = false): [Seg[], Pt[][]] {
  const A = bodyBox(a), B = bodyBox(b), all = { x0: Math.min(A.x0, B.x0), y0: Math.min(A.y0, B.y0), x1: Math.max(A.x1, B.x1), y1: Math.max(A.y1, B.y1) };
  const inA = areasOf(s, a), inB = areasOf(s, b), over = aloft(a) || aloft(b), out: Pt[][] = [];
  const hides = (t: TerrainPiece) => !inA.has(t) && !inB.has(t);
  for (const t of s.terrain) {
    if (t.category === 'exposed' || (denseOnly && t.category !== 'dense') || !meet(all, boxOf(t))) continue;
    if (hides(t)) out.push(t.poly);
    if (t.box && !over && !(bodyWhollyInPoly(a, t.box) && bodyWhollyInPoly(b, t.box))) out.push(t.box);
  }
  for (const x of bridgesOf(s)) if ((x.dense || !denseOnly) && meet(all, x.box) && x.of.every(hides)) out.push(x.poly);
  return [over ? [] : wallsOf(s), out];
}

/** An area that hides what is beyond it from some models, but not from whoever stands in one of `within` (numbers in the same list). */
export interface HidingArea { poly: Pt[]; within: number[] }
/** What stands between a model and the ground around it, as in `inTheWay`: walls, solid blocks, the areas that hide. */
export function screensAround(s: GameState, m: ModelState): { walls: Seg[]; blocks: Pt[][]; areas: HidingArea[] } {
  const own = areasOf(s, m), over = aloft(m);
  const pieces = s.terrain.filter((t) => t.category !== 'exposed' && !own.has(t)), bridges = bridgesOf(s).filter((b) => !b.of.some((t) => own.has(t)));
  const list = [...pieces.map((t) => ({ poly: t.poly, of: [t] })), ...bridges];
  const seenFrom = (t: TerrainPiece) => [t, ...joinedTo(s, t)].map((x) => pieces.indexOf(x)).concat(bridges.map((b, i) => (b.of.includes(t) ? pieces.length + i : -1)));
  return {
    walls: over ? [] : wallsOf(s), blocks: over ? [] : s.terrain.flatMap((t) => (t.category !== 'exposed' && t.box ? [t.box] : [])),
    areas: list.map((a) => ({ poly: a.poly, within: [...new Set(a.of.flatMap(seenFrom))].filter((i) => i >= 0) })),
  };
}

/** Is there a line of sight, whatever the rules about Hidden and Lone Operative say? */
export const hasLos = (s: GameState, a: ModelState, b: ModelState): boolean => !!sightLine(a, b, ...inTheWay(s, a, b));

/** Every part of `b` that faces `a` is visible (06.01). */
export const fullyVisible = (s: GameState, a: ModelState, b: ModelState, denseOnly = false): boolean => seesAll(a, b, ...inTheWay(s, a, b, denseOnly));

const onFoot = (m: ModelState) => ['INFANTRY', 'BEAST', 'BEASTS', 'SWARM'].some((k) => m.keywords.includes(k));

/** Hidden (13.09): INFANTRY/BEASTS/SWARM within a light or dense terrain area, whose unit made no ranged attacks this turn or the turn before
 *  (an ability that lets it shoot and stay hidden sets `shotTurn` back). */
export const isHidden = (s: GameState, u: UnitState, m: ModelState): boolean =>
  onFoot(m) && !(u.shotTurn >= s.turn - 1) && areasOf(s, m).size > 0 && !hooks.cannotBeHidden?.(s, u);

/** How near an enemy must come to see a hidden unit, before what depends on the two models. */
export const hiddenBeyond = (s: GameState, u: UnitState): number => RULES.hidden.detectionRange + (hooks.detection?.(s, u) ?? 0);
const foundWithin = (s: GameState, observer: ModelState, u: UnitState) => hiddenBeyond(s, u) + (hooks.spotting?.(s, observer, u) ?? 0);

/** The same with them: less when dense terrain covers part of it, which is Gone to Ground (13.11.01). */
export const detectionRange = (s: GameState, observer: ModelState, u: UnitState, m: ModelState): number =>
  foundWithin(s, observer, u) - (fullyVisible(s, observer, m, true) ? 0 : RULES.hidden.goneToGroundReduction);

/** From how near a unit with Lone Operative can be seen (24.24); null for the others, and while it is part of an attached unit. */
export function getUnitLoneOpRange(s: GameState, u: UnitState): number | null {
  if (u.sources && u.sources.length > 1) return null;
  if (u.core?.loneOperative !== undefined) return u.core.loneOperative;
  const named = (k: string) => k.toLowerCase() === 'lone operative';
  return u.keywords.some(named) || u.models.some((m) => m.keywords.some(named)) || (u.abilities ?? []).some((a) => named(a.name)) || hooks.loneOperative?.(s, u) ? 12 : null;
}

/** Is the observer near enough for a model that Lone Operative or Hidden keeps out of sight? Beyond that it is not visible, and no target for
 *  [INDIRECT FIRE] either (24.24 says so of Lone Operative; of Hidden the owner does, 28 Dec 2026). */
export function nearEnough(s: GameState, observer: ModelState, u: UnitState, m: ModelState, ignoreLoneOperative = false): boolean {
  const lone = ignoreLoneOperative ? null : getUnitLoneOpRange(s, u);
  if (lone !== null && !alive(u).some((x) => baseDist(observer, x) <= lone)) return false;
  if (!isHidden(s, u, m)) return true;
  const d = baseDist(observer, m);
  return d <= foundWithin(s, observer, u) && d <= detectionRange(s, observer, u, m); // the first is the quick one
}

/** Can `observer` see model `m` of unit `u`: near enough, and a line of sight. */
export const modelVisible = (s: GameState, observer: ModelState, u: UnitState, m: ModelState, ignoreLoneOperative = false): boolean =>
  nearEnough(s, observer, u, m, ignoreLoneOperative) && hasLos(s, observer, m);

export function unitVisibleTo(s: GameState, observer: ModelState, u: UnitState): boolean {
  return alive(u).some((m) => modelVisible(s, observer, u, m));
}

let screenHook: ((s: GameState, screen: UnitState, target: UnitState) => boolean) | null = null;
export const setScreenHook = (h: typeof screenHook) => { screenHook = h; };

const smokes = (u: UnitState) => u.buffs.some((b) => b.kind === 'smoke');
/** One of its bases stands on the line between two points (the box first: this is asked for every pair of models). */
const between = (u: UnitState, a: Pt, b: Pt) => u.models.some((n) => !n.dead && n.x + n.r >= Math.min(a.x, b.x) && n.x - n.r <= Math.max(a.x, b.x)
  && n.y + n.r >= Math.min(a.y, b.y) && n.y - n.r <= Math.max(a.y, b.y) && pointSegDist(n, { a, b }) <= n.r);
/** Unit x hides part of the target and gives it cover: Smokescreen (15.10) or a rule of its own. A line between two centres through
 *  one of its bases counts as "not fully visible"; a model sees through its own unit and the target's (06.01). */
const screens = (s: GameState, attacker: ModelState, target: UnitState, x: UnitState) => x.status === 'board' && x.id !== target.id
  && target.models.some((m) => !m.dead && between(x, attacker, m)) && !x.models.some((m) => m.id === attacker.id) && (smokes(x) || !!screenHook?.(s, x, target));

/** Benefit of cover (13.08) against attacks from one attacking model. */
export const hasCover = (s: GameState, attacker: ModelState, target: UnitState): boolean =>
  target.core.stealth || smokes(target) || target.buffs.some((b) => b.kind === 'cover') || behindTerrain(s, attacker, target) || s.units.some((x) => screens(s, attacker, target, x));

/** An INFANTRY/BEASTS/SWARM model within a terrain area, which has cover from every side. */
const takesCover = (s: GameState, m: ModelState) => onFoot(m) && areasOf(s, m).size > 0;
/** Has the unit cover wherever an attack comes from, where it stands (Stealth aside)? */
export const coveredAllRound = (s: GameState, u: UnitState): boolean => smokes(u) || u.buffs.some((b) => b.kind === 'cover') || alive(u).every((m) => takesCover(s, m));

/** An INFANTRY/BEASTS/SWARM model within a terrain area always has it (owner, 21 Nov 2026: as the 11th edition text, row R9
 * of docs/05-tech-debt.md withdrawn); any model has it when terrain keeps it from being fully visible. */
function behindTerrain(s: GameState, attacker: ModelState, target: UnitState): boolean {
  let cacheKey: string | null = null;
  if (s.phase === 'shooting') {
    checkPhaseCache(s);
    cacheKey = `${attacker.id}@${attacker.x.toFixed(2)},${attacker.y.toFixed(2)}->${target.id}:${unitSig(target)}`;
    const cached = coverUnitPairCache.get(cacheKey);
    if (cached !== undefined) return cached;
  }

  // 13.08: the unit has cover only if every one of its models qualifies:
  // (a) an INFANTRY/BEASTS/SWARM model within a terrain area (wherever the attacker stands), or
  // (b) a model not fully visible to the attacking model because of terrain in between (walls, obscuring areas
  //     neither of them is within)
  const res = alive(target).every((m) => takesCover(s, m) || !fullyVisible(s, attacker, m));

  if (cacheKey) coverUnitPairCache.set(cacheKey, res);
  return res;
}
