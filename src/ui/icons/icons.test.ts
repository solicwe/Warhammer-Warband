// Every weapon, Stratagem and mission card of the data finds its picture, no drawing lies unused, and their authors are named.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { MISSIONS, RULES } from '../../engine/config';
import type { FactionData } from '../../engine/types';
import { cardIcon, stratIcon, weaponIcon } from './choose';
import { DRAWINGS } from './drawings';
import { SIGNS } from './signs';

const factions = fs.readdirSync('public/data/factions').map((f) => JSON.parse(fs.readFileSync(`public/data/factions/${f}`, 'utf8')) as FactionData);
const files = (fs.readdirSync('src/ui', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|(?:drawings|signs)\.ts$|^zz/.test(f)).map((f) => fs.readFileSync(`src/ui/${f}`, 'utf8'));

it('shows what a Stratagem does, not a stand-in, for nearly all of them', () => {
  const cards = factions.flatMap((f) => f.detachments.flatMap((d) => d.stratagems));
  const plain = cards.filter((st) => ['plan', 'clash'].includes(stratIcon(st)));
  expect(cards.length).toBeGreaterThan(1100);
  expect(plain.length / cards.length, plain.map((st) => st.name).join(', ')).toBeLessThan(0.05);
  expect(new Set(RULES.coreStratagems.map((st) => stratIcon(st))).size).toBe(RULES.coreStratagems.length);
});

it('tells weapons apart', () => {
  const seen = new Set(factions.flatMap((f) => f.datasheets.flatMap((d) => d.weapons.flatMap((w) => w.profiles.map((p) => weaponIcon(w.name, p))))));
  expect(seen.size).toBeGreaterThan(20);
});

it('has a picture for every mission card', () => {
  for (const { id } of [...MISSIONS.secondaries, ...MISSIONS.forceDispositions]) expect(cardIcon(id), id).not.toBe('mission');
});

it('keeps no drawing that nothing shows', () => {
  const src = files.join('\n');
  expect([...Object.keys(DRAWINGS), ...Object.keys(SIGNS)].filter((name) => !new RegExp(`['"]${name}['"]`).test(src))).toEqual([]);
});

it('names who drew them, in the app and in the README', () => {
  const authors = new Set([...fs.readFileSync('src/ui/icons/drawings.ts', 'utf8').matchAll(/^ {2}\/\* .+, (.+) \*\//gm)].map((m) => m[1]));
  expect(authors.size).toBeGreaterThan(3);
  for (const text of [fs.readFileSync('README.md', 'utf8'), fs.readFileSync('src/ui/Settings.tsx', 'utf8')]) for (const a of authors) expect(text).toContain(a);
});
