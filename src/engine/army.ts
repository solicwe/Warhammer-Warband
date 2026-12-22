// Turns an army list (datasheet names + sizes + attachments) into UnitState objects.
import detData from '../../data/detachment-rules.json';
import wargearMeta from '../../data/wargear-meta.json';
import { allyErrors, DETACHMENT_ALLIES, detachmentAllyOf, subPointsList } from './allies';
import { groupOf, groupRoot, reserveOf } from './armyGroups';
import { enhancementDeepStrike } from '../rules-engine/dsGrants';
export { subPointsList, type SubPointsItem } from './allies';
import { exprAverage } from './dice';
import type { ArmyList, ArmyUnitEntry, CoreAbilities, DatasheetData, FactionData, ModelProfileData, ModelState, PlayerId, TransportInfo, UnitState, WargearOption, WargearPick, WeaponData } from './types';

/**
 * The faction as one army sees it: where a Chapter has its own datasheet with the same name as a generic one
 * (Black Templars Impulsor, Repulsor, Terminator Squad …), only the Chapter's when that Chapter is chosen, else only
 * the generic one. Lookups by name then always find the right card.
 */

export function forChapter(faction: FactionData, subfaction?: string): FactionData {
  // datasheets a Chapter can't take (Black Templars: no Librarians; Space Wolves: their own Apothecaries …)
  if (subfaction && faction.datasheets.some((d) => d.hiddenFor?.includes(subfaction))) faction = { ...faction, datasheets: faction.datasheets.filter((d) => !d.hiddenFor?.includes(subfaction)) };
  // a Chapter's own version of a datasheet ("Black Templars Repulsor") replaces the generic one for that Chapter
  const chapterName = faction.subfactions?.options.find((o) => o.keyword === subfaction)?.name;
  if (chapterName) {
    const own = new Set(faction.datasheets.filter((d) => d.subfaction === subfaction && d.name.startsWith(`${chapterName} `)).map((d) => d.name.slice(chapterName.length + 1)));
    if (own.size) faction = { ...faction, datasheets: faction.datasheets.filter((d) => !(own.has(d.name) && d.subfaction !== subfaction)) };
  }
  const byName = new Map<string, DatasheetData[]>();
  for (const d of faction.datasheets) byName.set(d.name, [...(byName.get(d.name) ?? []), d]);
  if ([...byName.values()].every((ds) => ds.length === 1)) return faction;
  const pick = (ds: DatasheetData[]) => (ds.length === 1 ? ds[0] : ds.find((d) => subfaction && d.subfaction === subfaction) ?? ds.find((d) => !d.subfaction) ?? ds[0]);
  const keep = new Set([...byName.values()].map(pick));
  return { ...faction, datasheets: faction.datasheets.filter((d) => keep.has(d)) };
}

// Army rules that belong to one Chapter only (the Space Marine pack carries every Chapter's); null = every army.
const RULE_CHAPTER: Record<string, string | null> = {
  'Mission Tactics': 'DEATHWATCH', 'Kill Teams': 'DEATHWATCH', Deathwatch: 'DEATHWATCH',
  'Templar Vows': 'BLACK TEMPLARS', 'Heirs of Sigismund': 'BLACK TEMPLARS',
  'The Unforgiven': 'DARK ANGELS', 'The Ravenwing': 'DARK ANGELS', 'The Deathwing': 'DARK ANGELS',
  'The Sons of Sanguinius': 'BLOOD ANGELS',
  'Curse of the Wulfen': 'SPACE WOLVES', Sagas: 'SPACE WOLVES', 'Sons of Russ': 'SPACE WOLVES',
};

/** The army rules a player of this Chapter actually has (Black Templars swap Oath of Moment for Templar Vows). */
export function chapterRules<T extends { name: string }>(rules: T[], subfaction?: string): T[] {
  return rules.filter((r) => {
    const c = RULE_CHAPTER[r.name];
    if (r.name === 'Oath of Moment' && subfaction === 'BLACK TEMPLARS') return false;
    // the Chapters with a codex of their own restate it as The Unforgiven, Heirs of Sigismund …
    if (r.name === 'Space Marine Chapters' && Object.values(RULE_CHAPTER).includes(subfaction ?? '-')) return false;
    return c === undefined || c === null || c === subfaction;
  });
}

/** Battlesuit datasheets with more than 9 Wounds: they cannot ride the Manta's Battlesuit pool. */
export const BIG_BATTLESUITS = ['RIPTIDE BATTLESUIT', 'GHOSTKEEL BATTLESUIT'];

