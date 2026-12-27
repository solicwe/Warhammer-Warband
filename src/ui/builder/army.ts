// The army being edited: its numbers and everything that can be done to it. No React in here; the pages read it and call it.
import { defaultWargear, dupTaxes, extremisPoints, listPoints, newUid, pointsOptions, syncWargear, tooManyDp, uniqueClash, unitPoints, validateList, wargearSummary } from '../../engine/army';
import { chapterAllows, detachmentAllyOf, subPointsList } from '../../engine/allies';
import { groupOf, groupRoot } from '../../engine/armyGroups';
import { RULES } from '../../engine/config';
import type { ArmyList, ArmyUnitEntry, DatasheetData, DetachmentData, FactionData } from '../../engine/types';
import { titleCase } from '../library';
import { SECTIONS, sectionOf, unitKind } from './sections';

export type Army = ReturnType<typeof armyOf>;

/** A unit that joins a squad starts where the squad starts. */
export const FOLLOWS = { reserve: undefined, embarkIn: undefined };

export function armyOf(list: ArmyList, faction: FactionData, change: (l: ArmyList) => void) {
  const size = RULES.battleSizes.find((b) => b.id === list.battleSize) ?? RULES.battleSizes[0];
  const sheets = new Map(faction.datasheets.map((d) => [d.name, d]));
  const sheetOf = (name: string) => sheets.get(name);
  const unit = (uid?: string) => (uid ? list.units.find((u) => u.uid === uid) : undefined);
  const subs = faction.subfactions;
  const subName = (k?: string) => (k ? subs?.options.find((o) => o.keyword === k)?.name ?? titleCase(k) : '');

  // points: what a unit costs in this list, a later copy's higher price included
  const points = listPoints(list, faction), taxes = dupTaxes(list, faction);
  const ptsOf = (u: ArmyUnitEntry) => unitPoints(u) + (taxes.get(u.uid) ?? 0) + extremisPoints(u, list, faction);
  /** what one more unit of this size would cost */
  const priceOf = (d: DatasheetData, o: { models: number; pts: number }) =>
    o.pts + (dupTaxes({ ...list, units: [...list.units, { uid: '_new', datasheet: d.name, models: o.models, pts: o.pts }] }, faction).get('_new') ?? 0);
  const plain = (n: string) => n.toLowerCase().replace(/’/g, "'");
  /** the allies' own limits, once used or given by a chosen Detachment */
  const limits = subPointsList(list, faction, size.points, ptsOf);
  const pools = limits
    .filter((p) => p.spent > 0 || (!!p.fromDetachment && list.detachments.some((d) => plain(d) === plain(p.fromDetachment!))));

  // what this army may take: its Chapter's units and generic ones, an ally of a Detachment only with that Detachment
  const allowed = (x: { subfaction?: string; keywords?: string[] }) => chapterAllows(list, x);
  const allyRule = (d: DatasheetData) => detachmentAllyOf(list.factionId, d);
  const offered = (d: DatasheetData) => { const a = allyRule(d); return allowed(d) && pointsOptions(d).length > 0 && (!a || list.detachments.includes(a.det)); };
  const dets = list.detachments.map((n) => faction.detachments.find((d) => d.name === n)).filter((d): d is DetachmentData => !!d);
  const dp = dets.reduce((n, d) => n + d.dp, 0);

  const set = (patch: Partial<ArmyList>) => change({ ...list, ...patch });
  const setUnits = (units: ArmyUnitEntry[]) => set({ units });

  /** Changes one unit; its wargear is checked again for the new size and priced again. */
  const setUnit = (uid: string, patch: Partial<ArmyUnitEntry>) => setUnits(list.units.map((x) => {
    if (x.uid !== uid) return x;
    const d = sheetOf(x.datasheet), next = { ...x, ...patch };
    // a new size takes the best free loadout again unless the player changed it (more models, more special weapons)
    const best = (e: ArmyUnitEntry) => syncWargear(d, defaultWargear(d, { ...e, wargear: undefined, comp: undefined }));
    const picked = (e: ArmyUnitEntry) => JSON.stringify([e.wargear ?? [], e.comp ?? {}]);
    const untouched = patch.models !== undefined && patch.models !== x.models && picked(x) === picked(best(x));
    return syncWargear(d, untouched ? best(next) : next);
  }));

  const entry = (d: DatasheetData, models?: number, patch: Partial<ArmyUnitEntry> = {}): ArmyUnitEntry => {
    const o = pointsOptions(d).find((x) => x.models === models) ?? pointsOptions(d)[0];
    return syncWargear(d, defaultWargear(d, { uid: newUid('e'), datasheet: d.name, models: o.models, pts: o.pts, ...patch }));
  };
  /** Adds a unit of this datasheet; `edit` changes the other units with it (they join it, ride in it). */
  const add = (d: DatasheetData, models?: number, patch?: Partial<ArmyUnitEntry>, edit: (units: ArmyUnitEntry[], uid: string) => ArmyUnitEntry[] = (x) => x) => {
    const e = entry(d, models, patch);
    setUnits(placed(edit(list.units, e.uid), e));
  };
  const duplicate = (u: ArmyUnitEntry) => setUnits(placed(list.units, { ...u, uid: newUid('e'), warlord: false, enhancement: undefined, enhancementPts: undefined, attachTo: undefined, embarkIn: undefined }));
  const remove = (uid: string) => setUnits(list.units.filter((x) => x.uid !== uid)
    .map((x) => (x.attachTo === uid ? { ...x, attachTo: undefined } : x.embarkIn === uid ? { ...x, embarkIn: undefined } : x)));
  const setWarlord = (uid: string, on: boolean) => setUnits(list.units.map((x) => ({ ...x, warlord: on && x.uid === uid })));
  /** Joins a unit to a squad, whose start and transport it follows from then on; `leave` make room for it. */
  const join = (uid: string, squad: string, leave: string[] = []) => setUnits(list.units.map((x) => (x.uid === uid ? { ...x, attachTo: squad, ...FOLLOWS } : leave.includes(x.uid) ? { ...x, attachTo: undefined } : x)));
  const leaveSquad = (uid: string) => setUnits(list.units.map((x) => (x.uid === uid ? { ...x, attachTo: undefined } : x)));
  /** Where a group starts the battle is kept on its squad: in a transport, in Reserves or, with neither, on the table. */
  const setStart = (u: ArmyUnitEntry, start: Pick<ArmyUnitEntry, 'reserve' | 'embarkIn'>) => {
    const root = groupRoot(list, u), group = groupOf(list, root);
    setUnits(list.units.map((x) => (x === root ? { ...x, ...FOLLOWS, ...start } : group.includes(x) ? { ...x, ...FOLLOWS } : x)));
  };

  /** An Enhancement for this unit, or none. One that another unit has moves over, unless several may have it. */
  const setEnhancement = (uid: string, e?: { name: string; pts: number; upgrade?: boolean }) => setUnits(list.units.map((x) => {
    if (x.uid === uid) return { ...x, enhancement: e?.name, enhancementPts: e?.pts };
    return e && !e.upgrade && x.enhancement === e.name ? { ...x, enhancement: undefined, enhancementPts: undefined } : x;
  }));

  /** Picks a Detachment or takes it out; one that does not fit beside the others takes their place. */
  const pickDetachment = (name: string) => {
    const { on, clash, blocked, dp: cost } = detachmentState(name);
    const rest = list.detachments.filter((n) => !clash.includes(n));
    const left = rest.reduce((n, x) => n + (faction.detachments.find((d) => d.name === x)?.dp ?? 0), 0);
    const names = on ? list.detachments.filter((n) => n !== name) : !blocked ? [...list.detachments, name] : rest.length && left + cost <= size.dp ? [...rest, name] : [name];
    // an Enhancement that none of them has any more comes off its unit
    const has = (n: string) => faction.detachments.some((d) => names.includes(d.name) && d.enhancements.some((e) => e.name === n));
    set({ detachments: names, units: list.units.map((u) => (u.enhancement && !has(u.enhancement) ? { ...u, enhancement: undefined, enhancementPts: undefined } : u)) });
  };
  /** `clash`: chosen ones it cannot stand beside (a shared unique tag); `blocked`: it replaces instead of joining. */
  const detachmentState = (name: string) => {
    const cost = faction.detachments.find((d) => d.name === name)?.dp ?? 0, on = list.detachments.includes(name);
    const clash = on ? [] : uniqueClash(faction, list.detachments, name), over = list.detachments.length > 0 && dp + cost > size.dp;
    return { on, clash, over: !on && over, blocked: !on && (clash.length > 0 || over), dp: cost };
  };

  /** Another Chapter keeps what it may have. Returns how many units and Detachments it lost. */
  const setChapter = (subfaction?: string) => {
    const ok = (x?: { subfaction?: string; keywords?: string[] }) => chapterAllows({ subfaction, detachments: list.detachments }, x ?? {});
    const units = list.units.filter((u) => ok(sheetOf(u.datasheet)));
    const detachments = list.detachments.filter((n) => ok(faction.detachments.find((d) => d.name === n)));
    const kept = new Set(units.map((u) => u.uid));
    set({ subfaction, detachments, units: units.map((u) => (u.attachTo && !kept.has(u.attachTo) ? { ...u, attachTo: undefined } : u)) });
    return list.units.length - units.length + list.detachments.length - detachments.length;
  };

  /** "2 of 3 Detachment Points" */
  const tooMany = tooManyDp(dets.length, dp, size.dp), dpText = dp > size.dp && !tooMany ? `${dp} Detachment Points` : `${dp} of ${size.dp} Detachment Points`;

  const problems = validateList(list, faction, size);
  /** the unit a problem is about: it starts with the unit's name ("Captain In Terminator Armour: …" is not about a Captain) */
  const unitIn = (problem: string) => list.units.filter((u) => problem.startsWith(u.datasheet)).sort((x, y) => y.datasheet.length - x.datasheet.length)[0] as ArmyUnitEntry | undefined;

  return {
    list, faction, size, points, taxes, limits, pools, dets, dp, dpText, tooMany, subs, subName, sheetOf, unit, ptsOf, priceOf, allowed, allyRule, offered,
    problems, unitIn,
    sectionOf: (d?: DatasheetData) => sectionOf(d, list.factionId, list, faction),
    kindOf: (d?: DatasheetData) => unitKind(d, list, faction),
    set, setUnit, add, duplicate, remove, setWarlord, join, leaveSquad, setStart, setEnhancement, pickDetachment, detachmentState, setChapter,
  };
}

