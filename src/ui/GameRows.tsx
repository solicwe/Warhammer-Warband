// The games of a page (Battles, Tabletop): the one still being played, the finished ones, and how one ended.
import { useState, type ReactNode } from 'react';
import { deleteBattleLog, loadBattleLogs, type BattleRecord } from '../services/storage';
import type { FactionIndex } from './data';
import { EmblemPair } from './Emblem';
import { Group, Row, useSure } from './kit';
import { EditRows, SwipeRow, useSwipeRows } from './SwipeRow';

/** How it stands, and the two things to do with it. */
export function LiveCard({ title, sub, side, ids, drop, onDrop, onGo }: { title: string; sub: ReactNode; side?: ReactNode; ids: string[]; drop: string; onDrop: () => void; onGo: () => void }) {
  const [sure, press] = useSure(onDrop);
  return (
    <section className="list" aria-label={title}>
      <div className="list-item">
        <Row lead={<EmblemPair ids={ids} />} title={title} sub={sub} side={side} />
        <div className="acts">
          <button type="button" className={sure ? 'second-btn bad armed' : 'second-btn bad'} onClick={press}>{sure ? 'Tap again' : drop}</button>
          <button type="button" className="main-btn" onClick={onGo}>Continue</button>
        </div>
      </div>
    </section>
  );
}

/** Who won, and the score. */
export function Outcome({ ids, title, sub, score }: { ids: string[]; title: string; sub?: string; score: number[] }) {
  return (
    <div className="outcome">
      <EmblemPair ids={ids} size={60} />
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
      <div className="num"><b className="s0">{score[0]}</b><span>:</span><b className="s1">{score[1]}</b></div>
    </div>
  );
}

/** What the two sides have, line by line. */
export function VsRows({ names, rows, children }: { names?: string[]; rows: readonly (readonly [label: string, a: ReactNode, b: ReactNode])[]; children?: ReactNode }) {
  return (
    <div className="vs-rows">
      {names && <div className="vs-names"><span />{names.map((n, p) => <b key={p}><i className={`side-dot s${p}`} aria-hidden="true" /> {n}</b>)}</div>}
      {rows.map(([label, a, b]) => <div key={label}><span>{label}</span><b className="num">{a}</b><b className="num">{b}</b></div>)}
      {children}
    </div>
  );
}

type Side = BattleRecord['players'][number];

/** The finished games of one kind, the newest first; the winner's name, emblem and score come first. */
export function History({ mode, index, none, note, sub, onOpen }: {
  mode: BattleRecord['mode']; index: FactionIndex | null;
  /** what the empty list says */
  none: string;
  note?: string;
  sub: (log: BattleRecord, first?: Side, second?: Side) => ReactNode;
  /** what a tap does, where it does something */
  onOpen?: (log: BattleRecord) => (() => void) | undefined;
}) {
  const load = () => loadBattleLogs().filter((l) => l.mode === mode);
  const [logs, setLogs] = useState(load);
  const rows = useSwipeRows();
  if (!logs.length) return <Group title="History" note={none} />;
  const idOf = (p?: Side) => index?.factions.find((f) => f.id === p?.faction || f.name === p?.faction)?.id ?? '';
  return (
    <Group title={<>History <small>{logs.length}</small></>} side={<EditRows rows={rows} />} note={note}>
      {logs.map((log) => {
        const [a, b] = log.players, drawn = !a || !b || a.score === b.score;
        const [first, second] = !drawn && b.score > a.score ? [b, a] : [a, b];
        const go = onOpen?.(log), bare = rows.open(log.id);
        return (
          <SwipeRow key={log.id} rows={rows} id={log.id} name="this game" onDelete={() => { deleteBattleLog(log.id); setLogs(load()); }}>
            <Row lead={<EmblemPair ids={[idOf(first), idOf(second)]} />} title={`${first?.name} ${drawn ? 'and' : 'beat'} ${second?.name}${drawn ? ' drew' : ''}`} sub={sub(log, first, second)}
              side={bare ? undefined : <b>{first?.score ?? 0} : {second?.score ?? 0}</b>} next={!!go && !bare} onClick={go && (() => { if (!rows.tapIgnored()) go(); })} />
          </SwipeRow>
        );
      })}
    </Group>
  );
}
