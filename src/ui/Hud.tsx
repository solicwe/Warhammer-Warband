// What tells the player how the battle stands, at a glance and as it changes: the score pill (a "+5 VP" rises when a
// side scores), each army's own resources, who has the upper hand (the advantage bar), and the summaries between rounds.
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GameState, PlayerId } from '../engine/types';
import { RULES } from '../engine/config';
import { lastRound } from '../engine/state';
import { flowAreas, isThousandSonsArmy } from '../factions/flow';
import { play } from './sfx';
import { ArmyEmblem } from './ResumeCard';
import { pName } from './battle/shared';

/** A number that counts up to its new value instead of jumping. */
function useCount(value: number, ms = 450): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const a = from.current, t0 = performance.now();
    if (a === value) return;
    let raf = 0;
    const tick = () => {
      const f = Math.min(1, (performance.now() - t0) / ms);
      setShown(Math.round(a + (value - a) * (1 - Math.pow(1 - f, 3))));
      if (f < 1) raf = requestAnimationFrame(tick); else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value, ms]);
  return shown;
}

/** Both scores in one pill (opens the mission cards): each counts up to its new value, a rising "+N" and a sound when a
 *  side scores, a sound when Command points are gained or spent. */
export const ScorePill = memo(function ScorePill({ s, labels, onOpen }: { s: GameState; labels: [string, string]; onOpen: () => void }) {
  const vp = [s.players[0].vp + s.players[0].secVp, s.players[1].vp + s.players[1].secVp] as const;
  const shown = [useCount(vp[0]), useCount(vp[1])];
  const [gain, setGain] = useState<{ p: number; n: number; k: number } | null>(null);
  const prev = useRef({ vp: [...vp], cp: s.players[0].cp + s.players[1].cp });
  useEffect(() => {
    for (const p of [0, 1]) { const d = vp[p] - prev.current.vp[p]; if (d > 0) { setGain({ p, n: d, k: Date.now() }); play('vp'); } }
    const cp = s.players[0].cp + s.players[1].cp;
    if (cp !== prev.current.cp) play(cp > prev.current.cp ? 'gem' : 'spend');
    prev.current = { vp: [...vp], cp };
  }, [vp[0], vp[1], s.players]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!gain) return; const t = setTimeout(() => setGain(null), 1600); return () => clearTimeout(t); }, [gain]);
  return (
    <button className="score-pill" onClick={onOpen} aria-label={`Score: ${labels[0]} ${vp[0]}, ${labels[1]} ${vp[1]}. Open the mission cards`}>
      <i className="sp-dot s0" aria-hidden="true" /><b className="num">{shown[0]}</b><span aria-hidden="true">:</span><b className="num">{shown[1]}</b><i className="sp-dot s1" aria-hidden="true" />
      {gain && <span key={gain.k} className={`ss-gain g${gain.p}`}>+{gain.n} VP</span>}
    </button>
  );
});

/** An army's own resources (Miracle Dice, Yield Points, Pain tokens...) as label and value, for the mission sheet. */
export function armyResources(s: GameState, p: PlayerId): [string, string][] {
  const P = s.players[p];
  const dice = (d: number[]) => d.slice().sort((a, b) => b - a).join(', ');
  const out: [string, string][] = [];
  if (P.miracleDice?.length) out.push(['Miracle Dice', dice(P.miracleDice)]);
  if (P.fateDice?.length) out.push(['Fate Dice', dice(P.fateDice)]);
  if (P.votannAbility) out.push([`Prioritised Efficiency, ${P.votannAbility}`, `${P.yieldPoints ?? 0} YP`]);
  if (P.admechImperative) out.push(['Doctrina Imperative', P.admechImperative]);
  if (P.painTokens !== undefined) out.push(['Pain tokens', String(P.painTokens)]);
  if (P.fluxTokens !== undefined) out.push(['Flux tokens', String(P.fluxTokens)]);
  if (P.resurgencePoints !== undefined) out.push(['Resurgence points', String(P.resurgencePoints)]);
  if (isThousandSonsArmy(s, p)) { const f = flowAreas(s, p); out.push(['Flow of Magic', ['own zone', f.nml && 'No Man\'s Land', f.opp && 'enemy zone'].filter(Boolean).join(', ')]); }
  if (P.waaaghMomentum !== undefined) out.push(['WAAAGH! Momentum', `${P.waaaghMomentum}%, tier ${P.waaaghMomentum >= 67 ? 3 : P.waaaghMomentum >= 34 ? 2 : 1}`]);
  if (P.dynasticGridMode) out.push(['Dynastic Grid', P.dynasticGridMode === 'resurrection' ? 'Resurrection Protocol' : 'Detonation Protocol']);
  if (P.tithe !== undefined) out.push(['Blood Tithe', `${P.tithe} of 8`]);
  return out;
}

