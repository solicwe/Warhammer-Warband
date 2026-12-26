import type { ReactNode } from 'react';
import { callWaaagh, hasArmyRule, markRuleName, rerollBattleShock, rollBattleShock, setOathTarget } from '../../../engine/game';
import { beaconCandidates, guardOptions, objLocationDesc, setBeacon, setGuard, setTemptingTarget, temptingTargetCandidates } from '../../../engine/secondaries';
import { boardUnits, canUseStratagem, onBoard, other, strength } from '../../../engine/state';
import type { PlayerId, UnitState } from '../../../engine/types';
import { canDesignateDeathstrike, hasDeathstrikeMissile } from '../../../factions/deathstrike';
import { canOfficerTarget, currentOrders, issueOrder, officerAllowedOrders, officersOf, ORDER_TEXT, ordersRemaining } from '../../../factions/orders';
import { abilityChoices, pickAbilities, shockNeeds } from '../../../rules-engine/activations';
import { detChoices, detSummary, pickDetChoice } from '../../../rules-engine/detachments';
import type { Dock } from '../dock';
import { PRESSED } from '../shared';
import type { Battle } from '../useBattle';
import { armyAbilities, readyActs } from './abilities';
import { head } from './parts';
import { pickedRows } from './pickPanel';
import { CORE, cardIcon, ruleIcon } from '../../icons/choose';
import type { IconName } from '../../icons/Icon';
import { Ask, Chip, Row } from '../../kit';

/** `todo`: still open. `must`: free to make and lost when the phase ends, so ending the phase asks once more. */
interface Decision { key: string; icon: IconName; title: string; now: ReactNode; todo?: boolean; must?: boolean; body: ReactNode }

