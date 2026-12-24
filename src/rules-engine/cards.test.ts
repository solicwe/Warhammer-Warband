// Every stratagem card and every unit filter of the rules data, checked against the datasheets. A misspelled name, a
// list that asks for two datasheets at once or a moment that cannot come makes a rule silently do nothing.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import detachments from '../../data/detachment-rules.json';
import { abilityRule, unitMatches } from './effects';
import { cardSummary, phaseOwners, PHASES, readLimit, readMoments, section, WHERE } from './stratagemCard';
import { DOES, planStratagem, stratRule, stratTargetOk, type StratRule } from './stratagems';
import type { ReactOn } from '../engine/state';
import type { DatasheetData, FactionData, StratagemData, UnitState } from '../engine/types';

const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));
const factions = fs.readdirSync('public/data/factions').map((f) => read(`public/data/factions/${f}`) as FactionData);
const rules = detachments.rules as Record<string, object>;
/** A unit of one datasheet, as far as filters look at it. */
const unitOf = (d: DatasheetData, more: string[] = []) => {
  const keywords = [...d.keywords.map((k) => k.toUpperCase()), ...more];
  return { id: d.name, name: d.name, owner: 0, sources: [d.name], keywords, factionKeywords: d.factionKeywords.map((k) => k.toUpperCase()), abilities: [], enhancements: [], models: [{ name: d.name, source: d.name, dead: false, keywords }] } as unknown as UnitState;
};
/** Every object of a data file with its place in it. */
function* objects(x: unknown, at = ''): Generator<[string, Record<string, unknown>]> {
  if (!x || typeof x !== 'object') return;
  if (!Array.isArray(x)) yield [at, x as Record<string, unknown>];
  for (const [k, v] of Object.entries(x)) yield* objects(v, Array.isArray(x) ? at : `${at} ${k}`);
}
const books = [['detachment', rules], ...['abilities', 'stratagems'].flatMap((d) => fs.readdirSync(`data/${d}`).map((f) => [`${d}/${f}`, read(`data/${d}/${f}`)]))] as [string, object][];
const given = (o: object) => [...objects(o)].flatMap(([, n]) => (Array.isArray(n.addKeywords) ? [{ units: n.units as string[] | undefined, words: n.addKeywords as string[] }] : []));
/** The units of a faction with what a detachment's rule gives them. */
const unitsWith = (f: FactionData, detachment: string) => f.datasheets.map((d) => unitOf(d, given(rules[detachment] ?? {}).filter((g) => unitMatches(unitOf(d), g.units)).flatMap((g) => g.words)));

const cards = factions.flatMap((f) => f.detachments.flatMap((d) => d.stratagems.map((st) => ({ f, d: d.name, st, at: `${f.id} ${d.name}: ${st.name}`, rule: stratRule(st, f.id, d.name) }))));
const momentsOf = (c: (typeof cards)[number]) => [...(c.rule.react ?? []), ...(c.rule.askAt ?? [])] as ReactOn[];

