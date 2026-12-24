// The room inside a transport: what each model takes up, what is used and what is left.
import { transportFit } from './army';
import { alive, unitById } from './state';
import type { GameState, ModelState, TransportInfo, UnitState } from './types';

export const modelKws = (u: UnitState, m: ModelState) => [...m.keywords, ...u.factionKeywords, m.source];
const modelSpace = (t: TransportInfo, u: UnitState, m: ModelState) => m.room ?? (transportFit(t, modelKws(u, m)).space || 1);
export const unitSpace = (t: TransportInfo, u: UnitState) => (t.unitCapacity ? 1 : Math.ceil(alive(u).reduce((n, m) => n + modelSpace(t, u, m), 0)));

/** The pool (Manta: infantry, vehicles, Battlesuits) a unit rides in: that of its first model. */
const poolOf = (t: TransportInfo, u: UnitState) => { const m = alive(u)[0]; return m ? transportFit(t, modelKws(u, m)).pool ?? 0 : 0; };

export function transportSpaceUsed(s: GameState, t: UnitState, pool?: number) {
  return s.units.filter((u) => u.embarkedIn === t.id && u.status === 'embarked' && (pool === undefined || poolOf(t.transport!, u) === pool)).reduce((a, u) => a + unitSpace(t.transport!, u), 0);
}

/** The space for units like this one: what it holds and what is taken. */
export function roomFor(s: GameState, t: UnitState, u: UnitState): { used: number; capacity: number } {
  const T = t.transport!, pool = poolOf(T, u);
  return { used: transportSpaceUsed(s, t, T.pools ? pool : undefined), capacity: (T.pools?.[pool] ?? T).capacity };
}

/** A destroyed model of a unit that is inside a transport: is there room for it to come back? */
export function hasRoom(s: GameState, u: UnitState, m: ModelState): boolean {
  const t = u.embarkedIn ? unitById(s, u.embarkedIn) : undefined;
  if (!t?.transport) return false;
  const { used, capacity } = roomFor(s, t, u);
  return t.transport.unitCapacity || used + modelSpace(t.transport, u, m) <= capacity;
}
