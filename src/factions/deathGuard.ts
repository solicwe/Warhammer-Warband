// Death Guard (Codex + Faction Pack v1.3, 30 Sep 2026): Nurgle's Gift — Contagion Range, Afflicted enemy units (-1 T
// and the army's Plague) — and the detachment rules that keep state of their own (Worldblight, Miasmic Bombardment,
// Deadly Vectors, Numberless Horde, Blighted Land, Signal Pox, Eyestinger Storm …).
import { activeRules, addTimed, type Effect } from '../rules-engine/effects';
import { applyMortalWounds } from '../engine/attack';
import { askPick, onPick } from '../engine/picks';
import { dearest, shockTest } from '../rules-engine/activations';
import { onCrTestDone, openCrTest } from './crTests';
import { rollExpr, rollN } from '../engine/dice';
import { baseDist, bodyAt, bodyTouchesPoly, circleTouchesPoly, dist, gap } from '../engine/geometry';
import { unitInRange } from '../engine/missions';
import { alive, boardUnits, crTest, hasKw, log, onBoard, other, unitById, unitDistance, bySize } from '../engine/state';
import type { GameState, ModelState, PlayerId, Pt, UnitState } from '../engine/types';

export const GIFT = 'Nurgle’s Gift (Aura)';

/** The Plagues of Nurgle's Gift: what an Afflicted unit suffers besides -1 Toughness. Listed in the bot's order of preference. */
export const PLAGUES: Record<string, { name: string; text: string; effects: Effect[] }> = {
  rattlejoint: { name: 'Rattlejoint Ague', text: '-1 to saves', effects: [{ defend: { save: -1 } }] },
  skullsquirm: { name: 'Skullsquirm Blight', text: '-1 to BS and WS', effects: [{ attack: 'ranged', givesCover: true }, { attack: 'melee', hit: -1 }] },
  scabrous: { name: 'Scabrous Soulrot', text: '-1 Move, Leadership and OC', effects: [{ move: -1, ld: -1, oc: -1, ocMin1: true }] },
};
export const PLAGUE_IDS = Object.keys(PLAGUES);

const dgArmy = (s: GameState, p: PlayerId) => activeRules(s, p).includes(GIFT);
const hasAb = (u: UnitState, name: string) => u.abilities.some((a) => a.name === name);
const timedOn = (u: UnitState, key: 'contagion' | 'contagionArmy') => (u.timed ?? []).reduce((a, t) => a + (t.e[key] ?? 0), 0);

/** Units of player p whose models spread Nurgle's Gift: Death Guard units with the ability, and (Tallyband Summoners)
 *  Plague Legions units within 7" of one. */
function giftUnits(s: GameState, p: PlayerId): UnitState[] {
  const own = boardUnits(s, p);
  const dg = own.filter((u) => hasAb(u, GIFT));
  if (!activeRules(s, p).includes('Tallyband Summoners')) return dg;
  return [...dg, ...own.filter((u) => !dg.includes(u) && u.factionKeywords.includes('PLAGUE LEGIONS') && dg.some((d) => unitDistance(u, d) <= 7 + 1e-6))];
}

/** Contagion Range of one model: 3" / 6" / 9" in battle rounds 1 / 2 / 3+, plus its bonuses, at most 12". */
export function contagionRange(s: GameState, u: UnitState, m?: ModelState): number {
  let r = s.round <= 1 ? 3 : s.round === 2 ? 6 : 9;
  const rules = activeRules(s, u.owner);
  // Gift of Poxes: this model only
  if (u.abilities.some((a) => a.name === 'Gift of Poxes' && (!m || (a.sheet ?? u.sources[0]) === m.source))) r += 3;
  // Hypervirulent Strains: Death Guard CHARACTER units
  if (rules.includes('Paragons of Putrescence') && (hasKw(u, 'CHARACTER') || alive(u).some((x) => x.isCharacter))) r += 3;
  // Reverberant Rancidity: Death Guard units within 7" of a Plague Legions unit
  if (rules.includes('Tallyband Summoners') && hasAb(u, GIFT) && boardUnits(s, u.owner).some((f) => f.factionKeywords.includes('PLAGUE LEGIONS') && unitDistance(u, f) <= 7 + 1e-6)) r += 3;
  r += timedOn(u, 'contagion'); // Blooming Pestilence
  r += Math.max(0, ...s.units.filter((f) => f.owner === u.owner).map((f) => timedOn(f, 'contagionArmy'))); // Plaguesurge
  return Math.min(12, r);
}

