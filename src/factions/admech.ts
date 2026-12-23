// Adeptus Mechanicus: the Doctrina Imperatives are a choice each battle round (data/detachment-rules.json, with the
// abilities, detachment rules and stratagems in data). This keeps the active Imperative on the player for the HUD.
import { alive, boardUnits, log } from '../engine/state';
import { dist } from '../engine/geometry';
import { unitInRange } from '../engine/missions';
import { askPick, onPick } from '../engine/picks';
import type { GameState, ObjectiveState, PlayerId, Pt, UnitState } from '../engine/types';

export function admechImperativePicked(s: GameState, p: PlayerId, rule: string, ids: string[]) {
  if (rule !== 'Doctrina Imperatives') return;
  s.players[p].admechImperative = ids.includes('conqueror') ? 'Conqueror Imperative' : 'Protector Imperative';
}

/** Objective markers, the ones player p does not control first, then the closest to its units. */
function byNeed(s: GameState, p: PlayerId, ok: (o: ObjectiveState) => boolean = () => true) {
  const ms = boardUnits(s, p).flatMap(alive);
  const near = (o: Pt) => Math.min(99, ...ms.map((m) => dist(m, o)));
  return s.objectives.filter(ok).sort((a, b) => Number(a.controller === p) - Number(b.controller === p) || near(a) - near(b)).map((o) => o.id);
}

/** Acquisition At Any Cost (Explorator Maniple): start of your Command phase, one objective marker until your next one. */
export function pickAcquisition(s: GameState, p: PlayerId) {
  if (!(s.players[p].detachments ?? []).some((d) => d.name === 'Explorator Maniple')) return;
  s.players[p].acquisitionId = s.players[p].acquisitionExtra = undefined;
  askPick(s, { rule: 'Acquisition At Any Cost', player: p, text: 'Your Acquisition objective: re-roll Wound rolls of 1 for units on it and against units on it', of: 'objective', ids: byNeed(s, p) });
}
onPick('Acquisition At Any Cost', (s, [id], { player }) => { s.players[player].acquisitionId = id; log(s, `Acquisition At Any Cost: objective ${id} is the Acquisition objective`, 'info', player); });

/** Is the unit within range of player p's Acquisition objective? */
export const onAcquisition = (s: GameState, p: PlayerId, u: UnitState) => {
  const ids = [s.players[p].acquisitionId, s.players[p].acquisitionExtra];
  return s.objectives.some((o) => ids.includes(o.id) && unitInRange(s, u, o));
};

/** INFOSLAVE SKULL: an objective marker within 24" of the TECH-PRIEST becomes a second Acquisition objective. */
export const infoslaveSkull = (s: GameState, u: UnitState) => askPick(s, {
  rule: 'Infoslave Skull', player: u.owner, text: 'This objective is an Acquisition objective too', of: 'objective',
  ids: byNeed(s, u.owner, (o) => o.id !== s.players[u.owner].acquisitionId && alive(u).some((m) => dist(m, o) <= 24)),
});
onPick('Infoslave Skull', (s, [id], { player }) => { s.players[player].acquisitionExtra = id; log(s, `Infoslave Skull: objective ${id} is also an Acquisition objective`, 'info', player); });
