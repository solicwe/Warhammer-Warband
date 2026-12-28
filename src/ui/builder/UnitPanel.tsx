// A unit opened: its datasheet with the models and weapons it has now, and under it what can be chosen for it. On a phone it
// stands under the unit's row, on a wider screen beside the list. Its size, who it stands with and where it starts are in its
// menu (UnitMenu.tsx).
import { useMemo } from 'react';
import { allegiance, bestMark, buildUnits, CHAOS_MARKS, enhancementOptions, GODS, markable, splitRuleOf } from '../../engine/army';
import type { ArmyUnitEntry, DatasheetData } from '../../engine/types';
import { Em } from '../Em';
import { Chip, Group, Row } from '../kit';
import { titleCase } from '../library';
import { datasheetVariants } from '../loadout';
import { weaponCounts } from '../../engine/weapons';
import { DatasheetView } from '../Sheet';
import type { Army } from './army';
import { Enh, words } from './parts';
import { hasWargear, Wargear } from './Wargear';

/** `names`: the names rule texts print bold. */
export function UnitPanel({ a, u, names }: { a: Army; u: ArmyUnitEntry; names: string[] }) {
  const sheet = a.sheetOf(u.datasheet), wrong = a.problems.filter((p) => a.unitIn(p)?.datasheet === u.datasheet);
  return (
    <div className="unit-panel">
      {wrong.length > 0 && <div className="list">{wrong.map((p, i) => <Row key={i} title={<span className="err">{p}</span>} />)}</div>}
      {sheet ? <><Card a={a} u={u} sheet={sheet} /><Options a={a} u={u} sheet={sheet} names={names} /></> : <p className="hint">This unit is not in the 11th edition. Remove it from the army.</p>}
    </div>
  );
}

function Card({ a, u, sheet }: { a: Army; u: ArmyUnitEntry; sheet: DatasheetData }) {
  const { list, faction } = a;
  const models = useMemo(() => {
    try { return buildUnits({ ...list, units: [{ ...u, attachTo: undefined }] }, faction, 0).flatMap((x) => x.models); } catch { return undefined; }
  }, [list, faction, u]);
  return <DatasheetView sheet={sheet} factionId={faction.id} list={list} variants={models && datasheetVariants(sheet, models)} counts={models && weaponCounts(models)} />;
}

function Options({ a, u, sheet, names }: { a: Army; u: ArmyUnitEntry; sheet: DatasheetData; names: string[] }) {
  const gods = allegiance(sheet), split = splitRuleOf(sheet);
  return (
    <div className="unit-options">
      <Enhancements a={a} u={u} names={names} />
      {gods && <Marks title="Daemonic Allegiance" note="Adds a keyword and a bonus." marks={GODS} plus={gods} now={u.mark ?? GODS[0]} onPick={(mark) => a.setUnit(u.uid, { mark })} best={bestMark(sheet)} />}
      {!gods && a.list.detachments.includes('Pactbound Zealots') && markable(sheet) && (
        <Marks title="Mark of Chaos" note="Pactbound Zealots: applies after a passed Dark Pact." marks={CHAOS_MARKS.filter((k) => k !== 'KHORNE' || !sheet.keywords.includes('PSYKER'))}
          now={u.mark ?? 'CHAOS UNDIVIDED'} onPick={(k) => a.setUnit(u.uid, { mark: k === 'CHAOS UNDIVIDED' ? undefined : k })} best={bestMark(sheet)} />
      )}
      {hasWargear(sheet, u.models) && <Wargear sheet={sheet} u={u} onChange={(patch) => a.setUnit(u.uid, patch)} />}
      {split?.must && <p className="note">{split.name}: {split.label}</p>}
    </div>
  );
}

function Enhancements({ a, u, names }: { a: Army; u: ArmyUnitEntry; names: string[] }) {
  const options = enhancementOptions(a.list, a.faction, u), mine = u.enhancement;
  if (!options.length && !mine) return null;
  return (
    <Group title="Enhancement">
      {mine && !options.some((e) => e.name === mine) && <Row on title={<Enh>{mine}</Enh>} sub="Not in your Detachments. Tap to remove" onClick={() => a.setEnhancement(u.uid)} />}
      {options.map((e) => {
        const on = e.name === mine, other = a.list.units.find((x) => x !== u && x.enhancement === e.name);
        return (
          <Row key={e.detachment + e.name} on={on} title={<Enh>{e.name}</Enh>} side={<b>+{e.pts}</b>} onClick={() => a.setEnhancement(u.uid, on ? undefined : e)}
            sub={<><span className="enh-text"><Em text={e.text} names={names} /></span><span className="note">{words(e.detachment, e.upgrade && 'Upgrade', other && (e.upgrade ? `also on ${other.datasheet}` : `on ${other.datasheet}, tap to move it here`))}</span></>} />
        );
      })}
    </Group>
  );
}

function Marks({ title, note, marks, now, best, plus, onPick }: { title: string; note: string; marks: string[]; now: string; best: string; plus?: Record<string, string | undefined>; onPick: (mark: string) => void }) {
  return (
    <Group plain title={title} note={note} side={now !== best && <Chip onClick={() => onPick(best)}>Best: {titleCase(best)}</Chip>}>
      <div className="chips">{marks.map((k) => <Chip key={k} on={k === now} onClick={() => onPick(k)}>{words(titleCase(k), plus?.[k])}</Chip>)}</div>
    </Group>
  );
}
