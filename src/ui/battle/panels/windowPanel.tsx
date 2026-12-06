import { Em } from '../../Em';
import { secondaryById } from '../../../engine/config';
import { closeWindow, counteroffensiveCandidates, declareCharge, answerDiscard, answerRoleChoice, heroicModes, rapidIngressCandidates, smokescreenCandidates, useCounteroffensive, hasDeepStrike } from '../../../engine/game';
import { acceptOffer, closeOffers, resolvePickUnit } from '../../../rules-engine/activations';
import { unitFlags } from '../../../rules-engine/effects';
import { applyPick, rerollBlessings } from '../../../factions/blessings';
import { botPledge, setPledge } from '../../../factions/emperorsChildren';
import { botConqueror, setConqueror } from '../../../factions/tau';
import { BlessingsPanel } from '../../Blessings';
import { secondaryDead } from '../../../engine/secondaries';
import { answerReaction, stratRuleFor } from '../../../rules-engine/stratagems';
import { StratUseCard } from '../../StratUse';
import { canUseStratagem, spendStratagem, unitById } from '../../../engine/state';
import { crTestDone, crTestReroll } from '../../../factions/crTests';
import { answerCpAsk } from '../../../factions/cult';
import { startPaths, pName } from '../shared';
import type { Battle } from '../useBattle';
import { chargePanel } from './chargePanel';
import { shootPanel } from './shootPanel';
import { placePanel } from './placePanel';
import { extraMovePanel } from './extraMovePanel';

