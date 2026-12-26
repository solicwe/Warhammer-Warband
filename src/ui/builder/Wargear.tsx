// The wargear of one unit, one short question per option: what to swap, what to add, how many models take it, which
// models to buy beside it. It offers only what the card allows with the picks made so far.
import { addonLines, defaultWargear, distributeModels, loadoutLines, optPerItem, wargearMax, wargearProblems, whyNot, wkey } from '../../engine/army';
import { plural } from '../../engine/text';
import type { ArmyUnitEntry, DatasheetData, WargearOption, WargearPick } from '../../engine/types';
import { itemIcon } from '../icons/choose';
import { Ask, Chip, Group, Row, Stepper } from '../kit';
import { words } from './parts';

/** "2x Fragstorm Grenade Launcher + Storm Shield" */
const itemsLabel = (items: string[]) => [...new Set(items)].map((n) => { const k = items.filter((x) => x === n).length; return k > 1 ? `${k}x ${n}` : n; }).join(' + ');

/** "Duplicates are not allowed": each choice of the option at most once (per model for "any number of models"). */
const onceEach = (o: WargearOption) => !!o.distinct && o.scope !== 'any' && o.scope !== 'all';

function howMany(o: WargearOption, max: number) {
  const once = max > 1 && onceEach(o) && 'each choice once', perIt = optPerItem(o);
  if (perIt) return `1 for each ${perIt}, up to ${max}`;
  if (o.each) return words(`up to ${o.each} a model`, o.distinct && 'not the same twice', `${max} in all`);
  if (o.stack) return words(`up to ${max}`, once);
  if (o.scope === 'all') return 'the whole unit';
  if (o.scope === 'perN') return words(`${max} for every ${o.per} models`, once);
  if (o.scope === 'any') return `any number, up to ${max}`;
  return o.scope === 'upTo' && max > 1 ? words(`up to ${plural(max, 'model')}`, once) : '';
}

interface Props { sheet: DatasheetData; u: ArmyUnitEntry; onChange: (patch: Partial<ArmyUnitEntry>) => void }

export const hasWargear = (sheet: DatasheetData, models: number) => !!sheet.wargearOptions?.length || addonLines(sheet, models).length > 0 || loadoutLines(sheet, models).length > 0;

