// The shared parts every screen is built from. DESIGN.md says which one to use when; the looks are in styles/kit.css.
// What is picked is told once, by aria-pressed or aria-checked: the styles read it, so a screen reader always hears it too.
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './icons/Icon';
import { pullDown } from './swipeClose';

/** The head of one of the places on the tab bar. */
export function PageHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return <header className="page-head"><h1>{title}</h1>{children}</header>;
}

/** The head of a page opened from another one: the way back, its name, and at most one thing on the right. */
export function NavHead({ title, onBack, children }: { title: ReactNode; onBack?: () => void; children?: ReactNode }) {
  return (
    <header className="nav-head">
      {onBack ? <button type="button" className="round-btn" aria-label="Back" onClick={onBack}><Icon name="back" size={20} /></button> : <span />}
      <h1>{title}</h1>
      <span>{children}</span>
    </header>
  );
}

/** A list with its title, what stands beside the title (a count, a button) and a note under it. `plain`: not rows, so no card. */
export function Group({ title, side, note, plain, children, ...rest }: { title?: ReactNode; side?: ReactNode; note?: ReactNode; plain?: boolean } & Omit<ComponentProps<'div'>, 'title'>) {
  return (
    <section className="group">
      {title && <div className="sec-head"><h2>{title}</h2>{side}</div>}
      {plain ? children : children && <div className="list" {...rest}>{children}</div>}
      {note && <p className="note">{note}</p>}
    </section>
  );
}

interface RowProps {
  title: ReactNode;
  sub?: ReactNode;
  /** before the words: a picture of what it is, or a face or an emblem */
  icon?: IconName;
  lead?: ReactNode;
  /** behind them: a price, a value */
  side?: ReactNode;
  /** it picks one or several: a tick in front */
  on?: boolean;
  /** one of a group (put role="radiogroup" on the list) */
  radio?: boolean;
  /** it opens another page or sheet: an arrow behind */
  next?: boolean;
  /** it opens what is under it */
  open?: boolean;
  /** what it opens stands beside the list now */
  current?: boolean;
  /** a blue word does something at once, a red one takes something away; `armed`: the next tap does it (useSure) */
  tone?: 'act' | 'bad';
  armed?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  label?: string;
  /** the units it is about: the map brings them into view when the row is pressed */
  spot?: string;
  /** a button of its own beside the row */
  after?: ReactNode;
}

/** One row of a `.list`; with `onClick` it is a button. */
export function Row({ title, sub, icon, lead, side, on, radio, next, open, current, tone, armed, disabled, onClick, label, spot, after }: RowProps) {
  const inner = (
    <>
      {on !== undefined && <span className="tick" aria-hidden="true">{on && <Icon name="check" size={16} />}</span>}
      {icon ? <Icon name={icon} size={24} /> : lead}
      <span className="row-text"><b>{title}</b>{sub ? <small>{sub}</small> : null}</span>
      {side !== undefined && side !== null && <span className="row-side">{side}</span>}
      {next && <Icon name="next" size={16} className="chev" />}
    </>
  );
  const cls = `list-row${tone ? ` ${tone}` : ''}${armed ? ' armed' : ''}`;
  const state = on === undefined ? {} : radio ? { role: 'radio', 'aria-checked': on } : { 'aria-pressed': on };
  const row = onClick ? <button type="button" className={cls} disabled={disabled} aria-label={label} aria-expanded={open} aria-current={current || undefined} data-spot={spot} onClick={onClick} {...state}>{inner}</button>
    : <div className={cls} data-spot={spot}>{inner}</div>;
  return after ? <div className="row-split">{row}{after}</div> : row;
}

/**
 * One decision as one row: its name and what is chosen now; a tap opens the options, and opening one closes the others.
 * `open` marks the first decision still to be made: once it is made the next one opens by itself.
 */
export function Ask({ title, now, icon, open, wrap, children }: { title: ReactNode; now: ReactNode; icon?: IconName; open?: boolean; wrap?: boolean; children: ReactNode }) {
  return (
    <details className={wrap ? 'ask wrap' : 'ask'} name="ask" open={open}>
      <summary className="list-row">{icon && <Icon name={icon} size={24} />}<span className="row-text"><b>{title}</b><small>{now}</small></span><Icon name="down" size={18} className="chev" /></summary>
      <div className="ask-body">{children}</div>
    </details>
  );
}

/** Something to read that stays folded until it is asked for (and is only drawn then). */
export function Fold({ title, count, children }: { title: string; count?: number; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="ask fold" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="list-row"><span className="row-text"><b>{title}</b></span>{count !== undefined && <span className="row-side">{count}</span>}<Icon name="down" size={18} className="chev" /></summary>
      {open && children()}
    </details>
  );
}

