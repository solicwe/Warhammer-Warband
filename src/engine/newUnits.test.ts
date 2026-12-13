// Ares Gunship, Tiger Sharks and Damned Legionnaires (added 12 Dec 2026): their abilities run, not just print.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { canEmbarkIn, chargeEligibility, createGame, embarkUnit } from './game';
import { RULES } from './config';
import { stratCost } from './state';
import { actsOfUnit, useAct } from '../rules-engine/activations';
import { abilityStatus, unitFlags } from '../rules-engine/effects';

import { fieryVengeance } from '../factions/fieryVengeance';
import { demolitionCharges } from '../factions/demolition';
import { embarkCheck, transportLoads } from './army';
import { BIG_BATTLESUITS, parseTransport, splitRuleOf, transportFit } from './army';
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
  for (const [f, names] of [['AC', ['Ares Gunship', 'Orion Assault Dropship']], ['TAU', ['Tiger Shark', 'AX-1-0 Tiger Shark', 'Manta']], ['SM', ['Damned Legionnaires']]] as const) {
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
  const s = duel('SM', 'Damned Legionnaires', 10, 'SM', 'Intercessor Squad', 5);
  const u = s.units.find((x) => x.owner === 0)!;
  const defs = actsOfUnit(s, u).filter((a) => a.name === 'Vengeful Spectres');
  expect(defs.map((d) => d.spec.when).sort()).toEqual(['afterFighting', 'afterShooting']);
  for (const d of defs) {
    expect(JSON.stringify(d.spec.do)).toContain('"shock":-1');
    expect(JSON.stringify(d.spec.target)).toContain('!VEHICLE');
  }
});

it('Damned Legionnaires carry the Warhammer Community weapons and the Banner secures an objective', () => {
  const sheet = load('SM').datasheets.find((d) => d.name === 'Damned Legionnaires')!;
  const prof = (n: string) => sheet.weapons.find((w) => w.name === n)!.profiles[0];
  expect([prof('Blazing Blade').A, prof('Blazing Blade').S, prof('Blazing Blade').AP]).toEqual(['4', 6, -3]);
  expect([prof('Chainsword').A, prof('Chainsword').S]).toEqual(['5', 5]);
  expect(sheet.wargearOptions!.some((o) => o.choices.some((c) => c[0] === 'Legionnaire Banner'))).toBe(true);
  expect([prof('Boltgun').S, prof('Boltgun').AP, prof('Meltagun').D, prof('Heavy flamer').A], 'ranged weapons as the article').toEqual([5, -1, 'D3+2', '3']);
  expect([prof('Spectral Weapon').A, prof('Spectral Weapon').S, prof('Spectral Weapon').AP]).toEqual(['3', 5, -3]);
  expect(sheet.abilities.map((a) => a.name)).toEqual(expect.arrayContaining(['Combat Squads', 'Vengeful Spectres', 'Legionnaire Banner']));
  const s = duel('SM', 'Damned Legionnaires', 10, 'SM', 'Intercessor Squad', 5);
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
  const sheet = load('SM').datasheets.find((d) => d.name === 'Damned Legionnaires');
  expect(splitRuleOf(sheet)?.how).toBe('half');
});

it('Air Caste Colossus: a Stratagem that targets the Manta costs three times as much', () => {
  const s = duel('TAU', 'Manta', 1, 'SM', 'Intercessor Squad', 5);
  const manta = s.units.find((x) => x.owner === 0)!;
  const other = s.units.find((x) => x.owner === 1)!;
  const id = RULES.coreStratagems[0].id;
  expect(stratCost(s, id, manta)).toBe(3 * stratCost(s, id, other));
});

