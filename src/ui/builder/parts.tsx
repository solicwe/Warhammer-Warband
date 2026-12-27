// Small pieces the pages of the builder share.
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { DatasheetData } from '../../engine/types';
import { getPortrait, usePortraitsVersion } from '../portraits';
import { tokenKind } from '../Tokens';
import type { Army } from './army';
import type { Place } from './joins';
import type { Section } from './sections';

/** What is open over the pages: a sheet, or the menu of a unit at its button. */
export type Opened = { kind: 'add'; section: Section } | { kind: 'join'; uid: string; what: Place | 'squad' | 'ride' | 'cargo' } | { kind: 'detachments' } | { kind: 'faction' } | { kind: 'menu'; uid: string; at: DOMRect };

/**
 * A row and, right under it, what it opens. The row keeps its place under the finger while another one folds up, then glides to
 * the top of the page, where it stays in sight as long as its part is read.
 */
export function Unfold({ open, row, children }: { open: boolean; row: ReactNode; children: () => ReactNode }) {
  const box = useRef<HTMLDivElement>(null), was = useRef(false), pressed = useRef<number | null>(null);
  const top = () => box.current!.getBoundingClientRect().top;
  const press = (e: MouseEvent) => {
    if ((e.target as Element).closest('.unfold-body')) return;
    pressed.current = top();
    setTimeout(() => { pressed.current = null; }); // only for what this press changes
  };
  useLayoutEffect(() => {
    const page = open === was.current ? null : box.current!.closest<HTMLElement>('.screen, .tray');
    was.current = open;
    if (!page) return;
    const head = page.querySelector<HTMLElement>(':scope > .tray-head')?.offsetHeight ?? 0, over = () => top() - page.getBoundingClientRect().top - head;
    // a stuck row stands below the padding of its page: take that off
    box.current!.style.setProperty('--head', `${head - parseFloat(getComputedStyle(page).paddingTop)}px`);
    if (pressed.current !== null) page.scrollTop += top() - pressed.current;
    if (open) page.scrollBy({ top: over(), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    else if (pressed.current !== null) page.scrollTop += Math.min(0, over());
  }, [open]);
  return <div ref={box} className={open ? 'unfold open' : 'unfold'} onClickCapture={press}>{row}{open && <div className="unfold-body">{children()}</div>}</div>;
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

/** The army's points against its limit; the number jumps when it changes. */
export function Points({ a }: { a: Army }) {
  const [before] = useState(a.points);
  return <span className="army-pts num"><b key={a.points} className={`${a.points > a.size.points ? 'over' : ''} ${a.points !== before ? 'jump' : ''}`}>{a.points}</b> / {a.size.points}</span>;
}
