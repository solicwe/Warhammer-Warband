// Imperial Knights (Faction Pack v1.2): Code Chivalric (Oaths, Honoured), Bondsman, Super-heavy Walker and the Gate
// Warden defensive line. Chaos Knights (Faction Pack v1.2, MFM v1.7): Harbingers of Dread (Delirium, Dominion, Paragons of
// Terror), Malefic Surge (Infernal Lance), Marked Prey (Houndpack Lance), Scenting Fear (Hunting Warpack).
// The rest of both armies' rules are data: data/detachment-rules.json, data/abilities/QI.json, QT.json.
import { activeRules, addTimed, bestLd, bondOf, DET_RULES, type Effect } from '../rules-engine/effects';
import { applyMortalWounds } from '../engine/attack';
import { askPick, onPick } from '../engine/picks';
import { dearest } from '../rules-engine/activations';
import { onCrTestDone, openCrTest } from './crTests';
import { rollExpr, rollN } from '../engine/dice';
import { baseDist, girth, polyCentroid, segSegDist } from '../engine/geometry';
import { unitVisibleTo } from '../engine/visibility';
import { gainCp, alive, boardUnits, crTest, hasKw, log, onBoard, other, unitById, unitDistance } from '../engine/state';
import type { GameState, PlayerId, Pt, UnitState } from '../engine/types';

export const CODE = 'Code Chivalric';
export const DREAD = 'Harbingers of Dread';

const hasAb = (u: UnitState, name: string) => u.abilities.some((a) => a.name === name);
const hasEnh = (u: UnitState, name: string) => u.enhancements.some((e) => e.name === name);
/** Super-heavy Walker: the ability, or Preyslayer's Mantle on a War Dog. */
export const superHeavy = (u: UnitState) => hasAb(u, 'Super-heavy Walker') || hasEnh(u, 'Preyslayer’s Mantle');
const kn = (s: GameState, p: PlayerId) => (s.players[p].knights ??= { deeds: [], qualities: [], fulfilled: 0 });
const marked = (u: UnitState, mark: string) => (u.timed ?? []).some((t) => t.mark === mark);
const enemyDestroyed = (s: GameState, p: PlayerId) => s.units.filter((u) => u.owner !== p && u.status === 'destroyed').length;

// ---------- conditions (effects.ts cond() asks here first) ----------

/** The Knights conditions of effects.ts cond(): quality:X, honoured, dread:X (active for the holder's army),
 *  onLine / holderOnLine / lineClear / targetOnLine (Gate Warden Lance), bonded / bondedTo / twoBonded / bondQuarry
 *  (Bondsman), fresh:X (Valour's Reward), knightAdvanced, empowered, warlordOnBoard, enemyFly. Undefined: not one of them. */
export function knightsCond(c: string, x: { s: GameState; A: UnitState; T?: UnitState; holder?: UnitState }): boolean | undefined {
  const { s, A, T } = x;
  const h = x.holder ?? A;
  if (c.startsWith('quality:')) return (s.players[h.owner].knights?.qualities ?? []).includes(c.slice(8));
  if (c === 'honoured') return !!s.players[h.owner].knights?.honoured;
  if (c.startsWith('dread:')) return dreadActive(s, h, c.slice(6));
  if (c.startsWith('fresh:')) return !(s.players[h.owner].knights?.expended ?? []).includes(c.slice(6));
  if (c === 'onLine') return onDefensiveLine(s, A);
  if (c === 'holderOnLine') return onDefensiveLine(s, h);
  if (c === 'lineClear') return !!s.players[h.owner].knights?.line && boardUnits(s, other(h.owner)).every((e) => !onDefensiveLine(s, e, h.owner));
  if (c === 'targetOnLine') return !!T && onDefensiveLine(s, T, A.owner);
  if (c === 'bonded') return marked(A, 'Bondsman');
  if (c === 'bondedTo') return marked(A, `bond:${h.id}`);
  if (c === 'twoBonded') return boardUnits(s, h.owner).filter((u) => marked(u, `bond:${h.id}`)).reduce((n, u) => n + alive(u).length, 0) >= 2;
  if (c === 'bondQuarry') return !!T && boardUnits(s, A.owner).some((k) => k.quarry === T.id && marked(A, `bond:${k.id}`));
  if (c === 'knightAdvanced') return boardUnits(s, A.owner).some((u) => u.move === 'advance' && u.factionKeywords.includes('IMPERIAL KNIGHTS'));
  if (c === 'empowered') return marked(A, 'Empowered');
  if (c === 'warlordOnBoard') return boardUnits(s, A.owner).some((u) => u.isWarlordUnit);
  if (c === 'enemyFly') return boardUnits(s, other(A.owner)).some((e) => hasKw(e, 'FLY') && unitDistance(A, e) <= 36);
  return undefined;
}

