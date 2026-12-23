// Astra Militarum transports that act at the end of the opponent's Movement phase: Mount Up! (Stormlord: one INFANTRY
// unit wholly within 6" gets in) and Airborne Insertion (Valkyrie: the units inside can get out), as the bot plays them (a
// person is asked): a unit near the enemy and off the objectives gets in, passengers get out when enemies are close enough
// to fight or the battle is past its midpoint.
import { baseDist, dist, polyCentroid } from '../engine/geometry';
import { on } from '../engine/events';
import { askPick, onPick } from '../engine/picks';
import { alive, boardUnits, hasKw, isEngaged, log, other, playsItself, unitById, unitDistance } from '../engine/state';
import { canEmbarkIn, disembarkSpots, disembarkUnit, embarkUnit, embarkedIn, shootNow } from '../engine/game';
import { buildShootPools, expectedDamage } from '../engine/attack';
import { runActions } from '../rules-engine/activations';
import type { GameState, PlayerId, UnitState } from '../engine/types';

const has = (u: UnitState, name: string) => u.abilities.some((a) => a.name === name);
const nearObjective = (s: GameState, u: UnitState) => s.objectives.some((o) => alive(u).some((m) => Math.hypot(m.x - o.x, m.y - o.y) <= 3 + m.r));
const foeWithin = (s: GameState, u: UnitState, r: number) => boardUnits(s, other(u.owner)).some((e) => unitDistance(u, e) <= r);

export function amOppMovementEnd(s: GameState, p: PlayerId) {
  if (!playsItself(s, p)) return;
  for (const y of boardUnits(s, p).filter((x) => has(x, 'Counterstrategist'))) {
    const foes = boardUnits(s, other(p)).filter((e) => e.move !== 'stationary' || e.setUpTurn === s.turn).sort((a, b) => snapWorth(s, y, b) - snapWorth(s, y, a));
    if (foes[0]) counterstrategist(s, y, foes[0]);
  }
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

/** Models of `e` a snap shot of `u` would destroy, on average. */
function snapWorth(s: GameState, u: UnitState, e: UnitState) {
  const r = buildShootPools(s, u.id, e.id, { mode: 'snap' });
  return r.error ? -1 : r.pools.reduce((a, q) => a + expectedDamage(s, q, e).models, 0);
}

/** Counterstrategist (Yarrick): an enemy unit ended a move within 8" of his unengaged unit. A person is asked after every move,
 *  a bot reacts once, at the end of the phase: a snap shot when it is worth one, else a surge move. */
function counterstrategist(s: GameState, y: UnitState, e: UnitState) {
  if (isEngaged(s, y) || unitDistance(y, e) > 8 + 1e-6) return;
  const v = snapWorth(s, y, e), ids = v >= 0.3 ? ['snap', 'surge', 'move'] : v < 0 ? ['surge', 'move'] : ['surge', 'snap', 'move'];
  askPick(s, {
    rule: 'Counterstrategist', player: y.owner, text: `${e.name} ended a move within 8"`, of: 'option', ids, optional: true, by: y.id, ctx: { targetId: e.id },
    names: { snap: 'Shoot at it with snap shooting', surge: 'Surge move of up to D6"', move: 'Normal move of up to D3+3"' },
  });
}
onPick('Counterstrategist', (s, [how], { by, ctx }) => {
  const y = unitById(s, by!), e = unitById(s, ctx!.targetId!);
  if (how === 'snap') shootNow(s, y, e, 'Counterstrategist', 'snap');
  else runActions(s, 'Counterstrategist', y, [how === 'surge' ? { on: 'self', surge: 'D6' } : { on: 'self', move: 'D3+3' }], null);
});
on('unitMoved', (s, { u }) => {
  if (s.phase !== 'movement' || u.owner !== s.active || playsItself(s, other(u.owner))) return;
  for (const y of boardUnits(s, other(u.owner)).filter((x) => has(x, 'Counterstrategist'))) counterstrategist(s, y, u);
});

/** "This unit can shoot with its X now" (Servo-sentry): the enemy unit those weapons hurt most first. */
export function shootWith(s: GameState, u: UnitState, weapon: string, label: string) {
  const worth = (e: UnitState) => {
    const r = buildShootPools(s, u.id, e.id, { mode: 'normal', skipWeapons: others(u, weapon) });
    return r.error ? 0 : r.pools.reduce((a, q) => a + expectedDamage(s, q, e).models, 0) * (e.pts / Math.max(1, e.startingStrength));
  };
  const foes = boardUnits(s, other(u.owner)).map((e) => ({ id: e.id, v: worth(e) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  askPick(s, { rule: label, key: 'shootWith', player: u.owner, text: `Shoot with the ${weapon} weapon now: at which unit?`, of: 'unit', ids: foes.map((x) => x.id), optional: true, by: u.id, data: weapon });
}
const others = (u: UnitState, weapon: string) => [...new Set(alive(u).flatMap((m) => m.weapons.map((x) => x.name)))].filter((n) => !n.toLowerCase().includes(weapon.toLowerCase()));
onPick('shootWith', (s, [id], { rule, by, data }) => { shootNow(s, unitById(s, by!), unitById(s, id), rule, 'normal', others(unitById(s, by!), data!)); });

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

