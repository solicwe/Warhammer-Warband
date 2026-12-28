// The rules data held against the words on the cards: how long an effect lasts, and whom it helps. A wrong duration or
// a wrong sign gives no error anywhere: the game just plays another rule.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import detachments from '../../data/detachment-rules.json';
import { readUntils, section } from './stratagemCard';
import type { FactionData } from '../engine/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;
const read = (f: string): Obj => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
const factions = fs.readdirSync('public/data/factions').map((f) => read(`public/data/factions/${f}`) as unknown as FactionData);
const list = (x: unknown): Obj[] => (x ? [x].flat() as Obj[] : []);

/** Every rule with the text of the card it belongs to. */
const stratagems = factions.flatMap((f) => { const b = read(`data/stratagems/${f.id}.json`).rules ?? {}; return f.detachments.flatMap((d) => d.stratagems.map((st) => ({ at: `${f.id} ${st.name}`, rule: (b[`${st.name}@${d.name}`] ?? b[st.name]) as Obj, text: section(st.text, 'EFFECT') }))); }).filter((x) => x.rule);
const abilities = factions.flatMap((f) => {
  const b = read(`data/abilities/${f.id}.json`), of = (name: string, sheet: string) => [`${name}@${sheet}`, name, name.replace(/ \([^()]*\)$/, '')].map((k) => b[k]).find(Boolean) as Obj;
  return [...f.datasheets.flatMap((d) => d.abilities.map((a) => ({ a, sheet: d.name }))), ...f.detachments.flatMap((d) => (d.enhancements ?? []).map((a) => ({ a, sheet: d.name })))].map(({ a, sheet }) => ({ at: `${f.id} ${a.name}`, rule: of(a.name, sheet), text: a.text ?? '' }));
}).filter((x) => x.rule);
const armyAndDetachment = factions.flatMap((f) => [...f.detachments.map((d) => ({ name: d.name, text: d.rules.map((r) => r.text).join(' ') })), ...(f.armyRules ?? [])]
  .map((x) => ({ at: `${f.id} ${x.name}`, rule: (detachments.rules as Obj)[x.name] as Obj, text: x.text }))).filter((x) => x.rule);
const all = [...stratagems, ...abilities, ...armyAndDetachment];
const names = (xs: { at: string }[]) => [...new Set(xs.map((x) => x.at))].sort();

/** The actions of a rule that put something on a unit for a while. */
function* lasting(o: unknown): Generator<Obj> {
  if (!o || typeof o !== 'object') return;
  const a = o as Obj;
  if (list(a.buff).length || ['incoming', 'ldFail', 'shockFail', 'buffNear', 'pactTest', 'ldBranch'].some((k) => a[k])) yield a;
  for (const v of Object.values(a)) yield* lasting(v);
}
/** Set up differently: read once, so it may as well last for the battle. */
const once = (a: Obj) => a.until === 'battle' && list(a.buff).length > 0 && list(a.buff).every((e) => Object.keys(e).every((k) => ['if', 'scope', 'infiltrators', 'deepStrike', 'scouts'].includes(k)));

it('an effect lasts as long as its card says, or for the phase when it says nothing (Core Rules 01.02.02)', () => {
  const fits = (a: Obj, text: string) => {
    const said = readUntils(text), until = a.until ?? 'phase';
    // ("that move does not prevent the unit from …" is about the rest of the turn)
    return once(a) || (said.length ? said.includes(until) : until === 'phase' || (until === 'turn' && /prevent \w+ units? from/i.test(text)));
  };
  expect(names([...abilities, ...armyAndDetachment].filter((x) => [...lasting(x.rule)].some((a) => !fits(a, x.text))))).toEqual([
    'AC Martial Ka’tah', // a duration for one of its six abilities only
    'AM Aquilan Eye', 'AM Siege Regiment', 'AM Spec Ops Veteran', // an Order; the barrage is played in the player's own Command phase
    'AdM Battle Protocols', 'AoI Imperial Law', // until the next choice; "at the start of the battle, select one unit"
    'ORK Pulse Jet', // the pulse jet move of the Core Rules says it
    'QT Houndpack Lance', // the mark lasts for the turn, the ability picked for one attack
    'SM Damocles-class Uplink', 'SM Special-issue Optics and Ammunition', // a doctrine; the other choice of the two
  ]);
  // a stratagem's duration is read from the card: the data names one only where the game needs another end
  expect(names(stratagems.filter((x) => x.rule.until))).toEqual(['AE TIME TO STRIKE', 'CD FROM BEYOND THE VEIL', 'DRU POUNCE ON THE PREY', 'DRU PRETERNATURAL AGILITY', 'EC DARK APPARITIONS', 'LoV OUTFLANKING ARMOUR', 'TAU THE GRISLY FEAST', 'TYR ENFILADING EMERGENCE', 'TYR OVERRIDE INSTINCTS']);
  expect(names(stratagems.filter((x) => [...lasting([x.rule.do, x.rule.choice])].some((a) => a.until && !fits(a, x.text))))).toEqual([]);
});

const GOOD: Record<string, number> = { hit: 1, wound: 1, ap: 1, strength: 1, attacks: 1, damage: 1, skill: 1, oc: 1, move: 1, toughness: 1, ld: 1, advanceBonus: 1, chargeBonus: 1, testBonus: 1, shockBonus: 1, rangeBonus: 1, detection: -1 };
const GUARD: Record<string, number> = { hit: -1, wound: -1, woundIfStronger: -1, damage: -1, ap: 1, save: 1, fnp: 1, inv: 1 };
/** What an effect does to the unit that has it: 'good', 'bad' or both. */
const does = (e: Obj) => new Set([
  ...Object.entries(GOOD).map(([k, v]) => v * (typeof e[k] === 'number' ? e[k] : 0)), ...Object.entries(GUARD).map(([k, v]) => v * (typeof e.defend?.[k] === 'number' ? e.defend[k] : 0)),
  e.reroll || e.abilities?.some((a: string) => !/hazardous/i.test(a)) ? 1 : 0,
].filter(Boolean).map((n) => (n > 0 ? 'good' : 'bad')));

it('an effect helps the side the card is for (a protection is a MINUS on hit, wound and damage, a PLUS on AP)', () => {
  const wrong = (e: Obj, enemy: boolean) => does(e).has((e.scope === 'enemyAura') !== enemy ? 'good' : 'bad');
  /** Does an action (and those inside it) put a wrong effect on the unit it is for? */
  const acts = (o: unknown, enemy: boolean): boolean => !!o && typeof o === 'object' && (list((o as Obj).buff).some((e) => wrong(e, (o as Obj).on === 'attacker' || (enemy && (o as Obj).on !== 'self')))
    || Object.entries(o as Obj).some(([k, v]) => k !== 'target' && acts(v, enemy)));
  const bad = all.filter(({ rule }) => [rule, ...list(rule.grants).map((g) => g.rule).filter((r) => typeof r === 'object')].some((r: Obj) => list(r.effects).some((e) => wrong(e, false))
    || list(r.enemyEffects).some((e) => wrong(e, !r.enemy?.ours))
    || [...list(r.act), ...list(r.acts)].some((a) => acts(a, a.target?.side === 'enemy' || !!a.target?.attacker))));
  expect(names(bad)).toEqual([
    'DG Inflamed Reprisal', 'LoV PREVENTATIVE PURGE', // the unit shoots at once, with a penalty
    'ORK Madcap Meks', // a 1 on the roll helps the target
  ]);
});
