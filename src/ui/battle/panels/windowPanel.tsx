import type { ReactNode } from 'react';
import { secondaryById } from '../../../engine/config';
import { answerDiscard, answerRoleChoice, closeWindow, declareCharge, hasDeepStrike, heroicModes, questionUsed, useCounteroffensive } from '../../../engine/game';
import { secondaryDead } from '../../../engine/secondaries';
import { canUseStratagem, midKey, spendStratagem, stratCost, unitById } from '../../../engine/state';
import type { UnitState } from '../../../engine/types';
import { applyPick, rerollBlessings } from '../../../factions/blessings';
import { crTestDone, crTestReroll } from '../../../factions/crTests';
import { answerCpAsk } from '../../../factions/cult';
import { botPledge, setPledge } from '../../../factions/emperorsChildren';
import { botConqueror, setConqueror } from '../../../factions/tau';
import { acceptOffer, closeOffers, resolvePickUnit } from '../../../rules-engine/activations';
import { unitFlags } from '../../../rules-engine/effects';
import { cardSummary } from '../../../rules-engine/stratagemCard';
import { answerReaction, setAsking, stratRuleFor, type StratUse as Use } from '../../../rules-engine/stratagems';
import { BlessingsPanel } from '../../Blessings';
import { Em } from '../../Em';
import { Icon } from '../../Icon';
import { NextTimePick, stratName, StratUse } from '../../StratUse';
import type { Dock } from '../dock';
import { startPaths } from '../shared';
import type { Battle } from '../useBattle';
import { askedAbilities } from './abilities';
import { chargePanel } from './chargePanel';
import { extraMovePanel } from './extraMovePanel';
import { DieTile, head } from './parts';
import { placePanel } from './placePanel';
import { shootPanel } from './shootPanel';

