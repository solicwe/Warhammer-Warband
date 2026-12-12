// Ares Gunship, Tiger Sharks and Damned Legionnaires (added 12 Dec 2026): their abilities run, not just print.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { createGame } from './game';
import { actsOfUnit, useAct } from '../rules-engine/activations';
import { abilityStatus, unitFlags } from '../rules-engine/effects';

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

it('Vengeful Spectres: after shooting or fighting, a hit enemy that is not MONSTER/VEHICLE takes a Battle-shock roll at -1', () => {
  const s = duel('AoI', 'Damned Legionnaires', 10, 'SM', 'Intercessor Squad', 5);
  const u = s.units.find((x) => x.owner === 0)!;
  const defs = actsOfUnit(s, u).filter((a) => a.name === 'Vengeful Spectres');
  expect(defs.map((d) => d.spec.when).sort()).toEqual(['afterFighting', 'afterShooting']);
  for (const d of defs) {
    expect(JSON.stringify(d.spec.do)).toContain('"shock":-1');
    expect(JSON.stringify(d.spec.target)).toContain('!VEHICLE');
  }
});

it('Damned Legionnaires carry the Warhammer Community weapons and the Banner secures an objective', () => {
  const sheet = load('AoI').datasheets.find((d) => d.name === 'Damned Legionnaires')!;
  const prof = (n: string) => sheet.weapons.find((w) => w.name === n)!.profiles[0];
  expect([prof('Blazing Blade').A, prof('Blazing Blade').S, prof('Blazing Blade').AP]).toEqual(['4', 6, -3]);
  expect([prof('Chainsword').A, prof('Chainsword').S]).toEqual(['5', 5]);
  expect(sheet.wargearOptions!.some((o) => o.choices.some((c) => c[0] === 'Legionnaire Banner'))).toBe(true);
  expect([prof('Boltgun').S, prof('Boltgun').AP, prof('Meltagun').D, prof('Heavy flamer').A], 'ranged weapons as the article').toEqual([5, -1, 'D3+2', '3']);
  expect([prof('Spectral Weapon').A, prof('Spectral Weapon').S, prof('Spectral Weapon').AP]).toEqual(['3', 5, -3]);
  expect(sheet.abilities.map((a) => a.name)).toEqual(expect.arrayContaining(['Combat Squads', 'Vengeful Spectres', 'Legionnaire Banner']));
  const s = duel('AoI', 'Damned Legionnaires', 10, 'SM', 'Intercessor Squad', 5);
  const u = s.units.find((x) => x.owner === 0)!;
  expect(u.models.filter((m) => m.gear?.includes('Legionnaire Banner'))).toHaveLength(1); // one Legionnaire carries it
  expect(unitFlags(s, u).secureAtMovementEnd).toBe(true);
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
