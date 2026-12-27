// The rounds of a game on a real table: one page a turn with everything that turn can score, the result, and the score
// with every entry in it, to look at or to correct.
import { useState, type Dispatch, type SetStateAction } from 'react';
import { MISSIONS, secondaryById } from '../../engine/config';
import { Outcome, VsRows } from '../GameRows';
import { cardIcon } from '../icons/choose';
import { Icon } from '../icons/Icon';
import { Chip, Group, Row, Seg, Sheet, Stepper } from '../kit';
import { play } from '../sound/player';
import {
  END_OF_BATTLE, SECONDARY_SCORING, SIDES, addEntry, adjustCp, cardTotal, cpOf, discardCard, drawCard, dropCard, nameOf, pickCard, primaryRows, removeEntry,
  removeLast, secondaryOpts, showPlayer, tally, turnPlayer, winner, type Match, type NewEntry, type PlayerIdx,
} from './model';

export interface PageProps { m: Match; set: Dispatch<SetStateAction<Match>> }
type SideProps = PageProps & { p: PlayerIdx };

const CAPS = MISSIONS.vpCaps;
const WHEN = { turn: 'End of your turn', command: 'Your Command phase', end: 'End of the battle' };

export function RoundPage({ m, set }: PageProps) {
  // the tabs and the Next and Back buttons are one thing: the turn (owner, 7 Dec 2026)
  const p = turnPlayer(m), r = m.round, cp = m.cp[p];
  return (
    <>
      <Seg tall label="Player" value={p} options={SIDES.map((q) => [q, <><span>{nameOf(m, q)}</span><b>{tally(m, q).total} VP</b></>] as const)} onPick={(q) => set((x) => showPlayer(x, q))} />
      <div className="list">
        <Row title="Command points" sub={`Gained ${cp.gained[r - 1]}, spent ${cp.spent[r - 1]} this round`}
          side={<Stepper label="Command points" value={cpOf(m, p)} onStep={(by) => set((x) => adjustCp(x, p, by > 0 ? 'gained' : 'spent', r, 1))} />} />
      </div>
      <Primary m={m} set={set} p={p} />
      <Secondary m={m} set={set} p={p} />
    </>
  );
}

/** One thing that scores: a tick where it scores once a turn, a count where it can score several times. */
function Score({ m, set, entry, title, sub }: PageProps & { entry: NewEntry; title: string; sub?: string }) {
  const { p, kind, key, opt, vp, round = m.round } = entry;
  const count = m.entries.filter((e) => e.p === p && e.kind === kind && e.key === key && e.opt === opt && e.round === round && e.turn === m.turn).length;
  const add = () => { play('point'); set((x) => addEntry(x, entry)); };
  const take = () => set((x) => removeLast(x, p, kind, key, opt, round));
  return entry.repeat
    ? <Row title={title} sub={[sub, `${vp} VP each`].filter(Boolean).join(', ')} side={<Stepper label={title} value={count} onStep={(by) => (by > 0 ? add() : take())} />} />
    : <Row on={count > 0} title={title} sub={sub} side={`${vp} VP`} onClick={count ? take : add} />;
}

function Primary({ m, set, p, title = 'Primary' }: SideProps & { title?: string }) {
  const t = tally(m, p), rows = primaryRows(m, p, m.round), end = m.round >= END_OF_BATTLE;
  return (
    <Group title={title} side={<small>{t.primary} / {CAPS.primaryTotal}{!end && `, this round ${t.primaryByRound[m.round - 1]} / ${CAPS.primaryPerRound}`}</small>} note={!rows.length && 'Nothing scores this round.'}>
      {rows.length > 0 && rows.flatMap((row) => {
        const tiers = row.opts.length > 1 && !!row.opts[0].group;
        const scores = row.opts.map((o) => (
          <Score key={row.key + o.opt} m={m} set={set} title={tiers ? `${o.label} objectives` : o.opt === 'bonus' ? o.label : row.text} sub={tiers ? undefined : WHEN[row.timing]}
            entry={{ p, kind: 'primary', key: row.key, opt: o.opt, group: o.group, label: row.opts.length > 1 ? `${row.text} (${o.label})` : o.label, vp: o.vp, repeat: o.repeat, round: m.round }} />
        ));
        return tiers ? [<Row key={row.key} title={row.text} sub={WHEN[row.timing]} />, ...scores] : scores;
      })}
    </Group>
  );
}

function Secondary({ m, set, p }: SideProps) {
  const pl = m.players[p], t = tally(m, p), tactical = pl.mode === 'tactical';
  const [choosing, setChoosing] = useState(false);
  return (
    <Group plain title="Secondary" side={<small>{t.secondary} / {CAPS.secondaryTotal}, this round {t.secondaryByRound[m.round - 1]} / {CAPS.secondaryPerRound}</small>}
      note={tactical && !pl.active.length && 'No cards yet: draw them here, or choose the ones you drew from a real deck.'}>
      {tactical && (
        <div className="chips">
          <Chip disabled={pl.active.length >= 2} onClick={() => { play('card'); set((x) => drawCard(x, p)); }}>Draw a card</Chip>
          <Chip onClick={() => setChoosing(true)}>Choose cards</Chip>
        </div>
      )}
      {pl.active.map((id) => <Card key={id} m={m} set={set} p={p} id={id} />)}
      {choosing && <CardsSheet m={m} set={set} p={p} onClose={() => setChoosing(false)} />}
    </Group>
  );
}