/** On or off: the whole row is the switch. */
export function Toggle({ label, sub, icon, on, onFlip }: { label: ReactNode; sub?: ReactNode; icon?: IconName; on: boolean; onFlip: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="list-row" onClick={() => onFlip(!on)}>
      {icon && <Icon name={icon} size={24} />}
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

/** A name or a number to type. */
export function InputRow({ label, ...rest }: { label: string } & ComponentProps<'input'>) {
  return <label className="list-row"><span className="row-text"><b>{label}</b></span><input {...rest} /></label>;
}

/** A level from 0 to 100, dragged. */
export function Slider({ label, value, onSlide }: { label: string; value: number; onSlide: (v: number) => void }) {
  return (
    <label className="list-row">
      <span className="row-text"><b>{label}</b></span>
      <input type="range" min={0} max={100} step={10} value={value} aria-valuetext={value ? `${value}%` : 'Off'} onChange={(e) => onSlide(Number(e.target.value))} />
      <span className="row-side">{value || 'Off'}</span>
    </label>
  );
}

/** One of two to four, side by side; `tall` ones hold two lines. */
export function Seg<T extends string | number | boolean>({ label, value, options, tall, onPick }: { label: string; value: T | null | undefined; tall?: boolean; options: readonly (readonly [T, ReactNode, boolean?])[]; onPick: (v: T) => void }) {
  return (
    <div className={tall ? 'seg tall' : 'seg'} role="radiogroup" aria-label={label}>
      {options.map(([v, text, off]) => <button key={String(v)} type="button" role="radio" aria-checked={value === v} disabled={off} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );
}

/** With `on` it picks one or several, without it is a small action. */
export function Chip({ on, icon, children, ...rest }: { on?: boolean; icon?: IconName } & ComponentProps<'button'>) {
  return <button type="button" className="chip" aria-pressed={on} {...rest}>{icon && <Icon name={icon} size={18} />}{children}</button>;
}

/** One of many told apart by its picture (a faction, a map); in a `.tiles` with role="radiogroup". */
export function Tile({ on, name, sub, onClick, children }: { on: boolean; name: ReactNode; sub?: ReactNode; onClick: () => void; children: ReactNode }) {
  return <button type="button" role="radio" aria-checked={on} className="tile" onClick={onClick}>{children}<span>{name}{sub && <small>{sub}</small>}</span></button>;
}

/** What cannot be taken back takes two taps: the first arms the button for a few seconds, the second does it. */
export function useSure(act: () => void): [boolean, () => void] {
  const [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 5000); return () => clearTimeout(t); }, [sure]);
  return [sure, () => { setSure(!sure); if (sure) act(); }];
}

/** Less, how many, more. */
export function Stepper({ label, value, min = 0, max = Infinity, onStep }: { label: string; value: number; min?: number; max?: number; onStep: (by: 1 | -1) => void }) {
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button type="button" className="round-btn" aria-label={`${label}: one less`} disabled={value <= min} onClick={() => onStep(-1)}><Icon name="minus" size={18} /></button>
      <b className="num" aria-live="polite">{value}</b>
      <button type="button" className="round-btn" aria-label={`${label}: one more`} disabled={value >= max} onClick={() => onStep(1)}><Icon name="plus" size={18} /></button>
    </span>
  );
}

/** Draws it in the app's frame, outside the page, so that nothing on the page can lie over it. */
const overPage = (node: ReactNode) => {
  const frame = typeof document === 'undefined' ? null : document.querySelector('.app-frame');
  return frame ? createPortal(node, frame) : node;
};

/**
 * A sheet over the page: a title, a round close button, its content. A tap outside, a pull down (swipeClose.ts) and Escape
 * (modalKeys.ts) close it.
 */
export function Sheet({ title, side, onClose, children }: { title: string; side?: ReactNode; onClose: () => void; children: ReactNode }) {
  return overPage(
    <div ref={pullDown} className="tray-backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <section className="tray" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="tray-head">
          <h2>{title}</h2>{side}
          <button type="button" className="round-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button>
        </div>
        {children}
      </section>
    </div>,
  );
}

/**
 * A small box of actions at the button that opened it; `at`: where that button is on the screen. It opens under the button,
 * above it when there is no room, and closes like a sheet.
 */
export function Menu({ title, at, onClose, children }: { title: string; at: DOMRect; onClose: () => void; children: ReactNode }) {
  const place = (el: HTMLElement | null) => {
    if (!el) return;
    const h = el.offsetHeight, end = innerHeight - 8, under = at.bottom + 4, over = at.top - 4 - h;
    const top = under + h <= end ? under : over >= 8 ? over : Math.max(8, end - h);
    el.style.top = `${top}px`;
    el.style.left = `${Math.max(8, at.right - el.offsetWidth)}px`;
    el.style.transformOrigin = `100% ${at.bottom - top}px`;
  };
  return overPage(
    <div className="tray-backdrop menu-back" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <section ref={place} className="menu" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}><h2>{title}</h2>{children}</section>
    </div>,
  );
}
