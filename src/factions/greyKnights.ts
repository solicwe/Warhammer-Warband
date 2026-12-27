// Grey Knights: Hallowed Ground (Warpbane Task Force). Gate of Infinity, the other detachment rules,
// enhancements, datasheet abilities and stratagems are data (detachment-rules.json, abilities/GK.json, stratagems/GK.json).
import { alive, boardUnits } from '../engine/state';
import { dist } from '../engine/geometry';
import { onHeldGround } from '../engine/missions';
import type { GameState, PlayerId, Pt, UnitState } from '../engine/types';

/** Is this point within the player's Hallowed Ground: the ground it holds, and 6" round its PURIFIER SQUAD units? */
export const inHallowedGround = (s: GameState, p: PlayerId, q: Pt): boolean => onHeldGround(s, p, q) || purifiers(s, p).some((c) => dist(q, c) <= c.r + 1e-6);
export const purifiers = (s: GameState, p: PlayerId) => boardUnits(s, p).filter((u) => u.keywords.includes('PURIFIER SQUAD')).flatMap(alive).map((m) => ({ x: m.x, y: m.y, r: m.r + 6 }));

/** The unit is wholly within its army's Hallowed Ground (Paragon of Sanctity puts a unit there for a phase). */
export function whollyHallowed(s: GameState, u: UnitState): boolean {
  if ((u.timed ?? []).some((t) => t.mark === 'Paragon of Sanctity')) return true;
  const ms = alive(u);
  return ms.length > 0 && ms.every((m) => inHallowedGround(s, u.owner, m));
}
