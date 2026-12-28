import type { ReactNode } from 'react';
import { cardText, secondaryById } from '../../../engine/config';
import { hazardDone, rerollHazardDie } from '../../../engine/attack';
import { answerCards, answerRoleChoice, closeWindow, declareCharge, hasDeepStrike, heroicModes, homes, questionUsed, useCounteroffensive, useSmokescreen } from '../../../engine/game';
import { room, secondaryDead, secondaryGoal } from '../../../engine/secondaries';
import { canGainCp, canUseStratagem, midKey, spendStratagem, stratCost, unitById } from '../../../engine/state';
import type { UnitState } from '../../../engine/types';
import { applyPick, rerollBlessings } from '../../../factions/blessings';
import { answerCpAsk } from '../../../factions/cult';
import { botPledge, setPledge } from '../../../factions/emperorsChildren';
import { acceptOffer, closeOffers } from '../../../rules-engine/activations';
import { unitFlags } from '../../../rules-engine/effects';
import { cardSummary } from '../../../rules-engine/stratagemCard';
import { answerReaction, setAsking, stratRuleFor, type StratUse as Use } from '../../../rules-engine/stratagems';
import { BlessingsPanel } from '../../Blessings';
import { Em } from '../../Em';
import { stratName } from '../../RuleTable';
import { NextTimePick, StratUse } from '../../StratUse';
import type { Dock } from '../dock';
import { startPaths } from '../shared';
import type { Battle } from '../useBattle';
import { askedAbilities } from './abilities';
import { chargePanel } from './chargePanel';
import { extraMovePanel } from './extraMovePanel';
import { DieTile, head } from './parts';
import { pickPanel } from './pickPanel';
import { placePanel } from './placePanel';
import { shootPanel } from './shootPanel';
import { CORE, cardIcon, stratIcon } from '../../icons/choose';
import type { IconName } from '../../icons/Icon';
import { Chip, Row } from '../../kit';

