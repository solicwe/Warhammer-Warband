// The rules of the chosen Detachments, folded: what a Detachment gives, its Enhancements and its Stratagems.
import { RULES } from '../../engine/config';
import { chapterRules } from '../../engine/army';
import type { DetachmentData } from '../../engine/types';
import { Fold } from '../kit';
import { RuleText } from '../RuleText';
import { EnhTable, RuleCards, StratTable } from '../RuleTable';
import type { Army } from './army';

export function DetachmentRules({ dets, names }: { dets: DetachmentData[]; names: string[] }) {
  const several = dets.length > 1, count = (n: (d: DetachmentData) => number) => dets.reduce((sum, d) => sum + n(d), 0);
  const of = (d: DetachmentData) => (several ? d.name : undefined);
  return (
    <>
      <Fold title="Enhancements" count={count((d) => d.enhancements.length)}>{() => dets.map((d) => <EnhTable key={d.name} enh={d.enhancements} names={names} source={of(d)} />)}</Fold>
      <Fold title="Stratagems" count={count((d) => d.stratagems.length)}>{() => <StratTable strats={dets.flatMap((d) => d.stratagems)} names={names} source={several ? (s) => dets.find((d) => d.stratagems.some((x) => x.name === s.name))?.name : undefined} />}</Fold>
    </>
  );
}

/** Everything the army fights by: its Detachments, the Core Stratagems and its army rule. */
export function ArmyRules({ a, names }: { a: Army; names: string[] }) {
  return (
    <div className="list">
      {a.dets.length > 0 && <Fold title={a.dets.length > 1 ? 'Detachment rules' : 'Detachment rule'}>{() => a.dets.map((d) => <RuleCards key={d.name} rules={d.rules} names={names} source={a.dets.length > 1 ? d.name : undefined} />)}</Fold>}
      {a.dets.length > 0 && <DetachmentRules dets={a.dets} names={names} />}
      <Fold title="Core Stratagems" count={RULES.coreStratagems.length}>{() => <StratTable strats={RULES.coreStratagems} names={names} />}</Fold>
      <Fold title="Army rule">{() => chapterRules(a.faction.armyRules, a.list.subfaction).map((r) => <div key={r.name} className="rl-card"><b className="rl-name">{r.name}</b><div className="rt-wrap"><RuleText text={r.text} names={names} /></div></div>)}</Fold>
    </div>
  );
}
