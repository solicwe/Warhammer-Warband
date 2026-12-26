// Which faction the army is, then which Chapter where a faction has them.
import { useState } from 'react';
import { plural } from '../../engine/text';
import type { ArmyList, FactionData } from '../../engine/types';
import type { FactionIndex } from '../data';
import { Emblem } from '../Emblem';
import { FactionTiles } from '../FactionTiles';
import { Chip, Sheet, Tile } from '../kit';
import { words } from './parts';

interface Props {
  index: FactionIndex | null;
  list: ArmyList;
  /** the data of the list's faction, once loaded */
  faction: FactionData | null;
  /** a new army: nothing is chosen yet */
  fresh: boolean;
  onFaction: (id: string) => void;
  onChapter: (keyword?: string) => void;
  onClose: () => void;
}

export function FactionSheet({ index, list, faction, fresh, onFaction, onChapter, onClose }: Props) {
  const [chapters, setChapters] = useState(!fresh && !!faction?.subfactions);
  const name = index?.factions.find((f) => f.id === list.factionId)?.name ?? '', subs = faction?.id === list.factionId ? faction.subfactions : undefined;
  if (!chapters) return (
    <Sheet title="Faction" onClose={onClose}>
      <FactionTiles index={index} value={fresh ? undefined : list.factionId} chapter={list.subfaction} onPick={(f) => { if (f.id !== list.factionId || fresh) onFaction(f.id); if (f.subfactions?.length) setChapters(true); else onClose(); }} />
    </Sheet>
  );
  const pick = (keyword?: string) => { onChapter(keyword); onClose(); };
  return (
    <Sheet title={subs ? `${subs.label} of the ${name}` : name} side={<Chip onClick={() => setChapters(false)}>Other faction</Chip>} onClose={onClose}>
      {!subs ? <p className="hint" role="status">Loading…</p> : (
        <>
          {list.units.length > 0 && <p className="hint">Another {subs.label} takes out the units and Detachments that only this one has.</p>}
          <div className="tiles" role="radiogroup" aria-label={subs.label}>
            <Tile on={!list.subfaction} name={`No ${subs.label}`} sub="generic units only" onClick={() => pick()}><Emblem factionId={list.factionId} size={44} /></Tile>
            {subs.options.map((o) => {
              const has = (xs: { subfaction?: string }[]) => xs.filter((x) => x.subfaction === o.keyword).length;
              return <Tile key={o.keyword} on={list.subfaction === o.keyword} name={o.name} sub={words(plural(has(faction!.datasheets), 'unit'), plural(has(faction!.detachments), 'Detachment'))} onClick={() => pick(o.keyword)}><Emblem factionId={list.factionId} sub={o.keyword} size={44} /></Tile>;
            })}
          </div>
        </>
      )}
    </Sheet>
  );
}
