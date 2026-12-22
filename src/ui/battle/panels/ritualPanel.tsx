// Thousand Sons Rituals at the start of the Shooting phase: pick a sorcerer, a Ritual and a target, roll 2D6, then
// Command Re-roll a die and decide to Channel the Warp. A tap on the board picks a caster or a target too.
import { canUseStratagem, unitById } from '../../../engine/state';
import { beginRitual, endRituals, finishRitual, rerollRitualDie, RITUALS } from '../../../factions/rituals';
import type { Dock } from '../dock';
import type { Battle } from '../useBattle';
import { DieTile, head } from './parts';

export function ritualPanel(g: Battle): Dock {
  const { s, act, rolling, setSel, flash, rit, setRit, ritCasters, ritActiveCaster: c, ritActiveLeft, ritActiveRitual: r, ritActiveTargets: targets } = g;
  const p = s.active;
  const pending = s.players[p].rituals?.pending;
  if (pending) {
    const ritual = RITUALS.find((x) => x.id === pending.ritualId)!;
    // the numbers and what they mean wait until the dice land
    if (rolling) return { body: head(`${ritual.name}: Psychic test`, 'Rolling the dice...') };
    const unit = unitById(s, pending.unitId);
    const caster = unit.models.find((m) => m.id === pending.modelId);
    const score = pending.dice.reduce((a, b) => a + b, 0) + pending.bonus;
    const rrWhy = canUseStratagem(s, p, 'command-reroll', unit);
    const canRoll = rrWhy === null && pending.rerolled === undefined;
    const finish = (channel: boolean) => {
      const res = act((g) => finishRitual(g, p, channel));
      // the outcome is the last card of the roll on the screen, after the dice land: no message ahead of it
      if (res?.error || !res?.out) flash(res?.error ?? 'Could not finish this Psychic test');
    };
    return {
      body: (
        <>
          {head(`${score} against ${ritual.wc}${score >= ritual.wc ? ': it passes' : `: ${ritual.wc - score} short`}`, `${ritual.name}, ${caster?.name ?? unit.name} on ${unitById(s, pending.targetId).name}${pending.bonus ? `, +${pending.bonus}` : ''}`)}
          <div className="dice">
            {pending.dice.map((v, i) => <DieTile key={i} v={v} was={pending.rerolled === i ? v : undefined} onTap={canRoll ? () => { const e = act((g) => rerollRitualDie(g, p, i)); if (e) flash(e); } : undefined} />)}
          </div>
          <p className="stat-line">{score >= ritual.strong ? 'Already at its strongest effect.' : `Strongest effect at ${ritual.strong}+, ${ritual.strong - score} more.`} {canRoll ? 'Tap a die to re-roll it, 1 CP.' : pending.rerolled !== undefined ? 'Command Re-roll used.' : `No Command Re-roll: ${rrWhy}`}</p>
        </>
      ),
      back: { label: 'Keep 2D6', onClick: () => finish(false) },
      main: { label: 'Channel the Warp', note: 'Adds a D6', quiet: score >= ritual.wc, onClick: () => finish(true) },
    };
  }
  // one page per step (caster, Ritual, target), so nothing has to be scrolled; Back goes one page up
  const step = !c ? 0 : !r ? 1 : 2;
  const done = { label: 'No more Rituals', quiet: true, onClick: () => { act((g) => endRituals(g, p)); setRit({}); } };
  if (step === 0) return {
    tall: true,
    body: (
      <>
        {head('Rituals', 'Pick a caster')}
        <div className="form-list" role="radiogroup" aria-label="Caster">
          {ritCasters.map((x) => (
            <button key={x.model.id} type="button" role="radio" data-spot={x.unit.id} aria-checked={rit.model === x.model.id} className="form-row" onClick={() => { setRit({ model: x.model.id }); setSel(x.unit.id); }}>
              <span className="form-tick" aria-hidden="true" />
              <span className="grow form-text"><b>{x.model.name}</b><small>{x.unit.name}{x.bonus ? `, +${x.bonus} to the test` : ''}{x.tries > 1 ? `, ${x.tries} Rituals` : ''}</small></span>
            </button>
          ))}
        </div>
      </>
    ),
    main: done,
  };
  if (step === 1) return {
    tall: true,
    body: (
      <>
        {head(c!.model.name, 'Pick a Ritual')}
        <div className="form-list" role="radiogroup" aria-label="Ritual">
          {ritActiveLeft.map((x) => (
            <button key={x.id} type="button" role="radio" aria-checked={rit.ritual === x.id} className="form-row" onClick={() => setRit({ ...rit, ritual: x.id, target: undefined })}>
              <span className="form-tick" aria-hidden="true" />
              <span className="grow form-text"><b>{x.name}</b><small>{x.text}</small></span>
              <span className="form-pts rit-wc">WC {x.wc}<br />{x.strong}+</span>
            </button>
          ))}
        </div>
      </>
    ),
    back: { label: 'Back', onClick: () => setRit({}) },
    main: done,
  };
  return {
    body: (
      <>
        {head(r!.name, `${r!.side === 'enemy' ? 'Tap an enemy' : 'Tap a friendly unit'} within ${c!.range}"`)}
        {targets.length ? (
          <div className="chip-picks">{targets.map((t) => <button key={t.id} type="button" data-spot={t.id} className={`chip-pick ${rit.target === t.id ? 'on' : ''}`} aria-pressed={rit.target === t.id} onClick={() => setRit({ ...rit, target: t.id })}>{t.name}</button>)}</div>
        ) : <div className="hint">No unit in range and in sight (a ruin or wall in between blocks sight; a ruin your unit stands in does not)</div>}
      </>
    ),
    back: { label: 'Back', onClick: () => setRit({ model: rit.model }) },
    main: {
      label: 'Roll 2D6', note: `WC ${r!.wc}`, disabled: !rit.target, onClick: () => {
        const res = act((g) => beginRitual(g, p, c!.model.id, r!.id, rit.target));
        if (res?.error) flash(res.error);
        else setRit({});
      },
    },
  };
}
