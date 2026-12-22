import type { Dock } from '../dock';
import type { Battle } from '../useBattle';

/** A move an ability gives: a reaction move, a surge, a move after shooting. */
export function extraMovePanel(g: Battle): Dock {
  const { setSel, mode, modeUnit, confirmMove, moveDock } = g;
  if (mode?.k !== 'move' || !modeUnit || (mode.kind !== 'extra' && mode.kind !== 'surge')) return {};
  const kind = mode.kind;
  return moveDock(modeUnit.name, () => confirmMove(kind, () => setSel(null)), { hint: modeUnit.extraMove?.label ?? (kind === 'surge' ? 'Surge move' : 'Extra move') });
}
