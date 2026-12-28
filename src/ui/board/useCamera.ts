// The part of the table in view. A pinch, a pan and the wheel move it by hand; it also comes by itself to what the game is about.
// During a gesture the view is set on the drawing directly and handed to React when the hand rests: drawing every unit again on
// each step is what made panning stutter on phones.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { zonePoly } from '../../engine/missions';
import { alive, onBoard } from '../../engine/state';
import type { Pt } from '../../engine/types';
import type { BoardProps } from './Board';
import { endOf } from './paths';
import { onWheelZoom } from '../wheelZoom';

export interface View { x: number; y: number; w: number; h: number }
export type Camera = ReturnType<typeof useCamera>;
export interface Pinch { d: number; from: View; mid: Pt }

export function useCamera(props: BoardProps, W: number, H: number) {
  const { s, draft, draftUnit, maxFor } = props;
  const svgRef = useRef<SVGSVGElement>(null), fxRef = useRef<SVGSVGElement>(null);
  // phones: the sheet covers the lower part of the screen, so the table sits at the top, almost at the screen's edge (owner, 7 Dec 2026)
  const phone = typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 640px)')?.matches, fit = phone ? 'xMidYMin meet' : 'xMidYMid meet';
  const edge = phone ? 0.2 : 1;
  const home = useMemo((): View => ({ x: -edge, y: -edge, w: W + 2 * edge, h: H + 2 * edge }), [W, H, edge]);
  const homeRef = useRef(home);
  homeRef.current = home;
  const [vb, setVb] = useState(home);
  // the view drawn is the live one: a redraw during a gesture must not put back the view React last had
  const live = useRef(vb), seen = useRef(vb);
  if (seen.current !== vb) { seen.current = vb; live.current = vb; }
  const [size, setSize] = useState({ w: phone ? 520 : 640, h: phone ? 640 : 900 });
  const sizeRef = useRef(size);
  sizeRef.current = size;
  useEffect(() => {
    const el = svgRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width && r.height) setSize((old) => (Math.abs(old.w - r.width) + Math.abs(old.h - r.height) < 1 ? old : { w: r.width, h: r.height })); });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  /** Screen pixels to the inch. */
  const scaleOf = (v: View) => Math.min(sizeRef.current.w / v.w, sizeRef.current.h / v.h);

  // zoom out to four times the table and pan anywhere, as long as 2" of the table stays on screen (owner, 10 Dec 2026)
  const clamped = useCallback((v: View): View => {
    const hm = homeRef.current, w = Math.min(v.w, Math.max(hm.w * 4, (hm.h * 4 * v.w) / v.h)), h = (w / v.w) * v.h, k = 2;
    return { x: Math.min(hm.x + hm.w - k, Math.max(hm.x - w + k, v.x)), y: Math.min(hm.y + hm.h - k, Math.max(hm.y - h + k, v.y)), w, h };
  }, []);
  const show = (v: View) => {
    live.current = v;
    const box = `${v.x} ${v.y} ${v.w} ${v.h}`;
    svgRef.current?.setAttribute('viewBox', box);
    fxRef.current?.setAttribute('viewBox', box);
    resize();
  };
  /** What keeps its size on the screen (words, signs, discs) hears how many inches a pixel is now. */
  const resize = () => { for (const g of svgRef.current?.getElementsByClassName('map-px') ?? []) (g as SVGGElement).style.setProperty('--u', String(1 / scaleOf(live.current))); };
  useLayoutEffect(resize);

  // by itself the camera moves in a short glide, so the eye can follow where it went; a finger on the board stops it
  const gliding = useRef(0), goal = useRef(vb);
  const glideTo = (to: View) => {
    cancelAnimationFrame(gliding.current);
    goal.current = to;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) { setVb(to); return; }
    const from = live.current, t0 = performance.now();
    const step = (now: number) => {
      const q = Math.min(1, Math.max(0, (now - t0) / 260)), e = 1 - (1 - q) ** 3, mix = (a: number, b: number) => a + (b - a) * e;
      if (q >= 1) { setVb(to); return; }
      show({ x: mix(from.x, to.x), y: mix(from.y, to.y), w: mix(from.w, to.w), h: mix(from.h, to.h) });
      gliding.current = requestAnimationFrame(step);
    };
    gliding.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(gliding.current), []);
  // the phone was turned: the whole table again, or the same part of it when the player had come closer
  const whole = useRef(home);
  useEffect(() => { if (live.current.w >= whole.current.w * 0.95) { goal.current = home; setVb(home); } whole.current = home; }, [home]);

  const touchedAt = useRef(0), resting = useRef<number | undefined>(undefined);
  /** A step of a gesture. */
  const look = useCallback((v: View) => {
    const c = clamped(v);
    cancelAnimationFrame(gliding.current);
    goal.current = c;
    show(c);
    touchedAt.current = Date.now();
    window.clearTimeout(resting.current);
    resting.current = window.setTimeout(() => setVb(c), 150);
  }, [clamped]);
  const rest = () => { window.clearTimeout(resting.current); setVb(live.current); };
  const handsOn = () => Date.now() - touchedAt.current < 5000; // the player moved the camera a moment ago: it is theirs

  // screen to table from the element's box and the fit alone: getScreenCTM lags behind a view set during a gesture
  const fitOf = (v: View) => {
    const r = svgRef.current!.getBoundingClientRect(), k = Math.min(r.width / v.w, r.height / v.h);
    return { r, k, ox: (r.width - v.w * k) / 2, oy: phone ? 0 : (r.height - v.h * k) / 2 };
  };
  const toTable = (cx: number, cy: number, v = live.current): Pt => {
    const { r, k, ox, oy } = fitOf(v);
    return { x: v.x + (cx - r.left - ox) / k, y: v.y + (cy - r.top - oy) / k };
  };
  /** Zoom by how far the fingers spread, the point of the table first under them kept under their middle now. */
  const pinchTo = ({ d, from, mid }: Pinch, a: Pt, b: Pt) => {
    const w = Math.min(W * 2.5, Math.max(8, (from.w * d) / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)))), h = (w / from.w) * from.h, { r, k, ox, oy } = fitOf({ ...from, w, h });
    look({ x: mid.x - ((a.x + b.x) / 2 - r.left - ox) / k, y: mid.y - ((a.y + b.y) / 2 - r.top - oy) / k, w, h });
  };
  /** The view `factor` times as wide, with that point of the table where it is on the screen. */
  const zoomed = (v: View, factor: number, c: Pt): View => {
    const w = Math.min(W * 2.5, Math.max(8, v.w * factor)), h = (w / v.w) * v.h;
    return { x: c.x - ((c.x - v.x) * w) / v.w, y: c.y - ((c.y - v.y) * h) / v.h, w, h };
  };
  const byHand = (to: View) => { touchedAt.current = Date.now(); glideTo(clamped(to)); };
  const zoomBy = (factor: number) => { const v = goal.current; byHand(zoomed(v, factor, { x: v.x + v.w / 2, y: v.y + v.h / 2 })); };
  const fitTable = () => glideTo(homeRef.current);
  /** Two quick taps: close to that place, or back to the whole table. */
  const closer = (at: Pt) => { const v = live.current, all = homeRef.current; byHand(v.w < all.w * 0.95 ? all : zoomed(v, all.w / 2.5 / v.w, at)); };

  const wheel = (factor: number, x: number, y: number) => look(zoomed(live.current, factor, toTable(x, y)));

  const keys = useRef({ zoomBy, fitTable, wheel });
  keys.current = { zoomBy, fitTable, wheel };
  useEffect(() => onWheelZoom(svgRef.current, (...a) => keys.current.wheel(...a)), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [role="dialog"], [contenteditable]')) return;
      if (e.key === '+' || e.key === '=') keys.current.zoomBy(1 / 1.3);
      else if (e.key === '-' || e.key === '_') keys.current.zoomBy(1.3);
      else if (e.key === '0') keys.current.fitTable();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  // the share of the board's height above the sheet and the stick, which cover its lower end (1 when nothing does)
  const openShare = () => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box?.height) return 1;
    const tops = [...document.querySelectorAll('.game-side .panel, .dock-float')].map((x) => x.getBoundingClientRect()).filter((r) => r.height && r.left < box.right - 1 && r.right > box.left + 1).map((r) => r.top);
    return Math.max(0.3, Math.min(1, (Math.min(box.bottom, ...tops) - box.top) / box.height));
  };
  /** Brings the points into what the sheet leaves of the board, further out only when they would not fit. A row pressed (`row`)
   *  also comes closer and sits in the middle, even at the table's edge; otherwise the view stays on the table and nothing
   *  moves while the points are all in sight. */
  const frame = (pts: Pt[], row: boolean) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!pts.length || !r?.height) return;
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const cur = goal.current, ratio = cur.h / cur.w, f = openShare(), a = toTable(r.left, r.top, cur), b = toTable(r.right, r.top + r.height * f, cur);
    const inSight = !row && x0 > a.x + 1 && y0 > a.y + 1 && x1 < b.x - 1 && y1 < b.y - 1; // only pull the view back onto the table
    const K = Math.min(r.width, r.height / ratio); // screen pixels to the inch = K / the view's width
    const need = K / Math.min(r.width / (x1 - x0 + 6), (r.height * f) / (y1 - y0 + 6));
    const w = inSight ? cur.w : Math.max(need, row ? Math.min(cur.w, 22) : cur.w), h = w * ratio, k = K / w;
    // the top left corner of what is seen, in inches, then the view that shows it
    const vw = r.width / k, vh = (r.height * f) / k, ox = (r.width - w * k) / 2 / k, oy = phone ? 0 : (r.height - h * k) / 2 / k, hm = homeRef.current;
    const on = (mid: number, sz: number, from: number, len: number) => (row ? mid - sz / 2 : sz >= len ? from - (sz - len) / 2 : Math.min(from + len - sz, Math.max(from, mid - sz / 2)));
    const [mx, my] = inSight ? [(a.x + b.x) / 2, (a.y + b.y) / 2] : [(x0 + x1) / 2, (y0 + y1) / 2];
    const to = clamped({ x: on(mx, vw, hm.x, hm.w) + ox, y: on(my, vh, hm.y, hm.h) + oy, w, h });
    if (Math.abs(to.x - cur.x) + Math.abs(to.y - cur.y) + Math.abs(to.w - cur.w) > cur.w * 0.05) glideTo(to);
  };
  const spots = (ids: Iterable<string>) => { const on = new Set(ids); return s.units.filter((u) => on.has(u.id) && onBoard(u)).flatMap((u) => alive(u).map((m) => ({ x: m.x, y: m.y }))); };

  /* eslint-disable react-hooks/exhaustive-deps */
  // the unit picked on the map or by the game, with the ground it can reach when it is about to move
  useEffect(() => {
    const u = !handsOn() && s.units.find((x) => x.id === props.focusUnit);
    if (!u) return;
    const far = draftUnit === u.id && maxFor ? Math.max(0, ...alive(u).map((m) => maxFor(m.id))) : 0, on = (v: number, len: number) => Math.min(len, Math.max(0, v));
    frame(spots([u.id]).flatMap((q) => [{ x: on(q.x - far, W), y: on(q.y - far, H) }, { x: on(q.x + far, W), y: on(q.y + far, H) }]), false);
  }, [props.focusUnit]);
  // a unit just set down is not left under the stick
  const setDown = draftUnit && draft && s.units.find((u) => u.id === draftUnit)?.status !== 'board' ? draftUnit : null;
  useEffect(() => { if (setDown && draft) frame([...draft.values()].map(endOf), false); }, [setDown]);
  // a token being set down stays in sight, clear of the stick; looked at once it rests
  const token = props.token && `${props.token.at.x},${props.token.at.y}`;
  useEffect(() => { if (!token) return; const [x, y] = token.split(',').map(Number), t = setTimeout(() => frame([{ x, y }], false), 200); return () => clearTimeout(t); }, [token]);
  // an attack, a charge or a cast: both ends of the line are in sight
  const aimKey = (props.aims ?? []).flat().join(',');
  useEffect(() => { if (aimKey && !handsOn()) frame(spots(aimKey.split(',')), false); }, [aimKey]);
  // a person sets up a unit: their zone is in sight above the sheet (measured once the sheet is about that unit)
  const setUp = s.phase === 'deploy' && !s.bots?.includes(s.deployTurn) && draftUnit ? s.deployTurn : null;
  useEffect(() => { if (setUp !== null && !handsOn()) frame(zonePoly(s, setUp), false); }, [setUp]);
  // the battle and each turn of a bot start with the whole table
  const deployed = s.phase !== 'deploy';
  useEffect(() => { if (deployed && !handsOn()) fitTable(); }, [deployed]);
  useEffect(() => { if (s.round > 0 && s.bots?.includes(s.active) && !handsOn()) fitTable(); }, [s.active]);
  // a list row pressed: always to the middle, close enough to see the unit whole, also at the table's edge
  const spotKey = spotted(props).join(','), pressed = !!props.spotLook;
  useEffect(() => { if (spotKey && pressed) frame(spots(spotKey.split(',')), true); }, [spotKey, pressed]);
  /* eslint-enable react-hooks/exhaustive-deps */

  const shown = live.current, ppi = scaleOf(vb);
  /** What the screen shows of the table when the camera rests. */
  const view = useMemo((): View => { const w = size.w / ppi, h = size.h / ppi; return { x: vb.x - (w - vb.w) / 2, y: phone ? vb.y : vb.y - (h - vb.h) / 2, w, h }; }, [vb, size, ppi, phone]);
  return { svgRef, fxRef, fit, shown, unitOf: (v: View) => 1 / scaleOf(v), ppi, view, live, setUp, look, rest, toTable, pinchTo, closer, zoomBy, fitTable };
}

/** The units a list row points at, on the table (a passenger shows its transport). */
export function spotted({ s, spot = [] }: Pick<BoardProps, 's' | 'spot'>): string[] {
  const at = (id?: string) => s.units.find((x) => x.id === id);
  return [...new Set(spot.map((id) => { const u = at(id); return u && !onBoard(u) && u.embarkedIn ? at(u.embarkedIn) : u; }).filter((u) => u && onBoard(u)).map((u) => u!.id))];
}
