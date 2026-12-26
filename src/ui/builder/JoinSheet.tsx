// Who stands with whom: the squad of a character, the Leader or Support of a squad, the transport a unit starts in, what
// a transport carries. Units of the army come first, then datasheets to add for it.
import { useState } from 'react';
import { isRetinue } from '../../engine/army';
import { groupOf } from '../../engine/armyGroups';
import type { ArmyUnitEntry } from '../../engine/types';
import { Chip, Group, Row, Sheet } from '../kit';
import { FOLLOWS, type Army } from './army';
import { cargoOf, joinedTo, loadText, placeName, placeOf, ridesFor, squadsFor, type Place } from './joins';
import { NewGroups } from './NewUnits';
import { Enh, Points, UnitArt, words, type Opened } from './parts';

type What = Extract<Opened, { kind: 'join' }>['what'];

export function JoinSheet({ a, uid, what, onClose }: { a: Army; uid: string; what: What; onClose: () => void }) {
  const u = a.unit(uid);
  if (!u) return null;
  const props = { a, u, onClose };
  return what === 'squad' ? <Squads {...props} /> : what === 'ride' ? <Rides {...props} /> : what === 'cargo' ? <Cargo {...props} /> : <Places {...props} place={what} />;
}

interface Props { a: Army; u: ArmyUnitEntry; onClose: () => void }

const names = (units: ArmyUnitEntry[]) => units.map((x) => x.datasheet).join(' + ');

function Squads({ a, u, onClose }: Props) {
  const { here, fresh } = squadsFor(a, u), now = a.unit(u.attachTo);
  const led = (b: ArmyUnitEntry) => names(joinedTo(a, b.uid).filter((x) => x !== u));
  const done = (act: () => void) => () => { act(); onClose(); };
  return (
    <Sheet title={isRetinue(a.sheetOf(u.datasheet)) ? 'A squad with a Cryptek' : `Squad for ${u.datasheet}`} side={<Points a={a} />} onClose={onClose}>
      <Group role="radiogroup" aria-label="Squads of the army">
        <Row radio on={!now} title="On its own" onClick={done(() => a.leaveSquad(u.uid))} />
        {(now && !here.includes(now) ? [now, ...here] : here).map((b) => (
          <Row key={b.uid} radio on={b === now} lead={<UnitArt sheet={a.sheetOf(b.datasheet)} />} title={b.datasheet} sub={words(b.models > 1 && `${b.models} models`, led(b) && `with ${led(b)}`)} side={<b>{a.ptsOf(b)}</b>} onClick={done(() => a.join(u.uid, b.uid))} />
        ))}
      </Group>
      <NewGroups a={a} units={fresh.map((d) => ({ d }))} onAdd={(d, models) => { a.add(d, models, {}, (units, squad) => units.map((x) => (x.uid === u.uid ? { ...x, ...FOLLOWS, attachTo: squad } : x))); onClose(); }} />
    </Sheet>
  );
}

function Places({ a, u, place, onClose }: Props & { place: Place }) {
  const { now, here, fresh } = placeOf(a, u, place);
  const nameOf = (uids: string[]) => names(uids.flatMap((x) => a.unit(x) ?? []));
  const instead = (leave: string[]) => leave.length > 0 && `in place of ${nameOf(leave)}`;
  return (
    <Sheet title={`${placeName(a, u, place)} for ${u.datasheet}`} side={<Points a={a} />} onClose={onClose}>
      {now.length + here.length > 0 && (
        <Group>
          {now.map((x) => <Row key={x.uid} on lead={<UnitArt sheet={a.sheetOf(x.datasheet)} />} title={x.datasheet} sub="A tap takes it out of the squad" side={<b>{a.ptsOf(x)}</b>} onClick={() => a.leaveSquad(x.uid)} />)}
          {here.map(({ u: x, leave }) => {
            const with_ = a.unit(x.attachTo);
            return <Row key={x.uid} on={false} lead={<UnitArt sheet={a.sheetOf(x.datasheet)} />} title={x.datasheet} sub={words(with_ && `now with ${with_.datasheet}`, instead(leave))} side={<b>{a.ptsOf(x)}</b>} onClick={() => { a.join(x.uid, u.uid, leave); onClose(); }} />;
          })}
        </Group>
      )}
      <NewGroups a={a} units={fresh.map(({ d, leave }) => ({ d, sub: instead(leave) || undefined }))} onAdd={(d, models) => {
        const leave = fresh.find((x) => x.d === d)!.leave;
        a.add(d, models, { attachTo: u.uid }, (units) => units.map((x) => (leave.includes(x.uid) ? { ...x, attachTo: undefined } : x)));
        onClose();
      }} />
    </Sheet>
  );
}

