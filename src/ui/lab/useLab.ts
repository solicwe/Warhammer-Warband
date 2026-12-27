// The state of the Damage Lab: what is set up (kept between visits), and the trials that run again whenever it changes.
// The numbers come from the game's own attack sequence, played TRIALS times (src/ai/damageLab.ts). A roster is played as it
// is built; for the test only its firing weapons, its abilities, its army rules and its Enhancements can be set.
import { useEffect, useMemo, useState } from 'react';
import { labBase, playTrial, summarize, unitWeapons, type LabAbility, type LabBase, type LabFire, type LabGroup, type LabInput, type LabMode, type LabResult, type LabRuleInfo, type LabRules, type LabStratagem } from '../../ai/damageLab';
import { listPoints } from '../../engine/army';
import { groupOf, groupRoot } from '../../engine/armyGroups';
import { unitById } from '../../engine/state';
import type { ArmyList, ArmyUnitEntry, BuffKind, FactionData, GameState } from '../../engine/types';
import { effectsFor, withRuleCache } from '../../rules-engine/effects';
import { KEYS, readJSON, writeJSON } from '../../services/storage';
import { armyTitle } from '../ArmyRow';
import { fxTags } from '../battle/shared';
import { useFactions, type FactionIndex } from '../data';
import type { Army } from '../library';

export const TRIALS = 100;

interface Prefs {
  /** the roster whose units are listed under Attackers */
  army: string;
  /** the units that attack, by roster id and uid: of any number of rosters at once */
  picks: Record<string, Record<string, true>>;
  targetArmy: string; targetUid: string;
  /** which weapons fire and which abilities and Stratagems are used, by unitKey */
  fire: Record<string, LabFire>;
  /** another Enhancement for the test, by unitKey; '' = none */
  edits: Record<string, { enhancement: string; pts: number }>;
  /** what is picked in the army rules, by rulesKey; the rest is left to the bot */
  rules: Record<string, LabRules>;
  mode: LabMode; distance: number; cover: boolean; stationary: boolean; rerolls: boolean;
  extras: { attack: BuffKind[]; defend: BuffKind[] };
}

export const unitKey = (armyId: string, uid: string) => `${armyId}:${uid}`;
/** Each side has rules of its own, also when one roster stands on both. */
export const rulesKey = (armyId: string, target?: boolean) => (target ? `${armyId}:target` : armyId);
/** The units of a roster as they stand on the table: a Leader is with its squad. */
export const roots = (l: ArmyList) => l.units.filter((u) => groupRoot(l, u) === u);

/** Without what says nothing: a setting put back is no setting. */
const tidy = <T extends object>(x: T): T | undefined => {
  const kept = Object.entries(x).filter(([, v]) => v && (typeof v !== 'object' || Object.keys(v).length));
  return kept.length ? Object.fromEntries(kept) as T : undefined;
};
const put = <T,>(map: Record<string, T>, id: string, value: T | undefined) => {
  const next = { ...map };
  if (value) next[id] = value; else delete next[id];
  return next;
};

function loadPrefs(armies: Army[]): Prefs {
  const v = readJSON<Partial<Prefs>>(KEYS.lab) ?? {};
  const known = <T,>(m?: Record<string, T>) => Object.fromEntries(Object.entries(m ?? {}).filter(([id]) => armies.some((a) => a.id === id.split(':')[0])));
  const first = armies[0]?.id ?? '';
  return {
    mode: 'shoot', distance: 12, cover: false, stationary: true, rerolls: false, targetUid: '', extras: { attack: [], defend: [] }, ...v,
    army: armies.find((a) => a.id === v.army)?.id ?? armies[1]?.id ?? first, targetArmy: armies.find((a) => a.id === v.targetArmy)?.id ?? first,
    picks: known(v.picks), fire: known(v.fire), edits: known(v.edits), rules: known(v.rules),
  };
}

/** What the table offers once the units stand on it. */
export interface LabInfo {
  /** the army rules of each roster, the target's last */
  rules: { id: string; name: string; target?: boolean; info: LabRuleInfo }[];
  /** by unitKey: what a unit can use, and the buffs it starts with */
  units: Record<string, { acts: LabAbility[]; strats: LabStratagem[]; buffs: string }>;
  targetBuffs: string;
}
interface Run { info: LabInfo; result?: LabResult; done: number; error?: string }
const IDLE: Run = { info: { rules: [], units: {}, targetBuffs: '' }, done: 0 };

