import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTransport, riderSpace } from './army';
import type { ArmyList, FactionData } from './types';

const AM = JSON.parse(fs.readFileSync('public/data/factions/AM.json', 'utf8')) as FactionData;
const list = (models: number): ArmyList => ({ name: 't', factionId: 'AM', battleSize: 'incursion', detachments: [], units: [{ uid: 'bg', datasheet: 'Bullgryn Squad', models, pts: 200 }] });
const info = (name: string) => parseTransport(AM.datasheets.find((d) => d.name === name)?.transport)!;

describe('slots a squad needs in a transport that is not in the army yet', () => {
  it('6 Bullgryn take 3 slots each: 18 against the 12 of a Chimera or a Taurox', () => {
    for (const t of ['Chimera', 'Taurox']) {
      const r = riderSpace(list(6), AM, info(t), 'bg');
      expect(r.why).toBeNull();
      expect(r.n).toBe(18);
      expect(r.n).toBeGreaterThan(info(t).capacity);
    }
  });
  it('3 Bullgryn need 9 and fit in 12', () => {
    expect(riderSpace(list(3), AM, info('Chimera'), 'bg').n).toBe(9);
  });
});
