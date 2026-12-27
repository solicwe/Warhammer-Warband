// The ground each objective covers, in the colour of the side that holds it. Its number and the score stand in Labels.tsx.
import { memo } from 'react';
import { objectivePolys } from '../../engine/missions';
import type { GameState, ObjectiveState, PlayerId } from '../../engine/types';
import { pathOfPoly } from './Terrain';

/** Who holds it with the models that stand there now. The game itself settles control at the end of each phase, and a secured objective stays
 *  its holder's until the other side has more. */
export function holderOf(o: ObjectiveState, [a, b]: [number, number]): PlayerId | null {
  const kept = o.secured;
  if (kept != null && (kept === 0 ? b <= a : a <= b)) return kept;
  return a === b ? null : a > b ? 0 : 1;
}

interface Props {
  s: GameState;
  /** the models each side has on each objective, by their Objective Control */
  control: [number, number][];
  colours: readonly [string, string];
  W: number;
  H: number;
}

export const Objectives = memo(function Objectives({ s, control, colours, W, H }: Props) {
  return (
    <g pointerEvents="none">
      {s.objectives.map((o, i) => {
        const p = holderOf(o, control[i]), d = objectivePolys(s, o).map(pathOfPoly).join('');
        return (
          <g key={o.id}>
            {/* the line runs round the outside of its plates only: where two of them meet there is none */}
            <clipPath id={`off-${o.id}`}><path d={`M-9-9H${W + 9}V${H + 9}H-9Z${d}`} clipRule="evenodd" /></clipPath>
            {p !== null && <path d={d} fill={colours[p]} fillOpacity={0.16} />}
            <path d={d} fill="none" clipPath={`url(#off-${o.id})`} className="plate-edge" stroke={p === null ? undefined : colours[p]} />
          </g>
        );
      })}
    </g>
  );
});
