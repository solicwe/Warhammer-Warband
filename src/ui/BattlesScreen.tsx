import { useEffect, useState } from 'react';
import type { GameState } from '../engine/types';
import { deleteBattleLog, loadBattleLogs, type BattleRecord } from '../services/storage';
import type { FactionIndex } from './data';
import { Icon } from './Icon';
import { ArmyEmblem, ResumeCard } from './ResumeCard';

/** Battles tab of the iPhone and Android skins (p1-history mockup): the battle in progress, a new battle, the history.
 *  The finished battles are the records saved by the game and the Tabletop companion. */
export function BattlesScreen({ live, index, onContinue, onAbandon, onNew, onReplay, replayError }: {
  live: GameState | null;
  onAbandon: () => void;
  index: FactionIndex | null;
  onContinue: () => void;
  onNew: () => void;
  onReplay: (log: BattleRecord) => void | Promise<void>;
  replayError?: string | null;
}) {
  const [logs, setLogs] = useState<BattleRecord[]>(loadBattleLogs);
  const [filter, setFilter] = useState<'all' | 'simulator' | 'tabletop'>('all');
  const [editing, setEditing] = useState(false);
  const [quit, setQuit] = useState(false); // abandoning the battle in progress takes a second tap
  useEffect(() => {
    const onUpdate = () => setLogs(loadBattleLogs());
    window.addEventListener('battle-logs-updated', onUpdate);
    return () => window.removeEventListener('battle-logs-updated', onUpdate);
  }, []);
  const shown = filter === 'all' ? logs : logs.filter((l) => l.mode === filter);
  const facId = (name?: string) => index?.factions.find((f) => f.id === name || f.name === name)?.id ?? '';
  const when = (ts: number) => {
    const d = new Date(ts);
    return d.toDateString() === new Date().toDateString() ? 'today' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  };
  return (
    <main className="screen battles">
      <header className="big-head">
        <h1>Battles</h1>
        <button type="button" className="round-btn" aria-label="New battle" onClick={onNew}><Icon name="plus" size={22} /></button>
      </header>
      {live && <ResumeCard live={live} onContinue={onContinue} />}
      {live && <button type="button" className="link-btn danger-text quit-btn" onClick={() => { if (quit) { setQuit(false); onAbandon(); } else setQuit(true); }}>{quit ? 'Tap again to abandon the battle' : 'Abandon this battle'}</button>}
      <button type="button" className="list-row new-row" onClick={onNew}><span className="plus-dot"><Icon name="plus" size={20} /></span><span className="grow">New battle</span><span className="chev" aria-hidden="true" /></button>
      <div className="seg" role="tablist" aria-label="Show">
        {(['all', 'simulator', 'tabletop'] as const).map((m) => (
          <button key={m} type="button" role="tab" aria-selected={filter === m} className={filter === m ? 'on' : ''} onClick={() => setFilter(m)}>{m === 'all' ? 'All' : m === 'simulator' ? 'Simulator' : 'Tabletop'}</button>
        ))}
      </div>
      <div className="list-head"><h3>History</h3>{shown.length > 0 && <button type="button" className="link-btn" onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</button>}<span className="group-count num">{shown.length}</span></div>
      {replayError && <div className="err">{replayError}</div>}
      {shown.length === 0 ? <div className="list-note">No battles yet. A finished simulator battle or tabletop match is kept here.</div> : (
        <div className="list-group">
          {shown.map((log) => {
            const [a, b] = log.players;
            const winner = log.players.find((p) => p.isWinner) ?? (a && b && a.score !== b.score ? (a.score > b.score ? a : b) : undefined);
            const other = winner === a ? b : a;
            // simulator records before 6 Dec 2026 kept player turns (up to 10): never show more rounds than the battle had
            const n = Math.min(log.turn, log.maxTurns || log.turn);
            const rounds = n ? `${n} ${n === 1 ? 'round' : 'rounds'}` : '';
            return (
              <div key={log.id} className="list-row">
                <button type="button" className="list-row-main" disabled={!log.replayState?.timeline} onClick={() => onReplay(log)}>
                  <span className="emb-pair"><ArmyEmblem factionId={facId(a?.faction)} /><ArmyEmblem factionId={facId(b?.faction)} /></span>
                  <span className="row-text">
                    <b>{winner ? `${winner.name} won` : 'Draw'}</b>
                    <span>{[other?.name, rounds, when(log.timestamp)].filter(Boolean).join(', ')}</span>
                  </span>
                  <b className="row-score num">{a?.score ?? 0} : {b?.score ?? 0}</b>
                  {log.replayState?.timeline && <span className="chev" aria-hidden="true" />}
                </button>
                {editing && <button type="button" className="icon-btn danger-text" aria-label="Delete battle" onClick={() => { deleteBattleLog(log.id); setLogs(loadBattleLogs()); }}><Icon name="delete" size={18} /></button>}
              </div>
            );
          })}
        </div>
      )}
      {shown.some((l) => l.replayState?.timeline) && <div className="list-note">Tap a battle to watch its replay.</div>}
    </main>
  );
}
