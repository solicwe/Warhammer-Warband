import { autoShoot } from '../../../ai/autoPlay';
import { autoActions } from '../../../ai/bot';
import { applyMortalWounds, buildShootPools, effectiveInSv, endUnitShooting, expectedDamage, shootingModes, startAttack, unfiredWeaponNames } from '../../../engine/attack';
import { MISSIONS } from '../../../engine/config';
import { rollN } from '../../../engine/dice';
import { baseDist } from '../../../engine/geometry';
import { actionOptions, startAction } from '../../../engine/missions';
import { alive, boardUnits, canUseStratagem, hasKw, isEngaged, onBoard, spendStratagem, stratCost, unitById, unitDistance } from '../../../engine/state';
import type { UnitState, WeaponData } from '../../../engine/types';
import { isMelee, hasAbility } from '../../../engine/weapons';
import { canDesignateDeathstrike, canFireDeathstrike, fireDeathstrikeWarhead, hasDeathstrikeMissile } from '../../../factions/deathstrike';
import { reopenRituals, ritualsReopenable } from '../../../factions/rituals';
import { loneOperativeNow, unitFlags } from '../../../rules-engine/effects';
import { play } from '../../sfx';
import { WeaponChips } from '../../WeaponChips';
import type { Dock } from '../dock';
import { explosiveModels, PRESSED } from '../shared';
import type { Battle } from '../useBattle';
import { armyAbilities, pactRow, readyActs, unitAbilities } from './abilities';
import { outcome, slainText, targetStrip } from './attack';
import { Ask, head } from './parts';
import { ritualPanel } from './ritualPanel';

type ActionOption = ReturnType<typeof actionOptions>[number];
const actKey = (o: ActionOption) => o.unitId + o.action + (o.objId ?? '') + (o.terrainId ?? '') + (o.targetId ?? '');

function explosivesPanel(g: Battle): Dock {
  const { s, act, mode, setMode, modeUnit, flash, U, explosiveTargets } = g;
  if (mode?.k !== 'explosives' || !modeUnit) return {};
  const flags = unitFlags(s, modeUnit);
  const gheist = flags.gheistskull && !modeUnit.used?.['Gheistskull'];
  const threshold = flags.esotericExplosives ? 3 : 4;
  return {
    body: (
      <>
        {head(`Explosives, ${modeUnit.name}`, `6D6, each ${threshold}+ is 1 mortal wound. An enemy within ${gheist ? 18 : 8}" that a grenade model sees${gheist ? ' (Gheistskull)' : ''}`)}
        {explosiveTargets.length ? targetStrip(g, explosiveTargets, mode.target ? [mode.target] : [], (t) => `${unitDistance(modeUnit, t).toFixed(1)}"`) : <div className="hint">No enemy close enough and in sight</div>}
      </>
    ),
    back: { label: 'Cancel', onClick: () => setMode(null) },
    main: {
      label: 'Throw', note: mode.target ? `at ${U(mode.target).name}, 1 CP` : 'Pick an enemy', disabled: !mode.target, onClick: () => {
        const res = act((g) => {
          const gu = unitById(g, modeUnit.id);
          spendStratagem(g, gu.owner, 'explosives', gu);
          const tgt = unitById(g, mode.target!);
          if (gheist && !explosiveModels(gu).some((m) => alive(tgt).some((e) => baseDist(m, e) <= 8 + 1e-6))) {
            (gu.used ??= {})['Gheistskull'] = `battle|${g.round}`;
          }
          const r = rollN(g, 6);
          const n = r.filter((x) => x >= threshold).length;
          if (n) applyMortalWounds(g, tgt, n, 'Explosives');
          return { r, n };
        });
        flash(`Explosives: [${res.r.join(' ')}] ${res.n} mortal wounds`);
        setMode(null);
      },
    },
  };
}

