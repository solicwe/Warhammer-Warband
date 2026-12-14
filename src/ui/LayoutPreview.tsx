// SVG preview of an official terrain layout with tournament-grade physical tabletop measurement overlay
// Styled to 100% match official Chapter Approved & WTC Tournament Companion diagrams.
import type { LayoutDef } from '../engine/config';
import { buildTerrain, stripBarricade } from '../engine/game';

// Official Tournament Companion Zone Colors
const ZONE_ATTACKER = '#8f1a1d'; // Crimson Red
const ZONE_DEFENDER = '#1b4971'; // Steel Blue
const TABLE_BG = '#ede7d8'; // Official Parchment / Light Sand Table Surface

/** The solid blocks of each layout as the game builds them (a small solid ruin is a box, never a thick wall), by the piece's
 *  place in the layout; one build per layout. */
type Built = { box?: number[][]; walls: number[][]; obstacles: number[][] };
const boxCache = new Map<string, Built[]>();
/** each piece as the game builds it (walls merged, a small solid ruin a box), so the picture is the table you play on */
function boxesOf(layout: LayoutDef): Built[] {
  let b = boxCache.get(layout.id);
  if (!b) {
    try {
      b = buildTerrain(layout.id).terrain.filter((t) => t.kind !== 'objective-area').map((t) => ({
        box: t.box?.map((p) => [p.x, p.y]),
        walls: t.walls.map((w) => [w.a.x, w.a.y, w.b.x, w.b.y]),
        obstacles: (t.obstacles ?? []).map((w) => [w.a.x, w.a.y, w.b.x, w.b.y]),
      }));
    } catch { b = []; }
    if (b.length !== layout.terrain.length) b = [];
    boxCache.set(layout.id, b);
  }
  return b;
}
const onBoxEdge = (box: number[][] | undefined, w: number[]) => !!box && [[w[0], w[1]], [w[2], w[3]]].every(([x, y]) => box.some((q) => Math.hypot(x - q[0], y - q[1]) < 0.01));
/** a solid block: a flat grey top with a thin dark edge and a lit inner line, like the block on the board */
function Block({ box, sw }: { box: number[][]; sw: number }) {
  const c = [box.reduce((a, q) => a + q[0], 0) / box.length, box.reduce((a, q) => a + q[1], 0) / box.length];
  const pts = (k: number) => box.map((q) => `${c[0] + (q[0] - c[0]) * k},${c[1] + (q[1] - c[1]) * k}`).join(' ');
  return (
    <g>
      <polygon points={pts(1)} fill="#8d95a0" stroke="#2b3440" strokeWidth={sw} strokeLinejoin="round" />
      <polygon points={pts(0.78)} fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth={sw * 0.5} strokeLinejoin="round" />
    </g>
  );
}

export interface LayoutPreviewProps {
  layout: LayoutDef;
  width?: number;
  showMeasurements?: boolean;
}

interface BoundingBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

