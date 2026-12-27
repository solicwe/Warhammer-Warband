// What stops the game for a moment: the dice of rolls that matter (roll-offs, Battle-shock, Rituals), Secondary cards as
// they are drawn, and both Primary missions at the start. A roll goes by itself; what a person has to read waits for them.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FxEvent, GameState, PlayerId } from '../engine/types';
import { dispositionById, primaryById, secondaryById, type DispositionId } from '../engine/config';
import { lastRound, other, playsItself } from '../engine/state';
import { PrimaryRows } from './battle/primary';
import { cardIcon } from './icons/choose';
import { Icon } from './icons/Icon';
import { Ask } from './kit';
import { play } from './sound/player';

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
const SHOW_MS = { roll: 1900, rolloff: 3200, cards: 3200, primary: 3200 }; // how long each stays up before it closes by itself (a tap closes it sooner)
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
  const person = (p: PlayerId) => !playsItself(s, p);
  const waits = !!cur && !quick && (cur.kind === 'cards' ? person(cur.owner) : cur.kind === 'primary' && (person(0) || person(1)));
  const landedAt = useRef(0);
  const [hold, setHold] = useState(0); // bumped when the player taps to see the result: restarts the close timer
  useEffect(() => { onBusy?.(!!cur); }, [cur, onBusy]);
  // the sound of it: dice rattle in the hand while they tumble and knock when they land (good or bad news after), cards slide
  const dice = cur?.kind === 'rolloff' ? 2 : cur?.kind === 'roll' ? cur.dice.length : 0;
  useEffect(() => { if (cur) play(dice ? 'shake' : 'card'); }, [cur]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cur || !landed || !dice) return;
    play(dice > 1 ? 'dice' : 'die');
    if (cur.kind === 'roll' && cur.good !== undefined) play(cur.good ? 'good' : 'bad', { after: 350 });
  }, [cur, landed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cur) return;
    setLanded(false);
    setHold(0);
    const a = window.setTimeout(() => setLanded((was) => { if (!was) landedAt.current = Date.now(); return true; }), TUMBLE_MS);
    return () => window.clearTimeout(a);
  }, [cur]);
  useEffect(() => {
    if (!cur || !landed || waits) return;
    // after the first tap the result stays up longer, so it is never missed
    const b = window.setTimeout(() => setQueue((q) => q.slice(1)), hold ? 2200 : quick ? 700 : SHOW_MS[cur.kind] - TUMBLE_MS);
    return () => window.clearTimeout(b);
  }, [cur, landed, hold, quick, waits]);

  if (!cur) return null;
  // first tap: stop the tumble and show the numbers; next tap: close (ignoring an accidental double tap)
  const close = () => { setHold(0); setQueue((q) => q.slice(1)); };
  const skip = () => {
    if (!landed && dice) { landedAt.current = Date.now(); setLanded(true); setHold((h) => h + 1); return; }
    if (dice && Date.now() - landedAt.current < 350) return;
    close();
  };
  const sheet = (title: string, body: ReactNode) => (
    <div className="ro-backdrop" onClick={skip} role="dialog" aria-label={title}>
      <div className={`ro-card ${landed ? 'hit' : ''}`} onClick={waits ? (e) => e.stopPropagation() : undefined}>
        <div className="ro-title">{title}</div>
        <div className="ro-body">{body}</div>
        {!dice && <p className="ro-hint">Mission in the bar shows this at any time</p>}
        {waits ? <button type="button" className="main-btn" onClick={close}>Continue</button> : <p className="ro-hint">{landed || !dice ? 'Tap to close' : 'Tap to see the result now'}</p>}
      </div>
    </div>
  );
  if (cur.kind === 'cards') return sheet(`${s.players[cur.owner].name} draws ${cur.ids.length > 1 ? 'two Secondary missions' : 'a Secondary mission'}`, cur.ids.map((id) => {
    const d = secondaryById(id);
    return <div key={id} className="ro-mission"><b><Icon name={cardIcon(id)} size={28} /> {d.name}</b><small>{d.when}</small><p>{d.text}</p></div>;
  }));
  if (cur.kind === 'primary') {
    const open = person(0) || !person(1) ? 0 : 1; // the person's own, or the first player's
    return sheet('How each side scores', ([open, other(open)] as const).map((p) => {
      const P = s.players[p];
      return (
        <Ask key={p} icon={cardIcon(P.disposition ?? '')} title={primaryById(P.primaryId).name} open={p === open}
          now={<><i className={`side-dot s${p}`} aria-hidden="true" /> {P.name}, {dispositionById(P.disposition as DispositionId).name}</>}>
          <PrimaryRows id={P.primaryId} last={lastRound(s)} />
        </Ask>
      );
    }));
  }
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
