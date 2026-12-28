import { Fragment } from 'react';
import { buildFightPools, expectedDamage, fightCanSplit, finishAttack, meleeArms, meleeWeapons, resolveAll, startAttack } from '../../../engine/attack';
import { concludeFight, markFought, pileDistance } from '../../../engine/game';
import { alive, canUseStratagem, isEngaged, onBoard, spendStratagem, unitById } from '../../../engine/state';
import type { GameState, UnitState } from '../../../engine/types';
import { guards, unitSelected } from '../../../rules-engine/activations';
import { WeaponFacts, WeaponProfiles, weaponTitle } from '../../WeaponFacts';
import { unitDisplayName } from '../../loadout';
import type { Dock } from '../dock';
import { abilitiesLeft, actNames, PRESSED, startPaths } from '../shared';
import type { Battle } from '../useBattle';
import { armyAbilities, pactRow, readyActs, unitAbilities } from './abilities';
import { outcome, saveAgainst, slainText, targetLine, targetStrip } from './attack';
import { head } from './parts';
import { pilePanel } from './pilePanel';
import { CORE, weaponIcon } from '../../icons/choose';
import { Chip, Row } from '../../kit';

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
  const { best, s, act, fastShooting, setSel, mode, setModeRaw, setMode, fightTargets, attacksText, unitHead, U, goOn } = g;
  if (mode?.k !== 'fight') return {};
  const chars = alive(u).filter((m) => m.isCharacter);
  const epicFree = chars.length > 0 && !canUseStratagem(s, u.owner, 'epic-challenge', u);
  // the best weapon and profiles are picked to start with; the player's own picks come first
  const chosen = { arms: { ...best.arms, ...mode.arms }, profile: { ...best.profile, ...mode.profile } };
  const opt = { ...chosen, epicChallengeModel: mode.epic, split: mode.split };
  const T = mode.target && onBoard(U(mode.target)) ? U(mode.target) : null;
  const res = T ? buildFightPools(s, u.id, T.id, opt) : null;
  const canHit = !!res?.pools.length;
  const partly = u.fightPart?.key === `${s.turn}:${s.phase}`;
  const leave = () => { setMode(null); setSel(null); };
  const pass = () => { act((st) => { if (partly) concludeFight(st, u.id, true); else markFought(st, unitById(st, u.id), false); }); leave(); };

  const details = () => {
    if (!T || !res) return null;
    const notes = [...new Set([...res.notes, ...res.pools.flatMap((x) => [x.attackNote, x.skillNote, x.hitNote, x.woundNote]).flatMap((n) => (n ?? '').split(/, | · /)).map((n) => n.trim()).filter((n) => n && !/^\d+ models? × A/.test(n) && !/^S\d+ vs T\d+/.test(n))])];
    return (
      <>
        {targetLine(g, u, T, false)}
        <div className="list">
          {[...new Set(res.pools.map((x) => `${x.weapon}|${x.profile.name}`))].map((k) => {
            const ps = res.pools.filter((x) => `${x.weapon}|${x.profile.name}` === k), name = ps[0].profile.name || ps[0].weapon;
            return (
              <div key={k} className="list-item">
                <Row title={weaponTitle(name, ps.reduce((a, x) => a + x.models, 0))} icon={weaponIcon(name, ps[0].profile)} sub={attacksText(ps).replace(/^A (.*)$/, '$1 attacks')} />
                <WeaponFacts p={ps[0]} save={saveAgainst(g, u, T, ps[0], false)} slain={slainText(ps.reduce((a, x) => a + expectedDamage(s, x, T).models, 0))} />
              </div>
            );
          })}
        </div>
        {notes.length > 0 && <p className="stat-line">{notes.join('. ')}</p>}
      </>
    );
  };
  // what the player can pick stands on the sheet itself: the weapon of each kind of model that has several, then the modes of a weapon
  const picks = () => {
    if (!T || !res) return null;
    const groups = meleeArms(s, u).map((a) => ({ ...a, does: a.weapons.map((w) => Math.min(alive(T).length, buildFightPools(s, u.id, T.id, { ...opt, arms: { [a.key]: w.name }, models: a.ids }).pools.reduce((n, x) => n + expectedDamage(s, x, T).models, 0))) }))
      .filter((a) => buildFightPools(s, u.id, T.id, { ...opt, models: a.ids }).pools.length);
    const modes = [...new Map(alive(u).flatMap(meleeWeapons).map((w) => [w.name, w])).values()].filter((w) => w.profiles.length > 1 && res.pools.some((x) => x.weapon === w.name));
    if (!groups.length && !modes.length) return null;
    return (
      <div className="list">
        {groups.map((a) => (
          <Fragment key={a.key}>
            {(groups.length > 1 || sources > 1) && <div className="list-label">{a.name}{a.ids.length > 1 && ` x${a.ids.length}`}</div>}
            <div role="radiogroup" aria-label={`Melee weapon, ${a.name}`}>
              {a.weapons.map((w, i) => <Row key={w.name} radio title={w.name} icon={weaponIcon(w.name, w.profiles[0])} sub={`About ${slainText(a.does[i])} slain`} on={chosen.arms[a.key] === w.name} onClick={() => setModeRaw({ ...mode, arms: { ...mode.arms, [a.key]: w.name } })} />)}
            </div>
          </Fragment>
        ))}
        {modes.map((w) => (
          <div key={w.name} className="weapon-mode"><span className="hint">{w.name}</span><WeaponProfiles w={w} T={T} picked={chosen.profile[w.name]} pick={(i) => setModeRaw({ ...mode, profile: { ...mode.profile, [w.name]: i } })} /></div>
        ))}
      </div>
    );
  };
  const sources = new Set(alive(u).map((m) => m.source)).size;
  const split = !!T && fightCanSplit(s, u, T);
  return {
    body: (
      <>
        {unitHead(u, `${u.chargedTurn === s.turn ? 'Charged, fights first. ' : ''}${!fightTargets.length ? 'No enemy in reach' : partly ? 'The models that have not fought can still attack' : fightTargets.length > 1 ? 'Tap an enemy to change the target' : 'Ready to fight'}`)}
        {targetStrip(g, fightTargets, T ? [T.id] : [])}
        {picks()}
        {T && res && outcome(g, T, res.pools, details())}
        {(split || epicFree) && (
          <div className="chips">
            {/* half of each such model's attacks go here, the rest to the next unit */}
            {split && <Chip on={!!mode.split} onClick={() => setModeRaw({ ...mode, split: !mode.split })}>Split attacks</Chip>}
            {epicFree && chars.map((m) => <Chip key={m.id} icon={CORE['epic-challenge']} on={mode.epic === m.id} onClick={() => setModeRaw({ ...mode, epic: mode.epic === m.id ? undefined : m.id })}>Epic Challenge{chars.length > 1 && `, ${m.name}`}, 1 CP</Chip>)}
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
        goOn.current = u.id;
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
  const { s, act, setSel, selUnit, mode, setMode, fc, modeUnit, unitCard, unitHead, unitTile, pickToFight } = g;
  if (mode?.k === 'pile') return pilePanel(g);
  if (g.pile) return pileStep(g);
  if (mode?.k === 'fight' && modeUnit) return strikePanel(g, modeUnit);
  const units = fc?.units ?? [];
  const u = selUnit && units.includes(selUnit) ? selUnit : null;
  // it charged or was engaged, and its enemies are gone: it may pile in to a new one
  if (u && !isEngaged(s, u) && u.chargedTurn !== s.turn) return {
    body: unitHead(u, 'No longer engaged: it can pile into another enemy and fight it'),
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
