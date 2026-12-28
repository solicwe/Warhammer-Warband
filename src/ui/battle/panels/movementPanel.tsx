import { arrivalRound, canDetReroll, canEmbarkIn, canIngress, detReroll, disembarkLabel, embarkUnit, hasDeepStrike, remainStationary, rollAdvance, unitHasAbility } from '../../../engine/game';
import { baseDist } from '../../../engine/geometry';
import { alive, boardUnits, canUseStratagem, isEngaged, onBoard, spendStratagem, unitById } from '../../../engine/state';
import { transportSpaceUsed } from '../../../engine/transport';
import type { GameState, UnitState } from '../../../engine/types';
import { unitFlags } from '../../../rules-engine/effects';
import type { Dock } from '../dock';
import { PRESSED, startPaths } from '../shared';
import type { Battle } from '../useBattle';
import { armyAbilities, readyActs, unitAbilities } from './abilities';
import { flyChip } from './extraMovePanel';
import { placePanel } from './placePanel';
import { Chip, Seg } from '../../kit';

const DISEMBARK: Record<string, string> = { Tactical: 'can still move', Rapid: 'cannot charge', Shock: 'cannot charge', Assault: 'can still charge', Combat: 'hazard roll, Battle-shocked' };

export function movementPanel(g: Battle): Dock {
  const { unitTile, canAct, s, act, setSel, selUnit, mode, setMode, freeAdvRR, setFreeAdvRR, pickToMove, startMove, endAction, flash, U, modeUnit, redoButton, confirmMove, moveDock, unitCard, drafted, turn } = g;
  if (mode?.k === 'place') return placePanel(g);
  const rides = (u: UnitState) => s.units.filter((t) => t.owner === u.owner && t.transport && onBoard(t) && !canEmbarkIn(s, u, t));
  const inside = (t: UnitState) => s.units.filter((x) => x.embarkedIn === t.id && x.status === 'embarked' && !x.move);
  const getOut = (x: UnitState) => {
    const dm = disembarkLabel(s, U(x.embarkedIn!), x);
    if (!dm) { flash('Its transport Advanced or Fell Back: no disembarking this phase'); return; }
    setSel(x.id);
    setMode({ k: 'place', unitId: x.id, how: 'disembark', transportId: x.embarkedIn! });
    flash(`${dm} disembark: ${DISEMBARK[dm]}`);
  };
  const stay = (u: UnitState) => { act((g) => remainStationary(g, unitById(g, u.id))); setMode(null); setSel(null); };
  const M = (u: UnitState) => (alive(u)[0]?.profile.M ?? 0) + unitFlags(s, u).move;

  if (mode?.k === 'move' && modeUnit) {
    const u = modeUnit, kind = mode.kind as 'normal' | 'advance' | 'fallback';
    const still = drafted < 0.05 && !turn;
    const reroll = (label: string, fn: (gs: GameState, gu: UnitState) => void) => (
      <Chip onClick={() => { act((g) => fn(g, unitById(g, u.id))); setMode({ ...mode }, startPaths(u)); }}>{label}</Chip>
    );
    const options = (
      <>
        <div className="seg-row">
          {kind !== 'fallback' && (
            <Seg label="How to move" value={kind} onPick={(k) => { if (k === 'advance' && kind !== 'advance') startMove(u, 'advance'); }}
              options={[['normal', `Normal ${M(u)}"`, u.advanceRoll != null], ['advance', u.advanceRoll != null ? `Advance ${M(u)} + ${u.advanceRoll}"` : 'Advance +D6"']]} />
          )}
          {flyChip(g, u)}
          {kind === 'advance' && (
            unitHasAbility(u, 'Waaagh!') && freeAdvRR !== u.id ? reroll('Re-roll, free', (gs, gu) => { rollAdvance(gs, gu); setFreeAdvRR(u.id); })
            : canDetReroll(s, u, 'advance') ? reroll('Re-roll, free', (gs, gu) => { detReroll(gs, gu, 'advance'); })
            : !canUseStratagem(s, u.owner, 'command-reroll', u) ? reroll('Re-roll, 1 CP', (gs, gu) => { spendStratagem(gs, gu.owner, 'command-reroll', gu); rollAdvance(gs, gu); })
            : null
          )}
        </div>
        {still && inside(u).length > 0 && <div className="chips">{inside(u).map((x) => <Chip key={x.id} icon="transport" onClick={() => getOut(x)}>Disembark {x.name}</Chip>)}</div>}
        {still && rides(u).map((t) => <div key={t.id} className="hint">End within 3" of {t.name} to embark ({transportSpaceUsed(s, t)} of {t.transport!.capacity} aboard)</div>)}
        {still && unitAbilities(g, u, PRESSED.movement)}
      </>
    );
    return moveDock(u, u.name, () => confirmMove(kind), {
      hint: kind === 'fallback' ? `Fall back up to ${M(u)}"` : 'Tap the map, or use the stick',
      options,
      // a unit that has not moved yet is not used up by mistake: the button says what it would do
      main: still && kind === 'normal' ? { label: 'Stay here', note: 'Remain stationary', quiet: true, onClick: () => stay(u) } : undefined,
    });
  }

  const mine = s.units.filter((u) => u.owner === s.active);
  const picked = selUnit && selUnit.owner === s.active ? selUnit : null;
  // engaged, Snared, Slowed...: how it moves is the player's choice before anything is rolled
  const asks = picked && onBoard(picked) && !picked.move ? picked : null;
  const held = asks && isEngaged(s, asks) ? unitFlags(s, asks).noFallBack : undefined;
  const moved = picked && ['normal', 'advance', 'fallback'].includes(picked.move ?? '') ? picked : null;
  const later = mine.filter((x) => x.status === 'reserves' && !x.move && !canIngress(s, x));
  const board = boardUnits(s, s.active), left = board.filter((x) => !x.move).length;
  const main = endAction('End Movement', {
    acts: PRESSED.movement,
    idle: board.length > 0 && left === board.length && !mine.some((x) => x.status === 'reserves' && x.move), why: 'No unit has moved yet', left,
    note: left ? `${left} can still move` : 'Every unit has moved',
  });
  return {
    body: (
      <>
        {selUnit && unitCard(selUnit)}
        {asks && (
          <div className="chips">
            {isEngaged(s, asks)
              ? <Chip disabled={!!held} onClick={() => startMove(asks, 'fallback')}>Fall back {M(asks)}"</Chip>
              : <>
                <Chip onClick={() => startMove(asks, 'normal')}>Normal {M(asks)}"</Chip>
                <Chip onClick={() => startMove(asks, 'advance')}>Advance +D6"</Chip>
              </>}
            <Chip onClick={() => stay(asks)}>Stay here</Chip>
            {flyChip(g, asks)}
          </div>
        )}
        {held && <div className="hint">{held}: this unit cannot Fall Back</div>}
        {moved && rides(moved).map((t) => {
          // embark: every model within 3" of the transport after the move
          const far = alive(moved).filter((m) => !alive(t).some((n) => baseDist(m, n) <= 3 + 1e-6)).length;
          return far ? null : (
            <Chip key={t.id} icon="transport" data-spot={t.id} onClick={() => { const e = act((g) => embarkUnit(g, unitById(g, moved.id), unitById(g, t.id))); if (e) flash(e); else setSel(null); }}>
              Embark in {t.name} ({transportSpaceUsed(s, t)} of {t.transport!.capacity} aboard)
            </Chip>
          );
        })}
        {picked && unitAbilities(g, picked, PRESSED.movement)}
        {redoButton()}
        <div className="unit-strip">
          {/* who can still act: on the board, arriving from Reserves, or getting out of a transport */}
          {mine.filter(canAct).map((x) => unitTile(x, () => pickToMove(x)))}
          {mine.filter((x) => canIngress(s, x)).map((x) => unitTile(x, () => { setSel(x.id); setMode({ k: 'place', unitId: x.id, how: hasDeepStrike(s, x) ? 'deepStrike' : 'ingress' }); }, hasDeepStrike(s, x) ? 'Deep Strike' : 'Reserves'))}
          {mine.filter((x) => x.status === 'embarked' && !x.move && disembarkLabel(s, U(x.embarkedIn!), x)).map((x) => unitTile(x, () => getOut(x), `in ${U(x.embarkedIn!).name}`))}
        </div>
        {!picked && armyAbilities(g, readyActs(g, PRESSED.movement))}
        {later.length > 0 && <div className="hint">In Reserves: {later.map((x) => `${x.name} (from Round ${arrivalRound(s, x)})`).join(', ')}</div>}
      </>
    ),
    main,
  };
}
