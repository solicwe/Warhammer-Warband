// A unit as something to press: its face, its name, one fact and its Enhancement (two units of one name differ by it).
// Every strip of units in the battle is made of these.
import { alive } from '../engine/state';
import type { UnitState } from '../engine/types';
import { unitDisplayName } from './loadout';
import { modelPortraitKey, modelPortraitKeyFor } from './portraits';
import { play } from './sound/player';
import { Portrait, unitToken } from './Tokens';

export const unitLeadModel = (u: UnitState) => u.models.find((m) => m.isCharacter && !m.dead) ?? u.models.find((m) => m.isCharacter) ?? alive(u)[0] ?? u.models[0];

/** The unit's picture: its Leader's when one is attached. */
export function UnitFace({ u, size }: { u: UnitState; size: number }) {
  const lead = unitLeadModel(u);
  const key = lead && (modelPortraitKeyFor(lead) ?? (lead.name && lead.name !== lead.source ? modelPortraitKey(lead.source, lead.name) : lead.source));
  return <Portrait kind={unitToken(u)} owner={u.owner} character={u.models.some((m) => m.isCharacter)} size={size} datasheet={key} fallback={lead?.source} />;
}

/** The picture of the squad a Leader is attached to. */
export function BodyguardFace({ u, size }: { u: UnitState; size: number }) {
  const lead = unitLeadModel(u);
  const body = lead && u.models.find((m) => m.source !== lead.source);
  return body ? <Portrait kind={unitToken(u)} owner={u.owner} character={false} size={size} datasheet={modelPortraitKeyFor(body) ?? body.source} fallback={body.source} /> : null;
}

/** A strip scrolls sideways to the tile that gets picked (also from the map); the sheet itself stays where it is. */
export const showPicked = (el: HTMLElement | null) => {
  const strip = el?.parentElement;
  if (!el || !strip || strip.querySelectorAll('[aria-pressed="true"]').length > 1) return;
  const a = el.getBoundingClientRect(), b = strip.getBoundingClientRect(), gap = 14;
  if (a.left < b.left + gap) strip.scrollLeft -= b.left + gap - a.left;
  else if (a.right > b.right - gap) strip.scrollLeft += a.right - b.right + gap;
};

export function UnitTile({ u, on, tag, onClick }: { u: UnitState; on?: boolean; tag?: string; onClick: () => void }) {
  return (
    <button ref={on ? showPicked : undefined} type="button" data-spot={u.id} aria-pressed={!!on} className={u.battleShocked ? 'unit-pill shock' : 'unit-pill'} onClick={() => { play('pick'); onClick(); }}>
      <span className="pill-face" aria-hidden="true"><UnitFace u={u} size={36} /></span>
      <span className="pill-text">
        <span className="pill-name">{unitDisplayName(u)}</span>
        <span className="pill-tag num">{[tag ?? `${alive(u).length} of ${u.startingStrength}`, ...(u.enhancements ?? []).map((e) => e.name)].join(', ')}</span>
      </span>
    </button>
  );
}
