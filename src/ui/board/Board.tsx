// The battlefield: puts the layers of the map together, from the ground up to the words, and says what each unit shows for what is being
// done now. What a layer looks like is in its own file here; the camera, the fingers and the animations are the three hooks.
import { memo, useMemo, useRef } from 'react';
import { RULES } from '../../engine/config';
import { controlLevels } from '../../engine/game';
import { gap, polyCentroid } from '../../engine/geometry';
import { areaLetter } from '../../engine/picks';
import { zonePoly } from '../../engine/missions';
import type { SecondaryGoal } from '../../engine/secondaries';
import { alive, boardUnits, onBoard, other, tableH, tableW, unitById } from '../../engine/state';
import type { GameState, ModelState, PlayerId, Pt, UnitState } from '../../engine/types';
import { DEATHSTRIKE_RADIUS } from '../../factions/deathstrike';
import { withRuleCache } from '../../rules-engine/effects';
import { FxLayer } from '../BattleFx';
import { getPlayerFactionTheme } from '../factionColors';
import { Icon, SvgIcon } from '../icons/Icon';
import { getModelPortrait, usePortraitsVersion } from '../portraits';
import { getShowObjAreas, getShowShade, getShowZones } from '../theme';
import { modelToken } from '../Tokens';
import { armyGround } from './armyGround';
import { objectiveFacts, placeFacts, signsOf, telling, unitFacts, whyNot, type Fact, type Sign } from './facts';
import { Ground } from './Ground';
import { Labels, tagOf, type Tag } from './Labels';
import { Aims, Markers, Tape, Won } from './Markers';
import { holderOf, Objectives } from './Objectives';
import { outlines, pathOf, type Shape } from './outline';
import { outOfReach } from './outOfReach';
import { pathLen, type Paths } from './paths';
import { falling, recoil, shownWounds } from './struck';
import { Mat, Pieces, useBackdrop } from './Terrain';
import { BaseShape, Token } from './Token';
import { spotted, useCamera } from './useCamera';
import { usePlayback } from './usePlayback';
import { usePointers } from './usePointers';
import { useShade } from './useShade';

/** Ground within some inches of a group of models, where the unit being set up may stand, or may not. */
export interface Range { shapes: Shape[]; reach: number | number[]; open: boolean }

export interface BoardProps {
  s: GameState;
  /** the side that looks at the table and picks */
  viewer: PlayerId;
  selected?: string | null;
  /** the unit the camera goes to */
  focusUnit?: string | null;
  /** the units a list row points at; `spotLook`: the row was pressed, so the camera goes there */
  spot?: string[];
  spotLook?: boolean;
  /** units that can still do something in this phase */
  movable?: string[];
  /** the unit being moved or set up, and the way of each of its models so far */
  draftUnit?: string | null;
  draft?: Paths | null;
  /** how far a model may go; without it the unit is being set up */
  maxFor?: (modelId: string) => number;
  /** the way a model really takes round what stands between */
  walk?: (modelId: string, way: Pt[]) => Pt[];
  /** models that may not stand where they are now, and why */
  bad?: string[];
  errors?: string[];
  /** an arriving unit stands within this many inches of the table's edge, and away from this ground */
  edgeGuide?: number;
  zoneGuide?: { poly: Pt[]; distance: number };
  ranges?: Range[];
  /** the players whose moves are shown on the way */
  animateMoves?: PlayerId[];
  /** units that can be picked now, those picked, and lines from the one that acts to each it aims at */
  targets?: string[];
  picked?: string[];
  aims?: [string, string][];
  /** the question that is open and what is picked: objectives and terrain areas are marked on the map */
  asks?: { of: string; by?: string; ids: string[]; on: string[] };
  /** a token of a unit that is being set down there: the stick, a tap or a finger moves it */
  token?: { by: string; at: Pt };
  goals?: SecondaryGoal[];
  /** what holds for a unit only against the one that acts: its distance, cover */
  notes?: Record<string, Fact[]>;
  /** models of the unit that shoots which see nothing of the target */
  noLos?: string[];
  measure?: { a?: Pt; b?: Pt; label?: string; los?: boolean };
  onTapUnit?: (unitId: string, modelId?: string) => void;
  onTapBoard?: (p: Pt) => void;
  onDraft?: (draft: Paths) => void;
  /** the finger holds the whole unit on the move, so far from where it took it: where every model is then */
  slide?: (by: Pt) => Paths;
  /** the finger let go: of the whole unit, or of one model `alone` */
  onDrop?: (draft: Paths, alone?: string) => void;
  /** the marker or token of that unit was dragged there, or tapped */
  onMarker?: (unitId: string, p: Pt) => void;
}

