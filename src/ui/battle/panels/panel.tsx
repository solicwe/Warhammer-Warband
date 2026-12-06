import { Icon } from '../../Icon';
import { PlayerId } from '../../../engine/types';
import { PHASE_TH, pName } from '../shared';
import type { Battle } from '../useBattle';
import { chargePanel } from './chargePanel';
import { shootPanel } from './shootPanel';
import { movementPanel } from './movementPanel';
import { commandPanel } from './commandPanel';
import { fightPanel } from './fightPanel';
import { scoutsPanel } from './scoutsPanel';
import { windowPanel } from './windowPanel';
import { deployPanel } from './deployPanel';
import { extraMovePanel } from './extraMovePanel';

export function panel(g: Battle) {
  const { replayFrames, s, replayPlaying, setReplayPlaying, spectate, actingBot, speed, setSpeed, rush, setRush, abortThinkingRef, thinking, setFinalSeen, setSel, selUnit, mode, unitCard, onExit, onWatchReplay, replay, replayIndex, replayCount, onReplaySeek } = g;
    if (replay) return (
      <div className="replay-controls">
        <div className="row wrap">
          <div className="grow">Replay · Round {s.round} · {PHASE_TH[s.phase]}</div>
          <button className="btn" disabled={replayIndex <= 0} onClick={() => onReplaySeek?.(Math.max(0, replayIndex - 1))} aria-label="Previous step">◀</button>
          <button
            className="btn primary"
            aria-label={replayPlaying ? 'Pause replay' : 'Play replay'}
            onClick={() => {
              if (replayIndex + 1 >= replayCount) onReplaySeek?.(0);
              setReplayPlaying((playing) => !playing);
            }}
          >
            {replayPlaying ? 'Pause' : 'Play'}
          </button>
          <button className="btn" disabled={replayIndex + 1 >= replayCount} onClick={() => onReplaySeek?.(Math.min(replayCount - 1, replayIndex + 1))} aria-label="Next step">▶</button>
          <button className="btn" onClick={onExit}>History</button>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(0, replayCount - 1)}
          value={Math.min(replayIndex, replayCount - 1)}
          aria-label="Seek replay"
          className="replay-seek"
          onChange={(e) => onReplaySeek?.(Number(e.currentTarget.value))}
        />
        <div className="row tiny muted"><span>Action {replayIndex + 1} / {replayCount}</span><span>{PHASE_TH[s.phase]}</span></div>
      </div>
    );
    if (s.phase === 'gameover') return (
      <div className="row">
        <div className="handoff grow">{s.winner === 'draw' ? 'The battle ends in a draw' : `${pName(s, s.winner as PlayerId)} wins`}</div>
        {onWatchReplay && replayFrames.current.length > 0 && (
          <button className="btn" onClick={() => onWatchReplay(replayFrames.current)}>Watch Replay</button>
        )}
        <button className="btn" onClick={() => setFinalSeen(false)}>Result</button>
        <button className="btn primary" onClick={onExit}>Home</button>
      </div>
    );
    if (spectate) return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
        {selUnit && (
          <div style={{ position: 'relative' }}>
            {unitCard(selUnit)}
            <button
              className="btn icon-only small"
              onClick={(e) => { e.stopPropagation(); setSel(null); }}
              style={{ position: 'absolute', top: 4, right: 4, padding: '2px 6px', fontSize: 11, background: 'rgba(0,0,0,0.4)', borderRadius: 4, zIndex: 2 }}
              title="Close inspection"
            >
              ✕
            </button>
          </div>
        )}
        <div className="row">
          {/* idle and bot-vs-bot: what was just done, not only who is playing */}
          <div className="bot-act spec grow"><span className={`bot-dot s${actingBot ?? 0}`} /><span className="spec-text"><b>{actingBot !== null ? pName(s, actingBot) : 'Between turns'}</b>{s.log.length ? <span>{s.log[s.log.length - 1].text}</span> : null}</span></div>
          <div className="seg spec-speed" role="radiogroup" aria-label="Speed">
            <button role="radio" aria-checked={speed === 0} className={speed === 0 ? 'on' : ''} onClick={() => setSpeed(0)}>Pause</button>
            <button role="radio" aria-checked={speed === 1} className={speed === 1 ? 'on' : ''} onClick={() => setSpeed(1)}>Normal</button>
            <button role="radio" aria-checked={speed === 2} className={speed === 2 ? 'on' : ''} onClick={() => setSpeed(2)}>Fast</button>
          </div>
        </div>
      </div>
    );
    if (s.window && (!actingBot || s.window.player !== actingBot)) return windowPanel(g);
    // the bot's turn: what it just did, in a line (the commander above says why)
    if (actingBot !== null) return (
      <div className="bot-act">
        <span className={`bot-dot s${actingBot}`} />
        <span
          className="grow"
          onClick={() => { if (thinking && abortThinkingRef.current) abortThinkingRef.current(); }}
          style={{ cursor: thinking ? 'pointer' : 'default' }}
          title={thinking ? 'Tap to skip thinking and move now' : undefined}
        >
          {thinking ? `${pName(s, actingBot)} is weighing its turn… (tap to move)` : `${pName(s, actingBot)} is playing…`}
        </span>
        {thinking && (
          <button
            className="btn small primary"
            onClick={() => { if (abortThinkingRef.current) abortThinkingRef.current(); }}
            title="Force bot to move immediately without waiting"
            style={{ fontWeight: 700 }}
          >
            Move Now
          </button>
        )}
        <button
          className={`btn small ff ${rush ? 'on' : ''}`}
          aria-pressed={rush}
          onClick={() => {
            if (thinking && abortThinkingRef.current) abortThinkingRef.current();
            setRush((v) => !v);
          }}
          title="Speed up the bot's turn: shorter pauses, results only"
        >
          <Icon name="advance" size={16} /> {rush ? 'Fast' : 'Faster'}
        </button>
      </div>
    );
    if (s.phase === 'scouts') return scoutsPanel(g);
    if (mode?.k === 'move' && (mode.kind === 'extra' || mode.kind === 'surge')) return extraMovePanel(g);
    if (s.window) return windowPanel(g);
    if (s.phase === 'deploy') return deployPanel(g);
    if (s.phase === 'command') return commandPanel(g);
    if (s.phase === 'movement') return movementPanel(g);
    if (s.phase === 'shooting') return shootPanel(g);
    if (s.phase === 'charge') return chargePanel(g);
    if (s.phase === 'fight') return fightPanel(g);
    return null;
}
