import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DamageLab } from './DamageLab';
import type { Army } from './library';

const army = (id: string, name: string, factionId: string, datasheet: string): Army => ({ id, name, factionId, battleSize: 'strike-force', detachments: [], updatedAt: 1, units: [{ uid: 'u', datasheet, models: 5, pts: 100 }] });

describe('Damage Lab screen', () => {
  it('lists the rosters of the player as target and attackers', () => {
    const html = renderToStaticMarkup(<DamageLab armies={[army('a', 'Marines', 'SM', 'Intercessor Squad'), army('b', 'Sons', 'TS', 'Rubric Marines')]} onBack={() => {}} />);
    expect(html).toContain('Damage Lab');
    expect(html).toContain('Target');
    expect(html).toContain('Attackers');
    expect(html).toContain('Marines');
    expect(html).toContain('Sons');
    expect(html).toContain('Intercessor Squad');
    expect(html).toContain('Shoot');
  });
  it('asks for a roster when there is none', () => {
    expect(renderToStaticMarkup(<DamageLab armies={[]} onBack={() => {}} />)).toContain('Make an army first');
  });
});
