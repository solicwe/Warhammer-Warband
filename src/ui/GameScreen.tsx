import { unitSubDetails } from './loadout';
import { Em } from './Em';
import { finishAttack, resolveAll, stepAttack } from '../engine/attack';
import { dispositionById, MISSIONS, primaryById, RULES, type DispositionId } from '../engine/config';
import { SheetHeader } from './SheetHeader';
import { closeWindow, concludeFight, validatePlacement, swapSecondary } from '../engine/game';
import { useFreeDie } from '../rules-engine/activations';
import { advantage } from '../ai/botLook';
import { Icon } from './Icon';
import { RollOverlay, roundsText, SecondaryCard } from './RollOverlay';
import { InlineErrorBoundary } from './InlineErrorBoundary';
import { beaconCandidates, guardOptions, objLocationDesc, secondaryDead, secondaryGoal, secondaryPreview, setBeacon, setGuard, setTemptingTarget, temptingTargetCandidates } from '../engine/secondaries';
import { EFFECT_LABEL, stratagemBlock, stratagemsNow, applyDetachmentStratagem, stratCandidates, stratagemShortSummary } from '../rules-engine/stratagems';
import { StratUseCard } from './StratUse';
import { declineReroll, rerollAttackCount, setPrecisionTarget, toggleRerollPick, unfiredWeaponNames } from '../engine/attack';
import { boardUnits, lastRound, onBoard, other, unitById } from '../engine/state';
import type { PlayerId } from '../engine/types';
import { Board } from './Board';
import { DiceTray } from './DiceTray';
import { Coach, saveCoach } from './Coach';
import { UnitView } from './Sheet';
import { AttackReport } from './AttackReport';
import { AdvantageBar, RoundSummary, SideScore, tally } from './Hud';
import { play, setSoundOn } from './sfx';
import { getPlayerFactionTheme } from './factionColors';
import { designateDeathstrikeTarget } from '../factions/deathstrike';
import { PHASE_TH, lastPos, pName } from './battle/shared';
import { panel } from './battle/panels/panel';
import { missionsSheet } from './battle/panels/missionsSheet';
import { useBattle, type GameScreenProps } from './battle/useBattle';