/** Everything the player may decide in this Command phase, most important first. */
function decisions(g: Battle, p: PlayerId): Decision[] {
  const { s, act, setSel, setMode, flash, unitTile, detPick, setDetPick, orderOfficerId, setOrderOfficerId, orderTargetId, setOrderTargetId } = g;
  const P = s.players[p];
  const mine = boardUnits(s, p), foes = boardUnits(s, other(p));
  const say = (e: string | null | void) => { if (e) flash(e); };
  const tiles = (us: UnitState[], picked: string | null | undefined, tap: (u: UnitState) => void) => <div className="unit-strip">{us.map((u) => unitTile(u, () => tap(u), undefined, u.id === picked))}</div>;
  const nameOf = (id?: string | null) => s.units.find((u) => u.id === id)?.name;
  const out: Decision[] = [];

  // detachment and army rules with a pick (Combat Doctrines...): the row stays after the pick, with the pick in it
  for (const c of detChoices(s, p).filter((x) => x.open || x.state.active.length)) {
    const need = c.choice.pick ?? 1;
    const pick = (ids: string[]) => { const e = act((st) => pickDetChoice(st, p, c.rule, ids)); if (e) flash(e); else setDetPick([]); };
    const on = (id: string) => detPick.includes(id) || c.state.active.includes(id);
    const byHand = detSummary(s, p).find((d) => d.name === c.rule)?.manual;
    const uses = c.choice.uses === 'eachOnce' ? 'each once per battle' : c.choice.uses === 'limit' ? `${(c.choice.limit ?? 1) - c.state.count} uses left` : need > 1 ? `pick ${need}` : '';
    out.push({
      key: c.rule, icon: 'plan', title: c.choice.name, todo: c.open, must: c.open && c.choice.uses === 'free' && c.choice.when !== 'tithe',
      now: c.options.filter(({ o }) => c.state.active.includes(o.id)).map(({ o }) => o.name).join(', ') || `Not picked${uses ? `, ${uses}` : ''}`,
      body: (
        <>
          <div className="list">
            {c.options.map(({ o, why }) => (
              <Row key={o.id} title={o.name} sub={why ?? o.text} on={on(o.id)} disabled={!!why || !c.open}
                onClick={() => (need === 1 ? pick([o.id]) : setDetPick((cur) => (cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id].slice(-need))))} />
            ))}
          </div>
          {need > 1 && c.open && <div className="chips"><Chip disabled={detPick.length !== need} onClick={() => pick(detPick)}>Confirm {detPick.length} of {need}</Chip></div>}
          {byHand && <div className="hint">By hand: {byHand}</div>}
        </>
      ),
    });
  }

  const mark = markRuleName(s, p);
  if (mark && foes.length) out.push({
    key: 'mark', icon: 'aim', title: mark, todo: !P.oathTarget, must: !P.oathTarget,
    now: P.oathTarget ? nameOf(P.oathTarget) : 'Pick an enemy: attacks against it re-roll the Hit roll',
    body: tiles(foes, P.oathTarget, (e) => { act((st) => setOathTarget(st, p, e.id)); setSel(null); }),
  });
  if (hasArmyRule(s, p, 'Waaagh!') && (!P.waaaghUsed || P.riledUntilTurn >= s.turn)) out.push({
    key: 'waaagh', icon: 'waaagh', title: 'WAAAGH!', now: P.riledUntilTurn >= s.turn ? 'Active until the end of the next turn' : 'Ready, once per battle',
    body: (
      <>
        <div className="hint">Until the end of the next turn your Orks have a 5+ invulnerable save and [ASSAULT] on ranged weapons, and can charge after advancing.</div>
        {!P.waaaghUsed && <div className="chips"><Chip onClick={() => act((st) => callWaaagh(st, p))}>Call the WAAAGH!</Chip></div>}
      </>
    ),
  });

  const officers = hasArmyRule(s, p, 'Voice of Command') ? officersOf(s, p) : [];
  if (officers.length) {
    const reach = (o: UnitState) => mine.filter((t) => canOfficerTarget(o, t, s));
    const left = officers.filter((o) => reach(o).length).reduce((a, o) => a + ordersRemaining(s, o), 0);
    const officer = officers.find((o) => o.id === orderOfficerId) ?? officers.find((o) => ordersRemaining(s, o) > 0) ?? officers[0];
    const targets = ordersRemaining(s, officer) > 0 ? reach(officer) : [];
    const target = targets.find((t) => t.id === orderTargetId);
    out.push({
      key: 'orders', icon: 'order', title: 'Orders', todo: left > 0, must: left > 0,
      now: left ? `${left} left to give` : 'All given',
      body: (
        <>
          <div className="unit-strip">{officers.map((o) => unitTile(o, () => { setOrderOfficerId(o.id); setOrderTargetId(null); }, `${ordersRemaining(s, o)} left`, o === officer))}</div>
          {targets.length > 0 && <div className="hint">Who takes the order of {officer.name}?</div>}
          {targets.length > 0 && <div className="unit-strip">{targets.map((t) => unitTile(t, () => setOrderTargetId(t.id), currentOrders(t).join(', ') || undefined, t === target))}</div>}
          {target && (
            <div className="list">
              {officerAllowedOrders(officer, s).map((ord) => (
                <Row key={ord} title={ord} sub={ORDER_TEXT[ord]} on={currentOrders(target).includes(ord)} onClick={() => { say(act((st) => issueOrder(st, officer.id, target.id, ord))); setOrderTargetId(null); }} />
              ))}
            </div>
          )}
        </>
      ),
    });
  }

  if (P.secActive.includes('a-tempting-target')) {
    const spots = temptingTargetCandidates(s, p), at = spots.find(({ obj }) => obj.id === P.sec.temptingTarget);
    out.push({
      key: 'tempting', icon: cardIcon('a-tempting-target'), title: 'A Tempting Target', todo: !at, must: !at && spots.length > 0,
      now: at ? `Objective ${at.index + 1} (${objLocationDesc(s, at.obj)})` : 'Pick the objective: 5 VP if you control it',
      body: <div className="chips">{spots.map(({ obj, index }) => <Chip key={obj.id} on={obj === at?.obj} onClick={() => say(act((st) => setTemptingTarget(st, p, obj.id)))}>Objective {index + 1} ({objLocationDesc(s, obj)})</Chip>)}</div>,
    });
  }
  const beacons = beaconCandidates(s, p);
  if (beacons.length) out.push({
    key: 'beacon', icon: cardIcon('beacon'), title: 'Beacon', todo: !P.sec.beacon, must: !P.sec.beacon,
    now: nameOf(P.sec.beacon) ?? 'Pick a unit: 3 VP outside your deployment zone, 5 VP outside your territory',
    body: tiles(beacons, P.sec.beacon, (u) => say(act((st) => setBeacon(st, p, u.id)))),
  });
  const posts = guardOptions(s, p).filter((o) => o.candidates.length || o.guardUnitId);
  if (posts.length) {
    const open = posts.filter((o) => !o.guardUnitId).length;
    out.push({
      key: 'guard', icon: cardIcon('burden-of-trust'), title: 'Burden of Trust', todo: open > 0, must: open > 0,
      now: open ? `${open} ${open === 1 ? 'objective has' : 'objectives have'} no guard, 2 VP each` : `${posts.length} guarded`,
      body: posts.map((o) => (
        <div key={o.objId}>
          <div className="hint">{o.objName}</div>
          {tiles(o.candidates, o.guardUnitId, (u) => say(act((st) => setGuard(st, p, o.objId, o.guardUnitId === u.id ? null : u.id))))}
        </div>
      )),
    });
  }

  for (const c of abilityChoices(s, p).filter((x) => onBoard(x.unit))) out.push({
    key: c.unit.id + c.name, icon: ruleIcon(c.unit.abilities.find((a) => a.name === c.name)?.text ?? ''), title: c.name, todo: !c.unit.abilityPicks, now: `${c.unit.name}: ${c.on.join(', ') || `pick ${c.pick}`}`,
    body: (
      <div className="list">
        {c.options.map((o) => (
          <Row key={o} title={o} sub={c.unit.abilities.find((a) => a.name === o)?.text} on={c.on.includes(o)}
            onClick={() => act((st) => pickAbilities(st, c.unit.id, c.on.includes(o) ? c.on.filter((x) => x !== o) : [...c.on, o].slice(-c.pick)))} />
        ))}
      </div>
    ),
  });
  for (const u of mine.filter(hasDeathstrikeMissile)) out.push({
    key: `ds${u.id}`, icon: 'missile', title: 'Deathstrike target marker', todo: !u.dsMarker && canDesignateDeathstrike(s, u),
    now: u.dsMarker ? `At ${u.dsMarker.x.toFixed(1)}", ${u.dsMarker.y.toFixed(1)}"` : 'Not placed',
    body: <div className="chips"><Chip disabled={!canDesignateDeathstrike(s, u)} onClick={() => setMode({ k: 'deathstrike-target', unitId: u.id })}>{u.dsMarker ? 'Move it' : 'Place it on the map'}</Chip></div>,
  });
  return out;
}

