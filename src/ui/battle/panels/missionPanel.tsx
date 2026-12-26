// The mission: both totals, the Primary and every Secondary card as one row each with what it is worth now or what is
// left to do. A row opens to its rule and to anything the card asks a player to pick.
import { deploymentById, dispositionById, MISSIONS, primaryById, secondaryById, type DispositionId } from '../../../engine/config';
import { chooseFixedSecondaries, claimSecondary, swapSecondary } from '../../../engine/game';
import { ruleActive, ruleValue } from '../../../engine/missions';
import {
  beaconCandidates, guardOptions, objLocationDesc, secondaryDead, secondaryGoal, secondaryPreview, setBeacon, setGuard, setTemptingTarget, temptingTargetCandidates,
} from '../../../engine/secondaries';
import { lastRound, other } from '../../../engine/state';
import type { PlayerId } from '../../../engine/types';
import { Em } from '../../Em';
import { armyResources } from '../../Hud';
import { scoreLine } from '../../RollOverlay';
import { UnitTile } from '../../UnitTile';
import type { Dock } from '../dock';
import { pName } from '../shared';
import type { Battle } from '../useBattle';
import { head } from './parts';
import { cardIcon } from '../../icons/choose';
import type { IconName } from '../../icons/Icon';
import { Ask, Chip, Row, Seg, Toggle } from '../../kit';

const WHEN: Record<string, string> = { endOfYourTurn: 'End of your turn', endOfYourCommandPhase: 'End of your Command phase', endOfBattle: 'End of the battle', endOfAnyTurn: 'End of every turn' };