/** "This model has a transport capacity of 12 Adeptus Astartes Infantry models. Each Jump Pack ... takes up the space of 2 models ... It cannot transport ..." */
export function parseTransport(text?: string): TransportInfo | null {
  if (!text) return null;
  // Manta: "capacity of all of the following: 200 ... Infantry or TACTICAL DRONE models; 4 Devilfish ...; 8 Battlesuit models
  // with a Wounds characteristic of 9 or less": three independent pools
  if (/transport capacity of all of the following/i.test(text)) {
    const bullets = [...text.matchAll(/•\s*(\d+)\s+([^•]*)/g)].map((m) => ({ n: +m[1], what: m[2] }));
    const pool = (n: number, kinds: string[], extra: Partial<TransportInfo> = {}): TransportInfo => ({ capacity: n, double: [], forbid: [], only: [], infantryOnly: false, kinds, except: [], spaces: [], text, ...extra });
    const pools: TransportInfo[] = [];
    for (const b of bullets) {
      if (/infantry/i.test(b.what)) pools.push(pool(b.n, ["T'AU EMPIRE INFANTRY", 'TACTICAL DRONE']));
      else if (/devilfish/i.test(b.what)) pools.push(pool(b.n, ['DEVILFISH', 'SKY RAY GUNSHIP', 'HAMMERHEAD GUNSHIP'], { allowHeavy: true, allowTransport: true }));
      // Wounds 9 or less: the two T'au Battlesuits with more (a test checks the list against the datasheets)
      else if (/battlesuit/i.test(b.what)) pools.push(pool(b.n, ['BATTLESUIT'], { forbid: [...BIG_BATTLESUITS], allowHeavy: true }));
    }
    return pools.length ? { ...pools[0], pools, text } : null;
  }
  const words = (x: string) => x.split(/,\s*|\/|\s+or\s+|\s+and\s+/i).map((y) => y.replace(/\bmodels?\b/gi, '').replace(/[’]/g, "'").trim().toUpperCase()).filter(Boolean);
  const fromFollowing = /transport capacity of (\d+)\s*models?\s*from the following units?:\s*([^.]+)/i.exec(text);
  if (fromFollowing) {
    const allowedUnits = words(fromFollowing[2]);
    return {
      capacity: +fromFollowing[1],
      double: [],
      forbid: [],
      except: [],
      only: allowedUnits,
      infantryOnly: false,
      kinds: allowedUnits,
      spaces: [],
      text,
    };
  }
  const cap = /transport capacity of (\d+)\s+([^.(]*?)\s*(?:models?|units?)\b/i.exec(text);
  if (!cap) return null;
  const list = (re: RegExp) => {
    const m = re.exec(text);
    return m ? words(m[1]) : [];
  };
  // what it carries: "Tacticus or Phobos Infantry" → TACTICUS INFANTRY / PHOBOS INFANTRY; "… and 1 Necrons Infantry Character model"
  let kinds = cap[2].split(/\s+or\s+|\s+and\s+/i).map((k) => k.replace(/[’]/g, "'").trim().toUpperCase()).filter(Boolean);
  const plus = /^\s*(?:models?|units?)\s+and\s+\d+\s+([^.]+?)\s*(?:models?|units?)\b/i.exec(text.slice(cap.index + cap[0].length - (/(?:models?|units?)$/i.exec(cap[0])?.[0].length ?? 0)));
  const tailType = /\b(INFANTRY(?: CHARACTER)?|MONSTER|CHARACTER)$/.exec(kinds[kinds.length - 1] ?? '')?.[1];
  if (tailType) kinds = kinds.map((k) => (/\b(INFANTRY|MONSTER|CHARACTER)\b/.test(k) ? k : `${k} ${tailType}`));
  if (plus) kinds.push(plus[1].replace(/[’]/g, "'").trim().toUpperCase());
  // "(excluding Obliterator and Jump Pack models)" right after the capacity: those can't ride
  const capEx = /^\s*(?:models?|units?)\s*\(excluding ([^)]+)\)/i.exec(text.slice(cap.index + cap[0].length - (/(?:models?|units?)$/i.exec(cap[0])?.[0].length ?? 0)));
  const forbidM = /cannot transport ([^.(]*?)(?:\s*\(excluding ([^)]+)\))?\s*\./i.exec(text);
  const spaces: [string, number][] = [];
  for (const m of text.matchAll(/Each ([^.]+?) model[s]? takes? (?:up )?the space of (\d+) models/gi)) for (const w of words(m[1])) spaces.push([w, +m[2]]);
  const unitCap = /transport capacity of (\d+)\s+[^.(]*?\bunits?\b/i.test(text);
  return {
    capacity: +cap[1],
    double: spaces.filter(([, n]) => n === 2).map(([w]) => w),
    forbid: [...(forbidM ? words(forbidM[1]) : []), ...(capEx ? words(capEx[1]) : [])],
    except: forbidM?.[2] ? words(forbidM[2].replace(/\s+models?\b.*$/i, '')) : [],
    only: list(/can only transport ([^.]+?)(?: models)?\./i),
    infantryOnly: kinds.length > 0 && kinds.every((k) => /INFANTRY/.test(k)),
    kinds: kinds.filter((k) => k !== 'INFANTRY'),
    spaces,
    unitCapacity: unitCap,
    text,
  };
}

export const safeUpper = (val: unknown): string => {
  if (typeof val === 'string') return val.toUpperCase();
  if (val && typeof val === 'object') {
    const o = val as { name?: unknown; id?: unknown; keyword?: unknown; title?: unknown; value?: unknown };
    const str = o.name || o.id || o.keyword || o.title || o.value || '';
    return typeof str === 'string' ? str.toUpperCase() : String(str).toUpperCase();
  }
  return String(val ?? '').toUpperCase();
};

const normKw = (x: unknown) => safeUpper(x).replace(/[’`]/g, "'").replace(/[^A-Z0-9' ]+/g, ' ').replace(/S\b/g, '').replace(/\s+/g, ' ').trim();

/** Does a model with these keywords (its own, its faction's and its datasheet name) match a phrase from a transport
 *  rule, e.g. "JUMP PACK", "TACTICUS CHARACTER", "ADEPTUS ASTARTES INFANTRY", "GHAZGHKULL THRAKA"? */
export function kwPhrase(phrase: string, kws: string[]): boolean {
  const K = new Set(kws.map(normKw));
  const p = normKw(phrase);
  if (K.has(p)) return true;
  // "<faction or kind> INFANTRY / CHARACTER / MONSTER": the type word and the rest separately
  const TYPES = ['INFANTRY', 'CHARACTER', 'MONSTER', 'VEHICLE', 'MOUNTED', 'TRANSPORT', 'WALKER', 'BATTLELINE', 'FLY', 'BEASTS', 'SWARM'];
  const types = TYPES.filter((t) => new RegExp(`\\b${t}\\b`).test(p));
  const rest = p.replace(new RegExp(`\\b(${TYPES.join('|')})\\b`, 'g'), ' ').replace(/\s+/g, ' ').trim();
  if (types.length && types.every((t) => K.has(t)) && (!rest || K.has(rest))) return true;
  // every word a keyword of its own ("TACTICUS CHARACTER")
  const ws = p.split(' ');
  return ws.length > 1 && ws.every((w) => K.has(w));
}

/** Can this model ride in the transport, and how many places does it take? */
export function transportFit(t: TransportInfo, kws: string[]): { why: string | null; space: number; pool?: number } {
  if (t.pools) {
    let first: { why: string | null; space: number } | undefined;
    for (const [i, p] of t.pools.entries()) {
      const f = transportFit(p, kws);
      if (!f.why) return { ...f, pool: i };
      first ??= f;
    }
    return { why: first?.why ?? 'Cannot embark', space: 0 };
  }
  // COMPACT (Cyclops Demolition Vehicle): rides an Astra Militarum Transport as an Infantry model taking the space of 7
  if (kws.some((k) => normKw(k) === normKw('CYCLOPS DEMOLITION VEHICLE')) && /astra militarum/i.test(t.text)) {
    const f = transportFit(t, ['INFANTRY', 'ASTRA MILITARUM']);
    return f.why ? f : { why: null, space: 7 };
  }
  if (!t.allowTransport && kws.some((k) => normKw(k) === 'TRANSPORT')) return { why: 'A TRANSPORT cannot embark', space: 0 };
  const isHeavy = kws.some((k) => ['VEHICLE', 'MONSTER', 'WALKER', 'AIRCRAFT', 'FORTIFICATION', 'TITANIC'].includes(normKw(k)));
  if (isHeavy) {
    const allowsHeavy = t.allowHeavy || (t.kinds ?? []).some((k) => /MONSTER|VEHICLE|WALKER|AIRCRAFT/i.test(k)) || /monster|vehicle|walker|aircraft/i.test(t.text);
    if (!allowsHeavy) return { why: 'VEHICLE and MONSTER models cannot embark in this transport', space: 0 };
  }
  // Logan Grimnar: rides transports that can carry Terminators, taking the space of 4 models
  if (kws.some((k) => normKw(k) === 'LOGAN GRIMNAR')) return /terminator/i.test(t.text) ? { why: null, space: 4 } : { why: 'Only transports that carry TERMINATOR models', space: 0 };
  // Loyal Protector (Ogryn Bodyguard / Nork Deddog): embarks in any transport its unit can embark in, taking the space of 3 models
  if (kws.some((k) => normKw(k) === 'LOYAL PROTECTOR')) return { why: null, space: 3 };
  const no = t.forbid.filter((f) => kwPhrase(f, kws));
  if (no.length && !(t.except ?? []).some((e) => kwPhrase(e, kws))) return { why: `Cannot carry ${no.join(', ')}`, space: 0 };
  if (t.kinds?.length) {
    if (!t.kinds.some((k) => kwPhrase(k, kws))) return { why: `Can only carry ${t.kinds.join(' / ')}`, space: 0 };
  } else if (t.infantryOnly && !kws.includes('INFANTRY')) return { why: 'Can only carry INFANTRY', space: 0 };
  if (t.only.length && !t.only.some((k) => kwPhrase(k, kws))) return { why: `Can only carry ${t.only.join(', ')}`, space: 0 };
  const extra = (t.spaces ?? []).filter(([w]) => kwPhrase(w, kws)).map(([, n]) => n);
  return { why: null, space: extra.length ? Math.max(...extra) : t.double.some((k) => kwPhrase(k, kws)) ? 2 : 1 };
}

const MM_PER_INCH = 25.4;

/** Hull sizes in inches (length × width) for vehicles set up without a base. */
const HULLS: [RegExp, number, number][] = [
  [/warlord titan/i, 16, 14],
  [/warbringer/i, 13.5, 11],
  [/reaver titan/i, 12, 10],
  [/warhound titan/i, 8.5, 7],
  [/hierophant/i, 14, 11],
  [/thunderhawk/i, 19, 17],
  [/^manta$/i, 34, 25], // wingspan x length of the Forge World kit (hobby sites; GW gives no base)
  [/gargantuan squiggoth/i, 11, 6.5],
  [/acastus knight/i, 8.5, 7],
  [/astraeus/i, 11, 8],
  [/stompa/i, 9, 8], [/land raider/i, 7.3, 4.6], [/battlewagon|gunwagon/i, 6.5, 4.5], [/khorne lord of skulls/i, 9, 6.5],
  [/baneblade|banehammer|banesword|doomhammer|hellhammer|shadowsword|stormlord|stormsword/i, 9.5, 6],
  [/hekaton land fortress/i, 7, 4.5],
  [/rogal dorn/i, 7, 5], [/leman russ|commissar graves/i, 6, 4.4], [/repulsor|coronus/i, 6.5, 4.3], [/plagueburst crawler/i, 6, 4.3],
  [/gladiator|caladius/i, 5.3, 4], [/skorpius/i, 5.5, 3.8], [/impulsor/i, 5, 3.7], [/sagitaur/i, 4.8, 3.2],
  [/chimera|taurox|hydra|basilisk|manticore|deathstrike|wyvern|hellhound|immolator|exorcist|castigator|hippogriff|goliath/i, 5.5, 4],
  [/predator|vindicator|whirlwind/i, 4.9, 4], [/rhino|razorback/i, 4.7, 3.6], [/pallas/i, 4, 3], [/trukk/i, 4.5, 3],
  [/invader atv/i, 3.3, 2], [/centaur/i, 3, 2.5],
  [/triarch stalker/i, 6, 6],
  [/tidewall shieldline/i, 7.5, 2.5],
  [/tidewall droneport|tidewall gunrig/i, 5.5, 5.5],
  [/aegis defence line/i, 8, 2],
  [/noctilith crown/i, 8, 4],
  [/skull altar/i, 5, 5],
  [/feculent gnarlmaw/i, 4.5, 4],
  [/miasmic malignifier/i, 5, 4],
  [/sporocyst/i, 4.5, 4.5],
];
/** Round sizes (inches) for the rest set up without a base. */
const ROUND: [RegExp, number][] = [
  [/hammerfall|bossbunka/i, 3.0],
  [/drop pod/i, 2.5],
  [/telemon/i, 2.0],
  [/convergence of dominion/i, 1.5],
  [/contemptor-(?:galatus|achillus)/i, 1.2],
  [/mek gun/i, 1.2],
];

/** A model's footprint: its mean radius `r`, and for an oval base or hull its half-width and axis half-length. */
export function baseShape(sheet: DatasheetData, profileIdx: number): { r: number; hw?: number; hl?: number; hull?: true } {
  const prof = sheet.models[profileIdx];
  const b = prof?.base;
  const name = (re: RegExp) => re.test(prof?.name ?? '') || re.test(sheet.name);
  const oval = (len: number, wid: number) => (len - wid < 0.05 ? { r: (len + wid) / 4 } : { r: (len + wid) / 4, hw: wid / 2, hl: (len - wid) / 2 });
  if (b && b.w > 0) return oval(b.w / MM_PER_INCH, b.h / MM_PER_INCH);
  const hull = HULLS.find(([re]) => name(re));
  if (hull) return { ...oval(hull[1], hull[2]), hull: true };
  const round = ROUND.find(([re]) => name(re));
  if (round) return { r: round[1] };
  const w = prof?.W ?? 0;
  if (sheet.keywords.includes('TITANIC')) return w >= 80 ? { ...oval(16, 14), hull: true } : w >= 50 ? { ...oval(12, 10), hull: true } : { ...oval(9, 7), hull: true };
  if (sheet.keywords.includes('VEHICLE')) return w >= 16 ? { ...oval(7, 4.4), hull: true } : w >= 12 ? { ...oval(5.5, 4), hull: true } : { r: 2.0 };
  if (sheet.keywords.includes('MONSTER')) return w >= 20 ? { ...oval(10, 7), hull: true } : { r: 1.8 };
  return { r: w >= 6 ? 1.2 : 0.63 };
}

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
// word by word: "Sisters Novitiate" = "Sister Novitiate", "Shock Troopers" = "Shock Trooper"
const singular = (s: string) => norm(s).replace(/\*+/g, '').split(' ').map((w) => w.replace(/ies$/, 'y').replace(/men$/, 'man').replace(/([^s])s$/, '$1')).join(' ');

/** A model's line name without the Epic Hero tag and a leading "the": "The Enforcer – EPIC HERO" -> "enforcer". */
const bare = (s: string) => singular(s.replace(/\s*[–-]\s*EPIC HERO\s*$/i, '').replace(/^the\s+/i, ''));

function matchProfile(sheet: DatasheetData, name?: string): number {
  if (!name || sheet.models.length === 1) return 0;
  // a profile can name several models ("Garlon Souleater, Garreon the Corpsemaster, Katar Garrix"; "Combat Servitors and
  // Gun Servitors"); a model with no profile of its own takes the "OTHER MODELS" one
  const n = bare(name);
  const named = (m: { name: string }) => m.name.split(/,\s*|\s+and\s+/i).map(bare);
  let i = sheet.models.findIndex((m) => named(m).includes(n));
  if (i < 0) i = sheet.models.findIndex((m) => singular(m.name) === singular(name) || singular(name).includes(singular(m.name)));
  if (i < 0) i = sheet.models.findIndex((m) => /^other models?$/i.test(m.name.trim()));
  return i >= 0 ? i : 0;
}

function findWeapon(sheet: DatasheetData, item: string): WeaponData | undefined {
  const n = norm(item);
  return (
    sheet.weapons.find((w) => norm(w.name) === n) ??
    sheet.weapons.find((w) => norm(w.name).startsWith(n) || n.startsWith(norm(w.name)))
  );
}

/** Loose key for wargear names: "Astartes chain sword" ~ "Astartes chainsword", "neo volkite" ~ "neo-volkite". */
export const wkey = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '');

/** Loadout / option text -> canonical item: the datasheet weapon's name, else the equipment text (shield, banner …). */
function canonItem(sheet: DatasheetData, item: string): string {
  const k = wkey(item);
  const w = sheet.weapons.find((x) => [k, k.replace(/es$/, ''), k.replace(/s$/, '')].includes(wkey(x.name))) ?? findWeapon(sheet, item);
  const t = item.replace(/\.\s*$/, ''); // "Chaos icon." at the end of a loadout sentence
  return w ? w.name : t.charAt(0).toUpperCase() + t.slice(1);
}
const weaponNamed = (sheet: DatasheetData, name: string) => sheet.weapons.find((w) => w.name === name) ?? sheet.weapons.find((w) => wkey(w.name) === wkey(name));

/** Default items of one model: weapon names (a weapon listed twice is carried twice) plus non-weapon gear. */
/** "One other Navis Armsman" → { n: 1, base: "navis armsman" }; "other Voidsman" / "Lasgun Squad" → { n: 0, … } */
const QUAL = /^(?:(one|two|three|\d+)\s+)?(?:(?:the\s+)?other\s+)?(.+)$/i;
const NUM: Record<string, number> = { one: 1, two: 2, three: 3 };
function loadoutKey(k: string): { n: number; base: string } {
  const m = QUAL.exec(k.trim())!;
  return { n: m[1] ? NUM[m[1].toLowerCase()] ?? Number(m[1]) : 0, base: singular(m[2]) };
}

function itemsOf(sheet: DatasheetData, key: string | undefined): string[] {
  const out: string[] = [];
  const from = new Map<string, string>(); // canonical item -> loadout text it came from
  // "Autoch-pattern bolt pistols, breacher ordnance" (one loadout entry, two weapons) is split, unless a weapon has that name
  const entries = (key ? sheet.loadout[key] : []).flatMap((it) => {
    const parts = it.split(/,\s*/);
    return parts.length > 1 && !sheet.weapons.some((w) => wkey(w.name) === wkey(it)) && parts.every((p) => weaponNamed(sheet, canonItem(sheet, p))) ? parts : [it];
  });
  for (const it of entries) {
    const c = canonItem(sheet, it);
    if (from.has(c) && from.get(c) !== it) continue; // two different texts for the same weapon
    from.set(c, it);
    out.push(c);
  }
  if (out.some((c) => weaponNamed(sheet, c))) return out;
  // Fallback when the loadout text could not be parsed: first ranged + first melee weapon.
  const ranged = sheet.weapons.find((w) => w.profiles[0].range !== 'Melee');
  const melee = sheet.weapons.find((w) => w.profiles[0].range === 'Melee');
  return [...out, ...[ranged, melee].filter((w): w is WeaponData => !!w).map((w) => w.name)];
}

/** The default kit of each of `count` models: keys naming a number of them ("One Voidsman", "1 other Cadian Veteran
 *  Guardsman") go first, in the card's order; the rest carry the plain one ("other Voidsman", "other model"). */
function loadoutItemsFor(sheet: DatasheetData, compName: string | undefined, profileName: string, count: number): string[][] {
  const keys = Object.keys(sheet.loadout);
  const comp = compName ? bare(compName) : '';
  const prof = profileName ? singular(profileName) : '';
  const parsed = keys.map((k) => ({ k, ...loadoutKey(k) }));

  const matchKey = (p: { k: string; n: number; base: string }, checkExact: boolean) => {
    if (p.base === 'model') return true;
    if (comp) {
      if (checkExact ? p.base === comp : (p.base.includes(comp) || comp.includes(p.base))) return true;
    }
    if (prof) {
      if (checkExact ? p.base === prof : (p.base.includes(prof) || prof.includes(p.base))) return true;
    }
    return false;
  };

  const hasExact = parsed.some((p) => p.base !== 'model' && matchKey(p, true));
  const isLeader = (s: string) => /champion|sergeant|nob|boss|leader/i.test(s);
  const matchFuzzy = (p: { k: string; n: number; base: string }) => {
    if (hasExact) return false;
    if (isLeader(comp) !== isLeader(p.base)) return false;
    return matchKey(p, false);
  };

  // the model's own line name first ("Mindwitch"): a shared profile name ("Cult Demagogue" stats for the whole unit)
  // must not hand every model the leader's kit
  const plain = (comp ? parsed.find((p) => !p.n && p.base === comp)?.k : undefined)
    ?? parsed.find((p) => !p.n && p.base !== 'model' && matchKey(p, true))?.k
    ?? parsed.find((p) => !p.n && p.base !== 'model' && matchFuzzy(p))?.k
    ?? keys.find((k) => k === '*')
    ?? parsed.find((p) => matchKey(p, true))?.k
    ?? parsed.find((p) => matchFuzzy(p))?.k;
  const out: string[][] = [];
  // a model with its own line ("Havoc Champion") takes only that line, not "2 Havocs" through the unit's profile name
  const ownLine = !!comp && parsed.some((p) => p.base === comp);
  for (const p of parsed.filter((x) => x.n && x.base !== 'model' && (ownLine ? x.base === comp : matchKey(x, true) || matchFuzzy(x)))) {
    for (let i = 0; i < p.n && out.length < count; i++) out.push(itemsOf(sheet, p.k));
  }
  const rest = plain && loadoutKey(plain).n && out.length ? parsed.find((p) => p.base === 'model')?.k ?? plain : plain;
  while (out.length < count) out.push(itemsOf(sheet, rest));
  return out;
}

// ---------- wargear ----------

interface ModelPlan {
  name: string;
  comp?: string;
  profile: number;
  items: string[];
  used: number[];
  usedPerItem?: Record<string, number>;
  /** items it may no longer give up ("that model's lasgun cannot be replaced") */
  locked?: string[];
  /** footnote markers it has spent ("a model can only take one of these options") */
  marked?: number[];
}

/** "For each Helbrute fist this model is equipped with..." -> "Helbrute fist" */
export function optPerItem(o: WargearOption): string | null {
  if (o.perItem) return o.perItem;
  const m = /For each (.*?) (?:this model is|this model|it is|it|they are) equipped with/i.exec(o.text);
  return m ? m[1].trim() : null;
}

/** "… equipped with X can be equipped with Y": the X of a sentence the data build left without `requires`. */
function textNeeds(o: WargearOption): { has: string[]; not: string[] } {
  // not "This model can be equipped with X or can replace …": there the X is what is gained
  const m = /(?<!\bcan (?:each )?be |\bor )(\bnot |\bneither )?\bequipped with (?:either )?([^.,;:•]+?),? (?:it )?can /i.exec(o.text);
  if (!m) return { has: [], not: [] };
  const items = m[2].split(m[1] ? / or | nor / : / and /).map((x) => x.replace(/^(?:a|an|1) /i, '').trim()).filter(Boolean);
  return m[1] ? { has: [], not: items } : { has: items, not: [] };
}

/** Items the model must carry. */
export function optRequires(o: WargearOption): string[] {
  const t = textNeeds(o);
  if (t.not.length) return [];
  return o.requires?.length ? o.requires : t.has;
}

/** Items the model must NOT carry (e.g. "not equipped with a daemonic icon") */
export function optRequiresNot(o: WargearOption): string[] {
  const list = [...(o.requiresNot ?? [])];
  for (const n of textNeeds(o).not) if (!list.some((x) => wkey(x) === wkey(n))) list.push(n);
  return list;
}

/** What a datasheet's footnotes forbid. A footnote's asterisks mark the options it speaks of ("*", "**"). */
interface Footnotes {
  one: number[];                                  // a model takes at most one option with this marker
  perUnit: [number, (size: number) => number][];  // marker, how often one of its choices may be taken in the unit
  locks: [number, string][];                      // marker, what the model then keeps ('' = what it gains)
  unique: string[];                               // at most one on a model
  apart: [string, string][];                      // never both on one model
}
const starsOf = (t: string) => [...new Set([...t.matchAll(/\*+/g)].map((m) => m[0].length))];
/** "1 plasma pistol*": the items an option marks with a footnote's asterisks. */
const starred = (opts: WargearOption[], n: number) => opts.flatMap((o) => [...o.text.matchAll(/(?:\d+|an?)\s+([a-z][a-z' -]*?)(\*+)/gi)].filter((m) => m[2].length === n).map((m) => m[1].trim()));

const footnoteCache = new WeakMap<DatasheetData, Footnotes>();
function footnotes(sheet: DatasheetData): Footnotes {
  let f = footnoteCache.get(sheet);
  if (f) return f;
  f = { one: [], perUnit: [], locks: [], unique: (sheet.wargearOptions ?? []).flatMap((o) => o.unique ?? []), apart: [] };
  for (const line of sheet.options ?? []) {
    const m = /^(\*+)\s*(.*)$/s.exec(line.trim().replace(/’/g, "'"));
    if (!m) continue;
    const [n, t] = [m[1].length, m[2]];
    if (/only take one of these|more than one of these|both of these options/i.test(t)) f.one.push(n);
    const times = /cannot select the same (?:weapon|option) (?:from this list )?more than (once|twice) per unit/i.exec(t);
    if (times) {
      const base = times[1].toLowerCase() === 'once' ? 1 : 2;
      const big = +(/unless (?:it|this unit) contains (\d+) models/i.exec(t)?.[1] ?? Infinity);
      f.perUnit.push([n, (size) => (size >= big ? 2 : base)]);
    }
    const per = /to a maximum of (\d+) per (\d+) models/i.exec(t);
    if (per) f.perUnit.push([n, (size) => Math.max(1, Math.floor(size / +per[2])) * +per[1]]);
    const keeps = /that model's (.+?) cannot (?:then )?be replaced/i.exec(t) ?? /that (.+?) cannot then be replaced/i.exec(t);
    if (keeps) f.locks.push([n, keeps[1]]);
    else if (/this weapon cannot be replaced/i.test(t)) f.locks.push([n, '']);
    const opts = sheet.wargearOptions ?? [];
    if (/maximum 1 per model|cannot have duplicates of these/i.test(t)) f.unique.push(...starred(opts, n));
    f.unique.push(...[...t.matchAll(/more than (?:one|1) (?!of\b)([a-z][a-z' -]*?)(?= or more than|[,.]|$)/gi)].map((x) => x[1]));
    const both = /both an? ([a-z' -]+?) and (?:an? )?([a-z' -]+?)(?= at the same time|[.,]|$)/i.exec(t);
    if (both) f.apart.push([both[1], both[2]]);
  }
  footnoteCache.set(sheet, f);
  return f;
}

/** "(that model's lasgun cannot be replaced)" written in the option itself ("[…]" notes belong to one choice only). */
const inlineLocks = (o: WargearOption): string[] => [...o.text.replace(/\[[^\]]*\]/g, '').replace(/’/g, "'")
  .matchAll(/(?:that|this) model's ([^.()*]+?) cannot (?:then )?be replaced|(?:these|those) models' ([^.()*]+?) cannot be replaced/gi)].map((m) => m[1] ?? m[2]);

const sameItem = (a: string, b: string) => wkey(a) === wkey(b) || wkey(a) === wkey(b).replace(/s$/, '');
/** true when the model may give up `need` and still keep what it must. */
const free = (p: ModelPlan, need: string[]) => need.every((n) => !p.locked?.some((l) => sameItem(l, n))
  || p.items.filter((x) => sameItem(x, n)).length > p.locked.filter((l) => sameItem(l, n)).length);

/** The unit's requirement in the words its items use ("Bolt Rifle" where the option gives a "Bolt Rifle Fire"). */
function needed(sheet: DatasheetData, o: WargearOption): string[] {
  const req = optRequires(o);
  if (!req.length) return req;
  const known = [...Object.values(sheet.loadout ?? {}).flat(), ...(sheet.wargearOptions ?? []).flatMap((x) => x.choices.flat())];
  return req.map((r) => (known.some((k) => wkey(k) === wkey(r)) ? r : known.find((k) => wkey(r).length >= 5 && wkey(k).includes(wkey(r))) ?? r));
}

/** How often each choice of option `o` may be taken in a unit of `size` models (a footnote's "once per unit"). */
export function choiceLimit(sheet: DatasheetData, o: WargearOption, size: number): number {
  const marks = starsOf(o.text);
  return Math.min(Infinity, ...footnotes(sheet).perUnit.filter(([n]) => marks.includes(n)).map(([, max]) => max(size)));
}

/** The models of a unit with their default items, before any wargear choice. */
function planModels(sheet: DatasheetData, count: number, addons: string[] = [], comp?: Record<string, number>): ModelPlan[] {
  const parts = distributeModels(sheet, count, comp);
  for (const a of addons) if (addonLines(sheet).some((l) => l.name === a)) parts.push({ comp: a, profile: matchProfile(sheet, a), count: 1 });
  const out: ModelPlan[] = [];
  for (const part of parts) {
    const profile = sheet.models[part.profile];
    const kits = loadoutItemsFor(sheet, part.comp, profile.name, part.count);
    const one = (sheet.composition.find((c) => c.name === part.comp)?.max ?? 2) <= 1;
    const name = part.comp && part.comp !== profile.name ? (one ? part.comp : part.comp.replace(/\*+$/, '').replace(/men$/, 'man').replace(/s$/, '')) : profile.name;
    for (let i = 0; i < part.count; i++) out.push({ name, comp: part.comp, profile: part.profile, items: [...kits[i]], used: [] });
  }
  return out;
}

/** Optional extra models bought separately ("0-1 Invader ATV" + "+1 Invader ATV: 60 pts"). */
export function addonLines(sheet: DatasheetData): { name: string; pts: number }[] {
  return sheet.composition
    .filter((c) => c.min === 0 && c.name)
    .map((c) => ({ name: c.name!, pts: sheet.wargearCosts?.find((w) => wkey(w.name) === wkey(c.name!))?.pts ?? 0 }))
    .filter((c) => c.pts > 0);
}

function whoModels(plans: ModelPlan[], who: string): ModelPlan[] {
  if (who === '*') return plans;
  const w = singular(who);
  const names = (p: ModelPlan) => [p.name, p.comp].filter((n): n is string => !!n).map(singular);
  const exact = plans.filter((p) => names(p).some((n) => n === w));
  if (exact.length) return exact;
  const loose = plans.filter((p) => names(p).some((n) => n.includes(w) || w.includes(n)));
  return loose.length ? loose : plans;
}

function hasAll(items: string[], need: string[]): boolean {
  const pool = items.map(wkey);
  for (const n of need) {
    const i = pool.indexOf(wkey(n));
    if (i < 0) return false;
    pool.splice(i, 1);
  }
  return true;
}

function removeItems(items: string[], rem: string[]) {
  for (const n of rem) {
    const i = items.findIndex((x) => wkey(x) === wkey(n));
    if (i >= 0) items.splice(i, 1);
  }
}

/** Items a choice gives (choice -1 = the "pick N different" list). */
export function choiceItems(o: WargearOption, pk: Pick<WargearPick, 'choice' | 'picks'>): string[] {
  return pk.choice < 0 ? pk.picks ?? [] : o.choices[pk.choice] ?? [];
}

/** How many models (or copies, for `stack` or `perItem`) may take option `o` in a unit of `size` models. */
export function wargearMax(sheet: DatasheetData, o: WargearOption, size: number, addons: string[] = [], picks: WargearPick[] = []): number {
  if (o.minModels && size < o.minModels) return 0;
  const plans = planModels(sheet, size, addons);
  const opts = sheet.wargearOptions ?? [];
  const optIdx = opts.indexOf(o);

  if (picks?.length) {
    const earlier = picks.filter((p) => p.opt !== optIdx && p.count > 0);
    applyWargear(sheet, plans, earlier);
  }

  const targets = whoModels(plans, o.who);
  const perIt = optPerItem(o);
  if (perIt) {
    const key = wkey(perIt);
    return targets.reduce((sum, p) => sum + p.items.filter((i) => wkey(i) === key).length, 0);
  }

  const req = needed(sheet, o);
  const notReq = optRequiresNot(o);
  let eligibleTargets = targets;
  if (req.length) {
    eligibleTargets = eligibleTargets.filter((p) => hasAll(p.items, req));
  }
  if (notReq.length) {
    eligibleTargets = eligibleTargets.filter((p) => !notReq.some((r) => p.items.some((i) => wkey(i) === wkey(r))));
  }
  const one = footnotes(sheet).one.filter((n) => starsOf(o.text).includes(n));
  eligibleTargets = eligibleTargets.filter((p) => free(p, o.replace) && !one.some((n) => p.marked?.includes(n) && !p.used.includes(optIdx)));

  const n = eligibleTargets.length;
  switch (o.scope) {
    case 'one': return Math.min(1, n);
    case 'upTo': return o.stack ? o.max ?? 1 : Math.min(o.max ?? 1, n);
    case 'perN': return Math.min(n, Math.floor((o.perOf ? whoModels(plans, o.perOf).length : size) / (o.per ?? 5)) * (o.max ?? 1));
    default: return n; // any, all
  }
}

/**
 * The item a swap takes away, as the models carry it. The data does not always name it the same way: "multi-laser" for
 * the Valkyrie's "Militarum multi-laser", "tool" for "twin torturer's tools", a typo ("Autoch-pattem"), "ranged weapon"
 * for whatever gun the model has. null: no model has anything like it.
 */
function carriedName(sheet: DatasheetData, everything: Set<string>, r: string): string | null {
  const k = wkey(r);
  if (everything.has(k)) return r;
  const all = [...everything];
  if (/^(ranged|melee) weapons?$/i.test(r.trim())) {
    const melee = /^melee/i.test(r.trim());
    return all.find((x) => { const w = sheet.weapons.find((y) => wkey(y.name) === x); return w && (w.profiles[0].range === 'Melee') === melee; }) ?? null;
  }
  // one or two letters apart ("pattem" / "pattern", "tri-bade" / "tri-blade")
  const near = (a: string, b: string) => {
    if (Math.abs(a.length - b.length) > 2 || a.length < 6) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    let j = 0;
    while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    return Math.max(a.length, b.length) - i - j <= 2;
  };
  return all.filter((x) => (k.length >= 5 && (x.includes(k) || k.includes(x))) || near(x, k))
    .sort((a, b) => Math.abs(a.length - k.length) - Math.abs(b.length - k.length))[0] ?? null;
}

/** Apply wargear choices to the planned models (in option order, so "if equipped with X" sees earlier swaps). Returns what could not be applied. */
function applyWargear(sheet: DatasheetData, plans: ModelPlan[], picks: WargearPick[]): string[] {
  const opts = sheet.wargearOptions ?? [];
  const problems: string[] = [];
  const everything = new Set(plans.flatMap((p) => p.items.map(wkey)));
  for (const pk of [...picks].sort((a, b) => a.opt - b.opt)) {
    const o = opts[pk.opt];
    if (!o || pk.count <= 0) continue;
    const gain = choiceItems(o, pk);
    if (!gain.length) continue;
    // what the models carry goes; when they carry none of it, an item another option gives must be taken first
    // ("its shuriken rifle", after the pistol was swapped for one); else it is a data quirk and nothing goes
    const carried = o.replace.map((r) => carriedName(sheet, everything, r)).filter((r): r is string => !!r);
    const need = carried.length ? carried : o.replace.filter((r) => opts.some((x) => x !== o && x.choices.some((c) => c.some((y) => wkey(y) === wkey(r)))));
    let left = pk.count;

    const perIt = optPerItem(o);
    const req = needed(sheet, o);
    const notReq = optRequiresNot(o);
    const notes = footnotes(sheet);
    const marks = starsOf(o.text);
    const one = notes.one.filter((n) => marks.includes(n));
    const keeps = [...inlineLocks(o), ...notes.locks.filter(([n]) => marks.includes(n)).flatMap(([, item]) => (item ? [item] : gain))];
    const took = (p: ModelPlan) => {
      if (keeps.length) (p.locked ??= []).push(...keeps);
      if (one.length) (p.marked ??= []).push(...one);
    };

    if (perIt) {
      const key = wkey(perIt);
      for (const p of whoModels(plans, o.who)) {
        if (left <= 0) break;
        const total = p.items.filter((i) => wkey(i) === key).length;
        p.usedPerItem ??= {};
        while (left > 0 && (p.usedPerItem[key] ?? 0) < total) {
          p.items.push(...gain);
          p.usedPerItem[key] = (p.usedPerItem[key] ?? 0) + 1;
          took(p);
          left--;
        }
      }
      if (left > 0) problems.push(`${gain.join(' + ')}: requires ${left} more ${perIt}`);
      continue;
    }

    if (o.stack) {
      const target = whoModels(plans, o.who)[0];
      if (target && (!req.length || hasAll(target.items, req)) && (!notReq.length || !notReq.some((r) => target.items.some((i) => wkey(i) === wkey(r))))) {
        for (; left > 0; left--) { target.items.push(...gain); took(target); }
      }
      if (left > 0) problems.push(`${gain.join(' + ')}: ${left} more model(s) needed carrying ${[...need, ...req].join(' + ') || 'the original weapon'}`);
      continue;
    }

    // rank-and-file first, so "1 model can …" does not take the sergeant's slot
    for (const p of [...whoModels(plans, o.who)].reverse()) {
      if (left <= 0) break;
      if (p.used.includes(pk.opt)) continue;
      if (!hasAll(p.items, need)) continue;
      if (req.length && !hasAll(p.items, req)) continue;
      if (notReq.length && notReq.some((r) => p.items.some((i) => wkey(i) === wkey(r)))) continue;
      if (!free(p, need) || one.some((n) => p.marked?.includes(n))) continue;
      removeItems(p.items, need);
      p.items.push(...gain);
      p.used.push(pk.opt);
      took(p);
      left--;
    }
    if (left > 0) {
      const needText = [...need, ...req].join(' + ') || (notReq.length ? `without ${notReq.join('/')}` : 'the original weapon');
      problems.push(`${gain.join(' + ')}: ${left} more model(s) needed carrying ${needText}`);
    }
  }
  return problems;
}

/** Points for costed wargear ("per thunder hammer +5", counted on every model that carries one) and add-on models. */
export function wargearPoints(sheet: DatasheetData | undefined, e: Pick<ArmyUnitEntry, 'models' | 'wargear' | 'addons' | 'comp'>): number {
  const costs = sheet?.wargearCosts ?? [];
  if (!sheet || !costs.length) return 0;
  const plans = planModels(sheet, e.models, e.addons, e.comp);
  applyWargear(sheet, plans, e.wargear ?? []);
  const addons = addonLines(sheet);
  let pts = 0;
  for (const c of costs) {
    if (addons.some((a) => a.name === c.name)) { pts += (e.addons ?? []).filter((a) => a === c.name).length * c.pts; continue; }
    const k = wkey(c.name);
    for (const p of plans) pts += p.items.filter((i) => wkey(i) === k).length * c.pts;
  }
  return pts;
}

/** Keep wargear choices legal for the unit size and refresh the cached wargear points (call after any change). */
export function syncWargear(sheet: DatasheetData | undefined, e: ArmyUnitEntry): ArmyUnitEntry {
  if (!sheet) return e;
  const opts = sheet.wargearOptions ?? [];
  const wargear: WargearPick[] = [];
  const sortedPicks = [...(e.wargear ?? [])].sort((a, b) => a.opt - b.opt);
  for (const pk of sortedPicks) {
    const o = opts[pk.opt];
    if (!o || pk.count <= 0) continue;
    const max = wargearMax(sheet, o, e.models, e.addons, wargear);
    const used = wargear.filter((x) => x.opt === pk.opt).reduce((a, x) => a + x.count, 0);
    let count = o.scope === 'all' ? (pk.count > 0 ? max : 0) : Math.min(pk.count, max - used);
    const bad = (n: number) => wargearProblems(sheet, { ...e, wargear: [...wargear, { ...pk, count: n }] }).length;
    if (count > 0 && pk.choice >= 0) {
      const was = wargearProblems(sheet, { ...e, wargear }).length;
      while (count > 0 && bad(count) > was) count--;
    }
    if (count > 0) wargear.push({ ...pk, count });
  }
  // the unit's own price follows the current points (a Munitorum Field Manual update changes lists already made)
  const base = pointsOptions(sheet).find((o) => o.models === e.models)?.pts ?? e.pts;
  const next: ArmyUnitEntry = { ...e, pts: base, wargear: e.wargear !== undefined ? wargear : (wargear.length ? wargear : undefined) };
  const wp = wargearPoints(sheet, next);
  return { ...next, wargearPts: wp || undefined };
}

/** Bring every entry's wargear choices and wargear points up to date (same object back when nothing changed). */
export function syncList(list: ArmyList, faction: FactionData): ArmyList {
  let changed = false;
  const units = list.units.map((u) => {
    let next = syncWargear(faction.datasheets.find((d) => d.name === u.datasheet), u);
    // the enhancement's price follows the current points too; foreign or inactive enhancements are stripped
    const enh = u.enhancement ? faction.detachments.filter((d) => list.detachments.includes(d.name)).flatMap((d) => d.enhancements).find((e) => e.name === u.enhancement) : undefined;
    if (u.enhancement && !enh) {
      next = { ...next, enhancement: undefined, enhancementPts: undefined };
    } else if (enh && enh.pts !== u.enhancementPts) {
      next = { ...next, enhancementPts: enh.pts };
    }
    if (faction.id === 'AoI' && list.detachments.includes('Veiled Blade Elimination Force') && next.enhancement === undefined) {
      const ext = EXTREMIS_ABILITIES[next.datasheet];
      if (ext) {
        const enhObj = faction.detachments.flatMap((d) => d.enhancements).find((e) => e.name === ext);
        if (enhObj) next = { ...next, enhancement: ext, enhancementPts: enhObj.pts };
      }
    }
    if (next.pts !== u.pts || next.enhancementPts !== u.enhancementPts || (next.wargearPts ?? 0) !== (u.wargearPts ?? 0) || JSON.stringify(next.wargear ?? []) !== JSON.stringify(u.wargear ?? [])) { changed = true; return next; }
    return u;
  });
  return changed ? { ...list, units } : list;
}

/** Points of damage one weapon does in a round to a typical mix of targets (Guardsmen, Marines, Terminators, a tank). */
function weaponPower(w: WeaponData): number {
  const targets = [
    { T: 3, Sv: 5, inv: 7, W: 1, pts: 6, share: 0.2 }, { T: 4, Sv: 3, inv: 7, W: 2, pts: 18, share: 0.35 },
    { T: 5, Sv: 2, inv: 4, W: 3, pts: 40, share: 0.2 }, { T: 10, Sv: 3, inv: 7, W: 12, pts: 160, share: 0.25 },
  ];
  // a weapon with several profiles (frag / krak) uses the best one for each target
  return targets.reduce((sum, t) => sum + t.share * Math.max(0, ...w.profiles.map((p) => {
    const blast = p.abilities.some((a) => a === 'blast' || a.startsWith('blast ')) ? (t.W === 1 ? 1.5 : 1.1) : 1;
    const a = exprAverage(p.A) * blast;
    const hit = p.skill === null ? 1 : Math.max(1, 7 - p.skill) / 6;
    const S = p.S ?? 3;
    const need = S >= 2 * t.T ? 2 : S > t.T ? 3 : S === t.T ? 4 : S * 2 <= t.T ? 6 : 5;
    const save = Math.min(t.Sv - p.AP, t.inv);
    const fail = Math.min(1, Math.max(0, (save - 1) / 6));
    const dmg = Math.min(exprAverage(p.D), t.W);
    // a gun works every turn from afar; a melee weapon only once the unit is in a fight
    const reach = typeof p.range === 'number' ? 0.6 + 0.4 * Math.min(p.range, 36) / 36 : 0.55;
    return a * hit * ((7 - need) / 6) * fail * (dmg / t.W) * t.pts * reach;
  })), 0);
}

const META = (wargearMeta as { units: Record<string, { models: number; items: Record<string, number> }> }).units;

/**
 * The loadout tournament players take most (data/wargear-meta.json, `npm run data:meta`), reached through the unit's
 * own options: the change that brings the unit's items closest to it is made first, then the next, while one helps.
 * Counts scale with the unit's size; only items the lists name are compared.
 * Options that cost points are left for the player (owner, 21 Nov 2026).
 * null when no list took the unit.
 */
export function metaWargear(sheet: DatasheetData, e: ArmyUnitEntry): ArmyUnitEntry | null {
  const m = META[sheet.name];
  if (!m || !sheet.wargearOptions?.length) return null;
  const want = new Map<string, number>();
  for (const [k, n] of Object.entries(m.items)) want.set(wkey(k), Math.round((n * e.models) / m.models));
  // the search below meets the same pick list many times (10 Raptors: 1.3 s on a laptop before these caches)
  const memo = <T,>(fn: (picks: WargearPick[]) => T) => { const c = new Map<string, T>(); return (picks: WargearPick[]) => { const k = JSON.stringify(picks); if (!c.has(k)) c.set(k, fn(picks)); return c.get(k)!; }; };
  const miss = memo((picks: WargearPick[]) => {
    const plans = planModels(sheet, e.models, e.addons, e.comp);
    applyWargear(sheet, plans, picks);
    const have = new Map<string, number>();
    for (const p of plans) for (const it of p.items) have.set(wkey(it), (have.get(wkey(it)) ?? 0) + 1);
    // only items the lists name (0 = named elsewhere, not taken): a name the GW app spells differently is not counted
    let d = 0;
    for (const [k, n] of want) d += Math.abs((have.get(k) ?? 0) - n);
    return d;
  });
  // what costs points is the player's choice: never taken here
  const costs = (items: string[]) => items.some((n) => sheet.wargearCosts?.some((c) => wkey(c.name) === wkey(n) && c.pts > 0));
  const taken = (n: string) => (want.get(wkey(n)) ?? 0) > 0;
  const opts = sheet.wargearOptions ?? [];
  const legal = memo((picks: WargearPick[]) => !wargearProblems(sheet, { ...e, wargear: picks }).length);
  // every legal one-step change of a pick list: one more or fewer of a choice, or one moved from another choice
  const neighbours = (picks: WargearPick[]): WargearPick[][] => {
    const out: WargearPick[][] = [];
    // legality is checked by the caller, and only for a change worth taking: the check is the slow part
    const add = (next: WargearPick[]) => { out.push(next.filter((p) => p.count > 0)); };
    opts.forEach((o, i) => {
      if (o.minModels && e.models < o.minModels) return;
      const mine = picks.filter((p) => p.opt === i);
      const rest = picks.filter((p) => p.opt !== i);
      const max = wargearMax(sheet, o, e.models, e.addons, picks);
      o.choices.forEach((items, ci) => {
        // a swap is taken only for an item the lists take (a free gain of an item spelled otherwise proves nothing)
        if (!items.length || costs(items) || !items.some(taken)) return;
        const cur = mine.find((p) => p.choice === ci)?.count ?? 0;
        const others = mine.filter((p) => p.choice !== ci);
        add([...rest, ...others, { opt: i, choice: ci, count: cur + 1 }]);
        if (cur > 0) add([...rest, ...others, { opt: i, choice: ci, count: cur - 1 }]);
        for (const ot of others) add([...rest, ...others.map((p) => (p === ot ? { ...p, count: p.count - 1 } : p)), { opt: i, choice: ci, count: cur + 1 }]);
        // the same model cannot take two options: give one of another option's picks up for this one (Rubric Marines: a warpflamer less, a soulreaper cannon more)
        for (const ot of rest) add([...rest.map((p) => (p === ot ? { ...p, count: p.count - 1 } : p)), ...others, { opt: i, choice: ci, count: cur + 1 }]);
        if (max > cur + 1) add([...rest, { opt: i, choice: ci, count: max }]); // a whole-unit swap in one step
      });
      if (o.pick && o.pickFrom?.length) {
        const top = o.pickFrom.filter((n) => !costs([n]) && taken(n)).sort((a, b) => (want.get(wkey(b)) ?? 0) - (want.get(wkey(a)) ?? 0)).slice(0, o.pick);
        if (top.length === o.pick) add([...rest, { opt: i, choice: -1, count: 1, picks: top }]);
      }
    });
    return out;
  };
  let picks: WargearPick[] = [];
  let now = miss(picks);
  for (let round = 0; round < 40 && now > 0; round++) {
    let best: { picks: WargearPick[]; v: number } | null = null;
    const near: { picks: WargearPick[]; v: number }[] = [];
    for (const next of neighbours(picks)) {
      const v = miss(next);
      if (v < (best?.v ?? now)) { if (legal(next)) best = { picks: next, v }; } else if (v <= now + 2) near.push({ picks: next, v });
    }
    // stuck: a step that frees what the next step needs (a chainsword given back so a lascannon has a boltgun to replace)
    if (!best) {
      near.sort((x, y) => x.v - y.v);
      let tried = 0;
      for (const mid of near) {
        if (tried >= 24) break;
        if (!legal(mid.picks)) continue;
        tried++;
        for (const next of neighbours(mid.picks)) {
          const v = miss(next);
          if (v < (best?.v ?? now) && legal(next)) best = { picks: next, v };
        }
      }
    }
    const b = best as { picks: WargearPick[]; v: number } | null;
    if (!b) break;
    picks = b.picks; now = b.v;
  }
  return { ...e, wargear: picks };
}

/**
 * The best free loadout for a new unit: every free option that adds a weapon (a hunter-killer missile, a rocket pod)
 * is taken, and a swap is made where the unit hits harder with it (a model shoots all its guns but fights with one
 * melee weapon, so a second melee weapon adds little). The best change is taken first, then the next, while one
 * helps. Options that cost points, gear that isn't a weapon, and "pick two" lists are left for the player.
 */
export function defaultWargear(sheet: DatasheetData | undefined, e: ArmyUnitEntry): ArmyUnitEntry {
  if (!sheet) return e;
  const meta = metaWargear(sheet, e);
  if (meta) return meta;
  if (!sheet.wargearOptions?.length) return e;
  const opts = sheet.wargearOptions;
  const costOf = (items: string[]) => items.reduce((a, n) => a + (sheet.wargearCosts?.find((c) => wkey(c.name) === wkey(n))?.pts ?? 0), 0);
  const isGear = (items: string[]) => items.some((n) => !weaponNamed(sheet, n));
  const powerCache = new Map<string, number>();
  const powerOf = (n: string) => {
    if (!powerCache.has(n)) { const w = weaponNamed(sheet, n); powerCache.set(n, w ? weaponPower(w) : 0); }
    return powerCache.get(n)!;
  };
  /** The whole unit: every gun each model carries, and its best melee weapon. */
  const unitPower = (picks: WargearPick[]) => {
    const plans = planModels(sheet, e.models, e.addons, e.comp);
    applyWargear(sheet, plans, picks);
    return plans.reduce((sum, p) => {
      let guns = 0, fist = 0;
      for (const it of p.items) {
        const w = weaponNamed(sheet, it);
        if (!w) continue;
        if (w.profiles[0].range === 'Melee') fist = Math.max(fist, powerOf(it)); else guns += powerOf(it);
      }
      return sum + guns + fist;
    }, 0);
  };
  const legal = (picks: WargearPick[]) => !wargearProblems(sheet, { ...e, wargear: picks }).length;
  let picks: WargearPick[] = [];

  // 1. Auto-equip all free additions (o.replace.length === 0, cost 0 pts: icons, drones, missiles, extra wargear)
  opts.forEach((o, i) => {
    if (o.replace.length > 0 || (o.minModels && e.models < o.minModels)) return;
    const max = wargearMax(sheet, o, e.models, e.addons, picks);
    if (max <= 0) return;
    const freeChoices = o.choices
      .map((items, choice) => ({ choice, items }))
      .filter((c) => c.items.length > 0 && costOf(c.items) === 0);
    if (!freeChoices.length) return;

    let used = picks.filter((p) => p.opt === i).reduce((sum, p) => sum + p.count, 0);
    // Pass 1: distribute across distinct free choices (ideal for drones and options forbidding duplicates)
    for (const fc of freeChoices) {
      if (used >= max) break;
      const stepCount = (freeChoices.length === 1 || o.scope === 'all') ? max - used : 1;
      for (let cnt = stepCount; cnt > 0; cnt--) {
        const candidate = [...picks, { opt: i, choice: fc.choice, count: cnt }];
        if (legal(candidate)) {
          picks = candidate;
          used += cnt;
          break;
        }
      }
    }
    // Pass 2: if slots remain and stack/duplicates are allowed, fill remaining slots
    if (used < max && (o.stack || o.scope === 'any' || o.scope === 'all')) {
      for (const fc of freeChoices) {
        if (used >= max) break;
        for (let cnt = max - used; cnt > 0; cnt--) {
          const existing = picks.find((p) => p.opt === i && p.choice === fc.choice);
          const next = existing
            ? picks.map((p) => (p === existing ? { ...p, count: p.count + cnt } : p))
            : [...picks, { opt: i, choice: fc.choice, count: cnt }];
          if (legal(next)) {
            picks = next;
            used += cnt;
            break;
          }
        }
      }
    }
  });

  // 2. Weapon swaps: greedily pick replacements that increase overall unit firepower
  let now = unitPower(picks);
  for (let round = 0; round < opts.length; round++) {
    let best: { picks: WargearPick[]; v: number; score: number } | null = null;
    // Prioritize limited options (scope !== 'any') first so heavy/special weapons (like Soulreaper cannon) aren't crowded out by mass swaps
    const candidates = opts.map((o, i) => ({ o, i })).sort((a, b) => {
      const aAny = a.o.scope === 'any' ? 1 : 0;
      const bAny = b.o.scope === 'any' ? 1 : 0;
      return aAny - bAny;
    });

    for (const { o, i } of candidates) {
      if (picks.some((p) => p.opt === i) || (o.minModels && e.models < o.minModels) || isGear(o.replace)) continue;
      const max = wargearMax(sheet, o, e.models, e.addons, picks);
      if (max <= 0) continue;
      o.choices.forEach((items, choice) => {
        if (!items.length || costOf(items) || isGear(items)) return;
        for (let n = max; n > 0; n--) {
          const next = [...picks, { opt: i, choice, count: n }];
          if (!legal(next)) continue;
          const v = unitPower(next);
          // Measure per-model efficiency to favor premier weapon upgrades (e.g. 1 heavy weapon)
          const score = (v - now) / Math.max(1, n);
          if (!best || score > best.score) best = { picks: next, v, score };
          break;
        }
      });
    }
    const b = best as { picks: WargearPick[]; v: number; score: number } | null;
    // a swap has to be clearly better; a free extra weapon is always taken
    if (!b || b.v <= now * 1.02 + 0.05) break;
    picks = b.picks;
    now = b.v;
  }
  return picks.length ? { ...e, wargear: picks } : e;
}

/** Rule problems with a unit's wargear choices (army validation). */
export function wargearProblems(sheet: DatasheetData, e: ArmyUnitEntry): string[] {
  const opts = sheet.wargearOptions ?? [];
  const out: string[] = [];
  const byOpt = new Map<number, number>();
  for (const pk of e.wargear ?? []) byOpt.set(pk.opt, (byOpt.get(pk.opt) ?? 0) + pk.count);
  for (const [i, n] of byOpt) {
    const o = opts[i];
    if (!o) continue;
    const max = wargearMax(sheet, o, e.models, e.addons, e.wargear);
    if (n > max) out.push(`${e.datasheet}: "${o.text.slice(0, 60)}…" allows at most ${max}`);
    // "duplicates are not allowed": each choice once (for "any number of models can each …" the rule is per model,
    // and one pick there stands for every model that takes it)
    if (o.distinct && o.scope !== 'any' && o.scope !== 'all') {
      const per = new Map<number, number>();
      for (const pk of e.wargear ?? []) if (pk.opt === i && pk.choice >= 0) per.set(pk.choice, (per.get(pk.choice) ?? 0) + pk.count);
      for (const [ci, k] of per) if (k > 1) out.push(`${e.datasheet}: ${o.choices[ci]?.join(' and ') ?? 'a choice'} can be taken only once ("${o.text.slice(0, 50)}…")`);
    }
  }
  for (const pk of e.wargear ?? []) {
    const o = opts[pk.opt];
    if (!o || pk.choice >= 0) continue;
    const picks = pk.picks ?? [];
    if (picks.length !== (o.pick ?? 2) || new Set(picks).size !== picks.length) out.push(`${e.datasheet}: select ${o.pick ?? 2} different weapons`);
    const ranged = picks.map((n) => weaponNamed(sheet, n)).filter((w): w is WeaponData => !!w && w.profiles[0].range !== 'Melee');
    const pistols = ranged.filter((w) => w.profiles.some((p) => p.abilities.includes('pistol')));
    if (ranged.length >= 2 && pistols.length !== 1) out.push(`${e.datasheet}: two ranged weapons only if exactly one is a Pistol`);
  }
  const plans = planModels(sheet, e.models, e.addons, e.comp);
  out.push(...applyWargear(sheet, plans, e.wargear ?? []).map((p) => `${e.datasheet}: ${p}`));
  const notes = footnotes(sheet);
  for (const u of new Set(notes.unique)) {
    if (plans.some((p) => p.items.filter((i) => sameItem(i, u)).length > 1)) out.push(`${e.datasheet}: a model cannot be equipped with more than one ${u}`);
  }
  for (const [a, b] of notes.apart) {
    if (plans.some((p) => [a, b].every((x) => p.items.some((i) => sameItem(i, x))))) out.push(`${e.datasheet}: a model cannot be equipped with both ${a} and ${b}`);
  }
  // "you cannot select the same weapon from this list more than once per unit"
  const taken = new Map<string, { n: number; max: number }>();
  for (const pk of e.wargear ?? []) {
    const o = opts[pk.opt];
    if (!o || pk.choice < 0 || pk.count <= 0) continue;
    const max = choiceLimit(sheet, o, e.models);
    if (max === Infinity) continue;
    const name = o.choices[pk.choice]?.join(' and ') ?? '';
    const t = taken.get(name) ?? { n: 0, max };
    taken.set(name, { n: t.n + pk.count, max: Math.min(t.max, max) });
  }
  for (const [name, t] of taken) if (t.n > t.max) out.push(`${e.datasheet}: ${name} can be taken at most ${t.max === 1 ? 'once' : `${t.max} times`} in the unit`);
  return out;
}

/** Short text of the non-default wargear, for list rows and sharing. */
export function wargearSummary(sheet: DatasheetData | undefined, e: ArmyUnitEntry): string {
  if (!sheet) return '';
  const opts = sheet.wargearOptions ?? [];
  const parts = (e.wargear ?? []).filter((pk) => pk.count > 0 && opts[pk.opt]).map((pk) => {
    const items = choiceItems(opts[pk.opt], pk);
    const counted = [...new Set(items)].map((n) => { const k = items.filter((x) => x === n).length; return k > 1 ? `${k}× ${n}` : n; });
    return `${pk.count > 1 ? `${pk.count}× ` : ''}${counted.join(' + ')}`;
  });
  for (const a of e.addons ?? []) parts.push(`+ ${a}`);
  return parts.join(', ');
}

/** Stat changes from wargear abilities the model carries: "The bearer has a Wounds characteristic of 4", "… a 4+ invulnerable save". */
function gearProfile(sheet: DatasheetData, gear: string[], base: ModelProfileData): ModelProfileData {
  let p = base;
  for (const g of gear) {
    const ab = sheet.abilities.find((a) => /wargear/i.test(a.type) && wkey(a.name) === wkey(g));
    if (!ab) continue;
    // stat changes listed with the item (2026 Codex data): +1 W, 4+ InSv …
    for (const md of ab.mods ?? []) {
      const n = parseInt(md.value, 10);
      if (Number.isNaN(n)) continue;
      if (md.stat === 'W') p = { ...p, W: md.type === 'set' ? n : p.W + n };
      if (md.stat === 'T') p = { ...p, T: md.type === 'set' ? n : p.T + n };
      if (md.stat === 'InSv' && (p.InSv === null || n < p.InSv)) p = { ...p, InSv: n };
      if (md.stat === 'Sv') p = { ...p, Sv: md.type === 'set' ? n : p.Sv - n };
    }
    if (ab.mods?.length) continue;
    const w = /bearer has a Wounds characteristic of (\d+)/i.exec(ab.text);
    if (w) p = { ...p, W: +w[1] };
    const inv = /bearer has an? (\d)\+ invulnerable save/i.exec(ab.text);
    if (inv && (p.InSv === null || +inv[1] < p.InSv)) p = { ...p, InSv: +inv[1] };
  }
  return p;
}

/** Feel No Pain a carried item gives the whole unit ("Models in the bearer's unit have the Feel No Pain 6+ ability"). */
export function gearFnp(sheet: DatasheetData, gear: string[]): number | undefined {
  let best: number | undefined;
  for (const g of gear) {
    const ab = sheet.abilities.find((a) => /wargear/i.test(a.type) && wkey(a.name) === wkey(g));
    const m = ab && /bearer's unit have the Feel No Pain (\d)\+/i.exec(ab.text.replace(/’/g, "'"));
    if (m && (best === undefined || +m[1] < best)) best = +m[1];
  }
  return best;
}

/** Distribute N models over composition lines: each line gets its minimum, the remainder goes to the largest line. */
export function distributeModels(sheet: DatasheetData, total: number, comp?: Record<string, number>): { comp?: string; profile: number; count: number }[] {
  const variants: typeof sheet.composition[] = [[]];
  for (const entry of sheet.composition) {
    if (/^\s*OR\s*$/i.test(entry.text)) variants.push([]);
    else if (entry.min !== undefined) variants[variants.length - 1].push(entry);
  }
  const lines = variants.find((variant) => {
    const min = variant.reduce((sum, entry) => sum + entry.min!, 0);
    const max = variant.reduce((sum, entry) => sum + entry.max!, 0);
    return total >= min && total <= max;
  }) ?? variants.filter((variant) => variant.length).sort((a, b) =>
    b.reduce((sum, entry) => sum + entry.min!, 0) - a.reduce((sum, entry) => sum + entry.min!, 0),
  )[0] ?? [];
  if (!lines.length) return [{ profile: 0, count: total }];
  // the player's own split (within each line's min-max) comes first; trimmed from the last lines if it is over the size
  const out = lines.map((c) => ({ comp: c.name, profile: matchProfile(sheet, c.name), count: Math.max(c.min!, Math.min(c.max!, (c.name ? comp?.[c.name] : undefined) ?? c.min!)) }));
  for (let i = out.length - 1, over = out.reduce((a, b) => a + b.count, 0) - total; i >= 0 && over > 0; i--) {
    const cut = Math.min(over, out[i].count - lines[i].min!);
    out[i].count -= cut;
    over -= cut;
  }
  let left = total - out.reduce((a, b) => a + b.count, 0);
  const order = [...lines.keys()].sort((a, b) => (lines[b].max! - lines[b].min!) - (lines[a].max! - lines[a].min!));
  for (const i of order) {
    if (left <= 0) break;
    const add = Math.min(left, lines[i].max! - out[i].count);
    out[i].count += add;
    left -= add;
  }
  if (left > 0) out[out.length - 1].count += left;
  return out.filter((o) => o.count > 0);
}

export function coreAbilities(sheets: DatasheetData[]): CoreAbilities {
  const core: CoreAbilities = {};
  const all = sheets.flatMap((s) => (s.abilities || []).filter((a) => a.type === 'Core'));
  const has = (n: string) => all.find((a) => a.name.toLowerCase() === n.toLowerCase());
  const fnp = has('Feel No Pain');
  if (fnp?.param) core.fnp = parseInt(fnp.param, 10);
  if (has('Stealth') && sheets.every((s) => (s.abilities || []).some((a) => a.name === 'Stealth'))) core.stealth = true;
  const lo = has('Lone Operative');
  if (lo) core.loneOperative = lo.param ? parseInt(lo.param, 10) : 12;
  if (has('Fights First') && sheets.every((s) => (s.abilities || []).some((a) => a.name === 'Fights First'))) core.fightsFirst = true;
  if (has('Deep Strike') && sheets.every((s) => (s.abilities || []).some((a) => a.name === 'Deep Strike'))) core.deepStrike = true;
  // 24.31 Scouts, 24.17 Infiltrators: an attached unit has them only if every one of its datasheets does (Scouts: the
  // lowest X among them)
  const every = (n: string) => sheets.every((s) => (s.abilities || []).some((a) => a.type === 'Core' && a.name.toLowerCase() === n.toLowerCase()));
  if (every('Scouts')) {
    const xs = sheets.map((s) => parseInt((s.abilities || []).find((a) => a.type === 'Core' && a.name.toLowerCase() === 'scouts')?.param ?? '', 10)).filter(Number.isFinite);
    if (xs.length) core.scouts = Math.min(...xs);
  }
  if (every('Infiltrators')) core.infiltrators = true;
  const dd = has('Deadly Demise');
  if (dd) core.deadlyDemise = (dd.param || '1').trim();
  if (has('Hover')) core.hover = true;
  const fd = has('Firing Deck');
  if (fd) core.firingDeck = parseInt(fd.param ?? '', 10) || 2;
  const dmg = sheets.find((s) => s.damaged)?.damaged;
  if (dmg) {
    core.damaged = parseInt(dmg.w.split(/[-‑]/).pop()!, 10);
    // what the card's Damaged rule does: -1 to hit, less OC, more melee attacks
    const txt = (dmg.text ?? '').replace(/[’]/g, "'");
    core.damagedHit = !txt || /subtract 1 from the Hit roll/i.test(txt);
    const oc = /subtract (\d+) from (?:this model's|its) Objective Control/i.exec(txt);
    if (oc) core.damagedOc = Number(oc[1]);
    const a = /add (\d+) to the Attacks characteristic of this model's melee weapons/i.exec(txt);
    if (a) core.damagedMeleeA = Number(a[1]);
  }
  return core;
}

let uidCounter = 0;
export const newUid = (p = 'u') => `${p}${Date.now().toString(36)}${(uidCounter++).toString(36)}`;

function makeModels(sheet: DatasheetData, e: Pick<ArmyUnitEntry, 'models' | 'wargear' | 'addons' | 'comp'>, unitId: string, bodyguard: boolean): ModelState[] {
  const isCharUnit = sheet.keywords.includes('CHARACTER');
  const maxW = sheet.models?.length ? Math.max(...sheet.models.map((m) => m.W)) : 1;
  const attendantRe = /veteran|disciple|acolyte|servitor|corv|cog|assistant|menhir|geminae|other|scion|guardsm|ghost|ravener/i;
  const plans = planModels(sheet, e.models, e.addons, e.comp);
  const picks = e.wargear ?? defaultWargear(sheet, e as ArmyUnitEntry).wargear ?? [];
  applyWargear(sheet, plans, picks);
  return plans.map((p, i) => {
    const weapons = p.items.map((n) => weaponNamed(sheet, n)).filter((w): w is WeaponData => !!w);
    const gear = p.items.filter((n) => !weaponNamed(sheet, n));
    const profile = gearProfile(sheet, gear, sheet.models[p.profile]);
    const isAttendant = sheet.models.length > 1 && profile.W < maxW && attendantRe.test(p.name || profile.name);
    const modelIsChar = isCharUnit && !isAttendant;
    const keywords = [...sheet.keywords, ...(sheet.factionKeywords || [])].filter((k) => modelIsChar || k !== 'CHARACTER');
    return {
      id: `${unitId}-m${i}`,
      name: p.name,
      profile: { ...profile },
      source: sheet.name,
      isCharacter: modelIsChar,
      isBodyguard: bodyguard,
      keywords,
      weapons,
      ...(gear.length ? { gear } : {}),
      x: -100, y: -100,
      ...baseShape(sheet, p.profile),
      rot: Math.PI / 2, // set again at the start of a game: pointing from its deployment zone to the enemy
      wounds: profile.W,
      dead: false,
    };
  });
}

/** Abilities that split a unit in two at Declare Battle Formations. `drop`: abilities the first / second unit loses. */
export const SPLITS: Record<string, { how: 'half' | 'byModel'; byName?: string; must?: boolean; drop?: [string[], string[]]; label: string }> = {
  'Combat Squads': { how: 'half', label: 'Split into two units of 5 (Combat Squads)' },
  'Taktikal Know-wotz': { how: 'half', drop: [['Found ’Em!'], ['Bomb Squig (Once per battle, per unit)']], label: 'Split into two units of 5 (one keeps Bomb Squig, the other Found ’Em!)' },
  'Let Loose the Wolves': { how: 'byModel', byName: 'Hunting Wol', must: true, label: 'Headtakers and Hunting Wolves always become separate units' },
};
/** Detachments that let units split (Veterans of the Fang: Grey Hunters). */
const DET_SPLITS = Object.entries((detData as unknown as { rules: Record<string, { splits?: { datasheets: string[]; how: 'half'; label: string } }> }).rules)
  .filter(([, r]) => r.splits).map(([name, r]) => ({ name, ...r.splits! }));
export const splitRuleOf = (sheet: DatasheetData | undefined, detachments: string[] = []) => {
  const a = sheet?.abilities.find((x) => SPLITS[x.name]);
  if (a) return { name: a.name, ...SPLITS[a.name] };
  const d = DET_SPLITS.find((x) => detachments.includes(x.name) && !!sheet && x.datasheets.includes(sheet.name));
  return d ? { name: d.name, how: d.how, label: d.label } as { name: string; how: 'half' | 'byModel'; byName?: string; must?: boolean; drop?: [string[], string[]]; label: string } : undefined;
};

/** Split one built unit into two (the leader, Warlord and enhancement stay with the first). */
function splitUnit(unit: UnitState, sheet: DatasheetData, rule: NonNullable<ReturnType<typeof splitRuleOf>>, bodyPts: number): UnitState | null {
  const body = unit.models.filter((m) => m.source === sheet.name);
  const moving = rule.how === 'half'
    ? body.filter((m) => !m.isCharacter).slice(-Math.floor(body.length / 2))
    : body.filter((m) => wkey(m.name).includes(wkey(rule.byName ?? '')));
  if (!moving.length || moving.length >= body.length) return null;
  const ids = new Set(moving.map((m) => m.id));
  unit.models = unit.models.filter((m) => !ids.has(m.id));
  unit.startingStrength = unit.models.length;
  const ptsB = Math.round((bodyPts * moving.length) / body.length);
  unit.pts -= ptsB;
  const drop = rule.drop ?? [[], []];
  unit.abilities = unit.abilities.filter((a) => !(a.sheet === sheet.name && drop[0].includes(a.name)));
  if (unit.sources.length === 1) unit.name = `${sheet.name} (1)`;
  const kws = [...new Set(moving.flatMap((m) => m.keywords))];
  return {
    ...unit,
    id: `${unit.id}-b`,
    name: `${sheet.name} (2)`,
    sources: [sheet.name],
    keywords: kws.length ? kws : sheet.keywords,
    models: moving,
    startingStrength: moving.length,
    abilities: unit.abilities.filter((a) => a.sheet === sheet.name && !drop[1].includes(a.name)).concat(drop[0].length ? sheet.abilities.filter((a) => drop[0].includes(a.name)).map((a) => ({ ...a, sheet: sheet.name, faction: unit.abilities[0]?.faction })) : []),
    core: coreAbilities([sheet]),
    pts: ptsB,
    transport: null,
    isWarlordUnit: false,
    enhancements: [],
    buffs: [],
    oneShotUsed: [],
    weaponsFired: [],
    chargeTargets: [],
  };
}

/** Blue Horrors abilities a Pink Horrors unit gets once its last Pink Horror is gone. */
export const BLUE_ONLY = ['Sullen Malevolence (Aura)', 'Exploding Horrors'];

export function buildUnits(list: ArmyList, faction: FactionData, owner: PlayerId): UnitState[] {
  const sheetOf = (e: ArmyUnitEntry) => faction.datasheets.find((d) => d.name === e.datasheet)!;
  const units: UnitState[] = [];
  const attached = list.units.filter((u) => u.attachTo && list.units.some((b) => b.uid === u.attachTo) && sheetOf(u));
  const tax = dupTaxes(list, faction);
  for (const e of list.units) {
    if (attached.includes(e)) continue;
    const sheet = sheetOf(e);
    if (!sheet) continue;
    const id = `p${owner}-${e.uid}`;
    // Collect direct and transitive joiners (e.g. Ogryn Bodyguard -> Command Squad -> Infantry Squad)
    const joiners: typeof attached = [];
    const seenJoiners = new Set<string>([e.uid]);
    let frontier = [e.uid];
    while (frontier.length) {
      const next = attached.filter((a) => frontier.includes(a.attachTo!) && !seenJoiners.has(a.uid));
      for (const n of next) seenJoiners.add(n.uid);
      joiners.push(...next);
      frontier = next.map((n) => n.uid);
    }
    const sheets = [sheet, ...joiners.map(sheetOf)];
    const models = [
      ...makeModels(sheet, e, id, joiners.length > 0),
      ...joiners.flatMap((j, k) => makeModels(sheetOf(j), j, `${id}-l${k}`, false)),
    ];
    const core = coreAbilities(sheets);
    // Attached units: each model keeps its own M characteristic (Core Rules, Different Move Characteristics); stealth is shared
    if (joiners.length > 0) {
      if (core.stealth === undefined && sheets.every((s) => s.keywords.includes('STEALTH') || (s.abilities || []).some((a) => /^stealth$/i.test(a.name)))) {
        core.stealth = true;
      }
    }
    // Sanctifiers: ATTACHED UNIT grants attached Ministorum Priest or Inquisitor Scouts 6"
    if (sheet.name === 'Sanctifiers' && joiners.length > 0) {
      core.scouts = 6;
      for (const m of models) if (!m.keywords.includes('SCOUTS')) m.keywords = [...m.keywords, 'SCOUTS'];
    }
    const fnp = sheets.map((sh) => gearFnp(sh, models.filter((m) => m.source === sh.name).flatMap((m) => m.gear ?? []))).filter((x): x is number => x !== undefined);
    if (fnp.length) core.fnp = Math.min(core.fnp ?? 7, ...fnp);
    // Marks of Chaos: the keyword picked in the army builder
    // (Daemonic Allegiance with none picked: Nurgle, its first option)
    const marks = [...new Set([e, ...joiners].map((x) => x.mark ?? (sheetOf(x).abilities.some((a) => a.name === 'Daemonic Allegiance') ? 'NURGLE' : undefined)).filter((k): k is string => !!k))];
    if (marks.length) for (const m of models) m.keywords = [...new Set([...m.keywords, ...marks])];

    // Propagate effective keywords (BATTLELINE, DEATHWING, RAVENWING, etc.) to models
    for (const m of models) {
      const sh = sheets.find((s) => s.name === m.source);
      if (sh) {
        const extra = effectiveKeywords(sh, list, faction).filter((k) => !m.keywords.includes(k));
        if (extra.length) m.keywords = [...new Set([...m.keywords, ...extra])];
      }
    }

    const keywords = [...new Set([
      ...sheets.flatMap((s) => effectiveKeywords(s, list, faction)),
      ...marks,
      ...(sheet.name === 'Sanctifiers' && joiners.length > 0 ? ['SCOUTS'] : []),
    ])];
    units.push({
      id,
      owner,
      name: joiners.length ? `${joiners.map((j) => j.datasheet).join(' + ')} + ${sheet.name}` : sheet.name,
      sources: sheets.map((s) => s.name),
      ...(joiners.length || !sheet.leads?.length ? {} : { leads: sheet.leads }),
      keywords,
      factionKeywords: [...new Set(sheets.flatMap((s) => s.factionKeywords))],
      models,
      startingStrength: models.length,
      abilities: [
        ...sheets.flatMap((s) => s.abilities.map((a) => ({ ...a, sheet: s.name, faction: s.ally ?? faction.id, model: a.model || (sheets.length > 1 ? s.name : undefined) }))),
        ...(sheet.abilities.some((a) => a.name.startsWith('HORRORS ARE PINK')) ? (faction.datasheets.find((d) => d.name === 'Blue Horrors')?.abilities ?? [])
          .filter((a) => BLUE_ONLY.includes(a.name)).map((a) => ({ ...a, sheet: sheet.name, faction: sheet.ally ?? faction.id })) : []),
        // an Enhancement works like an ability of the character carrying it (rules in data/abilities)
        ...[e, ...joiners].flatMap((x) => {
          const list = (x.enhancements && x.enhancements.length > 0)
            ? x.enhancements
            : (x.enhancement ? [{ name: x.enhancement, pts: x.enhancementPts ?? 0 }] : []);
          return list.map((item) => {
            const enh = faction.detachments.flatMap((d) => d.enhancements).find((n) => n.name === item.name);
            return { name: item.name, type: 'Enhancement' as const, text: enh?.text ?? '', sheet: x.datasheet, faction: faction.id, model: sheets.length > 1 ? x.datasheet : undefined };
          });
        }),
        ...[e, ...joiners].flatMap((x) => {
          const enh = extremisEnhancement(x, list, faction);
          return enh ? [{ name: enh.name, type: 'Enhancement' as const, text: enh.text, sheet: x.datasheet, faction: faction.id, model: sheets.length > 1 ? x.datasheet : undefined }] : [];
        }),
      ],
      core,
      // what the list says it costs: unit, enhancement, costed wargear and any duplicate tax
      pts: [e, ...joiners].reduce((a, j) => a + unitPoints(j) + (tax.get(j.uid) ?? 0) + extremisPoints(j, list, faction), 0),
      status: 'pending',
      embarkedIn: null,
      reserve: e.reserve || joiners.find((j) => j.reserve)?.reserve,
      transport: parseTransport(sheet.transport),
      weaponsFired: [],
      cantCharge: false,
      scoutDone: false,
      battleShocked: false,
      isWarlordUnit: !!(e.warlord || joiners.some((j) => j.warlord)),
      warlordSource: [e, ...joiners].find((j) => j.warlord)?.datasheet,
      enhancements: [
        ...[e, ...joiners].flatMap((x) => {
          const activeDets = (faction.detachments || []).filter((d) => (list.detachments || []).includes(d.name));
          const listEnh = (x.enhancements && x.enhancements.length > 0)
            ? x.enhancements
            : (x.enhancement ? [{ name: x.enhancement, pts: x.enhancementPts ?? 0 }] : []);
          return listEnh.flatMap((item) => {
            const enh = activeDets.flatMap((d) => d.enhancements || []).find((n) => n.name === item.name)
              ?? (faction.detachments || []).flatMap((d) => d.enhancements || []).find((n) => n.name === item.name);
            return enh ? [{ name: item.name, text: enh.text ?? '', model: x.datasheet }] : [];
          });
        }),
        ...[e, ...joiners].flatMap((x) => {
          const enh = extremisEnhancement(x, list, faction);
          return enh ? [{ name: enh.name, text: enh.text, model: x.datasheet }] : [];
        }),
      ],
      move: null, advanceRoll: null, maxMoved: 0, setUpTurn: -10, shotTurn: -10,
      selectedToShoot: false, declaredCharge: false, chargeRoll: null, chargedTurn: -10, chargeTargets: [],
      fought: false, foughtFirstUntilTurn: -10, stratagemPhase: null, oneShotUsed: [], buffs: [],
    });
    // Enhancements that change the model itself: "+2 W", "the following weapon: Name: Melee | A 6 | WS 2+ | S 7 | AP -3 | D 3"
    for (const x of [e, ...joiners]) {
      const activeDets = faction.detachments.filter((d) => list.detachments.includes(d.name));
      const listEnh = (x.enhancements && x.enhancements.length > 0)
        ? x.enhancements
        : (x.enhancement ? [{ name: x.enhancement, pts: x.enhancementPts ?? 0 }] : []);
      for (const item of listEnh) {
        const enh = activeDets.flatMap((d) => d.enhancements).find((n) => n.name === item.name)
          ?? faction.detachments.flatMap((d) => d.enhancements).find((n) => n.name === item.name);
        const m = units[units.length - 1].models.find((md) => md.source === x.datasheet && md.isCharacter) ?? units[units.length - 1].models.find((md) => md.source === x.datasheet);
        if (!enh || !m) continue;
        const w = /This model has \+(\d+) W\b/i.exec(enh.text);
        if (w) { m.profile = { ...m.profile, W: m.profile.W + +w[1] }; m.wounds = m.profile.W; }
        // "… and a Wounds characteristic of 5" (Flowing Flesh)
        // Deadly Demise from an enhancement (Warphead): the bearer explodes, even inside a mob
        const dd = /(?:Has|has the) Deadly Demise (D?\d+(?:\+\d+)?)/i.exec(enh.text);
        if (dd) m.deadlyDemise = dd[1];
        const wSet = /a Wounds characteristic of (\d+)/i.exec(enh.text);
        if (wSet) { m.profile = { ...m.profile, W: +wSet[1] }; m.wounds = m.profile.W; }
        // "Name [KEYWORD, KEYWORD]: Range 12" | A 3 | BS 2+ …" — the bracketed words are the weapon's abilities
        const wp = /following weapon:\s*([^:[]+?)\s*(?:\[([^\]]+)\])?\s*:\s*(?:Range\s*)?(Melee|\d+")\s*\|\s*A\s*(\S+)\s*\|\s*(?:WS|BS)\s*(\d)\+\s*\|\s*S\s*(\d+)\s*\|\s*AP\s*(-?\d+)\s*\|\s*D\s*([^.\s|]+)/i.exec(enh.text);
        if (wp) {
          const abilities = (wp[2] ?? '').split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
          m.weapons = [...m.weapons, { name: wp[1].trim(), profiles: [{ name: wp[1].trim(), range: wp[3] === 'Melee' ? 'Melee' : parseInt(wp[3], 10), A: wp[4], skill: +wp[5], S: +wp[6], AP: +wp[7], D: wp[8], abilities }] }];
        }
      }
    }
    // Split (Horrors): the models a destroyed Horror can turn into
    if (sheet.abilities.some((a) => a.name === 'Split')) {
      const u0 = units[units.length - 1];
      const base = u0.models[0];
      u0.templates = sheet.models.map((pr, i) => ({ ...structuredClone(base), id: `${id}-t${i}`, name: pr.name, profile: pr, wounds: pr.W, dead: true }));
    }
    const sp = splitRuleOf(sheet, list.detachments);
    if (sp && (e.split || sp.must)) {
      const second = splitUnit(units[units.length - 1], sheet, sp, e.pts + (e.wargearPts ?? 0));
      if (second) units.push(second);
    }
  }
  return units;
}

// ---------- army list validation (Muster Armies, 25) ----------

export function pointsOptions(sheet: DatasheetData) {
  return sheet.points[0]?.options ?? [];
}

export function listPoints(list: ArmyList, faction?: FactionData): number {
  const tax = faction ? dupTaxes(list, faction) : null;
  return list.units.reduce((a, u) => a + unitPoints(u) + (tax?.get(u.uid) ?? 0) + (faction ? extremisPoints(u, list, faction) : 0), 0);
}

/** 11th edition duplicate tax: the Nth and later copies of some datasheets cost more (uid → extra points). */
export function dupTaxes(list: ArmyList, faction: FactionData): Map<string, number> {
  const out = new Map<string, number>();
  const seen = new Map<string, number>();
  for (const u of list.units) {
    const n = (seen.get(u.datasheet) ?? 0) + 1;
    seen.set(u.datasheet, n);
    const sheet = faction.datasheets.find((d) => d.name === u.datasheet);
    const t = sheet?.dupTax;
    if (t) { if (n >= t.from) out.set(u.uid, t.pts); continue; }
    // a price list with a later tier ("YOUR 3RD + UNIT COSTS"): that copy pays the later price for its size
    const later = sheet?.points[1];
    const from = Number(/(\d+)(?:ST|ND|RD|TH)\s*\+/i.exec(later?.label ?? '')?.[1] ?? 0);
    if (!later || !from || n < from) continue;
    const a = sheet!.points[0].options.find((o) => o.models === u.models), b = later.options.find((o) => o.models === u.models);
    if (a && b && b.pts !== a.pts) out.set(u.uid, b.pts - a.pts);
  }
  return out;
}

/** A list entry's total: unit + enhancement + costed wargear. */
export function unitPoints(u: ArmyUnitEntry): number {
  const enhPts = (u.enhancements && u.enhancements.length > 0)
    ? u.enhancements.reduce((s, x) => s + x.pts, 0)
    : (u.enhancementPts ?? 0);
  return u.pts + enhPts + (u.wargearPts ?? 0);
}

const EXTREMIS_ABILITIES: Record<string, string> = {
  'Callidus Assassin': 'Decoy Targets',
  'Culexus Assassin': 'Esoteric Explosives',
  'Eversor Assassin': 'Intraneural Biotech',
  'Vindicare Assassin': 'Micromelta Rounds',
};

export function extremisEnhancement(u: ArmyUnitEntry, list: ArmyList, faction: FactionData) {
  if (u.enhancement) return undefined;
  if (faction.id !== 'AoI' || !list.detachments.includes('Veiled Blade Elimination Force')) return undefined;
  const sheet = faction.datasheets.find((d) => d.name === u.datasheet);
  const ability = EXTREMIS_ABILITIES[u.datasheet];
  if (!sheet?.keywords.includes('OFFICIO ASSASSINORUM') || !ability) return undefined;
  return faction.detachments.flatMap((d) => d.enhancements).find((enhancement) => enhancement.name === ability);
}

export const extremisPoints = (u: ArmyUnitEntry, list: ArmyList, faction: FactionData) => extremisEnhancement(u, list, faction)?.pts ?? 0;

/** Support character in this list (Captain of the Honour Guard: Cato Sicarius is Support while Marneus Calgar is in the army). */
export const supportIn = (list: ArmyList, d?: DatasheetData) => !!d && (d.isSupport || (d.name === 'Cato Sicarius' && list.units.some((u) => u.datasheet === 'Marneus Calgar')));

/** Enhancements a unit may take from the selected detachments (25.04). */

export function canLeaderAttach(leader: DatasheetData, body: DatasheetData, enhancement?: string): boolean {
  const leads = leader.leads || [];
  if (leads.includes(body.name)) return true;
  if (enhancement === 'Sorrowscent Vulture' && body.name === 'Warp Talons') return true;

  // 10th Edition ATTACHED UNIT rules across all factions:
  // Space Marines - Chapter specific bodyguard variants
  // Terminators: Deathwing Knights, Deathwing Terminator Squad, Wolf Guard Terminators, Deathwatch Terminator Squad
  if (
    ['Deathwing Knights', 'Deathwing Terminator Squad', 'Wolf Guard Terminators', 'Deathwatch Terminator Squad'].includes(body.name) &&
    (leads.includes('Terminator Squad') || leads.includes('Terminator Assault Squad'))
  ) return true;

  // Intercessors / Assault Intercessors: Blood Claws, Grey Hunters, Death Company Marines, Fortis Kill Team, Crusader Squad, Sword Brethren Squad
  if (
    ['Blood Claws', 'Grey Hunters', 'Death Company Marines', 'Fortis Kill Team', 'Crusader Squad', 'Sword Brethren Squad'].includes(body.name) &&
    (leads.includes('Intercessor Squad') || leads.includes('Assault Intercessor Squad'))
  ) return true;

  // Jump Pack Intercessors: Death Company Marines With Jump Packs, Sanguinary Guard, Skyclaws
  if (
    ['Death Company Marines With Jump Packs', 'Sanguinary Guard', 'Skyclaws'].includes(body.name) &&
    (leads.includes('Jump Pack Intercessor Squad') || leads.includes('Assault Intercessors with Jump Packs'))
  ) return true;

  // Heavy Intercessors: Indomitor Kill Team
  if (body.name === 'Indomitor Kill Team' && leads.includes('Heavy Intercessor Squad')) return true;

  // Infiltrators / Incursors: Spectrus Kill Team, Wolf Scouts
  if (
    ['Spectrus Kill Team', 'Wolf Scouts'].includes(body.name) &&
    (leads.includes('Infiltrator Squad') || leads.includes('Incursor Squad'))
  ) return true;

  // Bladeguard Veterans: Inner Circle Companions, Sword Brethren Squad
  if (
    ['Inner Circle Companions', 'Sword Brethren Squad'].includes(body.name) &&
    leads.includes('Bladeguard Veteran Squad')
  ) return true;

  // Company Heroes / Victrix Honour Guard
  if (body.name === 'Victrix Honour Guard' && (leads.includes('Company Heroes') || leader.name === 'Marneus Calgar')) return true;

  // Deathwatch Kill Teams
  if (body.name === 'Aquila Kill Team' && (leads.includes('Deathwatch Kill Team') || leads.includes('Deathwatch Veterans'))) return true;

  // Adepta Sororitas / Agents of the Imperium
  if (
    ['Sanctifiers', 'Dominion Squad', 'Celestian Sacresants', 'Novitiate Squad', 'Subductor Squad', 'Exaction Squad', 'Vigilant Squad'].includes(body.name) &&
    (leads.includes('Battle Sisters Squad') || leads.includes('Sisters of Battle Squad') || leader.keywords.includes('INQUISITOR') || leader.keywords.includes('MINISTORUM PRIEST') || leader.name === 'Ministorum Priest')
  ) return true;

  // Loyal Protector (Ogryn Bodyguard, Nork Deddog): joins any COMMAND SQUAD unit
  if (leader.keywords.includes('LOYAL PROTECTOR')) return body.keywords.includes('COMMAND SQUAD');

  // Astra Militarum
  if (
    ['Catachan Jungle Fighters', 'Death Korps of Krieg', 'Death Korps Of Krieg', 'Kasrkin', 'Infantry Squad'].includes(body.name) &&
    (leads.includes('Cadian Shock Troops') || leads.includes('Infantry Squad'))
  ) return true;

  // Chaos Space Marines
  if (
    ['Chosen', 'Khorne Berzerkers', 'Rubric Marines', 'Plague Marines', 'Noise Marines'].includes(body.name) &&
    leads.includes('Legionaries')
  ) return true;
  if (
    ['Scarab Occult Terminators', 'Deathshroud Bodyguard', 'Blightlord Terminators'].includes(body.name) &&
    leads.includes('Chaos Terminator Squad')
  ) return true;

  return false;
}

export function attachOptions(list: ArmyList, faction: FactionData, entry: ArmyUnitEntry): ArmyUnitEntry[] {
  const sheetOf = (n: string) => faction.datasheets.find((d) => d.name === n);
  const me = sheetOf(entry.datasheet);
  const isLoyal = !!me?.keywords.includes('LOYAL PROTECTOR');
  if (!me || (!me.leads.length && !isLoyal)) return [];
  return list.units.filter((b) => {
    if (b.uid === entry.uid || (!isLoyal && b.attachTo)) return false;
    const bodySheet = sheetOf(b.datasheet);
    if (!bodySheet || !canLeaderAttach(me, bodySheet, entry.enhancement)) return false;
    if (isLoyal) return !list.units.some((o) => o.uid !== entry.uid && o.attachTo === b.uid && sheetOf(o.datasheet)?.keywords.includes('LOYAL PROTECTOR'));
    return !list.units.some((o) => o.uid !== entry.uid && o.attachTo === b.uid && !sheetOf(o.datasheet)?.keywords.includes('LOYAL PROTECTOR') && supportIn(list, sheetOf(o.datasheet)) === supportIn(list, me));
  });
}

/**
 * Attach every loose Leader / Support character to a bodyguard unit, the way a player does at Declare Battle
 * Formations: leaders first, each into the most expensive squad it can join that has no leader yet (a character on
 * its own is an easy kill and wastes its leader ability). Used for the bot's army; the player's list is left alone.
 */
export function autoAttach(list: ArmyList, faction: FactionData): ArmyList {
  const sheetOf = (n: string) => faction.datasheets.find((d) => d.name === n);
  let units = [...list.units];
  const loose = units.filter((u) => !u.attachTo && (sheetOf(u.datasheet)?.leads.length || sheetOf(u.datasheet)?.keywords.includes('LOYAL PROTECTOR')) && !units.some((o) => o.attachTo === u.uid))
    .sort((a, b) => Number(!!sheetOf(a.datasheet)?.isSupport) - Number(!!sheetOf(b.datasheet)?.isSupport));
  for (const c of loose) {
    const cur = { ...list, units };
    const isLoyal = !!sheetOf(c.datasheet)?.keywords.includes('LOYAL PROTECTOR');
    const body = attachOptions(cur, faction, c).filter((b) => isLoyal || !sheetOf(b.datasheet)?.keywords.includes('CHARACTER'))
      .sort((a, b) => b.pts * b.models - a.pts * a.models)[0];
    if (body) units = units.map((u) => (u.uid === c.uid ? { ...u, attachTo: body.uid, embarkIn: undefined } : u));
  }
  return { ...list, units };
}

/** What an enhancement's "X model only" line is checked against: keywords, faction keywords, the name, the mark, and
 *  the unit's abilities ("model with the Deep Strike ability only"). */
export function fitKeywords(sheet: DatasheetData, list: ArmyList, faction: FactionData, mark?: string, gainsCharacter = false): string[] {
  return [...effectiveKeywords(sheet, list, faction), ...(gainsCharacter ? ['CHARACTER'] : []), ...sheet.factionKeywords, sheet.name, ...(mark ? [mark] : []),
    ...sheet.abilities.map((a) => `ABILITY:${a.name.toUpperCase()}`), ...(sheet.keywords.includes('DEEP STRIKE') ? ['ABILITY:DEEP STRIKE'] : [])];
}

export function enhancementOptions(list: ArmyList, faction: FactionData, entry: ArmyUnitEntry) {
  const sheet = faction.datasheets.find((d) => d.name === entry.datasheet);
  // allied units take no Enhancements (Freeblades, Dreadblades, Daemonic Pact; the others' own detachments aren't ours)
  // Loyal Protector (Ogryn Bodyguard / Nork Deddog): cannot be given Enhancements
  const isAlliedDaemon = !!sheet && sheet.factionKeywords.includes('LEGIONES DAEMONICA') && faction.id !== 'CD' && !list.detachments.includes('Tallyband Summoners');
  if (!sheet || sheet.ally || isAlliedDaemon || sheet.keywords.includes('LOYAL PROTECTOR')) return [];

  // Officio Assassinorum in Veiled Blade Elimination Force can take enhancements despite EPIC HERO
  const isOfficioVeiled = faction.id === 'AoI' && list.detachments.includes('Veiled Blade Elimination Force') && sheet.keywords.includes('OFFICIO ASSASSINORUM');

  // Detachment rules granting CHARACTER status:
  const isChar = sheet.keywords.includes('CHARACTER')
    || (list.detachments.includes('Houndpack Lance') && sheet.keywords.includes('WAR DOG'))
    || (list.detachments.includes('Subterranean Assault') && sheet.name.toLowerCase().includes('trygon'))
    || (list.detachments.includes('Steel Hammer') && sheet.keywords.includes('TITANIC') && sheet.factionKeywords.includes('ASTRA MILITARUM'))
    || (list.detachments.some((d) => d === 'Eldritch Raiders' || d === 'Corsair Coterie') && (sheet.keywords.includes('ANHRATHE') || sheet.factionKeywords.includes('ANHRATHE')));

  const allDetEnhancements = faction.detachments
    .filter((d) => list.detachments.includes(d.name))
    .flatMap((d) => d.enhancements.map((e) => ({ ...e, detachment: d.name })));

  // An EPIC HERO takes no enhancement, except Officio Assassinorum in Veiled Blade Elimination Force and an enhancement
  // whose own line names that datasheet (Pantheon of Woe: "C’tan Shard of the Deceiver model only", Prince Yriel).
  // A Class of Their Own (Acastus Knights, MFM v1.7): no Enhancement unless otherwise stated, as an EPIC HERO
  const epic = (sheet.keywords.includes('EPIC HERO') && !isOfficioVeiled) || !!sheet.noEnhancement;
  const fitWords = fitKeywords(sheet, list, faction, entry.mark, isChar && !sheet.keywords.includes('CHARACTER'));
  return allDetEnhancements.filter((e) => {
    const fit = enhancementFits(e.text, fitWords);
    if (epic && !(fit?.ok && fit.names.includes(sheet.name.toUpperCase()))) return false;
    if (!isChar && !e.upgrade) return false;
    // Check if the enhancement specifically fits this datasheet/unit (e.g. ADEPTUS ASTARTES, PSYKER, CAPTAIN, DEATHWING only)
    if (fit && !fit.ok) return false;
    return true;
  });
}

/**
 * Whether an enhancement's "X model only" / "X or Y model only" line lets this datasheet take it.
 * Null when the text names no such restriction (or one this check can't read).
 */
export function enhancementFits(text: string, keywords: string[]): { ok: boolean; need: string; names: string[] } | null {
  // "(One per army) ADEPTUS CUSTODES INFANTRY/MOUNTED unit only (excluding TERMINATOR units)."
  const t = text.replace(/^[–—]\s*/, '').replace(/^\([^)]+\)\s*/, '').replace(/\s+/g, ' ').trim();
  // keywords in capitals, or a datasheet's name ("Big Mek with Shokk Attack Gun model only", "Great Unclean One only")
  // Supports accents e.g. Kâhl, and (excluding ...) before or after "only"
  // "LEAGUES OF VOTANN model equipped with an Autoch-pattern combi-bolter only": a weapon, not a keyword: no restriction here
  if (/\bequipped with\b/i.test(t.split(/\bonly\b/i)[0]) && /\bonly\b/i.test(t)) return null;
  // "Tyranids model with the Deep Strike ability only"
  const ab = /^([\p{L}][\p{L}’'\- /]*?)(?:\s+(?:model|unit)s?)?\s+with the ([\p{L}’'\- ]+?) ability only/iu.exec(t);
  if (ab) {
    const up = keywords.map((k) => safeUpper(k));
    const w = new Set(up.flatMap((k) => k.split(/\s+/)));
    const base = ab[1].toUpperCase().trim().split(/\s+/).every((x) => w.has(x));
    return { ok: base && up.includes(`ABILITY:${ab[2].toUpperCase().trim()}`), need: `${ab[1].toUpperCase()} with ${ab[2].toUpperCase()}`, names: [] };
  }
  const m = /^([\p{L}][\p{L}’'\- /]+?(?:(?:,| or| OR) [\p{L}][\p{L}’'\- /]+?)*)(?:\s+(?:model|unit)s?)?(?:\s+\(excluding\s+([\p{L}][\p{L}’'\-/ ]+?)(?:\s+(?:model|unit)s?)?\))?\s+only(?:[ ,]\s*\(excluding\s+([\p{L}][\p{L}’'\-/ ]+?)(?:\s+(?:model|unit)s?)?\))?/iu.exec(t);
  if (!m) return null;
  const target = m[1].toUpperCase();
  const excludedStr = (m[2] || m[3] || '').toUpperCase();
  // "ADEPTUS CUSTODES INFANTRY/MOUNTED": the words before the last one go with each alternative
  const alts = target.split(/,| OR /).map((k) => k.trim()).filter(Boolean).flatMap((k) => {
    if (!k.includes('/')) return [k];
    const parts = k.split('/');
    const head = parts[0].split(/\s+/);
    const prefix = head.slice(0, -1).join(' ');
    // "INFANTRY/MOUNTED" after a faction name takes it as a prefix; "Big Mek/Mek" is two names: either reading counts
    return [parts[0], ...parts.slice(1).flatMap((x) => (prefix ? [`${prefix} ${x.trim()}`, x.trim()] : [x.trim()]))];
  });
  // "ADEPTUS ASTARTES INFANTRY" is two keywords together: every word has to be among the unit's keyword words
  const words = new Set(keywords.flatMap((k) => safeUpper(k).split(/\s+/)));
  // "SCOUT SENTINEL unit only" fits a datasheet keyworded SCOUT SENTINELS: a plural matches its singular
  const has = (n: string) => n.trim().split(/\s+/).every((w) => words.has(w) || words.has(`${w}S`));
  const names = alts.map((a) => a.trim());
  if (excludedStr && excludedStr.split('/').some(has)) return { ok: false, need: `${alts.join(' / ')} (excluding ${excludedStr})`, names };
  return { ok: alts.some(has), need: alts.join(' / '), names };
}

/**
 * Can this unit (with its attached Leader / Support) start the battle inside that transport?
 * `why` is set when it can't ride it at all or the transport has no room left for it.
 */
/** The slots a unit and the leaders attached to it need in a transport (info); `why` when one of them cannot ride it. */
export function riderSpace(list: ArmyList, faction: FactionData, info: NonNullable<ReturnType<typeof parseTransport>>, uid: string): { why: string | null; n: number; pool: number } {
  const sheetOf = (n: string) => faction.datasheets.find((d) => d.name === n);
  let n = 0;
  let pool = 0;
  for (const g of list.units.filter((x) => x.uid === uid || x.attachTo === uid)) {
    const sh = sheetOf(g.datasheet);
    if (!sh) continue;
    const fit = transportFit(info, [...sh.keywords, ...sh.factionKeywords, sh.name]);
    if (fit.why) return { why: fit.why, n: 0, pool: 0 };
    if (g.uid === uid) pool = fit.pool ?? 0; // the squad's own pool (an attached leader rides with it)
    if (info.unitCapacity) { n += 1; break; }
    const isSplit = g.split || (info.text && /split into two units/i.test(info.text) && g.models > info.capacity);
    const effModels = isSplit ? Math.ceil(g.models / 2) : g.models;
    n += effModels * fit.space;
  }
  return { why: null, n, pool };
}

export function embarkCheck(list: ArmyList, faction: FactionData, riderUid: string, transportUid: string): { why: string | null; full: boolean; need: number; used: number; capacity: number } {
  const sheetOf = (n: string) => faction.datasheets.find((d) => d.name === n);
  const t = list.units.find((x) => x.uid === transportUid);
  const info = parseTransport(t && sheetOf(t.datasheet)?.transport);
  if (!t || !info || t.uid === riderUid) return { why: 'Not a transport', full: false, need: 0, used: 0, capacity: 0 };
  const spaceOf = (uid: string) => riderSpace(list, faction, info, uid);
  const me = spaceOf(riderUid);
  const capacity = (info.pools?.[me.pool] ?? info).capacity;
  const used = list.units
    .filter((u) => !u.attachTo && u.uid !== riderUid && (u.embarkIn === t.uid || list.units.some((c) => c.attachTo === u.uid && c.embarkIn === t.uid)))
    .map((r) => spaceOf(r.uid))
    .filter((r) => r.pool === me.pool)
    .reduce((a, r) => a + r.n, 0);
  if (me.why) return { why: me.why, full: false, need: 0, used, capacity };
  const full = used + me.n > capacity;
  return { why: full ? `Full (${used}/${capacity}, needs ${me.n})` : null, full, need: me.n, used, capacity };
}

/** Each TRANSPORT in the list and the units chosen to start the battle inside it (attached leaders ride with their unit). */
export function transportLoads(list: ArmyList, faction: FactionData) {
  const sheetOf = (n: string) => faction.datasheets.find((d) => d.name === n);
  return list.units.flatMap((t) => {
    const ts = sheetOf(t.datasheet);
    const info = parseTransport(ts?.transport);
    if (!ts || !info) return [];
    const riders = list.units.filter((u) => {
      if (u.attachTo) return false;
      if (u.embarkIn === t.uid) return true;
      return list.units.some((c) => c.attachTo === u.uid && c.embarkIn === t.uid);
    });
    const problems: string[] = [];
    let used = 0;
    const usedIn: number[] = (info.pools ?? [info]).map(() => 0);
    for (const r of riders) {
      for (const g of [r, ...list.units.filter((x) => x.attachTo === r.uid)]) {
        const sh = sheetOf(g.datasheet);
        if (!sh) continue;
        const fit = transportFit(info, [...sh.keywords, ...sh.factionKeywords, sh.name]);
        if (fit.why) problems.push(`${g.datasheet} cannot embark in ${t.datasheet}: ${fit.why}`);
        else if (info.unitCapacity) {
          used += 1;
          usedIn[0] += 1;
          break;
        } else {
          const isSplit = g.split || (info.text && /split into two units/i.test(info.text) && g.models > info.capacity);
          const effModels = isSplit ? Math.ceil(g.models / 2) : g.models;
          used += effModels * fit.space;
          usedIn[fit.pool ?? 0] += effModels * fit.space;
        }
      }
    }
    (info.pools ?? [info]).forEach((p, i) => { if (usedIn[i] > p.capacity) problems.push(`${t.datasheet}: not enough room (${usedIn[i]}/${p.capacity})`); });
    if (ts.keywords.includes('DEDICATED TRANSPORT') && !riders.length) problems.push(`${t.datasheet} (Dedicated Transport) is empty: it must start the battle with a unit embarked or it is destroyed — tap the transport's ⋮ → Embark`);
    return [{ uid: t.uid, name: t.datasheet, capacity: info.capacity, used, riders: riders.map((r) => r.uid), pools: info.pools?.map((p, i) => ({ capacity: p.capacity, used: usedIn[i] })), problems }];
  });
}

