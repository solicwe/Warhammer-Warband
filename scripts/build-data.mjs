// Builds per-faction game data from the Wahapedia 11th edition CSV export.
//
//   node scripts/build-data.mjs           # use CSVs already in data/raw
//   node scripts/build-data.mjs --fetch   # download the latest CSVs first
//
// Output: public/data/index.json + public/data/factions/<ID>.json
// Manual corrections live in data/overrides/<ID>.json and are merged on top
// (see data/overrides/README.md), so they survive every re-import.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { factionFromPack, packFile } from './pack.mjs';
import { applyPatch, normName } from './json-patch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data/raw');
const OVERRIDES = path.join(ROOT, 'data/overrides');
// BUILD_OUT: write somewhere else (scripts/capture-overrides.mjs builds into a temporary folder to compare)
const OUT = process.env.BUILD_OUT ? path.resolve(process.env.BUILD_OUT) : path.join(ROOT, 'public/data');
// the last step: data/overrides/final/<ID>.json, patches made by scripts/capture-overrides.mjs (SKIP_FINAL=1 leaves them out)
const FINAL = path.join(ROOT, 'data/overrides/final');
const finalPatch = (name) => { const f = path.join(FINAL, name); return !process.env.SKIP_FINAL && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
const ERRATA = path.join(ROOT, 'data/errata');
const GEAR = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gear.json'), 'utf8'));
const UNIQUE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/detachment-unique.json'), 'utf8'));
const OPTIONS_WERE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/options-were.json'), 'utf8'));
/** A value stored under a card's name, however the newest export spells that name. */
const named = (o, name) => Object.entries(o ?? {}).find(([k]) => normName(k) === normName(name))?.[1];
const erratas = fs.existsSync(ERRATA) ? fs.readdirSync(ERRATA).filter((n) => n.endsWith('.json')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(ERRATA, n), 'utf8'))) : [];
const BASE_URL = 'https://wahapedia.ru/wh40k11ed/';
const FILES = [
  'Factions', 'Source', 'Datasheets', 'Datasheets_abilities', 'Datasheets_keywords',
  'Datasheets_models', 'Datasheets_options', 'Datasheets_wargear', 'Datasheets_unit_composition',
  'Datasheets_models_cost', 'Datasheets_stratagems', 'Datasheets_enhancements',
  'Datasheets_detachment_abilities', 'Datasheets_leader', 'Stratagems', 'Abilities',
  'Enhancements', 'Detachment_abilities', 'Detachments', 'Last_update',
];

