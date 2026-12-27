// Chaos Daemons army rule The Shadow of Chaos (Daemonic Manifestation, Daemonic Terror), Warp Rifts (Daemonic Incursion),
// Fates in Flux tokens (Scintillating Legion), Melancholic Miasma (Plague Legion), Blood Tainted (Blood Legion) and
// Corrupt Realspace. Datasheet abilities, the other detachment rules and stratagems are data.
import { askShock } from '../rules-engine/activations';
import { alive, boardUnits, hasKw, log, other, phaseKey } from '../engine/state';
import { plural } from '../engine/text';
import { dist, pointInPoly } from '../engine/geometry';
import { heal, revive } from '../engine/healing';
import { groundHeld, onHeldGround, type HeldGround } from '../engine/missions';
import { d6, rollExpr } from '../engine/dice';
import { applyMortalWounds, killModel } from '../engine/attack';
import type { GameState, PlayerId, Pt, UnitState } from '../engine/types';
import type { RollContext, RollStage } from '../engine/events';

export const GREATER_DAEMONS = ['Bloodthirster', 'Great Unclean One', 'Kairos Fateweaver', 'Keeper of Secrets', 'Lord of Change', 'Rotigus', 'Shalaxi Helbane', 'Skarbrand'];

export const isDaemonUnit = (u: UnitState) => u.factionKeywords.includes('LEGIONES DAEMONICA');
export const isDaemonsArmy = (s: GameState, p: PlayerId) => !!s.players[p]?.armyRules?.some((r) => r.name === 'The Shadow of Chaos');
const hasDet = (s: GameState, p: PlayerId, name: string) => (s.players[p].detachments ?? []).some((d) => d.name === name);

export function godOf(u: UnitState): 'KHORNE' | 'TZEENTCH' | 'NURGLE' | 'SLAANESH' | undefined {
  return (['KHORNE', 'TZEENTCH', 'NURGLE', 'SLAANESH'] as const).find((g) => hasKw(u, g));
}

type Circle = Pt & { r: number };
/** The ground within some inches of the player's units that have one of these abilities. */
const around = (s: GameState, p: PlayerId, inches: number, has: (u: UnitState) => boolean): Circle[] =>
  boardUnits(s, p).filter(has).flatMap(alive).map((m) => ({ x: m.x, y: m.y, r: m.r + inches }));
const named = (...names: string[]) => (u: UnitState) => u.abilities.some((a) => names.includes(a.name));

/** What the player's Shadow of Chaos covers: the ground held, 6" round Be'lakor, a Skull Altar and corrupted objectives, the garden's areas. */
export function shadowOfChaos(s: GameState, p: PlayerId): { held: HeldGround; near: Circle[]; plates: Pt[][] } {
  const P = s.players[p], held = groundHeld(s, p), ecl = P.eclipse?.key === phaseKey(s) ? P.eclipse : undefined;
  return {
    held: { nml: held.nml || !!ecl?.nml, opp: held.opp || !!ecl?.opp },
    near: [...around(s, p, 6, named('The Dark Master (Aura)', 'Shadow of Khorne (Aura)')), ...s.objectives.filter((o) => o.corrupted === p && o.controller === p).map((o) => ({ x: o.x, y: o.y, r: 6 }))],
    plates: s.terrain.filter((t) => (P.gardenTerrain ?? []).includes(t.id)).map((t) => t.poly),
  };
}

/** Is this point / unit (any of its models) within the player's Shadow of Chaos? */
export function isUnderShadowOfChaos(s: GameState, p: PlayerId, target: Pt | UnitState): boolean {
  if (!isDaemonsArmy(s, p)) return false;
  const unit = 'models' in target ? target : undefined, pts: Pt[] = 'models' in target ? alive(target) : [target], { held, near, plates } = shadowOfChaos(s, p);
  // Greater Daemon of <God> (Aura): friendly units of that god within 6"
  const god = unit?.owner === p && godOf(unit);
  if (god) near.push(...around(s, p, 6, named(`Greater Daemon of ${god[0]}${god.slice(1).toLowerCase()} (Aura)`)));
  // Melancholic Miasma: enemy units within 9" of LEGIONES DAEMONICA NURGLE units
  if (unit && unit.owner !== p && hasDet(s, p, 'Plague Legion')) near.push(...around(s, p, 9, (u) => isDaemonUnit(u) && hasKw(u, 'NURGLE')));
  return pts.some((q) => onHeldGround(s, p, q, held) || near.some((c) => dist(q, c) <= c.r + 1e-6) || plates.some((t) => pointInPoly(q, t)));
}

/** Within 6" of one of the player's Greater Daemons (sharing this god keyword when given). */
export function isNearGreaterDaemon(s: GameState, p: PlayerId, target: Pt | UnitState, god?: string): boolean {
  const pts: Pt[] = 'models' in target ? alive(target) : [target];
  return boardUnits(s, p).some((u) => GREATER_DAEMONS.some((g) => u.sources.includes(g) || u.name.includes(g)) && (!god || hasKw(u, god))
    && alive(u).some((m) => pts.some((q) => dist(q, m) - m.r <= 6 + 1e-6)));
}

