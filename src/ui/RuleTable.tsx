import { useState } from 'react';
import { Em } from './Em';
import { stratIcon } from './icons/choose';
import { Icon } from './icons/Icon';
import { Chip } from './kit';
import { RuleText } from './RuleText';

/** Rules shown the way you look them up mid-game: which phase, whose turn, what it gives. Phase colours come from
 *  the --ph-* tokens in styles/tokens.css. */
export type PhaseKey = 'command' | 'movement' | 'shooting' | 'charge' | 'fight' | 'any';
export const PHASE_ORDER: PhaseKey[] = ['command', 'movement', 'shooting', 'charge', 'fight', 'any'];
export const PHASE_LABEL: Record<PhaseKey, string> = { command: 'Command', movement: 'Movement', shooting: 'Shooting', charge: 'Charge', fight: 'Fight', any: 'Any phase' };

const PHASE_WORDS: [PhaseKey, RegExp][] = [
  ['command', /\bcommand phase\b|\bbattle-shock step\b|\bstart of (?:your|the) (?:turn|battle round)\b/i],
  ['movement', /\bmovement phase\b|\b(?:normal move|advances?|falls? back|reinforcements step|set up .{0,30}(?:deep strike|reserves))\b/i],
  ['shooting', /\bshooting phase\b|\bselected to shoot\b|\branged attacks?\b/i],
  ['charge', /\bcharge phase\b|\bcharge (?:roll|move)\b|\bdeclares? a charge\b|\bmakes? a charge\b/i],
  ['fight', /\bfight phase\b|\bselected to fight\b|\bmelee attacks?\b|\bpiles? in\b|\bconsolidat/i],
];

/** Phases a rule belongs to: from a stratagem's phase field when it has one, else from words in its text. */
export function phasesOf(phase?: string, text?: string): PhaseKey[] {
  if (phase) {
    if (/any phase/i.test(phase)) return ['any'];
    const got = PHASE_ORDER.filter((k) => k !== 'any' && new RegExp(`\\b${k}\\b`, 'i').test(phase));
    if (got.length) return got;
  }
  if (!text) return [];
  const when = /WHEN:\s*([^\n]*?)(?=\s*TARGET:|\n|$)/i.exec(text)?.[1];
  const src = when ?? text;
  if (/\bany phase\b/i.test(src)) return ['any'];
  return PHASE_WORDS.filter(([, re]) => re.test(src)).map(([k]) => k);
}

/** "WHEN: … TARGET: … EFFECT: … RESTRICTIONS: …" split into rows; text without the headings is one plain row. */
export function stratRows(text: string): { label: string; text: string }[] {
  const parts = text.split(/\b(WHEN|TARGET|EFFECT|RESTRICTIONS?):\s*/);
  if (parts.length < 3) return [{ label: '', text: text.trim() }];
  const rows: { label: string; text: string }[] = [];
  if (parts[0].trim()) rows.push({ label: '', text: parts[0].trim() });
  for (let i = 1; i < parts.length; i += 2) rows.push({ label: parts[i], text: (parts[i + 1] ?? '').trim() });
  return rows;
}

const typeOf = (t?: string) => {
  const m = /(Battle Tactic|Strategic Ploy|Epic Deed|Wargear)/i.exec(t ?? '');
  return m ? m[1] : t?.replace(/^.*–\s*/, '').replace(/\s*Stratagem$/i, '') || '';
};
const turnKey = (t?: string) => (/opponent/i.test(t ?? '') ? 'theirs' : /your/i.test(t ?? '') ? 'yours' : 'either');
const turnLabel = (t?: string) => ({ theirs: "Opponent's turn", yours: 'Your turn', either: 'Either turn' })[turnKey(t)];

export function PhaseChips({ phases }: { phases: PhaseKey[] }) {
  if (!phases.length) return <span className="rl-ph ph-passive">Passive</span>;
  return <>{phases.map((p) => <span key={p} className={`rl-ph ph-${p}`}>{PHASE_LABEL[p]}</span>)}</>;
}

