// The battlefield under the armies. Nothing here changes during a battle: the mat and the plates are painted once into one picture, the
// walls are a few long lines, and neither is drawn again when a unit moves. What the ground means is drawn between the two (Ground.tsx).
import { memo, useEffect, useMemo, useState } from 'react';
import { dist, polyCentroid } from '../../engine/geometry';
import type { Pt, Seg, TerrainPiece } from '../../engine/types';
import { IMAGE_BASE } from '../portraits';
import { getStoredMat, type MapMat } from '../theme';

export const pathOfPoly = (p: Pt[]) => `M${p.map((q) => `${q.x} ${q.y}`).join('L')}Z`;
const pathOfWalls = (w: Seg[], dx = 0, dy = 0) => w.map(({ a, b }) => `M${a.x + dx} ${a.y + dy}L${b.x + dx} ${b.y + dy}`).join('');

/** Stone of the walls, blocks and low barricades, to go with each mat (owner, 6 Dec 2026). */
const STONE: Record<MapMat, { wall: string; edge: string; box: string; rib: string; low: string }> = {
  ash: { wall: '#bdb7aa', edge: '#2b2924', box: '#8e8a80', rib: '#66625a', low: '#a39a86' },
  mars: { wall: '#c9b09a', edge: '#33231a', box: '#94806f', rib: '#6b5747', low: '#b08f72' },
  city: { wall: '#b3b8be', edge: '#22262b', box: '#868c93', rib: '#5d636a', low: '#9aa0a6' },
  plain: { wall: '#aeb2b6', edge: '#24272b', box: '#80858b', rib: '#5a5f65', low: '#979ca1' },
};
const FLOOR = { dense: '#5a4a3a', light: '#8a7d62', bare: '#5d5648' };

/** Is this wall one of the edges of the piece's solid block (drawn as the block itself)? */
const ofBox = (t: TerrainPiece, w: Seg) => !!t.box && [w.a, w.b].every((p) => t.box!.some((q) => dist(p, q) < 0.01));

/** The lines across the top of a solid block, along its shorter side. */
function ribs([a, b, c]: Pt[]): string {
  const [along, across] = dist(a, b) >= dist(b, c) ? [{ x: b.x - a.x, y: b.y - a.y }, { x: c.x - b.x, y: c.y - b.y }] : [{ x: c.x - b.x, y: c.y - b.y }, { x: b.x - a.x, y: b.y - a.y }];
  const m = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, n = Math.max(2, Math.floor(Math.hypot(along.x, along.y) / 0.5));
  return Array.from({ length: n - 1 }, (_, i) => {
    const f = (i + 1) / n - 0.5, x = m.x + along.x * f, y = m.y + along.y * f;
    return `M${x - across.x * 0.45} ${y - across.y * 0.45}L${x + across.x * 0.45} ${y + across.y * 0.45}`;
  }).join('');
}

/** Walls, solid blocks and low barricades, with the edge of each plate. */
export const Pieces = memo(function Pieces({ terrain, painted }: { terrain: TerrainPiece[]; painted: boolean }) {
  const stone = STONE[getStoredMat()], pieces = terrain.filter((t) => t.kind !== 'objective-area'), boxes = pieces.flatMap((t) => (t.box ? [t.box] : []));
  const wallsOf = (t: TerrainPiece) => t.walls.filter((w) => !ofBox(t, w)), walls = pathOfWalls(pieces.flatMap(wallsOf)), low = pathOfWalls(pieces.flatMap((t) => t.obstacles ?? []));
  const small = (b: Pt[]) => { const c = polyCentroid(b); return b.map((p) => ({ x: c.x + (p.x - c.x) * 0.9, y: c.y + (p.y - c.y) * 0.9 })); };
  return (
    <g pointerEvents="none" fill="none">
      {pieces.map((t) => (
        <g key={t.id}>
          <path d={pathOfPoly(t.poly)} fill={painted ? 'none' : FLOOR[t.category === 'dense' ? 'dense' : 'light']} stroke="#1c1712" strokeWidth={0.14} />
          {/* a ruin stands 5" tall: its shadow falls on its own plate, never on the ground past the plate's end */}
          <clipPath id={`plate-${t.id}`}><path d={pathOfPoly(t.poly)} /></clipPath>
          <path clipPath={`url(#plate-${t.id})`} d={pathOfWalls(wallsOf(t), 0.22, 0.32)} stroke="#000" strokeOpacity={0.38} strokeWidth={0.95} strokeLinecap="square" />
        </g>
      ))}
      <path d={boxes.map((b) => pathOfPoly(b.map((p) => ({ x: p.x + 0.3, y: p.y + 0.42 })))).join('')} fill="#000" fillOpacity={0.45} />
      <path d={boxes.map(pathOfPoly).join('')} fill={stone.box} stroke={stone.edge} strokeWidth={0.14} strokeLinejoin="round" />
      <path d={boxes.map(ribs).join('')} stroke={stone.rib} strokeWidth={0.07} />
      <path d={boxes.map((b) => pathOfPoly(small(b))).join('')} stroke="#fff" strokeOpacity={0.3} strokeWidth={0.06} />
      <path d={low} stroke={stone.edge} strokeWidth={0.5} strokeLinecap="round" />
      <path d={low} stroke={stone.low} strokeWidth={0.3} strokeLinecap="round" strokeDasharray="0.45 0.15" />
      <path d={walls} stroke={stone.edge} strokeWidth={0.6} strokeLinecap="square" />
      <path d={walls} stroke={stone.wall} strokeWidth={0.32} strokeLinecap="square" />
    </g>
  );
}, (a, b) => a.painted === b.painted && keyOf(a.terrain) === keyOf(b.terrain));

