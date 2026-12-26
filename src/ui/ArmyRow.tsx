// One of the player's armies as a row: emblem, name, faction, Chapter, Detachment and points.
import type { ReactNode } from 'react';
import { RULES } from '../engine/config';
import { listPoints } from '../engine/army';
import type { ArmyList, FactionData } from '../engine/types';
import { factionName, type FactionIndex } from './data';
import { Emblem } from './Emblem';
import { Row } from './kit';
import { titleCase } from './library';

export function armyTitle(a: ArmyList, index: FactionIndex | null) {
  const own = a.name?.trim();
  if (own && !/^(new|untitled) army$/i.test(own)) return own;
  return a.subfaction ? `${titleCase(a.subfaction)} Force` : `${factionName(index, a.factionId)} Army`;
}

export function ArmyRow({ a, index, faction, bare, onClick, on, note }: {
  a: ArmyList; index: FactionIndex | null;
  /** its data, once loaded: the points then count what a second copy of a unit costs */
  faction?: FactionData;
  /** without the points and the arrow, while other buttons need the place */
  bare?: boolean;
  onClick: () => void;
  /** one of the armies to choose from */
  on?: boolean;
  note?: ReactNode;
}) {
  const max = (RULES.battleSizes.find((b) => b.id === a.battleSize) ?? RULES.battleSizes[0]).points, pts = listPoints(a, faction);
  return (
    <Row
      lead={<Emblem factionId={a.factionId} sub={a.subfaction} />}
      title={armyTitle(a, index)}
      sub={<span className="pieces">
        <span>{factionName(index, a.factionId)}</span>
        {a.subfaction && <span>{titleCase(a.subfaction)}</span>}
        {a.detachments.length ? a.detachments.map((d) => <b key={d}>{d}</b>) : <span>No Detachment yet</span>}
        {note && <b className="pieces-note">{note}</b>}
      </span>}
      side={bare ? undefined : <><b className={pts > max ? 'over' : undefined}>{pts}</b><small>/ {max} pts</small></>}
      next={!bare && on === undefined} radio={on !== undefined} on={on} onClick={onClick}
    />
  );
}