/** Valour's Reward: an Enhancement is expended until the army fulfils an Oath again. */
export function expend(s: GameState, p: PlayerId, name: string) {
  const K = kn(s, p);
  K.expended = [...new Set([...(K.expended ?? []), name])];
}

/** A Dread ability active for unit u (Harbingers of Dread). */
export function dreadActive(s: GameState, u: UnitState, id: string): boolean {
  return (s.players[u.owner].det?.[DREAD]?.active ?? []).includes(id);
}

/** Dominion: +3" to the range of the Aura abilities of a unit with Harbingers of Dread. */
export const auraBonus = (s: GameState, h: UnitState) => (hasAb(h, DREAD) && dreadActive(s, h, 'dominion') ? 3 : 0);

// ---------- the Oath and the Dread abilities (picked with the detachment choices) ----------

export function choicePicked(s: GameState, p: PlayerId, rule: string, ids: string[], randomly: boolean) {
  if (rule === CODE) {
    const K = kn(s, p);
    const opts = DET_RULES[CODE].choice!.options;
    const deed = ids.find((id) => opts.find((o) => o.id === id)?.group === 'deed');
    for (const id of ids) if (opts.find((o) => o.id === id)?.group === 'quality') K.qualities.push(id);
    if (deed) K.deeds.push(deed);
    K.random = randomly;
    K.roundBase ??= enemyDestroyed(s, p);
    if (deed === 'tyrant') {
      const foes = s.units.filter((u) => u.owner !== p && u.status !== 'destroyed' && (hasKw(u, 'CHARACTER') || u.models.some((m) => m.isCharacter)));
      K.tyrant = undefined;
      if (!foes.length) log(s, 'We vow to lay low the tyrant: the enemy has no CHARACTER', 'info', p);
      askPick(s, { rule: 'Lay Low the Tyrant', player: p, text: 'The enemy Character unit you vow to destroy', of: 'unit', ids: dearest(foes) });
    }
  }
}
onPick('Lay Low the Tyrant', (s, [id], { player }) => { kn(s, player).tyrant = id; log(s, `We vow to lay low the tyrant: ${unitById(s, id).name}`, 'info', player); });

/** The current Oath's Deed is done: Honoured, CP, Enhancements back. MFM v1.7: 1CP, or 2CP when the Deed and/or Quality
 *  was rolled, and those CP are an exception to the 1CP-per-battle-round limit; an additional Oath gives 1CP as before. */
function fulfil(s: GameState, p: PlayerId, why: string) {
  const K = kn(s, p);
  const extra = K.fulfilled > 0;
  K.fulfilled += 1;
  K.honoured = true;
  K.expended = [];
  K.done = true;
  const got = extra ? gainCp(s, p, 1) : K.random ? 2 : 1;
  if (!extra) s.players[p].cp += got;
  log(s, `Oath fulfilled (${why}): the army is Honoured, +${got}CP`, 'cp', p);
  // no Spy Network / Autodivinator: Code Chivalric is an army rule, not an ability (Necrons FAQ, Canoptek Court)
}

const deedOf = (s: GameState, p: PlayerId) => { const K = s.players[p].knights; return K && !K.done ? K.deeds[K.deeds.length - 1] : undefined; };

/** End of a turn: lay low the tyrant (any turn), reclaim the realm (the opponent's turn). */
export function knightsTurnEnd(s: GameState) {
  for (const p of [0, 1] as PlayerId[]) {
    const d = deedOf(s, p);
    if (d === 'tyrant') {
      const t = s.units.find((u) => u.id === s.players[p].knights!.tyrant);
      if (t && (t.status === 'destroyed' || !alive(t).length)) fulfil(s, p, `${t.name} was destroyed`);
    }
    if (d === 'reclaim' && s.active !== p) {
      const mine = s.objectives.filter((o) => o.controller === p).length, theirs = s.objectives.filter((o) => o.controller === other(p)).length;
      if (mine > theirs) fulfil(s, p, `${mine} objectives against ${theirs}`);
    }
  }
}

