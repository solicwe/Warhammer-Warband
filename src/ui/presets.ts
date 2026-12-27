// The ready-made armies (data/ready-armies.json), one for each faction, by its id.
import armies from '../../data/ready-armies.json';
import { defaultWargear, syncList, syncWargear } from '../engine/army';
import type { ArmyList, FactionData } from '../engine/types';

export const PRESETS: Record<string, ArmyList> = Object.fromEntries((armies as ArmyList[]).map((a) => [a.factionId, a]));

/** A faction's ready-made army as if the player had built it now: today's prices, every unit with the loadout tournament players take. */
export function readyArmy(faction: FactionData): ArmyList {
  const list = PRESETS[faction.id];
  const units = list.units.map((u) => {
    const sheet = faction.datasheets.find((d) => d.name === u.datasheet);
    return syncWargear(sheet, defaultWargear(sheet, u));
  });
  return syncList({ ...list, units }, faction);
}
