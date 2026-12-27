import { describe, expect, it } from 'vitest';
import { gap, pointInPoly, ptGap } from '../../engine/geometry';
import { outlines, pathOf, type Shape } from './outline';

const base = (x: number, y: number, r = 0.63): Shape => ({ x, y, r });

describe('outline', () => {
  it('runs at the asked distance round one base', () => {
    for (const b of [base(10, 10), { ...base(20, 12, 2), hw: 1.4, hl: 1.5, rot: 0.7 }]) {
      const [line, more] = outlines([b], 0.3);
      expect(more).toBeUndefined();
      for (const p of line) expect(ptGap(b, p)).toBeCloseTo(0.3, 1);
    }
  });

  it('keeps clear of the corners of a hull, which stick out of the oval the rules measure', () => {
    const hull: Shape = { ...base(20, 20, 2.4), hw: 1.9, hl: 1.6, hull: true };
    const [line] = outlines([hull], 0.3), corner = { x: 20 + 1.6 + 1.9 - 0.1, y: 20 + 1.9 - 0.45 };
    expect(ptGap(hull, corner)).toBeGreaterThan(0.1);
    expect(pointInPoly(corner, line)).toBe(true);
  });

  it('draws one line round a unit in coherency, without holes, and a second one round a model left behind', () => {
    const squad = Array.from({ length: 12 }, (_, i) => base(10 + (i % 4) * 3, 10 + Math.floor(i / 4) * 3));
    expect(gap(squad[0], squad[1])).toBeGreaterThan(1.5);
    const lines = outlines(squad, 0.3, 2);
    expect(lines.length).toBe(1);
    for (const m of squad) expect(pointInPoly(m, lines[0])).toBe(true);
    expect(outlines([...squad, base(30, 10)], 0.3, 2).length).toBe(2);
  });

  it('is the edge of everything in range of a group: outside every circle, on one of them', () => {
    const foes = [base(10, 10), base(14, 11), base(25, 9), base(12, 17)], lines = outlines(foes, 3);
    expect(lines.length).toBeGreaterThan(1);
    for (const p of lines.flat()) expect(Math.min(...foes.map((f) => ptGap(f, p)))).toBeCloseTo(3, 0);
    // a hole that all of them leave open is part of the edge
    const ring = Array.from({ length: 10 }, (_, i) => base(20 + 6 * Math.cos((i * Math.PI) / 5), 20 + 6 * Math.sin((i * Math.PI) / 5)));
    expect(outlines(ring, 2).length).toBe(2);
  });

  it('takes a distance for each base: one shape round enemies that must be kept further from than others', () => {
    const foes = [base(10, 10), base(16, 10)], far = [8, 3], lines = outlines(foes, far);
    expect(lines.length).toBe(1);
    for (const p of lines[0]) expect(Math.min(...foes.map((f, i) => ptGap(f, p) - far[i]))).toBeCloseTo(0, 0);
  });

  it('gives a closed path', () => {
    expect(pathOf(outlines([base(5, 5)], 0.3))).toMatch(/^M[\d. ]+(Q[\d. ]+)+Z$/);
    expect(pathOf(outlines([], 1))).toBe('');
  });
});
