import type { GameState } from '../engine/types';
import type { BattleRecord } from '../services/storage';
import type { FactionIndex } from './data';
import { History, LiveCard } from './GameRows';
import { Icon } from './Icon';
import { PageHead, Row } from './kit';

const day = (ts: number) => {
  const d = new Date(ts);
  return d.toDateString() === new Date().toDateString() ? 'today' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

const stands = (s: GameState) => {
  const at = s.phase === 'deploy' || s.phase === 'scouts' ? 'Deployment' : `Round ${s.round}`;
  return `${at}, ${(s.bots ?? []).includes(s.active) ? `${s.players[s.active].name} to move` : 'your move'}`;
};

const length = (log: BattleRecord) => {
  // records before 6 Dec 2026 kept player turns (up to 10): never show more rounds than the battle had
  const n = Math.min(log.turn, log.maxTurns || log.turn);
  return n > 0 ? `${n} ${n === 1 ? 'round' : 'rounds'}, ` : '';
};

/** The battle in progress, a new one, and the finished ones (the Tabletop keeps its own games on its own page). */
export function BattlesScreen({ live, index, onContinue, onAbandon, onNew, onReplay, replayError }: {
  live: GameState | null;
  onAbandon: () => void;
  index: FactionIndex | null;
  onContinue: () => void;
  onNew: () => void;
  onReplay: (log: BattleRecord) => void;
  replayError?: string | null;
}) {
  return (
    <div className="app">
      <main className="screen">
        <PageHead title="Battles" />
        {live && <LiveCard title="Battle in progress" sub={stands(live)} ids={live.players.map((p) => p.factionId)} drop="Abandon" onDrop={onAbandon} onGo={onContinue} />}
        <div className="list"><Row tone="act" lead={<Icon name="plus" size={22} />} title="New battle" onClick={onNew} /></div>
        {replayError && <p className="err" role="alert">{replayError}</p>}
        <History mode="simulator" index={index} none="No battles yet. A finished battle is kept here, with its replay." note="Tap a battle to watch its replay."
          sub={(log) => `${length(log)}${day(log.timestamp)}`} onOpen={(log) => (log.replayState?.timeline ? () => onReplay(log) : undefined)} />
      </main>
    </div>
  );
}
