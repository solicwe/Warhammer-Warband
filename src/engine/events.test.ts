// Faction rules reached through the event bus (src/factions/index.ts) from every path of the game loop.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeDarkPact } from '../factions/darkPacts';
import { maleficSurge } from '../factions/knights';
import { actsOfUnit } from '../rules-engine/activations';
import { PRESETS } from '../ui/presets';
import { createGame, rollBattleShock } from './game';
import type { FactionData, GameState, PlayerId, UnitState } from './types';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;

describe('faction hooks', () => {
  it('Power from Pain: an enemy failing a Command phase Battle-shock test gives the Drukhari a Pain token', () => {
    const s = createGame({ lists: [PRESETS.DRU, PRESETS.SM], factions: [load('DRU'), load('SM')], names: ['A', 'B'], seed: 3 });
    const u = s.units.find((x) => x.owner === 1)!;
    u.status = 'board';
    s.players[0].painTokens = 0;
    s.shockTests.push({ unitId: u.id, mod: -20, passed: null, result: null });
    rollBattleShock(s, u.id);
    expect(s.shockTests.find((t) => t.unitId === u.id)!.passed).toBe(false);
    expect(s.players[0].painTokens).toBe(1);
  });

  it('Channelled Force (Banishers): a Grey Knights unit selected to fight can take a Leadership test for [LETHAL HITS] / [SUSTAINED HITS 1]', () => {
    const acts = (det: string) => {
      const s = createGame({ lists: [{ ...PRESETS.GK, detachments: [det] }, PRESETS.CD], factions: [load('GK'), load('CD')], names: ['A', 'B'], seed: 3 });
      const A = s.units.find((u) => u.owner === 0)!;
      return actsOfUnit(s, A).filter((d) => d.spec.when === 'selectedToFight' && d.spec.ldTest);
    };
    expect(acts('Warpbane Task Force').length).toBe(0);
    expect(acts('Banishers').length).toBe(2);
  });
});


describe('Command Re-roll (15.02) is for the rolls its card lists', () => {
  const setup = (bots: PlayerId[] = []) => {
    const s = createGame({ lists: [PRESETS.SM, PRESETS.ORK], factions: [load('SM'), load('ORK')], names: ['A', 'B'], seed: 9 } as never), u = s.units.find((x) => x.owner === 0)!;
    u.models.forEach((m) => { m.profile.Ld = 13; }); // out of reach of 2D6: every test fails
    s.players[0].cp = 3; s.bots = bots;
    return { s, u };
  };
  const wounds = (u: UnitState) => u.models.reduce((a, m) => a + m.wounds, 0);

  it('a failed Leadership test counts at once, for a person and a bot: no question, no CP spent', () => {
    for (const bots of [[], [0]] as PlayerId[][]) for (const test of [(s: GameState, u: UnitState) => makeDarkPact(s, u, 'lethal hits'), maleficSurge]) {
      const { s, u } = setup(bots), before = wounds(u);
      test(s, u);
      expect([s.window ?? null, s.players[0].cp, wounds(u) < before]).toEqual([null, 3, true]);
    }
  });

  it('a Battle-shock test is rolled once', () => {
    const { s, u } = setup([0]);
    s.shockTests = [{ unitId: u.id, result: null, passed: null }];
    rollBattleShock(s, u.id);
    expect([s.shockTests[0].passed, u.battleShocked, s.players[0].cp]).toEqual([false, true, 3]);
  });
});