/** Is enemy unit T within Contagion Range of unit u's models? */
export const inContagionOf = (s: GameState, u: UnitState, T: UnitState) =>
  alive(u).some((m) => alive(T).some((n) => baseDist(m, n) <= contagionRange(s, u, m) + 1e-6));

const marked = (T: UnitState, mark: string, by: PlayerId) => (T.timed ?? []).some((t) => t.mark === mark && t.by === by);

/** Is T Afflicted (by the other player's Death Guard)? */
export function isAfflicted(s: GameState, T: UnitState): boolean {
  if (!onBoard(T)) return false;
  const p = other(T.owner);
  if (marked(T, 'Afflicted', p)) return true;
  if (!dgArmy(s, p)) return false;
  if (giftUnits(s, p).some((u) => inContagionOf(s, u, T))) return true;
  const P = s.players[p];
  for (const b of P.blight ?? []) {
    if (b.untilTurn !== undefined && s.turn >= b.untilTurn) continue;
    if (b.objId) {
      const o = s.objectives.find((x) => x.id === b.objId);
      if (o && (b.untilTurn !== undefined || o.controller === p) && unitInRange(s, T, o)) return true;
    }
    const t = b.terrain !== undefined ? s.terrain[b.terrain] : undefined;
    if (t && alive(T).some((n) => bodyTouchesPoly(n, 3, t.poly))) return true;
  }
  // Avatars of Decay: enemy units within 6" of that Plague Legions unit this phase
  if (boardUnits(s, p).some((f) => marked(f, 'Avatars of Decay', p) && unitDistance(f, T) <= 6 + 1e-6)) return true;
  // Visions of Virulence: units enfeebled by the bearer's Pestilent Fallout
  if (marked(T, 'Enfeebled', p) && boardUnits(s, p).some((f) => f.enhancements.some((e) => e.name === 'Visions of Virulence'))) return true;
  return false;
}

/** The army's chosen Plague (Nurgle's Gift, or Manifold Maladies' newest pick). */
export const chosenPlague = (s: GameState, p: PlayerId) => s.players[p].plague;

/** Pick a second Plague: for the whole army, or (`by`) for the enemy units in this unit's Contagion Range. */
function askPlague(s: GameState, p: PlayerId, rule: string, text: string, by?: string) {
  const ids = PLAGUE_IDS.filter((k) => k !== chosenPlague(s, p) && k !== s.players[p].extraPlague);
  askPick(s, { rule, key: 'plague', player: p, text, of: 'option', ids, names: Object.fromEntries(ids.map((k) => [k, `${PLAGUES[k].name}: ${PLAGUES[k].text}`])), by });
}
onPick('plague', (s, [id], { rule, player, by }) => {
  if (by) unitById(s, by).plagueExtra = id; else s.players[player].extraPlague = id;
  log(s, `${rule}: ${PLAGUES[id].name}`, 'info', player);
});

/** Plagues whose effects T has now. */
export function plaguesOn(s: GameState, T: UnitState): string[] {
  const p = other(T.owner);
  const out = new Set<string>();
  if (marked(T, 'All Plagues', p)) PLAGUE_IDS.forEach((k) => out.add(k)); // Death's Heads
  if (!isAfflicted(s, T)) return [...out];
  const P = s.players[p];
  if (P.plague) out.add(P.plague);
  if (P.extraPlague) out.add(P.extraPlague); // Final Ingredient
  // Cornucophagus / Host of the Hybridised Pox: within Contagion Range of that unit
  for (const u of boardUnits(s, p)) if (u.plagueExtra && inContagionOf(s, u, T)) out.add(u.plagueExtra);
  return [...out];
}