/** A question the game asks: what can be picked (rows, or units also ringed on the map), No on the left, the answer as the main button. */
export function windowPanel(g: Battle): Dock {
  const { s, act, cardPick, setCardPick, setSel, mode, setMode, flash, U, askUnits, pick, setPick, unitTile, markStrat, mapPick, answerMid, nextTime, setNextTime } = g;
  const w = s.window!;
  const p = w.player;
  const asked = askUnits.find((u) => u.id === pick) ?? (askUnits.length === 1 ? askUnits[0] : undefined);
  const price = (id: string, u = asked, cost?: number) => `${stratCost(s, id, u, cost)} CP`;
  const decline = { label: 'Decline', onClick: () => { act((st) => closeWindow(st)); setMode(null); } };
  const say = (e: string | null | void) => { if (e) flash(e); };
  const units = (tap: (u: UnitState) => void = (u) => setPick(u.id)) => <div className="unit-strip">{askUnits.map((u) => unitTile(u, () => tap(u), undefined, u === asked))}</div>;
  /** pick a unit, then the button; `go` acts on the unit picked */
  const one = (icon: IconName, title: string, sub: string, label: string, cost: string, go: (u: UnitState) => void, back = decline): Dock => ({
    body: <>{head(title, sub, { icon })}{units()}</>,
    back,
    main: { label, note: asked ? `${asked.name}${cost}` : 'Pick a unit', disabled: !asked, onClick: () => { setPick(null); go(asked!); } },
  });

  switch (w.kind) {
    case 'fireOverwatch': {
      if (mode?.k === 'shoot' && mode.overwatch) return shootPanel(g);
      const on = asked ? unitFlags(s, asked).overwatchHitOn : 6;
      const aim = (u: UnitState) => { setSel(u.id); setMode({ k: 'shoot', unitId: u.id, smode: 'snap', target: null, useCQ: false, profile: {}, overwatch: true }); };
      return {
        body: <>{head('Fire Overwatch?', `${price('fire-overwatch')}: one unit shoots, ${on < 6 ? `a ${on}+ hits` : 'only a 6 hits'}`, { icon: CORE['fire-overwatch'] })}{units(aim)}</>, back: decline,
        main: { label: 'Aim', note: asked?.name ?? 'Pick a unit', disabled: !asked, onClick: () => aim(asked!) },
      };
    }
    case 'rapidIngress': {
      if (mode?.k === 'place') return placePanel(g);
      const free = askUnits.every((u) => unitFlags(s, u).oppMoveIngress), home = asked && !unitFlags(s, asked).oppMoveIngress && homes(s, asked)[0];
      const cost = home ? `${price('rapid-ingress')}, or ${stratCost(s, 'rapid-ingress', asked, 0)} at ${home.by === asked ? 'its' : 'the'} ${home.name}` : asked && `${asked.name}${unitFlags(s, asked).oppMoveIngress ? '' : `, ${price('rapid-ingress')}`}`;
      const land = (u: UnitState) => { setSel(u.id); setMode({ k: 'place', unitId: u.id, how: hasDeepStrike(s, u) ? 'deepStrike' : 'ingress', rapid: unitFlags(s, u).oppMoveIngress ? 'free' : true }); };
      return {
        body: <>{head('Rapid Ingress?', free ? 'These units may arrive from Reserves now' : `${price('rapid-ingress')}: one unit arrives from Reserves now`, { icon: CORE['rapid-ingress'] })}{units(land)}</>, back: decline,
        main: { label: 'Set up', note: cost ?? 'Pick a unit', disabled: !asked, onClick: () => land(asked!) },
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
            {head('Heroic Intervention?', <>{cost.leap}: charge a unit that charged this phase{ways.includes('fray') && `. ${cost.fray}: any other enemy within 6", and the roll counts as 6 at most`}</>, { icon: CORE['heroic-intervention'] })}
            {units()}
            {ways.length > 1 && <div className="chips">{ways.slice(1).map((how) => <Chip key={how} onClick={() => go(how)}>{names[how]}, {cost[how]}</Chip>)}</div>}
          </>
        ),
        back: decline,
        main: { label: ways[0] ? names[ways[0]] : 'Charge', note: !asked ? 'Pick a unit' : ways[0] ? `${asked.name}, ${cost[ways[0]]}` : 'No target in reach', disabled: !ways[0], onClick: () => go(ways[0]) },
      };
    }
    case 'smokescreen': return one(CORE.smokescreen, 'Smokescreen?', 'One SMOKE unit, and what stands behind it, has cover this phase', 'Use', `, ${price('smokescreen')}`, (u) => act((st) => {
      useSmokescreen(st, unitById(st, u.id));
      questionUsed(st);
    }));
    case 'counteroffensive': return one(CORE.counteroffensive, 'Counteroffensive?', 'One of your units fights next', 'Use', `, ${price('counteroffensive')}`, (u) => act((st) => useCounteroffensive(st, unitById(st, u.id))), { label: 'Decline', onClick: () => act((st) => closeWindow(st)) });
    case 'pick': return pickPanel(g, w);
    case 'abilityMove': {
      if (mode?.k === 'move') return extraMovePanel(g);
      return {
        body: (
          <>
            {head(w.label, 'Tap a unit to move it', { icon: 'movement' })}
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
            {head('Pledges to the Dark Prince', `Up to ${w.max}`, { icon: 'chaos' })}
            <div className="chips">{Array.from({ length: w.max + 1 }, (_, i) => <Chip key={i} on={i === n} onClick={() => setPick(String(i))}>{i}</Chip>)}</div>
          </>
        ),
        main: { label: 'Pledge', note: n === 1 ? '1 pledge' : `${n} pledges`, onClick: () => { setPick(null); act((st) => setPledge(st, p, n)); } },
      };
    }
    case 'roleChoice': return {
      body: (
        <>
          {head('You won the roll-off', 'Choose your role', { icon: 'dice' })}
          <div className="list" role="radiogroup" aria-label="Your role">
            <Row radio title="Attacker" sub="Sets up second, redeploys first" on={pick !== 'def'} onClick={() => setPick('att')} />
            <Row radio title="Defender" sub="Sets up first" on={pick === 'def'} onClick={() => setPick('def')} />
          </div>
        </>
      ),
      main: { label: pick === 'def' ? 'Be the Defender' : 'Be the Attacker', onClick: () => { setPick(null); act((st) => answerRoleChoice(st, pick !== 'def')); } },
    };
    case 'discardCards': {
      const now = cardPick ?? { keep: [], drop: s.players[p].secActive.filter((id) => secondaryDead(s, p, id)) };
      const pays = w.score.filter((c) => !now.keep.includes(c.id)), sum = Math.min(room(s, p), pays.reduce((n, c) => n + c.vp, 0));
      const rest = s.active === p && canGainCp(s, p) ? s.players[p].secActive.filter((id) => !pays.some((c) => c.id === id)) : [];
      const out = now.drop.filter((id) => rest.includes(id));
      const row = (id: string, list: 'keep' | 'drop', on: boolean, sub: ReactNode, side?: string) => (
        <Row key={id} icon={cardIcon(id)} title={secondaryById(id).name} sub={sub} side={side} on={on}
          onClick={() => setCardPick({ ...now, [list]: now[list].includes(id) ? now[list].filter((y) => y !== id) : [...now[list], id] })} />
      );
      return {
        tall: true,
        body: (
          <>
            {w.score.length > 0 && head('Score these cards now?', 'A card you do not score stays in play and may give more later', { icon: 'mission' })}
            {w.score.length > 0 && <div className="list">{w.score.map((c) => row(c.id, 'keep', pays.includes(c), <Em text={cardText(secondaryById(c.id), 'tactical')} />, `${c.vp} VP`))}</div>}
            {rest.length > 0 && head('Discard cards for 1 CP?', 'The others stay in play', { icon: w.score.length ? undefined : 'mission' })}
            {rest.length > 0 && <div className="list">{rest.map((id) => row(id, 'drop', out.includes(id), secondaryDead(s, p, id) ? <span className="err">Cannot score any more</span> : secondaryGoal(s, p, id).todo))}</div>}
          </>
        ),
        main: {
          label: pays.length ? `Score ${sum} VP` : out.length ? `Discard ${out.length}` : 'Keep all',
          note: out.length ? (pays.length ? `Discard ${out.length}, +1 CP` : '+1 CP') : undefined,
          onClick: () => { say(act((st) => answerCards(st, pays.map((c) => c.id), out))); setCardPick(null); },
        },
      };
    }
    case 'cpAsk': {
      const why = canUseStratagem(s, p, w.stratId, w.unitId ? U(w.unitId) : undefined, w.cp);
      return {
        body: head(`${w.name}?`, w.label, { icon: stratIcon({ id: w.stratId, text: '' }) }), back: { label: 'Decline', onClick: () => act((st) => answerCpAsk(st, false)) },
        main: { label: 'Use', note: why ?? `${w.cp} CP`, disabled: !!why, onClick: () => say(act((st) => answerCpAsk(st, true))) },
      };
    }
    case 'crTest': {
      const why = canUseStratagem(s, p, 'command-reroll', unitById(s, w.unitId)), can = !why && !w.rerolled;
      return {
        body: (
          <>
            {head(w.label, can ? 'This roll went badly. Tap a die to re-roll it, 1 CP' : w.rerolled ? 'Command Re-roll used' : `No Command Re-roll: ${why}`, { icon: 'dice' })}
            <div className="dice">{w.dice.map((v, i) => <DieTile key={i} v={v} was={w.rerolled ? v : undefined} onTap={can ? () => say(act((st) => rerollHazardDie(st, i))) : undefined} />)}</div>
          </>
        ),
        main: { label: 'Carry on', onClick: () => act((st) => hazardDone(st)) },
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
            {offers.length === 1 ? head(`${stratName(open.st)}?`, `${w.label}. ${cardSummary(open.st)}`, { icon: stratIcon(open.st) }) : head('Use a Stratagem?', `${w.label}, ${P.cp} CP left`)}
            {offers.length > 1 && <div className="list strat-list">{offers.map((o) => <Row key={o.stratId} icon={stratIcon(o.st)} title={stratName(o.st)} sub={cardSummary(o.st)} side={`${o.st.cp} CP`} on={o === open} onClick={() => setPick(o.stratId)} />)}</div>}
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
