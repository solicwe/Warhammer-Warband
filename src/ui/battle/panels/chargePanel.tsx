import { autoCharges, autoDeclareCharge, onAuto } from '../../../ai/autoPlay';
import { autoApproach, chargeBlockers, chargeEligibility, crushingImpact, heroicCandidates, rerollCharge, validateMove, settleMove, canDetReroll, detReroll } from '../../../engine/game';
import { alive, boardUnits, canUseStratagem, engagedEnemies, hasKw, isEngaged, other, unitById, unitDistance } from '../../../engine/state';
import { startPaths, mergePaths } from '../shared';
import type { Battle } from '../useBattle';
import type { UnitState as Unit } from '../../../engine/types';
import { Portrait, unitToken } from '../../Tokens';

export function chargePanel(g: Battle) {
  const { unitTile, canAct, s, act, setSel, selUnit, mode, setModeRaw, setDraft, check, setCheck, fly, setFly, crushDeclined, setCrushDeclined, setMode, endButton, flash, U, modeUnit, chargeOpts, crushTargets, eligibleChargeUnits, onTapUnit, redoButton, confirmMove, unitCard, moveControls, abilityBar, unitLeadModel, unitPortraitDatasheet } = g;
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
      // who stands so close behind a target that no model can touch it without being near them too
      const blockers = (id: string) => chargeBlockers(s, modeUnit, U(id), mode.targets, roll);
      const stuck = mode.targets.length && mode.targets.every((t) => blockers(t).length) ? blockers(mode.targets[0]) : [];
      const names = stuck.map((e) => e.name).join(' and ');
      return (
        <>
          <div className="sheet-head">
            <Portrait kind={unitToken(modeUnit)} owner={modeUnit.owner} character={modeUnit.models.some((x) => x.isCharacter && !x.dead)} size={44} datasheet={unitPortraitDatasheet(modeUnit)} fallback={unitLeadModel(modeUnit)?.source} />
            <span className="grow sheet-title"><b>{modeUnit.name}</b><span>{mode.heroic ? 'Heroic Intervention' : 'Charge roll, 2D6'}{mode.fly ? ', flying' : ''}</span></span>
          </div>
          <div className="big-result">Charge distance <b className="big-num">{roll}"</b></div>
          {mode.targets.map((t) => <div key={t} className="charge-picked">{unitCard(U(t))}</div>)}
          {chargeOpts.length > 0 && (
            <div className="pick-list" role="group" aria-label="Enemy units in reach">
              <div className="pick-list-head">Enemy units in reach</div>
              {chargeOpts.map((id) => (
                <button key={id} data-spot={id} className={`pick-row ${mode.targets.includes(id) ? 'on' : ''}`} aria-pressed={mode.targets.includes(id)} onClick={() => onTapUnit(id)}>
                  <span className="pick-radio" />
                  <b>{U(id).name}</b>
                  <span className="pick-gap">{blockers(id).length ? 'Blocked' : `${unitDistance(modeUnit, U(id)).toFixed(1)}" to base`}</span>
                </button>
              ))}
            </div>
          )}
          {!chargeOpts.length && <div className="small">No target within the rolled distance: the charge fails{nearest !== undefined ? `, nearest enemy ${nearest.toFixed(1)}" away; need ${nearest.toFixed(1)}" to touch bases` : ''}</div>}
          {names && <div className="err" role="status">No model can touch {mode.targets.map((t) => U(t).name).join(' or ')}: every spot next to it is within 2" of {names}, which is not a target. {stuck.every((e) => chargeOpts.includes(e.id)) ? `Pick ${names} as a target too.` : 'The charge fails.'}</div>}
          {mode.targets.length > 0 && !names && moveControls('charge', () => confirmMove('charge', finish), <button className="btn small" onClick={() => {
            const add = autoApproach(s, modeUnit, mode.targets.map(U), roll);
            let pth = mergePaths(startPaths(modeUnit), add);
            pth = settleMove(s, modeUnit, 'charge', pth, { targets: mode.targets, fly: mode.fly, maxFor: () => roll });
            setDraft(pth);
            const chk = validateMove(s, modeUnit, 'charge', pth, { targets: mode.targets, fly: mode.fly });
            setCheck(chk.ok ? null : chk);
          }}>Auto</button>, false)}
          {!names && check && !check.ok && <div className="tiny muted">Doesn't fit? Tap Auto, or "Cancel charge" (counts as a failed charge), then End Charge → Fight</div>}
          <div className="row">
            {canDetReroll(s, modeUnit, 'charge') && <button className="btn small" onClick={() => { act((g) => detReroll(g, unitById(g, modeUnit.id), 'charge', false, mode.heroic === 'fray' ? 6 : undefined)); setModeRaw({ ...mode, targets: [] }); setDraft(startPaths(modeUnit)); }}>Re-roll charge (Detachment, free)</button>}
            {!cr && <button className="btn small" onClick={() => { act((g) => rerollCharge(g, unitById(g, modeUnit.id), false, mode.heroic === 'fray' ? 6 : undefined)); setModeRaw({ ...mode, targets: [] }); setDraft(startPaths(modeUnit)); }}>Re-roll charge 1CP</button>}
            <button className="btn grow" onClick={() => { setMode(null); finish(); flash(`${modeUnit.name}: charge failed`); }}>{mode.targets.length && !names ? 'Cancel charge' : 'Charge failed / Continue'}</button>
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
      return crushCard(modeUnit.name, tVal, crushTargets.map(U), blocked || (crushTargets.length ? '' : 'No engaged enemy unit can be targeted.'), (target) => {
        const rolls = act((g) => crushingImpact(g, unitById(g, modeUnit.id), target.id));
        flash(`Crushing Impact vs ${target.name}: [${rolls.join(' ')}]`);
        setMode(null);
      }, () => setMode(null));
    }
    const mine = boardUnits(s, s.active);
    const u = selUnit && mine.includes(selUnit) ? selUnit : null;
    const why = u ? chargeEligibility(s, u) : null;
    return (
      <>

        {u && (
          <>
            {why ? <div className="hint">Cannot charge: {why}</div> : (
              <div className="row acts sticky-action-bar">
                <button className="btn primary" data-coach="charge" onClick={() => { act((g) => autoDeclareCharge(g, unitById(g, u.id), fly)); setMode({ k: 'charge', unitId: u.id, targets: [], fly }, startPaths(u)); }}>Declare charge (2D6)</button>
                {hasKw(u, 'FLY') && <button className={`btn small ${fly ? 'on' : ''}`} aria-pressed={fly} onClick={() => setFly(!fly)}>{fly ? 'Fly: on (−2")' : 'Fly: off'}</button>}
              </div>
            )}
            {unitCard(u)}
            {u.declaredCharge && isEngaged(s, u) && (hasKw(u, 'MONSTER') || hasKw(u, 'VEHICLE')) && !crushDeclined.has(`${s.turn}:${u.id}`) && (() => {
              const blocked = canUseStratagem(s, u.owner, 'crushing-impact', u);
              const enemies = engagedEnemies(s, u);
              const tVal = alive(u)[0]?.profile.T ?? 4;
              const done = () => setCrushDeclined((previous) => new Set(previous).add(`${s.turn}:${u.id}`));
              return crushCard(u.name, tVal, enemies, blocked || '', (t) => {
                const rolls = act((g) => crushingImpact(g, unitById(g, u.id), t.id));
                flash(`Crushing Impact vs ${t.name}: [${rolls.join(' ')}]`);
                done();
              }, done);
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
            if (res) flash(!res.n ? 'No unit has a fair chance to reach an enemy' : `${res.made.length} of ${res.n} charge${res.n > 1 ? 's' : ''} made it in${res.short.length ? `, ${res.short.join(', ')}` : ''}`);
          }}>Charge for me</button>
        )}
        {!u && (() => {
          // who can still charge: tap one to pick it
          const todo = mine.filter(canAct);
          if (!todo.length) return null;
          return <div className="unit-strip">{todo.map((x) => unitTile(x, () => setSel(x.id)))}</div>;
        })()}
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

// the Crushing Impact offer after a charge, as a stratagem card (name, cost, what it does, one button per target)
function crushCard(name: string, t: number, targets: Unit[], blocked: string, onCrush: (target: Unit) => void, onDecline: () => void) {
  return (
    <div className="strat-offer">
      <div className="strat-row"><span className="grow"><b>Crushing Impact</b><small>Roll {t}D6 (T{t}): each 5+ is 1 mortal wound on the target (at most 6), each 1 is 1 mortal wound on {name}.</small></span><span className="strat-cp">1CP</span></div>
      {blocked && <div className="hint">{blocked}</div>}
      <div className="prompt-acts">
        <button className="btn prompt-no" onClick={onDecline}>Decline</button>
        {!blocked && targets.map((target) => <button key={target.id} className="btn primary prompt-yes" onClick={() => onCrush(target)}>Crush {target.name}</button>)}
      </div>
    </div>
  );
}