/** Deathstrike: place the marker one turn, launch in a later one. */
function deathstrikeCard(g: Battle, u: UnitState) {
  const { s, act, setMode, flash } = g;
  const ready = canFireDeathstrike(s, u);
  return (
    <div className="act-list" role="group" aria-label="Deathstrike Missile">
      <div className="act-row"><span className="mv-text"><b>Deathstrike Missile</b><span>{u.dsMarker ? `Target at ${u.dsMarker.x.toFixed(1)}", ${u.dsMarker.y.toFixed(1)}"` : 'No target marker'}</span></span></div>
      <div className="act-text">
        {ready ? 'The Plasma Warhead hits every unit within 6" of the marker (2D6, Blast).'
          : !u.dsMarker ? 'Place a target marker anywhere on the battlefield first: the warhead hits every unit within 6" of it.'
          : (u.used ?? {})['dsDesignated'] === `${s.turn}:${s.phase}` ? 'The marker was placed or moved this phase: it can launch in a later one.'
          : u.move && u.move !== 'stationary' ? 'This unit moved this turn: it must Remain Stationary to launch.' : ''}
      </div>
      <div className="chip-picks">
        <button type="button" className="chip-pick" disabled={!canDesignateDeathstrike(s, u)} onClick={() => setMode({ k: 'deathstrike-target', unitId: u.id })}>{u.dsMarker ? 'Move the marker' : 'Place the marker'}</button>
        <button type="button" className="chip-pick" disabled={!ready} onClick={() => { act((g) => fireDeathstrikeWarhead(g, unitById(g, u.id))); play('plasma'); flash('The Plasma Warhead is launched'); }}>Launch</button>
      </div>
    </div>
  );
}

/** What this unit could do instead of (or before) firing its guns. */
function otherWays(g: Battle, u: UnitState, fired: boolean) {
  const { s, setMode, setPickedAct } = g;
  const boom = !u.selectedToShoot && !isEngaged(s, u) && u.move !== 'advance' && u.move !== 'fallback' && (hasKw(u, 'GRENADES') || hasKw(u, 'EXPLOSIVES')) && !canUseStratagem(s, u.owner, 'explosives', u);
  const acts = fired ? [] : actionOptions(s).filter((o) => o.unitId === u.id);
  if (!boom && !acts.length) return null;
  return (
    <div className="chip-picks">
      {acts.map((o) => <button key={actKey(o)} type="button" className="chip-pick" onClick={() => { setMode(null); setPickedAct(actKey(o)); }}>{o.label.replace(`${u.name} → `, '')}</button>)}
      {boom && <button type="button" className="chip-pick" onClick={() => setMode({ k: 'explosives', unitId: u.id, target: null })}>Explosives, 1 CP</button>}
    </div>
  );
}