/** Battle-shock tests: what each unit needs, then how it went. */
function shockRows(g: Battle) {
  const { s, act, flash, U } = g;
  return (
    <div className="list">
      {s.shockTests.map((t) => {
        const u = U(t.unitId), need = shockNeeds(s, u, t.mod), needs = `needs ${need.ld}+ on ${need.n}D6${need.by}`, half = strength(u);
        const why = u.battleShocked ? 'Battle-shocked' : half === 'belowHalf' ? 'Below Half-strength' : half === 'half' ? 'Half-strength' : 'An enemy rule asks for it';
        return (
          <div key={t.unitId} className="row-split">
            <Row spot={u.id} title={u.name}
              sub={t.passed === null ? `${why}, ${needs}` : t.auto ? 'Passed without a roll' : t.passed ? `Rolled ${t.result}, ${needs}: passed` : <span className="err">Rolled {t.result}, {needs}: Battle-shocked</span>} />
            {t.passed === null && !canUseStratagem(s, u.owner, 'insane-bravery', u) && <Chip icon={CORE['insane-bravery']} onClick={() => act((st) => rollBattleShock(st, u.id, true))}>Insane Bravery, 1 CP</Chip>}
            {t.passed === false && !t.auto && !t.rerolled && !canUseStratagem(s, u.owner, 'command-reroll') && <Chip icon="dice" onClick={() => { const e = act((st) => rerollBattleShock(st, u.id)); if (e) flash(e); }}>Re-roll, 1 CP</Chip>}
          </div>
        );
      })}
    </div>
  );
}

export function commandPanel(g: Battle): Dock {
  const { s, act, selUnit, mode, setMode, unitCard, endAction } = g;
  if (mode?.k === 'deathstrike-target') return {
    body: head('Deathstrike marker', 'Tap the battlefield: the warhead hits every unit within 6" of the marker', { icon: 'missile' }),
    back: { label: 'Cancel', onClick: () => setMode(null) },
  };
  const pending = s.shockTests.filter((t) => t.passed === null);
  const list = decisions(g, s.active), first = list.find((d) => d.todo);
  const must = list.filter((d) => d.must), left = list.filter((d) => d.todo).length;
  return {
    tall: true,
    body: (
      <>
        {selUnit ? unitCard(selUnit) : head('Command phase', `Both players gained 1 CP, you have ${s.players[s.active].cp}`)}
        {s.shockTests.length > 0 && shockRows(g)}
        {pickedRows(s)}
        {list.map((d) => <Ask key={d.key} icon={d.icon} title={d.title} now={d.now} open={!pending.length && d === first}>{d.body}</Ask>)}
        {armyAbilities(g, readyActs(g, PRESSED.command))}
      </>
    ),
    // tests still to roll: one tap rolls them all (Insane Bravery stays a button on each row)
    main: pending.length
      ? { label: 'Roll Battle-shock', note: `${pending.length} ${pending.length === 1 ? 'unit' : 'units'}`, onClick: () => act((st) => { for (const t of pending) rollBattleShock(st, t.unitId); }) }
      : endAction('To Movement', { acts: PRESSED.command, idle: must.length > 0, why: `Not decided yet: ${must.map((d) => d.title).join(', ')}`, left, note: left ? `${left} ${left === 1 ? 'choice' : 'choices'} open` : undefined }),
  };
}