export function GameScreen(props: GameScreenProps) {
  const g = useBattle(props);
  const {
    replayFrames,
    s,
    act,
    undo,
    canUndo,
    autoPlay,
    bots,
    spectate,
    actingBot,
    speed,
    setSpeed,
    rush,
    setRush,
    coach,
    setCoachRaw,
    setCoach,
    showMenu,
    setShowMenu,
    menuSets,
    setMenuSets,
    showCards,
    setShowCards,
    cardSide,
    setCardSide,
    showGoals,
    setShowGoals,
    showMissions,
    setShowMissions,
    traySwipeStart,
    fxLevel,
    setFxLevel,
    sound,
    setSound,
    fastShooting,
    setFastShooting,
    shake,
    reporting,
    setReporting,
    summary,
    setSummary,
    rolling,
    setRolling,
    setFinalSeen,
    sel,
    setSel,
    mode,
    draft,
    setDraft,
    drawerMin,
    setDrawerMin,
    check,
    setCheck,
    toast,
    sheet,
    setSheet,
    sheetModel,
    showStrats,
    stratOpen,
    setStratOpen,
    setShowStrats,
    stratUnit,
    setStratUnit,
    stratPick,
    setStratPick,
    stratPlayer,
    setStratPlayer,
    openStrats,
    focusUnit,
    setFocusUnit,
    setMode,
    flash,
    triggerShake,
    U,
    actor,
    modeUnit,
    owNow,
    heroicNumbers,
    targets,
    destinyRuinTargets,
    picked,
    onTapUnit,
    onTapBoard,
    maxFor,
    walkDraft,
    onDragEnd,
    me,
    goals,
    buffTags,
    riled,
    badges,
    losLines,
    noLos,
    quickActions,
    tape,
    setTape,
    tapeInfo,
    rings,
    zoneGuide,
    onTrayClose,
    onReroll,
    onActOfFaith,
    abilityBar,
    draftUnit,
    sideLabel,
    turnText,
    final,
    tip,
    sideCards,
    p0Theme,
    p1Theme,
    onExit,
    onWatchReplay,
    replay,
  } = g;
  /** Idle: the bot plays both sides until the player takes over again (a tool in Classic, in the menu in the new skins). */
  const toggleIdle = () => {
              const next = !autoPlay;
              if (next) {
                setSpeed(2);
                setRush(true);
                act((g) => {
                  g.idleBots = g.bots ?? (g.botPlayer != null ? [g.botPlayer] : []);
                  g.bots = [0, 1];
                  if (g.phase === 'deploy') {
                    g.autoDeploy = [0, 1];
                    g.deployAllOnField = [0, 1];
                  }
                });
                flash('Idle: AI bot takes over');
              } else {
                setRush(false);
                act((g) => { g.bots = g.idleBots; delete g.idleBots; });
                flash('Idle off: your turn to play');
              }
  };
  return (
    <div
      className={`game ${(reporting || rolling) && actingBot === null ? 'telling' : ''}`}
      style={{
        '--p0': p0Theme.primary,
        '--p0-accent': p0Theme.secondary,
        '--p0-soft': p0Theme.soft,
        '--p0-glow': p0Theme.glow,
        '--p1': p1Theme.primary,
        '--p1-accent': p1Theme.secondary,
        '--p1-soft': p1Theme.soft,
        '--p1-glow': p1Theme.glow,
      } as React.CSSProperties}
    >
      <header className="game-top">
        <div className="topbar">
          <button className="icon-btn" onClick={() => setShowMenu(true)} aria-label="Menu"><Icon name="menu" size={24} /></button>
          <SideScore s={s} p={0} label={sideLabel(0)} onOpen={() => { setCardSide(0); setShowCards(true); }} />
          <div className="round-box" aria-label="Battle status">
            <span className="rb-round sk-only">{s.phase === 'deploy' ? ((s.reservesDeclared ?? []).includes(me) ? 'Deployment' : 'Battle formation') : s.phase === 'scouts' ? 'Pre-battle' : `Round ${s.round}${PHASE_TH[s.phase] ? `, ${PHASE_TH[s.phase][0]}${PHASE_TH[s.phase].slice(1).toLowerCase()}` : ''}`}</span>
            <span className="rb-turn sk-only">{spectate ? turnText : bots.includes(s.active) ? `${s.players[s.active].name}'s turn` : 'Your turn'}</span>
            <span className="rb-round cl-only">{s.phase === 'deploy' ? 'Deployment' : s.phase === 'scouts' ? 'Pre-battle' : `Round ${s.round}/${Math.max(s.round, lastRound(s))}`}</span>
            <span className={`rb-turn cl-only ${s.active ? 'p1' : 'p0'}`}>{turnText}</span>
          </div>
          <SideScore s={s} p={1} label={sideLabel(1)} onOpen={() => { setCardSide(1); setShowCards(true); }} />
          {/* iPhone and Android skins: one pill with both scores (the two side scores above are hidden there) */}
          <button className="score-pill" onClick={() => { setCardSide(null); setShowCards(true); }} aria-label={`Score: ${sideLabel(0)} ${s.players[0].vp + s.players[0].secVp}, ${sideLabel(1)} ${s.players[1].vp + s.players[1].secVp}. Open the mission cards`}>
            <i className="sp-dot s0" aria-hidden="true" /><b className="num">{s.players[0].vp + s.players[0].secVp}</b><span aria-hidden="true">:</span><b className="num">{s.players[1].vp + s.players[1].secVp}</b><i className="sp-dot s1" aria-hidden="true" />
          </button>
          {/* the tools stay together: when the bar is too narrow they take a second row instead of going off screen */}
          <div className={`tb-tools ${mode && mode.k !== 'move' ? 'tb-busy' : ''}`}>
          <button className="tb-tool sk-only cp-tool" onClick={() => openStrats()} aria-label={`Stratagems, ${s.players[me].cp} Command points`}>
            <span className="tb-ico"><Icon name="zap" size={20} /></span>
            <span className="tb-lbl">{s.players[me].cp} CP</span>
          </button>
          <button className="tb-tool" onClick={() => { setCardSide(null); setShowCards(true); }} aria-label="Mission cards">
            <span className="tb-ico"><Icon name="cards" size={20} />{s.players[me].secActive.length > 0 && <i className="tb-badge">{s.players[me].secActive.length}</i>}</span>
            <span className="tb-lbl">Mission</span>
          </button>
          <button className="tb-tool cl-only" onClick={() => openStrats()} aria-label="Stratagems">
            <span className="tb-ico"><Icon name="strat" size={20} /></span>
            <span className="tb-lbl">Strat</span>
          </button>
          <button
            className={`tb-tool idle-btn cl-only ${autoPlay ? 'active' : ''}`}
            onClick={toggleIdle}
            aria-label="Toggle Idle Auto-Play"
            title="Toggle Autonomous Idle Mode"
            style={autoPlay ? { color: '#4ade80' } : undefined}
          >
            <span className="tb-ico"><Icon name="bot" size={20} /></span>
            <span className="tb-lbl">{autoPlay ? 'Idle on' : 'Idle'}</span>
          </button>
          <button className="tb-tool sk-only" disabled={!canUndo} onClick={() => { undo(); setMode(null); flash('Undone one step'); }} aria-label="Undo action">
            <span className="tb-ico"><Icon name="undo" size={20} /></span>
            <span className="tb-lbl">Undo</span>
          </button>
          <button className="tb-tool sk-only" onClick={() => setShowMenu(true)} aria-label="More: menu, Idle, settings">
            <span className="tb-ico"><Icon name="more" size={20} /></span>
            <span className="tb-lbl">More</span>
          </button>
          {canUndo && (
            <button
              className="tb-tool undo-tool cl-only"
              onClick={() => { undo(); setMode(null); flash('Undone one step'); }}
              aria-label="Undo action"
              title="Undo last action (Ctrl+Z)"
              style={{ color: '#f59e0b' }}
            >
              <span className="tb-ico"><Icon name="undo" size={20} /></span>
              <span className="tb-lbl">Undo</span>
            </button>
          )}
          </div>
        </div>
        {s.phase !== 'deploy' && <AdvantageBar share={advantage(s)} names={[s.players[0].name, s.players[1].name]} colors={[getPlayerFactionTheme(s, 0).primary, getPlayerFactionTheme(s, 1).primary]} />}
        {['command', 'movement', 'shooting', 'charge', 'fight'].includes(s.phase) && (
          <div className={`phasebar a${s.active}`}>
            {(['command', 'movement', 'shooting', 'charge', 'fight'] as const).map((ph) => (
              <span key={ph} className={s.phase === ph ? 'on' : ['command', 'movement', 'shooting', 'charge', 'fight'].indexOf(ph) < ['command', 'movement', 'shooting', 'charge', 'fight'].indexOf(s.phase) ? 'done' : ''}>{PHASE_TH[ph][0]}{PHASE_TH[ph].slice(1).toLowerCase()}</span>
            ))}
          </div>
        )}
      </header>

      <div className={`board-wrap ${shake ? `shake-${shake}` : ''}`}>
        <InlineErrorBoundary name="Battlefield Board" onRecover={() => { setSel(null); setMode(null); setDraft(null); }}>
          <Board
            s={s}
            viewer={actor}
            selected={sel}
            focusUnit={focusUnit}
            movable={
              s.phase === 'movement' && !mode ? s.units.filter((u) => u.owner === s.active && onBoard(u) && !u.move).map((u) => u.id)
              : (!mode && s.window?.kind === 'fireOverwatch' && s.window.player === actor) ? owNow.map((u) => u.id)
              : undefined
            }
            draftUnit={draftUnit}
            draft={draft}
            unitNumbers={heroicNumbers}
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
            badges={badges}
            buffTags={buffTags}
            riled={riled}
            goals={goals}
            losLines={losLines}
            noLos={noLos}
            quickActions={quickActions}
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
        <AttackReport s={s} level={((spectate && speed === 2) || (rush && actingBot !== null)) && fxLevel === 'full' ? 'short' : fxLevel} quick={(o) => spectate || rush || bots.includes(o)} onBusy={setReporting}
          onShake={triggerShake} />

        {toast && <div className="toast">{toast}</div>}
        {/* on the board, under the phase bar: it never covers the tabs or takes a tap */}
        {tape.on && (
          <div className="tape-bar">
            <span>{tapeInfo ? tapeInfo.line : tape.a ? 'Tap the second point (tap a model = base to base + line of sight)' : 'Tape measure: tap a model or a first point'}</span>
            <button className="btn small" onClick={() => setTape({ on: false })}>Close</button>
          </div>
        )}
        {stratPick && (
          <div className="tape-bar">
            <span>Stratagem: tap the unit that uses it</span>
            <button className="btn small" onClick={() => setStratPick(null)}>Cancel</button>
          </div>
        )}
        {mode?.k === 'deathstrike-target' && (
          <div className="tape-bar" style={{ background: '#1c1917', borderColor: '#ea580c' }}>
            <span style={{ color: '#fdba74', fontWeight: 700 }}>Tap anywhere on battlefield to place Deathstrike target marker (6" blast)</span>
            <button className="btn small" onClick={() => setMode(null)}>Cancel</button>
          </div>
        )}




      </div>
      <aside className={`game-side draggable-drawer ${(reporting || rolling) && actingBot === null ? 'tucked' : ''} ${drawerMin ? 'mini' : ''} ${mode ? 'moving' : ''}`}>
        <button className="drawer-handle" aria-label={drawerMin ? 'Show the panel' : 'Fold the panel down'} aria-expanded={!drawerMin} onClick={() => setDrawerMin((v) => !v)}>
          <span className="drawer-grip" aria-hidden="true" />
        </button>
        <div className={`panel ${actor ? 's1' : ''}`}>
          {bots.length === 0 && s.phase !== 'deploy' && s.phase !== 'gameover' && !s.window && <div className="label"><span className={`side-dot s${actor}`} aria-hidden="true" /> {pName(s, actor)} to act</div>}
          <InlineErrorBoundary name={`Phase: ${s.phase}`} onRecover={() => { setSel(null); setMode(null); setDraft(null); setCheck(null); }}>
            {panel(g)}
          </InlineErrorBoundary>
        </div>
      </aside>

      <Coach tip={tip} onSeen={(id) => setCoachRaw((c) => { if (c.seen.includes(id)) return c; const n = { ...c, seen: [...c.seen, id] }; saveCoach(n); return n; })} onOff={() => setCoach({ ...coach, off: true })} />
      <RollOverlay s={s} onBusy={setRolling} quick={spectate || (rush && actingBot !== null)} />
      {s.attack && (
        <DiceTray
          s={s}
          onStrat={(pl) => openStrats(pl)}
          stratFor={([0, 1] as PlayerId[]).filter((p) => !bots.includes(p))}
          botSides={bots}
          onStep={() => act((g) => stepAttack(g))}
          onReroll={onReroll}
          onActOfFaith={onActOfFaith}
          onFree={(k, i) => { const e = act((g) => useFreeDie(g, k, i)); if (e) flash(e); }}
          onPrecision={(id) => act((g) => setPrecisionTarget(g, id))}
          onSkip={() => {
            const at = s.attack;
            if (!at) return;
            const attacker = s.units.find((u) => u.id === at.attackerId);
            act((g) => {
              resolveAll(g);
              finishAttack(g);
              if (at.kind === 'overwatch') closeWindow(g);
              if (at.kind === 'fight' && attacker) {
                concludeFight(g, attacker.id);
              }
            });
            setMode(null);
            if (!spectate && at.kind === 'shoot' && attacker && !unfiredWeaponNames(attacker).length) setSel(null);
          }}
          onClose={onTrayClose}
          onPick={(i) => act((g) => toggleRerollPick(g, i))}
          onKeep={() => act((g) => declineReroll(g))}
          onCR={(what) => {
            const e = act((g) => {
              const at = g.attack!;
              if (what === 'attacks') return rerollAttackCount(g, at.idx);
              const p = at.pools[at.idx];
              p.crDamage = !p.crDamage;
              return null;
            });
            if (e) flash(e);
          }}
          auto={!!s.attack.defenderRolls && bots.includes(U(s.attack.attackerId).owner)}
        />
      )}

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
            {abilityBar(U(sheet).owner, { unitId: sheet })}
          </div>
        </div>
      )}

      {showMissions && missionsSheet(g)}
      {showCards && (() => {
        const p = cardSide ?? me;
        const P = s.players[p];
        const prim = primaryById(P.primaryId);
        const disp = dispositionById(P.disposition as DispositionId);
        const act0 = prim.action ? MISSIONS.actions[prim.action] : undefined;
        const whenTh: Record<string, string> = { endOfYourTurn: 'end of your turn', endOfYourCommandPhase: 'end of your Command phase', endOfBattle: 'end of the battle', endOfAnyTurn: 'end of every turn' };
        const rounds = (r: number[]) => roundsText(r, lastRound(s));
        return (
          <div className="tray-backdrop" onClick={() => setShowCards(false)}>
            <div className="tray mc has-swipe-handle" onClick={(e) => e.stopPropagation()}>
              <button className="tray-swipe-zone" aria-label="Close mission cards" onClick={() => setShowCards(false)} onPointerDown={(e) => {
                if (e.pointerType === 'mouse') return;
                traySwipeStart.current = { id: e.pointerId, y: e.clientY };
                e.currentTarget.setPointerCapture(e.pointerId);
              }} onPointerUp={(e) => {
                const start = traySwipeStart.current;
                traySwipeStart.current = null;
                if (start?.id === e.pointerId && e.clientY - start.y > 55) setShowCards(false);
              }} onPointerCancel={() => { traySwipeStart.current = null; }} />
              <div className="row cl-only">
                <div className="sheet-title grow">Mission cards</div>
                <button className="btn small ghost" onClick={() => setShowCards(false)}>Close</button>
              </div>
              {/* iPhone / Android (p1-mission): the primary card as a list, both totals at the top; tap a side's total to read its cards */}
              <div className="sk-only mc-sk">
                <div className="sheet-head">
                  <span className="grow sheet-title"><b>{prim.name}</b><span>{p === me ? 'Your primary' : `${P.name}'s primary`}, {disp.name}</span></span>
                  <button type="button" className="round-btn uc-close" aria-label="Close" onClick={() => setShowCards(false)}><Icon name="close" size={16} /></button>
                </div>
                <div className="mc-totals">
                  {([me, other(me)] as PlayerId[]).map((q, k) => (
                    <button key={q} type="button" className={`mc-total ${q === p ? 'on' : ''} ${k ? 'r' : ''}`} aria-pressed={q === p} onClick={() => setCardSide(q)}>
                      <b className="num">{s.players[q].vp + s.players[q].secVp}</b><span>{q === me && !bots.includes(me) ? 'You' : bots.includes(q) ? 'Bot' : s.players[q].name}</span>
                    </button>
                  ))}
                  <span className="mc-part"><small>Primary</small><b className="num">{P.vp}</b><small>of 45</small></span>
                  <span className="mc-part"><small>Secondary</small><b className="num">{P.secVp}</b><small>of 45</small></span>
                </div>
                <div className="mc-rows">
                  {prim.scoring.map((r) => (
                    <div key={r.text + r.rounds} className="mc-row">
                      <span className="grow"><span>{r.text}{r.bonus ? ` (${r.bonusText ?? ''} +${r.bonus.vp})` : ''}</span><small>{(whenTh[r.when] ?? r.when).replace(/^e/, 'E')}, {rounds(r.rounds).toLowerCase().replace("–", " to ")}</small></span>
                      {!r.tiers && r.vp > 0 && <b>{r.vp}VP</b>}
                    </div>
                  ))}
                </div>
                {act0 && <div className="list-note"><b>Action: {act0.name}.</b> {act0.text}</div>}
                <div className="list-note">At most 15VP a round from the primary, 45 in the battle.</div>
              </div>
              <div className="mc-tabs cl-only" role="tablist">
                {([me, other(me)] as PlayerId[]).map((q) => (
                  <button key={q} role="tab" aria-selected={q === p} className={`mc-tab ${q === p ? 'on' : ''} ${q ? 'p1' : 'p0'}`} onClick={() => setCardSide(q)}>
                    {s.players[q].name}<span className="mc-tab-vp">{s.players[q].vp + s.players[q].secVp} VP</span>
                  </button>
                ))}
              </div>
              <div className="mc-score cl-only">
                <div><span>Primary</span><b>{P.vp}<small>/45</small></b></div>
                <div><span>Secondary</span><b>{P.secVp}</b></div>
                <div><span>CP</span><b>{P.cp}</b></div>
              </div>

              <section className="mc-sec cl-only">
                <div className="mc-head">
                  <span className="mc-kicker">Primary Mission</span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span className="prim-status-pill">Active · Round {s.round}/{Math.max(s.round, lastRound(s))}</span>
                    <span className="disp-chip" style={{ background: disp.color }}>{disp.name}</span>
                  </div>
                </div>
                <div className="mc-prim">
                  <div className="mc-prim-name">{prim.name}</div>
                  {prim.scoring.map((r) => (
                    <div key={r.text + r.rounds} className="mc-rule">
                      <div className="mc-rule-when"><span className="mc-round">{rounds(r.rounds)}</span> {whenTh[r.when] ?? r.when}</div>
                      <div className="mc-rule-body"><span className="grow">{r.text}{r.bonus ? <span className="muted"> · {r.bonusText ?? ''} (+{r.bonus.vp})</span> : null}</span>{!r.tiers && r.vp > 0 && <span className="mc-vp">{r.vp} VP</span>}</div>
                    </div>
                  ))}
                  {act0 && <div className="mc-action"><b>Action · {act0.name}</b><div>{act0.text}</div></div>}
                </div>
              </section>

              {P.secMode !== 'none' && (
                <section className="mc-sec">
                  <div className="mc-head">
                    <span className="mc-kicker">Secondary · {P.secMode === 'tactical' ? 'Tactical' : 'Fixed'}{P.secMode === 'tactical' && <span className="mc-deck"> · {P.secDeck.length} left in deck</span>}</span>
                    <button className={`btn small mc-map ${showGoals ? 'on' : ''}`} onClick={() => setShowGoals((x) => !x)}><Icon name="objective" size={15} /> {showGoals ? 'Shown on map' : 'Hidden on map'}</button>
                  </div>
                  {P.secActive.length === 0 && <div className="small muted">{P.secMode === 'tactical' ? `No cards yet: ${P.name} draws up to 2 at the start of their Command phase` : 'Not selected yet'}</div>}
                  <div className="sec-list">
                    {P.secActive.map((id) => {
                      const vp = secondaryPreview(s, p, id);
                      const goal = secondaryGoal(s, p, id);
                      const dead = P.secMode === 'tactical' && secondaryDead(s, p, id);
                      return (
                        <div key={id} className="sec-slot">
                          <SecondaryCard
                            id={id}
                            owner={p}
                            dead={dead}
                            vp={vp}
                            progress={dead ? 'Cannot be achieved any more: discard it' : vp ? `If the turn ended now: +${vp} VP` : `To do: ${goal.todo}`}
                          />
                          {id === 'beacon' && (
                            <div style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', background: 'var(--surface)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 12 }}>
                              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                                Beacon: {P.sec.beacon ? <span style={{ color: 'var(--accent)' }}>{s.units.find((u) => u.id === P.sec.beacon)?.name}</span> : <span className="muted">None selected</span>}
                              </div>
                              {!bots.includes(p) && (
                                <div className="unit-strip" style={{ maxHeight: 90, overflowY: 'auto' }}>
                                  {beaconCandidates(s, p, true).map((u) => {
                                    const sub = unitSubDetails(u);
                                    return (
                                      <button
                                        key={u.id}
                                        className={`unit-pill ${P.sec.beacon === u.id ? 'sel' : ''}`}
                                        style={{ minHeight: 32, fontSize: 12, padding: '2px 8px' }}
                                        onClick={() => { const e = act((g) => setBeacon(g, p, u.id, true)); if (e) flash(e); }}
                                      >
                                        {u.name}
                                        {sub.enh && (
                                          <span className="pill-enh" style={{ color: 'var(--accent)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
                                            <Icon name="enhancement" size={11} />{sub.enh}
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                          {id === 'burden-of-trust' && (
                            <div style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', background: 'var(--surface)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 12 }}>
                              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                                Guards ({P.sec.guards?.length ?? 0} assigned):
                              </div>
                              {!bots.includes(p) && guardOptions(s, p).map((opt) => {
                                const assignedUnit = opt.guardUnitId ? s.units.find((u) => u.id === opt.guardUnitId) : null;
                                return (
                                  <div key={opt.objId} style={{ marginTop: 4, padding: 4, background: 'rgba(255,255,255,0.03)', borderRadius: 4 }}>
                                    <div className="tiny" style={{ fontWeight: 600 }}>
                                      {opt.objName}: {assignedUnit ? <span style={{ color: 'var(--accent)' }}>{assignedUnit.name}</span> : <span className="muted">None</span>}
                                    </div>
                                    {opt.candidates.length > 0 ? (
                                      <div className="unit-strip" style={{ marginTop: 2 }}>
                                        {opt.candidates.map((u) => {
                                          const isAssigned = opt.guardUnitId === u.id;
                                          const sub = unitSubDetails(u);
                                          return (
                                            <button
                                              key={u.id}
                                              className={`unit-pill ${isAssigned ? 'sel' : ''}`}
                                              style={{ minHeight: 28, fontSize: 11, padding: '2px 6px' }}
                                              onClick={() => {
                                                const e = act((g) => setGuard(g, p, opt.objId, isAssigned ? null : u.id));
                                                if (e) flash(e);
                                              }}
                                            >
                                              {u.name}
                                              {sub.enh && (
                                                <span className="pill-enh" style={{ color: 'var(--accent)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
                                                  <Icon name="enhancement" size={11} />{sub.enh}
                                                </span>
                                              )}
                                              {isAssigned && <Icon name="check" size={12} style={{ marginLeft: 4, verticalAlign: -1 }} />}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <div className="tiny muted">No friendly unit in range</div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          {id === 'a-tempting-target' && (
                            <div style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', background: 'var(--surface)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 12 }}>
                              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                                Decoy Target: {P.sec.temptingTarget ? (() => {
                                  const idx = s.objectives.findIndex((o) => o.id === P.sec.temptingTarget);
                                  const obj = s.objectives[idx];
                                  return (
                                    <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                                      Objective {idx + 1} {obj ? `(${objLocationDesc(s, obj)})` : ''}
                                    </span>
                                  );
                                })() : <span className="muted">None selected</span>}
                              </div>
                              {!bots.includes(p) && (
                                <div className="unit-strip" style={{ gap: 4, flexWrap: 'wrap' }}>
                                  {temptingTargetCandidates(s, p).map(({ obj, index }) => {
                                    const isSel = P.sec.temptingTarget === obj.id;
                                    const loc = objLocationDesc(s, obj);
                                    return (
                                      <button
                                        key={obj.id}
                                        className={`unit-pill ${isSel ? 'sel' : ''}`}
                                        style={isSel ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--on-fill)', fontWeight: 700, minHeight: 30, fontSize: 12, padding: '2px 8px' } : { minHeight: 30, fontSize: 12, padding: '2px 8px' }}
                                        onClick={() => {
                                          const e = act((g) => setTemptingTarget(g, p, obj.id));
                                          if (e) flash(e);
                                          else flash(`Target set: Objective ${index + 1} (${loc})`);
                                        }}
                                      >
                                        Obj {index + 1} ({loc}) {isSel && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 4, fontWeight: 700 }}><Icon name="crosshair" size={12} /> Target</span>}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                          {id === 'cleanse' && (
                            <div style={{ width: '100%', padding: '6px 8px', background: 'var(--surface)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 11 }}>
                              <div style={{ fontWeight: 600, marginBottom: 2 }}>Cleanse:</div>
                              <div className="muted">Perform action in Shooting phase with an eligible unit on a non-home objective.</div>
                              {P.sec.cleansed && P.sec.cleansed.filter((x) => x.turn === s.turn).length > 0 && (
                                <div style={{ color: 'var(--accent)', marginTop: 2 }}>
                                  Cleansed this turn: {P.sec.cleansed.filter((x) => x.turn === s.turn).length} objective(s)
                                </div>
                              )}
                            </div>
                          )}
                          {id === 'plunder' && (
                            <div style={{ width: '100%', padding: '6px 8px', background: 'var(--surface)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 11 }}>
                              <div style={{ fontWeight: 600, marginBottom: 2 }}>Plunder:</div>
                              <div className="muted">Perform action in Shooting phase with an eligible unit in terrain outside your territory.</div>
                              {P.sec.plundered && P.sec.plundered.some((x) => x.turn === s.turn) && (
                                <div style={{ color: 'var(--accent)', marginTop: 2 }}>
                                  Plundered this turn: Yes (5VP)
                                </div>
                              )}
                            </div>
                          )}
                          {P.secMode === 'tactical' && !bots.includes(p) && (
                            <>
                              {!P.secSwapUsed && s.active === p && s.phase === 'command' && P.cp >= 1 && (
                                <button className="btn small sec-discard" onClick={() => act((g) => swapSecondary(g, p, id))}><Icon name="reroll" size={16} /> New Orders (1CP, once)</button>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          </div>
        );
      })()}
      {showMenu && (
        <div className="tray-backdrop" onClick={() => setShowMenu(false)}>
          <div className="tray menu-tray" onClick={(e) => e.stopPropagation()}>
            <SheetHeader title="Menu" label="Close menu" onClose={() => setShowMenu(false)} />
            <div className="menu-sub sk-only">{s.phase === 'deploy' ? 'Deployment' : `Round ${s.round}, ${PHASE_TH[s.phase] ? PHASE_TH[s.phase][0] + PHASE_TH[s.phase].slice(1).toLowerCase() : s.phase}`}</div>
            <div className="menu-grid">
              <button className="menu-item" disabled={!canUndo} onClick={() => { undo(); setMode(null); setShowMenu(false); flash('Undone one step'); }}>
                <Icon name="undo" size={22} /><span><b>Undo</b><small>Take back the last step{typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches ? ' · Ctrl+Z' : ''}</small></span>
              </button>
              <button className="menu-item sk-only" onClick={() => { setShowMenu(false); toggleIdle(); }}>
                <Icon name="bot" size={22} /><span><b>{autoPlay ? 'Idle on' : 'Idle'}</b><small>{autoPlay ? 'Take the game back' : 'The bot plays on for you'}</small></span>
              </button>
              <button className="menu-item" onClick={() => { setShowMenu(false); setTape({ on: true }); }}>
                <Icon name="ruler" size={22} /><span><b>Tape measure</b><small>Distance and line of sight</small></span>
              </button>
              <button className="menu-item" onClick={() => { setShowMenu(false); setShowMissions(true); }}>
                <Icon name="objective" size={22} /><span><b>Mission rules</b><small>Scoring for both sides, manual scoring</small></span>
              </button>
            </div>
            <button type="button" className="menu-item menu-sets-row sk-only" aria-expanded={menuSets} onClick={() => setMenuSets(!menuSets)}>
              <span><b>Settings</b><small>Attack reports, dice, tips, sound</small></span>
            </button>
            <div className={`menu-sets ${menuSets ? 'open' : ''}`}>
            <div className="field">
              <span id="fx-level">Attack reports</span>
              <div className="seg" role="radiogroup" aria-labelledby="fx-level">
                {([['full', 'Full'], ['short', 'Result only'], ['off', 'Off']] as const).map(([k, l]) => (
                  <button key={k} role="radio" aria-checked={fxLevel === k} className={fxLevel === k ? 'on' : ''} onClick={() => setFxLevel(k)}>{l}</button>
                ))}
              </div>
              <span className="field-note">{fxLevel === 'full' ? 'Each attack counts up: shots, hits, wounds, through the saves — and what changed the odds' : fxLevel === 'short' ? 'Only what each attack destroyed' : 'No reports (the board still shows the shots)'}</span>
            </div>
            <div className="field">
              <span id="shooting-dice-setting">Combat & Shooting resolution</span>
              <div className="seg" role="radiogroup" aria-labelledby="shooting-dice-setting">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!fastShooting}
                  className={!fastShooting ? 'on' : ''}
                  onClick={() => {
                    setFastShooting(false);
                    flash('Combat: Dice tray enabled');
                  }}
                >
                  <Icon name="dice" size={14} /> Dice tray
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={fastShooting}
                  className={fastShooting ? 'on' : ''}
                  onClick={() => {
                    setFastShooting(true);
                    flash('Combat: Fast skip enabled');
                  }}
                >
                  Fast / Skip
                </button>
              </div>
              <span className="field-note">
                {!fastShooting
                  ? 'Roll hit, wound, and save dice step-by-step in the dice tray'
                  : 'Fast mode: instantly roll all shooting & melee dice without opening the tray'}
              </span>
            </div>
            {bots.length === 1 && (
              <div className="field">
                <span id="tips">Tips for a first battle</span>
                <div className="seg" role="radiogroup" aria-labelledby="tips">
                  <button role="radio" aria-checked={!coach.off} className={!coach.off ? 'on' : ''} onClick={() => setCoach({ ...coach, off: false })}>On</button>
                  <button role="radio" aria-checked={coach.off} className={coach.off ? 'on' : ''} onClick={() => setCoach({ ...coach, off: true })}>Off</button>
                </div>
                {coach.seen.length > 0 && <button className="linkish small" onClick={() => { setCoach({ off: false, seen: [] }); setShowMenu(false); }}>Show every tip again</button>}
              </div>
            )}
            <div className="field">
              <span id="snd">Sound</span>
              <div className="seg" role="radiogroup" aria-labelledby="snd">
                <button role="radio" aria-checked={sound} className={sound ? 'on' : ''} onClick={() => { setSoundOn(true); setSound(true); play('gem'); }}>On</button>
                <button role="radio" aria-checked={!sound} className={!sound ? 'on' : ''} onClick={() => { setSoundOn(false); setSound(false); }}>Off</button>
              </div>
            </div>
            </div>
            <div className="field menu-ai">
              <span id="bot-diff-menu"><span className="cl-only">AI Difficulty Level</span><span className="sk-only">AI difficulty</span></span>
              <div className="seg" role="radiogroup" aria-labelledby="bot-diff-menu">
                {(['easy', 'normal', 'hard', 'expert'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    role="radio"
                    aria-checked={(s.botLevel ?? 'normal') === lvl}
                    className={(s.botLevel ?? 'normal') === lvl ? 'on' : ''}
                    onClick={() => {
                      act((g) => { g.botLevel = lvl; g.botLevels = [lvl, lvl]; });
                      flash(`AI Level: ${lvl.toUpperCase()}`);
                    }}
                  >
                    <span className="cl-only">{lvl.toUpperCase()}</span><span className="sk-only">{lvl[0].toUpperCase() + lvl.slice(1)}</span>
                  </button>
                ))}
              </div>
              <span className="field-note cl-only">
                Tournament AI planning depth and lookahead tactical search budget.
              </span>
            </div>
            <button className="btn danger menu-exit" onClick={onExit}>Exit to home <span className="muted small"><span className="cl-only">· the battle is saved</span><span className="sk-only">The battle is saved</span></span></button>
          </div>
        </div>
      )}
      {showStrats && (() => {
        const p = stratPlayer ?? actor;
        const P = s.players[p];
        const all = stratagemsNow(s, p);
        const tgtUnit = stratUnit ? s.units.find((u) => u.id === stratUnit && onBoard(u)) : undefined;
        const rows = all.map((x) => ({ ...x, why: stratagemBlock(s, p, x.st, tgtUnit) }));
        const timingOk = (why: string | null) => !why || /Select a target|Must be one of your units|Select an enemy unit|Not enough CP|TARGET|does not qualify|No enemy unit/.test(why);
        const now = rows.filter((r) => timingOk(r.why));
        const later = rows.filter((r) => !timingOk(r.why));
        const card = (r: typeof rows[number]) => (
          <StratUseCard key={r.st.id + (stratUnit || '')} s={s} p={p} st={r.st} rule={r.rule} detachment={r.detachment} bot={bots.includes(p)}
            units={(r.plan.target === 'own' ? stratCandidates(s, p, r.st) : r.plan.target === 'enemy' && !r.rule.enemy ? boardUnits(s, other(p)) : []).filter((u) => !tgtUnit || u.id === tgtUnit.id || u.owner !== tgtUnit.owner)}
            auto={P.autoStrats?.includes(r.st.id)}
            onAuto={r.rule.react ? () => act((g) => { const GP = g.players[p]; GP.autoStrats = GP.autoStrats?.includes(r.st.id) ? GP.autoStrats.filter((q) => q !== r.st.id) : [...(GP.autoStrats ?? []), r.st.id]; }) : undefined}
            onUse={(unitId, use) => {
              const eff = act((g) => applyDetachmentStratagem(g, p, r.st, unitId, use));
              const on = unitId ? s.units.find((u) => u.id === unitId)?.name : undefined;
              flash(`${r.st.name}${on ? ` → ${on}` : ''}${eff && eff.length ? `: ${eff.map((k) => EFFECT_LABEL[k] ?? k).join(', ')}` : ''}`);
              if (unitId) setSel(unitId);
              setShowStrats(false);
            }} />
        );
        return (
          <div className="tray-backdrop" onClick={() => setShowStrats(false)}>
            <div className="tray strat-tray" onClick={(e) => e.stopPropagation()}>
              <div className="row cl-only">
                <div className="sheet-title grow"><span className={p ? 'p1' : 'p0'}>Stratagems</span></div>
                <span className="chip">{P.cp} CP</span>
              </div>
              <div className="sheet-head sk-only">
                <span className="grow sheet-title"><b>Stratagems</b><span>{[...new Set(all.map((r) => r.detachment))].join(', ') || P.name}, {P.cp}CP left</span></span>
                <button type="button" className="round-btn uc-close" aria-label="Close" onClick={() => setShowStrats(false)}><Icon name="close" size={16} /></button>
              </div>
              {bots.length === 0 && (
                <div className="seg">
                  {[0, 1].map((i) => <button key={i} className={p === i ? 'on' : ''} onClick={() => { setStratPlayer(i as PlayerId); setStratUnit(''); }}>{s.players[i].name}</button>)}
                </div>
              )}
              {!bots.includes(p) && (
                <div className="row">
                  <span className="small grow">{tgtUnit ? <>Target: <b>{tgtUnit.name}</b></> : 'Select target unit'}</span>
                  <button className="btn small" onClick={() => { setShowStrats(false); setStratPick({ p, ids: boardUnits(s, p).map((u) => u.id) }); }}>
                    {tgtUnit ? 'Change unit' : 'Pick a unit on the map'}
                  </button>
                </div>
              )}
              {(() => {
                // iPhone / Android (p1-strat): one row per stratagem, tapped open to its card (target and Use)
                // the data writes names in capitals; the list reads them as words ("Armour of Contempt")
                const words = (n: string) => n !== n.toUpperCase() ? n : n.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m) => m.toUpperCase()).replace(/ (Of|The|And|In|To|A|On|For)\b/g, (w) => w.toLowerCase());
                const row = (r: typeof rows[number], off: boolean) => (
                  <div key={r.st.id} className={`strat-item ${off ? 'off' : ''}`}>
                    <button type="button" className="strat-row" aria-expanded={stratOpen === r.st.id} onClick={() => setStratOpen(stratOpen === r.st.id ? '' : r.st.id)}>
                      <span className="grow"><b>{words(r.st.name)}</b><small>{stratagemShortSummary(r.st, r.rule)}</small></span>
                      <span className="strat-cp">{r.st.cp}CP</span>
                    </button>
                    {stratOpen === r.st.id && card(r)}
                  </div>
                );
                return (
                  <div className="sk-only strat-list">
                    <div className="sec-head"><b>Now</b><span>{PHASE_TH[s.phase] ? PHASE_TH[s.phase][0] + PHASE_TH[s.phase].slice(1).toLowerCase() : s.phase}, {s.active === p ? 'your turn' : "opponent's turn"}</span></div>
                    {now.length ? <div className="strat-group">{now.map((r) => row(r, false))}</div> : <div className="list-note">No stratagem can be used right now</div>}
                    {later.length > 0 && <><div className="sec-head"><b>Later</b><span>not usable now</span></div><div className="strat-group">{later.map((r) => row(r, true))}</div></>}
                    <div className="sec-head"><b>Core</b><span>offered when the moment comes</span></div>
                    <div className="strat-group">
                      {RULES.coreStratagems.map((st) => (
                        <div key={st.id} className="strat-item off"><div className="strat-row"><span className="grow"><b>{st.name}</b><small>{st.when}</small></span><span className="strat-cp">{st.cp}CP</span></div></div>
                      ))}
                    </div>
                  </div>
                );
              })()}
              <div className="cl-only strat-old">
              <div className="small muted">{PHASE_TH[s.phase] ?? s.phase} · {s.active === p ? 'your turn' : "opponent's turn"} — pick a unit and tap Use: the CP is spent and the effect applied for you (until the end of the phase / turn as written)</div>
              <div className="card-title">Usable now ({now.length})</div>
              {now.length ? now.map(card) : <div className="small muted">No Detachment Stratagems can be used right now</div>}
              {later.length > 0 && (
                <details>
                  <summary className="small">Not usable now ({later.length})</summary>
                  {later.map(card)}
                </details>
              )}
              <div className="card-title">Core Stratagems</div>
              <div className="tiny muted">Offered automatically when the moment comes (Command Re-roll in the dice tray, Fire Overwatch / Heroic Intervention / Smokescreen / Rapid Ingress at the end of a phase, Insane Bravery at Battle-shock …)</div>
              {RULES.coreStratagems.map((st) => <div key={st.id} className="small"><b>{st.name}</b> ({st.cp}CP) — {st.when}: <Em text={st.text} /></div>)}
              <button className="btn" onClick={() => setShowStrats(false)}>Close</button>
              </div>
            </div>
          </div>
        );
      })()}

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
