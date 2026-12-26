// Small pieces every phase sheet is built from.
import type { ReactNode } from 'react';
import { Icon, type IconName } from '../../icons/Icon';

/** What the sheet is about. `icon`: for a question the game stops at, so it is known before it is read. */
export const head = (title: ReactNode, sub?: ReactNode, { icon, side }: { icon?: IconName; side?: ReactNode } = {}) => (
  <div className="panel-head">{icon && <Icon name={icon} size={32} />}<span className="row-text"><b>{title}</b>{sub && <small>{sub}</small>}</span>{side}</div>
);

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
