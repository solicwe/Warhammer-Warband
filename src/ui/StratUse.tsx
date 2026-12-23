// One stratagem ready to use: the unit, the option ("select either ..."), the enemy unit, then Use in the bar. Drawn by
// the Stratagem list and by the prompt the game opens at a stratagem's moment ("just after an enemy unit has shot").
import { useEffect, useRef, useState } from 'react';
import { alive, onBoard, stratCost } from '../engine/state';
import type { GameState, PlayerId, ReactCtx, StratagemData, UnitState } from '../engine/types';
import { stratagemBlock, stratChoices, stratFoes, stratJoin, withChoice, type StratRule, type StratUse as Use } from '../rules-engine/stratagems';
import { DockMain } from './battle/MainButton';
import { Icon } from './Icon';
import { StratRows } from './RuleTable';
import { UnitTile } from './UnitTile';

/** The data writes names in capitals; the screen reads them as words ("Armour of Contempt"). */
export const stratName = (st: { name: string }) => (st.name !== st.name.toUpperCase() ? st.name
  : st.name.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m) => m.toUpperCase()).replace(/ (Of|The|And|In|To|A|On|For)\b/g, (w) => w.toLowerCase()));

export type NextTime = 'ask' | 'always' | 'never';
/** What the game does the next time this stratagem's moment comes. */
export function NextTimePick({ value, onPick }: { value: NextTime; onPick: (how: NextTime) => void }) {
  return (
    <div className="strat-auto">
      <span>Next time</span>
      <div className="seg grow" role="group" aria-label="The next time its moment comes">
        {([['ask', 'Ask me'], ['always', 'Just use it'], ['never', 'Do not ask']] as const).map(([k, t]) => <button key={k} type="button" className={value === k ? 'on' : ''} aria-pressed={value === k} onClick={() => onPick(k)}>{t}</button>)}
      </div>
    </div>
  );
}

export function StratUse({ s, p, st, rule, units, ctx, onUse, onMark, mapPick }: {
  s: GameState; p: PlayerId; st: StratagemData; rule: StratRule;
  /** units it can be used on (own units, or units in Reserves / just destroyed) */
  units: UnitState[];
  ctx?: ReactCtx;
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
  const why = units.length && !unit ? 'Pick a unit' : stratagemBlock(s, p, st, unit, { ctx });
  const cost = stratCost(s, st.id, unit?.owner === p && onBoard(unit) ? unit : undefined, st.cp);
  const choices = stratChoices(s, rule, unit);
  const pickedChoice = choice ?? (choices.length === 1 ? choices[0].i : undefined);
  // a card played on several units ("up to two …"): the ones picked, and those that can still join them
  const chosen = withChoice(rule, pickedChoice), picked = unit ? [unit, ...s.units.filter((u) => extra.includes(u.id))] : [];
  const joins = stratJoin(s, p, st, chosen, picked, ctx), tiles = [...units, ...[...picked, ...joins].filter((u) => !units.includes(u))];
  const enemies = rule.enemy && !rule.enemy.all ? stratFoes(s, p, rule, picked, ctx) : [];
  const needChoice = choices.length > 1 && pickedChoice === undefined;
  const pickedEnemy = enemies.find((e) => e.id === enemyId) ?? (enemies.length === 1 ? enemies[0] : undefined);
  const needEnemy = enemies.length > 1 && !pickedEnemy;

  // a unit pressed (its tile, or the unit on the map): tapping a picked unit takes it off again, the main one with its extras
  const pick = (u: UnitState) => {
    if (u.id === unitId) { setUnitId(''); setExtra([]); setChoice(undefined); setEnemyId(''); return; }
    if (extra.includes(u.id)) { setExtra(extra.filter((x) => x !== u.id)); return; }
    if (joins.includes(u)) { setExtra([...extra, u.id]); return; }
    setUnitId(u.id); setExtra([]); setChoice(undefined); setEnemyId('');
  };
  useEffect(() => {
    const u = mapPick && tiles.find((x) => x.id === mapPick.id), e = mapPick && enemies.find((x) => x.id === mapPick.id);
    if (u) pick(u); else if (e) setEnemyId(e.id === enemyId ? '' : e.id);
  }, [mapPick?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // the board rings what is picked here, and nothing once the card is gone
  const markRef = useRef(onMark);
  markRef.current = onMark;
  const marked = [unitId, ...extra, pickedEnemy?.id ?? ''].filter(Boolean).join(',');
  useEffect(() => { markRef.current(st.id, marked ? marked.split(',') : []); }, [marked, st.id]);
  useEffect(() => () => markRef.current(st.id, []), [st.id]);

  const on = [extra.length ? `${picked.length} units` : unit?.name, pickedEnemy && `${rule.enemy?.ours ? 'for' : 'at'} ${pickedEnemy.name}`].filter(Boolean).join(' ');
  const need = why ?? (needChoice ? 'Pick an option' : picked.length && picked.length < (chosen.several?.min ?? 1) ? 'Pick one more unit' : needEnemy ? (rule.enemy?.ours ? 'Pick the unit it is for' : 'Pick an enemy unit') : null);
  return (
    <>
      {tiles.length > 1 && (
        <div className="unit-strip" role="group" aria-label="Your units">
          {tiles.map((u) => <UnitTile key={u.id} u={u} on={picked.includes(u)} tag={u.status === 'reserves' ? 'Reserves' : !alive(u).length ? 'destroyed' : putsInReserves ? `${u.pts} pts` : undefined} onClick={() => pick(u)} />)}
        </div>
      )}
      {joins.length > 0 && picked.length >= chosen.several!.min && <p className="stat-line">You can add {Math.min(joins.length, chosen.several!.max - picked.length)} more</p>}
      {choices.length > 1 && (
        <div className="chip-picks" role="group" aria-label="Options">
          {choices.map(({ o, i }) => <button key={i} type="button" className={`chip-pick ${pickedChoice === i ? 'on' : ''}`} aria-pressed={pickedChoice === i} onClick={() => { setChoice(pickedChoice === i ? undefined : i); setExtra([]); }}>{o.label}</button>)}
        </div>
      )}
      {enemies.length > 1 && (
        <div className="unit-strip" role="group" aria-label={rule.enemy?.ours ? 'Friendly units' : 'Enemy units'}>
          {enemies.map((e) => <UnitTile key={e.id} u={e} on={pickedEnemy === e} onClick={() => setEnemyId(pickedEnemy === e ? '' : e.id)} />)}
        </div>
      )}
      <details className="more-rule"><summary>Full rule <Icon name="down" size={14} /></summary><StratRows text={st.text} /></details>
      <DockMain label="Use" note={need ?? `${on ? `${on}, ` : ''}${cost} CP`} disabled={!!need} onClick={() => onUse(unit?.id, { choice: pickedChoice, enemyId: pickedEnemy?.id, extraIds: extra })} />
    </>
  );
}