function getBoundingBox(poly: number[][]): BoundingBox {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    w: maxX - minX,
    h: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

function fmtDim(val: number): string {
  const rounded = Math.round(val * 4) / 4;
  if (Math.abs(rounded - Math.round(rounded)) < 0.01) {
    return `${Math.round(rounded)}"`;
  }
  return `${rounded * 2 === Math.round(rounded * 2) ? rounded.toFixed(1) : rounded.toFixed(2)}"`;
}

interface DimLineProps {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  tickLen?: number;
  color?: string;
  textSide?: 'center' | 'top' | 'bottom' | 'left' | 'right';
  textOffset?: number;
  /** line width and text size (small for the terrain distances) */
  sw?: number;
  fs?: number;
}

function DimensionLine({
  x1,
  y1,
  x2,
  y2,
  label,
  tickLen = 0.8,
  color = '#e8eaed',
  textSide = 'center',
  textOffset = 0,
  sw = 0.16,
  fs = 1.0,
}: DimLineProps) {
  const isHoriz = Math.abs(y1 - y2) < 0.001;
  const isVert = Math.abs(x1 - x2) < 0.001;

  let tx = (x1 + x2) / 2;
  let ty = (y1 + y2) / 2;

  if (isHoriz) {
    if (textSide === 'top') ty -= 0.8 + textOffset;
    else if (textSide === 'bottom') ty += 1.3 + textOffset;
    else ty += 0.4 + textOffset;
  } else if (isVert) {
    if (textSide === 'left') tx -= 1.4 + textOffset;
    else if (textSide === 'right') tx += 1.4 + textOffset;
    ty += 0.4;
  }

  return (
    <g className="dim-line">
      {/* Main dimension line */}
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={sw} strokeLinecap="round" />
      {/* Perpendicular end ticks */}
      {isHoriz && (
        <>
          <line x1={x1} y1={y1 - tickLen / 2} x2={x1} y2={y1 + tickLen / 2} stroke={color} strokeWidth={sw} strokeLinecap="round" />
          <line x1={x2} y1={y2 - tickLen / 2} x2={x2} y2={y2 + tickLen / 2} stroke={color} strokeWidth={sw} strokeLinecap="round" />
        </>
      )}
      {isVert && (
        <>
          <line x1={x1 - tickLen / 2} y1={y1} x2={x1 + tickLen / 2} y2={y1} stroke={color} strokeWidth={sw} strokeLinecap="round" />
          <line x1={x2 - tickLen / 2} y1={y2} x2={x2 + tickLen / 2} y2={y2} stroke={color} strokeWidth={sw} strokeLinecap="round" />
        </>
      )}
      {/* Bold high-contrast white text with crisp dark outline */}
      <text
        x={tx}
        y={ty}
        fill={color}
        fontSize={fs}
        fontWeight="800"
        fontFamily="Oswald, sans-serif"
        textAnchor="middle"
        style={{
          paintOrder: 'stroke fill',
          stroke: '#000000',
          strokeWidth: '0.3px',
          strokeLinejoin: 'round',
          letterSpacing: '0.02em',
        }}
      >
        {label}
      </text>
    </g>
  );
}

/** Does the segment cross or start inside the polygon? */
function segHitsPoly(x1: number, y1: number, x2: number, y2: number, poly: number[][]): boolean {
  const ccw = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (cy - ay) * (bx - ax) - (by - ay) * (cx - ax);
  for (let i = 0; i < poly.length; i++) {
    const [px, py] = poly[i];
    const [qx, qy] = poly[(i + 1) % poly.length];
    if (ccw(x1, y1, x2, y2, px, py) * ccw(x1, y1, x2, y2, qx, qy) < 0 && ccw(px, py, qx, qy, x1, y1) * ccw(px, py, qx, qy, x2, y2) < 0) return true;
  }
  let inside = false; // the start point inside the polygon (ray casting)
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y1) !== (yj > y1) && x1 < ((xj - xi) * (y1 - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The shortest line between two polygons' edges: from a vertex of one to the nearest point on the other's edges. */
function gapBetween(A: number[][], B: number[][]): { d: number; a: number[]; b: number[] } {
  let best = { d: Infinity, a: A[0], b: B[0] };
  const near = (p: number[], poly: number[][]) => {
    let r = { d: Infinity, q: poly[0] };
    for (let i = 0; i < poly.length; i++) {
      const u = poly[i], v = poly[(i + 1) % poly.length], dx = v[0] - u[0], dy = v[1] - u[1];
      const t = Math.max(0, Math.min(1, ((p[0] - u[0]) * dx + (p[1] - u[1]) * dy) / (dx * dx + dy * dy || 1)));
      const q = [u[0] + dx * t, u[1] + dy * t], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < r.d) r = { d, q };
    }
    return r;
  };
  for (const p of A) { const r = near(p, B); if (r.d < best.d) best = { d: r.d, a: p, b: r.q }; }
  for (const p of B) { const r = near(p, A); if (r.d < best.d) best = { d: r.d, a: r.q, b: p }; }
  return best;
}
/** Inches to the nearest half, without a trailing ".0". */
const fmtNum = (v: number) => String(Math.round(v * 2) / 2);

/** How deep a deployment zone is along the table edge at x, measured from the end edge it starts at (y = edgeY). */
function zoneDepthAt(poly: number[][], x: number, edgeY: number, full: number): number {
  const ys: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    if ((x1 - x) * (x2 - x) <= 0 && x1 !== x2) ys.push(y1 + ((y2 - y1) * (x - x1)) / (x2 - x1));
    else if (x1 === x2 && x1 === x) ys.push(y1, y2);
  }
  if (!ys.length) return 0;
  return edgeY === 0 ? Math.max(...ys) : full - Math.min(...ys);
}

export function LayoutPreview({ layout, width = 120, showMeasurements = false }: LayoutPreviewProps) {
  const pts = (a: number[][]) => a.map(([x, y]) => `${x},${y}`).join(' ');
  const line = layout.territory.attacker;
  const boxes = boxesOf(layout);

  // =========================================================================
  // COMPACT MODE (Cards, Carousels, Dropdowns)
  // =========================================================================
  // small thumbnails stay plain; a map big enough to read is drawn as the format draws it, measurements only on request
  if (!showMeasurements && width < 200) {
    return (
      <svg
        viewBox="0 0 44 60"
        width={width}
        height={(width * 60) / 44}
        className="layout-preview"
        aria-label={`Layout ${layout.number}`}
      >
        <rect width="44" height="60" fill={TABLE_BG} />
        <polygon points={pts(layout.zones.attacker)} fill={ZONE_ATTACKER} opacity={0.88} />
        <polygon points={pts(layout.zones.defender)} fill={ZONE_DEFENDER} opacity={0.88} />
        <polygon points={pts(line)} fill="none" stroke="rgba(0,0,0,0.4)" strokeWidth={0.35} strokeDasharray="1 0.8" />
        {layout.terrain.map((t, i) => (
          <g key={i}>
            <polygon points={pts(t.poly)} fill="#d4d8dd" stroke="#3a4250" strokeWidth={0.14} />
            {(boxes[i]?.walls ?? t.walls).filter((w) => !onBoxEdge(boxes[i]?.box, w)).map((w, k) => (
              <line key={k} x1={w[0]} y1={w[1]} x2={w[2]} y2={w[3]} stroke="#15803d" strokeWidth={0.42} strokeLinecap="round" />
            ))}
            {boxes[i]?.box && <Block box={boxes[i].box!} sw={0.2} />}
            {(boxes[i]?.obstacles ?? t.obstacles).map((w, k) => (
              <line key={`o${k}`} x1={w[0]} y1={w[1]} x2={w[2]} y2={w[3]} stroke="#d97706" strokeWidth={0.36} strokeLinecap="round" />
            ))}
            {!t.walls.length && !t.obstacles.length && !boxes[i]?.box && stripBarricade(t.poly).map((w, k) => (
              <line key={`b${k}`} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} stroke="#d97706" strokeWidth={0.36} strokeLinecap="round" />
            ))}
          </g>
        ))}
        {layout.objectives.map((o, i) => (
          <circle
            key={i}
            cx={o.x}
            cy={o.y}
            r={1.15}
            fill="#ffffff"
            stroke={o.owner === 'attacker' ? '#8f1a1d' : o.owner === 'defender' ? '#1b4971' : o.type === 'central' ? '#1e293b' : '#0e7490'}
            strokeWidth={0.4}
          />
        ))}
        <rect width="44" height="60" fill="none" stroke="#111" strokeWidth={0.35} />
      </svg>
    );
  }

  // =========================================================================
  // TOURNAMENT COMPANION INSPECT & MEASUREMENT MODE (Official WTC / GW Style)
  // =========================================================================
  const dep = layout.deployment;

  // Bounding boxes of all terrain pieces
  const terrainBoxes = layout.terrain.map((t, idx) => ({
    idx,
    terrain: t,
    bb: getBoundingBox(t.poly),
  }));

  // ViewBox with padding around table to allow depth callout lines
  const m = showMeasurements;
  // the swords / shield sit in the middle of their own zone (zones run along any edge)
  const mid = (poly: number[][]) => [poly.reduce((a, q) => a + q[0], 0) / poly.length, poly.reduce((a, q) => a + q[1], 0) / poly.length];
  const [ax, ay] = mid(layout.zones.attacker);
  const [dx0, dy0] = mid(layout.zones.defender);
  const vbX = m ? -6 : -0.4;
  const vbY = m ? -4.5 : -0.4;
  const vbW = m ? 56 : 44.8;
  const vbH = m ? 70 : 60.8;

  return (
    <svg
      viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
      width={width}
      height={(width * vbH) / vbW}
      className="layout-preview tournament-mode"
      aria-label={m ? `Official Layout ${layout.number} with Physical Tape Measurements` : `Layout ${layout.number}`}
      style={{ filter: 'drop-shadow(0 4px 14px rgba(0,0,0,0.22))' }}
    >
      <defs>
        {/* Subtle 1" Table Grid Pattern */}
        <pattern id="table-grid-1" width="1" height="1" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="1" y2="0" stroke="#d6cfbe" strokeWidth="0.08" />
          <line x1="0" y1="0" x2="0" y2="1" stroke="#d6cfbe" strokeWidth="0.08" />
        </pattern>
        <pattern id="table-grid-5" width="5" height="5" patternUnits="userSpaceOnUse">
          <rect width="5" height="5" fill="url(#table-grid-1)" />
          <line x1="0" y1="0" x2="5" y2="0" stroke="#bfb7a3" strokeWidth="0.16" />
          <line x1="0" y1="0" x2="0" y2="5" stroke="#bfb7a3" strokeWidth="0.16" />
        </pattern>

        {/* Objective marks, flat like the printed cards: home = a flag, expansion = a cross, centre = a ring and a dot */}
        <g id="icon-castle"><path d="M-0.5,-0.95 V0.95 M-0.5,-0.9 H0.8 L0.3,-0.45 L0.8,0 H-0.5" fill="currentColor" stroke="currentColor" strokeWidth="0.22" strokeLinejoin="round" strokeLinecap="round" /></g>
        <g id="icon-skull"><path d="M-0.7,0 H0.7 M0,-0.7 V0.7" fill="none" stroke="currentColor" strokeWidth="0.32" strokeLinecap="round" /></g>
        <g id="icon-eye"><circle cx="0" cy="0" r="0.78" fill="none" stroke="currentColor" strokeWidth="0.22" /><circle cx="0" cy="0" r="0.28" fill="currentColor" /></g>

        {/* Obscuring ruin mark: a small white dot with a dark ring and an eye bar */}
        <g id="icon-obscuring">
          <circle cx="0" cy="0" r="1.1" fill="#ffffff" stroke="#1e293b" strokeWidth="0.2" />
          <path d="M-0.65,0 C-0.4,-0.4 0.4,-0.4 0.65,0 C0.4,0.4 -0.4,0.4 -0.65,0 Z" fill="none" stroke="#1e293b" strokeWidth="0.16" />
          <circle cx="0" cy="0" r="0.18" fill="#1e293b" />
        </g>

        {/* Crossed Swords Watermark (Attacker Zone) */}
        <g id="watermark-swords" opacity="0.11">
          <g transform="rotate(45)">
            <rect x="-0.7" y="-8.5" width="1.4" height="17" rx="0.4" fill="#ffffff" />
            <rect x="-2.6" y="2.2" width="5.2" height="0.85" rx="0.25" fill="#ffffff" />
            <circle cx="0" cy="6.2" r="0.9" fill="#ffffff" />
          </g>
          <g transform="rotate(-45)">
            <rect x="-0.7" y="-8.5" width="1.4" height="17" rx="0.4" fill="#ffffff" />
            <rect x="-2.6" y="2.2" width="5.2" height="0.85" rx="0.25" fill="#ffffff" />
            <circle cx="0" cy="6.2" r="0.9" fill="#ffffff" />
          </g>
        </g>

        {/* Knight Shield Watermark (Defender Zone) */}
        <g id="watermark-shield" opacity="0.11">
          <path d="M-5.5,-7 H5.5 V-0.8 C5.5,5 0,9.5 0,9.5 C0,9.5 -5.5,5 -5.5,-0.8 Z" fill="#ffffff" />
        </g>
      </defs>

      {/* 1. Table Base Surface with 1" Tournament Grid */}
      <rect x="0" y="0" width="44" height="60" fill={TABLE_BG} />
      <rect x="0" y="0" width="44" height="60" fill="url(#table-grid-5)" />

      {/* 2. Attacker Deployment Zone (Crimson Red with Crossed Swords Watermark) */}
      <polygon points={pts(layout.zones.attacker)} fill={ZONE_ATTACKER} stroke="#6b1315" strokeWidth={0.4} />
      <g transform={`translate(${ax}, ${ay})`}>
        <use href="#watermark-swords" />
      </g>

      {/* 3. Defender Deployment Zone (Steel Blue with Shield Watermark) */}
      <polygon points={pts(layout.zones.defender)} fill={ZONE_DEFENDER} stroke="#12334f" strokeWidth={0.4} />
      <g transform={`translate(${dx0}, ${dy0})`}>
        <use href="#watermark-shield" />
      </g>

      {/* 4. Territory Boundary Line */}
      <polygon points={pts(line)} fill="none" stroke="#0f172a" strokeWidth={0.4} strokeDasharray="1.5 1" opacity="0.75" />

      {/* 5. Center Lines & Quadrants */}
      {/* Horizontal Center Line (Y = 30") */}
      <line x1="0" y1="30" x2="44" y2="30" stroke="#1e293b" strokeWidth={0.4} strokeDasharray="1.5 1" opacity="0.65" />
      {/* Vertical Center Line (X = 22") */}
      <line x1="22" y1="0" x2="22" y2="60" stroke="#1e293b" strokeWidth={0.4} strokeDasharray="1.5 1" opacity="0.65" />

      {/* Center Table Crosshair Marker (X=22", Y=30") */}
      <circle cx="22" cy="30" r="0.75" fill="none" stroke="#1e293b" strokeWidth="0.25" opacity="0.8" />
      <line x1="20.5" y1="30" x2="23.5" y2="30" stroke="#1e293b" strokeWidth="0.25" opacity="0.8" />
      <line x1="22" y1="28.5" x2="22" y2="31.5" stroke="#1e293b" strokeWidth="0.25" opacity="0.8" />

      {/* Table Side Edge Division Markers at Y=30" */}
      {/* Left Edge Marker */}
      <g transform="translate(0, 30)">
        <polygon points="0,-1.4 1.8,0 0,1.4" fill="#8f1a1d" />
        <circle cx="0.8" cy="1.6" r="0.8" fill="#1b4971" />
      </g>
      {/* Right Edge Marker */}
      <g transform="translate(44, 30)">
        <polygon points="0,-1.4 -1.8,0 0,1.4" fill="#8f1a1d" />
        <circle cx="-0.8" cy="1.6" r="0.8" fill="#1b4971" />
      </g>

      {/* Search and Destroy 9" Center Exclusion Bubble */}
      {dep === 'search-and-destroy' && (
        <g>
          <circle cx="22" cy="30" r="9" fill="none" stroke="#b22222" strokeWidth={0.4} strokeDasharray="1.5 1" opacity="0.85" />
          <rect x="13.5" y="20.1" width="17" height="2.0" rx="0.5" fill="#8f1a1d" />
          <text x="22" y="21.5" fill="#ffffff" fontSize="1.0" fontWeight="800" textAnchor="middle">
            9" CENTER EXCLUSION
          </text>
        </g>
      )}

      {/* 6. Terrain Pieces & Ruins */}
      {layout.terrain.map((t, i) => {
        const bb = getBoundingBox(t.poly);
        const isMajorRuin = bb.w >= 3.5 || bb.h >= 2.5;

        // Determine Obscuring icon placement at a corner facing toward center line
        const obscuringX = bb.cx < 22 ? bb.minX : bb.maxX;
        const obscuringY = bb.cy < 30 ? bb.maxY : bb.minY;

        return (
          <g key={i}>
            {/* Ruin Baseplate Footprint Polygon */}
            <polygon points={pts(t.poly)} fill="#d4d8dd" stroke="#3a4250" strokeWidth={0.16} />

            {/* Solid Forest Green Ruin Walls (100% WTC/GW style) */}
            {(boxes[i]?.walls ?? t.walls).filter((w) => !onBoxEdge(boxes[i]?.box, w)).map((w, k) => (
              <line
                key={k}
                x1={w[0]}
                y1={w[1]}
                x2={w[2]}
                y2={w[3]}
                stroke="#15803d"
                strokeWidth={0.5}
                strokeLinecap="round"
              />
            ))}

            {boxes[i]?.box && <Block box={boxes[i].box!} sw={0.24} />}

            {/* Orange/Ochre Barricades and Pipes */}
            {(boxes[i]?.obstacles ?? t.obstacles).map((w, k) => (
              <line
                key={`o${k}`}
                x1={w[0]}
                y1={w[1]}
                x2={w[2]}
                y2={w[3]}
                stroke="#d97706"
                strokeWidth={0.42}
                strokeLinecap="round"
              />
            ))}

            {!t.walls.length && !t.obstacles.length && !boxes[i]?.box && stripBarricade(t.poly).map((w, k) => (
              <line
                key={`b${k}`}
                x1={w.a.x}
                y1={w.a.y}
                x2={w.b.x}
                y2={w.b.y}
                stroke="#d97706"
                strokeWidth={0.42}
                strokeLinecap="round"
              />
            ))}

            {/* Obscuring (Line of Sight Blocking) Icon on corner of ruin footprint */}
            {isMajorRuin && (
              <g transform={`translate(${obscuringX}, ${obscuringY})`}>
                <use href="#icon-obscuring" transform="scale(0.7)" />
              </g>
            )}
          </g>
        );
      })}

      {/* 7. Thematic Objective Markers (40mm Bases with Castle, Skull Diamond, and Eye Icons) */}
      {layout.objectives.map((o, i) => {
        const isAttacker = o.owner === 'attacker';
        const isDefender = o.owner === 'defender';
        const isExpansion = o.type === 'expansion';
        const isCentral = o.type === 'central';

        return (
          <g key={i} className="objective-marker">
            {/* ATTACKER HOME OBJECTIVE: Red Circle with White Castle Gate */}
            {isAttacker && (
              <g transform={`translate(${o.x}, ${o.y})`}>
                <circle cx="0" cy="0" r="1.7" fill="#ffffff" stroke="#8f1a1d" strokeWidth={0.3} />
                <circle cx="0" cy="0" r="1.4" fill="#8f1a1d" />
                <g color="#ffffff">
                  <use href="#icon-castle" />
                </g>
              </g>
            )}

            {/* DEFENDER HOME OBJECTIVE: Blue Circle with White Castle Gate */}
            {isDefender && (
              <g transform={`translate(${o.x}, ${o.y})`}>
                <circle cx="0" cy="0" r="1.7" fill="#ffffff" stroke="#1b4971" strokeWidth={0.3} />
                <circle cx="0" cy="0" r="1.4" fill="#1b4971" />
                <g color="#ffffff">
                  <use href="#icon-castle" />
                </g>
              </g>
            )}

            {/* EXPANSION OBJECTIVE: Cyan/Teal Diamond with White Skull */}
            {isExpansion && (
              <g transform={`translate(${o.x}, ${o.y})`}>
                <circle cx="0" cy="0" r="1.6" fill="#0e7490" stroke="#ffffff" strokeWidth={0.3} />
                <g color="#ffffff">
                  <use href="#icon-skull" />
                </g>
              </g>
            )}

            {/* CENTRAL OBJECTIVE: Slate / Teal Disc with Eye or Skull */}
            {isCentral && (
              <g transform={`translate(${o.x}, ${o.y})`}>
                <circle cx="0" cy="0" r="1.6" fill="#334155" stroke="#ffffff" strokeWidth={0.3} />
                <g color="#ffffff">
                  <use href="#icon-eye" />
                </g>
              </g>
            )}

          </g>
        );
      })}

      {/* 8. Table Outer Frame & Edge Ticks */}
      <rect x="0" y="0" width="44" height="60" fill="none" stroke="#0f172a" strokeWidth={0.7} />
      {m && [0, 10, 20, 22, 30, 40, 44].map((x) => (
        <g key={`tt${x}`}>
          <line x1={x} y1="0" x2={x} y2="-0.6" stroke="#0f172a" strokeWidth={0.3} />
          <line x1={x} y1="60" x2={x} y2="60.6" stroke="#0f172a" strokeWidth={0.3} />
        </g>
      ))}
      {m && [0, 10, 20, 30, 40, 50, 60].map((y) => (
        <g key={`ty${y}`}>
          <line x1="0" y1={y} x2="-0.6" y2={y} stroke="#0f172a" strokeWidth={0.3} />
          <line x1="44" y1={y} x2="44.6" y2={y} stroke="#0f172a" strokeWidth={0.3} />
        </g>
      ))}

      {/* 9. Measurements: the gap between neighbouring areas and the deployment depths on the table edges (owner, 14 Dec 2026: no distance from the table edge to an area) */}
      {/* each area from the nearest side edge and the nearest end edge */}
      {m && terrainBoxes.filter(({ bb }) => bb.w >= 3 || bb.h >= 3).flatMap(({ idx, bb }) => {
        const toLeft = bb.minX <= 44 - bb.maxX;
        const toTop = bb.minY <= 60 - bb.maxY;
        // the line ends on the footprint's own nearest corner, so the number is the real distance to the shape
        const poly = terrainBoxes[idx].terrain.poly;
        const vx0 = poly.reduce((m, q) => ((toLeft ? q[0] < m[0] : q[0] > m[0]) ? q : m), poly[0]);
        const vy0 = poly.reduce((m, q) => ((toTop ? q[1] < m[1] : q[1] > m[1]) ? q : m), poly[0]);
        const dx = toLeft ? vx0[0] : 44 - vx0[0];
        const dy = toTop ? vy0[1] : 60 - vy0[1];
        const hy = vx0[1];
        const vx = vy0[0];
        const others = terrainBoxes.filter((o) => o.idx !== idx).map((o) => o.terrain.poly);
        const clear = (x1: number, y1: number, x2: number, y2: number) => !others.some((o) => segHitsPoly(x1, y1, x2, y2, o));
        const hx1 = toLeft ? 0 : vx0[0], hx2 = toLeft ? vx0[0] : 44;
        const vy1 = toTop ? 0 : vy0[1], vy2 = toTop ? vy0[1] : 60;
        return [
          dx >= 2 && clear(hx1, hy, hx2, hy) && <DimensionLine key={`h${idx}`} x1={hx1} y1={hy} x2={hx2} y2={hy} label={fmtNum(dx)} textSide="top" tickLen={0.7} sw={0.18} fs={0.95} color="#fbbf24" />,
          dy >= 2 && clear(vx, vy1, vx, vy2) && <DimensionLine key={`v${idx}`} x1={vx} y1={vy1} x2={vx} y2={vy2} label={fmtNum(dy)} textSide="right" tickLen={0.7} sw={0.18} fs={0.95} color="#fbbf24" />,
        ];
      })}
      {/* the gap between each terrain area and the one nearest to it (owner, 14 Dec 2026), one thin line each */}
      {m && (() => {
        const polys = layout.terrain.map((t) => t.poly);
        const seen = new Set<string>();
        return polys.flatMap((P, i) => {
          if (P.length < 3) return [];
          let best: { j: number; g: ReturnType<typeof gapBetween> } | undefined;
          for (let j = 0; j < polys.length; j++) { if (j === i || polys[j].length < 3) continue; const g = gapBetween(P, polys[j]); if (g.d >= 1.5 && (!best || g.d < best.g.d)) best = { j, g }; }
          const key = best ? [i, best.j].sort().join('-') : '';
          if (!best || best.g.d > 12 || seen.has(key)) return [];
          seen.add(key);
          const { a, b, d } = best.g;
          const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
          return [(
            <g key={`gap${i}`} className="dim-line gap-line">
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#fbbf24" strokeWidth={0.16} />
              <circle cx={a[0]} cy={a[1]} r={0.28} fill="#fbbf24" /><circle cx={b[0]} cy={b[1]} r={0.28} fill="#fbbf24" />
              <text x={mx} y={my - 0.5} fill="#fbbf24" fontSize={0.95} fontWeight={800} fontFamily="Oswald, sans-serif" textAnchor="middle" style={{ paintOrder: 'stroke fill', stroke: '#000', strokeWidth: '0.3px', strokeLinejoin: 'round' }}>{fmtNum(d)}</text>
            </g>
          )];
        });
      })()}
      {/* deployment depths, from the zones themselves: across the table edges the zone starts from */}
      {m && (['attacker', 'defender'] as const).flatMap((who) => {
        const edge = who === 'attacker' ? layout.attackerEdge : layout.defenderEdge;
        const poly = layout.zones[who];
        if (edge === 'top' || edge === 'bottom') {
          return ([[0, -1.8, 'left'], [44, 45.8, 'right']] as const).map(([x, lx, side]) => {
            const d = zoneDepthAt(poly, x, edge === 'top' ? 0 : 60, 60);
            const y0 = edge === 'top' ? 0 : 60 - d;
            return d >= 0.5 && <DimensionLine key={`${who}${side}`} x1={lx} y1={y0} x2={lx} y2={y0 + d} label={fmtDim(d)} textSide={side} />;
          });
        }
        const tp = poly.map(([x, y]) => [y, x]);
        return ([[0, -1.8, 'top'], [60, 61.8, 'bottom']] as const).map(([y, ly, side]) => {
          const d = zoneDepthAt(tp, y, edge === 'left' ? 0 : 44, 44);
          const x0 = edge === 'left' ? 0 : 44 - d;
          return d >= 0.5 && <DimensionLine key={`${who}${side}`} x1={x0} y1={ly} x2={x0 + d} y2={ly} label={fmtDim(d)} textSide={side} />;
        });
      })}
    </svg>
  );
}