/** What Afflicted and the Plagues do to unit u (effects.ts collects these with the unit's other effects). */
export function dgEffects(s: GameState, u: UnitState): { e: Effect; label: string; holder: UnitState }[] {
  if (!onBoard(u)) return [];
  const p = other(u.owner);
  if (!dgArmy(s, p) && !(u.timed ?? []).some((t) => t.by === p && (t.mark === 'Afflicted' || t.mark === 'All Plagues'))) return [];
  const out: { e: Effect; label: string; holder: UnitState }[] = [];
  if (isAfflicted(s, u)) out.push({ e: { toughness: -1 }, label: 'Afflicted', holder: u });
  for (const k of plaguesOn(s, u)) for (const e of PLAGUES[k].effects) out.push({ e, label: PLAGUES[k].name, holder: u });
  return out;
}

/** A Plague was picked (Nurgle's Gift at the start, Manifold Maladies each battle round). */
export function setPlague(s: GameState, p: PlayerId, id: string) {
  if (PLAGUES[id]) s.players[p].plague = id;
}

/** The bot's Plague: Rattlejoint Ague against armoured armies, Skullsquirm Blight against hordes and shooting armies. */
export function botPlague(s: GameState, p: PlayerId): string {
  const foes = s.units.filter((u) => u.owner !== p && u.status !== 'destroyed');
  const goodSave = foes.filter((u) => alive(u).some((m) => m.profile.Sv <= 3)).length;
  return goodSave * 2 >= foes.length ? 'rattlejoint' : 'skullsquirm';
}

// ---------- detachment rules on the clock ----------

const NEAR = 'Enemy units within its Contagion Range have this Plague too, until the end of the battle';
/** Start of the battle: Cornucophagus picks its Plague. */
export function dgBattleStart(s: GameState) {
  for (const u of s.units) if (u.enhancements.some((e) => e.name === 'Cornucophagus')) askPlague(s, u.owner, 'Cornucophagus', NEAR, u.id);
}
/** Host of the Hybridised Pox. */
export const unitPlague = (s: GameState, u: UnitState, label: string) => askPlague(s, u.owner, label, NEAR, u.id);

/** Start of each battle round: Miasmic Bombardment (Mortarion's Hammer). */
export function dgRoundStart(s: GameState) {
  for (const p of [0, 1] as PlayerId[]) {
    if (!activeRules(s, p).includes('Mortarion’s Hammer')) continue;
    const mine = boardUnits(s, p);
    const far = boardUnits(s, other(p)).filter((e) => mine.every((f) => unitDistance(e, f) > 12 + 1e-6));
    askPick(s, { rule: 'Miasmic Bombardment', player: p, text: 'Afflicted this battle round', of: 'unit', ids: dearest(far), n: bySize(s, p, [1, 2, 3]) });
  }
}
onPick('Miasmic Bombardment', (s, ids, { player }) => {
  for (const id of ids) addTimed(s, unitById(s, id), { e: {}, label: 'Miasmic Bombardment', until: 'endOfNextTurn', by: player, mark: 'Afflicted' });
  log(s, `Miasmic Bombardment: Afflicted this battle round: ${ids.map((id) => unitById(s, id).name).join(', ')}`, 'info', player);
});

/** Deadly Vectors on each Afflicted unit in turn. A total over 6 lets the unit off, so that is what the Death Guard player may Command Re-roll. */
function deadlyVectors(s: GameState, ids: string[]) {
  const dg = other(s.active);
  while (ids.length) {
    const e = unitById(s, ids.shift()!);
    if (!alive(e).length) continue;
    const below = alive(e).length * 2 < e.startingStrength;
    let r = rollN(s, 2);
    const label = `Deadly Vectors on ${e.name}${below ? ' (-1)' : ''}`;
    const bad = { op: 'gt' as const, n: 6, adj: below ? -1 : 0 };
    if (openCrTest(s, { player: dg, test: 'vectors', unitId: e.id, label, dice: r, bad, below, queue: [...ids] })) return;
    r = crTest(s, dg, label, r, (sum) => sum - (below ? 1 : 0) > 6);
    finishVectors(s, e, r, below);
  }
}

