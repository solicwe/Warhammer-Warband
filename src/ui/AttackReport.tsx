// An attack told in one card over the bar: the count climbs stage by stage (shots, hits, wounds, through the saves),
// then what it did, with a thump on the board that grows with what was destroyed.
import { memo, useEffect, useRef, useState } from 'react';
import type { AttackReport as Report, FxEvent, GameState, PlayerId } from '../engine/types';
import { RollSteps } from './battle/panels/parts';
import { play } from './sfx';
import { UnitFace } from './UnitTile';

type AttackFx = Extract<FxEvent, { kind: 'attack' }> & { report: Report };

interface Props {
  s: GameState;
  /** quicker telling (the bot's attacks, bot-vs-bot) */
  quick: (owner: PlayerId) => boolean;
  /** how hard the board shakes when the result lands (0 none … 3 a unit destroyed) */
  onShake: (level: number) => void;
  /** a report is on screen: the bot waits, so what is told and what happens stay together */
  onBusy: (busy: boolean) => void;
  /** effects level the player chose: 'full', 'short' (result only) or 'off' */
  level: 'full' | 'short' | 'off';
}

const STAGES = 4;

export const AttackReport = memo(function AttackReport({ s, quick, onShake, onBusy, level }: Props) {
  const seen = useRef(s.fxSeq ?? 0);
  const [queue, setQueue] = useState<AttackFx[]>([]);
  const [cur, setCur] = useState<{ e: AttackFx; t0: number } | null>(null);
  const [now, setNow] = useState(0);

  // new attacks join the queue (an undo winds the counter back)
  useEffect(() => {
    if (s.fxSeq !== undefined && s.fxSeq < seen.current) { seen.current = s.fxSeq; setQueue([]); setCur(null); return; }
    const fresh = (s.fx ?? []).filter((e): e is AttackFx => e.seq > seen.current && e.kind === 'attack' && !!(e as AttackFx).report);
    seen.current = Math.max(seen.current, ...(s.fx ?? []).map((e) => e.seq));
    if (fresh.length && level !== 'off') setQueue((q) => [...q, ...fresh]);
  }, [s.fx, s.fxSeq, level]);

  const fast = cur ? quick(cur.e.owner) : false;
  const step = level === 'short' ? 0 : fast ? 85 : 150; // ms per stage
  const stages = level === 'short' ? 0 : STAGES;
  const resultAt = stages * step + (level === 'short' ? 0 : 80);
  const total = resultAt + (fast ? 600 : 950);

  // the next report starts when the last one is done
  useEffect(() => {
    if (cur || !queue.length) return;
    const [e, ...rest] = queue;
    setQueue(rest);
    setCur({ e, t0: performance.now() });
  }, [cur, queue]);

  useEffect(() => { onBusy(!!cur); }, [cur]); // eslint-disable-line react-hooks/exhaustive-deps

  // the clock: sounds and the shake fire once at the moment their stage is reached
  const fired = useRef(-1);
  useEffect(() => {
    if (!cur) return;
    fired.current = -1;
    let raf = 0;
    const tick = () => {
      const t = performance.now() - cur.t0;
      setNow(t);
      const reached = t >= resultAt ? stages : Math.min(stages - 1, Math.floor(t / Math.max(1, step)));
      while (fired.current < reached) {
        fired.current++;
        const r = cur.e.report;
        if (fired.current < stages) play(fired.current === 0 ? 'dice' : 'tick', fired.current === 0 ? Math.min(8, Math.ceil(cur.e.report.shots / 4)) : fired.current + 1);
        else {
          if (r.destroyed) play('destroy');
          else if (r.killed) play('kill', 0, Math.min(1, r.pts / 200));
          else play('bad');
          onShake(r.destroyed ? 3 : r.pts >= 100 ? 2 : r.killed ? 1 : 0);
        }
      }
      if (t >= total) { setCur(null); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cur]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!cur) return null;
  const { report: r, attackKind, attackerId, targetId } = cur.e;
  const fight = attackKind === 'fight', landed = now >= resultAt;
  const A = s.units.find((u) => u.id === attackerId), T = s.units.find((u) => u.id === targetId);
  const count = (v: number, i: number) => (now >= i * step ? Math.round(v * Math.min(1, (now - i * step) / Math.max(1, step * 0.9))) : null);
  const result = r.destroyed ? `Destroyed, ${r.pts} pts` : r.killed ? `${r.killed} slain, ${r.pts ? `${r.pts} pts` : `${r.dmg} damage`}` : r.dmg ? `${r.dmg} damage` : 'No damage';
  return (
    <div className={`report ${now > total - 200 ? 'out' : ''}`} role="status" aria-live="polite" onClick={() => setCur(null)}>
      <div className="panel-head">
        {A && <UnitFace u={A} size={40} />}
        <span className="row-text"><b className={landed && r.killed ? 'hurt' : ''}>{landed ? result : fight ? 'Fighting' : 'Shooting'}</b><small>{r.attacker} at {r.target}</small></span>
        {T && <span className={landed && r.destroyed ? 'gone' : ''}><UnitFace u={T} size={40} /></span>}
      </div>
      {stages > 0 && <RollSteps at={landed ? STAGES : Math.floor(now / step)} cells={[[fight ? 'Attacks' : 'Shots', r.shots], ['Hits', r.hits], ['Wounds', r.wounds], ['Unsaved', r.unsaved]].map(([label, n], i) => ({ label: label as string, n: count(n as number, i) }))} />}
    </div>
  );
});
