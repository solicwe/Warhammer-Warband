import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Army } from '../library';
import { DamageLab } from './DamageLab';
import { RulesSheet } from './RuleSheets';
import type { Lab } from './useLab';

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
  it('one army on both sides: each side has rules of its own, and says what they do', () => {
    const info = { choices: [{ rule: 'Pact', label: 'Pact', pick: 1, options: [{ id: 'x', name: 'Fury', text: 'It hits harder.', why: null }] }], rituals: [], log: [], mark: null };
    const faction = { armyRules: [{ name: 'Dark Pacts', text: 'Text.' }], detachments: [{ name: 'Raiders', rules: [{ name: 'Swift', text: 'Text.' }] }] };
    const sides = (rules: object) => {
      const lab = { p: { rules }, picked: [1], listOf: () => ({ detachments: ['Raiders'] }), factionOf: () => faction, run: { info: { rules: [{ id: 'a', name: 'Sons', info }, { id: 'a', name: 'Sons', target: true, info }] } } };
      return renderToStaticMarkup(<RulesSheet lab={lab as unknown as Lab} onClose={() => {}} />).split('Sons, target');
    };
    const off = /aria-checked="false"/, picked = /aria-pressed="true"[^]*It hits harder/;
    const [attackers, target] = sides({ a: { off: true } });
    expect([off.test(attackers), off.test(target)]).toEqual([true, false]);
    const chosen = sides({ 'a:target': { picks: { Pact: ['x'] } } });
    expect(chosen.map((x) => picked.test(x))).toEqual([false, true]);
    expect(target).toMatch(/Rules text.*2/);
  });
  it('tells two rosters of the same name apart by their points', () => {
    const html = page(army('a', 'Marines', 'SM', 'Intercessor Squad'), army('b', 'Marines', 'SM', 'Intercessor Squad', 'Hellblaster Squad'));
    expect(html).toContain('Marines (100 pts)');
    expect(html).toContain('Marines (200 pts)');
  });
});
