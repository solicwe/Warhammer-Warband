import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { hasFactionRules } from '../rules-engine/effects';
import {
  addonLines, distributeModels, loadoutLines, supportIn, attachOptions, buildUnits, deepStrikeGap, canLeaderAttach, CHAOS_MARKS, bestMark, markable, chapterRules, defaultWargear, dupTaxes, embarkCheck, riderSpace, extremisPoints, forChapter, enhancementFits, enhancementOptions, fitKeywords, listPoints, newUid, optPerItem, optRequires, optRequiresNot, parseTransport, pointsOptions, splitRuleOf, syncList, uniqueClash, syncWargear, transportFit, wargearProblems, transportLoads, unitPoints, validateList, wargearMax, wargearSummary, wkey, isBattlelineUnit, effectiveKeywords,
} from '../engine/army';
import { RuleText } from './RuleText';
import { ALLIES, detachmentAllyOf, subPointsList } from '../engine/allies';
import { Em } from './Em';
import { dispositionById, RULES } from '../engine/config';
import type { ArmyList, ArmyUnitEntry, DatasheetData, FactionData, SubfactionData, WargearOption, WargearPick } from '../engine/types';
import { Icon } from './Icon';
import { loadFaction, loadIndex, type FactionIndex } from './data';
import { listDisposition, listDispositionOptions } from '../engine/game';
import { armyColor, DatasheetView, weaponCounts } from './Sheet';
import { datasheetVariants } from './loadout';
import { tokenKind } from './Tokens';
import { EnhTable, RuleCards, StratTable } from './RuleTable';
import { groupOf, groupRoot, reserveOf } from '../engine/armyGroups';
import { PHOTO_EDIT, getPortrait, setPortrait, usePortraitsVersion } from './portraits';

interface Props {
  list: ArmyList;
  onChange: (l: ArmyList) => void;
  onDone: () => void;
  /** a brand-new army: open on the faction chooser */
  startPicker?: boolean;
  /** iPhone: the army's own menu (Home drops its row menu there) */
  onDelete?: () => void;
}

export type Section = 'characters' | 'battleline' | 'others' | 'transports' | 'allies';
export const SECTIONS: { id: Section; title: string }[] = [
  { id: 'characters', title: 'Characters' },
  { id: 'battleline', title: 'Battleline' },
  { id: 'others', title: 'Others' },
  { id: 'transports', title: 'Dedicated Transports' },
  { id: 'allies', title: 'Allied Units' },
];

/** Units listed under Others although they carry the CHARACTER keyword or similar tags (e.g. bodyguard units). */
const NON_CHARACTERS = new Set(['Victrix Honour Guard', 'Company Heroes']);

export function sectionOf(
  d: DatasheetData | undefined,
  factionId?: string,
  listOrDets?: ArmyList | string[],
  faction?: FactionData | null,
): Section {
  if (d?.ally || (d && detachmentAllyOf(factionId, d))) return 'allies';
  if (!d || NON_CHARACTERS.has(d.name)) return 'others';
  if (d.keywords.includes('CHARACTER') || d.keywords.includes('EPIC HERO')) return 'characters';
  if (d.role === 'Dedicated Transports' || d.keywords.includes('DEDICATED TRANSPORT')) return 'transports';
  if (isBattlelineUnit(d, listOrDets, faction)) return 'battleline';
  return 'others';
}

/** Groups of the add-unit list, in the order they show. */
export const KINDS = [
  'Epic Hero',
  'Character',
  'Battleline',
  'Infantry',
  'Heavy Infantry',
  'Fast Infantry',
  'Mounted',
  'Walker',
  'Vehicle',
  'Aircraft',
  'Other',
] as const;

