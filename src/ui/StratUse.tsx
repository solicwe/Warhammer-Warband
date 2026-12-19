// One detachment stratagem, ready to use: pick the unit, the option ("select either …"), the enemy unit, then use it.
// Shared by the Stratagem tray and the prompt the game opens at a stratagem's moment ("just after an enemy unit has shot").
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PhaseChips, StratRows, phasesOf, turnText } from './RuleTable';
import { alive, onBoard, stratCost, type ReactCtx } from '../engine/state';
import { EFFECT_LABEL, stratagemBlock, stratChoices, stratEnemies, stratagemShortSummary, type StratRule, type StratUse as Use } from '../rules-engine/stratagems';
import type { GameState, PlayerId, StratagemData, UnitState } from '../engine/types';
import { Icon } from './Icon';

const short = (n: string) => (n.length > 22 ? n.slice(0, 21) + '…' : n);

export function StratUseCard({ s, p, st, rule, detachment, units, ctx, react, bot, auto, onAuto, onUse, onMark, mapPick }: {
  s: GameState; p: PlayerId; st: StratagemData; rule: StratRule; detachment: string;
  /** units it can be used on (own units, or units in Reserves / just destroyed) */
  units: UnitState[];
  ctx?: ReactCtx; react?: boolean; bot?: boolean;
  auto?: boolean; onAuto?: () => void;
  onUse: (unitId: string | undefined, use: Use) => void;
  /** the units this card has picked, so the board can ring them (empty again when the card goes away) */
  onMark?: (key: string, ids: string[]) => void;
  /** a unit the player tapped on the map: it is picked (or taken off again) here as if its pill was pressed */
  mapPick?: { id: string; n: number } | null;
}) {
  const [unitId, setUnitId] = useState<string>(units.length === 1 ? units[0].id : '');
  const [choice, setChoice] = useState<number | undefined>(undefined);
  const [enemyId, setEnemyId] = useState<string>('');
  const [extra, setExtra] = useState<string[]>([]);
  const putsInReserves = !!rule.do?.some((a) => a.reserves);
  const unit = units.find((u) => u.id === unitId);
  const why = stratagemBlock(s, p, st, unit, { react, ctx });
  const timingOk = !why || /Select a target|Must be one of your units|Select an enemy unit|Not enough CP|TARGET|does not qualify|No enemy unit/.test(why);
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

  // a unit pressed (its pill, or the unit on the map): tapping a picked unit takes it off again, the main one with its extras
  const pick = (u: UnitState) => {
    if (u.id === unitId) { setUnitId(''); setExtra([]); setChoice(undefined); setEnemyId(''); return; }
    if (extra.includes(u.id)) { setExtra(extra.filter((x) => x !== u.id)); return; }
    if (unitId && extraOk(u) && extra.length < (rule.extraTargets?.count ?? 1) - 1) { setExtra([...extra, u.id]); return; }
    setUnitId(u.id); setExtra([]); setChoice(undefined); setEnemyId('');
  };
  useEffect(() => {
    const u = mapPick && units.find((x) => x.id === mapPick.id);
    if (u) pick(u);
  }, [mapPick?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // the board rings what is picked here, and nothing once the card is gone
  const markRef = useRef(onMark);
  markRef.current = onMark;
  const marked = [unitId, ...extra, pickedEnemy?.id ?? ''].filter(Boolean).join(',');
  useEffect(() => { markRef.current?.(st.id, marked ? marked.split(',') : []); }, [marked, st.id]);
  useEffect(() => () => markRef.current?.(st.id, []), [st.id]);


  // Construct structured CTA labels
  let ctaPrimary = `Use ${st.name}`;
  let ctaSecondary: ReactNode = null;

  if (why) {
    ctaPrimary = 'Unavailable';
    ctaSecondary = <span className="strat-cta-msg">{why}</span>;
  } else if (needChoice) {
    ctaPrimary = `Use ${st.name}`;
    ctaSecondary = <span className="strat-cta-msg">Select an option above</span>;
  } else if (needEnemy) {
    ctaPrimary = `Use ${st.name}`;
    ctaSecondary = <span className="strat-cta-msg">Select an enemy target above</span>;
  } else if (unit) {
    ctaPrimary = `Use ${st.name}`;
    ctaSecondary = (
      <span className="strat-cta-target" title={unit.name}>
        <Icon name="next" size={11} className="strat-cta-arrow" />
        <span>Target: <b>{unit.name}</b></span>
        {unit.status === 'reserves' && <span className="strat-cta-sub">(Reserves)</span>}
        {!alive(unit).length && <span className="strat-cta-sub">(Destroyed)</span>}
        {extra.length > 0 && <span className="strat-cta-sub">(+{extra.length} more)</span>}
        {pickedEnemy && <span className="strat-cta-sub">• vs {pickedEnemy.name}</span>}
      </span>
    );
  } else {
    ctaPrimary = `Use ${st.name}`;
    ctaSecondary = (
      <span className="strat-cta-target">
        <Icon name="next" size={11} className="strat-cta-arrow" />
        <span>Activate Stratagem</span>
      </span>
    );
  }

  return (
    <div className={`strat-card ph-edge-${phasesOf(st.phase, st.text)[0] ?? 'passive'} ${timingOk ? '' : 'off'}`}>
      {/* 1. Header & Metadata Section */}
      <div className="strat-head">
        <div className="strat-title-row">
          <div className="strat-title" title={st.name}>
            {st.name}
          </div>
          <div className="strat-cp-badge">
            {cost !== st.cp && <span className="strat-cp-orig">{st.cp}</span>}
            <span>{cost}CP</span>
          </div>
        </div>

        <div className="strat-meta-row">
          <div className="rl-meta">
            <PhaseChips phases={phasesOf(st.phase, st.text)} />
            {st.turn && <span className="rl-dot">{turnText(st.turn)}</span>}
            <span className="rl-dot">{detachment}</span>
          </div>

          <div className="strat-badges-wrap">
            <span className={`strat-pill ${rule.status === 'auto' || !rule.status ? 'auto' : rule.status === 'partial' ? 'partial' : 'manual'}`}>
              {rule.status === 'auto' || !rule.status ? (
                'Automated'
              ) : rule.status === 'partial' ? (
                <><Icon name="partial" size={11} /> Mostly automated</>
              ) : (
                'Resolve as written'
              )}
            </span>
            {(rule.buffs ?? []).map((k) => (
              <span key={k} className="strat-pill buff">{EFFECT_LABEL[k] ?? k}</span>
            ))}
          </div>
        </div>

        {rule.note && <div className="strat-note">{rule.note}</div>}
      </div>

      <div className="strat-summary">{stratagemShortSummary(st, rule)}</div>

      {/* 2. Collapsible <details> Accordion for verbose WHEN, TARGET, EFFECT text */}
      <details className="strat-details-accordion">
        <summary>
          <Icon name="down" size={12} />
          <span>Full rule</span>
        </summary>
        <StratRows text={st.text} />
      </details>

      {/* Bot notification */}
      {timingOk && bot && (
        <div className="strat-bot-hint">
          <Icon name="bot" size={14} />
          <span>The bot decides when to use this Stratagem</span>
        </div>
      )}

      {/* Interactive Selection & Primary Action Button */}
      {timingOk && !bot && (
        <>
          {units.length > 1 && (
            <div className="strat-pick-group">
              <div className="strat-pick-label">Select friendly target unit:</div>
              <div className="unit-strip">
                {units.map((u) => {
                  return (
                    <button
                      key={u.id}
                      type="button"
                      data-spot={u.id}
                      className={`unit-pill ${unitId === u.id ? 'sel' : extra.includes(u.id) ? 'sel2' : ''}`}
                      onClick={() => pick(u)}
                    >
                      <span className={`side-dot s${u.owner}`} aria-hidden="true" /> {short(u.name)}
                      {u.enhancements?.length > 0 && (
                        <span className="pill-enh pill-tag">
                          <Icon name="enhancement" size={11} />{u.enhancements.map((e) => e.name).join(', ')}
                        </span>
                      )}
                      {u.status === 'reserves' ? ' (Reserves)' : !alive(u).length ? ' (destroyed)' : ''}
                      {putsInReserves ? ` (${u.pts} pts)` : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {rule.extraTargets && unit && rule.extraTargets.count - 1 - extra.length > 0 && units.some((u) => !extra.includes(u.id) && extraOk(u)) && (
            <div className="tiny muted">
              You can select {rule.extraTargets.count - 1 - extra.length} more unit(s) (tap another unit)
            </div>
          )}

          {choices.length > 1 && (
            <div className="strat-pick-group">
              <div className="strat-pick-label">Select mode:</div>
              <div className="wg-chips">
                {choices.map(({ o, i }) => (
                  <button
                    key={i}
                    type="button"
                    className={pickedChoice === i ? 'on' : ''}
                    onClick={() => setChoice(pickedChoice === i ? undefined : i)}
                  >
                    {pickedChoice === i && <Icon name="check" size={14} />}{o.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {enemies.length > 1 && (
            <div className="strat-pick-group">
              <div className="strat-pick-label">Select enemy unit:</div>
              <div className="unit-strip">
                {enemies.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    data-spot={e.id}
                    className={`unit-pill ${pickedEnemy?.id === e.id ? 'sel' : ''}`}
                    onClick={() => setEnemyId(pickedEnemy?.id === e.id ? '' : e.id)}
                  >
                    <span className={`side-dot s${e.owner}`} aria-hidden="true" /> {short(e.name)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {enemies.length === 1 && (
            <div className="tiny muted" data-spot={enemies[0].id}>Enemy: <b>{enemies[0].name}</b></div>
          )}

          {/* 3. Primary Action Button (CTA) */}
          <button
            type="button"
            className="strat-cta-btn"
            disabled={!timingOk || !!why || needChoice || needEnemy}
            onClick={() => onUse(unit?.id, { choice: pickedChoice, enemyId: pickedEnemy?.id, extraIds: extra })}
          >
            <span className="strat-cta-primary">{ctaPrimary}</span>
            <span className="strat-cta-secondary">{ctaSecondary}</span>
          </button>

          {/* 4. Footer Auto-Use Setting */}
          {onAuto && (
            <div className="strat-footer-auto">
              <label className="strat-auto-label">
                <span className="strat-auto-text">Use automatically when it comes up (don't ask)</span>
                <div className="strat-switch-wrap">
                  <input
                    type="checkbox"
                    className="strat-switch-input"
                    checked={!!auto}
                    onChange={onAuto}
                  />
                  <span className={`strat-switch-track ${auto ? 'checked' : ''}`}>
                    <span className="strat-switch-thumb" />
                  </span>
                </div>
              </label>
            </div>
          )}
        </>
      )}

      {!timingOk && <div className="tiny muted">{why}</div>}
    </div>
  );
}
