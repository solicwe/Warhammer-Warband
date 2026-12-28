import { Icon } from '../../icons/Icon';
import type { PlayerId } from '../../../engine/types';
import type { Dock } from '../dock';
import { pName, type Mode } from '../shared';
import { boardUnits, unitById } from '../../../engine/state';
import { plural } from '../../../engine/text';
import { DEATHSTRIKE_RADIUS, designateDeathstrikeTarget, withinMarker } from '../../../factions/deathstrike';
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
import { Chip, Seg } from '../../kit';

/** A media player: what is shown, the scrubber, step by step and the speed; Play and the way back sit in the bar. */
function replayPanel(g: Battle): Dock {
  const { replayPlaying, setReplayPlaying, replaySpeed, setReplaySpeed, onExit, replayIndex, replayCount, onReplaySeek } = g;
  const seek = (i: number) => onReplaySeek?.(Math.max(0, Math.min(replayCount - 1, i)));
  return {
    body: (
      <>
        {head('Replay', `Step ${replayIndex + 1} of ${replayCount}`, { side: <>
          <button type="button" className="round-btn" disabled={replayIndex <= 0} onClick={() => seek(replayIndex - 1)} aria-label="Previous step"><Icon name="stepBack" size={22} /></button>
          <button type="button" className="round-btn" disabled={replayIndex + 1 >= replayCount} onClick={() => seek(replayIndex + 1)} aria-label="Next step"><Icon name="stepNext" size={22} /></button>
        </> })}
        <input type="range" min={0} max={Math.max(0, replayCount - 1)} value={Math.min(replayIndex, replayCount - 1)} aria-label="Seek replay"
          onChange={(e) => onReplaySeek?.(Number(e.currentTarget.value))} />
        <Seg label="Replay speed" value={replaySpeed} options={[0.5, 1, 2, 4].map((v) => [v, `${v}x`] as const)} onPick={setReplaySpeed} />
      </>
    ),
    back: { label: 'History', onClick: onExit },
    main: { label: replayPlaying ? 'Pause' : 'Play', onClick: () => { if (replayIndex + 1 >= replayCount) seek(0); setReplayPlaying((playing) => !playing); } },
  };
}

/** The Deathstrike marker in hand: who stands under it now, and nothing is set before the main button. */
function missilePanel({ s, U, act, flash, setMode, tokenStick }: Battle, { unitId, at }: Extract<Mode, { k: 'deathstrike-target' }>): Dock {
  const under = boardUnits(s).filter((u) => withinMarker(u, at)), foes = under.filter((u) => u.owner !== U(unitId).owner).length, own = under.length - foes;
  return {
    float: tokenStick(),
    body: head('Deathstrike marker', `Move it with the stick, a finger or a tap. The warhead hits every unit within ${DEATHSTRIKE_RADIUS}"`, { icon: 'missile' }),
    back: { label: 'Cancel', onClick: () => setMode(null) },
    main: {
      label: 'Set it here', note: `Under it: ${plural(foes, 'enemy unit')}${own ? `, ${own} of yours` : ''}`,
      onClick: () => { act((g) => designateDeathstrikeTarget(g, unitById(g, unitId), at)); flash('Deathstrike marker set'); setMode(null); },
    },
  };
}

export function panel(g: Battle): Dock {
  const { replayFrames, s, spectate, autoPlay, toggleIdle, showStrats, showCards, actingBot, speed, setSpeed, rush, setRush, abortThinkingRef, thinking, setFinalSeen, selUnit, mode, unitCard, onExit, onWatchReplay, replay } = g;
  if (replay) return replayPanel(g);
  if (s.phase === 'gameover') return {
    body: (
      <>
        {head(s.winner === 'draw' ? 'The battle ends in a draw' : `${pName(s, s.winner as PlayerId)} wins`)}
        <div className="chips">
          <Chip onClick={() => setFinalSeen(false)}>Result</Chip>
          {onWatchReplay && replayFrames.current.length > 0 && <Chip onClick={() => onWatchReplay(replayFrames.current)}>Watch the replay</Chip>}
        </div>
      </>
    ),
    main: { label: 'Back to Battles', onClick: onExit },
  };
  if (spectate) return {
    body: (
      <>
        {selUnit && unitCard(selUnit)}
        {/* idle and bot against bot: what was just done, not only who is playing */}
        {head(<><i className={`side-dot s${actingBot ?? 0}`} aria-hidden="true" /> {actingBot !== null ? pName(s, actingBot) : 'Between turns'}</>, <span className="last-done">{s.log[s.log.length - 1]?.text}</span>)}
        <Seg label="Speed" value={speed} options={[[0, 'Pause'], [1, 'Normal'], [2, 'Fast']]} onPick={setSpeed} />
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
  if (mode?.k === 'deathstrike-target') return missilePanel(g, mode);
  if (s.phase === 'command') return commandPanel(g);
  if (s.phase === 'movement') return movementPanel(g);
  if (s.phase === 'shooting') return shootPanel(g);
  if (s.phase === 'charge') return chargePanel(g);
  if (s.phase === 'fight') return fightPanel(g);
  return {};
}
