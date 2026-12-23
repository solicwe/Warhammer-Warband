// A rule says "select one …": what it does and what can be picked, as tiles, chips or rows. Units and objectives can
// also be tapped on the map. The best is picked already, so one press is enough.
import { answerPick } from '../../../engine/game';
import { objName } from '../../../engine/missions';
import { phaseKey } from '../../../engine/state';
import type { GameState, Window } from '../../../engine/types';
import { actAsked } from '../../../rules-engine/activations';
import { abilityRuleText, RuleText } from '../../RuleText';
import { Icon } from '../../Icon';
import { stratName } from '../../StratUse';
import { showPicked } from '../../UnitTile';
import type { Dock } from '../dock';
import type { Battle } from '../useBattle';
import { effect } from './abilities';
import { head } from './parts';

type Pick = Omit<Extract<Window, { kind: 'pick' }>, 'kind'>;
/** A question of a Detachment has the name of its rule ("Worthy Foes"), not of the Detachment. */
const detRule = (s: GameState, w: Pick) => { const r = s.players[w.player].detachments.find((d) => d.name === w.rule)?.rules; return r?.length === 1 ? r[0] : undefined; };
const ruleName = (s: GameState, w: Pick) => detRule(s, w)?.name ?? stratName({ name: w.rule });
const pickName = (s: GameState, w: Pick, id: string) => (w.of === 'unit' ? s.units.find((u) => u.id === id)!.name : w.of === 'objective' ? `Objective ${objName(s, s.objectives.find((o) => o.id === id)!)}` : w.names![id]);

/** What the player picked in this phase: it stays on the sheet after the question is gone. */
export function pickedRows(s: GameState) {
  const rows = (s.picked ?? []).filter((x) => x.at === phaseKey(s));
  return rows.length > 0 && (
    <div className="form-list">
      {rows.map(({ q, ids }, i) => (
        <div key={i} className="form-row" data-spot={q.of === 'unit' ? ids.join(',') : undefined}>
          <span className="grow form-text"><b>{ruleName(s, q)}</b><small>{ids.map((id) => pickName(s, q, id)).join(', ')}</small></span>
        </div>
      ))}
    </div>
  );
}

export function pickPanel(g: Battle, w: Extract<Window, { kind: 'pick' }>): Dock {
  const { s, act, U, unitTile, chosen, choose } = g;
  const det = s.players[w.player].detachments.some((d) => d.name === w.rule);
  const by = w.by && !det ? U(w.by) : undefined, n = w.n ?? 1;
  const all = !!w.optional && w.ids.length <= n; // nothing to choose: only whether to use it now
  const label = w.text ?? (w.act ? actAsked(s, w)?.spec.label : undefined);
  const text = !label && (detRule(s, w)?.text ?? (w.by && abilityRuleText(s, U(w.by), w.rule)));
  const name = (id: string) => pickName(s, w, id);
  const answer = (ids: string[] | null) => act((st) => answerPick(st, ids));
  return {
    body: (
      <>
        {head(ruleName(s, w), <>{by && !(all && w.ids[0] === by.id) && !label?.includes(by.name) ? `${by.name}. ` : ''}{label ? effect(label, w.rule) : !all && (n > 1 ? `Pick up to ${n}` : 'Pick one')}</>)}
        {text && <div className="act-text"><RuleText text={text} /></div>}
        {w.of === 'unit' ? <div className="unit-strip">{w.ids.map((id) => unitTile(U(id), () => { if (!all) choose(id); }, undefined, chosen.includes(id)))}</div>
          : w.of === 'objective' ? <div className="chip-picks">{w.ids.map((id) => <button key={id} ref={chosen.includes(id) ? showPicked : undefined} type="button" className={`chip-pick ${chosen.includes(id) ? 'on' : ''}`} aria-pressed={chosen.includes(id)} onClick={() => choose(id)}>{name(id)}</button>)}</div>
          : (
            <div className="form-list">
              {w.ids.map((id) => (
                <button key={id} type="button" className={`form-row ${chosen.includes(id) ? 'on' : ''}`} aria-pressed={chosen.includes(id)} onClick={() => choose(id)}>
                  <span className="form-tick" aria-hidden="true">{chosen.includes(id) && <Icon name="check" size={16} />}</span>
                  <span className="grow form-text"><b>{name(id)}</b></span>
                </button>
              ))}
            </div>
          )}
      </>
    ),
    back: w.optional ? { label: 'Not now', onClick: () => answer(null) } : undefined,
    main: { label: all ? 'Use' : 'Choose', note: chosen.length > 1 ? `${chosen.length} picked` : chosen.length ? name(chosen[0]) : `Pick ${n > 1 ? `up to ${n}` : 'one'}`, disabled: !chosen.length, onClick: () => answer(chosen) },
  };
}
