// The abilities a player presses: one row each, with what it does and a button that uses it. The full rule is a tap away.
import { useState } from 'react';
import { decides } from '../../../ai/autoPlay';
import { alive, unitById } from '../../../engine/state';
import type { PlayerId, UnitState } from '../../../engine/types';
import { isMelee } from '../../../engine/weapons';
import { canMakePact, madePact, makeDarkPact, type PactPick } from '../../../factions/darkPacts';
import { guards, manualActs, type ManualAct, type Trigger } from '../../../rules-engine/activations';
import { actId, setAsking } from '../../../rules-engine/stratagems';
import { abilityRuleText, RuleText } from '../../RuleText';
import { actGroups, actNames, optionName } from '../shared';
import type { Battle } from '../useBattle';
import { ruleIcon } from '../../icons/choose';
import { Ask, Chip, Row } from '../../kit';

const LIMIT: Record<string, string> = { battle: 'Once per battle', round: 'Once per battle round', turn: 'Once per turn', phase: 'Once per phase' };
/** What it does, without the ability's own name in front of it. */
export const effect = (label: string, name: string) => { const [first, ...rest] = label.split(': '), t = rest.length && name.toLowerCase().startsWith(first.toLowerCase().slice(0, 8)) ? rest.join(': ') : label; return t.charAt(0).toUpperCase() + t.slice(1); };

/** `one`: the list is about one unit, so its name is left out; `asked`: the game stopped to ask about them. */
interface Where { one?: boolean; asked?: boolean }

/** One ability. `units`: what each unit that has it can press; with more than one, a strip under the row says who uses it. */
function Ability({ g, id, title, units, one, asked }: { g: Battle; id: string; title: string; units: ManualAct[][] } & Where) {
  const { s, act, flash, pressAbility, explain, setExplain, actPick, setActPick, unitTile } = g;
  const [who, setWho] = useState('');
  const opts = units.find(([m]) => m.def.holder.id === who) ?? units[0];
  const { holder, name, spec } = opts[0].def, several = opts.length > 1, open = explain === id;
  const picking = opts.find((m) => actPick === `${m.def.holder.id}|${m.def.key}`), choosing = !!picking || actPick === id, strip = units.length > 1 && !choosing;
  const what = several ? opts.map((m) => optionName(m.label)).join(', ') : opts[0].why ?? effect(opts[0].label, title);
  const rule = abilityRuleText(s, holder, name);
  const guns = (m: ManualAct) => { const pw = m.def.spec.pickWeapon; return pw ? [...new Set(alive(m.def.holder).flatMap((x) => x.weapons).filter((w) => w.profiles?.length && isMelee(w.profiles[0]) === (pw === 'melee')).map((w) => w.name))] : []; };
  const asksTarget = (m: ManualAct) => { const t = m.def.spec.target; return !!t && t.side !== 'self' && !t.each && t.count === undefined && m.targets.length > 1; };
  const press = (m: ManualAct) => {
    const k = `${m.def.holder.id}|${m.def.key}`;
    if (asksTarget(m) || guns(m).length > 1) setActPick(actPick === k ? null : k);
    else pressAbility(m, undefined, guns(m)[0]);
  };

  return (
    <div className="list-item">
      <div className="row-split">
        <Row title={title} icon={ruleIcon(rule || what, s.phase)} sub={one || strip ? what : `${holder.name}. ${what}`} label={`What is ${title}?`} open={open} onClick={() => setExplain(open ? null : id)} />
        {several
          ? <Chip aria-expanded={actPick === id} disabled={opts.every((m) => m.why)} onClick={() => setActPick(choosing ? null : id)}>Choose</Chip>
          : <Chip disabled={!!opts[0].why} onClick={() => press(opts[0])}>Use</Chip>}
      </div>
      {strip && <div className="unit-strip" role="group" aria-label={`Who uses ${title}`}>{units.map(([m]) => unitTile(m.def.holder, () => setWho(m.def.holder.id), undefined, m.def.holder.id === holder.id))}</div>}
      {several && choosing && <div className="chips">{opts.map((m) => <Chip key={m.def.key} on={m === picking} disabled={!!m.why} title={m.why ?? m.label} onClick={() => press(m)}>{optionName(m.label)}</Chip>)}</div>}
      {picking && (guns(picking).length > 1
        ? <div className="chips">{guns(picking).map((w) => <Chip key={w} onClick={() => pressAbility(picking, undefined, w)}>{w}</Chip>)}</div>
        : <div className="unit-strip">{picking.targets.map((x) => unitTile(x, () => pressAbility(picking, x.id)))}</div>)}
      {open && (
        <div className="act-text">
          {rule && <RuleText text={rule} />}
          {several && opts.map((m) => <div key={m.def.key}>{m.label}{m.why ? `: ${m.why}` : ''}</div>)}
          {spec.limit && LIMIT[spec.limit] && <div>{LIMIT[spec.limit]}</div>}
          {asked && <Chip onClick={() => { act((st) => setAsking(st, holder.owner, actId(name), 'never')); setExplain(null); flash('Not asked again. The Stratagem list turns it back on'); }}>Do not ask about it again</Chip>}
        </div>
      )}
    </div>
  );
}

