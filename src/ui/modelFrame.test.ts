import { expect, it } from 'vitest';
import { modelFrame } from './portraits';

/** a white w x h picture with a dark block */
function picture(w: number, h: number, box: [number, number, number, number], back = 255) {
  const px = new Uint8ClampedArray(w * h * 4).fill(back);
  const [x0, y0, bw, bh] = box;
  for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) px.set([30, 30, 30, 255], (y * w + x) * 4);
  return px;
}

// owner, 22 Dec 2026: pictures with a small model in a wide white margin were not cropped
it('frames a small model on a light backdrop, and leaves a full or a busy picture alone', () => {
  const f = modelFrame(picture(100, 100, [40, 30, 20, 40]), 100, 100)!;
  expect(f.side).toBeCloseTo(44);
  expect([f.x + f.side / 2, f.y + f.side / 2]).toEqual([50, 50]);
  expect(modelFrame(picture(100, 100, [5, 5, 90, 90]), 100, 100)).toBeNull();
  expect(modelFrame(picture(100, 100, [40, 30, 20, 40], 80), 100, 100)).toBeNull();
});
