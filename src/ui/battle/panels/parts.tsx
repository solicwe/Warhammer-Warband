// Small pieces every phase sheet is built from.
import type { ReactNode } from 'react';
import { Icon } from '../../Icon';

export const head = (title: ReactNode, sub?: ReactNode, side?: ReactNode) => (
  <div className="panel-head"><span className="row-text"><b>{title}</b>{sub && <small>{sub}</small>}</span>{side}</div>
);

/**
 * One decision as one row: its name and what is chosen now; a tap opens the options, and opening one closes the others.
 * `open` marks the first decision still to be made: once it is made the next one opens by itself.
 */
export function Ask({ title, now, open, wrap, children }: { title: ReactNode; now: ReactNode; open?: boolean; wrap?: boolean; children: ReactNode }) {
  return (
    <details className={wrap ? 'ask wrap' : 'ask'} name="ask" open={open}>
      <summary className="list-row"><span className="row-text"><b>{title}</b><small>{now}</small></span><Icon name="down" size={18} className="chev" /></summary>
      <div className="ask-body">{children}</div>
    </details>
  );
}

/** An attack told in four numbers: how many are left after each roll, and what the next one needs. */
export function RollSteps({ cells, at }: { cells: { label: string; need?: string; n: number | null }[]; at: number }) {
  return (
    <ol className="roll-steps">
      {cells.map((c, i) => <li key={c.label} className={i < at ? 'done' : i === at ? 'on' : ''}><b className="num">{c.n ?? c.need ?? '-'}</b><span>{c.label}</span></li>)}
    </ol>
  );
}

/** One die: solid when it counts, hollow when it does not. With `onTap` it is a button (to re-roll or replace it). */
export function DieTile({ v, was, look = '', picked, onTap }: { v: number; was?: number; look?: string; picked?: boolean; onTap?: () => void }) {
  const cls = `die num ${look} ${was !== undefined ? 'rr' : ''} ${picked ? 'picked' : ''}`;
  return onTap ? <button type="button" className={cls} aria-pressed={picked} onClick={onTap}>{v}</button> : <span className={cls} title={was !== undefined ? `Re-rolled from ${was}` : undefined}>{v}</span>;
}