export function missionPanel(g: Battle): Dock {
  const { s, act, bots, me, cardSide, setCardSide, setShowCards, showGoals, setShowGoals, flash, U } = g;
  const p = cardSide ?? me, P = s.players[p], mine = !bots.includes(p), last = lastRound(s);
  const prim = primaryById(P.primaryId), action = prim.action ? MISSIONS.actions[prim.action] : undefined;
  const say = (e: string | null | void) => { if (e) flash(e); };
  const chip = (key: string | number, label: string, on: boolean | undefined, onClick: () => void, icon?: IconName) => <Chip key={key} icon={icon} on={on} onClick={onClick}>{label}</Chip>;

  const started = s.phase !== 'deploy' && s.phase !== 'scouts';
  const worth = started ? prim.scoring.filter((r) => Object.keys(WHEN).some((t) => ruleActive(r, s.round, t, last))).reduce((a, r) => a + ruleValue(s, p, r), 0) : 0;
  const M = P.mission;
  const marks = [
    M?.trapped?.length && `${M.trapped.length} trapped`, M?.decoyed?.length && `${M.decoyed.length} decoyed`, M?.consecrated?.length && `${M.consecrated.length} consecrated`, M?.triangulated?.length && `${M.triangulated.length} triangulated`,
    M?.condemned?.length && `condemned: ${M.condemned.map((id) => U(id).name).join(', ')}`, s.markers?.some((m) => m.owner === p) && `${s.markers.filter((m) => m.owner === p).length} operation markers`,
  ].filter(Boolean).join(', ');

  /** What the card makes a player choose: the Beacon unit, the guards, the Tempting Target. */
  const picks = (id: string) => {
    if (id === 'beacon') return (
      <>
        <p className="stat-line">Beacon: {P.sec.beacon ? U(P.sec.beacon).name : 'pick a unit'}</p>
        {mine && <div className="unit-strip">{beaconCandidates(s, p, true).map((u) => <UnitTile key={u.id} u={u} on={P.sec.beacon === u.id} onClick={() => say(act((x) => setBeacon(x, p, u.id, true)))} />)}</div>}
      </>
    );
    if (id === 'burden-of-trust') return guardOptions(s, p).map((o) => (
      <div key={o.objId} className="stack">
        <p className="stat-line">{o.objName}: {o.guardUnitId ? U(o.guardUnitId).name : o.candidates.length ? 'nobody guards it' : 'no unit of yours in range'}</p>
        {mine && o.candidates.length > 0 && <div className="unit-strip">{o.candidates.map((u) => <UnitTile key={u.id} u={u} on={o.guardUnitId === u.id} onClick={() => say(act((x) => setGuard(x, p, o.objId, o.guardUnitId === u.id ? null : u.id)))} />)}</div>}
      </div>
    ));
    if (id === 'a-tempting-target') return (
      <div className="chips">
        {temptingTargetCandidates(s, p).filter(({ obj }) => mine || obj.id === P.sec.temptingTarget)
          .map(({ obj, index }) => chip(obj.id, `Objective ${index + 1}, ${objLocationDesc(s, obj)}`, obj.id === P.sec.temptingTarget, () => mine && say(act((x) => setTemptingTarget(x, p, obj.id)))))}
      </div>
    );
    const done = id === 'cleanse' ? P.sec.cleansed : id === 'plunder' ? P.sec.plundered : undefined;
    return done?.some((x) => x.turn === s.turn) ? <p className="stat-line">Done this turn: {done.filter((x) => x.turn === s.turn).length}</p> : null;
  };

  return {
    tall: true,
    body: (
      <>
        {head('Mission', `${deploymentById(s.deploymentId).name}, ${s.objectives.length} objectives`)}
        <Seg label="Whose mission" value={p} options={([me, other(me)] as PlayerId[]).map((q) => [q, `${s.players[q].vp + s.players[q].secVp} VP, ${q === me && !bots.includes(me) ? 'you' : pName(s, q)}`] as const)} onPick={setCardSide} />
        <p className="stat-line num">Primary {P.vp} of 45, Secondary {P.secVp} of 45, at most 15 a round from each</p>
        <Ask wrap icon={cardIcon(P.disposition ?? '')} title={prim.name} now={`Primary, ${dispositionById(P.disposition as DispositionId).name}${worth ? `. Worth ${worth} VP if it scored now` : ''}`}>
          <div className="list">
            {prim.scoring.map((r) => {
              const l = scoreLine(r, last);
              return <Row key={r.text + r.rounds} title={l.what} sub={[l.bonus, r.when === 'endOfBattle' ? l.rounds : `${WHEN[r.when]}, ${l.rounds.toLowerCase()}`].filter(Boolean).join('. ')} side={l.vp || undefined} />;
            })}
          </div>
          {action && <p className="stat-line"><b>Action, {action.name}.</b> {action.text}</p>}
          {marks && <p className="stat-line">{marks}</p>}
        </Ask>
        {P.secMode === 'fixed' && P.secActive.length < 2 && mine && (
          <>
            <p className="stat-line">Pick two Fixed missions for the whole battle</p>
            <div className="chips">{MISSIONS.secondaries.filter((x) => x.fixed).map((x) => chip(x.id, x.name, P.secActive.includes(x.id), () => act((y) => chooseFixedSecondaries(y, p, [...y.players[p].secActive, x.id])), cardIcon(x.id)))}</div>
          </>
        )}
        {P.secActive.map((id) => {
          const d = secondaryById(id), vp = started ? secondaryPreview(s, p, id) : 0, dead = P.secMode === 'tactical' && secondaryDead(s, p, id);
          return (
            <Ask key={id} wrap icon={cardIcon(id)} title={d.name} now={dead ? <span className="err">Cannot score any more</span> : vp ? `Worth ${vp} VP if the turn ended now` : secondaryGoal(s, p, id).todo}>
              <p className="stat-line"><b>{d.when}.</b> <Em text={d.text} />{P.secMode === 'fixed' ? ` ${P.secFixedVp[id] ?? 0} of 20 VP so far.` : ''}</p>
              {picks(id)}
              {mine && (
                <div className="chips">
                  {P.secMode === 'tactical' && !P.secSwapUsed && s.active === p && s.phase === 'command' && P.cp >= 1 && chip('swap', 'New Orders: another card, 1 CP, once', undefined, () => act((x) => swapSecondary(x, p, id)))}
                  {[1, 2, 3, 4, 5].map((v) => chip(v, v === 1 ? 'Score by hand +1' : `+${v}`, undefined, () => flash(`+${act((x) => claimSecondary(x, p, id, v))} VP`)))}
                </div>
              )}
            </Ask>
          );
        })}
        {P.secMode === 'tactical' && <p className="stat-line">{P.secActive.length ? '' : 'Two Secondary cards are drawn at the start of the Command phase. '}{P.secDeck.length} cards left in the deck</p>}
        <div className="list">
          {armyResources(s, p).map(([k, v]) => <Row key={k} title={k} side={v} />)}
          <Toggle label="Show your goals on the map" on={showGoals} onFlip={setShowGoals} />
        </div>
      </>
    ),
    back: { label: 'Close', onClick: () => setShowCards(false) },
  };
}
