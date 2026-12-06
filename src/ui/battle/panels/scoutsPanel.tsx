import { RULES } from '../../../engine/config';
import { scoutUnits, scoutReserves, scoutsOf, endScouts } from '../../../engine/game';
import { Icon } from '../../Icon';
import { startPaths, pName } from '../shared';
import type { Battle } from '../useBattle';
import { placePanel } from './placePanel';

export function scoutsPanel(g: Battle) {
  const { s, act, setSel, mode, setMode, modeUnit, confirmMove, unitPill, moveControls } = g;
    if (mode?.k === 'place') return placePanel(g);
    if (mode?.k === 'move' && modeUnit) {
      return (
        <>
          <div className="small"><b>{modeUnit.name}</b> · Scout move up to {scoutsOf(s, modeUnit)}" · must end more than {RULES.reserves.enemyDistance}" from enemies</div>
          {moveControls('scout', () => confirmMove('scout'))}
        </>
      );
    }
    const p = s.deployTurn;
    const list = scoutUnits(s, p);
    const reserved = scoutReserves(s, p);
    return (
      <>
        <div className="sheet-head"><span className="grow sheet-title"><b>Scout moves</b><span>Before the battle, {pName(s, p)}</span></span></div>
        <div className="unit-strip">{list.map((u) => unitPill(u, false, () => { setSel(u.id); setMode({ k: 'move', unitId: u.id, kind: 'scout', fly: false }, startPaths(u)); }))}</div>
        {reserved.length > 0 && <div className="small muted">In Reserves with Scouts: set up in your deployment zone</div>}
        <div className="unit-strip">{reserved.map((u) => unitPill(u, false, () => { setSel(u.id); setMode({ k: 'place', unitId: u.id, how: 'deploy' }); }))}</div>
        {!list.length && !reserved.length && <div className="muted small">No Scouts units left to move</div>}
        <button className="btn primary" onClick={() => { act((g) => endScouts(g)); setSel(null); }}>Done <Icon name="next" /></button>
      </>
    );
}
