import { canEmbarkIn, embarkUnit } from '../../../engine/game';
import { alive, stratCost, unitById } from '../../../engine/state';
import { transportSpaceUsed } from '../../../engine/transport';
import { unitFlags } from '../../../rules-engine/effects';
import type { Dock } from '../dock';
import type { Battle } from '../useBattle';
import { Chip } from '../../kit';

/** Setting a unit up: tap the map, then the stick, the turn buttons or a finger on a model fine-tune it. */
export function placePanel(g: Battle): Dock {
  const { s, act, mode, draft, setDraft, setCheck, setMode, setSel, flash, U, unTurn, turnButtons, turnDraft, turnPlace, packTight, confirmPlace, stepDisembark, autoPlace, stickFloat, draftErrors, unitHead } = g;
  if (mode?.k !== 'place') return {};
  const u = U(mode.unitId);
  const out = mode.how === 'disembark';
  // the Deployment step keeps a unit in hand: Cancel only takes it off the table again
  const setup = s.phase === 'deploy';
  const infiltrates = setup && (u.core.infiltrators || unitFlags(s, u).infiltrators);
  const rides = setup && !draft ? s.units.filter((t) => t.owner === u.owner && t.transport && (t.status === 'board' || t.status === 'pending') && !canEmbarkIn(s, u, t)) : [];
  const cancel = { label: 'Cancel', onClick: () => { unTurn(); if (setup) { setDraft(null); setCheck(null); } else setMode(null); } };
  const hint = out ? 'Tap a side of the transport, or turn round it'
    : draft ? 'Drag a model or use the stick to adjust'
    : mode.how === 'deepStrike' ? `Tap the map, more than ${unitFlags(s, u).deepStrikeRange}" from enemies`
    : 'Tap the map to set it down';
  const turns = out ? alive(u).some((m) => m.hl) : true;
  return {
    float: stickFloat(),
    body: (
      <>
        {draftErrors()}
        {unitHead(u, hint, draft && turns && turnButtons(out ? turnDraft : turnPlace))}
        <div className="chips">
          {out && <Chip onClick={() => stepDisembark(-1)}>Side before</Chip>}
          <Chip onClick={autoPlace}>{out ? 'Next side' : 'Auto place'}</Chip>
          {draft && !out && <Chip onClick={packTight}>Pack tight</Chip>}
          {infiltrates && <Chip on={mode.how === 'infiltrate'} onClick={() => setMode({ ...mode, how: mode.how === 'infiltrate' ? 'deploy' : 'infiltrate' })}>Infiltrate</Chip>}
          {rides.map((t) => <Chip key={t.id} icon="transport" data-spot={t.id} onClick={() => { const e = act((g) => embarkUnit(g, unitById(g, u.id), unitById(g, t.id), true)); if (e) flash(e); else { setMode(null); setSel(null); } }}>Embark in {t.name}, {transportSpaceUsed(s, t)} of {t.transport!.capacity}</Chip>)}
        </div>
      </>
    ),
    back: setup && !draft ? undefined : cancel,
    main: { label: 'Confirm', note: mode.rapid === true ? `Rapid Ingress, ${stratCost(s, 'rapid-ingress', u)} CP` : undefined, disabled: !draft, onClick: confirmPlace, coach: 'done' },
  };
}