function Rides({ a, u, onClose }: Props) {
  const { rider, now, here, fresh } = ridesFor(a, u);
  const start = (embarkIn?: string) => { a.setStart(u, { embarkIn }); onClose(); };
  return (
    <Sheet title={`Transport for ${rider.datasheet}`} side={<Points a={a} />} onClose={onClose}>
      <Group role="radiogroup" aria-label="Transports of the army">
        <Row radio on={!now} title="Starts on its feet" onClick={() => start()} />
        {here.map(({ t, room }) => {
          const no = room.full && t !== now;
          return <Row key={t.uid} radio on={t === now} disabled={no} lead={<UnitArt sheet={a.sheetOf(t.datasheet)} />} title={t.datasheet} onClick={() => start(t.uid)}
            sub={no ? `No room: it needs ${room.need}, ${Math.max(0, room.capacity - room.used)} left` : `Needs ${room.need} of ${room.capacity}${room.used ? `, ${room.used} taken` : ''}`} />;
        })}
      </Group>
      <NewGroups a={a} units={fresh.map(({ d, need, capacity }) => (need > capacity ? { d, no: `Too small: it needs ${need}, room for ${capacity}` } : { d, sub: `needs ${need} of ${capacity}` }))}
        onAdd={(d, models) => { a.add(d, models, {}, (units, ride) => units.map((x) => (x.uid === rider.uid ? { ...x, ...FOLLOWS, embarkIn: ride } : x))); onClose(); }} />
    </Sheet>
  );
}

const KINDS = ['All', 'Characters', 'Other units'];

/** Several can be ticked, so it stays open. */
function Cargo({ a, u, onClose }: Props) {
  const [kind, setKind] = useState(KINDS[0]), cargo = cargoOf(a, u);
  if (!cargo) return null;
  const { load, here, fresh } = cargo;
  const shown = (name: string) => kind === KINDS[0] || !!a.sheetOf(name)?.keywords.includes('CHARACTER') === (kind === KINDS[1]);
  const inArmy = here.filter(({ r }) => shown(r.datasheet));
  return (
    <Sheet title={`${u.datasheet} carries`} side={<span className="army-pts num"><b>{loadText(load)}</b></span>} onClose={onClose}>
      <div className="chips" role="group" aria-label="Kind of unit">{KINDS.map((k) => <Chip key={k} on={k === kind} onClick={() => setKind(k)}>{k}</Chip>)}</div>
      {inArmy.length > 0 && (
        <Group title="In the army">
          {inArmy.map(({ r, on, room }) => {
            const group = groupOf(a.list, r), no = room.full && !on;
            return <Row key={r.uid} on={on} disabled={no} lead={<UnitArt sheet={a.sheetOf(r.datasheet)} />} title={names([...group.slice(1), r])} onClick={() => a.setStart(r, { embarkIn: on ? undefined : u.uid })}
              sub={<>{no ? `No room: it needs ${room.need}, ${Math.max(0, room.capacity - room.used)} left` : `Needs ${room.need}`}{group.filter((x) => x.enhancement).map((x) => <Enh key={x.uid}>{x.enhancement}</Enh>)}</>} />;
          })}
        </Group>
      )}
      <NewGroups a={a} units={fresh.filter(({ d }) => shown(d.name))} onAdd={(d, models) => a.add(d, models, { embarkIn: u.uid })} />
      {!fresh.some(({ d }) => shown(d.name)) && <p className="hint">No other unit of this kind fits in it.</p>}
    </Sheet>
  );
}
