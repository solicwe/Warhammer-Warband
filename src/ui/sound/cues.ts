// What the board shows, heard: an event of the battle in, its clips out.
import { hasKw, unitById } from '../../engine/state';
import type { FxEvent, GameState, UnitState } from '../../engine/types';
import type { Clip } from './player';

export interface Cue { clip: Clip; /** ms after the event */ after?: number; gain?: number }

const gait = (u: UnitState): Clip => ['TITANIC', 'MONSTER', 'WALKER'].some((k) => hasKw(u, k)) ? 'stomp' : hasKw(u, 'FLY') ? 'fly' : hasKw(u, 'VEHICLE') ? 'drive' : 'walk';

/** Each kind of weapon once, twice or three times (one model fires it, a few, a squad), in step with the shots the board draws. */
function volley({ volleys = [] }: Extract<FxEvent, { kind: 'attack' }>): Cue[] {
  const looks = new Map<Clip, { models: number; pow: number; after: number }>();
  volleys.forEach((v, i) => {
    const same = looks.get(v.fx);
    if (same) same.models += v.models;
    else looks.set(v.fx, { models: v.models, pow: v.pow ?? 1, after: (i / volleys.length) * 300 });
  });
  const cues = [...looks].slice(0, 4).flatMap(([clip, { models, pow, after }]) =>
    Array.from({ length: models > 4 ? 3 : models > 1 ? 2 : 1 }, (_, i) => ({ clip, after: after + i * 160, gain: Math.min(1, 0.45 + pow * 0.35) * 0.85 ** i })));
  const share = Math.min(1, 1.5 / Math.sqrt(cues.length)); // a whole army firing is fuller, not louder
  return cues.map((c) => ({ ...c, gain: c.gain * share }));
}

export function cuesOf(e: FxEvent, s: GameState): Cue[] {
  switch (e.kind) {
    case 'attack': return volley(e);
    case 'move': return [{ clip: e.moveKind === 'charge' ? 'charge' : gait(unitById(s, e.unitId)) }];
    case 'place': return [{ clip: e.deepStrike ? 'drop' : gait(unitById(s, e.unitId)) }]; // an arrival from Reserves
    case 'extract': return [{ clip: 'fly' }];
    case 'shock': case 'heal': return [{ clip: e.kind }];
    case 'mortal': return [{ clip: 'kill', gain: 0.7 }];
    case 'explosion': return [{ clip: 'wreck' }];
    case 'skill': return [{ clip: e.style, gain: e.epic ? 1 : 0.7 }];
    case 'ritual': return [{ clip: e.ok ? 'psychic' : 'bad' }];
    case 'roll': return e.unitId && e.at ? [{ clip: e.dice.length > 1 ? 'dice' : 'die' }] : []; // the big rolls: RollOverlay
    default: return [];
  }
}
