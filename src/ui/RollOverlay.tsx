// Big centre-screen dice for rolls that matter (roll-offs, advance, charge, battle-shock).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FxEvent, GameState } from '../engine/types';
import { dispositionById, MISSIONS, primaryById, secondaryById, type DispositionId, type ScoringRule } from '../engine/config';
import { lastRound } from '../engine/state';
import { cardIcon } from './icons/choose';
import { Icon } from './icons/Icon';
import { play } from './sfx';

type RollFx = Extract<FxEvent, { kind: 'roll' | 'rolloff' | 'cards' | 'primary' }>;

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]],
};

export function Die({ v, color, size = 76 }: { v: number; color?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-label={`Die ${v}`}>
      <rect x="5" y="5" width="90" height="90" rx="18" fill="var(--die-face, #f7f4ee)" stroke={color ?? 'var(--die-pip, #1a1a1a)'} strokeWidth="6" />
      {(PIPS[v] ?? []).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={v === 1 ? 11 : 8.5} fill={v === 1 ? 'var(--die-one, #b22222)' : 'var(--die-pip, #1a1a1a)'} />)}
    </svg>
  );
}

const TUMBLE_MS = 650;
const SHOW_MS = { roll: 1900, rolloff: 3200, cards: 3200, primary: 7000 }; // how long each stays up before it closes by itself (a tap closes it sooner)
const COLORS = ['var(--p0)', 'var(--p1)'];

/** Tumbling dice that settle on the real values. */
function Dice({ values, color, landed }: { values: number[]; color?: string; landed: boolean }) {
  const [faces, setFaces] = useState(values.map(() => 1 + Math.floor(Math.random() * 6)));
  useEffect(() => {
    if (landed) { setFaces(values); return; }
    const t = window.setInterval(() => setFaces(values.map(() => 1 + Math.floor(Math.random() * 6))), 70);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landed, values.join(',')]);
  const size = values.length <= 2 ? 68 : values.length <= 4 ? 54 : 44;
  return (
    <div className={`ro-dice ${landed ? 'land' : 'tumble'}`}>
      {faces.map((v, i) => <span key={i} className="ro-die" style={{ animationDelay: `${i * 60}ms` }}><Die v={v} color={color} size={size} /></span>)}
    </div>
  );
}