/** Every weapon against the picked target: a switch each, its profiles, the rolls it needs and what changes them. */
function weaponDetails(g: Battle, u: UnitState, T: UnitState, res: ReturnType<typeof buildShootPools>, profile: Record<string, number>) {
  const { s, mode, setModeRaw, attacksText } = g;
  if (mode?.k !== 'shoot') return null;
  const dm = alive(T)[0];
  const inv = dm ? effectiveInSv(s, T, dm, true, false, u) : null;
  const guns = alive(u).map((m) => ({ m, ws: (m.weapons ?? []).filter((w) => w.profiles?.length && !isMelee(w.profiles[0])) }));
  const isCq = (w: WeaponData) => hasAbility(w.profiles[0], 'close-quarters');
  const byName = new Map(guns.flatMap(({ ws }) => ws).map((w) => [w.name, w]));
  const remaining = unfiredWeaponNames(u);
  // pistols or the other guns, never both; a model whose only gun is a pistol fires it with the rest
  const fires = (n: string) => mode.overwatch || !byName.has(n) || (isCq(byName.get(n)!) ? mode.useCQ || guns.some(({ ws }) => ws.some((w) => w.name === n) && ws.every(isCq)) : !mode.useCQ);
  const names = mode.overwatch ? [...new Set(res.pools.map((p) => p.weapon))] : remaining;
  const sources = new Set(alive(u).map((x) => x.source));
  const owners = (n: string) => (sources.size < 2 ? '' : [...new Set(guns.filter(({ ws }) => ws.some((w) => w.name === n)).map(({ m }) => m.source))].join(' + '));
  const tFlags = unitFlags(s, T);
  const notes = [...new Set([
    ...(T.core.stealth || tFlags.stealth || T.buffs?.some((b) => b.kind === 'smoke') ? ['Stealth: -1 to hit'] : []),
    ...((!T.sources || T.sources.length <= 1) && (T.core.loneOperative || loneOperativeNow(s, T) || tFlags.loneOperative) ? ['Lone Operative: only within 12"'] : []),
    ...res.pools.flatMap((x) => [x.attackNote, x.skillNote, x.hitNote, x.woundNote]).flatMap((n) => (n ?? '').split(/, | · /)).map((n) => n.trim()).filter((n) => n && !/^\d+ models? × A/.test(n) && !/^S\d+ vs T\d+/.test(n)),
  ])];
  return (
    <>
      {dm && <div className="stat-line">T{dm.profile.T}, save {dm.profile.Sv}+{inv !== null ? `, invulnerable ${inv}+` : ''}, {dm.profile.W} {dm.profile.W === 1 ? 'wound' : 'wounds'} a model</div>}
      <div className="wpn-list">
        {names.map((n) => {
          const ps = res.pools.filter((p) => p.weapon === n), p = ps[0], w = byName.get(n);
          const can = fires(n), off = (mode.skip ?? []).includes(n);
          const models = ps.reduce((a, x) => a + x.models, 0);
          return (
            <div key={n} className={`wpn-row ${can && !off ? '' : 'off'}`}>
              <div className="wpn-line">
                {!mode.overwatch && can && names.filter(fires).length > 1
                  ? <button type="button" className={`switch ${off ? '' : 'on'}`} role="switch" aria-checked={!off} aria-label={n} onClick={() => setModeRaw({ ...mode, skip: off ? (mode.skip ?? []).filter((x) => x !== n) : [...(mode.skip ?? []), n] })}><i /></button>
                  : <span className={`wpn-dot ${can && p ? 'on' : ''}`} aria-hidden="true" />}
                <span className="grow wpn-name"><b>{n}{models ? <small> x{models}</small> : null}</b>
                  {owners(n) && <small className="wpn-own">{owners(n)}</small>}
                  <span>{!can ? 'A pistol: not with the other guns' : off ? 'Not firing' : p ? attacksText(ps).replace(/^A (.*)$/, '$1 attacks') : 'Out of range or sight'}</span></span>
              </div>
              {w && w.profiles.length > 1 && can && !off && (
                <div className="seg" role="group" aria-label={`${n} profile`}>
                  {w.profiles.map((pr, i) => <button key={pr.name} type="button" className={(profile[n] ?? 0) === i ? 'on' : ''} onClick={() => setModeRaw({ ...mode, profile: { ...mode.profile, [n]: i } })}>{pr.name.replace(n, '').replace(/^\s*[-–]\s*/, '') || pr.name}</button>)}
                </div>
              )}
              {p && !off && (
                <WeaponChips p={p} save={dm ? Math.min(dm.profile.Sv - p.ap, inv ?? 7) : null}>
                  <span className="wpn-exp"><b>{slainText(ps.reduce((a, x) => a + expectedDamage(s, x, T).models, 0))}</b> slain</span>
                </WeaponChips>
              )}
            </div>
          );
        })}
      </div>
      {notes.length > 0 && <div className="roll-notes">{notes.map((n) => <div key={n} className="roll-note">{n}</div>)}</div>}
    </>
  );
}