export const CHAOS_MARKS = ['KHORNE', 'TZEENTCH', 'NURGLE', 'SLAANESH', 'CHAOS UNDIVIDED'];
const titleMark = (k: string) => k.charAt(0) + k.slice(1).toLowerCase();
/** The Mark of Chaos a unit counts as having: from its datasheet keywords, picked in the builder (none picked: Chaos
 *  Undivided), or null when it takes no mark (an EPIC HERO, or not HERETIC ASTARTES). */
export function effectiveMark(u: ArmyUnitEntry, sheet?: DatasheetData): string | null {
  if (!sheet) return null;
  const own = CHAOS_MARKS.find((k) => sheet.keywords.includes(k));
  if (own) return own;
  if (!markable(sheet)) return null;
  return u.mark ?? 'CHAOS UNDIVIDED';
}
/** The unit picks a Mark of Chaos in Pactbound Zealots: HERETIC ASTARTES, not an EPIC HERO, no god keyword yet. */
export const markable = (sheet: DatasheetData) => sheet.factionKeywords.includes('HERETIC ASTARTES') && !sheet.keywords.includes('EPIC HERO')
  && !CHAOS_MARKS.some((k) => sheet.keywords.includes(k));

/**
 * Checks whether a unit has the BATTLELINE keyword, either intrinsically on its datasheet
 * or dynamically granted by an active Detachment rule or datasheet ability across 11th edition.
 */
