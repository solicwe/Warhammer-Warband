// What counts beside the units themselves: the army rules, the Stratagems, and effects added by hand.
import { useState } from 'react';
import type { LabRuleInfo } from '../../ai/damageLab';
import { chapterRules } from '../../engine/army';
import type { BuffKind } from '../../engine/types';
import { stratIcon } from '../icons/choose';
import { Chip, Fold, Group, Row, Seg, Sheet, Toggle } from '../kit';
import { RuleText } from '../RuleText';
import { unitName } from './parts';
import { rulesKey, type Lab } from './useLab';

interface Props { lab: Lab; onClose: () => void }
const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

/** The bot decides as it does on automatic rules; what a rule lets the player choose can be picked here. */
export function RulesSheet({ lab, onClose }: Props) {
  const rules = lab.run.info.rules.filter((r) => r.info.choices.length || (!r.target && (r.info.rituals.length || r.info.mark)));
  return (
    <Sheet title="Army rules" onClose={onClose}>
      {!rules.length && <p className="hint">{lab.picked.length ? 'These armies have no rule to choose here.' : 'Choose the attackers first.'}</p>}
      {rules.map((r) => {
        const side = rulesKey(r.id, r.target), use = lab.p.rules[side] ?? {};
        return (
          <Group key={side} plain title={`${r.name}, ${r.target ? 'target' : 'attackers'}`}>
            <div className="list">
              <Toggle label="Use the army rules" sub="Off: only weapons and unit abilities" on={!use.off} onFlip={(on) => lab.setRules(side, { off: !on })} />
              <Texts lab={lab} armyId={r.id} />
            </div>
            {!use.off && !r.target && r.info.mark && <p className="hint"><b>{r.info.mark.name}:</b> {r.info.mark.text}</p>}
            {!use.off && <Choices lab={lab} side={side} info={r.target ? { ...r.info, rituals: [] } : r.info} />}
          </Group>
        );
      })}
    </Sheet>
  );
}

/** The army rule and the rules of its Detachments, to be read. */
function Texts({ lab, armyId }: { lab: Lab; armyId: string }) {
  const list = lab.listOf(armyId), faction = lab.factionOf(armyId);
  if (!list || !faction) return null;
  const rules = [...chapterRules(faction.armyRules, list.subfaction), ...faction.detachments.filter((d) => list.detachments.includes(d.name)).flatMap((d) => d.rules)];
  return <Fold title="Rules text" count={rules.length}>{() => rules.map((r, i) => <div key={i} className="rl-card"><b className="rl-name">{r.name}</b><div className="rt-wrap"><RuleText text={r.text} /></div></div>)}</Fold>;
}

function Choices({ lab, side, info }: { lab: Lab; side: string; info: LabRuleInfo }) {
  const [reading, setReading] = useState(''); // the option last tapped: its text is under its chips, with those of the ones chosen
  const { picks = {}, rituals = [], full } = lab.p.rules[side] ?? {};
  return (
    <>
      {info.choices.map((c) => {
        const mine = picks[c.rule] ?? [], read = c.options.filter((o) => mine.includes(o.id) || reading === `${c.rule}|${o.id}`);
        return (
          <div key={c.rule} className="group">
            <p className="hint">{c.label}{c.pick > 1 ? `, up to ${c.pick}` : ''}</p>
            <div className="chips" role="group" aria-label={c.label}>
              {c.options.map((o) => {
                const on = mine.includes(o.id);
                return <Chip key={o.id} on={on} disabled={!!o.why && !on} title={o.why ?? undefined} onClick={() => { setReading(`${c.rule}|${o.id}`); lab.setRules(side, { picks: { ...picks, [c.rule]: c.pick > 1 ? flip(mine, o.id).slice(-c.pick) : on ? [] : [o.id] } }); }}>{o.name}</Chip>;
              })}
            </div>
            {read.map((o) => <p key={o.id} className="hint"><b>{o.name}:</b> {o.text}</p>)}
          </div>
        );
      })}
      {info.rituals.length > 0 && (
        <div className="group">
          <p className="hint">Rituals, at the start of the Shooting phase: each Psyker casts one, and it always manifests.</p>
          <div className="chips" role="group" aria-label="Rituals">
            {info.rituals.map((x) => <Chip key={x.id} on={rituals.includes(x.id)} onClick={() => { const next = flip(rituals, x.id); lab.setRules(side, { rituals: next, full: next.length ? full : undefined }); }}>{x.name}</Chip>)}
          </div>
          {rituals.map((id) => { const x = info.rituals.find((y) => y.id === id); return x && <p key={id} className="hint"><b>{x.name}:</b> {x.text}</p>; })}
          {rituals.length > 0 && <Seg label="Effect of the Rituals" value={!!full} options={[[false, 'Normal effect'], [true, 'Stronger effect']]} onPick={(v) => lab.setRules(side, { full: v })} />}
        </div>
      )}
    </>
  );
}