/** The painted mat with its plates, and the 6" grid. */
export const Mat = memo(function Mat({ picture, W, H }: { picture: string | null; W: number; H: number }) {
  return (
    <g pointerEvents="none">
      <pattern id="grid" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M6 0H0V6" fill="none" stroke="#fff" strokeOpacity="0.05" strokeWidth="0.04" /></pattern>
      {picture ? <image href={picture} width={W} height={H} preserveAspectRatio="none" /> : <rect width={W} height={H} fill={FLOOR.bare} />}
      <rect width={W} height={H} fill="url(#grid)" />
    </g>
  );
});
const keyOf = (terrain: TerrainPiece[]) => terrain.map((t) => `${t.id}${t.poly[0]?.x},${t.poly[0]?.y}`).join('|');

/** The footprint art (11e Battlezone punchboard) for a piece, and the piece's frame along its longest edge: the art lies along it and is
 *  cut to it, never stretched. */
const PLATES = { large: 'plate-large', medium: 'plate-medium', stripShort: 'strip-short', stripLong: 'strip-long' };
function plateFor(t: TerrainPiece): { href: string; at: Pt; turn: number; x: number; y: number; w: number; h: number } | null {
  const P = t.poly, next = (i: number) => P[(i + 1) % P.length];
  if (P.length < 3) return null;
  const k = P.reduce((best, p, i) => (dist(p, next(i)) > dist(P[best], next(best)) ? i : best), 0), a = P[k], b = next(k), turn = Math.atan2(b.y - a.y, b.x - a.x), c = Math.cos(turn), s = Math.sin(turn);
  const us = P.map((p) => (p.x - a.x) * c + (p.y - a.y) * s), vs = P.map((p) => (p.y - a.y) * c - (p.x - a.x) * s), x = Math.min(...us), y = Math.min(...vs), w = Math.max(...us) - x, h = Math.max(...vs) - y;
  if (w < 0.5 || h < 0.3) return null;
  const strip = (h < 3.2 && w / h > 1.8) || !t.walls.length;
  return { href: `${IMAGE_BASE}terrain/${PLATES[strip ? (P.length > 4 || w > 5 ? 'stripLong' : 'stripShort') : t.category === 'dense' ? 'large' : 'medium']}.webp`, at: a, turn, x, y, w, h };
}

const pictures = new Map<string, Promise<HTMLImageElement>>();
const loaded = (href: string) => {
  let p = pictures.get(href);
  if (!p) pictures.set(href, (p = new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = href; })));
  return p;
};
/** Pixels to the inch of the picture: fewer on a phone, whose memory for pictures is small. */
const ppi = () => Math.round(26 * Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 || 'ontouchstart' in window ? 1.5 : 2));

