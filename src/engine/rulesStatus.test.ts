// The generated half of docs/RULES_STATUS.md: how much runs, where the game differs from the card, and which abilities
// are only shown. A rule with executable data (effects, a trigger, a choice) counts as data; one that names a faction
// module (`code`) as code; one with only its card text as text only. Rewrite it after changing data/:
// UPDATE_STATUS=1 npx vitest run src/engine/rulesStatus.test.ts
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { stratRule } from '../rules-engine/stratagems';
import type { FactionData } from './types';

const START = '<!-- status:start -->', END = '<!-- status:end -->';
const TEXT_ONLY = new Set(['note', 'status', 'gear', 'model', 'sheet']);
const DIFFERS = /the card:|not automated|not offered|not checked|not represented|by hand/i;
type Rule = Record<string, unknown> & { note?: string; manual?: string };
const read = <T,>(file: string) => JSON.parse(fs.readFileSync(file, 'utf8')) as T;

function status(): string {
  const { factions } = read<{ factions: { id: string; name: string }[] }>('public/data/index.json');
  const table: string[] = [], differs: string[] = [], all = [0, 0, 0, 0, 0, 0];
  const shown = new Map<string, string[]>(); // "name | why" -> the armies
  const note = (army: string, name: string, r: Rule) => { for (const n of [r.note, r.manual]) if (n && DIFFERS.test(n)) differs.push(`| ${army} | ${name} | ${n} |`); };
  for (const f of factions) {
    const book = (dir: string) => (fs.existsSync(`data/${dir}/${f.id}.json`) ? read<Record<string, never>>(`data/${dir}/${f.id}.json`) : {});
    const u = [0, 0, 0];
    for (const [name, v] of Object.entries(book('abilities') as Record<string, Rule>)) {
      if (v?.code) u[1]++;
      else if (Object.keys(v ?? {}).some((k) => !TEXT_ONLY.has(k))) u[0]++;
      else {
        u[2]++;
        const key = `${name.split('@')[0]} | ${v?.note ?? ''}`;
        shown.set(key, [...new Set([...(shown.get(key) ?? []), f.id])]);
        continue;
      }
      note(f.id, name, v);
    }
    for (const [name, v] of Object.entries((book('stratagems') as { rules?: Record<string, Rule> }).rules ?? {})) note(f.id, name, v);
    const st = [0, 0, 0];
    for (const d of read<FactionData>(`public/data/factions/${f.id}.json`).detachments) for (const s of d.stratagems) st[['auto', 'partial', 'manual'].indexOf(stratRule(s, f.id, d.name).status ?? 'manual')]++;
    [...u, ...st].forEach((n, i) => { all[i] += n; });
    table.push(`| ${f.name} (${f.id}) | ${u.join(' / ')} | ${st.join(' / ')} |`);
  }
  for (const [name, v] of Object.entries(read<{ rules: Record<string, Rule> }>('data/detachment-rules.json').rules)) note('Detachment', name, v);
  return `| Faction | Unit abilities: data / code / text only | Stratagems: auto / partial / manual |
|---|---|---|
${table.join('\n')}
| **All** | ${all.slice(0, 3).join(' / ')} | ${all.slice(3).join(' / ')} |

## Where the game differs from the card

Every rule whose data says so (its \`note\`, which the player sees too): ${differs.length}. To close one, make the engine play the
card and delete the note.

| Army | Rule | What the game does |
|---|---|---|
${differs.join('\n')}

## Only shown

Abilities with nothing to run in a battle: army-building lines (the builder checks them), or rules the flat board and the
terrain already cover.

| Ability | Why | Army |
|---|---|---|
${[...shown].map(([k, ids]) => `| ${k} | ${ids.join(', ')} |`).join('\n')}`;
}

it('docs/RULES_STATUS.md shows the rule data as it is', () => {
  const file = 'docs/RULES_STATUS.md';
  const doc = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const now = status();
  const a = doc.indexOf(START), b = doc.indexOf(END);
  if (process.env.UPDATE_STATUS) {
    fs.writeFileSync(file, doc.slice(0, a + START.length) + '\n' + now + '\n' + doc.slice(b));
    return;
  }
  expect(a, 'the status markers are in the doc').toBeGreaterThan(0);
  expect(doc.slice(a + START.length, b).trim()).toBe(now);
});
