// One unit in the Damage Lab: which of its weapons fire, which abilities it uses, and for the test only another Enhancement.
// Its size and wargear stay as the roster has them (owner, 4 Dec 2026); what is not ticked does not count.
import { useMemo, useState } from 'react';
import { unitWeapons } from '../../ai/damageLab';
import { enhancementFits, enhancementOptions, fitKeywords } from '../../engine/army';
import { groupOf } from '../../engine/armyGroups';
import type { ArmyList, ArmyUnitEntry, FactionData } from '../../engine/types';
import { Em } from '../Em';
import { Icon } from '../icons/Icon';
import { fxIcon, ruleIcon } from '../icons/choose';
import { Ask, Chip, Group, Row, Seg, Sheet, Toggle } from '../kit';
import { unitName } from './parts';
import { unitKey, type Lab } from './useLab';

type Weapon = ReturnType<typeof unitWeapons>[number];
interface UnitProps { lab: Lab; armyId: string; list: ArmyList; faction: FactionData; root: ArmyUnitEntry }

export function UnitSheet({ lab, armyId, uid, onClose }: { lab: Lab; armyId: string; uid: string; onClose: () => void }) {
  const list = lab.listOf(armyId), faction = lab.factionOf(armyId), root = list?.units.find((u) => u.uid === uid);
  if (!list || !faction || !root) return null;
  const unit = { lab, armyId, list, faction, root }, isTarget = armyId === lab.p.targetArmy && uid === lab.target.root?.uid;
  return (
    <Sheet title={unitName(list, root)} onClose={onClose}>
      {isTarget ? <p className="hint">This unit is the target, so it does not attack. Choose another target to set its weapons.</p> : <Attack {...unit} />}
      <Enhancements {...unit} />
    </Sheet>
  );
}

