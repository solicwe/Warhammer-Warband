// Damage Lab: pick a unit of a roster as the target, pick any number of units of a roster to shoot and charge it, and read what they do
// to it: damage as a share of its wounds, models killed, the chance to wipe it, the spread and what each attacker added.
// The numbers come from the real attack sequence played a few hundred times (src/ai/damageLab.ts), so a roster's detachment, the
// Enhancements, abilities, re-rolls and stratagems count as they do in a game.
import { useEffect, useMemo, useState } from 'react';
import { groupOf, groupRoot } from '../engine/armyGroups';
import { labState, playTrial, summarize, type LabInput, type LabMode, type LabResult } from '../ai/damageLab';
import type { ArmyList, ArmyUnitEntry, FactionData } from '../engine/types';
import { KEYS, readJSON, writeJSON } from '../services/storage';
import { useFactions } from './data';
import { Icon } from './Icon';
import { Portrait, tokenKind } from './Tokens';
import type { Army } from './library';
import { ChoiceRow, Group, Segmented } from './rows';

interface Props { armies: Army[]; onBack: () => void }

interface Prefs {
  targetArmy: string; targetUid: string; attackArmy: string; picks: Record<string, number>;
  mode: LabMode; distance: number; cover: boolean; stationary: boolean; stratagems: boolean; detachment: string; targetDetachment: string; precise: boolean;
}
const DISTANCES = [6, 12, 18, 24, 36];

const roots = (l: ArmyList) => l.units.filter((u) => groupRoot(l, u) === u);
const label = (l: ArmyList, root: ArmyUnitEntry) => {
  const g = groupOf(l, root);
  return g.length > 1 ? `${root.datasheet} + ${g.slice(1).map((x) => x.datasheet).join(' + ')}` : root.datasheet;
};
const models = (l: ArmyList, root: ArmyUnitEntry) => groupOf(l, root).reduce((a, x) => a + (x.models || 1), 0);
const points = (l: ArmyList, root: ArmyUnitEntry) => groupOf(l, root).reduce((a, x) => a + (x.pts || 0) + (x.enhancementPts || 0), 0);

/** The unit's picture (the same one the army builder and the board use; a drawn token while it has none). */
function UnitPic({ faction, datasheet, owner, size = 40 }: { faction?: FactionData; datasheet: string; owner: 0 | 1; size?: number }) {
  const sheet = faction?.datasheets.find((d) => d.name === datasheet);
  return <Portrait kind={tokenKind(sheet?.keywords ?? [], sheet?.factionKeywords ?? [])} owner={owner} character={!!sheet?.keywords.includes('CHARACTER')} size={size} datasheet={datasheet} fallback={datasheet} />;
}

function loadPrefs(armies: Army[]): Prefs {
  const first = armies[0]?.id ?? '';
  const base: Prefs = { targetArmy: first, targetUid: '', attackArmy: armies[1]?.id ?? first, picks: {}, mode: 'shoot', distance: 12, cover: false, stationary: true, stratagems: false, detachment: '', targetDetachment: '', precise: false };
  const v = readJSON<Partial<Prefs>>(KEYS.lab);
  if (!v) return base;
  const has = (id?: string) => !!id && armies.some((a) => a.id === id);
  return { ...base, ...v, targetArmy: has(v.targetArmy) ? v.targetArmy! : base.targetArmy, attackArmy: has(v.attackArmy) ? v.attackArmy! : base.attackArmy, picks: v.picks ?? {} };
}