export function isBattlelineUnit(
  sheet: DatasheetData | undefined,
  listOrDets?: ArmyList | string[] | null,
  faction?: FactionData | null,
): boolean {
  if (!sheet) return false;
  if (sheet.role === 'Dedicated Transports' || sheet.keywords.includes('DEDICATED TRANSPORT')) return false;
  if (sheet.keywords.includes('BATTLELINE') || sheet.role === 'Battleline') return true;
  if (sheet.name === 'Belisarius Cawl') return true; // Mantra of Discipline gives BATTLELINE

  const dets = Array.isArray(listOrDets)
    ? listOrDets
    : (listOrDets?.detachments ?? []);

  if (!dets.length) return false;

  const n = sheet.name.toLowerCase();
  const kw = sheet.keywords;
  const hasDet = (detName: string) => {
    const target = detName.toLowerCase().replace(/’/g, "'");
    return dets.some((d) => d.toLowerCase().replace(/’/g, "'") === target);
  };

  // 1. AM: Bridgehead Strike -> Fire Zone Purge:
  // "If a friendly MILITARUM TEMPESTUS OFFICER model is your WARLORD, friendly TEMPESTUS SCIONS units have: BATTLELINE. +1 OC."
  if (hasDet('Bridgehead Strike') && n === 'tempestus scions') {
    if (listOrDets && typeof listOrDets === 'object' && !Array.isArray(listOrDets) && faction) {
      const warlordEntry = listOrDets.units.find((u) => u.warlord);
      if (warlordEntry) {
        const wSheet = faction.datasheets.find((d) => d.name === warlordEntry.datasheet);
        const wKws = [...(wSheet?.keywords ?? []), ...(wSheet?.factionKeywords ?? [])].map((x) => x.toUpperCase());
        return wKws.includes('MILITARUM TEMPESTUS') && wKws.includes('OFFICER');
      }
    }
    // In builder or before Warlord is assigned, treat as active for Bridgehead Strike
    return true;
  }

  // 2. AC: Null Maiden Vigil -> Silent Sisterhood: Prosecutor Squad has BATTLELINE
  if (hasDet('Null Maiden Vigil') && (n === 'prosecutor squad' || n === 'prosecutors')) return true;

  // 3. AE: Windrider Host -> Ride the Wind: Windriders gain BATTLELINE
  if (hasDet('Windrider Host') && n === 'windriders') return true;

  // 4. AE: Spirit Conclave -> Shepherds of the Dead: Wraithblades and Wraithguard gain BATTLELINE
  if (hasDet('Spirit Conclave') && (n === 'wraithblades' || n === 'wraithguard')) return true;

  // 5. AE: Ghosts of the Webway / Serpent’s Brood -> Acrobatic Onslaught / Boons of the Brood: Troupe gain BATTLELINE
  if ((hasDet('Ghosts of the Webway') || hasDet('Serpent’s Brood')) && n === 'troupe') return true;

  // 6. CSM: Chaos Cult -> KEYWORDS: Traitor Guardsmen Squad gain BATTLELINE
  if (hasDet('Chaos Cult') && (n === 'traitor guardsmen squad' || n === 'traitor guardsmen squads')) return true;

  // 7. DG: Shamblerot Vectorium -> Numberless Horde: Poxwalkers gain BATTLELINE
  if (hasDet('Shamblerot Vectorium') && n === 'poxwalkers') return true;

  // 8. LoV: Dêlve Assault Shift -> Fury From The Dêlve: Cthonian Beserks gain BATTLELINE
  if ((hasDet('Dêlve Assault Shift') || hasDet('Delve Assault Shift')) && (n === 'cthonian beserks' || n === 'cthonian berserks')) return true;

  // 9. ORK: Kult of Speed -> Adrenaline Junkies: Warbikers have BATTLELINE
  if (hasDet('Kult of Speed') && n === 'warbikers') return true;

  // 10. ORK: Taktikal Brigade -> Suspiciously Well Organised: Stormboyz have BATTLELINE
  if (hasDet('Taktikal Brigade') && n === 'stormboyz') return true;

  // 11. ORK: Runt Swarm -> Sneaky Little Gitz: Gretchin have BATTLELINE
  if (hasDet('Runt Swarm') && n === 'gretchin') return true;

  // 12. QI: Spearhead-At-Arms -> Knightly Teachings: Armiger models gain BATTLELINE
  if (hasDet('Spearhead-At-Arms') && kw.includes('ARMIGER')) return true;

  // 13. QT: Houndpack Lance -> Marked Prey: War Dog units have BATTLELINE
  if (hasDet('Houndpack Lance') && kw.includes('WAR DOG')) return true;

  // 14. SM: Darkflight Pursuit -> Black-winged Vengeance: Outrider Squad units have BATTLELINE
  if (hasDet('Darkflight Pursuit') && n === 'outrider squad') return true;

  // 15. TAU: Kroot Hunting Pack -> KEYWORDS: Kroot Carnivores have BATTLELINE
  if (hasDet('Kroot Hunting Pack') && (n === 'kroot carnivores' || n === 'kroot carnivore')) return true;

  // 16. TS: Warpmeld Pact / Servants of Change -> Warpmeld Sacrifice / All-Seeing Mutant Hordes: Tzaangors have BATTLELINE
  if ((hasDet('Warpmeld Pact') || hasDet('Servants of Change')) && n === 'tzaangors') return true;

  // 17. TYR: Warrior Bioform Onslaught -> Leader-beasts: Tyranid Warriors have BATTLELINE
  if (hasDet('Warrior Bioform Onslaught') && (n === 'tyranid warriors with ranged bio-weapons' || n === 'tyranid warriors with melee bio-weapons')) return true;

  // 18. WE: Cult of Blood -> Idols of Khorne: Jakhals and Goremongers gain BATTLELINE
  if (hasDet('Cult of Blood') && (n === 'jakhals' || n === 'goremongers')) return true;

  return false;
}