export function windowPanel(g: Battle) {
  const { s, act, discardPick, setDiscardPick, setSel, mode, setMode, flash, U, owNow, heroicPick, unitPill } = g;
    const w = s.window!;
    const p = w.player;
    const skip = <button className="btn" onClick={() => { act((g) => closeWindow(g)); setMode(null); }}>Decline</button>;
    if (w.kind === 'fireOverwatch') {
      if (mode?.k === 'shoot' && mode.overwatch) return shootPanel(g);
      return (
        <>
          <div className="handoff">{pName(s, p)}: use Fire Overwatch (1CP)?</div>
          <div className="unit-strip">{owNow.map((u) => unitPill(u, false, () => setMode({ k: 'shoot', unitId: u.id, smode: 'snap', target: null, useCQ: false, profile: {}, overwatch: true })))}</div>
          {skip}
        </>
      );
    }
    if (w.kind === 'rapidIngress') {
      if (mode?.k === 'place') return placePanel(g);
      return (
        <>
          <div className="handoff">{pName(s, p)}: use Rapid Ingress (1CP)?</div>
          <div className="unit-strip">{rapidIngressCandidates(s, p).map((u) => unitPill(u, false, () => setMode({ k: 'place', unitId: u.id, how: hasDeepStrike(s, u) ? 'deepStrike' : 'ingress', rapid: unitFlags(s, u).oppMoveIngress ? 'free' : true })))}</div>
          {skip}
        </>
      );
    }
    if (w.kind === 'blessings') {
      return (
        <BlessingsPanel title={`${pName(s, p)}: ${w.extra?.label ?? 'Blessings of Khorne'}`} dice={w.dice} picks={w.picks} rerolls={w.rerolls ?? 0} rerollFrom={w.rerollFrom}
          onReroll={(idx) => { const e = act((g) => rerollBlessings(g, idx)); if (e) flash(e); }}
          onPick={(pk) => act((g) => { if (g.window?.kind === 'blessings') applyPick(g, g.window.player, pk, g.window.extra); })} />
      );
    }
    if (w.kind === 'pledge') {
      return (
        <>
          <div className="handoff">{pName(s, p)}: Pledges to the Dark Prince</div>
          <div className="row wrap">{Array.from({ length: w.max + 1 }, (_, n) => <button key={n} type="button" className={`btn ${n === botPledge(s, p) ? 'primary' : ''}`} onClick={() => act((g) => setPledge(g, p, n))}>{n}</button>)}</div>
        </>
      );
    }
    if (w.kind === 'conqueror') {
      return (
        <>
          <div className="handoff">{pName(s, p)}: Strategic Conqueror</div>
          <div className="small">Pick one objective marker. Friendly T’AU EMPIRE models in range of it have +1 Objective Control while the bearer is on the battlefield.</div>
          <div className="row wrap">{s.objectives.map((o, i) => <button key={o.id} type="button" className={`btn ${o.id === botConqueror(s, p) ? 'primary' : ''}`} onClick={() => act((g) => setConqueror(g, p, o.id))}>{`Objective ${i + 1}${o.type === 'home' ? ' (home)' : ''}`}</button>)}</div>
        </>
      );
    }
    if (w.kind === 'roleChoice') {
      return (
        <>
          <div className="handoff">{pName(s, p)} won the roll-off</div>
          <div className="small">Choose your role. The roll-off is already rolled; you won it.</div>
          <div className="row" style={{ alignItems: 'stretch' }}>
            <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <button className="btn primary" onClick={() => act((g) => answerRoleChoice(g, true))}>Attacker</button>
              <div className="tiny muted">Deploys second, but redeploys first.</div>
            </div>
            <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <button className="btn" onClick={() => act((g) => answerRoleChoice(g, false))}>Defender</button>
              <div className="tiny muted">Deploys first.</div>
            </div>
          </div>
        </>
      );
    }
    if (w.kind === 'discardCards') {
      const P = s.players[w.player];
      return (
        <>
          <div className="handoff">{pName(s, p)}: discard cards?</div>
          <div className="small">Discarding gains 1CP (once). Each card says what it asks you to do.</div>
          {P.secActive.map((id) => {
            const d = secondaryById(id);
            const on = discardPick.includes(id);
            return (
              <div key={id} className={`discard-card ${on ? 'on' : ''}`}>
                <div className="row">
                  <b className="grow">{d.name}</b>
                  <button type="button" className={`btn small ${on ? 'primary' : ''}`} onClick={() => setDiscardPick((x) => x.includes(id) ? x.filter((y) => y !== id) : [...x, id])}>{on ? 'Discarding' : 'Discard'}</button>
                </div>
                {secondaryDead(s, w.player, id) && <div className="tiny err">Cannot score any more</div>}
                <div className="tiny muted">{d.when}</div>
                <div className="small"><Em text={d.text} /></div>
              </div>
            );
          })}
          <button className="btn primary grow" onClick={() => { const e = act((g) => answerDiscard(g, discardPick)); if (e) flash(e); setDiscardPick([]); }}>{discardPick.length ? `Discard ${discardPick.length}, +1CP` : 'Keep all'}</button>
        </>
      );
    }
    if (w.kind === 'cpAsk') {
      const why = canUseStratagem(s, w.player, w.stratId, w.unitId ? U(w.unitId) : undefined, w.cp);
      return (
        <>
          <div className="handoff">{pName(s, p)}: {w.name}</div>
          <div className="small">{w.label}</div>
          {why && <div className="small muted">Cannot use it: {why}</div>}
          <div className="row">
            <button className="btn" onClick={() => act((g) => answerCpAsk(g, false))}>No</button>
            <button className="btn primary grow" disabled={!!why} onClick={() => { const e = act((g) => answerCpAsk(g, true)); if (e) flash(e); }}>Use ({w.cp}CP)</button>
          </div>
        </>
      );
    }
    if (w.kind === 'crTest') {
      const rrWhy = canUseStratagem(s, w.player, 'command-reroll');
      const can = !rrWhy && !w.rerolled;
      return (
        <>
          <div className="handoff">{pName(s, p)}: {w.label}</div>
          <div className="dice">
            {w.dice.map((v, i) => (
              <button key={i} type="button" className={`die ${w.rerolled ? 'rr' : ''} ${can ? 'pick' : ''}`} disabled={!can}
                title={rrWhy ?? 'Command Re-roll 1CP: re-roll this die'}
                onClick={() => { const e = act((g) => crTestReroll(g, i)); if (e) flash(e); }}>{v}</button>
            ))}
          </div>
          <div className="small muted">{can ? 'This roll went badly. Tap a die to Command Re-roll it (1CP), or carry on.' : w.rerolled ? 'Command Re-roll used.' : `No Command Re-roll: ${rrWhy}`}</div>
          <button className="btn primary" onClick={() => act((g) => crTestDone(g))}>Carry on</button>
        </>
      );
    }
    if (w.kind === 'pickUnit') {
      return (
        <>
          <div className="handoff">{pName(s, p)}: {w.label}</div>
          <div className="unit-strip">{w.units.map((id) => unitPill(U(id), false, () => act((g) => resolvePickUnit(g, id))))}</div>
          <button className="btn" onClick={() => act((g) => resolvePickUnit(g, null))}>Skip</button>
        </>
      );
    }
    if (w.kind === 'abilityMove') {
      if (mode?.k === 'move') return extraMovePanel(g);
      return (
        <>
          <div className="handoff">{pName(s, p)}: {w.label}</div>
          {w.offers.map((o) => {
            const u = U(o.unitId);
            return (
              <div key={o.unitId + o.key} className="row card" style={{ padding: 8 }}>
                <div className="grow small"><b>{u.name}</b></div>
                <button className="btn small primary" onClick={() => {
                  const res = act((g) => { const err = acceptOffer(g, o.unitId, o.key); return { err, kind: unitById(g, o.unitId).extraMove?.kind ?? 'extra' }; });
                  if (res.err) { flash(res.err); return; }
                  setSel(o.unitId);
                  setMode({ k: 'move', unitId: o.unitId, kind: res.kind, fly: false }, startPaths(u));
                }}>Move</button>
              </div>
            );
          })}
          <button className="btn" onClick={() => { act((g) => closeOffers(g)); setMode(null); }}>Decline / Done</button>
        </>
      );
    }
    if (w.kind === 'smokescreen') {
      return (
        <>
          <div className="handoff">{pName(s, p)}: use Smokescreen (1CP)?</div>
          <div className="unit-strip">{smokescreenCandidates(s, p).map((u) => unitPill(u, false, () => act((g) => {
            const gu = unitById(g, u.id);
            spendStratagem(g, p, 'smokescreen', gu);
            gu.buffs.push({ kind: 'smoke', until: 'phase', label: 'Smokescreen' });
            g.window = null;
          })))}</div>
          {skip}
        </>
      );
    }
    if (w.kind === 'heroicIntervention') {
      if (mode?.k === 'charge') return chargePanel(g);
      return (
        <>
          <div className="handoff">{pName(s, p)}: use Heroic Intervention?</div>
          {heroicPick.map((u, i) => {
            const modes = heroicModes(s, p, u);
            const go = (how: 'leap' | 'fray') => {
              act((g) => { const gu = unitById(g, u.id); spendStratagem(g, p, 'heroic-intervention', gu, how === 'fray' ? 2 : undefined); declareCharge(g, gu, false, how === 'fray' ? 6 : undefined); });
              setMode({ k: 'charge', unitId: u.id, targets: [], heroic: how }, startPaths(u));
            };
            return (
              <div key={u.id} className="row wrap">
                <span className="grow small"><b>{i + 1}. {u.name}</b></span>
                {modes.includes('leap') && <button className="btn small" onClick={() => go('leap')}>Leap to Defend · 1CP</button>}
                {modes.includes('fray') && <button className="btn small" onClick={() => go('fray')}>Into the Fray · 2CP</button>}
                {!modes.length && <span className="tiny muted">No target in reach</span>}
              </div>
            );
          })}
          {skip}
        </>
      );
    }
    if (w.kind === 'stratReaction') {
      const P = s.players[p];
      const strats = P.detachments.flatMap((d) => d.stratagems.map((st) => ({ st, d: d.name })));
      return (
        <>
          <div className="handoff">{pName(s, p)}: {w.label} — use a Stratagem? ({P.cp} CP)</div>
          {w.offers.map((o) => {
            const x = strats.find((q) => q.st.id === o.stratId);
            if (!x) return null;
            return (
              <StratUseCard key={o.stratId} s={s} p={p} st={x.st} rule={stratRuleFor(s, p, x.st)} detachment={x.d} react ctx={w.ctx}
                units={o.units.map((id) => U(id))}
                auto={P.autoStrats?.includes(o.stratId)}
                onAuto={() => act((g) => { const GP = g.players[p]; GP.autoStrats = GP.autoStrats?.includes(o.stratId) ? GP.autoStrats.filter((q) => q !== o.stratId) : [...(GP.autoStrats ?? []), o.stratId]; })}
                onUse={(unitId, use) => { act((g) => answerReaction(g, o.stratId, unitId, use)); flash(`Used ${x.st.name}`); }} />
            );
          })}
          <button className="btn" onClick={() => act((g) => answerReaction(g, null))}>Decline</button>
        </>
      );
    }
    if (w.kind === 'counteroffensive') {
      return (
        <>
          <div className="handoff">{pName(s, p)}: use Counteroffensive (2CP) so one of your units fights next?</div>
          <div className="unit-strip">{counteroffensiveCandidates(s, p).map((u) => unitPill(u, false, () => act((g) => useCounteroffensive(g, unitById(g, u.id)))))}</div>
          <button className="btn" onClick={() => act((g) => { g.window = null; })}>Decline</button>
        </>
      );
    }
    return null;
}
