// The attack being rolled, in the same panel as everything else: how many are left after each roll, the dice just thrown,
// and what can still change them. The button of the bar throws the next dice.
import { useEffect, useRef, useState } from 'react';
import {
  declineReroll, finishAttack, needToHit, needToSave, needToWound, NO_PRECISION, precisionOptions, rerollable, rerollAttackCount, resolveAll,
  setPrecisionTarget, stepAttack, toggleRerollPick, unfiredWeaponNames,
} from '../../../engine/attack';
import { concludeFight, questionUsed } from '../../../engine/game';
import { canUseStratagem, unitById } from '../../../engine/state';
import { plural } from '../../../engine/text';
import type { Die, PlayerId } from '../../../engine/types';
import { canUseFateDie } from '../../../factions/aeldari';
import { canPerformActOfFaith } from '../../../factions/sororitas';
import { freeDiceNow, useFreeDie } from '../../../rules-engine/activations';
import { unitDisplayName } from '../../loadout';
import { play } from '../../sfx';
import { UnitFace } from '../../UnitTile';
import type { Dock } from '../dock';
import { DockMain } from '../MainButton';
import type { Battle } from '../useBattle';
import { DieTile, RollSteps } from './parts';
import type { IconName } from '../../icons/Icon';
import { Chip } from '../../kit';

/** What a tap on a die does: a Command Re-roll, a free re-roll or "change to a 6" of an ability, a Miracle or Fate die in its place. */
type Tool = { k: 'cr' } | { k: 'free'; key: string } | { k: 'fate'; v: number; faith: boolean };

/** What changed the roll; the plain count of models and attacks is already in the numbers above. */
const notes = (...t: string[]) => [...new Set(t.flatMap((x) => x.split(' · ')).map((x) => x.trim()).filter((x) => x && !/^\d+ models? × A/.test(x)))].join(', ');
const first = (d: Die) => (d.rerolled ? d.orig ?? d.v : d.v);

