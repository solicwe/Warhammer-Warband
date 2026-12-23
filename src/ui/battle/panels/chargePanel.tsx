import { autoCharges, autoDeclareCharge, onAuto } from '../../../ai/autoPlay';
import { p2d6 } from '../../../ai/botEval';
import { autoApproach, canDetReroll, canFly, chargeBlockers, chargeEligibility, chargeNeed, crushingImpact, detReroll, heroicCandidates, rerollCharge, settleMove, validateMove } from '../../../engine/game';
import { alive, boardUnits, canUseStratagem, engagedEnemies, hasKw, isEngaged, unitById, unitDistance } from '../../../engine/state';
import type { UnitState } from '../../../engine/types';
import type { Dock } from '../dock';
import { mergePaths, PRESSED, startPaths } from '../shared';
import type { Battle } from '../useBattle';
import { armyAbilities, readyActs, unitAbilities } from './abilities';
import { targetStrip } from './attack';

/** The 2D6 are rolled: the enemies the roll reaches, and the move into contact. */
function chargeMove(g: Battle, u: UnitState): Dock {
  const { s, act, mode, setModeRaw, setDraft, setCheck, setMode, flash, U, chargeOpts, confirmMove, moveDock } = g;
  if (mode?.k !== 'charge') return {};
  const roll = u.chargeRoll ?? 0;
  const six = mode.heroic === 'fray' ? 6 : undefined;
  const finish = () => {
    if (!mode.heroic) return;
    // Countercharge (Champions of Fenris) lets another CHARACTER intervene in the same phase
    act((g) => { g.window = heroicCandidates(g, u.owner).length ? { kind: 'heroicIntervention', player: u.owner } : null; });
  };
  const fail = () => { setMode(null); finish(); flash(`${u.name}: charge failed`); };
  // who stands so close behind a target that no model can touch it without being near them too
  const blockers = (id: string) => chargeBlockers(s, u, U(id), mode.targets, roll);
  const stuck = mode.targets.length && mode.targets.every((t) => blockers(t).length) ? blockers(mode.targets[0]) : [];
  const names = stuck.map((e) => e.name).join(' and ');
  const again = (fn: Parameters<typeof act>[0]) => { act(fn); setModeRaw({ ...mode, targets: [] }); setDraft(startPaths(u)); };
  const auto = () => {
    const opts = { targets: mode.targets, fly: mode.fly };
    const path = settleMove(s, u, 'charge', mergePaths(startPaths(u), autoApproach(s, u, mode.targets.map(U), roll)), { ...opts, maxFor: () => roll });
    setDraft(path);
    const chk = validateMove(s, u, 'charge', path, opts);
    setCheck(chk.ok ? null : chk);
  };
  const ready = mode.targets.length > 0 && !names;
  const { near } = chargeNeed(s, u, mode.fly);
  const options = (
    <>
      {chargeOpts.length > 0
        ? targetStrip(g, chargeOpts, mode.targets, (t) => (blockers(t.id).length ? 'Blocked' : `${unitDistance(u, t).toFixed(1)}"`))
        : <div className="hint">No enemy within the roll{near < 99 ? `: the nearest is ${near.toFixed(1)}" away` : ''}</div>}
      {names && <div className="err" role="status">No model can touch {mode.targets.map((t) => U(t).name).join(' or ')}: every spot next to it is within 2" of {names}, which is not a target. {stuck.every((e) => chargeOpts.includes(e.id)) ? `Pick ${names} as a target too.` : 'The charge fails.'}</div>}
      <div className="chip-picks">
        {ready && <button type="button" className="chip-pick" onClick={auto}>Auto</button>}
        {canDetReroll(s, u, 'charge') && <button type="button" className="chip-pick" onClick={() => again((g) => { detReroll(g, unitById(g, u.id), 'charge', false, six); })}>Re-roll, free</button>}
        {!canUseStratagem(s, u.owner, 'command-reroll', u) && <button type="button" className="chip-pick" onClick={() => again((g) => { rerollCharge(g, unitById(g, u.id), false, six); })}>Re-roll, 1 CP</button>}
      </div>
    </>
  );
  return moveDock(`${u.name}, ${mode.heroic ? 'Heroic Intervention' : 'charge'} ${roll}"`, () => confirmMove('charge', finish), {
    hint: !chargeOpts.length ? 'The roll falls short' : ready ? 'Drag a model to adjust, then Done' : 'Tap who to charge',
    options,
    back: ready || (chargeOpts.length > 0 && !names) ? { label: 'Give up', onClick: fail } : undefined,
    main: !chargeOpts.length || (names && !stuck.every((e) => chargeOpts.includes(e.id))) ? { label: 'Continue', note: 'The charge failed', onClick: fail } : ready ? undefined : { label: 'Done', note: 'Pick a target first', disabled: true, onClick: () => {} },
  });
}

export function chargePanel(g: Battle): Dock {
  const { unitTile, canAct, s, act, setSel, setFocusUnit, selUnit, mode, fly, setFly, crushDeclined, setCrushDeclined, setMode, endAction, flash, modeUnit, eligibleChargeUnits, redoButton, unitCard, actPick, setActPick } = g;
  if (mode?.k === 'charge' && modeUnit) return chargeMove(g, modeUnit);
  const mine = boardUnits(s, s.active);
  const u = selUnit && mine.includes(selUnit) ? selUnit : null;
  // a MONSTER or VEHICLE that charged in: the Crushing Impact offer comes first, one tile per enemy it touches
  const crushKey = u ? `${s.turn}:${u.id}` : '';
  if (u?.declaredCharge && isEngaged(s, u) && (hasKw(u, 'MONSTER') || hasKw(u, 'VEHICLE')) && !crushDeclined.has(crushKey) && !canUseStratagem(s, u.owner, 'crushing-impact', u)) {
    const T = alive(u)[0]?.profile.T ?? 4;
    const foes = engagedEnemies(s, u);
    const target = foes.find((e) => e.id === actPick) ?? foes[0];
    const done = () => { setCrushDeclined((was) => new Set(was).add(crushKey)); setActPick(null); setSel(null); };
    return {
      body: (
        <>
          <div className="mv-head"><span className="mv-text"><b>Crushing Impact</b><span>{u.name}: roll {T}D6, each 5+ is 1 mortal wound on the target (at most 6), each 1 is 1 on itself</span></span></div>
          {foes.length > 1 && <div className="unit-strip">{foes.map((e) => unitTile(e, () => setActPick(e.id), undefined, e === target))}</div>}
        </>
      ),
      back: { label: 'Skip', onClick: done },
      main: {
        label: 'Crush', note: `${target.name}, 1 CP`, onClick: () => {
          const rolls = act((g) => crushingImpact(g, unitById(g, u.id), target.id));
          flash(`Crushing Impact on ${target.name}: [${rolls.join(' ')}]`);
          done();
        },
      },
    };
  }
  const why = u ? chargeEligibility(s, u) : null;
  const ready = u && !why;
  const need = ready ? chargeNeed(s, u, fly) : null;
  const odds = need ? p2d6(need.near - need.bonus) : 0;
  const can = eligibleChargeUnits.size;
  const autoAll = () => {
    // what happened, unit by unit: who made it in, who rolled too short
    const res = act((g) => {
      const before = new Set(boardUnits(g, g.active).filter((x) => x.declaredCharge).map((x) => x.id));
      autoCharges(g);
      const now = boardUnits(g, g.active).filter((x) => x.declaredCharge && !before.has(x.id));
      return { n: now.length, made: now.filter((x) => isEngaged(g, x)).map((x) => x.id), short: now.filter((x) => !isEngaged(g, x)).map((x) => `${x.name} rolled ${x.chargeRoll}"`) };
    });
    setSel(res?.made[0] ?? null);
    if (res) flash(!res.n ? 'No unit has a fair chance to reach an enemy' : `${res.made.length} of ${res.n} charge${res.n > 1 ? 's' : ''} made it in${res.short.length ? `, ${res.short.join(', ')}` : ''}`);
  };
  return {
    body: (
      <>
        {selUnit && unitCard(selUnit)}
        {why && <div className="hint">Cannot charge: {why}</div>}
        {((ready && canFly(s, u)) || (onAuto(s, s.active) && can > 0)) && (
          <div className="chip-picks">
            {ready && canFly(s, u) && <button type="button" className={`chip-pick ${fly ? 'on' : ''}`} aria-pressed={fly} onClick={() => setFly(!fly)}>Fly{fly ? ', -2"' : ''}</button>}
            {onAuto(s, s.active) && can > 0 && <button type="button" className="chip-pick" onClick={autoAll}>Charge for me</button>}
          </div>
        )}
        {u && unitAbilities(g, u, PRESSED.charge)}
        {redoButton()}
        {can > 0 && <div className="unit-strip">{mine.filter(canAct).map((x) => { const n = chargeNeed(s, x); return unitTile(x, () => { setSel(x.id); setFocusUnit(x.id); }, `${Math.round(p2d6(n.near - n.bonus) * 100)}%`); })}</div>}
        {!u && armyAbilities(g, readyActs(g, PRESSED.charge))}
      </>
    ),
    back: ready ? { label: 'Cancel', onClick: () => setSel(null) } : undefined,
    main: ready && need
      ? { label: 'Roll the charge', note: `${Math.max(2, Math.ceil(need.near - need.bonus - 1e-6))}+ on 2D6, ${Math.round(odds * 100)}%`, coach: 'charge', onClick: () => { act((g) => autoDeclareCharge(g, unitById(g, u.id), fly)); setMode({ k: 'charge', unitId: u.id, targets: [], fly }, startPaths(u)); } }
      : endAction('End Charge', {
        acts: PRESSED.charge,
        idle: can > 0 && !mine.some((x) => x.declaredCharge), why: 'Some units can still charge', left: can,
        note: can ? `${can} can still charge` : 'Nobody left to charge',
      }),
  };
}
