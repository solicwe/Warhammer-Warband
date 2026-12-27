// Several units of one datasheet in an army: they are told apart by a number, and an aura or "one or more units with this
// ability" counts once, however many of them stand there (Core Rules 22.01).
import { describe, expect, it } from 'vitest';
import { bestLd, ocOf, unitFlags } from '../rules-engine/effects';
import { endPhase, sanitizeGameState } from './game';
import { addUnit, numberUnits, plainName, unitById } from './state';
import { game, put } from './testGame';

const names = (s: ReturnType<typeof game>, p = 0) => s.units.filter((u) => u.owner === p).map((u) => u.name);

describe('units of one name', () => {
  const marines = () => game({ id: 'SM', units: [['Captain', 1, { attachTo: 'x1' }], ['Intercessor Squad', 5], ['Captain', 1], ['Reiver Squad', 5], ['Reiver Squad', 5], ['Intercessor Squad', 5]] });

  it('have a number, joined to a squad or alone; a name that begins like no other has none', () => {
    const s = marines();
    expect(names(s).sort()).toEqual(['Captain 1 + Intercessor Squad', 'Captain 2', 'Intercessor Squad', 'Reiver Squad 1', 'Reiver Squad 2']);
    expect(names(s, 1)).toEqual(['Boyz']);
    expect(plainName(s.units.find((u) => u.name.includes(' + '))!)).toBe('Captain + Intercessor Squad');
  });

  it('keep it for the battle, and a unit that joins later gets the next one', () => {
    const s = marines(), before = names(s);
    numberUnits(s.units);
    expect(names(s)).toEqual(before);
    unitById(s, s.units.find((u) => u.name === 'Reiver Squad 1')!.id).status = 'destroyed';
    addUnit(s, { ...structuredClone(s.units.find((u) => u.name === 'Reiver Squad 2')!), id: 'late' });
    expect(unitById(s, 'late').name).toBe('Reiver Squad 3');
    expect(names(s).filter((n) => n.startsWith('Reiver'))).toEqual(['Reiver Squad 1', 'Reiver Squad 2', 'Reiver Squad 3']);
  });

  it('get their numbers when an older battle is loaded', () => {
    const s = marines();
    for (const u of s.units) u.name = plainName(u);
    expect(names(sanitizeGameState(s)).filter((n) => n.startsWith('Reiver'))).toEqual(['Reiver Squad 1', 'Reiver Squad 2']);
  });
});

describe('an ability that two units have', () => {
  it('an aura that weakens the enemy counts once (Terror Troops)', () => {
    const s = game({ id: 'SM', units: [['Reiver Squad', 5], ['Reiver Squad', 5]] });
    const boyz = put(s, 'p1-x0', { x: 22, y: 30 }), oc = () => ocOf(s, boyz)(boyz.models[4]);
    expect(oc()).toBe(2);
    put(s, 'p0-x0', { x: 22, y: 26 });
    expect(oc()).toBe(1);
    put(s, 'p0-x1', { x: 22, y: 34 });
    expect(oc()).toBe(1);
  });

  it('the longer reach of an Enhancement does not make it count twice (Fear Incarnate, Master Repugnomancer)', () => {
    const s = game({ id: 'DRU', det: 'Covenite Coterie', units: [['Haemonculus', 1], ['Haemonculus', 1]], enh: { 1: 'Master Repugnomancer (Aura)' } });
    const boyz = put(s, 'p1-x0', { x: 22, y: 30 }), ld = bestLd(boyz, s);
    put(s, 'p0-x1', { x: 22, y: 22 });
    expect(bestLd(boyz, s)).toBe(ld + 1);
    put(s, 'p0-x0', { x: 22, y: 26 });
    expect(bestLd(boyz, s)).toBe(ld + 1);
  });

  it('the stronger form of an aura counts when one of the units has it, whichever comes first (Neurostatic Interference)', () => {
    for (const [near, far] of [['p0-x0', 'p0-x1'], ['p0-x1', 'p0-x0']]) {
      const s = game({ id: 'AdM', units: [['Sicarian Infiltrators', 5], ['Sicarian Infiltrators', 5], ['Skitarii Rangers', 10]] });
      const boyz = put(s, 'p1-x0', { x: 22, y: 30 });
      put(s, far, { x: 22, y: 36 });
      expect(unitFlags(s, boyz).testBonus).toBe(-1);
      put(s, near, { x: 22, y: 24 });
      put(s, 'p0-x2', { x: 22, y: 18 });
      expect(unitFlags(s, boyz).testBonus).toBe(-2);
    }
  });

  it.each(['TS', 'CD'])('%s: an aura that needs a model in its own unit asks its own unit (Sullen Malevolence)', (id) => {
    const s = game({ id, units: [['Blue Horrors', 10]] });
    const boyz = put(s, 'p1-x0', { x: 22, y: 30 }), ld = bestLd(boyz, s), horrors = put(s, 'p0-x0', { x: 22, y: 25 });
    expect(bestLd(boyz, s)).toBe(ld + 1);
    for (const m of horrors.models) if (m.name.includes('Blue')) m.dead = true;
    expect(bestLd(boyz, s)).toBe(ld);
  });

  it('each enemy near one or more of them takes one Battle-shock test at the start of the Fight phase (Terrifying Assault)', () => {
    const s = game({ id: 'CSM', units: [['Raptors', 5], ['Raptors', 5]] });
    put(s, 'p1-x0', { x: 22, y: 30 });
    put(s, 'p0-x0', { x: 22, y: 27 });
    put(s, 'p0-x1', { x: 22, y: 33 });
    s.phase = 'charge';
    endPhase(s);
    expect(s.phase).toBe('fight');
    expect(s.log.filter((l) => l.text.startsWith('Terrifying Assault') && l.text.includes('Boyz'))).toHaveLength(1);
  });
});
