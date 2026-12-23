// What a card prints can be carried: every size of every datasheet builds its number of models, every choice of every
// wargear option can be taken and lands on the models, every printed weapon is on some model, and so is the item that a
// wargear ability comes with.
import { expect, it } from 'vitest';
import fs from 'node:fs';
import { addonLines, allegiance, buildUnits, GODS, loadoutLines, optPerItem, optRequires, optRequiresNot, wargearMax, wargearProblems, wkey } from './army';
import { load } from './testGame';
import type { ArmyUnitEntry, DatasheetData, FactionData, WargearOption, WargearPick } from './types';

const KNOWN = [
  'DRU Wracks #2', // only for an Acothyst that took the squad's gun: the builder gives the gun to a Wrack (#1 gives the power weapon)
  'SM Thunderhawk Gunship #0', // swaps cluster bombs that no loadout has
  'SM Desolation Squad #1', // the Sergeant's launcher after the whole squad's swap: #0 gives the same squad
];
/** Wargear abilities with no item to buy: the whole unit has them. */
const NO_ITEM = ['Aspect Shrine Token', 'Plasmacyte', 'Multispectral Visor', 'The Lion Helm', 'Book of Salvation', 'Thunderhawk Cluster Bombs'];
/** Weapons of the models a Horror splits into. */
const SPLIT = /^(CD|TS) (Pink|Blue) Horrors: nobody carries (coruscating )?(blue|yellow) (flames|claws)$/i;

type Extra = Partial<ArmyUnitEntry>;

function audit(fac: FactionData, d: DatasheetData): string[] {
  const id = `${fac.id} ${d.name}`, out: string[] = [];
  const options = d.wargearOptions ?? [];
  const sizes = d.points[0]?.options.map((o) => o.models) ?? [1];
  const seen = new Set<string>(), itemOf = new Map<string, string | undefined>();
  const entry = (models: number, wargear: WargearPick[], x: Extra): ArmyUnitEntry => ({ uid: 'x', datasheet: d.name, models, pts: 0, wargear, ...x });
  /** the built models' items, counted */
  const build = (e: ArmyUnitEntry) => {
    const units = buildUnits({ name: 'x', factionId: fac.id, battleSize: 'strike', detachments: [], units: [e] }, fac, 0), models = units.flatMap((u) => u.models);
    for (const a of units.flatMap((u) => u.abilities)) if (/wargear/i.test(a.type)) itemOf.set(a.name, a.item);
    const n = new Map<string, number>();
    for (const x of models.flatMap((m) => [...m.weapons.map((w) => w.name), ...(m.gear ?? [])].map(wkey))) { n.set(x, (n.get(x) ?? 0) + 1); seen.add(x); }
    return { models: models.length, n };
  };
  const kinds = (n: number): Extra[] => [{}, ...loadoutLines(d, n).map((l) => ({ comp: { [l.name]: l.max } })), ...(allegiance(d) ? GODS.map((mark) => ({ mark })) : [])];

  for (const n of sizes) {
    const got = build(entry(n, [], {})).models;
    if (got !== n) out.push(`${id}: ${got} models instead of ${n}`);
    for (const x of [...kinds(n), ...addonLines(d, n).map((a) => ({ addons: [a.name] }))]) build(entry(n, [], x));
  }

  /** the picks that lead to choice `c` of option `i`: alone, or after the options that give what it needs or take away what it forbids */
  const opens = (i: number, o: WargearOption, j: number, c: string[]) => {
    const needs = [...o.replace, ...(o.or ?? []).flat(), ...optRequires(o), optPerItem(o) ?? ''].map(wkey), bars = optRequiresNot(o).map(wkey);
    return i !== j && (c.some((x) => needs.includes(wkey(x))) || options[j].replace.some((x) => bars.includes(wkey(x))));
  };
  const ways = (i: number, choice: number, depth: number): WargearPick[][] => {
    const own = { opt: i, choice, count: 1 };
    const before = depth ? options.flatMap((o, j) => o.choices.flatMap((c, k) => (opens(i, options[i], j, c) ? ways(j, k, depth - 1) : []))) : [];
    return [[own], ...before.map((w) => [...w, own]), ...before.flatMap((a, k) => before.slice(k + 1).filter((b) => b.length === 1 && a.length === 1 && a[0].opt !== b[0].opt).map((b) => [...a, ...b, own]))];
  };
  /** null when these picks are legal and put `gain` on the models, else what is wrong */
  const fault = (o: WargearOption, gain: string[], n: number, x: Extra, picks: WargearPick[]): string | null => {
    const e = entry(n, picks, x), problems = wargearProblems(d, e);
    if (problems.length) return problems.join('; ');
    if (wargearMax(d, o, e, picks) < 1) return 'not offered';
    const now = build(e).n, was = build(entry(n, picks.slice(0, -1), x)).n;
    const miss = gain.filter((y) => (now.get(wkey(y)) ?? 0) <= (was.get(wkey(y)) ?? 0) && !(now.has(wkey(y)) && o.replace.some((r) => wkey(r) === wkey(y))));
    if (miss.length) return `not on the models: ${miss.join(', ')}`;
    const gone = o.replace.filter((r) => !gain.some((y) => wkey(y) === wkey(r)));
    return gone.length && ![...was].some(([y, q]) => (now.get(y) ?? 0) < q) ? `still carried: ${gone.join(', ')}` : null;
  };
  options.forEach((o, i) => {
    for (const [k, c] of o.choices.entries()) {
      let why: string | null = 'no size takes it';
      search: for (const n of [...sizes].reverse()) for (const x of kinds(n)) for (const w of ways(i, k, 2)) {
        const bad = fault(o, c, n, x, w);
        if (!bad) { why = null; break search; }
        if (why === 'no size takes it') why = bad;
      }
      if (why) out.push(`${id} #${i} ${c.join(' + ')}: ${why}`);
    }
    // "Each Retributor's …", "Any number of this model's …": more than once
    const most = Math.max(...sizes);
    if (/^(each|every|all|any number)\b/i.test(o.text) && (most > 1 || /^\S+(?: number)? of this model's/i.test(o.text)) && wargearMax(d, o, entry(most, [], {})) < 2) out.push(`${id} #${i}: only one model can take "${o.text.slice(0, 80)}"`);
  });
  for (const w of d.weapons) if (!seen.has(wkey(w.name))) out.push(`${id}: nobody carries ${w.name}`);
  const weaponRules = new Set(d.weapons.flatMap((w) => w.profiles.flatMap((p) => p.abilities)).map((x) => x.toLowerCase())); // "One shot", "Conversion"
  for (const [name, item] of itemOf) if (!NO_ITEM.includes(name) && !weaponRules.has(name.toLowerCase()) && !(item && seen.has(wkey(item)))) out.push(`${id}: ability ${name} has ${item ? `an item nobody carries, ${item}` : 'no item'}`);
  return out;
}

it('every size, wargear choice, weapon and wargear ability of every card can be put on the table', () => {
  const files = fs.readdirSync('public/data/factions').map((f) => load(f.slice(0, -5)));
  const out = files.flatMap((fac) => fac.datasheets.flatMap((d) => audit(fac, d)));
  expect(out.filter((l) => !SPLIT.test(l) && !KNOWN.some((k) => l.startsWith(`${k} `)))).toEqual([]);
  for (const k of KNOWN) expect(out.some((l) => l.startsWith(`${k} `)), `${k} works now: take it off the list`).toBe(true);
}, 120000);