/** Who has the upper hand, as the bot weighs it (VP, objectives held, army left): player 0's share, 0..1. */
export const AdvantageBar = memo(function AdvantageBar({ share, names, colors }: { share: number; names: [string, string]; colors?: [string, string] }) {
  const pct = Math.round(share * 100);
  const lead = pct >= 50 ? 0 : 1;
  const by = Math.abs(pct - 50) * 2;
  const text = by < 8 ? 'Even battle' : `${names[lead]} ahead`;
  return (
    <div className="adv" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Advantage: ${text}`} title={`Advantage (VP, objectives held, army left): ${text}`}>
      <i className="adv-0" style={{ width: `${pct}%`, background: colors?.[0] }} />
      <i className="adv-1" style={{ width: `${100 - pct}%`, background: colors?.[1] }} />
    </div>
  );
});

export interface RoundTally { round: number; vp: [number, number]; pts: [number, number]; units: [number, number]; mvp: { name: string; owner: PlayerId; pts: number } | null }

/** The battle round just finished (or the whole battle): the score, what each side destroyed, the best unit. */
export function tally(s: GameState, round: number | null): RoundTally {
  const kills = (s.stats?.kills ?? []).filter((k) => round === null || k.round === round);
  const vp = ([0, 1] as PlayerId[]).map((p) => s.players[p].vp + s.players[p].secVp) as [number, number];
  const pts = ([0, 1] as PlayerId[]).map((p) => kills.filter((k) => k.by === p).reduce((a, k) => a + k.pts, 0)) as [number, number];
  const units = ([0, 1] as PlayerId[]).map((p) => kills.filter((k) => k.by === p && k.destroyed).length) as [number, number];
  const byUnit = new Map<string, number>();
  for (const k of kills) byUnit.set(k.attackerId, (byUnit.get(k.attackerId) ?? 0) + k.pts);
  let mvp: RoundTally['mvp'] = null;
  for (const [id, n] of byUnit) {
    const u = s.units.find((x) => x.id === id);
    if (u && n > (mvp?.pts ?? 0)) mvp = { name: u.name, owner: u.owner, pts: n };
  }
  return { round: round ?? s.round, vp, pts, units, mvp };
}

/** Between battle rounds (goes on by itself, or at a tap) and at the end: who leads and what happened, in rows. */
export const RoundSummary = memo(function RoundSummary({ s, t, final, onClose, actions }: { s: GameState; t: RoundTally; final?: boolean; onClose: () => void; actions?: ReactNode }) {
  const names = [pName(s, 0), pName(s, 1)], P = s.players, ready = s.battleReadyScored ? RULES.battleReadyVp : 0;
  useEffect(() => {
    if (final) return;
    const timer = setTimeout(onClose, 2500);
    return () => clearTimeout(timer);
  }, [final, onClose]);

  const row = (label: string, a: ReactNode, b?: ReactNode) => <div><span>{label}</span><b className="num">{a}</b>{b !== undefined && <b className="num">{b}</b>}</div>;
  const best = t.mvp && <div className="end-best"><span>{final ? 'Unit of the battle' : 'Unit of the round'}</span><b>{t.mvp.name}</b></div>;
  const lost = <>{row('Points destroyed', t.pts[0], t.pts[1])}{row('Units destroyed', t.units[0], t.units[1])}{best}</>;
  return (
    <div className="tray-backdrop center" onClick={final ? undefined : onClose}>
      {final ? (
        <div className="round-card final" role="dialog" aria-label="Battle result">
          <div className="end-sk">
            <span className="emb-pair">{([0, 1] as const).map((p) => <ArmyEmblem key={p} factionId={P[p].factionId} />)}</span>
            <h2>{s.winner === 'draw' ? 'Draw' : `${names[s.winner as number]} wins`}</h2>
            <p>Battle over after {Math.min(s.round, lastRound(s))} rounds.</p>
            <div className="end-score num"><b className="s0">{P[0].vp + P[0].secVp}</b><span>:</span><b className="s1">{P[1].vp + P[1].secVp}</b></div>
            <div className="end-rows">{row('Primary', P[0].vp - ready, P[1].vp - ready)}{row('Secondary', P[0].secVp, P[1].secVp)}{ready > 0 && row('Battle Ready army', ready, ready)}</div>
            <div className="end-rows">{lost}</div>
            {actions && <div className="end-acts">{actions}</div>}
          </div>
        </div>
      ) : (
        <div className="round-card" role="dialog" aria-label={`Round ${t.round} summary`}>
          <h2>Round {t.round} of {lastRound(s)} is over</h2>
          <div className="end-rows">
            <div className="end-names"><span />{names.map((n, p) => <b key={p}><i className={`side-dot s${p}`} aria-hidden="true" /> {n}</b>)}</div>
            {row('Victory points', t.vp[0], t.vp[1])}
            {lost}
          </div>
          <p className="stat-line">Tap to go on</p>
        </div>
      )}
    </div>
  );
});
