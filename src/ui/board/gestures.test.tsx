// Fingers on the map, without a browser: the hook's own handlers get events made by hand and move a camera that only writes down.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { onWheelZoom, wheelFactor } from '../wheelZoom';
import type { BoardProps } from './Board';
import type { Camera, View } from './useCamera';
import { usePointers } from './usePointers';

const START: View = { x: 0, y: 0, w: 44, h: 60 };
let time = 0;
beforeEach(() => { time = 1000; vi.stubGlobal('requestAnimationFrame', (f: () => void) => { f(); return 0; }); vi.stubGlobal('cancelAnimationFrame', () => {}); });

/** The hook on a map of 10 pixels to the inch. */
function map(props: Partial<BoardProps> = {}) {
  const live = { current: START }, told: string[] = [];
  const cam = {
    live, svgRef: { current: null }, unitOf: () => 0.1, rest: () => {},
    toTable: (x: number, y: number) => ({ x: x / 10, y: y / 10 }),
    look: (v: View) => { live.current = v; },
    pinchTo: () => { live.current = { ...live.current, w: 22 }; },
    closer: () => told.push('closer'),
  } as unknown as Camera;
  let hand!: ReturnType<typeof usePointers>;
  const all = { onTapUnit: (u: string) => told.push(`unit ${u}`), onTapBoard: () => told.push('ground'), ...props } as unknown as BoardProps;
  const Probe = () => { hand = usePointers(all, cam); return null; };
  renderToStaticMarkup(<Probe />);
  const e = (id: number, x: number, y: number, isPrimary = true, pointerType = 'touch') => ({ pointerId: id, clientX: x, clientY: y, isPrimary, pointerType, timeStamp: (time += 10), stopPropagation() {}, target: {} }) as unknown as React.PointerEvent;
  return { hand, e, told, live, wait: (ms: number) => { time += ms; } };
}

it('a finger that rolls a little while it taps a unit still taps it, at every zoom', () => {
  const { hand, e, told, live } = map();
  hand.onModelDown(e(1, 100, 100), 'p0-a1', 'm1');
  hand.onPointerMove(e(1, 106, 104));
  hand.onPointerUp(e(1, 106, 104));
  expect(told).toEqual(['unit p0-a1']);
  expect(live.current).toBe(START);
});

it('a drag that begins on a unit that is not on the move takes the map along', () => {
  const { hand, e, told, live } = map();
  hand.onModelDown(e(1, 100, 100), 'p1-d1', 'm1');
  hand.onPointerMove(e(1, 60, 120));
  hand.onPointerUp(e(1, 60, 120));
  expect([told, live.current.x, live.current.y]).toEqual([[], 4, -2]);
});

it('when one of two fingers lifts, the other goes on moving the map and does not tap', () => {
  const { hand, e, told, live } = map();
  hand.onPointerDown(e(1, 100, 100));
  hand.onPointerDown(e(2, 200, 100, false));
  hand.onPointerMove(e(2, 240, 100, false));
  expect(live.current.w).toBe(22);
  hand.onPointerUp(e(1, 100, 100));
  hand.onPointerMove(e(2, 200, 100, false));
  hand.onPointerUp(e(2, 200, 100, false));
  expect([told, live.current.w, live.current.x]).toEqual([[], 22, 4]);
});

it('a finger whose end was never heard does not turn the next one into a pinch', () => {
  const { hand, e, told, live } = map();
  hand.onPointerDown(e(1, 100, 100));
  hand.onPointerDown(e(2, 200, 100));
  hand.onPointerUp(e(2, 200, 100));
  expect([told, live.current]).toEqual([['ground'], START]);
});

it('a touch the phone takes away does nothing: no tap, and the map is where it was', () => {
  const { hand, e, told, live } = map();
  hand.onModelDown(e(1, 100, 100), 'p0-a1', 'm1');
  hand.onPointerCancel();
  hand.onPointerDown(e(2, 100, 100));
  hand.onPointerMove(e(2, 100, 200));
  expect(live.current.y).toBe(-10);
  hand.onPointerCancel();
  hand.onPointerUp(e(2, 100, 200));
  expect([told, live.current]).toEqual([[], START]);
});

it('two quick taps in one place come closer; slower, or further apart, they are two taps', () => {
  const { hand, e, told, wait } = map(), tap = (x: number, id = 1) => { hand.onPointerDown(e(id, x, 100)); hand.onPointerUp(e(id, x, 100)); };
  tap(100); wait(100); tap(104, 2);
  expect(told.splice(0)).toEqual(['ground', 'closer']);
  tap(100); wait(100); tap(180, 2);
  expect(told.splice(0)).toEqual(['ground', 'ground']);
  wait(1000);
  tap(100); wait(400); tap(100, 2);
  expect(told).toEqual(['ground', 'ground']);
});

it('a finger on the unit in hand slides the whole formation, each model where the formation has it', () => {
  const at = (x: number, y: number) => new Map([['m1', [{ x: 10, y: 10 }, { x, y }]], ['m2', [{ x: 12, y: 10 }, { x: x + 1, y }]]]), dropped: unknown[] = [];
  const { hand, e } = map({ draftUnit: 'p0-a1', draft: at(10, 10), maxFor: () => 6, onDraft: () => {}, slide: (by) => at(10 + by.x, 10 + by.y), onDrop: (d, alone) => dropped.push([d, alone]) });
  hand.onModelDown(e(1, 100, 100), 'p0-a1', 'm1');
  hand.onPointerMove(e(1, 130, 140));
  hand.onPointerUp(e(1, 130, 140));
  expect(dropped).toEqual([[at(13, 14), undefined]]);
});

it('the wheel zooms by how far it turned, not by how often it says so', () => {
  const step = (deltaY: number, ctrlKey = false, deltaMode = 0) => wheelFactor({ deltaY, ctrlKey, deltaMode });
  expect(step(3) ** 40).toBeCloseTo(step(60) ** 2); // a slide on a trackpad
  expect(step(3, false, 1)).toBeCloseTo(step(99)); // Firefox: three lines
  expect(step(100)).toBeLessThan(1.3);
  expect(step(-4, true) ** 20).toBeLessThan(0.5); // a pinch on a trackpad
  expect(step(2000, true)).toBe(step(100)); // ctrl and a mouse: one step as well
});

it('the wheel over a map is kept from the page, but for the pinch that brings a zoomed page back', () => {
  let zoomed = false, heard = 0;
  vi.stubGlobal('document', { documentElement: { hasAttribute: () => zoomed } });
  const el = new EventTarget(), stop = onWheelZoom(el as Element, () => { heard += 1; });
  const turn = (ctrlKey: boolean) => { const e = Object.assign(new Event('wheel', { cancelable: true }), { deltaY: 5, deltaMode: 0, ctrlKey }); el.dispatchEvent(e); return e.defaultPrevented; };
  expect([turn(false), turn(true), heard]).toEqual([true, true, 2]);
  zoomed = true;
  expect([turn(false), turn(true), heard]).toEqual([true, false, 3]);
  stop();
  expect([turn(false), heard]).toEqual([false, 3]);
});
