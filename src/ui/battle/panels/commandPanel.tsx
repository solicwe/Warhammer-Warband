import { unitSubDetails } from '../../loadout';
import { bestLd, endPhase, rollBattleShock, rerollBattleShock, hasArmyRule, markRuleLabel, markRuleName, setOathTarget, callWaaagh, setOathBackup } from '../../../engine/game';
import { abilityChoices, pickAbilities } from '../../../rules-engine/activations';
import { unitFlags } from '../../../rules-engine/effects';
import { Icon } from '../../Icon';
import { beaconCandidates, guardOptions, objLocationDesc, setBeacon, setGuard, setTemptingTarget, temptingTargetCandidates } from '../../../engine/secondaries';
import { officersOf, ordersRemaining, canOfficerTarget, officerAllowedOrders, currentOrders, issueOrder } from '../../../factions/orders';
import { boardUnits, canUseStratagem, onBoard, other } from '../../../engine/state';
import { play } from '../../sfx';
import { canDesignateDeathstrike, hasDeathstrikeMissile } from '../../../factions/deathstrike';
import { pName } from '../shared';
import type { Battle } from '../useBattle';

export function commandPanel(g: Battle) {
  const { s, act, bots, setSel, selUnit, orderOfficerId, setOrderOfficerId, orderTargetId, setOrderTargetId, setDraft, setCheck, setStratPick, setActPick, setMode, flash, U, setTape, abilityBar, detPanel, phaseSteps } = g;
    const tests = s.shockTests;
    const pending = tests.filter((t) => t.passed === null);
    return (
      <>
        <div className="handoff cl-only">Command phase · {pName(s, s.active)} · both players gain 1CP</div>
        <div className="sheet-head sk-only"><span className="grow sheet-title"><b>Command phase</b><span>{bots.includes(s.active) ? `${pName(s, s.active)}, ` : ''}both players gain 1CP, {s.active === 0 || bots.includes(1) ? 'you have' : `${pName(s, s.active)} has`} {s.players[s.active].cp}CP</span></span></div>
        {phaseSteps()}
        {selUnit && hasDeathstrikeMissile(selUnit) && selUnit.owner === s.active && (
          <div className="card" style={{ padding: 10, background: 'rgba(234, 88, 12, 0.12)', border: '1.5px solid #ea580c', margin: '6px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ fontWeight: 800, color: '#fb923c' }}><Icon name="objective" size={14} /> {selUnit.name} · Deathstrike Target Marker</span>
              <span className="tiny muted">{selUnit.dsMarker ? `Marker: (${selUnit.dsMarker.x.toFixed(1)}", ${selUnit.dsMarker.y.toFixed(1)}")` : 'No marker on battlefield'}</span>
            </div>
            <div className="tiny muted" style={{ marginBottom: 6 }}>
              Designate or adjust target coordinates anywhere on the battlefield during Command phase (6" blast radius).
            </div>
            <button
              type="button"
              className="btn small primary"
              disabled={!canDesignateDeathstrike(s, selUnit)}
              onClick={() => {
                setMode({ k: 'deathstrike-target', unitId: selUnit.id });
              }}
            >
              <Icon name="objective" size={14} /> {selUnit.dsMarker ? 'Adjust Target Marker' : 'Designate Target Marker'}
            </button>
          </div>
        )}
        {!selUnit && boardUnits(s, s.active).some(hasDeathstrikeMissile) && (
          <div className="tiny muted" style={{ margin: '4px 0 6px 0' }}>Tap a Deathstrike on the battlefield map to place or adjust its target marker.</div>
        )}
        {markRuleName(s, s.active) && (
          <div className="card" style={{ padding: 8 }}>
            <div className="small"><b>{markRuleName(s, s.active)}</b> — select one enemy unit: attacks against it re-roll the Hit roll{s.players[s.active].oathWoundBonus ? ' and get +1 to wound' : ''}{markRuleName(s, s.active) !== 'Oath of Moment' ? ' (HERETIC ASTARTES, not DAMNED)' : ''} until your next Command phase</div>
            <div className="unit-strip" style={{ marginTop: 6 }}>
              {boardUnits(s, other(s.active)).map((e) => (
                <button key={e.id} className={`unit-pill ${s.players[s.active].oathTarget === e.id ? 'sel' : ''}`} onClick={() => { act((g) => setOathTarget(g, g.active, e.id)); setSel(e.id); flash(`${markRuleName(s, s.active)} → ${e.name}`); }}>
                  <span className={`side-dot s${e.owner}`} aria-hidden="true" /> {e.name}
                  {s.players[s.active].oathTarget === e.id && <span className="oath-tag">{markRuleLabel(s, s.active)}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        {hasArmyRule(s, s.active, 'Oath of Moment') && s.players[s.active].oathTarget && boardUnits(s, s.active).some((x) => unitFlags(s, x).oathBackup) && (
          <div className="card" style={{ padding: 8 }}>
            <div className="small"><b>Master of Battle</b> — backup target: if the Oath of Moment target is destroyed, this unit becomes the target</div>
            <div className="unit-strip" style={{ marginTop: 6 }}>
              {boardUnits(s, other(s.active)).filter((e) => e.id !== s.players[s.active].oathTarget).map((e) => (
                <button key={e.id} className={`unit-pill ${s.players[s.active].oathBackup === e.id ? 'sel' : ''}`} onClick={() => act((g) => setOathBackup(g, g.active, e.id))}>
                  <span className={`side-dot s${e.owner}`} aria-hidden="true" /> {e.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {!bots.includes(s.active) && beaconCandidates(s, s.active).length > 0 && (
          <div className="card" style={{ padding: 8, marginBottom: 8 }}>
            <div className="small"><b>Beacon</b> — select the beacon unit (3VP outside your deployment zone, 5VP outside your territory)</div>
            <div className="unit-strip">
              {beaconCandidates(s, s.active).map((u) => {
                const sub = unitSubDetails(u);
                return (
                  <button
                    key={u.id}
                    className={`unit-pill ${s.players[s.active].sec.beacon === u.id ? 'sel' : ''}`}
                    aria-pressed={s.players[s.active].sec.beacon === u.id}
                    onClick={() => { const e = act((g) => setBeacon(g, g.active, u.id)); if (e) flash(e); }}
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
          </div>
        )}
        {!bots.includes(s.active) && s.players[s.active].secActive.includes('burden-of-trust') && (
          <div className="card" style={{ padding: 8, marginBottom: 8 }}>
            <div className="small"><b>Burden of Trust</b> — assign 1 guarding unit per objective (2VP per objective still guarded at end of opponent's turn)</div>
            {guardOptions(s, s.active).map((opt) => {
              if (opt.candidates.length === 0 && !opt.guardUnitId) return null;
              const assignedUnit = opt.guardUnitId ? s.units.find((u) => u.id === opt.guardUnitId) : null;
              return (
                <div key={opt.objId} style={{ marginTop: 6, padding: '4px 6px', background: 'rgba(255,255,255,0.03)', borderRadius: 6 }}>
                  <div className="tiny" style={{ fontWeight: 600, marginBottom: 4 }}>
                    {opt.objName}: {assignedUnit ? <span style={{ color: 'var(--accent)' }}>Guarded by {assignedUnit.name}</span> : <span className="muted">No unit guarding</span>}
                  </div>
                  <div className="unit-strip">
                    {opt.candidates.map((u) => {
                      const isAssigned = opt.guardUnitId === u.id;
                      const sub = unitSubDetails(u);
                      return (
                        <button
                          key={u.id}
                          className={`unit-pill ${isAssigned ? 'sel' : ''}`}
                          aria-pressed={isAssigned}
                          onClick={() => {
                            const e = act((g) => setGuard(g, g.active, opt.objId, isAssigned ? null : u.id));
                            if (e) flash(e);
                          }}
                        >
                          {u.name}
                          {sub.enh && (
                            <span className="pill-enh" style={{ color: 'var(--accent)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
                              <Icon name="enhancement" size={11} />{sub.enh}
                            </span>
                          )}
                          {isAssigned && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 4 }}><Icon name="check" size={13} /> (Guarding)</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!bots.includes(s.active) && s.players[s.active].secActive.includes('a-tempting-target') && (
          <div className="card" style={{ padding: '10px 12px', marginBottom: 8, border: '1.5px solid var(--accent)', background: 'var(--surface-2)' }}>
            <div className="small" style={{ marginBottom: 6 }}>
              <b>A Tempting Target</b> — select the decoy objective in No Man's Land (5VP if controlled):
            </div>
            <div className="unit-strip" style={{ gap: 6, flexWrap: 'wrap' }}>
              {temptingTargetCandidates(s, s.active).map(({ obj, index }) => {
                const isSel = s.players[s.active].sec.temptingTarget === obj.id;
                const loc = objLocationDesc(s, obj);
                return (
                  <button
                    key={obj.id}
                    className={`unit-pill ${isSel ? 'sel' : ''}`}
                    style={isSel ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--on-fill)', fontWeight: 700 } : {}}
                    aria-pressed={isSel}
                    onClick={() => {
                      const e = act((g) => setTemptingTarget(g, g.active, obj.id));
                      if (e) flash(e);
                      else flash(`Target set: Objective ${index + 1} (${loc})`);
                    }}
                  >
                    <span>Objective {index + 1} <small style={{ opacity: 0.85 }}>({loc})</small></span>
                    {isSel && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 6, fontWeight: 800 }}><Icon name="crosshair" size={13} /> Target</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {abilityChoices(s, s.active).filter((c) => onBoard(c.unit)).map((c) => (
          <div key={c.unit.id + c.name} className="card" style={{ padding: 8 }}>
            <div className="small"><b>{c.name}</b> · {c.unit.name} — select {c.pick} (until your next Command phase)</div>
            <div className="det-opts">
              {c.options.map((o) => (
                <button key={o} className={`btn small ${c.on.includes(o) ? 'on' : ''}`} onClick={() => {
                  const on = c.on.includes(o) ? c.on.filter((x) => x !== o) : [...c.on, o].slice(-c.pick);
                  act((g) => pickAbilities(g, c.unit.id, on));
                }}><span className={`radio-mark ${c.on.includes(o) ? 'on' : ''}`} aria-hidden="true" />{o}
                  {/* what the option does, from the datasheet, so the choice is not made blind */}
                  {c.on.includes(o) && c.unit.abilities.find((a) => a.name === o)?.text && <span className="tiny" style={{ display: 'block', fontWeight: 400 }}>{c.unit.abilities.find((a) => a.name === o)!.text}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
        {selUnit && selUnit.owner === s.active && abilityBar(selUnit.owner, { unitId: selUnit.id, whens: ['command', 'anyCommand', 'battleStart', 'opponentTurnEnd', 'anyPhase'] })}
        {hasArmyRule(s, s.active, 'Waaagh!') && (
          <div className="card row" style={{ padding: 8 }}>
            <div className="grow small"><b>WAAAGH!</b> (once per battle) — Orks are riled up: 5+ invulnerable save, ranged weapons have [ASSAULT], can charge after advancing, until the end of the next turn</div>
            {s.players[s.active].riledUntilTurn >= s.turn ? <span className="chip warn">WAAAGH! active</span>
              : <button className="btn small primary" disabled={s.players[s.active].waaaghUsed} onClick={() => act((g) => callWaaagh(g, g.active))}>{s.players[s.active].waaaghUsed ? 'Used' : 'WAAAGH!!!'}</button>}
          </div>
        )}
        {hasArmyRule(s, s.active, 'Voice of Command') && (() => {
          const officers = officersOf(s, s.active);
          if (!officers.length) return null;
          const activeOfficer = officers.find((o) => o.id === orderOfficerId) ?? officers.find((o) => ordersRemaining(s, o) > 0) ?? officers[0];
          const targets = activeOfficer ? boardUnits(s, s.active).filter((t) => canOfficerTarget(activeOfficer, t, s)) : [];
          const activeTarget = targets.find((t) => t.id === orderTargetId) ?? targets[0];
          const allowed = activeOfficer ? officerAllowedOrders(activeOfficer, s) : [];
          return (
            <div className="card" style={{ padding: 8 }}>
              <div className="small"><b>Voice of Command</b> — select an Officer, an eligible friendly unit, and an Order to issue until your next Command phase</div>
              <div style={{ marginTop: 6, marginBottom: 4 }} className="tiny muted">Officers:</div>
              <div className="unit-strip">
                {officers.map((o) => {
                  const rem = ordersRemaining(s, o);
                  return (
                    <button key={o.id} className={`unit-pill ${activeOfficer?.id === o.id ? 'sel' : ''}`} onClick={() => { setOrderOfficerId(o.id); setOrderTargetId(null); }}>
                      <span className={`side-dot s${o.owner}`} aria-hidden="true" /> {o.name} {rem > 0 ? `(${rem} left)` : '(done)'}
                    </button>
                  );
                })}
              </div>
              {activeOfficer && ordersRemaining(s, activeOfficer) > 0 && targets.length > 0 && (
                <>
                  <div style={{ marginTop: 8, marginBottom: 4 }} className="tiny muted">Eligible Targets ({activeOfficer.name}):</div>
                  <div className="unit-strip">
                    {targets.map((t) => {
                      const cur = currentOrders(t);
                      return (
                        <button key={t.id} className={`unit-pill ${activeTarget?.id === t.id ? 'sel' : ''}`} onClick={() => setOrderTargetId(t.id)}>
                          <span className={`side-dot s${t.owner}`} aria-hidden="true" /> {t.name} {cur.length ? `[${cur.join(', ')}]` : ''}
                        </button>
                      );
                    })}
                  </div>
                  {activeTarget && (
                    <>
                      <div style={{ marginTop: 8, marginBottom: 4 }} className="tiny muted">Issue Order to {activeTarget.name}:</div>
                      <div className="det-opts">
                        {allowed.map((ord) => (
                          <button key={ord} className="btn small" onClick={() => {
                            act((g) => issueOrder(g, activeOfficer.id, activeTarget.id, ord));
                            flash(`${activeOfficer.name} issued ${ord} to ${activeTarget.name}`);
                          }}>
                            {ord}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          );
        })()}
        {detPanel(s.active)}
        <div className="sec-head sk-only"><b>Battle-shock tests</b><span>{tests.length === 0 ? 'none needed' : pending.length ? `${pending.length} to roll` : 'all rolled'}</span></div>
        {tests.length === 0 && <div className="muted small cl-only">No Battle-shock tests needed</div>}
        {tests.map((t) => {
          const u = U(t.unitId);
          const ib = canUseStratagem(s, u.owner, 'insane-bravery', u);
          return (
            <div key={t.unitId} className="row card shock-row" style={{ padding: 8 }}>
              <div className="grow small"><b>{u.name}</b><div className="tiny muted">{u.battleShocked ? 'Battle-shocked' : 'Below Half-strength'} · needs 2D6 ≥ {bestLd(u, s)}</div></div>
              {t.passed === null ? (
                <>
                  <button className="btn small" disabled={!!ib} onClick={() => act((g) => rollBattleShock(g, u.id, true))}>Insane Bravery 1CP</button>
                  <button className="btn small primary" onClick={() => act((g) => rollBattleShock(g, u.id))}>Roll</button>
                </>
              ) : (
                <>
                  <span className={t.passed ? 'p0' : 'err'}>{t.auto ? 'Passed (Insane Bravery)' : `${t.result} ${t.passed ? 'Passed' : 'Battle-shocked!'}`}</span>
                  {t.passed === false && !t.auto && !t.rerolled && !canUseStratagem(s, u.owner, 'command-reroll') && (
                    <button className="btn small" onClick={() => { const e = act((g) => rerollBattleShock(g, u.id)); if (e) flash(e); }}>Command Re-roll 1CP</button>
                  )}
                </>
              )}
            </div>
          );
        })}
        <div className="sticky-act"><button className="btn primary big wide" disabled={pending.length > 0} onClick={() => {
          setSel(null);
          setMode(null);
          setDraft(null);
          setCheck(null);
          setActPick(null);
          setStratPick(null);
          setTape({ on: false });
          play('turn');
          act((g) => endPhase(g));
        }}>{pending.length ? `Roll the Battle-shock tests first (${pending.length})` : 'To Movement'}</button></div>
      </>
    );
}
