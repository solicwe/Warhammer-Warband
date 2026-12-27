import { baseDist } from '../../engine/geometry';
import { alive, boardUnits, other, unitById } from '../../engine/state';
import type { GameState, PlayerId } from '../../engine/types';
import { getUnitLoneOpRange, modelVisible } from '../../engine/visibility';

const FAR = 48; // no weapon reaches further

/** The enemy models that cannot be attacked now, for the map to fade: those the picked unit has no target in or does not see, and with no
 *  unit picked the ones only a nearer unit could target. */
export function outOfReach(s: GameState, viewer: PlayerId, selected: string | null | undefined, targets: string[]): Set<string> {
  const out = new Set<string>(), u = selected ? unitById(s, selected) : undefined, picked = u?.owner === viewer ? alive(u) : [];
  if (s.phase !== 'shooting' && !targets.length) return out;
  const mine = picked.length ? picked : boardUnits(s, viewer).flatMap(alive);
  for (const foe of boardUnits(s, other(viewer))) {
    const lone = getUnitLoneOpRange(s, foe), all = alive(foe);
    if (picked.length && targets.length && !targets.includes(foe.id)) { all.forEach((m) => out.add(m.id)); continue; }
    for (const m of all) {
      const within = (d: number) => mine.filter((x) => Math.abs(x.x - m.x) <= d + 10 && Math.abs(x.y - m.y) <= d + 10 && baseDist(x, m) <= d);
      if (lone !== null && !within(lone).length) out.add(m.id);
      else if (picked.length && !within(FAR).some((x) => modelVisible(s, x, foe, m))) out.add(m.id);
    }
  }
  return out;
}