/** End of a battle round: reap a great tally. */
export function knightsRoundEnd(s: GameState) {
  for (const p of [0, 1] as PlayerId[]) {
    const K = s.players[p].knights;
    if (deedOf(s, p) === 'tally' && K) {
      // errata: enemy units destroyed this battle round count even if they later return to the battlefield
      const n = K.roundKills ?? enemyDestroyed(s, p) - (K.roundBase ?? 0);
      if (n > s.round) fulfil(s, p, `${n} enemy units destroyed this battle round`);
    }
  }
}

/** An enemy unit of a Knights player was destroyed: one more for this round's tally (it counts even if it comes back). */
export function knightsUnitDestroyed(s: GameState, u: UnitState) {
  const K = s.players[other(u.owner)].knights;
  if (K) K.roundKills = (K.roundKills ?? 0) + 1;
}

/** Start of each battle round: the tally starts again; Gate Warden Lance picks its foundations (first round). */
export function knightsRoundStart(s: GameState) {
  for (const p of [0, 1] as PlayerId[]) {
    if (s.players[p].knights) { s.players[p].knights!.roundBase = enemyDestroyed(s, p); s.players[p].knights!.roundKills = 0; }
    if (s.round === 1 && activeRules(s, p).includes('Gate Warden Lance')) pickFoundations(s, p);
    if (s.round === 1 && activeRules(s, p).includes('Traitoris Lance')) {
      const all = ['despair', 'doom', 'darkness', 'dismay', 'delirium', 'dominion'];
      s.players[p].det = { ...s.players[p].det, [DREAD]: { active: all, used: all, count: 1, round: 1 } };
      log(s, 'Paragons of Terror: every Dread ability is active', 'info', p);
    }
  }
}

/** Start of the battle: Houndpack Lance makes three War Dog units CHARACTERS (the Warlord and Enhancement bearers first). */
export function knightsBattleStart(s: GameState) {
  for (const p of [0, 1] as PlayerId[]) {
    if (!activeRules(s, p).includes('Houndpack Lance')) continue;
    const dogs = s.units.filter((u) => u.owner === p && hasKw(u, 'WAR DOG') && u.status !== 'destroyed')
      .sort((a, b) => Number(b.isWarlordUnit) - Number(a.isWarlordUnit) || b.enhancements.length - a.enhancements.length || b.pts - a.pts).slice(0, 3);
    for (const u of dogs) {
      if (!u.keywords.includes('CHARACTER')) u.keywords.push('CHARACTER');
      for (const m of u.models) { m.isCharacter = true; if (!m.keywords.includes('CHARACTER')) m.keywords.push('CHARACTER'); }
    }
  }
}

// ---------- Gate Warden Lance: the defensive line ----------

/** Two objectives become the foundations of the line, one after the other; the ones closest to the army first. */
function pickFoundations(s: GameState, p: PlayerId) {
  const mine = boardUnits(s, p);
  const c = mine.length ? polyCentroid(mine.flatMap(alive)) : { x: 30, y: 22 };
  const ids = [...s.objectives].sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y)).map((o) => o.id);
  if (ids.length > 1) askPick(s, { rule: 'Dauntless Defenders', player: p, text: 'The first foundation of your defensive line', of: 'objective', ids });
}
onPick('Dauntless Defenders', (s, [id], { player, ids }) => {
  const line = [...(kn(s, player).line ?? []), id];
  kn(s, player).line = line;
  if (line.length < 2) askPick(s, { rule: 'Dauntless Defenders', player, text: 'The second foundation of your defensive line', of: 'objective', ids: ids.filter((x) => x !== id) });
  else log(s, `Dauntless Defenders: objectives ${line.join(' and ')} are the foundations of the defensive line`, 'info', player);
});

/** Is any part of the unit's bases on the line drawn between player p's foundation markers (40mm)? */
export function onDefensiveLine(s: GameState, u: UnitState, p: PlayerId = u.owner): boolean {
  const ids = s.players[p].knights?.line;
  if (!ids || !onBoard(u)) return false;
  const [a, b] = ids.map((id) => s.objectives.find((o) => o.id === id)) as (Pt | undefined)[];
  if (!a || !b) return false;
  const seg = { a, b };
  return alive(u).some((m) => {
    const ax = m.hl ? { a: { x: m.x - Math.cos(m.rot ?? 0) * m.hl, y: m.y - Math.sin(m.rot ?? 0) * m.hl }, b: { x: m.x + Math.cos(m.rot ?? 0) * m.hl, y: m.y + Math.sin(m.rot ?? 0) * m.hl } } : { a: m, b: m };
    return segSegDist(ax, seg) <= girth(m) + 1e-6;
  });
}