export function unitKind(
  d: DatasheetData | undefined,
  listOrDets?: ArmyList | string[],
  faction?: FactionData | null,
): (typeof KINDS)[number] {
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

/** Tactical and detachment-specific keywords curated per faction. */
export const FACTION_TACTICAL_KEYWORDS: Record<string, string[]> = {
  SM: ['PHOBOS', 'GRAVIS', 'TACTICUS', 'TERMINATOR', 'JUMP PACK', 'DEATHWING', 'RAVENWING', 'WULFEN', 'DEATH COMPANY', 'SWORD BRETHREN', 'KILL TEAM', 'DREADNOUGHT', 'CHAPTER MASTER'],
  CSM: ['DAEMONKIN', 'LEGIONARIES', 'TERMINATOR', 'CULTIST MOB', 'DAMNED', 'HAVOCS', 'POSSESSED', 'WARP TALONS', 'OBLITERATORS', 'CHOSEN', 'WARPSMITH', 'DARK APOSTLE', 'JUMP PACK', 'KHORNE', 'NURGLE', 'TZEENTCH', 'SLAANESH'],
  AM: ['REGIMENT', 'SQUADRON', 'OFFICER', 'COMMISSAR', 'MILITARUM TEMPESTUS', 'ARTILLERY', 'OGRYN', 'PLATOON', 'KASRKIN', 'RATLINGS'],
  TS: ['RUBRICAE', 'RUBRIC MARINES', 'SORCERER', 'TZAANGOR', 'TZAANGORS', 'PSYKER', 'SCARAB OCCULT', 'INFERNAL MASTER', 'MUTANT'],
  DG: ['PLAGUE MARINES', 'BUBONIC ASTARTES', 'TERMINATOR', 'FOETID VIRION', 'PLAGUE SURGEON', 'BIOLOGUS PUTRIFIER', 'POXWALKERS', 'FOETID BLOAT-DRONE', 'DAEMON ENGINE'],
  WE: ['BERZERKERS', 'EIGHTBOUND', 'EXALTED EIGHTBOUND', 'JAKHALS', 'TERMINATOR', 'LORD ON JUGGERNAUT', 'SLAUGHTERBOUND', 'GOREMONGERS', 'DAEMON'],
  NEC: ['CANOPTEK', 'CRYPTEK', 'NOBLE', 'OVERLORD', 'DESTROYER CULT', 'TRIARCH', 'FLAYED ONES', 'LYCHGUARD', 'IMMORTALS', 'C’TAN SHARD'],
  TAU: ['BATTLESUIT', 'KROOT', 'VESPID', 'STEALTH', 'GHOSTKEEL', 'MARKERLIGHT', 'DRONE', 'SHAPER'],
  TYR: ['SYNAPSE', 'VANGUARD INVADER', 'ENDLESS MULTITUDE', 'HARVESTER', 'MONSTER', 'BURROWER', 'SWARM', 'LICTOR', 'PSYKER'],
  AE: ['ASPECT WARRIORS', 'ASPECT WARRIOR', 'WRAITH CONSTRUCT', 'GUARDIANS', 'FARSEER', 'WARLOCK', 'AUTARCH', 'SPIRITSEER', 'WINDRIDERS', 'RANGERS', 'HARLEQUIN', 'TROUPE', 'ANHRATHE'],
  DRU: ['KABAL', 'WYCH CULT', 'HAEMONCULUS COVENS', 'BLADES FOR HIRE', 'SCOURGES', 'INCUBI', 'MANDRAKES', 'BEAST'],
  AS: ['PENITENT', 'CELESTIAN', 'SERAPHIM', 'ZEPHYRIM', 'REPENTIA', 'RETRIBUTOR', 'DOMINION', 'PARAGON WARSUITS', 'MINISTORUM PRIEST', 'JUMP PACK'],
  AdM: ['SKITARII', 'CULT MECHANICUS', 'KATAPHRON', 'ELECTRO-PRIESTS', 'LEGIO CYBERNETICA', 'TECH-PRIEST', 'SICARIAN', 'SYDONIAN', 'PTERAXII', 'SERBERYS'],
  AC: ['ALLARUS', 'VERTUS', 'ANATHEMA PSYKANA', 'SHIELD-CAPTAIN', 'TERMINATOR', 'CUSTODIAN WARDENS', 'DREADNOUGHT'],
  GK: ['TERMINATOR', 'PURIFIER SQUAD', 'PALADIN SQUAD', 'INTERCEPTOR SQUAD', 'PURGATION SQUAD', 'DREADKNIGHT', 'PSYKER'],
  ORK: ['SPEED FREEKS', 'BEAST SNAGGA', 'BIG MEK', 'WARBOSS', 'MEGA ARMOUR', 'MOB', 'WAGON', 'GROT', 'NOB'],
  GC: ['CROSSFIRE', 'BROOD BROTHERS', 'ABERRANT', 'HYBRID', 'NEOPHYTE', 'ACOLYTE', 'ATALAN JACKALS', 'PATRIARCH', 'MAGUS', 'PRIMUS'],
  LoV: ['HERKOR', 'EINHYR', 'HEARTHKYN', 'BRÔKHYR', 'PIONEERS', 'BESERKS', 'CTHONIAN', 'YAEGIRS', 'IRONKIN'],
  QI: ['ARMIGER', 'QUESTORIS', 'DOMINUS', 'CERASTUS', 'TITANIC'],
  QT: ['WAR DOG', 'ABHORRENT', 'KNIGHT TYRANT', 'KNIGHT DESECRATOR', 'KNIGHT ABOMINANT', 'TITANIC'],
  CD: ['KHORNE', 'NURGLE', 'TZEENTCH', 'SLAANESH', 'DAEMON', 'MONSTER', 'SHADOW LEGION'],
  AoI: ['OFFICIO ASSASSINORUM', 'INQUISITOR', 'ADEPTUS ARBITES', 'VOIDFARERS', 'ORDO HERETICUS', 'ORDO MALLEUS', 'ORDO XENOS', 'NAVIGATOR', 'ROGUE TRADER'],
};

const GENERIC_EXCLUDE = new Set([
  'INFANTRY', 'VEHICLE', 'CHARACTER', 'EPIC HERO', 'BATTLELINE', 'FLY', 'TRANSPORT', 'DEDICATED TRANSPORT',
  'IMPERIUM', 'CHAOS', 'AELDARI', 'GRENADES', 'SMOKE', 'WALKER', 'MOUNTED', 'AIRCRAFT'
]);

/** Extract tactical/detachment-specific keywords present in a faction. */
export function getTacticalKeywordsForFaction(faction: FactionData | null | undefined): string[] {
  if (!faction) return [];
  const dsNames = new Set(faction.datasheets.map((d) => d.name.toUpperCase()));
  const kwCounts = new Map<string, number>();
  faction.datasheets.forEach((d) => d.keywords.forEach((k) => {
    kwCounts.set(k, (kwCounts.get(k) ?? 0) + 1);
  }));

  const detText = [
    ...(faction.detachments || []).flatMap((d) => [
      d.name,
      ...(d.rules || []).map((r) => r.name + ' ' + r.text),
      ...(d.stratagems || []).map((s) => s.name + ' ' + (s.short_summary || s.text || '')),
      ...(d.enhancements || []).map((e) => e.name + ' ' + e.text),
    ]),
    ...(faction.armyRules || []).map((r) => r.name + ' ' + r.text),
  ].join(' ').toUpperCase();

  const curated = FACTION_TACTICAL_KEYWORDS[faction.id] || [];
  const set = new Set<string>();

  for (const kw of curated) {
    if ((kwCounts.get(kw) ?? 0) > 0) set.add(kw);
  }

  for (const [kw, count] of kwCounts.entries()) {
    if (GENERIC_EXCLUDE.has(kw) || kw.length < 3) continue;
    // if it's the exact name of a single datasheet, skip unless it's curated or applies to multiple
    if (dsNames.has(kw) && count < 2 && !set.has(kw)) continue;
    if (detText.includes(kw)) {
      set.add(kw);
    }
  }

  return Array.from(set);
}

/** Original faction emblems (not official marks). */
export const titleCase = (k: string) => k.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

export const emblemKey = (factionId: string, sub?: string) => `emblem:${factionId}:${sub ?? ''}`;

export function Emblem({ factionId, color, sub }: { factionId: string; color?: string; sub?: string }) {
  usePortraitsVersion();
  // a picture uploaded for this army (its chapter first, then the whole faction), kept on the site for everyone
  const img = getPortrait(emblemKey(factionId, sub)) ?? getPortrait(emblemKey(factionId));
  // the wrapper is the circle the E1 style colours (an isolated backdrop for the blend); Classic draws the picture as before
  // the E1 circle reads --accent: each emblem carries its own army colour, so a list of factions is not all one colour
  const tint = { ['--accent' as string]: armyColor(factionId, sub) } as React.CSSProperties;
  if (img) return <span className="ab-emblem ab-emblem-wrap" style={tint}><img className="ab-emblem-img" src={img} alt="" /></span>;
  return (
    <svg className="ab-emblem" viewBox="0 0 64 64" aria-hidden="true" style={tint}>
      <circle className="emb-ring" cx="32" cy="32" r="30" strokeWidth="3" />
      {factionId === 'ORK' ? (
        <g fill="#8fc04a" stroke="#0d1a05" strokeWidth="2" strokeLinejoin="round">
          <path d="M14 26 L22 18 L28 24 L32 14 L36 24 L42 18 L50 26 L46 44 L32 52 L18 44 Z" />
          <path d="M22 32 L29 35 L22 38 Z M42 32 L35 35 L42 38 Z" fill="#c62828" />
          <path d="M24 44 L26 40 L28 44 L30 40 L32 44 L34 40 L36 44 L38 40 L40 44" fill="none" stroke="#f3f3f3" />
        </g>
      ) : factionId === 'SM' ? (
        <g>
          <path d="M32 12 L48 18 L46 38 Q44 48 32 54 Q20 48 18 38 L16 18 Z" fill={color ?? '#1f4a8f'} stroke="#d9b44a" strokeWidth="2.5" />
          <path d="M32 20 L40 34 L35 34 L35 46 L29 46 L29 34 L24 34 Z" fill="#d9b44a" />
        </g>
      ) : factionId === 'TS' ? (
        <g>
          <circle cx="32" cy="32" r="20" fill="#1d6f86" stroke="#d9b44a" strokeWidth="2.5" />
          <path d="M14 34 Q32 18 50 34 Q32 46 14 34 Z" fill="#0e3b48" stroke="#d9b44a" strokeWidth="2" />
          <circle cx="32" cy="33" r="6" fill="#d9b44a" /><circle cx="32" cy="33" r="2.5" fill="#0e3b48" />
          <path d="M32 12 V18 M22 15 L25 20 M42 15 L39 20" stroke="#d9b44a" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      ) : factionId === 'LoV' ? (
        <g fill="#c07a2a" stroke="#2a1805" strokeWidth="2" strokeLinejoin="round">
          <path d="M16 20 L32 14 L48 20 L44 34 L32 40 L20 34 Z" fill="#c07a2a" />
          <path d="M24 24 L32 20 L40 24 L38 32 L32 35 L26 32 Z" fill="#ffd700" />
          <path d="M32 40 L32 50 M26 48 L38 48" stroke="#ffd700" strokeWidth="2.5" />
        </g>
      ) : factionId === 'AdM' ? (
        <g fill="#c0392b" stroke="#1a0a05" strokeWidth="2" strokeLinejoin="round">
          <circle cx="32" cy="32" r="16" fill="#1a1a1a" stroke="#d9b44a" strokeWidth="2" />
          <path d="M32 10 L35 14 L42 12 L43 17 L49 18 L48 23 L54 26 L51 31 L55 36 L50 40 L52 45 L46 48 L46 53 L40 54 L38 59 L32 58 L26 59 L24 54 L18 53 L18 48 L12 45 L14 40 L9 36 L13 31 L10 26 L16 23 L15 18 L21 17 L22 12 L29 14 Z" fill="#b82010" stroke="#f39c12" strokeWidth="1.5" />
          <circle cx="32" cy="32" r="7" fill="#ffffff" />
          <path d="M32 25 V39 M25 32 H39" stroke="#1a1a1a" strokeWidth="2" />
        </g>
      ) : factionId === 'DRU' ? (
        <g fill="#113a35" stroke="#041210" strokeWidth="2" strokeLinejoin="round">
          <path d="M32 10 L44 26 L38 28 L48 44 L32 54 L16 44 L26 28 L20 26 Z" fill="#1b524b" />
          <path d="M32 18 L36 32 L32 46 L28 32 Z" fill="#2dd4bf" />
          <circle cx="32" cy="32" r="3" fill="#ffffff" />
        </g>
      ) : factionId === 'CD' ? (
        <g fill="#991b1b" stroke="#f59e0b" strokeWidth="2" strokeLinejoin="round">
          <circle cx="32" cy="32" r="8" fill="#450a0a" stroke="#f59e0b" strokeWidth="2" />
          <path d="M32 8 L35 18 L32 16 L29 18 Z M32 56 L35 46 L32 48 L29 46 Z M8 32 L18 35 L16 32 L18 29 Z M56 32 L46 35 L48 32 L46 29 Z M15 15 L25 21 L23 19 L21 25 Z M49 15 L43 25 L41 23 L47 21 Z M15 49 L21 39 L23 41 L17 43 Z M49 49 L39 43 L41 41 L43 47 Z" fill="#ef4444" />
          <path d="M32 16 V48 M16 32 H48 M21 21 L43 43 M21 43 L43 21" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" />
          <circle cx="32" cy="32" r="3" fill="#fef08a" />
        </g>
      ) : factionId === 'GC' ? (
        <g fill="#581c87" stroke="#c084fc" strokeWidth="2" strokeLinejoin="round">
          <circle cx="32" cy="32" r="14" fill="#3b0764" stroke="#c084fc" strokeWidth="2" />
          <path d="M32 14 C42 14 48 24 46 36 C44 46 34 50 32 50 C30 50 20 46 18 36 C16 24 22 14 32 14 Z" fill="none" stroke="#e9d5ff" strokeWidth="2.5" />
          <path d="M32 18 C38 22 40 30 38 38 C36 44 32 46 32 46 C32 46 28 44 26 38 C24 30 26 22 32 18 Z" fill="#a855f7" />
          <circle cx="32" cy="28" r="3" fill="#fbcfe8" />
          <path d="M22 24 L14 18 M42 24 L50 18 M20 36 L12 38 M44 36 L52 38" stroke="#c084fc" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      ) : factionId === 'NEC' ? (
        <g fill="#052e16" stroke="#22c55e" strokeWidth="2" strokeLinejoin="round">
          <circle cx="32" cy="22" r="8" fill="#14532d" stroke="#4ade80" strokeWidth="2" />
          <path d="M32 30 V52 M24 38 H40 M26 52 H38" stroke="#4ade80" strokeWidth="3" strokeLinecap="round" />
          <path d="M22 22 L14 30 M42 22 L50 30" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" />
          <circle cx="32" cy="22" r="3" fill="#86efac" />
        </g>
      ) : factionId === 'GK' ? (
        <g fill="#1e293b" stroke="#38bdf8" strokeWidth="2" strokeLinejoin="round">
          <path d="M32 10 L46 16 L44 38 Q42 48 32 54 Q22 48 20 38 L18 16 Z" fill="#0f172a" stroke="#94a3b8" strokeWidth="2" />
          <path d="M32 16 V46 M24 22 H40 M30 46 H34" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="32" cy="16" r="2.5" fill="#e0f2fe" />
        </g>
      ) : (
        <g fill="none" stroke="#b0b0b0" strokeWidth="3"><circle cx="32" cy="32" r="12" /><path d="M32 12 V20 M32 44 V52 M12 32 H20 M44 32 H52" /></g>
      )}
    </svg>
  );
}

/** Wide picture block for a unit row: the user's photo, or the token art. */
export function UnitArt({ sheet }: { sheet?: DatasheetData }) {
  usePortraitsVersion();
  const photo = sheet ? getPortrait(sheet.name) : undefined;
  const kind = sheet ? tokenKind(sheet.keywords, sheet.factionKeywords) : 'generic';
  return (
    <div className={`ab-art k-${kind}`}>
      {photo ? <img src={photo} alt="" /> : <svg viewBox="0 0 100 100" aria-hidden="true"><use href={`#tok-${kind}`} x="18" y="14" width="64" height="72" /></svg>}
    </div>
  );
}

/** "2× Fragstorm grenade launcher + Storm shield" */
const itemsLabel = (items: string[]) => [...new Set(items)].map((n) => { const k = items.filter((x) => x === n).length; return k > 1 ? `${k}× ${n}` : n; }).join(' + ');

function scopeLabel(o: WargearOption, max: number) {
  const once = max > 1 && onceEach(o) ? ', each option once' : '';
  const perIt = optPerItem(o);
  if (perIt) return `1 per ${perIt} (max ${max})`;
  if (o.stack) return `up to ${max}${once}`;
  if (o.scope === 'all') return 'whole unit';
  if (o.scope === 'perN') return `${max} per ${o.per} models${once}`;
  if (o.scope === 'any') return `any number (${max})`;
  if (o.scope === 'upTo' && max > 1) return `up to ${max} models${once}`;
  return '';
}
/** "Duplicates are not allowed": each choice of the option at most once (per model for "any number of models"). */
const onceEach = (o: WargearOption) => !!o.distinct && o.scope !== 'any' && o.scope !== 'all';

/** Wargear choices of one list entry: swaps, extra weapons, "pick two from the list", add-on models. */
export function WargearEditor({ sheet, u, onChange }: { sheet: DatasheetData; u: ArmyUnitEntry; onChange: (patch: Partial<ArmyUnitEntry>) => void }) {
  const opts = sheet.wargearOptions ?? [];
  const addons = addonLines(sheet);
  const lines = loadoutLines(sheet);
  if (!opts.length && !addons.length && !lines.length) return null;
  const picks = u.wargear ?? defaultWargear(sheet, u).wargear ?? [];
  const cost = (items: string[]) => items.reduce((a, n) => a + (sheet.wargearCosts?.find((c) => wkey(c.name) === wkey(n))?.pts ?? 0), 0);
  // what a swap changes per model: what it gains minus what it gives up (claws for hammer + shield: −5)
  const costTag = (items: string[], instead: string[] = []) => {
    const c = cost(items) - cost(instead);
    if (!c) return null;
    const tag = c > 0 ? `+${c}` : `−${-c}`;
    return <span className={`wg-cost ${c < 0 ? 'less' : ''}`}>{tag}/model</span>;
  };
  const withOpt = (opt: number, next: WargearPick[]) => [...picks.filter((p) => p.opt !== opt), ...next];
  const put = (opt: number, next: WargearPick[]) => onChange({ wargear: withOpt(opt, next) });
  // a choice the card forbids here ("once per unit", "cannot be replaced") cannot be pressed
  const broken = wargearProblems(sheet, { ...u, wargear: picks }).length;
  const fits = (opt: number, next: WargearPick[]) => wargearProblems(sheet, { ...u, wargear: withOpt(opt, next) }).length <= broken;
  const single = sheet.models.length === 1 && (sheet.composition.length <= 1);
  return (
    <div className="field">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <span>Wargear {sheet.wargearCosts?.some((c) => !addons.some((a) => a.name === c.name)) ? <span className="tiny muted">(some weapons cost points (shown as +pts each))</span> : null}</span>
      </div>
      {lines.length > 0 && (() => {
        // each model takes one loadout line: adding one moves a model over from the biggest other line
        const now = Object.fromEntries(lines.map((l) => [l.name, 0])) as Record<string, number>;
        for (const p of distributeModels(sheet, u.models, u.comp)) if (p.comp) now[p.comp] = p.count;
        const move = (to: string, from?: string) => {
          const giver = from ?? lines.filter((l) => l.name !== to && now[l.name] > l.min).sort((a, b) => now[b.name] - now[a.name])[0]?.name;
          if (!giver) return;
          onChange({ comp: { ...now, [to]: now[to] + 1, [giver]: now[giver] - 1 } });
        };
        const taker = (from: string) => lines.filter((l) => l.name !== from && now[l.name] < l.max).sort((a, b) => (b.max - now[b.name]) - (a.max - now[a.name]))[0]?.name;
        return lines.map((l) => (
          <div key={l.name} className="wg-step">
            <span className="grow">{l.name} <span className="tiny muted">max {l.max}</span></span>
            <button type="button" aria-label={`Remove ${l.name}`} disabled={now[l.name] <= l.min || !taker(l.name)} onClick={() => { const t = taker(l.name); if (t) move(t, l.name); }}>−</button>
            <b>{now[l.name]}</b>
            <button type="button" aria-label={`Add ${l.name}`} disabled={now[l.name] >= l.max || !lines.some((o) => o.name !== l.name && now[o.name] > o.min)} onClick={() => move(l.name)}>+</button>
          </div>
        ));
      })()}
      {opts.map((o, i) => {
        const max = wargearMax(sheet, o, u.models, u.addons, picks);
        const mine = picks.filter((p) => p.opt === i);
        const used = mine.reduce((a, p) => a + p.count, 0);
        const who = o.who !== '*' && !single ? `${o.who}: ` : '';
        const head = `${who}${o.replace.length ? `${itemsLabel(o.replace)} →` : 'Add'}`;
        if (max <= 0) {
          const perIt = optPerItem(o);
          const req = optRequires(o);
          const notReq = optRequiresNot(o);
          const reqItem = perIt ?? req[0];
          const reason = reqItem
            ? `requires ${reqItem}`
            : notReq.length
            ? `unavailable with ${notReq.join('/')}`
            : o.minModels
            ? `needs ${o.minModels}+ models`
            : 'not available with current loadout';
          return (
            <div key={i} className="wg-opt off">
              <div className="wg-head">{head}</div>
              <div className="tiny muted">{reason}</div>
            </div>
          );
        }
        const pickSel = mine.find((p) => p.choice < 0);
        const pickDefault = (): string[] => (o.pickFrom ?? []).slice(0, o.pick ?? 2);
        const radio = (max === 1 && o.scope !== 'any') || o.scope === 'all';
        return (
          <div key={i} className="wg-opt">
            <div className="wg-head">{head} <span className="tiny muted">{scopeLabel(o, max)}</span></div>
            {radio && o.choices.length > 8 && !o.pick ? (() => {
              // a long list of whole loadouts (the Lieutenant has 27): pick weapon by weapon, each step offering only
              // what a legal loadout allows after the ones before it
              const all = [o.replace, ...o.choices];
              const cur = mine.length ? o.choices[mine[0].choice] : o.replace;
              const len = Math.max(...all.map((c) => c.length));
              const same = (a: string[], b: string[], n: number) => a.slice(0, n).every((x, k) => x === b[k]);
              const choose = (k: number, v: string | undefined) => {
                const fits = all.map((c, ci) => ({ c, ci })).filter(({ c }) => same(c, cur, k) && c[k] === v);
                // keep as much of the rest of the current loadout as still fits
                const best = fits.sort((a, b) => b.c.filter((x, j) => j > k && x === cur[j]).length - a.c.filter((x, j) => j > k && x === cur[j]).length)[0];
                if (!best) return;
                put(i, best.ci === 0 ? [] : [{ opt: i, choice: best.ci - 1, count: 1 }]);
              };
              return Array.from({ length: len }, (_, k) => {
                const vals = [...new Set(all.filter((c) => same(c, cur, k)).map((c) => c[k]))];
                if (vals.length < 2 && vals[0] === cur[k]) return null;
                return (
                  <div key={k} className="wg-chips">
                    {vals.map((v) => (
                      <button type="button" key={v ?? '-'} className={v === cur[k] ? 'on' : ''} onClick={() => choose(k, v)}>{v ?? 'None'}{v && v !== cur[k] ? costTag([v], cur[k] ? [cur[k]] : []) : null}</button>
                    ))}
                  </div>
                );
              });
            })() : radio ? (
              <div className="wg-chips">
                <button type="button" className={!mine.length ? 'on' : ''} onClick={() => put(i, [])}>{o.replace.length ? 'Keep' : 'None'}</button>
                {o.choices.map((c, ci) => {
                  const on = mine.some((p) => p.choice === ci);
                  const take = [{ opt: i, choice: ci, count: o.scope === 'all' ? max : 1 }];
                  return (
                    <button
                      type="button"
                      key={ci}
                      className={on ? 'on' : ''}
                      disabled={!on && !fits(i, take)}
                      onClick={() => put(i, on ? [] : take)}
                    >
                      {itemsLabel(c)}{costTag(c, o.replace)}
                    </button>
                  );
                })}
                {o.pick && (
                  <button
                    type="button"
                    className={pickSel ? 'on' : ''}
                    onClick={() => put(i, pickSel ? [] : [{ opt: i, choice: -1, count: 1, picks: pickDefault() }])}
                  >
                    Select {o.pick} from the list
                  </button>
                )}
              </div>
            ) : (
              o.choices.map((c, ci) => {
                const cur = mine.find((p) => p.choice === ci)?.count ?? 0;
                const setN = (n: number) => put(i, [...mine.filter((p) => p.choice !== ci), ...(n > 0 ? [{ opt: i, choice: ci, count: n }] : [])]);
                // one more of this choice; when no model is left for it, it is taken from another choice
                const added = (): WargearPick[] | null => {
                  if (onceEach(o) && cur >= 1) return null;
                  const up = (list: WargearPick[]) => (cur > 0 ? list.map((p) => (p.choice === ci ? { ...p, count: p.count + 1 } : p)) : [...list, { opt: i, choice: ci, count: 1 }]);
                  if (used < max && fits(i, up(mine))) return up(mine);
                  const other = mine.find((p) => p.choice !== ci && p.count > 0);
                  return other && cur < max ? up(mine.map((p) => (p.choice === other.choice ? { ...p, count: p.count - 1 } : p))).filter((p) => p.count > 0) : null;
                };
                const next = added();
                const canAdd = !!next && fits(i, next);
                return (
                  <div key={ci} className="wg-step">
                    <span className="grow">{itemsLabel(c)}{costTag(c, o.replace)}</span>
                    <button type="button" aria-label={`Remove ${itemsLabel(c)}`} disabled={cur <= 0} onClick={() => setN(cur - 1)}>−</button>
                    <b>{cur}</b>
                    <button type="button" aria-label={`Add ${itemsLabel(c)}`} disabled={!canAdd} onClick={() => next && put(i, next)}>+</button>
                  </div>
                );
              })
            )}
            {pickSel && o.pickFrom && (
              <div className="wg-picks">
                {Array.from({ length: o.pick ?? 2 }, (_, k) => (
                  <select key={k} value={pickSel.picks?.[k] ?? ''} aria-label={`Weapon ${k + 1}`} onChange={(e) => {
                    const next = [...(pickSel.picks ?? pickDefault())];
                    next[k] = e.target.value;
                    put(i, [{ ...pickSel, picks: next }]);
                  }}>
                    {o.pickFrom!.map((n) => <option key={n} value={n}>{n}{cost([n]) ? ` (+${cost([n])})` : ''}</option>)}
                  </select>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {addons.map((a) => {
        const on = (u.addons ?? []).includes(a.name);
        return (
          <div key={a.name} className="wg-opt">
            <div className="wg-head">Additional models</div>
            <div className="wg-chips">
              <button type="button" className={!on ? 'on' : ''} onClick={() => onChange({ addons: (u.addons ?? []).filter((x) => x !== a.name) })}>None</button>
              <button type="button" className={on ? 'on' : ''} onClick={() => onChange({ addons: [...(u.addons ?? []).filter((x) => x !== a.name), a.name] })}>+1 {a.name}<span className="wg-cost">+{a.pts}</span></button>
            </div>
          </div>
        );
      })}
      <details>
        <summary className="tiny">Wargear options (datasheet text)</summary>
        {sheet.options.map((t, k) => <div key={k} className="tiny">• {t}</div>)}
      </details>
    </div>
  );
}

export function ArmyBuilder({ list, onChange, onDone, startPicker, onDelete }: Props) {
  const [index, setIndex] = useState<FactionIndex | null>(null);
  const [rawFaction, setFaction] = useState<FactionData | null>(null);
  const faction = useMemo(() => rawFaction && forChapter(rawFaction, list.subfaction), [rawFaction, list.subfaction]);
  const [tab, setTab] = useState<'list' | 'detachment'>('list');
  // the rules page sits to the right of the list: it slides in from the right, the list comes back from the left
  const goTab = (t: 'list' | 'detachment') => { if (t !== tab) setTab(t); };
  // the two pages sit side by side in one pager; a sideways swipe drags both with the finger and the next one is already there
  // (owner, 7 Dec 2026: "can the pages be joined?"). The CSS variable --dx is the finger's distance; the panes move by it.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onSwipeStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    // not from the screen's left edge (the browser's own back swipe) or inside a field or a sideways scroller
    const el = e.target as HTMLElement;
    swipe.current = t.clientX < 24 || el.closest('input, select, textarea, .ab-section-tabs, .chips, .seg') ? null : { x: t.clientX, y: t.clientY };
  };
  const dragPager = (el: HTMLElement, dx: number | null) => {
    if (dx === null) { el.classList.remove('drag'); el.style.removeProperty('--dx'); return; }
    el.classList.add('drag'); el.style.setProperty('--dx', `${dx}px`);
  };
  const onSwipeMove = (e: React.TouchEvent) => {
    const st = swipe.current;
    if (!st) return;
    const dx = e.touches[0].clientX - st.x, dy = e.touches[0].clientY - st.y;
    // only toward the other page, and only once the move is clearly sideways
    if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5 || (dx < 0) !== (tab === 'list')) return;
    const w = (e.currentTarget as HTMLElement).clientWidth;
    dragPager(e.currentTarget as HTMLElement, tab === 'list' ? Math.max(dx, -w) : Math.min(dx, w));
  };
  const onSwipeEnd = (e: React.TouchEvent) => {
    const st = swipe.current; swipe.current = null;
    const el = e.currentTarget as HTMLElement;
    dragPager(el, null); // the panes glide to where they belong (the CSS transition)
    if (!st || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - st.x, dy = e.changedTouches[0].clientY - st.y;
    if (Math.abs(dx) >= 70 && Math.abs(dx) >= Math.abs(dy) * 2 && (dx < 0) === (tab === 'list')) goTab(tab === 'list' ? 'detachment' : 'list');
  };
  const [adding, setAdding] = useState<Section | null>(null);
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState<string | null>(null); // uid of the unit whose datasheet + settings panel is open
  const [detPicker, setDetPicker] = useState(false);
  const [openDet, setOpenDet] = useState<string | null>(null);
  const [openSecs, setOpenSecs] = useState<string[]>([]);
  const [addSizePop, setAddSizePop] = useState<{ d: DatasheetData; x: number; y: number; top: number } | null>(null); // floating unit size picker for adding
  const [pop, setPop] = useState<{ uid: string; x: number; y: number; mode?: 'squad' | 'leader' | 'support' | 'embark' | 'size' } | null>(null); // the ⋮ quick menu
  const [picker, setPicker] = useState<{ factionId: string | null } | null>(startPicker ? { factionId: null } : null); // faction → sub-faction chooser
  const [fresh, setFresh] = useState(!!startPicker); // a new army: nothing is picked and the builder stays hidden until a faction is tapped
  const [view, setView] = useState<string | null>(null);
  const [embarkKind, setEmbarkKind] = useState<'all' | 'char' | 'other'>('all'); // the Embark list: Characters / other units
  const [peek, setPeek] = useState<string | null>(null); // a datasheet opened from the ⋮ pickers (its abilities)
  const [resetArmed, setResetArmed] = useState(false);
  // the gear opens the army's Settings page: name, faction, battle size, Army rules, Share, Reset, Delete (owner, 9 Dec
  // 2026: "make the gear a Settings page"; Share / Reset / Delete moved off the top-right menu)
  // the unit just added: its + pops and the points jump, in place of the old toast (owner, 7 Dec 2026)
  const [added, setAdded] = useState<{ name: string; n: number } | null>(null);
  const [delArmed, setDelArmed] = useState(false);
  const [panelCollapse, setPanelCollapse] = useState<{ [uid: string]: { sheet?: boolean; enh?: boolean; wargear?: boolean } }>({});
  const [filterMode, setFilterMode] = useState<'kind' | 'keyword'>('kind');
  const [selectedKind, setSelectedKind] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  useEffect(() => {
    setView(null);
    setSelectedKind(null);
    setSelectedTag(null);
    setAddSizePop(null);
  }, [adding]); // the datasheet opened under a row of the add list
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => { loadIndex().then(setIndex).catch(() => setNote('Could not load the faction list')); }, []);
  useEffect(() => { setFaction(null); loadFaction(list.factionId).then(setFaction).catch(() => setNote('Could not load the faction data')); }, [list.factionId]);
  useEffect(() => { if (!added) return; const t = window.setTimeout(() => setAdded(null), 900); return () => window.clearTimeout(t); }, [added]);
  useEffect(() => { if (!note) return; const t = window.setTimeout(() => setNote(null), 2400); return () => window.clearTimeout(t); }, [note]);
  useEffect(() => {
    if (!faction || faction.id !== list.factionId) return;
    const synced = syncList(list, faction);
    if (synced !== list) onChange(synced);
  }, [faction, list, onChange]);

  const size = RULES.battleSizes.find((b) => b.id === list.battleSize) ?? RULES.battleSizes[0];
  const errors = useMemo(() => (faction ? validateList(list, faction, size) : []), [list, faction, size]);
  const pts = listPoints(list, faction ?? undefined);
  const taxes = useMemo(() => (faction ? dupTaxes(list, faction) : new Map<string, number>()), [list, faction]);
  const ptsOf = (u: ArmyUnitEntry) => unitPoints(u) + (taxes.get(u.uid) ?? 0) + (faction ? extremisPoints(u, list, faction) : 0);
  const subPoints = useMemo(() => subPointsList(list, faction, size.points, ptsOf), [list, faction, size.points]);
  const visibleSubPoints = useMemo(() => {
    return subPoints.filter((sp) => {
      // 1. If actively being used (spent > 0), show it ("ขึ้นแค่ตอนกดใช้")
      if (sp.spent > 0) return true;
      // 2. Or if it is granted by an active Detachment rule ("หรือตามกฎ Detachment เท่านั้นอ่ะ")
      if (sp.fromDetachment) {
        const normDet = sp.fromDetachment.toLowerCase().replace(/’/g, "'");
        return list.detachments.some((d) => d.toLowerCase().replace(/’/g, "'") === normDet);
      }
      // If not selected/used, don't show ("ถ้ายังไม่ได้เลือก ก็ไม่ต้อง")
      return false;
    });
  }, [subPoints, list.detachments]);
  const sheetOf = (name: string) => faction?.datasheets.find((d) => d.name === name);
  const factionName = index?.factions.find((f) => f.id === list.factionId)?.name ?? faction?.name ?? list.factionId;
  const subs = faction?.subfactions;
  const sub: SubfactionData | undefined = subs?.options.find((o) => o.keyword === list.subfaction);
  const allowed = (x: { subfaction?: string }) => !x.subfaction || x.subfaction === list.subfaction;
  // Mechanicus Allies / Wretched Thralls: listed only once their detachment is chosen
  const detAlly = (d: DatasheetData) => detachmentAllyOf(list.factionId, d);
  const offered = (d: DatasheetData) => { const a = detAlly(d); return allowed(d) && (!a || list.detachments.includes(a.det)); };
  const subTag = (k?: string) => (k ? subs?.options.find((o) => o.keyword === k)?.name ?? titleCase(k) : '');

  /** Switch faction (clears the list) or only the sub-faction (keeps what is still legal). */
  const choose = (factionId: string, subfaction?: string) => {
    setPicker(null);
    setFresh(false);
    if (factionId !== list.factionId) {
      // a brand-new army starts empty, named after its faction
      const named = startPicker && (!list.name || list.name === 'New army') ? index?.factions.find((f) => f.id === factionId)?.name ?? list.name : list.name;
      onChange({ ...list, name: named, factionId, subfaction, detachments: [], units: [] });
      return;
    }
    if (!faction) return;
    const ok = (x: { subfaction?: string }) => !x.subfaction || x.subfaction === subfaction;
    const units = list.units.filter((u) => ok(faction.datasheets.find((d) => d.name === u.datasheet) ?? {}));
    const kept = new Set(units.map((u) => u.uid));
    const detachments = list.detachments.filter((n) => ok(faction.detachments.find((d) => d.name === n) ?? {}));
    const dropped = list.units.length - units.length + list.detachments.length - detachments.length;
    onChange({ ...list, subfaction, detachments, units: units.map((u) => (u.attachTo && !kept.has(u.attachTo) ? { ...u, attachTo: undefined } : u)) });
    if (dropped) setNote(`Removed ${dropped} unit(s)/detachment(s) of another ${subs?.label ?? 'sub-faction'}`);
  };

  const set = (patch: Partial<ArmyList>) => onChange({ ...list, ...patch });
  /** Change the detachments; an enhancement that none of them has any more comes off its unit. */
  const setDets = (detachments: string[]) => {
    const has = (n: string) => !!faction?.detachments.some((d) => detachments.includes(d.name) && d.enhancements.some((e) => e.name === n));
    set({ detachments, units: list.units.map((u) => (u.enhancement && !has(u.enhancement) ? { ...u, enhancement: undefined, enhancementPts: undefined } : u)) });
  };
  /** The player's own picture for the emblem, shrunk to a small square. */
  const pickEmblem = async (f: File) => {
    const url = URL.createObjectURL(f);
    try {
      const im = new Image();
      await new Promise((ok, bad) => { im.onload = ok; im.onerror = bad; im.src = url; });
      const n = 160, c = document.createElement('canvas');
      c.width = n; c.height = n;
      const k = Math.max(n / im.width, n / im.height);
      c.getContext('2d')!.drawImage(im, (n - im.width * k) / 2, (n - im.height * k) / 2, im.width * k, im.height * k);
      const ok = setPortrait(emblemKey(list.factionId, list.subfaction), c.toDataURL('image/png'));
      setNote(ok ? 'Emblem changed (uploaded: everyone with the link sees it)' : 'Could not save the image');
    } catch { setNote('Could not read the image'); } finally { URL.revokeObjectURL(url); }
  };
  /** Update one entry; wargear choices are re-checked for the new size and their points recomputed. */
  const setUnit = (uid: string, patch: Partial<ArmyUnitEntry>) => set({ units: list.units.map((x) => {
    if (x.uid !== uid) return x;
    const d = sheetOf(x.datasheet);
    // a new size keeps the best free loadout when the player hadn't changed it (more models, more special weapons)
    const untouched = patch.models !== undefined && patch.models !== x.models
      && JSON.stringify(x.wargear ?? []) === JSON.stringify(defaultWargear(d, { ...x, wargear: undefined }).wargear ?? []);
    const next = { ...x, ...patch };
    return syncWargear(d, untouched ? defaultWargear(d, { ...next, wargear: undefined }) : next);
  }) });
  const removeUnit = (uid: string) => {
    if (menu === uid) setMenu(null);
    set({
      units: list.units
        .filter((x) => x.uid !== uid)
        .map((x) => (x.attachTo === uid ? { ...x, attachTo: undefined } : x.embarkIn === uid ? { ...x, embarkIn: undefined } : x)),
    });
  };

  const addUnit = (d: DatasheetData, chosen?: { models: number; pts: number }) => {
    const opt = chosen ?? pointsOptions(d)[0];
    if (!opt) return;
    set({ units: withUnit(list.units, syncWargear(d, defaultWargear(d, { uid: newUid('e'), datasheet: d.name, models: opt.models, pts: opt.pts }))) });
    setView(null); // adding closes the datasheet open in the add list
    setAdded((a) => ({ name: d.name, n: (a?.n ?? 0) + 1 }));
    setAddSizePop(null);
  };

  const share = async () => {
    const lines = [
      `${list.name || 'Army list'} — ${factionName}${sub ? ` (${sub.name})` : ''}`,
      `${list.detachments.join(', ') || 'No Detachment'}, ${pts}/${size.points} pts`,
      '',
      ...SECTIONS.flatMap((sec) => {
        const us = list.units.filter((u) => sectionOf(sheetOf(u.datasheet), list.factionId, list, faction) === sec.id);
        if (!us.length) return [];
        return [`${sec.title.toUpperCase()}`, ...us.map((u) => {
          const wg = wargearSummary(sheetOf(u.datasheet), u);
          return `• ${u.datasheet} (${u.models}) — ${ptsOf(u)} pts${u.warlord ? ', Warlord' : ''}${u.enhancement ? `, ${u.enhancement}` : ''}${wg ? `\n   ${wg}` : ''}`;
        }), ''];
      }),
    ].join('\n');
    // copy first (always works on a tap); then offer the share sheet if the device has one
    let copied = false;
    try { await navigator.clipboard.writeText(lines); copied = true; } catch {
      try { const t = document.createElement('textarea'); t.value = lines; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); copied = document.execCommand('copy'); t.remove(); } catch { /* no clipboard */ }
    }
    if (copied) setNote('Army list copied');
    try { if (navigator.share) { await navigator.share({ title: list.name || 'Army list', text: lines }); setNote('Army list shared'); } }
    catch (e) { if ((e as Error)?.name !== 'AbortError' && !copied) setNote('Could not share the list'); }
  };


  const unitRow = (u: ArmyUnitEntry, inGroup = false) => {
    const sheet = sheetOf(u.datasheet);
    const leads = u.attachTo ? list.units.find((b) => b.uid === u.attachTo) : undefined;
    const rides = u.embarkIn ? list.units.find((t) => t.uid === u.embarkIn) : undefined;
    // a Leader or Support starts where its squad starts: the badge shows on every row of the group
    const groupReserve = reserveOf(list, u);
    const load = faction ? transportLoads(list, faction).find((t) => t.uid === u.uid) : undefined;
    const carried = load?.riders.map((r) => list.units.find((x) => x.uid === r)?.datasheet).filter(Boolean) ?? [];
    const line = [
      u.warlord && 'Warlord', leads && !inGroup && `${supportIn(list, sheet) ? 'Support for' : 'Leading'} ${leads.datasheet}`, leads && inGroup && (supportIn(list, sheet) ? 'Support' : 'Leader'),
      rides && (inGroup ? 'Embarked' : `Starts embarked in ${rides.datasheet}`),
      load && (carried.length ? `Carrying ${carried.join(', ')} (${load.pools ? load.pools.map((p) => `${p.used}/${p.capacity}`).join(', ') : `${load.used}/${load.capacity}`})` : `Empty (${load.pools ? load.pools.map((p) => `0/${p.capacity}`).join(', ') : `0/${load.capacity}`})`),
      groupReserve === 'deepstrike' && 'Deep Strike',
      groupReserve === 'reserves' && 'Strategic Reserves',
    ].filter(Boolean).join(', ');
    const wg = wargearSummary(sheet, u);
    const wrong = sheet && !allowed(sheet);
    const isEpic = !!sheet?.keywords.includes('EPIC HERO');
    const isAircraft = !!sheet?.keywords.includes('AIRCRAFT');
    // a split unit (Combat Squads ...) shows as the two units it becomes: the first with the rest, the second with the lower half (the engine
    // splits the same way); both open the same unit, and the points are shown on the first
    // numbered 1, 2, 3 ... through the whole list (a pair takes two numbers), not A / B, which read as two armies
    const halves = list.units.slice(0, list.units.findIndex((x) => x.uid === u.uid)).filter((x) => x.datasheet === u.datasheet && x.split && x.models >= 2).length * 2;
    const mk = (part?: 'A' | 'B') => {
      const nModels = part ? (part === 'B' ? Math.floor(u.models / 2) : u.models - Math.floor(u.models / 2)) : u.models;
      return (
      <div key={part === 'B' ? `${u.uid}-b` : u.uid} className={`ab-row ${inGroup ? 'in-group' : ''} ${menu === u.uid ? 'open' : ''}`}>
        <button type="button" className="ab-row-main" onClick={() => setMenu(menu === u.uid ? null : u.uid)}>
          <span className="ab-art-wrap"><UnitArt sheet={sheet} /></span>
          <span className="ab-row-text">
            <span className="ab-name">
              {u.datasheet}{part ? ` ${halves + (part === 'A' ? 1 : 2)}` : ''} <span className="ab-count">({part ? (part === 'B' ? Math.floor(u.models / 2) : u.models - Math.floor(u.models / 2)) : u.models})</span>
              {isEpic && <span className="ab-badge-epic">Epic Hero</span>}
              {isAircraft && <span className="ab-badge-aircraft">Aircraft</span>}
              {groupReserve === 'deepstrike' && <span className="ab-badge-res">Deep Strike</span>}
              {groupReserve === 'reserves' && <span className="ab-badge-res">Reserves</span>}
              {part && <span className="ab-badge-res">Split</span>}
            </span>
            <span className="ab-pts">
              {part === 'B' ? `points in ${halves + 1}` : `${ptsOf(u)} pts`}{taxes.get(u.uid) ? <span className="tiny muted"> (duplicate +{taxes.get(u.uid)})</span> : null}
              {sheet?.subfaction && (
                <span className={`ab-chip ${wrong ? 'bad' : ''}`}>
                  {subTag(sheet.subfaction)}
                </span>
              )}
              {!sheet && faction && (
                <span className="ab-chip bad">
                  Not in 11th edition
                </span>
              )}
            </span>
            {line && <span className="ab-sub">{line}</span>}
            {wg && <span className="ab-sub ab-wg"><Icon name="wargear" size={13} /> {wg}</span>}
            <span className="ab-sub-line">{[nModels > 1 && `${nModels} models`, line, wg?.toLowerCase()].filter(Boolean).join(', ')}</span>
            {u.enhancement && <span className="ab-enh ab-enh-row"><Icon name="enhancement" size={12} />{u.enhancement}</span>}
          </span>
          <span className="army-side ab-row-side">{part === 'B' ? <span>in {halves + 1}</span> : <><b className="num">{ptsOf(u)}</b><span>pts</span></>}</span>
        </button>
        <button type="button" className="ab-kebab" aria-label={`Options for ${u.datasheet}`} onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPop({ uid: u.uid, x: r.right, y: r.bottom });
        }}><Icon name="more" size={22} /></button>
      </div>
      );
    };
    const splitNow = !!u.split && (u.models >= 2);
    const row = splitNow ? [mk('A'), mk('B')] : mk();
    return menu === u.uid ? [...(Array.isArray(row) ? row : [row]), unitPanel(u)] : row;
  };

  const listTab = () => (
    <>
      {errors.length > 0 && (
        <div className="ab-errors">
          {/* the same message can repeat (four empty Chimeras): a key made of the text alone is duplicated, and React then leaves stale rows behind when the tab changes */}
          {errors.map((e, i) => (
            <div key={`${i}:${e}`}>{e}</div>
          ))}
        </div>
      )}
      {SECTIONS.filter((sec) => sec.id !== 'allies' || faction?.datasheets.some((d) => d.ally || (detAlly(d) && offered(d))) || list.units.some((u) => sectionOf(sheetOf(u.datasheet), list.factionId, list, faction) === 'allies')).map((sec) => {
        // a unit with its Leader / Support shows as one card, in the section of its (first) character
        const joined = (b: ArmyUnitEntry) => list.units.filter((c) => c.attachTo === b.uid);
        const homeOf = (u: ArmyUnitEntry): string => {
          const body = u.attachTo ? list.units.find((b) => b.uid === u.attachTo) : undefined;
          if (body) return homeOf(body);
          const first = joined(u)[0];
          return sectionOf(sheetOf((first ?? u).datasheet), list.factionId, list, faction);
        };
        const inRide = (u: ArmyUnitEntry) => !!u.embarkIn && list.units.some((t) => t.uid === u.embarkIn);
        const us = list.units.filter((u) => (!u.attachTo || !list.units.some((b) => b.uid === u.attachTo)) && !inRide(u) && homeOf(u) === sec.id);
        const bySupport = (a: ArmyUnitEntry, b: ArmyUnitEntry) => Number(!!supportIn(list, sheetOf(a.datasheet))) - Number(!!supportIn(list, sheetOf(b.datasheet)));
        // a squad with its characters: Leader, Support, then the squad
        // a joiner can itself carry joiners (Ogryn Bodyguard and Nork Deddog join a Command Squad that joins an Infantry Squad): their rows come first, so none disappears
        const squadRows = (u: ArmyUnitEntry, inGroup: boolean, depth = 0): React.ReactNode[] => [...(depth < 4 ? joined(u).sort(bySupport).flatMap((c) => squadRows(c, true, depth + 1)) : []), unitRow(u, inGroup || joined(u).length > 0)];

        const renderSquad = (u: ArmyUnitEntry) => {
          // a transport shows the units that start the battle inside it in its own card
          const riders = list.units.filter((r) => !r.attachTo && (r.embarkIn === u.uid || list.units.some((c) => c.attachTo === r.uid && c.embarkIn === u.uid)));
          if (!joined(u).length && !riders.length) return unitRow(u);
          return (
            <div key={u.uid} className="ab-group">
              {squadRows(u, true)}
              {riders.map((r) => <div key={`ride-${r.uid}`} className="ab-ride">{squadRows(r, true)}</div>)}
            </div>
          );
        };

        return (
          <section key={sec.id} className="ab-section">
            <div className="ab-section-head">
              <span>{sec.title}</span>
              <button type="button" className="ab-add" aria-label={`Add ${sec.title}`} onClick={() => { setQ(''); setAdding(sec.id); }}>+</button>
            </div>
            {us.map(renderSquad)}
          </section>
        );
      })}
    </>
  );

  const toggleSec = (k: string) => setOpenSecs((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]));
  /** One collapsible block of the Detachment tab (Detachment Rule, Enhancements …). */
  const dSection = (k: string, title: string, body: React.ReactNode, count?: number) => (
    <div key={k} className="dt-sec">
      <button type="button" className="dt-sec-head" onClick={() => toggleSec(k)}>
        <span className="grow">{title}{count !== undefined && <span className="muted"> ({count})</span>}</span>
        <span className={`dt-chev ${openSecs.includes(k) ? 'up' : ''}`}><Icon name="down" size={18} /></span>
      </button>
      {openSecs.includes(k) && <div className="dt-sec-body">{body}</div>}
    </div>
  );
  const ruleNames = useMemo(() => (faction ? [...faction.datasheets.map((d) => d.name), ...faction.detachments.flatMap((d) => [...d.stratagems.map((st) => st.name), ...d.enhancements.map((e) => e.name), ...d.rules.map((r) => r.name)]), ...faction.armyRules.map((r) => r.name)] : []), [faction]);
  const chosenDets = faction ? list.detachments.map((n) => faction.detachments.find((d) => d.name === n)).filter((d): d is NonNullable<typeof d> => !!d) : [];
  const detachmentTab = () => faction && (
    <>
      {/* the army's own line is on the list page (name, points, Force Disposition): here only what the rules are for,
          and the way to change the Detachment said in words (it was a bare gear) */}
      <div className="dt-top">
        <label className="dt-emblem" aria-label={PHOTO_EDIT ? 'Change emblem' : 'Emblem'}>
          <Emblem factionId={list.factionId} color={sub?.color} sub={list.subfaction} />
          {PHOTO_EDIT && <span className="dt-emblem-cam"><Icon name="camera" size={14} /></span>}
          {PHOTO_EDIT && <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pickEmblem(f); }} />}
        </label>
        <div className="grow dt-top-text">
          {/* only the Detachment here; the faction is changed on the army's Settings page (owner, 9 Dec 2026) */}
          <div className="dt-faction">{factionName}{sub ? `, ${sub.name}` : ''}</div>
          <div className="dt-det">{chosenDets.map((d) => d.name).join(' + ') || (list.factionId === 'TL' ? 'Towering Example (No Detachment)' : 'No Detachment selected')}</div>
          {chosenDets.length > 0 && <div className="tiny muted">{chosenDets.reduce((x, d) => x + d.dp, 0)}/{size.dp} Detachment Points</div>}
        </div>
      </div>
      {/* the army's settings are on this page; the gear comes here (owner, 9 Dec 2026: "no separate page") */}
      <section className="ab-set-group dt-set" aria-label="Army">
        <label className="ab-set-row">
          <span className="ab-set-label">Name</span>
          <input className="ab-set-input" value={list.name} placeholder="Army name" onChange={(e) => set({ name: e.target.value })} />
        </label>
        <button type="button" className="ab-set-row" onClick={() => setPicker({ factionId: subs ? list.factionId : null })}>
          <span className="ab-set-label">Faction</span>
          <span className="ab-set-value">{factionName}{subs ? `, ${sub?.name ?? `No ${subs.label}`}` : ''}</span>
          <Icon name="next" size={16} />
        </button>
        <label className="ab-set-row">
          <span className="ab-set-label">Battle size</span>
          <select className="ab-set-select" value={list.battleSize} onChange={(e) => set({ battleSize: e.target.value })}>
            {RULES.battleSizes.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.points} pts)</option>)}
          </select>
          <Icon name="next" size={16} />
        </label>
        {faction.detachments.length > 0 && (
          <button type="button" className="ab-set-row" onClick={() => setDetPicker(true)}>
            <span className="ab-set-label">Detachment</span>
            <span className="ab-set-value">{list.detachments.join(' + ') || 'None'}</span>
            <Icon name="next" size={16} />
          </button>
        )}
      </section>
      {chosenDets.length > 0 && dSection('rule', 'Detachment Rule', chosenDets.map((d) => <div key={d.name} className="rl-det">{chosenDets.length > 1 && <div className="rl-det-head">{d.name}</div>}<RuleCards rules={d.rules} names={ruleNames} /></div>))}
      {chosenDets.length > 0 && dSection('enh', 'Enhancements', chosenDets.map((d) => <div key={d.name} className="rl-det">{chosenDets.length > 1 && <div className="rl-det-head">{d.name}</div>}<EnhTable enh={d.enhancements} names={ruleNames} /></div>), chosenDets.reduce((a, d) => a + d.enhancements.length, 0))}
      {chosenDets.length > 0 && dSection('strat', 'Stratagems', <StratTable strats={chosenDets.flatMap((d) => d.stratagems)} names={ruleNames} source={chosenDets.length > 1 ? (st) => chosenDets.find((d) => d.stratagems.some((x) => x.name === st.name))?.name ?? '' : undefined} />, chosenDets.reduce((a, d) => a + d.stratagems.length, 0))}
      {dSection('core', 'Core Stratagems', <StratTable strats={RULES.coreStratagems} names={ruleNames} />)}
      {dSection('army', 'Army Rule', chapterRules(faction.armyRules, list.subfaction).map((r) => (
        <div key={r.name} className="dt-card">
          <div className="dt-card-head"><b>{r.name}</b></div>
          <div className="dt-card-text rt-wrap"><RuleText text={r.text} names={ruleNames} /></div>
        </div>
      )))}
      <section className="ab-set-group dt-set" aria-label="List">
        <button type="button" className="ab-set-row ab-set-act" onClick={() => void share()}><Icon name="upload" size={20} /><span className="ab-set-label">Share army list</span></button>
        {list.units.length > 0 && (
          <button type="button" className="ab-set-row ab-set-act danger" onClick={() => {
            if (!resetArmed) { setResetArmed(true); return; }
            setResetArmed(false); set({ units: [], detachments: [] });
          }}><Icon name="clean" size={20} /><span className="ab-set-label">{resetArmed ? 'Tap again to empty the roster' : 'Reset roster'}</span></button>
        )}
        {onDelete && (
          <button type="button" className="ab-set-row ab-set-act danger" onClick={() => { if (!delArmed) { setDelArmed(true); return; } setDelArmed(false); onDelete(); }}>
            <Icon name="delete" size={20} /><span className="ab-set-label">{delArmed ? 'Tap again to delete this army' : 'Delete army'}</span>
          </button>
        )}
      </section>
    </>
  );

  /** The Detachments page: every detachment of the faction, open one to read it, tick one to use it. */
  const detPickerPage = () => {
    if (!detPicker || !faction) return null;
    const subPriority = (d: { subfaction?: string }) => {
      if (list.subfaction && d.subfaction === list.subfaction) return 0;
      if (!d.subfaction) return 1;
      return 2;
    };
    const dets = faction.detachments.filter((d) => d.forceDisposition && (allowed(d) || list.detachments.includes(d.name)))
      // selected subfaction detachments first, then generic/faction-wide, then others
      .sort((a, b) => {
        const pA = subPriority(a);
        const pB = subPriority(b);
        if (pA !== pB) return pA - pB;
        return (a.subfaction ?? '').localeCompare(b.subfaction ?? '') || a.name.localeCompare(b.name);
      });
    const groupName = (k?: string) => (k ? subTag(k) : `${factionName} detachments`);
    // Detachment Points: picks add up to the battle size's DP (one detachment alone may cost more)
    const dpOf = (n: string) => faction.detachments.find((x) => x.name === n)?.dp ?? 0;
    const used = list.detachments.reduce((a, n) => a + dpOf(n), 0);
    const fits = (d: { dp: number }) => !list.detachments.length || used + d.dp <= size.dp;
    const dispOf = (d: { forceDisposition?: string | null }) => d.forceDisposition ?? '';
    // only the Detachments here (owner, 9 Dec 2026: faction and battle size are on the army's Settings page). An iPhone
    // grouped list: one card per group with hairlines, the round check picks, a tap on the name opens the rules under it
    // (the small > alone was hard to hit), and a Detachment that does not fit the points left has its DP struck through.
    const groups: { key: string; items: typeof dets }[] = [];
    for (const d of dets) {
      const k = d.subfaction ?? '';
      if (groups.at(-1)?.key === k) groups.at(-1)!.items.push(d); else groups.push({ key: k, items: [d] });
    }
    return (
      <div className="tray-backdrop" onClick={() => setDetPicker(false)}>
        <div className="tray dtp" onClick={(e) => e.stopPropagation()}>
          <div className="row dtp-top">
            <div className="sheet-title grow"><b>Detachments</b></div>
            <button className="btn small ghost" onClick={() => setDetPicker(false)}>Done</button>
          </div>
          <p className="dtp-foot">
            <b className="num">{used}</b> of {size.dp} Detachment Points used ({size.name}). Pick as many as fit.
            {list.detachments.length > 1 && ' The army takes the Force Disposition of the first one.'}
            {subs && !sub && ` Only generic Detachments show until you choose a ${subs.label} (army Settings).`}
          </p>
          {groups.map((g) => (
            <Fragment key={g.key || 'all'}>
              {groups.length > 1 && <div className="dtp-head">{groupName(g.key || undefined)}</div>}
              <div className="dtp-group">
                {g.items.map((d) => {
                  const on = list.detachments.includes(d.name);
                  // a unique tag shared with a chosen one (MFM): picking this one takes that one out
                  const clash = on ? [] : uniqueClash(faction, list.detachments, d.name);
                  const rest = list.detachments.filter((n) => !clash.includes(n));
                  const restDp = rest.reduce((a, n) => a + dpOf(n), 0);
                  const blocked = !on && (!!clash.length || !fits(d));
                  const primary = on && list.detachments[0] === d.name;
                  const open = openDet === d.name;
                  const sec = (k: string) => openSecs.includes(`${d.name}:${k}`);
                  const toggle = () => setDets(on ? list.detachments.filter((n) => n !== d.name) : !blocked ? [...list.detachments, d.name] : rest.length && restDp + d.dp <= size.dp ? [...rest, d.name] : [d.name]);
                  return (
                    <div key={d.id} className={`dtp-item ${on ? 'on' : ''} ${blocked ? 'blocked' : ''} ${open ? 'open' : ''}`}>
                      <div className="dtp-item-row">
                        <button type="button" className="dtp-check-btn" role="checkbox" aria-checked={on} aria-label={`Use ${d.name}`} onClick={toggle}>
                          <span className="dtp-check">{on && <Icon name="check" size={15} />}</span>
                        </button>
                        <button type="button" className="dtp-open" aria-expanded={open} onClick={() => setOpenDet(open ? null : d.name)}>
                          <span className="dtp-text">
                            <span className="dtp-name">{d.name}</span>
                            <span className="dtp-meta">
                              <span className={blocked && !clash.length ? 'dtp-dp-over' : undefined}>{d.dp} DP</span>, {dispOf(d)}
                              {d.unique && `, Unique: ${titleCase(d.unique)}`}
                              {clash.length > 0 && `, replaces ${clash.join(', ')}`}
                              {d.subfaction && !allowed(d) && `, ${subTag(d.subfaction)} only`}
                            </span>
                            {primary && list.detachments.length > 1 && <span className="dtp-primary"><Icon name="leader" size={13} /> The army's Force Disposition</span>}
                          </span>
                          <span className={`dtp-chev ${open ? 'up' : ''}`} aria-hidden="true"><Icon name="down" size={16} /></span>
                        </button>
                      </div>
                      {open && (
                        <div className="dtp-body">
                          <RuleCards rules={d.rules} names={ruleNames} />
                          <button type="button" className="dt-sub" onClick={() => toggleSec(`${d.name}:enh`)}>Enhancements ({d.enhancements.length})<span className={`dt-chev ${sec('enh') ? 'up' : ''}`}><Icon name="down" size={16} /></span></button>
                          {sec('enh') && <EnhTable enh={d.enhancements} names={ruleNames} />}
                          <button type="button" className="dt-sub" onClick={() => toggleSec(`${d.name}:strat`)}>Stratagems ({d.stratagems.length})<span className={`dt-chev ${sec('strat') ? 'up' : ''}`}><Icon name="down" size={16} /></span></button>
                          {sec('strat') && <StratTable strats={d.stratagems} names={ruleNames} />}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Fragment>
          ))}
        </div>
      </div>
    );
  };

  const addSheet = () => {
    if (!adding || !faction) return null;
    const title = SECTIONS.find((x) => x.id === adding)!.title;
    const factionTags = getTacticalKeywordsForFaction(faction);

    const query = q.trim().toLowerCase();
    // every word of the search must be found somewhere on the datasheet: its name, keywords, role, ability names,
    // weapon names or the units it leads (so "Supreme Commander", "Deep Strike" or "lascannon" find units without a list to maintain)
    const words = query.split(/\s+/).filter(Boolean);
    const haystack = (d: DatasheetData) => [d.name, d.role, ...effectiveKeywords(d, list, faction), ...(d.factionKeywords ?? []), ...d.abilities.map((a) => a.name), ...d.weapons.flatMap((w) => [w.name, ...w.profiles.map((p) => p.name)]), ...(d.leads ?? [])].join('\n').toLowerCase();
    const matchesSearch = (d: DatasheetData) => {
      if (!words.length) return true;
      const h = haystack(d);
      return words.every((w) => h.includes(w));
    };

    const sheets = faction.datasheets
      .filter((d) => offered(d) && sectionOf(d, list.factionId, list, faction) === adding && matchesSearch(d) && pointsOptions(d).length)
      .sort((a, b) => (a.allyName ?? '').localeCompare(b.allyName ?? '') || KINDS.indexOf(unitKind(a, list, faction)) - KINDS.indexOf(unitKind(b, list, faction)) || Number(!!b.subfaction) - Number(!!a.subfaction) || a.name.localeCompare(b.name));

    const availableKinds = Array.from(new Set(sheets.map((d) => unitKind(d, list, faction)))).sort((a, b) => KINDS.indexOf(a) - KINDS.indexOf(b));
    const availableTags = factionTags.filter((tag) => sheets.some((d) => effectiveKeywords(d, list, faction).includes(tag)));

    const visibleSheets = sheets.filter((d) => {
      if (filterMode === 'kind' && selectedKind) return unitKind(d, list, faction) === selectedKind;
      if (filterMode === 'keyword' && selectedTag) return effectiveKeywords(d, list, faction).includes(selectedTag);
      return true;
    });

    // the allied list is grouped by the book each unit comes from
    const groupOf = (d: DatasheetData) => (
      d.ally
        ? `${d.allyName}, ${unitKind(d, list, faction)}`
        : detAlly(d)
          ? `${detAlly(d)!.rule}, ${unitKind(d, list, faction)}`
          : filterMode === 'keyword' && selectedTag
            ? `${selectedTag}, ${unitKind(d, list, faction)}`
            : unitKind(d, list, faction)
    );

    return (
      <div className="tray-backdrop" onClick={() => setAdding(null)}>
        <div className="tray ab-addsheet" onClick={(e) => e.stopPropagation()}>
          <div className="row ab-add-head">
            {/* the army's total while adding, pinned to the top of the sheet (owner, 7 Dec 2026: "always see the points") */}
            <div className="sheet-title grow"><b>Add {title}</b><span key={added ? `p${added.n}` : 'p'} className={`num ab-sheet-pts ${added ? 'bump' : ''} ${pts > size.points ? 'over' : ''}`}>{pts} / {size.points} pts</span></div>
            <button className="btn small ghost" onClick={() => setAdding(null)}>Close</button>
          </div>

          <div className="ab-section-tabs">
            {SECTIONS.filter((s) => s.id !== 'allies' || faction.datasheets.some((d) => d.ally || (detAlly(d) && offered(d)))).map((s) => (
              <button
                key={s.id}
                type="button"
                className={`ab-sec-tab ${adding === s.id ? 'active' : ''}`}
                onClick={() => {
                  setAdding(s.id);
                  setSelectedKind(null);
                  setSelectedTag(null);
                }}
              >
                {s.title}
              </button>
            ))}
          </div>

          <div className="ab-search-box">
            <Icon name="search" size={16} />
            <input className="ab-search" type="search" placeholder="Name, keyword, weapon or ability" aria-label="Search datasheets" value={q} onChange={(e) => setQ(e.target.value)} />
            {q && <button type="button" className="ab-search-x" aria-label="Clear search" onClick={() => setQ('')}><Icon name="close" size={14} /></button>}
          </div>

          <div className="ab-filter-bar">
            <div className="seg ab-filter-mode-toggle" role="group" aria-label="Filter Mode">
              <button
                type="button"
                className={filterMode === 'kind' ? 'on' : ''}
                onClick={() => { setFilterMode('kind'); setSelectedTag(null); }}
              >
                Categories
              </button>
              <button
                type="button"
                className={filterMode === 'keyword' ? 'on' : ''}
                onClick={() => { setFilterMode('keyword'); setSelectedKind(null); }}
              >
                Keywords {availableTags.length ? `(${availableTags.length})` : ''}
              </button>
            </div>

            <div className="ab-chips-scroll">
              <button
                type="button"
                className={`ab-chip-btn ${(!selectedKind && !selectedTag) ? 'active' : ''}`}
                onClick={() => { setSelectedKind(null); setSelectedTag(null); }}
              >
                All ({sheets.length})
              </button>
              {filterMode === 'kind' ? (
                availableKinds.map((k) => {
                  const count = sheets.filter((d) => unitKind(d) === k).length;
                  return (
                    <button
                      key={k}
                      type="button"
                      className={`ab-chip-btn ${selectedKind === k ? 'active' : ''}`}
                      onClick={() => setSelectedKind(selectedKind === k ? null : k)}
                    >
                      {k} ({count})
                    </button>
                  );
                })
              ) : (
                availableTags.map((tag) => {
                  const count = sheets.filter((d) => d.keywords.includes(tag)).length;
                  return (
                    <button
                      key={tag}
                      type="button"
                      className={`ab-chip-btn keyword ${selectedTag === tag ? 'active' : ''}`}
                      onClick={() => setSelectedTag(selectedTag === tag ? null : tag)}
                    >
                      {tag} ({count})
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {adding === 'allies' && (
            <div className="tiny muted">
              Allowed for this army: {[...[...new Map(faction.datasheets.filter((d) => d.ally).map((d) => [d.ally!, d])).values()].map((d) => `${d.allyName} (${ALLIES.find((a) => a.id === d.ally)?.rule})`),
                ...new Set(faction.datasheets.filter((d) => detAlly(d) && offered(d)).map((d) => `${detAlly(d)!.rule} (${detAlly(d)!.det}, up to 500 pts)`))].join(', ')}. Allies are never the Warlord.
            </div>
          )}
          <div className="ab-pick">
            {visibleSheets.map((d, i) => {
              const count = list.units.filter((u) => u.datasheet === d.name).length;
              const open = view === d.name;
              const kind = groupOf(d);
              const minPts = Math.min(...pointsOptions(d).map((o) => o.pts));
              const overPts = pts + minPts > size.points;
              return [
                (i === 0 || groupOf(visibleSheets[i - 1]) !== kind) && <div key={`kind-${kind}`} className="ab-kind">{kind}</div>,
                <div key={d.id} className={`ab-row ${open ? 'open' : ''} ${overPts ? 'over-pts' : ''}`}>
                  <button type="button" className="ab-row-main" onClick={() => setView(open ? null : d.name)}>
                    <UnitArt sheet={d} />
                    <span className="ab-row-text">
                      <span className="ab-name">{d.name}</span>
                      <span className={`ab-pts ${overPts && pointsOptions(d).length === 1 ? 'over' : ''}`}>
                        {/* with several sizes only the size that does not fit is red (owner, 7 Dec 2026) */}
                        {pointsOptions(d).length === 1 ? `${pointsOptions(d)[0].models > 1 ? `${pointsOptions(d)[0].models} models ` : ''}${pointsOptions(d)[0].pts} pts` : <>{pointsOptions(d).map((o, k) => <Fragment key={o.models}>{k > 0 && ', '}<span className={pts + o.pts > size.points ? 'ab-size-over' : undefined}>{o.models} models {o.pts}</span></Fragment>)} pts</>}
                        {overPts && <span className="ab-over-tag">over your points</span>}
                      </span>
                      {count > 0 && <span className="ab-have">x{count} already in the roster</span>}
                      <span className="ab-sub">
                        {d.subfaction && <span className="ab-chip">{subTag(d.subfaction)}</span>}
                        {d.keywords.includes('EPIC HERO') && <span className="ab-chip gold">Epic Hero</span>}
                        {d.keywords.includes('AIRCRAFT') && <span className="ab-chip aircraft">Aircraft</span>}
                        {isBattlelineUnit(d, list, faction) ? 'Battleline' : d.role}
                      </span>
                      {(() => { const t = parseTransport(d.transport); return t ? <span className="ab-sub ab-cap"><Icon name="embark" size={13} /> Transport capacity {t.capacity}</span> : null; })()}
                    </span>
                  </button>
                  <button type="button" key={added?.name === d.name ? `a${added.n}` : 'a'} className={`ab-add ${overPts ? 'over' : 'dark'} ${added?.name === d.name ? 'just-added' : ''}`} aria-label={`Add ${d.name}`}
                    onClick={(e) => {
                      const opts = pointsOptions(d);
                      if (opts.length > 1) {
                        if (addSizePop?.d.name === d.name) {
                          setAddSizePop(null);
                        } else {
                          const r = e.currentTarget.getBoundingClientRect();
                          setAddSizePop({ d, x: r.right, y: r.bottom, top: r.top });
                        }
                      } else {
                        addUnit(d);
                      }
                    }}>+</button>
                </div>,
                // the datasheet opens under its row, like in the list
                open && (
                  <div className="ab-inline" key={`peek-${d.id}`}>
                    <div className="ab-inline-body">
                      <DatasheetView sheet={d} factionId={faction.id} list={list} />
                      <button type="button" className="ab-moreinfo" onClick={() => setView(null)}>Close <Icon name="down" size={18} /></button>
                    </div>
                  </div>
                ),
              ];
            })}
            {!visibleSheets.length && <div className="ab-empty">No datasheets found matching criteria</div>}
          </div>
        </div>
      </div>
    );
  };

  const unitPanel = (u: ArmyUnitEntry) => {
    if (!faction) return null;
    const sheet = sheetOf(u.datasheet);
    const enh = enhancementOptions(list, faction, u);

    const isSheetOpen = panelCollapse[u.uid]?.sheet !== false;
    const isEnhOpen = panelCollapse[u.uid]?.enh !== false;
    const isWargearOpen = panelCollapse[u.uid]?.wargear !== false;

    const toggleSection = (section: 'sheet' | 'enh' | 'wargear') => {
      setPanelCollapse((prev) => ({
        ...prev,
        [u.uid]: {
          ...prev[u.uid],
          [section]: prev[u.uid]?.[section] !== undefined ? !prev[u.uid]?.[section] : false,
        },
      }));
    };

    return (
      <div className="ab-inline" key={`panel-${u.uid}`}>
        <div className="ab-inline-body">
          <div className="ab-collapsible-section">
            <button type="button" className="ab-section-toggle" onClick={() => toggleSection('sheet')}>
              <span className="ab-toggle-in">
                <Icon name={isSheetOpen ? "down" : "next"} size={16} />
                <span>Datasheet Profile & Rules</span>
              </span>
            </button>
            {isSheetOpen && sheet && (
              (() => {
                let models;
                try { models = buildUnits({ ...list, units: [{ ...u, attachTo: undefined }] }, faction, 0).flatMap((x) => x.models); } catch { models = undefined; }
                return <DatasheetView sheet={sheet} factionId={faction.id} list={list} variants={models && datasheetVariants(sheet, models)} counts={models && weaponCounts(models)} />;
              })()
            )}
            {isSheetOpen && !sheet && <div className="sheet-title">{u.datasheet}</div>}
          </div>


          {(enh.length > 0 || u.enhancement) && (
            <div className="ab-collapsible-section field">
              <button type="button" className="ab-section-toggle" onClick={() => toggleSection('enh')}>
                <span className="ab-toggle-in">
                  <Icon name={isEnhOpen ? "down" : "next"} size={16} />
                  <Icon name="enhancement" size={15} />
                  <span>Enhancement</span>
                  {u.enhancement && <span className="ab-badge-selected">{u.enhancement} (+{u.enhancementPts} pts)</span>}
                </span>
              </button>
              {isEnhOpen && (
                <div className="enh-list">
                  {u.enhancement && !enh.some((o) => o.name === u.enhancement) && (
                    <button type="button" className="enh-card on" onClick={() => setUnit(u.uid, { enhancement: undefined, enhancementPts: undefined })}>
                      <span className="enh-head"><b>{u.enhancement}</b><span>not in the selected Detachments, tap to remove</span></span>
                    </button>
                  )}
                  {enh.map((o) => {
                    const on = u.enhancement === o.name;
                    const taken = list.units.find((x) => x.uid !== u.uid && x.enhancement === o.name);
                    const fit = sheet ? enhancementFits(o.text, fitKeywords(sheet, list, faction, u.mark)) : null;
                    if (fit && !fit.ok && !on) return <div key={o.detachment + o.name} className="enh-card off"><span className="enh-head"><b>{o.name}</b><span>+{o.pts} pts</span></span><span className="enh-foot">Not allowed: {fit.need} only</span></div>;
                    return (
                      <button key={o.detachment + o.name} type="button" className={`enh-card ${on ? 'on' : ''} ${taken ? 'taken' : ''}`}
                        onClick={() => {
                          if (on) {
                            setUnit(u.uid, { enhancement: undefined, enhancementPts: undefined });
                          } else if (taken && !o.upgrade) {
                            set({
                              units: list.units.map((x) => {
                                if (x.uid === taken.uid) return { ...x, enhancement: undefined, enhancementPts: undefined };
                                if (x.uid === u.uid) return { ...x, enhancement: o.name, enhancementPts: o.pts };
                                return x;
                              }),
                            });
                          } else {
                            setUnit(u.uid, { enhancement: o.name, enhancementPts: o.pts });
                          }
                        }}>
                        <span className="enh-head"><b>{o.name}</b><span>{on ? <><Icon name="check" size={15} /> Selected</> : `+${o.pts} pts`}</span></span>
                        {o.text && <span className="enh-text"><Em text={o.text} names={ruleNames} /></span>}
                        <span className="enh-foot">{o.detachment}{o.upgrade ? ', Upgrade' : ''}{taken ? (o.upgrade ? `, taken by ${taken.datasheet}` : `, taken by ${taken.datasheet} (tap to transfer)`) : ''}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {sheet && sheet.abilities.some((x) => x.name === 'Daemonic Allegiance') && (
            <div className="field"><span>Daemonic Allegiance <span className="tiny muted">the god this Daemon Prince serves (keyword + bonus)</span></span>
              <div className="wg-chips">
                <button type="button" onClick={() => setUnit(u.uid, { mark: bestMark(sheet) })}>Best for this unit</button>
                {['NURGLE', 'KHORNE', 'TZEENTCH', 'SLAANESH'].map((k) => {
                  const on = (u.mark ?? 'NURGLE') === k;
                  return <button key={k} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => setUnit(u.uid, { mark: k })}>{on && <Icon name="check" size={16} />}{k.charAt(0) + k.slice(1).toLowerCase()}</button>;
                })}
              </div>
            </div>
          )}

          {sheet && list.detachments.includes('Pactbound Zealots') && markable(sheet) && !sheet.abilities.some((x) => x.name === 'Daemonic Allegiance') && (
            <div className="field"><span>Mark of Chaos <span className="tiny muted">Pactbound Zealots, after a passed Dark Pact</span></span>
              <div className="wg-chips">
                <button type="button" onClick={() => setUnit(u.uid, { mark: bestMark(sheet) })}>Best for this unit</button>
                {CHAOS_MARKS.filter((k) => !(k === 'KHORNE' && sheet.keywords.includes('PSYKER'))).map((k) => {
                  const on = (u.mark ?? 'CHAOS UNDIVIDED') === k;
                  return <button key={k} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => setUnit(u.uid, { mark: k === 'CHAOS UNDIVIDED' ? undefined : k })}>{on && <Icon name="check" size={16} />}{k.charAt(0) + k.slice(1).toLowerCase()}</button>;
                })}
              </div>
            </div>
          )}

          {sheet && Boolean((sheet.wargearOptions?.length ?? 0) > 0 || addonLines(sheet).length > 0 || loadoutLines(sheet).length > 0) && (
            <div className="ab-collapsible-section field">
              <button type="button" className="ab-section-toggle" onClick={() => toggleSection('wargear')}>
                <span className="ab-toggle-in">
                  <Icon name={isWargearOpen ? "down" : "next"} size={16} />
                  <Icon name="wargear" size={15} />
                  <b>Wargear Options</b>
                  {u.wargearPts ? <span className="ab-badge-selected">+{u.wargearPts} pts</span> : null}
                </span>
              </button>
              {isWargearOpen && <WargearEditor sheet={sheet} u={u} onChange={(patch) => setUnit(u.uid, patch)} />}
            </div>
          )}

          {(() => {
            const sp = splitRuleOf(sheet, list.detachments);
            if (!sp) return null;
            return sp.must
              ? <div className="tiny muted">{sp.name}: {sp.label}</div>
              : <button className={`btn ${u.split ? 'on' : ''}`} onClick={() => setUnit(u.uid, { split: !u.split })}>{u.split && <Icon name="check" size={16} />}{sp.name}: {sp.label}</button>;
          })()}
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
            <button type="button" className="ab-moreinfo" onClick={() => setMenu(null)}>Close <Icon name="down" size={18} /></button>
          </div>
        </div>
      </div>
    );
  };

  /** Add a new unit from a datasheet (with a chosen size) and return its uid. */
  /** A new unit goes in beside the ones of its own datasheet (first come, first placed); a datasheet not in the roster yet goes last (owner, 8 Dec 2026). */
  const withUnit = (units: ArmyUnitEntry[], e: ArmyUnitEntry): ArmyUnitEntry[] => {
    if (e.attachTo) return [...units, e];
    let at = -1;
    units.forEach((x, i) => { if (x.datasheet === e.datasheet && !x.attachTo) at = i; });
    if (at < 0) return [...units, e];
    while (at + 1 < units.length && units[at + 1].attachTo === units[at].uid) at++; // after the leaders joined to it
    return [...units.slice(0, at + 1), e, ...units.slice(at + 1)];
  };
  const newEntry = (d: DatasheetData, models?: number, patch: Partial<ArmyUnitEntry> = {}): ArmyUnitEntry | null => {
    const opt = pointsOptions(d).find((o) => o.models === models) ?? pointsOptions(d)[0];
    if (!opt) return null;
    return syncWargear(d, defaultWargear(d, { uid: newUid('e'), datasheet: d.name, models: opt.models, pts: opt.pts, ...patch }));
  };

  /**
   * The ⋮ quick menu: Add Squad (characters) / Add Leader / Add Support (squads), Leave Squad, Embark / Disembark,
   * Unit size, Warlord, Duplicate, Delete. The unit's other settings open under it when the row is tapped.
   */
  const quickMenu = () => {
    const u = pop ? list.units.find((x) => x.uid === pop.uid) : undefined;
    if (!pop || !u || !faction) return null;
    const sheet = sheetOf(u.datasheet);
    const body = u.attachTo ? list.units.find((b) => b.uid === u.attachTo) : undefined;
    const joined = list.units.filter((c) => c.attachTo === u.uid).map((c) => ({ c, d: sheetOf(c.datasheet) }));
    const rider = groupRoot(list, u); // a Leader rides with the unit it leads (and that unit with the one it leads)
    const riderSheet = sheetOf(rider.datasheet);
    // Deep Strike for the whole group: every unit has it on its datasheet or through an Enhancement (engine/army.ts deepStrikeGap)
    const hasDs = deepStrikeGap(list, faction, rider).length === 0 && !!riderSheet && groupOf(list, rider).every((c) => !!sheetOf(c.datasheet));
    const rideIn = rider.embarkIn ? list.units.find((t) => t.uid === rider.embarkIn) : undefined;
    const isTransport = !!parseTransport(sheet?.transport) || !!sheet?.keywords.includes('TRANSPORT');
    // transports this unit could ride (a full one still shows, in red) / units this transport could carry
    const rides = list.units.filter((t) => t.uid !== rider.uid && parseTransport(sheetOf(t.datasheet)?.transport))
      .map((t) => ({ t, c: embarkCheck(list, faction, rider.uid, t.uid) })).filter(({ c }) => !c.why || c.full);
    const myLoad = transportLoads(list, faction).find((t) => t.uid === u.uid);
    const riders = list.units.filter((r) => !r.attachTo && (r.embarkIn === u.uid || list.units.some((c) => c.attachTo === r.uid && c.embarkIn === u.uid)));
    const cargo = !myLoad ? [] : list.units.filter((r) => r.uid !== u.uid && !r.attachTo)
      .filter((r) => !r.embarkIn || r.embarkIn === u.uid || !list.units.some((t) => t.uid === r.embarkIn))
      .map((r) => ({ r, c: embarkCheck(list, faction, r.uid, u.uid) })).filter(({ c }) => !c.why || c.full);
    // all eligible units that can embark in this transport (even if capacity exceeded, shown as full)
    const cargoShown = cargo;
    const allFactionTransports = faction.datasheets.filter((d) => allowed(d) && parseTransport(d.transport));
    const canRideInTransportSheet = (transSheet: DatasheetData) => {
      const tInfo = parseTransport(transSheet.transport);
      if (!tInfo) return false;
      const groupSheets = [riderSheet, ...joined.map((j) => j.d)].filter((d): d is DatasheetData => !!d);
      for (const sh of groupSheets) {
        const fit = transportFit(tInfo, [...sh.keywords, ...sh.factionKeywords, sh.name]);
        if (fit.why) return false;
      }
      return true;
    };
    const compatibleFactionTransports = isTransport ? [] : allFactionTransports.filter(canRideInTransportSheet);

    const tInfoForThisTransport = parseTransport(sheet?.transport);
    const canSquadRideInThis = (squadSheet: DatasheetData) => {
      if (!tInfoForThisTransport) return false;
      const fit = transportFit(tInfoForThisTransport, [...squadSheet.keywords, ...squadSheet.factionKeywords, squadSheet.name]);
      return !fit.why;
    };
    const compatibleFactionSquads = isTransport && tInfoForThisTransport
      ? faction.datasheets.filter((d) => allowed(d) && pointsOptions(d).length > 0 && canSquadRideInThis(d))
      : [];
    const opts = sheet ? pointsOptions(sheet) : [];
    const isChar = !!sheet?.keywords.includes('CHARACTER')
      || (list.detachments.includes('Houndpack Lance') && !!sheet?.keywords.includes('WAR DOG'))
      || list.factionId === 'TL'
      || !!sheet?.keywords.includes('ADEPTUS TITANICUS')
      || !!sheet?.factionKeywords.includes('ADEPTUS TITANICUS');
    // characters that could join this squad: Leader slot, then Support slot
    const leadersFor = (support: boolean) => faction.datasheets.filter((d) => allowed(d) && sheet && canLeaderAttach(d, sheet) && supportIn(list, d) === support && pointsOptions(d).length);
    const hasLeader = joined.some((x) => x.d && !supportIn(list, x.d));
    const hasSupport = joined.some((x) => supportIn(list, x.d));
    const canLeader = !u.attachTo && !hasLeader && leadersFor(false).length > 0;
    const canSupport = !u.attachTo && !hasSupport && leadersFor(true).length > 0;
    // a Leader in a squad: Add Support works on the squad it leads
    const bodySheet = body ? sheetOf(body.datasheet) : undefined;
    const bodySupport = body && bodySheet && !supportIn(list, sheet) && !list.units.some((c) => c.attachTo === body.uid && supportIn(list, sheetOf(c.datasheet)))
      && faction.datasheets.some((d) => allowed(d) && supportIn(list, d) && canLeaderAttach(d, bodySheet) && pointsOptions(d).length);
    const bodyLeader = body && bodySheet && supportIn(list, sheet) && !list.units.some((c) => c.attachTo === body.uid && !supportIn(list, sheetOf(c.datasheet)))
      && faction.datasheets.some((d) => allowed(d) && !supportIn(list, d) && canLeaderAttach(d, bodySheet) && pointsOptions(d).length);
    const squadsFor = (sheet?.leads.length || sheet?.keywords.includes('LOYAL PROTECTOR')) && !body ? faction.datasheets.filter((d) => allowed(d) && pointsOptions(d).length > 0 && canLeaderAttach(sheet, d)) : [];
    const close = () => { setPop(null); setPeek(null); };
    const w = pop.mode && pop.mode !== 'size' ? Math.min(340, window.innerWidth - 16) : Math.min(300, window.innerWidth - 16);
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, pop.x - w));
    const top = pop.mode && pop.mode !== 'size' ? Math.max(8, Math.min(pop.y + 4, window.innerHeight * 0.15)) : Math.max(8, Math.min(pop.y + 4, window.innerHeight * 0.45));
    const maxHeight = window.innerHeight - top - 8;
    const attach = (charUid: string, bodyUid: string) => { setUnit(charUid, { attachTo: bodyUid, embarkIn: undefined }); close(); };

    /** The unit picture: tap it to read the datasheet (abilities) before adding. */
    const peekArt = (name: string) => (
      <span className="ab-pop-art" role="button" tabIndex={0} aria-label={`${name} datasheet`} onClick={(e) => { e.stopPropagation(); setPeek(name); }}>
        <UnitArt sheet={sheetOf(name)} />
      </span>
    );
    /** Who this roster unit is already joined with ("with Chaos Lord", "led by Master of Executions"). */
    const joinedNote = (x: ArmyUnitEntry) => {
      const host = x.attachTo ? list.units.find((c) => c.uid === x.attachTo) : undefined;
      const led = list.units.filter((c) => c.attachTo === x.uid).map((c) => c.datasheet);
      return host ? `Joined with ${host.datasheet}` : led.length ? `Led by ${led.join(' + ')}` : 'Not joined yet';
    };
    /** A unit already in the roster (white): tap to use it. */
    const rosterCard = (x: ArmyUnitEntry, onPick: (x: ArmyUnitEntry) => void) => (
      <button key={`has-${x.uid}`} type="button" className={`ab-pop-card has${x.attachTo || list.units.some((c) => c.attachTo === x.uid) ? ' joined' : ''}`} onClick={() => onPick(x)}>
        <span className="ab-pop-card-head">
          {peekArt(x.datasheet)}
          <span className="ab-pop-card-text">
            <span className="ab-pop-name">{x.datasheet}</span>
            <span className="ab-pop-line"><span className="ab-pop-pts">{unitPoints(x)} pts</span> <span className="muted">({x.models})</span></span>
            <span className="ab-pop-sub">{joinedNote(x)}</span>
          </span>
        </span>
      </button>
    );
    /** A datasheet to add new (grey), one + per size. */
    const newCard = (d: DatasheetData, onNew: (models: number) => void, sub?: string, fit?: { ok: boolean; text: string }) => (
      <div key={`new-${d.name}`} className={`ab-pop-card one ${fit && !fit.ok ? 'nofit' : ''}`}>
        <div className="ab-pop-card-head">
          {peekArt(d.name)}
          <div className="ab-pop-card-text">
            {/* one row: the name opens the datasheet, the sizes sit on the right (owner, 7 Dec 2026) */}
            <button type="button" className="ab-pop-name ab-pop-link" onClick={() => setPeek(d.name)}>{d.name}</button>
            {list.units.some((x) => x.datasheet === d.name) && <div className="ab-pop-sub ab-pop-have">x{list.units.filter((x) => x.datasheet === d.name).length} already in the roster</div>}
            {sub && <div className="ab-pop-sub">{sub}</div>}
            {fit && <div className={`ab-pop-fit ${fit.ok ? 'ok' : 'bad'}`} role="status">{fit.text}</div>}
          </div>
          <div className="ab-pop-sizes">
            {pointsOptions(d).map((o) => {
              // the price of one more copy, duplicate tax included (the Nth copy of some datasheets costs more)
              const tax = faction ? (dupTaxes({ ...list, units: [...list.units, { uid: '_new', datasheet: d.name, models: o.models, pts: o.pts } as ArmyUnitEntry] }, faction).get('_new') ?? 0) : 0;
              const over = pts + o.pts + tax > size.points;
              return (
                <button key={o.models} type="button" className={`ab-pop-size ${over ? 'over' : ''}`} disabled={!!fit && !fit.ok} aria-label={`Add ${d.name}, ${o.models} models, ${o.pts} points${over ? `, ${pts + o.pts - size.points} over` : ''}`} onClick={() => onNew(o.models)}>
                  <span className={`ab-pop-pts ${over ? 'over' : ''}`}>{o.pts + tax}</span><span className="muted">{pointsOptions(d).length > 1 ? ` (${o.models})` : o.models > 1 ? ` pts, ${o.models} models` : ' pts'}</span>
                  <span className={`ab-pop-plus ${over ? 'over' : ''}`}>+</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
    /** A unit card for the embark lists: picture, names, a note under them. */
    const rideCard = (key: string, sheetName: string, title: string, note: string, cls: string, disabled: boolean, onClick: () => void, val?: string, r?: ArmyUnitEntry) => {
      // the leaders riding with it (small pictures) and every enhancement in the group, so two alike squads tell apart
      const group = r ? [...list.units.filter((c) => c.attachTo === r.uid), r] : [];
      const leaders = group.slice(0, -1);
      const enh = group.filter((x) => x.enhancement).map((x) => `${x.enhancement} (${x.datasheet})`);
      return (
      <button key={key} type="button" className={`ab-pop-ride ${cls}`} disabled={disabled} onClick={onClick}>
        <span className="ab-ride-art">
          <UnitArt sheet={sheetOf(sheetName)} />
          {leaders.length > 0 && <span className="ab-ride-leads">{leaders.map((c) => <UnitArt key={c.uid} sheet={sheetOf(c.datasheet)} />)}</span>}
        </span>
        <span className="grow">{title}{enh.length > 0 && <span className="ab-pop-sub ab-ride-enh">{enh.join(', ')}</span>}{note && <span className="ab-pop-sub">{note}</span>}</span>
        {val && <span className="ab-pop-val">{val}</span>}
        {cls === 'on' && <Icon name="check" size={20} />}
      </button>
      );
    };

    let content: React.ReactNode;
    if (pop.mode === 'squad') {
      const isAlly = (d: DatasheetData) => !!(d.ally || detAlly(d));
      const existing = attachOptions(list, faction, u).filter((b) => squadsFor.some((d) => d.name === b.datasheet));
      const mainExisting = existing.filter((b) => !isAlly(sheetOf(b.datasheet)!));
      const allyExisting = existing.filter((b) => isAlly(sheetOf(b.datasheet)!));
      const mainNew = squadsFor.filter((d) => !isAlly(d));
      const allyNew = squadsFor.filter(isAlly);

      content = (
        <>
          <div className="ab-pop-head">{supportIn(list, sheet) ? 'Add Squad (as Support)' : 'Add Squad (as Leader)'}</div>
          {(mainExisting.length > 0 || mainNew.length > 0) && (
            <div className="ab-pop-tier-title">{factionName} (Main Army)</div>
          )}
          {mainExisting.map((b) => rosterCard(b, () => attach(u.uid, b.uid)))}
          {mainNew.map((d) => newCard(d, (models) => {
            const b = newEntry(d, models);
            if (!b) return;
            set({ units: withUnit(list.units.map((x) => (x.uid === u.uid ? { ...x, attachTo: b.uid, embarkIn: undefined } : x)), b) });
            close();
          }))}
          {(allyExisting.length > 0 || allyNew.length > 0) && (
            <div className="ab-pop-tier-title">Allied Squads</div>
          )}
          {allyExisting.map((b) => rosterCard(b, () => attach(u.uid, b.uid)))}
          {allyNew.map((d) => newCard(d, (models) => {
            const b = newEntry(d, models);
            if (!b) return;
            set({ units: withUnit(list.units.map((x) => (x.uid === u.uid ? { ...x, attachTo: b.uid, embarkIn: undefined } : x)), b) });
            close();
          }))}
        </>
      );
    } else if (pop.mode === 'leader' || pop.mode === 'support') {
      const support = pop.mode === 'support';
      const isAlly = (d: DatasheetData) => !!(d.ally || detAlly(d));
      const candidates = leadersFor(support);
      const existing = list.units.filter((c) => candidates.some((d) => d.name === c.datasheet) && attachOptions(list, faction, c).some((b) => b.uid === u.uid));
      const mainExisting = existing.filter((c) => !isAlly(sheetOf(c.datasheet)!));
      const allyExisting = existing.filter((c) => isAlly(sheetOf(c.datasheet)!));
      const mainNew = candidates.filter((d) => !isAlly(d));
      const allyNew = candidates.filter(isAlly);

      content = (
        <>
          <div className="ab-pop-head">{support ? 'Add Support' : 'Add Leader'}, {u.datasheet}</div>
          {(mainExisting.length > 0 || mainNew.length > 0) && (
            <div className="ab-pop-tier-title">{factionName} (Main Army)</div>
          )}
          {mainExisting.map((c) => rosterCard(c, () => attach(c.uid, u.uid)))}
          {mainNew.map((d) => newCard(d, (models) => {
            const c = newEntry(d, models, { attachTo: u.uid });
            if (!c) return;
            set({ units: [...list.units, c] });
            close();
          }))}
          {(allyExisting.length > 0 || allyNew.length > 0) && (
            <div className="ab-pop-tier-title">Allied Leaders</div>
          )}
          {allyExisting.map((c) => rosterCard(c, () => attach(c.uid, u.uid)))}
          {allyNew.map((d) => newCard(d, (models) => {
            const c = newEntry(d, models, { attachTo: u.uid });
            if (!c) return;
            set({ units: [...list.units, c] });
            close();
          }))}
        </>
      );
    } else if (pop.mode === 'embark' && myLoad) {
      // the transport's own menu: tick the units that start the battle inside it
      const kindOk = (d?: DatasheetData) => embarkKind === 'all' || !d || d.keywords.includes('CHARACTER') === (embarkKind === 'char');
      const names = (r: ArmyUnitEntry) => [...list.units.filter((c) => c.attachTo === r.uid).map((c) => c.datasheet), r.datasheet].join(' + ');
      content = (
        <>
          <div className="ab-pop-head">Embark, {u.datasheet} <span className="ab-pop-val">{myLoad.used}/{myLoad.capacity}</span></div>
          <div className="chip-picks ab-pop-kinds" role="group" aria-label="Kind of unit">
            {([['all', 'All'], ['char', 'Characters'], ['other', 'Other units']] as const).map(([k, n]) => <button key={k} type="button" className={`chip-pick${embarkKind === k ? ' on' : ''}`} aria-pressed={embarkKind === k} onClick={() => setEmbarkKind(k)}>{n}</button>)}
          </div>
          {cargoShown.length > 0 && (
            <>
              <div className="ab-pop-tier-title">Units in army</div>
              {cargoShown.filter(({ r }) => kindOk(sheetOf(r.datasheet))).map(({ r, c }) => {
                const on = r.embarkIn === u.uid;
                return rideCard(r.uid, r.datasheet, names(r), on ? `${c.need} slots, tap to disembark` : c.full ? `No room: needs ${c.need}, ${Math.max(0, c.capacity - c.used)} left` : `${c.need} slots`,
                  on ? 'on' : c.full ? 'full' : '', !on && c.full,
                  () => { setUnit(r.uid, { embarkIn: on ? undefined : u.uid }); }, undefined, r);
              })}
            </>
          )}
          {compatibleFactionSquads.length > 0 && (
            <>
              <div className="ab-pop-tier-title">{cargoShown.length > 0 ? 'Add Squad to Transport' : 'Compatible Units to Embark'}</div>
              {compatibleFactionSquads.filter(kindOk).map((d) => (
                newCard(d, (models) => {
                  const entry = newEntry(d, models, { embarkIn: u.uid });
                  if (!entry) return;
                  set({ units: withUnit(list.units, entry) });
                  close();
                })
              ))}
            </>
          )}
          {cargoShown.length === 0 && compatibleFactionSquads.length === 0 && (
            <div style={{ padding: '16px 12px', fontSize: 13, color: 'var(--text-3)', textAlign: 'center' }}>No compatible squads found.</div>
          )}
        </>
      );
    } else if (pop.mode === 'embark') {
      content = (
        <>
          <div className="ab-pop-head">Start embarked, {rider.datasheet}{body ? ` (with ${body.datasheet})` : ''}</div>
          {rides.length > 0 && (
            <>
              <div className="ab-pop-tier-title">Transports in army</div>
              {rides.map(({ t, c }) => {
                const on = rider.embarkIn === t.uid;
                return rideCard(
                  t.uid,
                  t.datasheet,
                  t.datasheet,
                  on ? 'Starts embarked, tap to disembark' : c.full ? `Full: needs ${c.need}, ${Math.max(0, c.capacity - c.used)} left` : `Needs ${c.need} slots (${c.used}/${c.capacity} used)`,
                  on ? 'on' : c.full ? 'full' : '',
                  !on && c.full,
                  () => {
                    setUnit(rider.uid, { embarkIn: on ? undefined : t.uid });
                    close();
                  },
                  `${c.used}/${c.capacity}`
                );
              })}
            </>
          )}
          {compatibleFactionTransports.length > 0 && (
            <>
              <div className="ab-pop-tier-title">{rides.length > 0 ? 'Add Transport & Embark' : 'Available Transports'}</div>
              {compatibleFactionTransports.map((d) => {
                const info = parseTransport(d.transport);
                const cap = info?.capacity ?? 0;
                // can the squad (and the leaders with it) ride this new transport? red when it does not fit
                const need = info ? riderSpace(list, faction, info, rider.uid).n : 0;
                const fit = info ? { ok: need <= cap, text: need <= cap ? `Fits: needs ${need} of ${cap}` : `Does not fit: needs ${need}, capacity ${cap}` } : undefined;
                return newCard(
                  d,
                  (models) => {
                    const trans = newEntry(d, models);
                    if (!trans) return;
                    set({
                      units: [...list.units, trans].map((x) => (x.uid === rider.uid ? { ...x, embarkIn: trans.uid } : x)),
                    });
                    close();
                  },
                  cap > 0 ? `Capacity: ${cap} models` : undefined,
                  fit
                );
              })}
            </>
          )}
          {rides.length === 0 && compatibleFactionTransports.length === 0 && (
            <div style={{ padding: '16px 12px', fontSize: 13, color: 'var(--text-3)', textAlign: 'center' }}>No compatible transports found.</div>
          )}
        </>
      );
    } else if (pop.mode === 'size') {
      content = (
        <>
          <div className="ab-pop-head">Unit size, {u.datasheet}</div>
          {opts.map((o) => {
            const delta = o.pts - (u.pts ?? 0);
            const over = pts + delta > size.points;
            return (
              <button key={o.models} type="button" className={`ab-pop-size ${u.models === o.models ? 'on' : ''} ${over ? 'over' : ''}`} onClick={() => { setUnit(u.uid, { models: o.models, pts: o.pts }); close(); }}>
                <span className={`ab-pop-pts ${over ? 'over' : ''}`}>{o.pts} pts</span> <span className="muted">({o.models})</span>
                {over && <span className="ab-over-tag">{pts + delta - size.points} pts over</span>}
                <span className="ab-pop-plus">{u.models === o.models ? <Icon name="check" size={18} /> : '+'}</span>
              </button>
            );
          })}
        </>
      );
    } else {
      content = (
        <>
          {squadsFor.length > 0 && <button type="button" onClick={() => setPop({ ...pop, mode: 'squad' })}><Icon name="plus" size={22} />Add Squad</button>}
          {canLeader && <button type="button" onClick={() => setPop({ ...pop, mode: 'leader' })}><Icon name="plus" size={22} />Add Leader</button>}
          {canSupport && <button type="button" onClick={() => setPop({ ...pop, mode: 'support' })}><Icon name="plus" size={22} />Add Support</button>}
          {bodySupport && <button type="button" onClick={() => setPop({ ...pop, uid: body!.uid, mode: 'support' })}><Icon name="plus" size={22} />Add Support <span className="ab-pop-val">{body!.datasheet}</span></button>}
          {bodyLeader && <button type="button" onClick={() => setPop({ ...pop, uid: body!.uid, mode: 'leader' })}><Icon name="plus" size={22} />Add Leader <span className="ab-pop-val">{body!.datasheet}</span></button>}
          {body && (
            <button type="button" onClick={() => { setUnit(u.uid, { attachTo: undefined }); close(); }}>
              <Icon name="leave" size={22} />Leave Squad
            </button>
          )}
          {joined.map((j) => (
            <button
              key={j.c.uid}
              type="button"
              onClick={() => {
                setUnit(j.c.uid, { attachTo: undefined });
                close();
              }}
            >
              <Icon name="leave" size={22} />Leave Squad <span className="ab-pop-val">{j.c.datasheet}</span>
            </button>
          ))}
          {riders.map((r) => (
            <button
              key={r.uid}
              type="button"
              onClick={() => {
                setUnit(r.uid, { embarkIn: undefined });
                close();
              }}
            >
              <Icon name="leave" size={22} />Disembark <span className="ab-pop-val">{r.datasheet}</span>
            </button>
          ))}
          {riders.length > 1 && (
            <button
              type="button"
              onClick={() => {
                riders.forEach((r) => setUnit(r.uid, { embarkIn: undefined }));
                close();
              }}
            >
              <Icon name="leave" size={22} />Disembark All
            </button>
          )}
          {myLoad && (
            <button type="button" onClick={() => setPop({ ...pop, mode: 'embark' })}>
              <Icon name="embark" size={22} />Embark <span className="ab-pop-val">{myLoad.pools ? myLoad.pools.map((p) => `${p.used}/${p.capacity}`).join(", ") : `${myLoad.used}/${myLoad.capacity}`}</span>
            </button>
          )}
          {(!isTransport || rides.length > 0 || rideIn) && (rideIn ? (
            <>
              <button type="button" onClick={() => { setUnit(rider.uid, { embarkIn: undefined }); close(); }}>
                <Icon name="leave" size={22} />Disembark <span className="ab-pop-val">{rideIn.datasheet}</span>
              </button>
              {(rides.length > 1 || compatibleFactionTransports.length > 0) && (
                <button type="button" onClick={() => setPop({ ...pop, mode: 'embark' })}>
                  <Icon name="embark" size={22} />Change Transport
                </button>
              )}
            </>
          ) : (rides.length > 0 || compatibleFactionTransports.length > 0) && (
            <button type="button" onClick={() => setPop({ ...pop, mode: 'embark' })}>
              <Icon name="embark" size={22} />Embark
            </button>
          ))}
          {opts.length > 1 && <button type="button" onClick={() => setPop({ ...pop, mode: 'size' })}><Icon name="size" size={22} />Unit size <span className="ab-pop-val">{u.models}</span></button>}
          {!rider.embarkIn && (
            hasDs ? (
              <button
                type="button"
                className={rider.reserve === 'deepstrike' ? 'on' : ''}
                onClick={() => {
                  const next = rider.reserve === 'deepstrike' ? undefined : 'deepstrike';
                  setUnit(rider.uid, { reserve: next });
                  close();
                }}
              >
                <Icon name={rider.reserve === 'deepstrike' ? 'check' : 'deepstrike'} size={22} />
                Deep Strike {rider.reserve === 'deepstrike' && <span className="ab-pop-val">Selected</span>}
              </button>
            ) : (
              <button
                type="button"
                className={rider.reserve === 'reserves' ? 'on' : ''}
                onClick={() => {
                  const next = rider.reserve === 'reserves' ? undefined : 'reserves';
                  setUnit(rider.uid, { reserve: next });
                  close();
                }}
              >
                <Icon name={rider.reserve === 'reserves' ? 'check' : 'reserves'} size={22} />
                Strategic Reserves {rider.reserve === 'reserves' && <span className="ab-pop-val">Selected</span>}
              </button>
            )
          )}
          {isChar && !sheet?.ally && !(sheet?.factionKeywords.includes('LEGIONES DAEMONICA') && faction.id !== 'CD') && (
            <button type="button" className={u.warlord ? 'on' : ''} onClick={() => { set({ units: list.units.map((x) => ({ ...x, warlord: x.uid === u.uid ? !u.warlord : false })) }); close(); }}>
              <Icon name={u.warlord ? 'check' : 'leader'} size={22} />{u.warlord ? 'Warlord' : 'Make Warlord'}
            </button>
          )}
          <button type="button" onClick={() => { set({ units: withUnit(list.units, { ...u, uid: newUid('e'), warlord: false, enhancement: undefined, enhancementPts: undefined, attachTo: undefined }) }); close(); }}>
            <Icon name="duplicate" size={22} />Duplicate
          </button>
          <button type="button" onClick={() => { removeUnit(u.uid); close(); }}>
            <Icon name="delete" size={22} />Delete
          </button>
        </>
      );
    }
    return (
      <div className="ab-pop-backdrop" onClick={close}>
        {/* lists to pick from (Add Squad, Add Leader, Embark) are a bottom sheet; the action menu and Unit size stay boxes by the row (owner, 7 Dec 2026) */}
        <div className={`ab-pop ${pop.mode && pop.mode !== 'size' ? 'ab-pop-sheet' : ''}`} style={pop.mode && pop.mode !== 'size' ? undefined : { left, top, width: w, maxHeight }} onClick={(e) => e.stopPropagation()}>{content}</div>
        {peek && sheetOf(peek) && (
          <div className="tray-backdrop" onClick={(e) => { e.stopPropagation(); setPeek(null); }}>
            <div className="tray" role="dialog" aria-label={`${peek} datasheet`} onClick={(e) => e.stopPropagation()}>
              <div className="tray-head"><span className="sheet-title grow">{peek}</span><button className="btn small ghost" onClick={() => setPeek(null)}>Close</button></div>
              <DatasheetView sheet={sheetOf(peek)!} factionId={faction.id} list={list} />
            </div>
          </div>
        )}
      </div>
    );
  };

  /**
   * Floating popover dialog when tapping '+' to add a datasheet that has multiple size options.
   * Floating popover with backdrop, matching the quickMenu (⋮) and Add Leader design.
   */
  const sizePickerMenu = () => {
    if (!addSizePop || !faction) return null;
    const { d, x, y, top: btnTop } = addSizePop;
    const opts = pointsOptions(d);
    if (!opts.length) return null;

    // a box next to the + that was tapped (owner, 7 Dec 2026: "keep unit size where it was, as boxes")
    const w = Math.min(320, window.innerWidth - 16); // room for "N pts over" and the +
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w));
    const estH = 46 + opts.length * 52;

    let top = y + 4;
    if (top + estH > window.innerHeight - 16) {
      const aboveTop = (btnTop ?? y - 40) - estH - 4;
      top = Math.max(8, aboveTop >= 8 ? aboveTop : window.innerHeight - estH - 16);
    }
    const maxHeight = Math.max(120, window.innerHeight - top - 16);

    return (
      <div className="ab-pop-backdrop" onClick={() => setAddSizePop(null)}>
        <div className="ab-pop" style={{ left, top, width: w, maxHeight }} onClick={(e) => e.stopPropagation()}>
          <div className="ab-pop-head">Unit size, {d.name}</div>
          {opts.map((o) => {
            const over = pts + o.pts > size.points;
            return (
              <button
                key={o.models}
                type="button"
                className={`ab-pop-size ${over ? 'over' : ''}`}
                onClick={() => {
                  addUnit(d, o);
                  setAddSizePop(null);
                }}
              >
                <span className="ab-pop-models">{o.models} {o.models === 1 ? 'model' : 'models'}</span>
                <span className={`ab-pop-pts ${over ? 'over' : ''}`}>{o.pts} pts</span>
                {over && <span className="ab-over-tag">{pts + o.pts - size.points} pts over</span>}
                <span className={`ab-pop-plus ${over ? 'over' : ''}`}>+</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const pickerSheet = () => {
    if (!picker || !index) return null;
    const step = picker.factionId ? index.factions.find((f) => f.id === picker.factionId) : null;
    const opts = step?.id === list.factionId ? subs?.options : undefined;
    const groups = ['Imperium', 'Chaos', 'Xenos', 'Other'];
    const close = () => (fresh ? onDone() : setPicker(null)); // leaving a new army's picker without a pick leaves no army behind
    return (
      <div className="tray-backdrop" onClick={close}>
        <div className="tray" onClick={(e) => e.stopPropagation()}>
          <div className="row">
            {step && <button className="btn small ghost" onClick={() => setPicker({ factionId: null })}><Icon name="back" size={16} /> Faction</button>}
            <div className="sheet-title grow">{step ? `${step.name}: select ${subs?.label ?? 'sub-faction'}` : 'Select Faction'}</div>
            <button className="btn small ghost" onClick={close}>Close</button>
          </div>
          {!step && groups.map((g) => {
            // factions whose rules are all written up first; the rest (rules read from the card text only) greyed out
            const fs = index.factions.filter((f) => (f.group ?? 'Other') === g && f.datasheets > 0 && f.detachments > 0)
              .sort((a, b) => Number(hasFactionRules(b.id)) - Number(hasFactionRules(a.id)));
            if (!fs.length) return null;
            return (
              <div key={g} className="ab-fgroup">
                <div className="ab-fgroup-title">{g}</div>
                <div className="ab-fgrid">
                  {fs.map((f) => (
                    <button key={f.id} type="button" className={`ab-fcard ${f.id === list.factionId && !fresh ? 'on' : ''} ${hasFactionRules(f.id) ? '' : 'wip'}`}
                      onClick={() => (f.subfactions?.length ? (f.id === list.factionId ? setPicker({ factionId: f.id }) : (choose(f.id), setPicker({ factionId: f.id }))) : choose(f.id))}>
                      <Emblem factionId={f.id} color={f.id === list.factionId ? sub?.color : undefined} sub={f.id === list.factionId ? list.subfaction : undefined} />
                      <span className="ab-fname">{f.name}</span>
                      {f.subfactions?.length ? <span className="ab-sub">{f.subfactions.length} sub-factions <Icon name="next" size={13} /></span> : null}
                      {!hasFactionRules(f.id) && <span className="ab-sub">Rules not finished</span>}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          {step && !opts && <div className="ab-empty ab-loading" role="status">Loading…</div>}
          {step && opts && (
            <>
              {list.units.length > 0 && <div className="small muted">Changing {subs!.label} removes units and Detachments of other {subs!.label}s; generic units stay</div>}
              <div className="ab-fgrid">
                <button type="button" className={`ab-fcard ${!list.subfaction ? 'on' : ''}`} onClick={() => choose(step.id, undefined)}>
                  <Emblem factionId={step.id} />
                  <span className="ab-fname">No {subs!.label}</span>
                  <span className="ab-sub">Generic units only</span>
                </button>
                {opts.map((o) => {
                  const nU = faction!.datasheets.filter((d) => d.subfaction === o.keyword).length;
                  const nD = faction!.detachments.filter((d) => d.subfaction === o.keyword).length;
                  return (
                    <button key={o.keyword} type="button" className={`ab-fcard ${list.subfaction === o.keyword ? 'on' : ''}`} onClick={() => choose(step.id, o.keyword)}>
                      <Emblem factionId={step.id} color={o.color} sub={o.keyword} />
                      <span className="ab-fname">{o.name}</span>
                      <span className="ab-sub">{nU} specific units, {nD} Detachments</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  if (fresh) {
    return (
      <div className="ab">
        <header className="nav-head ab-nav"><button type="button" className="round-btn" aria-label="Back" onClick={onDone}><Icon name="back" size={20} /></button></header>
        {pickerSheet()}
      </div>
    );
  }

  return (
    // one colour everywhere (owner, 9 Dec 2026: "take the colour system out"): the army's colour is only on its emblem
    <div className="ab">
      <header className="nav-head ab-nav">
        <button type="button" className="round-btn" aria-label="Back" onClick={() => (tab === 'detachment' ? goTab('list') : onDone())}><Icon name="back" size={20} /></button>
        <span className="nav-title">{tab === 'detachment' ? 'Army rules' : ''}</span>
        {/* no ··· here (the gear on the army card opens that menu); the army's points stay in sight while the list scrolls (owner, 7 Dec 2026) */}
        {tab === 'list' && faction
          ? <span className={`ab-nav-pts num ${pts > size.points ? 'over' : ''}`} aria-label={`${pts} of ${size.points} points`}><b>{pts}</b> / {size.points}</span>
          : <span className="nav-spacer" />}
      </header>
      <div className={`ab-pager ${tab === 'detachment' ? 'on-det' : ''}`} onTouchStart={onSwipeStart} onTouchMove={onSwipeMove} onTouchEnd={onSwipeEnd} onTouchCancel={(e) => { swipe.current = null; dragPager(e.currentTarget as HTMLElement, null); }}>
      <div className="ab-body ab-pane ab-pane-list" inert={tab !== 'list'}>
        {(
          <>
            <div className="ab-hero">
              {/* one compact row, as an iOS contact card: the list starts higher (owner, 7 Dec 2026: "the top takes too much") */}
              <Emblem factionId={list.factionId} color={sub?.color} sub={list.subfaction} />
              <input className="ab-hero-name" aria-label="Army name" value={list.name} placeholder="Army name" onChange={(e) => set({ name: e.target.value })} />
              <span className="ab-pieces"><i>{factionName}</i>{sub && <i>{sub.name}</i>}<i>{size.name}</i></span>
              <span className={`ab-hero-pts ${pts > size.points ? 'over' : ''}`}><b className="num">{pts}</b> / {size.points} pts</span>
              {visibleSubPoints.map((sp) => <span key={sp.id} className={`ab-hero-sub ${sp.over ? 'over' : ''}`}>{sp.label}: <b>{sp.spent}</b>/{sp.cap} {sp.unit ?? 'pts'}</span>)}
              {/* the gear opens the Army rules page, where the army's settings are (owner, 9 Dec 2026) */}
              <button type="button" className="ab-hero-gear" aria-label="Army rules and settings" onClick={() => goTab('detachment')}><Icon name="gear" size={22} /></button>
              {/* the Detachment and Force Disposition sit in the same card (owner: "one card, smaller") */}
              <div className="ab-hero-det">
                {chosenDets.length > 0
                  ? <button type="button" className="ab-hero-det-name" aria-label="Change Detachment" onClick={() => setDetPicker(true)}>{list.detachments.join(' + ')} <span className="num">{chosenDets.reduce((x, d) => x + d.dp, 0)} DP</span><Icon name="next" size={16} /></button>
                  : <button type="button" className="ab-hero-det-pick" onClick={() => faction && faction.detachments.length > 0 && setDetPicker(true)}>Choose a Detachment</button>}
                {faction && chosenDets.length > 0 && (() => {
                  const opts = listDispositionOptions(list, faction);
                  const cur = listDisposition(list, faction);
                  return opts.length < 2 ? <span className="ab-hero-disp">Force Disposition: <b>{dispositionById(cur).name}</b></span> : (
                    <div className="seg ab-disp-seg" role="radiogroup" aria-label="Force Disposition">
                      {opts.map((d) => <button key={d} type="button" role="radio" aria-checked={cur === d} className={cur === d ? 'on' : ''} onClick={() => set({ disposition: dispositionById(d).name })}>{dispositionById(d).name}</button>)}
                    </div>
                  );
                })()}
              </div>
            </div>
          </>
        )}
        {/* no bottom bar: units are added with the + of each section (owner, 7 Dec 2026) */}
        {!faction && <div className="ab-empty ab-loading" role="status">Loading…</div>}
        {faction && listTab()}
      </div>
      <div className="ab-body ab-pane ab-pane-det" inert={tab !== 'detachment'}>{faction && detachmentTab()}</div>
      </div>
      {note && <div className="toast ab-toast">{note}</div>}
      {addSheet()}
      {quickMenu()}
      {sizePickerMenu()}
      {detPickerPage()}
      {pickerSheet()}
    </div>
  );
}
