import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGame, placeUnit, formationAt } from './game';
import { hasLos, hasCover } from './visibility';
import { cpWorth } from '../ai/botStrats';
import { PRESETS } from '../ui/presets';
import type { FactionData, GameState, Pt, TerrainPiece, UnitState } from './types';

function loadFaction(id: string): FactionData {
  const file = path.join(process.cwd(), 'public', 'data', 'factions', `${id}.json`);
  return JSON.parse(fs.readFileSync(file, 'utf8')) as FactionData;
}

function putOnBoard(s: GameState, u: UnitState, pos: Pt) {
  placeUnit(s, u, formationAt(u, pos));
  u.status = 'board';
  u.setUpTurn = -10;
}

function createRuin(id: string, x0: number, y0: number, x1: number, y1: number, category: TerrainPiece['category'] = 'dense'): TerrainPiece {
  return {
    id,
    kind: 'ruin',
    label: id,
    category,
    height: 5,
    poly: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
    walls: [],
  };
}

describe('Line of sight, cover and stratagem summary', () => {
  const SM = loadFaction('SM');
  const ORK = loadFaction('ORK');

  describe('Part 2: True LoS & Terrain Footprint Matrix', () => {
    it('strictly enforces the 4-case LoS and Cover matrix', () => {
      const s = createGame({
        lists: [PRESETS.SM, PRESETS.ORK],
        factions: [SM, ORK],
        names: ['Player 1', 'Player 2'],
        seed: 42,
      });

      // Footprint 1 from (15, 10) to (25, 30)
      const ruin1 = createRuin('ruin-1', 15, 10, 25, 30, 'dense');
      s.terrain = [ruin1];

      const sm = s.units.find((u) => u.owner === 0)!;
      const ork = s.units.find((u) => u.owner === 1)!;

      const mSm = sm.models[0];
      const mOrk = ork.models[0];

      // Case 1: Attacker outside + Target outside + Ray crosses Footprint => BLOCKED
      putOnBoard(s, sm, { x: 5, y: 20 });
      putOnBoard(s, ork, { x: 35, y: 20 });
      expect(hasLos(s, mSm, mOrk)).toBe(false);

      // Case 2: Attacker outside + Target inside Footprint => LoS ESTABLISHED, Target gains Benefit of Cover
      putOnBoard(s, sm, { x: 5, y: 20 });
      putOnBoard(s, ork, { x: 20, y: 20 });
      expect(hasLos(s, mSm, mOrk)).toBe(true);
      expect(hasCover(s, mSm, ork)).toBe(true);

      // Case 3: Attacker inside Footprint + Target outside Footprint => LoS ESTABLISHED, Target does NOT gain Cover from that footprint
      putOnBoard(s, sm, { x: 20, y: 20 });
      putOnBoard(s, ork, { x: 5, y: 20 });
      expect(hasLos(s, mSm, mOrk)).toBe(true);
      expect(hasCover(s, mSm, ork)).toBe(false);

      // Case 4: Attacker inside Footprint + Target inside SAME Footprint => LoS ESTABLISHED, Target does NOT gain Cover from shared footprint
      putOnBoard(s, sm, { x: 18, y: 20 });
      putOnBoard(s, ork, { x: 22, y: 20 });
      expect(hasLos(s, mSm, mOrk)).toBe(true);
      expect(hasCover(s, mSm, ork)).toBe(false);
    });
  });

  describe('Part 4: Standard CP spending', () => {
    it('assesses CP worth', () => {
      const s = createGame({
        lists: [PRESETS.SM, PRESETS.ORK],
        factions: [SM, ORK],
        names: ['Player', 'Bot'],
        seed: 42,
      });

      // Standard mode evaluates CP carefully
      expect(cpWorth(s, 1)).toBeGreaterThanOrEqual(3);
    });
  });
});
