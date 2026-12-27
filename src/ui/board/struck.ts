// What a model shows while an attack on its unit plays: it shakes under the hits, keeps its Wounds until the numbers appear, then falls.
import type { ModelState, Pt, UnitState } from '../../engine/types';
import { FX_MS, type ActiveFx } from '../BattleFx';

/** Shares of the animation: the damage is shown at the first, a model it destroyed is gone at the second. */
const LANDS = 0.55, GONE = 0.75;
const share = (a: ActiveFx, now: number) => (now - a.t0) / FX_MS[a.e.kind];
/** The attacks and mortal wounds on this unit that play now: their damage, and whom they destroyed. */
const blows = (u: UnitState, fx: ActiveFx[]) => fx.flatMap((a) => (a.e.kind === 'attack' && a.e.targetId === u.id ? [{ a, damage: a.e.dmg ?? 0, dead: a.e.killed ? a.e.deadIds ?? [] : [] }]
  : a.e.kind === 'mortal' && a.e.unitId === u.id ? [{ a, damage: a.e.n ?? 0, dead: a.e.deadIds ?? [] }] : []));

/** A destroyed model that is still on the table, because the blow has not landed yet. */
export const falling = (u: UnitState, m: ModelState, fx: ActiveFx[], now: number): boolean => m.dead && blows(u, fx).some((b) => b.dead.includes(m.id) && share(b.a, now) < GONE);

export function shownWounds(u: UnitState, m: ModelState, fx: ActiveFx[], now: number): { wounds: number; fading?: number } {
  for (const { a, damage, dead } of blows(u, fx)) {
    if (m.dead && !dead.includes(m.id)) continue;
    const f = share(a, now);
    if (f < LANDS && damage) return { wounds: Math.min(m.profile.W, (m.dead ? 1 : m.wounds) + damage) };
    if (m.dead && f >= LANDS && f < GONE) return { wounds: 0, fading: Math.max(0, (GONE - f) / (GONE - LANDS)) };
  }
  return { wounds: m.wounds };
}

const seedOf = (seq: number, id: string) => { let h = seq; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; return Math.abs(h); };

/** How far a model is thrown off its place by what hits it now. */
export function recoil(u: UnitState, m: ModelState, fx: ActiveFx[], now: number): Pt | undefined {
  if (m.dead && !falling(u, m, fx, now)) return undefined;
  for (const a of fx) {
    const f = share(a, now), e = a.e;
    if (e.kind === 'attack' && e.targetId === u.id && f >= 0.08 && f <= 0.72) {
      const dx = (e.to?.x ?? m.x) - e.from.x, dy = (e.to?.y ?? m.y) - e.from.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      const kick = Math.min(0.38, Math.max(0.16, (m.hl ? (m.hw ?? m.r) : m.r) * 0.38)), h = seedOf(e.seq, m.id), p = (f - 0.08) / 0.47;
      if (p > 1) { const rest = (f - LANDS) / 0.17, back = kick * 0.35 * Math.exp(-rest * 5) * Math.cos(rest * Math.PI * 3); return { x: ux * back, y: uy * back }; }
      const shots = Math.min(14, Math.max(5, e.hits ?? e.shots ?? 8)), at = (p * shots + ((h % 100) / 100) * 0.35) % 1;
      const back = kick * Math.exp(-at * 4.5) * Math.sin(at * Math.PI) * 2.2 + Math.sin(f * 95 + h) * 0.06, aside = kick * Math.sin(f * 65 + h * 3) * 0.09;
      return { x: ux * back - uy * aside, y: uy * back + ux * aside };
    }
    if (e.kind === 'mortal' && e.unitId === u.id && f >= 0.05 && f <= 0.65) {
      const h = seedOf(e.seq, m.id), k = Math.exp(-f * 5);
      return { x: Math.sin(f * 85 + h) * k * 0.25, y: Math.cos(f * 70 + h) * k * 0.2 };
    }
    if (e.kind === 'explosion' && f > 0.02 && f < 0.5) {
      const dx = m.x - e.at.x, dy = m.y - e.at.y, d = Math.hypot(dx, dy);
      if (d <= e.range) { const push = ((1 - d / e.range) * (1 - f / 0.5) * 0.35) / (d || 1); return { x: dx * push, y: dy * push }; }
    }
  }
  return undefined;
}
