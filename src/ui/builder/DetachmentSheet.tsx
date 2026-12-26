// The Detachments of the faction: the tick picks one, its name opens its rules under it. A pick that does not fit beside
// the others takes their place; its cost is struck through until then.
import { Fragment, useState } from 'react';
import type { DetachmentData } from '../../engine/types';
import { Icon } from '../icons/Icon';
import { Group, Row, Sheet } from '../kit';
import { titleCase } from '../library';
import { RuleCards } from '../RuleTable';
import type { Army } from './army';
import { grouped } from './parts';
import { DetachmentRules } from './Rules';

export function DetachmentSheet({ a, names, onClose }: { a: Army; names: string[]; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const { list, faction, subs } = a;
  // the Chapter's own first, then the ones for everybody; one of another Chapter only while it is still chosen
  const rank = (d: DetachmentData) => (!d.subfaction ? 1 : d.subfaction === list.subfaction ? 0 : 2);
  const offered = faction.detachments.filter((d) => d.forceDisposition && (a.allowed(d) || list.detachments.includes(d.name)))
    .sort((x, y) => rank(x) - rank(y) || (x.subfaction ?? '').localeCompare(y.subfaction ?? '') || x.name.localeCompare(y.name));
  const groups = grouped(offered, (d) => d.subfaction ?? '');
  return (
    <Sheet title="Detachments" side={<span className="army-pts num"><b className={a.tooMany ? 'over' : undefined}>{a.dp}</b>{(a.tooMany || a.dp <= a.size.dp) && ` / ${a.size.dp}`} DP</span>} onClose={onClose}>
      <p className="hint">
        Pick as many as fit the {a.size.dp} Detachment Points of {a.size.name}.{list.detachments.length > 0 && ' One that does not fit takes the place of the others.'}
        {list.detachments.length > 1 && ' The army takes the Force Disposition of the first one unless you choose another.'}
        {subs && !list.subfaction && ` The ones of a ${subs.label} show once you choose it.`}
      </p>
      {groups.map(([chapter, dets]) => (
        <Group key={chapter} title={groups.length > 1 && (chapter ? a.subName(chapter) : faction.name)}>
          {dets.map((d) => {
            const { on, clash, over } = a.detachmentState(d.name), shown = open === d.name;
            return (
              <Fragment key={d.id}>
                <div className={on ? 'row-split det picked' : 'row-split det'}>
                  <button type="button" className="round-btn plain" aria-pressed={on} aria-label={on ? `Take out ${d.name}` : `Pick ${d.name}`} onClick={() => a.pickDetachment(d.name)}><span className="tick">{on && <Icon name="check" size={16} />}</span></button>
                  <Row title={d.name} next open={shown} onClick={() => setOpen(shown ? null : d.name)} side={over ? <s>{d.dp} DP</s> : `${d.dp} DP`}
                    sub={<>
                      {d.forceDisposition}{d.unique && `, unique: ${titleCase(d.unique)}`}
                      {clash.length > 0 && `, instead of ${clash.join(', ')}`}
                      {!a.allowed(d) && <b className="over">{a.subName(d.subfaction)} only</b>}
                    </>} />
                </div>
                {shown && <div className="det-rules"><RuleCards rules={d.rules} names={names} /><DetachmentRules dets={[d]} names={names} /></div>}
              </Fragment>
            );
          })}
        </Group>
      ))}
    </Sheet>
  );
}
