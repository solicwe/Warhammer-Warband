import { RULES } from '../../../engine/config';
import { scoutUnits, scoutReserves, scoutsOf, endScouts } from '../../../engine/game';
import type { Dock } from '../dock';
import { startPaths, pName } from '../shared';
import type { Battle } from '../useBattle';
import { placePanel } from './placePanel';

export function scoutsPanel(g: Battle): Dock {
  const { s, act, setSel, mode, setMode, modeUnit, confirmMove, unitTile, moveDock } = g;
  if (mode?.k === 'place') return placePanel(g);
  if (mode?.k === 'move' && modeUnit) {
    return moveDock(modeUnit.name, () => confirmMove('scout'), { hint: `Scout move up to ${scoutsOf(s, modeUnit)}", ending more than ${RULES.reserves.enemyDistance}" from enemies` });
  }
  const p = s.deployTurn;
  const list = scoutUnits(s, p), reserved = scoutReserves(s, p), left = list.length + reserved.length;
  return {
    body: (
      <>
        <div className="mv-head"><span className="mv-text"><b>Scout moves</b><span>{left ? `Before the battle, ${pName(s, p)}` : 'No Scouts units left to move'}</span></span></div>
        {left > 0 && (
          <div className="unit-strip">
            {list.map((u) => unitTile(u, () => { setSel(u.id); setMode({ k: 'move', unitId: u.id, kind: 'scout', fly: false }, startPaths(u)); }))}
            {/* in Reserves with Scouts: they may be set up in the deployment zone instead */}
            {reserved.map((u) => unitTile(u, () => { setSel(u.id); setMode({ k: 'place', unitId: u.id, how: 'deploy' }); }, 'Reserves'))}
          </div>
        )}
      </>
    ),
    main: { label: 'Start the battle', note: left ? `${left} can still scout` : undefined, quiet: left > 0, onClick: () => { act((g) => endScouts(g)); setSel(null); } },
  };
}