async function fetchAll() {
  fs.mkdirSync(RAW, { recursive: true });
  for (const f of FILES) {
    const res = await fetch(`${BASE_URL}${f}.csv`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error(`${f}.csv: HTTP ${res.status}`);
    fs.writeFileSync(path.join(RAW, `${f}.csv`), await res.text());
    console.log('fetched', f);
  }
}

function readCsv(name) {
  // slips of the export: a Russian note behind an ability's type, a Cyrillic letter inside an English word
  const text = fs.readFileSync(path.join(RAW, `${name}.csv`), 'utf8').replace(/^﻿/, '').replace(/ \(левая колонка\)/g, '').replace(/с/g, 'c');
  const lines = text.split(/\r?\n/).filter((l) => l.length);
  const header = lines[0].split('|');
  // a field can hold line breaks (a stratagem's flavour text): join lines until the record has every column
  const records = [];
  for (const l of lines.slice(1)) {
    const last = records.length - 1;
    if (last >= 0 && records[last].split('|').length < header.length) records[last] += '\n' + l;
    else records.push(l);
  }
  return records.map((line) => {
    const cells = line.split('|');
    const row = {};
    header.forEach((h, i) => { if (h) row[h] = (cells[i] ?? '').trim(); });
    return row;
  });
}

function groupBy(rows, key) {
  const m = new Map();
  for (const r of rows) {
    const k = r[key];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}

export function htmlToText(s = '') {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ¦ ') // table cells stay apart: the app draws "a ¦ b ¦ c" lines as a table
    .replace(/<\/(p|li|div|tr)>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .split('\n').filter((l) => !/^[\s¦]+$/.test(l)).map((l) => (l.includes('¦') ? l.replace(/(\s*¦\s*)+$/, '').replace(/^(\s*¦\s*)+/, '') : l)).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const num = (s) => {
  const n = parseInt(String(s).replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(n) ? n : null;
};
const plus = (s) => (s && s !== '-' ? num(s) : null); // "3+" -> 3

function parseBase(s) {
  const m = /(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*mm/i.exec(s);
  if (m) return { w: +m[1], h: +m[2], text: s };
  const c = /(\d+(?:\.\d+)?)\s*mm/i.exec(s);
  if (c) return { w: +c[1], h: +c[1], text: s };
  return { w: 0, h: 0, text: s || 'Use model' }; // hull / no base: sized in the app
}

// "Kombi-skorcha - Shoota" / "Plasma pistol – standard" -> base weapon + profile name
function splitWeaponName(name) {
  const m = /^(.*?)\s+[–-]\s+(.*)$/.exec(name);
  return m ? { base: m[1].trim(), profile: m[2].trim() } : { base: name.trim(), profile: null };
}

function parseComposition(lines) {
  return lines
    .map((l) => htmlToText(l.description))
    .filter(Boolean)
    // "1 Shock Trooper Sergeant and 9 Shock Troopers", "1 Jakhal Pack Leader, 1 Dishonoured and 8 Jakhals": one line each
    .flatMap((text) => {
      const parts = text.split(/,\s*|\s+and\s+(?=\d)/).map((p) => p.trim());
      return parts.length > 1 && parts.every((p) => /^\d/.test(p)) ? parts : [text];
    })
    .map((text) => {
      const m = /^(\d+)(?:\s*-\s*(\d+))?\s+(.+?)(?:\s+models?)?$/i.exec(text);
      if (!m) return { text };
      return { name: m[3].trim(), min: +m[1], max: m[2] ? +m[2] : +m[1], text };
    });
}

// "Psyker: Aspiring Sorcerer only" -> { PSYKER: ['Aspiring Sorcerer'] }, by the names of the unit's composition. A keyword
// whose models cannot be told apart there stays with every model.
function keywordsOfSome(rows, sheet) {
  const short = (s) => s.toLowerCase().replace(/ (only|models?)$/, '').replace(/ – .*$/, '').replace(/[^a-z0-9]/g, '').replace(/ves$/, 'f').replace(/s$/, '');
  const names = sheet.composition.map((c) => c.name?.replace(/ – .*$/, '')).filter(Boolean);
  const some = rows.filter((r) => r.model && !/^all models$/i.test(r.model));
  const only = {};
  for (const kw of new Set(some.map((r) => r.keyword.toUpperCase()))) {
    if (!sheet.keywords.includes(kw) || rows.some((r) => r.keyword.toUpperCase() === kw && !some.includes(r))) continue;
    const found = some.filter((r) => r.keyword.toUpperCase() === kw).map((r) => names.filter((n) => short(n).includes(short(r.model)) || short(r.model).includes(short(n))));
    const who = names.filter((n) => found.some((f) => f.includes(n)));
    if (found.every((f) => f.length) && who.length < names.length) only[kw] = who;
  }
  return Object.keys(only).length ? only : undefined;
}

// "<b>Every Nob is equipped with:</b> 1 Kustom Choppa; 1 Kombi-skorcha." -> { Nob: [...] }. A line the card repeats with
// other weapons is another model: "1 Missionary", "1 Missionary (2)".
function parseLoadout(html, weapons) {
  const out = {};
  const text = htmlToText(html).replace(/;\s*\n\s*/g, '; '); // a line break inside one model's list
  const known = (x) => exactWeapon(x, weapons);
  const bare = (s) => s.replace(/^\d+\s+/, '').replace(/\.$/, '').trim();
  // "2 heavy bolters, 2 Ministorum heavy flamers": two entries, unless a weapon has that whole name
  const entries = (s) => { const parts = s.split(/,\s*/); return parts.length > 1 && !known(bare(s)) && known(bare(parts[0])) ? parts : [s]; };
  const re = /([^\n.:]+?) (?:is|are) (additionally )?equipped with:\s*([^\n]+)/gi;
  let m;
  while ((m = re.exec(text))) {
    let who = m[1].trim().replace(/^(every|each|the|all|an?)\s+/i, '');
    if (/^(model|models|this model)$/i.test(who)) who = '*';
    // "2 godhammer lascannons" -> listed twice, so the model really carries (and fires) both
    const items = m[3].trim().split(/;\s*/).flatMap(entries).filter((s) => bare(s))
      .flatMap((s) => Array(Math.min(+(/^(\d+)\s/.exec(s.trim())?.[1] ?? 1), 6)).fill(known(bare(s)) ? bare(s) : nearWeapon(bare(s), weapons) ?? bare(s)));
    if (m[2]) out[who] = [...(out[who] ?? out['*'] ?? []), ...items]; // "The Hesyr is additionally equipped with"
    else if (!out[who]) out[who] = items;
    else if (/^(\d+|one|two|three) /i.test(who)) { let n = 2; while (out[`${who} (${n})`]) n++; out[`${who} (${n})`] = items; }
  }
  return out;
}

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, a: 1, an: 1 };
const COUNT_RE = /^(\d+|one|two|three|four|five|six|a|an)\s+/i;
const countOf = (s) => { const m = COUNT_RE.exec(s); return m ? Number(m[1]) || WORDS[m[1].toLowerCase()] || 1 : 1; };
const stripCount = (s) => s.replace(/^up to (\d+|\w+)\s+/i, '').replace(COUNT_RE, '').replace(/^additional\s+/i, '').replace(/[.;,:]+$/, '').trim();
const ownerless = (x) => x.replace(/\*/g, '').replace(/\([^)]*\)?|\[[^\]]*\]?/g, '').replace(/^.*?(?:'s|\btheir|\bits)\s+/i, '').trim();
const JUNK = /following|\bor\b|^unit$|^models?$|pistol\)|one of them|^different\b|\blist\b|duplicates|cannot be|more than|\bcan be\b|[()\]]/i;
/** Weapon names with "and", a comma or an apostrophe in them ("Knives and Fists", "Bone cleaver, lash whip and rending
 *  claws", "Dragon's breath flamer", "torturer's tool"), set per datasheet: one item, its owner word kept. */
let andNames = [];
const escRe = (n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const keepAnd = (s) => andNames.reduce((t, n) => t.replace(new RegExp(escRe(n.replace(/’/g, "'")), 'gi'), (x) => x.replace(/ and /gi, ' \u0001 ').replace(/,/g, '\u0002').replace(/'/g, '\u0003')), s);
/** "2 multi-meltas and 1 storm bolter" -> ['multi-meltas', 'multi-meltas', 'storm bolter'] (repeated for counts) */
const items = (s) => keepAnd(s).split(/\s+and\s+|,\s*/).flatMap((raw) => {
  const body = ownerless(raw.replace(/ \u0001 /g, ' and ').replace(/\u0002/g, ',')).replace(/\u0003/g, "'");
  const replacement = body.match(/\breplaced with\s+(.+)$/i);
  const x = stripCount(replacement?.[1] ?? body);
  const named = andNames.some((n) => n.replace(/’/g, "'").toLowerCase() === x.toLowerCase());
  if (!x || (!named && (x.length > 40 || JUNK.test(x)))) return [];
  return Array(Math.min(countOf(body), 6)).fill(x);
});

/** Loose key for matching wargear text to weapon names: "Astartes chain sword" ~ "Astartes chainsword", "neo volkite" ~ "neo-volkite". */
const wkey = (s) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '');
function exactWeapon(name, weapons) {
  const k = wkey(name);
  for (const c of [k, k.replace(/es$/, ''), k.replace(/s$/, '')]) {
    const w = weapons.find((x) => wkey(x.name) === c);
    if (w) return w.name;
  }
  return weapons.find((x) => k.startsWith(wkey(x.name)) && k.length - wkey(x.name).length <= 2)?.name;
}
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** A weapon's name as the datasheet spells it; equipment (shield, banner …) keeps its own text. */
export const canonWeapon = (name, weapons) => exactWeapon(name, weapons) ?? nearWeapon(name, weapons) ?? capital(name);
/** The weapon a card means by a name that is not quite its own: "defence batteries", "demilklaives", "Militarum multi-laser"
 *  for the Multi-laser. Only when exactly one weapon of the datasheet fits. */
function nearWeapon(name, weapons) {
  const k = wkey(name).replace(/ies$/, 'y');
  if (k.length < 6) return undefined;
  const one = (fits) => { const f = [...new Set(weapons.filter((x) => fits(wkey(x.name))).map((x) => x.name))]; return f.length === 1 ? f[0] : undefined; };
  return one((x) => x === k) ?? one((x) => letters(x, k) <= 2) ?? one((x) => x.length >= 6 && (x.includes(k) || k.includes(x)));
}
/** How many letters differ between two names that begin and end alike. */
function letters(a, b) {
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j;
}

/** What a model gives up: "X or Y", "X and Y or its Z" are sets of items, of which it gives up the one it carries. */
function givesUp(opt, s) {
  const [first = [], ...more] = keepAnd(s).split(/\s+or\s+/).map(items).filter((x) => x.length);
  opt.replace = first;
  if (more.length) opt.or = more;
}
/** "The Intercessor Sergeant’s bolt rifle can be replaced with one of the following: • 1 power fist …" -> structured option.
 *  scope: one (this model / the named model), upTo N models, perN (for every N models, `max` of them), any number, all.
 *  stack: "This model can be equipped with up to 4 X" (count = copies on one model). pick: "two different weapons from the following list". */
export function parseWargearOption(text, weapons = [], gear = [], loadout = {}) {
  let t = text.replace(/\s+/g, ' ').replace(/’/g, "'").trim();
  if (!t || /^none$/i.test(t) || /^\*/.test(t)) return null;
  andNames = [...weapons.map((w) => w.name), ...gear].filter((n) => / and |,|['’]/i.test(n)).flatMap((n) => (/s$/.test(n) ? [n, n.slice(0, -1)] : [n]));
  // "can be equipped 1 medi-pack" (a word missing in the export)
  t = t.replace(/can be equipped (\d|one|a|an) /i, 'can be equipped with $1 ');
  const opt = { text: t, scope: 'one', who: '*', replace: [], choices: [] };
  let m;
  // "1 medi-pack [that model's hot-shot lasgun cannot be replaced]"
  t = t.replace(/\[([^\]]*cannot[^\]]*)\]/g, '($1)');
  // each of the weapon's copies on a model by itself, said in three ways
  t = t.replace(/^Each of this model's /i, "Any number of this model's ").replace(/^Each model can have each (.+?) it is equipped with replaced/i, "Any number of this model's $1 can each be replaced");
  const copies = /^Any number of this model's /i.test(t);
  // conditions first: "If this unit contains 12 models, …" / "If the Reiver Sergeant is equipped with 1 bolt carbine, it can be equipped with …"
  if ((m = t.match(/^If this unit contains (\d+)( or (?:fewer|more))? models,\s*/i))) { opt[/fewer/i.test(m[2]) ? 'maxModels' : 'minModels'] = +m[1]; t = t.slice(m[0].length); t = t.charAt(0).toUpperCase() + t.slice(1); }
  if ((m = t.match(/^For each (.+?) (?:this model is|it is|they are|this model) equipped with,/i))) { opt.perItem = m[1].trim(); }
  if ((m = t.match(/^If (?:this model|(?:the|this unit's) ([A-Z][\w -]+?)) is (not )?equipped with (.+?), (?:it|its|they) /i))) {
    if (m[1]) opt.who = m[1].trim();
    if (m[2]) opt.requiresNot = items(m[3]);
    else opt.requires = items(m[3]);
  }
  // "(this model's X cannot be replaced)" / "This model's X cannot be replaced." are notes, not replacements
  t = t.replace(/\([^)]*cannot be replaced[^)]*\)/gi, '').replace(/[^.•]*cannot be replaced\.?/gi, '').trim();
  // "(a model cannot be equipped with more than one electroscourge)": a note, not a choice
  const uniq = t.match(/cannot be equipped with more than one ([\w -]+?)\)/i);
  if (uniq) opt.unique = [uniq[1].trim()];
  // "(duplicates are not allowed)", "(you cannot select the same option more than once)", "but cannot take
  // duplicates": each choice of this option at most once (not "it cannot take duplicates of this piece of wargear")
  if (/duplicates are not allowed|cannot select the same option more than once|but cannot take duplicates/i.test(t)) opt.distinct = true;
  // "• 1 guardian drone (it cannot take duplicates of this piece of wargear)"
  const single = [...t.matchAll(/(?:\d+|an?) ([\w' -]+?) \(it cannot take duplicates of this piece of wargear\)/gi)].map((x) => x[1].trim());
  if (single.length) opt.unique = single;
  t = t.replace(/\s*\([^)]*cannot be equipped with[^)]*\)/gi, '').trim();
  // "This model can be equipped with 1 havoc launcher or can replace 1 combi-bolter with 1 havoc launcher": the gain is what counts
  t = t.replace(/^(This model can be equipped with [^.]+?) or can replace .*$/i, '$1.');
  if ((m = t.match(/^For every (\d+|\w+) (models?|[A-Z][\w' -]+?) in (?:this|the) unit,? (?:up to )?(\d+|\w+)?/i))) {
    opt.scope = 'perN'; opt.per = Number(m[1]) || WORDS[m[1].toLowerCase()] || 5; opt.max = Number(m[3]) || WORDS[(m[3] ?? '').toLowerCase()] || 1;
    // "For every 5 Inquisitorial Agents": only those models count, not the Gun Servitors
    if (!/^models?$/i.test(m[2])) opt.perOf = m[2].trim();
  } else if (/^(?:Any number of|Each|Every)\b/i.test(t)) opt.scope = 'any'; // "Each Retributor's heavy bolter can be replaced"
  else if (/^All (?:of )?(?:the )?(?:[\w-]+ ){0,3}(?:models|in this unit)/i.test(t)) opt.scope = 'all';
  else if ((m = t.match(/^Up to (\d+|\w+)/i))) { opt.scope = 'upTo'; opt.max = Number(m[1]) || WORDS[m[1].toLowerCase()] || 1; }
  else if ((m = t.match(/^(\d+|one|two|three) /i))) { opt.scope = 'upTo'; opt.max = Number(m[1]) || WORDS[m[1].toLowerCase()]; } // "2 models can each have …"
  else if ((m = t.match(/^(?:This model|The [^.]+?) can be equipped with up to (\d+|\w+)/i))) { opt.scope = 'upTo'; opt.max = Number(m[1]) || WORDS[m[1].toLowerCase()] || 1; opt.stack = true; }
  // "Any number of models can each be equipped with up to two of the following"
  if (opt.scope === 'any' && (m = t.match(/ can (?:each )?be equipped with up to (\d+|\w+) /i))) opt.each = Number(m[1]) || WORDS[m[1].toLowerCase()] || 1;
  // who: "The Intercessor Sergeant's …", "Any number of Initiates can …", "One Incursor can …", "1 Nob model can …", "The Shas'ui can …"
  const whoClean = (w) => (/^models?$/i.test(w) ? '*' : w.replace(/ in this unit$/i, '').replace(/ (?:not )?(?:equipped with|that|who) .*$/i, '').replace(/ models?$/i, '').trim());
  if (opt.who === '*') {
    if ((m = t.match(/^(?:The|An?|Each|Every) ([A-Z](?:[\w -]|'(?=[a-rt-z]))+?)(?:'s|(?<=s)'(?= )| can)/))) opt.who = whoClean(m[1]);
    else if ((m = t.match(/^(?:Any number of|Up to \w+|One|1|All(?: of the)?) ([A-Z](?:[\w -]|'(?=[a-rt-z]))+?)(?: models?)?(?:'s| can)/))) opt.who = whoClean(m[1]);
    else if ((m = t.match(/^For every \w+ (?:models?|[A-Z][\w' -]+?) in this unit,? (?:up to \w+ )?(?:1 |one )?([A-Z](?:[\w -]|'(?=[a-rt-z]))+?)(?: models?)?(?:'s|(?<=s)'(?= )| equipped| can)/))) opt.who = whoClean(m[1]);
  }
  // "For every 5 Inquisitorial Agents in this unit, it can be equipped with …": one of the counted models carries it
  if (opt.who === '*' && (m = t.match(/^For every \w+ ([A-Z][\w' -]+?) in (?:this|the) unit/))) opt.who = whoClean(m[1]);
  // what is replaced: "have their X replaced", "X's Y can be replaced", "can replace its X with …"
  let choiceBody = null;
  // "can each replace one of their macro-scalpels with …" (Talos) as well as "can replace its X with …"
  if ((m = t.match(/can (?:each )?replace (?:its|their|one of (?:its|their)) (.+?) with (.+)$/i))) { givesUp(opt, m[1]); choiceBody = m[2]; }
  else if ((m = t.match(/have (?:their|its) (.+?) (?:can be )?replaced/i)) || (m = t.match(/(?:'s|s'|their|its) (.+?) (?:can )?(?:each )?(?:be )?replaced/i))) givesUp(opt, m[1]);
  if (choiceBody === null) {
    // the choices follow the LAST "replaced (with)" / "equipped with"
    const low = t.toLowerCase();
    const idx = Math.max(low.lastIndexOf('replaced'), low.lastIndexOf('equipped with'));
    const after = idx >= 0 ? t.slice(idx).match(/(?:replaced(?: with)?|equipped with)(?: (?:one|1) of the following)?:?\s*(.+)$/i) : null;
    choiceBody = after ? after[1] : null;
  }
  if (choiceBody !== null) {
    const listed = /\b(?:one|1) of the following\b/i.test(t);
    // "replaced with 1 shuriken pistol and one of the following: • 1 diresword • 1 power glaive": the pistol goes with either
    const withAll = /^(.+?) and (?:one|1) of the following:?\s*(?=•)/i.exec(choiceBody);
    if (withAll) choiceBody = choiceBody.slice(withAll[0].length);
    // "one of the following options (you cannot select the same option more than once):• …": the words before the
    // first item are not a choice (they gave Raptors an "Options" choice)
    choiceBody = choiceBody.replace(/^(?:(?:one|1) of the following\s*)?(?:options?\b\s*)?(?:\([^)]*\)\s*)?:?\s*/i, '');
    if (choiceBody.includes('•')) opt.choices = choiceBody.split('•').map((x) => x.trim()).filter(Boolean).map(items);
    // "one of the following: 1 Boltgun and 1 Storm Shield, 1 Power Weapon and 1 Storm Shield" (no bullets)
    else if (listed) opt.choices = keepAnd(choiceBody.split(/\.\s/)[0]).split(/,\s*(?:or\s+)?|\s+or\s+/).map(items);
    else opt.choices = [items(choiceBody.split(/\.\s/)[0])];
    if (withAll) opt.choices = opt.choices.map((c) => [...items(withAll[1]), ...c]);
    // "have their combi-bolter replaced with 1 combi-weapon, or can be equipped with one of the following: • 1 flamer":
    // what is added leaves the combi-bolter
    const swap = /replaced with ([^•]+?), or can be equipped with /i.exec(t);
    if (swap) opt.choices = [...opt.choices.map((c) => [...opt.replace, ...c]), items(swap[1])];
  }
  opt.choices = opt.choices.filter((c) => c.length);
  // "1 model equipped with a Y can be equipped with Z" mentions Y as a requirement, not a replacement
  if (!opt.requires && !opt.requiresNot && (m = t.match(/(?:^|that is )(not )?equipped with (?:a |an |1 )?(.+?) can (?:be equipped with|have)/i)) && !opt.replace.length) {
    if (m[1]) opt.requiresNot = items(m[2]);
    else opt.requires = items(m[2]);
  }
  if (!opt.choices.length) return null;
  const canon = (arr) => arr.map((x) => canonWeapon(x, weapons));
  // "its excruciator cannons can be replaced with 2 …": a plural carried twice goes as a pair
  const rawReplace = opt.replace;
  opt.replace = canon(opt.replace);
  if (opt.replace.length === 1 && /s$/i.test(rawReplace[0]) && !/s$/i.test(opt.replace[0]) && opt.choices.length && opt.choices.every((c) => c.length === 2 && c[0] === c[1])) opt.replace = [opt.replace[0], opt.replace[0]];
  if (copies) { const n = Math.max(...Object.values(loadout).map((l) => canon(l).filter((x) => x === opt.replace[0]).length)); if (n > 1) opt.each = n; }
  if (opt.or) opt.or = opt.or.map(canon);
  if (opt.unique) opt.unique = canon(opt.unique);
  opt.choices = opt.choices.map(canon);
  if (opt.requires) opt.requires = canon(opt.requires);
  if (opt.requiresNot) opt.requiresNot = canon(opt.requiresNot);
  if (opt.perItem) opt.perItem = canonWeapon(opt.perItem, weapons);
  return opt;
}

/** The options of one line of the card. "If this unit contains 9 or fewer models: • Up to 2 models can each have … • Up to 2
 *  models can …" holds a sentence per bullet, each an option of its own; `extra` are the ones that go to the end of the list,
 *  because saved armies name an option by its number: the sentence the line has always stood for keeps it. */
export function parseWargearLine(text, weapons = [], gear = [], loadout = {}) {
  const whole = parseWargearOption(text, weapons, gear, loadout);
  const m = /^((?:If this unit contains|For every) [^:•]+):\s*•\s*(.+)$/i.exec(text.replace(/\s+/g, ' ').trim());
  const lines = m ? m[2].split('•').map((x) => x.trim()).filter(Boolean) : [];
  if (lines.length < 2 || !lines.every((x) => /\bcan\b/i.test(x))) return { own: whole, extra: [] };
  const all = lines.map((x) => parseWargearOption(`${m[1]}, ${x.charAt(0).toLowerCase()}${x.slice(1)}`, weapons, gear, loadout)).filter(Boolean);
  const own = all.find((o) => o.choices[0]?.[0] === whole?.choices[0]?.[0]) ?? all[0];
  return { own, extra: all.filter((o) => o !== own) };
}

/** Items the export only names (T'au drones, data/gear.json): every datasheet that can take one gets its rule, and the
 *  weapon it carries goes with the item wherever the item is given. An item can be the weapon itself. */
function addGear(faction, gear) {
  const same = (a, b) => wkey(a).replace(/s$/, '') === wkey(b);
  for (const d of faction.datasheets) {
    const lists = [...Object.values(d.loadout), ...(d.wargearOptions ?? []).flatMap((o) => o.choices)];
    for (const [item, g] of Object.entries(gear)) {
      const givers = lists.filter((l) => l.some((x) => same(x, item)));
      if (!givers.length) continue;
      if (g.text && !d.abilities.some((a) => same(a.name, item))) d.abilities.push({ name: item, type: 'Wargear', text: g.text, ...(g.mods ? { mods: g.mods } : {}) });
      if (g.weapon?.profiles && !d.weapons.some((w) => w.name === g.weapon.name)) d.weapons.push(g.weapon);
      for (const l of givers) l.splice(0, l.length, ...l.flatMap((x) => (same(x, item) ? [...new Set([item, ...(g.weapon ? [g.weapon.name] : [])])] : [x])));
    }
  }
}

function parsePoints(rows) {
  // Keep the first price tier ("YOUR UNIT COSTS" / "YOUR 1ST TO 3RD UNITS COST"), drop duplicates.
  let tiers = [], cur = null;
  const wargear = [], own = tiers, ally = [];
  for (const r of rows) {
    const desc = htmlToText(r.description ?? '').replace(/^\+\s*/, '+ ');
    if (/^assigned agent$/i.test(desc)) { tiers = ally; continue; } // Imperial Agents: their price as allies of another army
    if (r.cost && /^(per |\+ )/i.test(desc)) { wargear.push({ name: desc.replace(/^(per |\+ )\s*(\d+\s+)?/i, '').trim(), pts: +r.cost }); continue; }
    if (!r.cost) { cur = { label: r.description, options: [] }; tiers.push(cur); continue; }
    if (!cur) { cur = { label: 'YOUR UNIT COSTS', options: [] }; tiers.push(cur); }
    // "1 Sword Brother, 4 Neophytes, 5 Initiates" -> 10 models; "10 models" -> 10
    const parts = [...String(r.description).matchAll(/(\d+)\s+[A-Za-z]/g)].map((m) => +m[1]);
    const models = parts.length ? parts.reduce((a, b) => a + b, 0) : num(r.description) ?? 1;
    if (!cur.options.some((o) => o.models === models)) cur.options.push({ models, pts: +r.cost });
  }
  const uniq = [];
  for (const t of own.filter((x) => x.options.length)) if (!uniq.some((u) => u.label === t.label && JSON.stringify(u.options) === JSON.stringify(t.options))) uniq.push(t);
  // headers that name the models ("1 Voidscarred Felarch, 4 Corsair Voidscarred" / "0 Broadside Shas’ui") are
  // unit sizes, not price tiers: merge consecutive dsHeaderComp entries into one tier, keeping later tiers (e.g. YOUR 3RD+ UNIT COSTS)
  const merged = [];
  for (const t of uniq) {
    if (/dsHeaderComp/.test(t.label ?? '') && merged.length && /dsHeaderComp/.test(merged[merged.length - 1].label ?? '')) {
      for (const o of t.options) if (!merged[merged.length - 1].options.some((x) => x.models === o.models)) merged[merged.length - 1].options.push(o);
    } else {
      merged.push({ ...t, options: [...t.options] });
    }
  }
  for (const t of merged) if (/dsHeaderComp/.test(t.label ?? '')) t.label = '';
  const wg = [];
  for (const w of wargear) if (!wg.some((x) => x.name.toLowerCase() === w.name.toLowerCase())) wg.push(w);
  return { tiers: merged, ally: ally.filter((t) => t.options.length), wargear: wg };
}

// ---------- points updates (Munitorum Field Manual), data/points/*.txt ----------
// "FACTION | Datasheet | 5=115/125,10=210/220" — models=cost on the first price tier / the later tier ("YOUR 3RD + UNIT
// COSTS"); "t2:" only the later tier; "=95" or "=95/105" for a unit with one size; "enh:Name" for an enhancement.
// A fourth column: "from:4" the later price starts at the 4th copy ("from:0" one price for every copy); "comp:…".
// "FACTION | det:Detachment | 2DP | Purge the Foe, Take and Hold": a detachment's cost and Force Dispositions.
// "FACTION | Datasheet | wg:Multi-melta=10": the points of a costed piece of wargear (added if new).
const POINTS_DIR = path.join(path.dirname(OVERRIDES), 'points');
const pointsLines = fs.existsSync(POINTS_DIR)
  ? fs.readdirSync(POINTS_DIR).filter((f) => f.endsWith('.txt')).sort().flatMap((f) => fs.readFileSync(path.join(POINTS_DIR, f), 'utf8').split('\n'))
    .map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split('|').map((x) => x.trim()))
  : [];
const pointsMisses = [];
function applyPointsUpdates(faction, fid) {
  for (const [fac, name, spec0, extra] of pointsLines) {
    if (fac !== fid) continue;
    let spec = spec0, only = null;
    const replaceSizes = spec.startsWith('!');
    if (replaceSizes) spec = spec.slice(1);
    const m0 = /^t([12]):/.exec(spec);
    if (m0) { only = Number(m0[1]); spec = spec.slice(m0[0].length); }
    const vals = (v) => v.split('/').map((x) => (x.trim() === '' ? undefined : Number(x)));
    if (name.startsWith('det:')) {
      const D = faction.detachments.find((x) => normName(x.name) === normName(name.slice(4)));
      if (!D) { pointsMisses.push(`${fid} ${name}: no such detachment`); continue; }
      D.dp = Number(spec.replace(/DP$/i, ''));
      if (extra) D.forceDisposition = extra;
      continue;
    }
    if (name.startsWith('enh:')) {
      const e = faction.detachments.flatMap((d) => d.enhancements).filter((x) => normName(x.name) === normName(name.slice(4)));
      if (!e.length) pointsMisses.push(`${fid} ${name}`);
      for (const x of e) x.pts = vals(spec.replace(/^=/, ''))[0];
      continue;
    }
    const d = faction.datasheets.find((x) => normName(x.name) === normName(name));
    if (!d || !d.points?.length) { pointsMisses.push(`${fid} ${name}: no such datasheet`); continue; }
    if (spec.startsWith('wg:')) {
      const [wn, wp] = spec.slice(3).split('=');
      d.wargearCosts ??= [];
      const c = d.wargearCosts.find((x) => normName(x.name) === normName(wn));
      if (c) c.pts = Number(wp); else d.wargearCosts.push({ name: wn.trim(), pts: Number(wp) });
      continue;
    }
    // "from:4": the later price tier starts at the 4th copy; "from:0": one price for every copy
    const fm = /(?:^|;)\s*from:(\d+)/.exec(extra ?? '');
    const ord = (n) => `${n}${n % 10 === 1 && n !== 11 ? 'ST' : n % 10 === 2 && n !== 12 ? 'ND' : n % 10 === 3 && n !== 13 ? 'RD' : 'TH'}`;
    if (fm) {
      const n = Number(fm[1]);
      if (n === 0) { d.points = d.points.slice(0, 1); d.points[0].label = 'YOUR UNIT COSTS'; delete d.dupTax; }
      else if (d.dupTax) d.dupTax = { ...d.dupTax, from: n };
      else {
        if (!d.points[1]) d.points[1] = { label: '', options: d.points[0].options.map((o) => ({ ...o })) };
        d.points[0].label = n === 2 ? 'YOUR 1ST UNIT COSTS' : `YOUR 1ST TO ${ord(n - 1)} UNITS COST`;
        d.points[1].label = `YOUR ${ord(n)} + UNIT COSTS`;
      }
    }
    const pairs = spec.startsWith('=') ? [[null, vals(spec.slice(1))]] : spec.split(',').map((x) => { const [m, v] = x.split('='); return [Number(m), vals(v)]; });
    // "!4=180/190,5=225/235": the unit now comes in these sizes (the later tier stays a flat extra on a pack's unit)
    if (replaceSizes) {
      d.points = d.points.slice(0, 1);
      d.points[0].options = pairs.filter(([m, v]) => m !== null && v[0] !== undefined).map(([m, v]) => ({ models: m, pts: v[0] }));
      if (d.dupTax && pairs[0]?.[1][1] !== undefined) d.dupTax = { ...d.dupTax, pts: pairs[0][1][1] - pairs[0][1][0] };
      if (!d.dupTax && pairs.some(([, v]) => v[1] !== undefined)) d.points.push({ label: 'YOUR 3RD + UNIT COSTS', options: pairs.filter(([m, v]) => m !== null && v[1] !== undefined).map(([m, v]) => ({ models: m, pts: v[1] })) });
      if (fm && d.points[1]) { const n = Number(fm[1]); d.points[0].label = n === 2 ? 'YOUR 1ST UNIT COSTS' : `YOUR 1ST TO ${ord(n - 1)} UNITS COST`; d.points[1].label = `YOUR ${ord(n)} + UNIT COSTS`; }
    }
    // "comp:Custodian Guard=4-5": how many of that model the unit has
    const cm = /(?:^|;)\s*comp:(.+)=(\d+)-(\d+)\s*$/.exec(extra ?? '');
    if (cm) {
      const c = d.composition.find((x) => normName(x.name ?? '') === normName(cm[1]));
      if (c) { c.min = +cm[2]; c.max = +cm[3]; c.text = `${c.min}-${c.max} ${c.name}`; } else pointsMisses.push(`${fid} ${name}: no model ${cm[1]}`);
    }
    if (replaceSizes) continue;
    const setTier = (ti, models, pts) => {
      const tier = d.points[ti];
      if (!tier) return false;
      const opts = models === null ? tier.options : tier.options.filter((o) => o.models === models);
      if (!opts.length || (models === null && new Set(tier.options.map((o) => o.models)).size > 1)) return false;
      for (const o of opts) o.pts = pts;
      return true;
    };
    for (const [models, v] of pairs) {
      const t1 = only === 2 ? undefined : v[0], t2 = only === 2 ? v[0] : v[1];
      if (t1 !== undefined && !setTier(0, models, t1)) pointsMisses.push(`${fid} ${name}: no ${models ?? 'single'}-model option`);
      if (t2 === undefined) continue;
      if (d.points.length > 1) { if (!setTier(1, models, t2)) pointsMisses.push(`${fid} ${name}: no later-tier ${models ?? 'single'}-model option`); }
      else if (d.dupTax) {
        // a pack's unit: one price list plus a flat extra for later copies
        const base = (models === null ? d.points[0].options[0] : d.points[0].options.find((o) => o.models === models))?.pts;
        if (base !== undefined) d.dupTax = { ...d.dupTax, pts: t2 - base };
      } else pointsMisses.push(`${fid} ${name}: no later price tier`);
    }
  }
}

const META = JSON.parse(fs.readFileSync(path.join(path.dirname(OVERRIDES), 'factions-meta.json'), 'utf8'));

/** Which sub-faction (e.g. Chapter) a detachment belongs to: an explicit entry in factions-meta.json,
 *  else the sub-faction keyword its rules / enhancements / stratagems name most often. */
function detachmentSubfaction(sub, d) {
  if (!sub) return undefined;
  if (d.name in (sub.detachments ?? {})) return sub.detachments[d.name] || undefined;
  const txt = JSON.stringify([d.rules, d.enhancements, d.stratagems]).toUpperCase();
  let best, n = 0;
  for (const o of sub.options) {
    const c = txt.split(o.keyword).length - 1;
    if (c > n) { best = o.keyword; n = c; }
  }
  return best;
}

/** Units another army's book now holds, listed again for one of this army's sub-factions. */
const BORROW = {
  // (the Deathwatch keep their own faction pack in 11th edition: nothing borrowed from Imperial Agents any more)
};

function build() {
  const t = Object.fromEntries(FILES.map((f) => [f, readCsv(f)]));
  const lastUpdate = t.Last_update[0]?.last_update ?? '';
  const abilityById = new Map(t.Abilities.map((a) => [a.id, a]));
  const sourceById = new Map(t.Source.map((s) => [s.id, s]));
  const excludeRe = (META.excludeSources?.patterns ?? []).map((p) => new RegExp(p, 'i'));
  const keepEd = META.excludeSources?.keepEditions;
  const keepIds = META.excludeSources?.keepSources?.ids ?? [];
  const excludedSource = (id) => {
    if (keepIds.includes(id)) return false;
    const s = sourceById.get(id);
    if (!s) return !!keepEd; // no source at all: not a published 11th edition datasheet
    if (excludeRe.some((r) => r.test(s.name))) return true;
    return !!keepEd && !keepEd.includes(String(s.edition));
  };
  let dropped = 0;
  const datasheetById = new Map(t.Datasheets.map((d) => [d.id, d]));
  const by = {
    models: groupBy(t.Datasheets_models, 'datasheet_id'),
    wargear: groupBy(t.Datasheets_wargear, 'datasheet_id'),
    abilities: groupBy(t.Datasheets_abilities, 'datasheet_id'),
    keywords: groupBy(t.Datasheets_keywords, 'datasheet_id'),
    comp: groupBy(t.Datasheets_unit_composition, 'datasheet_id'),
    cost: groupBy(t.Datasheets_models_cost, 'datasheet_id'),
    options: groupBy(t.Datasheets_options, 'datasheet_id'),
    leader: groupBy(t.Datasheets_leader, 'leader_id'),
    dsStrat: groupBy(t.Datasheets_stratagems, 'datasheet_id'),
    dsEnh: groupBy(t.Datasheets_enhancements, 'datasheet_id'),
  };

  fs.mkdirSync(path.join(OUT, 'factions'), { recursive: true });
  const index = { source: 'Wahapedia 40k 11th edition data export', sourceUrl: BASE_URL, lastUpdate, factions: [] };

  for (const f of t.Factions) {
    // 11th edition moved some sub-faction units to another army's book (the Deathwatch went to Imperial Agents):
    // they come back here, for that sub-faction
    const borrow = BORROW[f.id] ?? [];
    const borrowed = new Map();
    for (const br of borrow) {
      for (const d of t.Datasheets) {
        if (d.faction_id !== br.from || d.virtual === 'true' || excludedSource(d.source_id)) continue;
        // only what this army's own books don't have (its own Watch Master, Corvus Blackstar … come first)
        if (t.Datasheets.some((x) => x.faction_id === f.id && x.name === d.name && x.virtual !== 'true' && !excludedSource(x.source_id))) continue;
        if ((by.keywords.get(d.id) ?? []).some((k) => k.keyword.toUpperCase() === br.keyword)) borrowed.set(d.id, br);
      }
    }
    // a unit the Munitorum Field Manual prices is in the game, whichever page its datasheet is on (Forge World …)
    const priced = new Set(pointsLines.filter(([fac]) => fac === f.id).map(([, n]) => normName(n)));
    const inGame = (d) => !excludedSource(d.source_id) || priced.has(normName(d.name));
    const sheets = [...t.Datasheets.filter((d) => d.faction_id === f.id && d.virtual !== 'true' && inGame(d)), ...t.Datasheets.filter((d) => borrowed.has(d.id))];
    const datasheets = sheets.map((d) => {
      const kw = by.keywords.get(d.id) ?? [];
      const weapons = [];
      for (const w of (by.wargear.get(d.id) ?? []).filter((x) => x.name)) { // a row without a name is only the table's heading
        const { base, profile } = splitWeaponName(w.name);
        let weapon = weapons.find((x) => x.name.toLowerCase().replace(/’/g, "'") === base.toLowerCase().replace(/’/g, "'"));
        if (!weapon) { weapon = { name: base, profiles: [] }; weapons.push(weapon); }
        weapon.profiles.push({
          name: profile ?? base,
          range: w.range === 'Melee' ? 'Melee' : num(w.range),
          A: w.A, skill: plus(w.BS_WS), S: num(w.S), AP: num(w.AP) ?? 0, D: w.D,
          // "Hunter profiles can only target units with the specified keywords": MONSTER/VEHICLE on every card that has one, which the export leaves out
          abilities: [...(w.description ? w.description.split(/\s*,\s*/).map((s) => s.trim().toLowerCase()).filter(Boolean) : []), ...(/^hunter$/i.test(profile ?? '') ? ['hunter: monster/vehicle'] : [])],
        });
      }
      const abilities = (by.abilities.get(d.id) ?? []).map((a) => {
        const ref = abilityById.get(a.ability_id);
        return {
          name: a.name || ref?.name || '',
          type: a.type,
          param: a.parameter || undefined,
          model: a.model || undefined,
          text: htmlToText(a.description || ref?.description || ''),
        };
      }).filter((a) => a.name);
      const gearNames = abilities.filter((a) => /wargear/i.test(a.type)).map((a) => a.name);
      const loadout = parseLoadout(d.loadout, weapons);
      return {
        id: d.id,
        name: d.name,
        role: d.role,
        keywords: kw.filter((k) => k.is_faction_keyword !== 'true').map((k) => k.keyword.toUpperCase()),
        factionKeywords: kw.filter((k) => k.is_faction_keyword === 'true').map((k) => k.keyword.toUpperCase()),
        models: (by.models.get(d.id) ?? []).map((m) => ({
          name: m.name, M: m.M === '-' ? null : num(m.M), T: num(m.T), Sv: plus(m.Sv), InSv: plus(m.inv_sv),
          W: num(m.W), Ld: plus(m.Ld), OC: m.OC === '-' ? null : num(m.OC), base: parseBase(m.base_size),
        })),
        composition: parseComposition(by.comp.get(d.id) ?? []),
        loadout,
        loadoutText: htmlToText(d.loadout),
        options: (by.options.get(d.id) ?? []).map((o) => htmlToText(o.description)).filter(Boolean),
        wargearOptions: (() => { const l = (by.options.get(d.id) ?? []).map((o) => parseWargearLine(htmlToText(o.description).replace(/\n/g, ' '), weapons, gearNames, loadout)); return [...l.map((x) => x.own).filter(Boolean), ...l.flatMap((x) => x.extra)]; })(),
        weapons,
        abilities,
        leads: (by.leader.get(d.id) ?? []).map((l) => datasheetById.get(l.attached_id)?.name).filter(Boolean),
        isSupport: d.is_support === 'true',
        transport: htmlToText(d.transport) || undefined,
        damaged: d.damaged_w ? { w: d.damaged_w, text: htmlToText(d.damaged_description) } : undefined,
        ...(() => { const pp = parsePoints(by.cost.get(d.id) ?? []); return { points: pp.tiers, ...(pp.ally.length ? { allyPoints: pp.ally } : {}), wargearCosts: pp.wargear.map((w) => ({ ...w, name: exactWeapon(w.name, weapons) ?? capital(w.name) })) }; })(),
        link: d.link,
      };
    }).filter((d) => d.models.length && d.points.length);

    dropped += t.Datasheets.filter((d) => d.faction_id === f.id && d.virtual !== 'true' && !inGame(d)).length;
    const detachments = t.Detachments.filter((x) => x.faction_id === f.id && (x.force_disposition || !META.excludeDetachmentsWithoutForceDisposition)).map((x) => ({
      id: x.id,
      name: x.name,
      dp: num(x.dp) ?? 1,
      forceDisposition: x.force_disposition || null,
      rules: t.Detachment_abilities.filter((a) => a.detachment_id === x.id).map((a) => ({ name: a.name, text: htmlToText(a.description) })),
      enhancements: t.Enhancements.filter((e) => e.detachment_id === x.id).map((e) => ({
        id: e.id, name: e.name, pts: num(e.cost) ?? 0, upgrade: e.upgrade === 'true', text: htmlToText(e.description),
      })),
      stratagems: t.Stratagems.filter((s) => s.detachment_id === x.id).map((s) => ({
        id: s.id, name: s.name, cp: num(s.cp_cost) ?? 1, type: s.type, turn: s.turn, phase: s.phase, text: htmlToText(s.description),
      })),
    }));

    // The export duplicates this ADEPTUS ASTARTES-only rule for factions without Space Marine units.
    const armyRules = t.Abilities.filter((a) => a.faction_id === f.id && (a.name !== 'Combat Doctrines' || f.id === 'SM'))
      .map((a) => ({ name: a.name, text: htmlToText(a.description) }));

    for (const d of datasheets) {
      const br = borrowed.get(d.id);
      if (!br) continue;
      d.factionKeywords = [...new Set([...br.factionKeywords, br.keyword])];
      d.borrowedFrom = br.from;
    }
    const sub = META.subfactions[f.id];
    if (sub) {
      const keys = sub.options.map((o) => o.keyword);
      for (const d of datasheets) { const k = d.factionKeywords.find((x) => keys.includes(x)); if (k) d.subfaction = k; }
      for (const d of detachments) { const k = detachmentSubfaction(sub, d); if (k) d.subfaction = k; }
    }
    let faction = { id: f.id, name: f.name, link: f.link, lastUpdate, armyRules, detachments, datasheets, ...(sub ? { subfactions: { label: sub.label, options: sub.options } } : {}) };
    const ovPath = path.join(OVERRIDES, `${f.id}.json`);
    if (fs.existsSync(ovPath)) {
      faction = applyPatch(faction, JSON.parse(fs.readFileSync(ovPath, 'utf8')));
      console.log(`applied overrides for ${f.id}`);
    }
    // a newer book as a ListForge pack replaces the Wahapedia datasheets / rules / detachments (data/packs)
    const pf = process.env.SKIP_PACKS ? '' : packFile(path.join(ROOT, 'data/packs'), f.id); // SKIP_PACKS=1: Wahapedia only
    if (fs.existsSync(pf)) {
      const waha = faction;
      faction = factionFromPack(pf, faction, sub);
      // units the book leaves out but the points list prices (Valerian): kept from the Wahapedia data
      for (const d of waha.datasheets) {
        if (!pointsLines.some(([fac, n]) => fac === f.id && normName(n) === normName(d.name)) || faction.datasheets.some((x) => normName(x.name) === normName(d.name))) continue;
        // its army rule is the book's (Combat Doctrines, not the old Oath of Moment), spelled as the book spells it
        const rules = new Set(faction.datasheets.flatMap((x) => x.abilities.filter((a) => a.type === 'Faction').map((a) => a.name)));
        const own = d.abilities.map((a) => ({ ...a, name: a.name.replace(/’/g, "'") })).filter((a) => a.type !== 'Faction' || rules.has(a.name));
        const common = [...rules].find((r) => faction.datasheets.filter((x) => x.abilities.some((a) => a.name === r)).length > faction.datasheets.length / 2);
        if (common && d.abilities.some((a) => a.type === 'Faction') && !own.some((a) => a.name === common)) own.push(faction.datasheets.flatMap((x) => x.abilities).find((a) => a.name === common));
        faction.datasheets.push({ ...d, abilities: own });
      }
      // what a unit carries and what its weapons do comes from the card as it is printed now (Wahapedia's export, newer
      // than the pack); the pack gives its abilities, keywords and points
      for (const d of faction.datasheets) {
        // two books can hold a unit of one name (the Space Wolves' Venerable Dreadnought, the Black Templars' Impulsor)
        const own = (x) => x.subfaction === d.subfaction && [x.name, `${x.subfaction} ${x.name}`].some((n) => normName(n) === normName(d.name));
        const w = waha.datasheets.find(own) ?? waha.datasheets.find((x) => normName(x.name) === normName(d.name));
        if (!w) { console.log(`no card for ${f.id} ${d.name}: the pack's wargear stays`); continue; }
        const items = new Set([...Object.values(w.loadout).flat(), ...w.wargearOptions.flatMap((o) => o.choices.flat())].map(normName));
        const lost = d.weapons.filter((x) => items.has(normName(x.name)) && !w.weapons.some((y) => normName(y.name) === normName(x.name))); // named on the card, missing in the export's weapon table
        for (const k of ['models', 'composition', 'loadout', 'loadoutText', 'options', 'wargearOptions', 'weapons', 'wargearCosts']) d[k] = w[k];
        d.weapons = [...d.weapons, ...lost];
        if (normName(w.name) !== normName(d.name)) d.replaces = w.name;
        const bare = (a) => normName(a.name.replace(/\s*\([^)]*\)$/, '')); // "Haywire Mine (Once per battle, per unit)"
        const twin = (a, list) => list.find((x) => bare(x) === bare(a));
        const gear = w.abilities.filter((a) => a.type === 'Wargear');
        d.abilities = d.abilities.filter((a) => a.type !== 'Wargear' || twin(a, gear) || items.has(bare(a))).map((a) => ({ ...a, ...twin(a, gear) }));
        for (const a of gear) if (!twin(a, d.abilities)) d.abilities.push(a);
      }
      console.log(`built ${f.id} from ${faction.source.pack} (revision ${faction.source.revision})`);
    }
    addGear(faction, GEAR[f.id] ?? {});
    applyPointsUpdates(faction, f.id);
    // Leader lists: only units that are in the game (Legends and removed datasheets drop out)
    const present = new Set(faction.datasheets.map((d) => d.name));
    for (const d of faction.datasheets) d.leads = [...new Set(d.leads ?? [])].filter((n) => present.has(n));
    // hand corrections made after the import, kept as a patch so a rebuild gives the same file
    const fin = finalPatch(`${f.id}.json`);
    if (fin) faction = applyPatch(faction, fin);
    // published errata (data/errata/*.json, { "<ID>": patch }, read in name order): applied last, so they reach the
    // pack-built datasheets too and win over every earlier step
    for (const e of erratas) if (e[f.id]) faction = applyPatch(faction, e[f.id]);
    // an Enhancement that opens other squads to its bearer prints them ("LEADER: REPENTIA SQUAD")
    for (const D of faction.detachments) for (const e of D.enhancements) {
      const row = t.Enhancements.find((x) => x.faction_id === f.id && x.support_leader && normName(x.name) === normName(e.name));
      const names = row ? htmlToText(row.support_leader).replace(/^\w+:/, '').split(',').map((n) => faction.datasheets.find((x) => normName(x.name) === normName(n))?.name).filter(Boolean) : [];
      if (!names.length) continue;
      e.leads = names;
      if (!/can be attached to/.test(e.text)) e.text += `\n${/^\w+/.exec(htmlToText(row.support_leader))[0]}: ${names.join(', ')}.`;
    }
    for (const d of faction.datasheets) {
      d.only = keywordsOfSome(by.keywords.get(d.id) ?? [], d);
      const were = named(OPTIONS_WERE[f.id], d.name);
      if (were) d.optionsWere = were;
    }
    // unique tags (data/detachment-unique.json, else the line in the detachment's own rule): two with the same tag cannot be taken together
    for (const d of faction.detachments) {
      const tag = named(UNIQUE[f.id], d.name) ?? d.rules.map((r) => /This detachment has the ([A-Z' -]+) tag/.exec(r.text)?.[1]).find(Boolean);
      if (tag) d.unique = tag;
    }
    delete faction._comment; // the note of a patch file
    // written the way the file in public/data already is (indented or on one line), so a rebuild changes no layout
    const prev = path.join(ROOT, 'public/data/factions', `${f.id}.json`);
    const indented = fs.existsSync(prev) ? /^\{\r?\n/.test(fs.readFileSync(prev, 'utf8')) : true;
    const endNl = fs.existsSync(prev) && /\n$/.test(fs.readFileSync(prev, 'utf8')) ? '\n' : '';
    fs.writeFileSync(path.join(OUT, 'factions', `${f.id}.json`), (indented ? JSON.stringify(faction, null, 2) : JSON.stringify(faction)) + endNl);
    const group = Object.entries(META.groups).find(([, ids]) => ids.includes(f.id))?.[0] ?? 'Other';
    index.factions.push({ id: f.id, name: f.name, group, datasheets: faction.datasheets.length, detachments: faction.detachments.length, ...(sub ? { subfactions: sub.options.map((o) => o.name) } : {}) });
  }
  index.factions.sort((a, b) => a.name.localeCompare(b.name));
  const finIndex = finalPatch('index.json');
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(finIndex ? applyPatch(index, finIndex) : index, null, 1));
  if (pointsMisses.length) console.log(`points updates not applied (${pointsMisses.length}):\n  ${pointsMisses.join('\n  ')}`);
  console.log(`built ${index.factions.length} factions (data ${lastUpdate}); left out ${dropped} non-11th-edition (Legends / Forge World / old index) datasheets`);
}

// run as a script (not when another script imports parseWargearOption to test it)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--fetch')) await fetchAll();
  build();
}
