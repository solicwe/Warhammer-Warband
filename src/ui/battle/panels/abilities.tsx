// The abilities a player presses: one row each, with what it does and a button that uses it. The full rule is a tap away.
import { decides } from '../../../ai/autoPlay';
import { alive, unitById } from '../../../engine/state';
import type { PlayerId, UnitState } from '../../../engine/types';
import { isMelee } from '../../../engine/weapons';
import { canMakePact, madePact, makeDarkPact, type PactPick } from '../../../factions/darkPacts';
import { guards, manualActs, type ManualAct, type Trigger } from '../../../rules-engine/activations';
import { actId, setAsking } from '../../../rules-engine/stratagems';
import { abilityRuleText, RuleText } from '../../RuleText';
import { actGroups, actNames } from '../shared';
import type { Battle } from '../useBattle';
import { Ask } from './parts';

const LIMIT: Record<string, string> = { battle: 'Once per battle', round: 'Once per battle round', turn: 'Once per turn', phase: 'Once per phase' };
const optionName = (label: string) => (label.split(':')[0] || label).replace(/\s*\(.*\)\s*$/, '').trim();
/** What it does, without the ability's own name in front of it. */
export const effect = (label: string, name: string) => { const [first, ...rest] = label.split(': '), t = rest.length && name.toLowerCase().startsWith(first.toLowerCase().slice(0, 8)) ? rest.join(': ') : label; return t.charAt(0).toUpperCase() + t.slice(1); };

/** One row for each ability of the list. `one`: all of one unit, so its name is left out; `asked`: the game stopped to ask about them. */
function rows(g: Battle, list: ManualAct[], { one, asked }: { one?: boolean; asked?: boolean } = {}) {
  const { s, act, flash, pressAbility, explain, setExplain, actPick, setActPick, unitTile } = g;
  if (!list.length) return null;
  const guns = (m: ManualAct) => { const pw = m.def.spec.pickWeapon; return pw ? [...new Set(alive(m.def.holder).flatMap((x) => x.weapons).filter((w) => w.profiles?.length && isMelee(w.profiles[0]) === (pw === 'melee')).map((w) => w.name))] : []; };
  const asksTarget = (m: ManualAct) => { const t = m.def.spec.target; return !!t && t.side !== 'self' && !t.each && t.count === undefined && m.targets.length > 1; };
  const press = (m: ManualAct) => {
    const k = `${m.def.holder.id}|${m.def.key}`;
    if (asksTarget(m) || guns(m).length > 1) setActPick(actPick === k ? null : k);
    else pressAbility(m, undefined, guns(m)[0]);
  };

  return (
    <div className="act-list" role="group" aria-label="Abilities you can use now">
      {actGroups(list).map(({ key, opts, title }) => {
        const { holder, name, spec } = opts[0].def;
        const several = opts.length > 1, open = explain === key;
        const picking = opts.find((m) => actPick === `${holder.id}|${m.def.key}`);
        const what = several ? opts.map((m) => optionName(m.label)).join(', ') : opts[0].why ?? effect(opts[0].label, title);
        const text = open && abilityRuleText(s, holder, name);
        return (
          <div key={key}>
            <div className="act-row">
              <button type="button" className="mv-text" aria-expanded={open} aria-label={`What is ${title}?`} onClick={() => setExplain(open ? null : key)}>
                <b>{title}</b>
                <span>{one ? what : `${holder.name}. ${what}`}</span>
              </button>
              {several
                ? <button type="button" className="pill-btn" aria-expanded={actPick === key} disabled={opts.every((m) => m.why)} onClick={() => setActPick(actPick === key || picking ? null : key)}>Choose</button>
                : <button type="button" className="pill-btn" disabled={!!opts[0].why} onClick={() => press(opts[0])}>Use</button>}
            </div>
            {several && (actPick === key || picking) && <div className="chip-picks">{opts.map((m) => <button key={m.def.key} type="button" className={`chip-pick ${m === picking ? 'on' : ''}`} disabled={!!m.why} title={m.why ?? m.label} onClick={() => press(m)}>{optionName(m.label)}</button>)}</div>}
            {picking && (guns(picking).length > 1
              ? <div className="chip-picks">{guns(picking).map((w) => <button key={w} type="button" className="chip-pick" onClick={() => pressAbility(picking, undefined, w)}>{w}</button>)}</div>
              : <div className="unit-strip">{picking.targets.map((x) => unitTile(x, () => pressAbility(picking, x.id)))}</div>)}
            {open && (
              <div className="act-text">
                {text && <RuleText text={text} />}
                {several && opts.map((m) => <div key={m.def.key}>{m.label}{m.why ? `: ${m.why}` : ''}</div>)}
                {spec.limit && LIMIT[spec.limit] && <div>{LIMIT[spec.limit]}</div>}
                {asked && <button type="button" className="chip-pick" onClick={() => { act((st) => setAsking(st, holder.owner, actId(name), 'never')); setExplain(null); flash('Not asked again. The Stratagem list turns it back on'); }}>Do not ask about it again</button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

const actsOf = (g: Battle, p: PlayerId) => (g.bots.includes(p) ? [] : p === g.actor ? g.acts : manualActs(g.s, p));

/** The abilities of the unit that is picked. */
export const unitAbilities = (g: Battle, u: UnitState, whens?: Trigger[]) => rows(g, actsOf(g, u.owner).filter((m) => m.def.holder.id === u.id && (!whens || whens.includes(m.def.spec.when))), { one: true });

/** The ones the game asks about at this moment. */
export const askedAbilities = (g: Battle, p: PlayerId, keys: { unitId: string; key: string }[]) => rows(g, actsOf(g, p).filter((m) => keys.some((a) => a.unitId === m.def.holder.id && a.key === m.def.key)), { asked: true });

/** What the whole army can press in this phase. Protections are left out: they are for the enemy's turn, where the game asks. */
export const readyActs = (g: Battle, whens: Trigger[], fits = (m: ManualAct) => !guards(m.def)) => g.acts.filter((m) => !m.why && whens.includes(m.def.spec.when) && fits(m));

/** The same as one row for when no unit is picked. It opens by itself when the player ends the phase with one of them unused. */
export const armyAbilities = (g: Battle, ready: ManualAct[]) => ready.length > 0
  && <Ask title="Abilities" now={actNames(ready).join(', ')} open={g.reminded === `${g.s.turn}:${g.s.phase}`}>{rows(g, ready)}</Ask>;

/** Chaos Space Marines: a Dark Pact when a unit is picked to shoot or fight. */
export function pactRow(g: Battle, u: UnitState) {
  const { s, act, bots } = g;
  if (madePact(s, u)) return <div className="hint">Dark Pact made this phase</div>;
  if (!decides(s, u.owner) || bots.includes(u.owner) || !canMakePact(s, u)) return null;
  const pact = (pick: PactPick) => act((st) => makeDarkPact(st, unitById(st, u.id), pick));
  return (
    <div className="act-list" role="group" aria-label="Dark Pact">
      <div className="act-row"><span className="mv-text"><b>Dark Pact</b><span>Leadership test. Failed: D3 mortal wounds</span></span></div>
      <div className="chip-picks">
        <button type="button" className="chip-pick" onClick={() => pact('lethal hits')}>Lethal Hits</button>
        <button type="button" className="chip-pick" onClick={() => pact('sustained hits 1')}>Sustained Hits 1</button>
      </div>
    </div>
  );
}