function Attack({ lab, armyId, list, faction, root }: UnitProps) {
  const id = unitKey(armyId, root.uid), f = lab.p.fire[id] ?? {}, { mode } = lab.p, { off = [], use = [] } = f;
  const set = (patch: typeof f) => lab.setFire(id, patch);
  const all = useMemo(() => unitWeapons(list, faction, root.uid), [list, faction, root.uid]);
  const [reading, setReading] = useState<string | null>(null);
  const row = lab.run.result?.perAttacker.find((x) => x.uid === root.uid && x.army === lab.tagOf(armyId));
  const acts = (lab.run.info.units[id]?.acts ?? []).filter((a) => mode !== 'shoot' || !a.fight);

  const melee = all.filter((w) => w.melee), guns = all.filter((w) => !w.melee);
  // a model fires its pistols or its other guns, never both (24.07), except a Monster or Vehicle: the player picks which (owner, 7 Dec 2026)
  const split = guns.some((w) => w.pistol && !w.mv) && guns.some((w) => !w.pistol && !w.mv);
  const ranged = split ? guns.filter((w) => w.mv || w.pistol === !!f.pistols) : guns, names = ranged.map((w) => w.name);

  const profile = (w: Weapon) => Math.min(f.profile?.[w.name] ?? 0, w.profiles.length - 1);
  /** what this weapon takes off the target; the place for it is always there, so the row does not move when it is ticked */
  const share = (w: Weapon, on: boolean) => {
    const v = on && row?.weapons.filter((x) => x.name === w.name || x.name.startsWith(`${w.name} (`)).reduce((n, x) => n + x.avgPct, 0);
    return <b className="lab-share">{typeof v === 'number' ? `${v.toFixed(1)}%` : '-'}</b>;
  };
  const weapon = (w: Weapon, on: boolean, onClick?: () => void, radio?: boolean) => (
    <div key={w.name} className="list-item">
      <Row on={onClick && on} radio={radio} icon={fxIcon(w.fx)} title={`${w.name}${w.models > 1 ? ` x${w.models}` : ''}`} sub={w.profiles[profile(w)]?.stats} side={share(w, on)} onClick={onClick} />
      {on && w.profiles.length > 1 && <Seg label={`Profile of ${w.name}`} value={profile(w)} options={w.profiles.map((x, i) => [i, <span>{x.name}</span>] as const)} onPick={(i) => set({ profile: { ...f.profile, [w.name]: i } })} />}
    </div>
  );
  const ofWounds = <small>% of the target's wounds</small>;

  return (
    <>
      <p className="hint">{row ? <><b className="lab-total num">{row.avgPct.toFixed(1)}%</b> of the target's wounds from this unit</> : 'Tick this unit as an attacker to see what it does.'}</p>
      <div className="list"><Toggle label="Only supports, does not attack" sub="It stays on the table for its Auras, abilities and Rituals" on={!!f.support} onFlip={(support) => set({ support })} /></div>
      {!f.support && mode !== 'charge' && ranged.length > 0 && (
        <Group plain title="Shooting" side={ofWounds}>
          {split && <Seg label="Which guns fire" value={!!f.pistols} options={[[false, 'Other guns'], [true, 'Pistols']]} onPick={(pistols) => set({ pistols })} />}
          <div className="list">{ranged.map((w) => { const on = !off.includes(w.name); return weapon(w, on, () => set({ off: on ? [...off, w.name] : off.filter((n) => n !== w.name) })); })}</div>
          {/* both stay on screen, the one that is so already is faded (owner, 7 Dec 2026) */}
          {ranged.length > 1 && (
            <div className="chips">
              <Chip disabled={!names.some((n) => off.includes(n))} onClick={() => set({ off: off.filter((n) => !names.includes(n)) })}>All on</Chip>
              <Chip disabled={names.every((n) => off.includes(n))} onClick={() => set({ off: [...new Set([...off, ...names])] })}>All off</Chip>
            </div>
          )}
        </Group>
      )}
      {!f.support && mode !== 'shoot' && melee.length > 0 && (
        <Group title="Fighting" side={ofWounds} role="radiogroup" aria-label="Melee weapon">
          {melee.length > 1 && <Row radio on={!f.melee} title="Best for the target" sub="What the game picks for each model" onClick={() => set({ melee: undefined })} />}
          {melee.map((w) => (melee.length > 1 ? weapon(w, f.melee === w.name, () => set({ melee: w.name }), true) : weapon(w, true)))}
        </Group>
      )}
      {acts.length > 0 && (
        <Group title="Abilities" note="Only the ones ticked here are used in the test.">
          {acts.map((a) => {
            const on = use.includes(a.key), open = reading === a.key;
            return (
              <div key={a.key} className="list-item">
                {/* the arrow reads the whole ability, the row itself ticks it (owner, 7 Dec 2026) */}
                <Row on={on} icon={ruleIcon(a.text ?? a.label)} title={a.name} sub={[a.label, a.limit && `once per ${a.limit}`, a.why].filter(Boolean).join(', ')} onClick={() => set({ use: on ? use.filter((k) => k !== a.key) : [...use, a.key] })}
                  after={a.text && <button type="button" className="round-btn plain" aria-expanded={open} aria-label={`Read ${a.name}`} onClick={() => setReading(open ? null : a.key)}><Icon name="next" size={18} className="chev" /></button>} />
                {open && a.text && <p className="hint"><Em text={a.text} /></p>}
              </div>
            );
          })}
        </Group>
      )}
    </>
  );
}

/** Of the unit and whoever leads it. */
function Enhancements({ lab, armyId, list, faction, root }: UnitProps) {
  const names = useMemo(() => [
    ...faction.datasheets.map((d) => d.name), ...faction.armyRules.map((r) => r.name),
    ...faction.detachments.flatMap((d) => [...d.stratagems, ...d.enhancements, ...d.rules].map((x) => x.name)),
  ], [faction]);
  const group = groupOf(list, root);
  const rows = group.flatMap((u) => {
    const sheet = faction.datasheets.find((d) => d.name === u.datasheet);
    const options = sheet ? enhancementOptions(list, faction, u).filter((o) => o.name === u.enhancement || enhancementFits(o.text, fitKeywords(sheet, list, faction, u.mark))?.ok !== false) : [];
    return options.length ? [{ u, options }] : [];
  });
  if (!rows.length) return null;
  const back = group.filter((u) => lab.p.edits[unitKey(armyId, u.uid)]);
  return (
    <Group plain title="For this test only" side={back.length > 0 && <Chip onClick={() => back.forEach((u) => lab.setEnhancement(armyId, u, lab.armyOf(armyId)?.units.find((o) => o.uid === u.uid)?.enhancement ?? '', 0))}>As the roster</Chip>}>
      {rows.map(({ u, options }) => (
        <Ask key={u.uid} title={group.length > 1 ? `Enhancement of ${u.datasheet}` : 'Enhancement'} now={u.enhancement || 'None'}>
          <div className="list">
            {options.map((o) => (
              <Row key={o.detachment + o.name} on={o.name === u.enhancement} title={o.name} sub={<Em text={o.text} names={names} />} side={`${o.pts} pts`}
                onClick={() => (o.name === u.enhancement ? lab.setEnhancement(armyId, u, '', 0) : lab.setEnhancement(armyId, u, o.name, o.pts))} />
            ))}
          </div>
        </Ask>
      ))}
    </Group>
  );
}
