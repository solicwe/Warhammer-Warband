import { onAuto } from '../../../ai/autoPlay';
import { buildFightPools, effectiveInSv, expectedDamage, fightCanSplit, finishAttack, meleeWeapons, resolveAll, startAttack } from '../../../engine/attack';
import { autoPileMove, concludeFight, consolidateEligible, consolidateMode, endConsolidateStep, endPileInStep, markFought, openCounteroffensive, pileDistance, pileInEligible } from '../../../engine/game';
import { alive, boardUnits, canUseStratagem, isEngaged, spendStratagem, unitById } from '../../../engine/state';
import type { ModelState, PlayerId, UnitState } from '../../../engine/types';
import { hasAbility } from '../../../engine/weapons';
import { WeaponChips } from '../../WeaponChips';
import { unitDisplayName } from '../../loadout';
import type { Dock } from '../dock';
import { startPaths } from '../shared';
import type { Battle } from '../useBattle';
import { abilityRows, pactRow } from './abilities';
import { outcome, slainText, targetStrip } from './attack';
import { head } from './parts';
import { pilePanel } from './pilePanel';

/** Before the fights (pile in) and after them (consolidate): which units move, one by one or all at once. */
function pileStep(g: Battle, p: PlayerId, kind: 'pileIn' | 'consolidate'): Dock {
  const { s, act, bots, setSel, setMode, unitTile } = g;
  const moved = s.fight!.movedThisStep;
  const able = (st: typeof s, x: UnitState) => (kind === 'pileIn' ? pileInEligible(st, x) : consolidateEligible(st, x) && !!consolidateMode(st, x).mode);
  const end = kind === 'pileIn' ? endPileInStep : endConsolidateStep;
  const ready = boardUnits(s, p).filter((x) => able(s, x) && !moved.includes(x.id));
  const all = (st: typeof s) => { for (const u of boardUnits(st, p).filter((x) => able(st, x) && !st.fight!.movedThisStep.includes(x.id))) autoPileMove(st, u, kind); end(st); };
  // the bot's side moves on its own; a step with nobody left in it ends by itself
  if (bots.includes(p) || (kind === 'pileIn' && onAuto(s, p)) || !ready.length) {
    setTimeout(() => act((st) => { if (st.fight?.step === kind && st.fight.stepPlayer === p) (bots.includes(p) || kind === 'pileIn' ? all : end)(st); }, true), 0);
    return {};
  }
  return {
    body: (
      <>
        {head(kind === 'pileIn' ? 'Pile in' : 'Consolidate', kind === 'pileIn' ? 'Units that charged or are engaged move up to 3" towards the enemy' : 'Units that fought move up to 3" towards an enemy or an objective')}
        <div className="chip-picks"><button type="button" className="chip-pick" onClick={() => act(all)}>Move them all for me</button></div>
        <div className="unit-strip">{ready.map((u) => unitTile(u, () => { setSel(u.id); setMode({ k: 'pile', unitId: u.id, kind }, startPaths(u)); }))}</div>
      </>
    ),
    main: { label: kind === 'pileIn' ? 'To the fights' : 'Done', note: `${ready.length} can still move`, quiet: true, onClick: () => act((st) => end(st)) },
  };
}

