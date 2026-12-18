import { useEffect, useRef } from 'react';

const MAX = 6;
const TAP_ZOOM = 2.5;

/** Anything inside can be pinched, dragged and double-tapped (wheel on a desktop); the picture is centred and cannot leave the box.
 *  The transform is set on the DOM directly while a finger moves, so there is no React render per move. */
export function ZoomBox({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const v = useRef({ k: 1, x: 0, y: 0 });
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  // the state when the finger count last changed: a pinch or drag is always measured from it
  const base = useRef({ k: 1, x: 0, y: 0, d: 0, mx: 0, my: 0 });
  const tap = useRef({ t: 0, x: 0, y: 0, moved: false });

  const apply = (k: number, x: number, y: number) => {
    const b = box.current, el = inner.current;
    if (!b || !el) return;
    const kk = Math.min(MAX, Math.max(1, k));
    const w = b.clientWidth, h = b.clientHeight;
    const xx = Math.min(0, Math.max(w * (1 - kk), x));
    const yy = Math.min(0, Math.max(h * (1 - kk), y));
    v.current = { k: kk, x: xx, y: yy };
    el.style.transform = kk === 1 ? '' : `translate(${xx}px, ${yy}px) scale(${kk})`;
  };
  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const rebase = () => {
    const pts = [...ptrs.current.values()];
    const { k, x, y } = v.current;
    if (pts.length >= 2) {
      base.current = { k, x, y, d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1, mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2 };
    } else if (pts.length === 1) base.current = { k, x, y, d: 0, mx: pts[0].x, my: pts[0].y };
  };

  const onDown = (e: React.PointerEvent) => {
    box.current!.setPointerCapture(e.pointerId);
    ptrs.current.set(e.pointerId, local(e));
    if (ptrs.current.size === 1) tap.current.moved = false; else tap.current.moved = true;
    rebase();
  };
  const onMove = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId)) return;
    ptrs.current.set(e.pointerId, local(e));
    const pts = [...ptrs.current.values()], b = base.current;
    if (pts.length >= 2) {
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
      const k = Math.min(MAX, Math.max(1, b.k * d / b.d));
      // the picture point that was under the first midpoint stays under the midpoint as it moves
      apply(k, mx - (b.mx - b.x) * k / b.k, my - (b.my - b.y) * k / b.k);
    } else if (pts.length === 1) {
      if (Math.hypot(pts[0].x - b.mx, pts[0].y - b.my) > 8) tap.current.moved = true;
      apply(b.k, b.x + pts[0].x - b.mx, b.y + pts[0].y - b.my);
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const had = ptrs.current.delete(e.pointerId);
    if (!had) return;
    const t = tap.current, now = e.timeStamp, p = local(e);
    if (ptrs.current.size === 0 && !t.moved) {
      // a second quick tap in the same place: in, or back out
      if (now - t.t < 320 && Math.hypot(p.x - t.x, p.y - t.y) < 24) {
        const { k, x, y } = v.current;
        if (k > 1.05) apply(1, 0, 0);
        else apply(TAP_ZOOM, p.x - (p.x - x) * TAP_ZOOM / k, p.y - (p.y - y) * TAP_ZOOM / k);
        t.t = 0;
      } else { t.t = now; t.x = p.x; t.y = p.y; }
    }
    rebase();
  };

  // a wheel zooms about the pointer (desktop); it must not scroll the sheet, so the listener is not passive
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = b.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      const { k, x, y } = v.current;
      const nk = Math.min(MAX, Math.max(1, k * Math.exp(-e.deltaY * 0.0025)));
      apply(nk, px - (px - x) * nk / k, py - (py - y) * nk / k);
    };
    b.addEventListener('wheel', wheel, { passive: false });
    return () => b.removeEventListener('wheel', wheel);
  }, []);

  return (
    <div ref={box} className="zoom-box" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div ref={inner} className="zoom-inner">{children}</div>
    </div>
  );
}
