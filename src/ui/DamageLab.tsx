// Damage Lab: tick any number of units from any rosters to shoot and charge, pick a unit of a roster as the target, and read what they do
// to it: damage as a share of its wounds, models killed, the chance to wipe it, the spread and what each attacker added, weapon by weapon.
// A roster is used as it is built (its detachments, size, wargear, Enhancements): the wargear cannot be changed here. Its detachments can be changed
// for the test (one or several); an attacker's ranged weapons are ticked on or off or set to another profile (to see what a part of the shooting is
// worth), and a unit can be given another Enhancement for the test without touching the roster. The numbers come from the real attack sequence played a few hundred times (src/ai/damageLab.ts), so the detachments, Enhancements,
// abilities, Auras, re-rolls and stratagems count as they do in a game.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { effectsFor, withRuleCache } from '../rules-engine/effects';
import { fxTags } from './battle/shared';
import { unitById } from '../engine/state';
import { enhancementFits, enhancementOptions, fitKeywords, listPoints } from '../engine/army';
import { groupOf, groupRoot } from '../engine/armyGroups';
import { labBase, playTrial, summarize, unitWeapons, type LabAttackerResult, type LabAbility, type LabStratagem, type LabFire, type LabGroup, type LabInput, type LabMode, type LabResult, type LabRuleInfo, type LabRules } from '../ai/damageLab';
import type { ArmyList, ArmyUnitEntry, BuffKind, FactionData, GameState } from '../engine/types';
import { KEYS, readJSON, writeJSON } from '../services/storage';
import { useFactions } from './data';
import { Emblem } from './ArmyBuilder';
import { Em } from './Em';
import { Icon } from './Icon';
import type { Army } from './library';
import { ChoiceRow, Group, Segmented, Sheet } from './rows';
import { Portrait, tokenKind } from './Tokens';

interface Props { armies: Army[]; onBack: () => void }

/** the parts of a roster entry the lab may change for a test: only the Enhancement (the wargear stays as the roster has it) */
type Edit = Partial<Pick<ArmyUnitEntry, 'enhancement' | 'enhancementPts'>>;
interface Prefs {
  targetArmy: string; targetUid: string;
  /** the roster whose units are listed under Attackers */
  army: string;
  /** the units that attack, by roster id then unit uid: ticked units of any number of rosters at once */
  picks: Record<string, Record<string, true>>;
  /** changes for the test, by `armyId:uid` */
  edits: Record<string, Edit>;
  /** the detachments of a roster for the test, by roster id; none stored = the roster's own */
  /** which weapons fire and how, by `armyId:uid` */
  fire: Record<string, LabFire>;
  /** what is picked in the army rules of a roster (Rituals, doctrines ...), by roster id; not set = the bot decides */
  rules: Record<string, LabRules>;
  mode: LabMode; distance: number; cover: boolean; stationary: boolean; stratagems: boolean; /** Command Re-rolls (undefined in old saves: as `stratagems`) */ rerolls?: boolean; extras: { attack: BuffKind[]; defend: BuffKind[] };
}
const DISTANCES = [6, 12, 18, 24, 36];

