import { expect, it } from 'vitest';
import { goesAway } from './swipeClose';

it('a sheet or a page pulled far enough, or flicked, goes away; a slow short pull does not', () => {
  expect(goesAway(120, 0)).toBe(true);
  expect(goesAway(40, 0.9)).toBe(true);
  expect(goesAway(40, 0.1)).toBe(false);
  expect(goesAway(10, 2)).toBe(false);
});