const NONE: never[] = [];
/** The same object as before while it holds the same things, so that what is worked out from it is kept. */
function useSame<T>(v: T): T {
  const was = useRef(v);
  if (was.current !== v && JSON.stringify(was.current) !== JSON.stringify(v)) was.current = v;
  return was.current;
}
const CLOSE = 13; // pixels to the inch from which there is room for the name of every unit

/** A thin solid line on a dark edge, of the same width at every zoom. */
const Line = memo(function Line({ d, dx, dy, colour, strong, spot }: { d: string; dx: number; dy: number; colour: string; strong?: boolean; spot?: boolean }) {
  return <g className={`unit-line${strong ? ' strong' : ''}${spot ? ' spot' : ''}`} transform={dx || dy ? `translate(${dx} ${dy})` : undefined} pointerEvents="none"><path d={d} className="under" /><path d={d} stroke={colour} /></g>;
});

const Signs = memo(function Signs({ list }: { list: { id: string; at: Pt; signs: Sign[] }[] }) {
  return (
    <g className="map-px" pointerEvents="none">
      {list.map(({ id, at, signs }) => (
        <g key={id} transform={`translate(${at.x} ${at.y})`}>
          <g className="keep signs">
            {signs.map((x, i) => (
              <g key={x.icon} className={x.tone} transform={`translate(${6 + i * 15} -6)`}>
                <circle r={7.5} /><g transform={x.up ? 'rotate(180)' : undefined}><SvgIcon name={x.icon} x={0} y={0} size={10} /></g>
                {!!x.n && <text x={9} y={4}>{x.n}</text>}
              </g>
            ))}
          </g>
        </g>
      ))}
    </g>
  );
});

