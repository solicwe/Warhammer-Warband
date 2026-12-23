import { canFly } from '../../../engine/game';
import type { UnitState } from '../../../engine/types';
import type { Dock } from '../dock';
import { startPaths } from '../shared';
import type { Battle } from '../useBattle';

/** Take to the skies, for a unit that can. */
export function flyChip({ s, mode, setMode, fly, setFly }: Battle, u: UnitState) {
  const on = mode?.k === 'move' ? !!mode.fly : fly;
  return canFly(s, u) && (
    <button type="button" className={`chip-pick ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { setFly(!on); if (mode?.k === 'move') setMode({ ...mode, fly: !on }, startPaths(u)); }}>Fly{on ? ', -2"' : ''}</button>
  );
}

/** A move an ability gives: a reaction move, a surge, a move after shooting. */
export function extraMovePanel(g: Battle): Dock {
  const { setSel, mode, modeUnit, confirmMove, moveDock } = g;
  if (mode?.k !== 'move' || !modeUnit || (mode.kind !== 'extra' && mode.kind !== 'surge')) return {};
  const kind = mode.kind;
  return moveDock(modeUnit.name, () => confirmMove(kind, () => setSel(null)), { hint: modeUnit.extraMove?.label ?? (kind === 'surge' ? 'Surge move' : 'Extra move'), options: kind === 'extra' && flyChip(g, modeUnit) });
}
