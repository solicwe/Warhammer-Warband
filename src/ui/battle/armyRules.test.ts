import { describe, expect, it } from 'vitest';
import { game, put } from '../../engine/testGame';
import { withRuleCache } from '../../rules-engine/effects';
import { armyRows } from './armyRules';

describe('what holds for a whole army, as rows', () => {
  const rows = (s: ReturnType<typeof game>, p: 0 | 1) => withRuleCache(() => armyRows(s, p));

  it('names the rule, whom it helps and how, and only while it does', () => {
    const s = game({ id: 'ORK', det: 'War Horde', units: [['Boyz', 10], ['Gretchin', 11]] }, { id: 'SM', units: [['Intercessor Squad', 5]] });
    put(s, 'p0-x0', { x: 10, y: 10 }); put(s, 'p0-x1', { x: 30, y: 10 });
    expect(rows(s, 0)).toEqual([{ title: 'War Horde', sub: 'Every unit: [SUSTAINED HITS 1] in melee' }]);
    s.players[0].riledUntilTurn = s.turn;
    expect(rows(s, 0).map((r) => r.title)).toEqual(['Waaagh!', 'War Horde']);
    s.players[0].riledUntilTurn = s.turn - 1;
    expect(rows(s, 0).map((r) => r.title)).toEqual(['War Horde']);
    expect(rows(s, 1)).toEqual([]);
  });

  it('says how far the ground of the army reaches, and counts its points and tokens', () => {
    const s = game({ id: 'TS', det: 'Hexwarp Thrallband', units: [['Rubric Marines', 5]] }, { id: 'DRU', units: [['Kabalite Warriors', 10]] });
    s.objectives.forEach((o) => { o.controller = 0; });
    expect(rows(s, 0)).toEqual([{ title: 'Flow of Magic', sub: 'Own zone, No Man’s Land, enemy zone' }]);
    s.players[1].painTokens = 3;
    expect(rows(s, 1)).toEqual([expect.objectContaining({ title: 'Pain tokens', side: '3' })]);
  });
});
