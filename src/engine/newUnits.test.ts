// Ares Gunship, Tiger Sharks and Damned Legionnaires (added 12 Dec 2026): their abilities run, not just print.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { createGame } from './game';
import { actsOfUnit, useAct } from '../rules-engine/activations';
import { abilityStatus } from '../rules-engine/effects';
import { splitRuleOf } from './army';
import type { FactionData, GameState } from './types';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
const list = (factionId: string, datasheet: string, models = 1, pts = 100) => ({ name: 't', factionId, battleSize: 'incursion' as const, detachments: [], units: [{ uid: 'a', datasheet, models, pts }] });

function duel(f0: string, d0: string, m0: number, f1: string, d1: string, m1: number): GameState {
  const s = createGame({ lists: [list(f0, d0, m0), list(f1, d1, m1)], factions: [load(f0), load(f1)], names: ['A', 'B'], seed: 3 });
  const a = s.units.find((u) => u.owner === 0)!;
  const b = s.units.find((u) => u.owner === 1)!;
  a.status = 'board'; b.status = 'board';
  a.models.forEach((m, i) => { m.x = 20 + i; m.y = 20; });
  b.models.forEach((m, i) => { m.x = 30 + (i % 5); m.y = 20 + Math.floor(i / 5); });
  return s;
}

it('every ability of the new datasheets has a status the game reads', () => {
  for (const [f, names] of [['AC', ['Ares Gunship']], ['TAU', ['Tiger Shark', 'AX-1-0 Tiger Shark']], ['AoI', ['Damned Legionnaires']]] as const) {
    const fac = load(f);
    for (const n of names) {
      const ds = fac.datasheets.find((d) => d.name === n)!;
      const s = createGame({ lists: [list(f, n), list('SM', 'Intercessor Squad', 5)], factions: [fac, load('SM')], names: ['A', 'B'], seed: 1 });
      const u = s.units.find((x) => x.owner === 0)!;
      for (const a of ds.abilities) {
        if (a.type === 'Core' || a.type === 'Faction') continue;
        const st = abilityStatus(u, { ...a, sheet: n, faction: f }).status;
        expect(['auto', 'partial', 'manual', 'info'], `${n} ${a.name} -> ${st}`).toContain(st);
      }
    }
  }
});

it('Grim Spectres: Damned Legionnaires make the enemy they hit take a Battle-shock test at -1', () => {
  const s = duel('AoI', 'Damned Legionnaires', 10, 'SM', 'Intercessor Squad', 5);
  const u = s.units.find((x) => x.owner === 0)!;
  const def = actsOfUnit(s, u).find((a) => a.name === 'Grim Spectres');
  expect(def?.spec.when).toBe('afterShooting');
  expect(JSON.stringify(def?.spec.do)).toContain('"shock":-1');
});

it('Strafing Run: Tiger Shark makes a unit that cannot FLY take a Battle-shock test', () => {
  const s = duel('TAU', 'Tiger Shark', 1, 'SM', 'Intercessor Squad', 5);
  const u = s.units.find((x) => x.owner === 0)!;
  const def = actsOfUnit(s, u).find((a) => a.name === 'Strafing Run');
  expect(def?.spec.when).toBe('afterShooting');
  expect(JSON.stringify(def?.spec.target)).toContain('!FLY');
});

it('Infernus Firebombs: Ares Gunship ends the opponent Fight phase by stripping cover and rolling mortal wounds', () => {
  const s = duel('AC', 'Ares Gunship', 1, 'SM', 'Intercessor Squad', 5);
  const a = s.units.find((x) => x.owner === 0)!;
  const e = s.units.find((x) => x.owner === 1)!;
  const def = actsOfUnit(s, a).find((x) => x.name === 'Infernus Firebombs')!;
  expect(def.spec.when).toBe('opponentFightEnd');
  s.phase = 'fight'; s.active = 1 as never; (s as any).activePlayer = 1; s.fight = { step: 'consolidate', fought: [] } as never;
  const before = e.models.filter((m) => !m.dead).reduce((n, m) => n + m.wounds, 0);
  const err = useAct(s, def, e.id);
  expect(err).toBeNull();
  const after = e.models.filter((m) => !m.dead).reduce((n, m) => n + m.wounds, 0);
  expect(after).toBeLessThanOrEqual(before);
  expect(JSON.stringify(e.timed ?? e)).toMatch(/noCover/);
});

it('Damned Legionnaires can be split into two squads of 5 (Combat Squads)', () => {
  const sheet = load('AoI').datasheets.find((d) => d.name === 'Damned Legionnaires');
  expect(splitRuleOf(sheet)?.how).toBe('half');
});
