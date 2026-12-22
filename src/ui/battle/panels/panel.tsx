import { Icon } from '../../Icon';
import type { PlayerId } from '../../../engine/types';
import type { Dock } from '../dock';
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
import { dicePanel } from './dicePanel';
import { missionPanel } from './missionPanel';
import { head } from './parts';
import { stratsPanel } from './stratsPanel';
import { extraMovePanel } from './extraMovePanel';

/** A media player: what is shown, the scrubber, step by step and the speed; Play and the way back sit in the bar. */
function replayPanel(g: Battle): Dock {
  const { replayPlaying, setReplayPlaying, replaySpeed, setReplaySpeed, onExit, replayIndex, replayCount, onReplaySeek } = g;
  const seek = (i: number) => onReplaySeek?.(Math.max(0, Math.min(replayCount - 1, i)));
  return {
    body: (
      <div className="replay-controls">
        <div className="replay-head">
          <div className="grow"><b>Replay</b><small>Step {replayIndex + 1} of {replayCount}</small></div>
          <button type="button" className="round-btn" disabled={replayIndex <= 0} onClick={() => seek(replayIndex - 1)} aria-label="Previous step"><Icon name="stepBack" size={22} /></button>
          <button type="button" className="round-btn" disabled={replayIndex + 1 >= replayCount} onClick={() => seek(replayIndex + 1)} aria-label="Next step"><Icon name="stepNext" size={22} /></button>
        </div>
        <input type="range" min={0} max={Math.max(0, replayCount - 1)} value={Math.min(replayIndex, replayCount - 1)} aria-label="Seek replay" className="replay-seek"
          onChange={(e) => onReplaySeek?.(Number(e.currentTarget.value))} />
        <div className="seg replay-speed" role="radiogroup" aria-label="Replay speed">
          {[0.5, 1, 2, 4].map((v) => <button key={v} role="radio" aria-checked={replaySpeed === v} className={replaySpeed === v ? 'on' : ''} onClick={() => setReplaySpeed(v)}>{v}x</button>)}
        </div>
      </div>
    ),
    back: { label: 'History', onClick: onExit },
    main: { label: replayPlaying ? 'Pause' : 'Play', onClick: () => { if (replayIndex + 1 >= replayCount) seek(0); setReplayPlaying((playing) => !playing); } },
  };
}

export function panel(g: Battle): Dock {
  const { replayFrames, s, spectate, autoPlay, toggleIdle, showStrats, showCards, actingBot, speed, setSpeed, rush, setRush, abortThinkingRef, thinking, setFinalSeen, selUnit, mode, unitCard, onExit, onWatchReplay, replay } = g;
  if (replay) return replayPanel(g);
  if (s.phase === 'gameover') return {
    body: (
      <>
        {head(s.winner === 'draw' ? 'The battle ends in a draw' : `${pName(s, s.winner as PlayerId)} wins`)}
        <div className="chip-picks">
          <button type="button" className="chip-pick" onClick={() => setFinalSeen(false)}>Result</button>
          {onWatchReplay && replayFrames.current.length > 0 && <button type="button" className="chip-pick" onClick={() => onWatchReplay(replayFrames.current)}>Watch the replay</button>}
        </div>
      </>
    ),
    main: { label: 'Home', onClick: onExit },
  };
  if (spectate) return {
    body: (
      <>
        {selUnit && unitCard(selUnit)}
        {/* idle and bot against bot: what was just done, not only who is playing */}
        {head(<><i className={`side-dot s${actingBot ?? 0}`} aria-hidden="true" /> {actingBot !== null ? pName(s, actingBot) : 'Between turns'}</>, <span className="last-done">{s.log[s.log.length - 1]?.text}</span>)}
        <div className="seg" role="radiogroup" aria-label="Speed">
          {['Pause', 'Normal', 'Fast'].map((name, v) => <button key={name} type="button" role="radio" aria-checked={speed === v} className={speed === v ? 'on' : ''} onClick={() => setSpeed(v as 0 | 1 | 2)}>{name}</button>)}
        </div>
      </>
    ),
    main: autoPlay ? { label: 'Take over', onClick: toggleIdle } : { label: 'Leave', note: 'The battle is saved', quiet: true, onClick: onExit },
  };
  if (showCards) return missionPanel(g);
  if (showStrats) return stratsPanel(g);
  // a stratagem of this moment is answered before the dice go on
  if (s.attack && s.window?.kind !== 'stratReaction') return dicePanel(g);
  if (s.window && s.window.player !== actingBot) return windowPanel(g);
  // the bot's turn: the whole map stays in view; the button hurries it along (a tap also ends its thinking)
  if (actingBot !== null) return {
    body: selUnit ? unitCard(selUnit) : undefined,
    main: {
      label: rush ? 'Normal speed' : 'Faster', note: `${pName(s, actingBot)} ${thinking ? 'is thinking' : 'is playing'}`, quiet: true, coach: 'faster',
      onClick: () => { if (thinking) abortThinkingRef.current?.(); setRush((v) => !v); },
    },
  };
  if (s.phase === 'scouts') return scoutsPanel(g);
  if (mode?.k === 'move' && (mode.kind === 'extra' || mode.kind === 'surge')) return extraMovePanel(g);
  if (s.window) return windowPanel(g);
  if (s.phase === 'deploy') return deployPanel(g);
  if (s.phase === 'command') return commandPanel(g);
  if (s.phase === 'movement') return movementPanel(g);
  if (s.phase === 'shooting') return shootPanel(g);
  if (s.phase === 'charge') return chargePanel(g);
  if (s.phase === 'fight') return fightPanel(g);
  return {};
}
