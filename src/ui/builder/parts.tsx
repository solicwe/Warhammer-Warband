// Small pieces the pages of the builder share.
import { useState, type ReactNode } from 'react';
import type { DatasheetData } from '../../engine/types';
import { getPortrait, usePortraitsVersion } from '../portraits';
import { tokenKind } from '../Tokens';
import type { Army } from './army';
import type { Place } from './joins';
import type { Section } from './sections';

/** What a sheet over the pages is open for. */
export type Opened = { kind: 'add'; section: Section } | { kind: 'join'; uid: string; what: Place | 'squad' | 'ride' | 'cargo' } | { kind: 'detachments' } | { kind: 'faction' };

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