export const Board = memo(function Board(props: BoardProps) {
  const { s, viewer, selected, draftUnit, maxFor, ranges, notes, measure } = props, W = tableW(s), H = tableH(s);
  const cam = useCamera(props, W, H), hand = usePointers(props, cam), { fx, now, moving, walking, won } = usePlayback(s, props.animateMoves);
  const targets = useSame(props.targets ?? NONE), picked = useSame(props.picked ?? NONE), spots = useSame(spotted(props)), asks = useSame(props.asks), keepOut = useSame(props.zoneGuide);
  const goals = useMemo(() => telling(s, viewer, props.goals ?? NONE), [s, viewer, props.goals]), aims = props.aims ?? NONE;
  const [c0, c1] = [getPlayerFactionTheme(s, 0).primary, getPlayerFactionTheme(s, 1).primary], colours = useMemo(() => [c0, c1] as const, [c0, c1]);
  const show = useMemo(() => ({ zones: getShowZones(), areas: getShowObjAreas(), shade: getShowShade() }), []);
  const picture = useBackdrop(s.terrain, W, H), photos = usePortraitsVersion();
  const control = useMemo(() => controlLevels(s), [s]);
  const looks = useMemo(() => new Map(s.units.flatMap((u) => u.models.map((m) => [m.id, { face: getModelPortrait(m), kind: modelToken(m) }] as const))), [s, photos]); // eslint-disable-line react-hooks/exhaustive-deps

  // where everybody is shown: on the way of a move, under the finger, or where the game has them
  const mover = draftUnit ? unitById(s, draftUnit) : undefined, draft = mover ? hand.now : null;
  const at = (u: UnitState, m: ModelState): Pt => walking.get(m.id) ?? (u === mover ? draft?.get(m.id)?.at(-1) : undefined) ?? m;
  const placed = (u: UnitState): ModelState[] => alive(u).map((m) => { const p = at(u, m); return p === m ? m : { ...m, x: p.x, y: p.y }; });
  const units = s.units.filter((u) => onBoard(u) || (u === mover && draft) || (moving && u.models.some((m) => falling(u, m, fx, now))));
  const busy = useSame([...new Set(fx.flatMap((a) => (a.e.kind === 'move' ? [a.e.unitId] : [])))]);

  // the ground the unit on the move can reach, and where the enemy is too near to end there
  const reach = useMemo(() => {
    if (!mover || !props.draft || !maxFor) return null;
    const all = alive(mover), far = new Map(all.map((m) => [m.id, maxFor(m.id)])), from = all.map((m) => ({ ...m, ...props.draft!.get(m.id)?.[0] })), most = Math.max(...far.values());
    const grown = from.filter((m) => !hand.solo || m.id === hand.solo).map((m): Shape => { const d = far.get(m.id)!; return { ...m, r: m.r + d, hw: m.hw === undefined ? undefined : m.hw + d, hull: undefined }; });
    const foes = s.phase === 'fight' ? [] : boardUnits(s, other(mover.owner)).filter((u) => !picked.includes(u.id)).flatMap(alive).filter((e) => from.some((m) => gap(m, e) < most + RULES.engagementRange + 1));
    return { far, from, ground: pathOf(outlines(grown, 0)), danger: pathOf(outlines(foes, RULES.engagementRange)) };
  }, [s, mover, props.draft, hand.solo, picked]); // eslint-disable-line react-hooks/exhaustive-deps
  const fields = useMemo(() => (ranges ?? []).map((r) => ({ open: r.open, d: pathOf(outlines(r.shapes, r.reach)) })), [ranges]);

  // what the picked unit sees: from where it stands, or would stand if the move ended here
  const looker = !show.shade ? undefined : mover ? (draft && !hand.held ? mover : undefined) : selected && (s.phase === 'movement' || s.phase === 'shooting') ? units.find((u) => u.id === selected && onBoard(u)) : undefined;
  const shade = useShade(s, looker && !busy.length ? placed(looker) : NONE, W, H);
  const away = useMemo(() => (mover ? new Set<string>() : outOfReach(s, viewer, selected, targets)), [s, mover, viewer, selected, targets]);
  const faded = new Set([...away, ...(props.noLos ?? NONE)]), bad = new Set(props.bad);

  // one line round each unit that is picked, can be picked or can still act; it is worked out again only when its models stand differently
  const kept = useRef(new Map<string, { ms: ModelState[]; d: string }>());
  const round = (u: UnitState) => {
    const ms = placed(u), was = kept.current.get(u.id), dx = was ? ms[0].x - was.ms[0].x : 0, dy = was ? ms[0].y - was.ms[0].y : 0;
    const same = was?.ms.length === ms.length && ms.every((m, i) => { const o = was.ms[i]; return m.id === o.id && m.rot === o.rot && Math.abs(m.x - o.x - dx) + Math.abs(m.y - o.y - dy) < 1e-6; });
    if (same) return { d: was.d, dx, dy };
    const d = pathOf(outlines(ms, 0.3, 2));
    kept.current.set(u.id, { ms, d });
    return { d, dx: 0, dy: 0 };
  };
  const second = (p: PlayerId) => getPlayerFactionTheme(s, p).secondary;
  const lineOf = (u: UnitState): { colour: string; strong?: boolean; spot?: boolean } | null => {
    const own = colours[u.owner];
    if (u === mover) return { colour: bad.size && !hand.held ? 'var(--map-bad)' : own, strong: true };
    if (picked.includes(u.id)) { const by = aims.find(([, to]) => to === u.id); return { colour: second(by ? unitById(s, by[0]).owner : viewer), strong: true }; }
    if (u.id === selected || spots.includes(u.id)) return { colour: own, strong: true, spot: u.id !== selected };
    return targets.includes(u.id) ? { colour: second(viewer) } : props.movable?.includes(u.id) ? { colour: own } : null;
  };

  // the unit in hand where the finger last left it, how far it has come, and what holds for it there
  const resting = useMemo(() => (mover && props.draft ? alive(mover).map((m) => ({ ...m, ...props.draft!.get(m.id)?.at(-1) })) : null), [mover, props.draft]);
  const gone = (ways: Paths): Fact[] => {
    const [far, max] = [...ways].map(([id, way]) => [pathLen(way), reach?.far.get(id) ?? 0]).reduce((a, b) => (b[0] * (a[1] || 1) > a[0] * (b[1] || 1) ? b : a), [0, 0]);
    return max ? [{ text: `${far.toFixed(1)}" of ${max.toFixed(max % 1 ? 1 : 0)}"` }] : NONE;
  };
  const landed = useMemo(() => {
    if (!mover || !resting) return NONE;
    const there = { ...mover, status: 'board' as const, models: resting };
    return withRuleCache(() => placeFacts({ ...s, units: s.units.map((u) => (u === mover ? there : u)) }, there));
  }, [s, mover, resting]);

  // the words, the most important first
  const close = cam.ppi >= CLOSE, still = useMemo(() => boardUnits(s).filter((u) => u.id !== draftUnit && !busy.includes(u.id)), [s, draftUnit, busy]);
  const tags = useMemo(() => withRuleCache((): Tag[] => {
    const main = new Set([...(selected ? [selected] : []), ...picked, ...spots]), mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const facts = (u: UnitState) => { const first = notes?.[u.id] ?? []; return [...first, ...unitFacts(s, u, goals).filter((f) => !first.some((x) => x.text === f.text))]; };
    return [
      ...(resting ? [tagOf('hand', resting, { name: mover!.name, facts: [...gone(props.draft!), ...whyNot(props.errors ?? []), ...landed], must: true })] : []),
      ...(measure?.a && measure.b ? [{ id: 'tape', at: mid(measure.a, measure.b), name: measure.label, facts: measure.los === false ? [{ text: 'No line of sight', tone: 'bad' as const }] : [], must: true }] : []),
      ...still.filter((u) => main.has(u.id)).map((u) => tagOf(u.id, alive(u), { name: u.name, facts: facts(u), must: true })),
      ...still.filter((u) => !main.has(u.id) && targets.includes(u.id) && notes?.[u.id]).map((u) => tagOf(u.id, alive(u), { facts: notes![u.id] })),
      ...s.units.filter((u) => u.dsMarker && u.status === 'board').map((u) => ({ id: `d${u.id}`, at: u.dsMarker!, dy: DEATHSTRIKE_RADIUS, facts: [{ text: `Deathstrike, ${DEATHSTRIKE_RADIUS}" blast` }] })),
      ...(asks?.of === 'area' ? asks.ids.map((id): Tag => ({ id: `a${id}`, at: polyCentroid(s.terrain.find((t) => t.id === id)!.poly), disc: { n: areaLetter(asks.ids, id), rims: [], ask: asks.on.includes(id) }, must: true })) : []),
      ...s.objectives.map((o, i): Tag => {
        const [a, b] = control[i], p = holderOf(o, control[i]), rims = p !== null ? [colours[p]] : a ? [...colours] : [];
        return { id: o.id, at: o, disc: { n: i + 1, rims, star: goals.some((g) => g.objectives.includes(o.id)), ask: asks?.ids.includes(o.id) ? asks.on.includes(o.id) : undefined }, score: a || b ? [a, b] : undefined, facts: close ? objectiveFacts(s, o, goals) : [], must: true };
      }),
      ...goals.flatMap((g) => [...(g.at ? [g.at] : []), ...g.areas.map(polyCentroid), ...g.circles].slice(0, 1).map((c) => ({ id: g.id, at: c, facts: [{ text: g.name, tone: 'gold' as const }] }))),
      ...([0, 1] as const).flatMap((p) => { const g = armyGround(s, p); return g && [...(g.held.nml ? [{ x: p ? W - 4 : 4, y: H / 2 }] : []), ...(g.held.opp ? [polyCentroid(zonePoly(s, other(p)))] : [])].map((c, i) => ({ id: `g${p}${i}`, at: c, facts: [{ text: g.name }] })) || []; }),
      ...(close ? still.filter((u) => !main.has(u.id) && !targets.includes(u.id)).map((u) => tagOf(u.id, alive(u), { name: u.name })) : []),
    ];
  }), [s, still, resting, landed, props.errors, selected, picked, spots, targets, notes, goals, control, asks, close, measure?.a, measure?.b, measure?.label, measure?.los]); // eslint-disable-line react-hooks/exhaustive-deps
  const table = useMemo(() => ({ x: 0, y: 0, w: W, h: H }), [W, H]);
  const standing = useMemo(() => [...still.flatMap(alive), ...(resting ?? NONE)], [still, resting]);
  const signs = useMemo(() => withRuleCache(() => still.flatMap((u) => {
    const list = tags.some((t) => t.id === u.id && t.must) ? [] : signsOf(s, u, goals), m = alive(u).reduce((a, b) => (b.x - b.y > a.x - a.y ? b : a));
    return list.length ? [{ id: u.id, at: { x: m.x + m.r * 0.6, y: m.y - m.r * 0.6 }, signs: list }] : [];
  })), [s, still, tags, goals]);

  // also those out of the view: fingers that zoom out show them before the board is drawn again (372 models cost no more time a frame)
  const v = cam.shown, models = units.flatMap((u) => u.models.filter((m) => !m.dead || falling(u, m, fx, now)).map((m) => ({ u, m, p: at(u, m), hurt: shownWounds(u, m, fx, now) })));
  return (
    <>
      <svg
        ref={cam.svgRef}
        className="board"
        aria-label="Battlefield"
        viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`}
        preserveAspectRatio={cam.fit}
        onPointerDown={hand.onPointerDown}
        onPointerMove={hand.onPointerMove}
        onPointerUp={hand.onPointerUp}
        onPointerCancel={hand.onPointerCancel}
      >
        <clipPath id="board-clip"><rect width={W} height={H} /></clipPath>
        <Mat picture={picture} W={W} H={H} />
        {shade && <image key={shade.length} href={shade} width={W} height={H} preserveAspectRatio="none" className="shade" pointerEvents="none" />}
        <Ground s={s} viewer={viewer} colours={colours} zones={show.zones} goals={goals} setUp={cam.setUp} edge={props.edgeGuide} keepOut={keepOut} W={W} H={H} />
        <Pieces terrain={s.terrain} painted={!!picture} />
        {show.areas && <Objectives s={s} control={control} colours={colours} W={W} H={H} />}
        <g pointerEvents="none" clipPath="url(#board-clip)">
          {fields.map((f, i) => <path key={i} d={f.d} className={f.open ? 'open' : 'closed'} />)}
          {reach && <><path d={reach.ground} className="open" /><path d={reach.danger} className="closed" /></>}
        </g>
        <Markers s={s} colours={colours} moved={hand.marker} token={props.token} onMarkerDown={hand.onMarkerDown} />
        {reach?.from.map((m) => <BaseShape key={m.id} b={m} className="ghost" pointerEvents="none" />)}
        {mover && draft && [...draft].map(([id, way]) => (way.length > 1 && (draft.size <= 3 || id === hand.solo || bad.has(id)) ? <polyline key={id} points={way.map((p) => `${p.x},${p.y}`).join(' ')} className={bad.has(id) ? 'way bad' : 'way'} pointerEvents="none" /> : null))}
        {units.map((u) => { const l = busy.includes(u.id) || !alive(u).length ? null : lineOf(u); return l && <Line key={u.id} {...round(u)} {...l} />; })}
        {models.map(({ u, m, p, hurt }) => {
          const off = moving ? recoil(u, m, fx, now) : undefined, look = looks.get(m.id)!;
          return (
            <Token
              key={m.id} unitId={u.id} modelId={m.id} x={p.x} y={p.y} r={m.r} hw={m.hw} hl={m.hl} rot={m.rot} hull={m.hull} rim={colours[u.owner]} face={look.face} kind={look.kind} crown={m.isCharacter}
              bad={u === mover && bad.has(m.id)} dim={faded.has(m.id)} held={u === mover} dx={off?.x} dy={off?.y} fading={hurt.fading} onDown={hand.onModelDown}
            />
          );
        })}
        {hand.solo && models.filter(({ m }) => m.id === hand.solo).map(({ m, p }) => <BaseShape key={m.id} b={{ ...m, ...p }} grow={0.18} className="solo" pointerEvents="none" />)}
        <g className="map-px" pointerEvents="none">
          {models.map(({ m, p, hurt: { wounds, fading } }) => (m.profile.W > 1 && wounds < m.profile.W && fading === undefined ? (
            <g key={m.id} transform={`translate(${p.x + m.r * 0.7} ${p.y + m.r * 0.7})`}><g className={wounds * 2 <= m.profile.W ? 'keep wounds low' : 'keep wounds'}><circle r={8} /><text y={4}>{wounds}</text></g></g>
          ) : null))}
        </g>
        <Aims s={s} aims={aims} colour={(p) => getPlayerFactionTheme(s, p)} at={(m) => walking.get(m.id) ?? (mover ? draft?.get(m.id)?.at(-1) : undefined) ?? m} />
        <Won won={won} colours={colours} />
        {measure?.a && <Tape a={measure.a} b={measure.b} open={measure.los !== false} />}
        <rect width={W} height={H} className="table-edge" pointerEvents="none" />
        <Signs list={signs} />
        <Labels tags={tags} models={standing} room={table} ppi={cam.ppi} without={hand.held ? 'hand' : undefined} />
        {mover && hand.held && <Labels tags={[tagOf('hand', placed(mover), { name: mover.name, facts: gone(hand.held), must: true })]} models={placed(mover)} room={cam.view} ppi={cam.ppi} />}
      </svg>
      <svg ref={cam.fxRef} className="fx-overlay" viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`} preserveAspectRatio={cam.fit} aria-hidden="true">
        <FxLayer fx={fx} view={v} now={moving ? now : undefined} />
      </svg>
      {/* for the mouse; a finger pinches, and the wheel and the keys + - 0 do the same */}
      <div className="board-zoom" role="group" aria-label="Map zoom">
        <button type="button" className="round-btn" aria-label="Zoom in" onClick={() => cam.zoomBy(1 / 1.3)}><Icon name="plus" size={20} /></button>
        <button type="button" className="round-btn" aria-label="Zoom out" onClick={() => cam.zoomBy(1.3)}><Icon name="minus" size={20} /></button>
        <button type="button" className="round-btn" aria-label="Fit the whole table" onClick={cam.fitTable}><Icon name="fit" size={20} /></button>
      </div>
    </>
  );
});
