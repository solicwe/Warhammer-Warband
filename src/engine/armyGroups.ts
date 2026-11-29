// Units joined to each other in an army list (a Leader and a Support with their squad, a Bodyguard with a Command Squad
// that leads an Infantry Squad): the list holds them one by one, the game plays them as one unit. These helpers read the
// whole group, so points and Reserves follow the group, not only the squad that carries the setting.
import type { ArmyList, ArmyUnitEntry } from './types';

/** The unit a list entry belongs to: follow `attachTo` up to the entry that is not attached to anything in the list. */
export function groupRoot(list: ArmyList, u: ArmyUnitEntry): ArmyUnitEntry {
  let cur = u;
  for (let i = 0; i < 8; i++) {
    const up = cur.attachTo ? list.units.find((b) => b.uid === cur.attachTo) : undefined;
    if (!up) return cur;
    cur = up;
  }
  return cur;
}

/** The entry and everything attached to it, directly or through another attached unit. */
export function groupOf(list: ArmyList, root: ArmyUnitEntry): ArmyUnitEntry[] {
  const out = [root];
  for (let i = 0; i < out.length && out.length < 40; i++) {
    for (const c of list.units) if (c.attachTo === out[i].uid && !out.includes(c)) out.push(c);
  }
  return out;
}

/** Where the group starts: the setting of the squad, else of any unit joined to it (what the game does when it builds the unit). */
export function reserveOf(list: ArmyList, u: ArmyUnitEntry): ArmyUnitEntry['reserve'] {
  const root = groupRoot(list, u);
  return root.reserve || groupOf(list, root).find((j) => j.reserve)?.reserve;
}