export function RollOverlay({ s, onBusy, quick }: { s: GameState; onBusy?: (busy: boolean) => void; quick?: boolean }) {
  // a brand-new game also shows the roll-off made while creating it
  const fresh = s.phase === 'deploy' && s.units.every((u) => u.status !== 'board');
  const seen = useRef(fresh ? 0 : s.fxSeq ?? 0);
  const [queue, setQueue] = useState<RollFx[]>([]);
  const [landed, setLanded] = useState(false);

  useEffect(() => {
    if ((s.fxSeq ?? 0) < seen.current) { seen.current = s.fxSeq ?? 0; setQueue([]); return; } // undo
    const add = (s.fx ?? []).filter((e): e is RollFx => e.seq > seen.current && ((e.kind === 'roll' && !e.unitId) || e.kind === 'rolloff' || e.kind === 'cards' || e.kind === 'primary'));
    seen.current = s.fxSeq ?? 0;
    // when only bots play, skip the minor rolls so the overlay does not hide the game
    const shown = quick ? add.filter((e) => e.kind === 'rolloff' || e.kind === 'cards' || e.kind === 'primary' || e.title.startsWith('Charge')) : add;
    if (shown.length) setQueue((q) => [...q, ...shown].slice(-4));
  }, [s.fx, s.fxSeq]);

  const cur = queue[0];
  const landedAt = useRef(0);
  const [hold, setHold] = useState(0); // bumped when the player taps to see the result: restarts the close timer
  useEffect(() => { onBusy?.(!!cur); }, [cur, onBusy]);
  // the sound of it: dice rattle while they tumble and knock when they land (good or bad news after), cards flick
  useEffect(() => {
    if (!cur) return;
    if (cur.kind === 'roll' || cur.kind === 'rolloff') play(cur.kind === 'roll' && !cur.dice.length ? 'card' : 'dice', cur.kind === 'roll' ? cur.dice.length : 2);
    else play('card');
  }, [cur]);
  useEffect(() => {
    if (!cur || !landed || (cur.kind !== 'roll' && cur.kind !== 'rolloff')) return;
    play('land');
    if (cur.kind === 'roll' && cur.good !== undefined) { const t = window.setTimeout(() => play(cur.good ? 'good' : 'bad'), 160); return () => window.clearTimeout(t); }
  }, [cur, landed]);
  useEffect(() => {
    if (!cur) return;
    setLanded(false);
    setHold(0);
    const a = window.setTimeout(() => setLanded((was) => { if (!was) landedAt.current = Date.now(); return true; }), TUMBLE_MS);
    return () => window.clearTimeout(a);
  }, [cur]);
  useEffect(() => {
    if (!cur || !landed) return;
    // after the first tap the result stays up longer, so it is never missed
    const b = window.setTimeout(() => setQueue((q) => q.slice(1)), hold ? 2200 : quick ? 700 : SHOW_MS[cur.kind] - TUMBLE_MS);
    return () => window.clearTimeout(b);
  }, [cur, landed, hold, quick]);

  if (!cur) return null;
  // first tap: stop the tumble and show the numbers; next tap: close (ignoring an accidental double tap)
  const skip = () => {
    if (!landed) { landedAt.current = Date.now(); setLanded(true); setHold((h) => h + 1); return; }
    if (Date.now() - landedAt.current < 350) return;
    setHold(0);
    setQueue((q) => q.slice(1));
  };
  const sheet = (title: string, body: ReactNode) => (
    <div className="ro-backdrop" onClick={skip} role="dialog" aria-label={title}>
      <div className={`ro-card ${landed ? 'hit' : ''}`}>
        <div className="ro-title">{title}</div>
        {body}
        <p className="ro-hint">{cur.kind === 'cards' || cur.kind === 'primary' ? 'Tap to close. Mission in the bar shows them any time' : landed ? 'Tap to close' : 'Tap to see the result now'}</p>
      </div>
    </div>
  );
  if (cur.kind === 'cards') return sheet(`${s.players[cur.owner].name} draws ${cur.ids.length > 1 ? 'two Secondary missions' : 'a Secondary mission'}`, cur.ids.map((id) => {
    const d = secondaryById(id);
    return <div key={id} className="ro-mission"><b><Icon name={cardIcon(id)} size={28} /> {d.name}</b><small>{d.when}</small><p>{d.text}</p></div>;
  }));
  if (cur.kind === 'primary') return sheet('Primary missions', ([0, 1] as const).map((p) => {
    const P = s.players[p], prim = primaryById(P.primaryId), act = prim.action ? MISSIONS.actions[prim.action] : undefined;
    return (
      <div key={p} className="ro-mission">
        <small><i className={`side-dot s${p}`} aria-hidden="true" /> {P.name}, {dispositionById(P.disposition as DispositionId).name}</small>
        <b><Icon name={cardIcon(P.disposition ?? '')} size={28} /> {prim.name}</b>
        {prim.scoring.map((r) => { const l = scoreLine(r, lastRound(s)); return <p key={r.text + r.rounds}>{l.rounds}: {l.what}{l.vp && `, ${l.vp}`}{l.bonus && ` (${l.bonus})`}</p>; })}
        {act && <p>Action, {act.name}: {act.text}</p>}
      </div>
    );
  }));
  if (cur.kind === 'rolloff') return sheet(cur.title, (
    <>
      <div className="ro-versus">
        {([0, 1] as const).map((p) => (
          <div key={p} className={`ro-side ${landed ? (cur.winner === p ? 'won' : 'lost') : ''}`}>
            <Dice values={[p === 0 ? cur.a : cur.b]} color={COLORS[p]} landed={landed} />
            <span className="ro-name">{s.players[p].name}</span>
          </div>
        ))}
      </div>
      <div className={`ro-result ${landed ? 'show' : ''}`}>{cur.result}</div>
    </>
  ));
  return sheet(cur.title, (
    <>
      <Dice values={cur.dice} color={cur.owner === null ? undefined : COLORS[cur.owner]} landed={landed} />
      <div className={`ro-result ${landed ? 'show' : ''} ${cur.good === false ? 'bad' : cur.good ? 'good' : ''}`}>
        {cur.dice.length > 1 && <small className="num">{cur.dice.join(' + ')} = {cur.dice.reduce((a, b) => a + b, 0)}</small>}
        {cur.result}
      </div>
    </>
  ));
}

/** A row of a Primary in pieces, without the rounds and points its text repeats; a short battle ends at round 3. */
export function scoreLine(r: ScoringRule, last: number) {
  const b = Math.min(r.rounds[1], last), what = r.text.replace(/^(End of battle|Rounds? \d[^:]*): /, '').replace(/^\d+VP per/, 'Per');
  return {
    rounds: r.when === 'endOfBattle' ? 'End of battle' : r.rounds[0] === b ? `Round ${b}` : r.rounds[0] === 1 && b === last ? 'Every round' : `Rounds ${r.rounds[0]} to ${b}`,
    what: what[0].toUpperCase() + what.slice(1),
    vp: !r.tiers && r.vp > 0 ? `${r.vp} VP` : '',
    bonus: r.bonus ? r.bonusText ?? `+${r.bonus.vp}` : '',
  };
}
