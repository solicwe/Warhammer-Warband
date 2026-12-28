// What the engine reports is played on the board as short animations with their sounds: moves, shots, wounds, an objective won.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameState, PlayerId, Pt, UnitState } from '../../engine/types';
import { FX_MS, fxMs, type ActiveFx } from '../BattleFx';
import { cuesOf } from '../sound/cues';
import { play } from '../sound/player';
import { along } from './paths';
import { heldBy, withStatuses } from './statuses';

const APART = 180; // ms between two events of one step, so they are read in order
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

/** `movesOf`: the players whose moves are shown on the way, not only at their end. */
export function usePlayback(s: GameState, movesOf?: PlayerId[]) {
  const seen = useRef(s.fxSeq ?? 0), had = useRef(heldBy(s)), order = useRef({ of: new WeakMap<UnitState[], number>(), last: 0, now: 0 });
  const [fx, setFx] = useState<ActiveFx[]>([]);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    // an older state: an action was undone or a replay went back, and what its units have again is nothing new
    const o = order.current, nth = o.of.get(s.units) ?? ++o.last, older = nth < o.now || (s.fxSeq ?? 0) < seen.current;
    o.of.set(s.units, nth);
    o.now = nth;
    const fresh = (s.fx ?? []).filter((e) => e.seq > seen.current);
    if (s.fxSeq !== undefined && s.fxSeq < seen.current) seen.current = s.fxSeq; // undo
    if (fresh.length) seen.current = Math.max(...fresh.map((e) => e.seq));
    const now = heldBy(s), all = withStatuses(older ? now : had.current, s, fresh);
    had.current = now;
    if (!all.length) return;
    const t0 = performance.now();
    const drawn = all.filter(({ e }) => (e.kind !== 'roll' || (!!e.unitId && !!e.at)) && e.kind !== 'rolloff' && e.kind !== 'cards' && (e.kind !== 'move' || movesOf?.includes(e.owner)));
    for (const a of all) for (const { clip, after = 0, gain } of cuesOf(a.e, s)) play(clip, { gain, after: after + Math.max(0, drawn.indexOf(a)) * APART });
    setFx((cur) => drawn.reduce<ActiveFx[]>((on, a, i) => {
      const { e } = a, row = e.kind === 'skill' && e.unitId ? on.filter((x) => x.e.kind === 'skill' && x.e.unitId === e.unitId).length : 0;
      return [...on, { ...a, t0: t0 + i * APART, row }];
    }, cur.filter((a) => t0 - a.t0 < fxMs(a.e))));
  }, [s, movesOf]);
  // finished ones are dropped
  useEffect(() => {
    if (!fx.length) return;
    const end = Math.min(...fx.map((a) => a.t0 + fxMs(a.e)));
    const id = setTimeout(() => { const t = performance.now(); setFx((cur) => cur.filter((a) => t - a.t0 < fxMs(a.e))); }, Math.max(16, end - performance.now() + 20));
    return () => clearTimeout(id);
  }, [fx]);
  // the board itself is drawn about 30 times a second while models walk or are hit; everything else moves in FxLayer
  const moving = fx.some((a) => a.e.kind === 'move' || a.e.kind === 'attack' || a.e.kind === 'mortal' || a.e.kind === 'explosion');
  useEffect(() => {
    if (!moving) return;
    let raf = 0, last = 0;
    const tick = (time: number) => { if (time - last >= 33) { last = time; setNow(time); } raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [moving]);
  /** Where the models on the way are, by their id. */
  const walking = useMemo(() => {
    const at = new Map<string, Pt>();
    for (const a of fx) {
      if (a.e.kind !== 'move') continue;
      const f = Math.min(1, Math.max(0, (now - a.t0) / FX_MS.move));
      if (f < 1) for (const [id, way] of a.e.paths as [string, Pt[]][]) at.set(id, along(way, ease(f)));
    }
    return at;
  }, [fx, now]);

  // an objective changes hands: a ring in the new holder's colour runs out from it
  const held = useRef(s.objectives.map((o) => o.controller));
  const [won, setWon] = useState<{ key: string; x: number; y: number; p: PlayerId }[]>([]);
  useEffect(() => {
    const was = held.current;
    held.current = s.objectives.map((o) => o.controller);
    const fresh = s.objectives.flatMap((o, i) => (o.controller !== null && was[i] !== undefined && o.controller !== was[i] ? [{ key: `${o.id}-${performance.now()}`, x: o.x, y: o.y, p: o.controller }] : []));
    if (!fresh.length) return;
    setWon((c) => [...c, ...fresh]);
    const id = setTimeout(() => setWon((c) => c.filter((x) => !fresh.includes(x))), 1400);
    return () => clearTimeout(id);
  }, [s.objectives]);
  return { fx, now, moving, walking, won };
}
