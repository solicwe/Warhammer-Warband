import { unitFlags } from '../../../rules-engine/effects';
import { Icon } from '../../Icon';
import type { Battle } from '../useBattle';

export function placePanel(g: Battle) {
  const { s, mode, draft, check, setMode, U, unTurn, turnButtons, confirmPlace, stepDisembark, autoPlace, joystick } = g;
    if (mode?.k !== 'place') return null;
    const u = U(mode.unitId);
    return (
      <>
        <div className="small"><b>{u.name}</b></div>
        {mode.how === 'deepStrike' && <div className="small muted">Deep Strike: set up more than {unitFlags(s, u).deepStrikeRange}" from enemy units.</div>}
        <div className="row acts">
          <button className="btn" onClick={() => { unTurn(); setMode(null); }}>Cancel</button>
          <button className="btn small" onClick={autoPlace}>Auto place</button>
          {mode.how === 'disembark' && <><button className="btn small" aria-label="Turn the unit round the transport (back)" onClick={() => stepDisembark(-1)}>&lt; Around</button><button className="btn small" aria-label="Turn the unit round the transport (forward)" onClick={() => stepDisembark(1)}>Around &gt;</button></>}
          {draft && mode.how === 'disembark' && turnButtons()}
          <button className="btn primary grow" disabled={!draft} onClick={confirmPlace}><Icon name="check" /> Confirm{mode.rapid ? ' (Rapid Ingress 1CP)' : ''}</button>
        </div>
        {check && !check.ok && <div className="err">{check.errors.slice(0, 4).map((e) => <div key={e}>{e}</div>)}</div>}
        {joystick()}
      </>
    );
}
