// Turns an army list (datasheet names + sizes + attachments) into UnitState objects.
import wargearMeta from '../../data/wargear-meta.json';
import { allyErrors, DETACHMENT_ALLIES, detachmentAllyOf, subPointsList } from './allies';
import { groupOf, groupRoot, reserveOf } from './armyGroups';
import { enhancementDeepStrike } from '../rules-engine/dsGrants';
export { subPointsList, type SubPointsItem } from './allies';
import { exprAverage } from './dice';
import type { ArmyList, ArmyUnitEntry, CoreAbilities, DatasheetData, EnhancementData, FactionData, ModelProfileData, ModelState, PlayerId, TransportInfo, UnitState, WargearOption, WargearPick, WeaponData } from './types';

/**
 * The faction as one army sees it: where a Chapter has its own datasheet with the same name as a generic one
 * (Black Templars Impulsor, Repulsor, Terminator Squad …), only the Chapter's when that Chapter is chosen, else only
 * the generic one. Lookups by name then always find the right card.
 */

export function forChapter(faction: FactionData, subfaction?: string): FactionData {
  // datasheets a Chapter can't take (Black Templars: no Librarians; Space Wolves: their own Apothecaries …)
  if (subfaction && faction.datasheets.some((d) => d.hiddenFor?.includes(subfaction))) faction = { ...faction, datasheets: faction.datasheets.filter((d) => !d.hiddenFor?.includes(subfaction)) };
  // a Chapter's own version of a datasheet ("Black Templars Repulsor") replaces the generic one for that Chapter
  const own = new Set(faction.datasheets.filter((d) => subfaction && d.subfaction === subfaction && d.replaces).map((d) => d.replaces));
  if (own.size) faction = { ...faction, datasheets: faction.datasheets.filter((d) => !own.has(d.name) || d.subfaction === subfaction) };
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
  const bigger = /if this model is equipped with an? ([^,]+), it has a transport capacity of (\d+)/i.exec(text);
  return {
    capacity: +cap[1],
    ...(bigger ? { bigger: { item: bigger[1], capacity: +bigger[2] } } : {}),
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
  [/invader atv/i, 3.3, 2], [/centaur/i, 3, 2.5], [/squigmobile/i, 3, 1.7],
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

/** "One other Navis Armsman" → { n: 1, base: "navis armsman" }; "other Voidsman" / "Lasgun Squad" → { n: 0, … };
 *  "Serberys Raider model" → "serberys raider"; "1 Missionary (2)": the card's second line for one Missionary */
const QUAL = /^(?:(one|two|three|\d+)\s+)?(?:(?:the\s+)?other\s+)?(.+?)(?: models?)?(?: \(\d+\))?$/i;
const NUM: Record<string, number> = { one: 1, two: 2, three: 3 };
function loadoutKey(k: string): { n: number; base: string } {
  const m = QUAL.exec(k.trim())!;
  return { n: m[1] ? NUM[m[1].toLowerCase()] ?? Number(m[1]) : 0, base: singular(m[2]) };
}

/** Default items of one model: weapon names (a weapon listed twice is carried twice) plus non-weapon gear. */
function itemsOf(sheet: DatasheetData, key: string | undefined): string[] {
  const out: string[] = [];
  const from = new Map<string, string>(); // canonical item -> loadout text it came from
  for (const it of key ? sheet.loadout[key] : []) {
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
  /** the choices it has taken, "option:choice" */
  used: string[];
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

/** How often each choice of option `o` may be taken in a unit of `size` models (a footnote's "once per unit"). */
export function choiceLimit(sheet: DatasheetData, o: WargearOption, size: number): number {
  const marks = starsOf(o.text);
  return Math.min(Infinity, ...footnotes(sheet).perUnit.filter(([n]) => marks.includes(n)).map(([, max]) => max(size)));
}

export const GODS = ['NURGLE', 'KHORNE', 'TZEENTCH', 'SLAANESH'];
/** Daemonic Allegiance: the gods this daemon may serve, one picked when the army is made (none picked: the first), each
 *  with the weapon it adds (Soul Grinder). null for every other datasheet. */
export function allegiance(sheet?: DatasheetData): Record<string, string | undefined> | null {
  const text = sheet?.abilities.find((a) => /^daemonic allegiance$/i.test(a.name))?.text;
  if (text === undefined) return null;
  return Object.fromEntries(GODS.map((g) => [g, new RegExp(`^\\W*${g}\\b.*additionally equipped with: (.+?)\\.?\\s*$`, 'im').exec(text)?.[1]]));
}
const godOf = (sheet: DatasheetData | undefined, e: { mark?: string }) => e.mark ?? (allegiance(sheet) ? GODS[0] : undefined);

/** What decides a unit's models: how many, the extra ones bought, how many of each kind, the god a daemon serves. */
type UnitSize = Pick<ArmyUnitEntry, 'models' | 'addons' | 'comp' | 'mark'>;

/** The models of a unit with their default items, before any wargear choice. */
function planModels(sheet: DatasheetData, e: UnitSize): ModelPlan[] {
  const parts = distributeModels(sheet, e.models, e.comp);
  for (const a of addonLines(sheet, e.models)) if (e.addons?.includes(a.name)) parts.push({ comp: a.name, profile: matchProfile(sheet, a.name), count: a.n });
  const out: ModelPlan[] = [];
  for (const part of parts) {
    const profile = sheet.models[part.profile];
    const kits = loadoutItemsFor(sheet, part.comp, profile.name, part.count);
    const one = (sheet.composition.find((c) => c.name === part.comp)?.max ?? 2) <= 1;
    const name = part.comp && part.comp !== profile.name ? (one ? part.comp : part.comp.replace(/\*+$/, '').replace(/men$/, 'man').replace(/ies$/, 'y').replace(/s$/, '')) : profile.name;
    for (let i = 0; i < part.count; i++) out.push({ name, comp: part.comp, profile: part.profile, items: [...kits[i]], used: [] });
  }
  const gift = allegiance(sheet)?.[godOf(sheet, e)!];
  if (gift) for (const p of out) p.items.push(canonItem(sheet, gift));
  return out;
}
/** The models of an entry with everything they carry. */
function equipped(sheet: DatasheetData, e: UnitSize & Pick<ArmyUnitEntry, 'wargear'>): ModelPlan[] {
  const full = e.wargear ? e : defaultWargear(sheet, e as ArmyUnitEntry);
  const plans = planModels(sheet, full);
  applyWargear(sheet, plans, full.wargear ?? []);
  return plans;
}

/** What a unit of the list can carry, with what was bought for it. */
export function transportOf(sheet: DatasheetData | undefined, e: ArmyUnitEntry | undefined): TransportInfo | null {
  const info = parseTransport(sheet?.transport);
  if (!info?.bigger || !sheet || !e) return info;
  const { item, capacity } = info.bigger;
  return equipped(sheet, e).some((p) => p.items.some((i) => wkey(i) === wkey(item))) ? { ...info, capacity } : info;
}

/** What a card says of some of its own models: the places they take in any transport ("each CORV model takes up the space
 *  of 0 models", "each 2 Gretchin models (rounding up) take up the space of 1 model"), how much of a Firing Deck their
 *  weapons use, and the model whose death takes them along. */
function modelNotes(sheet: DatasheetData, name: string, names: string[]): Pick<ModelState, 'room' | 'deckRoom' | 'diesWith'> {
  const text = [sheet.loadoutText ?? '', ...sheet.abilities.map((a) => a.text)].join('\n');
  const is = (who: string | undefined, n = name) => !who || wkey(n).includes(wkey(who));
  const room = [...text.matchAll(/\b(?:each (?:(\d+) )?)?((?:[A-Z][\w-]+ )*)models? (?:\(rounding up\) |in this unit )?takes? up the space of (\d+) models?/g)].find((m) => (/^each/i.test(m[0]) || m[2]) && is(m[2]));
  const bond = /(?:if this unit['’]s|when the last) ([^.,]+?) model (?:in this unit )?is (?:ever )?destroyed, (?:all of this unit['’]s|any) remaining ([^.,]+?) models (?:in this unit )?are also destroyed/i.exec(text);
  return {
    ...(room ? { room: +room[3] / +(room[1] ?? 1) } : {}),
    ...(room && /considered to be 2 models['’] weapons for the purposes of the Firing Deck/i.test(text) ? { deckRoom: 2 } : {}),
    ...(bond && is(bond[2]) && !is(bond[1]) ? { diesWith: names.find((n) => is(bond[1], n)) } : {}),
  };
}

type CompLine = DatasheetData['composition'][number];
const linePrice = (sheet: DatasheetData, c: CompLine) => (c.min === 0 && c.name && sheet.wargearCosts?.find((w) => wkey(w.name) === wkey(c.name!))?.pts) || 0;
/** Extra models with a price of their own, on top of the unit's size: "0-6 Hunting Wolves" is one for each model. */
export function addonLines(sheet: DatasheetData, models: number): { name: string; n: number; pts: number }[] {
  return sheet.composition.filter((c) => linePrice(sheet, c)).map((c) => {
    const n = Math.min(c.max!, models);
    return { name: c.name!, n, pts: n * linePrice(sheet, c) };
  });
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

/** Items a choice gives. */
export const choiceItems = (o: WargearOption, pk: Pick<WargearPick, 'choice'>): string[] => o.choices[pk.choice] ?? [];

/** A choice in words: "who|gives up|gets". */
export const choiceKey = (o: WargearOption, choice: number): string =>
  [wkey(o.who), ...[o.replace, o.choices[choice] ?? []].map((items) => items.map(wkey).sort().join('+'))].join('|');

/** "If this unit contains 10 models, …", "If this unit contains 9 or fewer models, …" */
const sizeFits = (o: WargearOption, size: number) => size >= (o.minModels ?? 0) && size <= (o.maxModels ?? Infinity);

/** What an option asks of a model, read once for all the models of a unit. */
const asks = (sheet: DatasheetData, o: WargearOption) => ({
  sets: [o.replace, ...(o.or ?? [])],
  has: optRequires(o),
  not: optRequiresNot(o),
  one: footnotes(sheet).one.filter((n) => starsOf(o.text).includes(n)),
});

/** "Its ranged weapon": the gun this model carries. Any other item is named as it is. */
function ownName(sheet: DatasheetData, p: ModelPlan, item: string): string {
  const kind = /^(ranged|melee) weapon$/i.exec(item)?.[1].toLowerCase();
  return (kind && p.items.find((x) => { const w = weaponNamed(sheet, x); return w && (w.profiles[0].range === 'Melee') === (kind === 'melee'); })) || item;
}

/** What model `p` gives up for an option ([] = nothing), or null when it cannot take it: it lacks what the option swaps
 *  or asks for, carries what it forbids, or a footnote stands in the way. */
function givesUp(sheet: DatasheetData, p: ModelPlan, a: ReturnType<typeof asks>): string[] | null {
  if (!hasAll(p.items, a.has) || a.not.some((r) => p.items.some((i) => wkey(i) === wkey(r))) || a.one.some((n) => p.marked?.includes(n))) return null;
  return a.sets.map((set) => set.map((x) => ownName(sheet, p, x))).find((set) => hasAll(p.items, set) && free(p, set)) ?? null;
}

/** The unit's models with every pick but those of option `o`. */
function plansWithout(sheet: DatasheetData, o: WargearOption, e: UnitSize, picks: WargearPick[]): ModelPlan[] {
  const plans = planModels(sheet, e);
  const i = (sheet.wargearOptions ?? []).indexOf(o);
  applyWargear(sheet, plans, picks.filter((p) => p.opt !== i));
  return plans;
}

/** How many times the unit may take option `o`: models, or copies for `stack`, `each` and `perItem`. */
export function wargearMax(sheet: DatasheetData, o: WargearOption, e: UnitSize, picks: WargearPick[] = []): number {
  if (!sizeFits(o, e.models)) return 0;
  const plans = plansWithout(sheet, o, e, picks);
  const targets = whoModels(plans, o.who);
  const perIt = optPerItem(o);
  if (perIt) return targets.reduce((sum, p) => sum + p.items.filter((i) => wkey(i) === wkey(perIt)).length, 0);
  const ask = asks(sheet, o);
  const n = targets.filter((p) => givesUp(sheet, p, ask)).length;
  switch (o.scope) {
    case 'one': return Math.min(1, n);
    case 'upTo': return o.stack && n ? o.max ?? 1 : Math.min(o.max ?? 1, n);
    case 'perN': return Math.min(n, Math.floor((o.perOf ? whoModels(plans, o.perOf).length : e.models) / (o.per ?? 5)) * (o.max ?? 1));
    default: { // any, all
      const each = o.each ?? 1;
      if (each === 1 || !o.replace.length) return n * each;
      return targets.reduce((sum, p) => { // two of its three dark lances may be gone already
        const q = { ...p, items: [...p.items] };
        let k = 0;
        for (let gone = givesUp(sheet, q, ask); gone && k < each; gone = givesUp(sheet, q, ask)) { removeItems(q.items, gone); k++; }
        return sum + k;
      }, 0);
    }
  }
}

/** Why no model can take option `o` now, in a few words. */
export function whyNot(sheet: DatasheetData, o: WargearOption, e: UnitSize, picks: WargearPick[] = []): string {
  if (e.models < (o.minModels ?? 0)) return `needs ${o.minModels}+ models`;
  if (e.models > (o.maxModels ?? Infinity)) return `only up to ${o.maxModels} models`;
  const plans = whoModels(plansWithout(sheet, o, e, picks), o.who);
  const lacks = (x: string) => !plans.some((p) => hasAll(p.items, [ownName(sheet, p, x)]));
  const item = [optPerItem(o), ...optRequires(o)].find((x) => x && lacks(x));
  if (item) return `needs ${item}`;
  if (o.replace.length && [o.replace, ...(o.or ?? [])].every((set) => set.some(lacks))) return `needs ${[o.replace, ...(o.or ?? [])].map((set) => [...new Set(set)].join(' and ')).join(' or ')}`;
  const not = optRequiresNot(o);
  return not.length ? `not with ${not.join(' or ')}` : 'not with the current wargear';
}

/** Apply wargear choices to the planned models (in option order, so "if equipped with X" sees earlier swaps). Returns what could not be applied. */
function applyWargear(sheet: DatasheetData, plans: ModelPlan[], picks: WargearPick[]): string[] {
  const opts = sheet.wargearOptions ?? [];
  const notes = footnotes(sheet);
  const problems: string[] = [];
  for (const pk of [...picks].sort((a, b) => a.opt - b.opt)) {
    const o = opts[pk.opt];
    if (!o || pk.count <= 0) continue;
    const gain = choiceItems(o, pk);
    if (!gain.length) continue;
    const ask = asks(sheet, o);
    const marks = starsOf(o.text);
    const keeps = [...inlineLocks(o), ...notes.locks.filter(([n]) => marks.includes(n)).flatMap(([, item]) => (item ? [item] : gain))];
    const id = `${pk.opt}:${pk.choice}`;
    let left = pk.count;
    const give = (p: ModelPlan, gone: string[]) => {
      removeItems(p.items, gone);
      p.items.push(...gain);
      p.used.push(id);
      if (keeps.length) (p.locked ??= []).push(...keeps);
      if (ask.one.length) (p.marked ??= []).push(...ask.one);
      left--;
    };

    const perIt = optPerItem(o);
    if (perIt) {
      const key = wkey(perIt);
      for (const p of whoModels(plans, o.who)) {
        const total = p.items.filter((i) => wkey(i) === key).length;
        p.usedPerItem ??= {};
        while (left > 0 && (p.usedPerItem[key] ?? 0) < total) {
          p.usedPerItem[key] = (p.usedPerItem[key] ?? 0) + 1;
          give(p, []);
        }
      }
      if (left > 0) problems.push(`${gain.join(' + ')}: requires ${left} more ${perIt}`);
      continue;
    }

    if (o.stack) {
      const p = whoModels(plans, o.who)[0];
      if (p && givesUp(sheet, p, ask)) while (left > 0) give(p, []);
    } else {
      // rank-and-file first, so "1 model can …" does not take the sergeant's slot. With "up to two" a model, each gets one
      // before any gets a second; what may not go together, and a swap that changes nothing (a lascannon for a lascannon),
      // go to another model while there is one. A model with the first weapon the card names goes before one that has
      // swapped it ("its gauss scalpel or tesla caster"); one a later pick of its own needs ("One Hybrid Metamorph's
      // autopistol") goes last
      const later = picks.filter((q) => q.opt > pk.opt && q.count > 0 && opts[q.opt]?.who !== o.who && opts[q.opt]?.replace.some((x) => ask.sets.some((set) => set.some((y) => wkey(y) === wkey(x)))))
        .map((q) => whoModels(plans, opts[q.opt].who)).filter((l) => l.length < plans.length);
      const rank = (p: ModelPlan) => (hasAll(p.items, ask.sets[0]) ? 0 : 2) + (later.some((l) => l.includes(p)) ? 1 : 0);
      const line = [...whoModels(plans, o.who)].reverse().sort((a, b) => rank(a) - rank(b));
      const times = (p: ModelPlan) => p.used.filter((x) => x.startsWith(`${pk.opt}:`)).length;
      const clash = (p: ModelPlan) => notes.apart.some((pair) => pair.every((x) => [...p.items, ...gain].some((i) => sameItem(i, x))));
      for (const together of [false, true]) {
        for (let round = 0; round < (o.each ?? 1); round++) {
          for (const p of line) {
            if (left <= 0) break;
            if (times(p) > round || (o.distinct && p.used.includes(id)) || (!together && clash(p))) continue;
            const gone = givesUp(sheet, p, ask);
            if (gone && (together || gone.length !== gain.length || !hasAll(gone, gain))) give(p, gone);
          }
        }
      }
    }
    if (left > 0) {
      const needs = [ask.sets.map((x) => x.join(' + ')).filter(Boolean).join(' or '), ...ask.has].filter(Boolean).join(' + ');
      problems.push(`${gain.join(' + ')}: ${left} more model(s) needed ${needs ? `carrying ${needs}` : ask.not.length ? `without ${ask.not.join('/')}` : 'for it'}`);
    }
  }
  return problems;
}

/** Points for costed wargear ("per thunder hammer +5", counted on every model that carries one) and add-on models. */
export function wargearPoints(sheet: DatasheetData | undefined, e: UnitSize & Pick<ArmyUnitEntry, 'wargear'>): number {
  const costs = sheet?.wargearCosts ?? [];
  if (!sheet || !costs.length) return 0;
  const plans = planModels(sheet, e);
  applyWargear(sheet, plans, e.wargear ?? []);
  let pts = addonLines(sheet, e.models).reduce((n, a) => n + (e.addons?.includes(a.name) ? a.pts : 0), 0);
  for (const c of costs) {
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
    if (!o || pk.count <= 0 || !choiceItems(o, pk).length) continue; // a choice the data no longer has
    const max = wargearMax(sheet, o, e, wargear);
    const used = wargear.filter((x) => x.opt === pk.opt).reduce((a, x) => a + x.count, 0);
    let count = o.scope === 'all' ? (pk.count > 0 ? max : 0) : Math.min(pk.count, max - used);
    const bad = (n: number) => wargearProblems(sheet, { ...e, wargear: [...wargear, { ...pk, count: n }] }).length;
    if (count > 0) {
      const was = wargearProblems(sheet, { ...e, wargear }).length;
      while (count > 0 && bad(count) > was) count--;
    }
    if (count > 0) wargear.push({ ...pk, count, key: choiceKey(o, pk.choice) });
  }
  // the unit's own price follows the current points (a Munitorum Field Manual update changes lists already made)
  const base = pointsOptions(sheet).find((o) => o.models === e.models)?.pts ?? e.pts;
  const next: ArmyUnitEntry = { ...e, pts: base, wargear: e.wargear !== undefined ? wargear : (wargear.length ? wargear : undefined) };
  const wp = wargearPoints(sheet, next);
  return { ...next, wargearPts: wp || undefined };
}

/**
 * The same weapons after a card changed: each choice of a saved list is found again by its words. What only several
 * options together give now (a Lieutenant's kit was one choice, his card asks weapon by weapon) is found by what the
 * models carry; what no option gives any more is dropped.
 */
export function keepWargear(sheet: DatasheetData, e: ArmyUnitEntry): ArmyUnitEntry {
  const opts = sheet.wargearOptions ?? [];
  const now = opts.flatMap((o, opt) => o.choices.map((_, choice) => ({ opt, choice, key: choiceKey(o, choice) })));
  const wargear: WargearPick[] = [], lost: { key: string; count: number }[] = [];
  for (const pk of e.wargear ?? []) {
    const key = pk.key ?? sheet.optionsWere?.[pk.opt]?.[pk.choice];
    const [who, gives, gets] = key?.split('|') ?? [];
    const same = now.filter((c) => c.key.split('|')[2] === gets);
    const to = !key || (opts[pk.opt] && choiceKey(opts[pk.opt], pk.choice) === key) ? pk
      : same.find((c) => c.key === key) ?? same.find((c) => c.key.startsWith(`${who}|`)) ?? same.find((c) => c.key.split('|')[1] === gives) ?? same[0];
    if (!to) { lost.push({ key: key!, count: pk.count }); continue; }
    const twin = wargear.find((p) => p.opt === to.opt && p.choice === to.choice);
    if (twin) twin.count += pk.count; else wargear.push({ opt: to.opt, choice: to.choice, count: pk.count });
  }
  let out: ArmyUnitEntry = { ...e, wargear };
  for (const { key, count } of lost) {
    const kit = unitKit(sheet, out), want = new Map<string, number>();
    const aim = (i: string, d: number) => want.set(i, Math.max(0, (want.get(i) ?? kit[i] ?? 0) + d));
    for (const pk of out.wargear!) for (const i of choiceItems(opts[pk.opt], pk)) aim(wkey(i), 0);
    const [, gives, gets] = key.split('|').map((x) => x.split('+').filter(Boolean));
    for (const i of gives) aim(i, -count);
    for (const i of gets) aim(i, count);
    const found = reachKit(sheet, out, want, true), has = unitKit(sheet, found);
    if (gets.every((i) => (has[i] ?? 0) >= count) && Object.keys(has).every((i) => gets.includes(i) || has[i] <= (kit[i] ?? 0))) out = found;
  }
  return out;
}

/** Bring every entry's wargear choices and wargear points up to date (same object back when nothing changed). */
export function syncList(list: ArmyList, faction: FactionData): ArmyList {
  let changed = false;
  const units = list.units.map((u) => {
    // an export may spell a name another way than the last one ("Death Korps Of Krieg" became "Death Korps of Krieg")
    const sheet = faction.datasheets.find((d) => d.name === u.datasheet) ?? faction.datasheets.find((d) => wkey(d.name) === wkey(u.datasheet));
    const named = sheet ? { ...u, datasheet: sheet.name } : u;
    let next = syncWargear(sheet, sheet && u.wargear?.length ? keepWargear(sheet, named) : named);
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
        const enhObj = enhancementOf(faction, ext);
        if (enhObj) next = { ...next, enhancement: ext, enhancementPts: enhObj.pts };
      }
    }
    if (next.datasheet !== u.datasheet || next.pts !== u.pts || next.enhancementPts !== u.enhancementPts || (next.wargearPts ?? 0) !== (u.wargearPts ?? 0) || JSON.stringify(next.wargear ?? []) !== JSON.stringify(u.wargear ?? [])) { changed = true; return next; }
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

const META = new Map(Object.entries((wargearMeta as { units: Record<string, { models: number; items: Record<string, number> }> }).units).map(([name, m]) => [wkey(name), m]));

/**
 * The loadout tournament players take most (data/wargear-meta.json, `npm run data:meta`). Counts scale with the unit's
 * size; only items the lists name are compared (0 = named elsewhere, not taken). Options that cost points are left for
 * the player (owner, 21 Nov 2026). null when no list took the unit.
 */
export function metaWargear(sheet: DatasheetData, e: ArmyUnitEntry): ArmyUnitEntry | null {
  const m = META.get(wkey(sheet.name));
  if (!m) return null;
  return reachKit(sheet, e, new Map(Object.entries(m.items).map(([k, n]) => [wkey(k), Math.round((n * e.models) / m.models)])));
}

/** What the unit's models carry, counted: what a saved list remembers of its wargear. */
export function unitKit(sheet: DatasheetData, e: ArmyUnitEntry): Record<string, number> {
  const kit: Record<string, number> = {}, plans = planModels(sheet, e);
  applyWargear(sheet, plans, e.wargear ?? []);
  for (const i of plans.flatMap((p) => p.items)) kit[wkey(i)] = (kit[wkey(i)] ?? 0) + 1;
  return kit;
}

/**
 * The entry with the options that bring its items closest to `want`, starting from those it has: the change that helps
 * most is made first, then the next, while one helps. `paid`: options that cost points are taken too.
 */
export function reachKit(sheet: DatasheetData, e: ArmyUnitEntry, want: Map<string, number>, paid = false): ArmyUnitEntry {
  const costs = (items: string[]) => !paid && items.some((n) => sheet.wargearCosts?.some((c) => wkey(c.name) === wkey(n) && c.pts > 0));
  const taken = (n: string) => (want.get(wkey(n)) ?? 0) > 0;
  // a special model ("0-1 Chapter Champion") whose own weapon the lists take
  const lines = loadoutLines(sheet, e.models);
  const most = lines.reduce((a, b) => (b.max > (a?.max ?? 0) ? b : a), lines[0]);
  const special = lines.filter((l) => {
    const own = l.items.filter((i) => !most.items.includes(i));
    return l.min === 0 && l.max === 1 && own.length && own.every(taken) && !costs(own);
  });
  if (special.length && !e.comp) e = { ...e, comp: Object.fromEntries(special.map((l) => [l.name, 1])) };
  if (!sheet.wargearOptions?.length) return e;
  // the search below meets the same pick list many times (10 Raptors: 1.3 s on a laptop before these caches)
  const memo = <T,>(fn: (picks: WargearPick[]) => T) => { const c = new Map<string, T>(); return (picks: WargearPick[]) => { const k = JSON.stringify(picks); if (!c.has(k)) c.set(k, fn(picks)); return c.get(k)!; }; };
  const miss = memo((picks: WargearPick[]) => {
    const plans = planModels(sheet, e);
    applyWargear(sheet, plans, picks);
    const have = new Map<string, number>();
    for (const p of plans) for (const it of p.items) have.set(wkey(it), (have.get(wkey(it)) ?? 0) + 1);
    let d = 0; // a name the other side spells differently is not counted
    for (const [k, n] of want) d += Math.abs((have.get(k) ?? 0) - n);
    return d;
  });
  const opts = sheet.wargearOptions;
  const legal = memo((picks: WargearPick[]) => !wargearProblems(sheet, { ...e, wargear: picks }).length);
  // every legal one-step change of a pick list: one more or fewer of a choice, or one moved from another choice
  const neighbours = (picks: WargearPick[]): WargearPick[][] => {
    const out: WargearPick[][] = [];
    // legality is checked by the caller, and only for a change worth taking: the check is the slow part
    const add = (next: WargearPick[]) => { out.push(next.filter((p) => p.count > 0)); };
    opts.forEach((o, i) => {
      if (!sizeFits(o, e.models)) return;
      const mine = picks.filter((p) => p.opt === i);
      const rest = picks.filter((p) => p.opt !== i);
      const max = wargearMax(sheet, o, e, picks);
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
    });
    return out;
  };
  let picks = e.wargear ?? [];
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
    const plans = planModels(sheet, e);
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
    if (o.replace.length > 0 || !sizeFits(o, e.models)) return;
    const max = wargearMax(sheet, o, e, picks);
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
      if (picks.some((p) => p.opt === i) || !sizeFits(o, e.models) || isGear(o.replace)) continue;
      const max = wargearMax(sheet, o, e, picks);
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
    const max = wargearMax(sheet, o, e, e.wargear);
    if (n > max) out.push(`${e.datasheet}: "${o.text.slice(0, 60)}…" allows at most ${max}`);
    // "duplicates are not allowed": each choice once (for "any number of models can each …" the rule is per model,
    // and one pick there stands for every model that takes it)
    if (o.distinct && o.scope !== 'any' && o.scope !== 'all') {
      const per = new Map<number, number>();
      for (const pk of e.wargear ?? []) if (pk.opt === i) per.set(pk.choice, (per.get(pk.choice) ?? 0) + pk.count);
      for (const [ci, k] of per) if (k > 1) out.push(`${e.datasheet}: ${o.choices[ci]?.join(' and ') ?? 'a choice'} can be taken only once ("${o.text.slice(0, 50)}…")`);
    }
  }
  const plans = planModels(sheet, e);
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
    if (!o || pk.count <= 0) continue;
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
  const parts = new Map<string, number>(); // the same item from two options is one entry
  for (const pk of e.wargear ?? []) {
    if (pk.count <= 0 || !opts[pk.opt]) continue;
    const items = choiceItems(opts[pk.opt], pk);
    const text = [...new Set(items)].map((n) => { const k = items.filter((x) => x === n).length; return k > 1 ? `${k}× ${n}` : n; }).join(' + ');
    parts.set(text, (parts.get(text) ?? 0) + pk.count);
  }
  const special = loadoutLines(sheet, e.models).filter((l) => l.min === 0 && e.comp?.[l.name]).map((l) => (l.max > 1 ? `${e.comp![l.name]}× ${l.name}` : l.name));
  return [...special, ...[...parts].map(([t, n]) => (n > 1 ? `${n}× ${t}` : t)), ...(e.addons ?? []).map((a) => `+ ${a}`)].join(', ');
}

const itemCache = new WeakMap<DatasheetData, Map<string, string>>();
/** The item an ability comes with, when the loadout or an option gives one by that name: only a model that carries it has
 *  the ability. undefined: every model has it (a character's helm, "for each token this unit has"). */
function itemOf(sheet: DatasheetData, ability: string): string | undefined {
  let items = itemCache.get(sheet);
  if (!items) {
    const all = [...Object.values(sheet.loadout).flat(), ...(sheet.wargearOptions ?? []).flatMap((o) => o.choices.flat())];
    items = new Map(all.map((x) => canonItem(sheet, x)).map((x) => [wkey(x), x]));
    itemCache.set(sheet, items);
  }
  const k = wkey(ability.replace(/\s*\([^)]*\)$/, '')); // "Drakolithe (Once per battle, per token)"
  return items.get(k) ?? items.get(k.replace(/s$/, ''));
}
const abilityOfItem = (sheet: DatasheetData, item: string) => sheet.abilities.find((a) => { const x = itemOf(sheet, a.name); return x && wkey(x) === wkey(item); });

/** Stat changes from the items a model carries: "The bearer has a Wounds characteristic of 4", "… a 4+ invulnerable save". */
function gearProfile(sheet: DatasheetData, items: string[], base: ModelProfileData): ModelProfileData {
  let p = base;
  for (const g of items) {
    const ab = abilityOfItem(sheet, g);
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
    const inv = /(?:bearer|this model) has an? (\d)\+ (?:invulnerable save|InSv)/i.exec(ab.text);
    if (inv && (p.InSv === null || +inv[1] < p.InSv)) p = { ...p, InSv: +inv[1] };
  }
  return p;
}

/** Feel No Pain a carried item gives the whole unit ("Models in the bearer's unit have the Feel No Pain 6+ ability"). */
function gearFnp(sheet: DatasheetData, items: string[]): number | undefined {
  const all = items.map((g) => /bearer's unit have the Feel No Pain (\d)\+/i.exec(abilityOfItem(sheet, g)?.text.replace(/’/g, "'") ?? '')).filter((m) => !!m).map((m) => +m[1]);
  return all.length ? Math.min(...all) : undefined;
}

/** The composition lines of a unit of N models ("9 Shock Troopers OR 18 Shock Troopers"), without the extra models. */
function compLines(sheet: DatasheetData, total: number): CompLine[] {
  const variants: CompLine[][] = [[]];
  for (const entry of sheet.composition) {
    if (/^\s*or:?\s*$/i.test(entry.text)) variants.push([]);
    else if (entry.min !== undefined && !linePrice(sheet, entry)) variants[variants.length - 1].push(entry);
  }
  return variants.find((v) => total >= sumOf(v, 'min') && total <= sumOf(v, 'max'))
    ?? variants.filter((v) => v.length).sort((a, b) => sumOf(b, 'min') - sumOf(a, 'min'))[0] ?? [];
}
const sumOf = (lines: CompLine[], k: 'min' | 'max') => lines.reduce((n, c) => n + c[k]!, 0);

/** The kinds of model a unit of this size can have more or fewer of ("0-1 Shade Runner"), and what each carries: the
 *  player deals the models out. [] when the size leaves no choice. A starred line ("Gun Servitors*") follows the size. */
export function loadoutLines(sheet: DatasheetData, models: number): { name: string; min: number; max: number; items: string[] }[] {
  const all = compLines(sheet, models);
  const out = all.flatMap((c) => {
    const min = Math.max(c.min!, models - sumOf(all, 'max') + c.max!), max = Math.min(c.max!, models - sumOf(all, 'min') + c.min!);
    if (!c.name || min >= max || c.name.includes('*')) return [];
    return [{ name: c.name, min, max, items: loadoutItemsFor(sheet, c.name, sheet.models[matchProfile(sheet, c.name)].name, 1)[0] }];
  });
  return out.length > 1 ? out : [];
}

/** Distribute N models over composition lines: each line gets its minimum, the remainder goes to the largest line. */
export function distributeModels(sheet: DatasheetData, total: number, comp?: Record<string, number>): { comp?: string; profile: number; count: number }[] {
  const lines = compLines(sheet, total);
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

function makeModels(sheet: DatasheetData, e: UnitSize & Pick<ArmyUnitEntry, 'wargear'>, unitId: string, bodyguard: boolean): ModelState[] {
  const isCharUnit = sheet.keywords.includes('CHARACTER');
  const maxW = sheet.models?.length ? Math.max(...sheet.models.map((m) => m.W)) : 1;
  const attendantRe = /veteran|disciple|acolyte|servitor|corv|cog|assistant|menhir|geminae|other|scion|guardsm|ghost|ravener/i;
  const plans = equipped(sheet, e);
  const names = [...new Set(plans.map((p) => p.name))];
  const notes = new Map(names.map((n) => [n, modelNotes(sheet, n, names)]));
  return plans.map((p, i) => {
    const weapons = p.items.map((n) => weaponNamed(sheet, n)).filter((w): w is WeaponData => !!w);
    const gear = p.items.filter((n) => !weaponNamed(sheet, n));
    const profile = gearProfile(sheet, p.items, sheet.models[p.profile]);
    const isAttendant = sheet.models.length > 1 && profile.W < maxW && attendantRe.test(p.name || profile.name);
    // "Psyker: Aspiring Sorcerer only"
    const has = (k: string) => !sheet.only?.[k] || sheet.only[k].some((n) => wkey(p.name).includes(wkey(n)) || wkey(n).includes(wkey(p.name)));
    const modelIsChar = isCharUnit && (sheet.only?.CHARACTER ? has('CHARACTER') : !isAttendant);
    const keywords = [...sheet.keywords, ...(sheet.factionKeywords || [])].filter((k) => (k === 'CHARACTER' ? modelIsChar : has(k)));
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
      ...notes.get(p.name),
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
export const splitRuleOf = (sheet: DatasheetData | undefined) => {
  const a = sheet?.abilities.find((x) => SPLITS[x.name]);
  return a && { name: a.name, ...SPLITS[a.name] };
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
    abilities: unit.abilities.filter((a) => a.sheet === sheet.name && !drop[1].includes(a.name)).concat(drop[0].length ? sheet.abilities.filter((a) => drop[0].includes(a.name)).map((a) => ({ ...a, item: itemOf(sheet, a.name), sheet: sheet.name, faction: unit.abilities[0]?.faction })) : []),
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
      ...joiners.flatMap((j, k) => makeModels(sheetOf(j), j, `${id}-l${k}`, isRetinue(sheetOf(j)))),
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
    // Marks of Chaos and Daemonic Allegiance: the keyword picked in the army builder
    const marks = [...new Set([e, ...joiners].map((x) => godOf(sheetOf(x), x)).filter((k): k is string => !!k))];
    if (marks.length) for (const m of models) m.keywords = [...new Set([...m.keywords, ...marks])];

    // Propagate effective keywords (BATTLELINE, DEATHWING, RAVENWING, etc.) to models
    for (const m of models) {
      const sh = sheets.find((s) => s.name === m.source);
      if (sh) {
        const extra = effectiveKeywords(sh, list, faction).filter((k) => !m.keywords.includes(k) && !sh.keywords.includes(k));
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
      factionKeywords: [...new Set(sheets.flatMap((s) => s.factionKeywords.filter((k) => k !== detachmentAllyOf(faction.id, s)?.host)))],
      models,
      startingStrength: models.length,
      abilities: [
        ...sheets.flatMap((s) => s.abilities.map((a) => ({ ...a, item: itemOf(s, a.name), sheet: s.name, faction: s.ally ?? faction.id, model: a.model || (sheets.length > 1 ? s.name : undefined) }))),
        ...(sheet.abilities.some((a) => a.name.startsWith('HORRORS ARE PINK')) ? (faction.datasheets.find((d) => d.name === 'Blue Horrors')?.abilities ?? [])
          .filter((a) => BLUE_ONLY.includes(a.name)).map((a) => ({ ...a, sheet: sheet.name, faction: sheet.ally ?? faction.id })) : []),
        // an Enhancement works like an ability of the character carrying it (rules in data/abilities)
        ...[e, ...joiners].flatMap((x) => enhancementsOf(x, list, faction).map(({ name, text, det }) => (
          { name, type: 'Enhancement' as const, text, det, sheet: x.datasheet, faction: faction.id, model: sheets.length > 1 ? x.datasheet : undefined }))),
      ],
      core,
      // what the list says it costs: unit, enhancement, costed wargear and any duplicate tax
      pts: [e, ...joiners].reduce((a, j) => a + unitPoints(j) + (tax.get(j.uid) ?? 0) + extremisPoints(j, list, faction), 0),
      status: 'pending',
      embarkedIn: null,
      reserve: e.reserve || joiners.find((j) => j.reserve)?.reserve,
      transport: transportOf(sheet, e),
      weaponsFired: [],
      cantCharge: false,
      scoutDone: false,
      battleShocked: false,
      isWarlordUnit: !!(e.warlord || joiners.some((j) => j.warlord)),
      warlordSource: [e, ...joiners].find((j) => j.warlord)?.datasheet,
      enhancements: [e, ...joiners].flatMap((x) => enhancementsOf(x, list, faction).map(({ name, text }) => ({ name, text, model: x.datasheet }))),
      move: null, advanceRoll: null, maxMoved: 0, setUpTurn: -10, shotTurn: -10,
      selectedToShoot: false, declaredCharge: false, chargeRoll: null, chargedTurn: -10, chargeTargets: [],
      fought: false, foughtFirstUntilTurn: -10, stratagemPhase: null, oneShotUsed: [], buffs: [],
    });
    // Enhancements that change the model itself: "+2 W", "the following weapon: Name: Melee | A 6 | WS 2+ | S 7 | AP -3 | D 3"
    for (const x of [e, ...joiners]) {
      for (const enh of enhancementsOf(x, list, faction)) {
        const m = units[units.length - 1].models.find((md) => md.source === x.datasheet && md.isCharacter) ?? units[units.length - 1].models.find((md) => md.source === x.datasheet);
        if (!m) continue;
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
    const sp = splitRuleOf(sheet);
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

/** The Enhancements of a list entry as the list's own Detachment prints them (two Detachments may use one name: Grand Strategist). */
function enhancementsOf(x: ArmyUnitEntry, list: ArmyList, faction: FactionData): { name: string; text: string; det?: string }[] {
  const all = faction.detachments.flatMap((d) => d.enhancements.map((e) => ({ name: e.name, text: e.text ?? '', det: d.name })));
  all.sort((a, b) => Number(list.detachments.includes(b.det)) - Number(list.detachments.includes(a.det)));
  const names = x.enhancements?.length ? x.enhancements.map((e) => e.name) : [x.enhancement, extremisEnhancement(x, list, faction)?.name];
  return names.flatMap((n) => (n ? [all.find((e) => e.name === n) ?? { name: n, text: '' }] : []));
}

export function extremisEnhancement(u: ArmyUnitEntry, list: ArmyList, faction: FactionData) {
  if (u.enhancement) return undefined;
  if (faction.id !== 'AoI' || !list.detachments.includes('Veiled Blade Elimination Force')) return undefined;
  const sheet = faction.datasheets.find((d) => d.name === u.datasheet);
  const ability = EXTREMIS_ABILITIES[u.datasheet];
  if (!sheet?.keywords.includes('OFFICIO ASSASSINORUM') || !ability) return undefined;
  return enhancementOf(faction, ability);
}

export const extremisPoints = (u: ArmyUnitEntry, list: ArmyList, faction: FactionData) => extremisEnhancement(u, list, faction)?.pts ?? 0;

/** Support character in this list (Captain of the Honour Guard: Cato Sicarius is Support while Marneus Calgar is in the army). */
export const supportIn = (list: ArmyList, d?: DatasheetData) => !!d && (d.isSupport || (d.name === 'Cato Sicarius' && list.units.some((u) => u.datasheet === 'Marneus Calgar')));

/** Enhancements a unit may take from the selected detachments (25.04). */

export const enhancementOf = (faction: FactionData, name?: string) => (name ? faction.detachments.flatMap((d) => d.enhancements).find((e) => e.name === name) : undefined);

/** May this unit join that squad: its datasheet or its Enhancement lists the squad. */
export function canLeaderAttach(leader: DatasheetData, body: DatasheetData, enhancement?: EnhancementData): boolean {
  // Loyal Protector (Ogryn Bodyguard, Nork Deddog): joins any COMMAND SQUAD
  if (leader.keywords.includes('LOYAL PROTECTOR')) return body.keywords.includes('COMMAND SQUAD');
  return leader.leads.includes(body.name) || !!enhancement?.leads?.includes(body.name);
}

/** Cryptothralls and Tomb Crawlers: not leaders, they join a squad that a Cryptek leads (one such unit a squad) and
 *  count as part of it. */
export const isRetinue = (d?: DatasheetData) => !!d?.abilities.some((a) => /can join one other unit from your army that is being led by a Cryptek model/i.test(a.text));

/** Why these Leader units cannot all join this squad (null: they can). One, unless the squad's own card allows two. */
export function leadersProblem(body: DatasheetData, models: number, leaders: DatasheetData[]): string | null {
  if (leaders.length < 2) return null;
  const two = [body.loadoutText ?? '', ...body.abilities.map((a) => a.text)].find((t) => /up to two leader units/i.test(t));
  const names = leaders.map((d) => d.name).join(', ');
  if (!two || models < +(/Starting Strength of (\d+)/i.exec(two)?.[1] ?? 0)) return `only one Leader (${names})`;
  if (leaders.length > 2) return `at most two Leaders (${names})`;
  if (/not duplicates/i.test(two) && leaders[0].name === leaders[1].name) return `two different Leaders, not ${leaders[0].name} twice`;
  if (/Command Squad/i.test(two) && leaders.every((d) => d.keywords.includes('COMMAND SQUAD'))) return `only one Command Squad (${names})`;
  return null;
}

export function attachOptions(list: ArmyList, faction: FactionData, entry: ArmyUnitEntry): ArmyUnitEntry[] {
  const sheetOf = (n: string) => faction.datasheets.find((d) => d.name === n);
  const me = sheetOf(entry.datasheet);
  const isLoyal = !!me?.keywords.includes('LOYAL PROTECTOR');
  const enh = enhancementOf(faction, entry.enhancement);
  if (!me || (!me.leads.length && !enh?.leads && !isLoyal && !isRetinue(me))) return [];
  return list.units.filter((b) => {
    if (b.uid === entry.uid || (!isLoyal && b.attachTo)) return false;
    const bodySheet = sheetOf(b.datasheet);
    const joined = list.units.filter((o) => o.uid !== entry.uid && o.attachTo === b.uid).map((o) => sheetOf(o.datasheet)).filter((d): d is DatasheetData => !!d);
    if (isRetinue(me)) return joined.some((d) => d.keywords.includes('CRYPTEK')) && !joined.some(isRetinue);
    if (!bodySheet || !canLeaderAttach(me, bodySheet, enh)) return false;
    if (isLoyal) return !joined.some((d) => d.keywords.includes('LOYAL PROTECTOR'));
    const mine = joined.filter((d) => !d.keywords.includes('LOYAL PROTECTOR') && !isRetinue(d) && supportIn(list, d) === supportIn(list, me));
    return !mine.length || (!supportIn(list, me) && !leadersProblem(bodySheet, b.models, [...mine, me]));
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
  const turn = (u: ArmyUnitEntry) => (isRetinue(sheetOf(u.datasheet)) ? 2 : Number(!!sheetOf(u.datasheet)?.isSupport));
  const loose = units.filter((u) => !u.attachTo && (sheetOf(u.datasheet)?.leads.length || sheetOf(u.datasheet)?.keywords.includes('LOYAL PROTECTOR') || isRetinue(sheetOf(u.datasheet))) && !units.some((o) => o.attachTo === u.uid))
    .sort((a, b) => turn(a) - turn(b));
  for (const c of loose) {
    const cur = { ...list, units };
    const isLoyal = !!sheetOf(c.datasheet)?.keywords.includes('LOYAL PROTECTOR');
    const led = (b: ArmyUnitEntry) => units.some((o) => o.attachTo === b.uid && !supportIn(cur, sheetOf(o.datasheet))); // a second Leader (its card allows one) goes in last
    const body = attachOptions(cur, faction, c).filter((b) => isLoyal || !sheetOf(b.datasheet)?.keywords.includes('CHARACTER'))
      .sort((a, b) => Number(led(a)) - Number(led(b)) || b.pts * b.models - a.pts * a.models)[0];
    if (body) units = units.map((u) => (u.uid === c.uid ? { ...u, attachTo: body.uid, embarkIn: undefined } : u));
  }
  return { ...list, units };
}

/** What an enhancement's "X model only" line is checked against: keywords, faction keywords, the name, the mark, and
 *  the unit's abilities ("model with the Deep Strike ability only"). */
export function fitKeywords(sheet: DatasheetData, list: ArmyList, faction: FactionData, picked?: string, gainsCharacter = false): string[] {
  const mark = godOf(sheet, { mark: picked });
  return [...effectiveKeywords(sheet, list, faction), ...(gainsCharacter ? ['CHARACTER'] : []), ...sheet.factionKeywords, sheet.name, ...(mark ? [mark] : []),
    ...sheet.abilities.map((a) => `ABILITY:${a.name.toUpperCase()}`), ...(sheet.keywords.includes('DEEP STRIKE') ? ['ABILITY:DEEP STRIKE'] : [])];
}

// What a datasheet itself prints about mustering an army
const prints = (d: DatasheetData, re: RegExp) => d.abilities.map((a) => re.exec((a.text ?? '').replace(/\s+/g, ' '))).find((m) => !!m);
const onlyOne = (d: DatasheetData) => d.keywords.includes('EPIC HERO') || d.maxPerArmy === 1 || !!prints(d, /cannot include more than one (?:of this model|\S+ model) in your army/i);
const noEnhancement = (d: DatasheetData) => !!prints(d, /cannot be given (?:an )?enhancements?/i);

export function enhancementOptions(list: ArmyList, faction: FactionData, entry: ArmyUnitEntry) {
  const sheet = faction.datasheets.find((d) => d.name === entry.datasheet);
  // allied units take no Enhancements (Freeblades, Dreadblades, Daemonic Pact; the others' own detachments aren't ours)
  const isAlliedDaemon = !!sheet && sheet.factionKeywords.includes('LEGIONES DAEMONICA') && faction.id !== 'CD' && !list.detachments.includes('Tallyband Summoners');
  if (!sheet || sheet.ally || isAlliedDaemon) return [];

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
  const epic = (sheet.keywords.includes('EPIC HERO') && !isOfficioVeiled) || noEnhancement(sheet);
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

/** The slots a unit and the leaders attached to it need in a transport (info); `why` when one of them (`who`) cannot ride it. */
export function riderSpace(list: ArmyList, faction: FactionData, info: TransportInfo, uid: string): { why: string | null; who?: string; n: number; pool: number } {
  const sheetOf = (n: string) => faction.datasheets.find((d) => d.name === n);
  let n = 0;
  let pool = 0;
  for (const g of list.units.filter((x) => x.uid === uid || x.attachTo === uid)) {
    const sh = sheetOf(g.datasheet);
    if (!sh) continue;
    const fit = transportFit(info, [...sh.keywords, ...sh.factionKeywords, sh.name]);
    if (fit.why) return { why: fit.why, who: sh.name, n: 0, pool: 0 };
    if (g.uid === uid) pool = fit.pool ?? 0; // the squad's own pool (an attached leader rides with it)
    if (info.unitCapacity) { n += 1; break; }
    const parted = splitRuleOf(sh); // the Hunting Wolves leave the Headtakers before anybody gets in
    const riding = planModels(sh, g).filter((p) => !(parted?.must && wkey(p.name).includes(wkey(parted.byName ?? ''))));
    const room = Math.ceil(riding.reduce((a, p) => a + (modelNotes(sh, p.name, []).room ?? fit.space), 0));
    const isSplit = g.split || (info.text && /split into two units/i.test(info.text) && g.models > info.capacity);
    n += isSplit ? Math.ceil(room / 2) : room;
  }
  return { why: null, n, pool };
}

/**
 * Can this unit (with its attached Leader / Support) start the battle inside that transport?
 * `why` is set when it can't ride it at all or the transport has no room left for it.
 */
export function embarkCheck(list: ArmyList, faction: FactionData, riderUid: string, transportUid: string): { why: string | null; full: boolean; need: number; used: number; capacity: number } {
  const sheetOf = (n: string) => faction.datasheets.find((d) => d.name === n);
  const t = list.units.find((x) => x.uid === transportUid);
  const info = transportOf(t && sheetOf(t.datasheet), t);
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
    const info = transportOf(ts, t);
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
      const need = riderSpace(list, faction, info, r.uid);
      if (need.why) problems.push(`${need.who} cannot embark in ${t.datasheet}: ${need.why}`);
      used += need.n;
      usedIn[need.pool] += need.n;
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
    const isBattlelineOrTransport = isBattlelineUnit(sheet, list, faction)
      || sheet.role === 'Dedicated Transports'
      || sheet.keywords.includes('DEDICATED TRANSPORT')
      || sheet.maxPerArmy === 6;
    const limit = onlyOne(sheet) ? 1 : isBattlelineOrTransport ? size.unitLimit * 2 : size.unitLimit;
    if (n > limit) errs.push(`${name}: maximum ${limit} per army`);
    // "If your army includes YVRAINE, it cannot include any Epic Hero units (excluding Ynnari units)"; "only include one Commissar Graves or Commissar Graves on Foot unit"
    const [, never, but] = prints(sheet, /it cannot include any (.+?) units(?: \(excluding (.+?) units\))?\./i) ?? [];
    const pair = prints(sheet, /can only include one (.+?) or (.+?) unit\b/i);
    for (const o of counts.keys()) if (o !== name) {
      const d = faction.datasheets.find((x) => x.name === o), kws = d ? [...d.keywords, ...d.factionKeywords] : [];
      if (never && kws.includes(never.toUpperCase()) && !(but && kws.includes(but.toUpperCase()))) errs.push(`${name} and ${o} cannot be in the same army`);
      if (pair?.slice(1).includes(o)) errs.push(`${pair[1]} or ${pair[2]}: only one of them per army`);
    }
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
    if (sheet && noEnhancement(sheet) && !namesIt) errs.push(`${u.datasheet} cannot be given Enhancements`);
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
    const sizes = sheet ? pointsOptions(sheet).map((o) => o.models) : [];
    if (sizes.length && !sizes.includes(u.models)) errs.push(`${u.datasheet}: a unit has ${sizes.join(' or ')} models, not ${u.models}`);
    if (sheet && (u.wargear?.length || u.addons?.length)) errs.push(...wargearProblems(sheet, u));
    if (sheet && (u.wargearPts ?? 0) !== wargearPoints(sheet, u)) errs.push(`${u.datasheet}: wargear points out of date (${u.wargearPts ?? 0} ≠ ${wargearPoints(sheet, u)}) — open the unit's ⋮ menu to update`);
  }
  for (const u of list.units) {
    if (!u.attachTo) continue;
    const leader = faction.datasheets.find((d) => d.name === u.datasheet);
    const body = list.units.find((b) => b.uid === u.attachTo);
    const bodySheet = body ? faction.datasheets.find((d) => d.name === body.datasheet) : undefined;
    if (isRetinue(leader)) { if (!attachOptions(list, faction, u).includes(body!)) errs.push(`${u.datasheet}: joins a unit that a Cryptek leads, one a unit`); continue; }
    if (!leader || !body || !bodySheet || !canLeaderAttach(leader, bodySheet, enhancementOf(faction, u.enhancement))) errs.push(`${u.datasheet} cannot be attached to ${body?.datasheet ?? '?'}`);
  }
  // 24.34 Support: a bodyguard unit takes at most one leader unit and one support unit
  for (const body of list.units) {
    const joined = list.units.filter((u) => u.attachTo === body.uid).map((u) => faction.datasheets.find((d) => d.name === u.datasheet)).filter((d) => d && !isRetinue(d)) as DatasheetData[];
    const sup = joined.filter((d) => supportIn(list, d)), lead = joined.filter((d) => !supportIn(list, d));
    const bodySheet = faction.datasheets.find((d) => d.name === body.datasheet);
    const why = bodySheet && leadersProblem(bodySheet, body.models, lead);
    if (why) errs.push(`${body.datasheet}: ${why}`);
    if (sup.length > 1) errs.push(`${body.datasheet}: only one Support (${sup.map((d) => d.name).join(', ')})`);
  }
  for (const u of list.units) if (u.embarkIn && !list.units.some((t) => t.uid === u.embarkIn)) errs.push(`${u.datasheet}: the chosen transport is no longer in the army`);
  for (const t of transportLoads(list, faction)) errs.push(...t.problems);
  return errs;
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
