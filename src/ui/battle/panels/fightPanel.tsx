import { buildFightPools, effectiveInSv, expectedDamage, fightCanSplit, finishAttack, meleeWeapons, resolveAll, startAttack } from '../../../engine/attack';
import { concludeFight, markFought, pileDistance } from '../../../engine/game';
import { alive, canUseStratagem, isEngaged, onBoard, spendStratagem, unitById } from '../../../engine/state';
import type { GameState, ModelState, UnitState } from '../../../engine/types';
import { hasAbility } from '../../../engine/weapons';
import { guards, unitSelected } from '../../../rules-engine/activations';
import { WeaponChips } from '../../WeaponChips';
import { unitDisplayName } from '../../loadout';
import type { Dock } from '../dock';
import { abilitiesLeft, actNames, PRESSED, startPaths } from '../shared';
import type { Battle } from '../useBattle';
import { armyAbilities, pactRow, readyActs, unitAbilities } from './abilities';
import { outcome, slainText, targetStrip } from './attack';
import { head } from './parts';
import { pilePanel } from './pilePanel';

/** Before the fights (pile in) and after a fight (consolidate): the main button moves the units for you, a tile lets you do it by hand. */
function pileStep(g: Battle): Dock {
  const { act, setSel, setMode, unitTile } = g, { kind, first, ready, byItself, all, end } = g.pile!;
  if (byItself) return {};
  const acts = kind === 'pileIn' ? readyActs(g, PRESSED.fightStart, (m) => !guards(m.def) || first.some((d) => d.key === m.def.key && d.holder.id === m.def.holder.id)) : [];
  const name = kind === 'pileIn' ? 'Pile in' : 'Consolidate', left = abilitiesLeft(actNames(acts).length);
  return {
    body: (
      <>
        {head(name, ready.length ? `Up to 3" towards an enemy${kind === 'pileIn' ? '' : ' or an objective'}. Tap a unit to move it by hand` : 'Before the first fight')}
        <div className="unit-strip">{ready.map((u) => unitTile(u, () => { setSel(u.id); setMode({ k: 'pile', unitId: u.id, kind }, startPaths(u)); }))}</div>
        {armyAbilities(g, acts)}
      </>
    ),
    back: ready.length ? { label: 'Skip', onClick: () => act(end) } : undefined,
    main: ready.length
      ? { label: name, note: [ready.length > 1 ? `${ready.length} units` : unitDisplayName(ready[0]), left].filter(Boolean).join(', '), onClick: () => act(all) }
      : { label: 'To the fights', note: left || undefined, quiet: true, onClick: () => act(end) },
  };
}

const asks = (st: GameState) => !!st.window;

function strikePanel(g: Battle, u: UnitState): Dock {
  const { best, s, act, fastShooting, setSel, mode, setModeRaw, setMode, fightTargets, attacksText, U } = g;
  if (mode?.k !== 'fight') return {};
  const chars = alive(u).filter((m) => m.isCharacter);
  const epicFree = chars.length > 0 && !canUseStratagem(s, u.owner, 'epic-challenge', u);
  // the best weapon and profiles are picked to start with; the player's own picks come first
  const chosen = { weapon: mode.weapon ?? best.weapon, profile: { ...best.profile, ...mode.profile } };
  const opt = { ...chosen, epicChallengeModel: mode.epic ? chars[0]?.id : undefined, split: mode.split };
  const T = mode.target && onBoard(U(mode.target)) ? U(mode.target) : null;
  const res = T ? buildFightPools(s, u.id, T.id, opt) : null;
  const canHit = !!res?.pools.length;
  const partly = u.fightPart?.key === `${s.turn}:${s.phase}`;
  const leave = () => { setMode(null); setSel(null); };
  const pass = () => { act((st) => { if (partly) concludeFight(st, u.id, true); else markFought(st, unitById(st, u.id), false); }); leave(); };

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
        {unitAbilities(g, u, PRESSED.striking)}
      </>
    ),
    back: partly ? { label: 'Done', onClick: pass } : { label: 'Cancel', onClick: leave },
    // nothing to hit (out of reach, no model engaged): the unit can still be passed over so the phase moves on
    main: !fightTargets.length || (T && !canHit) ? { label: 'Does not fight', onClick: pass } : {
      label: 'Fight', note: T ? T.name : 'Pick an enemy', disabled: !canHit, coach: 'fire', onClick: () => {
        const skip = fastShooting;
        const wait = act((st) => {
          const gu = unitById(st, u.id);
          unitSelected(st, gu, 'fight');
          if (asks(st) || !onBoard(unitById(st, T!.id))) return true; // a rule of the unit asks something first, or slew the enemy already
          if (mode.epic) spendStratagem(st, gu.owner, 'epic-challenge', gu);
          startAttack(st, 'fight', gu.id, T!.id, buildFightPools(st, gu.id, T!.id, opt).pools);
          if (skip && !asks(st)) { // a stratagem question for the target waits first
            resolveAll(st);
            finishAttack(st);
            concludeFight(st, gu.id);
          }
          return false;
        });
        if (wait) return;
        setMode(null);
        if (skip) setSel(null);
      },
    },
  };
}

export function fightPanel(g: Battle): Dock {
  const { s, act, setSel, selUnit, mode, setMode, fc, modeUnit, unitCard, unitTile, pickToFight } = g;
  if (mode?.k === 'pile') return pilePanel(g);
  if (g.pile) return pileStep(g);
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