/** A question the game asks: what can be picked (rows, or units also ringed on the map), No on the left, the answer as the main button. */
export function windowPanel(g: Battle): Dock {
  const { s, act, discardPick, setDiscardPick, setSel, mode, setMode, flash, U, askUnits, pick, setPick, unitTile, markStrat, mapPick, answerMid, nextTime, setNextTime } = g;
  const w = s.window!;
  const p = w.player;
  const asked = askUnits.find((u) => u.id === pick) ?? (askUnits.length === 1 ? askUnits[0] : undefined);
  const price = (id: string, u = asked, cost?: number) => `${stratCost(s, id, u, cost)} CP`;
  const decline = { label: 'Decline', onClick: () => { act((st) => closeWindow(st)); setMode(null); } };
  const say = (e: string | null | void) => { if (e) flash(e); };
  const units = (tap: (u: UnitState) => void = (u) => setPick(u.id)) => <div className="unit-strip">{askUnits.map((u) => unitTile(u, () => tap(u), undefined, u === asked))}</div>;
  const row = (key: string, title: ReactNode, sub: ReactNode, on: boolean, onClick: () => void, side?: ReactNode) => (
    <button key={key} type="button" className={`form-row ${on ? 'on' : ''}`} aria-pressed={on} onClick={onClick}>
      <span className="form-tick" aria-hidden="true">{on && <Icon name="check" size={16} />}</span>
      <span className="grow form-text"><b>{title}</b>{sub && <small>{sub}</small>}</span>
      {side}
    </button>
  );
  /** pick a unit, then the button; `go` acts on the unit picked */
  const one = (title: string, sub: string, label: string, cost: string, go: (u: UnitState) => void, back = decline): Dock => ({
    body: <>{head(title, sub)}{units()}</>,
    back,
    main: { label, note: asked ? `${asked.name}${cost}` : 'Pick a unit', disabled: !asked, onClick: () => { setPick(null); go(asked!); } },
  });

  switch (w.kind) {
    case 'fireOverwatch': {
      if (mode?.k === 'shoot' && mode.overwatch) return shootPanel(g);
      const on = asked ? unitFlags(s, asked).overwatchHitOn : 6;
      const aim = (u: UnitState) => { setSel(u.id); setMode({ k: 'shoot', unitId: u.id, smode: 'snap', target: null, useCQ: false, profile: {}, overwatch: true }); };
      return {
        body: <>{head('Fire Overwatch?', `${price('fire-overwatch')}: one unit shoots, ${on < 6 ? `a ${on}+ hits` : 'only a 6 hits'}`)}{units(aim)}</>, back: decline,
        main: { label: 'Aim', note: asked?.name ?? 'Pick a unit', disabled: !asked, onClick: () => aim(asked!) },
      };
    }
    case 'rapidIngress': {
      if (mode?.k === 'place') return placePanel(g);
      const free = askUnits.every((u) => unitFlags(s, u).oppMoveIngress);
      const land = (u: UnitState) => { setSel(u.id); setMode({ k: 'place', unitId: u.id, how: hasDeepStrike(s, u) ? 'deepStrike' : 'ingress', rapid: unitFlags(s, u).oppMoveIngress ? 'free' : true }); };
      return {
        body: <>{head('Rapid Ingress?', free ? 'These units may arrive from Reserves now' : `${price('rapid-ingress')}: one unit arrives from Reserves now`)}{units(land)}</>, back: decline,
        main: { label: 'Set up', note: asked ? `${asked.name}${unitFlags(s, asked).oppMoveIngress ? '' : `, ${price('rapid-ingress')}`}` : 'Pick a unit', disabled: !asked, onClick: () => land(asked!) },
      };
    }
    case 'heroicIntervention': {
      if (mode?.k === 'charge') return chargePanel(g);
      const ways = asked ? heroicModes(s, p, asked) : [];
      const go = (how: 'leap' | 'fray') => {
        const u = asked!;
        act((st) => { const gu = unitById(st, u.id); spendStratagem(st, p, 'heroic-intervention', gu, how === 'fray' ? 2 : undefined); declareCharge(st, gu, false, how === 'fray' ? 6 : undefined); });
        setMode({ k: 'charge', unitId: u.id, targets: [], heroic: how }, startPaths(u));
      };
      const names = { leap: 'Leap to Defend', fray: 'Into the Fray' }, cost = { leap: price('heroic-intervention'), fray: price('heroic-intervention', asked, 2) };
      return {
        body: (
          <>
            {head('Heroic Intervention?', 'One of your units may charge the unit that just charged')}
            {units()}
            {ways.length > 1 && <div className="chip-picks">{ways.slice(1).map((how) => <button key={how} type="button" className="chip-pick" onClick={() => go(how)}>{names[how]}, {cost[how]}</button>)}</div>}
          </>
        ),
        back: decline,
        main: { label: ways[0] ? names[ways[0]] : 'Charge', note: !asked ? 'Pick a unit' : ways[0] ? `${asked.name}, ${cost[ways[0]]}` : 'No target in reach', disabled: !ways[0], onClick: () => go(ways[0]) },
      };
    }
    case 'smokescreen': return one('Smokescreen?', 'One SMOKE unit gets cover and Stealth (-1 to be hit) this phase', 'Use', `, ${price('smokescreen')}`, (u) => act((st) => {
      const gu = unitById(st, u.id);
      spendStratagem(st, p, 'smokescreen', gu);
      gu.buffs.push({ kind: 'smoke', until: 'phase', label: 'Smokescreen' });
      questionUsed(st);
    }));
    case 'counteroffensive': return one('Counteroffensive?', 'One of your units fights next', 'Use', `, ${price('counteroffensive')}`, (u) => act((st) => useCounteroffensive(st, unitById(st, u.id))), { label: 'Decline', onClick: () => act((st) => closeWindow(st)) });
    case 'pickUnit': return one(w.label, 'Tap a tile, or the unit on the map', 'Choose', '', (u) => act((st) => resolvePickUnit(st, u.id)), { label: 'Skip', onClick: () => act((st) => resolvePickUnit(st, null)) });
    case 'abilityMove': {
      if (mode?.k === 'move') return extraMovePanel(g);
      return {
        body: (
          <>
            {head(w.label, 'Tap a unit to move it')}
            <div className="unit-strip">
              {w.offers.map((o) => unitTile(U(o.unitId), () => {
                const res = act((st) => { const err = acceptOffer(st, o.unitId, o.key); return { err, kind: unitById(st, o.unitId).extraMove?.kind ?? 'extra' }; });
                if (res.err) { flash(res.err); return; }
                setSel(o.unitId);
                setMode({ k: 'move', unitId: o.unitId, kind: res.kind, fly: false }, startPaths(U(o.unitId)));
              }))}
            </div>
          </>
        ),
        main: { label: 'Done', note: `${w.offers.length} can still move`, quiet: true, onClick: () => { act((st) => closeOffers(st)); setMode(null); } },
      };
    }
    case 'blessings': return {
      body: (
        <BlessingsPanel title={w.extra?.label ?? 'Blessings of Khorne'} dice={w.dice} picks={w.picks} rerolls={w.rerolls ?? 0} rerollFrom={w.rerollFrom}
          onReroll={(idx) => say(act((st) => rerollBlessings(st, idx)))}
          onPick={(pk) => act((st) => { if (st.window?.kind === 'blessings') applyPick(st, st.window.player, pk, st.window.extra); })} />
      ),
      back: { label: 'None', onClick: () => act((st) => { if (st.window?.kind === 'blessings') applyPick(st, st.window.player, null, st.window.extra); }) },
    };
    case 'pledge': {
      const n = pick === null ? botPledge(s, p) : Number(pick);
      return {
        body: (
          <>
            {head('Pledges to the Dark Prince', `Up to ${w.max}`)}
            <div className="chip-picks">{Array.from({ length: w.max + 1 }, (_, i) => <button key={i} type="button" className={`chip-pick ${i === n ? 'on' : ''}`} aria-pressed={i === n} onClick={() => setPick(String(i))}>{i}</button>)}</div>
          </>
        ),
        main: { label: 'Pledge', note: n === 1 ? '1 pledge' : `${n} pledges`, onClick: () => { setPick(null); act((st) => setPledge(st, p, n)); } },
      };
    }
    case 'conqueror': {
      const id = pick ?? botConqueror(s, p);
      return {
        body: (
          <>
            {head('Strategic Conqueror', 'Friendly T’AU EMPIRE models in range of the objective have +1 Objective Control while the bearer is on the battlefield')}
            <div className="chip-picks">{s.objectives.map((o, i) => <button key={o.id} type="button" className={`chip-pick ${o.id === id ? 'on' : ''}`} aria-pressed={o.id === id} onClick={() => setPick(o.id)}>Objective {i + 1}{o.type === 'home' ? ', home' : ''}</button>)}</div>
          </>
        ),
        main: { label: 'Choose', note: id ? `Objective ${s.objectives.findIndex((o) => o.id === id) + 1}` : 'Pick an objective', disabled: !id, onClick: () => { setPick(null); act((st) => setConqueror(st, p, id!)); } },
      };
    }
    case 'roleChoice': return {
      body: (
        <>
          {head('You won the roll-off', 'Choose your role')}
          <div className="form-list">
            {row('att', 'Attacker', 'Sets up second, redeploys first', pick === 'att', () => setPick('att'))}
            {row('def', 'Defender', 'Sets up first', pick === 'def', () => setPick('def'))}
          </div>
        </>
      ),
      main: { label: pick === 'def' ? 'Be the Defender' : pick === 'att' ? 'Be the Attacker' : 'Choose', disabled: !pick, onClick: () => { setPick(null); act((st) => answerRoleChoice(st, pick === 'att')); } },
    };
    case 'discardCards': return {
      tall: true,
      body: (
        <>
          {head('Discard Secondary cards?', 'New ones are drawn next turn')}
          <div className="form-list">
            {s.players[p].secActive.map((id) => {
              const d = secondaryById(id), on = discardPick.includes(id);
              return row(id, d.name, <>{secondaryDead(s, p, id) && <span className="err">Cannot score any more. </span>}{d.when}. <Em text={d.text} /></>, on, () => setDiscardPick((x) => (on ? x.filter((y) => y !== id) : [...x, id])));
            })}
          </div>
        </>
      ),
      main: { label: discardPick.length ? `Discard ${discardPick.length}` : 'Keep all', note: discardPick.length ? '+1 CP' : undefined, onClick: () => { say(act((st) => answerDiscard(st, discardPick))); setDiscardPick([]); } },
    };
    case 'cpAsk': {
      const why = canUseStratagem(s, p, w.stratId, w.unitId ? U(w.unitId) : undefined, w.cp);
      return {
        body: head(`${w.name}?`, w.label), back: { label: 'Decline', onClick: () => act((st) => answerCpAsk(st, false)) },
        main: { label: 'Use', note: why ?? `${w.cp} CP`, disabled: !!why, onClick: () => say(act((st) => answerCpAsk(st, true))) },
      };
    }
    case 'crTest': {
      const why = canUseStratagem(s, p, 'command-reroll');
      const can = !why && !w.rerolled;
      return {
        body: (
          <>
            {head(w.label, can ? 'This roll went badly. Tap a die to re-roll it, 1 CP' : w.rerolled ? 'Command Re-roll used' : `No Command Re-roll: ${why}`)}
            <div className="dice">{w.dice.map((v, i) => <DieTile key={i} v={v} was={w.rerolled ? v : undefined} onTap={can ? () => say(act((st) => crTestReroll(st, i))) : undefined} />)}</div>
          </>
        ),
        main: { label: 'Carry on', onClick: () => act((st) => crTestDone(st)) },
      };
    }
    case 'stratReaction': {
      if (mode?.k === 'move') return extraMovePanel(g); // a move an ability gave
      const P = s.players[p];
      const acts = w.acts && askedAbilities(g, p, w.acts);
      const offers = w.offers.flatMap((o) => P.detachments.flatMap((d) => d.stratagems.filter((st) => st.id === o.stratId).map((st) => ({ ...o, st, rule: stratRuleFor(s, p, st) }))).slice(0, 1));
      const open = offers.find((o) => o.stratId === pick) ?? offers[0];
      if (!open) return { body: <>{head(w.label, w.acts?.length === 1 ? 'You can use this ability' : 'You can use these abilities')}{acts}</>, main: { label: 'Carry on', quiet: true, onClick: () => act((st) => answerReaction(st, null)) } };
      const next = nextTime === 'ask' ? undefined : { stratId: open.stratId, how: nextTime };
      const reply = (stratId: string | null, unitId?: string, use?: Use) => (answerMid
        ? answerMid({ key: midKey(w.on, w.ctx), stratId, unitId, use, next })
        : act((st) => { if (next) setAsking(st, p, next.stratId, next.how); answerReaction(st, stratId, unitId, use); }));
      return {
        body: (
          <>
            {acts}
            {offers.length === 1 ? head(`${stratName(open.st)}?`, `${w.label}. ${cardSummary(open.st)}`) : head('Use a Stratagem?', `${w.label}, ${P.cp} CP left`)}
            {offers.length > 1 && <div className="form-list strat-list">{offers.map((o) => row(o.stratId, stratName(o.st), cardSummary(o.st), o === open, () => setPick(o.stratId), <span className="form-pts">{o.st.cp} CP</span>))}</div>}
            <StratUse key={open.stratId} s={s} p={p} st={open.st} rule={open.rule} ctx={w.ctx} units={open.units.map(U)} onMark={markStrat} mapPick={mapPick}
              onUse={(unitId, use) => { reply(open.stratId, unitId, use); setPick(null); flash(`Used ${stratName(open.st)}`); }} />
            <NextTimePick value={nextTime} onPick={setNextTime} />
          </>
        ),
        back: { label: 'Decline', onClick: () => reply(null) },
      };
    }
  }
  return {};
}
