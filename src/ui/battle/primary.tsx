// A Primary mission as rows: one for each line of its card, with what it scores on the right. The start of the battle
// (RollOverlay.tsx) and the Mission sheet show the same rows.
import { bonusLine, MISSIONS, primaryById, tierLabel, type ScoringRule } from '../../engine/config';
import { Row } from '../kit';

export const WHEN: Record<string, string> = { endOfYourTurn: 'End of your turn', endOfYourCommandPhase: 'End of your Command phase', endOfBattle: 'End of the battle', endOfAnyTurn: 'End of every turn' };

/** `last`: the last round of this battle (a short one ends at round 3). */
export function PrimaryRows({ id, last }: { id: string; last: number }) {
  const card = primaryById(id), action = card.action ? MISSIONS.actions[card.action] : undefined;
  return (
    <>
      <div className="list">
        {card.scoring.map((r) => {
          const l = scoreLine(r, last);
          return <Row key={r.text + r.rounds + r.when} title={r.text} sub={[...l.more, r.when === 'endOfBattle' ? WHEN[r.when] : `${WHEN[r.when]}, ${l.rounds}`].join('. ')} side={l.vp} />;
        })}
      </div>
      {card.rule && <p className="stat-line">{card.rule}</p>}
      {action && <p className="stat-line"><b>Action, {action.name}.</b> {action.text}</p>}
    </>
  );
}

/** A line of a Primary in words: the rounds it scores in, its points, and what gives other or more points. */
export function scoreLine(r: ScoringRule, last: number) {
  const b = Math.min(r.rounds[1], last);
  return {
    rounds: r.rounds[0] === b ? `round ${b}` : r.rounds[0] === 1 && b === last ? 'every round' : `rounds ${r.rounds[0]} to ${b}`,
    vp: r.tiers ? undefined : `${r.vp} VP`,
    more: r.tiers ? [r.tiers.map(([, vp], i) => `${tierLabel(r.tiers!, i)}: ${vp} VP`).join(', ')] : r.bonus ? [bonusLine(r)] : [],
  };
}