/** Detachment rules, Auras, Enhancements and the added extras, as the short tags the battle board shows. */
function buffsOf(s: GameState, id: string): string {
  const tags = withRuleCache(() => effectsFor(s, unitById(s, id)).filter((a) => !a.e.if?.length).flatMap((a) => fxTags(a.e).map(([t]) => t)));
  return [...new Set([...tags, ...unitById(s, id).buffs.map((b) => b.kind)])].join(', ');
}

function infoOf(base: LabBase, groups: { id: string; name: string }[], target: { id: string; name: string }): LabInfo {
  const units: LabInfo['units'] = {};
  base.groups.forEach((g, i) => { for (const a of g.attackers) units[unitKey(groups[i].id, a.uid)] = { acts: a.acts, strats: a.stratagems, buffs: buffsOf(g.s, a.id) }; });
  return {
    rules: [...base.groups.map((g, i) => ({ id: groups[i].id, name: groups[i].name, info: g.rules })), { ...target, target: true, info: base.targetRules }],
    units, targetBuffs: base.groups[0] ? buffsOf(base.groups[0].s, base.targetId) : '',
  };
}

export function useLab(all: Army[], index: FactionIndex | null) {
  // a roster without units can neither attack nor be attacked
  const armies = useMemo(() => all.filter((a) => a.units.length > 0), [all]);
  const facs = useFactions(armies.map((a) => a.factionId));
  const [p, setP] = useState(() => loadPrefs(armies));
  const set = (patch: Partial<Prefs>) => setP((x) => ({ ...x, ...patch }));
  useEffect(() => { writeJSON(KEYS.lab, p); }, [p]);

  const armyOf = (id: string) => armies.find((a) => a.id === id);
  const factionOf = (id: string): FactionData | undefined => facs[armyOf(id)?.factionId ?? ''];
  /** Told apart by its points, then by a number, where two rosters share a name: the result names each attacker's roster. */
  const tagOf = (id: string) => {
    const pts = (a: Army) => listPoints(a, facs[a.factionId]), a = armyOf(id);
    if (!a) return '';
    const title = armyTitle(a, index), same = armies.filter((x) => armyTitle(x, index) === title), twins = same.filter((x) => pts(x) === pts(a));
    return same.length < 2 ? title : `${title} (${pts(a)} pts${twins.length > 1 ? ` #${twins.indexOf(a) + 1}` : ''})`;
  };
  /** the roster with this test's Enhancements */
  const listOf = (id: string): ArmyList | undefined => {
    const a = armyOf(id);
    return a && { ...a, units: a.units.map((u) => { const e = p.edits[unitKey(id, u.uid)]; return e ? { ...u, enhancement: e.enhancement || undefined, enhancementPts: e.pts } : u; }) };
  };

  const targetList = listOf(p.targetArmy), targetFaction = factionOf(p.targetArmy), targets = targetList ? roots(targetList) : [];
  const targetRoot = targets.find((u) => u.uid === p.targetUid) ?? targets[0], targetUid = targetRoot?.uid ?? '';
  /** the target never attacks itself */
  const attacks = (armyId: string, uid: string) => !!p.picks[armyId]?.[uid] && !(armyId === p.targetArmy && uid === targetUid);
  const picked = armies.flatMap((a) => {
    const list = listOf(a.id)!;
    return roots(list).filter((u) => attacks(a.id, u.uid)).map((root) => ({ key: unitKey(a.id, root.uid), armyId: a.id, list, faction: factionOf(a.id), root }));
  });
  const groups = armies.flatMap((a): (LabGroup & { id: string })[] => {
    const mine = picked.filter((x) => x.armyId === a.id), faction = factionOf(a.id);
    return mine.length && faction ? [{
      id: a.id, name: tagOf(a.id), list: mine[0].list, faction, rules: p.rules[a.id], picks: mine.map((x) => x.root.uid),
      fire: Object.fromEntries(mine.filter((x) => p.fire[x.key]).map((x) => [x.root.uid, p.fire[x.key]])),
    }] : [];
  });

  // the same set-up always plays the same trials; a change starts them again after a short pause
  const [run, setRun] = useState(IDLE);
  const key = JSON.stringify([{ ...p, army: '' }, targetUid, !!targetFaction, groups.map((g) => g.name), armies.map((a) => a.updatedAt)]);
  useEffect(() => {
    if (!targetList || !targetFaction || !targetRoot || !groups.length) { setRun(IDLE); return; }
    let live = true;
    const start = window.setTimeout(() => {
      try {
        const input: LabInput = {
          groups, target: { list: targetList, faction: targetFaction, uid: targetUid, rules: p.rules[rulesKey(p.targetArmy, true)] },
          mode: p.mode, distance: p.distance, cover: p.cover, stationary: p.stationary, stratagems: false, rerolls: p.rerolls, extras: p.extras, trials: TRIALS,
        };
        const base = labBase(input), info = infoOf(base, groups, { id: p.targetArmy, name: tagOf(p.targetArmy) });
        const runs: ReturnType<typeof playTrial>[] = [];
        const step = () => {
          if (!live) return;
          const t0 = performance.now();
          while (runs.length < TRIALS && performance.now() - t0 < 40) runs.push(playTrial(base, input.mode, runs.length + 1));
          setRun({ info, done: runs.length, result: summarize(input, base, runs) });
          if (runs.length < TRIALS) window.setTimeout(step, 0);
        };
        step();
      } catch (e) {
        setRun({ ...IDLE, error: e instanceof Error ? e.message : String(e) });
      }
    }, 250);
    return () => { live = false; window.clearTimeout(start); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = armyOf(p.army), shownFaction = factionOf(p.army);
  /** the weapons of the units on view, read once a roster */
  const weapons = useMemo(() => Object.fromEntries(shown && shownFaction ? roots(shown).map((u) => [u.uid, unitWeapons(shown, shownFaction, u.uid)]) : []), [shown, shownFaction]);

  return {
    armies, p, set, armyOf, factionOf, tagOf, listOf, attacks, picked, run,
    target: { list: targetList, faction: targetFaction, root: targetRoot },
    toggle: (armyId: string, uid: string) => setP((x) => ({ ...x, picks: { ...x.picks, [armyId]: put(x.picks[armyId] ?? {}, uid, x.picks[armyId]?.[uid] ? undefined : true) } })),
    setFire: (id: string, patch: Partial<LabFire>) => setP((x) => {
      const next: LabFire = { ...x.fire[id], ...patch };
      return { ...x, fire: put(x.fire, id, tidy({ ...next, profile: next.profile && tidy(next.profile) })) };
    }),
    /** `side`: the rulesKey of that army on that side */
    setRules: (side: string, patch: Partial<LabRules>) => setP((x) => {
      const next: LabRules = { ...x.rules[side], ...patch };
      return { ...x, rules: put(x.rules, side, tidy({ ...next, picks: next.picks && tidy(next.picks) })) };
    }),
    /** another Enhancement for the test; the one the roster has is no change */
    setEnhancement: (armyId: string, u: ArmyUnitEntry, enhancement: string, pts: number) => setP((x) => {
      const own = armyOf(armyId)?.units.find((o) => o.uid === u.uid)?.enhancement ?? '';
      return { ...x, edits: put(x.edits, unitKey(armyId, u.uid), enhancement === own ? undefined : { enhancement, pts }) };
    }),
    /** set apart from its roster: other weapons or abilities, another Enhancement */
    changed: (armyId: string, list: ArmyList, root: ArmyUnitEntry) => !!p.fire[unitKey(armyId, root.uid)] || groupOf(list, root).some((x) => p.edits[unitKey(armyId, x.uid)]),
    /** the names of the weapons a unit on view attacks with */
    firing: (uid: string) => weapons[uid] && (weapons[uid].filter((w) => (p.mode === 'both' || w.melee === (p.mode === 'charge')) && !p.fire[unitKey(p.army, uid)]?.off?.includes(w.name)).map((w) => w.name).join(', ') || 'No weapon for this attack'),
    /** the target becomes the only attacker, the first attacker the target */
    swap: picked[0] && targetRoot ? () => set({ picks: { [p.targetArmy]: { [targetUid]: true } }, targetArmy: picked[0].armyId, targetUid: picked[0].root.uid, army: p.targetArmy }) : undefined,
  };
}
export type Lab = ReturnType<typeof useLab>;
