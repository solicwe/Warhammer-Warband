// Fingers and the mouse on the board: a tap, a drag of the unit on the move, a pan, a pinch. A step is worked out once per frame.
import { useCallback, useEffect, useRef, useState } from 'react';
import { dist } from '../../engine/geometry';
import type { Pt } from '../../engine/types';
import type { BoardProps } from './Board';
import { endOf, type Paths } from './paths';
import type { Camera, Pinch, View } from './useCamera';

interface Drag {
  pointer: number;
  start: Pt;
  unitId: string;
  modelId: string;
  /** the models that come along with their ways when the drag began; empty when this unit is not on the move */
  from: Paths;
  moved: boolean;
  last?: Paths;
}

export function usePointers(props: BoardProps, cam: Camera) {
  const { draft, draftUnit } = props;
  // the drag in hand is kept here: the rest of the screen hears of it when the finger lifts
  const [held, setHeld] = useState<Paths | null>(null);
  // a tap on a model of the unit on the move picks it to be moved alone
  const [solo, setSolo] = useState<string | null>(null);
  useEffect(() => { setSolo(null); setHeld(null); }, [draftUnit]);
  const [marker, setMarker] = useState<{ unitId: string; at: Pt } | null>(null);

  const down = useRef(new Map<number, Pt>());
  const pan = useRef<{ pointer: number; at: Pt; from: View; moved: boolean } | null>(null);
  const pinch = useRef<Pinch | null>(null), drag = useRef<Drag | null>(null);
  const markerDrag = useRef<{ pointer: number; unitId: string; at: Pt; moved: boolean } | null>(null);
  const pending = useRef<{ pointer: number; x: number; y: number } | null>(null), frame = useRef(0);
  const now = useRef({ props, cam, held, solo });
  now.current = { props, cam, held, solo };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const hold = (e: React.PointerEvent) => {
    e.stopPropagation();
    down.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* a pointer made by a script */ }
  };
  const onPointerDown = (e: React.PointerEvent) => {
    down.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down.current.size === 2) {
      const [a, b] = [...down.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), from: now.current.cam.live.current, mid: now.current.cam.toTable((a.x + b.x) / 2, (a.y + b.y) / 2) };
      pan.current = null;
      drag.current = null;
      setHeld(null);
      return;
    }
    pan.current = { pointer: e.pointerId, at: { x: e.clientX, y: e.clientY }, from: now.current.cam.live.current, moved: false };
  };
  const down2 = useRef(onPointerDown);
  down2.current = onPointerDown;
  /** On a model. It never changes, so the tokens need not be drawn again for it. */
  const onModelDown = useCallback((e: React.PointerEvent, unitId: string, modelId: string) => {
    if (down.current.size >= 1) { e.stopPropagation(); down2.current(e); return; } // a second finger: a pinch like anywhere else
    hold(e);
    const { props: p, cam: c, held: h, solo: one } = now.current, d = h ?? p.draft, start = c.toTable(e.clientX, e.clientY);
    // every model keeps a straight line from where it started this move, so dragging again aims it anew; the way round walls and
    // enemy models is found when the drag ends
    const from: Paths = d && p.draftUnit === unitId && d.has(modelId) ? new Map(one === modelId ? [[modelId, d.get(modelId)!]] : d) : new Map();
    drag.current = { pointer: e.pointerId, start, unitId, modelId, from, moved: false };
  }, []);
  const onMarkerDown = (e: React.PointerEvent, unitId: string, at: Pt) => { hold(e); markerDrag.current = { pointer: e.pointerId, unitId, at, moved: false }; };

  const step = useCallback(() => {
    frame.current = 0;
    const to = pending.current, { props: p, cam: c } = now.current;
    pending.current = null;
    if (!to) return;
    if (pinch.current && down.current.size >= 2) {
      const [a, b] = [...down.current.values()];
      c.pinchTo(pinch.current, a, b);
      return;
    }
    const d = drag.current, m = markerDrag.current, pn = pan.current;
    if (d?.pointer === to.pointer) {
      const at = c.toTable(to.x, to.y), dx = at.x - d.start.x, dy = at.y - d.start.y;
      if (!d.moved && Math.hypot(dx, dy) < 0.25) return;
      d.moved = true;
      if (!d.from.size || !p.onDraft || !p.draft) return;
      // a model at the end of its move slides along that circle, so the unit can always be dragged on in any direction
      const next: Paths = new Map(p.draft);
      for (const [id, way] of d.from) {
        const last = endOf(way), o = way[0], max = p.maxFor?.(id) ?? Infinity;
        let end = { x: last.x + dx, y: last.y + dy };
        const far = dist(o, end);
        if (way.length > 1 && far > max) end = { x: o.x + ((end.x - o.x) * max) / far, y: o.y + ((end.y - o.y) * max) / far };
        next.set(id, way.length > 1 ? [o, end] : [end]);
      }
      d.last = next;
      setHeld(next);
    } else if (m?.pointer === to.pointer) {
      m.moved = true;
      m.at = c.toTable(to.x, to.y);
      setMarker({ unitId: m.unitId, at: m.at });
    } else if (pn?.pointer === to.pointer) {
      const dx = to.x - pn.at.x, dy = to.y - pn.at.y;
      if (!pn.moved && Math.hypot(dx, dy) < 6) return;
      pn.moved = true;
      c.look({ ...pn.from, x: pn.from.x - dx * c.unitOf(pn.from), y: pn.from.y - dy * c.unitOf(pn.from) });
    }
  }, []);
  const onPointerMove = (e: React.PointerEvent) => {
    if (!down.current.has(e.pointerId)) return;
    down.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pending.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
    if (!frame.current) frame.current = requestAnimationFrame(step);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    cancelAnimationFrame(frame.current);
    step();
    down.current.delete(e.pointerId);
    if (down.current.size < 2) pinch.current = null;
    const d = drag.current, m = markerDrag.current, pn = pan.current;
    if (m?.pointer === e.pointerId) {
      markerDrag.current = null;
      setMarker(null);
      if (m.moved) props.onMoveDeathstrikeMarker?.(m.unitId, m.at);
      else props.onTapDeathstrikeMarker?.(m.unitId);
    } else if (d?.pointer === e.pointerId) {
      drag.current = null;
      setHeld(null);
      if (!d.moved) {
        if (d.from.size && draftUnit === d.unitId) setSolo((one) => (one === d.modelId ? null : d.modelId));
        else props.onTapUnit?.(d.unitId, d.modelId);
        return;
      }
      if (solo !== d.modelId) setSolo(null);
      if (!d.last) return;
      const walk = props.walk, done: Paths = walk ? new Map([...d.last].map(([id, way]) => [id, way.length > 1 ? walk(id, way) : way])) : d.last;
      props.onDraft?.(done);
      props.onDragEnd?.(done);
    } else if (pn?.pointer === e.pointerId) {
      pan.current = null;
      if (pn.moved) cam.rest();
      else props.onTapBoard?.(cam.toTable(e.clientX, e.clientY));
    }
  };
  return { held, now: held ?? draft ?? null, solo, marker, onPointerDown, onPointerMove, onPointerUp, onModelDown, onMarkerDown };
}
