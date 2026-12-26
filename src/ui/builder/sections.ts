// Where a datasheet stands in the builder: the section of the roster, the kind in the list of units to add, and the
// keywords worth filtering that list by.
import { isBattlelineUnit } from '../../engine/army';
import { detachmentAllyOf } from '../../engine/allies';
import type { ArmyList, DatasheetData, FactionData } from '../../engine/types';
import type { IconName } from '../icons/Icon';

export type Section = 'characters' | 'battleline' | 'others' | 'transports' | 'allies';
export const SECTIONS: { id: Section; title: string; icon: IconName }[] = [
  { id: 'characters', title: 'Characters', icon: 'character' },
  { id: 'battleline', title: 'Battleline', icon: 'battleline' },
  { id: 'others', title: 'Others', icon: 'vehicle' },
  { id: 'transports', title: 'Transports', icon: 'transport' },
  { id: 'allies', title: 'Allies', icon: 'allies' },
];

/** Bodyguard units that carry the CHARACTER keyword or a hero's tags. */
const NON_CHARACTERS = new Set(['Victrix Honour Guard', 'Company Heroes']);

export function sectionOf(d: DatasheetData | undefined, factionId?: string, listOrDets?: ArmyList | string[], faction?: FactionData | null): Section {
  if (d?.ally || (d && detachmentAllyOf(factionId, d))) return 'allies';
  if (!d || NON_CHARACTERS.has(d.name)) return 'others';
  if (d.keywords.includes('CHARACTER') || d.keywords.includes('EPIC HERO')) return 'characters';
  if (d.role === 'Dedicated Transports' || d.keywords.includes('DEDICATED TRANSPORT')) return 'transports';
  return isBattlelineUnit(d, listOrDets, faction) ? 'battleline' : 'others';
}

/** Kinds of unit, in the order the list of units to add shows them. */
export const KINDS = ['Epic Hero', 'Character', 'Battleline', 'Infantry', 'Heavy Infantry', 'Fast Infantry', 'Mounted', 'Walker', 'Vehicle', 'Aircraft', 'Other'] as const;
export type Kind = (typeof KINDS)[number];

export function unitKind(d: DatasheetData | undefined, listOrDets?: ArmyList | string[], faction?: FactionData | null): Kind {
  if (!d) return 'Other';
  const k = (w: string) => d.keywords.includes(w);
  if (k('EPIC HERO')) return 'Epic Hero';
  if (k('CHARACTER')) return 'Character';
  if (isBattlelineUnit(d, listOrDets, faction)) return 'Battleline';
  if (k('AIRCRAFT')) return 'Aircraft';
  if (k('WALKER')) return 'Walker';
  if (k('VEHICLE')) return 'Vehicle';
  if (k('MOUNTED')) return 'Mounted';
  if (k('INFANTRY')) return k('GRAVIS') || k('TERMINATOR') ? 'Heavy Infantry' : k('JUMP PACK') || k('FLY') ? 'Fast Infantry' : 'Infantry';
  return 'Other';
}

/** Said already by the section or the kind, or true of an army's every unit. */
const PLAIN = new Set(['INFANTRY', 'VEHICLE', 'CHARACTER', 'EPIC HERO', 'BATTLELINE', 'FLY', 'TRANSPORT', 'DEDICATED TRANSPORT', 'IMPERIUM', 'CHAOS', 'AELDARI', 'GRENADES', 'SMOKE', 'WALKER', 'MOUNTED', 'AIRCRAFT']);

/** The keywords a faction's own rules name and several of its datasheets, but not nearly all, have: TERMINATOR, SYNAPSE … */
export function tacticalKeywords(faction: FactionData): string[] {
  const units = new Map<string, number>();
  for (const d of faction.datasheets) for (const k of new Set(d.keywords)) units.set(k, (units.get(k) ?? 0) + 1);
  const rules = [...faction.armyRules, ...faction.detachments.flatMap((d) => [...d.rules, ...d.stratagems, ...d.enhancements])]
    .map((r) => `${r.name} ${r.text ?? ''}`).join(' ').toUpperCase();
  return [...units].filter(([k, n]) => n > 1 && n < faction.datasheets.length * 0.7 && !PLAIN.has(k) && rules.includes(k)).map(([k]) => k).sort();
}
