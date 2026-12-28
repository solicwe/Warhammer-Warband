// Stratagems: what can be used this moment first, then those the game asks about, then the rest with the reason why not.
// A tap opens one under its row: its units, options and rule, with Use as the main button; another tap folds it up.
import { useEffect, useRef, type ReactNode } from 'react';
import { RULES } from '../../../engine/config';
import type { PlayerId } from '../../../engine/types';
import { cardSummary } from '../../../rules-engine/stratagemCard';
import { actId, applyDetachmentStratagem, askingOf, setAsking, type StratNow } from '../../../rules-engine/stratagems';
import { stratName, StratRows, type StratLike } from '../../RuleTable';
import { NextTimePick, StratUse } from '../../StratUse';
import type { Dock } from '../dock';
import { phaseName } from '../shared';
import type { Battle } from '../useBattle';
import { head } from './parts';
import { stratIcon } from '../../icons/choose';
import { Ask, Chip, Row, Seg } from '../../kit';

/** A row and what it opens under it, brought into view when it opens. */
function Opened({ open, row, children }: { open: boolean; row: ReactNode; children: () => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [open]);
  return <div className="list-item" ref={box}>{row}{open && children()}</div>;
}

export function stratsPanel(g: Battle): Dock {
  const { s, act, bots, stratOwner: p, setStratPlayer, stratRows, stratOpen, setStratOpen, setShowStrats, setSel, flash, markStrat, mapPick } = g;
  const P = s.players[p], cp = (n: number) => <span className="row-side">{n} CP</span>;
  const close = () => setShowStrats(false);
  const use = ({ st, rule, units }: StratNow) => (
    <StratUse s={s} p={p} st={st} rule={rule} units={units} onMark={markStrat} mapPick={mapPick}
      onUse={(unitId, how) => {
        act((x) => applyDetachmentStratagem(x, p, st, unitId, how));
        flash([stratName(st), unitId && s.units.find((u) => u.id === unitId)?.name].filter(Boolean).join(', '));
        if (unitId) setSel(unitId);
        close();
      }} />
  );
  const card = (st: StratLike & { id: string }, sub: string, body: () => ReactNode) => {
    const open = stratOpen === st.id;
    return (
      <Opened key={st.id} open={open} row={<Row next open={open} title={stratName(st)} icon={stratIcon(st)} sub={sub} side={`${st.cp} CP`} onClick={() => setStratOpen(open ? '' : st.id)} />}>
        {body}
      </Opened>
    );
  };
  const row = (r: StratNow, sub: string) => card(r.st, sub, () => <>
    {r.asks || r.why ? <StratRows text={r.st.text} /> : use(r)}
    {r.asks && !r.rule.code && !bots.includes(p) && <NextTimePick value={askingOf(s, p, r.st.id)} onPick={(how) => act((x) => setAsking(x, p, r.st.id, how))} />}
    <p className="stat-line">{r.detachment}{r.rule.note ? `. ${r.rule.note}` : ''}</p>
  </>);
  const bot = bots.includes(p), does = (r: StratNow) => cardSummary(r.st);
  const quiet = (P.mutedStrats ?? []).filter((id) => id.startsWith(actId('')));
  const now = stratRows.filter((r) => !r.why && !r.asks), asked = stratRows.filter((r) => r.asks), later = stratRows.filter((r) => r.why && !r.asks);
  return {
    tall: true,
    body: (
      <>
        {head('Stratagems', bot ? 'The bot decides when to use them' : `${phaseName(s.phase)}, ${s.active === p ? 'your turn' : "the enemy's turn"}`, { side: cp(P.cp) })}
        {!bots.length && <Seg label="Whose Stratagems" value={p} options={([0, 1] as PlayerId[]).map((i) => [i, s.players[i].name] as const)} onPick={setStratPlayer} />}
        {bot ? <div className="list strat-list">{stratRows.map((r) => row(r, does(r)))}</div> : <>
          {now.length > 0 ? <div className="list strat-list">{now.map((r) => row(r, does(r)))}</div> : <p className="stat-line">Nothing to use this moment.</p>}
          {asked.length > 0 && <Ask title="The game asks you" now={`${asked.length}, when their moment comes`}><div className="list">{asked.map((r) => row(r, r.moment ?? does(r)))}</div></Ask>}
          {later.length > 0 && <Ask title="Not now" now={later.map((r) => stratName(r.st)).join(', ')}><div className="list">{later.map((r) => row(r, r.why!))}</div></Ask>}
          {quiet.length > 0 && <Ask title="Abilities the game no longer asks about" now={quiet.map((id) => id.slice(actId('').length)).join(', ')}><div className="chips">{quiet.map((id) => <Chip key={id} onClick={() => act((x) => setAsking(x, p, id, 'ask'))}>Ask about {id.slice(actId('').length)}</Chip>)}</div></Ask>}
        </>}
        <Ask title="Core Stratagems" now="A button or a question when their moment comes">
          <div className="list">{RULES.coreStratagems.map((st) => card(st, st.when, () => <p className="stat-line">{st.text}</p>))}</div>
        </Ask>
      </>
    ),
    back: { label: 'Close', onClick: close },
  };
}
