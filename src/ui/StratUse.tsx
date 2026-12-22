// One stratagem ready to use: the unit, the option ("select either ..."), the enemy unit, then Use in the bar. Drawn by
// the Stratagem list and by the prompt the game opens at a stratagem's moment ("just after an enemy unit has shot").
import { useEffect, useRef, useState } from 'react';
import { alive, onBoard, stratCost, type ReactCtx } from '../engine/state';
import type { GameState, PlayerId, StratagemData, UnitState } from '../engine/types';
import { stratagemBlock, stratChoices, stratEnemies, type StratRule, type StratUse as Use } from '../rules-engine/stratagems';
import { DockMain } from './battle/MainButton';
import { Icon } from './Icon';
import { StratRows } from './RuleTable';
import { UnitTile } from './UnitTile';

/** The data writes names in capitals; the screen reads them as words ("Armour of Contempt"). */
export const stratName = (st: { name: string }) => (st.name !== st.name.toUpperCase() ? st.name
  : st.name.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m) => m.toUpperCase()).replace(/ (Of|The|And|In|To|A|On|For)\b/g, (w) => w.toLowerCase()));

/** "Always use it, without asking", for a stratagem the game asks about. */
export function AlwaysUse({ name, on, onToggle }: { name: string; on: boolean; onToggle: () => void }) {
  return (
    <div className="strat-auto">
      <span className="grow">Always use it when its moment comes, without asking</span>
      <button type="button" className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={`Always use ${name}`} onClick={onToggle}><i /></button>
    </div>
  );
}

export function StratUse({ s, p, st, rule, units, ctx, react, onUse, onMark, mapPick }: {
  s: GameState; p: PlayerId; st: StratagemData; rule: StratRule;
  /** units it can be used on (own units, or units in Reserves / just destroyed) */
  units: UnitState[];
  ctx?: ReactCtx; react?: boolean;
  onUse: (unitId: string | undefined, use: Use) => void;
  /** the units picked here, so the board can ring them (empty again when the card goes away) */
  onMark: (key: string, ids: string[]) => void;
  /** a unit the player tapped on the map: it is picked (or taken off again) here as if its tile was pressed */
  mapPick: { id: string; n: number } | null;
}) {
  const [unitId, setUnitId] = useState<string>(units.length === 1 ? units[0].id : '');
  const [choice, setChoice] = useState<number | undefined>(undefined);
  const [enemyId, setEnemyId] = useState<string>('');
  const [extra, setExtra] = useState<string[]>([]);
  const putsInReserves = !!rule.do?.some((a) => a.reserves);
  const unit = units.find((u) => u.id === unitId);
  const why = units.length && !unit ? 'Pick a unit' : stratagemBlock(s, p, st, unit, { react, ctx });
  const cost = stratCost(s, st.id, unit?.owner === p && onBoard(unit) ? unit : undefined, st.cp);
  const choices = stratChoices(s, rule, unit);
  const enemies = rule.enemy && !rule.enemy.all ? stratEnemies(s, p, rule, unit, ctx) : [];
  const pickedChoice = choice ?? (choices.length === 1 ? choices[0].i : undefined);
  const needChoice = choices.length > 1 && pickedChoice === undefined;
  const pickedEnemy = enemies.find((e) => e.id === enemyId) ?? (enemies.length === 1 ? enemies[0] : undefined);
  const needEnemy = enemies.length > 1 && !pickedEnemy;

  // Guerrilla Tactics: "up to two PHOBOS and/or SCOUT SQUAD units"
  const extraOk = (u: UnitState) => !!rule.extraTargets && u.id !== unitId
    && (!rule.extraTargets.kw || [unit, u].every((x) => x && rule.extraTargets!.kw!.some((k0) => k0.split('|').some((k) => x.keywords.includes(k) || (x.sources ?? [x.name]).some((n) => n.toUpperCase() === k)))))
    && [unit, u].every((x) => x && !rule.extraTargets!.notKw?.some((k) => x.keywords.includes(k)));
  const more = unit && rule.extraTargets ? rule.extraTargets.count - 1 - extra.length : 0;

  // a unit pressed (its tile, or the unit on the map): tapping a picked unit takes it off again, the main one with its extras
  const pick = (u: UnitState) => {
    if (u.id === unitId) { setUnitId(''); setExtra([]); setChoice(undefined); setEnemyId(''); return; }
    if (extra.includes(u.id)) { setExtra(extra.filter((x) => x !== u.id)); return; }
    if (extraOk(u) && more > 0) { setExtra([...extra, u.id]); return; }
    setUnitId(u.id); setExtra([]); setChoice(undefined); setEnemyId('');
  };
  useEffect(() => {
    const u = mapPick && units.find((x) => x.id === mapPick.id), e = mapPick && enemies.find((x) => x.id === mapPick.id);
    if (u) pick(u); else if (e) setEnemyId(e.id === enemyId ? '' : e.id);
  }, [mapPick?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // the board rings what is picked here, and nothing once the card is gone
  const markRef = useRef(onMark);
  markRef.current = onMark;
  const marked = [unitId, ...extra, pickedEnemy?.id ?? ''].filter(Boolean).join(',');
  useEffect(() => { markRef.current(st.id, marked ? marked.split(',') : []); }, [marked, st.id]);
  useEffect(() => () => markRef.current(st.id, []), [st.id]);

  const on = [unit?.name, extra.length > 0 && `${extra.length} more`, pickedEnemy && `at ${pickedEnemy.name}`].filter(Boolean).join(', ');
  const need = why ?? (needChoice ? 'Pick an option' : needEnemy ? 'Pick an enemy unit' : null);
  return (
    <>
      {units.length > 1 && (
        <div className="unit-strip" role="group" aria-label="Your units">
          {units.map((u) => <UnitTile key={u.id} u={u} on={unitId === u.id} second={extra.includes(u.id)} tag={u.status === 'reserves' ? 'Reserves' : !alive(u).length ? 'destroyed' : putsInReserves ? `${u.pts} pts` : undefined} onClick={() => pick(u)} />)}
        </div>
      )}
      {more > 0 && units.some((u) => !extra.includes(u.id) && extraOk(u)) && <p className="stat-line">You can pick {more} more</p>}
      {choices.length > 1 && (
        <div className="chip-picks" role="group" aria-label="Options">
          {choices.map(({ o, i }) => <button key={i} type="button" className={`chip-pick ${pickedChoice === i ? 'on' : ''}`} aria-pressed={pickedChoice === i} onClick={() => setChoice(pickedChoice === i ? undefined : i)}>{o.label}</button>)}
        </div>
      )}
      {enemies.length > 1 && (
        <div className="unit-strip" role="group" aria-label="Enemy units">
          {enemies.map((e) => <UnitTile key={e.id} u={e} on={pickedEnemy === e} onClick={() => setEnemyId(pickedEnemy === e ? '' : e.id)} />)}
        </div>
      )}
      <details className="more-rule"><summary>Full rule <Icon name="down" size={14} /></summary><StratRows text={st.text} /></details>
      <DockMain label="Use" note={need ?? `${on ? `${on}, ` : ''}${cost} CP`} disabled={!!need} onClick={() => onUse(unit?.id, { choice: pickedChoice, enemyId: pickedEnemy?.id, extraIds: extra })} />
    </>
  );
}
