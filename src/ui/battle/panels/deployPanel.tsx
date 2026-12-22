import { RULES } from '../../../engine/config';
import { armyPoints, declareReserves, embarkedIn, endRedeploy, hasDeepStrike, redeployCandidates, redeployUnit, reservesPoints } from '../../../engine/game';
import { hasKw } from '../../../engine/state';
import type { PlayerId } from '../../../engine/types';
import { hasRisenRubricae, risenRubricaeCandidates, toggleRisenRubricae } from '../../../factions/thousandSons';
import { Icon } from '../../Icon';
import { unitDisplayName, unitSubDetails } from '../../loadout';
import { BodyguardFace, UnitFace } from '../../UnitTile';
import type { Dock } from '../dock';
import type { Battle } from '../useBattle';
import { Ask, head } from './parts';
import { placePanel } from './placePanel';

/** Battle formation: which units start in Reserves is declared once, before anything is set up. */
function reservesList(g: Battle, p: PlayerId): Dock {
  const { s, act, setSel, setFocusUnit, flash, resPick, setResPick } = g;
  const pending = s.units.filter((u) => u.owner === p && u.status === 'pending');
  const cap = Math.floor(armyPoints(s, p) * RULES.reserves.maxPointsFraction);
  const used = reservesPoints(s, p) + pending.filter((x) => resPick.includes(x.id) && !hasKw(x, 'AIRCRAFT')).reduce((a, x) => a + x.pts, 0);
  const over = used > cap;
  return {
    tall: true,
    body: (
      <>
        {head('Which units start in Reserves?', 'They arrive from Round 2. This cannot be changed later')}
        <div className="form-list" role="group" aria-label="Units in Reserves">
          {pending.map((x) => {
            const on = resPick.includes(x.id);
            const sub = unitSubDetails(x);
            const small = [hasDeepStrike(s, x) && 'Deep Strike', sub.attached?.replace(/^\+ /, ''), sub.enh, on && sub.weapons].filter(Boolean).join(', ');
            return (
              <button key={x.id} type="button" className={`form-row ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { setFocusUnit(x.id); setResPick((cur) => (cur.includes(x.id) ? cur.filter((i) => i !== x.id) : [...cur, x.id])); }}>
                <span className="form-tick" aria-hidden="true">{on && <Icon name="check" size={16} />}</span>
                <span className="form-faces" aria-hidden="true">
                  <UnitFace u={x} size={40} /><BodyguardFace u={x} size={40} />
                </span>
                <span className="grow form-text"><b>{unitDisplayName(x)}</b>{small && <small>{small}</small>}</span>
                <span className="form-pts">{x.pts} pts</span>
              </button>
            );
          })}
        </div>
      </>
    ),
    main: {
      label: resPick.length ? `Confirm ${resPick.length} in Reserves` : 'No Reserves', note: `${used} of ${cap} pts${over ? ', over the limit' : ''}`, disabled: over,
      onClick: () => { const e = act((st) => declareReserves(st, p, resPick)); if (e) flash(e); else { setResPick([]); setSel(null); setFocusUnit(null); } },
    },
  };
}

/** A rule lets units be set up again once both armies stand. */
function redeployList(g: Battle): Dock {
  const { s, act, sel, setSel, setFocusUnit, flash, unitTile } = g;
  const rd = s.redeploy!;
  const list = rd.left > 0 ? redeployCandidates(s) : [];
  const u = list.find((c) => c.id === sel && c.status === 'board');
  return {
    body: (
      <>
        {head(rd.source, `${rd.left} more ${rd.left === 1 ? 'unit' : 'units'} can be set up again${rd.infantryOnly ? ', INFANTRY only' : ''}`)}
        {u && <div className="chip-picks"><button type="button" className="chip-pick" onClick={() => { const e = act((st) => redeployUnit(st, u.id, true)); if (e) flash(e); setSel(null); }}>To Reserves</button></div>}
        {list.length > 0 && <div className="unit-strip">{list.map((x) => unitTile(x, () => { setSel(x.id); setFocusUnit(x.id); }, x.status === 'reserves' ? 'Reserves' : undefined))}</div>}
      </>
    ),
    back: u ? { label: 'Cancel', onClick: () => setSel(null) } : undefined,
    main: u
      ? { label: 'Set up again', note: u.name, onClick: () => { const e = act((st) => redeployUnit(st, u.id, false)); if (e) flash(e); } }
      : { label: 'Done', note: list.length ? 'Or pick a unit to move' : undefined, quiet: list.length > 0, onClick: () => { const e = act((st) => endRedeploy(st)); if (e) flash(e); } },
  };
}

/** Risen Rubricae (Thousand Sons): which units gain Infiltrators, until they stand on the table. */
function risenRubricae(g: Battle, p: PlayerId) {
  const { s, act, flash, unitTile } = g;
  const cands = hasRisenRubricae(s, p) ? risenRubricaeCandidates(s, p) : [];
  const on = cands.filter((c) => c.selected);
  if (cands.every((c) => c.unit.status === 'board') || (on.length > 0 && on.every((c) => c.unit.status === 'board'))) return null;
  const done = on.some((c) => c.kind === 'other') || on.length >= 2;
  return (
    <Ask title="Risen Rubricae" open={!done} now={on.length ? `${on.map((c) => c.unit.name).join(', ')}: Infiltrators` : 'Two Rubric Marines units or one of Scarab Occult Terminators gain Infiltrators'}>
      <div className="unit-strip">{cands.filter((c) => c.unit.status !== 'board').map((c) => unitTile(c.unit, () => { const e = act((st) => toggleRisenRubricae(st, p, c.unit.id)); if (e) flash(e); }, c.bearer ? 'Bearer' : undefined, c.selected))}</div>
    </Ask>
  );
}

export function deployPanel(g: Battle): Dock {
  const { s, bots, mode, groupUnits, unitTile, pickToDeploy } = g;
  const p = s.deployTurn;
  const pending = s.units.filter((u) => u.owner === p && u.status === 'pending');
  if (s.redeploy?.player === p && !pending.length && mode?.k !== 'place') return redeployList(g);
  if (!bots.includes(p) && !(s.autoDeploy ?? []).includes(p) && !(s.reservesDeclared ?? []).includes(p) && pending.length) return reservesList(g, p);
  // a unit is always ready to be set down: a tap on the map places it, a tile takes another one
  if (mode?.k !== 'place') return { body: head('Deployment', 'Pick a unit to set up'), main: { label: 'Confirm', disabled: true, onClick: () => {} } };
  const place = placePanel(g);
  if (g.draft) return place;
  const empty = s.units.filter((t) => t.owner === p && t.transport && hasKw(t, 'DEDICATED TRANSPORT') && t.status !== 'destroyed' && !embarkedIn(s, t).length);
  return {
    ...place,
    body: (
      <>
        {risenRubricae(g, p)}
        {place.body}
        {pending.length > 1 && (
          <div className="unit-strip">
            {groupUnits(pending).map((group) => {
              const at = group.units.findIndex((x) => x.id === mode.unitId), x = group.units[Math.max(0, at)];
              return unitTile(x, () => pickToDeploy(group.units[at < 0 ? 0 : (at + 1) % group.units.length]), group.count > 1 ? `x${group.count}` : undefined, at >= 0);
            })}
          </div>
        )}
        {empty.map((t) => <div key={t.id} className="hint">{t.name} is empty: a Dedicated Transport with nobody aboard is destroyed when the battle starts</div>)}
      </>
    ),
  };
}
