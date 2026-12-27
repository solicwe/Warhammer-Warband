import { canEmbarkIn, embarkUnit, homeAt, homes } from '../../../engine/game';
import { alive, canUseStratagem, stratCost, unitById } from '../../../engine/state';
import { whose } from '../../../engine/text';
import { transportSpaceUsed } from '../../../engine/transport';
import { unitFlags } from '../../../rules-engine/effects';
import type { Dock } from '../dock';
import type { Battle } from '../useBattle';
import { lastPos } from '../shared';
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
  // Rapid Ingress: what this very place costs
  const rapid = mode.rapid === true, home = rapid && draft ? homeAt(s, u, lastPos(draft)) : undefined, cost = home && 0;
  const poor = rapid && draft && canUseStratagem(s, u.owner, 'rapid-ingress', u, cost);
  return {
    float: stickFloat(),
    body: (
      <>
        {draftErrors()}
        {unitHead(u, hint, draft && turns && turnButtons(out ? turnDraft : turnPlace))}
        <div className="chips">
          {out && <Chip onClick={() => stepDisembark(-1)}>Side before</Chip>}
          {rapid && homes(s, u).map((h) => <Chip key={h.by.id} on={h.by === home?.by} onClick={() => autoPlace(h.at[0])}>At {h.by === u ? 'its' : whose(h.by.name)} {h.name}, {stratCost(s, 'rapid-ingress', u, 0) || 'no'} CP</Chip>)}
          <Chip onClick={() => autoPlace()}>{out ? 'Next side' : 'Auto place'}</Chip>
          {draft && !out && <Chip onClick={packTight}>Pack tight</Chip>}
          {infiltrates && <Chip on={mode.how === 'infiltrate'} onClick={() => setMode({ ...mode, how: mode.how === 'infiltrate' ? 'deploy' : 'infiltrate' })}>Infiltrate</Chip>}
          {rides.map((t) => <Chip key={t.id} icon="transport" data-spot={t.id} onClick={() => { const e = act((g) => embarkUnit(g, unitById(g, u.id), unitById(g, t.id), true)); if (e) flash(e); else { setMode(null); setSel(null); } }}>Embark in {t.name}, {transportSpaceUsed(s, t)} of {t.transport!.capacity}</Chip>)}
        </div>
      </>
    ),
    back: setup && !draft ? undefined : cancel,
    main: { label: 'Confirm', note: rapid ? poor || `Rapid Ingress, ${stratCost(s, 'rapid-ingress', u, cost)} CP` : undefined, disabled: !draft || !!poor, onClick: confirmPlace, coach: 'done' },
  };
}