/** Daemonic Manifestation (+1) / Daemonic Terror (-1) on a Battle-shock test. */
export function daemonBattleShockMod(s: GameState, u: UnitState): number {
  if (isDaemonUnit(u)) return isUnderShadowOfChaos(s, u.owner, u) ? 1 : 0;
  const opp = other(u.owner);
  return isDaemonsArmy(s, opp) && (isUnderShadowOfChaos(s, opp, u) || isNearGreaterDaemon(s, opp, u)) ? -1 : 0;
}

/** After a Battle-shock test: Daemonic Manifestation heals / returns models, Daemonic Terror inflicts D3 mortal wounds. */
export function daemonsOnBattleShockResult(s: GameState, u: UnitState, passed: boolean): void {
  if (isDaemonUnit(u)) {
    if (!passed || !isUnderShadowOfChaos(s, u.owner, u)) return;
    const n = rollExpr(s, 'D3').total;
    if (hasKw(u, 'BATTLELINE')) {
      const back = revive(s, u, n);
      if (back) log(s, `Daemonic Manifestation: ${back} model${back > 1 ? 's return' : ' returns'} to ${u.name}`, 'info', u.owner);
    } else {
      const h = heal(s, u, n);
      if (h) log(s, `Daemonic Manifestation: ${u.name} heals ${plural(h, 'wound')}`, 'info', u.owner);
    }
    return;
  }
  const opp = other(u.owner);
  // Cankerblight: a model of an enemy unit near the bearer that fails is destroyed (instead of Daemonic Terror's mortal wounds)
  const canker = !passed && !hasKw(u, 'MONSTER') && !hasKw(u, 'VEHICLE')
    && boardUnits(s, opp).some((b) => b.enhancements.some((e) => e.name === 'Cankerblight') && alive(b).some((m) => alive(u).some((n) => dist(m, n) - m.r - n.r <= 6 + 1e-6)));
  if (canker) {
    const m = [...alive(u)].sort((a, b) => a.wounds - b.wounds)[0];
    if (m) { log(s, `Cankerblight: ${m.name} of ${u.name} is destroyed`, 'info', opp); killModel(s, u, m); }
    return;
  }
  if (!passed && isDaemonsArmy(s, opp) && (isUnderShadowOfChaos(s, opp, u) || isNearGreaterDaemon(s, opp, u))) {
    applyMortalWounds(s, u, rollExpr(s, 'D3').total, 'Daemonic Terror');
  }
}

/** Warp Rifts (Daemonic Incursion): Deep Strike more than 6" away instead of 8" in the Shadow or near a matching Greater Daemon. */
export function daemonsDeepStrikeDist(s: GameState, u: UnitState, pt: Pt): number {
  if (!isDaemonUnit(u) || !hasDet(s, u.owner, 'Daemonic Incursion')) return 9;
  const god = godOf(u);
  return isUnderShadowOfChaos(s, u.owner, pt) || (god && isNearGreaterDaemon(s, u.owner, pt, god)) ? 6 : 9;
}

/** Fates in Flux: three tokens at the start of the battle. */
export function daemonsBattleStart(s: GameState): void {
  for (const p of [0, 1] as PlayerId[]) {
    const P = s.players[p];
    if (hasDet(s, p, 'Scintillating Legion') && P.fluxTokens === undefined) {
      P.fluxTokens = 3;
      if (s.players[other(p)].fluxTokens === undefined) s.players[other(p)].fluxTokens = 0;
      log(s, `Fates in Flux: ${P.name} starts with 3 Flux tokens`, 'info', p);
    }
  }
}

/** Spend a Flux token: it goes to the opponent. */
export function spendFluxToken(s: GameState, p: PlayerId): boolean {
  const P = s.players[p];
  if (!P.fluxTokens) return false;
  P.fluxTokens--;
  s.players[other(p)].fluxTokens = (s.players[other(p)].fluxTokens ?? 0) + 1;
  log(s, `${P.name} spends a Flux token to re-roll (${P.fluxTokens} left)`, 'info', p);
  return true;
}

/** A Flux token re-rolls a failed roll: the Scintillating Legion player for LEGIONES DAEMONICA TZEENTCH units
 *  (Advance, Hit, Wound, Damage, save); the opponent for any of their units (Advance, Hit, Wound, save).
 *  Hit / Wound / Advance once per phase; saves against 2+ Damage or for a CHARACTER. */
