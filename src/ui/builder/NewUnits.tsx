// Datasheets that can be added to the army, as rows: the name opens the printed card, each size is a button with its price.
import { useState, type ReactNode } from 'react';
import type { DatasheetData } from '../../engine/types';
import { Chip, Group, Row, Sheet } from '../kit';
import { DatasheetView } from '../Sheet';
import type { Army } from './army';
import { sizesOf } from './joins';
import { UnitArt, words } from './parts';

export interface NewUnit {
  d: DatasheetData;
  sub?: string;
  /** why it cannot be added here */
  no?: string;
  /** only these sizes */
  sizes?: number[];
}

export function NewUnits({ a, units, onAdd }: { a: Army; units: NewUnit[]; onAdd: (d: DatasheetData, models: number) => void }) {
  const [read, setRead] = useState<NewUnit | null>(null);
  const [added, setAdded] = useState({ id: '', n: 0 }); // the button that was pressed last pops
  const prices = ({ d, no, sizes }: NewUnit) => sizesOf(d).filter((o) => sizes?.includes(o.models) ?? true).map((o) => {
    const id = `${d.name} ${o.models}`, pts = a.priceOf(d, o), over = a.points + pts - a.size.points, just = added.id === id;
    return (
      <Chip key={just ? id + added.n : id} className={`chip price${over > 0 ? ' over' : ''}${just ? ' pop' : ''}`} disabled={!!no} onClick={() => { setAdded({ id, n: added.n + 1 }); onAdd(d, o.models); }}
        aria-label={words(`Add ${d.name}`, o.models > 1 && `${o.models} models`, `${pts} points`, over > 0 && `${over} over the limit`)}>
        <b>+{pts}</b><small>{o.models > 1 ? `${o.models} models` : 'pts'}</small>
      </Chip>
    );
  });
  const have = (d: DatasheetData) => a.list.units.filter((u) => u.datasheet === d.name).length;
  return (
    <>
      {units.map((x) => (
        <Row key={x.d.name} lead={<UnitArt sheet={x.d} />} title={x.d.name} onClick={() => setRead(x)} after={<span className="prices">{prices(x)}</span>}
          sub={<>{words(have(x.d) > 0 && `${have(x.d)} in the army`, x.sub)}{x.no && <b className="over">{x.no}</b>}</>} />
      ))}
      {read && (
        <Sheet title={read.d.name} side={<span className="prices">{prices(read)}</span>} onClose={() => setRead(null)}>
          <DatasheetView sheet={read.d} factionId={a.faction.id} list={a.list} />
        </Sheet>
      )}
    </>
  );
}

/** The same in groups, the army's own first. */
export function NewGroups({ a, units, onAdd, note }: { a: Army; units: NewUnit[]; onAdd: (d: DatasheetData, models: number) => void; note?: ReactNode }) {
  const allied = (x: NewUnit) => a.sectionOf(x.d) === 'allies';
  return ([['Add a new one', units.filter((x) => !allied(x))], ['Allies', units.filter(allied)]] as const)
    .map(([title, xs]) => xs.length > 0 && <Group key={title} title={title} note={note}><NewUnits a={a} units={xs} onAdd={onAdd} /></Group>);
}
