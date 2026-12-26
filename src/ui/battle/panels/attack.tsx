// What the Shooting and Fight sheets share: the enemies in reach as tiles, the outcome in one line, the weapons behind it.
import type { ReactNode } from 'react';
import { effectiveInSv, expectedDamage, targetToughness } from '../../../engine/attack';
import { alive, unitById, usualModel } from '../../../engine/state';
import type { Pool, UnitState } from '../../../engine/types';
import { Ask } from '../../kit';
import type { Battle } from '../useBattle';

export const slainText = (n: number) => (n < 0.95 ? n.toFixed(1) : String(Math.round(n)));

/** The enemies in reach, most in danger first, each with the models it would lose on average. */
export function targetStrip(g: Battle, ids: string[], picked: string[], tag?: (u: UnitState) => string) {
  const { s, odds, unitTile, onTapUnit } = g;
  if (!ids.length) return null;
  const by = [...ids].sort((a, b) => (odds[b] ?? 0) - (odds[a] ?? 0));
  return (
    <div className="unit-strip" role="group" aria-label="Enemy units in reach">
      {by.map((id) => { const t = unitById(s, id); return unitTile(t, () => onTapUnit(id), tag ? tag(t) : `${slainText(odds[id] ?? 0)} of ${alive(t).length} slain`, picked.includes(id)); })}
    </div>
  );
}

/** What protects the target: its Toughness, and the saves and Wounds of the profile most of its models have. */
export function targetLine(g: Battle, u: UnitState, T: UnitState, ranged: boolean) {
  const m = usualModel(T);
  if (!m) return null;
  const inv = effectiveInSv(g.s, T, m, ranged, false, u);
  return <div className="stat-line">T{targetToughness(T, g.s)}, save {m.profile.Sv}+{inv !== null ? `, invulnerable ${inv}+` : ''}, {m.profile.W} {m.profile.W === 1 ? 'wound' : 'wounds'} a model</div>;
}

/** The save most of its models make against this weapon, for the weapon's chips. */
export function saveAgainst(g: Battle, u: UnitState, T: UnitState, p: Pool, ranged: boolean) {
  const m = usualModel(T);
  return m ? Math.min(m.profile.Sv - p.ap, effectiveInSv(g.s, T, m, ranged, false, u) ?? 7) : null;
}

/** "About 3 of 10 slain" and the weapons in a line; a tap opens every weapon, its profiles and what changes the rolls. */
export function outcome(g: Battle, T: UnitState, pools: Pool[], details: ReactNode) {
  const ex = pools.map((x) => expectedDamage(g.s, x, T));
  const n = alive(T).length, slain = Math.min(n, ex.reduce((a, x) => a + x.models, 0));
  const names = [...new Map(pools.map((p) => [p.weapon, pools.filter((x) => x.weapon === p.weapon).reduce((a, x) => a + x.models, 0)]))];
  return (
    <Ask title={<span className="num">{pools.length ? `About ${slainText(slain)} of ${n} slain, ${Math.round((slain / n) * 100)}%` : 'Nothing can hit it'}</span>} now={names.map(([w, k]) => (k > 1 ? `${k} ${w}` : w)).join(', ') || 'Pick another enemy or another weapon'}>
      {details}
    </Ask>
  );
}