function strikePanel(g: Battle, u: UnitState): Dock {
  const { best, s, act, fastShooting, setSel, mode, setModeRaw, setMode, fightTargets, attacksText, U } = g;
  if (mode?.k !== 'fight') return {};
  const chars = alive(u).filter((m) => m.isCharacter);
  const epicFree = chars.length > 0 && !canUseStratagem(s, u.owner, 'epic-challenge', u);
  // the best weapon and profiles are picked to start with; the player's own picks come first
  const chosen = { weapon: mode.weapon ?? best.weapon, profile: { ...best.profile, ...mode.profile } };
  const opt = { ...chosen, epicChallengeModel: mode.epic ? chars[0]?.id : undefined, split: mode.split };
  const T = mode.target ? U(mode.target) : null;
  const res = T ? buildFightPools(s, u.id, T.id, opt) : null;
  const canHit = !!res?.pools.length;
  const partly = u.fightPart?.key === `${s.turn}:${s.phase}`;
  const leave = () => { setMode(null); setSel(null); };
  const pass = () => { act((st) => { const gu = unitById(st, u.id); markFought(st, gu, partly); if (partly) openCounteroffensive(st, gu.owner); }); leave(); };

  const details = () => {
    if (!T || !res) return null;
    // a model fights with one of its melee weapons: a choice only for models that carry more than one
    const own = (m: ModelState) => meleeWeapons(m).filter((w) => w.profiles?.length && !hasAbility(w.profiles[0], 'extra-attacks'));
    const byName = new Map(alive(u).flatMap(meleeWeapons).filter((w) => w.profiles?.length).map((w) => [w.name, w]));
    const picks = new Set(alive(u).filter((m) => own(m).length > 1).flatMap(own).map((w) => w.name));
    // a weapon the build does not use still shows its numbers against this target
    const poolsOf = (name: string) => { const used = res.pools.filter((x) => x.weapon === name); return used.length ? used : buildFightPools(s, u.id, T.id, { weapon: name, profile: chosen.profile }).pools.filter((x) => x.weapon === name); };
    const dm = alive(T)[0];
    const inv = dm ? effectiveInSv(s, T, dm, false, false, u) : null;
    const notes = [...new Set([...res.notes, ...res.pools.flatMap((x) => [x.attackNote, x.skillNote, x.hitNote, x.woundNote]).flatMap((n) => (n ?? '').split(/, | · /)).map((n) => n.trim()).filter((n) => n && !/^\d+ models? × A/.test(n) && !/^S\d+ vs T\d+/.test(n))])];
    return (
      <>
        {dm && <div className="stat-line">T{dm.profile.T}, save {dm.profile.Sv}+{inv !== null ? `, invulnerable ${inv}+` : ''}, {dm.profile.W} {dm.profile.W === 1 ? 'wound' : 'wounds'} a model</div>}
        <div className="wpn-list">
          {[...byName].map(([name, w]) => {
            const ps = poolsOf(name), used = res.pools.filter((x) => x.weapon === name);
            if (!ps.length) return null;
            const on = !picks.has(name) || used.length > 0;
            const models = used.reduce((a, x) => a + x.models, 0);
            return (
              <div key={name} className={`wpn-row ${on ? '' : 'off'}`}>
                <div className="wpn-line">
                  {picks.has(name) ? <button type="button" className={`wpn-radio ${on ? 'on' : ''}`} role="radio" aria-checked={on} aria-label={name} onClick={() => setModeRaw({ ...mode, weapon: name })} /> : <span className="wpn-dot on" aria-hidden="true" />}
                  <span className="grow wpn-name"><b>{name}{models ? <small> x{models}</small> : null}</b><span>{used.length ? attacksText(used).replace(/^A (.*)$/, '$1 attacks') : 'Not used'}</span></span>
                </div>
                {w.profiles.length > 1 && on && (
                  <div className="seg" role="group" aria-label={`${name} profile`}>
                    {w.profiles.map((pr, i) => <button key={pr.name} type="button" className={(chosen.profile[name] ?? 0) === i ? 'on' : ''} onClick={() => setModeRaw({ ...mode, profile: { ...mode.profile, [name]: i } })}>{pr.name.replace(name, '').replace(/^\s*[-–]\s*/, '') || pr.name}</button>)}
                  </div>
                )}
                <WeaponChips p={ps[0]} save={dm ? Math.min(dm.profile.Sv - ps[0].ap, inv ?? 7) : null}>
                  <span className="wpn-exp"><b>{slainText(ps.reduce((a, x) => a + expectedDamage(s, x, T).models, 0))}</b> slain</span>
                </WeaponChips>
              </div>
            );
          })}
        </div>
        {notes.length > 0 && <div className="roll-notes">{notes.map((n) => <div key={n} className="roll-note">{n}</div>)}</div>}
      </>
    );
  };
  const split = !!T && fightCanSplit(s, u, T);
  return {
    body: (
      <>
        {head(u.name, `${u.chargedTurn === s.turn ? 'Charged, fights first. ' : ''}${!fightTargets.length ? 'No enemy in reach' : fightTargets.length > 1 ? 'Tap an enemy to change the target' : 'Ready to fight'}`)}
        {targetStrip(g, fightTargets, T ? [T.id] : [])}
        {T && res && outcome(g, T, res.pools, details())}
        {(split || epicFree) && (
          <div className="chip-picks">
            {/* half of each such model's attacks go here, the rest to the next unit */}
            {split && <button type="button" className={`chip-pick ${mode.split ? 'on' : ''}`} aria-pressed={!!mode.split} onClick={() => setModeRaw({ ...mode, split: !mode.split })}>Split attacks</button>}
            {epicFree && <button type="button" className={`chip-pick ${mode.epic ? 'on' : ''}`} aria-pressed={mode.epic} onClick={() => setModeRaw({ ...mode, epic: !mode.epic })}>Epic Challenge, 1 CP</button>}
          </div>
        )}
        {pactRow(g, u)}
        {abilityRows(g, u.owner, { unitId: u.id, whens: ['selectedToFight', 'fightStartButton'] })}
      </>
    ),
    back: partly ? { label: 'Done', onClick: pass } : { label: 'Cancel', onClick: leave },
    // nothing to hit (out of reach, no model engaged): the unit can still be passed over so the phase moves on
    main: !fightTargets.length || (T && !canHit) ? { label: 'Does not fight', onClick: pass } : {
      label: 'Fight', note: T ? T.name : 'Pick an enemy', disabled: !canHit, coach: 'fire', onClick: () => {
        const skip = fastShooting;
        act((st) => {
          const gu = unitById(st, u.id);
          if (mode.epic) spendStratagem(st, gu.owner, 'epic-challenge', gu);
          startAttack(st, 'fight', gu.id, T!.id, buildFightPools(st, gu.id, T!.id, opt).pools);
          if (skip && st.window?.kind !== 'stratReaction') { // a stratagem question for the target waits first
            resolveAll(st);
            finishAttack(st);
            concludeFight(st, gu.id);
          }
        });
        setMode(null);
        if (skip) setSel(null);
      },
    },
  };
}