/** "Your turn" / "Opponent's turn" / "Either turn" from a stratagem's turn field. */
export const turnText = (t?: string) => turnLabel(t);

const RULE_WORDS = /\b(?:units?|models?|attacks?|rolls?|phases?|abilit(?:y|ies)|weapons?|CP|wounds?|hits?|saves?|moves?|charges?|objectives?|re-roll|battle-shock|keywords?|\d+)\b|"|\+\d/i;
const isTitle = (l: string) => l.length <= 48 && /^[A-Z]/.test(l) && !/[.:!?,;)\]]$/.test(l) && !/^[-•]/.test(l) && l.split(/\s+/).length <= 6;

/** A rule that lists named options ("Furor Tactics" + flavour + effect, …): the intro, then one block per option.
 *  Null when the text has fewer than two such options, so ordinary rules keep their plain layout. */
export function ruleBlocks(text: string): { intro: string[]; items: { title: string; lines: { text: string; flavour: boolean }[] }[] } | null {
  if (text.includes('¦')) return null; // battle-size tables have their own layout (RuleText)
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const intro: string[] = [];
  const items: { title: string; lines: { text: string; flavour: boolean }[] }[] = [];
  lines.forEach((l, i) => {
    if (isTitle(l) && i + 1 < lines.length && !isTitle(lines[i + 1])) items.push({ title: l, lines: [] });
    else if (items.length) items[items.length - 1].lines.push({ text: l, flavour: false });
    else intro.push(l);
  });
  if (items.length < 2) return null;
  // the line under a name with no rules words in it, followed by the effect, is flavour text
  for (const it of items) if (it.lines.length >= 2 && !RULE_WORDS.test(it.lines[0].text)) it.lines[0].flavour = true;
  return { intro, items };
}

/** Rule text, with named options laid out as separate blocks when it has them. */
export function RuleBody({ text, names }: { text: string; names?: string[] }) {
  const b = ruleBlocks(text);
  // no named options: bullet lists and paragraphs laid out by RuleText ("• Your deployment zone …" as a list)
  if (!b) return <div className="rl-text rl-blocks"><RuleText text={text} names={names} /></div>;
  return (
    <div className="rl-text rl-blocks">
      {b.intro.map((t, i) => <p key={i}><Em text={t} names={names} /></p>)}
      {b.items.map((it) => (
        <div key={it.title} className="rl-opt">
          <b className="rl-opt-name">{it.title}</b>
          {it.lines.map((l, i) => <p key={i} className={l.flavour ? 'rl-flavour' : undefined}>{l.flavour ? l.text : <Em text={l.text} names={names} />}</p>)}
        </div>
      ))}
    </div>
  );
}

/** The WHEN / TARGET / EFFECT table of one stratagem. */
export function StratRows({ text, names }: { text: string; names?: string[] }) {
  return (
    <div className="rl-rows">
      {stratRows(text).map((r, i) => (
        <div key={i} className={`rl-row ${r.label ? `rl-${r.label.toLowerCase().replace(/s$/, '')}` : ''}`}>
          {r.label && <span className="rl-label">{r.label}</span>}
          <span className="rl-text"><Em text={r.text} names={names} /></span>
        </div>
      ))}
    </div>
  );
}

/** The data writes names in capitals; the screen reads them as words ("Armour of Contempt"). */
export const stratName = (st: { name: string }) => (st.name !== st.name.toUpperCase() ? st.name
  : st.name.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m) => m.toUpperCase()).replace(/ (Of|The|And|In|To|A|On|For)\b/g, (w) => w.toLowerCase()));

export interface StratLike { id?: string; name: string; cp: number; type?: string; turn?: string; phase?: string; text: string; when?: string }

