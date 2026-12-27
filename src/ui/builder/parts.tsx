// Small pieces the pages of the builder share.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { DatasheetData } from '../../engine/types';
import { getPortrait, usePortraitsVersion } from '../portraits';
import { tokenKind } from '../Tokens';
import type { Army } from './army';
import type { Place } from './joins';
import type { Section } from './sections';

/** What is open over the pages: a sheet, or the menu of a unit at its button. */
export type Opened = { kind: 'add'; section: Section } | { kind: 'join'; uid: string; what: Place | 'squad' | 'ride' | 'cargo' } | { kind: 'detachments' } | { kind: 'faction' } | { kind: 'menu'; uid: string; at: DOMRect };

/**
 * A row and, right under it, what it opens. In one movement the part grows (or folds up) and the row glides to the top of the page,
 * where it stays in sight as long as its part is read. Another one that was open folds up at once, and the row keeps its place.
 */
export function Unfold({ open, row, children }: { open: boolean; row: ReactNode; children: () => ReactNode }) {
  const box = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), was = useRef(open), pressed = useRef<number | null>(null), stop = useRef(() => {});
  const [leaving, setLeaving] = useState(false);
  const top = () => box.current!.getBoundingClientRect().top;
  const press = (e: MouseEvent) => {
    if ((e.target as Element).closest('.unfold-body')) return;
    pressed.current = top();
    if (open && (e.target as Element).closest('[aria-expanded]')) setLeaving(true);
    setTimeout(() => { pressed.current = null; }); // only for what this press changes
  };
  useLayoutEffect(() => {
    const page = open === was.current ? null : box.current!.closest<HTMLElement>('.screen, .tray');
    was.current = open;
    if (!page) return;
    stop.current();
    const head = page.querySelector<HTMLElement>(':scope > .tray-head')?.offsetHeight ?? 0, over = () => top() - page.getBoundingClientRect().top - head;
    // a stuck row stands below the padding of its page: take that off
    box.current!.style.setProperty('--head', `${head - parseFloat(getComputedStyle(page).paddingTop)}px`);
    if (pressed.current !== null) page.scrollTop += top() - pressed.current;
    if (!body.current || (!open && pressed.current === null)) return;
    const el = body.current, full = el.scrollHeight, from = page.scrollTop, by = open ? over() : Math.min(0, over());
    stop.current = glide((k) => { el.style.height = `${full * (open ? k : 1 - k)}px`; el.style.opacity = String(open ? k : 1 - k); page.scrollTop = from + by * k; }, () => {
      el.style.height = el.style.opacity = '';
      if (!open) setLeaving(false);
    });
  }, [open]);
  useEffect(() => () => stop.current(), []);
  return <div ref={box} className={open ? 'unfold open' : 'unfold'} onClickCapture={press}>{row}{(open || leaving) && <div ref={body} className="unfold-body" inert={!open}><div>{children()}</div></div>}</div>;
}

/** Plays `step` from 0 to 1 at the pace of the sheets, then `end`; what it returns ends it at once. */
function glide(step: (k: number) => void, end: () => void): () => void {
  let frame = 0, over = false;
  const last = () => { if (over) return; over = true; cancelAnimationFrame(frame); step(1); end(); };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { last(); return () => {}; }
  const t0 = performance.now();
  const next = (now: number) => {
    const t = Math.min(1, Math.max(0, now - t0) / 320);
    if (t === 1) last(); else if (!over) { step(1 - (1 - t) ** 3); frame = requestAnimationFrame(next); }
  };
  step(0);
  frame = requestAnimationFrame(next);
  return last;
}

/** A unit's picture, whole and without a plate under it; its drawn token while there is none. */
export function UnitArt({ sheet, small }: { sheet?: DatasheetData; small?: boolean }) {
  usePortraitsVersion();
  const photo = sheet && getPortrait(sheet.name);
  return (
    <span className={small ? 'unit-art small' : 'unit-art'}>
      {photo ? <img src={photo} alt="" /> : <svg viewBox="0 0 64 72" aria-hidden="true"><use href={`#tok-${tokenKind(sheet?.keywords ?? [], sheet?.factionKeywords ?? [])}`} width="64" height="72" /></svg>}
    </span>
  );
}

/** In groups, each at the place of its first item. */
export function grouped<T>(items: T[], key: (x: T) => string): [string, T[]][] {
  const out = new Map<string, T[]>();
  for (const x of items) out.set(key(x), [...(out.get(key(x)) ?? []), x]);
  return [...out];
}
/** Facts in one line: "10 models, Leader". */
export const words = (...xs: (string | false | null | undefined)[]) => { const line = xs.filter(Boolean).join(', '); return line.charAt(0).toUpperCase() + line.slice(1); };

/** An Enhancement's name: amber wherever it stands. */
export const Enh = ({ children }: { children: ReactNode }) => <span className="enh-name">{children}</span>;

/** The army's points against its limit, and under them those of allies that have a limit of their own; a number jumps when it changes.
 *  `limits`: those that nothing counts against yet too. */
export function Points({ a, limits }: { a: Army; limits?: boolean }) {
  return (
    <span className="army-pts num">
      <span><Num n={a.points} max={a.size.points} /></span>
      {(limits ? a.limits : a.pools).map((p) => <small key={p.id}>{p.shortLabel ?? p.label} <Num n={p.spent} max={p.cap} />{p.unit === 'unit' && ' units'}</small>)}
    </span>
  );
}
function Num({ n, max }: { n: number; max: number }) {
  const [before] = useState(n);
  return <><b key={n} className={`${n > max ? 'over' : ''} ${n !== before ? 'jump' : ''}`}>{n}</b> / {max}</>;
}
