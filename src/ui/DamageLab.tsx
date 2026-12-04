// Damage Lab: pick a unit of a roster as the target, pick any number of units from any rosters to shoot and charge it, and read what they do
// to it: damage as a share of its wounds, models killed, the chance to wipe it, the spread and what each attacker added, weapon by weapon.
// A roster is used as it is built (its detachments, wargear, Enhancements), and its detachments can be changed for the test (one or several); an attacker's weapons can be turned off or set to another profile
// (to see what a part of the shooting is worth), and a unit can be changed for the test (size, wargear, Enhancement) without touching the
// roster. The numbers come from the real attack sequence played a few hundred times (src/ai/damageLab.ts), so the detachments, Enhancements,
// abilities, Auras, re-rolls and stratagems count as they do in a game.
import { useEffect, useMemo, useState } from 'react';
import { defaultWargear, enhancementFits, enhancementOptions, fitKeywords, listPoints, pointsOptions, syncWargear, wargearSummary } from '../engine/army';
import { groupOf, groupRoot } from '../engine/armyGroups';
import { labBase, playTrial, summarize, unitWeapons, type LabAttackerResult, type LabFire, type LabGroup, type LabInput, type LabMode, type LabResult } from '../ai/damageLab';
import { RULES } from '../engine/config';
import type { ArmyList, ArmyUnitEntry, FactionData } from '../engine/types';
import { KEYS, readJSON, writeJSON } from '../services/storage';
import { WargearEditor } from './ArmyBuilder';
import { useFactions } from './data';
import { Em } from './Em';
import { Icon } from './Icon';
import type { Army } from './library';
import { RuleCards } from './RuleTable';
import { ChoiceRow, Group, Segmented, Sheet } from './rows';
import { Portrait, tokenKind } from './Tokens';

interface Props { armies: Army[]; onBack: () => void }

/** the parts of a roster entry the lab may change for a test */
type Edit = Partial<Pick<ArmyUnitEntry, 'models' | 'pts' | 'wargear' | 'wargearPts' | 'addons' | 'enhancement' | 'enhancementPts'>>;
type Picks = Record<string, Record<string, true>>;
interface Prefs {
  targetArmy: string; targetUid: string;
  /** the roster whose units are listed under Attackers */
  army: string;
  /** the units that attack in each round (a unit ticked in two rounds shoots twice): roster id, then unit uid */
  rounds: Picks[];
  /** the round shown under Attackers */
  round: number;
  /** changes for the test, by `armyId:uid` */
  edits: Record<string, Edit>;
  /** the detachments of a roster for the test, by roster id; none stored = the roster's own */
  dets: Record<string, string[]>;
  /** which weapons fire and how, by `armyId:uid` */
  fire: Record<string, LabFire>;
  mode: LabMode; distance: number; cover: boolean; stationary: boolean; stratagems: boolean; precise: boolean;
}
const DISTANCES = [6, 12, 18, 24, 36];
const MAX_ROUNDS = 5;