export function DamageLab({ armies, onBack }: Props) {
  const [p, setP] = useState<Prefs>(() => loadPrefs(armies));
  const set = (patch: Partial<Prefs>) => setP((x) => ({ ...x, ...patch }));
  useEffect(() => { writeJSON(KEYS.lab, p); }, [p]);

  const tArmy = armies.find((a) => a.id === p.targetArmy);
  const aArmy = armies.find((a) => a.id === p.attackArmy);
  const facs = useFactions([tArmy?.factionId ?? '', aArmy?.factionId ?? '']);
  const tFaction = tArmy ? facs[tArmy.factionId] : undefined;
  const aFaction = aArmy ? facs[aArmy.factionId] : undefined;

  const tRoots = useMemo(() => (tArmy ? roots(tArmy) : []), [tArmy]);
  const aRoots = useMemo(() => (aArmy ? roots(aArmy) : []), [aArmy]);
  const targetUid = tRoots.some((u) => u.uid === p.targetUid) ? p.targetUid : tRoots[0]?.uid ?? '';
  const picks = useMemo(() => aRoots.filter((u) => (p.picks[u.uid] ?? 0) > 0).map((u) => ({ uid: u.uid, copies: p.picks[u.uid] })), [aRoots, p.picks]);
  const trials = p.precise ? 400 : 100;

  const [result, setResult] = useState<LabResult | null>(null);
  const [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // the same inputs always run the same trials; a change starts again after a short pause
  const withDet = (l: ArmyList, det: string, f: { detachments: { name: string }[] }): ArmyList => (det && f.detachments.some((d) => d.name === det) ? { ...l, detachments: [det] } : l);
  const key = JSON.stringify([tArmy?.updatedAt, aArmy?.updatedAt, tArmy?.id, aArmy?.id, targetUid, picks, p.mode, p.distance, p.cover, p.stationary, p.stratagems, p.detachment, p.targetDetachment, trials, !!tFaction, !!aFaction]);
  useEffect(() => {
    if (!tArmy || !aArmy || !tFaction || !aFaction || !targetUid || !picks.length) { setResult(null); setDone(0); setError(null); return; }
    let live = true;
    const start = window.setTimeout(() => {
      try {
        const input: LabInput = {
          attackers: { list: withDet(aArmy, p.detachment, aFaction), faction: aFaction, picks },
          target: { list: withDet(tArmy, p.targetDetachment, tFaction), faction: tFaction, uid: targetUid },
          mode: p.mode, distance: p.distance, cover: p.cover, stationary: p.stationary, stratagems: p.stratagems, trials,
        };
        const base = labState(input);
        const runs: ReturnType<typeof playTrial>[] = [];
        setError(null);
        const step = () => {
          if (!live) return;
          const t0 = performance.now();
          while (runs.length < trials && performance.now() - t0 < 40) runs.push(playTrial(base.s, base.attackers, base.targetId, input.mode, runs.length + 1));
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

  const setCopies = (uid: string, d: number) => set({ picks: { ...p.picks, [uid]: Math.max(0, Math.min(9, (p.picks[uid] ?? 0) + d)) } });
  const targetRoot = tRoots.find((u) => u.uid === targetUid);

  if (!armies.length) {
    return (
      <div className="app tt2">
        <header className="tt2-bar"><button className="icon-btn" onClick={onBack} aria-label="Back"><Icon name="back" size={20} /></button><div className="tt2-bar-title">Damage Lab</div></header>
        <main className="tt2-main"><p className="tt2-note">Make an army first (Home, Create new roster). The Damage Lab takes its units from your rosters.</p></main>
      </div>
    );
  }

  return (
    <div className="app tt2 lab">
      <header className="tt2-bar">
        <button className="icon-btn" onClick={onBack} aria-label="Back"><Icon name="back" size={20} /></button>
        <div className="tt2-bar-title">Damage Lab</div>
        {result && <div className="lab-bar-pct">{Math.round(result.avgPct)}%</div>}
      </header>
      <main className="tt2-main">
        {result ? <Result r={result} done={done} trials={trials} tFaction={tFaction} aFaction={aFaction} targetSheet={targetRoot?.datasheet ?? ''} /> : <p className="tt2-note">{error ?? (picks.length ? 'Loading...' : 'Pick the units that shoot at the target (tap + on a unit below).')}</p>}

        <Group label="Target" right={targetRoot ? `${models(tArmy!, targetRoot)} model${models(tArmy!, targetRoot) === 1 ? '' : 's'}` : ''}>
          <label className="tt2-field"><span>Army</span>
            <select value={p.targetArmy} onChange={(e) => set({ targetArmy: e.target.value, targetUid: '', targetDetachment: '' })}>
              {armies.map((a) => <option key={a.id} value={a.id}>{a.name || 'Army'}</option>)}
            </select>
          </label>
          {tFaction && tFaction.detachments.length > 0 && (
            <label className="tt2-field"><span>Detachment</span>
              <select value={p.targetDetachment || tArmy?.detachments[0] || ''} onChange={(e) => set({ targetDetachment: e.target.value })}>
                {tFaction.detachments.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
              </select>
            </label>
          )}
          {tArmy && tRoots.map((u) => (
            <ChoiceRow key={u.uid} lead={<UnitPic faction={tFaction} datasheet={u.datasheet} owner={1} />} title={label(tArmy, u)} sub={`${models(tArmy, u)} model${models(tArmy, u) === 1 ? '' : 's'} · ${points(tArmy, u)} pts`} on={u.uid === targetUid} onClick={() => set({ targetUid: u.uid })} />
          ))}
        </Group>

        <Group label="Attackers" right={picks.length ? `${picks.reduce((a, x) => a + x.copies, 0)} units` : ''}>
          <label className="tt2-field"><span>Army</span>
            <select value={p.attackArmy} onChange={(e) => set({ attackArmy: e.target.value, picks: {}, detachment: '' })}>
              {armies.map((a) => <option key={a.id} value={a.id}>{a.name || 'Army'}</option>)}
            </select>
          </label>
          {aFaction && aFaction.detachments.length > 0 && (
            <label className="tt2-field"><span>Detachment</span>
              <select value={p.detachment || aArmy?.detachments[0] || ''} onChange={(e) => set({ detachment: e.target.value })}>
                {aFaction.detachments.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
              </select>
            </label>
          )}
          {aArmy && aRoots.map((u) => (
            <div key={u.uid} className={`tt2-srow ${(p.picks[u.uid] ?? 0) > 0 ? 'on' : ''}`}>
              <span className="tt2-srow-lead"><UnitPic faction={aFaction} datasheet={u.datasheet} owner={0} /></span>
              <div className="tt2-srow-text"><span>{label(aArmy, u)}</span><small>{models(aArmy, u)} model{models(aArmy, u) === 1 ? '' : 's'} · {points(aArmy, u)} pts</small></div>
              <div className="tt2-count">
                <button onClick={() => setCopies(u.uid, -1)} disabled={!p.picks[u.uid]} aria-label="One less"><Icon name="minus" size={20} /></button>
                <b>{p.picks[u.uid] ?? 0}</b>
                <button onClick={() => setCopies(u.uid, 1)} aria-label="One more"><Icon name="plus" size={20} /></button>
              </div>
            </div>
          ))}
          {aArmy && <div className="tt2-pillrow">
            <button className="tt2-pill" onClick={() => set({ picks: Object.fromEntries(aRoots.map((u) => [u.uid, 1])) })}>Every unit once</button>
            <button className="tt2-pill bad" onClick={() => set({ picks: {} })} disabled={!picks.length}>Clear</button>
          </div>}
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
      </main>
    </div>
  );
}

function Result({ r, done, trials, tFaction, aFaction, targetSheet }: { r: LabResult; done: number; trials: number; tFaction?: FactionData; aFaction?: FactionData; targetSheet: string }) {
  const max = Math.max(1, ...r.histogram);
  return (
    <section className="lab-result" aria-label="Result">
      <div className="lab-target"><UnitPic faction={tFaction} datasheet={targetSheet} owner={1} size={48} /><span><b>{r.targetName}</b><small>{r.targetModels} model{r.targetModels === 1 ? '' : 's'} · {r.targetWounds} wounds</small></span></div>
      <div className="lab-head">
        <div className="lab-big"><b>{Math.round(r.avgPct)}%</b><small>of {r.targetName}'s wounds</small></div>
        <div className="lab-big"><b>{r.avgKilled.toFixed(1)}</b><small>of {r.targetModels} models killed</small></div>
        <div className="lab-big"><b>{Math.round(r.pWipe * 100)}%</b><small>wiped out</small></div>
      </div>
      <div className="lab-range">Most often {Math.round(r.p10Pct)}% to {Math.round(r.p90Pct)}% (8 trials in 10 land there; median {Math.round(r.medianPct)}%, {r.trials} trials)</div>
      <div className="lab-hist" role="img" aria-label="How often each amount of damage came up">
        {r.histogram.map((h, i) => <div key={i} className="lab-bar" title={`${i * 10}-${i * 10 + 10}%: ${h} trials`}><i style={{ height: `${(100 * h) / max}%` }} /><span>{i * 10}</span></div>)}
      </div>
      {r.perAttacker.map((a) => (
        <div key={a.name} className="lab-row"><UnitPic faction={aFaction} datasheet={a.name} owner={0} size={30} /><span>{a.name}{a.copies > 1 ? ` ×${a.copies}` : ''}</span><b>{a.avgPct.toFixed(1)}%</b><small>{a.avgKilled.toFixed(1)} models</small></div>
      ))}
      {r.notes.map((n) => <p key={n} className="tt2-note">{n}</p>)}
      {done < trials && <div className="lab-progress"><i style={{ width: `${(100 * done) / trials}%` }} /></div>}
    </section>
  );
}