function finishVectors(s: GameState, e: UnitState, r: number[], below: boolean) {
  const dg = other(s.active);
  const v = r[0] + r[1] - (below ? 1 : 0);
  if (v > 6) { log(s, `Deadly Vectors: ${e.name} rolled [${r.join('+')}]${below ? ' -1' : ''} = ${v}`, 'roll', dg); return; }
  const n = rollExpr(s, 'D3').total;
  log(s, `Deadly Vectors: ${e.name} rolled [${r.join('+')}]${below ? ' -1' : ''} = ${v} → ${n} mortal wound(s)`, 'roll', dg);
  applyMortalWounds(s, e, n, 'Deadly Vectors');
}

onCrTestDone('vectors', (s, w) => { finishVectors(s, unitById(s, w.unitId), w.dice, !!w.below); deadlyVectors(s, w.queue ?? []); });

/** Start of the Command phase of the active player: Deadly Vectors (the Death Guard's opponent), Numberless Horde. */
export function dgCommandStart(s: GameState) {
  const a = s.active;
  const dg = other(a);
  if (activeRules(s, dg).includes('Death Lord’s Chosen')) deadlyVectors(s, boardUnits(s, a).filter((x) => isAfflicted(s, x)).map((x) => x.id));
  const P = s.players[a];
  if (activeRules(s, a).includes('Shamblerot Vectorium') && P.poxTemplate && bySize(s, a, [[2, 3], [2, 3, 4], [2, 3, 4, 5]]).includes(s.round)) {
    const u: UnitState = structuredClone(P.poxTemplate);
    u.id = `pox${s.units.length}`;
    u.models.forEach((m, i) => { m.id = `${u.id}-m${i}`; });
    u.status = 'reserves';
    s.units.push(u);
    log(s, 'Numberless Horde: a new Poxwalkers unit (10 models) waits in Strategic Reserves', 'info', a);
  }
}

/** End of the Command phase: Worldblight (Virulent Vectorium) secures objectives Death Guard units hold. */
export function dgCommandEnd(s: GameState) {
  const p = s.active;
  if (!activeRules(s, p).includes('Virulent Vectorium')) return;
  const P = s.players[p];
  for (const o of s.objectives) {
    if (o.controller !== p || !boardUnits(s, p).some((u) => u.factionKeywords.includes('DEATH GUARD') && unitInRange(s, u, o))) continue;
    o.secured = p;
    P.blight = [...(P.blight ?? []).filter((b) => b.objId !== o.id || b.untilTurn !== undefined), { objId: o.id }];
    log(s, `Worldblight: objective ${o.id} is secured; enemy units in range of it are Afflicted`, 'info', p);
  }
}

/** End of each phase: Grotesque Regeneration (Beasts of Nurgle). */
export function dgPhaseEnd(s: GameState) {
  for (const u of boardUnits(s)) {
    if (!hasAb(u, 'Grotesque Regeneration')) continue;
    for (const m of alive(u)) if (m.wounds < m.profile.W && /^beasts of nurgle$/i.test(m.source ?? '')) { m.wounds = m.profile.W; log(s, `Grotesque Regeneration: ${m.name} regains all lost wounds`, 'info', u.owner); }
  }
}

// ---------- stratagems and abilities that pick a place ----------