it('Orion Assault Dropship: a Custodes unit that disembarked from it this turn can Advance and still charge', () => {
  const l = { name: 't', factionId: 'AC', battleSize: 'incursion' as const, detachments: [], units: [{ uid: 'a', datasheet: 'Orion Assault Dropship', models: 1, pts: 690 }, { uid: 'b', datasheet: 'Custodian Guard Sodality', models: 3, pts: 150 }] };
  const s = createGame({ lists: [l, list('SM', 'Intercessor Squad', 5)], factions: [load('AC'), load('SM')], names: ['A', 'B'], seed: 3 });
  const ship = s.units.find((x) => x.owner === 0 && x.name.startsWith('Orion'))!;
  const guard = s.units.find((x) => x.owner === 0 && x.name.startsWith('Custodian Guard'))!;
  const foe = s.units.find((x) => x.owner === 1)!;
  for (const u of [guard, foe]) u.status = 'board';
  guard.models.forEach((m, i) => { m.x = 20 + i; m.y = 20; });
  foe.models.forEach((m, i) => { m.x = 30 + i; m.y = 20; });
  s.turn = 1; s.active = 0;
  guard.move = 'advance';
  expect(chargeEligibility(s, guard)).toBe('Advanced this turn');
  guard.disembarkedFrom = ship.id; guard.disembarkedTurn = s.turn;
  expect(chargeEligibility(s, guard)).toBeNull();
  guard.disembarkedTurn = s.turn - 1;
  expect(chargeEligibility(s, guard)).toBe('Advanced this turn');
});

it('Manta: three independent transport pools (200 Infantry / Tactical Drones, 4 vehicles, 8 Battlesuits of 9 Wounds or less)', () => {
  const tau = load('TAU');
  const info = parseTransport(tau.datasheets.find((d) => d.name === 'Manta')!.transport)!;
  expect(info.pools?.map((p) => p.capacity)).toEqual([200, 4, 8]);
  const kws = (n: string) => { const d = tau.datasheets.find((x) => x.name === n)!; return [...d.keywords, ...d.factionKeywords, d.name]; };
  const fit = (n: string) => transportFit(info, kws(n));
  expect(fit('Strike Team').pool).toBe(0);
  expect(fit('Hammerhead Gunship').pool).toBe(1);
  expect(fit('Sky Ray Gunship').pool).toBe(1);
  expect(fit('Devilfish').pool).toBe(1);
  expect(fit('Crisis Fireknife Battlesuits').pool).toBe(2);
  expect(fit('Riptide Battlesuit').why).toBeTruthy();
  expect(fit('Ghostkeel Battlesuit').why).toBeTruthy();
  // the Battlesuit pool is "9 Wounds or less": the two excluded names are exactly the datasheets with more
  const big = tau.datasheets.filter((d) => d.keywords.includes('BATTLESUIT') && d.models.some((m) => m.W > 9)).map((d) => d.name.toUpperCase()).sort();
  expect(big).toEqual([...BIG_BATTLESUITS].sort());
});

it('Manta: a full vehicle pool does not block infantry, and a fifth vehicle does not fit', () => {
  const units = [{ uid: 'm', datasheet: 'Manta', models: 1, pts: 2100 }, ...[1, 2, 3, 4, 5].map((i) => ({ uid: `h${i}`, datasheet: 'Hammerhead Gunship', models: 1, pts: 150 })), { uid: 's', datasheet: 'Strike Team', models: 10, pts: 70 }];
  const s = createGame({ lists: [{ name: 't', factionId: 'TAU', battleSize: 'onslaught' as const, detachments: [], units }, list('SM', 'Intercessor Squad', 5)], factions: [load('TAU'), load('SM')], names: ['A', 'B'], seed: 2 });
  const manta = s.units.find((u) => u.owner === 0 && u.name === 'Manta')!;
  const rider = (n: string) => s.units.find((u) => u.owner === 0 && u.name.startsWith(n))!;
  const hammers = s.units.filter((u) => u.owner === 0 && u.name.startsWith('Hammerhead'));
  for (const u of [manta, ...hammers, rider('Strike Team')]) u.status = 'board';
  for (const h of hammers.slice(0, 4)) { expect(canEmbarkIn(s, h, manta)).toBeNull(); embarkUnit(s, h, manta, true); expect(h.status).toBe('embarked'); }
  expect(canEmbarkIn(s, hammers[4], manta)).toMatch(/Not enough room \(4\+1\/4\)/);
  expect(canEmbarkIn(s, rider('Strike Team'), manta)).toBeNull();
});

