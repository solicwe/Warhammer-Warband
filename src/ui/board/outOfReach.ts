import { baseDist } from '../../engine/geometry';
import { alive, boardUnits, other, unitById } from '../../engine/state';
import type { GameState, PlayerId } from '../../engine/types';
import { modelVisible, nearEnough } from '../../engine/visibility';

const FAR = 48; // no weapon reaches further

/** The enemy models that cannot be attacked now, for the map to fade: those the picked unit has no target in or does not see, and with no
 *  unit picked the ones only a nearer unit could target. */
export function outOfReach(s: GameState, viewer: PlayerId, selected: string | null | undefined, targets: string[]): Set<string> {
  const out = new Set<string>(), u = selected ? unitById(s, selected) : undefined, picked = u?.owner === viewer ? alive(u) : [];
  if (s.phase !== 'shooting' && !targets.length) return out;
  const mine = picked.length ? picked : boardUnits(s, viewer).flatMap(alive);
  for (const foe of boardUnits(s, other(viewer))) {
    const spared = picked.length > 0 && targets.length > 0 && !targets.includes(foe.id), can = picked.length ? modelVisible : nearEnough;
    for (const m of alive(foe)) if (spared || !mine.some((x) => baseDist(x, m) <= FAR && can(s, x, foe, m))) out.add(m.id);
  }
  return out;
}