// ---------- the Command phase ----------

/** Start of the active player's turn: Heroes of Legend lets an army whose Oath is fulfilled swear another. */
export function knightsTurnStart(s: GameState) {
  const p = s.active;
  const K = s.players[p].knights;
  if (!K?.done || !activeRules(s, p).includes('Questoris Companions')) return;
  const st = s.players[p].det?.[CODE];
  const opts = DET_RULES[CODE].choice!.options.filter((o) => !o.random);
  const left = (g: string) => opts.some((o) => o.group === g && !(st?.used ?? []).includes(o.id));
  if (!st || !left('deed') || !left('quality')) return;
  st.count = 0;
  K.done = false;
  log(s, 'Heroes of Legend: swear an additional Oath', 'info', p);
}

/** Start of the active player's Command phase (after "until your next Command phase" effects ran out). */
export function knightsCommandStart(s: GameState) {
  const p = s.active;
  const rules = activeRules(s, p);
  if (rules.includes('Bondsman') || boardUnits(s, p).some((u) => u.abilities.some((a) => /\(Bondsman\)/.test(a.name)))) bondsman(s, p);
  if (rules.includes('Infernal Lance')) for (const u of boardUnits(s, p).filter((x) => x.factionKeywords.includes('CHAOS KNIGHTS') && hasKw(x, 'WALKER'))) maleficSurge(s, u);
  if (rules.includes('Houndpack Lance')) markedPrey(s, p);
  // Throne Tyrannicus: another CHARACTER Knight within 9" is affected by the bearer's War Dog auras
  for (const u of boardUnits(s, p).filter((x) => hasEnh(x, 'Throne Tyrannicus'))) {
    const near = boardUnits(s, p).filter((x) => x.id !== u.id && hasKw(x, 'CHARACTER') && x.factionKeywords.includes('CHAOS KNIGHTS') && unitDistance(u, x) <= 9 + 1e-6).sort((a, b) => unitDistance(u, a) - unitDistance(u, b));
    askPick(s, { rule: 'Throne Tyrannicus', player: p, text: 'The auras for War Dogs affect it too until your next Command phase', of: 'unit', ids: near.map((x) => x.id), by: u.id, acts: [{ on: 'target', buff: [], until: 'nextCommand', mark: `tyrannicus:${u.id}` }] });
  }
}

/** Bondsman: each Knight with a Bondsman ability affects one friendly ARMIGER model within 12" no other Bondsman ability
 *  affects (Knightly Teachings: up to three, 15" while Honoured, when no other model used that ability). */
function bondsman(s: GameState, p: PlayerId) {
  for (const u of boardUnits(s, p)) bondUnit(s, u, 12);
}

/** Helm Conditioning: this Knight's Bondsman abilities that found no ARMIGER model pick one within `range`. */
export function bondAgain(s: GameState, u: UnitState, range: number) {
  if (!boardUnits(s, u.owner).some((x) => marked(x, `bond:${u.id}`))) bondUnit(s, u, range);
}

function bondUnit(s: GameState, u: UnitState, baseRange: number) {
  const p = u.owner;
  const armigers = boardUnits(s, p).filter((x) => hasKw(x, 'ARMIGER'));
  const teachings = activeRules(s, p).includes('Spearhead-At-Arms');
  // Knightly Teachings: only when no other model used that Bondsman ability this turn
  const usedNames = new Set(boardUnits(s, p).flatMap((x) => (x.timed ?? []).filter((t) => t.mark === 'Bondsman' && t.turn === s.turn).map((t) => t.label)));
  for (const a of u.abilities.filter((x) => /\(Bondsman\)/.test(x.name))) {
    if (!bondOf(u, a.name)) continue;
    const many = teachings && !usedNames.has(a.name);
    const range = Math.max(baseRange, many && s.players[p].knights?.honoured ? 15 : 12);
    const free = armigers.filter((x) => x.id !== u.id && !marked(x, 'Bondsman') && alive(u).some((m) => alive(x).some((n) => baseDist(m, n) <= range + 1e-6)))
      .sort((x, y) => unitDistance(u, x) - unitDistance(u, y));
    askPick(s, { rule: a.name, key: 'bond', player: p, of: 'unit', ids: free.map((x) => x.id), n: many ? 3 : 1, by: u.id });
  }
}
// (what it does to the ARMIGER is "bond" in the abilities JSON)
onPick('bond', (s, ids, { rule, by, player }) => {
  const mark = (x: UnitState, e: Effect, m?: string) => addTimed(s, x, { e, label: rule, until: 'nextCommand', by: player, mark: m });
  for (const x of ids.map((id) => unitById(s, id))) {
    for (const e of bondOf(unitById(s, by!), rule) ?? []) mark(x, e);
    mark(x, {}, 'Bondsman');
    mark(x, {}, `bond:${by}`);
  }
  log(s, `${rule}: ${ids.map((id) => unitById(s, id).name).join(', ')}`, 'info', player);
}, (s, w) => w.ids.filter((id) => onBoard(unitById(s, id)) && !marked(unitById(s, id), 'Bondsman')));