export function tryFlux(s: GameState, u: UnitState, stage: RollStage, x?: RollContext): number | null {
  const P = s.players[u.owner];
  if (!P.fluxTokens || stage === 'charge' || stage === 'shock') return null;
  const mine = hasDet(s, u.owner, 'Scintillating Legion');
  if (mine ? !(isDaemonUnit(u) && hasKw(u, 'TZEENTCH')) : stage === 'damage') return null;
  if (stage === 'save' && (x?.damage ?? 1) < 2 && !x?.isCharacter) return null;
  const key = `${s.turn}:${s.phase}:${stage}`;
  if (stage !== 'save' && P.fluxUsed === key) return null;
  P.fluxUsed = key;
  spendFluxToken(s, u.owner);
  return d6(s);
}

/** Start of each Command phase: Fates in Flux (+1 token when the opponent holds any) and Melancholic Miasma
 *  (one enemy unit in the Shadow of Chaos takes a Battle-shock test). */
export function daemonsCommandStart(s: GameState): void {
  for (const p of [0, 1] as PlayerId[]) {
    if (hasDet(s, p, 'Scintillating Legion') && s.active === p && (s.players[other(p)].fluxTokens ?? 0) > 0) {
      // Inescapable Eye: one more
      const n = 1 + (boardUnits(s, p).some((u) => u.enhancements?.some((e) => e.name === 'Inescapable Eye')) ? 1 : 0);
      s.players[p].fluxTokens = (s.players[p].fluxTokens ?? 0) + n;
      log(s, `Fates in Flux: ${s.players[p].name} gains ${plural(n, 'Flux token')}`, 'info', p);
    }
    if (!hasDet(s, p, 'Plague Legion')) continue;
    const foes = boardUnits(s, other(p)).filter((u) => isUnderShadowOfChaos(s, p, u)), calm = foes.filter((u) => !u.battleShocked);
    askShock(s, 'Melancholic Miasma', p, calm.length ? calm : foes);
  }
}

/** Blood Tainted: a LEGIONES DAEMONICA KHORNE unit destroys an enemy unit within range of an objective marker it also
 *  holds: that objective stays yours until the opponent's Level of Control is greater. */
export function daemonsUnitDestroyed(s: GameState, victim: UnitState, killer?: UnitState): void {
  if (!killer || !isDaemonUnit(killer) || !hasKw(killer, 'KHORNE') || !hasDet(s, killer.owner, 'Blood Legion')) return;
  const inRange = (u: UnitState, o: Pt) => u.models.some((m) => dist(m, o) - m.r <= 3 + 1e-6);
  for (const o of s.objectives) {
    if (!inRange(victim, o) || !alive(killer).some((m) => dist(m, o) - m.r <= 3 + 1e-6)) continue;
    o.secured = killer.owner;
    log(s, `Blood Tainted: objective ${o.id} stays under ${s.players[killer.owner].name}'s control`, 'info', killer.owner);
  }
}

/** Corrupt Realspace: the objective marker the unit is on becomes Corrupted (held, and 6" of Shadow of Chaos around it). */
export function corruptRealspace(s: GameState, u: UnitState) {
  const o = s.objectives.find((x) => x.controller === u.owner && alive(u).some((m) => dist(m, x) - m.r <= 3 + 1e-6));
  if (!o) return;
  o.corrupted = u.owner;
  o.secured = u.owner;
  log(s, `Corrupt Realspace: objective ${o.id} is Corrupted`, 'info', u.owner);
}

/** IMPOSSIBLE ECLIPSE: No Man's Land and / or the opponent's deployment zone are in the Shadow of Chaos this phase. */
export function impossibleEclipse(s: GameState, p: PlayerId, which: 'eclipseNml' | 'eclipseOpp' | 'eclipseBoth') {
  if (which === 'eclipseBoth' && !spendFluxToken(s, p)) which = 'eclipseNml';
  s.players[p].eclipse = { key: phaseKey(s), nml: which !== 'eclipseOpp', opp: which !== 'eclipseNml' };
  log(s, `IMPOSSIBLE ECLIPSE: ${which === 'eclipseBoth' ? "No Man's Land and the enemy deployment zone are" : which === 'eclipseNml' ? "No Man's Land is" : 'the enemy deployment zone is'} in the Shadow of Chaos this phase`, 'info', p);
}

/** Seed the Garden of Nurgle: end of your Movement phase, the area terrain the model stands in joins the Shadow for the battle. */
export function seedTheGarden(s: GameState, p: PlayerId) {
  for (const u of boardUnits(s, p).filter((x) => x.abilities.some((a) => a.name === 'Seed the Garden of Nurgle'))) {
    const t = s.terrain.find((x) => x.kind !== 'objective-area' && alive(u).some((m) => pointInPoly(m, x.poly)));
    if (!t || (s.players[p].gardenTerrain ?? []).includes(t.id)) continue;
    (s.players[p].gardenTerrain ??= []).push(t.id);
    log(s, `Seed the Garden of Nurgle: that terrain feature is in the Shadow of Chaos for the rest of the battle`, 'info', p);
  }
}

