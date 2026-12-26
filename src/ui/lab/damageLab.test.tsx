import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Army } from '../library';
import { DamageLab } from './DamageLab';

const army = (id: string, name: string, factionId: string, ...units: string[]): Army =>
  ({ id, name, factionId, battleSize: 'strike-force', detachments: [], updatedAt: 1, units: units.map((datasheet, i) => ({ uid: `u${i}`, datasheet, models: 5, pts: 100 })) });
const page = (...armies: Army[]) => renderToStaticMarkup(<DamageLab armies={armies} index={null} />);

describe('Damage Lab screen', () => {
  it('starts with a target and says what is missing', () => {
    const html = page(army('a', 'Marines', 'SM', 'Intercessor Squad'), army('b', 'Sons', 'TS', 'Rubric Marines'));
    expect(html).toContain('Army of the attackers: Sons');
    expect(html).toContain('Army of the target: Marines');
    expect(html).toContain('Intercessor Squad');
    expect(html).toContain('Choose the attackers first.');
  });
  it('asks for an army while none has a unit', () => {
    expect(page()).toContain('Make an army with a unit in it first');
    expect(page(army('a', 'Empty', 'SM'))).toContain('Make an army with a unit in it first');
  });
  it('tells two rosters of the same name apart by their points', () => {
    const html = page(army('a', 'Marines', 'SM', 'Intercessor Squad'), army('b', 'Marines', 'SM', 'Intercessor Squad', 'Hellblaster Squad'));
    expect(html).toContain('Marines (100 pts)');
    expect(html).toContain('Marines (200 pts)');
  });
});