/** Malefic Surge: a Leadership test (failed: D3 mortal wounds; Blasphemous Engine re-rolls it), then Empowered. */
export function maleficSurge(s: GameState, u: UnitState) {
  const ld = bestLd(u, s);
  let r = rollN(s, 2);
  if (r[0] + r[1] < ld && hasEnh(u, 'Blasphemous Engine')) r = rollN(s, 2);
  const label = `${u.name}: Malefic Surge Leadership test (needs ${ld}+)`;
  if (openCrTest(s, { player: u.owner, test: 'surge', unitId: u.id, label, dice: r, bad: { op: 'lt', n: ld, adj: 0 } })) return;
  r = crTest(s, u.owner, label, r, (v) => v < ld);
  finishSurge(s, u, r);
}

/** The rest of Malefic Surge once the Leadership test dice are final. */
function finishSurge(s: GameState, u: UnitState, r: number[]) {
  const ld = bestLd(u, s);
  if (r[0] + r[1] < ld) {
    const n = rollExpr(s, 'D3').total;
    log(s, `Malefic Surge: ${u.name} Leadership [${r.join('+')}] vs ${ld}+ failed → ${n} mortal wound(s)`, 'roll', u.owner);
    applyMortalWounds(s, u, n, 'Malefic Surge');
  } else log(s, `Malefic Surge: ${u.name} Leadership [${r.join('+')}] vs ${ld}+ passed`, 'roll', u.owner);
  if (onBoard(u) && alive(u).length) addTimed(s, u, { e: {}, label: 'Malefic Surge', until: 'nextCommand', by: u.owner, mark: 'Empowered' });
}

onCrTestDone('surge', (s, w) => { const u = unitById(s, w.unitId); if (alive(u).length) finishSurge(s, u, w.dice); });

const markedPrey = (s: GameState, p: PlayerId) => askPick(s, { rule: 'Marked Prey', player: p, text: 'War Dogs get [SUSTAINED HITS 1] or [LETHAL HITS] against it this turn', of: 'unit', ids: dearest(boardUnits(s, other(p))) });
onPick('Marked Prey', (s, [id], { player }) => {
  addTimed(s, unitById(s, id), { e: {}, label: 'Marked Prey', until: 'turn', by: player, mark: 'Marked Prey' });
  log(s, `Marked Prey: ${unitById(s, id).name}`, 'info', player);
});

/** Start of the active player's Shooting phase: Scenting Fear (MFM v1.7): each War Dog unit can scent one visible enemy
 *  unit within 24" (+3" detection range); the game picks the most valuable one not yet scented. */
export function knightsShootingStart(s: GameState) {
  const p = s.active;
  if (!activeRules(s, p).includes('Hunting Warpack')) return;
  for (const d of boardUnits(s, p).filter((u) => hasKw(u, 'WAR DOG'))) {
    const t = boardUnits(s, other(p))
      .filter((e) => !(e.timed ?? []).some((x) => x.label === 'Scenting Fear') && unitDistance(d, e) <= 24 + 1e-6 && alive(d).some((m) => unitVisibleTo(s, m, e)))
      .sort((a, b) => b.pts - a.pts)[0];
    if (!t) continue;
    addTimed(s, t, { e: { detection: 3 }, label: 'Scenting Fear', until: 'phase', by: p });
    log(s, `Scenting Fear: ${d.name} scents ${t.name} (+3" detection range)`, 'info', p);
  }
}

// ---------- effects worked out here (Malefic Surge) ----------

