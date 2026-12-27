// The ground an army's rule gives power to, as the map shows it. What it does there is in the rule's own file.
import { groundHeld, type HeldGround } from '../../engine/missions';
import { other } from '../../engine/state';
import type { GameState, PlayerId, Pt, UnitState } from '../../engine/types';
import { isDaemonsArmy, isDaemonUnit, isUnderShadowOfChaos, shadowOfChaos } from '../../factions/daemons';
import { hasFlowOfMagic, inFlow } from '../../factions/flow';
import { purifiers, whollyHallowed } from '../../factions/greyKnights';
import { inPowerMatrix } from '../../rules-engine/effects';

export interface ArmyGround { name: string; held: HeldGround; near: (Pt & { r: number })[]; plates: Pt[][] }

export function armyGround(s: GameState, p: PlayerId): ArmyGround | null {
  const has = (name: string) => (s.players[p].detachments ?? []).some((d) => d.name === name);
  if (isDaemonsArmy(s, p)) return { name: 'Shadow of Chaos', ...shadowOfChaos(s, p) };
  if (has('Warpbane Task Force')) return { name: 'Hallowed Ground', held: groundHeld(s, p), near: purifiers(s, p), plates: [] };
  const name = hasFlowOfMagic(s, p) ? 'Flow of Magic' : has('Canoptek Court') ? 'Power Matrix' : '';
  return name ? { name, held: groundHeld(s, p), near: [], plates: [] } : null;
}

/** The ground that counts for this unit where it stands: its own army's, or the Shadow of Chaos of its enemy. */
export function standsOn(s: GameState, u: UnitState): { name: string; p: PlayerId } | null {
  const foe = other(u.owner);
  if (!isDaemonUnit(u) && isUnderShadowOfChaos(s, foe, u)) return { name: 'Shadow of Chaos', p: foe };
  const name = armyGround(s, u.owner)?.name;
  const on = name === 'Shadow of Chaos' ? isDaemonUnit(u) && isUnderShadowOfChaos(s, u.owner, u) : name === 'Hallowed Ground' ? whollyHallowed(s, u) : name === 'Flow of Magic' ? inFlow(s, u) : !!name && inPowerMatrix(s, u);
  return name && on ? { name, p: u.owner } : null;
}
