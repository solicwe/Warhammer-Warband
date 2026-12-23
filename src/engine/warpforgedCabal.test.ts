// Thousand Sons, Warpforged Cabal: Warpfire Infusion. A Vehicle near a friendly Psyker re-rolls one Hit, one Wound and one Damage
// roll; otherwise one of the three; its Deadly Demise goes off on a 5+ near a Psyker (owner asked for a check, 30 Nov 2026).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { freeDiceNow } from '../rules-engine/activations';
import { unitFlags } from '../rules-engine/effects';
import { PRESETS } from '../ui/presets';
import { createGame, formationAt, placeUnit } from './game';
import type { ArmyList, FactionData } from './types';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
const TS = load('TS'), ORK = load('ORK');

function setup(psykerAt: number) {
  const list: ArmyList = { name: 't', factionId: 'TS', battleSize: 'incursion', detachments: ['Warpforged Cabal'], units: [
    { uid: 'v', datasheet: 'Chaos Predator Destructor', models: 1, pts: 140 },
    { uid: 'p', datasheet: 'Infernal Master', models: 1, pts: 100 },
  ] };
  const s = createGame({ lists: [list, PRESETS.ORK], factions: [TS, ORK], names: ['A', 'B'], seed: 5 });
  s.round = 2; s.turn = 1; s.phase = 'shooting'; s.active = 0;
  const V = s.units.find((u) => u.owner === 0 && u.name.includes('Predator'))!;
  const P = s.units.find((u) => u.owner === 0 && u.name.includes('Infernal Master'))!;
  const T = s.units.find((u) => u.owner === 1)!;
  placeUnit(s, V, formationAt(V, { x: 22, y: 30 }));
  placeUnit(s, P, formationAt(P, { x: 22 + psykerAt, y: 30 }));
  placeUnit(s, T, formationAt(T, { x: 22, y: 12 }));
  s.attack = { attackerId: V.id, targetId: T.id, kind: 'shoot', pools: [], idx: 0 } as never;
  return { s, V };
}

describe('Warpforged Cabal: Warpfire Infusion', () => {
  it('near a Psyker: a Hit and a Wound re-roll (and Damage); Deadly Demise on 5+', () => {
    const { s, V } = setup(4);
    const labels = freeDiceNow(s).map((d) => d.stage);
    expect(labels).toContain('hit');
    expect(labels).toContain('wound');
    expect(unitFlags(s, V).deadlyDemiseOn).toBe(5);
  });
  it('far from a Psyker: one re-roll only, Deadly Demise stays on a 6', () => {
    const { s, V } = setup(20);
    const d = freeDiceNow(s);
    expect(d.length).toBeGreaterThan(0);
    expect(new Set(d.map((x) => x.bag)).size).toBe(1);
    expect(unitFlags(s, V).deadlyDemiseOn).toBe(6);
  });
});

// Sekhetar Cohort, Ensorcelled Animus (owner asked, 1 Dec 2026): a Thousand Sons Psyker gives Sekhetar Robots within 12" +1 WS
// (the characteristic, not a +1 to the Hit roll). Sekhetar Robots are no Psykers, so they do not give it to themselves.
import { effectsFor } from '../rules-engine/effects';
describe('Sekhetar Cohort: Infusion (Aura)', () => {
  const build = (gap: number) => {
    const list: ArmyList = { name: 't', factionId: 'TS', battleSize: 'incursion', detachments: ['Sekhetar Cohort'], units: [
      { uid: 'r', datasheet: 'Sekhetar Robots', models: 2, pts: 140 },
      { uid: 'p', datasheet: 'Infernal Master', models: 1, pts: 100 },
    ] };
    const s = createGame({ lists: [list, PRESETS.ORK], factions: [TS, ORK], names: ['A', 'B'], seed: 5 });
    const R = s.units.find((u) => u.owner === 0 && u.name.includes('Sekhetar'))!;
    const P = s.units.find((u) => u.owner === 0 && u.name.includes('Infernal Master'))!;
    placeUnit(s, R, formationAt(R, { x: 22, y: 30 }));
    placeUnit(s, P, formationAt(P, { x: 22 + gap, y: 30 }));
    return { s, R };
  };
  it('a Psyker within 12": +1 WS for the Robots', () => {
    const { s, R } = build(8);
    expect(effectsFor(s, R).some((a) => a.e.skill === 1 && a.e.attack === 'melee')).toBe(true);
  });
  it('a Psyker beyond 12", or none: nothing', () => {
    const { s, R } = build(30);
    expect(effectsFor(s, R).some((a) => a.e.skill === 1 && a.e.attack === 'melee')).toBe(false);
  });
  it('the Robots are no Psykers: alone they give themselves nothing', () => {
    const { s, R } = build(8);
    s.units.find((u) => u.owner === 0 && u.name.includes('Infernal Master'))!.models.forEach((m) => { m.dead = true; });
    expect(effectsFor(s, R).some((a) => a.e.skill === 1)).toBe(false);
  });
});

