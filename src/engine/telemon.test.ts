import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { listPoints, dupTaxes } from './army';
import type { ArmyList, FactionData } from './types';

// Munitorum Field Manual v1.7 (9 Dec 2026): 290 pts, 320 from the 3rd copy
describe('Telemon Heavy Dreadnought Points Verification', () => {
  const AC = JSON.parse(fs.readFileSync('public/data/factions/AC.json', 'utf8')) as FactionData;
  const telemonSheet = AC.datasheets.find((d) => d.name === 'Telemon Heavy Dreadnought')!;

  it('has base cost of 290 pts and duplicate tax of +30 from unit 3', () => {
    expect(telemonSheet.points[0].options[0].pts).toBe(290);
    expect(telemonSheet.points[1]).toMatchObject({ label: 'YOUR 3RD+ UNIT COSTS', options: [{ models: 1, pts: 320 }] });
  });

  it('calculates 290 pts for the 1st and 2nd Telemon and 320 pts for the 3rd', () => {
    const unit = (uid: string) => ({ uid, datasheet: 'Telemon Heavy Dreadnought', models: 1, pts: 290 });
    const list: ArmyList = { name: 'Custodes List', factionId: 'AC', battleSize: 'strikeForce', detachments: [], units: [unit('t1'), unit('t2'), unit('t3')] };
    const taxes = dupTaxes(list, AC);
    expect(taxes.get('t1')).toBeUndefined();
    expect(taxes.get('t2')).toBeUndefined();
    expect(taxes.get('t3')).toBe(30);
    expect(listPoints(list, AC)).toBe(290 + 290 + 320);
  });
});
