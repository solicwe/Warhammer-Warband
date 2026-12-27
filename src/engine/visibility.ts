// Line of sight on a 2D board (06.01, 13.07-13.11).
// Terrain areas with light/dense features are obscuring; dense walls are Solid at ground level.
import { RULES } from './config';
import { baseDist, bodyBox, bodyTouchesPoly, bodyWhollyInPoly, pointInPoly, pointSegDist } from './geometry';
import { seesAll, sightLine } from './sight';
import { alive, everyModelKw } from './state';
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


// Line-of-sight checks are evaluated model-to-model (13.10): a model standing in an
// obscuring terrain feature sees out of it and can be seen into it; a model outside behind
// the terrain feature remains obscured even if other models in its unit are inside.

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

/** Is the model in this terrain area, so the area doesn't hide what's beyond it (13.10)?
 *  A model stands in an area if its centre is inside, or (for large models / vehicles or models substantially on the plate)
 *  its base touches the plate. Also, if two terrain pieces form parts of the same ruin (connected by a bridge or sharing an
 *  objective feature), standing in one part allows seeing out through the feature without the sister piece obscuring it. */
function modelInPiece(m: ModelState, t: TerrainPiece): boolean {
  if (pointInPoly(m, t.poly)) return true;
  const b = boxOf(t);
  if (m.x < b.x0 - m.r || m.x > b.x1 + m.r || m.y < b.y0 - m.r || m.y > b.y1 + m.r) return false;
  const isLarge = m.r >= 1.0 || (m.keywords && ['VEHICLE', 'MONSTER', 'WALKER'].some((k) => m.keywords.includes(k)));
  if (!bodyTouchesPoly(m, 0, t.poly)) return false;
  if (isLarge) return true;
  return polyDist(m, t.poly) <= m.r * 0.5;
}

const joinedByList = new WeakMap<TerrainPiece[], Map<TerrainPiece, TerrainPiece[]>>();
/** The pieces that make one ruin with each piece: they all but touch, or stand round the same objective. */
function joinedTo(s: GameState, t: TerrainPiece): TerrainPiece[] {
  let map = joinedByList.get(s.terrain);
  if (!map) {
    const pairs = bridgesOf(s).map((b) => b.of);
    map = new Map(s.terrain.map((x) => [x, s.terrain.filter((y) => y !== x && ((!!x.objectiveId && x.objectiveId === y.objectiveId) || pairs.some((p) => p.includes(x) && p.includes(y))))]));
    joinedByList.set(s.terrain, map);
  }
  return map.get(t) ?? [];
}

const placeCache = new WeakMap<ModelState, { terrain: TerrainPiece[]; x: number; y: number; rot?: number; areas: Set<TerrainPiece> }>();
/** The obscuring areas a model is within, each with the pieces joined to it. */
function areasOf(s: GameState, m: ModelState): Set<TerrainPiece> {
  const c = placeCache.get(m);
  if (c && c.terrain === s.terrain && c.x === m.x && c.y === m.y && c.rot === m.rot) return c.areas;
  const areas = new Set<TerrainPiece>();
  for (const t of s.terrain) if (t.category !== 'exposed' && modelInPiece(m, t)) { areas.add(t); joinedTo(s, t).forEach((x) => areas.add(x)); }
  for (const b of bridgesOf(s)) if (bodyTouchesPoly(m, 0, b.poly)) b.of.forEach((x) => areas.add(x));
  placeCache.set(m, { terrain: s.terrain, x: m.x, y: m.y, rot: m.rot, areas });
  return areas;
}

/** What is in the way between two models: the solid walls, and the obscuring areas neither of them is within (13.10). The
 *  observing side counts with its whole unit (docs/05-tech-debt.md, R10); a solid block hides whatever is not wholly in it. */
function inTheWay(s: GameState, a: ModelState, b: ModelState, denseOnly = false): [Seg[], Pt[][]] {
  const A = bodyBox(a), B = bodyBox(b), x0 = Math.min(A.x0, B.x0), y0 = Math.min(A.y0, B.y0), x1 = Math.max(A.x1, B.x1), y1 = Math.max(A.y1, B.y1);
  const near = (q: Box) => q.x1 >= x0 && q.x0 <= x1 && q.y1 >= y0 && q.y0 <= y1;
  const mates = s.units.find((u) => u.models.some((m) => m.id === a.id))?.models.filter((m) => !m.dead) ?? [];
  const within = [a, b, ...mates].map((m) => areasOf(s, m)), out: Pt[][] = [];
  const hides = (t: TerrainPiece) => !within.some((x) => x.has(t));
  for (const t of s.terrain) {
    if (t.category === 'exposed' || (denseOnly && t.category !== 'dense') || !near(boxOf(t))) continue;
    if (hides(t)) out.push(t.poly);
    if (t.box && !(bodyWhollyInPoly(a, t.box) && bodyWhollyInPoly(b, t.box))) out.push(t.box);
  }
  for (const x of bridgesOf(s)) if ((x.dense || !denseOnly) && near(x.box) && x.of.every(hides)) out.push(x.poly);
  return [wallsOf(s), out];
}