function Rolls({ g }: { g: Battle }) {
  const { s, act, flash, bots, onTrayClose, onReroll, onActOfFaith, openStrats, showStrats } = g;
  const at = s.attack!, p = at.pools[Math.min(at.idx, at.pools.length - 1)], st = at.stage;
  const A = unitById(s, at.attackerId), T = unitById(s, at.targetId), fight = at.kind === 'fight';
  const done = st === 'done', attackerBot = bots.includes(A.owner);
  const auto = !!at.defenderRolls && attackerBot;

  // the dice on show are those of the roll before; they can be changed until the next ones are thrown
  const shown = st === 'wound' ? 'hit' as const : st === 'save' ? 'wound' as const : st === 'damage' ? 'save' as const : null;
  const dice = shown === 'hit' ? p.hits : shown === 'wound' ? p.wounds : shown === 'save' ? p.saves : [];
  const saves = needToSave(s), pending = done ? undefined : p.reroll;
  const roller = shown === 'save' ? T : A, mine = !!shown && !bots.includes(roller.owner);

  const [tool, setTool] = useState<Tool | null>(null);
  const stageKey = `${at.idx}${st}`;
  useEffect(() => setTool(null), [stageKey]);

  // a quick second tap must not throw the next dice before these were seen
  const [cool, setCool] = useState(false);
  const step = () => { setCool(true); window.setTimeout(() => setCool(false), 600); act((x) => stepAttack(x)); };
  const stepRef = useRef(step);
  stepRef.current = step;
  // the bot throws its own dice; the person is asked first when a stratagem fits this moment, and nothing moves while its card is open
  const nothing = (st === 'save' || st === 'damage') && !p.autoWounds && p.wounds.every((d) => d.o === 'fail');
  const botDice = auto && !done && s.window?.kind !== 'stratReaction' && !showStrats && (st === 'hit' || st === 'wound' || !!pending || nothing);
  useEffect(() => {
    if (!botDice) return;
    const t = window.setTimeout(() => stepRef.current(), st === 'hit' && at.idx === 0 ? 1800 : 900);
    return () => window.clearTimeout(t);
  }, [botDice, stageKey, !!pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const thrown = at.pools.reduce((a, q) => a + [q.hits, q.wounds, q.saves].reduce((b, r) => b + r.length + r.filter((d) => d.rerolled).length, 0), 0);
  const last = useRef(thrown);
  useEffect(() => {
    if (thrown > last.current) {
      if (shown === 'hit') {
        const w = `${p.weapon} ${p.profile.name}`;
        if (fight) play('melee');
        else if (p.autoHit || /flamer/i.test(w)) play('flamer');
        else if (/melta/i.test(w)) play('melta');
        else if (/plasma/i.test(w)) play('plasma');
        else if (/bolt/i.test(w)) play('bolt');
      }
      play('dice', Math.min(8, thrown - last.current));
      window.setTimeout(() => play('land'), 420);
    }
    last.current = thrown;
  }, [thrown]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (done) onTrayClose(); }, [done]); // eslint-disable-line react-hooks/exhaustive-deps
  if (done) return null;

  const hits = p.hits.filter((d) => d.o !== 'miss').length, wounds = p.wounds.filter((d) => d.o !== 'fail').length + p.autoWounds;
  const crits = p.hits.filter((d) => d.o === 'crit').length, dev = p.mortalFromDev.length;
  // the saves are settled model by model when the damage is dealt: until then a die counts as saved when it is enough for every model
  const saved = (d: Die) => d.o === 'saved' || (d.o === 'pass' && d.v >= saves[saves.length - 1]);
  const through = p.saves.filter((d) => !saved(d)).length + dev;
  const need = (n: number[]) => (n.length ? `${[...new Set(n.map((x) => (x > 6 ? 'none' : `${x}+`)))].join(' / ')}` : '');

  const crWhy = shown ? canUseStratagem(s, roller.owner, 'command-reroll', roller) : 'no dice';
  const free = mine && shown !== 'save' && !pending ? freeDiceNow(s).filter((f) => f.stage === shown) : [];
  const freeOn = tool?.k === 'free' ? free.find((f) => f.key === tool.key) : undefined;
  const failed = (d: Die) => (shown === 'hit' ? d.o === 'miss' : shown === 'wound' ? d.o === 'fail' : !saved(d));
  const canCr = mine && !pending && !crWhy && dice.some((d) => d.o !== 'auto' && !d.rerolled && failed(d)) && !(shown === 'hit' && (p.autoHit || p.noHitReroll));
  const faith = mine && !pending && canPerformActOfFaith(s, roller) ? s.players[roller.owner].miracleDice ?? [] : [];
  const fate = mine && !pending && canUseFateDie(s, roller) ? s.players[roller.owner].fateDice ?? [] : [];
  const dialogus = roller.models.some((m) => !m.dead && m.name.includes('Dialogus'));
  const attackCR = st === 'hit' && !attackerBot && !canUseStratagem(s, A.owner, 'command-reroll', A) ? (p.attackRolls ?? []).filter((r) => !r.rerolled) : [];
  const damageCR = (st === 'save' || st === 'damage') && !attackerBot && /d/i.test(p.damage) && (p.crDamage || !canUseStratagem(s, A.owner, 'command-reroll', A));
  const precise = (st === 'save' || st === 'damage') && !attackerBot && (p.precision || p.precisionOnCrit) ? precisionOptions(s, at, T) : [];
  const preciseOn = p.precisionTarget === NO_PRECISION ? undefined : precise.find((x) => x.models[0].id === p.precisionTarget) ?? precise[0];

  const pickable = (d: Die) => (pending ? !attackerBot && rerollable(p, d)
    : !mine || !tool || d.rerolled ? false
    : tool.k === 'cr' ? d.o !== 'auto'
    : tool.k === 'fate' ? true
    : freeOn?.kind === 'setSix' ? d.v !== 6 && d.o !== 'auto' : !!freeOn && failed(d));
  const tap = (i: number) => {
    if (pending) { act((x) => toggleRerollPick(x, i)); return; }
    if (!tool || !shown) return;
    if (tool.k === 'cr') onReroll(shown, i);
    else if (tool.k === 'fate') onActOfFaith(shown, i, tool.v, shown === 'save', !tool.faith);
    else { const e = act((x) => useFreeDie(x, tool.key, i)); if (e) flash(e); }
    setTool(null);
  };
  /** `on` left out: it acts at once. */
  const chip = (key: string, label: string, on: boolean | undefined, onClick: () => void, icon?: IconName) => <Chip key={key} icon={icon} on={on} onClick={onClick}>{label}</Chip>;
  const pickTool = (t: Tool, on: boolean) => () => setTool(on ? null : t);
  const cls = (d: Die) => (shown === 'save' ? (saved(d) ? 'saved' : 'dmg') : d.o);

  const chips = [
    pending && !attackerBot && pending.picks.length > 0 && chip('keep', 'Keep them all', undefined, () => act((x) => declineReroll(x))),
    canCr && chip('cr', 'Re-roll a die, 1 CP', tool?.k === 'cr', pickTool({ k: 'cr' }, tool?.k === 'cr'), 'dice'),
    ...free.map((f) => chip(f.key, `${f.name}: ${f.kind === 'setSix' ? 'change to a 6' : 're-roll'}`, freeOn === f, pickTool({ k: 'free', key: f.key }, freeOn === f), 'dice')),
    ...([[faith, true], [fate, false]] as const).flatMap(([pool, isFaith]) => pool.map((v, i) => {
      const on = tool?.k === 'fate' && tool.faith === isFaith && tool.v === v;
      return chip(`${isFaith}${i}`, `${isFaith ? 'Miracle' : 'Fate'} die ${v}${isFaith && dialogus ? ', as a 6' : ''}`, on, pickTool({ k: 'fate', v, faith: isFaith }, on), isFaith ? 'holy' : 'psychic');
    })),
    attackCR.length > 0 && chip('attacks', `Re-roll the attacks (${attackCR.map((r) => `${r.expr} = ${r.total}`).join(', ')}), 1 CP`, undefined, () => { const e = act((x) => rerollAttackCount(x, x.attack!.idx)); if (e) flash(e); }, 'dice'),
    damageCR && chip('damage', 'Re-roll a low Damage roll, 1 CP', !!p.crDamage, () => act((x) => { const q = x.attack!.pools[x.attack!.idx]; q.crDamage = !q.crDamage; }), 'dice'),
    ...(precise.length ? [...precise.map((x) => chip(x.models[0].id, `Precision: ${x.models[0].name}`, x === preciseOn, () => act((y) => setPrecisionTarget(y, x.models[0].id)), 'precision')),
      chip('noprecision', 'No Precision', !preciseOn, () => act((y) => setPrecisionTarget(y, NO_PRECISION)))] : []),
    // two people on one phone: the other side may answer with a stratagem before the first dice
    ...(st === 'hit' && at.idx === 0 && !bots.length ? ([A.owner, T.owner] as PlayerId[]).map((q) => chip(`strat${q}`, `${s.players[q].name}: Stratagems`, undefined, () => openStrats(q), 'points')) : []),
  ].filter(Boolean);

  const why = st === 'hit' ? notes(p.attackNote, p.skillNote, p.hitNote) : st === 'wound' ? notes(p.woundNote, p.twinLinked ? 'Twin-linked: failed dice are re-rolled' : '')
    : st === 'save' ? notes(p.ap ? `AP ${p.ap}` : 'No AP', `Damage ${p.damage}`, dev || (p.devastating && p.wounds.some((d) => d.o === 'critWound')) ? 'Devastating Wounds: no save against a critical' : '')
    : notes('A wounded model takes the first', `Damage ${p.damage}`);
  const hint = pending ? `${pending.which === 'all' ? 'You can re-roll any of these' : pending.which === 'ones' ? 'You can re-roll the 1s' : 'You can re-roll 1s and 2s'}: tap a die to keep or re-roll it`
    : tool?.k === 'fate' ? 'Tap the die it replaces' : freeOn?.kind === 'setSix' ? 'Tap the die that becomes a 6' : tool ? 'Tap the die to re-roll' : '';

  const main = pending && !attackerBot ? { label: pending.picks.length ? `Re-roll ${pending.picks.length === 1 ? '1 die' : `${pending.picks.length} dice`}` : 'Keep these dice', note: undefined }
    : botDice ? { label: 'Next', note: nothing ? 'Nothing got through' : 'The bot is rolling' }
    : st === 'hit' ? (p.autoHit ? { label: 'Fire', note: `${plural(p.attacks, 'automatic hit')}` } : { label: 'Roll to hit', note: `${p.attacks} dice, ${needToHit(p)}+` })
    : st === 'wound' ? (hits ? { label: 'Roll to wound', note: `${plural(hits, 'hit')}, ${needToWound(p)}+` } : { label: 'Next', note: 'Every shot missed' })
    : st === 'save' ? (nothing ? { label: 'Next', note: 'Nothing got through' } : { label: 'Roll the saves', note: `${plural(wounds, 'wound')}, ${need(saves)}` })
    : { label: !through ? 'Carry on' : bots.includes(T.owner) || !attackerBot && bots.length === 0 ? 'Deal the damage' : 'Take the damage', note: through ? `${through} unsaved, Damage ${p.damage}` : 'Every wound was saved' };

  return (
    <>
      <div className="panel-head">
        <UnitFace u={A} size={40} />
        <span className="row-text">
          <b>{p.weapon}{p.profile.name && p.profile.name !== p.weapon ? `, ${p.profile.name}` : ''}</b>
          <small>{unitDisplayName(A)} at {unitDisplayName(T)}{at.pools.length > 1 ? `, weapon ${at.idx + 1} of ${at.pools.length}` : ''}</small>
        </span>
        <UnitFace u={T} size={40} />
      </div>
      <RollSteps at={st === 'hit' ? 1 : st === 'wound' ? 2 : 3} cells={[
        { label: fight ? 'Attacks' : 'Shots', n: p.attacks },
        { label: 'Hits', need: p.autoHit ? 'auto' : `${needToHit(p)}+`, n: st === 'hit' ? null : hits },
        { label: 'Wounds', need: `${needToWound(p)}+`, n: st === 'hit' || st === 'wound' ? null : wounds },
        { label: st === 'damage' ? 'Unsaved' : 'Save', need: need(saves), n: st === 'damage' ? through : null },
      ]} />
      {dice.length > 0 && !p.hits.some((d) => d.o === 'auto' && shown === 'hit') && (
        <div className={`dice ${dice.length > 24 ? 'many' : ''}`} key={`${at.idx}${shown}`}>
          {/* high to low, by the value first thrown, so a re-rolled die stays where it was tapped */}
          {dice.map((d, i) => ({ d, i })).sort((a, b) => first(b.d) - first(a.d)).map(({ d, i }) => (
            <DieTile key={i} v={d.v} was={d.rerolled ? d.orig : undefined} look={cls(d)} picked={pending?.picks.includes(i)} onTap={pickable(d) ? () => tap(i) : undefined} />
          ))}
        </div>
      )}
      <p className="stat-line">
        {hint || (shown === 'hit' && crits > 0 && (p.sustained || p.lethal) ? `${plural(crits, 'critical hit')}: ${[p.sustained && `Sustained Hits ${p.sustained}`, p.lethal && 'Lethal Hits'].filter(Boolean).join(', ')}. ` : '') + why}
      </p>
      {chips.length > 0 && <div className="chips">{chips}</div>}
      <DockMain {...main} quiet={botDice} disabled={cool} coach="roll" onClick={step} />
    </>
  );
}

export function dicePanel(g: Battle): Dock {
  const { act, setMode, setSel, spectate, U } = g;
  const skip = () => {
    const at = g.s.attack!, attacker = U(at.attackerId);
    act((x) => {
      resolveAll(x);
      finishAttack(x);
      if (at.kind === 'overwatch') questionUsed(x);
      if (at.kind === 'fight') concludeFight(x, attacker.id);
    });
    setMode(null);
    if (!spectate && at.kind === 'shoot' && !unfiredWeaponNames(g.s, attacker).length) setSel(null);
  };
  return { body: <Rolls g={g} />, back: { label: 'Roll all', onClick: skip } };
}
