// Damage Lab: tick the units that attack, choose a target, and read what they do to it. Every choice opens as a sheet over
// this one page, and the share of the target's wounds stays in its head.
import { useState } from 'react';
import type { LabMode } from '../../ai/damageLab';
import { groupOf } from '../../engine/armyGroups';
import { plural } from '../../engine/text';
import { ArmyRow } from '../ArmyRow';
import type { FactionIndex } from '../data';
import { Icon } from '../icons/Icon';
import { Chip, Group, PageHead, Row, Seg, Sheet } from '../kit';
import type { Army } from '../library';
import { UnitPic, UnitPics, modelsOf, pointsOf, unitName } from './parts';
import { Result } from './Result';
import { ExtrasSheet, RulesSheet, StratagemsSheet } from './RuleSheets';
import { UnitSheet } from './UnitSheet';
import { roots, unitKey, useLab, type Lab } from './useLab';

const MODES: [LabMode, string][] = [['shoot', 'Shoot'], ['charge', 'Charge'], ['both', 'Shoot + charge']];
const DISTANCES = [6, 12, 18, 24, 36];
/** Under a unit's name, each on a line of its own. */
const lines = (...parts: (string | false | undefined)[]) => parts.map((x) => x && <span key={x} className="lab-line">{x}</span>);
const buffs = (tags?: string) => !!tags && `Buffs: ${tags}`;

