import { getShowObjAreas, getShowZones, getStoredMat, type MapMat } from './theme';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RULES, MISSIONS, TEST_RANGE_ID, deploymentById, primaryById } from '../engine/config';
import { baseDist, bodyTouchesPoly, dist, pointInPoly, polyCentroid } from '../engine/geometry';
import { alive, onBoard, other } from '../engine/state';
import { flowAreas, inFlow, hasFlowOfMagic } from '../factions/flow';
import { isDaemonsArmy, isDaemonUnit, isUnderShadowOfChaos } from '../factions/daemons';
import { zonePoly } from '../engine/missions';
import { controlLevels, markRuleLabel, objectivePolys, scaledPoly } from '../engine/game';
import { unitFlags } from '../rules-engine/effects';
import { getUnitLoneOpRange, isHidden, isInfantryBeastLoneOpActive, modelVisible, unitIsInfantryLike } from '../engine/visibility';
import { modelToken } from './Tokens';
import { getModelPortrait, IMAGE_BASE, usePortraitsVersion } from './portraits';

import { Icon, SvgIcon } from './Icon';
import { FX_MS, FxLayer, type ActiveFx } from './BattleFx';
import { getPlayerFactionTheme, getUnitFactionTheme } from './factionColors';
import type { SecondaryGoal } from '../engine/secondaries';
import type { FxEvent, GameState, ModelState, ObjectiveState, PlayerId, Pt, TerrainPiece, UnitState } from '../engine/types';
import { play, type Sfx } from './sfx';

export type Paths = Map<string, Pt[]>;

export interface Ring { c: Pt; r: number; color: string; dash?: boolean }

export function placementRings(s: GameState, enemyUnits: UnitState[], keep: number, includeOmniScramblers: boolean): Ring[] {
  return enemyUnits.flatMap((u) => {
    const range = Math.max(keep, includeOmniScramblers ? unitFlags(s, u).omniScrambler : 0);
    return alive(u).map((m) => ({ c: m, r: m.r + range, color: 'rgba(239,68,68,0.55)', dash: true }));
  });
}

export interface BoardProps {
  s: GameState;
  viewer: PlayerId;
  selected?: string | null;
  /** Focus / center camera on this unit */
  focusUnit?: string | null;
  /** units a list row just pointed at (tapped or hovered): a bright ring and the name on the map, the camera moves to them when they are off screen. An unit in a transport shows its transport */
  spot?: string[];
  /** the row was pressed or focused (not only hovered): the camera comes to the spot units */
  spotLook?: boolean;
  /** unit IDs eligible to move this phase: highlighted so the player sees who can move */
  movable?: string[];
  draftUnit?: string | null;
  draft?: Paths | null;
  /** numbers shared with a unit-selection list, to identify units with duplicate names */
  /** draw an inset guide this many inches from the battlefield edge */
  edgeGuide?: number;
  /** show the keep-out distance around a deployment zone while placing a unit */
  zoneGuide?: { poly: Pt[]; distance: number };
  maxFor?: (modelId: string) => number;
  /** the legal route for a model dragged along [start, wanted end]: around walls it can't cross, stopping where it can't go on */
  walk?: (modelId: string, path: Pt[]) => Pt[];
  /** players whose moves are replayed as an animation */
  animateMoves?: PlayerId[];
  bad?: string[];
  errors?: string[];
  targets?: string[];
  marked?: string[];
  picked?: string[];
  rings?: Ring[];
  /** objectives that can be picked now, numbered as the panel names them (a tap on the board picks the nearest) */
  asks?: { ids: string[]; on: string[] };
  zones?: boolean;
  badges?: Record<string, string[]>;
  /** temporary buffs / debuffs on a unit ("+1 Hit", "−2\" M"): green good, red bad, under the unit */
  buffTags?: Record<string, [string, boolean][]>;
  /** Ork units riled up (WAAAGH! …): green flames on their models */
  riled?: string[];
  losLines?: { a: Pt; b: Pt; cover: boolean }[];
  /** [attacking or casting unit, the enemy it picked]: an arrow from one to the other */
  aims?: [string, string][];
  onTapUnit?: (unitId: string, modelId: string) => void;
  measure?: { a?: Pt; b?: Pt; label?: string; los?: boolean; why?: string };
  /** what the viewer's secondary mission cards want on the table (drawn in gold) */
  goals?: SecondaryGoal[];
  /** shooting: models of the firing unit that cannot see the chosen target (they don't shoot it) */
  noLos?: string[];
  onTapBoard?: (p: Pt) => void;
  onDraft?: (p: Paths) => void;
  /** a drag of the draft finished (the screen settles models into legal spots) */
  onDragEnd?: (p: Paths) => void;
  /** cards laid on the table beside the battlefield, next to each army's deployment zone (army-wide buffs) */
  side?: { p: PlayerId; at: 'left' | 'right' | 'top' | 'bottom'; cards: React.ReactNode[] }[];
  /** quick floating contextual action menu above selected unit */
  onMoveDeathstrikeMarker?: (unitId: string, pt: Pt) => void;
  onTapDeathstrikeMarker?: (unitId: string) => void;
}

/** Width of the table beside the battlefield that holds the side cards, in inches; card text is laid out at PX px per inch. */
const SIDE = 13, PX = 20;

export interface ObjectiveDetachmentEffect {
  id: string;
  radius: number; // in inches
  color: string;
  fill: string;
  badgeBg: string;
  badgeBorder: string;
  title: string;
  desc: string;
}

