// Small pieces the pages of the builder share.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { DatasheetData } from '../../engine/types';
import { getPortrait, usePortraitsVersion } from '../portraits';
import { tokenKind } from '../Tokens';
import type { Army } from './army';
import type { Place } from './joins';
import type { Section } from './sections';

/** What is open over the pages: a sheet, or the menu of a unit at its button. */
export type Opened = { kind: 'add'; section: Section } | { kind: 'join'; uid: string; what: Place | 'squad' | 'ride' | 'cargo' } | { kind: 'detachments' } | { kind: 'faction' } | { kind: 'menu'; uid: string; at: DOMRect };

/** Ends a slide at once: `now` when what it leaves has to be off the page before the next line runs. */
type Stop = (now: boolean) => void;
let moving: Stop = () => {}; // the slide on its way: there is one at a time
const SLIDE = 320; // ms

/**
 * A row and, right under it, what it opens. The page is laid out once, with the part in it; what stands below the row then slides off the
 * part, or back over it, while the page scrolls the row to its top, where it stays in sight as long as its part is read. The browser moves
 * both by itself: a height and a scroll position set anew in every frame made an iPhone flicker. Another part that was open is gone at
 * once, and the row keeps its place.
 */
export function Unfold({ open, row, children }: { open: boolean; row: ReactNode; children: () => ReactNode }) {
  const box = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), was = useRef(open), pressed = useRef<number | null>(null), stop = useRef<Stop>(() => {});
  const [leaving, setLeaving] = useState(false);
  const top = () => box.current!.getBoundingClientRect().top; // where the row belongs, stuck or not
  const press = (e: MouseEvent) => {
    if ((e.target as Element).closest('.unfold-body')) return;
    pressed.current = box.current!.firstElementChild!.getBoundingClientRect().top;
    moving(true); // pressed while another part still moves: that one is done now
    if (open && (e.target as Element).closest('[aria-expanded]')) setLeaving(true);
    setTimeout(() => { pressed.current = null; }); // only for what this press changes
  };
  useLayoutEffect(() => {
    const page = open === was.current ? null : box.current!.closest<HTMLElement>('.screen, .tray');
    was.current = open;
    if (!page) return;
    moving(false);
    const el = body.current, moved = pressed.current === null ? 0 : top() - pressed.current;
    page.scrollTop += moved; // stops a scroll that is still on its way, too
    if (!el || (!open && pressed.current === null)) return;
    const inner = el.firstElementChild as HTMLElement, head = page.querySelector<HTMLElement>(':scope > .tray-head')?.offsetHeight ?? 0;
    // a stuck row stands below the padding of its page: take that off
    box.current!.style.setProperty('--head', `${head - parseFloat(getComputedStyle(page).paddingTop)}px`);
    inner.style.marginTop = open ? '' : `${Math.min(0, moved)}px`; // folding up, only what is in sight of it
    const from = page.scrollTop, view = page.getBoundingClientRect(), full = el.offsetHeight, room = page.scrollHeight - page.clientHeight - (open ? 0 : full);
    const to = Math.max(0, Math.min(room, open ? from + top() - view.top - head : from)), below = (at: number) => Math.max(0, el.getBoundingClientRect().bottom - (at - from) - view.bottom);
    let later = 0;
    const end = (now: boolean) => { clearTimeout(later); inner.style.marginTop = ''; if (!open) (now ? flushSync : (f: () => void) => f())(() => setLeaving(false)); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { page.scrollTop = to; end(false); return; }
    moving = stop.current = slideBelow(box.current!, page, open ? [full, below(to)] : [below(from), full], () => open || page.scrollTop <= to + 1, end);
    if (Math.abs(to - from) > 1) later = window.setTimeout(() => page.scrollTo({ top: to, behavior: 'smooth' }), moved ? 34 : 0); // an iPhone takes one scroll a frame
  }, [open]);
  useEffect(() => () => stop.current(false), []);
  return <div ref={box} className={open ? 'unfold open' : 'unfold'} onClickCapture={press}>{row}{(open || leaving) && <div ref={body} className="unfold-body" inert={!open}><div>{children()}</div></div>}</div>;
}

const backOf = (el: Element | null): string => { const c = el && getComputedStyle(el).backgroundColor; return !c ? '' : c === 'rgba(0, 0, 0, 0)' ? backOf(el!.parentElement) : c; };
/**
 * Moves all that stands below `box` on the page, from so many px above its place to so many, on a curtain in the colours of the page: what the
 * box opened lies still behind it. `end` comes when it has moved and `ready` says so.
 */
function slideBelow(box: HTMLElement, page: HTMLElement, [from, to]: [number, number], ready: () => boolean, end: Stop): Stop {
  const card = box.closest('.list'), rest = card ? card.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom : 0, last = page.getBoundingClientRect().bottom + page.clientHeight + Math.max(from, to);
  const curtain = document.createElement('div'), all: Element[] = [curtain];
  curtain.className = 'curtain';
  curtain.style.background = `linear-gradient(${backOf(card)}, ${backOf(card)}) 0 0 / 100% ${rest}px no-repeat, ${backOf(page)}`;
  for (let x: Element = box; x !== page; x = x.parentElement!) for (let y = x.nextElementSibling; y && y.getBoundingClientRect().top < last; y = y.nextElementSibling) all.push(y);
  box.append(curtain);
  // all stand still at their end until the page takes over: Safari shows a frame of the beginning when a move runs out by itself
  const at = (px: number, offset: number) => ({ transform: `translateY(${-px}px)`, offset, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' });
  const moves = all.map((x) => x.animate([at(from, 0), at(to, 0.1), at(to, 1)], { duration: SLIDE * 10, fill: 'both' }));
  let over = false;
  const finish = (now: boolean) => { if (over) return; over = true; end(now); moves.forEach((m) => m.cancel()); curtain.remove(); };
  const wait = () => { const t = Number(moves[0].currentTime); if (t > SLIDE * 3 || (t >= SLIDE && ready())) finish(true); else if (!over) requestAnimationFrame(wait); };
  wait();
  return finish;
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
