import type { GameState } from '../engine/types';
import { Emblem } from './ArmyBuilder';
import { armyColor } from './Sheet';

/** An army emblem in its army's colour (the E1 circle reads --accent). */
export function ArmyEmblem({ factionId, sub }: { factionId: string; sub?: string }) {
  return <span className="emb-tint" style={{ ['--accent' as string]: armyColor(factionId, sub) }}><Emblem factionId={factionId} sub={sub} /></span>;
}

/** The battle in progress as one row (iPhone and Android skins: Home and Battles, p1-home / p1-history mockups). */
export function ResumeCard({ live, onContinue }: { live: GameState; onContinue: () => void }) {
  const deploying = live.phase === 'deploy' || live.phase === 'scouts';
  const yours = !(live.bots ?? []).includes(live.active);
  return (
    <section className="resume-card sk-only" aria-label="Battle in progress">
      <span className="emb-pair">
        <ArmyEmblem factionId={live.players[0].factionId} />
        <ArmyEmblem factionId={live.players[1].factionId} />
      </span>
      <span className="row-text">
        <b>Battle in progress</b>
        <span>{deploying ? 'Deployment' : `Round ${live.round}`}, {yours ? 'your move' : `${live.players[live.active].name} to move`}</span>
      </span>
      <button type="button" className="pill-btn" onClick={onContinue}>Continue</button>
    </section>
  );
}