// Rules whose card says "+1 BS" / "+1 WS" improve the characteristic (an effect `skill`), not the Hit roll (`hit`): the two
// differ once other Hit modifiers apply (1 Dec 2026, owner: "check the other rules too"; Ensorcelled Animus was the first found).
describe('cards that say +1 BS / +1 WS use skill, not hit', () => {
  const read = (f: string) => fs.readFileSync(f, 'utf8');
  const block = (text: string, name: string) => { const i = text.indexOf(`"${name}"`); expect(i, name).toBeGreaterThanOrEqual(0); return text.slice(i, i + 700); };
  const cases: [string, string][] = [
    ['data/detachment-rules.json', 'Sacred Champions'], ['data/detachment-rules.json', 'Assisted Targeting (Aura)'],
    ['data/abilities/QI.json', 'Knight of the Opus Machina (Aura)'], ['data/abilities/WE.json', 'Gore-Stained Veterans'],
    ['data/stratagems/SM.json', 'MURDEROUS FUSILLADE'], ['data/abilities/TS.json', 'Occulus Infernum'],
  ];
  for (const [f, n] of cases) it(n, () => { const b = block(read(f), n).split(/\n \{?"[A-Z]/)[0]; expect(b).toContain('"skill": 1'); expect(b).not.toMatch(/"hit": 1/); });
});


// A real fight (1 Dec 2026, owner: "the +1 WS of the Sekhetar does not show"): the melee pool took the better WS but never wrote
// the note, so the dice tray showed nothing.
import { buildFightPools } from './attack';
describe('Sekhetar Cohort in a fight', () => {
  const fight = (gap: number) => {
    const list: ArmyList = { name: 't', factionId: 'TS', battleSize: 'incursion', detachments: ['Sekhetar Cohort'], units: [
      { uid: 'r', datasheet: 'Sekhetar Robots', models: 2, pts: 140 },
      { uid: 'p', datasheet: 'Infernal Master', models: 1, pts: 100 },
    ] };
    const s = createGame({ lists: [list, PRESETS.ORK], factions: [TS, ORK], names: ['A', 'B'], seed: 5 });
    s.round = 2; s.turn = 1; s.phase = 'fight'; s.active = 0;
    const R = s.units.find((u) => u.owner === 0 && u.name.includes('Sekhetar'))!;
    const P = s.units.find((u) => u.owner === 0 && u.name.includes('Infernal Master'))!;
    const T = s.units.find((u) => u.owner === 1)!;
    placeUnit(s, R, formationAt(R, { x: 22, y: 30 }));
    placeUnit(s, P, formationAt(P, { x: 22 + gap, y: 30 }));
    placeUnit(s, T, formationAt(T, { x: 22, y: 27 }));
    const pools = buildFightPools(s, R.id, T.id).pools;
    return pools;
  };
  it('near a Psyker the Robots hit one step better and the dice tray says why', () => {
    const near = fight(8), far = fight(30);
    expect(near.length).toBeGreaterThan(0);
    const best = (ps: typeof near) => Math.min(...ps.map((p) => p.skill ?? 7));
    expect(best(near)).toBe(best(far) - 1);
    expect(near.some((p) => /\+1 WS/.test(p.skillNote))).toBe(true);
    expect(far.some((p) => /\+1 WS/.test(p.skillNote))).toBe(false);
  });
});

// Owner, 1 Dec 2026: the card showed WS 2+ (printed 4+) with two Psykers near. The same ability from two bearers does not stack.
describe('Sekhetar Cohort: two Psykers near', () => {
  it('+1 WS once, not once per Psyker', () => {
    const list: ArmyList = { name: 't', factionId: 'TS', battleSize: 'incursion', detachments: ['Sekhetar Cohort'], units: [
      { uid: 'r', datasheet: 'Sekhetar Robots', models: 2, pts: 140 },
      { uid: 'p', datasheet: 'Infernal Master', models: 1, pts: 100 },
      { uid: 'q', datasheet: 'Exalted Sorcerer', models: 1, pts: 95 },
    ] };
    const s = createGame({ lists: [list, PRESETS.ORK], factions: [TS, ORK], names: ['A', 'B'], seed: 5 });
    s.round = 2; s.turn = 1; s.phase = 'fight'; s.active = 0;
    const R = s.units.find((u) => u.owner === 0 && u.name.includes('Sekhetar'))!;
    const P = s.units.find((u) => u.owner === 0 && u.name.includes('Infernal Master'))!;
    const Q = s.units.find((u) => u.owner === 0 && u.name.includes('Exalted Sorcerer'))!;
    const T = s.units.find((u) => u.owner === 1)!;
    placeUnit(s, R, formationAt(R, { x: 22, y: 30 }));
    placeUnit(s, P, formationAt(P, { x: 22 + 8, y: 30 }));
    placeUnit(s, Q, formationAt(Q, { x: 22 - 8, y: 30 }));
    placeUnit(s, T, formationAt(T, { x: 22, y: 27 }));
    const ps = buildFightPools(s, R.id, T.id).pools;
    const base = Math.min(...ps.map((p) => p.profile.skill ?? 7));
    expect(Math.min(...ps.map((p) => p.skill ?? 7))).toBe(base - 1);
  });
});