export function fightPanel(g: Battle): Dock {
  const { s, act, setSel, selUnit, mode, setMode, fc, modeUnit, unitCard, unitTile, pickToFight } = g;
  const f = s.fight!;
  if (mode?.k === 'pile') return pilePanel(g);
  if (f.step === 'pileIn' || f.step === 'consolidate') return pileStep(g, f.stepPlayer, f.step);
  if (mode?.k === 'fight' && modeUnit) return strikePanel(g, modeUnit);
  const units = fc?.units ?? [];
  const u = selUnit && units.includes(selUnit) ? selUnit : null;
  // it charged or was engaged, and its enemies are gone: it may pile in to a new one
  if (u && !isEngaged(s, u) && u.chargedTurn !== s.turn) return {
    body: head(u.name, 'No longer engaged: it can pile into another enemy and fight it'),
    back: { label: 'Skip', onClick: () => { act((st) => markFought(st, unitById(st, u.id), false)); setSel(null); } },
    main: { label: 'Overrun', note: `Pile in ${pileDistance(s, u, 'pileIn')}"`, onClick: () => setMode({ k: 'pile', unitId: u.id, kind: 'pileIn', overrun: true }, startPaths(u)) },
  };
  const first = units.some((x) => x.chargedTurn === s.turn || x.core.fightsFirst || x.foughtFirstUntilTurn === s.turn);
  return {
    body: (
      <>
        {selUnit && unitCard(selUnit)}
        {head(units.length ? 'Pick a unit to fight' : 'No units can fight', units.length ? `${first ? 'Units that charged or have Fights First go first. ' : ''}You and your opponent take turns` : undefined)}
        {units.length > 0 && <div className="unit-strip">{units.map((x) => unitTile(x, () => pickToFight(x)))}</div>}
      </>
    ),
    main: units.length ? { label: 'Fight', note: unitDisplayName(units[0]), onClick: () => pickToFight(units[0]) } : undefined,
  };
}
