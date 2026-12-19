import type { ReactNode } from 'react';
import { Em } from '../../Em';
import { Icon } from '../../Icon';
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
  const { s, act, discardPick, setDiscardPick, setSel, mode, setMode, flash, U, owNow, heroicPick, unitPill, markStrat, mapPick } = g;
    const w = s.window!;
    const p = w.player;
    // every prompt has the same parts (p1 sheets): a head (what is asked, whose choice), rows to pick, then the answers
    const head = (title: string, sub?: string) => <div className="sheet-head"><span className="grow sheet-title"><b>{title}</b><span>{sub ?? pName(s, p)}</span></span></div>;
    const row = (key: string, title: ReactNode, sub: ReactNode, onClick: () => void, opts: { on?: boolean; tick?: boolean; side?: ReactNode; disabled?: boolean; spot?: string } = {}) => (
      <button key={key} type="button" data-spot={opts.spot} className={`form-row ${opts.on ? 'on' : ''}`} disabled={opts.disabled} aria-pressed={opts.tick ? !!opts.on : undefined} onClick={onClick}>
        {opts.tick && <span className="form-tick" aria-hidden="true">{opts.on && <Icon name="check" size={16} />}</span>}
        <span className="grow form-text"><b>{title}</b>{sub && <small>{sub}</small>}</span>
        {opts.side ?? (!opts.tick && <span className="pick-chev" aria-hidden="true" />)}
      </button>
    );
    const acts = (...b: ReactNode[]) => <div className="prompt-acts">{b}</div>;
    const no = (label: string, onClick: () => void) => <button key="no" type="button" className="btn prompt-no" onClick={onClick}>{label}</button>;
    const yes = (label: ReactNode, onClick: () => void, disabled = false) => <button key="yes" type="button" className="btn primary prompt-yes" disabled={disabled} onClick={onClick}>{label}</button>;
    const skip = acts(no('Decline', () => { act((g) => closeWindow(g)); setMode(null); }));
    if (w.kind === 'fireOverwatch') {
      if (mode?.k === 'shoot' && mode.overwatch) return shootPanel(g);
      return (
        <>
          {head('Fire Overwatch?', `${pName(s, p)}, 1CP: pick a unit to shoot`)}
          <div className="unit-strip">{owNow.map((u) => unitPill(u, false, () => setMode({ k: 'shoot', unitId: u.id, smode: 'snap', target: null, useCQ: false, profile: {}, overwatch: true })))}</div>
          {skip}
        </>
      );
    }
    if (w.kind === 'rapidIngress') {
      if (mode?.k === 'place') return placePanel(g);
      return (
        <>
          {head('Rapid Ingress?', `${pName(s, p)}, 1CP: pick a unit to set up`)}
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
          {head('Pledges to the Dark Prince', `${pName(s, p)}, up to ${w.max}`)}
          <div className="form-list">{Array.from({ length: w.max + 1 }, (_, n) => row(String(n), n === 1 ? '1 pledge' : `${n} pledges`, n === botPledge(s, p) ? 'Suggested' : '', () => act((g) => setPledge(g, p, n))))}</div>
        </>
      );
    }
    if (w.kind === 'conqueror') {
      return (
        <>
          {head('Strategic Conqueror')}
          <div className="list-note">Pick one objective marker. Friendly T’AU EMPIRE models in range of it have +1 Objective Control while the bearer is on the battlefield.</div>
          <div className="form-list">{s.objectives.map((o, i) => row(o.id, `Objective ${i + 1}`, [o.type === 'home' && 'Home', o.id === botConqueror(s, p) && 'Suggested'].filter(Boolean).join(', '), () => act((g) => setConqueror(g, p, o.id))))}</div>
        </>
      );
    }
    if (w.kind === 'roleChoice') {
      return (
        <>
          {head('You won the roll-off', `${pName(s, p)}: choose your role`)}
          <div className="form-list">
            {row('att', 'Attacker', 'Deploys second, but redeploys first', () => act((g) => answerRoleChoice(g, true)))}
            {row('def', 'Defender', 'Deploys first', () => act((g) => answerRoleChoice(g, false)))}
          </div>
        </>
      );
    }
    if (w.kind === 'discardCards') {
      const P = s.players[w.player];
      return (
        <>
          {head('Discard cards?', `${pName(s, p)}: discarding gains 1CP, once`)}
          <div className="form-list">
            {P.secActive.map((id) => {
              const d = secondaryById(id);
              const on = discardPick.includes(id);
              return row(id, d.name, <>{secondaryDead(s, w.player, id) && <span className="err">Cannot score any more. </span>}{d.when}. <Em text={d.text} /></>, () => setDiscardPick((x) => x.includes(id) ? x.filter((y) => y !== id) : [...x, id]), { on, tick: true });
            })}
          </div>
          {acts(yes(discardPick.length ? `Discard ${discardPick.length}, +1CP` : 'Keep all', () => { const e = act((g) => answerDiscard(g, discardPick)); if (e) flash(e); setDiscardPick([]); }))}
        </>
      );
    }
    if (w.kind === 'cpAsk') {
      const why = canUseStratagem(s, w.player, w.stratId, w.unitId ? U(w.unitId) : undefined, w.cp);
      return (
        <>
          {head(`${w.name}?`, `${pName(s, p)}, ${w.cp}CP`)}
          <div className="list-note">{w.label}</div>
          {why && <div className="list-note">Cannot use it: {why}</div>}
          {acts(no('No', () => act((g) => answerCpAsk(g, false))), yes(`Use, ${w.cp}CP`, () => { const e = act((g) => answerCpAsk(g, true)); if (e) flash(e); }, !!why))}
        </>
      );
    }
    if (w.kind === 'crTest') {
      const rrWhy = canUseStratagem(s, w.player, 'command-reroll');
      const can = !rrWhy && !w.rerolled;
      return (
        <>
          {head(w.label)}
          <div className="dice">
            {w.dice.map((v, i) => (
              <button key={i} type="button" className={`die ${w.rerolled ? 'rr' : ''} ${can ? 'pick' : ''}`} disabled={!can}
                title={rrWhy ?? 'Command Re-roll 1CP: re-roll this die'}
                onClick={() => { const e = act((g) => crTestReroll(g, i)); if (e) flash(e); }}>{v}</button>
            ))}
          </div>
          <div className="list-note">{can ? 'This roll went badly. Tap a die to Command Re-roll it (1CP), or carry on.' : w.rerolled ? 'Command Re-roll used.' : `No Command Re-roll: ${rrWhy}`}</div>
          {acts(yes('Carry on', () => act((g) => crTestDone(g))))}
        </>
      );
    }
    if (w.kind === 'pickUnit') {
      return (
        <>
          {head(w.label)}
          <div className="unit-strip">{w.units.map((id) => unitPill(U(id), false, () => act((g) => resolvePickUnit(g, id))))}</div>
          {acts(no('Skip', () => act((g) => resolvePickUnit(g, null))))}
        </>
      );
    }
    if (w.kind === 'abilityMove') {
      if (mode?.k === 'move') return extraMovePanel(g);
      return (
        <>
          {head(w.label)}
          <div className="form-list">
            {w.offers.map((o) => {
              const u = U(o.unitId);
              return row(o.unitId + o.key, u.name, 'Tap to move it', () => {
                const res = act((g) => { const err = acceptOffer(g, o.unitId, o.key); return { err, kind: unitById(g, o.unitId).extraMove?.kind ?? 'extra' }; });
                if (res.err) { flash(res.err); return; }
                setSel(o.unitId);
                setMode({ k: 'move', unitId: o.unitId, kind: res.kind, fly: false }, startPaths(u));
              }, { spot: o.unitId });
            })}
          </div>
          {acts(no('Done', () => { act((g) => closeOffers(g)); setMode(null); }))}
        </>
      );
    }
    if (w.kind === 'smokescreen') {
      return (
        <>
          {head('Smokescreen?', `${pName(s, p)}, 1CP: pick the unit shot at`)}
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
          {head('Heroic Intervention?', `${pName(s, p)}: a unit may charge the unit that just charged`)}
          <div className="form-list">
            {heroicPick.map((u, i) => {
              const modes = heroicModes(s, p, u);
              const go = (how: 'leap' | 'fray') => {
                act((g) => { const gu = unitById(g, u.id); spendStratagem(g, p, 'heroic-intervention', gu, how === 'fray' ? 2 : undefined); declareCharge(g, gu, false, how === 'fray' ? 6 : undefined); });
                setMode({ k: 'charge', unitId: u.id, targets: [], heroic: how }, startPaths(u));
              };
              return (
                <div key={u.id} className="form-row heroic-row">
                  <span className="grow form-text"><b>{i + 1}. {u.name}</b>{!modes.length && <small>No target in reach</small>}</span>
                  {modes.includes('leap') && <button type="button" className="pill-btn" onClick={() => go('leap')}>Leap to Defend, 1CP</button>}
                  {modes.includes('fray') && <button type="button" className="pill-btn" onClick={() => go('fray')}>Into the Fray, 2CP</button>}
                </div>
              );
            })}
          </div>
          {skip}
        </>
      );
    }
    if (w.kind === 'stratReaction') {
      const P = s.players[p];
      const strats = P.detachments.flatMap((d) => d.stratagems.map((st) => ({ st, d: d.name })));
      return (
        <>
          {head('Use a Stratagem?', `${pName(s, p)}, ${w.label}, ${P.cp}CP left`)}
          {w.offers.map((o) => {
            const x = strats.find((q) => q.st.id === o.stratId);
            if (!x) return null;
            return (
              <StratUseCard key={o.stratId} s={s} p={p} st={x.st} rule={stratRuleFor(s, p, x.st)} detachment={x.d} react ctx={w.ctx}
                units={o.units.map((id) => U(id))}
                onMark={markStrat} mapPick={mapPick}
                auto={P.autoStrats?.includes(o.stratId)}
                onAuto={() => act((g) => { const GP = g.players[p]; GP.autoStrats = GP.autoStrats?.includes(o.stratId) ? GP.autoStrats.filter((q) => q !== o.stratId) : [...(GP.autoStrats ?? []), o.stratId]; })}
                onUse={(unitId, use) => { act((g) => answerReaction(g, o.stratId, unitId, use)); flash(`Used ${x.st.name}`); }} />
            );
          })}
          {acts(no('Decline', () => act((g) => answerReaction(g, null))))}
        </>
      );
    }
    if (w.kind === 'counteroffensive') {
      return (
        <>
          {head('Counteroffensive?', `${pName(s, p)}, 2CP: one of your units fights next`)}
          <div className="unit-strip">{counteroffensiveCandidates(s, p).map((u) => unitPill(u, false, () => act((g) => useCounteroffensive(g, unitById(g, u.id)))))}</div>
          {acts(no('Decline', () => act((g) => { g.window = null; })))}
        </>
      );
    }
    return null;
}
