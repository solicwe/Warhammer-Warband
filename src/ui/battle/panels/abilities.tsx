// The abilities a player presses: one row each, with what it does and a button that uses it. The full rule is a tap away.
import { decides } from '../../../ai/autoPlay';
import { alive, unitById } from '../../../engine/state';
import type { PlayerId, UnitState } from '../../../engine/types';
import { isMelee } from '../../../engine/weapons';
import { canMakePact, madePact, makeDarkPact, type PactPick } from '../../../factions/darkPacts';
import { manualActs, useActByKey, type ManualAct, type Trigger } from '../../../rules-engine/activations';
import { abilityRuleText, RuleText } from '../../RuleText';
import type { Battle } from '../useBattle';

const LIMIT: Record<string, string> = { battle: 'Once per battle', round: 'Once per battle round', turn: 'Once per turn', phase: 'Once per phase' };
const shortName = (n: string) => n.replace(/\s*\((?:once|psychic|psyker|first|aura)[^)]*\)\s*$/i, '');
const optionName = (label: string) => (label.split(':')[0] || label).replace(/\s*\(.*\)\s*$/, '').trim();
/** What it does, without the ability's own name in front of it. */
const effect = (label: string, name: string) => { const [first, ...rest] = label.split(': '); return rest.length && name.toLowerCase().startsWith(first.toLowerCase().slice(0, 8)) ? rest.join(': ') : label; };

export function abilityRows(g: Battle, p: PlayerId, only: { unitId?: string; whens?: Trigger[] } = {}) {
  const { s, act, bots, flash, explain, setExplain, actPick, setActPick, unitTile } = g;
  if (bots.includes(p)) return null;
  const list = manualActs(s, p).filter((m) => (!only.unitId || m.def.holder.id === only.unitId) && (!only.whens || only.whens.includes(m.def.spec.when)));
  if (!list.length) return null;
  const groups = new Map<string, ManualAct[]>();
  for (const m of list) { const k = `${m.def.holder.id}|${m.def.name}`; groups.set(k, [...(groups.get(k) ?? []), m]); }

  const guns = (m: ManualAct) => { const pw = m.def.spec.pickWeapon; return pw ? [...new Set(alive(m.def.holder).flatMap((x) => x.weapons).filter((w) => w.profiles?.length && isMelee(w.profiles[0]) === (pw === 'melee')).map((w) => w.name))] : []; };
  const asksTarget = (m: ManualAct) => { const t = m.def.spec.target; return !!t && t.side !== 'self' && !t.each && m.targets.length > 1; };
  const use = (m: ManualAct, targetId?: string, weapon?: string) => {
    const err = act((st) => useActByKey(st, m.def.holder.id, m.def.key, targetId, weapon));
    setActPick(null);
    flash(err ?? `${m.def.holder.name}: ${shortName(m.def.name)}`);
  };
  const press = (m: ManualAct) => {
    const k = `${m.def.holder.id}|${m.def.key}`;
    if (asksTarget(m) || guns(m).length > 1) setActPick(actPick === k ? null : k);
    else use(m, m.targets[0]?.id, guns(m)[0]);
  };

  return (
    <div className="act-list" role="group" aria-label="Abilities you can use now">
      {[...groups].map(([key, opts]) => {
        const { holder, name, spec } = opts[0].def;
        const several = opts.length > 1, open = explain === key;
        const picking = opts.find((m) => actPick === `${holder.id}|${m.def.key}`);
        const what = several ? opts.map((m) => optionName(m.label)).join(', ') : opts[0].why ?? effect(opts[0].label, name);
        const text = open && abilityRuleText(s, holder, name);
        return (
          <div key={key}>
            <div className="act-row">
              <button type="button" className="mv-text" aria-expanded={open} aria-label={`What is ${shortName(name)}?`} onClick={() => setExplain(open ? null : key)}>
                <b>{shortName(name)}</b>
                <span>{only.unitId ? what : `${holder.name}. ${what}`}</span>
              </button>
              {several
                ? <button type="button" className="pill-btn" aria-expanded={actPick === key} disabled={opts.every((m) => m.why)} onClick={() => setActPick(actPick === key || picking ? null : key)}>Choose</button>
                : <button type="button" className="pill-btn" disabled={!!opts[0].why} onClick={() => press(opts[0])}>Use</button>}
            </div>
            {several && (actPick === key || picking) && <div className="chip-picks">{opts.map((m) => <button key={m.def.key} type="button" className={`chip-pick ${m === picking ? 'on' : ''}`} disabled={!!m.why} title={m.why ?? m.label} onClick={() => press(m)}>{optionName(m.label)}</button>)}</div>}
            {picking && (guns(picking).length > 1
              ? <div className="chip-picks">{guns(picking).map((w) => <button key={w} type="button" className="chip-pick" onClick={() => use(picking, picking.targets[0]?.id, w)}>{w}</button>)}</div>
              : <div className="unit-strip">{picking.targets.map((x) => unitTile(x, () => use(picking, x.id)))}</div>)}
            {open && (
              <div className="act-text">
                {text && <RuleText text={text} />}
                {several && opts.map((m) => <div key={m.def.key}>{m.label}{m.why ? `: ${m.why}` : ''}</div>)}
                {spec.limit && LIMIT[spec.limit] && <div>{LIMIT[spec.limit]}</div>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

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
