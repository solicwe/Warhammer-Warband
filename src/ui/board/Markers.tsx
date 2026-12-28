// Small things that lie on the table (operation, Tunnel and Deathstrike markers, Teleport Homers), the line to what is being attacked,
// the tape measure, and the ring that runs out when an objective changes hands.
import { memo } from 'react';
import { alive, unitById } from '../../engine/state';
import type { GameState, PlayerId, Pt } from '../../engine/types';
import { DEATHSTRIKE_RADIUS } from '../../factions/deathstrike';
import { SvgIcon, type IconName } from '../icons/Icon';

const KIND: Record<string, IconName> = { trap: 'trap', locate: 'signal', triangulate: 'signal', consecrate: 'holy', decoy: 'chest' };

function Pin({ at, icon, colour }: { at: Pt; icon: IconName; colour: string }) {
  return <g transform={`translate(${at.x} ${at.y})`}><g className="pin"><circle r={9} stroke={colour} /><SvgIcon name={icon} x={0} y={0} size={12} color={colour} /></g></g>;
}

interface Props {
  s: GameState;
  colours: readonly [string, string];
  /** a marker on its way under the finger */
  moved: { unitId: string; at: Pt } | null;
  /** where the marker or token of a unit would go: it is being set down */
  token?: { by: string; at: Pt };
  onMarkerDown: (e: React.PointerEvent, unitId: string, at: Pt) => void;
}
export function Markers({ s, colours, moved, token, onMarkerDown }: Props) {
  const to = (id: string, at: Pt) => (moved?.unitId === id ? moved.at : token?.by === id ? token.at : at);
  const homers = s.units.flatMap((u) => (u.homer && u.status === 'reserves' ? [{ id: u.id, owner: u.owner, at: to(u.id, u.homer) }] : []));
  return (
    <>
      <g fill="transparent">{homers.map(({ id, owner, at }) => <circle key={id} cx={at.x} cy={at.y} r={3} stroke={colours[owner]} className={token?.by === id ? 'thin grab' : 'thin'} onPointerDown={token?.by === id ? (e) => onMarkerDown(e, id, at) : undefined} />)}</g>
      {s.units.filter((u) => (u.dsMarker || token?.by === u.id) && u.status === 'board').map((u) => {
        const at = to(u.id, u.dsMarker ?? token!.at), r = DEATHSTRIKE_RADIUS;
        return (
          <g key={u.id} className="blast" transform={`translate(${at.x} ${at.y})`} onPointerDown={(e) => onMarkerDown(e, u.id, at)}>
            <circle r={r} /><path d={`M${-r} 0H${r}M0 ${-r}V${r}`} />
          </g>
        );
      })}
      <g className="map-px" pointerEvents="none">
        {s.markers.map((m) => <Pin key={m.id} at={m} icon={KIND[m.kind] ?? 'flag'} colour={colours[m.owner]} />)}
        {homers.map(({ id, owner, at }) => <Pin key={id} at={at} icon="reserves" colour={colours[owner]} />)}
        {s.players.flatMap((P, p) => (P.tunnels ?? []).map((t, i) => <Pin key={`${p}${i}`} at={t} icon="claw" colour={colours[p]} />))}
      </g>
    </>
  );
}

/** From the unit that shoots, charges, fights or casts to the nearest model of each unit it picked: a line, and a lock on that model. */
export function Aims({ s, aims, colour, at }: { s: GameState; aims: [string, string][]; colour: (p: PlayerId) => { primary: string; secondary: string }; at: (m: Pt & { id: string }) => Pt }) {
  return aims.map(([from, to]) => {
    const a = alive(unitById(s, from)).map(at), b = alive(unitById(s, to)).map((m) => ({ ...at(m), r: m.r }));
    if (!a.length || !b.length) return null;
    const c = { x: a.reduce((q, p) => q + p.x, 0) / a.length, y: a.reduce((q, p) => q + p.y, 0) / a.length };
    const far = (p: Pt) => Math.hypot(p.x - c.x, p.y - c.y), t = b.reduce((x, y) => (far(x) <= far(y) ? x : y)), d = far(t), R = t.r + 0.22;
    if (d < R + 0.3) return null;
    const { primary, secondary } = colour(unitById(s, from).owner), line = `M${c.x} ${c.y}L${t.x - ((t.x - c.x) / d) * R} ${t.y - ((t.y - c.y) / d) * R}`;
    const lock = `${[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => `M${t.x + x * (R - 0.18)} ${t.y + y * (R - 0.18)}l${x * 0.48} ${y * 0.48}`).join('')}M${t.x + R} ${t.y}a${R} ${R} 0 1 0 ${-2 * R} 0a${R} ${R} 0 1 0 ${2 * R} 0`;
    return (
      <g key={from + to} className="aim-line" pointerEvents="none" fill="none" strokeLinecap="round">
        <path d={line} stroke="#0b1220" strokeWidth={0.26} /><path d={line} stroke={primary} strokeWidth={0.18} /><path d={line} stroke={secondary} strokeWidth={0.06} />
        <circle cx={c.x} cy={c.y} r={0.2} fill={primary} stroke="#0b1220" strokeWidth={0.08} />
        <path d={lock} stroke="#0b1220" strokeWidth={0.24} /><path d={lock} stroke={secondary} strokeWidth={0.1} />
      </g>
    );
  });
}

/** The tape measure, with a tick at each inch and a longer one at every sixth. */
export function Tape({ a, b, open }: { a: Pt; b?: Pt; open: boolean }) {
  const d = b ? Math.hypot(a.x - b.x, a.y - b.y) : 0, ux = b && d ? (b.x - a.x) / d : 0, uy = b && d ? (b.y - a.y) / d : 0;
  const ticks = Array.from({ length: Math.floor(d) }, (_, i) => { const k = i + 1, h = k % 6 ? 0.3 : 0.6; return `M${a.x + ux * k - uy * h} ${a.y + uy * k + ux * h}L${a.x + ux * k + uy * h} ${a.y + uy * k - ux * h}`; }).join('');
  return (
    <g className={open ? 'tape' : 'tape shut'} pointerEvents="none" fill="none">
      {b && <><path d={`M${a.x} ${a.y}L${b.x} ${b.y}`} className="under" /><path d={`M${a.x} ${a.y}L${b.x} ${b.y}`} className="firm" /><path d={ticks} className="thin" /></>}
      {[a, ...(b ? [b] : [])].map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={0.35} />)}
    </g>
  );
}

export const Won = memo(function Won({ won, colours }: { won: { key: string; x: number; y: number; p: PlayerId }[]; colours: readonly [string, string] }) {
  return won.map((c) => (
    <circle key={c.key} cx={c.x} cy={c.y} r={0.8} fill="none" stroke={colours[c.p]} strokeWidth={0.35} pointerEvents="none">
      <animate attributeName="r" from="0.8" to="5.5" dur="1.2s" fill="freeze" />
      <animate attributeName="opacity" from="1" to="0" dur="1.2s" fill="freeze" />
    </circle>
  ));
});
