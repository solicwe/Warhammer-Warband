// The army as a list: what it is, what is wrong with it, and its units by section. A squad stands with its Leader and
// Support on one card, a transport with the units that start the battle in it.
import type { ReactNode } from 'react';
import { listDisposition, listDispositionOptions } from '../../engine/game';
import { dispositionById } from '../../engine/config';
import { reserveOf } from '../../engine/armyGroups';
import { supportIn, transportLoads, wargearSummary } from '../../engine/army';
import { plural } from '../../engine/text';
import type { ArmyUnitEntry } from '../../engine/types';
import { Emblem } from '../Emblem';
import { Icon } from '../icons/Icon';
import { Ask, Group, PickRow, Row } from '../kit';
import type { Army } from './army';
import { joinedTo, loadText, START } from './joins';
import { Enh, UnitArt, words } from './parts';
import { SECTIONS, type Section } from './sections';

export interface RosterProps {
  a: Army;
  /** the unit whose page stands beside the list */
  open?: string;
  onUnit: (uid: string) => void;
  onAdd: (s: Section) => void;
  onRules: () => void;
  onDetachments: () => void;
}

export function Roster({ a, open, onUnit, onAdd, onRules, onDetachments }: RosterProps) {
  const { list, faction } = a, loads = transportLoads(list, faction);
  const rides = (u: ArmyUnitEntry) => a.unit(u.embarkIn);

  /** `n`: the number of a half of a split unit; the second half has the points of the first */
  const row = (u: ArmyUnitEntry, inside: boolean, n?: number, second?: boolean) => {
    const sheet = a.sheetOf(u.datasheet), load = loads.find((t) => t.uid === u.uid), start = reserveOf(list, u);
    const models = n === undefined ? u.models : second ? Math.floor(u.models / 2) : Math.ceil(u.models / 2);
    const wrong = !sheet ? 'not in 11th edition' : !a.allowed(sheet) && `${a.subName(sheet.subfaction)} only`;
    const facts = words(
      models > 1 && `${models} models`,
      sheet?.keywords.includes('EPIC HERO') && 'Epic Hero', sheet?.keywords.includes('AIRCRAFT') && 'Aircraft',
      u.warlord && 'Warlord', u.attachTo && inside && (supportIn(list, sheet) ? 'Support' : 'Leader'),
      load && (load.riders.length ? `carries ${loadText(load)}` : `empty, room for ${load.pools?.map((p) => p.capacity).join(' and ') ?? load.capacity}`),
      start && START[start], sheet?.subfaction && !wrong && a.subName(sheet.subfaction), wargearSummary(sheet, u).toLowerCase(),
    );
    const tax = a.taxes.get(u.uid);
    return (
      <Row key={`${u.uid}${second ? '-2' : ''}`} lead={<UnitArt sheet={sheet} />} title={n === undefined ? u.datasheet : `${u.datasheet} ${n}`} current={open === u.uid} next onClick={() => onUnit(u.uid)}
        sub={<>{wrong && <b className="over">{wrong}</b>}{wrong && facts && ', '}{facts}{u.enhancement && <Enh>{u.enhancement}</Enh>}</>}
        side={second ? <small>in {n! - 1}</small> : <><b>{a.ptsOf(u)}</b>{tax ? <small>copy +{tax}</small> : null}</>} />
    );
  };
  const rows = (u: ArmyUnitEntry, inside: boolean): ReactNode[] => {
    if (!u.split || u.models < 2) return [row(u, inside)];
    // a split unit stands as the two it becomes, numbered through the whole list
    const n = list.units.slice(0, list.units.indexOf(u)).filter((x) => x.datasheet === u.datasheet && x.split && x.models > 1).length * 2 + 1;
    return [row(u, inside, n), row(u, inside, n + 1, true)];
  };
  /** the characters of a squad, their own bodyguards before them, then the squad */
  const squad = (u: ArmyUnitEntry, inside: boolean, depth = 0): ReactNode[] => {
    const joined = depth < 4 ? joinedTo(a, u.uid).sort((x, y) => Number(!!supportIn(list, a.sheetOf(x.datasheet))) - Number(!!supportIn(list, a.sheetOf(y.datasheet)))) : [];
    return [...joined.flatMap((c) => squad(c, true, depth + 1)), ...rows(u, inside || joined.length > 0)];
  };
  /** a squad stands in the section of its first character */
  const home = (u: ArmyUnitEntry) => a.sectionOf(a.sheetOf((joinedTo(a, u.uid)[0] ?? u).datasheet));
  const tops = list.units.filter((u) => !a.unit(u.attachTo) && !rides(u));

  const cards = (units: ArmyUnitEntry[]) => {
    const out: { key: string; single: boolean; rows: ReactNode[] }[] = [];
    for (const u of units) {
      const inside = list.units.filter((r) => !r.attachTo && rides(r) === u), group = inside.length > 0 || joinedTo(a, u.uid).length > 0;
      const own = [...squad(u, false), ...inside.map((r) => <div key={`in-${r.uid}`} className="roster-in">{squad(r, true)}</div>)];
      const last = out[out.length - 1];
      if (!group && last?.single) last.rows.push(...own); else out.push({ key: u.uid, single: !group, rows: own });
    }
    return out.map((c) => <div key={c.key} className="list">{c.rows}</div>);
  };

  const ways = listDispositionOptions(list, faction), way = listDisposition(list, faction);
  const allies = faction.datasheets.some((d) => a.sectionOf(d) === 'allies' && a.offered(d)) || tops.some((u) => home(u) === 'allies');
  return (
    <>
      <div className="list">
        <Row lead={<Emblem factionId={list.factionId} sub={list.subfaction} />} title={words(faction.name, a.subName(list.subfaction))} onClick={onRules} label="Army rules"
          sub={words(a.size.name, ...a.pools.map((p) => `${p.label} ${p.spent} of ${p.cap}${p.unit === 'unit' ? '' : ' pts'}`))} side={<Icon name="gear" size={24} />} />
        {faction.detachments.length > 0 && <Row title={list.detachments.join(' + ') || 'Choose a Detachment'} next onClick={onDetachments}
          sub={list.detachments.length ? words(a.dpText, ways.length < 2 && way && dispositionById(way).name) : undefined} />}
        {ways.length > 1 && <PickRow label="Force Disposition" value={way!} options={ways.map((w) => [w, dispositionById(w).name] as const)} onPick={(w) => a.set({ disposition: dispositionById(w).name })} />}
      </div>
      {!list.units.length ? <p className="hint">Add units with the + of each section.</p> : <Problems a={a} onUnit={onUnit} />}
      {SECTIONS.filter((s) => s.id !== 'allies' || allies).map((s) => (
        <Group key={s.id} plain title={<><Icon name={s.icon} size={22} /> {s.title}</>} side={<button type="button" className="round-btn" aria-label={`Add ${s.title}`} onClick={() => onAdd(s.id)}><Icon name="plus" size={20} /></button>}>
          {cards(tops.filter((u) => home(u) === s.id))}
        </Group>
      ))}
    </>
  );
}

/** What is wrong with the list: one thing as a line, several behind one row. One about a unit opens that unit. */
function Problems({ a, onUnit }: { a: Army; onUnit: (uid: string) => void }) {
  const { problems } = a;
  const line = (text: string, i: number) => { const u = a.unitIn(text); return <Row key={i} title={<span className="err">{text}</span>} next={!!u} onClick={u && (() => onUnit(u.uid))} />; };
  if (!problems.length) return null;
  if (problems.length === 1) return <div className="list">{line(problems[0], 0)}</div>;
  return <Ask title={<span className="err">{plural(problems.length, 'thing')} to fix</span>} now={problems[0]}><div className="list">{problems.map(line)}</div></Ask>;
}
