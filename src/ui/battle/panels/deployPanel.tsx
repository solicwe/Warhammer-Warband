import { unitDisplayName, unitSubDetails } from '../../loadout';
import { hasRisenRubricae, risenRubricaeCandidates, toggleRisenRubricae } from '../../../factions/thousandSons';
import { RULES } from '../../../engine/config';
import { declareReserves, armyPoints, reservesPoints, canEmbarkIn, embarkUnit, embarkedIn, transportSpaceUsed, endRedeploy, redeployCandidates, redeployUnit } from '../../../engine/game';
import { unitFlags } from '../../../rules-engine/effects';
import { Icon } from '../../Icon';
import { alive, hasKw, unitById } from '../../../engine/state';
import { Portrait, unitToken } from '../../Tokens';
import { pName } from '../shared';
import type { Battle } from '../useBattle';
import { placePanel } from './placePanel';

export function deployPanel(g: Battle) {
  const { s, act, bots, sel, setSel, selUnit, mode, rrCollapsed, setRrCollapsed, focusUnit, setFocusUnit, groupUnits, setMode, flash, unitLeadModel, unitPortraitDatasheet, unitCard, resPick, setResPick } = g;
    if (mode?.k === 'place') return placePanel(g);
    const p = s.deployTurn;
    const pending = s.units.filter((u) => u.owner === p && u.status === 'pending');
    const rd = s.redeploy;
    if (rd && rd.player === p && !pending.length) {
      const candidates = redeployCandidates(s);
      const selCand = sel ? candidates.find((c) => c.id === sel) : null;
      return (
        <>
          <div className="handoff">{rd.source}: {pName(s, p)} can redeploy {rd.left} more unit(s){rd.infantryOnly ? ' (INFANTRY)' : ''}</div>
          <div className="small muted">Pick a unit on the board or list to set it up again, or move it into Strategic Reserves, then tap Done</div>
          {selCand && rd.left > 0 && (
            <div className="card redeploy-sel-card" style={{ padding: 10, border: '2px solid var(--accent)', background: 'var(--surface, rgba(255,255,255,0.06))', borderRadius: 8, margin: '8px 0' }}>
              <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
                <Portrait kind={unitToken(selCand)} owner={selCand.owner} character={selCand.models.some((m) => m.isCharacter)} size={38} datasheet={unitPortraitDatasheet(selCand)} fallback={unitLeadModel(selCand)?.source} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text)' }}>
                    {unitDisplayName(selCand)}
                  </div>
                  <div className="small muted">
                    {selCand.status === 'reserves' ? 'In Strategic Reserves' : 'Deployed on battlefield'} · {alive(selCand).length} model(s) · {selCand.pts} pts
                  </div>
                  {unitSubDetails(selCand).text && (
                    <div className="tiny muted" style={{ marginTop: 2 }}>{unitSubDetails(selCand).text}</div>
                  )}
                </div>
              </div>
              {selCand.status === 'board' && (
                <div className="row" style={{ marginTop: 10, gap: 8 }}>
                  <button className="btn primary grow" onClick={() => {
                    const e = act((g) => redeployUnit(g, selCand.id, false));
                    if (e) flash(e);
                  }}>
                    <Icon name="move" /> Set up again
                  </button>
                  <button className="btn grow" onClick={() => {
                    const e = act((g) => redeployUnit(g, selCand.id, true));
                    if (e) flash(e);
                    setSel(null);
                  }}>
                    <Icon name="reserves" /> To Reserves
                  </button>
                </div>
              )}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '6px 0 10px 0' }}>
            {rd.left > 0 && candidates.map((x) => {
              const isSel = sel === x.id;
              const sub = unitSubDetails(x);
              const dispName = unitDisplayName(x);
              return (
                <div
                  key={x.id}
                  className={`card-row ${isSel ? 'sel' : ''}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: isSel ? '2px solid var(--accent)' : '1px solid var(--line-2, rgba(255,255,255,0.1))',
                    background: isSel ? 'var(--accent-soft)' : 'var(--surface)',
                    cursor: 'pointer',
                  }}
                  onClick={() => {
                    setSel(x.id);
                    setFocusUnit(x.id);
                  }}
                >
                  <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div className="row" style={{ alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 auto' }}>
                      <Portrait kind={unitToken(x)} owner={x.owner} character={x.models.some((m) => m.isCharacter)} size={32} datasheet={unitPortraitDatasheet(x)} fallback={unitLeadModel(x)?.source} />
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                          {dispName}{x.status === 'reserves' ? ' (Reserves)' : ''}
                        </div>
                        <div className="tiny muted">
                          {x.status === 'reserves' ? 'In Reserves' : 'On battlefield'} · {alive(x).length} model(s) · {x.pts} pts
                          {sub.text ? ` · ${sub.text}` : ''}
                        </div>
                      </div>
                    </div>
                    {x.status === 'board' && (
                      <div className="row" style={{ gap: 4, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                        <button className="btn small" onClick={() => { const e = act((g) => redeployUnit(g, x.id, false)); if (e) flash(e); }}>
                          Set up again
                        </button>
                        <button className="btn small" onClick={() => { const e = act((g) => redeployUnit(g, x.id, true)); if (e) flash(e); setSel(null); }}>
                          To Reserves
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <button className="btn primary" onClick={() => { const e = act((g) => endRedeploy(g)); if (e) flash(e); }}><Icon name="check" /> Done</button>
        </>
      );
    }
    // battle formation first: which units start in Reserves is declared once, before anything is set up
    if (!bots.includes(p) && !(s.autoDeploy ?? []).includes(p) && !(s.reservesDeclared ?? []).includes(p) && pending.length) {
      const cap = Math.floor(armyPoints(s, p) * RULES.reserves.maxPointsFraction);
      const inRes = reservesPoints(s, p) + pending.filter((x) => resPick.includes(x.id) && !hasKw(x, 'AIRCRAFT')).reduce((a, x) => a + x.pts, 0);
      const focusResUnit = pending.find((x) => x.id === (focusUnit ?? resPick[resPick.length - 1]));
      return (
        <>
          <div className="handoff cl-only">{pName(s, p)}: which units start in Reserves?</div>
          <div className="sheet-head sk-only"><span className="grow sheet-title"><b>Which units start in Reserves?</b><span>{pName(s, p)}</span></span></div>
          {/* iPhone / Android (p1-formation): one row per unit, a tick, its points on the right */}
          <div className="sk-only form-list" role="group" aria-label="Units in Reserves">
            {pending.map((x) => {
              const on = resPick.includes(x.id);
              const sub = unitSubDetails(x);
              const n = alive(x).length;
              return (
                <button key={x.id} type="button" className={`form-row ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { setFocusUnit(x.id); setResPick((cur) => (cur.includes(x.id) ? cur.filter((i) => i !== x.id) : [...cur, x.id])); }}>
                  <span className="form-tick" aria-hidden="true">{on && <Icon name="check" size={16} />}</span>
                  <span className="grow form-text"><b>{unitDisplayName(x)}</b><small>{n} {n === 1 ? 'model' : 'models'}{x.core.deepStrike ? ', Deep Strike' : ''}{sub.enh ? `, ${sub.enh}` : ''}</small></span>
                  <span className="form-pts">{x.pts} pts</span>
                </button>
              );
            })}
          </div>
          <div className={`sk-only form-sum ${inRes > cap ? 'err' : ''}`}><span>In Reserves</span><b>{inRes} of {cap} pts</b></div>
          <div className="small muted">Deep Strike and Strategic Reserves are declared now, before anything is set up, and cannot be changed later.</div>
          <div className="unit-strip cl-only" style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
            {pending.map((x) => {
              const isSelected = resPick.includes(x.id);
              const sub = unitSubDetails(x);
              const dispName = unitDisplayName(x);
              return (
                <button
                  key={x.id}
                  className={`unit-pill ${isSelected ? 'res-active' : ''} ${sub.text ? 'has-sub' : ''}`}
                  aria-pressed={isSelected}
                  style={{
                    width: '100%',
                    maxWidth: '100%',
                    boxSizing: 'border-box',
                    textAlign: 'left',
                    padding: '10px 14px',
                    borderRadius: 8,
                    border: isSelected ? '2px solid var(--accent)' : '1px solid var(--line-2)',
                    borderLeft: isSelected ? '5px solid var(--accent)' : '1px solid var(--line-2)',
                    background: isSelected ? 'var(--surface-2)' : 'var(--surface)',
                    color: 'var(--text)',
                    boxShadow: isSelected ? '0 2px 8px var(--accent-soft)' : undefined,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    cursor: 'pointer',
                  }}
                  onClick={() => {
                    setFocusUnit(x.id);
                    setResPick((cur) => (cur.includes(x.id) ? cur.filter((i) => i !== x.id) : [...cur, x.id]));
                  }}
                >
                  <span className="unit-pill-main" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
                      <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {dispName}
                      </span>
                      <span className="muted" style={{ fontSize: 12, color: 'var(--text-2)', flexShrink: 0 }}>
                        {x.pts} pts{x.core.deepStrike ? ' · Deep Strike' : ''}{x.reserve ? (x.reserve === 'deepstrike' ? ' · (Pre-set Deep Strike)' : ' · (Pre-set Reserves)') : ''}
                      </span>
                    </span>
                    {isSelected ? (
                      <span
                        className="reserves-tag sel"
                        style={{
                          flexShrink: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '3px 10px',
                          borderRadius: 4,
                          background: 'var(--accent)',
                          color: 'var(--on-fill)',
                          fontSize: 11.5,
                          fontWeight: 800,
                          letterSpacing: '0.04em',
                          boxShadow: '0 1px 4px var(--accent-soft)',
                        }}
                      >
                        <Icon name="check" size={13} /> IN RESERVES
                      </span>
                    ) : (
                      <span
                        className="reserves-tag"
                        style={{
                          flexShrink: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          padding: '3px 8px',
                          borderRadius: 4,
                          border: '1px solid var(--line-2)',
                          color: 'var(--text-3)',
                          fontSize: 11,
                          fontWeight: 600,
                        }}
                      >
                        Deploy on board
                      </span>
                    )}
                  </span>
                  {sub.text && (
                    <span
                      className="unit-pill-sub"
                      style={{
                        fontSize: 12,
                        lineHeight: 1.35,
                        color: 'var(--text-2)',
                        marginTop: 2,
                        whiteSpace: 'normal',
                        wordBreak: 'break-word',
                        maxWidth: '100%',
                      }}
                    >
                      {sub.enh && (
                        <span className="pill-enh" style={{ color: 'var(--accent)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <Icon name="enhancement" size={12} />
                          {sub.enh}
                        </span>
                      )}
                      {sub.enh && (sub.attached || sub.weapons) && <span> · </span>}
                      {sub.attached && <span className="pill-att" style={{ color: 'var(--text)', fontWeight: 600 }}>{sub.attached}</span>}
                      {sub.attached && sub.weapons && <span> · </span>}
                      {sub.weapons && <span className="pill-wep" style={{ color: 'var(--text-2)' }}>{sub.weapons}</span>}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className={`small cl-only ${inRes > cap ? 'err' : 'muted'}`}>In Reserves: {inRes} / {cap} pts</div>
          {focusResUnit && <div className="cl-only">{unitCard(focusResUnit)}</div>}
          <button className="btn primary form-go" disabled={inRes > cap} onClick={() => { const e = act((g) => declareReserves(g, p, resPick)); if (e) flash(e); else { setResPick([]); setSel(null); setFocusUnit(null); } }}>
            <Icon name="check" /> {resPick.length ? `Confirm: ${resPick.length} unit${resPick.length > 1 ? 's' : ''} in Reserves` : 'No Reserves: set everything up'}
          </button>
        </>
      );
    }
    const u = selUnit && pending.includes(selUnit) ? selUnit : null;
    return (
      <>
        <div className="handoff">{pName(s, p)} ({s.players[p].role === 'attacker' ? 'Attacker' : 'Defender'}) deploys: players alternate one unit at a time</div>
        {(() => {
          if (!hasRisenRubricae(s, p)) return null;
          const cands = risenRubricaeCandidates(s, p);
          if (cands.length === 0) return null;
          const sel = cands.filter((c) => c.selected);
          // If the player has made their selection and ALL selected units have already been placed on the board:
          if (sel.length > 0 && sel.every((c) => c.unit.status === 'board')) {
            return null;
          }
          // If all eligible candidate units in the entire army are already placed on the board:
          if (cands.every((c) => c.unit.status === 'board')) {
            return null;
          }

          const selBl = sel.filter((c) => c.kind === 'battleline').length;
          const selOth = sel.filter((c) => c.kind === 'other').length;
          const countText = selOth > 0 ? '1 / 1 Terminators selected' : `${selBl} / 2 Rubric Marines selected`;

          return (
            <div
              className="card"
              style={{
                padding: '10px 12px',
                marginBottom: 8,
                border: '1.5px solid var(--accent)',
                background: 'var(--surface-2)',
                borderRadius: 8,
                boxSizing: 'border-box',
                maxWidth: '100%',
                overflow: 'hidden',
              }}
            >
              <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between', marginBottom: rrCollapsed ? 0 : 6 }}>
                <div className="small" style={{ color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <b style={{ color: 'var(--accent)' }}>Risen Rubricae (Infiltrators)</b>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="tiny" style={{ fontWeight: 700, color: 'var(--text-2)' }}>
                    {countText}
                  </span>
                  <button
                    type="button"
                    className="btn ghost small"
                    style={{ minHeight: 24, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}
                    onClick={() => setRrCollapsed((v) => !v)}
                  >
                    {rrCollapsed ? 'Show' : 'Hide'}
                  </button>
                </div>
              </div>
              {!rrCollapsed && (
                <>
                  <div className="tiny muted" style={{ marginBottom: 8, lineHeight: 1.35 }}>
                    Select either <b>2 Rubric Marines</b> (Battleline) or <b>1 Scarab Occult Terminators</b> to gain Infiltrators:
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}>
                    {cands.map((c) => {
                      const isSel = c.selected;
                      const isPlaced = c.unit.status === 'board';
                      const sub = unitSubDetails(c.unit);
                      const lead = unitLeadModel(c.unit);
                      return (
                        <button
                          key={c.unit.id}
                          className={`unit-pill ${isSel ? 'sel' : ''}`}
                          aria-pressed={isSel}
                          disabled={isPlaced}
                          style={{
                            width: '100%',
                            maxWidth: '100%',
                            minHeight: 52,
                            padding: '10px 12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            whiteSpace: 'normal',
                            textAlign: 'left',
                            boxSizing: 'border-box',
                            borderRadius: 8,
                            background: isSel ? 'var(--accent)' : 'var(--surface)',
                            borderColor: isSel ? 'var(--accent)' : 'var(--line-2)',
                            color: isSel ? 'var(--on-fill)' : 'var(--text)',
                            opacity: isPlaced ? 0.65 : 1,
                            cursor: isPlaced ? 'default' : 'pointer',
                          }}
                          onClick={() => {
                            if (isPlaced) {
                              flash('This unit is already deployed on the board');
                              return;
                            }
                            const e = act((g) => toggleRisenRubricae(g, p, c.unit.id));
                            if (e) flash(e);
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0, flex: '1 1 auto' }}>
                            <Portrait
                              kind={unitToken(c.unit)}
                              owner={c.unit.owner}
                              character={c.unit.models.some((m) => m.isCharacter)}
                              size={36}
                              datasheet={unitPortraitDatasheet(c.unit)}
                              fallback={lead?.source}
                            />
                            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: '1 1 auto' }}>
                              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                                <span style={{ fontWeight: 700, fontSize: 13.5, lineHeight: 1.3, wordBreak: 'break-word', color: isSel ? 'var(--on-fill)' : 'var(--text)' }}>
                                  {c.unit.name}
                                </span>
                                {c.bearer && (
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 2,
                                      padding: '1px 6px',
                                      borderRadius: 4,
                                      background: isSel ? 'rgba(0,0,0,0.3)' : 'var(--accent-soft)',
                                      color: isSel ? 'var(--on-fill)' : 'var(--accent)',
                                      fontSize: 10.5,
                                      fontWeight: 800,
                                      textTransform: 'uppercase',
                                      letterSpacing: '0.04em',
                                    }}
                                  >
                                    Bearer
                                  </span>
                                )}
                              </div>
                              <span className="tiny" style={{ color: isSel ? 'var(--on-fill)' : 'var(--text-3)', opacity: isSel ? 0.85 : 1, marginTop: 2 }}>
                                {c.kind === 'other' ? 'Terminators' : 'Battleline'} · {alive(c.unit).length} model(s) · {c.unit.pts} pts
                              </span>
                              {sub.enh ? (
                                <div
                                  style={{
                                    color: isSel ? 'var(--on-fill)' : 'var(--accent)',
                                    fontWeight: 800,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    marginTop: 3,
                                    fontSize: 12,
                                  }}
                                >
                                  <Icon name="enhancement" size={13} />
                                  <span>{sub.enh}</span>
                                </div>
                              ) : (
                                <div
                                  style={{
                                    color: isSel ? 'var(--on-fill)' : 'var(--text-3)',
                                    fontStyle: 'italic',
                                    fontSize: 11.5,
                                    marginTop: 3,
                                    opacity: isSel ? 0.85 : 0.8,
                                  }}
                                >
                                  No Enhancement
                                </div>
                              )}
                              {sub.weapons && (
                                <span
                                  className="tiny"
                                  style={{
                                    color: isSel ? 'var(--on-fill)' : 'var(--text-2)',
                                    opacity: isSel ? 0.85 : 0.9,
                                    marginTop: 2,
                                    whiteSpace: 'normal',
                                    wordBreak: 'break-word',
                                  }}
                                >
                                  {sub.weapons}
                                </span>
                              )}
                            </div>
                          </div>
                          {isPlaced ? (
                            <span
                              style={{
                                flexShrink: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '4px 9px',
                                borderRadius: 4,
                                border: '1px solid var(--line-2)',
                                color: isSel ? 'var(--on-fill)' : 'var(--text-3)',
                                background: isSel ? 'rgba(0,0,0,0.2)' : 'var(--surface-2)',
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              <Icon name="check" size={12} /> Placed
                            </span>
                          ) : isSel ? (
                            <span
                              style={{
                                flexShrink: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '4px 9px',
                                borderRadius: 4,
                                background: 'rgba(0,0,0,0.25)',
                                color: 'var(--on-fill)',
                                fontSize: 11.5,
                                fontWeight: 800,
                                textTransform: 'uppercase',
                              }}
                            >
                              <Icon name="check" size={13} /> Infiltrator
                            </span>
                          ) : (
                            <span
                              style={{
                                flexShrink: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '4px 9px',
                                borderRadius: 4,
                                border: '1px solid var(--line-2)',
                                color: 'var(--text-3)',
                                fontSize: 11.5,
                                fontWeight: 600,
                              }}
                            >
                              Select
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })()}
        <div className="unit-strip">
          {groupUnits(pending).map((g) => {
            const isSelected = selUnit && g.units.some((u) => u.id === selUnit.id);
            const activeUnit = isSelected ? selUnit! : g.units[0];
            const sub = unitSubDetails(activeUnit);
            const dispName = unitDisplayName(activeUnit);
            return (
              <button
                key={g.key}
                className={`unit-pill ${isSelected ? 'sel' : ''} ${sub.text ? 'has-sub' : ''}`}
                onClick={() => {
                  if (isSelected) {
                    const idx = g.units.findIndex((u) => u.id === selUnit!.id);
                    const nextU = g.units[(idx + 1) % g.units.length];
                    setSel(nextU.id);
                    setFocusUnit(nextU.id);
                  } else {
                    setSel(g.units[0].id);
                    setFocusUnit(g.units[0].id);
                  }
                }}
              >
                <span className="unit-pill-main">
                  <span className="pill-face" aria-hidden="true">
                    <Portrait kind={unitToken(activeUnit)} owner={activeUnit.owner} character={activeUnit.models.some((m) => m.isCharacter)} size={26} datasheet={unitPortraitDatasheet(activeUnit)} fallback={unitLeadModel(activeUnit)?.source} />
                  </span>
                  <span style={{ fontWeight: 600 }}>{dispName.length > 22 ? dispName.slice(0, 21) + '…' : dispName}</span>
                  <span className="muted"> {alive(activeUnit).length}/{activeUnit.startingStrength}</span>
                  {g.count > 1 && <span className="unit-pill-count">[×{g.count}]</span>}
                </span>
                {sub.text && (
                  <span className="unit-pill-sub">
                    {sub.enh && <span className="pill-enh"><Icon name="enhancement" size={11} />{sub.enh}</span>}
                    {sub.enh && (sub.attached || sub.weapons) && <span> · </span>}
                    {sub.attached && <span className="pill-att">{sub.attached}</span>}
                    {sub.attached && sub.weapons && <span> · </span>}
                    {sub.weapons && <span className="pill-wep">{sub.weapons}</span>}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {u ? (
          <div className="row">
            <button className="btn primary" onClick={() => setMode({ k: 'place', unitId: u.id, how: 'deploy' })}>Set up in deployment zone</button>
            {(u.core.infiltrators || unitFlags(s, u).infiltrators) && <button className="btn" onClick={() => setMode({ k: 'place', unitId: u.id, how: 'infiltrate' })}>Infiltrate</button>}
            {s.units.filter((t) => t.owner === p && t.transport && (t.status === 'board' || t.status === 'pending') && !canEmbarkIn(s, u, t)).map((t) => (
              <button key={t.id} className="btn" onClick={() => { const e = act((g) => embarkUnit(g, unitById(g, u.id), unitById(g, t.id), true)); if (e) flash(e); else setSel(null); }}>Embark in {t.name} ({transportSpaceUsed(s, t)}/{t.transport!.capacity})</button>
            ))}
          </div>
        ) : <div className="muted small">Select a unit to set up</div>}
        {s.units.filter((t) => t.owner === p && t.transport && t.keywords.includes('DEDICATED TRANSPORT') && t.status !== 'destroyed' && !embarkedIn(s, t).length).map((t) => (
          <div key={t.id} className="tiny err"><Icon name="transport" size={14} /> {t.name} is empty: a Dedicated Transport must start the battle with a unit embarked or it is destroyed (select a unit and tap "Embark")</div>
        ))}
        {u && unitCard(u)}
      </>
    );
}
