// Which picture stands for a weapon or a rule. Chosen here only, so a thing looks the same on every screen and what is new
// in the data gets a picture by itself.
import type { DatasheetData, StratagemData, WeaponProfileData } from '../../engine/types';
import { weaponFx, type WeaponFx } from '../../engine/weaponFx';
import { isMelee } from '../../engine/weapons';
import type { Drawing } from './Icon';

export const WEAPON: Record<WeaponFx, Drawing> = {
  bolt: 'bolt', heavyBolt: 'bullets', gatling: 'gatling', shoota: 'bullets', shotgun: 'bullets', sniper: 'sniper', pulse: 'beam',
  plasma: 'plasma', las: 'las', melta: 'melta', volkite: 'beam', grav: 'gravity', lightning: 'lightning', psychic: 'psychic',
  flame: 'flame', missile: 'missile', shell: 'shell', gauss: 'beam', shuriken: 'shuriken', bio: 'bio', sonic: 'sonic', cryo: 'frost',
  arrow: 'arrow', slash: 'blade', power: 'power', chain: 'chain', crush: 'crush', claw: 'claw',
};
export const fxIcon = (fx: WeaponFx): Drawing => WEAPON[fx];
export const weaponIcon = (name: string, p: WeaponProfileData): Drawing => WEAPON[weaponFx(name, p, isMelee(p))];
/** Of a wargear option: the first weapon in it, else a shield or other gear. */
export function itemIcon(sheet: DatasheetData, items: string[]): Drawing {
  const weapon = items.map((n) => sheet.weapons.find((w) => w.name === n)).find(Boolean);
  return weapon ? weaponIcon(weapon.name, weapon.profiles[0]) : items.some((n) => /shield/i.test(n)) ? 'defence' : 'wargear';
}

/** The Core Stratagems: the picture is also on the button that uses one. */
export const CORE = {
  'command-reroll': 'dice', 'epic-challenge': 'character', 'insane-bravery': 'brave', explosives: 'grenade', 'crushing-impact': 'ram',
  'rapid-ingress': 'reserves', 'fire-overwatch': 'overwatch', smokescreen: 'smoke', 'heroic-intervention': 'rescue', counteroffensive: 'clash',
} satisfies Record<string, Drawing>;

/** Mission cards: the Secondary Missions, and the Force Disposition a Primary Mission belongs to. */
const CARD: Record<string, Drawing> = {
  'no-prisoners': 'cuffs', 'overwhelming-force': 'fury', plunder: 'chest', 'display-of-might': 'battleline', outflank: 'flank', beacon: 'signal',
  cleanse: 'flame', 'a-grievous-blow': 'hammer', 'defend-stronghold': 'tower', 'engage-on-all-fronts': 'spread', 'secure-no-mans-land': 'wire',
  'forward-position': 'flag', 'centre-ground': 'centre', assassination: 'sniper', 'a-tempting-target': 'trap', 'behind-enemy-lines': 'reserves',
  'bring-it-down': 'walker', 'burden-of-trust': 'guards',
  'take-and-hold': 'flag', 'purge-the-foe': 'skull', disruption: 'smoke', reconnaissance: 'measure', 'priority-assets': 'relic',
};
export const cardIcon = (id: string): Drawing => CARD[id] ?? 'mission';

/** What a rule does, told by the words of its text: the first line that fits. */
const DOES: [RegExp, Drawing][] = [
  [/\b(?:dis)?embark/i, 'transport'],
  [/\breserves\b|reinforcements|deep strike|ingress move|sets? (?:it |that unit |them |your unit |the unit |this (?:unit|model) )?up\b|be set up|remove (?:it|that unit|your unit|those units) from the battlefield/i, 'reserves'],
  [/\bheal(?:s|ed)?\b|regains?|reanimat|regenerate|return\w* .{0,60}(?:destroyed|models?)|destroyed models? .{0,60}return/i, 'heal'],
  [/invulnerable save|feel no pain|benefit of cover|\bstealth\b|toughness characteristic|save characteristic|saving throw|subtract \d from the (?:hit|wound|damage|strength|armour)|worsen the|reduc|halve the damage|cannot be (?:selected|targeted)|smokescreen|-\d (?:to|from) (?:the )?(?:hit|wound)/i, 'defence'],
  [/charge roll|charge move|declares? a charge|eligible to (?:declare|charge)/i, 'charge'],
  [/normal move|fall(?:s)? back|fell back|advance|move characteristic|consolidat|pile.in|surge|can move|make a move|scout|\bmobile\b/i, 'movement'],
  [/mortal wound|deadly demise/i, 'skull'],
  [/battle-?shock/i, 'shocked'],
  [/objective control|\bOC\b|objective|\bsecure|terrain area|starts? an action|perform/i, 'flag'],
  [/melee|fights? first|selected to fight|\bfights?\b/i, 'fight'],
  [/ranged|shoot|overwatch|range characteristic/i, 'shooting'],
  [/detection range|\breadied\b|hidden|visible/i, 'measure'],
  [/\bCP\b|command point|stratagem|\border/i, 'command'],
];

/** `phase`: when it is used, for a rule about attacks that does not say which. */
export function ruleIcon(text: string, phase = ''): Drawing {
  const does = text.replace(/^[\s\S]*?EFFECT:/i, '').replace(/RESTRICTIONS?:[\s\S]*$/i, '');
  return DOES.find(([words]) => words.test(does))?.[1] ?? (!/attack|weapon|hit roll|wound roll/i.test(does) ? 'plan' : /fight/i.test(phase) ? 'fight' : /shoot/i.test(phase) ? 'shooting' : 'clash');
}

export const stratIcon = (st: Pick<StratagemData, 'id' | 'text'> & { phase?: string }): Drawing => (CORE as Record<string, Drawing>)[st.id] ?? ruleIcon(st.text, st.phase);
