// What a unit of a roster is called and looks like in the Damage Lab.
import { groupOf } from '../../engine/armyGroups';
import type { ArmyList, ArmyUnitEntry, FactionData } from '../../engine/types';
import { Portrait, tokenKind } from '../Tokens';

export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const unitName = (l: ArmyList, root: ArmyUnitEntry) => [root, ...groupOf(l, root).filter((x) => x !== root)].map((x) => x.datasheet).join(' + ');
export const modelsOf = (l: ArmyList, root: ArmyUnitEntry) => plural(groupOf(l, root).reduce((n, x) => n + (x.models || 1), 0), 'model');
export const pointsOf = (l: ArmyList, root: ArmyUnitEntry) => groupOf(l, root).reduce((n, x) => n + (x.pts || 0) + (x.wargearPts || 0) + (x.enhancementPts || 0), 0);

/** The picture the army builder and the board use; a drawn token while there is none. */
export function UnitPic({ faction, datasheet, side = 0, size = 40 }: { faction?: FactionData; datasheet: string; side?: 0 | 1; size?: number }) {
  // the second half of a split unit is named "<datasheet> (2)"
  const name = datasheet.replace(/ \(2\)$/, ''), sheet = faction?.datasheets.find((d) => d.name === name);
  return <Portrait kind={tokenKind(sheet?.keywords ?? [], sheet?.factionKeywords ?? [])} owner={side} character={!!sheet?.keywords.includes('CHARACTER')} size={size} datasheet={name} fallback={name} />;
}

/** A unit with its Leaders' pictures over its own (owner, 7 Dec 2026). */
export const UnitPics = ({ faction, list, root, side }: { faction?: FactionData; list: ArmyList; root: ArmyUnitEntry; side?: 0 | 1 }) => (
  <span className="row-faces lab-pics" aria-hidden="true">
    <UnitPic faction={faction} datasheet={root.datasheet} side={side} />
    {groupOf(list, root).filter((x) => x !== root).map((x) => <UnitPic key={x.uid} faction={faction} datasheet={x.datasheet} side={side} size={28} />)}
  </span>
);