const roots = (l: ArmyList) => l.units.filter((u) => groupRoot(l, u) === u);
const label = (l: ArmyList, root: ArmyUnitEntry) => {
  const g = groupOf(l, root);
  return g.length > 1 ? `${root.datasheet} + ${g.slice(1).map((x) => x.datasheet).join(' + ')}` : root.datasheet;
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const models = (l: ArmyList, root: ArmyUnitEntry) => groupOf(l, root).reduce((a, x) => a + (x.models || 1), 0);
const points = (l: ArmyList, root: ArmyUnitEntry) => groupOf(l, root).reduce((a, x) => a + (x.pts || 0) + (x.wargearPts || 0) + (x.enhancementPts || 0), 0);
const editKey = (armyId: string, uid: string) => `${armyId}:${uid}`;

function loadPrefs(armies: Army[]): Prefs {
  const first = armies[0]?.id ?? '';
  const base: Prefs = { targetArmy: first, targetUid: '', army: armies[1]?.id ?? first, rounds: [{}], round: 0, edits: {}, dets: {}, fire: {}, mode: 'shoot', distance: 12, cover: false, stationary: true, stratagems: false, precise: false };
  const v = readJSON<Partial<Prefs> & { sides?: { army: string; picks: Record<string, number> }[] }>(KEYS.lab);
  if (!v) return base;
  const has = (id?: string) => !!id && armies.some((a) => a.id === id);
  // earlier versions kept counts per unit (picks, or a list of attacker groups): every unit with a count is ticked in the first round
  const first1: Picks = {};
  const tick = (id: string, m?: Record<string, number | true>) => { for (const [uid, n] of Object.entries(m ?? {})) if (n && has(id)) first1[id] = { ...first1[id], [uid]: true }; };
  for (const [id, m] of Object.entries((v as { picks?: Record<string, Record<string, number>> }).picks ?? {})) tick(id, m);
  for (const s of v.sides ?? []) tick(s.army, s.picks);
  const rounds = (Array.isArray(v.rounds) ? v.rounds : []).map((r) => Object.fromEntries(Object.entries(r ?? {}).filter(([id]) => has(id))) as Picks).slice(0, MAX_ROUNDS);
  if (!rounds.length) rounds.push(first1);
  const rest: Partial<Prefs> = { ...v };
  delete (rest as { picks?: unknown }).picks; delete (rest as { sides?: unknown }).sides;
  return { ...base, ...rest, targetArmy: has(v.targetArmy) ? v.targetArmy! : base.targetArmy, army: has(v.army) ? v.army! : has(v.sides?.[0]?.army) ? v.sides![0].army : base.army, rounds, round: Math.min(Math.max(0, v.round ?? 0), rounds.length - 1), edits: v.edits ?? {}, dets: Object.fromEntries(Object.entries(v.dets ?? {}).filter(([id, d]) => has(id) && Array.isArray(d))), fire: v.fire ?? {} };
}

/** The detachments a roster is played with: its own as the start, any number of others on top within the Detachment Points of its battle size. */
function DetPicker({ army, faction, value, onChange }: { army: Army; faction: FactionData; value?: string[]; onChange: (v: string[] | undefined) => void }) {
  if (!faction.detachments.length) return null;
  const size = RULES.battleSizes.find((b) => b.id === army.battleSize) ?? RULES.battleSizes[0];
  const cur = value ?? army.detachments;
  const dpOf = (n: string) => faction.detachments.find((x) => x.name === n)?.dp ?? 0;
  const used = cur.reduce((a, n) => a + dpOf(n), 0);
  const same = JSON.stringify(cur) === JSON.stringify(army.detachments);
  const change = (v: string[]) => onChange(JSON.stringify(v) === JSON.stringify(army.detachments) ? undefined : v);
  // a sub-faction's detachment only for that sub-faction, as the army builder offers them
  const options = faction.detachments.filter((d) => !d.subfaction || d.subfaction === army.subfaction || cur.includes(d.name));
  const chosen = cur.map((n) => faction.detachments.find((d) => d.name === n)).filter((d): d is NonNullable<typeof d> => !!d);
  return (
    <details className="lab-det">
      <summary>{cur.length ? cur.join(' + ') : 'No Detachment'} · {used}/{size.dp} DP{same ? '' : ' · changed'}</summary>
      {options.map((d) => {
        const on = cur.includes(d.name);
        const blocked = !on && cur.length > 0 && used + d.dp > size.dp;
        return <ChoiceRow key={d.id} kind="box" title={d.name} sub={`${d.dp} DP · ${d.forceDisposition}${blocked ? ' · over the DP: tap to use only this one' : ''}`} on={on} onClick={() => change(on ? cur.filter((n) => n !== d.name) : blocked ? [d.name] : [...cur, d.name])} />;
      })}
      {chosen.map((d) => d.rules.length > 0 && <details key={d.name} className="lab-det"><summary>What {d.name} gives</summary><RuleCards rules={d.rules} /></details>)}
      {!same && <button className="tt2-pill bad" onClick={() => onChange(undefined)}>Back to the roster's detachments</button>}
    </details>
  );
}

/** One unit's rows of several rounds as a single row (what it took off the target over all the rounds it acts in). */
function mergeRows(rows: LabAttackerResult[]): LabAttackerResult | undefined {
  if (!rows.length) return undefined;
  const weapons: LabAttackerResult['weapons'] = [];
  for (const w of rows.flatMap((r) => r.weapons)) { const e = weapons.find((x) => x.name === w.name); if (e) { e.avgPct += w.avgPct; e.avgKilled += w.avgKilled; } else weapons.push({ ...w }); }
  return { ...rows[0], copies: rows.length, avgPct: rows.reduce((a, r) => a + r.avgPct, 0), avgKilled: rows.reduce((a, r) => a + r.avgKilled, 0), weapons };
}

/** The unit's picture (the same one the army builder and the board use; a drawn token while it has none). */
function UnitPic({ faction, datasheet, owner, size = 40 }: { faction?: FactionData; datasheet: string; owner: 0 | 1; size?: number }) {
  const sheet = faction?.datasheets.find((d) => d.name === datasheet);
  return <Portrait kind={tokenKind(sheet?.keywords ?? [], sheet?.factionKeywords ?? [])} owner={owner} character={!!sheet?.keywords.includes('CHARACTER')} size={size} datasheet={datasheet} fallback={datasheet} />;
}

export function DamageLab({ armies, onBack }: Props) {
  const [p, setP] = useState<Prefs>(() => loadPrefs(armies));
  const set = (patch: Partial<Prefs>) => setP((x) => ({ ...x, ...patch }));
  useEffect(() => { writeJSON(KEYS.lab, p); }, [p]);
  const [editing, setEditing] = useState<null | { armyId: string; uid: string }>(null);

  const army = (id: string) => armies.find((a) => a.id === id);
  const tArmy = army(p.targetArmy);
  const facs = useFactions(armies.map((a) => a.factionId)); // every roster's faction: its points are shown in the lists
  const factionOf = (a?: Army) => (a ? facs[a.factionId] : undefined);
  const tFaction = factionOf(tArmy);

  /** A roster as the lists show it: name, faction and points (rosters may share a name, the points tell them apart). */
  const ptsOf = (a: Army) => listPoints(a, factionOf(a));
  const nameOf = (a: Army) => a.name?.trim() || `${factionOf(a)?.name ?? a.factionId} army`;
  const optionOf = (a: Army) => `${nameOf(a)} · ${factionOf(a)?.name ?? a.factionId} · ${ptsOf(a)} pts`;
  /** the name an army has in the result: unique even when two rosters are called the same */
  const tagOf = (a: Army) => {
    const same = armies.filter((x) => nameOf(x) === nameOf(a));
    if (same.length < 2) return nameOf(a);
    const byPts = same.filter((x) => ptsOf(x) === ptsOf(a));
    return `${nameOf(a)} (${ptsOf(a)} pts${byPts.length > 1 ? ` #${byPts.indexOf(a) + 1}` : ''})`;
  };

  /** the roster as it is played in the test: as built (its own detachments), with the changes made here */
  const prepared = (a: Army): ArmyList => ({ ...a, detachments: p.dets[a.id] ?? a.detachments, units: a.units.map((u) => ({ ...u, ...(p.edits[editKey(a.id, u.uid)] ?? {}) })) });
  const preparedTarget = useMemo(() => (tArmy ? prepared(tArmy) : null), [tArmy, p.edits, p.dets, facs]); // eslint-disable-line react-hooks/exhaustive-deps
  const setDets = (a: Army, v: string[] | undefined) => setP((x) => {
    const dets = { ...x.dets };
    if (v) dets[a.id] = v; else delete dets[a.id];
    return { ...x, dets };
  });

  const tRoots = useMemo(() => (tArmy ? roots(tArmy) : []), [tArmy]);
  const targetUid = tRoots.some((u) => u.uid === p.targetUid) ? p.targetUid : tRoots[0]?.uid ?? '';
  const trials = p.precise ? 400 : 100;

  const [result, setResult] = useState<LabResult | null>(null);
  const [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const groups: LabGroup[] = p.rounds.flatMap((picked, round) => armies.flatMap((a) => {
    const f = factionOf(a);
    const mine = picked[a.id] ?? {};
    if (!f) return [];
    const picks = roots(a).filter((u) => mine[u.uid]).map((u) => ({ uid: u.uid, copies: 1 }));
    const fire = Object.fromEntries(picks.flatMap((x) => { const w = p.fire[editKey(a.id, x.uid)]; return w ? [[x.uid, w]] : []; }));
    return picks.length ? [{ name: tagOf(a), list: prepared(a), faction: f, picks, fire, round }] : [];
  }));
  const total = groups.reduce((n, g) => n + g.picks.length, 0);

  // the same inputs always run the same trials; a change starts again after a short pause
  const key = JSON.stringify([p.targetArmy, targetUid, p.rounds, p.edits, p.dets, p.fire, p.mode, p.distance, p.cover, p.stationary, p.stratagems, trials, armies.map((a) => a.updatedAt), !!tFaction, groups.map((g) => g.name)]);
  useEffect(() => {
    if (!preparedTarget || !tFaction || !targetUid || !groups.length) { setResult(null); setDone(0); setError(null); return; }
    let live = true;
    const start = window.setTimeout(() => {
      try {
        const input: LabInput = { groups, target: { list: preparedTarget, faction: tFaction, uid: targetUid }, mode: p.mode, distance: p.distance, cover: p.cover, stationary: p.stationary, stratagems: p.stratagems, trials };
        const base = labBase(input);
        const runs: ReturnType<typeof playTrial>[] = [];
        setError(null);
        const step = () => {
          if (!live) return;
          const t0 = performance.now();
          while (runs.length < trials && performance.now() - t0 < 40) runs.push(playTrial(base, input.mode, runs.length + 1));
          setResult(summarize(input, base, runs));
          setDone(runs.length);
          if (runs.length < trials) window.setTimeout(step, 0);
        };
        step();
      } catch (e) {
        setResult(null);
        setError(e instanceof Error ? e.message : String(e));
      }
    }, 250);
    return () => { live = false; window.clearTimeout(start); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  /** tick or untick a unit in the round shown */
  const toggle = (armyId: string, uid: string) => setP((x) => {
    const rounds = x.rounds.map((r, i) => {
      if (i !== x.round) return r;
      const mine = { ...r[armyId] };
      if (mine[uid]) delete mine[uid]; else mine[uid] = true;
      return { ...r, [armyId]: mine };
    });
    return { ...x, rounds };
  });
  const setMine = (armyId: string, uid: string[]) => setP((x) => ({ ...x, rounds: x.rounds.map((r, i) => (i === x.round ? { ...r, [armyId]: Object.fromEntries(uid.map((u) => [u, true as const])) } : r)) }));
  const targetRoot = tRoots.find((u) => u.uid === targetUid);
  const edited = (armyId: string, root: ArmyUnitEntry, l: ArmyList) => groupOf(l, root).some((x) => p.edits[editKey(armyId, x.uid)]) || !!p.fire[editKey(armyId, root.uid)];
  const setFire = (armyId: string, uid: string, f: LabFire | undefined) => {
    const fire = { ...p.fire };
    if (f) fire[editKey(armyId, uid)] = f; else delete fire[editKey(armyId, uid)];
    set({ fire });
  };
  const several = new Set(groups.map((g) => g.name)).size > 1;
  const aArmy = army(p.army);
  const aFaction = factionOf(aArmy);
  const aPrep = aArmy ? prepared(aArmy) : null;
  const mineNow = (a: Army) => p.rounds[p.round]?.[a.id] ?? {};
  const countIn = (a: Army) => roots(a).filter((u) => mineNow(a)[u.uid]).length;
  /** what is in the attack, round by round and roster by roster (the list below shows one roster of one round at a time) */
  const inAttack = p.rounds.flatMap((r, i) => {
    const lines = armies.filter((a) => roots(a).some((u) => r[a.id]?.[u.uid])).map((a) => `${tagOf(a)}: ${roots(a).filter((u) => r[a.id]?.[u.uid]).map((u) => u.datasheet).join(', ')}`);
    return lines.map((l) => (p.rounds.length > 1 ? `Round ${i + 1} · ${l}` : l));
  });
  const addRound = () => setP((x) => (x.rounds.length >= MAX_ROUNDS ? x : { ...x, rounds: [...x.rounds, {}], round: x.rounds.length }));
  const dropRound = () => setP((x) => (x.rounds.length < 2 ? x : { ...x, rounds: x.rounds.filter((_, i) => i !== x.round), round: Math.max(0, x.round - 1) }));

  const header = (
    <header className="tt2-bar">
      <button className="icon-btn" onClick={onBack} aria-label="Back"><Icon name="back" size={20} /></button>
      <div className="tt2-bar-title">Damage Lab</div>
      {result && <div className="lab-bar-pct">{Math.round(result.avgPct)}%</div>}
    </header>
  );
  if (!armies.length) {
    return <div className="app tt2">{header}<main className="tt2-main"><p className="tt2-note">Make an army first (Home, Create new roster). The Damage Lab takes its units from your rosters.</p></main></div>;
  }

  return (
    <div className="app tt2 lab">
      {header}
      <main className="tt2-main">
        <Group label="Target" right={targetRoot && tArmy ? plural(models(tArmy, targetRoot), 'model') : ''}>
          <label className="tt2-field"><span>Army</span>
            <select value={p.targetArmy} onChange={(e) => set({ targetArmy: e.target.value, targetUid: '' })}>
              {armies.map((a) => <option key={a.id} value={a.id}>{optionOf(a)}</option>)}
            </select>
          </label>
          {tArmy && tFaction && <DetPicker army={tArmy} faction={tFaction} value={p.dets[tArmy.id]} onChange={(v) => setDets(tArmy, v)} />}
          {preparedTarget && tRoots.map((u) => (
            <ChoiceRow key={u.uid} lead={<UnitPic faction={tFaction} datasheet={u.datasheet} owner={1} />} title={label(preparedTarget, u)}
              sub={`${plural(models(preparedTarget, u), 'model')} · ${points(preparedTarget, u)} pts${edited(tArmy!.id, u, preparedTarget) ? ' · changed' : ''}`}
              on={u.uid === targetUid} onClick={() => set({ targetUid: u.uid })}
              extra={<button className="tt2-link" onClick={() => setEditing({ armyId: tArmy!.id, uid: u.uid })} aria-label={`Change ${u.datasheet}`}><Icon name="wargear" size={20} /></button>} />
          ))}
        </Group>

        <Group label="Attackers" right={total ? plural(total, 'unit') : ''}>
          <div className="wg-chips lab-rounds" role="group" aria-label="Round">
            {p.rounds.map((r, i) => {
              const n = Object.values(r).reduce((c, m) => c + Object.keys(m).length, 0);
              return <button key={i} type="button" className={i === p.round ? 'on' : ''} aria-pressed={i === p.round} onClick={() => set({ round: i })}>Round {i + 1}{n ? ` · ${n}` : ''}</button>;
            })}
            {p.rounds.length < MAX_ROUNDS && <button type="button" onClick={addRound}><Icon name="plus" size={16} /> Next round</button>}
          </div>
          {p.rounds.length > 1 && <div className="tt2-note">Each round the ticked units act again, and the target stays as the rounds before left it. Round {p.round + 1} is shown.</div>}
          <label className="tt2-field"><span>Army (tick units from as many as you like)</span>
            <select value={p.army} onChange={(e) => set({ army: e.target.value })}>
              {armies.map((a) => <option key={a.id} value={a.id}>{optionOf(a)}{countIn(a) ? ` · ${countIn(a)} ticked` : ''}</option>)}
            </select>
          </label>
          {aArmy && aFaction && <DetPicker army={aArmy} faction={aFaction} value={p.dets[aArmy.id]} onChange={(v) => setDets(aArmy, v)} />}
          {aArmy && aPrep && roots(aArmy).map((u) => (
            <ChoiceRow key={u.uid} kind="box" lead={<UnitPic faction={aFaction} datasheet={u.datasheet} owner={0} />} title={label(aPrep, u)}
              sub={`${plural(models(aPrep, u), 'model')} · ${points(aPrep, u)} pts${edited(aArmy.id, u, aPrep) ? ' · changed' : ''}`}
              on={!!mineNow(aArmy)[u.uid]} onClick={() => toggle(aArmy.id, u.uid)}
              extra={<button className="tt2-link" onClick={() => setEditing({ armyId: aArmy.id, uid: u.uid })} aria-label={`Weapons of ${u.datasheet}`}><Icon name="wargear" size={20} /></button>} />
          ))}
          {aArmy && <div className="tt2-pillrow">
            <button className="tt2-pill" onClick={() => setMine(aArmy.id, roots(aArmy).map((u) => u.uid))}>Tick every unit</button>
            <button className="tt2-pill bad" onClick={() => setMine(aArmy.id, [])} disabled={!countIn(aArmy)}>Clear this army</button>
          </div>}
          {p.rounds.length > 1 && <button className="tt2-pill bad" onClick={dropRound}>Remove round {p.round + 1}</button>}
          {inAttack.length > 0 && (
            <div className="lab-picked"><b>In the attack</b>{inAttack.map((x) => <span key={x}>{x}</span>)}</div>
          )}
        </Group>

        <Group label="How">
          <Segmented<LabMode> value={p.mode} onChange={(v) => set({ mode: v })} options={[{ v: 'shoot', label: 'Shoot' }, { v: 'charge', label: 'Charge' }, { v: 'both', label: 'Shoot + charge' }]} />
          {p.mode !== 'charge' && (
            <>
              <div className="tt2-note">Distance to the target</div>
              <Segmented<number> value={p.distance} onChange={(v) => set({ distance: v })} options={DISTANCES.map((d) => ({ v: d, label: `${d}"` }))} />
            </>
          )}
          <ChoiceRow kind="box" title="Target in cover" on={p.cover} onClick={() => set({ cover: !p.cover })} />
          {p.mode !== 'charge' && <ChoiceRow kind="box" title="Shooters stand still" sub="Heavy weapons shoot at their best" on={p.stationary} onClick={() => set({ stationary: !p.stationary })} />}
          <ChoiceRow kind="box" title="Stratagems and Command Re-rolls" sub="6 Command points for the attackers, spent as the bot would" on={p.stratagems} onClick={() => set({ stratagems: !p.stratagems })} />
          <ChoiceRow kind="box" title="More trials (400)" sub="Slower, the numbers move less" on={p.precise} onClick={() => set({ precise: !p.precise })} />
        </Group>

        {result ? <Result r={result} done={done} trials={trials} tFaction={tFaction} groupFaction={Object.fromEntries(groups.map((g) => [g.name, g.faction]))} targetSheet={targetRoot?.datasheet ?? ''} several={several} />
          : <p className="tt2-note">{error ?? (total ? 'Loading...' : 'Pick the units that shoot at the target (tick units above).')}</p>}
      </main>

      {editing && (() => {
        const a = army(editing.armyId); const f = factionOf(a);
        if (!a || !f) return null;
        const prep = prepared(a);
        const root = prep.units.find((u) => u.uid === editing.uid);
        if (!root) return null;
        const asTarget = a.id === p.targetArmy && root.uid === targetUid && !p.rounds.some((r) => r[a.id]?.[root.uid]);
        const row = mergeRows(result?.perAttacker.filter((x) => x.name === root.datasheet && x.army === tagOf(a)) ?? []);
        return <UnitEditor list={prep} faction={f} root={root} armyId={a.id} edits={p.edits} onEdits={(edits) => set({ edits })} weapons={asTarget ? undefined : { fire: p.fire[editKey(a.id, root.uid)], onFire: (x) => setFire(a.id, root.uid, x), mode: p.mode, row, done: done >= trials }} onClose={() => setEditing(null)} />;
      })()}
    </div>
  );
}

interface WeaponProps { fire?: LabFire; onFire: (f: LabFire | undefined) => void; mode: LabMode; row?: LabAttackerResult; done: boolean }

/** The weapons of one attacker: which fire, which profile, which melee weapon, and what each takes off the target (it updates as the choice changes). */
function WeaponPicker({ list, faction, root, w }: { list: ArmyList; faction: FactionData; root: ArmyUnitEntry; w: WeaponProps }) {
  const ws = useMemo(() => unitWeapons(list, faction, root.uid), [list, faction, root.uid]);
  const f = w.fire ?? {};
  const off = f.off ?? [];
  const put = (patch: Partial<LabFire>) => {
    const n = { ...f, ...patch };
    if (n.profile) { n.profile = Object.fromEntries(Object.entries(n.profile).filter(([, v]) => v > 0)); if (!Object.keys(n.profile).length) delete n.profile; }
    if (!n.off?.length) delete n.off;
    if (!n.melee) delete n.melee;
    if (!n.support) delete n.support;
    w.onFire(n.off || n.melee || n.profile || n.support ? n : undefined);
  };
  const share = (name: string) => (w.row ? w.row.weapons.filter((x) => x.name === name || x.name.startsWith(`${name} (`)).reduce((a, x) => a + x.avgPct, 0) : undefined);
  const chosen = (x: { name: string; profiles: { name: string; stats: string }[] }) => x.profiles[Math.min(f.profile?.[x.name] ?? 0, x.profiles.length - 1)];
  const chips = (x: { name: string; profiles: { name: string; stats: string }[] }) => x.profiles.length > 1 && (
    <div className="wg-chips lab-wchips" role="group" aria-label={`${x.name} profile`}>
      {x.profiles.map((pr, i) => { const on = (f.profile?.[x.name] ?? 0) === i; return <button key={pr.name + i} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => put({ profile: { ...f.profile, [x.name]: i } })}>{on && <Icon name="check" size={16} />}{pr.name}</button>; })}
    </div>
  );
  const pct = (name: string, on: boolean) => { const v = share(name); return on && v !== undefined ? <b className="lab-wpct">{v.toFixed(1)}%</b> : null; };
  const ranged = ws.filter((x) => !x.melee);
  const melee = ws.filter((x) => x.melee);
  const title = (x: { name: string; models: number }) => `${x.name}${x.models > 1 ? ` x${x.models}` : ''}`;
  return (
    <section className="lab-edit">
      <div className="lab-wtotal">{w.row ? <><b>{w.row.avgPct.toFixed(1)}%</b> of the target's wounds from this unit{w.done ? '' : ' (still counting)'}</> : 'Add this unit to the attackers (tap +) to see its %.'}</div>
      <ChoiceRow kind="box" title="Only supports, does not attack" sub="Stays on the table for its Auras and abilities (a Psyker next to Sekhetar Robots)" on={!!f.support} onClick={() => put({ support: !f.support })} />
      {!f.support && w.mode !== 'charge' && ranged.length > 0 && (
        <>
          <h3 className="tt2-h3">Shooting: weapons that fire</h3>
          {ranged.map((x) => {
            const on = !off.includes(x.name);
            return (
              <div key={x.name}>
                <ChoiceRow kind="box" title={title(x)} sub={chosen(x)?.stats} on={on} onClick={() => put({ off: on ? [...off, x.name] : off.filter((n) => n !== x.name) })} extra={pct(x.name, on)} />
                {on && chips(x)}
              </div>
            );
          })}
          <div className="tt2-pillrow">
            <button className="tt2-pill" onClick={() => put({ off: [] })} disabled={!off.length}>All on</button>
            {ranged.length > 1 && <button className="tt2-pill" onClick={() => put({ off: ranged.map((x) => x.name) })} disabled={off.length === ranged.length}>All off</button>}
          </div>
        </>
      )}
      {!f.support && w.mode !== 'shoot' && melee.length > 0 && (
        <>
          <h3 className="tt2-h3">Fighting: melee weapon</h3>
          {melee.length > 1 && <ChoiceRow title="Best for the target" sub="What the game picks for each model" on={!f.melee} onClick={() => put({ melee: undefined })} />}
          {melee.map((x) => {
            const on = melee.length === 1 || f.melee === x.name;
            return (
              <div key={x.name}>
                <ChoiceRow title={title(x)} sub={chosen(x)?.stats} on={on && (melee.length === 1 || !!f.melee)} disabled={melee.length === 1} onClick={() => put({ melee: x.name })} extra={pct(x.name, true)} />
                {on && chips(x)}
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}

/** What to change for the test in one unit and whoever is joined to it: its weapons, and size, wargear, Enhancement. The roster itself is not touched. */
function UnitEditor({ list, faction, root, armyId, edits, onEdits, weapons, onClose }: { list: ArmyList; faction: FactionData; root: ArmyUnitEntry; armyId: string; edits: Record<string, Edit>; onEdits: (e: Record<string, Edit>) => void; weapons?: WeaponProps; onClose: () => void }) {
  const group = groupOf(list, root);
  const ruleNames = useMemo(() => [...faction.datasheets.map((d) => d.name), ...faction.detachments.flatMap((d) => [...d.stratagems.map((s) => s.name), ...d.enhancements.map((e) => e.name), ...d.rules.map((r) => r.name)]), ...faction.armyRules.map((r) => r.name)], [faction]);
  /** change one entry: wargear is re-checked for the new size and its points worked out again, as the army builder does */
  const change = (e: ArmyUnitEntry, patch: Partial<ArmyUnitEntry>) => {
    const d = faction.datasheets.find((x) => x.name === e.datasheet);
    const merged = { ...e, ...patch };
    const untouched = patch.models !== undefined && JSON.stringify(e.wargear ?? []) === JSON.stringify(defaultWargear(d, { ...e, wargear: undefined }).wargear ?? []);
    const next = syncWargear(d, untouched ? defaultWargear(d, { ...merged, wargear: undefined }) : merged);
    const { models, pts, wargear, wargearPts, addons, enhancement, enhancementPts } = next;
    onEdits({ ...edits, [editKey(armyId, e.uid)]: { models, pts, wargear, wargearPts, addons, enhancement, enhancementPts } });
  };
  const reset = () => { const e = { ...edits }; for (const x of group) delete e[editKey(armyId, x.uid)]; onEdits(e); };
  return (
    <Sheet title={weapons ? root.datasheet : `Change ${root.datasheet}`} onClose={onClose}>
      {weapons && <WeaponPicker list={list} faction={faction} root={root} w={weapons} />}
      <p className="tt2-note">For this test only: the roster stays as it is.</p>
      <details className="lab-det" open={!weapons}><summary>Change size, wargear or Enhancement</summary>
      {group.map((e) => {
        const sheet = faction.datasheets.find((d) => d.name === e.datasheet);
        if (!sheet) return null;
        const sizes = pointsOptions(sheet);
        const enh = enhancementOptions(list, faction, e);
        const wg = wargearSummary(sheet, e);
        return (
          <section key={e.uid} className="lab-edit">
            <h3 className="tt2-h3">{e.datasheet}</h3>
            {wg && <div className="tt2-note"><Icon name="wargear" size={14} /> {wg}</div>}
            {sizes.length > 1 && (
              <div className="wg-chips" role="group" aria-label="Unit size">
                {sizes.map((o) => <button key={o.models} type="button" className={e.models === o.models ? 'on' : ''} aria-pressed={e.models === o.models} onClick={() => change(e, { models: o.models, pts: o.pts })}>{e.models === o.models && <Icon name="check" size={16} />}{o.models} models</button>)}
              </div>
            )}
            <WargearEditor sheet={sheet} u={e} onChange={(patch) => change(e, patch)} />
            {(enh.length > 0 || e.enhancement) && (
              <div className="enh-list">
                <h3 className="tt2-h3">Enhancement</h3>
                {e.enhancement && <button type="button" className="tt2-pill" onClick={() => change(e, { enhancement: undefined, enhancementPts: undefined })}>No Enhancement</button>}
                {enh.map((o) => {
                  const on = e.enhancement === o.name;
                  const fit = enhancementFits(o.text, fitKeywords(sheet, list, faction, e.mark));
                  if (fit && !fit.ok && !on) return null;
                  return (
                    <button key={o.detachment + o.name} type="button" className={`enh-card ${on ? 'on' : ''}`} onClick={() => change(e, on ? { enhancement: undefined, enhancementPts: undefined } : { enhancement: o.name, enhancementPts: o.pts })}>
                      <span className="enh-head"><b>{o.name}</b><span>{on ? <><Icon name="check" size={15} /> Selected</> : `+${o.pts} pts`}</span></span>
                      {o.text && <span className="enh-text"><Em text={o.text} names={ruleNames} /></span>}
                      <span className="enh-foot">{o.detachment}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
      <button className="tt2-pill bad" onClick={reset} disabled={!group.some((x) => edits[editKey(armyId, x.uid)])}>Back to the roster</button>
      </details>
    </Sheet>
  );
}

function Result({ r, done, trials, tFaction, groupFaction, targetSheet, several }: { r: LabResult; done: number; trials: number; tFaction?: FactionData; groupFaction: Record<string, FactionData>; targetSheet: string; several: boolean }) {
  const max = Math.max(1, ...r.histogram);
  return (
    <section className="lab-result" aria-label="Result">
      <div className="lab-target"><UnitPic faction={tFaction} datasheet={targetSheet} owner={1} size={48} /><span><b>{r.targetName}</b><small>{plural(r.targetModels, 'model')} · {r.targetWounds} wounds</small></span></div>
      <div className="lab-head">
        <div className="lab-big"><b>{Math.round(r.avgPct)}%</b><small>of the wounds</small></div>
        <div className="lab-big"><b>{r.avgKilled.toFixed(1)}</b><small>of {r.targetModels} models killed</small></div>
        <div className="lab-big"><b>{Math.round(r.pWipe * 100)}%</b><small>wiped out</small></div>
      </div>
      {r.rounds.length > 1 && (
        <div className="lab-rounds-res" aria-label="Round by round">
          {r.rounds.map((x) => <div key={x.round}><span>After round {x.round + 1}</span><b>{Math.round(x.avgPct)}%</b><small>{x.avgKilled.toFixed(1)} of {r.targetModels} models</small></div>)}
        </div>
      )}
      <div className="lab-range">Most often {Math.round(r.p10Pct)}% to {Math.round(r.p90Pct)}% (8 trials in 10 land there; median {Math.round(r.medianPct)}%, {r.trials} trials)</div>
      <div className="lab-hist" role="img" aria-label="How often each amount of damage came up">
        {r.histogram.map((h, i) => <div key={i} className="lab-bar" title={`${i * 10}-${i * 10 + 10}%: ${h} trials`}><i style={{ height: `${(100 * h) / max}%` }} /><span>{i * 10}</span></div>)}
      </div>
      {r.perAttacker.map((a) => (
        <div key={`${a.round}|${a.army}|${a.name}`} className="lab-att">
          <div className="lab-row"><UnitPic faction={groupFaction[a.army]} datasheet={a.name} owner={0} size={30} /><span>{a.name}{a.copies > 1 ? ` x${a.copies}` : ''}{several ? <small className="lab-army"> {a.army}</small> : null}{r.rounds.length > 1 ? <small className="lab-army"> round {a.round + 1}</small> : null}</span><b>{a.avgPct.toFixed(1)}%</b><small>{a.avgKilled.toFixed(1)} models</small></div>
          {a.weapons.length > 1 && [...a.weapons].sort((x, y) => y.avgPct - x.avgPct).map((w) => (
            <div key={w.name} className="lab-wrow"><span>{w.name}</span><b>{w.avgPct.toFixed(1)}%</b></div>
          ))}
        </div>
      ))}
      {r.notes.map((n) => <p key={n} className="tt2-note">{n}</p>)}
      {done < trials && <div className="lab-progress"><i style={{ width: `${(100 * done) / trials}%` }} /></div>}
    </section>
  );
}