/** Returns the unit's effective keywords, adding BATTLELINE, DEATHWING, RAVENWING if granted by detachment, subfaction, or ability. */
export function effectiveKeywords(
  sheet: DatasheetData | undefined,
  listOrDets?: ArmyList | string[] | null,
  faction?: FactionData | null,
): string[] {
  if (!sheet) return [];
  const base = [...sheet.keywords];
  if (isBattlelineUnit(sheet, listOrDets, faction) && !base.includes('BATTLELINE')) {
    base.push('BATTLELINE');
  }

  // Contagion Engines (Death Guard): these four datasheets count as CONTAGION ENGINE units (the Detachment rule grants it)
  const dgDets = Array.isArray(listOrDets) ? listOrDets : (listOrDets?.detachments ?? []);
  if (dgDets.includes('Contagion Engines') && /^(foetid bloat-drone|helbrute|myphitic blight-hauler)/i.test(sheet.name) && !base.includes('CONTAGION ENGINE')) base.push('CONTAGION ENGINE');

  // Dark Angels: The Deathwing & The Ravenwing
  const isDarkAngels = (() => {
    if (listOrDets && typeof listOrDets === 'object' && !Array.isArray(listOrDets)) {
      if (listOrDets.subfaction === 'DARK ANGELS') return true;
      if (listOrDets.detachments?.some((n) => ['Inner Circle Task Force', 'Wrath of the Rock', 'Darkflight Pursuit'].includes(n))) return true;
    }
    const dets = Array.isArray(listOrDets) ? listOrDets : (listOrDets?.detachments ?? []);
    if (dets.some((n) => ['Inner Circle Task Force', 'Wrath of the Rock', 'Darkflight Pursuit'].includes(n))) return true;
    if (faction && dets.some((n) => faction.detachments?.find((d) => d.name === n)?.subfaction === 'DARK ANGELS')) return true;
    return false;
  })();

  if (isDarkAngels && (!sheet.subfaction || sheet.subfaction === 'DARK ANGELS')) {
    const deathwingNames = [
      'Bladeguard Ancient',
      'Bladeguard Veteran Squad',
      'Sternguard Veteran Squad',
      'Vanguard Veteran Squad With Jump Packs',
      'Vanguard Veteran Squad with Jump Packs',
      'Land Raider',
      'Land Raider Crusader',
      'Land Raider Redeemer',
      'Repulsor',
      'Repulsor Executioner',
    ];
    // MFM v1.7: TERMINATOR units excluding the Deathwatch Terminator Squad
    const isDeathwing = (base.includes('TERMINATOR') && sheet.name !== 'Deathwatch Terminator Squad')
      || base.includes('DREADNOUGHT')
      || deathwingNames.includes(sheet.name);

    if (isDeathwing && !base.includes('DEATHWING')) {
      base.push('DEATHWING');
    }

    const isRavenwing = base.includes('MOUNTED')
      || (base.includes('VEHICLE') && base.includes('FLY'));

    if (isRavenwing && !base.includes('RAVENWING')) {
      base.push('RAVENWING');
    }
  }

  return base;
}

