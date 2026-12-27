// The Explosives stratagem (15.06): who can throw, at whom, and what it does. The player's panel and the bot use the same.
import { applyMortalWounds } from '../engine/attack';
import { RULES } from '../engine/config';
import { rollN } from '../engine/dice';
import { baseDist } from '../engine/geometry';
import { alive, boardUnits, canUseStratagem, hasKw, isEngaged, log, other, spendStratagem } from '../engine/state';
import type { GameState, ModelState, UnitState } from '../engine/types';
import { unitVisibleTo } from '../engine/visibility';
import { unitFlags } from './effects';

const CARD = RULES.coreStratagems.find((x) => x.id === 'explosives')!;
const THROWS = ['EXPLOSIVES', 'GRENADES'];
/** Gheistskull: once per battle the enemy may be 18" away. */
const FAR = { name: 'Gheistskull', range: 18 };

/** The models that carry them; when no model of its own has the keyword, the unit has it and every model does. */
const throwers = (u: UnitState) => {
  const own = alive(u).filter((m) => m.keywords.some((k) => THROWS.includes(k)));
  return own.length ? own : alive(u);
};
const within = (m: ModelState, t: UnitState, range: number) => alive(t).some((e) => baseDist(m, e) <= range + 1e-6);

export const explosivesRoll = (s: GameState, u: UnitState) => {
  const f = unitFlags(s, u);
  return { on: f.esotericExplosives ? CARD.woundOn! - 1 : CARD.woundOn!, range: f.gheistskull && !u.used?.[FAR.name] ? FAR.range : CARD.range! };
};

export const canThrow = (s: GameState, u: UnitState) => THROWS.some((k) => hasKw(u, k)) && !u.selectedToShoot && !isEngaged(s, u)
  && u.move !== 'advance' && u.move !== 'fallback' && !canUseStratagem(s, u.owner, 'explosives', u);

/** Enemy units not engaged, within range of a model that carries them and seen by that same model; none when the unit cannot throw. */
export function explosivesTargets(s: GameState, u: UnitState): UnitState[] {
  if (!canThrow(s, u)) return [];
  const { range } = explosivesRoll(s, u), ms = throwers(u);
  return boardUnits(s, other(u.owner)).filter((t) => !isEngaged(s, t) && ms.some((m) => within(m, t, range) && unitVisibleTo(s, m, t)));
}

export function throwExplosives(s: GameState, u: UnitState, t: UnitState): { dice: number[]; wounds: number } {
  const { on } = explosivesRoll(s, u);
  spendStratagem(s, u.owner, 'explosives', u);
  if (!throwers(u).some((m) => within(m, t, CARD.range!) && unitVisibleTo(s, m, t))) (u.used ??= {})[FAR.name] = `battle|${s.round}`;
  const dice = rollN(s, CARD.dice!), wounds = dice.filter((x) => x >= on).length;
  log(s, `Explosives: ${u.name} → ${t.name} [${dice.join(' ')}], ${wounds} mortal wounds`, 'roll', u.owner);
  if (wounds) applyMortalWounds(s, t, wounds, 'Explosives');
  return { dice, wounds };
}
