import fs from 'node:fs';
import { expect, it } from 'vitest';
import { createGame, tightFormation } from './game';
import { bodyAt, gap } from './geometry';
import { alive } from './state';
import type { ArmyList } from './types';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8'));
const list = (f: string, d: string, n: number): ArmyList => ({ name: 't', factionId: f, battleSize: 'strike', detachments: [], units: [{ uid: 'x', datasheet: d, models: n, pts: 0 }] } as never);

// The shape "Tight" (owner, 22 Dec 2026): every model touches another and none overlap, round and large bases alike.
it('packs a unit with every base touching another and none overlapping', () => {
  const s = createGame({ lists: [list('SM', 'Intercessor Squad', 10), list('TS', 'Sekhetar Robots', 4)], factions: [load('SM'), load('TS')], names: ['a', 'b'] });
  for (const u of s.units) {
    const at = tightFormation(u, { x: 22, y: 30 });
    const bases = alive(u).map((m) => bodyAt(m, at.get(m.id)!));
    expect(bases.length).toBeGreaterThan(1);
    bases.forEach((a, i) => {
      const near = bases.filter((_, j) => j !== i).map((b) => gap(a, b));
      expect(Math.min(...near)).toBeGreaterThanOrEqual(0);
      expect(Math.min(...near)).toBeLessThan(0.1);
    });
  }
});
