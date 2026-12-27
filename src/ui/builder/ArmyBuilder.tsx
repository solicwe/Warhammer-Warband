// The army builder: the roster and, to its right, the army's rules. On a phone a unit opens under its own row, and a swipe goes
// from one page to the other; on a wider screen both stand side by side, and an open unit takes the place of the rules.
import { useEffect, useMemo, useRef, useState } from 'react';
import { syncList } from '../../engine/army';
import type { ArmyList, ArmyUnitEntry, FactionData } from '../../engine/types';
import { loadFaction, type FactionIndex } from '../data';
import { Chip, NavHead } from '../kit';
import { AddSheet } from './AddSheet';
import { armyOf } from './army';
import { DetachmentSheet } from './DetachmentSheet';
import { FactionSheet } from './FactionSheet';
import { JoinSheet } from './JoinSheet';
import { usePager, useWide } from './pager';
import { Points, type Opened } from './parts';
import { Roster } from './Roster';
import { RulesPage } from './RulesPage';
import { Dots, UnitMenu } from './UnitMenu';
import { UnitPanel } from './UnitPanel';

interface Props {
  list: ArmyList;
  index: FactionIndex | null;
  onChange: (l: ArmyList) => void;
  onDone: () => void;
  onDelete?: () => void;
  /** a new army: it asks for its faction before anything else */
  fresh?: boolean;
}

export function ArmyBuilder({ list, index, onChange, onDone, onDelete, fresh }: Props) {
  const [faction, setFaction] = useState<FactionData | null>(null), [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(!!fresh), chosen = useRef(false);
  const [open, setOpen] = useState(''); // the unit that is open
  const [opened, setOpened] = useState<Opened | null>(null);
  const [note, setNote] = useState<{ text: string; undo?: ArmyList } | null>(null);
  const wide = useWide(), pager = usePager();

  useEffect(() => {
    let live = true;
    setFaction(null); setFailed(false);
    loadFaction(list.factionId).then((f) => { if (live) setFaction(f); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [list.factionId]);
  // a list saved with an older book: names, prices and wargear as they are now
  useEffect(() => {
    if (faction?.id !== list.factionId) return;
    const now = syncList(list, faction);
    if (now !== list) onChange(now);
  }, [faction, list]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), note.undo ? 6000 : 3000); return () => clearTimeout(t); }, [note]);

  // whatever is changed next, a deletion can no longer be taken back without losing it
  const change = (l: ArmyList) => { setNote(null); onChange(l); };
  const a = useMemo(() => (faction?.id === list.factionId ? armyOf(list, faction, change) : null), [list, faction]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = useMemo(() => (faction ? [...faction.datasheets, ...faction.armyRules, ...faction.detachments.flatMap((d) => [...d.rules, ...d.enhancements, ...d.stratagems])].map((x) => x.name) : []), [faction]);

  const close = () => setOpened(null);
  const pickFaction = (id: string) => {
    chosen.current = true;
    const unnamed = !list.name.trim() || list.name === 'New army';
    change({ ...list, name: unnamed ? index?.factions.find((f) => f.id === id)?.name ?? list.name : list.name, factionId: id, subfaction: undefined, detachments: [], disposition: undefined, units: [] });
  };
  const pickChapter = (keyword?: string) => {
    const lost = a?.setChapter(keyword);
    if (lost) setNote({ text: `Taken out: ${lost} that only the other ${a!.subs?.label ?? 'one'} has` });
  };
  const remove = (u: ArmyUnitEntry) => { a!.remove(u.uid); setNote({ text: `${u.datasheet} deleted`, undo: list }); };
  const factionSheet = (onClose: () => void) => <FactionSheet index={index} list={list} faction={faction} fresh={asking} onFaction={pickFaction} onChapter={pickChapter} onClose={onClose} />;
  // leaving a new army before it has a faction leaves no army behind
  if (asking) return <><NavHead title="New army" onBack={onDone} />{factionSheet(() => (chosen.current ? setAsking(false) : onDone()))}</>;
  if (!a) return <><NavHead title={list.name} onBack={onDone} /><p className="hint empty" role="status">{failed ? 'The units of this faction could not be loaded. Check the connection and open the army again.' : 'Loading…'}</p></>;

  const u = a.unit(open), menuOf = opened?.kind === 'menu' && a.unit(opened.uid), menu = (uid: string, at: DOMRect) => setOpened({ kind: 'menu', uid, at });
  return (
    <>
      <div className={pager.shown ? 'panes shown' : 'panes'} {...(wide ? {} : pager.touch)}>
        <div className="pane" inert={!wide && pager.shown}>
          <NavHead title={list.name || 'Army'} onBack={onDone}><Points a={a} /></NavHead>
          <main className="screen"><Roster a={a} names={names} open={open} beside={wide} onUnit={setOpen} onMenu={menu} onAdd={(section) => setOpened({ kind: 'add', section })} onRules={() => (wide ? setOpen('') : pager.show(true))} onDetachments={() => setOpened({ kind: 'detachments' })} /></main>
        </div>
        <div className="pane" inert={!wide && !pager.shown}>
          {u && wide ? <><NavHead title={u.datasheet} onBack={() => setOpen('')}><Dots of={u} onMenu={menu} /></NavHead><main key={u.uid} className="screen"><UnitPanel a={a} u={u} names={names} /></main></>
            : <RulesPage a={a} names={names} onBack={wide ? undefined : () => pager.show(false)} onOpen={setOpened} onDelete={onDelete} />}
        </div>
      </div>
      {/* outside the pages: a finger moving on a sheet must not drag them */}
      {note && <div className="toast" role="status">{note.text}{note.undo && <Chip onClick={() => change(note.undo!)}>Undo</Chip>}</div>}
      {menuOf && opened?.kind === 'menu' && <UnitMenu a={a} u={menuOf} at={opened.at} onOpen={setOpened} onDelete={() => remove(menuOf)} onClose={close} />}
      {opened?.kind === 'add' && <AddSheet a={a} section={opened.section} onSection={(section) => setOpened({ kind: 'add', section })} onClose={close} />}
      {opened?.kind === 'join' && <JoinSheet a={a} uid={opened.uid} what={opened.what} onClose={close} />}
      {opened?.kind === 'detachments' && <DetachmentSheet a={a} names={names} onClose={close} />}
      {opened?.kind === 'faction' && factionSheet(close)}
    </>
  );
}
