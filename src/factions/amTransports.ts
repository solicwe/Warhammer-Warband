// Astra Militarum transports that act at the end of the opponent's Movement phase: Mount Up! (Stormlord: one INFANTRY
// unit wholly within 6" gets in) and Airborne Insertion (Valkyrie: the units inside can get out), as the bot plays them (a
// person is asked): a unit near the enemy and off the objectives gets in, passengers get out when enemies are close enough
// to fight or the battle is past its midpoint.
import { baseDist, dist, polyCentroid } from '../engine/geometry';
import { alive, boardUnits, hasKw, isEngaged, log, other, playsItself, unitDistance } from '../engine/state';
import { canEmbarkIn, disembarkSpots, disembarkUnit, embarkUnit, embarkedIn, shootNow } from '../engine/game';
import { buildShootPools, expectedDamage } from '../engine/attack';
import { runActions } from '../rules-engine/activations';
import type { GameState, PlayerId, UnitState } from '../engine/types';

const has = (u: UnitState, name: string) => u.abilities.some((a) => a.name === name);
const nearObjective = (s: GameState, u: UnitState) => s.objectives.some((o) => alive(u).some((m) => Math.hypot(m.x - o.x, m.y - o.y) <= 3 + m.r));
const foeWithin = (s: GameState, u: UnitState, r: number) => boardUnits(s, other(u.owner)).some((e) => unitDistance(u, e) <= r);

export function amOppMovementEnd(s: GameState, p: PlayerId) {
  counterstrategist(s, p);
  if (!playsItself(s, p)) return;
  for (const t of boardUnits(s, p)) {
    if (has(t, 'Mount Up!') && !embarkedIn(s, t).length && !isEngaged(s, t)) {
      const u = boardUnits(s, p).find((x) => x.id !== t.id && hasKw(x, 'INFANTRY') && !hasKw(x, 'ARTILLERY') && !isEngaged(s, x)
        && alive(x).every((m) => alive(t).some((n) => baseDist(m, n) <= 6 + 1e-6)) && !canEmbarkIn(s, x, t)
        && !nearObjective(s, x) && (foeWithin(s, x, 9) || alive(x).length * 2 <= x.startingStrength));
      if (u && !embarkUnit(s, u, t, false, true)) log(s, `Mount Up!: ${u.name} embarks within ${t.name}`, 'info', p);
    }
    if (has(t, 'Airborne Insertion') && (foeWithin(s, t, 15) || s.round >= 3)) {
      for (const u of embarkedIn(s, t)) letOut(s, u, t, 'Airborne Insertion');
    }
  }
}

/** Counterstrategist (Yarrick, MFM v1.7): when an enemy unit ends a move within 8" of his unengaged unit, his unit
 *  snap-shoots it (hits on 6s only) or, when no snap shot is worth it, surges D6" at it. (The D3+3" normal move option is
 *  left to a person: the bot does not use it.) */
function counterstrategist(s: GameState, p: PlayerId) {
  for (const y of boardUnits(s, p).filter((x) => has(x, 'Counterstrategist') && !isEngaged(s, x))) {
    const foes = boardUnits(s, other(p)).filter((e) => unitDistance(y, e) <= 8 + 1e-6 && (e.move !== 'stationary' || e.setUpTurn === s.turn));
    let best: { e: UnitState; v: number } | null = null;
    for (const e of foes) {
      const r = buildShootPools(s, y.id, e.id, { mode: 'snap' });
      const v = r.error ? 0 : r.pools.reduce((a, q) => a + expectedDamage(s, q, e).models, 0);
      if (v > (best?.v ?? 0)) best = { e, v };
    }
    if (best && best.v >= 0.3) { shootNow(s, y, best.e, 'Counterstrategist', 'snap'); continue; }
    if (!y.extraMove && foes.some((e) => unitDistance(y, e) <= 9)) runActions(s, 'Counterstrategist', y, [{ on: 'self', surge: 'D6' }], null);
  }
}

/** "This unit can shoot with its X now" (Servo-sentry): at the enemy unit those weapons hurt most. */
export function shootWith(s: GameState, u: UnitState, weapon: string, label: string) {
  const w = weapon.toLowerCase();
  const skip = [...new Set(alive(u).flatMap((m) => m.weapons.map((x) => x.name)))].filter((n) => !n.toLowerCase().includes(w));
  let best: { e: UnitState; v: number } | null = null;
  for (const e of boardUnits(s, other(u.owner))) {
    const r = buildShootPools(s, u.id, e.id, { mode: 'normal', skipWeapons: skip });
    const v = r.error ? 0 : r.pools.reduce((a, q) => a + expectedDamage(s, q, e).models, 0) * (e.pts / Math.max(1, e.startingStrength));
    if (v > (best?.v ?? 0)) best = { e, v };
  }
  if (best) shootNow(s, u, best.e, label, 'normal', skip);
}

/** `u` gets out of `t` on the side of the closest objective. */
function letOut(s: GameState, u: UnitState, t: UnitState, label: string): boolean {
  const at = alive(t)[0], goal = [...s.objectives].sort((a, b) => dist(a, at) - dist(b, at))[0] ?? at;
  const [pos] = disembarkSpots(s, u, t).map((q) => ({ q, d: dist(polyCentroid([...q.values()]), goal) })).sort((a, b) => a.d - b.d);
  if (!pos || !disembarkUnit(s, u, t, pos.q).ok) return false;
  log(s, `${label}: ${u.name} disembarks from ${t.name}`, 'info', t.owner);
  return true;
}

/** SECURE POSITIONS, Airborne Insertion: the next unit inside gets out. */
export function disembarkOne(s: GameState, t: UnitState, label: string) {
  const u = embarkedIn(s, t)[0];
  if (u && alive(t).length && letOut(s, u, t, label)) u.cantCharge = true;
}

/** VENGEANCE FLARE: a friendly unit of these keywords within 6" of `u` shoots `enemy` now. */
export function shootFrom(s: GameState, u: UnitState, enemy: UnitState, kws: string, label: string) {
  const ks = kws.split('|');
  const x = boardUnits(s, u.owner).find((f) => f.id !== u.id && ks.some((k) => f.keywords.includes(k)) && unitDistance(f, u) <= 6 + 1e-6 && !isEngaged(s, f));
  if (x) shootNow(s, x, enemy, label);
}