/** A new unit stands beside those of its own datasheet, after the units joined to them; a new datasheet goes last. */
function placed(units: ArmyUnitEntry[], e: ArmyUnitEntry): ArmyUnitEntry[] {
  let at = e.attachTo ? -1 : units.reduce((last, x, i) => (x.datasheet === e.datasheet && !x.attachTo ? i : last), -1);
  if (at < 0) return [...units, e];
  while (units[at + 1]?.attachTo === units[at].uid) at++;
  return [...units.slice(0, at + 1), e, ...units.slice(at + 1)];
}

/** The army as text to send to somebody. */
export function armyText(a: Army): string {
  const { list } = a;
  return [
    `${list.name || 'Army list'} (${[a.faction.name, a.subName(list.subfaction)].filter(Boolean).join(', ')})`,
    `${list.detachments.join(', ') || 'No Detachment'}, ${a.points}/${a.size.points} pts`,
    ...SECTIONS.flatMap((sec) => {
      const units = list.units.filter((u) => a.sectionOf(a.sheetOf(u.datasheet)) === sec.id);
      return units.length ? ['', sec.title.toUpperCase(), ...units.map((u) => {
        const kit = wargearSummary(a.sheetOf(u.datasheet), u);
        return `• ${u.datasheet} (${u.models}): ${a.ptsOf(u)} pts${u.warlord ? ', Warlord' : ''}${u.enhancement ? `, ${u.enhancement}` : ''}${kit ? `\n   ${kit}` : ''}`;
      })] : [];
    }),
  ].join('\n');
}
