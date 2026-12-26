// Who can join, lead or carry whom in the army: what a unit's page and its sheets offer. The rules themselves are in
// engine/army.ts; here they are asked for every unit of the army and every datasheet that could be added.
import {
  attachOptions, canLeaderAttach, deepStrikeGap, embarkCheck, enhancementOf, isRetinue, leadersProblem, parseTransport, pointsOptions, riderSpace, supportIn, transportFit, transportLoads, transportOf,
} from '../../engine/army';
import { groupOf, groupRoot, reserveOf } from '../../engine/armyGroups';
import type { ArmyUnitEntry, DatasheetData } from '../../engine/types';
import type { Army } from './army';

const words = (d: DatasheetData) => [...d.keywords, ...d.factionKeywords, d.name];
const protector = (d?: DatasheetData) => !!d?.keywords.includes('LOYAL PROTECTOR');
export const joinedTo = (a: Army, uid: string) => a.list.units.filter((c) => c.attachTo === uid);

/** The squads a character leads or supports, or a Cryptek's helpers join: units of the army and datasheets to add. */
export function squadsFor(a: Army, u: ArmyUnitEntry): { here: ArmyUnitEntry[]; fresh: DatasheetData[] } {
  const me = a.sheetOf(u.datasheet), enh = enhancementOf(a.faction, u.enhancement);
  return {
    here: attachOptions(a.list, a.faction, u),
    fresh: me && !isRetinue(me) ? a.faction.datasheets.filter((d) => a.offered(d) && canLeaderAttach(me, d, enh)) : [],
  };
}

/** A place in a squad for a unit that joins it. */
export type Place = 'leader' | 'support' | 'retinue';
export const placeName = (a: Army, squad: ArmyUnitEntry, place: Place) =>
  place === 'support' ? 'Support' : place === 'retinue' ? 'Retinue' : a.sheetOf(squad.datasheet)?.keywords.includes('COMMAND SQUAD') ? 'Bodyguard' : 'Leader';

/** Who is in this place of the squad and who could be; `leave` are the ones in it that make room (most squads take one Leader). */
export function placeOf(a: Army, squad: ArmyUnitEntry, place: Place): { now: ArmyUnitEntry[]; here: { u: ArmyUnitEntry; leave: string[] }[]; fresh: { d: DatasheetData; leave: string[] }[] } {
  const { list, faction } = a, sheet = a.sheetOf(squad.datasheet), joined = joinedTo(a, squad.uid);
  if (!sheet) return { now: [], here: [], fresh: [] };
  const fits = (d?: DatasheetData) => !!d && (isRetinue(d) ? place === 'retinue' : place !== 'retinue' && supportIn(list, d) === (place === 'support'));
  const now = joined.filter((c) => fits(a.sheetOf(c.datasheet)));
  const leave = (d: DatasheetData) => {
    // a card may allow a second Leader: then the ones that can stay do
    const stay = place === 'leader' ? [now.length, now.length - 1].find((n) => n > 0 && !leadersProblem(sheet, squad.models, [...now.slice(0, n).map((c) => a.sheetOf(c.datasheet)!), d])) : 0;
    return now.slice(stay ?? 0).map((c) => c.uid);
  };
  const empty = { ...list, units: list.units.map((x) => (now.includes(x) ? { ...x, attachTo: undefined } : x)) };
  const here = list.units.filter((c) => !now.includes(c) && fits(a.sheetOf(c.datasheet)) && attachOptions(empty, faction, c).some((b) => b.uid === squad.uid))
    .map((u) => ({ u, leave: leave(a.sheetOf(u.datasheet)!) }));
  const cryptek = joined.some((c) => a.sheetOf(c.datasheet)?.keywords.includes('CRYPTEK'));
  const fresh = faction.datasheets.filter((d) => a.offered(d) && fits(d) && (!squad.attachTo || protector(d)) && (place === 'retinue' ? cryptek : canLeaderAttach(d, sheet)))
    .map((d) => ({ d, leave: leave(d) }));
  return { now, here, fresh };
}

