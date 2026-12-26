// Everything about one unit of the army on one page: its datasheet, and all that can be chosen for it. A tap on a row that
// needs a list (a squad, a transport) opens a sheet; the rest is changed right here.
import { useMemo } from 'react';
import { bestMark, allegiance, buildUnits, CHAOS_MARKS, enhancementOptions, GODS, isRetinue, markable, splitRuleOf, supportIn } from '../../engine/army';
import { groupOf, groupRoot } from '../../engine/armyGroups';
import { plural } from '../../engine/text';
import type { ArmyUnitEntry, DatasheetData } from '../../engine/types';
import { Em } from '../Em';
import { Icon, type IconName } from '../icons/Icon';
import { Ask, Chip, Group, NavHead, Row, Seg, Toggle, useSure } from '../kit';
import { titleCase } from '../library';
import { datasheetVariants } from '../loadout';
import { DatasheetView, weaponCounts } from '../Sheet';
import type { Army } from './army';
import { canBeWarlord, cargoOf, loadText, placeName, placeOf, ridesFor, sizesOf, squadsFor, START, startOf, type Place } from './joins';
import { Enh, Points, UnitArt, words, type Opened } from './parts';
import { hasWargear, Wargear } from './Wargear';

export type UnitTab = 'sheet' | 'options';

interface Props {
  a: Army;
  u: ArmyUnitEntry;
  /** the names rule texts print bold */
  names: string[];
  tab: UnitTab;
  onTab: (t: UnitTab) => void;
  onBack: () => void;
  onUnit: (uid: string) => void;
  onOpen: (o: Opened) => void;
}

export function UnitPage({ a, u, names, tab, onTab, onBack, onUnit, onOpen }: Props) {
  const sheet = a.sheetOf(u.datasheet), root = groupRoot(a.list, u), group = groupOf(a.list, root);
  const [sure, remove] = useSure(() => { onBack(); a.remove(u.uid); });
  return (
    <>
      <NavHead title={u.datasheet} onBack={onBack}><Points a={a} /></NavHead>
      <div className="unit-bar">
        {sheet && <Seg label="Show" value={tab} options={[['sheet', 'Datasheet'], ['options', 'Options']]} onPick={onTab} />}
        {!sure && <button type="button" className="round-btn" aria-label={`Duplicate ${u.datasheet}`} onClick={() => a.duplicate(u)}><Icon name="duplicate" size={20} /></button>}
        <button type="button" className={sure ? 'second-btn bad armed' : 'round-btn bad'} aria-label={sure ? undefined : `Delete ${u.datasheet}`} onClick={remove}>{sure ? 'Delete' : <Icon name="delete" size={20} />}</button>
      </div>
      <main className="screen unit-page" data-tab={sheet ? tab : 'options'}>
        {group.length > 1 && (
          <div className="unit-strip" aria-label="The units that start together">
            {[...group.slice(1), root].map((x) => {
              const d = a.sheetOf(x.datasheet), as = x === root ? plural(x.models, 'model') : isRetinue(d) ? 'Retinue' : supportIn(a.list, d) ? 'Support' : 'Leader';
              return (
                <button key={x.uid} type="button" className="unit-pill" aria-pressed={x === u} onClick={() => onUnit(x.uid)}>
                  <span className="pill-face"><UnitArt sheet={d} small /></span>
                  <span className="pill-text"><b className="pill-name">{x.datasheet}</b><small className="pill-tag">{as}, {a.ptsOf(x)} pts</small></span>
                </button>
              );
            })}
          </div>
        )}
        <div className="unit-options">{sheet ? <Options a={a} u={u} sheet={sheet} names={names} onOpen={onOpen} /> : <p className="hint">This unit is not in 11th edition. Delete it from the army.</p>}</div>
        {sheet && <Card a={a} u={u} sheet={sheet} />}
      </main>
    </>
  );
}

