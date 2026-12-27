// The mission: both totals, the Primary and every Secondary card as one row each with what it is worth now or what is
// left to do. A row opens to its rule and to anything the card asks a player to pick.
import { cardText, deploymentById, dispositionById, MISSIONS, primaryById, secondaryById, type DispositionId } from '../../../engine/config';
import { chooseFixedSecondaries, swapSecondary } from '../../../engine/game';
import { doneNow, ruleActive, ruleValue } from '../../../engine/missions';
import { secondaryDead, secondaryGoal, secondaryPreview } from '../../../engine/secondaries';
import { lastRound, other } from '../../../engine/state';
import type { PlayerId } from '../../../engine/types';
import { Em } from '../../Em';
import { markerCounts } from '../../board/facts';
import { ArmyRows } from '../armyRules';
import type { Dock } from '../dock';
import { PrimaryRows, WHEN } from '../primary';
import { pName } from '../shared';
import type { Battle } from '../useBattle';
import { head } from './parts';
import { cardIcon } from '../../icons/choose';
import type { IconName } from '../../icons/Icon';
import { Ask, Chip, Seg, Toggle } from '../../kit';

export function missionPanel(g: Battle): Dock {
  const { s, act, bots, me, cardSide, setCardSide, setShowCards, showGoals, setShowGoals, U } = g;
  const p = cardSide ?? me, P = s.players[p], mine = !bots.includes(p), last = lastRound(s);
  const prim = primaryById(P.primaryId);
  const chip = (key: string | number, label: string, on: boolean | undefined, onClick: () => void, icon?: IconName) => <Chip key={key} icon={icon} on={on} onClick={onClick}>{label}</Chip>;

  const started = s.phase !== 'deploy' && s.phase !== 'scouts';
  const worth = started ? prim.scoring.filter((r) => Object.keys(WHEN).some((t) => ruleActive(r, s.round, t, last))).reduce((a, r) => a + ruleValue(s, p, r), 0) : 0;
  const now = [P.mission.condemned.length && `Condemned: ${P.mission.condemned.map((id) => U(id).name).join(', ')}`, ...markerCounts(s, p)].filter(Boolean).join(', ');

  const place = (id?: string) => `objective ${s.objectives.findIndex((o) => o.id === id) + 1}`;
  /** What was selected for the card: the Beacon unit, the guards, the Tempting Target. */
  const picks = (id: string) => {
    if (id === 'beacon' && P.sec.beacon) return <p className="stat-line">Beacon: {U(P.sec.beacon).name}</p>;
    if (id === 'burden-of-trust') return <p className="stat-line">{s.objectives.flatMap((o) => P.sec.guards.filter((x) => x.objId === o.id)).map((x) => `${U(x.unitId).name} guards ${place(x.objId)}`).join(', ')}</p>;
    if (id === 'a-tempting-target' && P.sec.temptingTarget) return <p className="stat-line">{pName(s, other(p))} selected {place(P.sec.temptingTarget)}</p>;
    const done = doneNow(s, p, id).length;
    return done > 0 && <p className="stat-line">Done this turn: {done}</p>;
  };

  return {
    tall: true,
    body: (
      <>
        {head('Mission', `${deploymentById(s.deploymentId).name}, ${s.objectives.length} objectives`)}
        <Seg label="Whose mission" value={p} options={([me, other(me)] as PlayerId[]).map((q) => [q, `${s.players[q].vp + s.players[q].secVp} VP, ${q === me && !bots.includes(me) ? 'you' : pName(s, q)}`] as const)} onPick={setCardSide} />
        <p className="stat-line num">Primary {P.vp} of 45, Secondary {P.secVp} of 45, at most 15 a round from each</p>
        <Ask wrap icon={cardIcon(P.disposition ?? '')} title={prim.name} now={`Primary, ${dispositionById(P.disposition as DispositionId).name}${worth ? `. Worth ${worth} VP if it scored now` : ''}`}>
          <PrimaryRows id={P.primaryId} last={last} />
          {now && <p className="stat-line">{now}</p>}
        </Ask>
        {P.secMode === 'fixed' && P.secActive.length < 2 && mine && (
          <>
            <p className="stat-line">Pick two Fixed missions for the whole battle</p>
            <div className="chips">{MISSIONS.secondaries.filter((x) => x.fixed).map((x) => chip(x.id, x.name, P.secActive.includes(x.id), () => act((y) => chooseFixedSecondaries(y, p, [...y.players[p].secActive, x.id])), cardIcon(x.id)))}</div>
          </>
        )}
        {P.secActive.map((id) => {
          const d = secondaryById(id), vp = started ? secondaryPreview(s, p, id) : 0, next = started && !vp ? secondaryPreview(s, p, id, other(s.active)) : 0, dead = P.secMode === 'tactical' && secondaryDead(s, p, id);
          return (
            <Ask key={id} wrap icon={cardIcon(id)} title={d.name} now={vp ? `Worth ${vp} VP if the turn ended now` : next ? `Worth ${next} VP at the end of the next turn if nothing changes` : dead ? <span className="err">Cannot score any more</span> : secondaryGoal(s, p, id).todo}>
              <p className="stat-line"><b>{d.when}.</b> <Em text={cardText(d, P.secMode)} />{P.secMode === 'fixed' ? ` ${P.secFixedVp[id] ?? 0} of 20 VP so far.` : ''}</p>
              {picks(id)}
              {mine && P.secMode === 'tactical' && !P.secSwapUsed && s.active === p && s.phase === 'command' && P.cp >= 1 && (
                <div className="chips">{chip('swap', 'New Orders: another card, 1 CP, once', undefined, () => act((x) => swapSecondary(x, p, id)))}</div>
              )}
            </Ask>
          );
        })}
        {P.secMode === 'tactical' && <p className="stat-line">Two new cards at the start of each Command phase, {P.secDeck.length} left in the deck</p>}
        <div className="list">
          <ArmyRows s={s} p={p} />
          <Toggle label="Show your goals on the map" on={showGoals} onFlip={setShowGoals} />
        </div>
      </>
    ),
    back: { label: 'Close', onClick: () => setShowCards(false) },
  };
}