/** Computes effective model OC taking into account detachment rules like Fire Zone Purge (+1 OC) and Travelling Players (OC 2). */
export function effectiveModelOc(
  sheet: DatasheetData | undefined,
  modelProfile: { name?: string; OC?: number | null },
  listOrDets?: ArmyList | string[] | null,
  faction?: FactionData | null,
): number {
  if (!sheet) return modelProfile.OC ?? 0;
  const baseModel = sheet.models?.find((m) => !modelProfile.name || m.name === modelProfile.name) ?? sheet.models?.[0];
  const base = baseModel?.OC ?? modelProfile.OC ?? 0;
  const dets = Array.isArray(listOrDets) ? listOrDets : (listOrDets?.detachments ?? []);
  if (dets.includes('Bridgehead Strike') && sheet.name === 'Tempestus Scions' && isBattlelineUnit(sheet, listOrDets, faction)) {
    return base + 1;
  }
  if ((dets.includes('Ghosts of the Webway') || dets.includes('Serpent’s Brood') || dets.includes("Serpent's Brood")) && sheet.name === 'Troupe') {
    return 2;
  }
  return base;
}

/**
 * The entries of a group (squad, Leader, Support ...) that keep it from Deep Strike: an attached unit has the ability only
 * if every unit in it has it, on its datasheet or from an Enhancement. An Enhancement that gives it to the bearer's whole
 * unit settles the group; one that gives it to the bearer alone only covers the bearer.
 */