export function Wargear({ sheet, u, onChange }: Props) {
  const opts = sheet.wargearOptions ?? [], picks = u.wargear ?? defaultWargear(sheet, u).wargear ?? [];
  const pts = (items: string[]) => items.reduce((n, x) => n + (sheet.wargearCosts?.find((c) => wkey(c.name) === wkey(x))?.pts ?? 0), 0);
  /** what a swap costs a model: what it gains less what it gives up */
  const cost = (items: string[], instead: string[] = []) => { const c = pts(items) - pts(instead); return c ? `${c > 0 ? '+' : '−'}${Math.abs(c)} pts${u.models > 1 ? ' each' : ''}` : ''; };
  const swapped = (opt: number, next: WargearPick[]) => [...picks.filter((p) => p.opt !== opt), ...next];
  const put = (opt: number, next: WargearPick[]) => onChange({ wargear: swapped(opt, next) });
  // a choice the card forbids beside the others ("once per unit", "cannot be replaced") cannot be pressed
  const broken = wargearProblems(sheet, { ...u, wargear: picks }).length;
  const fits = (opt: number, next: WargearPick[]) => wargearProblems(sheet, { ...u, wargear: swapped(opt, next) }).length <= broken;
  const alone = sheet.models.length === 1 && sheet.composition.length <= 1;

  return (
    <Group title="Wargear">
      <Loadouts sheet={sheet} u={u} onChange={onChange} cost={cost} />
      {opts.map((o, i) => {
        const max = wargearMax(sheet, o, u, picks), mine = picks.filter((p) => p.opt === i), used = mine.reduce((n, p) => n + p.count, 0);
        const title = words(o.who !== '*' && !alone && o.who, o.replace.length ? `Swap ${[o.replace, ...(o.or ?? [])].map(itemsLabel).join(' or ')}` : 'Add');
        if (max <= 0) return <Row key={i} title={<span className="muted">{title}</span>} sub={whyNot(sheet, o, u, picks)} />;
        if ((max === 1 && o.scope !== 'any') || o.scope === 'all') return (
          <div key={i} className="list-item">
            <Row title={title} sub={howMany(o, max)} />
            <div className="chips">
              <Chip on={!mine.length} onClick={() => put(i, [])}>{o.replace.length ? 'Keep' : 'None'}</Chip>
              {o.choices.map((c, k) => {
                const on = mine.some((p) => p.choice === k), take = [{ opt: i, choice: k, count: o.scope === 'all' ? max : 1 }];
                return <Chip key={k} icon={itemIcon(sheet, c)} on={on} disabled={!on && !fits(i, take)} onClick={() => put(i, on ? [] : take)}>{words(itemsLabel(c), cost(c, o.replace))}</Chip>;
              })}
            </div>
          </div>
        );
        return (
          <div key={i} className="list-item">
            <Row title={title} sub={howMany(o, max)} />
            {o.choices.map((c, k) => {
              const now = mine.find((p) => p.choice === k)?.count ?? 0;
              const more = (from: WargearPick[]) => (now > 0 ? from.map((p) => (p.choice === k ? { ...p, count: p.count + 1 } : p)) : [...from, { opt: i, choice: k, count: 1 }]);
              // when every model has one already, another choice gives one up
              const next = (): WargearPick[] | null => {
                if (onceEach(o) && now >= 1) return null;
                if (used < max && fits(i, more(mine))) return more(mine);
                const other = mine.find((p) => p.choice !== k && p.count > 0);
                return other && now < max ? more(mine.map((p) => (p === other ? { ...p, count: p.count - 1 } : p))).filter((p) => p.count > 0) : null;
              };
              const plus = next(), can = !!plus && fits(i, plus);
              const less = mine.map((p) => (p.choice === k ? { ...p, count: p.count - 1 } : p)).filter((p) => p.count > 0);
              return <Row key={k} icon={itemIcon(sheet, c)} title={itemsLabel(c)} sub={cost(c, o.replace)} side={<Stepper label={itemsLabel(c)} value={now} max={can ? Infinity : now} onStep={(by) => (by < 0 ? put(i, less) : plus && put(i, plus))} />} />;
            })}
          </div>
        );
      })}
      {addonLines(sheet, u.models).map((x) => {
        const rest = (u.addons ?? []).filter((n) => n !== x.name), on = rest.length < (u.addons ?? []).length;
        return (
          <div key={x.name} className="list-item">
            <Row title="More models" />
            <div className="chips">
              <Chip on={!on} onClick={() => onChange({ addons: rest })}>None</Chip>
              <Chip on={on} onClick={() => onChange({ addons: [...rest, x.name] })}>{`${x.n} ${x.name}, +${x.pts} pts`}</Chip>
            </div>
          </div>
        );
      })}
      {sheet.options.length > 0 && <Ask title="As the datasheet prints it" now={plural(sheet.options.length, 'option')}>{sheet.options.map((t, i) => <p key={i} className="hint">{t}</p>)}</Ask>}
    </Group>
  );
}

/** Units whose models come with one of several loadouts: one more of one is one less of another. */
function Loadouts({ sheet, u, onChange, cost }: Props & { cost: (items: string[], instead?: string[]) => string }) {
  const lines = loadoutLines(sheet, u.models);
  if (!lines.length) return null;
  const now: Record<string, number> = Object.fromEntries(lines.map((l) => [l.name, 0]));
  for (const p of distributeModels(sheet, u.models, u.comp)) if (p.comp) now[p.comp] = p.count;
  const room = (l: (typeof lines)[number]) => l.max - now[l.name];
  const giver = (to: string) => lines.filter((l) => l.name !== to && now[l.name] > l.min).sort((a, b) => now[b.name] - now[a.name])[0]?.name;
  const taker = (from: string) => lines.filter((l) => l.name !== from && room(l) > 0).sort((a, b) => room(b) - room(a))[0]?.name;
  const move = (from: string, to: string) => onChange({ comp: { ...now, [from]: now[from] - 1, [to]: now[to] + 1 } });
  const usual = lines.reduce((a, b) => (b.max > a.max ? b : a));
  return lines.map((l) => {
    const from = giver(l.name), to = taker(l.name), n = now[l.name], own = l.items.filter((x) => !usual.items.includes(x));
    return (
      <Row key={l.name} icon={itemIcon(sheet, own.length ? own : l.items)} title={l.name} sub={words(itemsLabel(own), cost(l.items, usual.items), `up to ${l.max}`)}
        side={<Stepper label={l.name} value={n} min={to ? l.min : n} max={from ? l.max : n} onStep={(by) => (by > 0 ? from && move(from, l.name) : to && move(l.name, to))} />} />
    );
  });
}
