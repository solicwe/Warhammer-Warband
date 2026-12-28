import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { phaseKey } from '../../../engine/state';
import type { GameState } from '../../../engine/types';
import { pickedRows } from './pickPanel';

it('a pick stays on the sheet, a card changed for another one does not', () => {
  const s = { turn: 1, round: 1, phase: 'command', active: 0, players: [{ detachments: [] }, { detachments: [] }] } as unknown as GameState;
  const pick = (rule: string, key: string) => ({ at: phaseKey(s), q: { rule, key, player: 0 as const, of: 'option' as const, ids: ['new'], names: { new: 'The answer' } }, ids: ['new'] });
  s.picked = [pick('Behind Enemy Lines', 'redraw'), pick('Worthy Foes', 'other')];
  const page = renderToStaticMarkup(<>{pickedRows(s)}</>);
  expect(page).toContain('Worthy Foes');
  expect(page).not.toContain('Behind Enemy Lines');
});
