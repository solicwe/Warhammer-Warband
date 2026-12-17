// The flat rows of the Tabletop companion and the Damage Lab: dashed groups, tick rows, segmented choices (styles: `.tt2-*` in styles/tabletop.css).
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export function Group({ label, right, children }: { label: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="tt2-group">
      <div className="tt2-group-label"><span>{label}</span>{right ? <small>{right}</small> : null}</div>
      {children}
    </div>
  );
}

/** A row with a tick or a round dot on the right. */
export function ChoiceRow({ title, sub, note, on, kind = 'radio', onClick, extra, disabled, lead }: { title: string; sub?: string; /** a second grey line (Damage Lab: the buffs the unit has now) */ note?: string; on: boolean; kind?: 'radio' | 'box'; onClick: () => void; extra?: React.ReactNode; disabled?: boolean; lead?: React.ReactNode }) {
  return (
    <div className={`tt2-srow ${on ? 'on' : ''}`}>
      <button className="tt2-srow-main" onClick={onClick} disabled={disabled} role={kind === 'radio' ? 'radio' : 'checkbox'} aria-checked={on}>
        {lead ? <span className="tt2-srow-lead">{lead}</span> : null}
        <span className="tt2-srow-text"><span>{title}</span>{sub ? <small>{sub}</small> : null}{note ? <small className="tt2-note-line">{note}</small> : null}</span>
        <span className={`tt2-box ${kind} ${on ? 'on' : ''}`}>{on && kind === 'box' ? <Icon name="check" size={20} /> : null}</span>
      </button>
      {extra}
    </div>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange }: { value: T | null; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="tt2-seg" role="group">
      {options.map((o) => <button key={String(o.v)} className={value === o.v ? 'on' : ''} aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  );
}

export function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (d: number) => void }) {
  return (
    <div className="tt2-step">
      <button onClick={() => onChange(-1)} aria-label={`${label} minus`} disabled={value <= 0}><Icon name="minus" size={18} /></button>
      <div><b>{value}</b><span>{label}</span></div>
      <button onClick={() => onChange(1)} aria-label={`${label} plus`}><Icon name="plus" size={18} /></button>
    </div>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  // drawn in the screen's root, not inside the scrolling page: there iOS Safari could keep it under the bottom nav,
  // so a row in it could not be tapped (the owner's "Discard does nothing", 7 Dec 2026)
  const host = typeof document !== 'undefined' ? document.querySelector('.app.tt2') : null;
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // keyboard: Escape closes, focus goes into the sheet and Tab stays inside it, focus returns to the opener on close
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = box.current;
    el?.querySelector<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])')?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab' || !el) return;
      const f = [...el.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!el.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); opener?.focus?.(); };
  }, []);
  const sheet = (
    <div className="tt2-sheet-back" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="tt2-sheet" ref={box} onClick={(e) => e.stopPropagation()}>
        <div className="tt2-sheet-head"><b>{title}</b><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={20} /></button></div>
        <div className="tt2-sheet-body">{children}</div>
      </div>
    </div>
  );
  return host ? createPortal(sheet, host) : sheet;
}