function firePanel(g: Battle, u: UnitState): Dock {
  const { best, s, act, bots, fastShooting, setSel, mode, setModeRaw, setMode, U, shootTargets } = g;
  if (mode?.k !== 'shoot') return {};
  const opt = { mode: mode.smode, useCloseQuarters: mode.useCQ, profile: { ...best.profile, ...mode.profile }, skipWeapons: mode.skip };
  const T = mode.target && onBoard(U(mode.target)) ? U(mode.target) : null;
  const res = T ? buildShootPools(s, u.id, T.id, opt) : null;
  const guns = alive(u).flatMap((m) => m.weapons ?? []).filter((w) => w.profiles?.length && !isMelee(w.profiles[0]));
  const pistols = guns.some((w) => hasAbility(w.profiles[0], 'close-quarters')) && guns.some((w) => !hasAbility(w.profiles[0], 'close-quarters'));
  const modes = mode.overwatch ? [] : shootingModes(s, u);
  // how it fires: at what it sees, over walls with its [INDIRECT FIRE] guns, or with its pistols
  const ways = [
    { name: 'In sight', smode: modes[0], useCQ: false },
    ...(modes.includes('indirect') && modes[0] !== 'indirect' ? [{ name: 'Indirect', smode: 'indirect' as const, useCQ: false }] : []),
    ...(pistols && !mode.overwatch && mode.smode !== 'closeQuarters' ? [{ name: 'Pistols', smode: modes[0], useCQ: true }] : []),
  ];
  const fired = u.weaponsFired.length > 0 && !mode.overwatch;
  const how = mode.overwatch ? 'Fire Overwatch: only a 6 hits' : mode.smode === 'closeQuarters' ? 'Close-quarters: it is engaged' : fired ? `Already fired: ${u.weaponsFired.join(', ')}` : shootTargets.length ? 'Tap an enemy to change the target' : 'Nothing in reach this way';
  return {
    body: (
      <>
        {head(u.name, how)}
        {ways.length > 1 && (
          <div className="seg" role="group" aria-label="How to shoot">
            {ways.map((w) => { const on = w.smode === mode.smode && w.useCQ === !!mode.useCQ; return <button key={w.name} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => setModeRaw({ ...mode, smode: w.smode, useCQ: w.useCQ, target: null, chosen: false })}>{w.name}</button>; })}
          </div>
        )}
        {targetStrip(g, shootTargets, T ? [T.id] : [])}
        {T && res && !res.error && outcome(g, T, res.pools, weaponDetails(g, u, T, res, opt.profile))}
        {res?.error && <div className="err">{res.error}</div>}
        {pactRow(g, u)}
        {hasDeathstrikeMissile(u) && deathstrikeCard(g, u)}
        {!mode.overwatch && otherWays(g, u, fired)}
        {!mode.overwatch && unitAbilities(g, u, PRESSED.firing)}
      </>
    ),
    back: fired ? { label: 'Done', onClick: () => { act((g) => endUnitShooting(g, unitById(g, u.id))); setMode(null); setSel(null); } } : { label: 'Cancel', onClick: () => { setMode(null); setSel(null); } },
    main: {
      label: 'Fire', coach: 'fire', disabled: !res?.pools.length,
      note: T ? `at ${T.name}${mode.overwatch ? `, ${stratCost(s, 'fire-overwatch', u)} CP` : ''}` : 'Pick an enemy',
      onClick: () => {
        const skip = fastShooting || bots.includes(u.owner);
        const wait = act((g) => {
          const gu = unitById(g, u.id);
          if (mode.overwatch) spendStratagem(g, gu.owner, 'fire-overwatch', gu);
          else {
            // one unit shoots at a time: the guns another one kept back are done, and what its shooting asks comes first
            for (const o of boardUnits(g, u.owner)) if (o.id !== u.id && o.weaponsFired.length) endUnitShooting(g, o);
            if (g.window) return true;
          }
          if (skip) { autoShoot(g, gu.id, mode.target!, opt, !!mode.overwatch); return false; }
          const r = buildShootPools(g, gu.id, mode.target!, opt);
          startAttack(g, mode.overwatch ? 'overwatch' : 'shoot', gu.id, mode.target!, r.pools);
          return false;
        });
        if (wait) return;
        setMode(null);
        if (skip) setSel(null);
      },
    },
  };
}

