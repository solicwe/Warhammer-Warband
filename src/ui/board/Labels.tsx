// The words on the map, in one layer over everything else and of the same size at every zoom: what a unit is and what holds for it now,
// who holds an objective, what a line on the ground means.
import { memo, useMemo } from 'react';
import type { Pt } from '../../engine/types';
import type { Fact } from './facts';
import { about, around, DISC, endsOf, FACT, LINE, linesOf, NAME, place, sizeOf, type Box, type Ends } from './labels';
import type { View } from './useCamera';

/** An objective's mark: its number, its holder's colour (both when it is contested), a star when a card asks for it, and whether a question
 *  asks about it, picked or not. A terrain area a question asks about has one too, with a letter. */
export interface Disc { n: number | string; rims: string[]; star?: boolean; ask?: boolean }

export interface Tag {
  id: string;
  /** what it names: its middle, and how far it reaches to the sides and up and down, in inches */
  at: Pt;
  dx?: number;
  dy?: number;
  ends?: Ends;
  /** in place of a name: an objective's disc, which stands on the point itself where no model does, and the Objective Control of each side */
  disc?: Disc;
  score?: [number, number];
  name?: string;
  facts?: Fact[];
  /** shown even where there is no room */
  must?: boolean;
}

/** The tag of a group of models. */
export function tagOf(id: string, models: (Pt & { r: number })[], more: Omit<Tag, 'id' | 'at' | 'dx' | 'dy' | 'ends'>): Tag {
  const x0 = Math.min(...models.map((m) => m.x - m.r)), x1 = Math.max(...models.map((m) => m.x + m.r)), y0 = Math.min(...models.map((m) => m.y - m.r)), y1 = Math.max(...models.map((m) => m.y + m.r));
  return { id, at: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, dx: (x1 - x0) / 2 + 0.3, dy: (y1 - y0) / 2 + 0.3, ends: endsOf(models), ...more };
}

const STAR = 'M0-6 1.8-2 6-1.7 2.8 1.1 3.8 5.4 0 3.1-3.8 5.4-2.8 1.1-6-1.7-1.8-2Z';
const HALF = ['M0-8.5A8.5 8.5 0 0 0 0 8.5', 'M0-8.5A8.5 8.5 0 0 1 0 8.5'];
const Mark = ({ d: { n, rims, star, ask }, x, y }: { d: Disc; x: number; y: number }) => (
  <g className={ask === undefined ? 'disc' : ask ? 'disc ask on' : 'disc ask'} transform={`translate(${x} ${y})`}>
    <circle r={DISC / 2} />
    {rims.length === 1 ? <circle r={8.5} className="holder" stroke={rims[0]} /> : rims.map((c, i) => <path key={i} d={HALF[i]} className="holder" stroke={c} />)}
    <text y={4.5}>{n}</text>
    {star && <path d={STAR} transform="translate(-9 -9)" className="star" />}
  </g>
);

interface Props {
  /** the most important first */
  tags: Tag[];
  /** what the words should not lie on */
  models: (Pt & { r: number })[];
  /** where words may stand: the whole table, so that they stay put beside their unit when the map moves; only for a unit in the hand what is on the screen */
  room: View;
  ppi: number;
  /** one that is drawn elsewhere now */
  without?: string;
}
export const Labels = memo(function Labels({ tags, models, room, ppi, without }: Props) {
  const shown = useMemo(() => {
    const x = (v: number) => (v - room.x) * ppi, y = (v: number) => (v - room.y) * ppi, seen = { x: 0, y: 0, w: room.w * ppi, h: room.h * ppi };
    const made = tags.map((t) => {
      const lines = linesOf(t.facts ?? []), size = sizeOf(t, lines), hx = Math.max((t.dx ?? 0) * ppi, 6), hy = Math.max((t.dy ?? 0) * ppi, 6), c = { x: x(t.at.x), y: y(t.at.y) };
      const box = { x: c.x - hx, y: c.y - hy, w: hx * 2, h: hy * 2 };
      return { t, lines, size, box, at: t.disc ? about(c, { x: (size.w - size.head.w + DISC) / 2, y: DISC / 2 }) : around(box, size.w, size.h, t.ends && { up: x(t.ends.up), down: x(t.ends.down), right: y(t.ends.right), left: y(t.ends.left) }) };
    }).filter(({ box: b }) => b.x < seen.w && b.y < seen.h && b.x + b.w > 0 && b.y + b.h > 0);
    const blocks = models.map((m): Box => ({ x: x(m.x - m.r), y: y(m.y - m.r), w: m.r * 2 * ppi, h: m.r * 2 * ppi })).filter((b) => b.x < seen.w && b.y < seen.h && b.x + b.w > 0 && b.y + b.h > 0);
    const spots = place(made.map(({ t, size, at }) => ({ id: t.id, w: size.w, h: size.h, at, must: t.must })), blocks, seen);
    return made.flatMap(({ t, lines, size }) => { const p = spots.get(t.id); return p ? [{ t, lines, head: size.head, x: p.x - x(t.at.x) + size.w / 2, y: p.y - y(t.at.y) }] : []; });
  }, [tags, models, room, ppi]);
  return (
    <g className="map-px words" pointerEvents="none">
      {shown.filter(({ t }) => t.id !== without).map(({ t, lines, head, x, y }) => (
        <g key={t.id} transform={`translate(${t.at.x} ${t.at.y})`}>
          <g className="keep">
            {t.disc && <Mark d={t.disc} x={x - head.w / 2 + DISC / 2} y={y + DISC / 2} />}
            {t.score && <text x={x - head.w / 2 + DISC + 4} y={y + DISC / 2 + 4.5} className="score"><tspan className="side0">{t.score[0]}</tspan> : <tspan className="side1">{t.score[1]}</tspan></text>}
            {t.name && <text x={x} y={y + NAME - 1} className="name">{t.name}</text>}
            {lines.map((line, i) => (
              <text key={i} x={x} y={y + head.h + i * LINE + FACT - 1}>
                {line.map((f, k) => <tspan key={k} className={f.tone}>{f.text}{k < line.length - 1 || i < lines.length - 1 ? ', ' : ''}</tspan>)}
              </text>
            ))}
          </g>
        </g>
      ))}
    </g>
  );
});