function Card({ m, set, p, id }: SideProps & { id: string }) {
  const [open, setOpen] = useState(false);
  const card = secondaryById(id), mode = m.players[p].mode, { fromRound = 1, turnCap } = SECONDARY_SCORING[id] ?? {};
  return (
    <div className="list">
      <div className="list-item">
        <div className="row-split">
          <Row icon={cardIcon(id)} title={card.name} sub={mode === 'fixed' ? `${card.when}, ${cardTotal(m, p, id)} / ${CAPS.fixedPerCard}` : card.when} next open={open} onClick={() => setOpen(!open)} />
          {mode === 'tactical' && <Chip onClick={() => set((x) => discardCard(x, p, id))}>Discard</Chip>}
        </div>
        {open && <p className="hint">{card.text}{turnCap && !card.text.includes('max') ? ` (up to ${turnCap} VP a turn)` : ''}</p>}
        {m.round < fromRound && <p className="hint">Scores from round {fromRound}.</p>}
      </div>
      {secondaryOpts(id, mode).map((o) => (
        <Score key={o.opt} m={m} set={set} title={o.label} entry={{ p, kind: 'secondary', key: id, opt: o.opt, group: o.group, label: `${card.name}: ${o.label}`, vp: o.vp, repeat: o.repeat }} />
      ))}
    </div>
  );
}

function CardsSheet({ m, set, p, onClose }: SideProps & { onClose: () => void }) {
  const pl = m.players[p], gone = (id: string) => pl.discarded.includes(id) && !pl.active.includes(id);
  // in play first, discarded last, as it was when the sheet opened: a tap must not make the rows jump
  const [cards] = useState(() => { const at = (id: string) => (pl.active.includes(id) ? 0 : gone(id) ? 2 : 1); return [...MISSIONS.secondaries].sort((a, b) => at(a.id) - at(b.id)); });
  return (
    <Sheet title="Secondary cards" onClose={onClose}>
      <p className="hint">{pl.active.length} of 2 in play, {pl.deck.length} in the deck.</p>
      <div className="list">
        {cards.map((c) => {
          const on = pl.active.includes(c.id);
          return <Row key={c.id} on={on} disabled={!on && pl.active.length >= 2} icon={cardIcon(c.id)} title={c.name} sub={c.when} side={gone(c.id) ? 'Discarded' : undefined} onClick={() => set((x) => (on ? dropCard : pickCard)(x, p, c.id))} />;
        })}
      </div>
    </Sheet>
  );
}

const totals = (m: Match) => {
  const [a, b] = SIDES.map((p) => tally(m, p));
  return [['Primary', a.primary, b.primary], ['Secondary', a.secondary, b.secondary], ['Battle Ready army', a.battleReady, b.battleReady]] as const;
};

export function ResultPage({ m, set }: PageProps) {
  const w = winner(m);
  return (
    <>
      <Outcome ids={m.players.map((x) => x.faction)} title={w === null ? 'Draw' : `${nameOf(m, w)} wins`} score={SIDES.map((p) => tally(m, p).total)} />
      {SIDES.map((p) => primaryRows(m, p, END_OF_BATTLE).length > 0 && <Primary key={p} m={m} set={set} p={p} title={nameOf(m, p)} />)}
      <VsRows names={SIDES.map((p) => nameOf(m, p))} rows={totals(m)} />
    </>
  );
}

export function ScoreSheet({ m, set, map, onMap, onClose }: PageProps & { map: string; onMap: () => void; onClose: () => void }) {
  const t = SIDES.map((p) => tally(m, p));
  const rounds = [...new Set(m.entries.map((e) => e.round))].sort((a, b) => b - a);
  const inRound = (p: PlayerIdx, r: number) => t[p].primaryByRound[r - 1] + t[p].secondaryByRound[r - 1];
  return (
    <Sheet title="Score" onClose={onClose}>
      <VsRows names={SIDES.map((p) => nameOf(m, p))} rows={[...totals(m), ['Total', t[0].total, t[1].total]]} />
      {rounds.map((r) => (
        <Group key={r} title={r >= END_OF_BATTLE ? 'End of the battle' : `Round ${r}`} side={<small>{inRound(0, r)} : {inRound(1, r)}</small>}>
          {m.entries.filter((e) => e.round === r).reverse().map((e) => {
            const counted = t[e.p].counted.get(e.id) ?? 0;
            return (
              <div key={e.id} className="row-split">
                <Row title={e.label} sub={nameOf(m, e.p)} side={<b>{counted === e.vp ? `+${e.vp}` : `+${counted} of ${e.vp}`}</b>} />
                <button type="button" className="round-btn plain" aria-label={`Remove ${e.label}`} onClick={() => set((x) => removeEntry(x, e.id))}><Icon name="delete" size={20} /></button>
              </div>
            );
          })}
        </Group>
      ))}
      <div className="list">
        <Row title="Map" side={map} next onClick={onMap} />
        {m.stage === 'round' && <Row tone="act" title="End the battle now" onClick={() => { set((x) => ({ ...x, stage: 'result', round: END_OF_BATTLE, turn: 0 })); onClose(); }} />}
      </div>
    </Sheet>
  );
}