/** The mat and every plate's art as one picture; null until it is painted (or when the art cannot be loaded: then the plates are plain). */
export function useBackdrop(terrain: TerrainPiece[], W: number, H: number): string | null {
  const [url, setUrl] = useState<string | null>(null), key = keyOf(terrain), mat = useMemo(getStoredMat, []);
  useEffect(() => {
    let gone = false, made: string | null = null;
    setUrl(null);
    void (async () => {
      try {
        const c = document.createElement('canvas'), k = ppi(), g = c.getContext('2d');
        c.width = Math.round(W * k); c.height = Math.round(H * k);
        if (!g) return;
        g.scale(k, k);
        g.fillStyle = FLOOR.bare; g.fillRect(0, 0, W, H);
        const ground = groundTexture(mat), tile = ground && await loaded(ground), pattern = tile && g.createPattern(tile, 'repeat');
        if (tile && pattern) { pattern.setTransform(new DOMMatrix().scale(11 / tile.width, 11 / tile.height)); g.fillStyle = pattern; g.fillRect(0, 0, W, H); }
        for (const t of terrain) {
          const plate = t.kind === 'objective-area' ? null : plateFor(t), shape = new Path2D(pathOfPoly(t.poly));
          if (!plate) continue;
          const art = await loaded(plate.href).catch(() => null);
          g.fillStyle = FLOOR[t.category === 'dense' ? 'dense' : 'light']; g.fill(shape);
          if (art) {
            g.save();
            g.clip(shape);
            g.translate(plate.at.x, plate.at.y); g.rotate(plate.turn);
            const by = Math.max(plate.w / art.width, plate.h / art.height), w = art.width * by, h = art.height * by;
            g.drawImage(art, plate.x + (plate.w - w) / 2, plate.y + (plate.h - h) / 2, w, h);
            g.restore();
          }
          if (t.category !== 'dense') { g.fillStyle = 'rgba(235,225,200,0.12)'; g.fill(shape); } // a little paler than ruins
        }
        const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
        if (!blob || gone) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      } catch { /* the plain plates stay */ }
    })();
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [key, mat, W, H]); // eslint-disable-line react-hooks/exhaustive-deps
  return url;
}

const MATS = { ash: ['#5b5446', '#7b725f', '#6a6252'], mars: ['#8c4a2c', '#a3603f', '#7f4129'], city: ['#3e4349', '#5a6168', '#4b5157'] } as const;
const textures: Record<string, string | null> = {};
/** A grainy ground (dirt, patches of ash, small stones, cracks) as a tile that repeats without a seam; null for the flat mat. */
export function groundTexture(mat: MapMat): string | null {
  if (mat === 'plain') return null; // for slow phones
  if (mat in textures) return textures[mat];
  const [base, lit, dim] = MATS[mat], N = 256;
  textures[mat] = null;
  try {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = c.height = N;
    if (!g) return null;
    let r = 12345;
    const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
    g.fillStyle = base; g.fillRect(0, 0, N, N);
    const patch = (x: number, y: number, size: number, colour: string) => {
      for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) {
        const soft = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, size);
        soft.addColorStop(0, colour); soft.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = soft; g.fillRect(x + dx - size, y + dy - size, size * 2, size * 2);
      }
    };
    for (let i = 0; i < 26; i++) patch(rnd() * N, rnd() * N, 20 + rnd() * 50, rnd() < 0.5 ? 'rgba(40,36,30,0.35)' : 'rgba(130,120,98,0.22)');
    const grain = g.getImageData(0, 0, N, N);
    for (let i = 0; i < grain.data.length; i += 4) { const n = (rnd() - 0.5) * 26; grain.data[i] += n; grain.data[i + 1] += n; grain.data[i + 2] += n * 0.9; }
    g.putImageData(grain, 0, 0);
    for (let i = 0; i < 70; i++) { // pebbles with a shadow
      const x = rnd() * N, y = rnd() * N, size = 0.8 + rnd() * 2.6;
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(x + 0.8, y + 0.9, size, size * 0.8, 0, 0, 7); g.fill();
      g.fillStyle = rnd() < 0.5 ? lit : dim; g.beginPath(); g.ellipse(x, y, size, size * 0.8, rnd() * 3, 0, 7); g.fill();
    }
    g.strokeStyle = 'rgba(25,22,18,0.45)'; g.lineWidth = 0.8;
    for (let i = 0; i < 9; i++) { // hairline cracks
      let x = rnd() * N, y = rnd() * N, a = rnd() * 6.28;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 7; k++) { a += (rnd() - 0.5) * 1.2; x += Math.cos(a) * 7; y += Math.sin(a) * 7; g.lineTo(x, y); }
      g.stroke();
    }
    textures[mat] = c.toDataURL('image/png');
  } catch { /* the flat mat */ }
  return textures[mat];
}
