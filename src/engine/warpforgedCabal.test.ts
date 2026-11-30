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
  s.attack = { attackerId: V.id, targetId: T.id, kind: 'shoot' } as never;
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
