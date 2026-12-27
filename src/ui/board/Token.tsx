// One model on the table: its base with a rim in the army's colour, and its picture. What is said of its unit stands in Labels.tsx.
import { memo } from 'react';

export interface Base { x: number; y: number; r: number; hw?: number; hl?: number; rot?: number; hull?: boolean }

/** A base as it is drawn, `grow` inches larger all round: a circle, an oval, or a hull with round corners. */
export function BaseShape({ b, grow = 0, ...rest }: { b: Base; grow?: number } & Omit<React.SVGProps<SVGElement>, 'ref'>) {
  const more = rest as Record<string, unknown>;
  if (!b.hl) return <circle cx={b.x} cy={b.y} r={b.r + grow} {...more} />;
  const w = (b.hw ?? b.r) + grow, len = b.hl + w, turn = `rotate(${((b.rot ?? 0) * 180) / Math.PI} ${b.x} ${b.y})`;
  return b.hull ? <rect x={b.x - len} y={b.y - w} width={len * 2} height={w * 2} rx={w * 0.45} transform={turn} {...more} /> : <ellipse cx={b.x} cy={b.y} rx={len} ry={w} transform={turn} {...more} />;
}

/** Everything a token shows, as plain values: it is drawn again only when one of them changes. */
export interface TokenProps extends Base {
  unitId: string;
  modelId: string;
  rim: string;
  face?: string;
  kind: string;
  crown: boolean;
  bad?: boolean;
  /** out of reach of what is being done now */
  dim?: boolean;
  /** its unit is on the move: it can be dragged */
  held?: boolean;
  dx?: number;
  dy?: number;
  fading?: number;
  onDown: (e: React.PointerEvent, unitId: string, modelId: string) => void;
}

export const Token = memo(function Token({ unitId, modelId, rim, face, kind, crown, bad, dim, held, dx, dy, fading, onDown, ...b }: TokenProps) {
  const w = b.hl ? (b.hw ?? b.r) : b.r;
  return (
    <g data-unit={unitId} className={held ? 'token held' : 'token'} onPointerDown={(e) => onDown(e, unitId, modelId)} transform={dx || dy ? `translate(${dx ?? 0} ${dy ?? 0})` : undefined} opacity={fading ?? (dim ? 0.4 : undefined)}>
      {/* the finger's share: at least about 24 px across on a phone; tighter on the move, so that the neighbours can be taken too */}
      <BaseShape b={b} grow={held ? Math.max(0, 0.35 - b.r) + 0.35 : Math.max(0.55, 1.15 - w)} fill="transparent" />
      <BaseShape b={b} className={bad ? 'base bad' : 'base'} stroke={bad ? undefined : rim} />
      {face
        ? <image href={face} x={b.x - w * 0.9} y={b.y - w * 0.9} width={w * 1.8} height={w * 1.8} clipPath="url(#clip-round)" preserveAspectRatio="xMidYMid slice" pointerEvents="none" />
        : <use href={`#tok-${kind}`} x={b.x - w * 0.82} y={b.y - w * 0.82} width={w * 1.64} height={w * 1.64} pointerEvents="none" />}
      {crown && <use href="#tok-crown" x={b.x - b.r * 0.55} y={b.y - b.r * 1.35} width={b.r * 1.1} height={b.r * 0.66} pointerEvents="none" />}
    </g>
  );
});