/** The transports a unit, with the units joined to it, can start the battle in. */
export function ridesFor(a: Army, u: ArmyUnitEntry) {
  const { list, faction } = a, rider = groupRoot(list, u), sheets = groupOf(list, rider).map((x) => a.sheetOf(x.datasheet));
  const known = sheets.filter((d): d is DatasheetData => !!d);
  const here = list.units.filter((t) => t.uid !== rider.uid && parseTransport(a.sheetOf(t.datasheet)?.transport))
    .map((t) => ({ t, room: embarkCheck(list, faction, rider.uid, t.uid) })).filter(({ room }) => !room.why || room.full);
  // a transport is not offered another one to ride in
  const fresh = known.length < sheets.length || known.some((d) => parseTransport(d.transport)) ? [] : faction.datasheets.flatMap((d) => {
    const info = a.offered(d) ? parseTransport(d.transport) : null;
    if (!info || known.some((x) => transportFit(info, words(x)).why)) return [];
    const { n, pool } = riderSpace(list, faction, info, rider.uid), capacity = (info.pools?.[pool] ?? info).capacity;
    return [{ d, need: n, capacity }];
  });
  return { rider, now: a.unit(rider.embarkIn), here, fresh };
}

/** What a transport carries, and what else has room in it (a new unit in the sizes that have); null for a unit that is no transport. */
export function cargoOf(a: Army, t: ArmyUnitEntry) {
  const { list, faction } = a, info = transportOf(a.sheetOf(t.datasheet), t), load = transportLoads(list, faction).find((x) => x.uid === t.uid);
  if (!info || !load) return null;
  const here = list.units.filter((r) => r.uid !== t.uid && !r.attachTo && (load.riders.includes(r.uid) || !a.unit(r.embarkIn)))
    .map((r) => ({ r, on: load.riders.includes(r.uid), room: embarkCheck(list, faction, r.uid, t.uid) })).filter(({ on, room }) => on || !room.why || room.full);
  const roomFor = (d: DatasheetData, models: number) => !embarkCheck({ ...list, units: [...list.units, { uid: '_new', datasheet: d.name, models, pts: 0 }] }, faction, '_new', t.uid).why;
  const fresh = faction.datasheets.filter((d) => a.offered(d) && !protector(d) && !transportFit(info, words(d)).why)
    .map((d) => ({ d, sizes: sizesOf(d).map((o) => o.models).filter((n) => roomFor(d, n)) })).filter((x) => x.sizes.length > 0);
  return { load, here, fresh };
}
/** "8 of 12"; a transport with separate rooms counts each of them */
export const loadText = ({ pools, used, capacity }: { pools?: { used: number; capacity: number }[]; used: number; capacity: number }) => (pools ?? [{ used, capacity }]).map((p) => `${p.used} of ${p.capacity}`).join(', ');

/** Where the group can start instead of the table: Deep Strike when every unit of it has it, else Strategic Reserves. */
export function startOf(a: Army, u: ArmyUnitEntry) {
  const root = groupRoot(a.list, u), group = groupOf(a.list, root), without = deepStrikeGap(a.list, a.faction, root);
  const deep = !without.length && group.every((x) => a.sheetOf(x.datasheet));
  return { kind: deep ? 'deepstrike' as const : 'reserves' as const, now: reserveOf(a.list, u), /** the ones that keep the others from it */ without: without.length < group.length ? without.map((x) => x.datasheet) : [] };
}
export const START = { deepstrike: 'Deep Strike', reserves: 'Strategic Reserves' };

export function canBeWarlord(a: Army, d?: DatasheetData) {
  if (!d || d.ally || (d.factionKeywords.includes('LEGIONES DAEMONICA') && a.faction.id !== 'CD')) return false;
  return d.keywords.includes('CHARACTER') || a.faction.id === 'TL' || words(d).includes('ADEPTUS TITANICUS') || (a.list.detachments.includes('Houndpack Lance') && d.keywords.includes('WAR DOG'));
}

export const sizesOf = (d?: DatasheetData) => (d ? pointsOptions(d) : []);
