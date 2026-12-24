// The shared parts every screen is built from. DESIGN.md says which one to use when; the looks are in styles/kit.css.
// What is picked is told once, by aria-pressed or aria-checked: the styles read it, so a screen reader always hears it too.
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

/** The head of one of the places on the tab bar. */
export function PageHead({ children }: { children: ReactNode }) {
  return <header className="page-head"><h1>{children}</h1></header>;
}

/** The head of a page opened from another one: the way back, its name, and at most one thing on the right. */
export function NavHead({ title, onBack, children }: { title: ReactNode; onBack: () => void; children?: ReactNode }) {
  return (
    <header className="nav-head">
      <button type="button" className="round-btn" aria-label="Back" onClick={onBack}><Icon name="back" size={20} /></button>
      <h1>{title}</h1>
      <span>{children}</span>
    </header>
  );
}

/** The title of a list, and what stands beside it: a count, a button. */
export function SecHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return <div className="sec-head"><h2>{title}</h2>{children}</div>;
}

export function Tick({ on }: { on: boolean }) {
  return <span className="tick" aria-hidden="true">{on && <Icon name="check" size={16} />}</span>;
}

interface RowProps {
  title: ReactNode;
  sub?: ReactNode;
  /** before the words: a face, an emblem, an icon */
  lead?: ReactNode;
  /** behind them: a price, a value, a button of its own (then the row itself is not one) */
  side?: ReactNode;
  /** pick one or several: a tick in front */
  on?: boolean;
  /** one of a group (a `radiogroup` around the list) */
  radio?: boolean;
  /** it opens something: an arrow behind */
  next?: boolean;
  /** a blue word does something at once, a red one takes something away */
  tone?: 'act' | 'bad';
  disabled?: boolean;
  onClick?: () => void;
  label?: string;
  /** the unit it is about: the map brings it into view when the row is pressed */
  spot?: string;
}

/** One row of a `.list`; with `onClick` it is a button. */
export function Row({ title, sub, lead, side, on, radio, next, tone, disabled, onClick, label, spot }: RowProps) {
  const inner = (
    <>
      {on !== undefined && <Tick on={on} />}
      {lead}
      <span className="row-text"><b>{title}</b>{sub ? <small>{sub}</small> : null}</span>
      {side !== undefined && side !== null && <span className="row-side">{side}</span>}
      {next && <Icon name="next" size={16} className="chev" />}
    </>
  );
  const cls = tone ? `list-row ${tone}` : 'list-row';
  if (!onClick) return <div className={cls} data-spot={spot}>{inner}</div>;
  const state = on === undefined ? {} : radio ? { role: 'radio', 'aria-checked': on } : { 'aria-pressed': on };
  return <button type="button" className={cls} disabled={disabled} aria-label={label} data-spot={spot} onClick={onClick} {...state}>{inner}</button>;
}

/** On or off: the whole row is the switch. */
export function Toggle({ label, sub, on, onFlip }: { label: string; sub?: string; on: boolean; onFlip: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="list-row" onClick={() => onFlip(!on)}>
      <span className="row-text"><b>{label}</b>{sub && <small>{sub}</small>}</span>
      <i className="switch" aria-hidden="true" />
    </button>
  );
}

/** A value to choose from a list: the row opens the device's own picker (a select laid over the row). */
export function PickRow<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return (
    <label className="list-row">
      <span className="row-text"><b>{label}</b></span>
      <span className="row-side">{options.find(([k]) => k === value)?.[1]}</span>
      <Icon name="next" size={16} className="chev" />
      <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value as T)}>
        {options.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
      </select>
    </label>
  );
}

/** One of two to four, side by side. */
export function Seg<T extends string | number | boolean>({ label, value, options, onPick }: { label: string; value: T | null | undefined; options: readonly (readonly [T, ReactNode])[]; onPick: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );
}

/** One of several, or a small action: a chip with `on` picks, without it acts. */
export function Chip({ on, children, ...rest }: { on?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="chip" aria-pressed={on} {...rest}>{children}</button>;
}

/** Less, how many, more. */
export function Stepper({ label, value, min = 0, max, onStep }: { label: string; value: number; min?: number; max?: number; onStep: (by: 1 | -1) => void }) {
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button type="button" className="round-btn" aria-label={`${label}: one less`} disabled={value <= min} onClick={() => onStep(-1)}><Icon name="minus" size={18} /></button>
      <b className="num" aria-live="polite">{value}</b>
      <button type="button" className="round-btn" aria-label={`${label}: one more`} disabled={max !== undefined && value >= max} onClick={() => onStep(1)}><Icon name="plus" size={18} /></button>
    </span>
  );
}

/**
 * A sheet over the page: its title, a round close button, its content. A tap outside, a drag down from its top edge
 * (swipeClose.ts) and Escape (modalKeys.ts) close it. It is drawn in the app's frame, outside the page, so nothing on the
 * page can lie over it.
 */
export function Sheet({ title, side, className, onClose, children }: { title: ReactNode; side?: ReactNode; className?: string; onClose: () => void; children: ReactNode }) {
  const frame = typeof document === 'undefined' ? null : document.querySelector('.app-frame');
  const sheet = (
    <div className="tray-backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <section className={className ? `tray ${className}` : 'tray'} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} onClick={(e) => e.stopPropagation()}>
        <div className="tray-head">
          <h2>{title}</h2>{side}
          <button type="button" className="round-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button>
        </div>
        {children}
      </section>
    </div>
  );
  return frame ? createPortal(sheet, frame) : sheet;
}
