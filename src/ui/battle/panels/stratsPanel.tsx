// Stratagems: what can be used this moment first, then those the game asks about, then the rest with the reason why not.
// A tap opens one: its units, options and rule, with Use as the main button.
import { RULES } from '../../../engine/config';
import type { PlayerId } from '../../../engine/types';
import { cardSummary } from '../../../rules-engine/stratagemCard';
import { actId, applyDetachmentStratagem, askingOf, EFFECT_LABEL, setAsking, type StratNow } from '../../../rules-engine/stratagems';
import { Icon } from '../../Icon';
import { StratRows } from '../../RuleTable';
import { NextTimePick, stratName, StratUse } from '../../StratUse';
import type { Dock } from '../dock';
import { phaseName } from '../shared';
import type { Battle } from '../useBattle';
import { Ask, head } from './parts';

export function stratsPanel(g: Battle): Dock {
  const { s, act, bots, stratOwner: p, setStratPlayer, stratRows, stratOpen, setStratOpen, setShowStrats, setSel, flash, markStrat, mapPick } = g;
  const P = s.players[p], cp = (n: number) => <span className="form-pts">{n} CP</span>;
  const close = () => setShowStrats(false);
  const open = stratRows.find((r) => r.st.id === stratOpen);
  if (open) {
    const { st, rule, why, asks, moment, units, detachment } = open, name = stratName(st);
    return {
      tall: true,
      body: (
        <>
          {head(name, cardSummary(st), cp(st.cp))}
          {asks || why
            ? <>
                <p className="stat-line">{why ?? `${moment ?? 'Its moment'}: the game stops and asks you.`}</p>
                <StratRows text={st.text} />
              </>
            : <StratUse key={st.id} s={s} p={p} st={st} rule={rule} units={units} onMark={markStrat} mapPick={mapPick}
                onUse={(unitId, use) => {
                  const eff = act((x) => applyDetachmentStratagem(x, p, st, unitId, use));
                  flash([name, unitId && s.units.find((u) => u.id === unitId)?.name, ...(eff ?? []).map((k) => EFFECT_LABEL[k] ?? k)].filter(Boolean).join(', '));
                  if (unitId) setSel(unitId);
                  close();
                }} />}
          {asks && !rule.code && !bots.includes(p) && <NextTimePick value={askingOf(s, p, st.id)} onPick={(how) => act((x) => setAsking(x, p, st.id, how))} />}
          <p className="stat-line">{detachment}{rule.note ? `. ${rule.note}` : ''}</p>
        </>
      ),
      back: { label: 'Back', onClick: () => setStratOpen('') },
    };
  }

  const row = (r: StratNow, sub: string) => (
    <button key={r.st.id} type="button" className="form-row" onClick={() => setStratOpen(r.st.id)}>
      <span className="grow form-text"><b>{stratName(r.st)}</b><small>{sub}</small></span>
      {cp(r.st.cp)}<Icon name="next" size={16} />
    </button>
  );
  const bot = bots.includes(p), does = (r: StratNow) => cardSummary(r.st);
  const quiet = (P.mutedStrats ?? []).filter((id) => id.startsWith(actId('')));
  const now = stratRows.filter((r) => !r.why && !r.asks), asked = stratRows.filter((r) => r.asks), later = stratRows.filter((r) => r.why && !r.asks);
  return {
    tall: true,
    body: (
      <>
        {head('Stratagems', bot ? 'The bot decides when to use them' : `${phaseName(s.phase)}, ${s.active === p ? 'your turn' : "the enemy's turn"}`, cp(P.cp))}
        {!bots.length && (
          <div className="seg">
            {([0, 1] as PlayerId[]).map((i) => <button key={i} type="button" className={p === i ? 'on' : ''} aria-pressed={p === i} onClick={() => setStratPlayer(i)}>{s.players[i].name}</button>)}
          </div>
        )}
        {bot ? <div className="form-list strat-list">{stratRows.map((r) => row(r, does(r)))}</div> : <>
          {now.length > 0 ? <div className="form-list strat-list">{now.map((r) => row(r, does(r)))}</div> : <p className="stat-line">Nothing to use this moment.</p>}
          {asked.length > 0 && <Ask title="The game asks you" now={`${asked.length}, when their moment comes`}><div className="form-list">{asked.map((r) => row(r, r.moment ?? does(r)))}</div></Ask>}
          {later.length > 0 && <Ask title="Not now" now={later.map((r) => stratName(r.st)).join(', ')}><div className="form-list">{later.map((r) => row(r, r.why!))}</div></Ask>}
          {quiet.length > 0 && <Ask title="Abilities the game no longer asks about" now={quiet.map((id) => id.slice(actId('').length)).join(', ')}><div className="chip-picks">{quiet.map((id) => <button key={id} type="button" className="chip-pick" onClick={() => act((x) => setAsking(x, p, id, 'ask'))}>Ask about {id.slice(actId('').length)}</button>)}</div></Ask>}
        </>}
        <Ask title="Core Stratagems" now="A button or a question when their moment comes">
          <div className="form-list">{RULES.coreStratagems.map((st) => <div key={st.id} className="form-row"><span className="grow form-text"><b>{st.name}</b><small>{st.when}</small></span>{cp(st.cp)}</div>)}</div>
        </Ask>
      </>
    ),
    back: { label: 'Close', onClick: close },
  };
}