/** An area that hides what is beyond it from some models, but not from whoever stands in one of `within` (numbers in the same list). */
export interface HidingArea { poly: Pt[]; within: number[] }
/** What stands between these models and the ground around them, as in `inTheWay`: walls, solid blocks, the areas that hide. */
export function screensAround(s: GameState, from: ModelState[]): { walls: Seg[]; blocks: Pt[][]; areas: HidingArea[] } {
  const own = new Set(from.flatMap((m) => [...areasOf(s, m)]));
  const pieces = s.terrain.filter((t) => t.category !== 'exposed' && !own.has(t)), bridges = bridgesOf(s).filter((b) => !b.of.some((t) => own.has(t)));
  const list = [...pieces.map((t) => ({ poly: t.poly, of: [t] })), ...bridges];
  const seenFrom = (t: TerrainPiece) => [t, ...joinedTo(s, t)].map((x) => pieces.indexOf(x)).concat(bridges.map((b, i) => (b.of.includes(t) ? pieces.length + i : -1)));
  return {
    walls: wallsOf(s), blocks: s.terrain.flatMap((t) => (t.category !== 'exposed' && t.box ? [t.box] : [])),
    areas: list.map((a) => ({ poly: a.poly, within: [...new Set(a.of.flatMap(seenFrom))].filter((i) => i >= 0) })),
  };
}

/** Is there a line of sight, whatever the rules about Hidden and Lone Operative say? */
export const hasLos = (s: GameState, a: ModelState, b: ModelState): boolean => !!sightLine(a, b, ...inTheWay(s, a, b));

/** Every part of `b` that faces `a` is visible (06.01). */
export const fullyVisible = (s: GameState, a: ModelState, b: ModelState, denseOnly = false): boolean => seesAll(a, b, ...inTheWay(s, a, b, denseOnly));

function shotRecently(s: GameState, u: UnitState) {
  // If unit has an unshot effect active (e.g. Space Marine Phobos Shadow Masters, Suppressed Weapons),
  // those ranged attacks do not prevent it from being hidden.
  if (u.shotTurn <= -99) return false;

  return (
    u.shotTurn >= s.turn - 1 ||
    (u.weaponsFired && u.weaponsFired.length > 0) ||
    Boolean(u.selectedToShoot) ||
    Boolean(u.hasFiredThisTurn)
  );
}

/** Hidden (13.09): INFANTRY/BEASTS/SWARM in a light/dense terrain area, no ranged attacks this or the previous turn. */
export function isHidden(s: GameState, u: UnitState, m: ModelState): boolean {
  if (!['INFANTRY', 'BEAST', 'BEASTS', 'SWARM'].some((k) => m.keywords.includes(k))) return false;
  if (hooks.cannotBeHidden?.(s, u)) return false;
  if (shotRecently(s, u)) return false;
  return s.terrain.some((t) => t.category !== 'exposed' && bodyTouchesPoly(m, 0, t.poly));
}

/** How near an enemy must come to see a hidden unit, before what depends on the two models. */
export const hiddenBeyond = (s: GameState, u: UnitState): number => RULES.hidden.detectionRange + (hooks.detection?.(s, u) ?? 0);

export function detectionRange(s: GameState, observer: ModelState, u: UnitState, m: ModelState): number {
  let range = hiddenBeyond(s, u) + (hooks.spotting?.(s, observer, u) ?? 0);
  if (!fullyVisible(s, observer, m, true)) range -= RULES.hidden.goneToGroundReduction; // gone to ground
  return range;
}

/** Check if unit is an "Infantry Beast" */
export function isInfantryBeastUnit(u: UnitState): boolean {
  const typeStr = (u as any).type;
  if (typeof typeStr === 'string' && (typeStr.toLowerCase().includes('infantry') || typeStr.toLowerCase().includes('beast'))) {
    return true;
  }
  const allKw = [...u.keywords, ...u.models.flatMap((m) => m.keywords)].map((k) => (typeof k === 'string' ? k.toUpperCase() : String((k as any)?.name || (k as any)?.id || '').toUpperCase()));
  return allKw.includes('INFANTRY') || allKw.includes('BEAST') || allKw.includes('BEASTS') || allKw.includes('SWARM');
}