export function deepStrikeGap(list: ArmyList, faction: FactionData, root: ArmyUnitEntry): ArmyUnitEntry[] {
  const members = groupOf(list, root);
  const enhNames = (e: ArmyUnitEntry) => [e.enhancement, ...(e.enhancements ?? []).map((x) => x.name)];
  if (members.some((e) => enhNames(e).some((n) => enhancementDeepStrike(n) === 'unit'))) return [];
  return members.filter((e) => {
    const sh = faction.datasheets.find((d) => d.name === e.datasheet);
    if (!sh) return false;
    return !((sh.abilities || []).some((a) => /deep strike/i.test(a.name)) || enhNames(e).some((n) => enhancementDeepStrike(n) === 'model'));
  });
}

/** Detachments already in `names` that share a unique tag with `name` (MFM: two with the same tag cannot be taken). */
export function uniqueClash(faction: FactionData, names: string[], name: string): string[] {
  const tag = faction.detachments.find((d) => d.name === name)?.unique;
  return tag ? names.filter((n) => n !== name && faction.detachments.find((d) => d.name === n)?.unique === tag) : [];
}

export function validateList(list: ArmyList, faction: FactionData, size: { points: number; dp: number; unitLimit: number; enhancements: number }): string[] {
  const errs: string[] = [];
  const pts = listPoints(list, faction);
  if (pts > size.points) errs.push(`Over the points limit: ${pts}/${size.points}`);
  const dp = list.detachments.reduce((a, n) => a + (faction.detachments.find((d) => d.name === n)?.dp ?? 0), 0);
  if (dp > size.dp && !(list.detachments.length === 1 && size.dp === 2 && dp === 3)) errs.push(`Too many Detachment Points: ${dp}/${size.dp}`);
  for (const u of list.units) if (!faction.datasheets.some((d) => d.name === u.datasheet)) errs.push(`${u.datasheet}: not in 11th edition (Legends or removed) — remove it from the army`);
  for (const n of list.detachments) if (!faction.detachments.some((d) => d.name === n)) errs.push(`Detachment "${n}" is not in 11th edition — remove it`);
  list.detachments.forEach((n, i) => {
    const clash = uniqueClash(faction, list.detachments.slice(0, i), n)[0];
    if (clash) errs.push(`${clash} and ${n} are both ${faction.detachments.find((d) => d.name === n)!.unique}: an army can take only one`);
  });
  // sub-faction (Chapter): units and detachments must be generic or from the chosen one
  const subName = (k: string) => faction.subfactions?.options.find((o) => o.keyword === k)?.name ?? k;
  for (const n of list.detachments) {
    const d = faction.detachments.find((x) => x.name === n);
    if (d?.subfaction && d.subfaction !== list.subfaction) errs.push(list.subfaction ? `Detachment "${n}" belongs to ${subName(d.subfaction)} and cannot be used by ${subName(list.subfaction)}` : `Detachment "${n}" requires ${faction.subfactions?.label ?? 'sub-faction'}: ${subName(d.subfaction)}`);
  }
  for (const u of list.units) {
    const d = faction.datasheets.find((x) => x.name === u.datasheet);
    if (d?.subfaction && d.subfaction !== list.subfaction) errs.push(list.subfaction ? `${u.datasheet} is a ${subName(d.subfaction)} unit and cannot join a ${subName(list.subfaction)} army` : `${u.datasheet} is a ${subName(d.subfaction)} unit: select that ${faction.subfactions?.label ?? 'sub-faction'} first`);
  }
  // Pactbound Zealots: Marks of Chaos (KHORNE not on a PSYKER; a leader and its bodyguard, a transport and its passengers share it)
  if (list.detachments.includes('Pactbound Zealots')) {
    const markOf = (u: ArmyUnitEntry) => effectiveMark(u, faction.datasheets.find((d) => d.name === u.datasheet));
    for (const u of list.units) {
      const d = faction.datasheets.find((x) => x.name === u.datasheet);
      if (u.mark === 'KHORNE' && d?.keywords.includes('PSYKER')) errs.push(`${u.datasheet}: a PSYKER cannot take the Mark of Khorne`);
      const host = list.units.find((b) => b.uid === u.attachTo) ?? list.units.find((b) => b.uid === u.embarkIn);
      const hm = host && markOf(host), um = markOf(u);
      if (host && hm && um && hm !== um) errs.push(`${u.datasheet} (${titleMark(um)}) and ${host.datasheet} (${titleMark(hm)}) must share the same Mark of Chaos`);
    }
  }
  const counts = new Map<string, number>();
  for (const u of list.units) counts.set(u.datasheet, (counts.get(u.datasheet) ?? 0) + 1);
  for (const [name, n] of counts) {
    const sheet = faction.datasheets.find((d) => d.name === name);
    if (!sheet) continue;
    const isEpicHero = sheet.keywords.includes('EPIC HERO') || sheet.maxPerArmy === 1;
    const isBattlelineOrTransport = isBattlelineUnit(sheet, list, faction)
      || sheet.role === 'Dedicated Transports'
      || sheet.keywords.includes('DEDICATED TRANSPORT')
      || sheet.maxPerArmy === 6;
    const limit = isEpicHero ? 1 : isBattlelineOrTransport ? size.unitLimit * 2 : size.unitLimit;
    if (n > limit) errs.push(`${name}: maximum ${limit} per army`);
  }
  // Bridgehead Strike: Scions need a Militarum Tempestus Officer Warlord for Battleline
  if (list.detachments.includes('Bridgehead Strike')) {
    const warlord = list.units.find((u) => u.warlord);
    const scionCount = list.units.filter((u) => u.datasheet === 'Tempestus Scions').length;
    if (warlord && scionCount > size.unitLimit) {
      const wSheet = faction.datasheets.find((d) => d.name === warlord.datasheet);
      const wKws = [...(wSheet?.keywords ?? []), ...(wSheet?.factionKeywords ?? [])].map((x) => x.toUpperCase());
      const isOfficer = wKws.includes('MILITARUM TEMPESTUS') && wKws.includes('OFFICER');
      if (!isOfficer) {
        errs.push('Bridgehead Strike: a MILITARUM TEMPESTUS OFFICER must be your Warlord for Tempestus Scions to have BATTLELINE');
      }
    }
  }
  const shadowAssignment = faction.datasheets.flatMap((sheet) => sheet.abilities
    .flatMap((ability) => [...(ability.text ?? '').matchAll(/cannot have more than 1 ([A-Z ]+)/g)].map((match) => match[1].trim())));
  for (const uniqueName of new Set(shadowAssignment)) {
    const sheetName = faction.datasheets.find((sheet) => sheet.name.toUpperCase() === uniqueName)?.name;
    const count = list.units.filter((unit) => unit.datasheet === sheetName).length;
    if (sheetName && count > 1) errs.push(`SHADOW ASSIGNMENT: no more than one ${sheetName}`);
  }
  // Pact of Decay / Pact of Excess: the book's daemons only come with their detachment (Plague Legions: up to 500 / 1000 / 1500 pts, never the Warlord)
  for (const pact of [{ kw: 'PLAGUE LEGIONS', det: 'Tallyband Summoners', caps: [500, 1000, 1500] }, { kw: 'LEGIONS OF EXCESS', det: 'Carnival of Excess' }]) {
    const xs = list.units.filter((u) => faction.datasheets.find((d) => d.name === u.datasheet)?.factionKeywords.includes(pact.kw));
    if (!xs.length) continue;
    if (!list.detachments.includes(pact.det)) { errs.push(`${pact.kw} units can only be included with the ${pact.det} detachment`); continue; }
    const cap = pact.caps?.[size.points <= 1000 ? 0 : size.points <= 2000 ? 1 : 2];
    const pts = xs.reduce((a, u) => a + unitPoints(u), 0);
    if (cap && pts > cap) errs.push(`${pact.det}: ${pts} pts of ${pact.kw} units — at most ${cap} pts at this battle size`);
    if (pact.caps && xs.some((u) => u.warlord)) errs.push(`A ${pact.kw} model cannot be your Warlord`);
  }
  // Mechanicus Allies (Questor Forgepact), Wretched Thralls (Iconoclast Fiefdom), Thralls of the First Prince (Shadow
  // Legion): only with that detachment, up to its points cap
  for (const al of DETACHMENT_ALLIES) {
    if (faction.id !== al.id) continue;
    const xs = list.units.filter((u) => { const d = faction.datasheets.find((x) => x.name === u.datasheet); return !!d && !!detachmentAllyOf(faction.id, d); });
    if (!xs.length) continue;
    if (!list.detachments.includes(al.det)) { errs.push(`${al.kw} units can only be included with the ${al.det} detachment`); continue; }
    const cap = al.caps[size.points <= 1000 ? 0 : size.points <= 2000 ? 1 : 2];
    const pts = xs.reduce((a, u) => a + unitPoints(u), 0);
    if (pts > cap) errs.push(`${al.det}: ${pts} pts of ${al.kw} units — at most ${cap} pts`);
  }
  // Thralls of the First Prince: "you cannot include any Daemon Prince, Daemon Prince with Wings or Epic Hero units
  // (excluding Be'lakor)"
  if (faction.id === 'CD' && list.detachments.includes('Shadow Legion')) {
    for (const u of list.units) {
      const d = faction.datasheets.find((x) => x.name === u.datasheet);
      if (d && (/^Daemon Prince/i.test(d.name) || d.keywords.includes('EPIC HERO')) && !/^Be.lakor$/i.test(d.name)) errs.push(`Shadow Legion: ${d.name} cannot be included (no Daemon Princes or Epic Heroes but Be’lakor)`);
    }
  }
  // Houndpack Lance: three or more War Dog units, three of them are CHARACTERS
  if (list.detachments.includes('Houndpack Lance')) {
    const dogs = list.units.filter((u) => faction.datasheets.find((d) => d.name === u.datasheet)?.keywords.includes('WAR DOG'));
    if (dogs.length < 3) errs.push(`Houndpack Lance: the army must include three or more WAR DOG units (${dogs.length})`);
    if (dogs.filter((u) => u.enhancement || u.warlord).length > 3) errs.push('Houndpack Lance: only three WAR DOG units are CHARACTERS (Enhancements and the Warlord)');
  }
  const houndChar = (d?: { keywords: string[] }) => !!d && list.detachments.includes('Houndpack Lance') && d.keywords.includes('WAR DOG');
  const titanWarlordEligible = (d?: DatasheetData) => !!d && (faction.id === 'TL' || d.keywords.includes('ADEPTUS TITANICUS') || d.factionKeywords.includes('ADEPTUS TITANICUS'));
  if (!list.units.some((u) => { const d = faction.datasheets.find((x) => x.name === u.datasheet); return d?.keywords.includes('CHARACTER') || houndChar(d) || titanWarlordEligible(d); })) errs.push('The army needs at least one CHARACTER (Warlord)');
  if (!list.units.some((u) => u.warlord)) errs.push('No Warlord selected (tap a character\'s ⋮ → Make Warlord)');
  // World Eaters FAQ: the bearer of Disciple of Khorne (it becomes BLOOD LEGIONS) cannot be the Warlord
  if (list.units.some((u) => u.warlord && u.enhancement === 'Disciple of Khorne')) errs.push('Disciple of Khorne: the bearer cannot be your Warlord');
  for (const u of list.units) {
    const sheet = faction.datasheets.find((d) => d.name === u.datasheet);
    if (u.warlord && !sheet?.keywords.includes('CHARACTER') && !houndChar(sheet) && !titanWarlordEligible(sheet)) {
      errs.push(`${u.datasheet} is not a CHARACTER and cannot be your Warlord`);
    }
    // Supreme Commander (Trajann Valoris): must be the Warlord
    if (sheet?.abilities.some((a) => a.name.toUpperCase() === 'SUPREME COMMANDER') && !u.warlord) { const e = `${u.datasheet} must be your Warlord (Supreme Commander)`; if (!errs.includes(e)) errs.push(e); } // once per datasheet, however many copies
    // ANATHEMA PSYKANA characters can't be the Warlord (Null Maiden Vigil allows it)
    // Force of Untamed Destruction (Murderfang) / Loyal Protector: "This model cannot be (selected as) your WARLORD"
    if (u.warlord && sheet?.abilities.some((ab) => /cannot be (?:selected (?:to be |as ))?your WARLORD/i.test(ab.text ?? ''))) errs.push(`${u.datasheet} cannot be your Warlord`);
    if (sheet?.keywords.includes('LOYAL PROTECTOR') && (!u.attachTo || !list.units.some((b) => b.uid === u.attachTo && faction.datasheets.find((d) => d.name === b.datasheet)?.keywords.includes('COMMAND SQUAD')))) {
      errs.push(`${u.datasheet}: must join a COMMAND SQUAD unit`);
    }
    if (u.warlord && sheet?.factionKeywords.includes('ANATHEMA PSYKANA') && !list.detachments.includes('Null Maiden Vigil')) errs.push(`${u.datasheet} (ANATHEMA PSYKANA) cannot be your Warlord`);
    if (u.warlord && (sheet?.ally || (sheet?.factionKeywords.includes('LEGIONES DAEMONICA') && faction.id !== 'CD'))) {
      errs.push(`${u.datasheet} is an allied unit and cannot be your Warlord`);
    }
  }
  // allied units (Scintillating Legions in a Thousand Sons army): only with a detachment that allows them, up to a points cap, never the Warlord
  const allyRule = faction.detachments.filter((d) => list.detachments.includes(d.name)).flatMap((d) => d.rules).find((r) => /You can include (.+?) units in your army, even though/.test(r.text));
  const allyKws = [...new Set(faction.detachments.flatMap((d) => d.rules).map((r) => /You can include (.+?) units in your army, even though/.exec(r.text)?.[1]?.toUpperCase()).filter((k): k is string => !!k))];
  for (const k of allyKws) {
    const allies = list.units.filter((u) => faction.datasheets.find((d) => d.name === u.datasheet)?.factionKeywords.includes(k));
    if (!allies.length) continue;
    const allowed = !!allyRule && allyRule.text.toUpperCase().includes(k);
    if (!allowed) { errs.push(`${k} units need a Detachment that allows them (${faction.detachments.filter((d) => d.rules.some((r) => r.text.toUpperCase().includes(k) && /even though/.test(r.text))).map((d) => d.name).join(', ') || '—'})`); continue; }
    const caps = [...allyRule!.text.matchAll(/(Incursion|Strike Force|Onslaught): Up to (\d+) pts/g)].map((m) => ({ size: m[1], pts: +m[2] }));
    const cap = caps.length ? caps[size.points <= 1000 ? 0 : size.points <= 2000 ? Math.min(1, caps.length - 1) : caps.length - 1].pts : Infinity;
    const allyPts = allies.reduce((a, u) => a + unitPoints(u), 0);
    if (allyPts > cap) errs.push(`${k} units: ${allyPts} pts — at most ${cap} pts at this battle size`);
    if (allies.some((u) => u.warlord) && new RegExp(`No ${k} models from your army can be your WARLORD`, 'i').test(allyRule!.text)) errs.push(`${k} models cannot be your Warlord`);
  }
  errs.push(...allyErrors(list, faction, size.points, unitPoints));
  const subPts = subPointsList(list, faction, size.points, unitPoints);
  for (const sp of subPts) {
    if (sp.over && sp.spent > 0) {
      const alreadyHas = errs.some((e) => e.includes(sp.label) || (sp.shortLabel && e.includes(sp.shortLabel)));
      if (!alreadyHas) {
        errs.push(`${sp.label}: ${sp.spent} pts of allied units — at most ${sp.cap} pts at this battle size`);
      }
    }
  }
  // "This detachment has the MUTANT tag and cannot be taken with another MUTANT detachment"
  const tags = faction.detachments.filter((d) => list.detachments.includes(d.name)).flatMap((d) => d.rules.map((r) => /has the (\w+) tag/.exec(r.text)?.[1]).filter(Boolean).map((tag) => ({ tag: tag!, d: d.name })));
  for (const tg of new Set(tags.map((x) => x.tag))) if (tags.filter((x) => x.tag === tg).length > 1) errs.push(`Only one ${tg} Detachment: ${tags.filter((x) => x.tag === tg).map((x) => x.d).join(', ')}`);
  const enh = list.units.filter((u) => u.enhancement);
  const allEnh = faction.detachments.flatMap((d) => d.enhancements);
  const isUpgrade = (n: string) => !!allEnh.find((e) => e.name === n)?.upgrade;
  const counted = new Set<string>();
  let enhCount = 0;
  for (const u of enh) {
    const n = u.enhancement!;
    if (isUpgrade(n)) { if (!counted.has(n)) { enhCount++; counted.add(n); } } else enhCount++;
    const same = enh.filter((x) => x.enhancement === n).length;
    if (!isUpgrade(n) && same > 1) errs.push(`Enhancement "${n}" can only be taken once`);
    if (isUpgrade(n) && same > 3) errs.push(`Upgrade "${n}" can be taken at most 3 times`);
    const sheet = faction.datasheets.find((d) => d.name === u.datasheet);
    const enhObj = allEnh.find((e) => e.name === n);
    const isAllowedEpic = list.detachments.includes('Veiled Blade Elimination Force') && sheet?.keywords.includes('OFFICIO ASSASSINORUM');
    // an enhancement whose own line names the datasheet ("C’tan Shard of the Deceiver model only") is for that EPIC HERO
    const namesIt = !!(sheet && enhObj?.text && enhancementFits(enhObj.text, fitKeywords(sheet, list, faction, u.mark))?.names.includes(sheet.name.toUpperCase()));
    if (sheet?.keywords.includes('EPIC HERO') && !isAllowedEpic && !namesIt) {
      errs.push(`${u.datasheet} is an EPIC HERO and cannot take Enhancements`);
    }
    if (sheet?.noEnhancement && !namesIt) errs.push(`${u.datasheet}: A Class of Their Own, it cannot be given Enhancements`);
    const isAlliedDaemon = !!sheet && sheet.factionKeywords.includes('LEGIONES DAEMONICA') && faction.id !== 'CD' && !list.detachments.includes('Tallyband Summoners');
    if (sheet?.ally || isAlliedDaemon) {
      errs.push(`${u.datasheet} is an allied unit and cannot take Enhancements`);
    }
    const isChar = sheet?.keywords.includes('CHARACTER')
      || (list.detachments.includes('Houndpack Lance') && sheet?.keywords.includes('WAR DOG'))
      || (list.detachments.includes('Subterranean Assault') && sheet?.name.toLowerCase().includes('trygon'))
      || (list.detachments.includes('Steel Hammer') && sheet?.keywords.includes('TITANIC') && sheet?.factionKeywords.includes('ASTRA MILITARUM'))
      || (list.detachments.some((d) => d === 'Eldritch Raiders' || d === 'Corsair Coterie') && (sheet?.keywords.includes('ANHRATHE') || sheet?.factionKeywords.includes('ANHRATHE')));
    if (!isChar && !enhObj?.upgrade) {
      errs.push(`${u.datasheet} is not a CHARACTER and cannot take Enhancements`);
    }
    if (!faction.detachments.some((d) => list.detachments.includes(d.name) && d.enhancements.some((e) => e.name === n))) errs.push(`Enhancement "${n}" is not in the selected Detachments`);
    if (sheet && enhObj?.text) {
      const fit = enhancementFits(enhObj.text, fitKeywords(sheet, list, faction, u.mark, !!isChar && !sheet.keywords.includes('CHARACTER')));
      if (fit && !fit.ok) {
        errs.push(`${u.datasheet} cannot take Enhancement "${n}" (${fit.need} only)`);
      }
    }
  }
  if (enhCount > (size as { enhancements?: number }).enhancements!) errs.push(`Too many Enhancements: ${enhCount}/${(size as { enhancements?: number }).enhancements}`);
  // a group (squad, Leader, Support ...) starts in Reserves as one unit: its points are the whole group's
  const resUnits = list.units.filter((u) => groupRoot(list, u) === u && reserveOf(list, u));
  const groupPts = (r: ArmyUnitEntry) => groupOf(list, r).reduce((a, j) => a + unitPoints(j), 0);
  // Deep Strike: an attached unit has it only if every unit in it does (a Captain without it leading Terminators keeps them out)
  for (const r of resUnits) {
    if (reserveOf(list, r) !== 'deepstrike') continue;
    const without = deepStrikeGap(list, faction, r);
    if (without.length) errs.push(`${r.datasheet}: set to Deep Strike but ${without.map((j) => j.datasheet).join(', ')} has no Deep Strike (an attached unit has it only if every unit in it does, on its datasheet or from an Enhancement) — use Strategic Reserves, take it out of the group or give it an Enhancement that grants it`);
  }
  if (resUnits.length > 0) {
    const resSpent = resUnits.reduce((a, u) => a + groupPts(u), 0);
    const resCap = Math.floor(size.points * 0.5);
    const stratUnits = resUnits.filter((u) => reserveOf(list, u) === 'reserves');
    const stratSpent = stratUnits.reduce((a, u) => a + groupPts(u), 0);
    const stratCap = Math.floor(size.points * 0.25);
    if (stratSpent > stratCap) errs.push(`Strategic Reserves: ${stratSpent} pts — at most ${stratCap} pts (25% of army limit) can be in Strategic Reserves`);
    if (resSpent > resCap) errs.push(`Reserves: ${resSpent} pts — at most ${resCap} pts (50% of army limit) can start in Reserves`);
  }
  for (const u of list.units) {
    const sheet = faction.datasheets.find((d) => d.name === u.datasheet);
    if (sheet && (u.wargear?.length || u.addons?.length)) errs.push(...wargearProblems(sheet, u));
    if (sheet && (u.wargearPts ?? 0) !== wargearPoints(sheet, u)) errs.push(`${u.datasheet}: wargear points out of date (${u.wargearPts ?? 0} ≠ ${wargearPoints(sheet, u)}) — open the unit's ⋮ menu to update`);
  }
  for (const u of list.units) {
    if (!u.attachTo) continue;
    const leader = faction.datasheets.find((d) => d.name === u.datasheet);
    const body = list.units.find((b) => b.uid === u.attachTo);
    const bodySheet = body ? faction.datasheets.find((d) => d.name === body.datasheet) : undefined;
    if (!leader || !body || !bodySheet || !canLeaderAttach(leader, bodySheet, u.enhancement)) errs.push(`${u.datasheet} cannot be attached to ${body?.datasheet ?? '?'}`);
  }
  // 24.34 Support: a bodyguard unit takes at most one leader unit and one support unit
  for (const body of list.units) {
    const joined = list.units.filter((u) => u.attachTo === body.uid).map((u) => faction.datasheets.find((d) => d.name === u.datasheet)).filter(Boolean) as DatasheetData[];
    const sup = joined.filter((d) => supportIn(list, d)), lead = joined.filter((d) => !supportIn(list, d));
    if (lead.length > 1) errs.push(`${body.datasheet}: only one Leader (${lead.map((d) => d.name).join(', ')})`);
    if (sup.length > 1) errs.push(`${body.datasheet}: only one Support (${sup.map((d) => d.name).join(', ')})`);
  }
  for (const u of list.units) if (u.embarkIn && !list.units.some((t) => t.uid === u.embarkIn)) errs.push(`${u.datasheet}: the chosen transport is no longer in the army`);
  for (const t of transportLoads(list, faction)) errs.push(...t.problems);
  return errs;
}

