// What the ground means, between the painted mat and the walls: deployment zones, the ground an army's rule holds, where the mission cards
// look, and where an arriving unit may stand. Flat tints and thin lines; the words stand in Labels.tsx.
import { memo } from 'react';
import { MISSIONS, primaryById, secondaryById } from '../../engine/config';
import { territoryPoly, zonePoly } from '../../engine/missions';
import type { SecondaryGoal } from '../../engine/secondaries';
import { other } from '../../engine/state';
import type { GameState, PlayerId, Pt } from '../../engine/types';
import { armyGround } from './armyGround';
import { outlines, pathOf } from './outline';
import { pathOfPoly } from './Terrain';

/** Does the player's Primary score by table quarters in this round? */
export const scoresQuarters = (s: GameState, p: PlayerId): boolean =>
  primaryById(s.players[p].primaryId).scoring.some((r) => r.condition === 'tableQuarters' && s.round >= r.rounds[0] && s.round <= r.rounds[1]);
/** Do the player's cards ask for table quarters, or name a player's territory? */
const cardsOf = (s: GameState, p: PlayerId) => {
  const held = s.players[p].secActive ?? [], cards = [primaryById(s.players[p].primaryId), ...held.map(secondaryById)];
  const text = JSON.stringify(cards.map((c) => [c, c.action && MISSIONS.actions[c.action]]));
  return { quarters: scoresQuarters(s, p) || held.includes('engage-on-all-fronts'), territory: /territory/i.test(text) };
};

const Ring = ({ c }: { c: Pt & { r: number } }) => <circle cx={c.x} cy={c.y} r={c.r} />;

/** The ground an army's rule gives power to, beyond its own deployment zone. */
function Held({ s, p, colour, W, H }: { s: GameState; p: PlayerId; colour: string; W: number; H: number }) {
  const g = armyGround(s, p);
  if (!g) return null;
  const spots = pathOf(outlines(g.near, 0)) + g.plates.map(pathOfPoly).join('');
  return (
    <g fill={colour} fillOpacity={0.14}>
      {g.held.nml && <path d={`M0 0H${W}V${H}H0Z${pathOfPoly(zonePoly(s, 0))}${pathOfPoly(zonePoly(s, 1))}`} fillRule="evenodd" />}
      {g.held.opp && <path d={pathOfPoly(zonePoly(s, other(p)))} />}
      {spots && <path d={spots} stroke={colour} className="thin" />}
    </g>
  );
}

export interface GroundProps {
  s: GameState;
  viewer: PlayerId;
  colours: readonly [string, string];
  zones: boolean;
  goals?: SecondaryGoal[];
  /** the player whose unit is being set up: their zone stands out */
  setUp: PlayerId | null;
  /** an arriving unit must stand within this many inches of the table's edge */
  edge?: number;
  /** ground an arriving unit keeps away from */
  keepOut?: { poly: Pt[]; distance: number };
  W: number;
  H: number;
}

export const Ground = memo(function Ground({ s, viewer, colours, zones, goals, setUp, edge, keepOut, W, H }: GroundProps) {
  const cards = cardsOf(s, viewer);
  return (
    <g pointerEvents="none" clipPath="url(#board-clip)" fill="none">
      {([0, 1] as const).map((p) => (zones || setUp === p) && (
        <path key={p} d={pathOfPoly(zonePoly(s, p))} fill={colours[p]} fillOpacity={setUp === p ? 0.26 : 0.1} stroke={colours[p]} className={setUp === p ? 'firm' : 'thin'} />
      ))}
      <Held s={s} p={0} colour={colours[0]} W={W} H={H} />
      <Held s={s} p={1} colour={colours[1]} W={W} H={H} />
      <g className="guide">
        {cards.territory && <path d={pathOfPoly(territoryPoly(s, viewer))} />}
        {cards.quarters && <path d={`M${W / 2} 0V${H}M0 ${H / 2}H${W}`} />}
        {scoresQuarters(s, viewer) && <Ring c={{ x: W / 2, y: H / 2, r: 6 }} />}
        {!!edge && <path d={`M${edge} ${edge}H${W - edge}V${H - edge}H${edge}Z`} />}
      </g>
      <g className="goal">
        {goals?.flatMap((g) => [...g.areas.map((a, i) => <path key={`${g.id}a${i}`} d={pathOfPoly(a)} className={g.at && 'wash'} />), ...g.circles.map((c, i) => <Ring key={`${g.id}c${i}`} c={c} />)])}
      </g>
      {keepOut && <path d={pathOfPoly(keepOut.poly)} className="band" strokeWidth={keepOut.distance * 2} strokeLinejoin="round" opacity={0.2} />}
    </g>
  );
});