/** Signal Pox: an objective within 30" of the Lord of Virulence (the most enemy points in range first): Afflicted until your next turn. */
export function signalPox(s: GameState, u: UnitState, label: string) {
  const near = s.objectives.filter((o) => alive(u).some((m) => dist(m, o) <= 30 + 1e-6));
  const score = (o: (typeof near)[number]) => boardUnits(s, other(u.owner)).filter((e) => unitInRange(s, e, o)).reduce((a, e) => a + e.pts, 0);
  if (!near.length) log(s, `${label}: no objective within 30"`, 'info', u.owner);
  askPick(s, { rule: label, key: 'signalPox', player: u.owner, text: 'Enemy units in range of it are Afflicted until your next turn', of: 'objective', ids: near.sort((a, b) => score(b) - score(a)).map((o) => o.id), by: u.id });
}
const blight = (s: GameState, p: PlayerId, at: { objId?: string; terrain?: number }) => { s.players[p].blight = [...(s.players[p].blight ?? []), { ...at, untilTurn: s.turn + 2 }]; };
onPick('signalPox', (s, [id], { rule, player }) => { blight(s, player, { objId: id }); log(s, `${rule}: enemy units within range of objective ${id} are Afflicted until your next turn`, 'info', player); });

/** Blighted Land: a terrain feature within 24" (the most enemy points within 3" first): Afflicted until your next turn. */
export function blightedLand(s: GameState, u: UnitState, label: string) {
  const foes = boardUnits(s, other(u.owner));
  const idx = s.terrain.map((t, i) => ({ t, i })).filter(({ t }) => alive(u).some((m) => circleTouchesPoly(m, 24, t.poly)));
  const there = (i: number) => foes.filter((e) => alive(e).some((n) => bodyTouchesPoly(n, 3, s.terrain[i].poly)));
  const score = (i: number) => there(i).reduce((a, e) => a + e.pts, 0);
  if (!idx.length) log(s, `${label}: no terrain feature within 24"`, 'info', u.owner);
  const all = idx.map(({ i }) => i).sort((a, b) => score(b) - score(a)), used = all.filter((i) => score(i) > 0);
  // (a terrain feature nobody stands at is worth nothing: they are offered only when there is no other)
  const ids = (used.length ? used : all.slice(0, 1)).map(String);
  askPick(s, { rule: label, key: 'blightedLand', player: u.owner, text: 'A terrain feature: enemy units within 3" of it are Afflicted until your next turn', of: 'option', ids, names: Object.fromEntries(ids.map((i) => [i, `The terrain at ${there(Number(i)).map((e) => e.name).join(', ')}`])), by: u.id });
}
onPick('blightedLand', (s, [i], { rule, player }) => { blight(s, player, { terrain: Number(i) }); log(s, `${rule}: enemy units within 3" of ${s.terrain[Number(i)].label ?? 'that terrain feature'} are Afflicted until your next turn`, 'info', player); });

const afflictedAt = (s: GameState, p: PlayerId, id: string) => { const o = s.objectives.find((x) => x.id === id)!; return boardUnits(s, other(p)).filter((e) => isAfflicted(s, e) && unitInRange(s, e, o)); };
/** Eyestinger Storm: every Afflicted enemy unit within range of one objective takes a Battle-shock test. */
export function eyestingerStorm(s: GameState, u: UnitState, label: string) {
  const n = (id: string) => afflictedAt(s, u.owner, id).length, ids = s.objectives.map((o) => o.id).filter(n).sort((a, b) => n(b) - n(a));
  if (!ids.length) log(s, `${label}: no Afflicted enemy unit within range of an objective`, 'info', u.owner);
  askPick(s, { rule: label, key: 'eyestinger', player: u.owner, text: 'Afflicted enemy units in range of it take a Battle-shock test', of: 'objective', ids, by: u.id });
}
onPick('eyestinger', (s, [id], { rule, player }) => { for (const e of afflictedAt(s, player, id)) shockTest(s, e, 0, rule); });

/** Final Ingredient: the army gains another Plague. */
export const extraPlague = (s: GameState, p: PlayerId, label: string) => askPlague(s, p, label, 'Afflicted enemy units have this Plague too, until the end of the battle');

