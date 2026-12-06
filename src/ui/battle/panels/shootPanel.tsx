import { autoSelectToShoot, autoShoot } from '../../../ai/autoPlay';
import { modelPortraitKey } from '../../portraits';
import { WeaponChips } from '../../WeaponChips';
import { applyMortalWounds, buildShootPools, expectedDamage, shootingModes, startAttack } from '../../../engine/attack';
import { MISSIONS } from '../../../engine/config';
import { rollN } from '../../../engine/dice';
import { loneOperativeNow, unitFlags } from '../../../rules-engine/effects';
import { autoActions } from '../../../ai/bot';
import { actionOptions, startAction } from '../../../engine/missions';
import { Icon } from '../../Icon';
import { reopenRituals, ritualsReopenable } from '../../../factions/rituals';
import { effectiveInSv, endUnitShooting, unfiredWeaponNames } from '../../../engine/attack';
import { alive, boardUnits, canUseStratagem, hasKw, isEngaged, spendStratagem, unitById, unitDistance } from '../../../engine/state';
import { WeaponData } from '../../../engine/types';
import { baseDist } from '../../../engine/geometry';
import { Portrait, unitToken } from '../../Tokens';
import { isMelee, hasAbility } from '../../../engine/weapons';
import { play } from '../../sfx';
import { canDesignateDeathstrike, canFireDeathstrike, fireDeathstrikeWarhead, hasDeathstrikeMissile } from '../../../factions/deathstrike';
import { explosiveModels } from '../shared';
import type { Battle } from '../useBattle';
import { ritualPanel } from './ritualPanel';

const fmtSlain = (n: number) => (n < 0.95 ? n.toFixed(1) : String(Math.round(n)));

