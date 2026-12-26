// Blessings of Khorne roll: re-roll dice, then select up to two Blessings individually.
import { useState } from 'react';
import { DockMain } from './battle/MainButton';
import { head } from './battle/panels/parts';
import { BLESSINGS, blessingNeed, type BlessingPick } from '../factions/blessings';
import { Die } from './RollOverlay';
import { Chip, Row } from './kit';

export function findBlessingPick(picks: BlessingPick[], ids: string[]): BlessingPick | undefined {
  return picks.find((pick) => !pick.reborn && pick.ids.length === ids.length && pick.ids.every((id) => ids.includes(id)));
}

interface Props {
  title: string;
  dice: number[];
  picks: BlessingPick[];
  rerolls: number;
  rerollFrom?: string;
  onReroll: (idx: number[]) => void;
  onPick: (p: BlessingPick) => void;
}

export function BlessingsPanel({ title, dice, picks, rerolls, rerollFrom, onReroll, onPick }: Props) {
  const [sel, setSel] = useState<number[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [reborn, setReborn] = useState(false);
  const toggle = (i: number) => setSel((x) => (x.includes(i) ? x.filter((y) => y !== i) : x.length < rerolls ? [...x, i] : x));
  const available = new Set(picks.flatMap((p) => p.ids));
  const selectedPick = reborn ? picks.find((p) => p.reborn) : findBlessingPick(picks, selectedIds);

  return (
    <div className="bk">
      {head(title, picks.length ? 'Choose up to two' : `These dice pay for no Blessing${rerolls ? ': re-roll some' : ''}`)}
      <div className="bk-dice">
        {dice.map((v, i) => (
          <button key={`${i}-${v}`} type="button" className={`bk-die ${sel.includes(i) ? 'sel' : ''}`} disabled={!rerolls} onClick={() => toggle(i)} aria-label={`Die ${v}${sel.includes(i) ? ', to re-roll' : ''}`}>
            <Die v={v} size={30} color={sel.includes(i) ? '#c8262a' : undefined} />
          </button>
        ))}
      </div>
      {rerolls > 0 && (
        <div className="bk-rr">
          <span className="hint grow">{rerollFrom}: tap up to {rerolls} {rerolls === 1 ? 'die' : 'dice'} to re-roll</span>
          <Chip disabled={!sel.length} onClick={() => { onReroll(sel); setSel([]); setSelectedIds([]); setReborn(false); }}>Re-roll {sel.length || ''}</Chip>
        </div>
      )}
      {picks.length ? (
        <>
          <div className="list">
            {BLESSINGS.filter((b) => available.has(b.id)).map((b) => {
              const chosen = selectedIds.includes(b.id);
              return (
                <Row key={b.id} title={b.name} sub={`${b.short}, ${blessingNeed(b)}`} on={chosen} onClick={() => {
                  setReborn(false);
                  setSelectedIds((ids) => chosen ? ids.filter((id) => id !== b.id) : ids.length < 2 ? [...ids, b.id] : ids);
                }} />
              );
            })}
            {picks.some((p) => p.reborn) && <Row title="Reborn in Blood" sub="Angron returns, three 6s" on={reborn} onClick={() => { setSelectedIds([]); setReborn(true); }} />}
          </div>
          {selectedIds.length === 2 && !selectedPick && <div className="hint">This roll cannot pay for these two Blessings together</div>}
        </>
      ) : null}
      <DockMain label="Confirm" note={reborn ? 'Reborn in Blood' : BLESSINGS.filter((b) => selectedIds.includes(b.id)).map((b) => b.name).join(', ') || 'Pick up to two'} disabled={!selectedPick} onClick={() => selectedPick && onPick(selectedPick)} />
    </div>
  );
}
