// What counts beside the units themselves: the army rules, the Stratagems, and effects added by hand.
import { useState } from 'react';
import type { LabRuleInfo } from '../../ai/damageLab';
import type { BuffKind } from '../../engine/types';
import { stratIcon } from '../icons/choose';
import { Chip, Group, Row, Seg, Sheet, Toggle } from '../kit';
import { unitName } from './parts';
import type { Lab } from './useLab';

interface Props { lab: Lab; onClose: () => void }
const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

/** The bot decides as it does on automatic rules; what a rule lets the player choose can be picked here. */
export function RulesSheet({ lab, onClose }: Props) {
  const rules = lab.run.info.rules.filter((r) => r.info.choices.length || (!r.target && (r.info.rituals.length || r.info.mark)));
  return (
    <Sheet title="Army rules" onClose={onClose}>
      {!rules.length && <p className="hint">{lab.picked.length ? 'These armies have no rule to choose here.' : 'Choose the attackers first.'}</p>}
      {rules.map((r) => {
        const use = lab.p.rules[r.id] ?? {};
        return (
          <Group key={`${r.id}${r.target}`} plain title={r.target ? `${r.name}, the target` : r.name}>
            <div className="list"><Toggle label="Use the army rules" sub="Off: only weapons and unit abilities" on={!use.off} onFlip={(on) => lab.setRules(r.id, { off: !on })} /></div>
            {!use.off && !r.target && r.info.mark && <p className="hint"><b>{r.info.mark.name}:</b> {r.info.mark.text}</p>}
            {!use.off && <Choices lab={lab} armyId={r.id} info={r.target ? { ...r.info, rituals: [] } : r.info} />}
          </Group>
        );
      })}
    </Sheet>
  );
}

function Choices({ lab, armyId, info }: { lab: Lab; armyId: string; info: LabRuleInfo }) {
  const [reading, setReading] = useState(''); // the option last tapped: its text is under its chips
  const { picks = {}, rituals = [], full } = lab.p.rules[armyId] ?? {};
  return (
    <>
      {info.choices.map((c) => {
        const mine = picks[c.rule] ?? [], read = c.options.find((o) => reading === `${c.rule}|${o.id}`);
        return (
          <div key={c.rule} className="group">
            <p className="hint">{c.label}{c.pick > 1 ? `, up to ${c.pick}` : ''}</p>
            <div className="chips" role="group" aria-label={c.label}>
              {c.options.map((o) => {
                const on = mine.includes(o.id);
                return <Chip key={o.id} on={on} disabled={!!o.why && !on} title={o.why ?? undefined} onClick={() => { setReading(`${c.rule}|${o.id}`); lab.setRules(armyId, { picks: { ...picks, [c.rule]: c.pick > 1 ? flip(mine, o.id).slice(-c.pick) : on ? [] : [o.id] } }); }}>{o.name}</Chip>;
              })}
            </div>
            {read && <p className="hint"><b>{read.name}:</b> {read.text}</p>}
          </div>
        );
      })}
      {info.rituals.length > 0 && (
        <div className="group">
          <p className="hint">Rituals, at the start of the Shooting phase: each Psyker casts one, and it always manifests.</p>
          <div className="chips" role="group" aria-label="Rituals">
            {info.rituals.map((x) => <Chip key={x.id} on={rituals.includes(x.id)} onClick={() => { const next = flip(rituals, x.id); lab.setRules(armyId, { rituals: next, full: next.length ? full : undefined }); }}>{x.name}</Chip>)}
          </div>
          {rituals.map((id) => { const x = info.rituals.find((y) => y.id === id); return x && <p key={id} className="hint"><b>{x.name}:</b> {x.text}</p>; })}
          {rituals.length > 0 && <Seg label="Effect of the Rituals" value={!!full} options={[[false, 'Normal effect'], [true, 'Stronger effect']]} onPick={(v) => lab.setRules(armyId, { full: v })} />}
        </div>
      )}
    </>
  );
}

export function StratagemsSheet({ lab, onClose }: Props) {
  const units = lab.picked.flatMap((x) => { const { strats = [] } = lab.run.info.units[x.key] ?? {}; return strats.length ? [{ ...x, strats }] : []; });
  return (
    <Sheet title="Stratagems" onClose={onClose}>
      <p className="hint">{units.length ? 'The ones ticked are used for that unit before it attacks.' : lab.picked.length ? 'No attacker has a Stratagem that adds damage here.' : 'Choose the attackers first.'}</p>
      {units.map((x) => {
        const use = lab.p.fire[x.key]?.use ?? [];
        return (
          <Group key={x.key} title={unitName(x.list, x.root)}>
            {x.strats.map((a) => (
              <Row key={a.key} on={use.includes(a.key)} icon={stratIcon({ id: a.key.split('|')[1], text: a.text })} title={a.name} sub={<>{a.label && <>{a.label}<br /></>}{(a.text.split(/EFFECT:\s*/i)[1] ?? a.text).trim()}</>} side={`${a.cp} CP`}
                onClick={() => lab.setFire(x.key, { use: flip(use, a.key) })} />
            ))}
          </Group>
        );
      })}
    </Sheet>
  );
}

const EXTRAS: ['attack' | 'defend', string, [BuffKind, string][]][] = [
  ['attack', 'The attackers get', [
    ['hit+1', '+1 to hit'], ['wound+1', '+1 to wound'], ['ap+1', '+1 AP'], ['rerollHits1', 'Re-roll hit rolls of 1'], ['rerollHits', 'Re-roll hit rolls'], ['rerollWounds1', 'Re-roll wound rolls of 1'],
    ['rerollWounds', 'Re-roll wound rolls'], ['lethal', 'Lethal Hits'], ['sustained1', 'Sustained Hits 1'], ['devastating', 'Devastating Wounds'], ['ignoresCover', 'Ignores cover'],
  ]],
  ['defend', 'The target gets', [
    ['save+1', '+1 to saves'], ['fnp6', 'Feel No Pain 6+'], ['fnp5', 'Feel No Pain 5+'], ['fnp4', 'Feel No Pain 4+'], ['enemyHit-1', '-1 to be hit'], ['enemyWound-1', '-1 to be wounded'],
    ['enemyAp-1', '-1 AP against it'], ['damage-1', '-1 damage taken'],
  ]],
];

export function ExtrasSheet({ lab, onClose }: Props) {
  const { extras } = lab.p;
  return (
    <Sheet title="Extras" onClose={onClose} side={<Chip disabled={!extras.attack.length && !extras.defend.length} onClick={() => lab.set({ extras: { attack: [], defend: [] } })}>Clear</Chip>}>
      <p className="hint">Effects added by hand, on top of the rules and Stratagems.</p>
      {EXTRAS.map(([side, title, list]) => (
        <Group key={side} plain title={title}>
          <div className="chips" role="group" aria-label={title}>{list.map(([k, name]) => <Chip key={k} on={extras[side].includes(k)} onClick={() => lab.set({ extras: { ...extras, [side]: flip(extras[side], k) } })}>{name}</Chip>)}</div>
        </Group>
      ))}
    </Sheet>
  );
}
