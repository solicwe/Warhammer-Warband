// The playable factions by allegiance, each by its emblem.
import type { FactionIndex } from './data';
import { Emblem } from './Emblem';
import { Group, Tile } from './kit';

type Faction = FactionIndex['factions'][number];

/** Not in it: the helper factions, which have no units or no Detachments of their own. */
export function FactionTiles({ index, value, chapter, onPick }: { index: FactionIndex | null; value?: string; /** the picked faction's Chapter */ chapter?: string; onPick: (f: Faction) => void }) {
  if (!index) return <p className="hint" role="status">Loading…</p>;
  return ['Imperium', 'Chaos', 'Xenos', 'Other'].map((g) => {
    const list = index.factions.filter((f) => (f.group ?? 'Other') === g && f.datasheets > 0 && f.detachments > 0);
    return list.length > 0 && (
      <Group key={g} plain title={g}>
        <div className="tiles" role="radiogroup" aria-label={g}>
          {list.map((f) => <Tile key={f.id} on={f.id === value} name={f.name} onClick={() => onPick(f)}><Emblem factionId={f.id} sub={f.id === value ? chapter : undefined} size={44} /></Tile>)}
        </div>
      </Group>
    );
  });
}