it('Cyclops Demolition Vehicle: COMPACT rides an Astra Militarum Transport as 7 places; Demolition Charges destroys it next to an enemy', () => {
  const am = load('AM');
  const chimera = parseTransport(am.datasheets.find((d) => d.name === 'Chimera')!.transport)!;
  const cy = am.datasheets.find((d) => d.name === 'Cyclops Demolition Vehicle')!;
  expect(transportFit(chimera, [...cy.keywords, ...cy.factionKeywords, cy.name])).toEqual({ why: null, space: 7 });
  const s = duel('AM', 'Cyclops Demolition Vehicle', 1, 'SM', 'Intercessor Squad', 5);
  const c = s.units.find((x) => x.owner === 0)!;
  const foe = s.units.find((x) => x.owner === 1)!;
  foe.models.forEach((m, i) => { m.x = 23 + i * 0.1; m.y = 20; });
  const before = foe.models.filter((m) => !m.dead).reduce((n, m) => n + m.wounds, 0);
  demolitionCharges(s, foe);
  expect(c.models.every((m) => m.dead)).toBe(true);
  expect(s.log.some((l) => /Demolition Charges: .*destroyed/.test(l.text))).toBe(true);
  expect(s.log.some((l) => /Deadly Demise/i.test(l.text))).toBe(false);
  expect(foe.models.filter((m) => !m.dead).reduce((n, m) => n + m.wounds, 0)).toBeLessThanOrEqual(before);
});

it('Manta in the army builder: a Devilfish may ride it and the load is shown per pool', () => {
  const f = load('TAU');
  const army = { name: 't', factionId: 'TAU', battleSize: 'incursion' as const, detachments: [], units: [
    { uid: 'm', datasheet: 'Manta', models: 1, pts: 1 },
    { uid: 'd', datasheet: 'Devilfish', models: 1, pts: 1, embarkIn: 'm' },
  ] };
  expect(embarkCheck(army, f, 'd', 'm').why).toBeNull();
  const load1 = transportLoads(army, f).find((x) => x.uid === 'm')!;
  expect(load1.pools?.map((p) => `${p.used}/${p.capacity}`)).toEqual(['0/200', '1/4', '0/8']);
});

it('Fiery Vengeance: an Avenger shoots the FLY unit that wiped out an Astra Militarum unit next to it, once per turn', () => {
  const am = load('AM'), sm = load('SM');
  const army1 = { ...list('AM', 'Avenger Strike Fighter', 1), units: [
    { uid: 'a', datasheet: 'Avenger Strike Fighter', models: 1, pts: 100 },
    { uid: 'b', datasheet: 'Cadian Heavy Weapons Squad', models: 3, pts: 50 },
  ] };
  const s = createGame({ lists: [list('SM', 'Assault Intercessors With Jump Packs', 5), army1], factions: [sm, am], names: ['A', 'B'], seed: 3 });
  s.phase = 'shooting'; s.active = 0; s.terrain = [];
  const [att] = s.units.filter((u) => u.owner === 0);
  const [av, hw] = ['Avenger Strike Fighter', 'Cadian Heavy Weapons Squad'].map((n) => s.units.find((u) => u.name.toLowerCase().startsWith(n.toLowerCase()))!);
  for (const u of [att, av, hw]) u.status = 'board';
  att.models.forEach((m, i) => { m.x = 20 + i * 0.1; m.y = 20; });
  av.models.forEach((m) => { m.x = 28; m.y = 20; });
  hw.models.forEach((m, i) => { m.x = 27 + i * 0.1; m.y = 22; m.dead = true; });
  const before = att.models.filter((m) => !m.dead).reduce((n, m) => n + m.wounds, 0);
  fieryVengeance(s, att, hw);
  expect(s.log.some((l) => /Fiery Vengeance: .* shoots/.test(l.text))).toBe(true);
  const n = s.log.length;
  fieryVengeance(s, att, hw);
  expect(s.log.length).toBe(n);
  expect(att.models.filter((m) => !m.dead).reduce((x, m) => x + m.wounds, 0)).toBeLessThanOrEqual(before);
});
