// Fiery Vengeance (Avenger Strike Fighter and kin): once per turn, in the opponent's Shooting phase, when another friendly
// ASTRA MILITARUM unit within 6" of the model is destroyed by a unit that can FLY, one model with this ability shoots that
// attacker after it has finished its attacks. Played by itself for the bot and the player alike (the owner asked for every
// rule that needs no real choice to run on its own).
import { baseDist } from '../engine/geometry';
import { alive, boardUnits, hasKw } from '../engine/state';
import { shootNow } from '../engine/game';
import type { GameState, UnitState } from '../engine/types';

const isVengeance = (u: UnitState) => u.abilities.some((a) => /shoot as if it were your Shooting phase/i.test(a.text));

export function fieryVengeance(s: GameState, A: UnitState, T: UnitState) {
  if (s.phase !== 'shooting' || A.owner !== s.active || T.owner === A.owner || alive(T).length) return;
  if (!hasKw(A, 'FLY') || !alive(A).length || !(hasKw(T, 'ASTRA MILITARUM') || T.factionKeywords.includes('ASTRA MILITARUM'))) return;
  const mine = boardUnits(s, T.owner);
  if (mine.some((u) => isVengeance(u) && (u.used ??= {}).fiery === String(s.turn))) return; // once per turn for the army
  const v = mine.find((u) => u.id !== T.id && isVengeance(u) && T.models.some((m) => alive(u).some((n) => baseDist(m, n) <= 6 + 1e-6)));
  if (!v) return;
  (v.used ??= {}).fiery = String(s.turn);
  shootNow(s, v, A, 'Fiery Vengeance');
}
