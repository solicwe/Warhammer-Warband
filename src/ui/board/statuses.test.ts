import { describe, expect, it } from 'vitest';
import { game, ORKS, put } from '../../engine/testGame';
import { useSmokescreen } from '../../engine/game';
import { heroFx } from '../../engine/state';
import { addTimed } from '../../rules-engine/effects';
import { signsOf, unitFacts } from './facts';
import { heldBy, statusesOf, withStatuses } from './statuses';

const table = () => {
  const s = game({ id: 'SM', units: [['Intercessor Squad', 5], ['Hellblaster Squad', 5], ['Eliminator Squad', 3]] }, { ...ORKS, units: [['Boyz', 10]] });
  for (const [i, u] of s.units.entries()) put(s, u.id, { x: 8 + i * 9, y: 30 });
  return s;
};
const told = (all: ReturnType<typeof withStatuses>) => all.map(({ e, gives }) => (e.kind === 'skill' ? [e.unitId, e.name, gives, e.style] : e.kind));

describe('what a unit was given is shown on the map', () => {
  it('names the rule and what it gives, whichever side the unit is on, and once', () => {
    const s = table(), [mine, , , foe] = s.units, had = heldBy(s);
    addTimed(s, foe, { e: { loneOperative: true }, label: 'KALEIDOSCOPIC TEMPEST', until: 'phase', by: 1 });
    addTimed(s, foe, { e: { defend: { fnp: 5 } }, label: 'KALEIDOSCOPIC TEMPEST', until: 'phase', by: 1 });
    addTimed(s, mine, { e: { hit: -1 }, label: 'Hypnotic Gaze (Psychic)', until: 'phase', by: 1 });
    expect(told(withStatuses(had, s, []))).toEqual([[mine.id, 'Hypnotic Gaze', '−1 to hit', 'waaagh'], [foe.id, 'Kaleidoscopic Tempest', 'Lone Operative, Feel No Pain 5+', 'shield']]);
    expect(withStatuses(heldBy(s), s, [])).toEqual([]);
    expect([signsOf(s, foe), signsOf(s, mine)].map((x) => x.map((y) => y.icon))).toEqual([['defence', 'hidden'], ['down']]);
  });

  it('says only what holds for the unit now', () => {
    const s = table(), u = s.units[0];
    for (const [c, fnp] of [['belowHalf', 5], ['!belowHalf', 6]] as const) addTimed(s, u, { e: { if: [c], defend: { fnp } }, label: 'Rapid Regeneration', until: 'phase', by: 0 });
    expect(statusesOf(s, u).map((x) => x.gives)).toEqual([['Feel No Pain 6+']]);
    expect(unitFacts(s, u).map((x) => x.text)).not.toContain('Feel No Pain 5+');
  });

  it('a Core Stratagem too', () => {
    const s = table(), u = s.units[2], had = heldBy(s);
    s.players[0].cp = 3;
    useSmokescreen(s, u);
    expect(told(withStatuses(had, s, []))).toEqual([[u.id, 'Smokescreen', 'In cover', 'shield']]);
  });

  it('puts the words on what the engine reports itself, and covers the map with no army-wide rule', () => {
    const s = game({ id: 'SM', units: Array.from({ length: 6 }, () => ['Intercessor Squad', 5]) }), had = heldBy(s);
    for (const [i, u] of s.units.entries()) { put(s, u.id, { x: 5 + i * 6, y: 40 }); addTimed(s, u, { e: { attacks: 1 }, label: 'Fury', until: 'turn', by: 0 }); }
    heroFx(s, s.units[0], 'Fury', false, undefined, true);
    const all = withStatuses(had, s, s.fx!).flatMap((x) => (x.e.kind === 'skill' ? [{ of: x.e.unitId, grand: !!x.e.grand, gives: x.gives }] : []));
    expect(all).toHaveLength(4);
    expect(all.filter((x) => x.of === s.units[0].id)).toEqual([{ of: s.units[0].id, grand: true, gives: '+1 Attacks' }]);
  });
});