describe('stratagem cards', () => {
  it('the short text of every card says what it does, whole and without debris', () => {
    const short = cards.map((c) => [c.at, cardSummary(c.st)] as const);
    expect(short.filter(([, x]) => x.length < 8 || /[…,:]$|\$\d|: *:|, *,|\( |undefined/.test(x))).toEqual([]);
    const of = (at: string) => short.find(([x]) => x.startsWith(at))?.[1];
    expect(of('SM Gladius Task Force: ARMOUR OF CONTEMPT')).toBe('Attacks against it have −1 AP.');
    expect(of('TAU Mont’ka: FOCUSED FIRE')).toBe('Its attacks: it can only target that enemy unit, and when resolving that attack, +1 AP.');
    expect(of('AC Shield Host: UNLIMITED ENDURANCE') ?? short.find(([x]) => x.endsWith('UNLIMITED ENDURANCE'))?.[1]).toBe('Its ranged attacks have [Assault]. It can still declare a charge.');
  });

  it('the TARGET line decides who a card is for', () => {
    const ok = (faction: string, card: string, sheet: string) => {
      const f = factions.find((x) => x.id === faction)!;
      return stratTargetOk(f.detachments.flatMap((d) => d.stratagems).find((s) => s.name === card) as StratagemData, unitOf(f.datasheets.find((d) => d.name === sheet)!));
    };
    expect(['Rubric Marines', 'Infernal Master', 'Defiler', 'Chaos Rhino'].map((u) => ok('TS', 'INFERNAL FUSILLADE', u))).toEqual([true, true, false, false]);
    expect(['Boyz', 'Gretchin'].map((u) => ok('ORK', 'GROT SHIELDS', u))).toEqual([false, true]);
  });

  it('only the cards that say "That enemy unit" are aimed at an enemy; a unit near one, or not engaged with one, is ours', () => {
    expect(cards.filter((c) => planStratagem(c.st).target !== 'own').map((c) => c.at)).toEqual(['QT Iconoclast Fiefdom: AVENGE THE MASTERS!', 'SM Wrath of the Doomed: DEATH BEGETS VENGEANCE']);
  });

  // (worded differently for the same effect by the two Detachments that have them)
  const SAME = ['BRËKKEKNOTS', 'FURY OF THE HEARTH', 'MATERIALISATION MATRICES', 'KRAKEN ROUNDS'];
  it('a name two Detachments share has an entry for each, unless both cards say the same', () => {
    const effect = (st: StratagemData) => section(st.text, 'EFFECT').toLowerCase().replace(/[^a-z0-9+-]+/g, '');
    const bad = factions.flatMap((f) => {
      const book = (books.find(([n]) => n === `stratagems/${f.id}.json`)?.[1] as { rules?: Record<string, StratRule> } | undefined)?.rules ?? {};
      return cards.filter((c) => c.f === f && !SAME.includes(c.st.name) && book[c.st.name] && !book[`${c.st.name}@${c.d}`]
        && cards.some((o) => o.f === f && o.d !== c.d && o.st.name === c.st.name && effect(o.st) !== effect(c.st))).map((c) => c.at);
    });
    expect(bad).toEqual([]);
  });

  it('a list of keywords holds one keyword an entry: "MONSTER|VEHICLE" matches nothing there', () => {
    expect(books.flatMap(([f, b]) => [...objects(b)].flatMap(([at, o]) => ['kw', 'notKw', 'addKeywords'].flatMap((k) => [o[k] ?? []].flat().filter((x) => typeof x === 'string' && x.includes('|')).map((x) => `${f}${at}: ${x}`))))).toEqual([]);
  });

  it('the game plays every card in full', () => {
    expect(cards.filter((c) => c.rule.status !== 'auto').map((c) => `${c.at}: ${c.rule.status}`)).toEqual([]);
  });

  it('every card can be played on some unit of its faction', () => {
    const units = new Map<string, UnitState[]>();
    const of = (c: (typeof cards)[number]) => units.get(`${c.f.id}${c.d}`) ?? units.set(`${c.f.id}${c.d}`, unitsWith(c.f, c.d)).get(`${c.f.id}${c.d}`)!;
    expect(cards.filter((c) => !c.rule.targetKw && !of(c).some((u) => stratTargetOk(c.st, u))).map((c) => c.at)).toEqual([]);
  });

  it('every card is asked at a moment that comes in its own phase and turn', () => {
    const bad = cards.flatMap((c) => {
      const plan = planStratagem(c.st), owners = phaseOwners(c.st);
      return momentsOf(c).filter((m) => !(plan.phases === 'any' ? PHASES : plan.phases).some((p) => (!WHERE[m].phase || WHERE[m].phase === p)
        && (!WHERE[m].turn || WHERE[m].turn === 'either' || [WHERE[m].turn, 'either'].includes(owners[p] ?? plan.turn as never)))).map((m) => `${c.at}: ${m}`);
    });
    expect(bad).toEqual([]);
  });

  it('the moment is the one the card names; the data names another only where the words are not enough', () => {
    const same = (c: (typeof cards)[number]) => [...readMoments(c.st)].sort().join() === [...momentsOf(c)].sort().join();
    expect(cards.filter((c) => !same(c)).map((c) => c.st.name).sort()).toEqual([
      'A TRAP WELL LAID', 'EXACT PUNISHMENT', 'INTO THE BREACH', 'PRECISION ONSLAUGHT', 'PROTECTION OF THE DARK PRINCE', 'PROTOCOL OF THE VENGEFUL STARS',
      'SUMMONED BY SLAUGHTER', 'SYNAPTIC GOADING', 'UNLEASH BALEFIRE', 'VENOMOUS WRATH']);
  });

  it('a card for a unit near the one the moment is about looks for that unit', () => {
    const bad = cards.filter((c) => momentsOf(c).length && /within \d+["”] of (?:that|the destroyed|the target)/i.test(section(c.st.text, 'TARGET')) && !c.rule.nearCtx && !c.rule.anyUnit && !(c.rule.unitIf ?? []).some((x) => /near|within/i.test(x)));
    expect(bad.map((c) => `${c.at}: ${section(c.st.text, 'TARGET')}`)).toEqual([]);
  });

  it('the data does not repeat what the card says', () => {
    const bad = cards.flatMap((c) => {
      const book = (books.find(([f]) => f === `stratagems/${c.f.id}.json`)?.[1] as { rules: Record<string, StratRule> } | undefined)?.rules;
      const e = book?.[`${c.st.name}@${c.d}`] ?? book?.[c.st.name], says = readLimit(c.st);
      return !e ? [] : [e.status === 'auto' && DOES.some((k) => k !== 'status' && k in e) && 'status', e.react && String(e.react) === String(readMoments(c.st)) && 'react', e.limit && e.limit === says.limit && e.limitPer === says.limitPer && 'limit'].filter(Boolean).map((k) => `${c.at}: ${k}`);
    });
    expect(bad).toEqual([]);
  });
});

it('"select N of these abilities" names abilities of its own card, each with a rule of its own (or the keywords it gives)', () => {
  const gods = ['KHORNE', 'TZEENTCH', 'NURGLE', 'SLAANESH'], bad: string[] = [];
  let seen = 0;
  for (const f of factions) for (const d of f.datasheets) {
    const u = { sources: [d.name], abilities: d.abilities.map((a) => ({ ...a, sheet: d.name, faction: f.id })) } as unknown as UnitState;
    for (const a of u.abilities) for (const o of abilityRule(u, a)?.choice?.options ?? []) {
      seen++;
      const it = u.abilities.find((x) => x.name === o);
      if (it ? !abilityRule(u, it) : !gods.includes(o.toUpperCase())) bad.push(`${f.id} ${d.name}, ${a.name}: ${o}`);
    }
  }
  expect(bad).toEqual([]);
  expect(seen).toBeGreaterThan(20);
});

describe('unit filters of the rules data', () => {
  const sheets = factions.flatMap((f) => f.datasheets);
  const words = [...new Set(books.flatMap(([, o]) => given(o).flatMap((g) => g.words)))];
  const units = [...sheets.map((d) => unitOf(d)), ...sheets.map((d) => unitOf(d, words))];

  it('every `units` list is met by a datasheet (all of its entries must fit one unit; "A|B" is either)', () => {
    const bad = books.flatMap(([f, o]) => [...objects(o)].filter(([, n]) => Array.isArray(n.units) && n.units.every((x) => typeof x === 'string') && !units.some((u) => unitMatches(u, n.units as string[]))).map(([at, n]) => `${f}${at}: ${JSON.stringify(n.units)}`));
    expect(bad).toEqual([]);
  });

  it('every entry of detachment-rules.json is a detachment or an army rule', () => {
    const names = new Set(factions.flatMap((f) => [...(f.armyRules ?? []).map((r) => r.name), ...f.detachments.flatMap((d) => [d.name, ...d.rules.map((r) => r.name)])]));
    expect(Object.keys(rules).filter((k) => !names.has(k) && !(rules[k] as { armyRule?: boolean }).armyRule)).toEqual([]);
  });
});
