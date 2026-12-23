// Two small armies on open ground for the tests that play one moment of the game.
import fs from 'node:fs';
import { createGame, formationAt, placeUnit } from './game';
import { unitById } from './state';
import type { ArmyUnitEntry, FactionData, GameState, PlayerId, Pt, StratagemData, WargearPick } from './types';

const memo = new Map<string, FactionData>();
export const load = (id: string) => memo.get(id) ?? memo.set(id, JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData).get(id)!;
export type Side = { id: string; units: [string, number, Partial<ArmyUnitEntry>?][]; det?: string; warlord?: number; enh?: Record<number, string> };
export const ORKS: Side = { id: 'ORK', units: [['Boyz', 10]] };
/** The pick that gives `item`: the first option of the card that has it. */
export const take = (id: string, unit: string, item: string, count = 1): WargearPick => {
  const options = load(id).datasheets.find((d) => d.name === unit)!.wargearOptions!;
  const opt = options.findIndex((o) => o.choices.some((c) => c.includes(item)));
  return { opt, choice: options[opt].choices.findIndex((c) => c.includes(item)), count };
};

/** Two armies on open ground, round 2, player 0's turn, everybody in Reserves until `put`. */
export function game(a: Side, b: Side = ORKS): GameState {
  const list = (x: Side) => ({
    name: x.id, factionId: x.id, battleSize: 'incursion' as const, detachments: x.det ? [x.det] : [],
    units: x.units.map(([datasheet, models, more], i) => ({ uid: `x${i}`, datasheet, models, pts: 100, warlord: x.warlord === i, enhancement: x.enh?.[i], ...more })),
  });
  const s = createGame({ lists: [list(a), list(b)], factions: [load(a.id), load(b.id)], names: ['A', 'B'], deploymentId: 'take-and-hold-vs-purge-the-foe-3', dispositions: ['take-and-hold', 'take-and-hold'], seed: 7 });
  s.terrain = s.terrain.filter((t) => t.objectiveId);
  s.terrain.forEach((t) => { t.walls = []; t.category = 'exposed'; });
  s.round = 2; s.turn = 2; s.phase = 'command'; s.active = 0;
  s.players[0].cp = 10; s.players[1].cp = 10;
  return s;
}
export const put = (s: GameState, id: string, c: Pt) => { const u = unitById(s, id); placeUnit(s, u, formationAt(u, c)); u.setUpTurn = -10; return u; };
export const card = (s: GameState, p: PlayerId, name: string) => s.players[p].detachments.flatMap((d) => d.stratagems).find((x) => x.name === name) as StratagemData;
/** The stratagems the open question offers, with their units. */
export const asked = (s: GameState) => (s.window?.kind === 'stratReaction' ? s.window.offers.map((o) => ({ name: s.players.flatMap((q) => q.detachments).flatMap((d) => d.stratagems).find((x) => x.id === o.stratId)!.name, units: o.units })) : []);
