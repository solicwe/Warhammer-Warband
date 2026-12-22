import { onAuto } from '../../../ai/autoPlay';
import { WeaponChips } from '../../WeaponChips';
import { buildFightPools, effectiveInSv, fightCanSplit, fightRemaining, finishAttack, meleeWeapons, resolveAll, startAttack } from '../../../engine/attack';
import { autoPileMove, consolidateEligible, consolidateMode, concludeFight, endConsolidateStep, endPileInStep, markFought, openCounteroffensive, pileInEligible, pileDistance } from '../../../engine/game';
import { Icon } from '../../Icon';
import { alive, boardUnits, canUseStratagem, isEngaged, spendStratagem, unitById } from '../../../engine/state';
import { ModelState } from '../../../engine/types';
import { hasAbility } from '../../../engine/weapons';
import { startPaths, pName } from '../shared';
import type { Battle } from '../useBattle';
import { pilePanel } from './pilePanel';
import { Portrait, unitToken } from '../../Tokens';

export function fightPanel(g: Battle) {
  const { best, s, act, bots, fastShooting, setSel, selUnit, mode, setModeRaw, setMode, fc, modeUnit, fightTargets, unitPill, unitCard, abilityBar, pactRow, attacksText, unitLeadModel, unitPortraitDatasheet, unitTile } = g;
    const f = s.fight!;
    if (mode?.k === 'pile') return pilePanel(g);
    if (f.step === 'pileIn') {
      // the bot's side piles in on its own; a person picks which units pile in (a unit that just charged included) before anything fights
      const p = f.stepPlayer;
      const ready = boardUnits(s, p).filter((x) => pileInEligible(s, x) && !f.movedThisStep.includes(x.id));
      if (bots.includes(p) || onAuto(s, p) || !ready.length) {
        setTimeout(() => act((g) => {
          if (g.fight?.step !== 'pileIn' || g.fight.stepPlayer !== p) return;
          for (const u of boardUnits(g, p).filter((x) => pileInEligible(g, x) && !g.fight!.movedThisStep.includes(x.id))) autoPileMove(g, u, 'pileIn');
          endPileInStep(g);
        }, true), 0);
        return null;
      }
      return (
        <>
          <div className="sheet-head"><span className="grow sheet-title"><b>Pile in</b><span>{pName(s, p)}: units that charged or are engaged may move up to 3" towards the enemy, then the fighting starts</span></span></div>
          <div className="unit-strip">{ready.map((u) => unitPill(u, false, () => { setSel(u.id); setMode({ k: 'pile', unitId: u.id, kind: 'pileIn' }, startPaths(u)); }))}</div>
          <div className="row">
            <button className="btn" onClick={() => act((g) => { for (const u of boardUnits(g, p).filter((x) => pileInEligible(g, x) && !g.fight!.movedThisStep.includes(x.id))) autoPileMove(g, u, 'pileIn'); endPileInStep(g); })}>Pile in all (auto)</button>
            <button className="btn primary grow" onClick={() => act((g) => endPileInStep(g))}>Done <Icon name="next" /></button>
          </div>
        </>
      );
    }
    if (f.step === 'consolidate') {
      // the bot's side consolidates on its own; a player picks which of their units consolidate, and how
      const p = f.stepPlayer;
      const ready = boardUnits(s, p).filter((x) => consolidateEligible(s, x) && consolidateMode(s, x).mode && !f.movedThisStep.includes(x.id));
      if (bots.includes(p) || !ready.length) {
        setTimeout(() => act((g) => {
          if (g.fight?.step !== 'consolidate' || g.fight.stepPlayer !== p) return;
          if (bots.includes(p)) for (const u of boardUnits(g, p).filter((x) => consolidateEligible(g, x) && consolidateMode(g, x).mode)) autoPileMove(g, u, 'consolidate');
          endConsolidateStep(g);
        }, true), 0);
        return null;
      }
      return (
        <>
          <div className="sheet-head"><span className="grow sheet-title"><b>Consolidate</b><span>{pName(s, p)}: units that fought may move up to 3" towards an enemy or an objective</span></span></div>
          <div className="unit-strip">{ready.map((u) => unitPill(u, false, () => { setSel(u.id); setMode({ k: 'pile', unitId: u.id, kind: 'consolidate' }, startPaths(u)); }))}</div>
          <button className="btn primary" onClick={() => act((g) => endConsolidateStep(g))}>Done <Icon name="next" /></button>
        </>
      );
    }
    // fight step
    if (mode?.k === 'fight' && modeUnit) {
      const u = modeUnit;
      // a choice only for models that carry more than one melee weapon; every other model just fights with its own
      const own = (m: ModelState) => meleeWeapons(m).filter((w) => w.profiles?.length && !hasAbility(w.profiles[0], 'extra-attacks'));
      const weapons = [...new Map(alive(u).filter((m) => own(m).length > 1).flatMap(own).map((w) => [w.name, w])).values()];
      const chars = alive(u).filter((m) => m.isCharacter);
      const ec = canUseStratagem(s, u.owner, 'epic-challenge', u);
      // melee weapons with several profiles (strike / sweep): the player picks one, as when shooting
      const multi = [...new Map(alive(u).flatMap(own).filter((w) => w.profiles.length > 1).map((w) => [w.name, w])).values()];
      // the best weapon and profiles are picked to start with; the player's own picks come first
      const chosen = { weapon: mode.weapon ?? best.weapon, profile: { ...best.profile, ...mode.profile } };
      const res = mode.target ? buildFightPools(s, u.id, mode.target, { ...chosen, epicChallengeModel: mode.epic ? chars[0]?.id : undefined, split: mode.split }) : null;
      // every melee weapon of the unit as a card like the Shooting panel's; a rule that changes one (an Enhancement's +1 Damage) shows in colour
      const plain = [...new Map(alive(u).flatMap((m) => meleeWeapons(m)).filter((w) => w.profiles?.length === 1).map((w) => [w.name, w])).values()];
      const previewPools = res ? undefined : fightTargets.length ? buildFightPools(s, u.id, fightTargets[0], chosen).pools : undefined;
      // a weapon the build did not use (the models fight with the Power claw, the card of the Close combat weapon still shows the +1 WS of an aura): its own pools
      const cardTarget = mode.target ?? fightTargets[0];
      const cardPools = (() => {
        const base = res?.pools ?? previewPools ?? [];
        if (!cardTarget) return base;
        const have = new Set(base.map((x) => x.weapon));
        const extra = [...plain, ...multi, ...weapons].filter((w, i, a) => !have.has(w.name) && a.findIndex((x) => x.name === w.name) === i)
          .flatMap((w) => buildFightPools(s, u.id, cardTarget, { weapon: w.name, profile: chosen.profile }).pools);
        return extra.length ? [...base, ...extra] : base;
      })();
      return (
        <>
          {(() => {
            // iPhone (p1-fight): the unit, its target, one row per melee weapon with the rolls it needs
            const T = mode.target ? unitById(s, mode.target) : null;
            const dm = T ? alive(T)[0] : undefined;
            const inv = T && dm ? effectiveInSv(s, T, dm, false, false, u) : null;
            const groups = new Map<string, typeof cardPools>();
            for (const x of cardPools) groups.set(x.weapon, [...(groups.get(x.weapon) ?? []), x]);
            return (
              <div className="wpn-sheet">
                <div className="sheet-head">
                  <Portrait kind={unitToken(u)} owner={u.owner} character={u.models.some((x) => x.isCharacter && !x.dead)} size={44} datasheet={unitPortraitDatasheet(u)} fallback={unitLeadModel(u)?.source} />
                  <span className="grow sheet-title"><b>{u.name}</b><span>{T ? `Fights ${T.name}` : fightTargets.length > 1 ? 'Tap a target' : 'Fight'}{u.chargedTurn === s.turn ? ', charged' : ''}</span></span>
                  <button type="button" className="round-btn uc-close" aria-label="Close" onClick={() => setMode(null)}><Icon name="close" size={16} /></button>
                </div>
                <div className="sec-head"><b>Melee weapons</b><span>one per model</span></div>
                <div className="wpn-list">
                  {[...groups.entries()].map(([name, ps]) => {
                    const pick = weapons.some((w) => w.name === name);
                    const used = res?.pools.filter((x) => x.weapon === name) ?? [];
                    // ticked is what the models really fight with (two loadouts may tick two); before a target, what will be
                    const on = !pick || (res ? used.length > 0 : chosen.weapon === name);
                    const p0 = ps[0];
                    const models = used.reduce((a, x) => a + x.models, 0);
                    const save = dm ? Math.min(dm.profile.Sv - p0.ap, inv ?? 7) : null;
                    const w = multi.find((x) => x.name === name);
                    return (
                      <div key={name} className={`wpn-row ${on ? '' : 'off'}`}>
                        <div className="wpn-line">
                          {pick ? <button type="button" className={`wpn-radio ${on ? 'on' : ''}`} role="radio" aria-checked={on} aria-label={name} onClick={() => setModeRaw({ ...mode, weapon: name })} /> : <span className="wpn-dot on" aria-hidden="true" />}
                          <span className="grow wpn-name"><b>{name}{models ? <small> x{models}</small> : null}</b><span>{used.length ? attacksText(used).replace(/^A (.*)$/, '$1 attacks') : T ? 'Not used' : 'Pick a target'}</span></span>
                        </div>
                        {w && on && (
                          <div className="seg" role="group" aria-label={`${name} profile`}>
                            {w.profiles.map((pr, i) => <button key={pr.name} type="button" className={(chosen.profile[name] ?? 0) === i ? 'on' : ''} onClick={() => setModeRaw({ ...mode, profile: { ...mode.profile, [name]: i } })}>{pr.name.replace(name, '').replace(/^\s*[-–]\s*/, '') || pr.name}</button>)}
                          </div>
                        )}
                        <WeaponChips p={p0} save={save} />
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
          {pactRow(u)}
          <div className="row">
            {mode.target && fightCanSplit(s, u, unitById(s, mode.target)) && <button className={`btn small ${mode.split ? 'on' : ''}`} onClick={() => setModeRaw({ ...mode, split: !mode.split })} title="Half of each such model's attacks go here, the rest to the next unit">Split attacks</button>}
            {chars.length > 0 && !ec && <button className={`btn small ${mode.epic ? 'on' : ''}`} onClick={() => setModeRaw({ ...mode, epic: !mode.epic })}>Epic Challenge 1CP</button>}
          </div>
          {abilityBar(u.owner, { unitId: u.id, whens: ['selectedToFight', 'fightStartButton'] })}
          {res?.notes.map((n) => <div key={n} className="err">{n}</div>)}
          <div className="row">
            <button className="btn primary grow fire-btn" disabled={!res || !res.pools.length} onClick={() => {
              const skip = fastShooting;
              act((g) => {
                const gu = unitById(g, u.id);
                if (mode.epic) spendStratagem(g, gu.owner, 'epic-challenge', gu);
                const r = buildFightPools(g, gu.id, mode.target!, { ...chosen, epicChallengeModel: mode.epic ? chars[0]?.id : undefined, split: mode.split });
                startAttack(g, 'fight', gu.id, mode.target!, r.pools);
                if (skip && g.window?.kind !== 'stratReaction') { // a stratagem question for the target waits first
                  resolveAll(g);
                  finishAttack(g);
                  concludeFight(g, gu.id);
                }
              });
              setMode(null);
              if (skip) setSel(null);
            }}>Fight{res && res.pools.length > 0 && <small >{attacksText(res.pools).replace(/^A (.*)$/, '$1 attacks')}</small>}</button>
            {/* nothing to hit (out of reach, no model engaged): the unit can still be passed over so the phase moves on */}
            {(!mode.target || !res?.pools.length) && <button className="btn small" onClick={() => { act((g) => markFought(g, unitById(g, u.id), false)); setMode(null); setSel(null); }}>Does not fight</button>}
          </div>
        </>
      );
    }
    const cands = fc!;
    const overrunReady = selUnit && cands.units.includes(selUnit) && !isEngaged(s, selUnit) && selUnit.chargedTurn !== s.turn;
    return (
      <>
        {cands.player !== null && <div className="sheet-head"><span className="grow sheet-title"><b>Pick a unit to fight</b><span>{pName(s, cands.player)}{cands.units.some((u) => u.chargedTurn === s.turn || u.core.fightsFirst || u.foughtFirstUntilTurn === s.turn) ? ', Fights First units first' : ''}</span></span></div>}

        {/* who can fight, as buttons: on a phone the map is half covered and the units are small to tap */}
        {cands.player !== null && !bots.includes(cands.player) && cands.units.length > 0 && !(selUnit && cands.units.includes(selUnit)) && <div className="unit-strip">{cands.units.map((x) => unitTile(x, () => setSel(x.id)))}</div>}
        {selUnit && cands.units.includes(selUnit) && unitCard(selUnit)}
        {selUnit && cands.units.includes(selUnit) && (isEngaged(s, selUnit) || selUnit.chargedTurn === s.turn) && selUnit.owner === cands.player && (
          <div className="row">
            <button className="btn primary grow" onClick={() => {
              const eng = fightRemaining(s, selUnit).map((e) => e.id);
              const tgt = eng.length === 1 ? eng[0] : (selUnit.chargeTargets?.length === 1 ? selUnit.chargeTargets[0] : null);
          setModeRaw({ k: 'fight', unitId: selUnit.id, target: tgt, epic: false });
            }}><Icon name="fight" /> Fight with {selUnit.name}</button>
            {!isEngaged(s, selUnit) && <button className="btn small" onClick={() => act((g) => markFought(g, unitById(g, selUnit.id), false))}>Skip (does not fight)</button>}
            {selUnit.fightPart?.key === `${s.turn}:${s.phase}` && <button className="btn small" onClick={() => act((g) => { markFought(g, unitById(g, selUnit.id)); openCounteroffensive(g, selUnit.owner); })}>Done fighting</button>}
          </div>
        )}
        {overrunReady && selUnit!.owner === cands.player && (
          <div className="row">
            <span className="small grow">{selUnit!.name} is no longer engaged</span>
            <button className="btn primary small" onClick={() => setMode({ k: 'pile', unitId: selUnit!.id, kind: 'pileIn', overrun: true }, startPaths(selUnit!))}><Icon name="fight" /> Overrun (pile in {pileDistance(s, selUnit!, 'pileIn')}")</button>
            <button className="btn small" onClick={() => act((g) => markFought(g, unitById(g, selUnit!.id), false))}>Skip (does not fight)</button>
          </div>
        )}
        {cands.units.length === 0 && <div className="muted small">No units can fight</div>}
      </>
    );
}
