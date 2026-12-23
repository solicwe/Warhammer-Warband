// The battle screen's layout: header, board, and the panel over its bar (battle/dock.tsx). All state is in battle/useBattle.
import type { CSSProperties } from 'react';
import { advantage } from '../ai/botLook';
import { RULES } from '../engine/config';
import { validatePlacement } from '../engine/game';
import { unitById } from '../engine/state';
import type { Phase } from '../engine/types';
import { designateDeathstrikeTarget } from '../factions/deathstrike';
import { AttackReport } from './AttackReport';
import { BattleDock, DockBar } from './battle/dock';
import { MenuSheet } from './battle/MenuSheet';
import { unitAbilities } from './battle/panels/abilities';
import { lastPos, phaseName } from './battle/shared';
import { useBattle, type GameScreenProps } from './battle/useBattle';
import { Board } from './Board';
import { getPlayerFactionTheme } from './factionColors';
import { AdvantageBar, RoundSummary, ScorePill, tally } from './Hud';
import { InlineErrorBoundary } from './InlineErrorBoundary';
import { RollOverlay } from './RollOverlay';
import { UnitView } from './Sheet';
import { SheetHeader } from './SheetHeader';

const PHASES: Phase[] = ['command', 'movement', 'shooting', 'charge', 'fight'];