/** Effects for unit u that depend on state (effects.ts collects them with its other effects). */
export function knightsEffects(s: GameState, u: UnitState): { e: Effect; label: string; holder: UnitState }[] {
  if (!marked(u, 'Empowered')) return [];
  const out: { e: Effect; label: string; holder: UnitState }[] = [];
  // Diabolic Power the first time it shoots or fights in its own turn, Unnatural Fortitude the first time it is attacked in the opponent's
  if (s.active === u.owner && (s.phase === 'shooting' || s.phase === 'fight')) {
    out.push({ e: { abilities: ['lethal hits'] }, label: 'Diabolic Power', holder: u });
    if (hasEnh(u, 'Knight Diabolus')) out.push({ e: { attack: 'melee', abilities: ['lance'] }, label: 'Knight Diabolus', holder: u });
  }
  if (s.active !== u.owner) {
    out.push({ e: { defend: { inv: 5 } }, label: 'Unnatural Fortitude', holder: u });
    if (hasEnh(u, 'Fleshmetal Fusion')) out.push({ e: { defend: { saveBonusD1: 1 } }, label: 'Fleshmetal Fusion', holder: u });
  }
  return out;
}

/** An attack is over: an Empowered unit has used its Malefic Surge ability (the effect stays for the rest of the phase). */
export function knightsAttackDone(s: GameState, attacker: UnitState, target: UnitState | undefined) {
  for (const u of [attacker, target]) {
    if (!u || !marked(u, 'Empowered')) continue;
    const used = u === attacker ? s.active === u.owner : s.active !== u.owner;
    if (!used) continue;
    const fx = knightsEffects(s, u);
    u.timed = (u.timed ?? []).filter((t) => t.mark !== 'Empowered');
    for (const a of fx) addTimed(s, u, { e: a.e, label: a.label, until: 'phase', by: u.owner });
  }
}

// ---------- Battle-shock, movement ----------

/** A unit failed a Battle-shock test: Delirium (Below Half-strength, within 9" of a Chaos Knight: D3 mortal wounds). */
export function knightsShockFailed(s: GameState, u: UnitState) {
  if (!onBoard(u)) return;
  const src = boardUnits(s, other(u.owner)).find((h) => hasAb(h, DREAD) && dreadActive(s, h, 'delirium') && unitDistance(h, u) <= 9 + auraBonus(s, h) + 1e-6);
  if (!src) return;
  const n = rollExpr(s, 'D3').total;
  log(s, `Delirium: ${u.name} failed a Battle-shock test → ${n} mortal wound(s)`, 'roll', src.owner);
  applyMortalWounds(s, u, n, 'Delirium');
}

/** Super-heavy Walker (MFM v1.7): terrain up to 4" tall is free; a move that went through taller terrain used the MOBILE
 * option, so one D6 is rolled when it ends: on a 1 the unit suffers D3 mortal wounds. */
export function knightsMoved(s: GameState, u: UnitState, paths: Map<string, Pt[]>) {
  if (!superHeavy(u)) return;
  const tall = s.terrain.filter((t) => t.height > 4);
  const crossed = alive(u).some((m) => {
    const p = paths.get(m.id);
    return !!p && p.length > 1 && tall.some((t) => t.walls.some((w) => p.slice(1).some((q, i) => segSegDist({ a: p[i], b: q }, w) < 1e-6)));
  });
  if (!crossed) return;
  const r = rollN(s, 1)[0];
  log(s, `Super-heavy Walker: ${u.name} moved as MOBILE through tall terrain, rolled ${r}${r === 1 ? ' → D3 mortal wounds' : ''}`, 'roll', u.owner);
  if (r === 1) applyMortalWounds(s, u, rollExpr(s, 'D3').total, 'Super-heavy Walker');
}

/** A Long Leash: up to two War Dog units count as within range of this ABHORRENT unit's auras until your next Command phase. */
export function longLeash(s: GameState, u: UnitState) {
  const dogs = boardUnits(s, u.owner).filter((x) => hasKw(x, 'WAR DOG')).sort((a, b) => unitDistance(u, a) - unitDistance(u, b));
  askPick(s, { rule: 'A Long Leash', player: u.owner, by: u.id, text: `Up to two War Dogs count as within range of ${u.name}’s auras`, of: 'unit', ids: dogs.map((d) => d.id), n: 2, optional: true });
}
onPick('A Long Leash', (s, ids, { by, player }) => {
  const dogs = ids.map((id) => unitById(s, id));
  for (const d of dogs) addTimed(s, d, { e: {}, label: 'A Long Leash', until: 'nextCommand', by: player, mark: `leash:${by}` });
  log(s, `A Long Leash: ${dogs.map((d) => d.name).join(', ')} within range of ${unitById(s, by!).name}’s auras`, 'info', player);
});