/** Check if "Infantry Beast" 15" Lone Operative stealth rule is active:
 * IF Unit.type === "Infantry Beast" AND Unit.hasFiredThisTurn === false AND Unit.isWhollyWithinTerrain === true
 * Effect: Dynamically calculate 15" Lone Operative range without mutating u.keywords permanently.
 */
export function isInfantryBeastLoneOpActive(s: GameState, u: UnitState): boolean {
  const strip = () => {
    if ((u as any)._transientLoneOp) {
      const idx = u.keywords.indexOf('Lone Operative');
      if (idx !== -1) u.keywords.splice(idx, 1);
      (u as any)._transientLoneOp = false;
    }
  };
  if (!isInfantryBeastUnit(u)) { strip(); return false; }
  // Unit.hasFiredThisTurn === false
  const hasFired = u.hasFiredThisTurn === true || u.shotTurn === s.turn || (u.weaponsFired && u.weaponsFired.length > 0);
  if (hasFired) { strip(); return false; }
  // Unit.isWhollyWithinTerrain === true
  const ms = alive(u);
  if (!ms.length) { strip(); return false; }
  const whollyIn = ms.every((m) =>
    s.terrain.some((t) => t.category !== 'exposed' && bodyWhollyInPoly(m, t.poly))
  );
  if (!whollyIn) { strip(); return false; }

  if (!u.keywords.includes('Lone Operative')) {
    u.keywords.push('Lone Operative');
    (u as any)._transientLoneOp = true;
  }
  return true;
}

/** Returns the effective Lone Operative range in inches (15" or 12"), or null if unit does not have Lone Operative active. */
export function getUnitLoneOpRange(s: GameState, u: UnitState): number | null {
  if (isInfantryBeastLoneOpActive(s, u)) return 15;
  // If attached to a bodyguard squad (sources > 1), Lone Operative is suppressed under 10th rules
  if (u.sources && u.sources.length > 1) return null;
  if (u.core?.loneOperative !== undefined) return u.core.loneOperative;
  const hasKw = u.keywords.some((k) => k.toLowerCase() === 'lone operative') ||
    u.models.some((m) => m.keywords.some((k) => k.toLowerCase() === 'lone operative')) ||
    (u.abilities ?? []).some((a) => a.name.toLowerCase() === 'lone operative');
  if (hasKw || hooks.loneOperative?.(s, u)) {
    return 12;
  }
  return null;
}

/** Can `observer` see model `m` of unit `u`, applying Hidden, Lone Operative, and Infantry Beast 15" rule. */
export function modelVisible(s: GameState, observer: ModelState, u: UnitState, m: ModelState, ignoreLoneOperative = false): boolean {
  if (!ignoreLoneOperative) {
    const loRange = getUnitLoneOpRange(s, u);
    if (loRange !== null) {
      const d = baseDist(observer, m);
      if (d > loRange) return false;
    }
  }
  if (isHidden(s, u, m)) {
    const dRange = detectionRange(s, observer, u, m);
    if (baseDist(observer, m) > dRange) return false;
  }
  return hasLos(s, observer, m);
}

export function unitVisibleTo(s: GameState, observer: ModelState, u: UnitState): boolean {
  return alive(u).some((m) => modelVisible(s, observer, u, m));
}

export const unitIsInfantryLike = (u: UnitState) =>
  isInfantryBeastUnit(u) || everyModelKw(u, ['INFANTRY', 'BEASTS', 'SWARM']);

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
const takesCover = (s: GameState, u: UnitState, m: ModelState) => areasOf(s, m).size > 0
  && (m.keywords?.length ? ['INFANTRY', 'BEAST', 'BEASTS', 'SWARM'].some((k) => m.keywords.includes(k)) : unitIsInfantryLike(u));
/** Has the unit cover wherever an attack comes from, where it stands (Stealth aside)? */
export const coveredAllRound = (s: GameState, u: UnitState): boolean => smokes(u) || u.buffs.some((b) => b.kind === 'cover') || alive(u).every((m) => takesCover(s, u, m));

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
  const res = alive(target).every((m) => takesCover(s, target, m) || !fullyVisible(s, attacker, m));

  if (cacheKey) coverUnitPairCache.set(cacheKey, res);
  return res;
}