/** Mobile Vector: a friendly unit within 2" this lone CHARACTER can lead (not Battle-shocked, not already led). */
export const canJoinNow = (u: UnitState, x: UnitState) => x.id !== u.id && !x.battleShocked && x.sources.length === 1 && (u.leads ?? []).includes(x.sources[0])
  && alive(u).every((m) => alive(x).some((n) => baseDist(m, n) <= 2 + 1e-6));

export function attachNear(s: GameState, u: UnitState, f: UnitState, label: string) {
  for (const m of u.models) m.isBodyguard = false;
  for (const m of f.models) m.isBodyguard = true;
  f.models.push(...u.models);
  f.sources.push(...u.sources);
  f.abilities.push(...u.abilities.map((a) => ({ ...a, model: a.model ?? u.sources[0] })));
  f.enhancements.push(...u.enhancements);
  f.keywords = [...new Set([...f.keywords, ...u.keywords])];
  f.pts += u.pts;
  f.isWarlordUnit ||= u.isWarlordUnit;
  f.startingStrength += u.models.length;
  log(s, `${label}: ${u.name} now leads ${f.name}`, 'info', u.owner);
  f.name = `${u.name} + ${f.name}`;
  s.units = s.units.filter((x) => x.id !== u.id);
}

/** Putrid Detonation: the units its Deadly Demise hurt are Afflicted until the start of your next turn. */
export function putridHit(s: GameState, u: UnitState, v: UnitState) {
  if (u.putrid && v.owner !== u.owner) addTimed(s, v, { e: {}, label: 'Putrid Detonation', until: 'nextTurnStart', by: u.owner, mark: 'Afflicted' });
}

// ---------- movement and placement ----------

/** Deep Strike distance from enemy unit e for a model of u set up at pt: Death Approaches (6" from Afflicted units in
 *  the Movement phase), Beckoning Blight (Plague Legions wholly within 12" of the bearer: 6"). Null: the usual distance. */
export function dsKeep(s: GameState, u: UnitState, e: UnitState, pt: Pt, m: ModelState): number | null {
  if (hasAb(u, 'Death Approaches') && s.phase === 'movement' && isAfflicted(s, e)) return 6;
  if (u.factionKeywords.includes('PLAGUE LEGIONS') && boardUnits(s, u.owner).some((f) => f.enhancements.some((x) => x.name === 'Beckoning Blight') && alive(f).some((n) => dist(pt, n) + m.r <= 12 + 1e-6))) return 6;
  return null;
}

/** Putrefying Stink: enemy models cannot start or end an Advance move within 9" of a Foul Blightspawn. */
export function stinkBlocks(s: GameState, u: UnitState, m: ModelState, from: Pt, to: Pt): boolean {
  const near = (p: Pt, n: ModelState) => gap(bodyAt(m, p), n) <= 9 + 1e-6;
  return boardUnits(s, other(u.owner)).some((e) => hasAb(e, 'Putrefying Stink') && alive(e).some((n) => n.source === 'Foul Blightspawn' && (near(from, n) || near(to, n))));
}

/** Leechspore Eruption: the most wounded model of the unit rolls one D6 per lost wound (up to 6); each 5+ is a mortal
 *  wound on the target and heals that model. */
export function leechspore(s: GameState, u: UnitState, target: UnitState, label: string) {
  const m = alive(u).filter((x) => x.wounds < x.profile.W).sort((x, y) => (y.profile.W - y.wounds) - (x.profile.W - x.wounds))[0];
  const dice = m ? rollN(s, Math.min(6, m.profile.W - m.wounds)) : [];
  const n = Math.min(6, dice.filter((v) => v >= 5).length);
  log(s, `${label}: rolled [${dice.join(' ')}] → ${target.name} suffers ${n} mortal wound(s)${m && n ? `, ${m.name} regains ${n}` : ''}`, 'roll', u.owner);
  if (n) { applyMortalWounds(s, target, n, label); if (m) m.wounds = Math.min(m.profile.W, m.wounds + n); }
}