const roots = (l: ArmyList) => l.units.filter((u) => groupRoot(l, u) === u);
const label = (l: ArmyList, root: ArmyUnitEntry) => {
  const g = groupOf(l, root);
  return g.length > 1 ? `${root.datasheet} + ${g.slice(1).map((x) => x.datasheet).join(' + ')}` : root.datasheet;
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const models = (l: ArmyList, root: ArmyUnitEntry) => groupOf(l, root).reduce((a, x) => a + (x.models || 1), 0);
const points = (l: ArmyList, root: ArmyUnitEntry) => groupOf(l, root).reduce((a, x) => a + (x.pts || 0) + (x.wargearPts || 0) + (x.enhancementPts || 0), 0);
const editKey = (armyId: string, uid: string) => `${armyId}:${uid}`;
/** What a unit has on it as the test starts (detachment rules, auras, Enhancements, ticked buffs), as short tags like the battle board shows. */
function buffText(s: GameState, id: string): string {
  const tags = withRuleCache(() => effectsFor(s, unitById(s, id)).filter((a) => !a.e.if?.length).flatMap((a) => fxTags(a.e).map(([t]) => t)));
  const own = unitById(s, id).buffs.map((b) => b.kind);
  const all = [...new Set([...tags, ...own])];
  return all.length ? `Buffs: ${all.join(', ')}` : 'No buffs';
}

function loadPrefs(armies: Army[]): Prefs {
  const first = armies[0]?.id ?? '';
  const base: Prefs = { targetArmy: first, targetUid: '', army: armies[1]?.id ?? first, picks: {}, edits: {}, fire: {}, rules: {}, mode: 'shoot', distance: 12, cover: false, stationary: true, stratagems: false, extras: { attack: [], defend: [] } };
  const v = readJSON<Partial<Prefs> & { sides?: { army: string; picks: Record<string, number> }[] }>(KEYS.lab);
  if (!v) return base;
  const has = (id?: string) => !!id && armies.some((a) => a.id === id);
  // earlier versions kept a count per unit (and a list of attacker groups): a unit with a count is ticked
  const picks: Prefs['picks'] = {};
  const tick = (id: string, m: Record<string, number | true>) => { if (has(id)) for (const [uid, n] of Object.entries(m)) if (n) picks[id] = { ...picks[id], [uid]: true }; };
  for (const [id, m] of Object.entries(v.picks ?? {})) tick(id, m);
  for (const s of v.sides ?? []) tick(s.army, s.picks);
  return { ...base, ...v, targetArmy: has(v.targetArmy) ? v.targetArmy! : base.targetArmy, army: has(v.army) ? v.army! : has(v.sides?.[0]?.army) ? v.sides![0].army : base.army, picks, edits: Object.fromEntries(Object.entries(v.edits ?? {}).filter(([, e]) => e && 'enhancement' in e).map(([k, e]) => [k, { enhancement: e.enhancement, enhancementPts: e.enhancementPts }])), fire: v.fire ?? {}, rules: Object.fromEntries(Object.entries(v.rules ?? {}).filter(([id]) => has(id)).map(([id, r]) => [id, { off: r.off, picks: r.picks, rituals: r.rituals, full: r.full }])) };
}

/** The unit's picture (the same one the army builder and the board use; a drawn token while it has none). */
/** The unit's picture with its Leaders' pictures overlapping it (owner, 7 Dec 2026). */
function UnitStack({ faction, list, root, owner, size = 40 }: { faction?: FactionData; list: ArmyList; root: ArmyUnitEntry; owner: 0 | 1; size?: number }) {
  const group = groupOf(list, root);
  const small = Math.round(size * 0.7);
  return (
    <span className="lab-stack" style={{ minWidth: size + small * 0.6 }}>
      <UnitPic faction={faction} datasheet={root.datasheet} owner={owner} size={size} />
      {group.slice(1).map((x, i) => <span key={x.uid} className="lab-stack-lead" style={{ left: size * 0.6 + i * small * 0.6 }}><UnitPic faction={faction} datasheet={x.datasheet} owner={owner} size={small} /></span>)}
    </span>
  );
}

/** The Enhancements a unit (and whoever leads it) carries, as a line. */
const enhOf = (l: ArmyList, root: ArmyUnitEntry) => groupOf(l, root).map((x) => x.enhancement).filter(Boolean).join(', ');

function UnitPic({ faction, datasheet: named, owner, size = 40 }: { faction?: FactionData; datasheet: string; owner: 0 | 1; size?: number }) {
  // the second half of a split unit is named "<datasheet> (2)": its picture is the datasheet's
  const datasheet = named.replace(/ \(2\)$/, '');
  const sheet = faction?.datasheets.find((d) => d.name === datasheet);
  return <Portrait kind={tokenKind(sheet?.keywords ?? [], sheet?.factionKeywords ?? [])} owner={owner} character={!!sheet?.keywords.includes('CHARACTER')} size={size} datasheet={datasheet} fallback={datasheet} />;
}

const ATTACK_EXTRAS: [BuffKind, string][] = [['hit+1', '+1 to hit'], ['wound+1', '+1 to wound'], ['ap+1', '+1 AP'], ['rerollHits1', 'Re-roll hit rolls of 1'], ['rerollHits', 'Re-roll hit rolls'], ['rerollWounds1', 'Re-roll wound rolls of 1'], ['rerollWounds', 'Re-roll wound rolls'], ['lethal', 'Lethal Hits'], ['sustained1', 'Sustained Hits 1'], ['devastating', 'Devastating Wounds'], ['ignoresCover', 'Ignores cover']];
const DEFEND_EXTRAS: [BuffKind, string][] = [['save+1', '+1 to saves'], ['fnp6', 'Feel No Pain 6+'], ['fnp5', 'Feel No Pain 5+'], ['fnp4', 'Feel No Pain 4+'], ['enemyHit-1', '-1 to be hit'], ['enemyWound-1', '-1 to be wounded'], ['enemyAp-1', '-1 AP against it'], ['damage-1', '-1 damage taken']];

export function DamageLab({ armies: all, onBack }: Props) {
  // a roster with no units can be neither attacker nor target, so it is not offered
  const armies = useMemo(() => all.filter((a) => a.units.length > 0), [all]);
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
  /** the name an army has in the result: unique even when two rosters are called the same */
  const tagOf = (a: Army) => {
    const same = armies.filter((x) => nameOf(x) === nameOf(a));
    if (same.length < 2) return nameOf(a);
    const byPts = same.filter((x) => ptsOf(x) === ptsOf(a));
    return `${nameOf(a)} (${ptsOf(a)} pts${byPts.length > 1 ? ` #${byPts.indexOf(a) + 1}` : ''})`;
  };

  /** the roster as it is played in the test: as built (its own detachments), with the changes made here */
  const prepared = (a: Army): ArmyList => ({ ...a, units: a.units.map((u) => ({ ...u, ...(p.edits[editKey(a.id, u.uid)] ?? {}) })) });
  const preparedTarget = useMemo(() => (tArmy ? prepared(tArmy) : null), [tArmy, p.edits, facs]); // eslint-disable-line react-hooks/exhaustive-deps

  const tRoots = useMemo(() => (tArmy ? roots(tArmy) : []), [tArmy]);
  const targetUid = tRoots.some((u) => u.uid === p.targetUid) ? p.targetUid : tRoots[0]?.uid ?? '';
  const trials = 100;

  const [result, setResult] = useState<LabResult | null>(null);
  const [done, setDone] = useState(0);
  const [sheet, setSheet] = useState<'attackers' | 'target' | 'rules' | 'extras' | 'strats' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** what the army rules of each roster in the test offer to pick and what the bot did with the rest, read when the test starts */
  const [ruleInfo, setRuleInfo] = useState<{ attackers: { id: string; name: string; info: LabRuleInfo }[]; target: LabRuleInfo | null; acts: Record<string, LabAbility[]>; strats: Record<string, LabStratagem[]>; buffs: Record<string, string> }>({ attackers: [], target: null, acts: {}, strats: {}, buffs: {} });

  const entries = armies.flatMap((a) => {
    const f = factionOf(a);
    const mine = p.picks[a.id] ?? {};
    if (!f) return [];
    const picks = roots(a).filter((u) => mine[u.uid] && !(a.id === p.targetArmy && u.uid === targetUid)).map((u) => ({ uid: u.uid, copies: 1 }));
    const fire = Object.fromEntries(picks.flatMap((x) => { const w = p.fire[editKey(a.id, x.uid)]; return w ? [[x.uid, w]] : []; }));
    return picks.length ? [{ id: a.id, g: { name: tagOf(a), list: prepared(a), faction: f, picks, fire, rules: p.rules[a.id] } as LabGroup }] : [];
  });
  const groups = entries.map((e) => e.g);
  const total = groups.reduce((n, g) => n + g.picks.length, 0);

  // the same inputs always run the same trials; a change starts again after a short pause
  const key = JSON.stringify([p.targetArmy, targetUid, p.picks, p.edits, p.fire, p.rules, p.mode, p.distance, p.cover, p.stationary, p.stratagems, p.rerolls, p.extras, trials, armies.map((a) => a.updatedAt), !!tFaction, groups.map((g) => g.name)]);
  useEffect(() => {
    if (!preparedTarget || !tFaction || !targetUid || !groups.length) { setResult(null); setDone(0); setError(null); setRuleInfo({ attackers: [], target: null, acts: {}, strats: {}, buffs: {} }); return; }
    let live = true;
    const start = window.setTimeout(() => {
      try {
        const input: LabInput = { groups, target: { list: preparedTarget, faction: tFaction, uid: targetUid, rules: p.rules[p.targetArmy] }, mode: p.mode, distance: p.distance, cover: p.cover, stationary: p.stationary, stratagems: false, rerolls: p.rerolls ?? p.stratagems, extras: p.extras, trials };
        const base = labBase(input);
        setRuleInfo({
          attackers: base.groups.map((g, i) => ({ id: entries[i].id, name: groups[i].name, info: g.rules })), target: base.targetRules,
          acts: Object.fromEntries(base.groups.flatMap((g, i) => g.attackers.filter((a) => a.copy === 1).map((a) => [editKey(entries[i].id, a.src), a.acts] as const))),
          strats: Object.fromEntries(base.groups.flatMap((g, i) => g.attackers.filter((a) => a.copy === 1).map((a) => [editKey(entries[i].id, a.src), a.stratagems] as const))),
          buffs: {
            ...Object.fromEntries(base.groups.flatMap((g, i) => g.attackers.filter((a) => a.copy === 1).map((a) => [editKey(entries[i].id, a.src), buffText(g.s, a.id)] as const))),
            '': base.groups[0] ? buffText(base.groups[0].s, base.targetId) : '',
          },
        });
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

  /** tick or untick a unit */
  const toggle = (armyId: string, uid: string) => setP((x) => {
    const mine = { ...x.picks[armyId] };
    if (mine[uid]) delete mine[uid]; else mine[uid] = true;
    return { ...x, picks: { ...x.picks, [armyId]: mine } };
  });
  const targetRoot = tRoots.find((u) => u.uid === targetUid);
  const edited = (armyId: string, root: ArmyUnitEntry, l: ArmyList) => groupOf(l, root).some((x) => p.edits[editKey(armyId, x.uid)]) || !!p.fire[editKey(armyId, root.uid)];
  const setFire = (armyId: string, uid: string, f: LabFire | undefined) => {
    const fire = { ...p.fire };
    if (f) fire[editKey(armyId, uid)] = f; else delete fire[editKey(armyId, uid)];
    set({ fire });
  };
  const setRules = (armyId: string, patch: Partial<LabRules>) => setP((x) => {
    const n: LabRules = { ...x.rules[armyId], ...patch };
    for (const k of Object.keys(n) as (keyof LabRules)[]) if (n[k] === undefined || n[k] === false || (k === 'picks' && !Object.keys(n.picks ?? {}).length)) delete n[k];
    const rules = { ...x.rules };
    if (Object.keys(n).length) rules[armyId] = n; else delete rules[armyId];
    return { ...x, rules };
  });
  /** Swap sides: the target becomes the only attacker, and the first unit that was attacking becomes the target. */
  const firstAttacker = armies.flatMap((a) => roots(a).filter((u) => (p.picks[a.id] ?? {})[u.uid] && !(a.id === p.targetArmy && u.uid === targetUid)).map((u) => ({ armyId: a.id, uid: u.uid }))).find(() => true);
  const swap = () => {
    if (!firstAttacker || !targetUid) return;
    set({ picks: { [p.targetArmy]: { [targetUid]: true } }, targetArmy: firstAttacker.armyId, targetUid: firstAttacker.uid, army: p.targetArmy });
  };
  const several = groups.length > 1;
  const aArmy = army(p.army);
  const aFaction = factionOf(aArmy);
  const aPrep = aArmy ? prepared(aArmy) : null;
  const countIn = (a: Army) => roots(a).filter((u) => (p.picks[a.id] ?? {})[u.uid] && !(a.id === p.targetArmy && u.uid === targetUid)).length;
  const ruleOn = Object.keys(p.rules).length > 0;
  /** each attacker's weapons, read once per roster (the row under its name lists the ones that fire) */
  const aWeapons = useMemo(() => (aArmy && aFaction ? Object.fromEntries(roots(aArmy).map((u) => [u.uid, unitWeapons(aArmy, aFaction, u.uid)])) : ({} as Record<string, ReturnType<typeof unitWeapons>>)), [aArmy, aFaction]);

  /** the stratagems each ticked attacker can play, and how many are ticked */
  const stratUnits = Object.entries(ruleInfo.strats).filter(([, v]) => v.length).map(([key, strats]) => {
    const [aid, ...r] = key.split(':');
    const a = army(aid);
    const root = a ? roots(a).find((u) => u.uid === r.join(':')) : undefined;
    return { key, strats, name: a && root ? label(prepared(a), root) : key };
  });
  const stratTicks = Object.values(p.fire).reduce((n, f) => n + (f.use ?? []).filter((k) => k.startsWith('st|')).length, 0);

  const header = (
    <header className="tt2-bar">
      <button className="icon-btn" onClick={onBack} aria-label="Back"><Icon name="back" size={20} /></button>
      <div className="tt2-bar-title">Damage Lab</div>
      {result && <div className="lab-bar-pct" aria-label={`${Math.round(result.avgPct)} percent of the target's wounds`}><b>{Math.round(result.avgPct)}%</b><small>of the wounds</small></div>}
    </header>
  );
  if (!armies.length) {
    return <div className="app tt2 tt lab">{header}<main className="tt2-main"><p className="tt2-note">Make an army first (Home, Create new roster). The Damage Lab takes its units from your rosters.</p></main></div>;
  }
  const subOf = (a: Army) => `${factionOf(a)?.name ?? a.factionId}, ${plural(a.units.length, 'unit')}, ${ptsOf(a)} pts`;
  /** the weapons that fire, as the row under an attacker's name shows them */
  const firing = (armyId: string, uid: string) => {
    const off = p.fire[editKey(armyId, uid)]?.off ?? [];
    return (aWeapons[uid] ?? []).filter((w) => (p.mode === 'shoot' ? !w.melee : p.mode === 'charge' ? w.melee : true) && !off.includes(w.name)).map((w) => w.name).join(', ');
  };
  // every unit ticked, from any roster (the summary showed only the roster on view, so picks from another roster looked lost)
  const allPicked = armies.flatMap((a) => { const pr = prepared(a), f = factionOf(a); return roots(a).filter((u) => (p.picks[a.id] ?? {})[u.uid] && !(a.id === p.targetArmy && u.uid === targetUid)).map((u) => ({ pr, f, u })); })
    .sort((x, y) => Number(y.pr.id === p.army) - Number(x.pr.id === p.army));
  const firstPicked = allPicked[0];
  const pickedNames = allPicked.map(({ pr, u }) => label(pr, u)).join(', ');
  const pickedPts = allPicked.reduce((n, { pr, u }) => n + points(pr, u), 0);
  const gearBtn = (armyId: string, uid: string, name: string) => <button type="button" className="lab-gear" onClick={() => setEditing({ armyId, uid })} aria-label={name}><Icon name="wargear" size={18} /></button>;

  return (
    <div className="app tt2 tt lab">
      {header}
      <main className="tt2-main">
        <Group label="Attackers" right={<ArmyPick label="Attacking army" armies={armies} tag={tagOf} sub={subOf} value={p.army} onPick={(id) => set({ army: id })} count={countIn} />}>
          {aArmy && aPrep && (
            <div className="tt2-srow">
              <button type="button" className="tt2-srow-main" aria-haspopup="dialog" aria-label={`Attackers: ${pickedNames || 'none chosen'}`} onClick={() => setSheet('attackers')}>
                <span className="tt2-srow-lead">{firstPicked ? <UnitStack faction={firstPicked.f} list={firstPicked.pr} root={firstPicked.u} owner={0} size={40} /> : <span className="lab-nopic" aria-hidden="true" />}</span>
                <span className="tt2-srow-text lab-allnames"><span>{pickedNames || 'Choose the attackers'}</span><small>{allPicked.length ? `${plural(allPicked.length, 'unit')}, ${pickedPts} pts` : 'Tap to tick the units that attack'}</small></span>
                <Icon name="next" size={18} />
              </button>
            </div>
          )}
        </Group>

        <div className="lab-swaprow"><button type="button" className="lab-swap" onClick={swap} disabled={!firstAttacker || !targetUid} aria-label="Swap sides: the target attacks" title="Swap sides: the target attacks"><Icon name="swap" size={18} /></button></div>
        <Group label="Target" right={<ArmyPick label="Target army" armies={armies} tag={tagOf} sub={subOf} value={p.targetArmy} onPick={(id) => set({ targetArmy: id, targetUid: '' })} />}>
          {preparedTarget && targetRoot && (
            <div className="tt2-srow">
              <button type="button" className="tt2-srow-main" aria-haspopup="dialog" aria-label={`Target unit: ${label(preparedTarget, targetRoot)}`} onClick={() => setSheet('target')}>
                <span className="tt2-srow-lead"><UnitPic faction={tFaction} datasheet={targetRoot.datasheet} owner={1} size={40} /></span>
                <span className="tt2-srow-text"><span>{label(preparedTarget, targetRoot)}</span><small>{plural(models(preparedTarget, targetRoot), 'model')}{p.mode === 'charge' ? ', charged' : `, ${p.distance}" away`}{edited(tArmy!.id, targetRoot, preparedTarget) ? ', changed' : ''}</small>{ruleInfo.buffs[''] ? <small className="tt2-note-line">{ruleInfo.buffs['']}</small> : null}</span>
                <Icon name="next" size={18} />
              </button>
            </div>
          )}
        </Group>
        {sheet === 'attackers' && aArmy && aPrep && <Sheet title="Attackers" onClose={() => setSheet(null)}>
          <div className="lab-units lab-units-all" role="group" aria-label="Attackers">
            {roots(aArmy).map((u) => {
              const fire = firing(aArmy.id, u.uid);
              return (
                <ChoiceRow key={u.uid} kind="box" lead={<UnitStack faction={aFaction} list={aPrep} root={u} owner={0} size={40} />} title={label(aPrep, u)}
                  sub={`${plural(models(aPrep, u), 'model')}${enhOf(aPrep, u) ? `, ${enhOf(aPrep, u)}` : ''}${fire ? `, ${fire}` : ''}${edited(aArmy.id, u, aPrep) ? ', changed' : ''}`}
                  note={ruleInfo.buffs[editKey(aArmy.id, u.uid)]}
                  on={!!(p.picks[aArmy.id] ?? {})[u.uid] && !(aArmy.id === p.targetArmy && u.uid === targetUid)} onClick={() => toggle(aArmy.id, u.uid)}
                  extra={gearBtn(aArmy.id, u.uid, `Weapons of ${u.datasheet}`)} />
              );
            })}
          </div>
        </Sheet>}
        {sheet === 'target' && preparedTarget && <Sheet title="Target unit" onClose={() => setSheet(null)}>
          <div className="lab-units lab-units-all" role="radiogroup" aria-label="Target unit">
            {tRoots.map((u) => (
              <ChoiceRow key={u.uid} lead={<UnitStack faction={tFaction} list={preparedTarget} root={u} owner={1} size={40} />} title={label(preparedTarget, u)}
                sub={`${plural(models(preparedTarget, u), 'model')}, ${points(preparedTarget, u)} pts${edited(tArmy!.id, u, preparedTarget) ? ', changed' : ''}`}
                on={u.uid === targetUid} onClick={() => { set({ targetUid: u.uid }); setSheet(null); }}
                extra={gearBtn(tArmy!.id, u.uid, `Change ${u.datasheet}`)} />
            ))}
          </div>
        </Sheet>}

        <Group label="How">
          <Segmented<LabMode> value={p.mode} onChange={(v) => set({ mode: v })} options={[{ v: 'shoot', label: 'Shoot' }, { v: 'charge', label: 'Charge' }, { v: 'both', label: 'Shoot + charge' }]} />
          {p.mode !== 'charge' && <Segmented<number> value={p.distance} onChange={(v) => set({ distance: v })} options={DISTANCES.map((d) => ({ v: d, label: `${d}"` }))} />}
          <div className="chip-picks lab-opts" role="group" aria-label="Options">
            {([['In cover', p.cover, () => set({ cover: !p.cover }), 'The target stands in cover'], ...(p.mode !== 'charge' ? [['Stand still', p.stationary, () => set({ stationary: !p.stationary }), 'Heavy weapons shoot at their best']] : []), ['Command Re-roll', p.rerolls ?? p.stratagems, () => set({ rerolls: !(p.rerolls ?? p.stratagems) }), 'Re-roll a failed roll for 1CP, as the bot would']] as [string, boolean, () => void, string][]).map(([n, on, fn, t]) => <button key={n} type="button" className={`chip-pick${on ? ' on' : ''}`} aria-pressed={on} title={t || n} onClick={fn}>{on && <Icon name="check" size={16} />}{n}</button>)}
            <button type="button" className={`chip-pick${stratTicks ? ' on' : ''}`} onClick={() => setSheet('strats')}>Detachment stratagems{stratTicks ? ` (${stratTicks})` : ''}</button>
            <button type="button" className={`chip-pick${ruleOn ? ' on' : ''}`} onClick={() => setSheet('rules')}>Rules</button>
            <button type="button" className={`chip-pick${p.extras.attack.length + p.extras.defend.length ? ' on' : ''}`} onClick={() => setSheet('extras')}>Extras</button>
          </div>
        </Group>
        {sheet === 'strats' && <Sheet title="Detachment stratagems" onClose={() => setSheet(null)}>
          <p className="tt2-note">Tick the stratagems to play. Each is used for that unit before it attacks and its Command points are paid.</p>
          {stratUnits.length === 0 && <p className="lab-empty">No attacker has a stratagem that adds damage here.</p>}
          {stratUnits.map((x) => (
            <Group key={x.key} label={x.name}>
              {x.strats.map((a) => {
                const use = p.fire[x.key]?.use ?? [];
                const on = use.includes(a.key);
                return <ChoiceRow key={a.key} kind="box" title={a.name} sub={[`${a.cp}CP`, a.label].filter(Boolean).join(', ')} note={(a.text.split(/EFFECT:\s*/i)[1] ?? a.text).trim()} on={on}
                  onClick={() => { const f = { ...(p.fire[x.key] ?? {}) }; f.use = on ? use.filter((k) => k !== a.key) : [...use, a.key]; if (!f.use.length) delete f.use; const [aid, ...rest] = x.key.split(':'); setFire(aid, rest.join(':'), Object.keys(f).length ? f : undefined); }} />;
              })}
            </Group>
          ))}
        </Sheet>}
        {sheet === 'rules' && <Sheet title="Rules" onClose={() => setSheet(null)}>
          <ArmyRules attackers={ruleInfo.attackers} target={ruleInfo.target} targetId={p.targetArmy} targetName={tArmy ? tagOf(tArmy) : ''} rules={p.rules} onRules={setRules} /></Sheet>}

        {sheet === 'extras' && <Sheet title="Extras" onClose={() => setSheet(null)}>
          <p className="tt2-note">Add an effect by hand, on top of the rules and stratagems above: it counts for every attacker (or the target) in every trial.</p>
          {([['attack', 'Attackers get', ATTACK_EXTRAS], ['defend', 'Target gets', DEFEND_EXTRAS]] as const).map(([side, label, list]) => (
            <Group key={side} label={label}>
              <div className="chip-picks lab-wchips" role="group" aria-label={label}>
                {list.map(([k, n]) => { const on = p.extras[side].includes(k); return <button key={k} type="button" className={`chip-pick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => set({ extras: { ...p.extras, [side]: on ? p.extras[side].filter((x) => x !== k) : [...p.extras[side], k] } })}>{on && <Icon name="check" size={16} />}{n}</button>; })}
              </div>
            </Group>
          ))}
          {(p.extras.attack.length > 0 || p.extras.defend.length > 0) && <button type="button" className="btn" onClick={() => set({ extras: { attack: [], defend: [] } })}>Clear extras</button>}
        </Sheet>}

        <Group label="Result" className="lab-result-col" right={result ? `${done} trials` : ''}>
          {result ? <Result r={result} done={done} trials={trials} unit={targetRoot?.datasheet ?? ''} groupFaction={Object.fromEntries(groups.map((g) => [g.name, g.faction]))} several={several} />
            : <p className="lab-empty">{error ?? (!total ? 'Tick the units that attack.' : !targetUid ? 'Choose the target unit.' : 'Working out the damage...')}</p>}
        </Group>
      </main>

      {editing && (() => {
        const a = army(editing.armyId); const f = factionOf(a);
        if (!a || !f) return null;
        const prep = prepared(a);
        const root = prep.units.find((u) => u.uid === editing.uid);
        if (!root) return null;
        const asTarget = a.id === p.targetArmy && root.uid === targetUid && !(p.picks[a.id]?.[root.uid]);
        const row = result?.perAttacker.find((x) => x.name === root.datasheet && x.army === tagOf(a));
        return <UnitEditor list={prep} faction={f} root={root} armyId={a.id} edits={p.edits} onEdits={(edits) => set({ edits })} weapons={asTarget ? undefined : { fire: p.fire[editKey(a.id, root.uid)], onFire: (x) => setFire(a.id, root.uid, x), mode: p.mode, row, done: done >= trials, acts: ruleInfo.acts[editKey(a.id, root.uid)] ?? [] }} onClose={() => setEditing(null)} />;
      })()}
    </div>
  );
}

/** The roster chosen, as one button; tapping it opens the list of rosters (with their emblems) to scroll through. */
function ArmyPick({ armies, tag, sub, value, onPick, count, label }: { armies: Army[]; tag: (a: Army) => string; sub: (a: Army) => string; value: string; onPick: (id: string) => void; count?: (a: Army) => number; label: string }) {
  const [open, setOpen] = useState(false);
  const cur = armies.find((a) => a.id === value) ?? armies[0];
  const total = count ? armies.reduce((n, a) => n + count(a), 0) : 0;
  return (
    <>
      <button type="button" className="lab-armylink" aria-haspopup="dialog" aria-label={`${label}: ${cur ? tag(cur) : ''}`} onClick={() => setOpen(true)}>
        <span>{cur ? tag(cur) : ''}</span>
        {count && total > (cur ? count(cur) : 0) ? <small>+{total - (cur ? count(cur) : 0)}</small> : null}
        <Icon name="down" size={16} />
      </button>
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)}>
          <div className="lab-armylist" role="radiogroup" aria-label={label}>
            {armies.map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={a.id === value} className={a.id === value ? 'on' : ''} onClick={() => { onPick(a.id); setOpen(false); }}>
                <Emblem factionId={a.factionId} sub={a.subfaction} />
                <span className="lab-armylist-text"><span>{tag(a)}</span><small>{sub(a)}</small></span>
                {count && count(a) > 0 ? <b>{count(a)}</b> : null}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** The army rules of the rosters in the test (every faction): the bot uses them as it does on automatic rules; what a player chooses can be set here. */
function ArmyRules({ attackers, target, targetId, targetName, rules, onRules }: { attackers: { id: string; name: string; info: LabRuleInfo }[]; target: LabRuleInfo | null; targetId: string; targetName: string; rules: Record<string, LabRules>; onRules: (armyId: string, patch: Partial<LabRules>) => void }) {
  const [reading, setReading] = useState<string | null>(null); // the option or Ritual last tapped: its rule text shows under its chips
  const rows = [...attackers.map((a) => ({ ...a, side: 'attack' as const })), ...(target ? [{ id: targetId, name: targetName, info: target, side: 'target' as const }] : [])]
    .filter((r, i, all) => all.findIndex((x) => x.id === r.id && x.side === r.side) === i)
    .filter((r) => r.info.choices.length || (r.side === 'attack' && (r.info.rituals.length || r.info.mark)));
  if (!rows.length) return null;
  return (
    <Group label="Army rules">
      {rows.map((r) => {
        const use = rules[r.id] ?? {};
        const picks = use.picks ?? {};
        const rituals = r.side === 'attack' ? r.info.rituals : [];
        return (
          <section key={r.id + r.side} className="lab-edit">
            <h3 className="tt2-h3">{r.name}{r.side === 'target' ? ' (target)' : ''}</h3>
            <ChoiceRow kind="box" title="Use the army rules" sub="Off: weapons and unit abilities only" on={!use.off} onClick={() => onRules(r.id, { off: !use.off })} />
            {!use.off && r.side === 'attack' && r.info.mark && <p className="tt2-note lab-opt-text"><b>{r.info.mark.name}:</b> {r.info.mark.text}</p>}
            {!use.off && r.info.choices.map((c) => {
              const mine = picks[c.rule] ?? [];
              const set = (ids: string[]) => { const n = { ...picks }; if (ids.length) n[c.rule] = ids; else delete n[c.rule]; onRules(r.id, { picks: n }); };
              return (
                <div key={c.rule}>
                  <div className="tt2-note">{c.label}{c.pick > 1 ? ` (pick ${c.pick})` : ''}</div>
                  <div className="chip-picks lab-wchips" role="group" aria-label={c.label}>
                    {c.options.map((o) => {
                      const on = mine.includes(o.id);
                      return <button key={o.id} type="button" className={`chip-pick${on ? ' on' : ''}`} aria-pressed={on} disabled={!!o.why && !on} title={o.why ?? o.text} onClick={() => { setReading(`${r.id}${r.side}|${c.rule}|${o.id}`); set(on ? mine.filter((x) => x !== o.id) : c.pick > 1 ? [...mine, o.id].slice(-c.pick) : [o.id]); }}>{on && <Icon name="check" size={16} />}{o.name}</button>;
                    })}
                  </div>
                  {c.options.filter((o) => reading === `${r.id}${r.side}|${c.rule}|${o.id}`).map((o) => <p key={o.id} className="tt2-note lab-opt-text"><b>{o.name}:</b> {o.text}{o.why ? ` (${o.why})` : ''}</p>)}
                </div>
              );
            })}
            {!use.off && rituals.length > 0 && (
              <div>
                <div className="tt2-note">Rituals, at the start of the Shooting phase (each Psyker casts one)</div>
                <div className="chip-picks lab-wchips" role="group" aria-label="Rituals">
                  {rituals.map((x) => {
                    const on = !!use.rituals?.includes(x.id);
                    return <button key={x.id} type="button" className={`chip-pick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => { setReading(`${r.id}${r.side}|ritual|${x.id}`); const next = on ? (use.rituals ?? []).filter((y) => y !== x.id) : [...(use.rituals ?? []), x.id]; onRules(r.id, next.length ? { rituals: next } : { rituals: undefined, full: undefined }); }}>{on && <Icon name="check" size={16} />}{x.name}</button>;
                  })}
                </div>
                {rituals.filter((x) => reading === `${r.id}${r.side}|ritual|${x.id}` && !use.rituals?.includes(x.id)).map((x) => <p key={x.id} className="tt2-note lab-opt-text"><b>{x.name}:</b> {x.text}</p>)}
                {use.rituals && <>
                  {use.rituals.map((id) => <p key={id} className="tt2-note lab-opt-text"><b>{rituals.find((x) => x.id === id)?.name}:</b> {rituals.find((x) => x.id === id)?.text}</p>)}
                  {use.rituals.length > 0 && <>
                    <Segmented<'normal' | 'full'> value={use.full ? 'full' : 'normal'} onChange={(v) => onRules(r.id, { full: v === 'full' })} options={[{ v: 'normal', label: 'Not full' }, { v: 'full', label: 'Full' }]} />
                    <p className="tt2-note">Not full: the normal effect. Full: the stronger one (the 10+ line). The Ritual always manifests, no dice.</p>
                  </>}
                </>}
              </div>
            )}
          </section>
        );
      })}
    </Group>
  );
}

interface WeaponProps { fire?: LabFire; onFire: (f: LabFire | undefined) => void; mode: LabMode; row?: LabAttackerResult; done: boolean; acts: LabAbility[] }

/** The weapons of one attacker: which fire, which profile, which melee weapon, and what each takes off the target (it updates as the choice changes). */
function WeaponPicker({ list, faction, root, w }: { list: ArmyList; faction: FactionData; root: ArmyUnitEntry; w: WeaponProps }) {
  const ws = useMemo(() => unitWeapons(list, faction, root.uid), [list, faction, root.uid]);
  const f = w.fire ?? {};
  const off = f.off ?? [];
  const put = (patch: Partial<LabFire>) => {
    const n = { ...f, ...patch };
    if (n.profile) { n.profile = Object.fromEntries(Object.entries(n.profile).filter(([, v]) => v > 0)); if (!Object.keys(n.profile).length) delete n.profile; }
    if (!n.off?.length) delete n.off;
    if (!n.pistols) delete n.pistols;
    if (!n.melee) delete n.melee;
    if (!n.support) delete n.support;
    if (!n.use?.length) delete n.use;
    w.onFire(n.off || n.pistols || n.melee || n.profile || n.support || n.use ? n : undefined);
  };
  const share = (name: string) => (w.row ? w.row.weapons.filter((x) => x.name === name || x.name.startsWith(`${name} (`)).reduce((a, x) => a + x.avgPct, 0) : undefined);
  const chosen = (x: { name: string; profiles: { name: string; stats: string }[] }) => x.profiles[Math.min(f.profile?.[x.name] ?? 0, x.profiles.length - 1)];
  const chips = (x: { name: string; profiles: { name: string; stats: string }[] }) => x.profiles.length > 1 && (
    <div className="chip-picks lab-wchips" role="group" aria-label={`${x.name} profile`}>
      {x.profiles.map((pr, i) => { const on = (f.profile?.[x.name] ?? 0) === i; return <button key={pr.name + i} type="button" className={`chip-pick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => put({ profile: { ...f.profile, [x.name]: i } })}>{on && <Icon name="check" size={16} />}{pr.name}</button>; })}
    </div>
  );
  /** the share of the target's wounds, in a slot that is always there so the row does not move when a weapon is switched on */
  const pct = (name: string, on: boolean) => { const v = share(name); return <b className={`lab-wpct${on && v !== undefined ? '' : ' off'}`}>{on && v !== undefined ? `${v.toFixed(1)}%` : '-'}</b>; };
  const use = f.use ?? [];
  const [reading, setReading] = useState<string | null>(null);
  const once = (l?: string) => (l ? `Once per ${l}` : '');
  const acts = w.acts.filter((a) => !(w.mode === 'shoot' && a.fight));
  const allRanged = ws.filter((x) => !x.melee);
  // a model fires its pistols or its other guns, never both (24.07), except a Monster or Vehicle: the owner picks which (7 Dec 2026)
  const split = allRanged.some((x) => x.pistol && !x.mv) && allRanged.some((x) => !x.pistol && !x.mv);
  const ranged = split ? allRanged.filter((x) => x.mv || x.pistol === !!f.pistols) : allRanged;
  const allOn = ranged.every((x) => !off.includes(x.name));
  const allOff = ranged.every((x) => off.includes(x.name));
  const melee = ws.filter((x) => x.melee);
  const title = (x: { name: string; models: number }) => `${x.name}${x.models > 1 ? ` x${x.models}` : ''}`;
  return (
    <section className="lab-edit">
      <div className="lab-wtotal">{w.row ? <><b>{w.row.avgPct.toFixed(1)}%</b> of the target's wounds from this unit{w.done ? '' : ' (still counting)'}</> : 'Choose this unit as an attacker to see its percentages.'}</div>
      <ChoiceRow kind="box" title="Only supports, does not attack" sub="Stays on the table for its Auras, abilities and Rituals (a Psyker next to Sekhetar Robots)" on={!!f.support} onClick={() => put({ support: !f.support })} />
      {!f.support && w.mode !== 'charge' && ranged.length > 0 && (
        <>
          <h3 className="tt2-h3 lab-wh"><span>Shooting: weapons that fire</span><small>% of target's wounds</small></h3>
          {split && (
            <div className="chip-picks" role="group" aria-label="Which guns fire">
              {([['Other guns', false], ['Pistols', true]] as const).map(([n, v]) => { const on = !!f.pistols === v; return <button key={n} type="button" className={`chip-pick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => put({ pistols: v })}>{on && <Icon name="check" size={16} />}{n}</button>; })}
            </div>
          )}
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
            {/* both stay on screen; the one that matches the present state is faded (owner, 7 Dec 2026) */}
            <button className={`tt2-pill lab-fade${allOn ? ' dim' : ''}`} onClick={() => put({ off: off.filter((n) => !ranged.some((x) => x.name === n)) })} aria-disabled={allOn}>All on</button>
            {ranged.length > 1 && <button className={`tt2-pill lab-fade${allOff ? ' dim' : ''}`} onClick={() => put({ off: [...new Set([...off, ...ranged.map((x) => x.name)])] })} aria-disabled={allOff}>All off</button>}
          </div>
        </>
      )}
      {!f.support && w.mode !== 'shoot' && melee.length > 0 && (
        <>
          <h3 className="tt2-h3 lab-wh"><span>Fighting: melee weapon</span><small>% of target's wounds</small></h3>
          {melee.length > 1 && <ChoiceRow title="Best for the target" sub="What the game picks for each model" on={!f.melee} onClick={() => put({ melee: undefined })} extra={<span className="lab-wpct" aria-hidden="true" />} />}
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
      {acts.length > 0 && (
        <>
          <h3 className="tt2-h3">Abilities</h3>
          <p className="tt2-note">Only the abilities ticked here are used in the test.</p>
          {acts.map((a) => (
            <Fragment key={a.key}>
              {/* the > reads the whole ability; the row itself still ticks it (owner, 7 Dec 2026) */}
              <ChoiceRow kind="box" title={a.name} sub={[a.label, once(a.limit), a.why].filter(Boolean).join(', ')}
                on={use.includes(a.key)} onClick={() => put({ use: use.includes(a.key) ? use.filter((k) => k !== a.key) : [...use, a.key] })}
                extra={a.text ? <button type="button" className={`lab-more${reading === a.key ? ' open' : ''}`} aria-expanded={reading === a.key} aria-label={`Read ${a.name}`} onClick={() => setReading(reading === a.key ? null : a.key)}><Icon name="next" size={18} /></button> : undefined} />
              {reading === a.key && a.text && <p className="lab-act-text"><Em text={a.text} /></p>}
            </Fragment>
          ))}
        </>
      )}
    </section>
  );
}

/** One unit: which weapons fire (attackers) and, for the test only, another Enhancement. Size and wargear stay as the roster has them. */
function UnitEditor({ list, faction, root, armyId, edits, onEdits, weapons, onClose }: { list: ArmyList; faction: FactionData; root: ArmyUnitEntry; armyId: string; edits: Record<string, Edit>; onEdits: (e: Record<string, Edit>) => void; weapons?: WeaponProps; onClose: () => void }) {
  const group = groupOf(list, root);
  const ruleNames = useMemo(() => [...faction.datasheets.map((d) => d.name), ...faction.detachments.flatMap((d) => [...d.stratagems.map((s) => s.name), ...d.enhancements.map((e) => e.name), ...d.rules.map((r) => r.name)]), ...faction.armyRules.map((r) => r.name)], [faction]);
  const change = (e: ArmyUnitEntry, enhancement?: string, enhancementPts?: number) => onEdits({ ...edits, [editKey(armyId, e.uid)]: { enhancement, enhancementPts } });
  const reset = () => { const e = { ...edits }; for (const x of group) delete e[editKey(armyId, x.uid)]; onEdits(e); };
  const enhancements = group.map((e) => {
    const sheet = faction.datasheets.find((d) => d.name === e.datasheet);
    const enh = sheet ? enhancementOptions(list, faction, e) : [];
    return sheet && (enh.length > 0 || e.enhancement) ? { e, sheet, enh } : null;
  }).filter((x) => x !== null);
  return (
    <Sheet title={root.datasheet} onClose={onClose}>
      {weapons && <WeaponPicker list={list} faction={faction} root={root} w={weapons} />}
      {/* the target never attacks itself, so it has no weapons to pick: say so (an empty sheet looked broken, owner 7 Dec 2026) */}
      {!weapons && <p className="tt2-note">This unit is the target, so it does not attack. Choose another target to pick its weapons{enhancements.length ? '; an Enhancement still counts for its defence' : ''}.</p>}
      {enhancements.length > 0 && (
        <details className="lab-det" open={!weapons}><summary>Enhancement for this test</summary>
          {enhancements.map(({ e, sheet, enh }) => (
            <section key={e.uid} className="lab-edit">
              <h3 className="tt2-h3">{e.datasheet}</h3>
              {e.enhancement && <button type="button" className="tt2-pill" onClick={() => change(e)}>No Enhancement</button>}
              <div className="enh-list">
                {enh.map((o) => {
                  const on = e.enhancement === o.name;
                  const fit = enhancementFits(o.text, fitKeywords(sheet, list, faction, e.mark));
                  if (fit && !fit.ok && !on) return null;
                  return (
                    <button key={o.detachment + o.name} type="button" className={`enh-card ${on ? 'on' : ''}`} onClick={() => (on ? change(e) : change(e, o.name, o.pts))}>
                      <span className="enh-head"><b>{o.name}</b><span>{on ? <><Icon name="check" size={15} /> Selected</> : `+${o.pts} pts`}</span></span>
                      {o.text && <span className="enh-text"><Em text={o.text} names={ruleNames} /></span>}
                      <span className="enh-foot">{o.detachment}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
          <p className="tt2-note">For this test only: the roster stays as it is.</p>
          <button className="tt2-pill bad" onClick={reset} disabled={!group.some((x) => edits[editKey(armyId, x.uid)])}>Back to the roster</button>
        </details>
      )}
    </Sheet>
  );
}

function Result({ r, done, trials, unit, groupFaction, several }: { r: LabResult; done: number; trials: number; unit: string; groupFaction: Record<string, FactionData>; several: boolean }) {
  const sum = r.perAttacker.reduce((n, x) => n + x.avgPct, 0);
  const pct = (v: number) => `${v >= 10 ? Math.round(v) : v.toFixed(1)}%`;
  return (
    <section className="lab-result" aria-label="Result">
      <div className="lab-sum">
        <b>{Math.round(r.avgPct)}%</b>
        <span>of the target's wounds</span>
        <small>{(r.avgPct * r.targetWounds / 100).toFixed(1)} of {r.targetWounds} wounds of damage on average ({r.avgKilled.toFixed(1)} of {r.targetModels} {unit} killed), most often {Math.round(r.p10Pct)}% to {Math.round(r.p90Pct)}%{r.pWipe > 0 ? `, wiped out in ${Math.round(r.pWipe * 100)}%` : ''}. Dice luck over {r.trials} trials: about ±{Math.max(1, Math.round(r.margin))}%, so two results closer than that are the same.</small>
        {done < trials && <div className="lab-progress"><i style={{ width: `${(100 * done) / trials}%` }} /></div>}
      </div>
      {r.perAttacker.map((a) => (
        <div key={`${a.army}|${a.name}`} className="lab-att">
          <div className="lab-row">
            <UnitPic faction={groupFaction[a.army]} datasheet={a.name} owner={0} size={32} />
            <span className="lab-row-text"><span>{a.name}{a.copies > 1 ? ` x${a.copies}` : ''}</span><small>{sum > 0 ? Math.round((100 * a.avgPct) / sum) : 0}% of the attackers' damage{several ? `, ${a.army}` : ''}</small></span>
            <b>{pct(a.avgPct)}</b>
          </div>
          {/* a unit with a Leader: the Leader's weapons and the squad's are told apart (owner, 7 Dec 2026) */}
          {(() => {
            const owners = [...new Set(a.weapons.map((w) => w.owner ?? ''))];
            const split = owners.filter(Boolean).length > 1;
            if (!split && a.weapons.length < 2) return null;
            return owners.map((o) => {
              const ws = a.weapons.filter((w) => (w.owner ?? '') === o).sort((x, y) => y.avgPct - x.avgPct);
              return (
                <Fragment key={o}>
                  {split && <div className="lab-wrow lab-wown"><b>{o || 'Rituals'}</b><b>{pct(ws.reduce((n, w) => n + w.avgPct, 0))}</b></div>}
                  {ws.map((w) => <div key={w.name} className="lab-wrow"><span>{w.name}</span><b>{pct(w.avgPct)}</b></div>)}
                </Fragment>
              );
            });
          })()}
        </div>
      ))}
    </section>
  );
}
