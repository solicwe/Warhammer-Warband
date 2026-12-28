// Fingers and the mouse on the board: a tap, a second quick tap, a drag of the unit on the move, a pan, a pinch. A step is worked
// out once per frame.
import { useCallback, useEffect, useRef, useState } from 'react';
import { dist } from '../../engine/geometry';
import type { Pt } from '../../engine/types';
import type { BoardProps } from './Board';
import { endOf, type Paths } from './paths';
import type { Camera, Pinch, View } from './useCamera';

/** What is in hand. A second finger turns whatever the first one held into a pinch; when one of two lifts, the other goes on with the map. */
type Grip =
  | { on: 'map'; pointer: number; from: View }
  /** `from`: the models that come along with their ways when the drag began; empty when this unit is not on the move */
  | { on: 'model'; pointer: number; start: Pt; unitId: string; modelId: string; from: Paths; last?: Paths }
  | { on: 'marker'; pointer: number; unitId: string; at: Pt }
  | ({ on: 'pinch' } & Pinch);

/** How far a press may slide and still be a tap, in pixels, so it is the same at every zoom: a finger rolls, a mouse does not. */
const slack = (e: React.PointerEvent) => (e.pointerType === 'mouse' ? 3 : 10);

export function usePointers(props: BoardProps, cam: Camera) {
  const { draft, draftUnit } = props;
  // the drag in hand is kept here: the rest of the screen hears of it when the finger lifts
  const [held, setHeld] = useState<Paths | null>(null);
  // a tap on a model of the unit on the move picks it to be moved alone
  const [solo, setSolo] = useState<string | null>(null);
  useEffect(() => { setSolo(null); setHeld(null); }, [draftUnit]);
  const [marker, setMarker] = useState<{ unitId: string; at: Pt } | null>(null);

  const down = useRef(new Map<number, Pt>()), grip = useRef<Grip | null>(null), frame = useRef(0);
  const press = useRef({ x: 0, y: 0, slid: false }), tapped = useRef({ t: 0, x: 0, y: 0 });
  const now = useRef({ props, cam, held, solo });
  now.current = { props, cam, held, solo };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const pinch = () => {
    const c = now.current.cam, [a, b] = [...down.current.values()];
    press.current.slid = true;
    grip.current = { on: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), from: c.live.current, mid: c.toTable((a.x + b.x) / 2, (a.y + b.y) / 2) };
  };
  const letGo = () => { grip.current = null; setHeld(null); setMarker(null); };
  /** False when another finger is down already: together they pinch. */
  const first = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.isPrimary) down.current.clear(); // it is alone: a finger whose end was never heard made every later touch a pinch
    down.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // held by the map itself: the mouse may leave it, and a token may go out of the picture under the finger
    try { now.current.cam.svgRef.current?.setPointerCapture(e.pointerId); } catch { /* a pointer made by a script */ }
    if (down.current.size > 1) { letGo(); pinch(); return false; }
    press.current = { x: e.clientX, y: e.clientY, slid: false };
    return true;
  };
  const onPointerDown = (e: React.PointerEvent) => { if (first(e)) grip.current = { on: 'map', pointer: e.pointerId, from: now.current.cam.live.current }; };
  /** On a model. It never changes, so the tokens need not be drawn again for it. */
  const onModelDown = useCallback((e: React.PointerEvent, unitId: string, modelId: string) => {
    if (!first(e)) return;
    const { props: p, cam: c, held: h, solo: one } = now.current, d = h ?? p.draft;
    // every model keeps a straight line from where it started this move, so dragging again aims it anew; the way round walls and
    // enemy models is found when the drag ends
    const from: Paths = p.onDraft && d && p.draftUnit === unitId && d.has(modelId) ? new Map(one === modelId ? [[modelId, d.get(modelId)!]] : d) : new Map();
    grip.current = { on: 'model', pointer: e.pointerId, start: c.toTable(e.clientX, e.clientY), unitId, modelId, from };
  }, []);
  const onMarkerDown = (e: React.PointerEvent, unitId: string, at: Pt) => { if (first(e)) grip.current = { on: 'marker', pointer: e.pointerId, unitId, at }; };

  const step = useCallback(() => {
    frame.current = 0;
    const { props: p, cam: c } = now.current;
    let g = grip.current;
    if (!g || !press.current.slid) return;
    if (g.on === 'pinch') { const [a, b] = [...down.current.values()]; c.pinchTo(g, a, b); return; }
    const to = down.current.get(g.pointer);
    if (!to) return;
    // a unit that is not on the move is part of the map: a drag that begins on it moves the map
    if (g.on === 'model' && !(g.from.size && p.draft)) g = grip.current = { on: 'map', pointer: g.pointer, from: c.live.current };
    if (g.on === 'model') {
      const at = c.toTable(to.x, to.y), dx = at.x - g.start.x, dy = at.y - g.start.y;
      // a model at the end of its move slides along that circle, so the unit can always be dragged on in any direction
      const slid = g.from.size === p.draft!.size && p.slide?.({ x: dx, y: dy }), next: Paths = slid || new Map(p.draft!);
      if (!slid) for (const [id, way] of g.from) {
        const last = endOf(way), o = way[0], max = p.maxFor?.(id) ?? Infinity;
        let end = { x: last.x + dx, y: last.y + dy };
        const far = dist(o, end);
        if (way.length > 1 && far > max) end = { x: o.x + ((end.x - o.x) * max) / far, y: o.y + ((end.y - o.y) * max) / far };
        next.set(id, way.length > 1 ? [o, end] : [end]);
      }
      g.last = next;
      setHeld(next);
    } else if (g.on === 'marker') {
      g.at = c.toTable(to.x, to.y);
      setMarker({ unitId: g.unitId, at: g.at });
    } else {
      const k = c.unitOf(g.from);
      c.look({ ...g.from, x: g.from.x - (to.x - press.current.x) * k, y: g.from.y - (to.y - press.current.y) * k });
    }
  }, []);
  const onPointerMove = (e: React.PointerEvent) => {
    if (!down.current.has(e.pointerId)) return;
    down.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = press.current;
    if (!p.slid && Math.hypot(e.clientX - p.x, e.clientY - p.y) < slack(e)) return;
    p.slid = true;
    if (!frame.current) frame.current = requestAnimationFrame(step);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!down.current.has(e.pointerId)) return;
    cancelAnimationFrame(frame.current);
    step();
    down.current.delete(e.pointerId);
    const g = grip.current, { slid } = press.current;
    if (g?.on === 'pinch') {
      const [left] = down.current;
      if (down.current.size > 1) pinch();
      else if (left) { grip.current = { on: 'map', pointer: left[0], from: cam.live.current }; press.current = { ...left[1], slid: true }; }
      else { letGo(); cam.rest(); }
      return;
    }
    if (g?.pointer !== e.pointerId) return;
    letGo();
    const at = cam.toTable(e.clientX, e.clientY), t = tapped.current, twice = !slid && e.timeStamp - t.t < 300 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 24;
    tapped.current = slid || twice ? { t: 0, x: 0, y: 0 } : { t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (twice) cam.closer(at); // too quick to be an answer to what the first tap did
    else if (g.on === 'map') { if (slid) cam.rest(); else props.onTapBoard?.(at); }
    else if (g.on === 'marker') { if (slid) props.onMoveDeathstrikeMarker?.(g.unitId, g.at); else props.onTapDeathstrikeMarker?.(g.unitId); }
    else if (!slid) {
      if (g.from.size && draftUnit === g.unitId) setSolo((one) => (one === g.modelId ? null : g.modelId));
      else props.onTapUnit?.(g.unitId, g.modelId);
    } else {
      if (solo !== g.modelId) setSolo(null);
      if (!g.last) return;
      const walk = props.walk, done: Paths = walk ? new Map([...g.last].map(([id, way]) => [id, way.length > 1 ? walk(id, way) : way])) : g.last;
      props.onDraft?.(done);
      props.onDrop?.(done, g.from.size < done.size);
    }
  };
  /** The phone took the fingers away (a call, a swipe from the edge, a pinch of the whole page): nothing was meant by them. */
  const onPointerCancel = () => {
    const g = grip.current;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    down.current.clear();
    letGo();
    if (press.current.slid && (g?.on === 'map' || g?.on === 'pinch')) cam.look(g.from);
  };
  return { held, now: held ?? draft ?? null, solo, marker, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onModelDown, onMarkerDown };
}
