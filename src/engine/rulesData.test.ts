// The rules data is checked against the engine: a condition, trigger or key the engine does not know makes a rule
// silently do nothing, while the app still shows it as automated.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { abilityRule, cond, unknownConds } from '../rules-engine/effects';
import { WHERE } from '../rules-engine/stratagemCard';
import { createGame } from './game';
import { PRESSED } from '../ui/battle/shared';
import { PRESETS } from '../ui/presets';
import { load } from './testGame';

const files = [
  ...fs.readdirSync('data/abilities').map((f) => `data/abilities/${f}`),
  ...fs.readdirSync('data/stratagems').map((f) => `data/stratagems/${f}`),
  'data/detachment-rules.json', 'data/ability-rules.json',
];
const books = files.map((f) => {
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  return { f, rules: (d.rules ?? d) as Record<string, unknown> };
});
const src = ['src/engine', 'src/rules-engine', 'src/factions', 'src/ai', 'src/ui'].flatMap((d) => fs.readdirSync(d).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.')).map((f) => fs.readFileSync(`${d}/${f}`, 'utf8'))).join('\n');

/** Every [rule name, object] pair under a rule, depth first, with the key it sits under. */
function* nodes(o: unknown, key = ''): Generator<[string, Record<string, unknown>]> {
  if (Array.isArray(o)) { for (const x of o) yield* nodes(x, key); return; }
  if (!o || typeof o !== 'object') return;
  yield [key, o as Record<string, unknown>];
  for (const [k, v] of Object.entries(o)) yield* nodes(v, k);
}
const each = (fn: (where: string, key: string, n: Record<string, unknown>) => void) => {
  for (const b of books) for (const [name, r] of Object.entries(b.rules)) for (const [k, n] of nodes(r)) fn(`${b.f}: ${name}`, k, n);
};

describe('rules data matches the engine', () => {
  it('every condition is one cond() understands', () => {
    const s = createGame({ lists: [PRESETS.SM, PRESETS.ORK], factions: [load('SM'), load('ORK')], names: ['A', 'B'], seed: 1 });
    const A = s.units.find((u) => u.owner === 0)!;
    const T = s.units.find((u) => u.owner === 1)!;
    const bad: string[] = [];
    each((where, _k, n) => {
      for (const [k, v] of Object.entries(n)) {
        if (!(k === 'if' || k.endsWith('If')) || !Array.isArray(v)) continue;
        for (const c of v) {
          for (const part of String(c).replace(/^(any|all):/, '').split(/\|\||&&/)) {
            unknownConds.clear();
            try { cond(part, { s, A, T, m: A.models[0], holder: A, d: 3, kind: 'melee' }); } catch { /* a prefix handler took it */ }
            if (unknownConds.size) bad.push(`${where}: ${part}`);
          }
        }
      }
    });
    expect(bad).toEqual([]);
  });

  it('every trigger (when) is fired somewhere, every moment (react) reported', () => {
    const bad: string[] = [];
    each((where, _k, n) => {
      if (typeof n.when === 'string' && !new RegExp(`['"]${n.when}['"]`).test(src)) bad.push(`${where}: when ${n.when}`);
      for (const on of [n.react ?? []].flat()) if (!(String(on) in WHERE)) bad.push(`${where}: react ${on}`);
    });
    for (const on of Object.keys(WHERE)) if (!new RegExp(`(emitReact|handleReact|phaseEndReactions|queue|endReacts)\\([^;\\n]*'${on}'`).test(src)) bad.push(`nothing reports ${on}`);
    expect(bad).toEqual([]);
  });

  // a player who has to press an ability needs a place to press it: a panel's list, a question at its moment, or the prompt of a move
  it('every ability a player presses is on the screen, every automatic one is fired', () => {
    const asked = /const ACTS_AT[\s\S]*?\n\};/.exec(src)![0], bad = new Set<string>();
    const inPrompt = (w: string) => new RegExp(`offerReactions\\(s, '${w}'|when !== '${w}' \\|\\| !limitLeft`).test(src);
    const fired = (w: string) => new RegExp(`(fire|fireFor|fireAll|endActs)\\([^;\\n]*'${w}'|\\.when !==? '${w}'|\\.when === '${w}' && def\\.spec\\.auto`).test(src);
    each((where, k, n) => {
      if (!['act', 'acts'].includes(k) || typeof n.when !== 'string') return;
      const w = n.when;
      if (n.auto ? !fired(w) && !inPrompt(w) : !Object.values(PRESSED).some((l) => (l as string[]).includes(w)) && !asked.includes(`'${w}'`) && !inPrompt(w)) bad.add(`${where}: ${w}`);
    });
    expect([...bad]).toEqual([]);
  });

  // abilities are found by name: an entry no unit has is dead weight, and the same name in another army's book can be another rule
  it('every ability entry is used, and no unit plays by the entry of another army that says something else', () => {
    const own = import.meta.glob('../../data/abilities/*.json', { eager: true, import: 'default' }) as Record<string, Record<string, object>>;
    const nameOf = new Map(Object.entries(own).flatMap(([f, b]) => Object.entries(b).filter(([, r]) => typeof r === 'object').map(([k, r]) => [r, `${/(\w+)\.json/.exec(f)![1]}: ${k}`] as const)));
    const users = new Map<string, { army: string; who: string; text: string }[]>();
    for (const f of fs.readdirSync('public/data/factions')) {
      const d = load(f.slice(0, -5));
      const see = (sheet: string, a: { name: string; text: string; det?: string }, keywords: string[] = []) => {
        const r = abilityRule({ sources: [sheet], models: [{ source: sheet, keywords }] } as never, { type: 'Enhancement', ...a, faction: d.id, sheet } as never), k = r && nameOf.get(r);
        if (k) users.set(k, [...(users.get(k) ?? []), { army: d.id, who: `${d.id} ${sheet}: ${a.name}`, text: a.text.replace(/<[^>]+>/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() }]);
      };
      for (const u of d.datasheets) for (const a of u.abilities) see(u.name, a, u.keywords);
      for (const det of d.detachments) for (const e of det.enhancements ?? []) see(det.name, { ...e, det: det.name });
    }
    expect([...nameOf.values()].filter((k) => !users.has(k))).toEqual([]);
    const other = [...users].flatMap(([k, us]) => us.filter((u) => !k.startsWith(`${u.army}: `) && !us.some((o) => k.startsWith(`${o.army}: `) && o.text === u.text)).map((u) => u.who));
    // the same rule in other words
    expect(other).toEqual(['AoI Watch Master: Watch Master', 'AoI Watch Master: Purgatus Quarry', 'GK Grey Knights Thunderhawk Gunship: Thunderhawk Cluster Bombs', 'GK Grey Knights Thunderhawk Gunship: Aerial Assault']);
  });

  it('every field of an effect is read by the engine (unitFlags only passes it on)', () => {
    const rest = src.replace(/export function unitFlags[\s\S]*?\n\}\n/, ''), dead = new Set<string>();
    each((where, key, n) => {
      if (!['effects', 'enemyEffects', 'buff', 'aura'].includes(key)) return;
      for (const k of Object.keys(n)) if (!new RegExp(`\\.${k}\\b|['"]${k}['"]|\\{ ${k} \\}`).test(rest)) dead.add(`${k} (${where})`);
    });
    expect([...dead]).toEqual([]);
  });

  /** The field names of an interface, read from the source. */
  const fields = (file: string) => (type: string) => new Set([...new RegExp(`interface ${type} \\{([\\s\\S]*?)\\n\\}`).exec(fs.readFileSync(`src/rules-engine/${file}.ts`, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''))![1].matchAll(/(?:^ {2}|; )(\w+)\??:/gm)].map((m) => m[1]));

  it('an effect uses only the fields of its kind ("fnp" belongs in "defend")', () => {
    const [effect, defend, incoming] = ['Effect', 'Defend', 'Incoming'].map(fields('effects')), bad: string[] = [];
    each((where, key, n) => {
      const known = ['effects', 'enemyEffects', 'buff', 'ldFail', 'shockFail'].includes(key) ? effect : key === 'defend' ? defend : key === 'incoming' ? incoming : null;
      if (known) for (const k of Object.keys(n)) if (!known.has(k)) bad.push(`${where}: ${key}.${k}`);
    });
    expect(bad).toEqual([]);
  });

  it('a stratagem uses only the fields the game knows', () => {
    const [rule, option, enemy] = ['StratRule', 'StratOption', 'EnemyPick'].map(fields('stratagems')), bad: string[] = [];
    for (const b of books.filter((x) => x.f.includes('/stratagems/'))) for (const [name, r] of Object.entries(b.rules)) for (const [k, n] of nodes(r)) {
      const known = n === r ? rule : k === 'choice' ? option : k === 'enemy' ? enemy : null;
      if (known) for (const x of Object.keys(n)) if (!known.has(x)) bad.push(`${b.f}: ${name}: ${k} ${x}`);
    }
    expect(bad).toEqual([]);
  });

  it('an ability uses only the fields the game knows', () => {
    const [act, target, action] = ['ActSpec', 'TargetSpec', 'Action'].map(fields('activations')), bad: string[] = [];
    each((where, key, n) => {
      const known = ['act', 'acts'].includes(key) ? act : key === 'target' && 'side' in n ? target : key === 'do' ? action : null;
      if (known) for (const k of Object.keys(n)) if (!known.has(k)) bad.push(`${where}: ${key}.${k}`);
      if (known === act) for (const a of [n.pass, n.fail].flat()) for (const k of Object.keys(a ?? {})) if (!action.has(k)) bad.push(`${where}: ${k}`);
      if (known === act && !['unit', 'army', undefined].includes(n.per as string)) bad.push(`${where}: per ${n.per}`);
      if (known === act && n.needUnitDestroyed && n.when !== 'friendlyDeath') bad.push(`${where}: needUnitDestroyed is for friendlyDeath, "destroyed by those attacks" is needDestroyed`);
    });
    expect(bad).toEqual([]);
  });

  it('defend.save is a bonus to the roll, not a Save characteristic (use svSet)', () => {
    const bad: string[] = [];
    each((where, k, n) => { if (k === 'defend' && typeof n.save === 'number' && n.save > 1) bad.push(where); });
    expect(bad).toEqual([]);
  });
});
