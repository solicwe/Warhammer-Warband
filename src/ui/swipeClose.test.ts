import { expect, it } from 'vitest';
import { draggedFarEnough, startsOnBar } from './swipeClose';

it('a drag from the top bar, far enough down, closes a sheet', () => {
  expect(startsOnBar(110, 100)).toBe(true);
  expect(startsOnBar(300, 100)).toBe(false);
  expect(draggedFarEnough(110, 200)).toBe(true);
  expect(draggedFarEnough(110, 130)).toBe(false);
  expect(draggedFarEnough(200, 110)).toBe(false);
});
