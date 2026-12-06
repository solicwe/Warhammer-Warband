import type { Battle } from '../useBattle';

export function extraMovePanel(g: Battle) {
  const { setSel, mode, modeUnit, confirmMove, moveControls } = g;
    if (mode?.k !== 'move' || !modeUnit || (mode.kind !== 'extra' && mode.kind !== 'surge')) return null;
    const em = modeUnit.extraMove;
    return (
      <>
        <div style={{ fontWeight: 700, padding: '4px 0', color: 'var(--text)' }}><b>{modeUnit.name}</b>{em?.label ? ` · ${em.label}` : ''}</div>
        {moveControls(mode.kind === 'surge' ? 'surge move' : 'move', () => confirmMove(mode.kind as 'extra' | 'surge', () => setSel(null)))}
      </>
    );
}
