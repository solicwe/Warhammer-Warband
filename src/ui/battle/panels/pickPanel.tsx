// A rule says "select one …": what it does and what can be picked, as tiles, chips or rows. Units and objectives can
// also be tapped on the map, and so can terrain areas and a point of the table. The best is picked already, so one press is enough.
import { MISSIONS } from '../../../engine/config';
import { answerPick } from '../../../engine/game';
import { dist } from '../../../engine/geometry';
import { objName } from '../../../engine/missions';
import { areaLetter, pointOf } from '../../../engine/picks';
import { phaseKey } from '../../../engine/state';
import { plural } from '../../../engine/text';
import type { GameState, Window } from '../../../engine/types';
import { actAsked } from '../../../rules-engine/activations';
import { abilityRuleText, RuleText } from '../../RuleText';
import { stratName } from '../../RuleTable';
import { showPicked } from '../../UnitTile';
import type { Dock } from '../dock';
import type { Battle } from '../useBattle';
import { effect } from './abilities';
import { head } from './parts';
import { cardIcon, ruleIcon } from '../../icons/choose';
import { Chip, Row } from '../../kit';

type Pick = Omit<Extract<Window, { kind: 'pick' }>, 'kind'>;
/** A question of a Detachment has the name of its rule ("Worthy Foes"), not of the Detachment. */
const detRule = (s: GameState, w: Pick) => { const r = s.players[w.player].detachments.find((d) => d.name === w.rule)?.rules; return r?.length === 1 ? r[0] : undefined; };
const ruleName = (s: GameState, w: Pick) => detRule(s, w)?.name ?? stratName({ name: w.rule });
function pickName(s: GameState, w: Pick, id: string) {
  if (w.of === 'unit') return s.units.find((u) => u.id === id)!.name;
  if (w.of === 'objective') return `Objective ${objName(s, s.objectives.find((o) => o.id === id)!)}`;
  if (w.of === 'area') return `Area ${areaLetter(w.ids, id)}`;
  if (w.of === 'option') return w.names![id];
  const at = pointOf(id), [o] = [...s.objectives].sort((a, b) => dist(a, at) - dist(b, at));
  return `${Math.round(dist(o, at))}" from objective ${s.objectives.indexOf(o) + 1}`;
}

/** What the player picked in this phase: it stays on the sheet after the question is gone. Not a card changed for another one: that card is back in the
 *  deck, and its row read as if there were still something to draw. */
export function pickedRows(s: GameState) {
  const rows = (s.picked ?? []).filter((x) => x.at === phaseKey(s) && x.q.key !== 'redraw');
  return rows.length > 0 && (
    <div className="list">
      {rows.map(({ q, ids }, i) => <Row key={i} spot={q.of === 'unit' ? ids.join(',') : undefined} title={ruleName(s, q)} sub={q.of === 'area' ? plural(ids.length, 'terrain area') : ids.map((id) => pickName(s, q, id)).join(', ')} />)}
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
  const card = MISSIONS.secondaries.find((c) => c.name === w.rule)?.id ?? Object.keys(MISSIONS.actions).find((id) => MISSIONS.actions[id].name === w.rule)
    ?? (MISSIONS.primaries.some((c) => c.name === w.rule) && s.players[w.player].disposition);
  const answer = (ids: string[] | null) => act((st) => answerPick(st, ids));
  return {
    float: w.of === 'point' ? g.tokenStick() : undefined,
    body: (
      <>
        {head(ruleName(s, w), <>{by && !(all && w.ids[0] === by.id) && !label?.includes(by.name) ? `${by.name}. ` : ''}{label ? effect(label, w.rule) : !all && (n > 1 ? `Pick up to ${n}` : 'Pick one')}</>, { icon: card ? cardIcon(card) : ruleIcon(text || label || '') })}
        {text && <div className="act-text"><RuleText text={text} /></div>}
        {w.of === 'unit' ? <div className="unit-strip">{w.ids.map((id) => unitTile(U(id), () => { if (!all) choose(id); }, undefined, chosen.includes(id)))}</div>
          : w.of === 'point' ? null
          : w.of !== 'option' ? <div className="chips">{w.ids.map((id) => <Chip key={id} ref={chosen.includes(id) ? showPicked : undefined} on={chosen.includes(id)} onClick={() => choose(id)}>{name(id)}</Chip>)}</div>
          : <div className="list">{w.ids.map((id) => <Row key={id} title={name(id)} on={chosen.includes(id)} onClick={() => choose(id)} />)}</div>}
      </>
    ),
    back: w.optional ? { label: 'Not now', onClick: () => answer(null) } : undefined,
    main: {
      label: all ? 'Use' : w.of === 'point' ? 'Set it here' : 'Choose', disabled: chosen.length < (w.exact ? n : 1), onClick: () => answer(chosen),
      note: w.exact ? `${chosen.length} of ${n} picked` : chosen.length > 1 ? `${chosen.length} picked` : chosen.length ? name(chosen[0]) : `Pick ${n > 1 ? `up to ${n}` : 'one'}`,
    },
  };
}
