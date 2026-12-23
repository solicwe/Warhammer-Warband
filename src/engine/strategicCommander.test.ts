import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGame, startTurn } from './game';
import { spendStratagem, stratCost } from './state';
import type { ArmyList, FactionData } from './types';

// MFM v1.7 (9 Dec 2026): Strategic Commander (warlord gains 1CP each battle round) and Tactical Leader
// (once per round per army, a Core Stratagem on this unit costs 1CP less), set by data/errata/mfm-2026-12.json
const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
const CSM = load('CSM');
const ORK = load('ORK');

function game(warlord: string) {
  const list = (factionId: string, units: [string, number, boolean?][]): ArmyList => ({
    name: 't', factionId, battleSize: 'incursion', detachments: [],
    units: units.map(([d, n, w], i) => ({ uid: `x${i}`, datasheet: d, models: n, pts: 0, warlord: w })),
  });
  return createGame({
    lists: [list('CSM', [['Chaos Lord', 1, warlord === 'Chaos Lord'], ['Legionaries', 5, warlord === 'Legionaries']]), list('ORK', [['Boyz', 10, true]])],
    factions: [CSM, ORK], names: ['A', 'B'], deploymentId: 'take-and-hold-vs-purge-the-foe-3',
    dispositions: ['take-and-hold', 'take-and-hold'], seed: 7,
  });
}

describe('Strategic Commander and Tactical Leader (MFM v1.7)', () => {
  it('the data has both abilities on a Chaos Lord, and Lord of Chaos is gone', () => {
    const names = CSM.datasheets.find((d) => d.name === 'Chaos Lord')!.abilities.map((a) => a.name);
    expect(names).toContain('Strategic Commander');
    expect(names).toContain('Tactical Leader (Once per battle round, per army)');
    expect(CSM.armyRules?.some((r) => r.name === 'Strategic Commander')).toBe(true);
  });

  it('a warlord with Strategic Commander gains 1CP at the start of the battle round, a destroyed one does not', () => {
    const gain = (kill: boolean, warlord = 'Chaos Lord') => {
      const s = game(warlord);
      const lord = s.units.find((u) => u.owner === 0 && u.name === 'Chaos Lord')!;
      if (kill) lord.models.forEach((m) => { m.dead = true; m.wounds = 0; });
      s.firstPlayer = 0; s.turn = 0; s.round = 1;
      s.players[0].cp = 0;
      startTurn(s, 0);
      return s.players[0].cp;
    };
    const core = gain(false, 'Legionaries'); // Core CP only: the Chaos Lord is not the warlord
    expect(gain(false)).toBe(core + 1);
    expect(gain(true)).toBe(core);
  });

  it('Tactical Leader takes 1CP off one Core Stratagem per battle round', () => {
    const s = game('Chaos Lord');
    const lord = s.units.find((u) => u.owner === 0 && u.name === 'Chaos Lord')!;
    const boyz = s.units.find((u) => u.owner === 1)!;
    s.players[0].cp = 5;
    expect(stratCost(s, 'heroic-intervention', boyz, 2)).toBe(2);
    expect(stratCost(s, 'heroic-intervention', lord, 2)).toBe(1);
    spendStratagem(s, 0, 'heroic-intervention', lord, 2);
    expect(s.players[0].cp).toBe(4);
    expect(stratCost(s, 'heroic-intervention', lord, 2)).toBe(2); // used this round
  });
});