/** The printed card with the models and weapons this unit has now. */
function Card({ a, u, sheet }: { a: Army; u: ArmyUnitEntry; sheet: DatasheetData }) {
  const { list, faction } = a;
  const models = useMemo(() => {
    try { return buildUnits({ ...list, units: [{ ...u, attachTo: undefined }] }, faction, 0).flatMap((x) => x.models); } catch { return undefined; }
  }, [list, faction, u]);
  return <div className="unit-card"><DatasheetView sheet={sheet} factionId={faction.id} list={list} variants={models && datasheetVariants(sheet, models)} counts={models && weaponCounts(models)} /></div>;
}

function Options({ a, u, sheet, names, onOpen }: { a: Army; u: ArmyUnitEntry; sheet: DatasheetData; names: string[]; onOpen: (o: Opened) => void }) {
  const { list } = a, sizes = sizesOf(sheet), wrong = a.problems.filter((p) => a.unitIn(p)?.datasheet === u.datasheet);
  const split = splitRuleOf(sheet), gods = allegiance(sheet), start = startOf(a, u), riding = a.unit(groupRoot(list, u).embarkIn);
  const kind = start.now ?? start.kind;
  return (
    <>
      {wrong.length > 0 && <div className="list">{wrong.map((p, i) => <Row key={i} title={<span className="err">{p}</span>} />)}</div>}
      {sizes.length > 1 && (
        <Seg tall label="Unit size" value={u.models} onPick={(n) => a.setUnit(u.uid, { models: n, pts: sizes.find((o) => o.models === n)!.pts })}
          options={sizes.map((o) => [o.models, <>{plural(o.models, 'model')}<b className={o.models !== u.models && a.points + o.pts - u.pts > a.size.points ? 'over' : undefined}>{o.pts}</b></>] as const)} />
      )}
      <Enhancements a={a} u={u} names={names} />
      <Joins a={a} u={u} onOpen={onOpen} />
      <div className="list">
        {(u.warlord || canBeWarlord(a, sheet)) && <Toggle icon="character" label="Warlord" on={!!u.warlord} onFlip={(on) => a.setWarlord(u.uid, on)} />}
        {!riding && <Toggle icon="reserves" label={START[kind]} on={!!start.now} onFlip={(on) => a.setStart(u, { reserve: on ? kind : undefined })}
          sub={start.without.length > 0 ? `No Deep Strike: ${start.without.join(', ')} ${start.without.length > 1 ? 'do' : 'does'} not have it` : undefined} />}
        {split && !split.must && <Toggle icon="battleline" label={split.name} sub={split.label} on={!!u.split} onFlip={(on) => a.setUnit(u.uid, { split: on })} />}
        {split?.must && <Row icon="battleline" title={split.name} sub={split.label} />}
      </div>
      {gods && <Marks title="Daemonic Allegiance" note="The god it serves: a keyword and a bonus." marks={GODS} plus={gods} now={u.mark ?? GODS[0]} onPick={(mark) => a.setUnit(u.uid, { mark })} best={bestMark(sheet)} />}
      {!gods && list.detachments.includes('Pactbound Zealots') && markable(sheet) && (
        <Marks title="Mark of Chaos" note="Pactbound Zealots: it works after a passed Dark Pact." marks={CHAOS_MARKS.filter((k) => k !== 'KHORNE' || !sheet.keywords.includes('PSYKER'))}
          now={u.mark ?? 'CHAOS UNDIVIDED'} onPick={(k) => a.setUnit(u.uid, { mark: k === 'CHAOS UNDIVIDED' ? undefined : k })} best={bestMark(sheet)} />
      )}
      {hasWargear(sheet, u.models) && <Wargear sheet={sheet} u={u} onChange={(patch) => a.setUnit(u.uid, patch)} />}
    </>
  );
}

