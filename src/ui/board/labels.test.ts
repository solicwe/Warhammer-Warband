import { describe, expect, it } from 'vitest';
import { around, endsOf, LINE, linesOf, NAME, place, sizeOf, type Box } from './labels';

const VIEW: Box = { x: 0, y: 0, w: 400, h: 600 };
const words = (id: string, b: Box, must = false) => ({ id, w: 80, h: 16, at: around(b, 80, 16), must });
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('words on the map', () => {
  it('stand above what they name, inside the view, and below it at the upper edge', () => {
    const mid = place([words('a', { x: 200, y: 300, w: 40, h: 40 })], [], VIEW).get('a')!;
    expect(mid).toEqual({ x: 180, y: 280 });
    const unit = { x: 0, y: 5, w: 40, h: 40 }, top = place([words('a', unit)], [unit], VIEW).get('a')!;
    expect(top.x).toBeGreaterThanOrEqual(0);
    expect(hit({ ...top, w: 80, h: 16 }, unit)).toBe(false);
  });
  it('stand on the end of a slanting row, not over the empty corner of its box', () => {
    const row = Array.from({ length: 10 }, (_, i) => ({ x: 40 + i * 30, y: 400 - i * 20, r: 12 }));
    const [up, down] = around({ x: 28, y: 208, w: 294, h: 204 }, 200, 16, endsOf(row));
    expect(up).toEqual({ x: row[9].x - 100, y: 188 });
    expect(down.x).toBe(row[0].x - 100);
    // a level row, or a block: over its middle
    expect(endsOf(row.map((m) => ({ ...m, y: 0 }))).up).toBe(175);
  });
  it('never cover each other: the less important one moves or is left out', () => {
    const a = { x: 200, y: 300, w: 40, h: 40 }, near = [0, 6, 12, 18, 24, 30].map((d, i) => words(`${i}`, { ...a, x: a.x + d }));
    const at = [...place(near, [], VIEW).values()].map((p) => ({ ...p, w: 80, h: 16 }));
    expect(at.length).toBeGreaterThan(1);
    at.forEach((p, i) => at.slice(0, i).forEach((q) => expect(hit(p, q)).toBe(false)));
  });
  it('stay off the models, but what must be shown is shown', () => {
    const unit = { x: 200, y: 300, w: 40, h: 40 }, crowd = { x: 0, y: 0, w: 400, h: 600 };
    expect(place([words('a', unit)], [crowd], VIEW).size).toBe(0);
    expect(place([words('a', unit, true)], [crowd], VIEW).size).toBe(1);
  });
  it('facts break into lines between them, and the rest are counted', () => {
    const facts = Array.from({ length: 12 }, (_, i) => ({ text: `Some fact ${i}` })), lines = linesOf(facts, 190, 2);
    expect(lines).toHaveLength(2);
    expect(lines.flat().length - 1 + Number(lines[1][lines[1].length - 1].text.slice(1))).toBe(12);
    expect(sizeOf({ name: 'Name' }, lines).h).toBe(NAME + 3 + 2 * LINE);
  });
});
