// The army builder: the roster, and one page to its right, a unit's or the army's rules. On a phone the page slides over
// the roster and a swipe drags both with the finger; on a wider screen they stand side by side.
import { useEffect, useMemo, useRef, useState } from 'react';
import { syncList } from '../../engine/army';
import type { ArmyList, FactionData } from '../../engine/types';
import { loadFaction, type FactionIndex } from '../data';
import { NavHead } from '../kit';
import { AddSheet } from './AddSheet';
import { armyOf } from './army';
import { DetachmentSheet } from './DetachmentSheet';
import { FactionSheet } from './FactionSheet';
import { JoinSheet } from './JoinSheet';
import { usePager, useWide } from './pager';
import { Points, type Opened } from './parts';
import { Roster } from './Roster';
import { RulesPage } from './RulesPage';
import { UnitPage, type UnitTab } from './UnitPage';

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
  const [page, setPage] = useState('rules'); // 'rules' or the uid of a unit
  const [opened, setOpened] = useState<Opened | null>(null);
  const [tab, setTab] = useState<UnitTab>('sheet');
  const [note, setNote] = useState('');
  const wide = useWide();
  const pager = usePager(() => setPage('rules'));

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
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(''), 3000); return () => clearTimeout(t); }, [note]);

  const a = useMemo(() => (faction?.id === list.factionId ? armyOf(list, faction, onChange) : null), [list, faction]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = useMemo(() => (faction ? [...faction.datasheets, ...faction.armyRules, ...faction.detachments.flatMap((d) => [...d.rules, ...d.enhancements, ...d.stratagems])].map((x) => x.name) : []), [faction]);

  const close = () => setOpened(null);
  const pickFaction = (id: string) => {
    chosen.current = true;
    const unnamed = !list.name.trim() || list.name === 'New army';
    onChange({ ...list, name: unnamed ? index?.factions.find((f) => f.id === id)?.name ?? list.name : list.name, factionId: id, subfaction: undefined, detachments: [], disposition: undefined, units: [] });
    setPage('rules');
  };
  const pickChapter = (keyword?: string) => {
    const lost = a?.setChapter(keyword);
    if (lost) setNote(`Taken out: ${lost} that only the other ${a!.subs?.label ?? 'one'} has`);
  };
  const factionSheet = (onClose: () => void) => <FactionSheet index={index} list={list} faction={faction} fresh={asking} onFaction={pickFaction} onChapter={pickChapter} onClose={onClose} />;
  // leaving a new army before it has a faction leaves no army behind
  if (asking) return <><NavHead title="New army" onBack={onDone} />{factionSheet(() => (chosen.current ? setAsking(false) : onDone()))}</>;
  if (!a) return <><NavHead title={list.name} onBack={onDone} /><p className="hint empty" role="status">{failed ? 'The units of this faction could not be loaded. Check the connection and open the army again.' : 'Loading…'}</p></>;

  const u = a.unit(page), show = (to: string) => { setPage(to); pager.show(true); };
  const back = () => { pager.show(false); if (wide) setPage('rules'); };
  return (
    <>
      <div className={pager.shown ? 'panes shown' : 'panes'} {...(wide ? {} : pager.touch)}>
        <div className="pane" inert={!wide && pager.shown}>
          <NavHead title={list.name || 'Army'} onBack={onDone}><Points a={a} /></NavHead>
          <main className="screen"><Roster a={a} open={wide ? page : undefined} onUnit={show} onAdd={(section) => setOpened({ kind: 'add', section })} onRules={() => show('rules')} onDetachments={() => setOpened({ kind: 'detachments' })} /></main>
        </div>
        <div className="pane" inert={!wide && !pager.shown}>
          {u ? <UnitPage key={u.uid} a={a} u={u} names={names} tab={tab} onTab={setTab} onBack={back} onUnit={setPage} onOpen={setOpened} />
            : <RulesPage a={a} names={names} onBack={wide ? undefined : back} onOpen={setOpened} onDelete={onDelete} />}
        </div>
      </div>
      {/* outside the pages: a finger moving on a sheet must not drag them */}
      {note && <div className="toast" role="status">{note}</div>}
      {opened?.kind === 'add' && <AddSheet a={a} section={opened.section} onSection={(section) => setOpened({ kind: 'add', section })} onClose={close} />}
      {opened?.kind === 'join' && <JoinSheet a={a} uid={opened.uid} what={opened.what} onClose={close} />}
      {opened?.kind === 'detachments' && <DetachmentSheet a={a} names={names} onClose={close} />}
      {opened?.kind === 'faction' && factionSheet(close)}
    </>
  );
}