function Enhancements({ a, u, names }: { a: Army; u: ArmyUnitEntry; names: string[] }) {
  const options = enhancementOptions(a.list, a.faction, u), mine = u.enhancement;
  if (!options.length && !mine) return null;
  const stray = mine && !options.some((e) => e.name === mine);
  return (
    <Ask icon="relic" title="Enhancement" now={mine ? <Enh>{mine}, +{u.enhancementPts} pts</Enh> : 'None'}>
      <div className="list">
        {stray && <Row on title={<Enh>{mine}</Enh>} sub="Not in the chosen Detachments: tap to take it off" onClick={() => a.setEnhancement(u.uid)} />}
        {options.map((e) => {
          const on = e.name === mine, other = a.list.units.find((x) => x !== u && x.enhancement === e.name);
          return (
            <Row key={e.detachment + e.name} on={on} title={<Enh>{e.name}</Enh>} side={<b>+{e.pts}</b>} onClick={() => a.setEnhancement(u.uid, on ? undefined : e)}
              sub={<><span className="enh-text"><Em text={e.text} names={names} /></span><span className="note">{words(e.detachment, e.upgrade && 'Upgrade', other && (e.upgrade ? `also on ${other.datasheet}` : `now on ${other.datasheet}: a tap moves it here`))}</span></>} />
          );
        })}
      </div>
    </Ask>
  );
}

const JOIN: Record<Extract<Opened, { kind: 'join' }>['what'], IconName> = { squad: 'battleline', leader: 'character', support: 'allies', retinue: 'battleline', ride: 'transport', cargo: 'transport' };

/** The squad it leads, its own Leader and Support, the transport it starts in and what it carries. */
function Joins({ a, u, onOpen }: { a: Army; u: ArmyUnitEntry; onOpen: (o: Opened) => void }) {
  const squad = a.unit(u.attachTo), squads = squadsFor(a, u), rides = ridesFor(a, u), cargo = cargoOf(a, u);
  const list = (units: ArmyUnitEntry[]) => units.map((x) => x.datasheet).join(', ');
  const row = (what: Extract<Opened, { kind: 'join' }>['what'], uid: string, title: string, now: string) => <Row key={what + uid} icon={JOIN[what]} title={title} sub={now} next onClick={() => onOpen({ kind: 'join', uid, what })} />;
  const places = (host: ArmyUnitEntry) => (['leader', 'support', 'retinue'] as Place[]).flatMap((place) => {
    const p = placeOf(a, host, place), others = p.now.filter((x) => x !== u);
    // on the page of one of its characters: only the places that can still take somebody beside it
    const open = host === u ? p.now.length || p.here.length || p.fresh.length : others.length || p.here.some((x) => !x.leave.length) || p.fresh.some((x) => !x.leave.length);
    const name = placeName(a, host, place);
    return open ? [row(place, host.uid, host !== u && p.now.includes(u) ? `Another ${name}` : name, list(others) || 'None')] : [];
  });
  const rows = [
    ...(squad || squads.here.length || squads.fresh.length ? [row('squad', u.uid, 'Squad', squad?.datasheet ?? 'On its own')] : []),
    ...places(u), ...(squad ? places(squad) : []),
    ...(rides.now || rides.here.length || rides.fresh.length ? [row('ride', u.uid, 'Starts in a transport', rides.now?.datasheet ?? 'No')] : []),
    ...(cargo ? [row('cargo', u.uid, 'Carries', words(loadText(cargo.load), list(cargo.load.riders.flatMap((r) => a.unit(r) ?? []))))] : []),
  ];
  return rows.length > 0 && <div className="list">{rows}</div>;
}

function Marks({ title, note, marks, now, best, plus, onPick }: { title: string; note: string; marks: string[]; now: string; best: string; plus?: Record<string, string | undefined>; onPick: (mark: string) => void }) {
  return (
    <Group plain title={title} note={note} side={now !== best && <Chip onClick={() => onPick(best)}>Best: {titleCase(best)}</Chip>}>
      <div className="chips">{marks.map((k) => <Chip key={k} on={k === now} onClick={() => onPick(k)}>{words(titleCase(k), plus?.[k])}</Chip>)}</div>
    </Group>
  );
}