/** Units whose loadouts are separate optional model lines (0-4 with thunder hammer, 0-1 sergeant with …) rather than
 *  swaps: the player picks how many models take each line. */
export function loadoutLines(sheet: DatasheetData): { name: string; min: number; max: number }[] {
  const lines = sheet.composition.filter((c) => c.name && c.min !== undefined && c.max !== undefined);
  if (lines.length < 3 || sheet.wargearOptions?.length || !lines.every((c) => c.min === 0)) return [];
  return lines.map((c) => ({ name: c.name!, min: c.min!, max: c.max! }));
}

/** The Mark of Chaos / god that suits a datasheet best (the builder's "Best" button): casters Tzeentch, close-combat units Khorne, tough ones Nurgle, the rest Slaanesh. */
export function bestMark(sheet: DatasheetData): 'KHORNE' | 'TZEENTCH' | 'NURGLE' | 'SLAANESH' {
  if (sheet.keywords.includes('PSYKER')) return 'TZEENTCH';
  const melee = sheet.weapons.filter((w) => w.profiles.some((p) => p.range === 'Melee')).length;
  const ranged = sheet.weapons.length - melee;
  if (melee > ranged) return 'KHORNE';
  if (sheet.models.some((m) => m.T >= 5 || m.W >= 3)) return 'NURGLE';
  return 'SLAANESH';
}