export function DamageLab({ armies, index }: { armies: Army[]; index: FactionIndex | null }) {
  const lab = useLab(armies, index);
  const { p, set, picked, target, run: { result, info } } = lab;
  const [sheet, setSheet] = useState<'attackers' | 'target' | 'rules' | 'stratagems' | 'extras' | null>(null);
  const close = () => setSheet(null);
  if (!lab.armies.length) return <div className="app"><PageHead title="Damage Lab" /><main className="screen"><p className="hint">Make an army with a unit in it first, on the Armies page: the Damage Lab takes its units from your armies.</p></main></div>;

  const stratagems = picked.reduce((n, x) => n + (p.fire[x.key]?.use?.filter((k) => k.startsWith('st|')).length ?? 0), 0), extras = p.extras.attack.length + p.extras.defend.length;
  return (
    <div className="app lab">
      <PageHead title="Damage Lab">{result && <p className="lab-head"><b className="num">{Math.round(result.avgPct)}%</b><small>of the target's wounds</small></p>}</PageHead>
      <main className="screen">
        <Group title="Attackers" side={<ArmyPick lab={lab} index={index} />}>
          <Row lead={picked[0] ? <UnitPics {...picked[0]} /> : undefined} title={picked.map((x) => unitName(x.list, x.root)).join(', ') || 'Choose the attackers'}
            sub={picked.length > 0 && `${plural(picked.length, 'unit')}, ${picked.reduce((n, x) => n + pointsOf(x.list, x.root), 0)} pts`} next onClick={() => setSheet('attackers')} />
        </Group>
        <Group title="Target" side={<>
          <button type="button" className="round-btn lab-swap" disabled={!lab.swap} aria-label="Swap sides: the target attacks" title="Swap sides: the target attacks" onClick={lab.swap}><Icon name="swap" size={20} /></button>
          <ArmyPick lab={lab} index={index} target />
        </>}>
          {target.list && target.root && (
            <Row lead={<UnitPic faction={target.faction} datasheet={target.root.datasheet} side={1} />} title={unitName(target.list, target.root)}
              sub={lines(`${modelsOf(target.list, target.root)}, ${p.mode === 'charge' ? 'charged' : `${p.distance}" away`}${lab.changed(p.targetArmy, target.list, target.root) ? ', changed' : ''}`, buffs(info.targetBuffs))} next onClick={() => setSheet('target')} />
          )}
        </Group>
        <Group plain>
          <Seg label="Attack" value={p.mode} options={MODES} onPick={(mode) => set({ mode })} />
          {p.mode !== 'charge' && <Seg label="Distance" value={p.distance} options={DISTANCES.map((d) => [d, `${d}"`] as const)} onPick={(distance) => set({ distance })} />}
          <div className="chips">
            <Chip on={p.cover} onClick={() => set({ cover: !p.cover })}>Target in cover</Chip>
            {p.mode !== 'charge' && <Chip on={p.stationary} onClick={() => set({ stationary: !p.stationary })}>Stand still</Chip>}
            <Chip on={p.rerolls} onClick={() => set({ rerolls: !p.rerolls })}>Command Re-roll</Chip>
            <Chip onClick={() => setSheet('stratagems')}>Stratagems{stratagems > 0 && `, ${stratagems}`}</Chip>
            <Chip onClick={() => setSheet('rules')}>Army rules</Chip>
            <Chip onClick={() => setSheet('extras')}>Extras{extras > 0 && `, ${extras}`}</Chip>
          </div>
          {p.cover && <p className="hint"><b>Target in cover:</b> the Ballistic Skill of attacks against it is worse by 1.</p>}
          {p.stationary && p.mode !== 'charge' && <p className="hint"><b>Stand still:</b> [HEAVY] weapons add 1 to hit rolls.</p>}
          {p.rerolls && <p className="hint"><b>Command Re-roll:</b> one failed roll is rolled again for 1CP, chosen as the bot would.</p>}
        </Group>
        <Result lab={lab} />
      </main>
      {sheet === 'attackers' && <UnitsSheet lab={lab} index={index} onClose={close} />}
      {sheet === 'target' && <UnitsSheet lab={lab} index={index} target onClose={close} />}
      {sheet === 'stratagems' && <StratagemsSheet lab={lab} onClose={close} />}
      {sheet === 'rules' && <RulesSheet lab={lab} onClose={close} />}
      {sheet === 'extras' && <ExtrasSheet lab={lab} onClose={close} />}
    </div>
  );
}

interface SideProps { lab: Lab; index: FactionIndex | null; target?: boolean }

/** The roster on view, and the list to change it. */
function ArmyPick({ lab, index, target }: SideProps) {
  const [open, setOpen] = useState(false);
  const { p, armies, picked, factionOf } = lab, value = target ? p.targetArmy : p.army, title = target ? 'Army of the target' : 'Army of the attackers';
  const from = (id: string) => (target ? 0 : picked.filter((x) => x.armyId === id).length), others = target ? 0 : picked.length - from(value);
  return (
    <>
      <Chip aria-haspopup="dialog" aria-label={`${title}: ${lab.tagOf(value)}`} onClick={() => setOpen(true)}>{lab.tagOf(value)}{others > 0 && ` +${others}`}</Chip>
      {open && (
        <Sheet title={title} onClose={() => setOpen(false)}>
          <div className="list" role="radiogroup" aria-label={title}>
            {armies.map((a) => (
              <ArmyRow key={a.id} a={a} index={index} faction={factionOf(a.id)} on={a.id === value} note={from(a.id) > 0 && `${plural(from(a.id), 'unit')} attacking`}
                onClick={() => { lab.set(target ? { targetArmy: a.id, targetUid: '' } : { army: a.id }); setOpen(false); }} />
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** The units of the roster on view: several attack, one is the target. */
function UnitsSheet({ lab, index, target, onClose }: SideProps & { onClose: () => void }) {
  const [unit, setUnit] = useState<string | null>(null);
  const { p } = lab, armyId = target ? p.targetArmy : p.army, list = lab.listOf(armyId), faction = lab.factionOf(armyId);
  if (!list) return null;
  return (
    <Sheet title={target ? 'Target' : 'Attackers'} side={<ArmyPick lab={lab} index={index} target={target} />} onClose={onClose}>
      <div className="list" role={target ? 'radiogroup' : 'group'} aria-label={target ? 'Target' : 'Attackers'}>
        {roots(list).map((u) => {
          const facts = [modelsOf(list, u), `${pointsOf(list, u)} pts`, ...groupOf(list, u).map((x) => x.enhancement), lab.changed(armyId, list, u) && 'changed'];
          return (
            <Row key={u.uid} radio={target} on={target ? u.uid === lab.target.root?.uid : lab.attacks(armyId, u.uid)} lead={<UnitPics faction={faction} list={list} root={u} side={target ? 1 : 0} />}
              title={unitName(list, u)} sub={lines(facts.filter(Boolean).join(', '), !target && lab.firing(u.uid), !target && buffs(lab.run.info.units[unitKey(armyId, u.uid)]?.buffs))}
              onClick={() => { if (target) { lab.set({ targetUid: u.uid }); onClose(); } else lab.toggle(armyId, u.uid); }}
              after={<button type="button" className="round-btn plain" aria-label={`Set up ${u.datasheet}`} onClick={() => setUnit(u.uid)}><Icon name="options" size={20} /></button>} />
          );
        })}
      </div>
      {unit && <UnitSheet lab={lab} armyId={armyId} uid={unit} onClose={() => setUnit(null)} />}
    </Sheet>
  );
}
