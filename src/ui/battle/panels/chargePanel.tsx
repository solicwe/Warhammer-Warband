import { autoCharges, autoDeclareCharge, onAuto } from '../../../ai/autoPlay';
import { autoApproach, chargeEligibility, crushingImpact, heroicCandidates, rerollCharge, validateMove, settleMove, canDetReroll, detReroll } from '../../../engine/game';
import { alive, boardUnits, canUseStratagem, engagedEnemies, hasKw, isEngaged, other, unitById, unitDistance } from '../../../engine/state';
import { startPaths, mergePaths } from '../shared';
import type { Battle } from '../useBattle';
import { Portrait, unitToken } from '../../Tokens';

export function chargePanel(g: Battle) {
  const { s, act, setSel, selUnit, mode, setModeRaw, setDraft, check, setCheck, fly, setFly, crushDeclined, setCrushDeclined, setMode, endButton, flash, U, modeUnit, chargeOpts, crushTargets, eligibleChargeUnits, onTapUnit, redoButton, confirmMove, unitCard, moveControls, abilityBar, unitLeadModel, unitPortraitDatasheet } = g;
    if (mode?.k === 'charge' && modeUnit) {
      const roll = modeUnit.chargeRoll ?? 0;
      const nearest = boardUnits(s, other(modeUnit.owner))
        .filter((e) => !hasKw(e, 'AIRCRAFT') || hasKw(modeUnit, 'FLY'))
        .map((e) => unitDistance(modeUnit, e))
        .sort((a, b) => a - b)[0];
      const cr = canUseStratagem(s, modeUnit.owner, 'command-reroll', modeUnit);
      const finish = () => {
        if (!mode.heroic) return;
        // Countercharge (Champions of Fenris) lets another CHARACTER intervene in the same phase
        act((g) => { const p = modeUnit.owner; g.window = heroicCandidates(g, p).length ? { kind: 'heroicIntervention', player: p } : null; });
      };
      return (
        <>
          <div className="sheet-head sk-only">
            <Portrait kind={unitToken(modeUnit)} owner={modeUnit.owner} character={modeUnit.models.some((x) => x.isCharacter && !x.dead)} size={44} datasheet={unitPortraitDatasheet(modeUnit)} fallback={unitLeadModel(modeUnit)?.source} />
            <span className="grow sheet-title"><b>{modeUnit.name}</b><span>{mode.heroic ? 'Heroic Intervention' : 'Charge roll, 2D6'}</span></span>
          </div>
          <div className="big-result"><span className="cl-only">Charge roll:</span><span className="sk-only">Charge distance</span> <b className="big-num">{roll}"</b></div>
          {mode.targets.map((t) => <div key={t} className="charge-picked">{unitCard(U(t))}</div>)}
          {chargeOpts.length > 0 && (
            <div className="pick-list" role="group" aria-label="Enemy units in reach">
              <div className="pick-list-head">Enemy units in reach</div>
              {chargeOpts.map((id) => (
                <button key={id} className={`pick-row ${mode.targets.includes(id) ? 'on' : ''}`} aria-pressed={mode.targets.includes(id)} onClick={() => onTapUnit(id)}>
                  <span className="pick-radio" />
                  <b>{U(id).name}</b>
                  <span className="pick-gap">{unitDistance(modeUnit, U(id)).toFixed(1)}" to base</span>
                </button>
              ))}
            </div>
          )}
          {!chargeOpts.length && <div className="small">No target within the rolled distance: the charge fails{nearest !== undefined ? ` · nearest enemy ${nearest.toFixed(1)}" away; need ${nearest.toFixed(1)}" to touch bases` : ''}</div>}
          {mode.targets.length > 0 && moveControls('charge', () => confirmMove('charge', finish), <button className="btn small" onClick={() => {
            const add = autoApproach(s, modeUnit, mode.targets.map(U), roll);
            let pth = mergePaths(startPaths(modeUnit), add);
            pth = settleMove(s, modeUnit, 'charge', pth, { targets: mode.targets, fly: mode.fly, maxFor: () => roll });
            setDraft(pth);
            const chk = validateMove(s, modeUnit, 'charge', pth, { targets: mode.targets, fly: mode.fly });
            setCheck(chk.ok ? null : chk);
          }}>Auto</button>)}
          {check && !check.ok && <div className="tiny muted">Doesn't fit? Tap Auto, or "Cancel charge" (counts as a failed charge), then End Charge → Fight</div>}
          <div className="row">
            {canDetReroll(s, modeUnit, 'charge') && <button className="btn small" onClick={() => { act((g) => detReroll(g, unitById(g, modeUnit.id), 'charge', false, mode.heroic === 'fray' ? 6 : undefined)); setModeRaw({ ...mode, targets: [] }); setDraft(startPaths(modeUnit)); }}>Re-roll charge (Detachment, free)</button>}
            {!cr && <button className="btn small" onClick={() => { act((g) => rerollCharge(g, unitById(g, modeUnit.id), false, mode.heroic === 'fray' ? 6 : undefined)); setModeRaw({ ...mode, targets: [] }); setDraft(startPaths(modeUnit)); }}>Re-roll charge 1CP</button>}
            <button className="btn grow" onClick={() => { setMode(null); finish(); flash(`${modeUnit.name}: charge failed`); }}>{mode.targets.length ? 'Cancel charge' : 'Charge failed / Continue'}</button>
          </div>
        </>
      );
    }
    if (mode?.k === 'crush' && modeUnit) {
      if (!hasKw(modeUnit, 'MONSTER') && !hasKw(modeUnit, 'VEHICLE')) {
        setMode(null);
        return null;
      }
      const blocked = canUseStratagem(s, modeUnit.owner, 'crushing-impact', modeUnit);
      const tVal = alive(modeUnit)[0]?.profile.T ?? 4;
      return (
        <div style={{ padding: '0.4rem 0' }}>
          <div className="small" style={{ marginBottom: '0.35rem' }}>
            <b style={{ color: '#fca5a5' }}>Charge successful!</b> Use <b>Crushing Impact (1CP)</b>?
          </div>
          <div style={{ fontSize: '0.82rem', color: '#cbd5e1', marginBottom: '0.5rem' }}>
            Roll {tVal}D6 for {modeUnit.name} (T{tVal}): each 5+ deals 1 mortal wound to target (max 6), each 1 deals 1 mortal wound to {modeUnit.name}.
          </div>
          {crushTargets.length > 0 && (
            <div className="row wrap" style={{ gap: '0.4rem', marginBottom: '0.6rem' }}>
              {crushTargets.map((id) => {
                const target = U(id);
                return (
                  <button
                    key={id}
                    className="btn primary"
                    disabled={!!blocked}
                    onClick={() => {
                      const rolls = act((g) => crushingImpact(g, unitById(g, modeUnit.id), id));
                      flash(`Crushing Impact vs ${target.name}: [${rolls.join(' ')}]`);
                      setMode(null);
                    }}
                  >
                    Crush {target.name} ({tVal}D6)
                  </button>
                );
              })}
            </div>
          )}
          {blocked && <div className="tiny muted" style={{ marginBottom: '0.4rem' }}>{blocked}</div>}
          {!crushTargets.length && <div className="tiny muted" style={{ marginBottom: '0.4rem' }}>No engaged enemy unit can be targeted.</div>}
          <div className="row" style={{ marginTop: '0.5rem' }}>
            <button
              type="button"
              className="btn"
              style={{ minWidth: '150px' }}
              onClick={() => setMode(null)}
            >
              Cancel / Decline (Save 1CP)
            </button>
          </div>
        </div>
      );
    }
    const mine = boardUnits(s, s.active);
    const u = selUnit && mine.includes(selUnit) ? selUnit : null;
    const why = u ? chargeEligibility(s, u) : null;
    return (
      <>

        {u && (
          <>
            {why ? <div className="muted small" style={{ marginBottom: 6 }}>Cannot charge: {why}</div> : (
              <div className="row sticky-action-bar">
                <button className="btn primary" data-coach="charge" onClick={() => { act((g) => autoDeclareCharge(g, unitById(g, u.id), fly)); setMode({ k: 'charge', unitId: u.id, targets: [], fly }, startPaths(u)); }}>Declare charge (2D6)</button>
                {hasKw(u, 'FLY') && <button className={`btn small ${fly ? 'on' : ''}`} onClick={() => setFly(!fly)}>Fly (−2")</button>}
              </div>
            )}
            {unitCard(u)}
            {u.declaredCharge && isEngaged(s, u) && (hasKw(u, 'MONSTER') || hasKw(u, 'VEHICLE')) && !crushDeclined.has(`${s.turn}:${u.id}`) && (() => {
              const blocked = canUseStratagem(s, u.owner, 'crushing-impact', u);
              const enemies = engagedEnemies(s, u);
              const tVal = alive(u)[0]?.profile.T ?? 4;
              return (
                <div style={{ marginTop: '0.5rem', padding: '0.6rem 0.8rem', background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                    <span style={{ fontWeight: 800, color: '#fca5a5', fontSize: '0.9rem' }}>Crushing Impact (1CP)</span>
                    <span style={{ fontSize: '0.8rem', color: '#fecaca' }}>T{tVal} ({tVal}D6)</span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#cbd5e1', marginBottom: '0.45rem' }}>
                    Roll {tVal}D6: each 5+ deals 1 mortal wound to target (max 6), each 1 deals 1 mortal wound to {u.name}.
                  </div>
                  {blocked ? (
                    <div className="tiny muted">{blocked}</div>
                  ) : (
                    <div className="row wrap" style={{ gap: '0.4rem' }}>
                      {enemies.map((t) => (
                        <button
                          key={t.id}
                          className="btn small primary"
                          onClick={() => {
                            const rolls = act((g) => crushingImpact(g, unitById(g, u.id), t.id));
                            flash(`Crushing Impact vs ${t.name}: [${rolls.join(' ')}]`);
                            setCrushDeclined((previous) => new Set(previous).add(`${s.turn}:${u.id}`));
                          }}
                        >
                          Crush {t.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className="btn small"
                    style={{ marginTop: '0.45rem' }}
                    onClick={() => setCrushDeclined((previous) => new Set(previous).add(`${s.turn}:${u.id}`))}
                  >
                    Continue without Crushing Impact
                  </button>
                </div>
              );
            })()}
          </>
        )}
        {onAuto(s, s.active) && eligibleChargeUnits.size > 0 && (
          <button className="btn mact-auto" onClick={() => {
            // what happened, unit by unit: who made it in, who rolled too short
            const res = act((g) => {
              const before = new Set(boardUnits(g, g.active).filter((x) => x.declaredCharge).map((x) => x.id));
              autoCharges(g);
              const now = boardUnits(g, g.active).filter((x) => x.declaredCharge && !before.has(x.id));
              const madeUnits = now.filter((x) => isEngaged(g, x)).map((x) => x.id);
              return { n: now.length, made: madeUnits, short: now.filter((x) => !isEngaged(g, x)).map((x) => `${x.name} rolled ${x.chargeRoll}"`) };
            });
            setSel(res?.made[0] ?? null);
            if (res) flash(!res.n ? 'No unit has a fair chance to reach an enemy' : `${res.made.length} of ${res.n} charge${res.n > 1 ? 's' : ''} made it in${res.short.length ? ` · ${res.short.join(', ')}` : ''}`);
          }}>Charge for me</button>
        )}
        {selUnit && selUnit.owner === s.active && abilityBar(selUnit.owner, { unitId: selUnit.id, whens: ['anyPhase'] })}
        {selUnit && selUnit.owner !== s.active && unitCard(selUnit)}
        {redoButton()}
        {(() => {
          const can = eligibleChargeUnits.size;
          return endButton('charge', 'End Charge → Fight', can > 0 && !mine.some((x) => x.declaredCharge), 'Some units can still charge',
            can ? `${can} unit${can > 1 ? 's' : ''} can still charge` : 'No unit in charge range');
        })()}
      </>
    );
}
