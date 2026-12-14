import { Icon } from '../../Icon';
import { PlayerId } from '../../../engine/types';
import { pName } from '../shared';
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
  const { replayFrames, s, replayPlaying, setReplayPlaying, replaySpeed, setReplaySpeed, spectate, actingBot, speed, setSpeed, rush, setRush, abortThinkingRef, thinking, setFinalSeen, selUnit, mode, unitCard, onExit, onWatchReplay, replay, replayIndex, replayCount, onReplaySeek } = g;
    if (replay) return (
      // a media player: what is shown, the scrubber, then back / play / next (History leaves the replay)
      <div className="replay-controls">
        <div className="replay-head">
          <div className="grow"><b>Replay</b><small>Step {replayIndex + 1} of {replayCount}</small></div>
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
        <div className="replay-btns">
          <button className="icon-btn" disabled={replayIndex <= 0} onClick={() => onReplaySeek?.(Math.max(0, replayIndex - 1))} aria-label="Previous step"><Icon name="stepBack" size={26} /></button>
          <button
            className="icon-btn replay-play"
            aria-label={replayPlaying ? 'Pause replay' : 'Play replay'}
            onClick={() => {
              if (replayIndex + 1 >= replayCount) onReplaySeek?.(0);
              setReplayPlaying((playing) => !playing);
            }}
          >
            <Icon name={replayPlaying ? 'pause' : 'play'} size={30} />
          </button>
          <button className="icon-btn" disabled={replayIndex + 1 >= replayCount} onClick={() => onReplaySeek?.(Math.min(replayCount - 1, replayIndex + 1))} aria-label="Next step"><Icon name="stepNext" size={26} /></button>
        </div>
        <div className="seg replay-speed" role="radiogroup" aria-label="Replay speed">
          {[0.5, 1, 2, 4].map((v) => <button key={v} role="radio" aria-checked={replaySpeed === v} className={replaySpeed === v ? 'on' : ''} onClick={() => setReplaySpeed(v)}>{v}x</button>)}
        </div>
      </div>
    );
    if (s.phase === 'gameover') return (
      <div className="end-panel">
        <div className="sheet-title">{s.winner === 'draw' ? 'The battle ends in a draw' : `${pName(s, s.winner as PlayerId)} wins`}</div>
        <div className="row">
        {onWatchReplay && replayFrames.current.length > 0 && (
          <button className="btn" onClick={() => onWatchReplay(replayFrames.current)}>Replay</button>
        )}
        <button className="btn" onClick={() => setFinalSeen(false)}>Result</button>
        <button className="btn primary" onClick={onExit}>Home</button>
        </div>
      </div>
    );
    if (spectate) return (
      <div className="spec-wrap">
        {selUnit && unitCard(selUnit)}
        <div className="row">
          {/* idle and bot-vs-bot: what was just done, not only who is playing */}
          <div className="bot-act spec grow"><span className={`bot-dot s${actingBot ?? 0}`} /><span className="spec-text"><b>{actingBot !== null ? pName(s, actingBot) : 'Between turns'}</b>{s.log.length ? <span>{s.log[s.log.length - 1].text}</span> : null}</span></div>
          <div className="seg spec-speed" role="radiogroup" aria-label="Speed">
            <button role="radio" aria-checked={speed === 0} className={speed === 0 ? 'on' : ''} onClick={() => setSpeed(0)}>Pause</button>
            <button role="radio" aria-checked={speed === 1} className={speed === 1 ? 'on' : ''} onClick={() => setSpeed(1)}>Normal</button>
            <button role="radio" aria-checked={speed === 2} className={speed === 2 ? 'on' : ''} onClick={() => setSpeed(2)}>Fast</button>
          </div>
          {/* watching two bots: leave in one tap, the battle stays saved */}
          <button className="icon-btn spec-exit" onClick={onExit} aria-label="Exit to home (the battle is saved)"><Icon name="close" size={20} /></button>
        </div>
      </div>
    );
    if (s.window && (!actingBot || s.window.player !== actingBot)) return windowPanel(g);
    // the bot's turn: what it just did, in a line (the commander above says why)
    if (actingBot !== null) return (
      <div className="bot-act">
        <span className={`bot-dot s${actingBot}`} />
        <span
          className={`grow ${thinking ? 'bot-skip' : ''}`}
          onClick={() => { if (thinking && abortThinkingRef.current) abortThinkingRef.current(); }}
          title={thinking ? 'Tap to skip thinking and move now' : undefined}
        >
          {thinking ? `${pName(s, actingBot)} is weighing its turn… (tap to move)` : `${pName(s, actingBot)} is playing…`}
        </span>
        {thinking && (
          <button
            className="btn small primary"
            onClick={() => { if (abortThinkingRef.current) abortThinkingRef.current(); }}
            title="Force bot to move immediately without waiting"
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