/** Every stratagem as a colour-coded row, filterable by phase and listed in phase order. */
export function StratTable({ strats, names, source }: { strats: StratLike[]; names?: string[]; source?: (s: StratLike) => string | undefined }) {
  const [only, setOnly] = useState<PhaseKey | null>(null);
  const rows = strats.map((st) => ({ st, ph: phasesOf(st.phase, st.when ?? st.text) }));
  const first = (ph: PhaseKey[]) => (ph.length ? PHASE_ORDER.indexOf(ph[0]) : PHASE_ORDER.length);
  const shown = rows.filter((r) => !only || r.ph.includes(only)).sort((a, b) => first(a.ph) - first(b.ph));
  const present = PHASE_ORDER.filter((p) => rows.some((r) => r.ph.includes(p)));
  return (
    <div className="rl-table">
      {present.length > 1 && (
        <div className="chips" role="group" aria-label="Phase">
          {present.map((p) => <Chip key={p} icon={p === 'any' ? undefined : p} on={only === p} onClick={() => setOnly(only === p ? null : p)}>{PHASE_LABEL[p]} {rows.filter((r) => r.ph.includes(p)).length}</Chip>)}
        </div>
      )}
      {shown.map(({ st, ph }) => {
        const type = typeOf(st.type);
        return (
          <div key={(st.id ?? '') + st.name} className={`rl-card ph-edge-${ph[0] ?? 'passive'}`}>
            <div className="rl-head">
              <b className="rl-name"><Icon name={stratIcon({ id: st.id ?? '', text: st.text, phase: st.phase })} size={22} /> {stratName(st)}</b>
              <span className="rl-cp">{st.cp}CP</span>
            </div>
            <div className="rl-meta">
              <PhaseChips phases={ph} />
              {st.turn && <span className="rl-dot">{turnLabel(st.turn)}</span>}
              {type && <span className="rl-dot">{type}</span>}
              {source && <span className="rl-src">{source(st)}</span>}
            </div>
            <StratRows text={st.when && !/WHEN:/i.test(st.text) ? `WHEN: ${st.when}\nEFFECT: ${st.text}` : st.text} names={names} />
          </div>
        );
      })}
    </div>
  );
}

/** Enhancements: who can take it, the points, when it matters, and what it gives. */
export function EnhTable({ enh, names, source }: { enh: { name: string; pts: number; text: string }[]; names?: string[]; source?: string }) {
  return (
    <div className="rl-table">
      {enh.map((e) => {
        const m = /^([^.\n]*?\bonly)\.\s*/i.exec(e.text);
        const ph = phasesOf(undefined, e.text);
        return (
          <div key={e.name} className={`rl-card ph-edge-${ph[0] ?? 'passive'}`}>
            <div className="rl-head">
              <b className="rl-name">{e.name}</b>
              <span className="rl-cp">{e.pts} pts</span>
            </div>
            <div className="rl-meta">
              <PhaseChips phases={ph} />
              {m && <span className="rl-dot">{m[1]}</span>}
              {source && <span className="rl-src">{source}</span>}
            </div>
            <div className="rl-rows">
              <div className="rl-row rl-effect"><span className="rl-label">EFFECT</span><span className="rl-text"><Em text={m ? e.text.slice(m[0].length) : e.text} names={names} /></span></div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Detachment and army rules with the phases they touch. */
export function RuleCards({ rules, names, source }: { rules: { name: string; text: string }[]; names?: string[]; source?: string }) {
  return (
    <div className="rl-table">
      {rules.map((r, i) => {
        const ph = phasesOf(undefined, r.text);
        return (
          <div key={`${r.name}|${i}`} className={`rl-card ph-edge-${ph[0] ?? 'passive'}`}>
            <div className="rl-head"><b className="rl-name">{r.name}</b>{source && <span className="rl-src">{source}</span>}</div>
            <div className="rl-meta"><PhaseChips phases={ph} /></div>
            <div className="rl-rows"><div className="rl-row"><RuleBody text={r.text} names={names} /></div></div>
          </div>
        );
      })}
    </div>
  );
}
