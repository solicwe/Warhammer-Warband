// The menu of a unit, a small box at the three dots of its row: its size, who it stands with, where it starts, Warlord, a copy,
// away with it. One press does it and the box stays, so that the next can follow; what needs a list (a squad, a transport) opens a sheet.
import { splitRuleOf } from '../../engine/army';
import { groupRoot } from '../../engine/armyGroups';
import { plural } from '../../engine/text';
import type { ArmyUnitEntry } from '../../engine/types';
import { Icon, type IconName } from '../icons/Icon';
import { Menu, Row, Seg, Toggle } from '../kit';
import type { Army } from './army';
import { canBeWarlord, cargoOf, loadText, placeName, placeOf, ridesFor, sizesOf, squadsFor, START, startOf, type Place } from './joins';
import type { Opened } from './parts';

type Join = Extract<Opened, { kind: 'join' }>['what'];
const JOIN: Record<Join, IconName> = { squad: 'battleline', leader: 'character', support: 'allies', retinue: 'battleline', ride: 'transport', cargo: 'transport' };

/** behind a row that adds something */
const PLUS = <Icon name="plus" size={20} />;

interface Props { a: Army; u: ArmyUnitEntry; at: DOMRect; onOpen: (o: Opened) => void; onDelete: () => void; onClose: () => void }

/** The three dots that open it. */
export const Dots = ({ of, onMenu }: { of: ArmyUnitEntry; onMenu: (uid: string, at: DOMRect) => void }) => (
  <button type="button" className="round-btn plain dots" aria-haspopup="dialog" aria-label={`${of.datasheet}: more`} onClick={(e) => onMenu(of.uid, e.currentTarget.getBoundingClientRect())}><Icon name="more" size={20} /></button>
);

export function UnitMenu({ a, u, at, onOpen, onDelete, onClose }: Props) {
  const sheet = a.sheetOf(u.datasheet), sizes = sizesOf(sheet), split = splitRuleOf(sheet), start = startOf(a, u), kind = start.now ?? start.kind;
  const copies = a.list.units.filter((x) => x.datasheet === u.datasheet).length;
  return (
    <Menu title={u.datasheet} at={at} onClose={onClose}>
      {sizes.length > 1 && (
        <Seg tall label="Unit size" value={u.models} onPick={(n) => a.setUnit(u.uid, { models: n, pts: sizes.find((o) => o.models === n)!.pts })}
          options={sizes.map((o) => [o.models, <>{plural(o.models, 'model')}<b className={o.models !== u.models && a.points + o.pts - u.pts > a.size.points ? 'over' : undefined}>{o.pts}</b></>] as const)} />
      )}
      {sheet && joins(a, u, onOpen)}
      {sheet && !a.unit(groupRoot(a.list, u).embarkIn) && (
        <Toggle icon="reserves" label={START[kind]} on={!!start.now} onFlip={(on) => a.setStart(u, { reserve: on ? kind : undefined })}
          sub={start.without.length > 0 ? `No Deep Strike: ${start.without.join(', ')} ${start.without.length > 1 ? 'do' : 'does'} not have it` : undefined} />
      )}
      {(u.warlord || canBeWarlord(a, sheet)) && <Toggle icon="character" label="Warlord" on={!!u.warlord} onFlip={(on) => a.setWarlord(u.uid, on)} />}
      {split && !split.must && <Toggle icon="battleline" label={split.name} sub={split.label} on={!!u.split} onFlip={(on) => a.setUnit(u.uid, { split: on })} />}
      <Row icon="duplicate" title="Duplicate" sub={copies > 1 ? `${copies} in the army` : undefined} side={PLUS} onClick={() => a.duplicate(u)} />
      <Row icon="delete" tone="bad" title="Delete" onClick={() => { onDelete(); onClose(); }} />
    </Menu>
  );
}

/** Its squad, its own Leader and Support, the transport it starts in, what it carries. What is there has a cross that takes it out. */
function joins(a: Army, u: ArmyUnitEntry, onOpen: (o: Opened) => void) {
  const squad = a.unit(u.attachTo), squads = squadsFor(a, u), rides = ridesFor(a, u), cargo = cargoOf(a, u);
  const names = (units: ArmyUnitEntry[]) => units.map((x) => x.datasheet).join(', ');
  const row = (what: Join, uid: string, title: string, sub?: string, leave?: () => void) => (
    <Row key={what + uid} icon={JOIN[what]} title={title} sub={sub} side={/^(Add|Embark)/.test(title) ? PLUS : undefined} onClick={() => onOpen({ kind: 'join', uid, what })}
      after={leave && <button type="button" className="round-btn plain" aria-label={`Remove: ${sub}`} onClick={leave}><Icon name="close" size={18} /></button>} />
  );
  const places = (host: ArmyUnitEntry) => (['leader', 'support', 'retinue'] as Place[]).flatMap((place) => {
    const p = placeOf(a, host, place), others = p.now.filter((x) => x !== u), name = placeName(a, host, place);
    // in the menu of one of its characters: only the places that can still take somebody beside it
    const open = host === u ? p.now.length || p.here.length || p.fresh.length : others.length || p.here.some((x) => !x.leave.length) || p.fresh.some((x) => !x.leave.length);
    if (!open) return [];
    if (others.length) return [row(place, host.uid, name, names(others), others.length === 1 ? () => a.leaveSquad(others[0].uid) : undefined)];
    return [row(place, host.uid, `Add ${p.now.includes(u) ? `another ${name}` : name}`, host === u ? undefined : `to ${host.datasheet}`)];
  });
  return [
    ...(squad ? [row('squad', u.uid, 'Change squad', squad.datasheet, () => a.leaveSquad(u.uid))] : squads.here.length || squads.fresh.length ? [row('squad', u.uid, 'Add Squad')] : []),
    ...places(u), ...(squad ? places(squad) : []),
    ...(rides.now ? [row('ride', u.uid, 'Change transport', rides.now.datasheet, () => a.setStart(u, { embarkIn: undefined }))] : rides.here.length || rides.fresh.length ? [row('ride', u.uid, 'Embark')] : []),
    ...(cargo ? [row('cargo', u.uid, `Carries ${loadText(cargo.load)}`, names(cargo.load.riders.flatMap((r) => a.unit(r) ?? [])) || undefined)] : []),
  ];
}
