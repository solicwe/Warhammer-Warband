import { unitDisplayName, unitSubDetails } from '../../loadout';
import { canIngress, remainStationary, rollAdvance, unitHasAbility, canEmbarkIn, embarkUnit, disembarkLabel, transportSpaceUsed, canDetReroll, detReroll, beginMove, hasDeepStrike, arrivalRound, rotateUnit } from '../../../engine/game';
import { unitFlags } from '../../../rules-engine/effects';
import { Icon } from '../../Icon';
import { alive, boardUnits, canUseStratagem, hasKw, isEngaged, onBoard, spendStratagem, unitById } from '../../../engine/state';
import { baseDist } from '../../../engine/geometry';
import { Portrait, unitToken } from '../../Tokens';
import { startPaths, BodyguardFace } from '../shared';
import type { Battle } from '../useBattle';
import { placePanel } from './placePanel';

export function movementPanel(g: Battle) {
  const { unitTile, canAct, s, act, setSel, selUnit, mode, setDraft, fly, setFly, freeAdvRR, setFreeAdvRR, setFocusUnit, groupUnits, setMode, endButton, flash, U, modeUnit, redoButton, confirmMove, unitLeadModel, unitPortraitDatasheet, unitCard, moveControls, abilityBar, cancelMove } = g;
    if (mode?.k === 'place') return placePanel(g);
    if (mode?.k === 'move' && modeUnit) {
      const advRR = mode.kind === 'advance' ? canUseStratagem(s, modeUnit.owner, 'command-reroll', modeUnit) : 'x';
      return (
        <>
          <div className="sheet-head">
            <Portrait kind={unitToken(modeUnit)} owner={modeUnit.owner} character={modeUnit.models.some((x) => x.isCharacter && !x.dead)} size={44} datasheet={unitPortraitDatasheet(modeUnit)} fallback={unitLeadModel(modeUnit)?.source} />
            <span className="grow sheet-title"><b>{modeUnit.name}</b><span>{mode.kind === 'normal' ? 'Normal move' : mode.kind === 'advance' ? `Advance, M + ${modeUnit.advanceRoll}"` : 'Fall back'}{mode.fly ? ', flying' : ''}</span></span>
            <button type="button" className="round-btn" aria-label="Cancel the move" onClick={cancelMove}><Icon name="close" size={18} /></button>
          </div>
          {moveControls(mode.kind, () => confirmMove(mode.kind),
            mode.kind === 'advance' && unitHasAbility(modeUnit, 'Waaagh!') && freeAdvRR !== modeUnit.id ? <button className="btn small" onClick={() => { act((g) => rollAdvance(g, unitById(g, modeUnit.id))); setFreeAdvRR(modeUnit.id); setDraft(startPaths(modeUnit)); }}>Re-roll advance (Waaagh!, free)</button>
            : mode.kind === 'advance' && canDetReroll(s, modeUnit, 'advance') ? <button className="btn small" onClick={() => { act((g) => detReroll(g, unitById(g, modeUnit.id), 'advance')); setDraft(startPaths(modeUnit)); }}>Re-roll advance (Detachment, free)</button>
            : mode.kind === 'advance' && !advRR ? <button className="btn small" onClick={() => { act((g) => { const gu = unitById(g, modeUnit.id); spendStratagem(g, gu.owner, 'command-reroll', gu); rollAdvance(g, gu); }); setDraft(startPaths(modeUnit)); }}>Re-roll advance 1CP</button> : undefined)}
        </>
      );
    }
    const mine = s.units.filter((u) => u.owner === s.active && (onBoard(u) || u.status === 'reserves' || u.status === 'embarked'));
    const offBoard = mine.filter((x) => x.status === 'reserves' || x.status === 'embarked');
    const u = selUnit && mine.includes(selUnit) && !selUnit.move ? selUnit : null;
    const moved = selUnit && mine.includes(selUnit) && selUnit.move && ['normal', 'advance', 'fallback'].includes(selUnit.move) ? selUnit : null;
    const rides = moved ? s.units.filter((t) => t.owner === s.active && t.transport && onBoard(t) && !canEmbarkIn(s, moved, t)) : [];
    return (
      <>

        {offBoard.length > 0 && (
          <div className="offboard-tray" style={{ marginBottom: 8 }}>
            <div className="tiny muted" style={{ marginBottom: 4 }}>Reserves & Embarked Units:</div>
            <div className="unit-strip">
              {groupUnits(offBoard).map((g) => {
                const isSelected = selUnit && g.units.some((u) => u.id === selUnit.id);
                const unacted = g.units.filter((u) => !u.move);
                const activeUnit = isSelected ? selUnit! : (unacted[0] ?? g.units[0]);
                const allDone = g.units.every((u) => !!u.move);
                const sub = unitSubDetails(activeUnit);
                const dispName = unitDisplayName(activeUnit);
                return (
                  <button
                    key={g.key}
                    data-spot={g.units.map((x) => x.id).join(',')}
                    className={`unit-pill ${allDone ? 'done' : ''} ${isSelected ? 'sel' : ''} ${sub.text ? 'has-sub' : ''}`}
                    onClick={() => {
                      if (isSelected) {
                        const idx = g.units.findIndex((u) => u.id === selUnit!.id);
                        const nextU = g.units[(idx + 1) % g.units.length];
                        setSel(nextU.id);
                        setFocusUnit(nextU.id);
                      } else {
                        setSel(activeUnit.id);
                        setFocusUnit(activeUnit.id);
                      }
                    }}
                  >
                    <span className="unit-pill-main">
                      <span className="pill-face" aria-hidden="true">
                        <Portrait kind={unitToken(activeUnit)} owner={activeUnit.owner} character={activeUnit.models.some((m) => m.isCharacter)} size={26} datasheet={unitPortraitDatasheet(activeUnit)} fallback={unitLeadModel(activeUnit)?.source} />
                        <BodyguardFace unit={activeUnit} leadSource={unitLeadModel(activeUnit)?.source} size={26} />
                      </span>
                      <span style={{ fontWeight: 700 }}>{dispName.length > 22 ? dispName.slice(0, 21) + '…' : dispName}</span>
                      <span className="muted"> {alive(activeUnit).length}/{activeUnit.startingStrength}</span>
                      {g.count > 1 && <span className="unit-pill-count">[×{g.count}]</span>}
                    </span>
                    {sub.text && (
                      <span className="unit-pill-sub">
                        {sub.enh && <span className="pill-enh"><Icon name="enhancement" size={11} />{sub.enh}</span>}
                        {sub.attached && <span className="pill-att">{sub.attached.replace(/^\+ /, '')}</span>}
                        {isSelected && sub.weapons && <span className="pill-wep">{sub.weapons}</span>}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {!u && !moved && (() => {
          // who can still move: a tap here picks the unit and the map goes to it (the 16 px tokens are hard to hit)
          const todo = mine.filter(canAct);
          if (!todo.length) return null;
          return <div className="unit-strip">{todo.map((x) => unitTile(x, () => { setSel(x.id); setFocusUnit(x.id); }))}</div>;
        })()}
        {(() => {
          const rigs = s.units.filter((t) => t.owner === s.active && t.transport && onBoard(t));
          if (!rigs.length) return null;
          return (
            <div className="transport-box">
              {rigs.map((t) => {
                const pax = s.units.filter((x) => x.embarkedIn === t.id && x.status === 'embarked');
                const dm = disembarkLabel(s, t);
                return (
                  <div key={t.id} data-spot={t.id} className="small">
                    <b>{t.name}</b> <span className="muted">capacity {transportSpaceUsed(s, t)}/{t.transport!.capacity}</span>
                    {pax.length ? pax.map((x) => (
                      <button key={x.id} data-spot={x.id} className="btn small" disabled={!dm || !!x.move} onClick={() => { setSel(x.id); setMode({ k: 'place', unitId: x.id, how: 'disembark', transportId: t.id }); }}>
                        Disembark: {x.name}{dm ? ` (${dm})` : ''}
                      </button>
                    )) : <span className="muted">, empty (units ending a move within 3" can embark)</span>}
                  </div>
                );
              })}
            </div>
          );
        })()}
        {u && u.status === 'embarked' && (() => {
          const t = U(u.embarkedIn!);
          const dm = disembarkLabel(s, t, u);
          const what: Record<string, string> = { Tactical: 'Tactical: can still move', Rapid: 'Rapid: cannot charge', Shock: 'Shock: cannot charge', Assault: 'Assault: can still charge', Combat: 'Combat: hazard + Battle-shocked' };
          return dm
            ? <button className="btn primary" onClick={() => setMode({ k: 'place', unitId: u.id, how: 'disembark', transportId: t.id })}>Disembark from {t.name} ({what[dm]})</button>
            : <div className="muted small">The transport Advanced / Fell Back: no disembarking this phase</div>;
        })()}
        {rides.map((t) => {
          // embark: after a Normal / Advance / Fall Back move, every model内的 3" of the transport
          const far = alive(moved!).filter((m) => !alive(t).some((n) => baseDist(m, n) <= 3 + 1e-6)).length;
          return (
            <button key={t.id} data-spot={t.id} className="btn" disabled={far > 0} onClick={() => { const e = act((g) => embarkUnit(g, unitById(g, moved!.id), unitById(g, t.id))); if (e) flash(e); else setSel(null); }}>
              Embark in {t.name} ({transportSpaceUsed(s, t)}/{t.transport!.capacity}){far ? ` — ${far} model(s) still more than 3" away` : ''}
            </button>
          );
        })}
        {u && u.status === 'reserves' && (
          canIngress(s, u)
            ? <button className="btn primary" onClick={() => setMode({ k: 'place', unitId: u.id, how: hasDeepStrike(s, u) ? 'deepStrike' : 'ingress' })}>Arrive ({hasDeepStrike(s, u) ? 'Deep Strike' : 'Ingress'})</button>
            : <div className="muted small">Can arrive from Battle Round {arrivalRound(s, u)}</div>
        )}
        {u && onBoard(u) && (() => {
          const canFly = hasKw(u, 'FLY') && !unitFlags(s, u).grounded;
          const flyNow = fly && canFly;
          // the Advance dice were rolled (and the move then cancelled): the unit is committed to that Advance, with that
          // roll; no Normal move, no staying put, and no fresh roll by pressing Advance again
          const advanced = u.advanceRoll != null;
          const start = (kind: 'normal' | 'advance' | 'fallback') => {
            if (advanced) { setMode({ k: 'move', unitId: u.id, kind: 'advance', fly: flyNow }, startPaths(u)); return; }
            const ok = act((g) => {
              const gu = unitById(g, u.id);
              if (!beginMove(g, gu, kind)) return false;
              if (kind === 'advance') rollAdvance(g, gu);
              return true;
            });
            if (!ok) { flash(`${u.name} must Remain Stationary`); setSel(null); return; }
            setMode({ k: 'move', unitId: u.id, kind, fly: flyNow }, startPaths(u));
          };
          return (
            <>
              <div className="row acts sticky-action-bar">
                {advanced ? (
                  <button className="btn primary" onClick={() => start('advance')}><Icon name="advance" /> Advance (M + {u.advanceRoll}")</button>
                ) : (
                  <>
                    {!isEngaged(s, u) && <button className="btn primary" data-coach="normal" onClick={() => start('normal')}><Icon name="move" /> Normal {(alive(u)[0].profile.M ?? 0) + unitFlags(s, u).move}"</button>}
                    {!isEngaged(s, u) && <button className="btn" onClick={() => start('advance')}><Icon name="advance" /> Advance</button>}
                    {isEngaged(s, u) && <button className="btn" onClick={() => start('fallback')}><Icon name="fallback" /> Fall back</button>}
                    <button className="btn" onClick={() => { act((g) => remainStationary(g, unitById(g, u.id))); setSel(null); }}><Icon name="hold" /> Remain Stationary</button>
                  </>
                )}
                {canFly && <button className={`btn small ${fly ? 'on' : ''}`} aria-pressed={fly} onClick={() => setFly(!fly)}>{fly ? 'Fly: on (−2")' : 'Fly: off'}</button>}
                {alive(u).some((m) => m.hl) && (
                  <>
                    <button className="btn small" title="Pivot counter-clockwise 15°" onClick={() => { const res = act((g) => rotateUnit(g, u.id, -Math.PI / 12)); if (res?.reason) flash(res.reason); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Icon name="rotateCcw" size={13} /> −15°</button>
                    <button className="btn small" title="Pivot clockwise 15°" onClick={() => { const res = act((g) => rotateUnit(g, u.id, Math.PI / 12)); if (res?.reason) flash(res.reason); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Icon name="rotateCw" size={13} /> +15°</button>
                  </>
                )}
              </div>
              {unitCard(u)}
            </>
          );
        })()}
        {selUnit && selUnit.owner === s.active && abilityBar(selUnit.owner, { unitId: selUnit.id, whens: ['movement', 'endOfNormalMove', 'anyPhase'] })}
        {selUnit && selUnit.owner !== s.active && unitCard(selUnit)}
        {redoButton()}
        {(() => {
          const board = boardUnits(s, s.active);
          const moved = board.filter((x) => x.move).length;
          const left = board.length - moved;
          return endButton('movement', 'End Movement', board.length > 0 && board.every((x) => !x.move) && !s.units.some((x) => x.owner === s.active && x.status === 'reserves' && x.move), 'No unit has moved yet',
            left ? `${moved} of ${board.length} moved, the rest stay where they are` : 'Every unit has moved');
        })()}
      </>
    );
}
