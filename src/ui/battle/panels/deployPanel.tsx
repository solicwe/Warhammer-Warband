import { unitDisplayName, unitSubDetails } from '../../loadout';
import { hasRisenRubricae, risenRubricaeCandidates, toggleRisenRubricae } from '../../../factions/thousandSons';
import { RULES } from '../../../engine/config';
import { declareReserves, armyPoints, reservesPoints, canEmbarkIn, embarkUnit, embarkedIn, transportSpaceUsed, endRedeploy, redeployCandidates, redeployUnit } from '../../../engine/game';
import { unitFlags } from '../../../rules-engine/effects';
import { Icon } from '../../Icon';
import { alive, hasKw, unitById } from '../../../engine/state';
import { Portrait, unitToken } from '../../Tokens';
import { modelPortraitKeyFor } from '../../portraits';
import { pName, BodyguardFace } from '../shared';
import type { Battle } from '../useBattle';
import { placePanel } from './placePanel';

export function deployPanel(g: Battle) {
  const { s, act, bots, sel, setSel, selUnit, mode, rrCollapsed, setRrCollapsed, setFocusUnit, groupUnits, setMode, flash, unitLeadModel, unitPortraitDatasheet, unitCard, resPick, setResPick } = g;
    if (mode?.k === 'place') return placePanel(g);
    const p = s.deployTurn;
    const pending = s.units.filter((u) => u.owner === p && u.status === 'pending');
    const rd = s.redeploy;
    if (rd && rd.player === p && !pending.length) {
      const candidates = redeployCandidates(s);
      const selCand = sel ? candidates.find((c) => c.id === sel) : null;
      return (
        <>
          <div className="sheet-head"><span className="grow sheet-title"><b>{rd.source}</b><span>{pName(s, p)} can redeploy {rd.left} more {rd.left === 1 ? 'unit' : 'units'}{rd.infantryOnly ? ', INFANTRY only' : ''}</span></span></div>
          <div className="small muted">Pick a unit on the board or list to set it up again, or move it into Strategic Reserves, then tap Done</div>
          <div className="form-list" role="group" aria-label="Units that can be set up again">
            {rd.left > 0 && candidates.map((x) => {
              const n = alive(x).length;
              const sub = unitSubDetails(x);
              return (
                <button key={x.id} type="button" className={`form-row ${sel === x.id ? 'on' : ''}`} aria-pressed={sel === x.id} onClick={() => { setSel(x.id); setFocusUnit(x.id); }}>
                  <Portrait kind={unitToken(x)} owner={x.owner} character={x.models.some((m) => m.isCharacter)} size={36} datasheet={unitPortraitDatasheet(x)} fallback={unitLeadModel(x)?.source} />
                  <span className="grow form-text"><b>{unitDisplayName(x)}</b><small>{x.status === 'reserves' ? 'In Reserves' : 'On the battlefield'}, {n} {n === 1 ? 'model' : 'models'}{sub.enh ? `, ${sub.enh}` : ''}</small></span>
                  <span className="form-pts">{x.pts} pts</span>
                </button>
              );
            })}
          </div>
          {selCand && rd.left > 0 && selCand.status === 'board' && (
            <div className="prompt-acts">
              <button className="btn prompt-no" onClick={() => { const e = act((g) => redeployUnit(g, selCand.id, true)); if (e) flash(e); setSel(null); }}><Icon name="reserves" /> To Reserves</button>
              <button className="btn primary prompt-yes" onClick={() => { const e = act((g) => redeployUnit(g, selCand.id, false)); if (e) flash(e); }}><Icon name="move" /> Set up again</button>
            </div>
          )}
          <button className="btn primary" onClick={() => { const e = act((g) => endRedeploy(g)); if (e) flash(e); }}><Icon name="check" /> Done</button>
        </>
      );
    }
    // battle formation first: which units start in Reserves is declared once, before anything is set up
    if (!bots.includes(p) && !(s.autoDeploy ?? []).includes(p) && !(s.reservesDeclared ?? []).includes(p) && pending.length) {
      const cap = Math.floor(armyPoints(s, p) * RULES.reserves.maxPointsFraction);
      const inRes = reservesPoints(s, p) + pending.filter((x) => resPick.includes(x.id) && !hasKw(x, 'AIRCRAFT')).reduce((a, x) => a + x.pts, 0);
      return (
        <>
          <div className="sheet-head">
            <span className="grow sheet-title"><b>Which units start in Reserves?</b><span>{pName(s, p)}</span></span>
          </div>
          {/* iPhone (p1-formation): one row per unit, a tick, the leader's and the bodyguard's pictures, the names (bold), the Enhancement, the points on the right */}
          <div className="form-list" role="group" aria-label="Units in Reserves">
            {pending.map((x) => {
              const on = resPick.includes(x.id);
              const sub = unitSubDetails(x);
              const lead = unitLeadModel(x);
              const body = lead ? x.models.find((m) => m.source !== lead.source) : undefined;
              return (
                <button key={x.id} type="button" className={`form-row ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { setFocusUnit(x.id); setResPick((cur) => (cur.includes(x.id) ? cur.filter((i) => i !== x.id) : [...cur, x.id])); }}>
                  <span className="form-tick" aria-hidden="true">{on && <Icon name="check" size={16} />}</span>
                  <span className="form-faces" aria-hidden="true">
                    {lead && <Portrait kind={unitToken(x)} owner={x.owner} character={x.models.some((m) => m.isCharacter)} size={40} datasheet={unitPortraitDatasheet(x)} fallback={lead.source} />}
                    {body && <Portrait kind={unitToken(x)} owner={x.owner} character={false} size={40} datasheet={modelPortraitKeyFor(body) ?? body.source} fallback={body.source} />}
                  </span>
                  <span className="grow form-text">
                    <b>{unitDisplayName(x)}</b>
                    {sub.attached && <small>{sub.attached.replace(/^\+ /, '')}</small>}
                    {sub.enh && <span className="ab-enh form-enh"><Icon name="enhancement" size={12} />{sub.enh}</span>}
                    {on && sub.weapons && <small className="form-wep">{sub.weapons}</small>}
                  </span>
                  <span className="form-pts">{x.pts} pts</span>
                </button>
              );
            })}
          </div>
          <div className="small muted">Deep Strike and Strategic Reserves are declared now, before anything is set up, and cannot be changed later.</div>
          {/* the points in Reserves are on the button, with a bar for how far it is to the limit (owner, 19 Dec 2026: not top right) */}
          <button className={`btn primary form-go ${inRes > cap ? 'over' : ''}`} disabled={inRes > cap} onClick={() => { const e = act((g) => declareReserves(g, p, resPick)); if (e) flash(e); else { setResPick([]); setSel(null); setFocusUnit(null); } }}>
            <span className="form-go-main"><Icon name="check" /> {resPick.length ? `Confirm: ${resPick.length} unit${resPick.length > 1 ? 's' : ''} in Reserves` : 'No Reserves: set everything up'}</span>
            <span className="form-go-pts">{inRes} of {cap} pts{inRes > cap ? ' (over the limit)' : ''}</span>
            <progress className="form-go-bar" value={Math.min(inRes, cap)} max={cap} aria-hidden="true" />
          </button>
        </>
      );
    }
    const u = selUnit && pending.includes(selUnit) ? selUnit : null;
    return (
      <>
        <div className="sheet-head"><span className="grow sheet-title"><b>Deployment</b><span>{pName(s, p)}, {s.players[p].role === 'attacker' ? 'Attacker' : 'Defender'}: players set up one unit at a time</span></span></div>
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
            <>
              <div className="sec-head"><b>Risen Rubricae</b><span>{countText} <button type="button" className="link-btn" onClick={() => setRrCollapsed((v) => !v)}>{rrCollapsed ? 'Show' : 'Hide'}</button></span></div>
              {!rrCollapsed && (
                <>
                  <div className="hint">Pick 2 Rubric Marines units (Battleline) or 1 Scarab Occult Terminators unit: they gain Infiltrators</div>
                  <div className="form-list" role="group" aria-label="Risen Rubricae">
                    {cands.map((c) => {
                      const placed = c.unit.status === 'board';
                      const sub = unitSubDetails(c.unit);
                      return (
                        <button
                          key={c.unit.id}
                          type="button"
                          className={`form-row ${c.selected ? 'on' : ''}`}
                          aria-pressed={c.selected}
                          disabled={placed}
                          onClick={() => { const e = act((g) => toggleRisenRubricae(g, p, c.unit.id)); if (e) flash(e); }}
                        >
                          <span className="form-tick" aria-hidden="true">{c.selected && <Icon name="check" size={16} />}</span>
                          <span className="grow form-text"><b>{c.unit.name}{c.bearer ? ', Bearer' : ''}</b><small>{c.kind === 'other' ? 'Terminators' : 'Battleline'}, {alive(c.unit).length} models{sub.enh ? `, ${sub.enh}` : ''}{placed ? ', already set up' : ''}</small></span>
                          <span className="form-pts">{c.unit.pts} pts</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </>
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
        {u ? (
          <div className="row sticky-action-bar">
            <button className="btn primary" onClick={() => setMode({ k: 'place', unitId: u.id, how: 'deploy' })}>Set up in deployment zone</button>
            {(u.core.infiltrators || unitFlags(s, u).infiltrators) && <button className="btn" onClick={() => setMode({ k: 'place', unitId: u.id, how: 'infiltrate' })}>Infiltrate</button>}
            {s.units.filter((t) => t.owner === p && t.transport && (t.status === 'board' || t.status === 'pending') && !canEmbarkIn(s, u, t)).map((t) => (
              <button key={t.id} data-spot={t.id} className="btn" onClick={() => { const e = act((g) => embarkUnit(g, unitById(g, u.id), unitById(g, t.id), true)); if (e) flash(e); else setSel(null); }}>Embark in {t.name} ({transportSpaceUsed(s, t)}/{t.transport!.capacity})</button>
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