export function getObjectiveEffects(s: GameState, o: ObjectiveState): ObjectiveDetachmentEffect[] {
  const effects: ObjectiveDetachmentEffect[] = [];
  const ctrl = o.controller;

  // 1. Chaos Daemons - Shadow of Chaos (6" aura)
  const isCorrupted = o.corrupted !== null && o.corrupted !== undefined;
  const isListedCorrupted = (s.players[0]?.corruptedObjectives ?? []).includes(o.id) || (s.players[1]?.corruptedObjectives ?? []).includes(o.id);
  const isDaemonCtrl = ctrl !== null && (s.players[ctrl]?.factionId === 'CD' || (s.players[ctrl]?.detachments ?? []).some((d) => [
    'Daemonic Incursion', 'Legion of Excess', 'Scintillating Legion', 'Blood Legion',
    'Plague Legion', 'Shadow Legion', 'Cavalcade of Chaos', 'Lords of the Warp', 'Warptide',
  ].includes(d.name)));

  if (isCorrupted || isListedCorrupted || isDaemonCtrl) {
    effects.push({
      id: 'shadow-of-chaos',
      radius: 6.0,
      color: '#c084fc',
      fill: 'url(#warp-shadow)',
      badgeBg: 'rgba(76, 29, 149, 0.92)',
      badgeBorder: '#a855f7',
      title: 'SHADOW OF CHAOS (6")',
      desc: 'Deep Strike 6", +1 Ld (Enemy -1 Ld)',
    });
  }

  // 2. Grey Knights - Warpbane Task Force (Hallowed Ground - 3" zone)
  if (ctrl !== null && (s.players[ctrl]?.detachments ?? []).some((d) => d.name === 'Warpbane Task Force')) {
    effects.push({
      id: 'hallowed-ground',
      radius: 3.0,
      color: '#38bdf8',
      fill: 'url(#hallowed-ground)',
      badgeBg: 'rgba(12, 74, 110, 0.92)',
      badgeBorder: '#0284c7',
      title: 'HALLOWED GROUND (3")',
      desc: 'Grey Knights: +1 to Hit, 4+ Invulnerable Save',
    });
  }

  // 3. Necrons - Canoptek Court (Power Matrix - 6" aura)
  if (ctrl !== null && (s.players[ctrl]?.detachments ?? []).some((d) => d.name === 'Canoptek Court')) {
    effects.push({
      id: 'power-matrix',
      radius: 6.0,
      color: '#4ade80',
      fill: 'url(#power-matrix)',
      badgeBg: 'rgba(20, 83, 45, 0.92)',
      badgeBorder: '#16a34a',
      title: 'POWER MATRIX (6")',
      desc: 'Cryptek & Canoptek: Re-roll All Hits',
    });
  }

  // 4. Leagues of Votann - Fortified Position (3" zone)
  if (ctrl !== null && s.players[ctrl]?.factionId === 'LOV') {
    effects.push({
      id: 'fortified-position',
      radius: 3.0,
      color: '#fbbf24',
      fill: 'url(#fortified-ground)',
      badgeBg: 'rgba(120, 53, 15, 0.92)',
      badgeBorder: '#d97706',
      title: 'FORTIFIED POSITION (3")',
      desc: 'Votann: +1 to Hit Attacking from here',
    });
  }

  // 5. Dark Angels - Vowed Objective (3" zone)
  const isVowed = (s.players[0]?.vowed ?? []).includes(o.id) || (s.players[1]?.vowed ?? []).includes(o.id);
  if (isVowed) {
    effects.push({
      id: 'vowed-objective',
      radius: 3.0,
      color: '#fde047',
      fill: 'rgba(250, 204, 21, 0.16)',
      badgeBg: 'rgba(113, 63, 18, 0.92)',
      badgeBorder: '#ca8a04',
      title: 'VOWED OBJECTIVE (3")',
      desc: 'Inner Circle: +1 to Wound vs enemy on it',
    });
  }

  // 6. Death Guard - Blighted Objective (3" zone)
  const isBlighted = s.players.some((p) => (p.blight ?? []).some((b) => b.objId === o.id));
  if (isBlighted) {
    effects.push({
      id: 'blighted-objective',
      radius: 3.0,
      color: '#a3e635',
      fill: 'rgba(132, 204, 22, 0.16)',
      badgeBg: 'rgba(54, 83, 20, 0.92)',
      badgeBorder: '#65a30d',
      title: 'BLIGHTED OBJECTIVE (3")',
      desc: 'Enemies in range become Afflicted (-1 T)',
    });
  }

  // 7. Sticky Objective (Secured - 3" zone)
  if (o.secured !== null && o.secured !== undefined && o.controller === o.secured) {
    effects.push({
      id: 'secured-sticky',
      radius: 3.0,
      color: '#34d399',
      fill: 'url(#secured-ground)',
      badgeBg: 'rgba(6, 78, 59, 0.92)',
      badgeBorder: '#059669',
      title: 'SECURED (STICKY)',
      desc: 'Controlled even if vacated until enemy takes it',
    });
  }

  // 8. Warded Objective (6" aura)
  if (o.warded !== null && o.warded !== undefined) {
    effects.push({
      id: 'warded-zone',
      radius: 6.0,
      color: '#60a5fa',
      fill: 'rgba(37, 99, 235, 0.16)',
      badgeBg: 'rgba(30, 58, 138, 0.92)',
      badgeBorder: '#2563eb',
      title: 'WARDED (6")',
      desc: 'Enemy Daemons cannot Deep Strike within 6"',
    });
  }

  // 9. Mutated / Snared (3" hazard)
  if (o.mutated != null || o.snared != null) {
    effects.push({
      id: 'trapped-hazard',
      radius: 3.0,
      color: '#f87171',
      fill: 'url(#trapped-ground)',
      badgeBg: 'rgba(127, 29, 29, 0.92)',
      badgeBorder: '#dc2626',
      title: o.snared != null ? 'MORTIS SNARE (3")' : 'MUTATED LANDSCAPE (3")',
      desc: 'Enemy moving here takes D3 Mortal Wounds',
    });
  }

  return effects;
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function alongPath(p: Pt[], f: number): Pt {
  const total = pathLen(p);
  if (total < 1e-6) return p[p.length - 1];
  let want = total * f;
  for (let i = 1; i < p.length; i++) {
    const d = dist(p[i - 1], p[i]);
    if (want <= d) { const k = d ? want / d : 0; return { x: p[i - 1].x + (p[i].x - p[i - 1].x) * k, y: p[i - 1].y + (p[i].y - p[i - 1].y) * k }; }
    want -= d;
  }
  return p[p.length - 1];
}

function pathLen(p: Pt[]) { let d = 0; for (let i = 1; i < p.length; i++) d += dist(p[i - 1], p[i]); return d; }

interface DragState {
  pointerId: number;
  start: Pt;
  models: string[];
  base: Paths; // paths at drag start (with new waypoint appended)
  moved: boolean;
  unitId: string;
  modelId: string;
  solo?: boolean; // single picked model: re-aim its move from where it started
  grab?: Pt; // that model's position when the drag began
  last?: Paths; // the draft as last sent
}

/** A model's base drawn to its real shape: round, oval, or a vehicle hull (rounded rectangle), turned to its facing;
 *  `grow` draws it that much bigger all round (selection rings, Engagement Range). */
function BaseShape({ m, p, grow = 0, ...rest }: { m: ModelState; p: Pt; grow?: number } & React.SVGProps<SVGElement>) {
  const attrs = rest as Record<string, unknown>;
  if (!m.hl) return <circle cx={p.x} cy={p.y} r={m.r + grow} {...attrs} />;
  const hw = (m.hw ?? m.r) + grow, len = m.hl + hw, deg = ((m.rot ?? 0) * 180) / Math.PI;
  const t = `rotate(${deg} ${p.x} ${p.y})`;
  return m.hull
    ? <rect x={p.x - len} y={p.y - hw} width={len * 2} height={hw * 2} rx={hw * 0.45} transform={t} {...attrs} />
    : <ellipse cx={p.x} cy={p.y} rx={len} ry={hw} transform={t} {...attrs} />;
}

interface ModelTokenProps {
  u: UnitState;
  m: ModelState;
  p: Pt;
  squadNum?: number | null;
  isDraft: boolean;
  isSel: boolean;
  isTarget: boolean;
  isPicked: boolean;
  isMovable: boolean;
  isSolo: boolean;
  isUntargetable: boolean;
  isModelHidden: boolean;
  bad: boolean;
  col: string;
  uTheme: { primary: string; secondary: string; glow: string };
  /** colour of the side that is picking (its rings and arrow match), and of the side whose arrow is on this unit */
  pickCol: string;
  aim?: string;
  acting: boolean;
  unitInFlow: boolean;
  unitInShadow: boolean;
  hasStealth: boolean;
  hasLoneOp: boolean;
  loRange: number | null;
  isInfBeastOp: boolean;
  riled: boolean;
  isNoLos?: boolean;
  flinch?: Pt;
  wounds: number;
  low: boolean;
  fading?: number;
  onPointerDown: (e: React.PointerEvent, unitId: string, modelId: string) => void;
}

function getModelErrorLabel(m: ModelState, errors?: string[]): string {
  if (!errors || !errors.length) return 'Illegal Position';
  const err = errors.find((e) => e.startsWith(m.name) || e.includes(m.name)) || errors[0];
  if (err.includes('ends on a wall') || err.includes('cannot move through a terrain wall')) return 'Ends on wall';
  if (err.includes('overlaps another model')) return 'Overlaps model';
  if (err.includes('must stay engaged')) return 'Must stay engaged';
  if (err.includes('is in base contact')) return 'In base contact';
  if (err.includes('off the battlefield')) return 'Off board';
  if (err.includes('Must end engaged')) return 'Must engage';
  if (err.includes('Engagement Range')) return 'Engagement Range';
  return 'Illegal Position';
}

const ModelToken = memo(function ModelToken({
  u,
  m,
  p,
  squadNum,
  isDraft,
  isSel,
  isTarget,
  isPicked,
  isMovable,
  isSolo,
  isUntargetable,
  isModelHidden,
  bad,
  col,
  uTheme,
  pickCol,
  aim,
  acting,
  unitInFlow,
  unitInShadow,
  hasStealth,
  hasLoneOp,
  loRange,
  isInfBeastOp,
  riled,
  isNoLos,
  flinch,
  wounds,
  low,
  fading,
  onPointerDown,
}: ModelTokenProps) {
  const pr = m.hl ? (m.hw ?? m.r) : m.r;
  return (
    <g
      data-unit={u.id}
      onPointerDown={(e) => onPointerDown(e, u.id, m.id)}
      style={{
        cursor: isDraft ? 'grab' : 'pointer',
        ...(isNoLos
          ? { opacity: 0.5, filter: 'grayscale(60%)' }
          : isModelHidden
          ? { opacity: 0.8, filter: 'grayscale(55%)' }
          : isUntargetable
            ? { opacity: 0.45, filter: 'grayscale(100%)' }
            : {}),
      }}
      transform={flinch ? `translate(${flinch.x.toFixed(3)} ${flinch.y.toFixed(3)})` : undefined}
      opacity={fading !== undefined ? fading : 1}
    >
      {/* the tap area: at least about 24 px across on a phone (WCAG 2.2 target size), about 1.15 in of table radius; a model being dragged keeps the tight one so its neighbours stay grabbable */}
      <BaseShape m={m} p={p} grow={isDraft ? Math.max(0, 0.35 - m.r) + 0.35 : Math.max(0.55, 1.15 - pr)} fill="transparent" />
      {acting && <BaseShape m={m} p={p} grow={0.3} fill="none" stroke={col} strokeWidth={0.12} opacity={0.75} className="fx-glow" pointerEvents="none" />}
      {(isSel || isPicked) && !isDraft && (
        <>
          <BaseShape m={m} p={p} grow={0.32} fill="none" stroke={aim ?? uTheme.glow} strokeWidth={0.1} opacity={0.6} className="faction-aura-glow" pointerEvents="none" />
          <BaseShape m={m} p={p} grow={0.26} fill="none" stroke={aim ?? (isSel ? uTheme.primary : uTheme.secondary)} strokeWidth={0.09} className="sel-ring" pointerEvents="none" />
        </>
      )}
      {isNoLos && !isDraft && (
        <BaseShape m={m} p={p} grow={0.24} fill="none" stroke="#ef4444" strokeWidth={0.09} strokeDasharray="0.22 0.14" opacity={0.9} pointerEvents="none" />
      )}
      {isModelHidden && !isSel && !isPicked && !isDraft && (
        <BaseShape m={m} p={p} grow={0.24} fill="none" stroke="#94a3b8" strokeWidth={0.12} strokeDasharray="0.28 0.16" opacity={0.85} pointerEvents="none" />
      )}
      {isMovable && !isSel && !isDraft && !isPicked && (
        <>
          {/* a dark underlay: the thin coloured ring alone is under 3:1 on light terrain */}
          <BaseShape m={m} p={p} grow={0.24} fill="none" stroke="#0b1220" strokeWidth={0.17} opacity={0.6} pointerEvents="none" />
          <BaseShape m={m} p={p} grow={0.24} fill="none" stroke={uTheme.secondary} strokeWidth={0.08} strokeDasharray="0.32 0.18" className="movable-ring" pointerEvents="none" />
        </>
      )}
      {isTarget && !isPicked && !isSel && <BaseShape m={m} p={p} grow={0.28} fill="none" stroke={pickCol} strokeWidth={0.07} strokeDasharray="0.3 0.2" pointerEvents="none" />}
      {isSolo && <BaseShape m={m} p={p} grow={0.3} fill="none" stroke="#fff" strokeWidth={0.08} strokeDasharray="0.25 0.15" pointerEvents="none" />}
      {unitInFlow && <BaseShape m={m} p={p} grow={0.34} fill="none" stroke="#22d3ee" strokeWidth={0.16} strokeDasharray="0.45 0.22" opacity={0.9} className="flow-magic-aura" pointerEvents="none" />}
      {unitInShadow && <BaseShape m={m} p={p} grow={0.34} fill="none" stroke="#c084fc" strokeWidth={0.16} strokeDasharray="0.45 0.22" opacity={0.9} className="shadow-chaos-aura" pointerEvents="none" />}
      {hasStealth && <BaseShape m={m} p={p} grow={0.3} fill="none" stroke="#38bdf8" strokeWidth={0.14} strokeDasharray="0.22 0.14" opacity={0.88} className="stealth-aura" pointerEvents="none" />}
      {hasLoneOp && <BaseShape m={m} p={p} grow={0.38} fill="none" stroke="#fbbf24" strokeWidth={0.12} strokeDasharray="0.35 0.15" opacity={0.9} className="lone-op-aura" pointerEvents="none" />}
      {hasLoneOp && (isSel || isTarget || isPicked) && (
        <circle cx={p.x} cy={p.y} r={loRange ?? 12} fill="rgba(251, 191, 36, 0.02)" stroke="#fbbf24" strokeWidth={0.08} strokeDasharray="0.6 0.3" opacity={0.65} pointerEvents="none" />
      )}
      {riled && (
        <g pointerEvents="none">
          <path className="ork-flame" d={`M ${p.x - m.r * 0.95} ${p.y} Q ${p.x - m.r * 1.25} ${p.y - m.r * 1.2} ${p.x - m.r * 0.45} ${p.y - m.r * 1.95} Q ${p.x - m.r * 0.35} ${p.y - m.r * 1.3} ${p.x} ${p.y - m.r * 2.5} Q ${p.x + m.r * 0.3} ${p.y - m.r * 1.35} ${p.x + m.r * 0.5} ${p.y - m.r * 1.95} Q ${p.x + m.r * 1.25} ${p.y - m.r * 1.2} ${p.x + m.r * 0.95} ${p.y} Z`} fill="url(#ork-flame)" />
          <BaseShape m={m} p={p} grow={0.12} fill="none" stroke="#4ade80" strokeWidth={0.16} opacity={0.85} className="fx-glow" />
        </g>
      )}
      <BaseShape
        m={m} p={p}
        fill={bad ? '#7f1d1d' : '#ffffff'}
        fillOpacity={1}
        stroke={bad ? '#fca5a5' : isSel || isDraft ? uTheme.primary : isPicked ? aim ?? uTheme.secondary : isTarget ? pickCol : col}
        strokeWidth={isSel || isDraft || isTarget || isPicked || bad ? 0.12 : 0.1}
        strokeDasharray={u.battleShocked ? '0.25 0.15' : undefined}
      />
      {getModelPortrait(m)
        ? <image href={getModelPortrait(m)} x={p.x - pr * 0.9} y={p.y - pr * 0.9} width={pr * 1.8} height={pr * 1.8} clipPath="url(#clip-round)" preserveAspectRatio="xMidYMid slice" pointerEvents="none" />
        : <use href={`#tok-${modelToken(m)}`} x={p.x - pr * 0.82} y={p.y - pr * 0.82} width={pr * 1.64} height={pr * 1.64} pointerEvents="none" />}
      {m.isCharacter && <use href="#tok-crown" x={p.x - m.r * 0.55} y={p.y - m.r * 1.35} width={m.r * 1.1} height={m.r * 0.66} pointerEvents="none" />}
      {squadNum && (m.id === u.models[0]?.id || m.isCharacter) && (() => {
        const badges: { text: string; bg: string; w: number }[] = [{ text: `#${squadNum}`, bg: '#334155', w: 0.65 }];
        let runningX = 0;
        const totalW = badges.reduce((acc, b) => acc + b.w + 0.08, 0) - 0.08;
        return (
          <g pointerEvents="none" transform={`translate(${p.x - totalW / 2} ${p.y - m.r * 1.15})`}>
            {badges.map((b, bi) => {
              const xPos = runningX;
              runningX += b.w + 0.08;
              return (
                <g key={bi} transform={`translate(${xPos} 0)`}>
                  <rect x={0} y={-0.3} width={b.w} height={0.42} rx={0.21} fill={b.bg} stroke="#ffffff" strokeWidth={0.04} />
                  <text x={b.w / 2} y={-0.02} fontSize={0.21} textAnchor="middle" fill="#ffffff" fontWeight={900}>{b.text}</text>
                </g>
              );
            })}
          </g>
        );
      })()}
      {((m.profile.W > 1 && wounds < m.profile.W) || (m.dead && wounds > 0)) && (() => {
        const fsz = Math.max(0.48, Math.min(0.85, m.r * 0.55));
        const by = p.y + m.r * 0.98;
        return (
          <g pointerEvents="none">
            <rect x={p.x - fsz * 0.62} y={by - fsz * 0.72} width={fsz * 1.24} height={fsz * 0.98} rx={fsz * 0.3} fill="rgba(0,0,0,0.78)" stroke={low ? '#f87171' : '#fde68a'} strokeWidth={0.06} />
            <text x={p.x} y={by + fsz * 0.1} fontSize={fsz} textAnchor="middle" fill={low ? '#fca5a5' : '#fff7d6'} stroke="#000" strokeWidth={fsz * 0.22} paintOrder="stroke" fontWeight={900}>{wounds}</text>
          </g>
        );
      })()}
      {hasLoneOp && (
        <g pointerEvents="none" transform={`translate(${p.x + m.r * 0.78} ${p.y + m.r * 0.78})`} className="fx-glow">
          {isInfBeastOp ? (
            <>
              <rect x={-0.8} y={-0.22} width={1.6} height={0.44} rx={0.22} fill="#1e293b" stroke="#64748b" strokeWidth={0.06} />
              <text y={0.09} fontSize={0.2} textAnchor="middle" fill="#e2e8f0" fontWeight={900} letterSpacing={0.02}>
                HIDDEN 15"
              </text>
            </>
          ) : (
            <>
              <circle r={0.36} fill="#0f172a" stroke="#f59e0b" strokeWidth={0.08} />
              <text y={0.11} fontSize={0.26} textAnchor="middle" fill="#fbbf24" fontWeight={900}>
                {loRange ? `${loRange}"` : '12"'}
              </text>
            </>
          )}
        </g>
      )}
      {isNoLos && (
        <g pointerEvents="none" transform={`translate(${p.x + m.r * 0.78} ${p.y + m.r * 0.78})`} className="fx-glow">
          <rect x={-0.85} y={-0.24} width={1.7} height={0.48} rx={0.24} fill="rgba(15, 23, 42, 0.92)" stroke="#ef4444" strokeWidth={0.08} />
          <text y={0.1} fontSize={0.20} textAnchor="middle" fill="#fca5a5" fontWeight={900} letterSpacing={0.03}>
            NO LOS
          </text>
        </g>
      )}
      {isModelHidden && !hasLoneOp && !isNoLos && (
        <g pointerEvents="none" transform={`translate(${p.x + m.r * 0.78} ${p.y + m.r * 0.78})`} className="fx-glow">
          <rect x={-0.85} y={-0.24} width={1.7} height={0.48} rx={0.24} fill="rgba(15, 23, 42, 0.92)" stroke="#94a3b8" strokeWidth={0.08} />
          <text y={0.1} fontSize={0.22} textAnchor="middle" fill="#f1f5f9" fontWeight={900} letterSpacing={0.04}>
            HIDDEN
          </text>
        </g>
      )}
    </g>
  );
}, (prev, next) => {
  return (
    prev.p.x === next.p.x &&
    prev.p.y === next.p.y &&
    // a hull turned in place (the turn/pivot buttons) moves nowhere, so its facing must be compared too
    prev.m.rot === next.m.rot &&
    prev.wounds === next.wounds &&
    prev.low === next.low &&
    prev.fading === next.fading &&
    prev.isSel === next.isSel &&
    prev.isTarget === next.isTarget &&
    prev.isPicked === next.isPicked &&
    prev.isMovable === next.isMovable &&
    prev.isDraft === next.isDraft &&
    prev.bad === next.bad &&
    prev.isSolo === next.isSolo &&
    prev.isUntargetable === next.isUntargetable &&
    prev.isModelHidden === next.isModelHidden &&
    prev.acting === next.acting &&
    prev.aim === next.aim &&
    prev.pickCol === next.pickCol &&
    prev.unitInFlow === next.unitInFlow &&
    prev.unitInShadow === next.unitInShadow &&
    prev.hasStealth === next.hasStealth &&
    prev.hasLoneOp === next.hasLoneOp &&
    prev.riled === next.riled &&
    prev.isNoLos === next.isNoLos &&
    prev.flinch?.x === next.flinch?.x &&
    prev.flinch?.y === next.flinch?.y
  );
});

/** Calculate hit flinch / recoil / twitch offset for a model being shot, struck, or caught in explosions. */
function modelFlinch(u: UnitState, m: ModelState, fx: ActiveFx[], now: number): { x: number; y: number; intensity: number } | null {
  if (!fx.length) return null;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return null;
  const relevant = fx.some((a) => (a.e.kind === 'attack' && a.e.targetId === u.id) || (a.e.kind === 'mortal' && a.e.unitId === u.id) || a.e.kind === 'explosion');
  if (!relevant) return null;
  // Dead models must NEVER flinch/shake unless actively dying from this specific attack event
  if (m.dead && !isDyingModel(u, m, fx, now)) return null;
  for (const a of fx) {
    if (a.e.kind === 'attack' && a.e.targetId === u.id) {
      const f = (now - a.t0) / FX_MS.attack;
      if (f < 0.08 || f > 0.72) continue;
      const dx = (a.e.to?.x ?? m.x) - a.e.from.x;
      const dy = (a.e.to?.y ?? m.y) - a.e.from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist, uy = dy / dist;
      const px = -uy, py = ux;
      const r = m.hl ? (m.hw ?? m.r) : m.r;
      const baseKick = Math.min(0.38, Math.max(0.16, r * 0.38));
      let hash = a.e.seq;
      for (let i = 0; i < m.id.length; i++) hash = ((hash * 31) + m.id.charCodeAt(i)) | 0;
      hash = Math.abs(hash);

      const progress = (f - 0.08) / 0.47;
      if (progress <= 1) {
        const shotCount = Math.min(14, Math.max(5, a.e.hits ?? a.e.shots ?? 8));
        const shotIndex = progress * shotCount;
        const phaseOffset = ((hash % 100) / 100) * 0.35;
        const shotPhase = (shotIndex + phaseOffset) % 1;
        const kick = Math.exp(-shotPhase * 4.5) * Math.sin(shotPhase * Math.PI);
        const shudder = Math.sin(f * 95 + hash) * 0.06;
        const lateral = Math.sin(f * 65 + hash * 3) * 0.09;
        const recoilMag = baseKick * kick * 2.2 + shudder;
        const lateralMag = baseKick * lateral;
        const intensity = Math.min(1, kick * 1.5 + Math.abs(shudder) * 5);
        return {
          x: ux * recoilMag + px * lateralMag,
          y: uy * recoilMag + py * lateralMag,
          intensity,
        };
      } else {
        const rec = (f - 0.55) / 0.17;
        const settle = Math.exp(-rec * 5) * Math.cos(rec * Math.PI * 3);
        const recoilMag = baseKick * 0.35 * settle;
        return {
          x: ux * recoilMag,
          y: uy * recoilMag,
          intensity: Math.max(0, settle * 0.4),
        };
      }
    }
    if (a.e.kind === 'mortal' && a.e.unitId === u.id) {
      const f = (now - a.t0) / FX_MS.mortal;
      if (f < 0.05 || f > 0.65) continue;
      let hash = a.e.seq;
      for (let i = 0; i < m.id.length; i++) hash = ((hash * 31) + m.id.charCodeAt(i)) | 0;
      hash = Math.abs(hash);
      const shake = Math.sin(f * 85 + hash) * Math.exp(-f * 5) * 0.25;
      return {
        x: shake,
        y: Math.cos(f * 70 + hash) * Math.exp(-f * 5) * 0.2,
        intensity: Math.exp(-f * 4),
      };
    }
    if (a.e.kind === 'explosion') {
      const f = (now - a.t0) / FX_MS.explosion;
      if (f > 0.02 && f < 0.5) {
        const d = Math.hypot(m.x - a.e.at.x, m.y - a.e.at.y);
        if (d <= a.e.range) {
          const dx = m.x - a.e.at.x, dy = m.y - a.e.at.y;
          const len = Math.hypot(dx, dy) || 1;
          const push = (1 - d / a.e.range) * (1 - f / 0.5) * 0.35;
          return {
            x: (dx / len) * push,
            y: (dy / len) * push,
            intensity: 1 - f / 0.5,
          };
        }
      }
    }
  }
  return null;
}

/** Is this model currently in the process of taking fatal damage before the damage numbers / hit fx finish? */
function isDyingModel(u: UnitState, m: ModelState, fx: ActiveFx[], now: number): boolean {
  if (!m.dead || !fx.length) return false;
  const relevant = fx.some((a) => (a.e.kind === 'attack' && a.e.targetId === u.id) || (a.e.kind === 'mortal' && a.e.unitId === u.id));
  if (!relevant) return false;
  for (const a of fx) {
    if (a.e.kind === 'attack' && a.e.targetId === u.id) {
      if (!a.e.deadIds || !a.e.deadIds.includes(m.id)) continue;
      const f = (now - a.t0) / FX_MS.attack;
      if (f < 0.75 && (a.e.killed ?? 0) > 0) return true;
    }
    if (a.e.kind === 'mortal' && a.e.unitId === u.id) {
      if (!a.e.deadIds || !a.e.deadIds.includes(m.id)) continue;
      const f = (now - a.t0) / FX_MS.mortal;
      if (f < 0.75) return true;
    }
  }
  return false;
}

/** Delay wound deduction until damage numbers and impact effects pop up first */
function getModelDisplayWounds(u: UnitState, m: ModelState, fx: ActiveFx[], now: number): { wounds: number; low: boolean; fading?: number } {
  if (!fx.length) return { wounds: m.wounds, low: m.wounds * 2 <= m.profile.W };
  const relevant = fx.some((a) => (a.e.kind === 'attack' && a.e.targetId === u.id) || (a.e.kind === 'mortal' && a.e.unitId === u.id));
  if (!relevant) return { wounds: m.wounds, low: m.wounds * 2 <= m.profile.W };
  for (const a of fx) {
    if (a.e.kind === 'attack' && a.e.targetId === u.id) {
      if (m.dead && (!a.e.deadIds || !a.e.deadIds.includes(m.id))) continue;
      const f = (now - a.t0) / FX_MS.attack;
      // f < 0.55: attacks are flying and damage numbers/effects are popping up first!
      if (f < 0.55 && (a.e.dmg ?? 0) > 0) {
        if (m.dead && (!a.e.deadIds || !a.e.deadIds.includes(m.id))) continue;
        const prev = Math.min(m.profile.W, (m.dead ? 1 : m.wounds) + (a.e.dmg ?? 1));
        return { wounds: prev, low: prev * 2 <= m.profile.W };
      }
      if (m.dead && f >= 0.55 && f < 0.75) {
        return { wounds: 0, low: true, fading: Math.max(0, (0.75 - f) / 0.2) };
      }
    }
    if (a.e.kind === 'mortal' && a.e.unitId === u.id) {
      if (m.dead && (!a.e.deadIds || !a.e.deadIds.includes(m.id))) continue;
      const f = (now - a.t0) / FX_MS.mortal;
      if (f < 0.55 && (a.e.n ?? 0) > 0) {
        if (m.dead && (!a.e.deadIds || !a.e.deadIds.includes(m.id))) continue;
        const prev = Math.min(m.profile.W, (m.dead ? 1 : m.wounds) + (a.e.n ?? 1));
        return { wounds: prev, low: prev * 2 <= m.profile.W };
      }
      if (m.dead && f >= 0.55 && f < 0.75) {
        return { wounds: 0, low: true, fading: Math.max(0, (0.75 - f) / 0.2) };
      }
    }
  }
  return { wounds: m.wounds, low: m.wounds * 2 <= m.profile.W };
}

const StaticTerrainLayer = memo(function StaticTerrainLayer({ children }: { children: React.ReactNode }) {
  return <g className="static-terrain-layer" pointerEvents="none">{children}</g>;
});

export function needsTableQuarterGuide(s: GameState, viewer: PlayerId): boolean {
  return primaryById(s.players[viewer].primaryId).scoring.some((r) =>
    r.condition === 'tableQuarters' && s.round >= r.rounds[0] && s.round <= r.rounds[1]);
}

function BoardImpl(props: BoardProps) {
  usePortraitsVersion();
  const { s, draft, draftUnit, maxFor, onDraft, walk } = props;
  const p0Theme = getPlayerFactionTheme(s, 0);
  const p1Theme = getPlayerFactionTheme(s, 1);
  const COLORS = [p0Theme.primary, p1Theme.primary];
  const SOFT = [p0Theme.soft, p1Theme.soft];
  const small = s.deploymentId === TEST_RANGE_ID; // the test range is a small table: draw it as it is
  const W = small ? s.table!.width : Math.max(RULES.battlefield.width, s.table?.width ?? RULES.battlefield.width);
  const H = small ? s.table!.height : Math.max(RULES.battlefield.height, s.table?.height ?? RULES.battlefield.height);
  const quarterGuide = needsTableQuarterGuide(s, props.viewer);
  // rings on what may be picked, and on what has been, take the colour of the side doing the picking (the same as its line)
  const pickCol = getPlayerFactionTheme(s, props.viewer).secondary;
  const aimedBy = new Map((props.aims ?? []).map(([from, to]) => {
    const a = s.units.find((u) => u.id === from);
    return [to, a ? getPlayerFactionTheme(s, a.owner).secondary : pickCol];
  }));
  // local draft position for dragging to eliminate global re-renders
  const [localDraft, setLocalDraft] = useState<Paths | null>(null);
  // models picked for single-model adjustment (tap a model of the moving unit); otherwise a drag moves the whole unit
  const [solo, setSolo] = useState<string[]>([]);
  useEffect(() => { setSolo([]); setLocalDraft(null); }, [draftUnit]);
  // --- effects: replay new engine events as short animations ---
  const seen = useRef(s.fxSeq ?? 0);
  const [fx, setFx] = useState<ActiveFx[]>([]);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const fresh = (s.fx ?? []).filter((e) => e.seq > seen.current);
    if (s.fxSeq !== undefined && s.fxSeq < seen.current) seen.current = s.fxSeq; // undo
    if (!fresh.length) return;
    seen.current = Math.max(...fresh.map((e) => e.seq));
    const t0 = performance.now();
    const keep = fresh.filter((e) => (e.kind !== 'roll' || (!!e.unitId && !!e.at)) && e.kind !== 'rolloff' && e.kind !== 'cards' && (e.kind !== 'move' || props.animateMoves?.includes(e.owner)));
    // the new kinds of moment get their sound here (attacks are voiced by the attack report)
    const voice: Partial<Record<FxEvent['kind'], Sfx>> = { shock: 'shock', heal: 'heal', place: 'arrive' };
    for (const k of new Set(keep.map((e) => (e.kind === 'move' && e.moveKind === 'charge' ? 'charge' : voice[e.kind])).filter((x): x is Sfx => !!x))) play(k);
    if (keep.some((e) => e.kind === 'roll' && !!e.unitId)) play('dice', 2);
    // stagger events from the same step a little so they read in order
    setFx((cur) => [...cur.filter((a) => t0 - a.t0 < FX_MS[a.e.kind]), ...keep.map((e, i) => ({ e, t0: t0 + i * 180 }))]);
  }, [s.fx, s.fxSeq, props.animateMoves]);
  // drop finished effects (one re-render when each ends; the effects themselves animate in FxLayer)
  useEffect(() => {
    if (!fx.length) return;
    const end = Math.min(...fx.map((a) => a.t0 + FX_MS[a.e.kind]));
    const id = setTimeout(() => { const t = performance.now(); setFx((cur) => cur.filter((a) => t - a.t0 < FX_MS[a.e.kind])); }, Math.max(16, end - performance.now() + 20));
    return () => clearTimeout(id);
  }, [fx]);
  // redraw every frame during unit moves, or while models flinch from attacks, explosions or mortal wounds
  const animating = fx.some((a) => a.e.kind === 'move' || a.e.kind === 'attack' || a.e.kind === 'mortal' || a.e.kind === 'explosion');
  useEffect(() => {
    if (!animating) return;
    let raf = 0;
    let lastTick = 0;
    const tick = (time: number) => {
      // Throttle board full re-render animation to ~30 FPS (33ms) to prevent pegging 120Hz/144Hz displays
      if (time - lastTick >= 33) {
        lastTick = time;
        setNow(time);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [animating]);
  const animPos = useMemo(() => {
    const m = new Map<string, Pt>();
    for (const a of fx) {
      if (a.e.kind !== 'move') continue;
      const f = Math.min(1, Math.max(0, (now - a.t0) / FX_MS.move));
      if (f >= 1) continue;
      for (const [id, p] of a.e.paths) m.set(id, alongPath(p, ease(f)));
    }
    return m;
  }, [fx, now]);
  const acting = useMemo(() => {
    const ids = new Set<string>();
    for (const a of fx) {
      if (a.e.kind === 'move' || a.e.kind === 'place') ids.add(a.e.unitId);
      if (a.e.kind === 'attack') ids.add(a.e.attackerId);
      if (a.e.kind === 'skill') ids.add(a.e.unitId);
    }
    return ids;
  }, [fx]);
  // an objective changing hands: a ring in the new controller's colour sweeps out from it
  const ctrlPrev = useRef(s.objectives.map((o) => o.controller));
  const [caps, setCaps] = useState<{ id: string; x: number; y: number; p: PlayerId; k: number }[]>([]);
  useEffect(() => {
    const prev = ctrlPrev.current;
    ctrlPrev.current = s.objectives.map((o) => o.controller);
    const fresh = s.objectives.flatMap((o, i) => (o.controller !== null && prev[i] !== undefined && o.controller !== prev[i] ? [{ id: o.id, x: o.x, y: o.y, p: o.controller, k: Date.now() + i }] : []));
    if (!fresh.length) return;
    setCaps((c) => [...c, ...fresh]);
    const tm = setTimeout(() => setCaps((c) => c.filter((x) => !fresh.includes(x))), 1400);
    return () => clearTimeout(tm);
  }, [s.objectives]);
  const svgRef = useRef<SVGSVGElement>(null);
  // phones: the bottom sheet covers the lower part of the screen, so the battlefield sits at the top, not in the middle
  const FIT = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)')?.matches ? 'xMidYMin meet' : 'xMidYMid meet';
  // the whole table: the battlefield plus the strips the side cards lie on
  const sides = (props.side ?? []).filter((x) => x.cards.length);
  const padL = sides.some((x) => x.at !== 'right') ? SIDE : 0, padR = sides.some((x) => x.at === 'right') ? SIDE : 0;
  // the table's edge sits almost at the screen's edge on a phone (owner, 7 Dec 2026: "the play screen keeps a margin")
  const EDGE = FIT.startsWith('xMidYMin') ? 0.2 : 1;
  const home = useMemo(() => ({ x: -EDGE - padL, y: -EDGE, w: W + 2 * EDGE + padL + padR, h: H + 2 * EDGE }), [padL, padR, W, H, EDGE]);
  const [vb, setVb] = useState(home);
  const homeRef = useRef(home);
  homeRef.current = home;

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const handler = () => glideRef.current(homeRef.current);
    el.addEventListener('reset-camera', handler);
    return () => el.removeEventListener('reset-camera', handler);
  }, []);
  const clampVb = useCallback((v: typeof vb) => {
    const hm = homeRef.current;
    // free camera (owner, 10 Dec 2026: "zoom out anywhere, it sticks at the edge"): zoom out to four times the table
    // and pan anywhere, as long as 2" of the table stays on screen so it can't be lost
    const w = Math.min(v.w, Math.max(hm.w * 4, (hm.h * 4 * v.w) / v.h)), h = (w / v.w) * v.h, k = 2;
    return { x: Math.min(hm.x + hm.w - k, Math.max(hm.x - w + k, v.x)), y: Math.min(hm.y + hm.h - k, Math.max(hm.y - h + k, v.y)), w, h };
  }, []);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  // during a pinch, pan or wheel zoom the view box is set on the SVG directly and handed to React once the gesture
  // settles: re-rendering every unit on each pointer move is what made panning stutter on phones
  const fxRef = useRef<SVGSVGElement>(null);
  const vbLive = useRef(vb);
  // the view drawn is the live one: a redraw during a gesture (the bot moving, an animation) must not put back the view
  // React last committed, which made pinch zoom jump back and forth
  const vbSeen = useRef(vb);
  if (vbSeen.current !== vb) { vbSeen.current = vb; vbLive.current = vb; }
  const shown = vbLive.current;
  const touchedAt = useRef(0); // when the player last panned or zoomed: the camera doesn't follow units for a while after
  const commitT = useRef<number | undefined>(undefined);
  const showVb = (v: typeof vb) => {
    vbLive.current = v;
    const a = `${v.x} ${v.y} ${v.w} ${v.h}`;
    svgRef.current?.setAttribute('viewBox', a);
    fxRef.current?.setAttribute('viewBox', a);
  };
  // the camera moves by itself in a short glide, so the eye can follow where it went; a finger on the board stops it
  const gliding = useRef(0);
  const goal = useRef(vb); // where the camera is, or is on its way to
  const glideTo = (to: typeof vb) => {
    cancelAnimationFrame(gliding.current);
    goal.current = to;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) { setVb(to); return; }
    const from = vbLive.current, t0 = performance.now();
    const step = (now: number) => {
      const q = Math.min(1, Math.max(0, (now - t0) / 260)), e = 1 - (1 - q) ** 3, mix = (a: number, b: number) => a + (b - a) * e;
      if (q >= 1) { setVb(to); return; }
      showVb({ x: mix(from.x, to.x), y: mix(from.y, to.y), w: mix(from.w, to.w), h: mix(from.h, to.h) });
      gliding.current = requestAnimationFrame(step);
    };
    gliding.current = requestAnimationFrame(step);
  };
  const glideRef = useRef(glideTo);
  glideRef.current = glideTo;
  useEffect(() => () => cancelAnimationFrame(gliding.current), []);
  const liveVb = useCallback((v: typeof vb) => {
    const c = clampVb(v);
    cancelAnimationFrame(gliding.current);
    goal.current = c;
    showVb(c);
    touchedAt.current = Date.now();
    window.clearTimeout(commitT.current);
    commitT.current = window.setTimeout(() => setVb(c), 150);
  }, [clampVb]);
  const commitVb = () => { window.clearTimeout(commitT.current); setVb(vbLive.current); };
  const pan = useRef<{ id: number; sx: number; sy: number; vb: typeof vb; moved: boolean } | null>(null);
  const pinch = useRef<{ d: number; vb: typeof vb; mid: Pt } | null>(null);
  const drag = useRef<DragState | null>(null);

  const toBoard = useCallback((cx: number, cy: number): Pt => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = cx; pt.y = cy;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const r = pt.matrixTransform(m.inverse());
    return { x: r.x, y: r.y };
  }, []);

  // keep aspect when the element resizes
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    goal.current = home;
    setVb(home);
  }, [home]);

  // the share of the board's height above the sheet and the stick, which cover its lower end (1 when nothing does)
  const sheetFrac = () => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box?.height) return 1;
    const tops = [...document.querySelectorAll('.game-side .panel, .dock-float')].map((x) => x.getBoundingClientRect()).filter((r) => r.height && r.left < box.right - 1 && r.right > box.left + 1).map((r) => r.top);
    return Math.max(0.3, Math.min(1, (Math.min(box.bottom, ...tops) - box.top) / box.height));
  };
  /** Brings the points into what the sheet leaves of the board, further out only when they would not fit. A row pressed (`row`)
   *  also comes closer and sits in the middle, even at the table's edge; otherwise the view stays on the table and nothing
   *  moves while the points are all in sight. */
  const frame = (pts: Pt[], row: boolean) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!pts.length || !r?.height) return;
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const cur = goal.current, ratio = cur.h / cur.w, f = sheetFrac();
    const a = screenToBoard(r.left, r.top, cur), b = screenToBoard(r.right, r.top + r.height * f, cur);
    const seen = !row && x0 > a.x + 1 && y0 > a.y + 1 && x1 < b.x - 1 && y1 < b.y - 1; // in sight already: only pull the view back onto the table
    const K = Math.min(r.width, r.height / ratio); // screen px per inch = K / the view's width
    const need = K / Math.min(r.width / (x1 - x0 + 6), (r.height * f) / (y1 - y0 + 6));
    const w = seen ? cur.w : Math.max(need, row ? Math.min(cur.w, 22) : cur.w), h = w * ratio, k = K / w;
    // the top left corner of what is seen, in inches, then the view box that shows it
    const vw = r.width / k, vh = (r.height * f) / k, ox = (r.width - w * k) / 2 / k, oy = FIT.includes('YMin') ? 0 : (r.height - h * k) / 2 / k;
    const on = (mid: number, size: number, from: number, len: number) => (row ? mid - size / 2 : size >= len ? from - (size - len) / 2 : Math.min(from + len - size, Math.max(from, mid - size / 2)));
    const hm = homeRef.current;
    const [mx, my] = seen ? [(a.x + b.x) / 2, (a.y + b.y) / 2] : [(x0 + x1) / 2, (y0 + y1) / 2];
    const to = clampVb({ x: on(mx, vw, hm.x, hm.w) + ox, y: on(my, vh, hm.y, hm.h) + oy, w, h });
    if (Math.abs(to.x - cur.x) + Math.abs(to.y - cur.y) + Math.abs(to.w - cur.w) > cur.w * 0.05) glideTo(to);
  };
  const ptsOf = (ids: Iterable<string>) => { const on = new Set(ids); return s.units.filter((u) => on.has(u.id) && onBoard(u)).flatMap((u) => alive(u).map((m) => ({ x: m.x, y: m.y }))); };
  const handsOn = () => Date.now() - touchedAt.current < 5000; // the player moved the camera a moment ago: leave it to them
  // the unit picked on the map or by the game, with the ground it can reach when it is about to move
  useEffect(() => {
    const u = !handsOn() && s.units.find((x) => x.id === props.focusUnit);
    if (!u) return;
    const far = draftUnit === u.id && maxFor ? Math.max(0, ...alive(u).map((m) => maxFor(m.id))) : 0, on = (v: number, len: number) => Math.min(len, Math.max(0, v));
    frame(ptsOf([u.id]).flatMap((q) => [{ x: on(q.x - far, W), y: on(q.y - far, H) }, { x: on(q.x + far, W), y: on(q.y + far, H) }]), false);
  }, [props.focusUnit]); // eslint-disable-line react-hooks/exhaustive-deps
  // a unit just set down is not left under the stick
  const setDown = draftUnit && draft && s.units.find((u) => u.id === draftUnit)?.status !== 'board' ? draftUnit : null;
  useEffect(() => { if (setDown && draft) frame([...draft.values()].map((path) => path[path.length - 1]), false); }, [setDown]); // eslint-disable-line react-hooks/exhaustive-deps
  // an attack, a charge or a cast: both ends of the line are in sight
  const aimKey = (props.aims ?? []).flat().join(',');
  useEffect(() => { if (aimKey && !handsOn()) frame(ptsOf(aimKey.split(',')), false); }, [aimKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // a person sets up a unit: their zone is lit, and in sight above the sheet (measured once the sheet is about that unit)
  const setUp = s.phase === 'deploy' && !s.bots?.includes(s.deployTurn) && draftUnit ? s.deployTurn : null;
  useEffect(() => { if (setUp !== null && !handsOn()) frame(zonePoly(s, setUp), false); }, [setUp]); // eslint-disable-line react-hooks/exhaustive-deps
  // the battle and each turn of a bot start with the whole table
  const deployed = s.phase !== 'deploy';
  useEffect(() => { if (deployed && !handsOn()) glideTo(homeRef.current); }, [deployed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (s.round > 0 && s.bots?.includes(s.active) && !handsOn()) glideTo(homeRef.current); }, [s.active]); // eslint-disable-line react-hooks/exhaustive-deps

  // a list row pointed at units: the ring is drawn in the unit loop; here the camera comes to them
  const spotIds = useMemo(() => {
    const out = new Set<string>();
    for (const id of props.spot ?? []) {
      let u = s.units.find((x) => x.id === id);
      if (u && !onBoard(u) && u.embarkedIn) u = s.units.find((x) => x.id === u!.embarkedIn);
      if (u && onBoard(u)) out.add(u.id);
    }
    return out;
  }, [props.spot, s.units]);
  const spotKey = [...spotIds].join(',');
  const spotLook = !!props.spotLook;
  useEffect(() => {
    if (!spotKey || !spotLook) return;
    // always to the middle, close enough to see the unit whole, also at the table's edge (the view may hang off the table)
    frame(ptsOf(spotIds), true);
  }, [spotKey, spotLook]); // eslint-disable-line react-hooks/exhaustive-deps

  // screen point -> table point for a given view box, from the element's box and the fit rule alone: getScreenCTM can
  // lag behind a view box set directly during a gesture, which anchored the pinch in the wrong place (it drifted up-left)
  const fitOf = (v: typeof vb) => {
    const r = svgRef.current!.getBoundingClientRect();
    const k = Math.min(r.width / v.w, r.height / v.h);
    return { r, k, ox: (r.width - v.w * k) / 2, oy: FIT.includes('YMin') ? 0 : (r.height - v.h * k) / 2 };
  };
  const screenToBoard = (cx: number, cy: number, v = vbLive.current): Pt => {
    const { r, k, ox, oy } = fitOf(v);
    return { x: v.x + (cx - r.left - ox) / k, y: v.y + (cy - r.top - oy) / k };
  };
  /** Pinch: zoom by how far the fingers spread, keeping the table point first under them under their midpoint now. */
  const pinchTo = (p: { d: number; vb: typeof vb; mid: Pt }, a: Pt, b: Pt) => {
    const w = Math.min(W * 2.5, Math.max(8, (p.vb.w * p.d) / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))));
    const h = (w / p.vb.w) * p.vb.h;
    const { r, k, ox, oy } = fitOf({ ...p.vb, w, h });
    liveVb({ x: p.mid.x - ((a.x + b.x) / 2 - r.left - ox) / k, y: p.mid.y - ((a.y + b.y) / 2 - r.top - oy) / k, w, h });
  };

  const zoomAt = (factor: number, c: Pt, base = vbLive.current) => {
    const w = Math.min(W * 2.5, Math.max(8, base.w * factor));
    const h = (w / base.w) * base.h;
    liveVb({ x: c.x - ((c.x - base.x) * w) / base.w, y: c.y - ((c.y - base.y) * h) / base.h, w, h });
  };

  const zoomBy = (factor: number) => { const v = vbLive.current; zoomAt(factor, { x: v.x + v.w / 2, y: v.y + v.h / 2 }); };
  const fitTable = () => svgRef.current?.dispatchEvent(new Event('reset-camera'));
  const zoomRef = useRef({ zoomBy, fitTable });
  zoomRef.current = { zoomBy, fitTable };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || t?.closest?.('input, textarea, select, [role="dialog"], [contenteditable]')) return;
      if (e.key === '+' || e.key === '=') zoomRef.current.zoomBy(1 / 1.3);
      else if (e.key === '-' || e.key === '_') zoomRef.current.zoomBy(1.3);
      else if (e.key === '0') zoomRef.current.fitTable();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  const onWheel = (e: React.WheelEvent) => {
    const target = e.target as HTMLElement | SVGElement | null;
    if (target?.closest?.('.table-cards, .scrollable, [data-no-board-zoom], foreignObject')) {
      return;
    }
    zoomAt(e.deltaY > 0 ? 1.12 : 1 / 1.12, screenToBoard(e.clientX, e.clientY));
  };

  const startModelDrag = (e: React.PointerEvent, unitId: string, modelId: string) => {
    e.stopPropagation();
    // a second finger on a model starts a pinch like anywhere else on the board
    if (pointers.current.size >= 1) { onPointerDown(e); return; }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
    const activeDraft = localDraft ?? draft;
    const canDrag = activeDraft && draftUnit === unitId && activeDraft.has(modelId);
    if (!canDrag) {
      drag.current = { pointerId: e.pointerId, start: toBoard(e.clientX, e.clientY), models: [], base: new Map(), moved: false, unitId, modelId };
      return;
    }
    if (solo.includes(modelId)) {
      const p = activeDraft.get(modelId)!;
      drag.current = { pointerId: e.pointerId, start: toBoard(e.clientX, e.clientY), models: [modelId], base: new Map([[modelId, [...p]]]), moved: false, unitId, modelId, solo: true, grab: { ...p[p.length - 1] } };
      return;
    }
    // whole unit: every model keeps a straight line from where it started this move, so dragging again re-aims it
    // (no hidden waypoints eating the move distance); walls and enemy models are routed around when the drag ends
    const models = [...activeDraft.keys()];
    const base: Paths = new Map([...activeDraft].map(([id, p]) => [id, [...p]]));
    drag.current = { pointerId: e.pointerId, start: toBoard(e.clientX, e.clientY), models, base, moved: false, unitId, modelId };
  };

  // tokens call the latest handler through a ref, so their memo can ignore the (always new) closure
  const startDragRef = useRef(startModelDrag);
  startDragRef.current = startModelDrag;

  const handlePointerDownModel = useCallback((e: React.PointerEvent, unitId: string, modelId: string) => {
    startDragRef.current(e, unitId, modelId);
  }, []);

  const dsDrag = useRef<{ pointerId: number; unitId: string; pos: Pt; moved: boolean } | null>(null);
  const [liveMarkerPos, setLiveMarkerPos] = useState<{ unitId: string; pt: Pt } | null>(null);

  const startDsMarkerDrag = (e: React.PointerEvent, unitId: string, currentPt: Pt) => {
    e.stopPropagation();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch {}
    dsDrag.current = { pointerId: e.pointerId, unitId, pos: currentPt, moved: false };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), vb: vbLive.current, mid: screenToBoard((a.x + b.x) / 2, (a.y + b.y) / 2) };
      pan.current = null;
      drag.current = null;
      return;
    }
    pan.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, vb: vbLive.current, moved: false };
  };

  const moveRaf = useRef(0);
  const pendingPointer = useRef<{ pointerId: number; clientX: number; clientY: number } | null>(null);
  const propsRef = useRef({ draft, onDraft, walk, maxFor, toBoard, zoomAt, pinchTo, onMoveDeathstrikeMarker: props.onMoveDeathstrikeMarker, onTapDeathstrikeMarker: props.onTapDeathstrikeMarker });
  propsRef.current = { draft, onDraft, walk, maxFor, toBoard, zoomAt, pinchTo, onMoveDeathstrikeMarker: props.onMoveDeathstrikeMarker, onTapDeathstrikeMarker: props.onTapDeathstrikeMarker };

  useEffect(() => {
    return () => {
      if (moveRaf.current) cancelAnimationFrame(moveRaf.current);
    };
  }, []);

  const flushPointerMove = useCallback(() => {
    moveRaf.current = 0;
    const pending = pendingPointer.current;
    if (!pending) return;
    const { pointerId, clientX, clientY } = pending;
    pendingPointer.current = null;

    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      propsRef.current.pinchTo(pinch.current, a, b);
      return;
    }
    const dg = drag.current;
    if (dg && dg.pointerId === pointerId) {
      const { draft: curDraft, onDraft: curOnDraft, maxFor: curMaxFor, toBoard: curToBoard } = propsRef.current;
      const p = curToBoard(clientX, clientY);
      const dx = p.x - dg.start.x, dy = p.y - dg.start.y;
      if (!dg.moved && Math.hypot(dx, dy) < 0.25) return;
      dg.moved = true;
      if (!dg.models.length || !curOnDraft || !curDraft) return;
      if (dg.solo && dg.grab) {
        // one model: straight line from where it started this move, clamped to its own maximum
        const id = dg.models[0];
        const path = dg.base.get(id)!;
        const origin = path[0];
        let end = { x: dg.grab.x + dx, y: dg.grab.y + dy };
        if (path.length >= 2) {
          const max = curMaxFor?.(id) ?? Infinity;
          const d = dist(origin, end);
          if (d > max) end = { x: origin.x + ((end.x - origin.x) * max) / d, y: origin.y + ((end.y - origin.y) * max) / d };
        }
        const next: Paths = new Map(curDraft);
        next.set(id, path.length < 2 ? [end] : [origin, end]);
        dg.last = next;
        setLocalDraft(next);
        return;
      }
      // each model ends at most its maximum from where it started this move: one at its limit slides along that
      // circle instead of freezing the whole unit, so the unit can always be dragged on in any direction
      const next: Paths = new Map(curDraft);
      for (const id of dg.models) {
        const path = dg.base.get(id)!;
        const last = path[path.length - 1];
        let end = { x: last.x + dx, y: last.y + dy };
        if (path.length >= 2) {
          const o = path[0];
          const max = curMaxFor?.(id) ?? Infinity;
          const d = dist(o, end);
          if (d > max) end = { x: o.x + ((end.x - o.x) * max) / d, y: o.y + ((end.y - o.y) * max) / d };
        }
        next.set(id, path.length < 2 ? [end] : [path[0], end]);
      }
      dg.last = next;
      setLocalDraft(next);
      return;
    }
    const dsd = dsDrag.current;
    if (dsd && dsd.pointerId === pointerId) {
      const p = propsRef.current.toBoard(clientX, clientY);
      dsd.moved = true;
      dsd.pos = p;
      setLiveMarkerPos({ unitId: dsd.unitId, pt: p });
      return;
    }
    const pn = pan.current;
    if (pn && pn.id === pointerId) {
      const dx = clientX - pn.sx, dy = clientY - pn.sy;
      if (!pn.moved && Math.hypot(dx, dy) < 6) return;
      pn.moved = true;
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return;
      const scale = Math.max(pn.vb.w / rect.width, pn.vb.h / rect.height);
      liveVb({ ...pn.vb, x: pn.vb.x - dx * scale, y: pn.vb.y - dy * scale });
    }
  }, []);

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pendingPointer.current = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY };
    if (!moveRaf.current) {
      moveRaf.current = requestAnimationFrame(flushPointerMove);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (moveRaf.current) {
      cancelAnimationFrame(moveRaf.current);
      moveRaf.current = 0;
    }
    if (pendingPointer.current) {
      flushPointerMove();
    }
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const dsd = dsDrag.current;
    if (dsd && dsd.pointerId === e.pointerId) {
      dsDrag.current = null;
      setLiveMarkerPos(null);
      if (dsd.moved) {
        propsRef.current.onMoveDeathstrikeMarker?.(dsd.unitId, dsd.pos);
      } else {
        propsRef.current.onTapDeathstrikeMarker?.(dsd.unitId);
      }
      return;
    }
    const dg = drag.current;
    if (dg && dg.pointerId === e.pointerId) {
      drag.current = null;
      setLocalDraft(null);
      if (!dg.moved) {
        // tapping a model of the unit being moved picks it for single-model adjustment
        if (dg.models.length && draftUnit === dg.unitId) setSolo((cur) => (cur[0] === dg.modelId ? [] : [dg.modelId]));
        else props.onTapUnit?.(dg.unitId, dg.modelId);
      } else {
        if (!solo.includes(dg.modelId)) setSolo([]);
        if (dg.last) {
          const curWalk = propsRef.current.walk;
          let finalDraft = dg.last;
          if (curWalk) {
            finalDraft = new Map();
            for (const [id, pts] of dg.last) {
              finalDraft.set(id, pts.length >= 2 ? curWalk(id, pts) : pts);
            }
          }
          props.onDraft?.(finalDraft);
          props.onDragEnd?.(finalDraft);
        }
      }
      return;
    }
    const pn = pan.current;
    if (pn && pn.id === e.pointerId) {
      pan.current = null;
      if (!pn.moved) props.onTapBoard?.(toBoard(e.clientX, e.clientY));
      else commitVb();
    }
  };

  // objective control, once per game state rather than on every animation frame
  const control = useMemo(() => controlLevels(s), [s]);
  const dep = deploymentById(s.deploymentId);
  const attacker = s.attackerPlayer;
  const defender = (1 - attacker) as PlayerId;
  const fs = Math.min(0.65, Math.max(0.42, vb.w / 55));

  const units = useMemo(() => s.units.filter((u) => onBoard(u) || u.id === draftUnit), [s.units, draftUnit]);
  const enemyOfDraft = draftUnit ? s.units.find((u) => u.id === draftUnit)?.owner : undefined;

  const posOf = (u: UnitState, id: string, m: Pt): Pt => {
    const ap = animPos.get(id);
    if (ap) return ap;
    const curDraft = localDraft ?? draft;
    if (curDraft && draftUnit === u.id) {
      const p = curDraft.get(id);
      if (p) return p[p.length - 1];
    }
    return m;
  };

  const ground = useMemo(() => groundTexture(getStoredMat()), []);
  const stone = STONE[getStoredMat()];
  const showZones = useMemo(getShowZones, []);
  const showObjAreas = useMemo(getShowObjAreas, []);
  // terrain never changes during a battle: build it once, so redrawing moving units does not rebuild every wall
  const terrainKey = s.terrain.map((t) => t.id).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // ground + footprint art painted once into one picture (dozens of clipped images would be redrawn on every frame)
  const backdrop = useBackdrop(s.terrain, terrainKey, ground, W, H);
  const backdropReady = !!backdrop;
  const terrainEls = useMemo(() => s.terrain.map((t) => {
        const pts = t.poly.map((p) => `${p.x},${p.y}`).join(' ');
        const xs = t.poly.map((p) => p.x), ys = t.poly.map((p) => p.y);
        const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
        const seed = [...t.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
        const rnd = (i: number) => { const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); };
        if (t.kind === 'crater') {
          return (
            <g key={t.id} pointerEvents="none">
              <ellipse cx={x0 + w / 2} cy={y0 + h / 2} rx={w / 2} ry={h / 2} fill="url(#crater)" stroke="#2a251d" strokeWidth={0.08} />
              <ellipse cx={x0 + w * 0.6} cy={y0 + h * 0.4} rx={w * 0.18} ry={h * 0.14} fill="#2a251d" opacity={0.6} />
            </g>
          );
        }
        if (t.kind === 'barricade') {
          return (
            <g key={t.id} pointerEvents="none">
              <polygon points={pts} fill="rgba(160,150,95,0.25)" stroke="rgba(0,0,0,0.35)" strokeWidth={0.06} strokeDasharray="0.3 0.2" />
              <rect x={x0 + 0.25} y={y0 + 0.25} width={Math.max(0.5, w - 0.5)} height={Math.max(0.5, h - 0.5)} rx={0.3} fill="url(#sandbags)" stroke="#4a4128" strokeWidth={0.08} />
            </g>
          );
        }
        if (t.kind === 'container') {
          return (
            <g key={t.id} pointerEvents="none">
              <rect x={x0} y={y0} width={w} height={h} fill="url(#ribs)" stroke="#2b1a10" strokeWidth={0.25} />
              <rect x={x0 + 0.25} y={y0 + 0.25} width={w - 0.5} height={h - 0.5} fill="none" stroke="#a36b43" strokeWidth={0.08} />
              <g opacity={0.8}><SvgIcon name="shock" x={x0 + w / 2} y={y0 + h / 2} size={0.8} color="#f3d9a4" /></g>
            </g>
          );
        }
        if (t.kind === 'objective-area') {
          return null;
        }
        // terrain area: baseplate, rubble, ruin walls (block sight) and obstacles (low, cover only)
        const cxp = t.poly.reduce((a, p) => a + p.x, 0) / t.poly.length, cyp = t.poly.reduce((a, p) => a + p.y, 0) / t.poly.length;
        const inner = t.poly.map((p) => `${cxp + (p.x - cxp) * 0.86},${cyp + (p.y - cyp) * 0.86}`).join(' ');
        const plate = plateFor(t);
        return (
          <g key={t.id} pointerEvents="none">
            {/* with footprint art the plate itself is drawn on the still layer underneath (see plateEls) */}
            <polygon points={pts} fill={plate && backdropReady ? 'none' : t.category === 'dense' ? 'url(#tiles)' : 'rgba(170,158,128,0.55)'} stroke="#1c1712" strokeWidth={0.14} />
            <polygon points={inner} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={0.06} />
            {t.box && (() => {
              // a solid block standing on the plate, in the walls' stone: shadow, top with ribs, lit rim
              const bp = t.box.map((p) => `${p.x},${p.y}`).join(' ');
              const sp = t.box.map((p) => `${p.x + 0.3},${p.y + 0.42}`).join(' ');
              const bc = polyCentroid(t.box);
              const [a, b] = [t.box[0], t.box[1]];
              const long = dist(t.box[0], t.box[1]) >= dist(t.box[1], t.box[2]);
              const u = long ? { x: b.x - a.x, y: b.y - a.y } : { x: t.box[2].x - b.x, y: t.box[2].y - b.y };
              const L = Math.hypot(u.x, u.y) || 1;
              const ribs = Math.max(2, Math.floor(L / 0.5));
              const across = long ? { x: t.box[2].x - b.x, y: t.box[2].y - b.y } : { x: b.x - a.x, y: b.y - a.y };
              return (
                <g>
                  <polygon points={sp} fill="rgba(0,0,0,0.45)" />
                  <polygon points={bp} fill={stone.box} stroke={stone.edge} strokeWidth={0.14} strokeLinejoin="round" />
                  {Array.from({ length: ribs - 1 }, (_, k) => {
                    const f = (k + 1) / ribs - 0.5;
                    const c0 = { x: bc.x + (u.x * f), y: bc.y + (u.y * f) };
                    return <line key={k} x1={c0.x - across.x * 0.45} y1={c0.y - across.y * 0.45} x2={c0.x + across.x * 0.45} y2={c0.y + across.y * 0.45} stroke={stone.rib} strokeWidth={0.07} />;
                  })}
                  <polygon points={t.box.map((p) => `${bc.x + (p.x - bc.x) * 0.9},${bc.y + (p.y - bc.y) * 0.9}`).join(' ')} fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth={0.06} />
                </g>
              );
            })()}
            {!(plate && backdropReady) && Array.from({ length: Math.min(9, Math.round(w * h / 6)) }, (_, i) => {
              const px = x0 + 0.5 + rnd(i) * Math.max(0, w - 1), py = y0 + 0.5 + rnd(i + 9) * Math.max(0, h - 1);
              return pointInPoly({ x: px, y: py }, t.poly) ? <circle key={i} cx={px} cy={py} r={0.12 + rnd(i + 3) * 0.22} fill="#4b4335" opacity={0.85} /> : null;
            })}
            {(t.obstacles ?? []).map((ob, i) => (
              <g key={`o${i}`}>
                <line x1={ob.a.x} y1={ob.a.y} x2={ob.b.x} y2={ob.b.y} stroke={stone.edge} strokeWidth={0.5} strokeLinecap="round" />
                <line x1={ob.a.x} y1={ob.a.y} x2={ob.b.x} y2={ob.b.y} stroke={stone.low} strokeWidth={0.3} strokeLinecap="round" strokeDasharray="0.45 0.15" />
              </g>
            ))}
            {/* the wall's shadow (ruins stand 5" tall) falls on its own plate only, never on the ground past the plate's end */}
            <clipPath id={`tp-${t.id}`}><polygon points={pts} /></clipPath>
            <g clipPath={`url(#tp-${t.id})`}>
              {t.walls.filter((wl) => !onBoxEdge(t, wl)).map((wl, i) => (
                <line key={`sh${i}`} x1={wl.a.x + 0.22} y1={wl.a.y + 0.32} x2={wl.b.x + 0.22} y2={wl.b.y + 0.32} stroke="rgba(0,0,0,0.38)" strokeWidth={0.95} strokeLinecap="square" />
              ))}
            </g>
            {t.walls.filter((wl) => !onBoxEdge(t, wl)).map((wl, i) => {
              const len = dist(wl.a, wl.b);
              const n = Math.max(1, Math.floor(len / 2));
              return (
                <g key={i}>
                  <line x1={wl.a.x} y1={wl.a.y} x2={wl.b.x} y2={wl.b.y} stroke={stone.edge} strokeWidth={0.6} strokeLinecap="butt" />
                  <line x1={wl.a.x} y1={wl.a.y} x2={wl.b.x} y2={wl.b.y} stroke={stone.wall} strokeWidth={0.32} strokeLinecap="butt" />
                  {Array.from({ length: n }, (_, k) => {
                    const f = (k + 0.5) / n;
                    return <circle key={k} cx={wl.a.x + (wl.b.x - wl.a.x) * f} cy={wl.a.y + (wl.b.y - wl.a.y) * f} r={0.13} fill={stone.rib} />;
                  })}
                </g>
              );
            })}
          </g>
        );
      }), [terrainKey, backdropReady]);

  const territoryAuras = useMemo(() => {
    if (props.zones === false) return null;
    return ([0, 1] as PlayerId[]).map((p) => {
      const hasFlow = hasFlowOfMagic(s, p);
      const hasShadow = isDaemonsArmy(s, p);
      if (!hasFlow && !hasShadow) return null;

      const ownZ = zonePoly(s, p);
      const oppZ = zonePoly(s, other(p));
      const ownPts = ownZ.map((pt) => `${pt.x},${pt.y}`).join(' ');
      const oppPts = oppZ.map((pt) => `${pt.x},${pt.y}`).join(' ');
      const nmlD = `M 0 0 L ${W} 0 L ${W} ${H} L 0 ${H} Z M ${ownZ.map((pt) => `${pt.x} ${pt.y}`).join(' L ')} Z M ${oppZ.map((pt) => `${pt.x} ${pt.y}`).join(' L ')} Z`;
      const ownCentroid = polyCentroid(ownZ);
      const oppCentroid = polyCentroid(oppZ);

      if (hasFlow) {
        const flow = flowAreas(s, p);
        return (
          <g key={`flow-of-magic-${p}`} pointerEvents="none" className="flow-magic-aura">
            {/* Own deployment zone: ALWAYS in Flow of Magic */}
            <polygon points={ownPts} fill="rgba(6, 182, 212, 0.06)" />
            <polygon points={ownPts} fill="none" stroke="rgba(34, 211, 238, 0.22)" strokeWidth={0.38} strokeDasharray="1.2 0.6" />
            <polygon points={ownPts} fill="url(#flow-magic-pattern)" stroke="#22d3ee" strokeWidth={0.18} strokeDasharray="1.2 0.6" />
            <g transform={`translate(${ownCentroid.x} ${ownCentroid.y})`} opacity={0.18}>
              <rect x={-3.4} y={-0.34} width={6.8} height={0.68} rx={0.34} fill="rgba(8, 47, 73, 0.6)" stroke="#22d3ee" strokeWidth={0.06} strokeDasharray="0.3 0.15" />
              <text y={0.12} fontSize={0.34} textAnchor="middle" fill="#67e8f9" fontWeight={800} letterSpacing={0.05}>FLOW OF MAGIC (OWN ZONE)</text>
            </g>

            {/* No Man's Land: active when controlling half of NML objectives */}
            {flow.nml && (
              <g>
                <path d={nmlD} fillRule="evenodd" fill="rgba(6, 182, 212, 0.06)" />
                <path d={nmlD} fillRule="evenodd" fill="none" stroke="rgba(34, 211, 238, 0.22)" strokeWidth={0.36} strokeDasharray="1.2 0.6" />
                <path d={nmlD} fillRule="evenodd" fill="url(#flow-magic-pattern)" stroke="#22d3ee" strokeWidth={0.18} strokeDasharray="1.2 0.6" />
                <g transform={`translate(${W / 2} ${H / 2})`} opacity={0.18}>
                  <rect x={-4.4} y={-0.34} width={8.8} height={0.68} rx={0.34} fill="rgba(8, 47, 73, 0.6)" stroke="#22d3ee" strokeWidth={0.06} strokeDasharray="0.3 0.15" />
                  <text y={0.12} fontSize={0.34} textAnchor="middle" fill="#67e8f9" fontWeight={800} letterSpacing={0.05}>FLOW OF MAGIC: NO MAN'S LAND (+1 WOUND)</text>
                </g>
              </g>
            )}

            {/* Opponent Zone: active when controlling half of enemy zone objectives */}
            {flow.opp && (
              <g>
                <polygon points={oppPts} fill="rgba(6, 182, 212, 0.06)" />
                <polygon points={oppPts} fill="none" stroke="rgba(34, 211, 238, 0.22)" strokeWidth={0.38} strokeDasharray="1.2 0.6" />
                <polygon points={oppPts} fill="url(#flow-magic-pattern)" stroke="#22d3ee" strokeWidth={0.18} strokeDasharray="1.2 0.6" />
                <g transform={`translate(${oppCentroid.x} ${oppCentroid.y})`} opacity={0.18}>
                  <rect x={-3.9} y={-0.34} width={7.8} height={0.68} rx={0.34} fill="rgba(8, 47, 73, 0.6)" stroke="#22d3ee" strokeWidth={0.06} strokeDasharray="0.3 0.15" />
                  <text y={0.12} fontSize={0.34} textAnchor="middle" fill="#67e8f9" fontWeight={800} letterSpacing={0.05}>FLOW OF MAGIC: ENEMY ZONE BREACHED</text>
                </g>
              </g>
            )}
          </g>
        );
      }

      if (hasShadow) {
        const nmlObjs = s.objectives.filter((o) => !pointInPoly(o, ownZ) && !pointInPoly(o, oppZ));
        const controlsNml = nmlObjs.length > 0 && nmlObjs.filter((o) => o.controller === p).length * 2 >= nmlObjs.length;
        const oppObjs = s.objectives.filter((o) => pointInPoly(o, oppZ));
        const controlsOpp = oppObjs.length > 0 && oppObjs.filter((o) => o.controller === p).length * 2 >= oppObjs.length;

        return (
          <g key={`shadow-of-chaos-${p}`} pointerEvents="none" className="shadow-chaos-aura">
            {/* Own deployment zone: ALWAYS in Shadow of Chaos */}
            <polygon points={ownPts} fill="rgba(147, 51, 234, 0.12)" />
            <polygon points={ownPts} fill="none" stroke="rgba(192, 132, 252, 0.35)" strokeWidth={0.38} strokeDasharray="1.2 0.6" />
            <polygon points={ownPts} fill="url(#shadow-chaos-pattern)" stroke="#c084fc" strokeWidth={0.18} strokeDasharray="1.2 0.6" />
            <g transform={`translate(${ownCentroid.x} ${ownCentroid.y})`} opacity={0.18}>
              <rect x={-3.4} y={-0.34} width={6.8} height={0.68} rx={0.34} fill="rgba(59, 7, 100, 0.6)" stroke="#c084fc" strokeWidth={0.06} strokeDasharray="0.3 0.15" />
              <text y={0.12} fontSize={0.34} textAnchor="middle" fill="#d8b4fe" fontWeight={800} letterSpacing={0.05}>SHADOW OF CHAOS (OWN ZONE)</text>
            </g>

            {/* No Man's Land */}
            {controlsNml && (
              <g>
                <path d={nmlD} fillRule="evenodd" fill="rgba(147, 51, 234, 0.14)" />
                <path d={nmlD} fillRule="evenodd" fill="none" stroke="rgba(192, 132, 252, 0.35)" strokeWidth={0.36} strokeDasharray="1.2 0.6" />
                <path d={nmlD} fillRule="evenodd" fill="url(#shadow-chaos-pattern)" stroke="#c084fc" strokeWidth={0.18} strokeDasharray="1.2 0.6" />
                <g transform={`translate(${W / 2} ${H / 2})`} opacity={0.18}>
                  <rect x={-4.4} y={-0.34} width={8.8} height={0.68} rx={0.34} fill="rgba(59, 7, 100, 0.6)" stroke="#c084fc" strokeWidth={0.06} strokeDasharray="0.3 0.15" />
                  <text y={0.12} fontSize={0.34} textAnchor="middle" fill="#d8b4fe" fontWeight={800} letterSpacing={0.05}>SHADOW OF CHAOS: NO MAN'S LAND</text>
                </g>
              </g>
            )}

            {/* Opponent Zone */}
            {controlsOpp && (
              <g>
                <polygon points={oppPts} fill="rgba(147, 51, 234, 0.14)" />
                <polygon points={oppPts} fill="none" stroke="rgba(192, 132, 252, 0.35)" strokeWidth={0.38} strokeDasharray="1.2 0.6" />
                <polygon points={oppPts} fill="url(#shadow-chaos-pattern)" stroke="#c084fc" strokeWidth={0.18} strokeDasharray="1.2 0.6" />
                <g transform={`translate(${oppCentroid.x} ${oppCentroid.y})`} opacity={0.18}>
                  <rect x={-3.9} y={-0.34} width={7.8} height={0.68} rx={0.34} fill="rgba(59, 7, 100, 0.6)" stroke="#c084fc" strokeWidth={0.06} strokeDasharray="0.3 0.15" />
                  <text y={0.12} fontSize={0.34} textAnchor="middle" fill="#d8b4fe" fontWeight={800} letterSpacing={0.05}>SHADOW OF CHAOS: ENEMY ZONE</text>
                </g>
              </g>
            )}
          </g>
        );
      }

      return null;
    });
  }, [props.zones, s.deploymentId, s.players, s.objectives, W, H]);

  const unitStatusMap = useMemo(() => {
    const map = new Map<string, {
      hasFlowOfMagic: boolean;
      unitInFlow: boolean;
      isDaemon: boolean;
      unitInShadow: boolean;
      enemyInShadow: boolean;
      hasPsychicWep: boolean;
      hasStealth: boolean;
      hasLoneOp: boolean;
      loRange: number | null;
      isInfBeastOp: boolean;
      hasCover: boolean;
    }>();

    // Precompute terrain bounding boxes once for fast spatial culling
    const terrainWithBoxes = s.terrain
      .filter((t) => t.category !== 'exposed')
      .map((t) => {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of t.poly) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        return { t, minX, maxX, minY, maxY };
      });

    for (const u of s.units) {
      if (!onBoard(u)) continue;
      const ms = alive(u);
      const unitHasFlow = hasFlowOfMagic(s, u.owner);
      const unitInFlow = unitHasFlow && inFlow(s, u);
      const isDaemon = isDaemonUnit(u) && isDaemonsArmy(s, u.owner);
      const unitInShadow = isDaemon && isUnderShadowOfChaos(s, u.owner, u);
      const enemyInShadow = !isDaemon && isDaemonsArmy(s, other(u.owner)) && isUnderShadowOfChaos(s, other(u.owner), u);
      const hasPsychicWep = ms.some((m) => m.weapons?.some((w) => w.profiles?.some((p) => p.abilities?.includes('psychic'))));
      const uFlags = unitFlags(s, u);
      const isInfBeastOp = isInfantryBeastLoneOpActive(s, u);
      const loRange = getUnitLoneOpRange(s, u);
      const hasStealth = !!(u.core.stealth || uFlags.stealth || u.buffs?.some((b) => b.kind === 'smoke'));
      const hasLoneOp = loRange !== null;
      const isInfantryLike = unitIsInfantryLike(u);
      const hasCover = !!(
        u.buffs?.some((b) => b.kind === 'cover' || b.kind === 'smoke') ||
        (isInfantryLike && ms.some((m) => {
          const mr = m.hl ? Math.max(m.r, m.hw ?? m.r) + (m.hl ?? 0) : m.r;
          return terrainWithBoxes.some(({ t, minX, maxX, minY, maxY }) => {
            if (m.x + mr < minX || m.x - mr > maxX || m.y + mr < minY || m.y - mr > maxY) return false;
            return bodyTouchesPoly(m, 0, t.poly);
          });
        }))
      );
      map.set(u.id, {
        hasFlowOfMagic: unitHasFlow,
        unitInFlow,
        isDaemon,
        unitInShadow,
        enemyInShadow,
        hasPsychicWep,
        hasStealth,
        hasLoneOp,
        loRange,
        isInfBeastOp,
        hasCover,
      });
    }
    return map;
  }, [s]);

  const untargetableModelIds = useMemo(() => {
    const set = new Set<string>();
    if (!s || props.viewer === undefined) return set;
    const selectedUnit = props.selected ? s.units.find((x) => x.id === props.selected) : null;
    const selAlive = selectedUnit && selectedUnit.owner === props.viewer ? alive(selectedUnit) : null;
    const isTargetingActive = s.phase === 'shooting' || (props.targets && props.targets.length > 0);
    if (!isTargetingActive || drag.current || localDraft || props.draft) return set;

    const friendlyUnits = s.units.filter((fu) => fu.owner === props.viewer && onBoard(fu));
    const friendlyModels = friendlyUnits.flatMap((fu) => alive(fu));

    for (const u of s.units) {
      if (u.owner === props.viewer || !onBoard(u)) continue;
      const st = unitStatusMap.get(u.id);
      const hasLoneOp = st?.hasLoneOp ?? false;
      const loRange = st?.loRange ?? null;
      const activeRange = loRange ?? 12;

      for (const m of alive(u)) {
        if (selAlive && selAlive.length > 0 && isTargetingActive) {
          // Check Lone Operative first (fast distance check)
          if (hasLoneOp && selAlive.every((sm) => Math.abs(sm.x - m.x) > activeRange || Math.abs(sm.y - m.y) > activeRange || baseDist(sm, m) > activeRange)) {
            set.add(m.id);
            continue;
          }
          // If allowed targets specified, skip non-targets without raycasting
          if (props.targets && props.targets.length > 0 && !props.targets.includes(u.id)) {
            set.add(m.id);
            continue;
          }
          // Distance culling before raycasting: beyond 48"
          if (selAlive.every((sm) => Math.abs(sm.x - m.x) > 48 || Math.abs(sm.y - m.y) > 48)) {
            set.add(m.id);
            continue;
          }
          // Check line of sight from closest friendly model first
          const canBeTargeted = selAlive.some((sm) => modelVisible(s, sm, u, m));
          if (!canBeTargeted) set.add(m.id);
        } else if (hasLoneOp) {
          // Outside active targeting, check Lone Operative with AABB early-out
          const anyFriendlyInRange = friendlyModels.some((fm) => Math.abs(fm.x - m.x) <= activeRange && Math.abs(fm.y - m.y) <= activeRange && baseDist(fm, m) <= activeRange);
          if (!anyFriendlyInRange) set.add(m.id);
        }
      }
    }
    return set;
  }, [s, props.selected, props.viewer, props.targets, unitStatusMap]);

  const engagementRings = useMemo(() => {
    if (!draftUnit || enemyOfDraft === undefined) return [];
    return s.units
      .filter((u) => u.owner !== enemyOfDraft && onBoard(u))
      .flatMap((u) => alive(u).map((m) => ({ id: m.id, m })));
  }, [draftUnit, enemyOfDraft, s.units]);

  const squadNumMap = useMemo(() => {
    const map = new Map<string, number | null>();
    const counts = new Map<string, string[]>();
    for (const u of s.units) {
      const key = `${u.owner}|${u.name}`;
      const arr = counts.get(key) ?? [];
      arr.push(u.id);
      counts.set(key, arr);
    }
    for (const ids of counts.values()) {
      if (ids.length > 1) {
        ids.forEach((id, idx) => map.set(id, idx + 1));
      }
    }
    return map;
  }, [s.units]);

  const hiddenModelIds = useMemo(() => {
    const set = new Set<string>();
    for (const u of s.units) {
      if (!onBoard(u)) continue;
      for (const m of alive(u)) {
        if (isHidden(s, u, m)) set.add(m.id);
      }
    }
    return set;
  }, [s.units, s.terrain]);

  return (
    <>
    <svg
      ref={svgRef}
      viewBox={`${shown.x} ${shown.y} ${shown.w} ${shown.h}`}
      preserveAspectRatio={FIT}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
    >
      <defs>
        <clipPath id="board-clip"><rect x={0} y={0} width={W} height={H} /></clipPath>
        {ground && <pattern id="ground" width="11" height="11" patternUnits="userSpaceOnUse"><image href={ground} width="11" height="11" preserveAspectRatio="none" /></pattern>}
        <pattern id="grid" width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M 6 0 L 0 0 0 6" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="0.04" />
        </pattern>
        <pattern id="ash" width="7" height="7" patternUnits="userSpaceOnUse">
          <rect width="7" height="7" fill="#5d5648" />
          <circle cx="1.2" cy="1.5" r="0.9" fill="#655d4e" /><circle cx="4.8" cy="3.9" r="1.3" fill="#544d40" />
          <circle cx="2.6" cy="5.6" r="0.6" fill="#6b6352" /><circle cx="6.1" cy="0.8" r="0.5" fill="#4f483c" />
          <circle cx="3.5" cy="2.6" r="0.2" fill="#7a705c" /><circle cx="5.9" cy="6.3" r="0.3" fill="#7a705c" />
        </pattern>
        <radialGradient id="vignette" cx="50%" cy="50%" r="75%">
          <stop offset="60%" stopColor="#000" stopOpacity="0" /><stop offset="100%" stopColor="#000" stopOpacity="0.35" />
        </radialGradient>
        <pattern id="tiles" width="1" height="1" patternUnits="userSpaceOnUse">
          <rect width="1" height="1" fill="#6e6658" /><path d="M1 0 L0 0 0 1" fill="none" stroke="#585043" strokeWidth="0.06" />
        </pattern>
        <pattern id="sandbags" width="1" height="0.7" patternUnits="userSpaceOnUse">
          <rect width="1" height="0.7" fill="#7d7350" /><rect x="0.05" y="0.08" width="0.9" height="0.55" rx="0.25" fill="#9a8f63" stroke="#5c5338" strokeWidth="0.05" />
        </pattern>
        <pattern id="ribs" width="0.8" height="0.8" patternUnits="userSpaceOnUse">
          <rect width="0.8" height="0.8" fill="#7a4b2e" /><rect width="0.25" height="0.8" fill="#8d5a38" />
        </pattern>
        <radialGradient id="crater"><stop offset="0" stopColor="#2f2a22" /><stop offset="0.7" stopColor="#4a4336" /><stop offset="1" stopColor="#6d6452" /></radialGradient>
        <linearGradient id="fx-flame" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff3c4" /><stop offset="0.4" stopColor="#fb923c" /><stop offset="1" stopColor="#b91c1c" stopOpacity="0.2" /></linearGradient>
        <radialGradient id="objdisc"><stop offset="0" stopColor="#f1f2f4" /><stop offset="1" stopColor="#8d939c" /></radialGradient>
        <radialGradient id="warp-shadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#c084fc" stopOpacity="0.36" />
          <stop offset="60%" stopColor="#9333ea" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#7e22ce" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="hallowed-ground" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.38" />
          <stop offset="60%" stopColor="#0284c7" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#0369a1" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="power-matrix" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#4ade80" stopOpacity="0.38" />
          <stop offset="60%" stopColor="#16a34a" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#15803d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="fortified-ground" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.38" />
          <stop offset="60%" stopColor="#d97706" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#b45309" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="secured-ground" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#34d399" stopOpacity="0.32" />
          <stop offset="60%" stopColor="#059669" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#047857" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="trapped-ground" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#f87171" stopOpacity="0.4" />
          <stop offset="60%" stopColor="#dc2626" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#991b1b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="supply-cache" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fde047" stopOpacity="0.38" />
          <stop offset="60%" stopColor="#eab308" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#a16207" stopOpacity="0" />
        </radialGradient>

        <pattern id="flow-magic-pattern" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <path d="M 0 0 L 3 3 M 3 0 L 0 3" fill="none" stroke="rgba(34, 211, 238, 0.22)" strokeWidth="0.12" strokeDasharray="0.8 0.4" />
          <circle cx="1.5" cy="1.5" r="0.25" fill="rgba(103, 232, 249, 0.3)" />
        </pattern>
        <pattern id="shadow-chaos-pattern" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
          <path d="M 0 0 L 3 3 M 3 0 L 0 3" fill="none" stroke="rgba(192, 132, 252, 0.22)" strokeWidth="0.12" strokeDasharray="0.8 0.4" />
          <circle cx="1.5" cy="1.5" r="0.25" fill="rgba(216, 180, 254, 0.3)" />
        </pattern>
      </defs>
      {/* the live board, mirrored by the picture-in-picture camera (an SVG <use> of this group) */}
      <g id="board-live">
      {backdrop
        ? <image href={backdrop} x={0} y={0} width={W} height={H} preserveAspectRatio="none" />
        : <rect x={0} y={0} width={W} height={H} fill={ground ? 'url(#ground)' : 'url(#ash)'} />}
      <rect x={0} y={0} width={W} height={H} fill="url(#grid)" />
      {props.zones !== false && showZones && (
        <g clipPath="url(#board-clip)">
          <polygon points={scaledPoly(dep.zones.attacker, W, H).map((p) => `${p.x},${p.y}`).join(' ')} fill={SOFT[attacker]} stroke={COLORS[attacker]} strokeWidth={0.1} strokeDasharray="0.5 0.3" />
          <polygon points={scaledPoly(dep.zones.defender, W, H).map((p) => `${p.x},${p.y}`).join(' ')} fill={SOFT[defender]} stroke={COLORS[defender]} strokeWidth={0.1} strokeDasharray="0.5 0.3" />
        </g>
      )}
      {/* Detachment Territory Auras: Thousand Sons Flow of Magic & Chaos Daemons Shadow of Chaos */}
      {territoryAuras}
      {setUp !== null && <polygon points={zonePoly(s, setUp).map((p) => `${p.x},${p.y}`).join(' ')} fill={COLORS[setUp]} fillOpacity={0.24} stroke={COLORS[setUp]} strokeWidth={0.24} pointerEvents="none" clipPath="url(#board-clip)" />}
      <polygon points={scaledPoly(dep.territory.attacker, W, H).map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth={0.1} strokeDasharray="0.5 0.4" pointerEvents="none" clipPath="url(#board-clip)" />
      {/* the four table quarters (missions and secondaries score by quarter): the two centre lines, faint */}
      <g pointerEvents="none" stroke="rgba(255,255,255,0.32)" strokeWidth={0.08} strokeDasharray="1 0.6">
        <line x1={W / 2} y1={0} x2={W / 2} y2={H} />
        <line x1={0} y1={H / 2} x2={W} y2={H / 2} />
      </g>
      {Array.from({ length: Math.ceil(H / 6) }, (_, i) => (
        <text key={`ty${i}`} x={0.2} y={i * 6 + 0.5} fontSize={0.6} fill="rgba(255,255,255,0.4)" pointerEvents="none">{i * 6}"</text>
      ))}
      {Array.from({ length: Math.floor(W / 6) + 1 }, (_, i) => (
        <text key={`tx${i}`} x={i * 6 + 0.15} y={H - 0.25} fontSize={0.6} fill="rgba(255,255,255,0.4)" pointerEvents="none">{i * 6}"</text>
      ))}
      <StaticTerrainLayer>{terrainEls}</StaticTerrainLayer>
      {quarterGuide && (
        <g className="quarter-guide" pointerEvents="none">
          <title>Quarter scoring: 3 quarters = 3VP, 4 quarters = 6VP. Models within 6" of the centre do not score.</title>
          <line x1={W / 2} y1={0} x2={W / 2} y2={H} stroke="#f5d48a" strokeWidth={0.14} strokeDasharray="0.8 0.45" />
          <line x1={0} y1={H / 2} x2={W} y2={H / 2} stroke="#f5d48a" strokeWidth={0.14} strokeDasharray="0.8 0.45" />
          <circle cx={W / 2} cy={H / 2} r={6} fill="rgba(245,212,138,0.12)" stroke="#f5d48a" strokeWidth={0.16} strokeDasharray="0.65 0.35" />
          {[
            { x: W / 4, y: H / 4, label: 'Q1' },
            { x: W * 3 / 4, y: H / 4, label: 'Q2' },
            { x: W / 4, y: H * 3 / 4, label: 'Q3' },
            { x: W * 3 / 4, y: H * 3 / 4, label: 'Q4' },
          ].map((q) => (
            <g key={q.label} transform={`translate(${q.x} ${q.y})`}>
              <rect x={-0.8} y={-0.52} width={1.6} height={1.04} rx={0.3} fill="rgba(20,18,14,0.82)" stroke="#f5d48a" strokeWidth={0.07} />
              <text y={0.2} textAnchor="middle" fontSize={0.7} fontWeight={900} fill="#f5d48a">{q.label}</text>
            </g>
          ))}
          <g transform={`translate(${W / 2} ${H / 2 - 6.55})`}>
            <rect x={-3.1} y={-0.42} width={6.2} height={0.84} rx={0.25} fill="rgba(20,18,14,0.88)" stroke="#f5d48a" strokeWidth={0.06} />
            <text y={0.16} textAnchor="middle" fontSize={0.46} fontWeight={800} fill="#f5d48a">6" FROM CENTRE: NO SCORE</text>
          </g>
        </g>
      )}
      {props.edgeGuide !== undefined && props.edgeGuide > 0 && props.edgeGuide * 2 < Math.min(W, H) && (
        <g pointerEvents="none">
          <rect x={props.edgeGuide} y={props.edgeGuide} width={W - props.edgeGuide * 2} height={H - props.edgeGuide * 2}
            fill="none" stroke="#f5d48a" strokeWidth={0.16} strokeDasharray="0.65 0.35" />
          <text x={props.edgeGuide + 0.35} y={props.edgeGuide + 0.95} fontSize={0.72} fill="#f5d48a" stroke="#111" strokeWidth={0.12} paintOrder="stroke" fontWeight={900}>
            {props.edgeGuide}" FROM EDGE
          </text>
        </g>
      )}
      {props.zoneGuide && (
        <g pointerEvents="none">
          <polygon points={props.zoneGuide.poly.map((p) => `${p.x},${p.y}`).join(' ')} fill="none"
            stroke="rgba(239,68,68,0.18)" strokeWidth={props.zoneGuide.distance * 2} strokeLinejoin="round" />
          <polygon points={props.zoneGuide.poly.map((p) => `${p.x},${p.y}`).join(' ')} fill="none"
            stroke="rgba(252,165,165,0.8)" strokeWidth={0.13} strokeDasharray="0.55 0.3" />
          <text x={props.zoneGuide.poly[0].x + 0.35} y={props.zoneGuide.poly[0].y + 0.95} fontSize={0.72}
            fill="#fecaca" stroke="#111" strokeWidth={0.12} paintOrder="stroke" fontWeight={900}>
            {props.zoneGuide.distance}" FROM ENEMY DEPLOYMENT ZONE
          </text>
        </g>
      )}
      {s.units.filter((u) => u.homer && u.status === 'reserves').map((u) => (
        <g key={'homer-' + u.id} pointerEvents="none">
          <circle cx={u.homer!.x} cy={u.homer!.y} r={3} fill="none" stroke={u.owner ? 'var(--p1)' : 'var(--p0)'} strokeWidth={0.15} strokeDasharray="0.5 0.3" />
          <circle cx={u.homer!.x} cy={u.homer!.y} r={0.7} fill={u.owner ? 'var(--p1)' : 'var(--p0)'} stroke="#fff" strokeWidth={0.15} />
          <text x={u.homer!.x} y={u.homer!.y - 1.2} textAnchor="middle" fontSize={0.9} fill="#fff" stroke="#000" strokeWidth={0.12} paintOrder="stroke">Homer</text>
        </g>
      ))}
      {props.goals?.map((g) => (
        <g key={'goal-' + g.id} pointerEvents="none" className="goal">
          {g.areas.map((a, i) => <polygon key={i} points={a.map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(245,212,138,0.10)" stroke="#f5d48a" strokeWidth={0.18} strokeDasharray="0.9 0.5" />)}
          {g.circles.map((c, i) => <circle key={i} cx={c.x} cy={c.y} r={c.r} fill="none" stroke="#f5d48a" strokeWidth={0.16} strokeDasharray="0.7 0.4" />)}
          {g.objectives.map((oid) => {
            const o = s.objectives.find((x) => x.id === oid);
            if (!o) return null;
            return (
              <g key={oid}>
                <rect x={0} y={0} width={W} height={H} fill="#f5d48a" mask={`url(#objm-${o.id})`} className="goal-ring" />
                <g transform={`translate(${o.x} ${o.y + 4.1})`}>
                  <rect x={-2.8} y={-0.36} width={5.6} height={0.72} rx={0.34} fill="rgba(60,40,0,0.9)" stroke="#f5d48a" strokeWidth={0.05} />
                  <text y={0.15} fontSize={0.4} textAnchor="middle" fill="#f5d48a" fontWeight={800}>{g.name.length > 24 ? g.name.slice(0, 23) + '…' : g.name}</text>
                </g>
              </g>
            );
          })}
        </g>
      ))}
      {s.objectives.map((o, i) => {
        const [a, b] = control[i];
        // the colour follows the models standing there now (the game fixes control at the end of each phase, so
        // o.controller lags while units move); a secured objective stays its holder's until the other side has more
        const sec = o.secured;
        const ctrl: PlayerId | null = sec != null && (sec === 0 ? b <= a : a <= b) ? sec : a > b ? 0 : b > a ? 1 : null;
        // the objective's area: the terrain baseplate it stands on, or a 3" circle round a marker in the open
        const polys = objectivePolys(s, o);
        const xs = polys.flat().map((p) => p.x), ys = polys.flat().map((p) => p.y);
        const top = Math.min(...ys);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const bannerY = top > 1.8 ? top - 0.55 : Math.max(...ys) + 1.25;
        const label = o.type === 'home' ? 'HOME' : o.type === 'central' ? 'CENTRE' : 'OBJ';
        const effects = getObjectiveEffects(s, o);

        const pendingAction = s.pendingActions?.find((x) => x.objId === o.id);
        const isContested = a > 0 && a === b && ctrl === null;
        const isInProgress = !!pendingAction || isContested;
        const pendingActionDef = pendingAction ? MISSIONS.actions[pendingAction.action] : null;
        const pendingTheme = pendingAction ? getPlayerFactionTheme(s, pendingAction.player) : null;

        const isSecured = o.secured != null;
        const isCleansed = s.players.some((p) => p.sec?.cleansed?.some((x) => x.objId === o.id));
        const isConsecrated = s.players.some((p) => p.mission?.consecrated?.includes(o.id));
        const isDecoyed = s.players.some((p) => p.mission?.decoyed?.includes(o.id));
        const isTriangulated = s.players.some((p) => p.mission?.triangulated?.includes(o.id));
        const isCompleted = isSecured || isCleansed || isConsecrated || isDecoyed || isTriangulated;
        const isTemptingTarget = s.players.some((p) => p.secActive?.includes('a-tempting-target') && p.sec?.temptingTarget === o.id);

        return (
          <g key={o.id} pointerEvents="none">
            {/* the objective: all plates under the marker as one shape. Held: tinted in the holder's army colour;
                the edge is one thin line round the outside (a mask keeps only what lies outside every plate). */}
            <defs>
              <mask id={`objm-${o.id}`} maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}>
                {polys.map((p, k) => <polygon key={'w' + k} points={p.map((q) => `${q.x},${q.y}`).join(' ')} fill="#fff" stroke="#fff" strokeWidth={0.3} strokeLinejoin="round" />)}
                {polys.map((p, k) => <polygon key={'b' + k} points={p.map((q) => `${q.x},${q.y}`).join(' ')} fill="#000" />)}
              </mask>
            </defs>
            {showObjAreas && ctrl !== null && (
              <g opacity={0.22}>{polys.map((p, k) => <polygon key={'f' + k} points={p.map((q) => `${q.x},${q.y}`).join(' ')} fill={COLORS[ctrl]} />)}</g>
            )}
            {showObjAreas && <rect x={0} y={0} width={W} height={H} fill={ctrl === null ? '#f5b83d' : COLORS[ctrl]} opacity={ctrl === null ? 0.75 : 1} mask={`url(#objm-${o.id})`} />}

            {/* effects on the objective itself (Secured, Blighted …) are named in its banner; only auras reaching
                past it get a faint ring */}
            {effects.filter((eff) => eff.radius > 3).map((eff) => (
              <g key={eff.id}>
                <circle cx={o.x} cy={o.y} r={eff.radius} fill="none" stroke={eff.color} strokeWidth={0.07} strokeDasharray="0.5 0.4" opacity={0.55} />
                <text x={o.x + eff.radius - 0.25} y={o.y - 0.2} fontSize={0.42} fill={eff.color} fontWeight={800} textAnchor="end" stroke="#000" strokeWidth={0.08} paintOrder="stroke" opacity={0.8}>
                  {eff.radius}"
                </text>
              </g>
            ))}

            {/* In-Progress Animated Dashed Halo */}
            {isInProgress && (
              <circle
                cx={o.x} cy={o.y} r={1.16}
                fill="none"
                stroke={pendingAction ? pendingTheme!.primary : '#f59e0b'}
                strokeWidth={0.15}
                strokeDasharray="0.32 0.18"
                className={isContested ? 'obj-contested-pulse' : 'obj-inprogress-pulse'}
              />
            )}

            {/* Completed Glow Halo */}
            {isCompleted && (
              <circle
                cx={o.x} cy={o.y} r={1.06}
                fill="none"
                stroke={ctrl !== null ? COLORS[ctrl] : '#10b981'}
                strokeWidth={0.16}
                className="obj-completed-glow"
              />
            )}

            {isTemptingTarget && (
              <g pointerEvents="none">
                <circle cx={o.x} cy={o.y} r={1.38} fill="none" stroke="#ea580c" strokeWidth={0.22} strokeDasharray="0.36 0.18" className="obj-inprogress-pulse" />
                <circle cx={o.x} cy={o.y} r={1.68} fill="none" stroke="rgba(234, 88, 12, 0.55)" strokeWidth={0.08} />
              </g>
            )}
            <circle cx={o.x} cy={o.y} r={0.79} fill="url(#objdisc)" stroke="#111" strokeWidth={0.08} />
            <circle cx={o.x} cy={o.y} r={0.55} fill="none" stroke={ctrl === null ? '#555' : COLORS[ctrl]} strokeWidth={0.18} />
            <text x={o.x} y={o.y + 0.27} fontSize={0.75} textAnchor="middle" fill="#111" fontWeight={900}>{i + 1}</text>
            
            {/* Completed Check Badge */}
            {isCompleted && (
              <g>
                <circle cx={o.x + 1.15} cy={o.y - 0.75} r={0.62} fill="rgba(12,13,16,0.92)" stroke="#10b981" strokeWidth={0.08} />
                <SvgIcon name="check" x={o.x + 1.15} y={o.y - 0.75} size={0.7} color="#10b981" />
              </g>
            )}
            {o.secured != null && !isCompleted && <g><circle cx={o.x + 1.15} cy={o.y - 0.75} r={0.62} fill="rgba(12,13,16,0.9)" stroke={COLORS[o.secured]} strokeWidth={0.08} /><SvgIcon name="hold" x={o.x + 1.15} y={o.y - 0.75} size={0.8} color={COLORS[o.secured]} /></g>}
            {o.warded != null && <g><circle cx={o.x + 1.15} cy={o.y + 0.75} r={0.55} fill="rgba(12,13,16,0.9)" stroke={COLORS[o.warded]} strokeWidth={0.08} /><text x={o.x + 1.15} y={o.y + 0.95} fontSize={0.62} textAnchor="middle" fill={COLORS[o.warded]} fontWeight={900}>W</text></g>}
            {isTemptingTarget && <g pointerEvents="none"><circle cx={o.x - 1.15} cy={o.y - 0.75} r={0.62} fill="#ea580c" stroke="#fff" strokeWidth={0.08} /><text x={o.x - 1.15} y={o.y - 0.61} fontSize={0.34} textAnchor="middle" fill="#fff" fontWeight={900}>5VP</text></g>}
            
            {(() => {
              const subTag = isTemptingTarget
                ? { text: 'TEMPTING TARGET (5VP)', fill: 'rgba(234,88,12,0.95)', stroke: '#fff', textFill: '#fff', letterSpacing: 0.02 }
                : pendingAction
                ? { text: `ACTION: ${pendingActionDef?.name?.toUpperCase() ?? 'IN PROGRESS'}`, fill: 'rgba(14,16,20,0.92)', stroke: pendingTheme!.primary, textFill: pendingTheme!.primary, letterSpacing: 0 }
                : isContested
                ? { text: 'CONTESTED', fill: 'rgba(14,16,20,0.92)', stroke: '#f59e0b', textFill: '#f59e0b', letterSpacing: 0 }
                : isCompleted && !effects.some((eff) => /SECURED|CLEANSED|CONSECRATED/.test(eff.title) && eff.title.includes(isSecured ? 'SECURED' : isCleansed ? 'CLEANSED' : 'CONSECRATED'))
                ? { text: isSecured ? 'SECURED' : isCleansed ? 'CLEANSED' : isConsecrated ? 'CONSECRATED' : 'COMPLETED', fill: 'rgba(14,16,20,0.92)', stroke: '#10b981', textFill: '#10b981', letterSpacing: 0 }
                : null;

              const actW = subTag ? Math.max(3.2, Math.min(6.2, subTag.text.length * 0.17 + 0.7)) : 0;
              const actFontSize = subTag ? (subTag.text.length > 24 ? 0.22 : subTag.text.length > 16 ? 0.25 : 0.28) : 0.28;
              const subTagY = top > 2.0 ? -0.65 : 0.65;

              return (
                <g transform={`translate(${cx} ${bannerY})`}>
                  <rect x={-1.6} y={-0.38} width={3.2} height={0.72} rx={0.34} fill="rgba(12,13,16,0.85)" stroke={ctrl === null ? '#f5b83d' : COLORS[ctrl]} strokeWidth={0.05} />
                  <text x={-1.4} y={0.15} fontSize={0.4} fill="#f5b83d" fontWeight={800}>{label}</text>
                  <text x={1.45} y={0.15} fontSize={0.4} textAnchor="end" fontWeight={800}>
                    <tspan fill={COLORS[0]}>{a}</tspan><tspan fill="#aaa"> : </tspan><tspan fill={COLORS[1]}>{b}</tspan>
                  </text>
                  {subTag && (
                    <g transform={`translate(0 ${subTagY})`}>
                      <rect x={-actW / 2} y={-0.29} width={actW} height={0.58} rx={0.24} fill={subTag.fill} stroke={subTag.stroke} strokeWidth={0.07} />
                      <text x={0} y={0.12} fontSize={actFontSize} textAnchor="middle" fill={subTag.textFill} fontWeight={900} letterSpacing={subTag.letterSpacing}>
                        {subTag.text}
                      </text>
                    </g>
                  )}
                </g>
              );
            })()}

            {/* Detachment territory effects: one short chip (the rings show the areas; the full text is the tooltip) */}
            {effects.length > 0 && (() => {
              const label = effects.map((eff) => eff.title.replace(/\s*\(.*\)$/, '')).join(', ');
              const badgeW = Math.min(W - 1, 0.75 + label.length * 0.2);
              const clampedX = Math.max(badgeW / 2 + 0.5, Math.min(W - badgeW / 2 - 0.5, cx));
              const badgeY = top > 2.8 ? bannerY - 0.7 : bannerY + 1.5;
              return (
                <g transform={`translate(${clampedX} ${badgeY})`}>
                  <title>{effects.map((eff) => `${eff.title}: ${eff.desc}`).join('\n')}</title>
                  <rect x={-badgeW / 2} y={-0.28} width={badgeW} height={0.56} rx={0.24} fill={effects[0].badgeBg} stroke={effects[0].badgeBorder} strokeWidth={0.07} />
                  <text x={0} y={0.11} fontSize={0.32} textAnchor="middle" fill="#ffffff" fontWeight={900}>{label}</text>
                </g>
              );
            })()}
          </g>
        );
      })}
      {s.markers.map((m) => (
        <g key={m.id} transform={`translate(${m.x} ${m.y})`} pointerEvents="none">
          <rect x={-0.55} y={-0.55} width={1.1} height={1.1} rx={0.15} transform="rotate(45)" fill={COLORS[m.owner]} stroke="#fff" strokeWidth={0.12} />
          <text y={0.22} fontSize={0.6} textAnchor="middle" fill="#fff" fontWeight={900}>{m.kind === 'trap' ? '!' : m.kind === 'locate' ? 'L' : m.kind === 'consecrate' ? '+' : ''}</text>
        </g>
      ))}
      {s.players.flatMap((P, pi) => (P.tunnels ?? []).map((t, i) => (
        <g key={`tunnel${pi}-${i}`} transform={`translate(${t.x} ${t.y})`} pointerEvents="none">
          <circle r={0.8} fill="rgba(12,14,18,0.85)" stroke={COLORS[pi]} strokeWidth={0.15} />
          <text y={0.22} fontSize={0.6} textAnchor="middle" fill="#fff" fontWeight={900}>T</text>
        </g>
      )))}
      {s.units.filter((u) => u.dsMarker && u.status === 'board').map((u) => {
        const markerPt = (liveMarkerPos?.unitId === u.id ? liveMarkerPos.pt : u.dsMarker)!;
        return (
          <g
            key={`ds-${u.id}`}
            transform={`translate(${markerPt.x} ${markerPt.y})`}
            pointerEvents="auto"
            style={{ cursor: 'grab' }}
            onPointerDown={(e) => startDsMarkerDrag(e, u.id, markerPt)}
          >
            {/* 6" Blast Zone area with glowing fiery radial overlay */}
            <circle r={6} fill="rgba(234, 88, 12, 0.2)" stroke="#ea580c" strokeWidth={0.16} strokeDasharray="0.8 0.4" />
            <circle r={5.9} fill="none" stroke="#f97316" strokeWidth={0.06} opacity={0.6} />
            {/* Crosshair lines extending across the 6" circle */}
            <line x1={-6} y1={0} x2={6} y2={0} stroke="#ea580c" strokeWidth={0.08} strokeDasharray="0.5 0.5" opacity={0.7} />
            <line x1={0} y1={-6} x2={0} y2={6} stroke="#ea580c" strokeWidth={0.08} strokeDasharray="0.5 0.5" opacity={0.7} />
            {/* Concentric targeting beacon rings */}
            <circle r={2} fill="none" stroke="#fdba74" strokeWidth={0.08} strokeDasharray="0.4 0.3" opacity={0.6} />
            <circle r={1.0} fill="rgba(15, 23, 42, 0.9)" stroke="#f97316" strokeWidth={0.16} />
            <circle r={0.3} fill="#ef4444" />
            {/* Central Target Reticle */}
            <circle r={0.45} fill="#ea580c" stroke="#fed7aa" strokeWidth={0.07} />
            <line x1={-0.35} y1={0} x2={0.35} y2={0} stroke="#fff" strokeWidth={0.07} />
            <line x1={0} y1={-0.35} x2={0.35} y2={0.35} stroke="#fff" strokeWidth={0.07} />
            <circle r={0.14} fill="#fff" />
            {/* Badge Label */}
            <g transform="translate(0, -6.4)">
              <rect x={-3.2} y={-0.45} width={6.4} height={0.9} rx={0.3} fill="rgba(12, 14, 18, 0.92)" stroke="#ea580c" strokeWidth={0.1} />
              <text y={0.18} fontSize={0.42} textAnchor="middle" fill="#ffedd5" fontWeight={800} letterSpacing="0.03em">
                DEATHSTRIKE TARGET (6" BLAST)
              </text>
            </g>
          </g>
        );
      })}
      {s.pendingActions.map((a) => {
        const u = s.units.find((x) => x.id === a.unitId);
        const ms = u ? alive(u) : [];
        if (!ms.length) return null;
        const c = { x: ms.reduce((q, m) => q + m.x, 0) / ms.length, y: Math.min(...ms.map((m) => m.y - m.r)) };
        const actTheme = getPlayerFactionTheme(s, a.player);
        const actDef = MISSIONS.actions[a.action];
        return (
          <g key={a.unitId + a.action} pointerEvents="none">
            <rect x={c.x - 2.4} y={c.y - 1.25} width={4.8} height={0.76} rx={0.35} fill="rgba(12,14,18,0.92)" stroke={actTheme.primary} strokeWidth={0.08} />
            <text x={c.x} y={c.y - 0.74} fontSize={0.38} textAnchor="middle" fill={actTheme.primary} fontWeight={800}>
              {actDef?.name?.toUpperCase() ?? 'ACTION'}...
            </text>
          </g>
        );
      })}
      {props.rings?.map((r, i) => (
        <circle key={`r${i}`} cx={r.c.x} cy={r.c.y} r={r.r} fill="none" stroke={r.color} strokeWidth={0.08} strokeDasharray={r.dash ? '0.35 0.25' : undefined} />
      ))}
      {props.asks && s.objectives.map((o, i) => props.asks!.ids.includes(o.id) && (
        <g key={`ask${o.id}`} className={`ask-obj ${props.asks!.on.includes(o.id) ? 'on' : ''}`} pointerEvents="none">
          <circle cx={o.x} cy={o.y} r={1.6} strokeWidth={0.16} />
          <text x={o.x} y={o.y + 0.62} fontSize={1.8} textAnchor="middle">{i + 1}</text>
        </g>
      ))}
      {props.losLines?.map((l, i) => (
        <line key={`los${i}`} x1={l.a.x} y1={l.a.y} x2={l.b.x} y2={l.b.y} stroke={l.cover ? '#fbbf24' : '#86efac'} strokeWidth={0.07} strokeDasharray="0.3 0.2" opacity={0.85} pointerEvents="none" />
      ))}
      {props.aims?.map(([from, to]) => {
        const a = units.find((u) => u.id === from), b = units.find((u) => u.id === to);
        const am = a ? alive(a) : [], bm = b ? alive(b) : [];
        if (!a || !b || !am.length || !bm.length) return null;
        const pa = am.map((m) => posOf(a, m.id, m));
        const c = { x: pa.reduce((q, p) => q + p.x, 0) / pa.length, y: pa.reduce((q, p) => q + p.y, 0) / pa.length };
        // the lock sits on the target's nearest model
        const t = bm.map((m) => ({ ...posOf(b, m.id, m), r: m.r })).reduce((x, y) => (Math.hypot(x.x - c.x, x.y - c.y) <= Math.hypot(y.x - c.x, y.y - c.y) ? x : y));
        const d = Math.hypot(t.x - c.x, t.y - c.y), R = t.r + 0.22;
        if (d < R + 0.3) return null;
        const theme = getPlayerFactionTheme(s, a.owner);
        const beam = { x1: c.x, y1: c.y, x2: t.x - ((t.x - c.x) / d) * R, y2: t.y - ((t.y - c.y) / d) * R, strokeLinecap: 'round' as const };
        // a ring and four ticks
        const lock = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => `M ${t.x + x * (R - 0.18)} ${t.y + y * (R - 0.18)} L ${t.x + x * (R + 0.3)} ${t.y + y * (R + 0.3)}`).join(' ')
          + ` M ${t.x + R} ${t.y} A ${R} ${R} 0 1 0 ${t.x - R} ${t.y} A ${R} ${R} 0 1 0 ${t.x + R} ${t.y}`;
        return (
          <g key={`aim${from}${to}`} className="aim-line" pointerEvents="none" fill="none">
            <line {...beam} stroke="#0b1220" strokeWidth={0.26} />
            <line {...beam} stroke={theme.primary} strokeWidth={0.18} />
            <line {...beam} stroke={theme.secondary} strokeWidth={0.06} />
            <circle cx={c.x} cy={c.y} r={0.2} fill={theme.primary} stroke="#0b1220" strokeWidth={0.08} />
            <path d={lock} stroke="#0b1220" strokeWidth={0.24} />
            <path d={lock} stroke={theme.secondary} strokeWidth={0.1} />
          </g>
        );
      })}
      {/* engagement range of enemies while moving */}
      {engagementRings.map(({ id, m }) => (
        <BaseShape key={`e${id}`} m={m} p={m} grow={RULES.engagementRange} fill="rgba(239,68,68,0.08)" stroke="rgba(239,68,68,0.55)" strokeWidth={0.06} strokeDasharray="0.3 0.15" />
      ))}
      {units.map((u) => {
        const isDraft = !!(localDraft ?? draft) && draftUnit === u.id;
        const squadNum = squadNumMap.get(u.id) ?? null;
        const isSel = props.selected === u.id;
        const isTarget = props.targets?.includes(u.id) || props.marked?.includes(u.id);
        const isPicked = props.picked?.includes(u.id);
        const isMovable = props.movable?.includes(u.id);
        const spotted = spotIds.has(u.id);
        const col = COLORS[u.owner];
        const uTheme = getUnitFactionTheme(s, u);
        const ms = u.models.filter((m) => !m.dead || isDyingModel(u, m, fx, now));
        const pts = ms.map((m) => posOf(u, m.id, m));
        const cx = pts.reduce((a, p) => a + p.x, 0) / Math.max(1, pts.length);
        const minY = Math.min(...pts.map((p, i) => p.y - ms[i].r));
        const riled = props.riled?.includes(u.id);
        const tags = props.buffTags?.[u.id];
        const st = unitStatusMap.get(u.id);
        const hasFlowOfMagic = st?.hasFlowOfMagic ?? false;
        const unitInFlow = st?.unitInFlow ?? false;
        const unitInShadow = st?.unitInShadow ?? false;
        const enemyInShadow = st?.enemyInShadow ?? false;
        const hasPsychicWep = st?.hasPsychicWep ?? false;
        const hasStealth = st?.hasStealth ?? false;
        const hasLoneOp = st?.hasLoneOp ?? false;
        const hasCover = st?.hasCover ?? false;
        const isInfBeastOp = st?.isInfBeastOp ?? false;
        const loRange = st?.loRange ?? null;
        return (
          <g key={u.id}>
            {isDraft && ms.map((m) => {
              const p = (localDraft ?? draft)!.get(m.id);
              if (!p || p.length < 2) return null;
              const used = pathLen(p);
              const maxAllowed = maxFor ? maxFor(m.id) : 999;
              const exceeds = used > maxAllowed + 0.05;
              const isBad = props.bad?.includes(m.id) || exceeds;
              const strokeColor = isBad ? '#ef4444' : '#10b981';
              return (
                <g key={`g${m.id}`} pointerEvents="none">
                  <BaseShape m={m} p={p[0]} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth={0.06} strokeDasharray="0.2 0.15" />
                  <polyline
                    points={p.map((q) => `${q.x},${q.y}`).join(' ')}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={isBad ? 0.11 : 0.08}
                    strokeDasharray={isBad ? '0.35 0.18' : undefined}
                  />
                  {maxFor && (solo.includes(m.id) || ms.length <= 4 || ms.indexOf(m) === 0) && (
                    <circle
                      cx={p[0].x}
                      cy={p[0].y}
                      r={maxAllowed + m.r}
                      fill="none"
                      stroke={exceeds ? '#ef4444' : 'rgba(245,184,61,0.45)'}
                      strokeWidth={0.06}
                      strokeDasharray="0.3 0.2"
                    />
                  )}
                </g>
              );
            })}
            {ms.map((m, i) => {
              const p = pts[i];
              // off-screen models are left out (panning stays smooth on phones), measured against the view actually
              // shown with half a screen to spare: a pan or a camera move before the next redraw must not leave units
              // invisible
              const mx = Math.max(3.5, shown.w / 2), my = Math.max(3.5, shown.h / 2);
              if (p.x < shown.x - mx || p.x > shown.x + shown.w + mx || p.y < shown.y - my || p.y > shown.y + shown.h + my) {
                return null;
              }
              const bad = props.bad?.includes(m.id);
              const isSolo = isDraft && solo.includes(m.id);
              const flinch = modelFlinch(u, m, fx, now);
              const disp = getModelDisplayWounds(u, m, fx, now);
              const isEnemy = u.owner !== props.viewer;
              const isUntargetable = isEnemy && untargetableModelIds.has(m.id);
              const isModelHidden = isDraft ? isHidden(s, u, m) : hiddenModelIds.has(m.id);
              return (
                <ModelToken
                  key={m.id}
                  u={u}
                  m={m}
                  p={p}
                  isDraft={isDraft}
                  squadNum={squadNum}
                  isSel={isSel}
                  isTarget={!!isTarget}
                  isPicked={!!isPicked}
                  isMovable={!!isMovable}
                  isSolo={isSolo}
                  isUntargetable={isUntargetable}
                  isModelHidden={isModelHidden}
                  bad={bad ?? false}
                  col={col}
                  uTheme={uTheme}
                  pickCol={pickCol}
                  aim={aimedBy.get(u.id)}
                  acting={acting.has(u.id)}
                  unitInFlow={unitInFlow}
                  unitInShadow={unitInShadow}
                  hasStealth={hasStealth}
                  hasLoneOp={hasLoneOp}
                  loRange={loRange}
                  isInfBeastOp={isInfBeastOp}
                  riled={riled ?? false}
                  isNoLos={props.noLos?.includes(m.id)}
                  flinch={flinch ?? undefined}
                  wounds={disp.wounds}
                  low={disp.low}
                  fading={disp.fading}
                  onPointerDown={handlePointerDownModel}
                />
              );
            })}
            {spotted && pts.length > 0 && (() => {
              // a ring round the whole unit in its player's colour: a thin solid line with a dark edge (owner: not thick, not faded)
              const cy0 = pts.reduce((a, q) => a + q.y, 0) / pts.length;
              const R = Math.min(14, Math.max(...pts.map((q, i) => Math.hypot(q.x - cx, q.y - cy0) + ms[i].r)) + 0.7);
              return (
                <g pointerEvents="none" className="spot-ring">
                  <circle cx={cx} cy={cy0} r={R} fill="none" stroke="#0b1220" strokeWidth={0.18} />
                  <circle cx={cx} cy={cy0} r={R} fill="none" stroke={col} strokeWidth={0.1} />
                </g>
              );
            })()}
            {pts.length > 0 && (() => {
              // while a unit is dragged, each model carries its own pill above its base: start the stack above those
              let curY = minY - (isDraft && maxFor ? 0.85 : 0);
              const elements: React.ReactNode[] = [];

              // 1. Unit Name
              const showName = isSel || isPicked || isDraft || spotted || vb.w < 30;
              if (showName) {
                curY -= 0.35;
                const squadSuffix = squadNum !== null ? ` #${squadNum}` : '';
                const baseName = u.name.length > 18 ? u.name.slice(0, 17) + '…' : u.name;
                elements.push(
                  <text
                    key="name"
                    x={cx}
                    y={curY}
                    fontSize={Math.min(0.56, fs * 0.85)}
                    textAnchor="middle"
                    fill={isTarget ? '#fde68a' : '#fff'}
                    stroke="#000"
                    strokeWidth={0.12}
                    paintOrder="stroke"
                    pointerEvents="none"
                    fontWeight={700}
                  >
                    {baseName}{squadSuffix}{u.battleShocked ? ' !' : ''}
                  </text>
                );
              }

              // 2. Distance / Target Badges (props.badges)
              const uBadges = props.badges?.[u.id];
              if (uBadges && uBadges.length > 0) {
                curY -= 0.44;
                const bCount = Math.min(uBadges.length, 3);
                elements.push(
                  <g key="badges" transform={`translate(${cx} ${curY})`} pointerEvents="none">
                    {uBadges.slice(0, 3).map((b, i) => {
                      const bOffset = (i - (bCount - 1) / 2) * 2.6;
                      const bText = b.length > 15 ? b.slice(0, 14) + '…' : b;
                      const pillW = Math.max(1.6, Math.min(2.5, bText.length * 0.16 + 0.5));
                      return (
                        <g key={i} transform={`translate(${bOffset} 0)`}>
                          <rect
                            x={-pillW / 2}
                            y={-0.20}
                            width={pillW}
                            height={0.40}
                            rx={0.20}
                            fill="rgba(18, 20, 23, 0.92)"
                            stroke="#F59E0B"
                            strokeWidth={0.04}
                          />
                          <text
                            y={0.07}
                            fontSize={0.24}
                            textAnchor="middle"
                            fill="#FDE68A"
                            fontWeight={800}
                          >
                            {bText}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              }

              // 4. Tactical Tags (Stealth, Cover, Lone Op)
              if ((isSel || isPicked || isTarget) && (hasStealth || hasLoneOp || hasCover || isInfBeastOp)) {
                const tacticalTags: { text: string; color: string; border: string; bg: string; icon: 'stealth' | 'shield' | 'radar' }[] = [];
                if (hasStealth) tacticalTags.push({ text: 'Stealth −1 Hit', color: '#38bdf8', border: '#38bdf8', bg: '#090d16', icon: 'stealth' });
                if (hasCover) tacticalTags.push({ text: 'Cover −1 BS', color: '#4ade80', border: '#4ade80', bg: '#090d16', icon: 'shield' });
                if (isInfBeastOp) tacticalTags.push({ text: 'Lone Op 15" (Beast)', color: '#34d399', border: '#34d399', bg: '#090d16', icon: 'stealth' });
                else if (hasLoneOp) tacticalTags.push({ text: 'Lone Op 12"', color: '#fbbf24', border: '#fbbf24', bg: '#090d16', icon: 'radar' });
                if (tacticalTags.length > 0) {
                  curY -= 0.50;
                  const tCount = tacticalTags.length;
                  const pillW = 2.9;
                  const pillSpacing = pillW + 0.35;
                  elements.push(
                    <g key="tacticalTags" transform={`translate(${cx} ${curY})`} pointerEvents="none">
                      {tacticalTags.map((tag, i) => {
                        const off = (i - (tCount - 1) / 2) * pillSpacing;
                        return (
                          <g key={tag.text} transform={`translate(${off} 0)`}>
                            <rect
                              x={-pillW / 2}
                              y={-0.23}
                              width={pillW}
                              height={0.46}
                              rx={0.23}
                              fill="#090d16"
                              stroke={tag.border}
                              strokeWidth={0.06}
                            />
                            <SvgIcon name={tag.icon} x={-pillW / 2 + 0.35} y={0} size={0.30} color={tag.color} />
                            <text
                              x={0.16}
                              y={0.07}
                              fontSize={0.23}
                              textAnchor="middle"
                              fill={tag.color}
                              fontWeight={900}
                              stroke="#000"
                              strokeWidth={0.03}
                              paintOrder="stroke"
                            >
                              {tag.text}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                }
              }

              // 5. BATTLE-SHOCKED (Compact pill)
              if (u.battleShocked) {
                curY -= 0.48;
                elements.push(
                  <g key="battleShocked" transform={`translate(${cx} ${curY})`} pointerEvents="none">
                    <rect x={-1.7} y={-0.22} width={3.4} height={0.44} rx={0.22} fill="#4c1d95" stroke="#e9d5ff" strokeWidth={0.05} />
                    <SvgIcon name="charge" x={-1.25} y={0} size={0.32} color="#f5f3ff" />
                    <text x={0.12} y={0.08} fontSize={0.25} textAnchor="middle" fill="#f5f3ff" fontWeight={900}>BATTLE-SHOCKED</text>
                  </g>
                );
              }

              // 6. Oath Target / Mark of Chaos
              if (s.players[1 - u.owner].oathTarget === u.id) {
                curY -= 0.48;
                elements.push(
                  <g key="oathTarget" transform={`translate(${cx} ${curY})`} pointerEvents="none">
                    <rect x={-1.7} y={-0.22} width={3.4} height={0.44} rx={0.18} fill="#7a0c0c" stroke="#f5d48a" strokeWidth={0.05} />
                    <path d="M -1.25 0.12 L -1.0 -0.12 L -0.75 0.12 Z" fill="#f5d48a" />
                    <text x={0.15} y={0.08} fontSize={0.27} textAnchor="middle" fill="#f5d48a" fontWeight={800} letterSpacing={0.03}>{markRuleLabel(s, u.owner === 0 ? 1 : 0)}</text>
                  </g>
                );
              }

              // 7. Aura Badges (Flow of Magic, Shadow of Chaos)
              let auraNode: React.ReactNode = null;
              if (unitInFlow) {
                auraNode = (
                  <g transform={`translate(${cx} 0)`} className="flow-magic-aura">
                    <rect x={-2.2} y={-0.22} width={4.4} height={0.44} rx={0.22} fill="rgba(8, 47, 73, 0.92)" stroke="#22d3ee" strokeWidth={0.05} />
                    <text y={0.08} fontSize={0.24} textAnchor="middle" fill="#67e8f9" fontWeight={800} letterSpacing={0.03}>IN FLOW OF MAGIC (+1 W)</text>
                  </g>
                );
              } else if (hasFlowOfMagic && hasPsychicWep) {
                auraNode = (
                  <g transform={`translate(${cx} 0)`}>
                    <rect x={-2.0} y={-0.22} width={4.0} height={0.44} rx={0.22} fill="rgba(15, 23, 42, 0.9)" stroke="#0284c7" strokeWidth={0.05} />
                    <text y={0.08} fontSize={0.23} textAnchor="middle" fill="#7dd3fc" fontWeight={800} letterSpacing={0.02}>PSYCHIC (RE-ROLL 1s)</text>
                  </g>
                );
              } else if (unitInShadow) {
                auraNode = (
                  <g transform={`translate(${cx} 0)`} className="shadow-chaos-aura">
                    <rect x={-2.2} y={-0.22} width={4.4} height={0.44} rx={0.22} fill="rgba(59, 7, 100, 0.92)" stroke="#c084fc" strokeWidth={0.05} />
                    <text y={0.08} fontSize={0.24} textAnchor="middle" fill="#e9d5ff" fontWeight={800} letterSpacing={0.03}>IN SHADOW OF CHAOS</text>
                  </g>
                );
              } else if (enemyInShadow) {
                auraNode = (
                  <g transform={`translate(${cx} 0)`} className="shadow-chaos-aura">
                    <rect x={-2.1} y={-0.22} width={4.2} height={0.44} rx={0.22} fill="rgba(88, 28, 135, 0.92)" stroke="#a855f7" strokeWidth={0.05} />
                    <text y={0.08} fontSize={0.23} textAnchor="middle" fill="#f3e8ff" fontWeight={800} letterSpacing={0.02}>SHADOW OF CHAOS (-1 BS)</text>
                  </g>
                );
              }
              if (auraNode) {
                curY -= 0.48;
                elements.push(
                  <g key="aura" transform={`translate(0 ${curY})`} pointerEvents="none">
                    {auraNode}
                  </g>
                );
              }

              return <>{elements}</>;
            })()}
            {u.transport && pts.length > 0 && (() => {
              const pax = s.units.filter((x) => x.embarkedIn === u.id && x.status === 'embarked');
              if (!pax.length) return null;
              const n = pax.reduce((a, x) => a + alive(x).length, 0);
              const maxY = Math.max(...pts.map((p, i) => p.y + ms[i].r));
              return (
                <g transform={`translate(${cx} ${maxY + 0.75})`} pointerEvents="none">
                  <rect x={-2.2} y={-0.5} width={4.4} height={1.0} rx={0.5} fill="rgba(10,12,16,0.88)" stroke={col} strokeWidth={0.08} />
                  <SvgIcon name="transport" x={-1.55} y={0} size={0.7} color="#fff" />
                  <text x={0.35} y={0.24} fontSize={0.62} textAnchor="middle" fill="#fff" fontWeight={800}>{pax.length} {pax.length === 1 ? 'unit' : 'units'}, {n}</text>
                </g>
              );
            })()}
            {(isSel || isPicked) && tags?.length && pts.length > 0 ? (() => {
              // under the unit (below the transport chip): what is boosting or hampering it right now
              const maxY = Math.max(...pts.map((p, i) => p.y + ms[i].r)) + (u.transport && s.units.some((x) => x.embarkedIn === u.id && x.status === 'embarked') ? 1.9 : 0.75);
              return (
                <text x={cx} y={maxY} fontSize={Math.max(0.48, Math.min(0.68, fs * 0.65))} textAnchor="middle" stroke="#000" strokeWidth={0.08} paintOrder="stroke" pointerEvents="none" fontWeight={800}>
                  {/* four tags under the selected one; the rest are counted */}
                  {tags.slice(0, 4).map(([t, good], k) => <tspan key={k} fill={good ? '#86efac' : '#fca5a5'}>{k ? '  ' : ''}{t}</tspan>)}
                  {tags.length > 4 && <tspan fill="#fff">  +{tags.length - 4}</tspan>}
                </text>
              );
            })() : null}
            {isDraft && maxFor && ms.map((m) => {
              const p = (localDraft ?? draft)!.get(m.id);
              if (!p || p.length < 2) return null;
              const used = pathLen(p);
              if (used < 0.05) return null;
              const e = p[p.length - 1];
              const maxAllowed = maxFor(m.id);
              const exceeds = used > maxAllowed + 0.05;
              const isBad = props.bad?.includes(m.id) || exceeds;
              const label = isBad
                ? exceeds
                  ? `Exceeds: ${used.toFixed(1)}" > ${maxAllowed.toFixed(0)}"`
                  : getModelErrorLabel(m, props.errors)
                : `${used.toFixed(1)}" / ${maxAllowed.toFixed(0)}"`;
              const badgeBg = isBad ? 'rgba(127,29,29,0.92)' : 'rgba(6,78,59,0.92)';
              const badgeBorder = isBad ? '#ef4444' : '#10b981';
              const badgeText = isBad ? '#fca5a5' : '#a7f3d0';
              const pillW = Math.max(2.4, label.length * 0.22);
              const pillH = 0.54;
              return (
                <g key={`d${m.id}`} pointerEvents="none">
                  <rect
                    x={e.x - pillW / 2}
                    y={e.y - m.r - pillH - 0.2}
                    width={pillW}
                    height={pillH}
                    rx={0.22}
                    fill={badgeBg}
                    stroke={badgeBorder}
                    strokeWidth={0.06}
                  />
                  <text
                    x={e.x}
                    y={e.y - m.r - 0.38}
                    fontSize={0.34}
                    textAnchor="middle"
                    fill={badgeText}
                    fontWeight={800}
                  >
                    {label}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
      {caps.map((c) => (
        <g key={c.k} pointerEvents="none">
          <circle cx={c.x} cy={c.y} r={0.8} fill="none" stroke={COLORS[c.p]} strokeWidth={0.35}>
            <animate attributeName="r" from="0.8" to="5.5" dur="1.2s" fill="freeze" />
            <animate attributeName="opacity" from="1" to="0" dur="1.2s" fill="freeze" />
          </circle>
          <circle cx={c.x} cy={c.y} r={1.2} fill={COLORS[c.p]} opacity={0.5}>
            <animate attributeName="opacity" from="0.6" to="0" dur="0.9s" fill="freeze" />
          </circle>
        </g>
      ))}
      {props.measure?.a && (
        <g pointerEvents="none">
          <circle cx={props.measure.a.x} cy={props.measure.a.y} r={0.35} fill="#fde68a" stroke="#000" strokeWidth={0.08} />
          {props.measure.b && (() => {
            const a = props.measure.a!, b = props.measure.b!;
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            const col = props.measure.los === false ? '#f87171' : '#fde68a';
            const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
            const n = Math.floor(d);
            const ux = (b.x - a.x) / (d || 1), uy = (b.y - a.y) / (d || 1);
            return (
              <>
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={col} strokeWidth={0.2} strokeDasharray={props.measure.los === false ? '0.5 0.3' : undefined} />
                {Array.from({ length: n }, (_, i) => <line key={i} x1={a.x + ux * (i + 1) - uy * 0.35} y1={a.y + uy * (i + 1) + ux * 0.35} x2={a.x + ux * (i + 1) + uy * 0.35} y2={a.y + uy * (i + 1) - ux * 0.35} stroke={col} strokeWidth={(i + 1) % 6 === 0 ? 0.14 : 0.07} />)}
                <circle cx={b.x} cy={b.y} r={0.35} fill={col} stroke="#000" strokeWidth={0.08} />
                <text x={mx} y={my - 0.6} fontSize={1.2} textAnchor="middle" fill={col} stroke="#000" strokeWidth={0.18} paintOrder="stroke" fontWeight={900}>{props.measure.label ?? `${d.toFixed(1)}"`}{props.measure.los === false ? ` (${props.measure.why || 'not visible'})` : ''}</text>
              </>
            );
          })()}
        </g>
      )}
      <rect x={0} y={0} width={W} height={H} fill="none" stroke="#000" strokeWidth={0.15} pointerEvents="none" />
      {sides.map(({ p, at, cards }) => {
        const hasBothTopBottom = sides.some((x) => x.at === 'top') && sides.some((x) => x.at === 'bottom');
        const isHalf = (at === 'top' || at === 'bottom') && hasBothTopBottom;
        const x = at === 'right' ? W + 1 : -SIDE - 0.5;
        const y = isHalf && at === 'bottom' ? H / 2 + 0.5 : 0;
        const h = isHalf ? H / 2 - 0.5 : H;
        return (
          // scaled on the SVG side, not with a CSS transform inside the foreignObject: Chrome clips and repaints that
          // wrongly, leaving ghost copies of the cards while the map zooms
          <g key={p} transform={`translate(${x} ${y}) scale(${1 / PX})`}>
            {/* a painted strip under the cards: it moves with every pan, so Chrome repaints where the cards were
                (with nothing under them, old copies of the cards stayed on screen beside the board) */}
            <rect x={-PX} y={0} width={(SIDE + 1.5) * PX} height={h * PX} fill="var(--board)" pointerEvents="none" />
            <foreignObject x={0} y={0} width={(SIDE - 0.5) * PX} height={h * PX} style={{ pointerEvents: 'auto' }}>
              <div className={`table-cards ${at}`} onWheel={(e) => e.stopPropagation()}>
                <div className={`table-head p${p}`}>{s.players[p].name}, Active Buffs</div>
                {cards}
              </div>
            </foreignObject>
          </g>
        );
      })}
      </g>
    </svg>
    <svg ref={fxRef} className="fx-overlay" viewBox={`${shown.x} ${shown.y} ${shown.w} ${shown.h}`} preserveAspectRatio={FIT} aria-hidden="true">
      <FxLayer fx={fx} viewW={shown.w} now={animating ? now : undefined} />
    </svg>
    {/* mouse and keyboard users: zoom in, out and back to the whole table (touch has pinch; wheel zoom and +, -, 0 also work) */}
    <div className="board-zoom" role="group" aria-label="Map zoom">
      <button type="button" className="round-btn" aria-label="Zoom in" onClick={() => zoomBy(1 / 1.3)}><Icon name="plus" size={20} /></button>
      <button type="button" className="round-btn" aria-label="Zoom out" onClick={() => zoomBy(1.3)}><Icon name="minus" size={20} /></button>
      <button type="button" className="round-btn" aria-label="Fit the whole table" onClick={fitTable}><Icon name="collapse" size={20} /></button>
    </div>
    </>
  );
}

/** Is this wall one of the edges of the piece's solid block (drawn as the block itself)? */
const onBoxEdge = (t: TerrainPiece, w: { a: Pt; b: Pt }) => !!t.box && [w.a, w.b].every((p) => t.box!.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.01));

/** The official footprint art (11e Battlezone punchboard) laid on a terrain piece: which plate, and the piece's
 *  oriented frame (along its longest edge) so the art lines up with the piece and is cropped, never stretched. */
const PLATES = { large: [682, 408], medium: [358, 235], stripShort: [355, 115], stripLong: [595, 143] } as const;
const PLATE_FILE: Record<keyof typeof PLATES, string> = { large: 'plate-large', medium: 'plate-medium', stripShort: 'strip-short', stripLong: 'strip-long' };
function plateFor(t: TerrainPiece): { href: string; ax: number; ay: number; ang: number; x: number; y: number; w: number; h: number } | null {
  const P = t.poly;
  if (P.length < 3) return null;
  let k = 0, best = 0;
  P.forEach((p, i) => { const d = dist(p, P[(i + 1) % P.length]); if (d > best) { best = d; k = i; } });
  const a = P[k], b = P[(k + 1) % P.length];
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const ux = Math.cos(ang), uy = Math.sin(ang);
  const us = P.map((p) => (p.x - a.x) * ux + (p.y - a.y) * uy), vs = P.map((p) => -(p.x - a.x) * uy + (p.y - a.y) * ux);
  const u0 = Math.min(...us), v0 = Math.min(...vs), L = Math.max(...us) - u0, Wd = Math.max(...vs) - v0;
  if (L < 0.5 || Wd < 0.3) return null;
  const strip = (Wd < 3.2 && L / Wd > 1.8) || t.walls.length === 0;
  const kind: keyof typeof PLATES = strip ? (P.length > 4 || L > 5 ? 'stripLong' : 'stripShort') : t.category === 'dense' ? 'large' : 'medium';
  return { href: `${IMAGE_BASE}terrain/${PLATE_FILE[kind]}.webp`, ax: a.x, ay: a.y, ang, x: u0, y: v0, w: L, h: Wd };
}

const isMobileDevice = typeof window !== 'undefined' && (window.innerWidth < 768 || 'ontouchstart' in window);
const clampedDpr = typeof window !== 'undefined' ? (isMobileDevice ? Math.min(window.devicePixelRatio || 1, 1.5) : Math.min(window.devicePixelRatio || 1, 2.0)) : 1;
const PPI = Math.round(26 * clampedDpr); // DPR-clamped backdrop resolution (prevents GPU fillrate lag on high-DPI mobile)
const plateImgs = new Map<string, Promise<HTMLImageElement>>();
const loadImg = (href: string) => {
  let p = plateImgs.get(href);
  if (!p) {
    p = new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = href; });
    plateImgs.set(href, p);
  }
  return p;
};
/** The battlefield's ground and every terrain plate's footprint art, drawn once on a canvas: one picture under the
 *  board instead of dozens of clipped images that would be redrawn whenever a unit moves. Null until it is ready (or
 *  if the art can't be loaded — the plain plates are drawn then). */
function useBackdrop(
  terrain: TerrainPiece[],
  key: string,
  ground: string | null,
  w: number = RULES.battlefield.width,
  h: number = RULES.battlefield.height,
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let dead = false, made: string | null = null;
    setUrl(null);
    (async () => {
      try {
        const c = document.createElement('canvas');
        c.width = Math.round(w * PPI); c.height = Math.round(h * PPI);
        const g = c.getContext('2d');
        if (!g) return;
        g.scale(PPI, PPI);
        g.fillStyle = '#5d5648'; g.fillRect(0, 0, w, h);
        if (ground) {
          const tile = await loadImg(ground);
          const pat = g.createPattern(tile, 'repeat');
          if (pat) { pat.setTransform(new DOMMatrix().scale(11 / tile.width, 11 / tile.height)); g.fillStyle = pat; g.fillRect(0, 0, w, h); }
        }
        for (const t of terrain) {
          if (t.kind === 'crater' || t.kind === 'barricade' || t.kind === 'container' || t.kind === 'objective-area') continue;
          const plate = plateFor(t);
          if (!plate) continue;
          try {
            const im = await loadImg(plate.href);
            g.save();
            g.beginPath(); t.poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
            g.fillStyle = t.category === 'dense' ? '#5a4a3a' : '#8a7d62'; g.fill();
            g.clip();
            g.translate(plate.ax, plate.ay); g.rotate(plate.ang);
            // cover the piece's frame, keeping the art's proportions (cropped, never stretched)
            const k = Math.max(plate.w / im.width, plate.h / im.height), dw = im.width * k, dh = im.height * k;
            g.drawImage(im, plate.x + (plate.w - dw) / 2, plate.y + (plate.h - dh) / 2, dw, dh);
            g.restore();
          } catch {
            // Robust procedural ruin fallback: detailed flagstones, rubble, dark stone floor
            g.save();
            g.beginPath(); t.poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
            g.fillStyle = t.category === 'dense' ? '#443b32' : '#6b614e'; g.fill();
            g.strokeStyle = '#221c16'; g.lineWidth = 0.15; g.stroke();
            g.clip();
            g.strokeStyle = 'rgba(0, 0, 0, 0.45)'; g.lineWidth = 0.05;
            const xs = t.poly.map((p) => p.x), ys = t.poly.map((p) => p.y);
            const bx0 = Math.min(...xs), by0 = Math.min(...ys), bw = Math.max(...xs) - bx0, bh = Math.max(...ys) - by0;
            for (let tx = bx0; tx <= bx0 + bw; tx += 1.2) { g.beginPath(); g.moveTo(tx, by0); g.lineTo(tx, by0 + bh); g.stroke(); }
            for (let ty = by0; ty <= by0 + bh; ty += 1.2) { g.beginPath(); g.moveTo(bx0, ty); g.lineTo(bx0 + bw, ty); g.stroke(); }
            g.fillStyle = 'rgba(20, 16, 12, 0.6)';
            for (let i = 0; i < 16; i++) {
              const rx = bx0 + 0.3 + ((i * 1.7) % Math.max(0.5, bw - 0.6));
              const ry = by0 + 0.3 + ((i * 2.3) % Math.max(0.5, bh - 0.6));
              g.fillRect(rx, ry, 0.25, 0.25);
            }
            g.restore();
          }
          if (t.category !== 'dense') {
            // light terrain reads a little paler than ruins
            g.save(); g.beginPath(); t.poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
            g.fillStyle = 'rgba(235,225,200,0.12)'; g.fill(); g.restore();
          }
        }
        const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
        if (!blob || dead) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      } catch { /* keep the plain plates */ }
    })();
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ground, w, h]);
  return url;
}

/** A grainy battlefield ground (dirt, ash patches, small stones, cracks), drawn once on a canvas. */
/** Ruin walls, boxes and low obstacles in stone colours that suit each mat (the mockup's tabletop, owner 6 Dec 2026). */
const STONE: Record<MapMat, { wall: string; edge: string; box: string; rib: string; low: string }> = {
  ash: { wall: '#bdb7aa', edge: '#2b2924', box: '#8e8a80', rib: '#66625a', low: '#a39a86' },
  mars: { wall: '#c9b09a', edge: '#33231a', box: '#94806f', rib: '#6b5747', low: '#b08f72' },
  city: { wall: '#b3b8be', edge: '#22262b', box: '#868c93', rib: '#5d636a', low: '#9aa0a6' },
  plain: { wall: '#aeb2b6', edge: '#24272b', box: '#80858b', rib: '#5a5f65', low: '#979ca1' },
};
const MATS = { ash: ['#5b5446', '#7b725f', '#6a6252'], mars: ['#8c4a2c', '#a3603f', '#7f4129'], city: ['#3e4349', '#5a6168', '#4b5157'] } as const;
const groundTex: Record<string, string | null> = {};
export function groundTexture(mat: MapMat): string | null {
  if (mat === 'plain') return null; // the flat board, for slow phones
  if (mat in groundTex) return groundTex[mat];
  const [base, lit, dim] = MATS[mat];
  groundTex[mat] = null;
  try {
    const N = 256, c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d');
    if (!g) return null;
    let r = 12345;
    const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
    g.fillStyle = base; g.fillRect(0, 0, N, N);
    // soft patches of darker ash and lighter dust, wrapped so the tile repeats seamlessly
    const blob = (x: number, y: number, rad: number, col: string) => {
      for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) {
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
        gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
      }
    };
    for (let i = 0; i < 26; i++) blob(rnd() * N, rnd() * N, 20 + rnd() * 50, rnd() < 0.5 ? 'rgba(40,36,30,0.35)' : 'rgba(130,120,98,0.22)');
    // grain
    const img = g.getImageData(0, 0, N, N);
    for (let i = 0; i < img.data.length; i += 4) { const n = (rnd() - 0.5) * 26; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n * 0.9; }
    g.putImageData(img, 0, 0);
    // pebbles with a lit edge and a shadow
    for (let i = 0; i < 70; i++) {
      const x = rnd() * N, y = rnd() * N, rad = 0.8 + rnd() * 2.6;
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(x + 0.8, y + 0.9, rad, rad * 0.8, 0, 0, 7); g.fill();
      g.fillStyle = rnd() < 0.5 ? lit : dim; g.beginPath(); g.ellipse(x, y, rad, rad * 0.8, rnd() * 3, 0, 7); g.fill();
    }
    // hairline cracks
    g.strokeStyle = 'rgba(25,22,18,0.45)'; g.lineWidth = 0.8;
    for (let i = 0; i < 9; i++) {
      let x = rnd() * N, y = rnd() * N, a = rnd() * 6.28;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 7; k++) { a += (rnd() - 0.5) * 1.2; x += Math.cos(a) * 7; y += Math.sin(a) * 7; g.lineTo(x, y); }
      g.stroke();
    }
    groundTex[mat] = c.toDataURL('image/png');
  } catch { groundTex[mat] = null; }
  return groundTex[mat];
}

export const Board = memo(BoardImpl);
