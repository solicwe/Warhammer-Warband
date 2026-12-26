// An army's emblem: a picture in a round frame, the Chapter's own if it has one.
import { getPortrait, usePortraitsVersion } from './portraits';

export const emblemKey = (factionId: string, sub?: string) => `emblem:${factionId}:${sub ?? ''}`;

export function Emblem({ factionId, sub, size = 40 }: { factionId: string; sub?: string; size?: number }) {
  usePortraitsVersion();
  const img = getPortrait(emblemKey(factionId, sub)) ?? getPortrait(emblemKey(factionId));
  const frame = { width: size, height: size };
  return <span className="emblem" style={frame}>{img && <img src={img} alt="" />}</span>;
}

/** The two armies of a battle. */
export const EmblemPair = ({ ids, size = 30 }: { ids: string[]; size?: number }) => (
  <span className="emb-pair">{ids.map((id, i) => <Emblem key={i} factionId={id} size={size} />)}</span>
);
