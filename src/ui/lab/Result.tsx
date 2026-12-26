// What the attack does to the target: its share of the wounds, then what each attacker and each weapon added.
import type { LabAttackerResult } from '../../ai/damageLab';
import { Group, Row } from '../kit';
import { UnitPics, unitName } from './parts';
import { TRIALS, type Lab } from './useLab';

const pct = (v: number) => `${v >= 10 ? Math.round(v) : v.toFixed(1)}%`;

export function Result({ lab }: { lab: Lab }) {
  const { result: r, done, error } = lab.run, { picked, target } = lab;
  if (!r) return <Group plain title="Result"><p className="hint" role="status">{error ?? (!picked.length ? 'Choose the attackers first.' : !target.root ? 'Choose the target unit.' : 'Working out the damage…')}</p></Group>;
  const all = r.perAttacker.reduce((n, a) => n + a.avgPct, 0), several = r.perAttacker.length > 1;
  return (
    <Group title="Result" side={<small>{done < TRIALS ? `${done} of ${TRIALS}` : TRIALS} trials</small>} note={`Give or take ${Math.max(1, Math.round(r.margin))}%: two results closer than that are the same.`}>
      <div className="lab-sum">
        <b className="num">{Math.round(r.avgPct)}%</b>
        <span>of the target's wounds</span>
        <p className="hint">
          On average {(r.avgPct * r.targetWounds / 100).toFixed(1)} of {r.targetWounds} wounds and {r.avgKilled.toFixed(1)} of {r.targetModels} models. Most often {Math.round(r.p10Pct)}% to {Math.round(r.p90Pct)}%
          {r.pWipe > 0 ? `, wiped out in ${Math.round(r.pWipe * 100)}% of the trials` : ''}.
        </p>
      </div>
      {picked.map((x) => {
        const army = lab.tagOf(x.armyId), a = r.perAttacker.find((y) => y.uid === x.root.uid && y.army === army);
        return a && (
          <div key={x.key} className="list-item">
            <Row lead={<UnitPics {...x} />} title={unitName(x.list, x.root)}
              sub={several && `${all > 0 ? Math.round((100 * a.avgPct) / all) : 0}% of the attackers' damage${new Set(picked.map((y) => y.armyId)).size > 1 ? `, ${army}` : ''}`} side={<b>{pct(a.avgPct)}</b>} />
            <Weapons of={a} />
          </div>
        );
      })}
    </Group>
  );
}

/** The weapons of one attacker, a Leader's apart from the squad's (owner, 7 Dec 2026). */
function Weapons({ of: { weapons } }: { of: LabAttackerResult }) {
  const owners = [...new Set(weapons.map((w) => w.owner ?? ''))], split = owners.filter(Boolean).length > 1;
  if (!split && weapons.length < 2) return null;
  return (
    <dl className="lab-weapons">
      {owners.flatMap((o) => {
        const own = weapons.filter((w) => (w.owner ?? '') === o).sort((x, y) => y.avgPct - x.avgPct);
        return [
          split && <div key={o} className="lab-owner"><dt>{o || 'Rituals'}</dt><dd>{pct(own.reduce((n, w) => n + w.avgPct, 0))}</dd></div>,
          ...own.map((w) => <div key={`${o}|${w.name}`}><dt>{w.name}</dt><dd>{pct(w.avgPct)}</dd></div>),
        ];
      })}
    </dl>
  );
}
