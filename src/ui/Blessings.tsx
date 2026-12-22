// Blessings of Khorne roll: re-roll dice, then select up to two Blessings individually.
import { useState } from 'react';
import { DockMain } from './battle/MainButton';
import { BLESSINGS, blessingNeed, type BlessingPick } from '../factions/blessings';
import { Icon } from './Icon';
import { Die } from './RollOverlay';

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

  const row = (key: string, on: boolean, name: string, fx: string, onClick: () => void) => (
    <button key={key} type="button" className={`form-row ${on ? 'on' : ''}`} aria-pressed={on} onClick={onClick}>
      <span className="form-tick" aria-hidden="true">{on && <Icon name="check" size={16} />}</span>
      <span className="grow form-text"><b>{name}</b><small>{fx}</small></span>
    </button>
  );
  return (
    <div className="bk">
      <div className="mv-head"><span className="mv-text"><b>{title}</b><span>{picks.length ? 'Choose up to two' : `These dice pay for no Blessing${rerolls ? ': re-roll some' : ''}`}</span></span></div>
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
          <button type="button" className="chip-pick" disabled={!sel.length} onClick={() => { onReroll(sel); setSel([]); setSelectedIds([]); setReborn(false); }}>Re-roll {sel.length || ''}</button>
        </div>
      )}
      {picks.length ? (
        <>
          <div className="form-list">
            {BLESSINGS.filter((b) => available.has(b.id)).map((b) => {
              const chosen = selectedIds.includes(b.id);
              return row(b.id, chosen, b.name, `${b.short}, ${blessingNeed(b)}`, () => {
                setReborn(false);
                setSelectedIds((ids) => chosen ? ids.filter((id) => id !== b.id) : ids.length < 2 ? [...ids, b.id] : ids);
              });
            })}
            {picks.some((p) => p.reborn) && row('reborn', reborn, 'Reborn in Blood', 'Angron returns, three 6s', () => { setSelectedIds([]); setReborn(true); })}
          </div>
          {selectedIds.length === 2 && !selectedPick && <div className="hint">This roll cannot pay for these two Blessings together</div>}
        </>
      ) : null}
      <DockMain label="Confirm" note={reborn ? 'Reborn in Blood' : BLESSINGS.filter((b) => selectedIds.includes(b.id)).map((b) => b.name).join(', ') || 'Pick up to two'} disabled={!selectedPick} onClick={() => selectedPick && onPick(selectedPick)} />
    </div>
  );
}
