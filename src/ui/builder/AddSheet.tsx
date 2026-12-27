// Units to add: one section of the army at a time, or a search through all of them, and one filter. It stays open, so
// several units go in one after another; the army's points stay in sight at the top.
import { useMemo, useState } from 'react';
import { effectiveKeywords, parseTransport } from '../../engine/army';
import { ALLIES } from '../../engine/allies';
import { plural } from '../../engine/text';
import type { DatasheetData } from '../../engine/types';
import { Icon } from '../icons/Icon';
import { Chip, Group, Seg, Sheet } from '../kit';
import { titleCase } from '../library';
import type { Army } from './army';
import { sizesOf } from './joins';
import { NewUnits } from './NewUnits';
import { grouped, Points, words } from './parts';
import { KINDS, SECTIONS, tacticalKeywords, type Kind, type Section } from './sections';

const order = (s: Section) => SECTIONS.findIndex((x) => x.id === s);

export function AddSheet({ a, section, onSection, onClose }: { a: Army; section: Section; onSection: (s: Section) => void; onClose: () => void }) {
  const [q, setQ] = useState(''), [only, setOnly] = useState<string | null>(null), [read, setRead] = useState('');
  const { list, faction } = a;
  const known = useMemo(() => tacticalKeywords(faction), [faction]);
  const units = useMemo(() => faction.datasheets.filter((d) => a.offered(d)).map((d) => ({ d, in: a.sectionOf(d), kind: a.kindOf(d) as Kind, keywords: effectiveKeywords(d, list, faction) })), [a, list, faction]);

  // every word typed is somewhere on the datasheet: its name, role, keywords, abilities, weapons or the units it leads
  const typed = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = units.filter((x) => {
    if (!typed.length) return x.in === section;
    const { d } = x, card = [d.name, d.role, ...x.keywords, ...d.factionKeywords, ...d.abilities.map((b) => b.name), ...d.weapons.flatMap((w) => [w.name, ...w.profiles.map((p) => p.name)]), ...d.leads].join('\n').toLowerCase();
    return typed.every((w) => card.includes(w));
  });
  const kinds = KINDS.filter((k) => found.some((x) => x.kind === k)), marks = known.filter((k) => found.some((x) => x.keywords.includes(k)));
  const picked = only && [...kinds, ...marks].includes(only) ? only : null;
  const book = (d: DatasheetData) => (d.ally ? d.allyName : a.allyRule(d)?.rule) ?? '';
  const shown = found.filter((x) => !picked || x.kind === picked || x.keywords.includes(picked))
    .sort((x, y) => book(x.d).localeCompare(book(y.d)) || KINDS.indexOf(x.kind) - KINDS.indexOf(y.kind) || Number(!!y.d.subfaction) - Number(!!x.d.subfaction) || x.d.name.localeCompare(y.d.name));
  const groups = grouped(typed.length ? [...shown].sort((x, y) => order(x.in) - order(y.in)) : shown, (x) => words(book(x.d), x.kind));
  const sections = SECTIONS.filter((s) => s.id === section || units.some((x) => x.in === s.id));

  return (
    <Sheet title="Add units" side={<Points a={a} limits={section === 'allies'} />} onClose={onClose}>
      <div className="add-tools">
        <label className="search"><Icon name="search" size={18} /><input type="search" placeholder="Name, weapon or ability" aria-label="Search datasheets" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {!typed.length && <Seg label="Section" value={section} options={sections.map((s) => [s.id, s.title] as const)} onPick={(s) => { onSection(s); setOnly(null); }} />}
        {kinds.length + marks.length > 1 && (
          <div className="chips sideways" role="group" aria-label="Show only">
            {kinds.length > 1 && kinds.map((k) => <Chip key={k} on={k === picked} onClick={() => setOnly(k === picked ? null : k)}>{k}</Chip>)}
            {marks.map((k) => <Chip key={k} on={k === picked} onClick={() => setOnly(k === picked ? null : k)}>{titleCase(k)}</Chip>)}
          </div>
        )}
      </div>
      {section === 'allies' && !typed.length && <p className="hint">{alliesText(a)} Allies cannot be the Warlord.</p>}
      {groups.map(([title, xs]) => (
        <Group key={title} title={title}>
          <NewUnits a={a} read={read} onRead={setRead} onAdd={(d, models) => a.add(d, models)} units={xs.map(({ d }) => {
            const carries = parseTransport(d.transport)?.capacity, sizes = sizesOf(d);
            return { d, sub: words(d.subfaction && a.subName(d.subfaction), d.keywords.includes('EPIC HERO') && xs[0].kind !== 'Epic Hero' && 'Epic Hero', !!carries && `carries ${carries}`, sizes.length === 1 && sizes[0].models > 1 && plural(sizes[0].models, 'model')) };
          })} />
        </Group>
      ))}
      {!shown.length && <p className="hint">No results.</p>}
    </Sheet>
  );
}

/** "Freeblades: Imperial Knights. …": the rules that let other books' units in, with their books. */
function alliesText(a: Army) {
  const books = new Map(a.faction.datasheets.filter((d) => d.ally).map((d) => [d.ally, `${ALLIES.find((x) => x.id === d.ally)?.rule}: ${d.allyName}.`]));
  const rules = a.faction.datasheets.flatMap((d) => { const r = a.allyRule(d); return r && a.offered(d) ? [`${r.rule}: with ${r.det}.`] : []; });
  return [...new Set([...books.values(), ...rules])].join(' ');
}
