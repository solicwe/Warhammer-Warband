// Parses weapon ability keywords from the data (e.g. "lethal hits: non-monster/vehicle", "anti-infantry 4+").
import type { WeaponData, WeaponProfileData } from './types';

export interface KwCond { neg: boolean; kws: string[] }
export interface ParsedAbility { key: string; value?: string; on?: number; cond?: KwCond }

function parseCond(s?: string): KwCond | undefined {
  if (!s) return undefined;
  let t = s.trim().toUpperCase();
  let neg = false;
  if (t.startsWith('NON-')) { neg = true; t = t.slice(4); }
  return { neg, kws: t.split('/').map((k) => k.trim()).filter(Boolean) };
}

const parsed = new Map<string, ParsedAbility>();
export const parseAbility = (raw: string): ParsedAbility => parsed.get(raw) ?? parsed.set(raw, readAbility(raw)).get(raw)!;

function readAbility(raw: string): ParsedAbility {
  const s = raw.trim().toLowerCase();
  const anti = /^anti-(non-)?(.+?)\s+(\d)\+$/.exec(s);
  if (anti) return { key: 'anti', on: +anti[3], cond: parseCond((anti[1] ?? '') + anti[2]) };
  const [head, cond] = s.split(':');
  const m = /^([a-z' -]+?)(?:\s+(d?\d+(?:\+\d+)?))?$/.exec(head.trim());
  const key = (m ? m[1] : head).trim().replace(/\s+/g, '-');
  const norm = key === 'pistol' ? 'close-quarters' : key;
  return { key: norm, value: m?.[2], cond: parseCond(cond) };
}

export function condApplies(cond: KwCond | undefined, targetKeywords: string[]): boolean {
  if (!cond) return true;
  const has = cond.kws.some((k) => targetKeywords.includes(k));
  return cond.neg ? !has : has;
}

export function abilitiesOf(p: WeaponProfileData): ParsedAbility[] {
  return (p.abilities ?? []).map(parseAbility);
}

/** Returns the ability if present and applicable to this target. */
export function getAbility(p: WeaponProfileData, key: string, targetKeywords: string[] = []): ParsedAbility | undefined {
  return abilitiesOf(p).find((a) => a.key === key && condApplies(a.cond, targetKeywords));
}
export const hasAbility = (p: WeaponProfileData, key: string, targetKeywords: string[] = []) => !!getAbility(p, key, targetKeywords);

export const isMelee = (p: WeaponProfileData) => p.range === 'Melee';

/** A card prints a spear that also shoots, or a gauntlet with an [EXTRA ATTACKS] smash, as one weapon. In play they are its gun, its blade and
 *  its extra attack: one entry each, under the same name, so all three are found by what they do. */
export function byUse(ws: WeaponData[]): WeaponData[] {
  return ws.flatMap((w) => {
    const use = (p: WeaponProfileData) => (!isMelee(p) ? 0 : hasAbility(p, 'extra-attacks') ? 2 : 1);
    const uses = [...new Set(w.profiles.map(use))].sort();
    return uses.length < 2 ? [w] : uses.map((k) => ({ ...w, profiles: w.profiles.filter((p) => use(p) === k) }));
  });
}

/** The gun and the blade of one spear have the same name and are two kinds. */
export const weaponKind = (w: WeaponData) => `${w.name}|${w.profiles[0]?.name}|${w.profiles[0]?.range}`;

/** How many models of a built unit carry each weapon ("x8 Boltgun"). */
export function weaponCounts(models: { weapons?: WeaponData[] }[]): Record<string, number> {
  const kinds = new Map<string, { name: string; n: number }>(), out: Record<string, number> = {};
  for (const m of models) for (const w of m.weapons ?? []) { const k = weaponKind(w), it = kinds.get(k) ?? { name: w.name, n: 0 }; it.n++; kinds.set(k, it); }
  for (const { name, n } of kinds.values()) out[name] = Math.max(out[name] ?? 0, n);
  return out;
}

const LABEL: Record<string, string> = {
  'close-quarters': 'Close-quarters', 'rapid-fire': 'Rapid Fire', 'lethal-hits': 'Lethal Hits', 'sustained-hits': 'Sustained Hits',
  'devastating-wounds': 'Devastating Wounds', 'twin-linked': 'Twin-linked', 'ignores-cover': 'Ignores Cover', 'indirect-fire': 'Indirect Fire',
  'one-shot': 'One Shot', 'extra-attacks': 'Extra Attacks',
};
export function abilityLabel(a: ParsedAbility): string {
  if (a.key === 'anti') return `Anti-${a.cond?.neg ? 'non-' : ''}${a.cond?.kws.join('/')} ${a.on}+`;
  const name = LABEL[a.key] ?? a.key.replace(/(^|-)(\w)/g, (_, d, c) => (d ? ' ' : '') + c.toUpperCase());
  const cond = a.cond ? `: ${a.cond.neg ? 'non-' : ''}${a.cond.kws.join('/')}` : '';
  return `${name}${a.value ? ' ' + a.value.toUpperCase() : ''}${cond}`;
}
