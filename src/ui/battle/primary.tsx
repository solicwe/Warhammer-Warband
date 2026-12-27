// A Primary mission as rows: one for each line of its card, with what it scores on the right. The start of the battle
// (RollOverlay.tsx) and the Mission sheet show the same rows.
import { MISSIONS, primaryById, type ScoringRule } from '../../engine/config';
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
          return <Row key={r.text + r.rounds} title={l.what} sub={[l.bonus, r.when === 'endOfBattle' ? l.rounds : `${WHEN[r.when]}, ${l.rounds.toLowerCase()}`].filter(Boolean).join('. ')} side={l.vp || undefined} />;
        })}
      </div>
      {action && <p className="stat-line"><b>Action, {action.name}.</b> {action.text}</p>}
    </>
  );
}

/** A row of a Primary in pieces, without the rounds and points its text repeats. */
export function scoreLine(r: ScoringRule, last: number) {
  const b = Math.min(r.rounds[1], last), what = r.text.replace(/^(End of battle|Rounds? \d[^:]*): /, '').replace(/^\d+VP per/, 'Per');
  return {
    rounds: r.when === 'endOfBattle' ? 'End of battle' : r.rounds[0] === b ? `Round ${b}` : r.rounds[0] === 1 && b === last ? 'Every round' : `Rounds ${r.rounds[0]} to ${b}`,
    what: what[0].toUpperCase() + what.slice(1),
    vp: !r.tiers && r.vp > 0 ? `${r.vp} VP` : '',
    bonus: r.bonus ? r.bonusText ?? `+${r.bonus.vp}` : '',
  };
}