const rows = (g: Battle, list: ManualAct[], where?: Where) => list.length > 0 && (
  <div className="list" role="group" aria-label="Abilities you can use now">
    {actGroups(list).map(({ key, title, units }) => <Ability key={key} g={g} id={key} title={title} units={units} {...where} />)}
  </div>
);

const actsOf = (g: Battle, p: PlayerId) => (g.bots.includes(p) ? [] : p === g.actor ? g.acts : manualActs(g.s, p));

/** The abilities of the unit that is picked. */
export const unitAbilities = (g: Battle, u: UnitState, whens?: Trigger[]) => rows(g, actsOf(g, u.owner).filter((m) => m.def.holder.id === u.id && (!whens || whens.includes(m.def.spec.when))), { one: true });

/** The ones the game asks about at this moment. */
export const askedAbilities = (g: Battle, p: PlayerId, keys: { unitId: string; key: string }[]) => rows(g, actsOf(g, p).filter((m) => keys.some((a) => a.unitId === m.def.holder.id && a.key === m.def.key)), { asked: true });

/** What the whole army can press in this phase. Protections are left out: they are for the enemy's turn, where the game asks. */
export const readyActs = (g: Battle, whens: Trigger[], fits = (m: ManualAct) => !guards(m.def)) => g.acts.filter((m) => !m.why && whens.includes(m.def.spec.when) && fits(m));

/** The same as one row for when no unit is picked. It opens by itself when the player ends the phase with one of them unused. */
export const armyAbilities = (g: Battle, ready: ManualAct[]) => ready.length > 0
  && <Ask title="Abilities" icon="character" now={actNames(ready).join(', ')} open={g.reminded === `${g.s.turn}:${g.s.phase}`}>{rows(g, ready)}</Ask>;

/** Chaos Space Marines: a Dark Pact when a unit is picked to shoot or fight. */
export function pactRow(g: Battle, u: UnitState) {
  const { s, act, bots } = g;
  if (madePact(s, u)) return <div className="hint">Dark Pact made this phase</div>;
  if (!decides(s, u.owner) || bots.includes(u.owner) || !canMakePact(s, u)) return null;
  const pact = (pick: PactPick) => act((st) => makeDarkPact(st, unitById(st, u.id), pick));
  return (
    <div className="list" role="group" aria-label="Dark Pact">
      <div className="list-item">
        <Row title="Dark Pact" icon="chaos" sub="Leadership test. Failed: D3 mortal wounds" />
        <div className="chips">
          <Chip onClick={() => pact('lethal hits')}>Lethal Hits</Chip>
          <Chip onClick={() => pact('sustained hits 1')}>Sustained Hits 1</Chip>
        </div>
      </div>
    </div>
  );
}
