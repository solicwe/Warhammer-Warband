// What holds for a whole army now, as rows: what its rules give its units, the choices in force, and its dice, tokens and points.
import { memo } from 'react';
import { alive, boardUnits } from '../../engine/state';
import { plural } from '../../engine/text';
import type { GameState, PlayerId } from '../../engine/types';
import { activeIds, blessingById, BLESSINGS } from '../../factions/blessings';
import { effectsFor, withRuleCache } from '../../rules-engine/effects';
import { armyGround } from '../board/armyGround';
import { Group, Row } from '../kit';
import { useMedia } from '../useMedia';
import { fxTags, PACT_BONUSES, pName } from './shared';

export interface ArmyRow { title: string; side?: string; sub?: string }

const CHOSEN: Record<string, string> = {
  'Hostile Acquisition': '+1 to hit targets on an objective, re-rolls Advance and Charge rolls',
  'Fortify Takeover': '+1 to hit from an objective you control, −1 to be wounded by a Strength above the Toughness',
  'Protector Imperative': 'Ranged weapons have [HEAVY] and +1 BS, near Battleline −1 to be hit in melee',
  'Conqueror Imperative': 'Ranged weapons have [ASSAULT], melee weapons +1 WS, near Battleline +1 AP',
};
const ELSEWHERE = new Set([...BLESSINGS.map((b) => b.name), ...Object.keys(CHOSEN), 'Doctrina Imperatives', 'Prioritised Efficiency']); // they have a row of their own

/** What the rules of the army give its units whatever these do: each rule, to whom, and what. */
function given(s: GameState, p: PlayerId): ArmyRow[] {
  const all = boardUnits(s, p).filter((u) => alive(u).length), by = new Map<string, { what: Set<string>; who: Set<string> }>();
  for (const u of all) {
    const own = new Set([...u.abilities.map((a) => a.name), ...(u.timed ?? []).map((t) => t.label)]);
    for (const a of effectsFor(s, u)) {
      if (a.from || a.holder.id !== u.id || a.e.if?.length || own.has(a.label) || ELSEWHERE.has(a.label)) continue;
      const tags = fxTags(a.e);
      if (!tags.length || tags.some(([, good]) => !good)) continue;
      const row = by.get(a.label) ?? { what: new Set(), who: new Set() };
      for (const [t] of tags) row.what.add(t);
      row.who.add(u.id);
      by.set(a.label, row);
    }
  }
  return [...by].map(([title, { what, who }]) => {
    const names = [...new Set(all.filter((u) => who.has(u.id)).map((u) => u.name))];
    return { title, sub: `${who.size === all.length ? 'Every unit' : names.length > 2 ? plural(who.size, 'unit') : names.join(', ')}: ${[...what].join(', ')}` };
  });
}

export function armyRows(s: GameState, p: PlayerId): ArmyRow[] {
  const P = s.players[p], out: ArmyRow[] = [], dice = (d: number[]) => d.slice().sort((a, b) => b - a).join(', ');
  const count = (title: string, n: number | undefined, sub?: string) => { if (n !== undefined) out.push({ title, side: String(n), sub }); };
  if (P.riledUntilTurn >= s.turn && P.armyRules.some((r) => r.name === 'Waaagh!')) out.push({ title: 'Waaagh!', sub: 'Orks are riled up: 5+ invulnerable save, [ASSAULT], and a charge after an Advance' });
  if (P.votannAbility) out.push({ title: P.votannAbility, side: `${P.yieldPoints ?? 0} YP`, sub: CHOSEN[P.votannAbility] });
  if (P.admechImperative) out.push({ title: P.admechImperative, sub: CHOSEN[P.admechImperative] });
  for (const id of activeIds(s, p)) { const b = blessingById(id)!; out.push({ title: b.name, sub: b.text }); }
  if (P.pledge?.round === s.round) count('Pledge, units to destroy this round', P.pledge.n);
  if (P.pactPoints) count('Pact points', P.pactPoints, PACT_BONUSES);
  const ground = armyGround(s, p);
  if (ground) out.push({ title: ground.name, sub: ['Own zone', ground.held.nml && 'No Man’s Land', ground.held.opp && 'enemy zone'].filter(Boolean).join(', ') });
  if (P.dynasticGridMode) out.push({ title: 'Dynastic Grid', sub: P.dynasticGridMode === 'resurrection' ? 'Resurrection Protocol' : 'Detonation Protocol' });
  out.push(...given(s, p));
  if (P.miracleDice?.length) out.push({ title: 'Miracle dice', side: dice(P.miracleDice) });
  if (P.fateDice?.length) out.push({ title: 'Fate dice', side: dice(P.fateDice) });
  if (P.battleFocusTokens) count('Battle Focus tokens', P.battleFocusTokens);
  count('Pain tokens', P.painTokens, P.drukhariWagerWinning && `Reaper’s Wager: ${P.drukhariWagerWinning} winning`);
  count('Flux tokens', P.fluxTokens);
  count('Resurgence points', P.resurgencePoints);
  if (P.waaaghMomentum !== undefined) out.push({ title: 'Waaagh! momentum', side: `${P.waaaghMomentum}%`, sub: `Tier ${P.waaaghMomentum >= 67 ? 3 : P.waaaghMomentum >= 34 ? 2 : 1}` });
  if (P.tithe !== undefined) out.push({ title: 'Blood Tithe', side: `${P.tithe} of 8` });
  return out;
}

const rowsOf = (s: GameState, p: PlayerId) => withRuleCache(() => armyRows(s, p)).map((r) => <Row key={r.title} {...r} />);

export const ArmyRows = memo(function ArmyRows({ s, p }: { s: GameState; p: PlayerId }) {
  return rowsOf(s, p);
});

/** Both armies under the panel of the phase, where the page has the room. */
export const ArmySide = memo(function ArmySide({ s, first }: { s: GameState; first: PlayerId }) {
  if (!useMedia('(min-width: 1000px) and (min-height: 521px)')) return null;
  return (
    <div className="army-side">
      {([first, first === 0 ? 1 : 0] as PlayerId[]).map((p) => { const rows = rowsOf(s, p); return rows.length > 0 && <Group key={p} title={pName(s, p)}>{rows}</Group>; })}
    </div>
  );
});