export function StratagemsSheet({ lab, onClose }: Props) {
  const units = lab.picked.flatMap((x) => { const { strats = [] } = lab.run.info.units[x.key] ?? {}; return strats.length ? [{ ...x, strats }] : []; });
  return (
    <Sheet title="Stratagems" onClose={onClose}>
      <p className="hint">{units.length ? 'The selected ones are used for that unit before it attacks.' : lab.picked.length ? 'No attacker has a Stratagem that adds damage here.' : 'Choose the attackers first.'}</p>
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

const fnp = (n: number) => `Each wound it would lose is ignored on a ${n}+.`;
/** kind, name, what it does */
const EXTRAS: ['attack' | 'defend', string, [BuffKind, string, string][]][] = [
  ['attack', 'Attackers', [
    ['hit+1', '+1 to hit', 'Add 1 to hit rolls. Hit rolls never change by more than 1 in total.'], ['wound+1', '+1 to wound', 'Add 1 to wound rolls. Wound rolls never change by more than 1 in total.'],
    ['ap+1', '+1 AP', 'The AP of every weapon is better by 1.'], ['rerollHits1', 'Re-roll hit rolls of 1', 'Each hit roll of 1 is rolled once more.'],
    ['rerollHits', 'Re-roll hit rolls', 'Each failed hit roll is rolled once more.'], ['rerollWounds1', 'Re-roll wound rolls of 1', 'Each wound roll of 1 is rolled once more.'],
    ['rerollWounds', 'Re-roll wound rolls', 'Each failed wound roll is rolled once more.'], ['lethal', 'Lethal Hits', 'A critical hit wounds without a wound roll.'],
    ['sustained1', 'Sustained Hits 1', 'A critical hit scores 1 more hit.'], ['devastating', 'Devastating Wounds', 'A critical wound deals mortal wounds equal to the Damage: no armour or invulnerable save.'],
    ['ignoresCover', 'Ignores Cover', 'The target has no benefit of cover against these attacks.'],
  ]],
  ['defend', 'Target', [
    ['save+1', '+1 to saves', 'Add 1 to its armour saves.'], ['fnp6', 'Feel No Pain 6+', fnp(6)], ['fnp5', 'Feel No Pain 5+', fnp(5)], ['fnp4', 'Feel No Pain 4+', fnp(4)],
    ['enemyHit-1', '-1 to be hit', 'Subtract 1 from hit rolls against it.'], ['enemyWound-1', '-1 to be wounded', 'Subtract 1 from wound rolls against it.'],
    ['enemyAp-1', '-1 AP against it', 'The AP of attacks against it is worse by 1.'], ['damage-1', '-1 Damage taken', 'Each attack does 1 less damage to it, to a minimum of 1.'],
  ]],
];

export function ExtrasSheet({ lab, onClose }: Props) {
  const { extras } = lab.p;
  return (
    <Sheet title="Extras" onClose={onClose} side={<Chip disabled={!extras.attack.length && !extras.defend.length} onClick={() => lab.set({ extras: { attack: [], defend: [] } })}>Clear</Chip>}>
      <p className="hint">Effects you add yourself, on top of the rules and Stratagems.</p>
      {EXTRAS.map(([side, title, list]) => (
        <Group key={side} plain title={title}>
          <div className="chips" role="group" aria-label={title}>{list.map(([k, name]) => <Chip key={k} on={extras[side].includes(k)} onClick={() => lab.set({ extras: { ...extras, [side]: flip(extras[side], k) } })}>{name}</Chip>)}</div>
          {list.filter(([k]) => extras[side].includes(k)).map(([k, name, text]) => <p key={k} className="hint"><b>{name}:</b> {text}</p>)}
        </Group>
      ))}
    </Sheet>
  );
}