export function shootPanel(g: Battle): Dock {
  const { unitTile, canAct, s, act, bots, pickedAct, setPickedAct, setSel, setFocusUnit, selUnit, mode, setMode, endAction, flash, U, modeUnit, ritualOn, unitCard, pickToShoot, idleGuns } = g;
  if (ritualOn) return ritualPanel(g);
  if (mode?.k === 'explosives') return explosivesPanel(g);
  if (mode?.k === 'shoot' && modeUnit) return firePanel(g, modeUnit);
  if (mode?.k === 'deathstrike-target') return {
    body: head('Deathstrike marker', 'Tap the battlefield: the warhead hits every unit within 6" of the marker'),
    back: { label: 'Cancel', onClick: () => setMode(null) },
  };
  const options = actionOptions(s);
  const chosen = options.find((o) => actKey(o) === pickedAct);
  // a picked action waits for the main button, so two units with the same name cannot be mixed up
  if (chosen) return {
    body: <>{head(chosen.label, 'It cannot shoot or charge this turn')}{unitCard(U(chosen.unitId))}</>,
    back: { label: 'Cancel', onClick: () => setPickedAct(null) },
    main: { label: 'Start the action', onClick: () => { act((g) => startAction(g, chosen)); flash(`${chosen.name}: started`); setPickedAct(null); setSel(null); } },
  };
  const mine = boardUnits(s, s.active);
  const u = selUnit && mine.includes(selUnit) ? selUnit : null;
  const todo = mine.filter(canAct);
  const why = u && !shootingModes(s, u).length && !hasDeathstrikeMissile(u) ? (u.selectedToShoot ? 'Already shot' : u.move === 'fallback' ? 'Fell Back: cannot shoot' : u.move === 'advance' ? 'Advanced without Assault weapons: cannot shoot' : 'Cannot shoot') : null;
  const pending = s.pendingActions.filter((a) => a.player === s.active);
  const silent = mine.filter((x) => idleGuns.has(x.id));
  return {
    body: (
      <>
        {selUnit && unitCard(selUnit)}
        {why && <div className="hint">{why}</div>}
        {u && hasDeathstrikeMissile(u) && deathstrikeCard(g, u)}
        {u && otherWays(g, u, u.weaponsFired.length > 0)}
        {u && unitAbilities(g, u, PRESSED.shooting)}
        {todo.length > 0 && <div className="unit-strip">{todo.map((x) => unitTile(x, () => pickToShoot(x)))}</div>}
        {!u && armyAbilities(g, readyActs(g, PRESSED.shooting))}
        {silent.length > 0 && <div className="hint">Nothing in reach: {silent.map((x) => x.name).join(', ')}</div>}
        {options.length > 0 && (
          <Ask title="Mission actions" now={`${[...new Set(options.map((o) => o.name))].join(', ')}: ${new Set(options.map((o) => o.unitId)).size} can start one instead of shooting`}>
            <div className="chip-picks">
              {/* the same choice the bot makes for itself: an action where it is worth more than that unit's shooting */}
              <button type="button" className="chip-pick" onClick={() => { const n = act((g) => autoActions(g, g.active)); flash(n ? `${n} mission action${n > 1 ? 's' : ''} started` : 'Shooting is worth more for every unit this turn'); }}>Pick the best for me</button>
            </div>
            <div className="unit-strip">{options.map((o) => <span key={actKey(o)} className="act-tile">{unitTile(U(o.unitId), () => { setPickedAct(actKey(o)); setSel(o.unitId); setFocusUnit(o.unitId); }, o.label.split(' → ')[1] ?? o.name)}</span>)}</div>
          </Ask>
        )}
        {pending.length > 0 && <div className="hint">At the end of the turn: {pending.map((a) => `${MISSIONS.actions[a.action].name} (${U(a.unitId).name})`).join(', ')}</div>}
        {!bots.includes(s.active) && ritualsReopenable(s, s.active) && <div className="chip-picks"><button type="button" className="chip-pick" onClick={() => act((g) => reopenRituals(g, g.active))}>Rituals</button></div>}
      </>
    ),
    main: endAction('End Shooting', {
      acts: PRESSED.shooting,
      idle: todo.length > 0 && !mine.some((x) => x.shotTurn === s.turn || x.selectedToShoot), why: 'No unit has shot yet', left: todo.length,
      note: todo.length ? `${todo.length} can still shoot` : 'Nobody left to shoot',
    }),
  };
}