export function GameScreen(props: GameScreenProps) {
  const g = useBattle(props);
  const {
    s, act, bots, spectate, actingBot, speed, rush, showMenu, setShowCards, setCardSide, fxLevel, shake, reporting, setReporting, summary, setSummary, rolling, setRolling,
    setFinalSeen, sel, setSel, mode, setMode, draft, setDraft, check, setCheck, toast, sheet, setSheet, sheetModel, focusUnit, setFocusUnit, spot, spotLook, flash, triggerShake, U,
    canAct, actor, modeUnit, targets, destinyRuinTargets, picked, onTapUnit, onTapBoard, maxFor, walkDraft, onDragEnd, me, goals, buffTags, riled, badges, losLines, aims, noLos,
    tape, setTape, tapeInfo, rings, asks, chosen, zoneGuide, draftUnit, sideLabel, turnText, final, sideCards, p0Theme, p1Theme, replayFrames, onExit, onWatchReplay, replay,
  } = g;
  return (
    <div
      className={`game ${(reporting || rolling) && actingBot === null ? 'telling' : ''}`}
      style={{
        '--p0': p0Theme.primary,
        '--p1': p1Theme.primary,
      } as CSSProperties}
    >
      <header className="game-top">
        <div className="topbar">
          <div className="round-box" aria-label="Battle status">
            <span className="rb-round">{s.phase === 'deploy' ? ((s.reservesDeclared ?? []).includes(me) ? 'Deployment' : 'Battle formation') : s.phase === 'scouts' ? 'Pre-battle' : `Round ${s.round}`}</span>
            <span className="rb-turn">{spectate ? turnText : bots.includes(s.active) ? `${s.players[s.active].name}'s turn` : 'Your turn'}</span>
          </div>
          {/* both scores in one pill; it opens the mission cards */}
          <ScorePill s={s} labels={[sideLabel(0), sideLabel(1)]} onOpen={() => { setCardSide(null); setShowCards(true); }} />
        </div>
        {PHASES.includes(s.phase) && (
          <ol className="phasebar" aria-label="Phases">
            {PHASES.map((ph, i) => <li key={ph} className={s.phase === ph ? 'on' : i < PHASES.indexOf(s.phase) ? 'done' : ''} aria-current={s.phase === ph ? 'step' : undefined}>{phaseName(ph)}</li>)}
          </ol>
        )}
        {/* who is ahead, as a thin line under the header (points, objectives held, army left) */}
        {s.phase !== 'deploy' && <AdvantageBar share={advantage(s)} names={[s.players[0].name, s.players[1].name]} colors={[getPlayerFactionTheme(s, 0).primary, getPlayerFactionTheme(s, 1).primary]} />}
      </header>

      <div className={`board-wrap ${shake ? `shake-${shake}` : ''}`}>
        <InlineErrorBoundary name="Battlefield Board" onRecover={() => { setSel(null); setMode(null); setDraft(null); }}>
          <Board
            s={s}
            viewer={actor}
            selected={sel}
            focusUnit={focusUnit}
            spot={spot}
            spotLook={spotLook}
            movable={
              !mode && ['movement', 'shooting', 'charge'].includes(s.phase) && actor === s.active && !bots.includes(s.active) ? s.units.filter(canAct).map((u) => u.id)
              : undefined
            }
            draftUnit={draftUnit}
            draft={draft}
            edgeGuide={mode?.k === 'place' && mode.how === 'ingress' ? RULES.reserves.edgeDistance : undefined}
            zoneGuide={zoneGuide}
            maxFor={mode?.k === 'place' ? undefined : maxFor}
            walk={mode?.k === 'place' ? undefined : walkDraft}
            animateMoves={replay ? [0, 1] : bots.length ? bots : undefined}
            bad={check?.bad}
            errors={check?.errors}
            targets={targets}
            marked={destinyRuinTargets}
            picked={picked}
            rings={rings}
            asks={asks?.of === 'objective' ? { ids: asks.ids, on: chosen } : undefined}
            badges={badges}
            buffTags={buffTags}
            riled={riled}
            goals={goals}
            losLines={losLines}
            aims={aims}
            noLos={noLos}
            onTapUnit={onTapUnit}
            measure={tape.on ? { a: tape.a, b: tape.b, label: tapeInfo?.text, los: tapeInfo?.los } : undefined}
            onTapBoard={onTapBoard}
            onDraft={(d) => {
              setDraft(d);
              if (mode?.k === 'place' && modeUnit && (mode.how === 'ingress' || mode.how === 'deepStrike' || mode.how === 'infiltrate')) {
                const chk = validatePlacement(s, modeUnit, lastPos(d), mode.how);
                setCheck(chk.ok ? null : chk);
              } else { setCheck(null); }
            }}
            onMoveDeathstrikeMarker={(unitId, pt) => {
              act((g) => {
                const gu = unitById(g, unitId);
                designateDeathstrikeTarget(g, gu, pt);
              });
              flash(`Deathstrike marker moved to (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
            }}
            onTapDeathstrikeMarker={(unitId) => {
              setSel(unitId);
              setFocusUnit(unitId);
              setMode({ k: 'deathstrike-target', unitId });
              flash('Deathstrike target marker selected — drag marker or tap board to relocate');
            }}
            onDragEnd={onDragEnd}
            side={sideCards}
          />
        </InlineErrorBoundary>

        {toast && <div className="toast">{toast}</div>}
        {/* on the board, under the phase bar: it never covers the tabs or takes a tap */}
        {tape.on && (
          <div className="tape-bar">
            <span>{tapeInfo ? tapeInfo.line : tape.a ? 'Tap the second point (tap a model = base to base + line of sight)' : 'Tape measure: tap a model or a first point'}</span>
            <button type="button" className="chip-pick" onClick={() => setTape({ on: false })}>Close</button>
          </div>
        )}
        {mode?.k === 'deathstrike-target' && (
          <div className="tape-bar">
            <span>Deathstrike: tap the battlefield to place the target marker (6" blast)</span>
            <button type="button" className="chip-pick" onClick={() => setMode(null)}>Cancel</button>
          </div>
        )}
      </div>
      <aside className="game-side">
        <AttackReport s={s} level={((spectate && speed === 2) || (rush && actingBot !== null)) && fxLevel === 'full' ? 'short' : fxLevel} quick={(o) => spectate || rush || bots.includes(o)} onBusy={setReporting} onShake={triggerShake} />
        <InlineErrorBoundary name="This phase" onRecover={() => { setSel(null); setMode(null); setDraft(null); setCheck(null); }} foot={<DockBar g={g} />}>
          <BattleDock g={g} />
        </InlineErrorBoundary>
      </aside>

      <RollOverlay s={s} onBusy={setRolling} quick={spectate || (rush && actingBot !== null)} />
      {sheet && (
        <div className="tray-backdrop" onClick={() => setSheet(null)}>
          <div className="tray" onClick={(e) => e.stopPropagation()}>
            <SheetHeader onClose={() => setSheet(null)} />
            {(() => {
              const targetU = U(sheet);
              const sameNameUnits = targetU ? s.units.filter((x) => x.owner === targetU.owner && x.name === targetU.name) : [];
              const squadNum = sameNameUnits.length > 1 && targetU ? sameNameUnits.findIndex((x) => x.id === targetU.id) + 1 : undefined;
              return <UnitView u={targetU} model={sheetModel} squadNum={squadNum} sub={s.players[targetU.owner]?.subfaction} />;
            })()}
            {unitAbilities(g, U(sheet))}
          </div>
        </div>
      )}

      {showMenu && <MenuSheet g={g} />}
      {summary && !final && <RoundSummary s={s} t={summary} onClose={() => setSummary(null)} />}
      {final && (
        <RoundSummary s={s} t={tally(s, null)} final onClose={() => setFinalSeen(true)}
          actions={<>
            {onWatchReplay && replayFrames.current.length > 0 && (
              <button className="btn" onClick={(e) => { e.stopPropagation(); onWatchReplay(replayFrames.current); }}>Watch Replay</button>
            )}
            <button className="btn" onClick={(e) => { e.stopPropagation(); setFinalSeen(true); }}>See the board</button>
            <button className="btn primary" onClick={(e) => { e.stopPropagation(); onExit(); }}>Back to home</button>
          </>} />
      )}

    </div>
  );
}