export function shootPanel(g: Battle) {
  const { s, act, bots, pickedAct, setPickedAct, fastShooting, setSel, selUnit, mode, setModeRaw, setMode, endButton, flash, U, modeUnit, shootTargets, ritualOn, onTapUnit, unitLeadModel, unitPortraitDatasheet, unitCard, abilityBar, pactRow, attacksText } = g;
    if (ritualOn) return ritualPanel(g);
    if (mode?.k === 'explosives' && modeUnit) {
      const flags = unitFlags(s, modeUnit);
      const gheist = flags.gheistskull && !modeUnit.used?.['Gheistskull'];
      const maxRange = gheist ? 18 : 8;
      const threshold = flags.esotericExplosives ? 3 : 4;
      return (
        <>
          <div className="small"><b>Explosives</b> ({modeUnit.name}): tap an enemy within {maxRange}" that a grenade model sees{gheist ? ' (Gheistskull)' : ''}</div>
          <div className="row">
            <button className="btn" onClick={() => setMode(null)}>Cancel</button>
            <button className="btn primary grow" disabled={!mode.target} onClick={() => {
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
              flash(`Explosives: [${res.r.join(' ')}] ${res.n} MW`);
              setMode(null);
            }}>Throw (6D6, {threshold}+)</button>
          </div>
        </>
      );
    }
    if (mode?.k === 'shoot' && modeUnit) {
      const opt = { mode: mode.smode, useCloseQuarters: mode.useCQ, profile: mode.profile, skipWeapons: mode.skip };
      const remaining = unfiredWeaponNames(modeUnit);
      const res = mode.target ? buildShootPools(s, modeUnit.id, mode.target, opt) : null;
      // every ranged weapon with more than one profile (its profile switch in the weapons sheet)
      const multiMap = new Map<string, WeaponData>();
      for (const m of alive(modeUnit)) for (const w of m.weapons ?? []) if (w.profiles?.length > 1 && !isMelee(w.profiles[0]) && !multiMap.has(w.name)) multiMap.set(w.name, w);

      // Collect CQ (pistols) and non-CQ ranged weapons
      const cqWeapons = new Map<string, WeaponData>();
      const nonCqWeapons = new Map<string, WeaponData>();
      for (const m of alive(modeUnit)) {
        for (const w of m.weapons ?? []) {
          if (!w.profiles?.length || isMelee(w.profiles[0])) continue;
          if (hasAbility(w.profiles[0], 'close-quarters')) {
            if (!cqWeapons.has(w.name)) cqWeapons.set(w.name, w);
          } else {
            if (!nonCqWeapons.has(w.name)) nonCqWeapons.set(w.name, w);
          }
        }
      }
      const hasCQ = cqWeapons.size > 0 && nonCqWeapons.size > 0;



      // Filter remaining weapons to only those that can actually fire in this mode
      const activeRemaining = remaining.filter((wName) => {
        const isCq = cqWeapons.has(wName);
        if (mode.useCQ) return isCq;
        if (!isCq) return true;
        return alive(modeUnit).some((m) => m.weapons?.some((mw) => mw.name === wName) && !m.weapons?.some((mw) => mw.profiles?.length && !isMelee(mw.profiles[0]) && !hasAbility(mw.profiles[0], 'close-quarters')));
      });

      return (
        <>
          {pactRow(modeUnit)}
          {hasDeathstrikeMissile(modeUnit) && (
            <div className="card deathstrike-control-panel" style={{
              background: 'linear-gradient(135deg, rgba(234, 88, 12, 0.18) 0%, rgba(15, 23, 42, 0.95) 100%)',
              border: '1.5px solid #f97316',
              borderRadius: 8,
              padding: '10px 14px',
              margin: '8px 0',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, color: '#fb923c', fontSize: '13.5px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <Icon name="objective" size={16} /> Deathstrike Missile System
                </div>
                {modeUnit.dsMarker ? (
                  <span style={{ background: 'rgba(234, 88, 12, 0.25)', border: '1px solid #f97316', color: '#fed7aa', padding: '2px 8px', borderRadius: 4, fontSize: '11px', fontWeight: 700 }}>
                    Target: ({modeUnit.dsMarker.x.toFixed(1)}", {modeUnit.dsMarker.y.toFixed(1)}")
                  </span>
                ) : (
                  <span style={{ background: 'rgba(239, 68, 68, 0.2)', border: '1px solid #ef4444', color: '#fca5a5', padding: '2px 8px', borderRadius: 4, fontSize: '11px', fontWeight: 700 }}>
                    No Target Marker
                  </span>
                )}
              </div>
              <div style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: 1.4 }}>
                {modeUnit.dsMarker
                  ? 'Target marker active. If this unit Remained Stationary this turn and did not designate/adjust this phase, launch the Plasma Warhead to hit every unit within 6"!'
                  : 'Place a Deathstrike Target marker anywhere on the battlefield. When launched, the Plasma Warhead deals 2D6 + Blast attacks to every unit within 6"!'}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn small"
                  style={{ background: '#1e293b', borderColor: '#475569', color: '#f8fafc', fontWeight: 700 }}
                  disabled={!canDesignateDeathstrike(s, modeUnit)}
                  onClick={() => setMode({ k: 'deathstrike-target', unitId: modeUnit.id })}
                >
                  <Icon name="objective" size={14} />
                  {modeUnit.dsMarker ? 'Adjust Target Marker' : 'Designate Target Marker'}
                </button>
                <button
                  type="button"
                  className="btn small primary"
                  style={{
                    background: canFireDeathstrike(s, modeUnit) ? 'linear-gradient(180deg, #ea580c 0%, #c2410c 100%)' : undefined,
                    borderColor: canFireDeathstrike(s, modeUnit) ? '#f97316' : undefined,
                    color: '#fff',
                    fontWeight: 800,
                  }}
                  disabled={!canFireDeathstrike(s, modeUnit)}
                  onClick={() => {
                    act((g) => {
                      const gu = unitById(g, modeUnit.id);
                      fireDeathstrikeWarhead(g, gu);
                    });
                    flash(`Plasma Warhead detonated at target marker!`);
                  }}
                >
                  <Icon name="shoot" size={14} />
                  Launch Warhead (6" Blast)
                </button>
              </div>
              {!canFireDeathstrike(s, modeUnit) && (
                <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                  {!hasDeathstrikeMissile(modeUnit) ? 'Warhead already spent this battle.'
                    : !modeUnit.dsMarker ? 'Place a target marker on the battlefield first.'
                    : (modeUnit.used ?? {})['dsDesignated'] === `${s.turn}:${s.phase}` ? 'Target designated/adjusted this phase — can launch in a later phase.'
                    : modeUnit.move && modeUnit.move !== 'stationary' ? 'Unit moved this turn — must Remain Stationary to launch.'
                    : ''}
                </div>
              )}
            </div>
          )}
          {!mode.target && <div className="sheet-head">
            <Portrait kind={unitToken(modeUnit)} owner={modeUnit.owner} character={modeUnit.models.some((x) => x.isCharacter && !x.dead)} size={44} datasheet={unitPortraitDatasheet(modeUnit)} fallback={unitLeadModel(modeUnit)?.source} />
            <span className="grow sheet-title"><b>{modeUnit.name}</b><span>{mode.overwatch ? 'Overwatch' : mode.smode === 'snap' ? 'Snap Shooting' : mode.smode === 'closeQuarters' ? 'Close-quarters' : 'Shooting'}{mode.target ? `, at ${U(mode.target).name}` : ''}</span></span>
            <button type="button" className="round-btn uc-close" aria-label="Close" onClick={() => setMode(null)}><Icon name="close" size={16} /></button>
          </div>}
          {mode.target && (() => {
            // the iPhone / Android sheet (p1-weapons): the target, its numbers, one switch per weapon
            const T = U(mode.target);
            const dm = alive(T)[0];
            const inv = dm ? effectiveInSv(s, T, dm, true, false, modeUnit) : null;
            const pools = res && !res.error ? res.pools : [];
            const names = mode.overwatch ? [...new Set(pools.map((p) => p.weapon))] : remaining;
            return (
              <div className="wpn-sheet">
                <div className="sheet-head">
                  <Portrait kind={unitToken(T)} owner={T.owner} character={T.models.some((x) => x.isCharacter && !x.dead)} size={44} datasheet={unitPortraitDatasheet(T)} fallback={unitLeadModel(T)?.source} />
                  <span className="grow sheet-title"><b>{T.name}</b><span>Target, {unitDistance(modeUnit, T).toFixed(1)}" away</span></span>
                  <button type="button" className="round-btn uc-close" aria-label="Close" onClick={() => setMode(null)}><Icon name="close" size={16} /></button>
                </div>
                {dm && (
                  <div className="stat-tiles">
                    <span><small>T</small><b>{dm.profile.T}</b></span>
                    <span><small>Sv</small><b>{dm.profile.Sv}+</b></span>
                    {inv !== null && <span><small>Inv</small><b>{inv}++</b></span>}
                    <span><small>W</small><b>{dm.profile.W}</b></span>
                    <span><small>Models</small><b>{alive(T).length}</b></span>
                  </div>
                )}
                {hasCQ && (
                  <div className="seg wpn-cq" role="group" aria-label="Fire mode">
                    <button type="button" className={mode.useCQ ? '' : 'on'} aria-pressed={!mode.useCQ} onClick={() => setModeRaw({ ...mode, useCQ: false })}>Standard weapons</button>
                    <button type="button" className={mode.useCQ ? 'on' : ''} aria-pressed={!!mode.useCQ} onClick={() => setModeRaw({ ...mode, useCQ: true })}>Pistols</button>
                  </div>
                )}
                {/* [CLOSE-QUARTERS] (24.07): each model fires its pistols or its other guns, never both; a model whose only gun is a pistol fires it with the rest */}
                {hasCQ && <div className="list-note wpn-cq-note">{mode.useCQ ? 'Pistols: every model fires its pistols, no other guns.' : 'A model fires its pistols or its other guns, not both. Pistols left on here belong to models with no other gun.'}</div>}
                <div className="wpn-list">
                  {names.map((n) => {
                    const ps = pools.filter((p) => p.weapon === n);
                    const can = mode.overwatch || activeRemaining.includes(n);
                    const off = (mode.skip ?? []).includes(n);
                    const p = ps[0];
                    const models = ps.reduce((a, x) => a + x.models, 0);
                    const w = multiMap.get(n);
                    const save = p && dm ? Math.min(dm.profile.Sv - p.ap, inv ?? 7) : null;
                    return (
                      <div key={n} className={`wpn-row ${can && !off ? '' : 'off'}`}>
                        <div className="wpn-line">
                          {!mode.overwatch && activeRemaining.length > 1 && can
                            ? <button type="button" className={`switch ${off ? '' : 'on'}`} role="switch" aria-checked={!off} aria-label={n} onClick={() => setModeRaw({ ...mode, skip: off ? (mode.skip ?? []).filter((x) => x !== n) : [...(mode.skip ?? []), n] })}><i /></button>
                            : <span className={`wpn-dot ${can && p ? 'on' : ''}`} aria-hidden="true" />}
                          <span className="grow wpn-name"><b>{n}{models ? <small> x{models}</small> : null}</b>
                            <span>{!can ? (cqWeapons.has(n) ? 'Pistol, not with the other weapons' : 'Not in this fire mode') : off ? 'Not firing' : p ? attacksText(ps).replace(/^A (.*)$/, '$1 attacks') + (!mode.useCQ && cqWeapons.has(n) ? ', models with no other gun' : '') : 'Out of range or sight'}</span></span>
                        </div>
                        {w && can && !off && (
                          <div className="seg" role="group" aria-label={`${n} profile`}>
                            {w.profiles.map((pr, i) => (
                              <button key={pr.name} type="button" className={(mode.profile?.[n] ?? 0) === i ? 'on' : ''} onClick={() => setModeRaw({ ...mode, profile: { ...mode.profile, [n]: i } })}>{pr.name.replace(n, '').replace(/^\s*[-–]\s*/, '') || pr.name}</button>
                            ))}
                          </div>
                        )}
                        {p && !off && (
                          <WeaponChips p={p} save={save}>
                            <span className="wpn-exp">≈ <b>{fmtSlain(ps.reduce((a, x) => a + expectedDamage(s, x, T).models, 0))}</b> slain</span>
                          </WeaponChips>
                        )}
                      </div>
                    );
                  })}
                </div>
                {pools.length > 0 && (() => {
                  // the old version's estimate, kept (owner, 6 Dec 2026): models slain on average and the wounds through the saves
                  const ex = pools.map((x) => expectedDamage(s, x, T));
                  const slain = ex.reduce((a, x) => a + x.models, 0), through = ex.reduce((a, x) => a + x.unsaved, 0), n = alive(T).length;
                  return (
                    <div className="wpn-total">
                      <b className="num">≈ {fmtSlain(slain)}</b>
                      <span>of {n} {n === 1 ? 'model' : 'models'} slain on average, {Math.min(100, Math.round((slain / n) * 100))}% of the unit<small>{through.toFixed(1)} wounds through the saves</small></span>
                    </div>
                  );
                })()}
              </div>
            );
          })()}
          {!mode.target && shootTargets.length > 0 && (
            <div className="pick-list" role="group" aria-label="Targets in range">
              <div className="pick-list-head">Pick a target<span className="pick-count">{shootTargets.length} in range</span></div>
              {shootTargets.map((id) => {
                const t = U(id);
                const d = unitDistance(modeUnit, t);
                const n = alive(t).length;
                return (
                  <button key={id} className="pick-row" onClick={() => onTapUnit(id)}>
                    <span className="pick-pic"><Portrait kind={unitToken(t)} owner={t.owner} character={t.models.some((x) => x.isCharacter && !x.dead)} size={44} datasheet={unitPortraitDatasheet(t)} fallback={unitLeadModel(t)?.source} /></span>
                    <span className="grow pick-text"><b>{t.name}</b><span>{n} {n === 1 ? 'model' : 'models'}, {d.toFixed(1)}" away</span></span>
                    <span className="pick-chev" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
          {!mode.target && shootTargets.length > 0 && <div className="list-note">Or tap a ringed unit on the map.</div>}
          {!mode.overwatch && abilityBar(modeUnit.owner, { unitId: modeUnit.id, whens: ['selectedToShoot', 'shooting'] })}
          {res?.error && <div className="err">{res.error}</div>}
          {res && !res.error && (() => {
            // what changes the rolls (army rules, stratagems, abilities, the target's cover, Stealth or Lone Operative),
            // then what the target saves with (p1-weapons: notes under the weapons)
            const T = U(mode.target!);
            const tFlags = unitFlags(s, T);
            const flags = [
              (T.core.stealth || tFlags.stealth || T.buffs?.some((b) => b.kind === 'smoke')) && 'Stealth: -1 to hit',
              ((!T.sources || T.sources.length <= 1) && (T.core.loneOperative || loneOperativeNow(s, T) || tFlags.loneOperative)) && 'Lone Operative: only within 12"',
            ].filter(Boolean) as string[];
            const notes = [...new Set(res.pools.flatMap((x) => [x.attackNote, x.skillNote, x.hitNote, x.woundNote]).flatMap((n) => (n ?? '').split(' · ')).map((n) => n.trim()).filter((n) => n && !/^\d+ models? × A/.test(n) && !/^S\d+ vs T\d+/.test(n)))];
            const dm = alive(T)[0];
            const invR = dm ? effectiveInSv(s, T, dm, true, false, modeUnit) : null, invM = dm ? effectiveInSv(s, T, dm, false, false, modeUnit) : null;
            const defLine = dm ? `${T.name}: save ${dm.profile.Sv}+, invulnerable ${invR === null && invM === null ? 'none' : invR === invM ? `${invR}+` : `${invR === null ? 'none' : invR + '+'} against ranged, ${invM === null ? 'none' : invM + '+'} against melee`}` : '';
            return (
              <div className="roll-notes">
                {[...flags, ...notes].map((n) => <div key={n} className="roll-note"><Icon name="flag" size={16} /><span>{n}</span></div>)}
                {defLine && <div className="roll-note quiet"><Icon name="shield" size={16} /><span>{defLine}</span></div>}
              </div>
            );
          })()}
          {res && !res.error && res.notes.map((n) => <div key={n} className="err">{n}</div>)}
          <div className="row">
            <button className="btn primary grow fire-btn" data-coach="fire" disabled={!res || !res.pools.length} onClick={() => {
              const skip = fastShooting || bots.includes(modeUnit.owner);
              act((g) => {
                const gu = unitById(g, modeUnit.id);
                if (mode.overwatch) spendStratagem(g, gu.owner, 'fire-overwatch', gu);
                if (skip) { autoShoot(g, gu.id, mode.target!, opt, !!mode.overwatch); return; }
                const r = buildShootPools(g, gu.id, mode.target!, opt);
                startAttack(g, mode.overwatch ? 'overwatch' : 'shoot', gu.id, mode.target!, r.pools);
              });
              // the unit has shot: its buttons go away so the board (and the shot) can be seen
              setMode(null);
              if (skip) setSel(null);
            }}>Fire{mode.overwatch ? ' (1CP)' : ''}{res && !res.error && res.pools.length > 0 && <small >{attacksText(res.pools).replace(/^A (.*)$/, '$1 attacks')}</small>}</button>
          </div>
        </>
      );
    }
    const actKey = (o: ReturnType<typeof actionOptions>[number]) => o.unitId + o.action + (o.objId ?? '') + (o.terrainId ?? '') + (o.targetId ?? '');
    // a picked action waits for a second tap, so two units with the same name cannot be mixed up
    const confirmAct = () => {
      const o = actionOptions(s).find((x) => actKey(x) === pickedAct);
      if (!o) return null;
      const au = s.units.find((x) => x.id === o.unitId);
      const lead = au ? unitLeadModel(au) : undefined;
      return (
        <div className="row" style={{ marginTop: 6, gap: 6, alignItems: 'center' }}>
          {au && lead && <Portrait kind={unitToken(au)} owner={au.owner} character={au.models.some((m) => m.isCharacter && !m.dead)} size={34} datasheet={unitPortraitDatasheet(au)} fallback={[lead.name && lead.name !== lead.source ? modelPortraitKey(lead.source, lead.name) : lead.source, lead.source]} />}
          <span className="small grow">{o.label}</span>
          <button className="btn primary small" onClick={() => { act((g) => startAction(g, o)); flash(`${o.name}: started`); setPickedAct(null); setSel(o.unitId); }}>Confirm</button>
          <button className="btn small" onClick={() => setPickedAct(null)}>Cancel</button>
        </div>
      );
    };
    const mine = boardUnits(s, s.active);
    const u = selUnit && mine.includes(selUnit) ? selUnit : null;
    const modes = u ? shootingModes(s, u) : [];
    const canExplode = u && !u.selectedToShoot && !isEngaged(s, u) && u.move !== 'advance' && u.move !== 'fallback' && (hasKw(u, 'GRENADES') || hasKw(u, 'EXPLOSIVES')) && !canUseStratagem(s, u.owner, 'explosives', u);
    return (
      <>
        {!bots.includes(s.active) && ritualsReopenable(s, s.active) && (
          <button className="btn small" style={{ marginBottom: 6 }} onClick={() => act((g) => reopenRituals(g, g.active))}>Rituals (psychic tests)</button>
        )}
        {actionOptions(s).length > 0 && (
          <div className="mact" style={{ background: 'rgba(37, 99, 235, 0.15)', border: '1px solid rgba(59, 130, 246, 0.5)', borderRadius: 8, padding: '8px 12px', margin: '6px 0' }}>
            <div className="mact-head" style={{ fontWeight: 700, color: '#93c5fd', fontSize: '0.85rem', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Icon name="objective" size={15} /> Mission actions
            </div>
            {/* the same choice the bot makes for itself: an action where it is worth more than that unit's shooting */}
            <button className="btn small mact-auto" style={{ marginBottom: 6 }} onClick={() => { const n = act((g) => autoActions(g, g.active)); flash(n ? `${n} mission action${n > 1 ? 's' : ''} started` : 'Shooting is worth more for every unit this turn'); }}>
              <Icon name="objective" size={14} /> Pick the best actions for me
            </button>
            <div className="row wrap mact-list" style={{ gap: 6 }}>
              {actionOptions(s).map((o) => {
                // the unit's picture first: the label names it, but several squads read alike and a face is found faster
                const au = s.units.find((x) => x.id === o.unitId);
                const lead = au ? unitLeadModel(au) : undefined;
                return (
                  <button
                    key={actKey(o)}
                    className={`btn small mact-row ${pickedAct === actKey(o) ? 'primary' : ''}`}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 8, textAlign: 'left', maxWidth: '100%' }}
                    onClick={() => { setPickedAct(actKey(o)); setSel(o.unitId); }}
                  >
                    {au && lead && <Portrait kind={unitToken(au)} owner={au.owner} character={au.models.some((m) => m.isCharacter && !m.dead)} size={34} datasheet={unitPortraitDatasheet(au)} fallback={[lead.name && lead.name !== lead.source ? modelPortraitKey(lead.source, lead.name) : lead.source, lead.source]} />}
                    <span>{o.label}</span>
                  </button>
                );
              })}
            </div>
            {confirmAct()}
          </div>
        )}
        {u && (
          <>
            <div className="row acts sticky-action-bar">
              {modes.length > 0 && (
                <button className="btn primary" data-coach="shoot" onClick={() => {
                  act((g) => autoSelectToShoot(g, unitById(g, u.id)));
                  setMode({ k: 'shoot', unitId: u.id, smode: modes[0], target: null, useCQ: false, profile: {} });
                }}>
                  <Icon name="shoot" /> Shoot
                </button>
              )}
              {hasDeathstrikeMissile(u) && (
                <button
                  type="button"
                  className="btn primary"
                  disabled={!canFireDeathstrike(s, u)}
                  style={{
                    background: canFireDeathstrike(s, u) ? 'linear-gradient(180deg, #ea580c 0%, #c2410c 100%)' : undefined,
                    borderColor: canFireDeathstrike(s, u) ? '#f97316' : undefined,
                    color: '#fff',
                    fontWeight: 800,
                  }}
                  onClick={() => {
                    act((g) => fireDeathstrikeWarhead(g, unitById(g, u.id)));
                    play('plasma');
                    flash('Deathstrike Warhead launched!');
                  }}
                >
                  <Icon name="shoot" /> Launch Warhead
                </button>
              )}
              {hasDeathstrikeMissile(u) && (
                <button
                  type="button"
                  className="btn"
                  disabled={!canDesignateDeathstrike(s, u)}
                  onClick={() => {
                    setMode({ k: 'deathstrike-target', unitId: u.id });
                    flash('Tap battlefield to place Deathstrike target marker (6" radius)');
                  }}
                >
                  <Icon name="objective" /> {u.dsMarker ? 'Relocate Marker' : 'Designate Target'}
                </button>
              )}
              {modes.length === 0 && !hasDeathstrikeMissile(u) && <span className="muted small">{u.selectedToShoot ? 'Already shot' : u.move === 'fallback' ? 'Fell Back: cannot shoot' : u.move === 'advance' ? 'Advanced (no Assault weapons)' : 'Cannot shoot'}</span>}
              {canExplode && <button className="btn small" onClick={() => setMode({ k: 'explosives', unitId: u.id, target: null })}>Explosives 1CP</button>}
              {u.weaponsFired.length > 0 && !u.selectedToShoot && <button className="btn small ghost" onClick={() => act((g) => endUnitShooting(unitById(g, u.id)))}>Done shooting with this unit</button>}
            </div>
            {hasDeathstrikeMissile(u) && u.dsMarker && (
              <div className="tiny muted" style={{ margin: '4px 0 6px 0', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Icon name="objective" size={13} /> Target Marker: ({u.dsMarker.x.toFixed(1)}", {u.dsMarker.y.toFixed(1)}") · 6" Blast Zone
              </div>
            )}
            {unitCard(u)}
            {u.weaponsFired.length > 0 && !u.selectedToShoot && <div className="tiny muted">Already fired: {u.weaponsFired.join(', ')} · its other weapons can shoot another target</div>}
            {actionOptions(s).filter((o) => o.unitId === u.id).length > 0 && (
              <div className="action-box">
                <div className="tiny"><b>Mission action</b> — instead of shooting (this unit cannot shoot or charge this turn)</div>
                {actionOptions(s).filter((o) => o.unitId === u.id).map((o) => (
                  <button key={actKey(o)} className={`btn small ${pickedAct === actKey(o) ? 'primary' : ''}`} onClick={() => setPickedAct(actKey(o))}>{o.label}</button>
                ))}
                {confirmAct()}
              </div>
            )}
          </>
        )}
        {!u && actionOptions(s).length > 0 && <div className="tiny muted">{new Set(actionOptions(s).map((o) => o.unitId)).size} unit(s) can start a mission action ({[...new Set(actionOptions(s).map((o) => o.name))].join(', ')}) — tap a unit to see it</div>}
        {s.pendingActions.filter((a) => a.player === s.active).length > 0 && <div className="tiny"><Icon name="wait" size={13} /> Actions completing at the end of the turn: {s.pendingActions.filter((a) => a.player === s.active).map((a) => `${MISSIONS.actions[a.action].name} (${U(a.unitId).name})`).join(', ')}</div>}
        {u && abilityBar(u.owner, { unitId: u.id, whens: ['shooting', 'afterShootingButton', 'anyPhase'] })}
        {selUnit && selUnit.owner !== s.active && unitCard(selUnit)}
        {(() => {
          const can = mine.filter((x) => shootingModes(s, x).length > 0 || hasDeathstrikeMissile(x)).length;
          return endButton('shooting', 'End Shooting', can > 0 && !mine.some((x) => x.shotTurn === s.turn || x.selectedToShoot), 'No unit has shot yet',
            can ? `${can} unit${can > 1 ? 's' : ''} can still shoot` : 'No unit left to shoot');
        })()}
      </>
    );
}
