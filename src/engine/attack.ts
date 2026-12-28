// Making Attacks (04) + Attack Sequence (05), resolved stage by stage so the UI can show every roll.
import { flameTint, weaponFx, weaponPow } from './weaponFx';
import { addMod, combatMods, runPoolFinishers, type CombinedMods } from './combatMods';
import { assaultWeapons, emit, rescueDie, targetBlock } from './events';
import { RULES } from './config';
import { d6, exprAverage, rollExpr, rollN } from './dice';
import { baseDist, clamp, coherencyProblems, gap, reachOf } from './geometry';
import { alive, boardUnits, canUseStratagem, emitReact, unitDistance, engagedEnemies, hasKw, isEngaged, log, onlyFortifications, pushFx, modelEngagedWith, onBoard, other, playsItself, spendStratagem, unitById, usualModel, wantsCR } from './state';
import type {
  AttackReport, AttackSession, Die, GameState, ModelProfileData, ModelState, Pool, Pt, UnitState, WeaponData, WeaponProfileData,
} from './types';
import { abilitiesOf, condApplies, getAbility, hasAbility, isMelee } from './weapons';
import { modelTouchesObjective, objectivePolys, onUnitDestroyed } from './missions';
import { isMV } from './pathing';
import { hasCover, modelVisible, nearEnough, unitVisibleTo } from './visibility';

import {
  addToExpr, applyAttackEffects, applyLateEffects, canDo, everyTargetWeapons, fxKey, givenTo, grants, heldWeapons, incomingFor, effectsFor, isRiled, killDemiseOn, demiseSure, modelDefence, offenceFor, profileNow, targetHasCover, targetHasStealth,
  rangeNow, unitFlags, unitGrants, useNegate,
} from '../rules-engine/effects';

/** A free "re-roll one hit, wound or damage roll" still unused (set by activations.ts): takes it and returns true. */
let freeDamageHook: ((s: GameState) => boolean) | null = null;
export const setFreeDamageHook = (h: (s: GameState) => boolean) => { freeDamageHook = h; };

export type ShootMode = 'normal' | 'assault' | 'closeQuarters' | 'indirect' | 'snap';

export interface ShootOptions {
  mode: ShootMode;
  useCloseQuarters?: boolean; // non-M/V models: fire close-quarters weapons instead of other guns
  profile?: Record<string, number>; // weapon name -> chosen profile index
  skipWeapons?: string[];
  models?: string[]; // only these models (destroyed models that shoot before being removed)
}

// ---------- helpers ----------

/** where a weapon's shots start: the models carrying it (six at most) and their base radius, for the battle effects */
function carriers(A: UnitState, ids?: string[]): { from?: Pt[]; r?: number } {
  const ms = (ids ?? []).map((id) => A.models.find((m) => m.id === id)).filter((m): m is ModelState => !!m).slice(0, 6);
  return ms.length ? { from: ms.map((m) => ({ x: m.x, y: m.y })), r: ms.reduce((a, m) => a + m.r, 0) / ms.length } : {};
}

export function targetToughness(u: UnitState, s?: GameState): number {
  const a = alive(u);
  const body = a.filter((m) => m.isBodyguard);
  const pool = body.length ? body : a;
  if (u.abilities.some((x) => x.name === 'Kill Team')) {
    const counts = new Map<number, number>();
    for (const m of pool) counts.set(m.profile.T, (counts.get(m.profile.T) ?? 0) + 1);
    const majority = Math.max(...counts.values());
    return Math.max(...[...counts].filter(([, n]) => n === majority).map(([t]) => t)) + (s ? unitFlags(s, u).toughness : 0);
  }
  return Math.max(...pool.map((m) => m.profile.T)) + (s ? unitFlags(s, u).toughness : 0);
}

export function woundNeed(S: number, T: number): number {
  if (S >= T * 2) return 2;
  if (S > T) return 3;
  if (S === T) return 4;
  if (S * 2 <= T) return 6;
  return 5;
}

const riled = isRiled;
/** The invulnerable save on the card against this kind of attack. */
export const cardInSv = (p: ModelProfileData, ranged: boolean) => (ranged ? p.InSv : p.InSvMelee ?? (p.InSvRanged ? null : p.InSv));
export const effectiveInSv = (s: GameState, u: UnitState, m: ModelState, ranged = true, psychic = false, attacker?: UnitState) => {
  const best = Math.min(m.shadowFieldDown ? 7 : cardInSv(m.profile, ranged) ?? 7, riled(s, u) ? 5 : 7, modelDefence(s, u, m, ranged ? 'ranged' : 'melee', psychic, attacker).inv ?? 7);
  return best >= 7 ? null : best;
};

const buffCount = (u: UnitState, kind: string) => u.buffs.filter((b) => b.kind === kind).length;
/** The pluses and minuses to its Wound rolls from the quick buffs and from army rules. */
const woundMods = (A: UnitState, cm: CombinedMods) => [buffCount(A, 'wound+1') + cm.woundMod - cm.woundBad, cm.woundBad];
const has = (u: UnitState, kind: string) => u.buffs.some((b) => b.kind === kind);

/** skillBad / hitBad: the detrimental modifiers alone, which a [PSYCHIC] attack ignores (24.29) while keeping the good ones */
interface Mods { skillDelta: number; skillNotes: string[]; hit: number; hitNotes: string[]; skillBad: number; hitBad: number }

function finishPoolMods(p: WeaponProfileData, mods: Mods, psychic: boolean) {
  let skillDelta = mods.skillDelta;
  // 24.29 [PSYCHIC]: any or all modifiers to BS/WS and to the hit roll can be ignored: every detrimental one is (cover included)
  if (psychic) skillDelta -= mods.skillBad;
  const skill = p.skill === null ? null : clamp(p.skill + skillDelta, RULES.modifierCaps.bestSkill, RULES.modifierCaps.worstSkill);
  return { skill, hit: [mods.hit - mods.hitBad, psychic ? 0 : mods.hitBad] };
}

/** `p` = the profile as the rules change it; the pool shows the abilities printed on the card. */
function newPool(key: string, w: WeaponData, p: WeaponProfileData, target: UnitState, card = p): Pool {
  const tk = target.keywords;
  const sus = getAbility(p, 'sustained-hits', tk);
  const anti = Math.min(7, ...abilitiesOf(p).filter((a) => a.key === 'anti' && condApplies(a.cond, tk)).map((a) => a.on!));
  return {
    key, weapon: w.name, profile: { ...p, abilities: card.abilities }, models: 0, instances: [], attacks: 0, attackNote: '',
    skill: p.skill, skillNote: '', hitMod: 0, hitNote: '', autoHit: hasAbility(p, 'torrent', tk), noHitReroll: false,
    woundNeed: 4, woundMod: 0, woundNote: '', critWoundOn: Math.min(6, anti),
    sustained: sus ? (sus.value ?? '1') : null,
    lethal: hasAbility(p, 'lethal-hits', tk), devastating: hasAbility(p, 'devastating-wounds', tk), twinLinked: hasAbility(p, 'twin-linked', tk),
    precision: hasAbility(p, 'precision', tk), psychic: hasAbility(p, 'psychic'), ap: p.AP, damage: p.D, hazardous: hasAbility(p, 'hazardous'),
    hits: [], wounds: [], autoWounds: 0, saves: [], saveTargets: [], mortalFromDev: [], damageLines: [], killed: 0, done: false,
  };
}

function applyUnitBuffs(pool: Pool, u: UnitState) {
  if (u.buffs.some((b) => b.kind === 'lethal')) pool.lethal = true;
  if (u.buffs.some((b) => b.kind === 'devastating')) pool.devastating = true;
  if (u.buffs.some((b) => b.kind === 'sustained1') && !pool.sustained) pool.sustained = '1';
  const ap = u.buffs.filter((b) => b.kind === 'ap+1').length;
  if (ap) pool.ap = pool.ap - ap;
}

/** "Ignore any or all modifiers to BS/WS and the Hit roll": drop the bad ones once everything is folded in. */
function finishIgnore(pool: Pool, all = false) {
  // Unbowed Conviction: ignore every modifier to its rolls (saving throws excepted)
  if (all) { pool.ignoreHitMods = true; pool.ignoreWoundMods = true; }
  if (pool.psychic) pool.ignoreHitMods = true; // 24.29: bad modifiers to BS/WS and the Hit roll; those to the Wound roll stay
  addMod(pool, 'hit'); addMod(pool, 'wound');
  if (!pool.ignoreHitMods) return;
  if (pool.skill !== null && pool.profile.skill !== null) pool.skill = Math.min(pool.skill, pool.profile.skill);
}

// ---------- building pools ----------

export interface BuildResult { pools: Pool[]; notes: string[]; error?: string; held?: Map<string, string> } // held: weapons it cannot use now, and why

/** Powers of the C'tan: when it is selected to shoot in its own turn, the model picks up to two of these weapons for the phase. */
const isPower = (w: WeaponData) => w.profiles[0].abilities.includes("c'tan power");
const POWERS = 2;
function heldBack(s: GameState, u: UnitState): Map<string, string> {
  const held = heldWeapons(s, u);
  const powers = [...new Set(alive(u).flatMap((m) => m.weapons).filter(isPower).map((w) => w.name))];
  const why = s.active !== u.owner ? 'Only in your Shooting phase' : powers.filter((n) => u.weaponsFired.includes(n)).length >= POWERS ? 'Two powers a phase' : '';
  if (why) for (const n of powers) if (!u.weaponsFired.includes(n)) held.set(n, why);
  return held;
}
/** The enemy units it has attacked in this phase. */
const attackedNow = (s: GameState, u: UnitState) => (s.lastAct?.kind === 'attack' && s.lastAct.unitId === u.id && s.lastAct.turn === s.turn && s.lastAct.phase === s.phase ? s.lastAct.targets : []);

export function shootingModes(s: GameState, u: UnitState): ShootMode[] {
  if (!onBoard(u) || u.selectedToShoot || unitFlags(s, u).cannotShoot || (u.move === 'fallback' && !canDo(s, u, 'shootAfterFallBack') && !hasKw(u, 'TITANIC'))) return [];
  const held = heldBack(s, u);
  const weps = alive(u).flatMap((m) => m.weapons.filter((w) => !held.has(w.name)).flatMap((w) => w.profiles)).filter((p) => !isMelee(p));
  if (!weps.length) return [];
  const engaged = isEngaged(s, u) && !unitFlags(s, u).ignoreEngaged;
  const modes: ShootMode[] = [];
  if (engaged) {
    if (u.move !== 'advance' && (weps.some((p) => hasAbility(p, 'close-quarters')) || unitGrants(s, u, 'close-quarters', 'ranged') || alive(u).some(isMV))) modes.push('closeQuarters');
    return modes;
  }
  if (u.move === 'advance' && !canDo(s, u, 'shootAfterAdvance')) {
    if (riled(s, u) || weps.some((p) => hasAbility(p, 'assault')) || unitGrants(s, u, 'assault', 'ranged') || assaultWeapons(s, u)) modes.push('assault');
    return modes;
  }
  modes.push('normal');
  if (weps.some((p) => hasAbility(p, 'indirect-fire')) || unitGrants(s, u, 'indirect fire', 'ranged')) modes.push('indirect');
  return modes;
}

/** Which weapons are [CLOSE-QUARTERS] now, printed or by a rule (Blades of Asuryan). */
export const closeQuarters = (s: GameState, u: UnitState) => {
  const given = givenTo(s, u, 'close-quarters', 'ranged');
  return (m: ModelState, w: WeaponData) => hasAbility(w.profiles[0], 'close-quarters') || given(m, w);
};

/**
 * Firing Deck X (24.14): when the transport shoots, up to X ranged weapons of the models embarked within it shoot
 * too, from the transport (one weapon per model, the strongest first). They come in as extra shooters standing
 * where the transport's hull is.
 */
function firingDeck(s: GameState, A: UnitState, opt: ShootOptions): ModelState[] {
  const X = A.core.firingDeck;
  const hull = alive(A)[0];
  if (!X || !hull || opt.mode === 'closeQuarters') return [];
  const strength = (w: WeaponData) => { const p = w.profiles[0]; return (exprAverage(String(p.A)) || 1) * (p.S ?? 3) * (exprAverage(String(p.D)) || 1); };
  let left = X;
  const picks = s.units.filter((u) => u.status === 'embarked' && u.embarkedIn === A.id).flatMap((u) => alive(u))
    .map((m) => ({ m, w: m.weapons.filter((w) => !isMelee(w.profiles[0]) && !A.weaponsFired.includes(w.name)).sort((a, b) => strength(b) - strength(a))[0] }))
    .filter((x): x is { m: ModelState; w: WeaponData } => !!x.w)
    .sort((a, b) => strength(b.w) / (b.m.deckRoom ?? 1) - strength(a.w) / (a.m.deckRoom ?? 1))
    .filter(({ m }) => (m.deckRoom ?? 1) <= left && ((left -= m.deckRoom ?? 1), true));
  return picks.map(({ m, w }) => ({ ...m, x: hull.x, y: hull.y, r: hull.r, weapons: [w] }));
}

/** Has this model used that ranged weapon this phase? Each model picks its own target (04.02). */
const spent = (A: UnitState, m: ModelState, w: string) => A.weaponsFired.includes(w) && !A.gunsLeft?.[w]?.includes(m.id);

export function buildShootPools(s: GameState, attackerId: string, targetId: string, opt: ShootOptions): BuildResult {
  const A = unitById(s, attackerId);
  const T = unitById(s, targetId);
  const notes: string[] = [];
  const pools = new Map<string, Pool>();
  const tModels = alive(T);
  // All Is Rot: enemy units engaged only with that Plague Legions unit can still be shot
  // Steel Hammer: a TITANIC / SQUADRON unit shoots (Blast too) at a unit engaged only with itself
  const tFoes = engagedEnemies(s, T), atWalls = onlyFortifications(tFoes);
  const tEngaged = !atWalls && tFoes.some((f) => !unitFlags(s, f).allIsRot && !(f.id === A.id && (unitFlags(s, A).ignoreEngaged || unitFlags(s, A).noBigGunsPenalty)));
  const engagedWithTarget = engagedEnemies(s, A).some((e) => e.id === T.id);
  const tIsMV = tModels.some(isMV);
  const aFlags = unitFlags(s, A);
  const canShootIntoEngagement = aFlags.shootIntoEngagement > 0
    && unitDistance(A, T) <= aFlags.shootIntoEngagement + 1e-6
    && tFoes.some((f) => f.owner === A.owner);
  if (opt.mode !== 'closeQuarters' && tEngaged && !tIsMV && !canShootIntoEngagement) return { pools: [], notes, error: 'The target is engaged and cannot be shot (unless MONSTER / VEHICLE)' };
  if (opt.mode === 'closeQuarters' && !engagedWithTarget && !alive(A).some(isMV)) return { pools: [], notes, error: 'Close-quarters can only target a unit it is engaged with' };
  const T_T = targetToughness(T, s);
  const isOwnShootingPhase = s.phase === 'shooting' && A.owner === s.active;
  if (aFlags.cannotShoot) return { pools: [], notes, error: 'This unit is not eligible to shoot this phase' };

  // Advancing with [ASSAULT] weapons does not need Thrill Seekers, so no restriction then
  const thrill = targetBlock(s, A, T, 'shoot', opt.mode === 'assault');
  if (thrill) return { pools: [], notes, error: thrill };

  // Seal of Shrouding / Blazing Icon / Linebreaker Onslaught: enemy units cannot snap-shoot this unit
  if (opt.mode === 'snap' && unitFlags(s, T).noSnapTarget) return { pools: [], notes, error: 'This unit cannot be targeted by snap shooting' };
  const deck = opt.models ? [] : firingDeck(s, A, opt);
  // Battlesuit Support System: after a Fall Back only the models that carry it shoot
  const able = A.move === 'fallback' && !hasKw(A, 'TITANIC') && canDo(s, A, 'shootAfterFallBack') ? alive(A).filter((m) => canDo(s, A, 'shootAfterFallBack', m)) : alive(A);
  const shooters = opt.models ? A.models.filter((m) => opt.models!.includes(m.id)) : [...able, ...deck];
  const held = heldBack(s, A);
  const done = attackedNow(s, A).includes(T.id) ? everyTargetWeapons(s, A) : [];
  // Cartographic Data-leech: a bearer embarked within this TRANSPORT improves its Firing Deck weapons' BS by 1
  const leech = deck.length > 0 && s.units.some((x) => x.embarkedIn === A.id && x.status === 'embarked' && x.enhancements.some((e) => e.name === 'Cartographic Data-leech'));
  // each model needs its own line of sight and range to a model of the target (04.02); sight and cover are worked out once per model
  const perModel = (ask: (m: ModelState) => boolean) => { const known = new Map<ModelState, boolean>(); return (m: ModelState) => { if (!known.has(m)) known.set(m, ask(m)); return known.get(m)!; }; };
  const seesT = perModel((m) => tModels.some((t) => modelVisible(s, m, T, t, aFlags.ignoreLoneOperative)));
  const findsT = perModel((m) => tModels.some((t) => nearEnough(s, m, T, t, aFlags.ignoreLoneOperative)));
  const coverOf = perModel((m) => hasCover(s, m, T));
  const isCq = closeQuarters(s, A);
  for (const m of shooters) {
    const ranged = m.weapons.filter((w) => !isMelee(w.profiles[0]) && !/deathstrike missile/i.test(w.name) && !held.has(w.name) && !done.includes(w.name) && !(opt.skipWeapons ?? []).includes(w.name) && (!!opt.models || !spent(A, m, w.name)));
    const cqOnly = ranged.filter((w) => isCq(m, w));
    const others = ranged.filter((w) => !isCq(m, w));
    let chosen = ranged;
    if (!isMV(m)) {
      // a model shoots either its [CLOSE-QUARTERS] (pistol) weapons or its others, never both (24.07): once one kind
      // has fired at a target, only that kind can fire at another
      const all = m.weapons.filter((w) => !isMelee(w.profiles[0]));
      const firedCq = !opt.models && all.some((w) => isCq(m, w) && A.weaponsFired.includes(w.name));
      const firedOther = !opt.models && all.some((w) => !isCq(m, w) && A.weaponsFired.includes(w.name));
      if (opt.mode === 'closeQuarters') chosen = firedOther ? [] : cqOnly;
      else if (firedOther) chosen = others;
      else if (firedCq) chosen = cqOnly;
      // pistols only when chosen, or when the model carries no other gun (skipping its guns never fires its pistols instead)
      else chosen = opt.useCloseQuarters || !all.some((w) => !isCq(m, w)) ? cqOnly : others;
    }
    const damagedHit = A.core.damaged !== undefined && A.core.damagedHit !== false && m.wounds <= A.core.damaged;
    for (const w of chosen) {
      let pi = profileFor(w, T, opt.profile?.[w.name]);
      if (pi < 0) continue;
      if ((opt.mode === 'assault' || A.move === 'advance') && !canDo(s, A, 'shootAfterAdvance') && !riled(s, A) && !hasAbility(w.profiles[pi], 'assault')) {
        const assaultIdx = w.profiles.findIndex((q) => hasAbility(q, 'assault') && hunts(q, T));
        if (assaultIdx >= 0) pi = assaultIdx;
      }
      const card = w.profiles[pi];
      if (hasAbility(card, 'one-shot') && A.oneShotUsed.includes(w.name)) continue;
      const range = rangeNow(s, A, m, T, w, card);
      const d = Math.min(...tModels.map((t) => baseDist(m, t)));
      const fx = offenceFor(s, A, m, T, w, card, 'ranged', d);
      const psy = hasAbility(card, 'psychic') || grants(fx, 'psychic');
      const inc = incomingFor(s, A, T, 'ranged', card, psy);
      const p = profileNow(card, fx, inc);
      const cm = combatMods({ s, A, T, m, psychic: psy, mode: 'ranged', d, p, weapon: w.name });
      if ((opt.mode === 'assault' || A.move === 'advance') && !canDo(s, A, 'shootAfterAdvance') && !riled(s, A) && !hasAbility(p, 'assault') && !assaultWeapons(s, A) && !cm.assault) continue;
      const maxRange = opt.mode === 'snap' ? Math.min(range, RULES.snapShooting.range) : range;
      // Linked Fire (Fire Prism): range and visibility from another friendly FIRE PRISM the bearer can see; then 1 attack
      const linked = p.abilities.includes('linked fire') && (d > maxRange + 1e-6 || !seesT(m)) && s.units.some((f) => f.owner === A.owner && f.id !== A.id && onBoard(f)
        && alive(f).some((r) => /Fire Prism/i.test(r.source) && modelVisible(s, m, f, r) && tModels.some((t) => baseDist(r, t) <= maxRange + 1e-6 && modelVisible(s, r, T, t))));
      if (d > maxRange + 1e-6 && !linked) continue;
      if (d > unitFlags(s, T).targetableWithin + 1e-6) continue; // In the Shadow of Great Wings
      if (opt.mode === 'closeQuarters' && !isMV(m) && !engagedWithTarget) continue;
      if (hasAbility(p, 'blast') && tEngaged) continue;
      const indirect = opt.mode === 'indirect' && hasAbility(p, 'indirect-fire');
      if (indirect ? !findsT(m) : !linked && !seesT(m)) continue;

      const mods: Mods = { skillDelta: -cm.skillBonus, skillNotes: [...cm.skillNotes], hit: cm.hitMod, hitNotes: [...cm.hitNotes], skillBad: cm.skillBad, hitBad: cm.hitBad };
      // 24.18 (MFM v1.7): [IGNORES COVER] has no effect against a unit with Stealth
      const ignoresCover = !targetHasStealth(s, T, d) && (cm.ignoresCover || hasAbility(p, 'ignores-cover', T.keywords) || A.buffs.some((b) => b.kind === 'ignoresCover') || inc.some((i) => i.noCover));
      const cover = indirect || aFlags.givesCover || (!ignoresCover && (coverOf(m) || targetHasCover(s, T, d)));
      if (cover) { mods.skillDelta += 1; mods.skillBad += 1; mods.skillNotes.push('Cover −1 BS'); }
      if (leech && deck.includes(m)) { mods.skillDelta -= 1; mods.skillNotes.push('Cartographic Data-leech +1 BS'); }
      if (m.keywords.includes('TOWERING') && d <= RULES.plungingFire.toweringRange && !T.keywords.includes('AIRCRAFT')) { mods.skillDelta -= 1; mods.skillNotes.push('Plunging Fire +1 BS'); }
      const heavy = hasAbility(p, 'heavy') || cm.heavy;
      if (heavy && isOwnShootingPhase && !isEngaged(s, A) && A.setUpTurn !== s.turn && A.maxMoved <= RULES.heavyMaxMove + 1e-6) { mods.hit += 1; mods.hitNotes.push('Heavy +1'); }
      if (atWalls && !hasAbility(p, 'close-quarters')) { mods.hit -= 1; mods.hitBad -= 1; mods.hitNotes.push('Engaged with a Fortification −1'); }
      if (tIsMV && tEngaged && !(hasAbility(p, 'close-quarters') && engagedWithTarget)) { mods.hit -= 1; mods.hitBad -= 1; mods.hitNotes.push('Engaged MONSTER/VEHICLE target −1'); }
      if (opt.mode === 'closeQuarters' && isMV(m) && !aFlags.noBigGunsPenalty && !(hasAbility(p, 'close-quarters') && engagedWithTarget)) { mods.hit -= 1; mods.hitBad -= 1; mods.hitNotes.push('Big guns in combat −1'); }
      if (damagedHit) { mods.hit -= 1; mods.hitBad -= 1; mods.hitNotes.push('Damaged −1'); }
      const bh = buffCount(A, 'hit+1');
      if (bh) { mods.hit += bh; mods.hitNotes.push(`Buff +${bh}`); }
      for (const a of fx) {
        if (a.e.skill) { mods.skillDelta -= a.e.skill; if (a.e.skill < 0) mods.skillBad -= a.e.skill; mods.skillNotes.push(`${a.label} +${a.e.skill} BS`); }
        if (a.e.skillSet && p.skill !== null && p.skill > a.e.skillSet) { mods.skillDelta -= p.skill - a.e.skillSet; mods.skillNotes.push(`${a.label} BS ${a.e.skillSet}+`); }
      }
      const psychic = psy; // the weapon's own [PSYCHIC], or one an effect gives it
      const fm = finishPoolMods(p, mods, psychic);
      const half = d <= range / 2 + 1e-6 || fx.some((a) => a.e.halfRangeAlways);
      const key = [m.source, w.name, p.name, cover, half, fm.skill, fm.hit, fxKey(fx, inc), linked].join('|');
      let pool = pools.get(key);
      if (!pool) {
        pool = newPool(key, w, p, T, card);
        pool.skill = fm.skill;
        pool.cover = cover;
        pool.ignoresCover = ignoresCover;
        pool.skillNote = mods.skillNotes.join(' · ');
        for (const n of fm.hit) addMod(pool, 'hit', n);
        pool.hitNote = mods.hitNotes.join(' · ') + (psychic ? ' (Psychic: ignores negative modifiers)' : '');
        if (opt.mode === 'snap') { pool.hitOnly = aFlags.overwatchHitOn; pool.noHitReroll = true; pool.autoHit = false; pool.snap = true; pool.hitNote = `Snap Shooting: hits only on a ${pool.hitOnly < 6 ? `${pool.hitOnly}+` : 6} (not Critical, no re-rolls)`; }
        if (indirect) {
          pool.noHitReroll = true;
          const spotted = A.move === 'stationary' && s.units.some((f) => f.owner === A.owner && onBoard(f) && alive(f).some((fm2) => tModels.some((t) => modelVisible(s, fm2, T, t))));
          if (spotted) pool.minHitUnmodified = RULES.indirectFire.spottedStationaryHitOn; else pool.hitOnly = 6;
          pool.hitNote += spotted ? ' · Indirect (stationary and spotted): 1-3 fail' : ' · Indirect: hits only on a 6';
        }
        const melta = getAbility(p, 'melta', T.keywords);
        if (melta && half) pool.damage = addToExpr(p.D, Number(melta.value ?? 0));
        let strength = (p.S ?? 1) + cm.strengthBonus;
        pool.woundNeed = woundNeed(strength, T_T);
        applyCombatMods(pool, cm);
        const wm = buffCount(A, 'wound+1') + cm.woundMod;
        for (const n of woundMods(A, cm)) addMod(pool, 'wound', n);
        pool.woundNote = [`S${strength} vs T${T_T}`, ...(wm ? [`Buff ${wm > 0 ? '+' : ''}${wm}`] : []), ...cm.otherNotes].join(' · ');
        if (psy) pool.psychic = true;
        applyUnitBuffs(pool, A);
        runPoolFinishers({ s, A, T, m, psychic: psy, mode: 'ranged', d, p, weapon: w.name }, pool);
        applyAttackEffects(s, A, T, pool, fx, inc, 'ranged', d, T_T, woundNeed);
        finishIgnore(pool, unitFlags(s, A).ignoreMods || cm.ignoreMods);
        pools.set(key, pool);
      }
      pool.models += 1;
      (pool.fromIds ??= []).push(m.id);
      const extras: string[] = [];
      let flat = 0;
      const rf = getAbility(p, 'rapid-fire', T.keywords);
      if (rf && (half || fx.some((a) => a.e.rapidFireFullRange))) extras.push(rf.value ?? '1');
      const blast = getAbility(p, 'blast', T.keywords);
      const fives = unitFlags(s, T).blastProof ? 0 : Math.floor(tModels.length / 5);
      if (blast) flat += parseInt(blast.value ?? '1', 10) * fives;
      if (hasAbility(p, 'rapid-fire')) {
        for (const a of fx) if (a.e.rapidFireAttacks) flat += a.e.rapidFireAttacks;
      }
      flat += cm.attacksBonus;
      (pool.shooters ??= []).push(m.id);
      pool.instances.push(linked ? { A: '1', extras: [], flat: 0 } : { A: p.A, extras, flat });
    }
  }
  let list = [...pools.values()];
  // more powers switched on than it may still use: the ones that do the most to this target
  const powers = [...new Set(alive(A).flatMap((m) => m.weapons).filter(isPower).map((w) => w.name))], left = POWERS - powers.filter((n) => A.weaponsFired.includes(n)).length;
  const does = (n: string) => list.filter((p) => p.weapon === n).reduce((a, p) => a + expectedDamage(s, p, T).models, 0);
  for (const n of powers.filter((x) => list.some((p) => p.weapon === x)).sort((a, b) => does(b) - does(a)).slice(left)) held.set(n, 'Two powers a phase: switch another one off to use it');
  if (powers.length) list = list.filter((p) => !held.has(p.weapon));
  for (const pl of list) pl.attackNote = attackNote(pl);
  if (!list.length) notes.push('No weapon in range with the target visible');
  return { pools: list, notes, held };
}

export function meleeWeapons(m: ModelState): WeaponData[] {
  return m.weapons.filter((w) => isMelee(w.profiles[0]));
}

/** Models that carry the same melee weapons choose together: "Sergeant|Power fist|Astartes chainsword". */
const armKey = (m: ModelState) => [m.source, m.name, ...mainMelee(m).map((w) => w.name)].join('|');
/** The melee weapons a model picks one of (04.01); [EXTRA ATTACKS] ones come on top. */
const mainMelee = (m: ModelState) => meleeWeapons(m).filter((w) => w.profiles.length > 0 && !hasAbility(w.profiles[0], 'extra-attacks'));

/** The models of a unit that still have to choose between melee weapons, by kind. */
export function meleeArms(s: GameState, A: UnitState): { key: string; name: string; ids: string[]; weapons: WeaponData[] }[] {
  const fp = fightPartOf(s, A), out = new Map<string, { key: string; name: string; ids: string[]; weapons: WeaponData[] }>();
  for (const m of alive(A)) {
    const weapons = mainMelee(m), key = armKey(m);
    if (weapons.length < 2 || fp?.done.includes(m.id) || fp?.left[m.id]) continue;
    const g = out.get(key) ?? { key, name: m.name, ids: [], weapons };
    g.ids.push(m.id);
    out.set(key, g);
  }
  return [...out.values()];
}

/** May this profile attack that unit? One marked "Hunter: MONSTER/VEHICLE" only attacks those. */
export const hunts = (p: WeaponProfileData, T: UnitState) => abilitiesOf(p).every((a) => a.key !== 'hunter' || condApplies(a.cond, T.keywords));

/** The profile a weapon uses on that unit: the one picked, else its first that may attack it (-1: none may). */
export function profileFor(w: WeaponData, T: UnitState, picked = 0): number {
  const i = Math.min(picked, w.profiles.length - 1);
  return hunts(w.profiles[i], T) ? i : w.profiles.findIndex((p) => hunts(p, T));
}

function scoreMelee(p: WeaponProfileData, T: number) {
  const a = exprAverage(p.A);
  const hit = (7 - (p.skill ?? 4)) / 6;
  const wound = (7 - woundNeed(p.S ?? 1, T)) / 6;
  return a * hit * wound * (1 + -p.AP * 0.25) * exprAverage(p.D);
}

export function buildFightPools(s: GameState, attackerId: string, targetId: string, opt: { weapon?: string; /** the weapon of each kind of model (`meleeArms`) */ arms?: Record<string, string>; epicChallengeModel?: string; models?: string[]; profile?: Record<string, number>; split?: boolean } = {}): BuildResult {
  const A = unitById(s, attackerId);
  const T = unitById(s, targetId);
  const T_T = targetToughness(T, s);
  const pools = new Map<string, Pool>();
  const only = A.fightOnly && A.fightOnly.key === `${s.turn}:${s.phase}` ? A.fightOnly.models : undefined;
  const fp = !only ? fightPartOf(s, A) : undefined;
  const fighters = opt.models ? A.models.filter((m) => opt.models!.includes(m.id)) : only ? alive(A).filter((m) => only.includes(m.id)) : alive(A).filter((m) => !fp?.done.includes(m.id));
  // Angel's Sacrifice: models in Engagement Range of the taunting unit must attack it
  const taunters = unitFlags(s, T).taunt ? [] : engagedEnemies(s, A).filter((e) => unitFlags(s, e).taunt);
  const glamour = unitFlags(s, T).glamour;
  const reach3 = unitFlags(s, A).fightReach3 && engagedEnemies(s, A).some((e) => e.id === T.id);
  const sens = targetBlock(s, A, T, 'fight');
  if (sens) return { pools: [], notes: [], error: sens };
  for (const m of fighters) {
    const direct = modelEngagedWith(m, T) || (reach3 && alive(T).some((t) => baseDist(m, t) <= 3 + 1e-6));
    const behindFriend = !direct && boardUnits(s, A.owner).flatMap(alive).some((f) => f.id !== m.id && baseDist(m, f) <= 0.05 && alive(T).some((t) => baseDist(f, t) <= 0.05));
    if (!direct && !behindFriend) continue;
    if (taunters.some((e) => modelEngagedWith(m, e))) continue;
    if (glamour && engagedEnemies(s, A).some((e) => e.id !== T.id && e.factionKeywords.includes('SCINTILLATING LEGIONS') && modelEngagedWith(m, e))) continue;
    const d = Math.min(...alive(T).map((t) => baseDist(m, t)));
    const melee = meleeWeapons(m);
    const extra = melee.filter((w) => hasAbility(w.profiles[0], 'extra-attacks'));
    const normal = melee.filter((w) => !hasAbility(w.profiles[0], 'extra-attacks'));
    // 04.01: one melee weapon per model, chosen once; 04.02: its attacks may be split between the enemy units it is engaged with
    const carry = fp?.left[m.id];
    let main = carry ? normal.find((w) => w.name === carry.w) : normal.find((w) => w.name === (opt.arms?.[armKey(m)] ?? opt.weapon));
    const score = (w: WeaponData) => scoreMelee(w.profiles[Math.max(0, profileFor(w, T))], T_T);
    if (!main) main = [...normal].sort((a, b) => score(b) - score(a))[0];
    const mainA = opt.split && main ? profileNow(main.profiles[0], offenceFor(s, A, m, T, main, main.profiles[0], 'melee', d), []).A : '';
    const fixedA = /^\d+$/.test(mainA) ? +mainA : null;
    const engagedCount = engagedEnemies(s, A).filter((e) => modelEngagedWith(m, e)).length;
    const nHere = carry ? carry.n : opt.split && engagedCount > 1 && fixedA && fixedA >= 2 ? Math.ceil(fixedA / 2) : null;
    const use = [...(main ? [main] : []), ...(carry ? [] : extra)];
    if (!use.length) use.push({ name: 'Close combat weapon', profiles: [{ name: 'Close combat weapon', range: 'Melee', A: '1', skill: 4, S: m.profile.T, AP: 0, D: '1', abilities: [] }] });
    const damagedHit = A.core.damaged !== undefined && A.core.damagedHit !== false && m.wounds <= A.core.damaged;
    for (const w of use) {
      // a weapon with several profiles (strike / sweep) fights with the one picked, else the first
      const card = w.profiles[profileFor(w, T, opt.profile?.[w.name])];
      if (!card) continue;
      const fx = offenceFor(s, A, m, T, w, card, 'melee', d);
      const psy = hasAbility(card, 'psychic') || grants(fx, 'psychic');
      const inc = incomingFor(s, A, T, 'melee', card, psy);
      const p = profileNow(card, fx, inc);
      const cm = combatMods({ s, A, T, m, psychic: psy, mode: 'melee', d: 0, p, weapon: w.name });
      const mods: Mods = { skillDelta: -cm.skillBonus, skillNotes: [...cm.skillNotes], hit: cm.hitMod, hitNotes: [...cm.hitNotes], skillBad: cm.skillBad, hitBad: cm.hitBad };
      if (damagedHit) { mods.hit -= 1; mods.hitBad -= 1; mods.hitNotes.push('Damaged −1'); }
      // Shield of Honour: this model is engaged with that unit but attacks another one
      const shamed = engagedEnemies(s, A).some((e) => e.id !== T.id && unitFlags(s, e).shieldOfHonour && modelEngagedWith(m, e));
      if (shamed) { mods.hit -= 1; mods.hitBad -= 1; mods.hitNotes.push('Shield of Honour −1'); }
      const bh = buffCount(A, 'hit+1');
      if (bh) { mods.hit += bh; mods.hitNotes.push(`Buff +${bh}`); }
      for (const a of fx) {
        if (a.e.skill) { mods.skillDelta -= a.e.skill; if (a.e.skill < 0) mods.skillBad -= a.e.skill; mods.skillNotes.push(`${a.label} +${a.e.skill} WS`); }
        if (a.e.skillSet && p.skill !== null && p.skill > a.e.skillSet) { mods.skillDelta -= p.skill - a.e.skillSet; mods.skillNotes.push(`${a.label} WS ${a.e.skillSet}+`); }
      }
      const fm = finishPoolMods(p, mods, psy);
      const precision = opt.epicChallengeModel === m.id || cm.precision;
      const key = [m.source, w.name, p.name, fm.skill, fm.hit, precision, shamed, fxKey(fx, inc)].join('|');
      let pool = pools.get(key);
      if (!pool) {
        pool = newPool(key, w, p, T, card);
        for (const n of fm.hit) addMod(pool, 'hit', n);
        pool.skill = fm.skill; pool.hitNote = mods.hitNotes.join(' · ');
        pool.skillNote = mods.skillNotes.join(' · '); // the +1 WS of a rule or aura (it was set for shooting only, so a melee buff did not show)
        if (precision) pool.precision = true;
        let strength = (p.S ?? 1) + cm.strengthBonus;
        pool.woundNeed = woundNeed(strength, T_T);
        for (const n of woundMods(A, cm)) addMod(pool, 'wound', n);
        const notes = [`S${strength} vs T${T_T}`];
        if (hasAbility(p, 'lance', T.keywords) && A.chargedTurn === s.turn) { addMod(pool, 'wound', 1); notes.push('Lance +1'); }
        if (shamed) { addMod(pool, 'wound', -1); notes.push('Shield of Honour −1'); }
        notes.push(...cm.otherNotes);
        pool.woundNote = notes.join(' · ');
        applyCombatMods(pool, cm);
        if (psy) pool.psychic = true;
        applyUnitBuffs(pool, A);
        runPoolFinishers({ s, A, T, m, psychic: psy, mode: 'melee', d: 0, p, weapon: w.name }, pool);
        applyAttackEffects(s, A, T, pool, fx, inc, 'melee', d, T_T, woundNeed);
        finishIgnore(pool, unitFlags(s, A).ignoreMods);
        pools.set(key, pool);
      }
      pool.models += 1;
      (pool.fromIds ??= []).push(m.id);
      const isMain = !extra.includes(w);
      (pool.fightUse ??= []).push({ id: m.id, w: w.name, left: isMain && !carry && nHere !== null && fixedA ? fixedA - nHere : 0, extra: !isMain });
      const cleave = getAbility(p, 'cleave', T.keywords);
      const cleaveN = cleave ? parseInt(cleave.value ?? '1', 10) : 0;
      const damagedA = A.core.damagedMeleeA && A.core.damaged !== undefined && m.wounds <= A.core.damaged ? A.core.damagedMeleeA : 0;
      pool.instances.push({ A: isMain && nHere !== null ? String(nHere) : p.A, extras: [], flat: cleaveN * Math.floor(alive(T).length / 5) + cm.attacksBonus + damagedA });
    }
  }
  const list = [...pools.values()];
  for (const pl of list) pl.attackNote = attackNote(pl);
  return { pools: list, notes: list.length ? [] : ['No model is engaged with the target'] };
}

/** The parts of a fight already made by this unit in this phase (none while a fightOnly re-fight runs). */
function fightPartOf(s: GameState, A: UnitState) {
  const key = `${s.turn}:${s.phase}`;
  return A.fightPart && A.fightPart.key === key && !(A.fightOnly && A.fightOnly.key === key) ? A.fightPart : undefined;
}

/** Enemy units this unit's models can still attack: engaged with a model that has not used all its attacks (04.02). */
export function fightRemaining(s: GameState, A: UnitState): UnitState[] {
  const fp = fightPartOf(s, A);
  const mine = alive(A).filter((m) => !fp?.done.includes(m.id));
  return engagedEnemies(s, A).filter((e) => mine.some((m) => modelEngagedWith(m, e)));
}

/** Can the attacks of some model be split between `T` and another unit it is engaged with? */
export function fightCanSplit(s: GameState, A: UnitState, T: UnitState): boolean {
  const fp = fightPartOf(s, A);
  const enemies = engagedEnemies(s, A);
  return enemies.length > 1 && alive(A).some((m) => !fp?.done.includes(m.id) && !fp?.left[m.id] && modelEngagedWith(m, T)
    && enemies.filter((e) => modelEngagedWith(m, e)).length > 1
    && meleeWeapons(m).some((w) => !hasAbility(w.profiles[0], 'extra-attacks') && /^\d+$/.test(w.profiles[0].A) && +w.profiles[0].A >= 2));
}

/** After the attack of one part: remember which models are finished and what a split model still has to make. */
function recordFightUse(s: GameState, A: UnitState, pools: Pool[]) {
  const key = `${s.turn}:${s.phase}`;
  if (A.fightOnly && A.fightOnly.key === key) return;
  const fp = A.fightPart && A.fightPart.key === key ? A.fightPart : (A.fightPart = { key, done: [], left: {} });
  for (const pl of pools) for (const u of pl.fightUse ?? []) {
    if (u.extra) continue;
    if (u.left > 0) fp.left[u.id] = { w: u.w, n: u.left };
    else { delete fp.left[u.id]; if (!fp.done.includes(u.id)) fp.done.push(u.id); }
  }
}

/** The notes of an attack that changed its odds, by the stage they act at (the base numbers are left out). */
function attackChips(pools: Pool[]): AttackReport['chips'] {
  const out: AttackReport['chips'] = [];
  const plain = /^(\d+ models × A|S\d+ vs T|Attacks rolled|re-roll .*→|Command Re-roll .*→)/;
  let rapid = 0;
  const add = (stage: AttackReport['chips'][number]['stage'], text: string) => {
    const label = text.trim();
    if (!label || plain.test(label)) return;
    const rf = /^Rapid Fire ×(\d+)$/.exec(label);
    if (rf) { rapid += +rf[1]; return; } // one chip for the whole attack, however many weapon groups fired
    const short = label.length > 26 ? label.slice(0, 25) + '…' : label;
    if (!out.some((c) => c.label === short)) out.push({ stage, label: short });
  };
  for (const p of pools) {
    for (const part of p.attackNote.split(' · ')) add('attacks', part);
    for (const part of `${p.skillNote} · ${p.hitNote}`.split(' · ')) add('hit', part);
    if (p.rerollAllHits && !/re-roll hit/i.test(p.hitNote)) add('hit', 'Re-roll hits');
    else if (p.rerollHits1) add('hit', 'Re-roll hit 1s');
    if (p.sustained) add('hit', `Sustained Hits ${p.sustained}`);
    if (p.lethal) add('hit', 'Lethal Hits');
    if (p.critHitOn && p.critHitOn < 6) add('hit', `Critical hits on ${p.critHitOn}+`);
    if (p.autoHit && !p.hitOnly) add('hit', 'Torrent: hits automatically');
    for (const part of p.woundNote.split(' · ')) add('wound', part);
    if (p.twinLinked) add('wound', 'Twin-linked');
    if (p.rerollAllWounds) add('wound', 'Re-roll wounds');
    else if (p.rerollWounds12) add('wound', 'Re-roll wound 1s and 2s');
    else if (p.rerollWounds1) add('wound', 'Re-roll wound 1s');
    if (p.critWoundOn < 6) add('wound', `Critical wounds on ${p.critWoundOn}+`);
    if (p.devastating) add('save', 'Devastating Wounds');
    if (p.precision) add('save', 'Precision');
  }
  if (rapid) out.unshift({ stage: 'attacks', label: `Rapid Fire ×${rapid}` });
  return out.slice(0, 8);
}

function attackNote(p: Pool): string {
  const extra = p.instances.reduce((a, i) => a + i.flat, 0);
  const rf = p.instances.filter((i) => i.extras.length).length;
  return `${p.models} models × A${p.profile.A}${rf ? ` · Rapid Fire ×${rf}` : ''}${extra ? ` · +${extra} (Blast/Cleave)` : ''}`;
}

// ---------- expected value for previews ----------

export function expectedDamage(s: GameState, pool: Pool, target: UnitState): { attacks: number; hits: number; wounds: number; unsaved: number; models: number } {
  const attacks = pool.instances.reduce((a, i) => a + exprAverage(i.A) + i.extras.reduce((b, e) => b + exprAverage(e), 0) + i.flat + (pool.attackBonus ?? 0), 0);
  const pHit0 = pool.autoHit ? 1 : pool.hitOnly ? (7 - pool.hitOnly) / 6 : Math.max(1, Math.min(5, 7 - ((pool.skill ?? 7) - pool.hitMod))) / 6;
  // re-rolls: a failed (or a 1) hit is rolled again, which also brings more 6s
  const hitAgain = pool.autoHit ? 0 : pool.rerollAllHits ? 1 - pHit0 : pool.rerollHits1 ? 1 / 6 : 0;
  const pHit = pHit0 + hitAgain * pHit0;
  const pCrit = pool.autoHit ? 0 : (1 / 6) * (1 + hitAgain);
  const sus = pool.sustained ? exprAverage(pool.sustained) : 0;
  const hits = attacks * (pHit + pCrit * sus);
  const pW0 = Math.max(1, Math.min(5, 7 - (pool.woundNeed - pool.woundMod))) / 6;
  const pW = pW0 + (pool.rerollAllWounds ? 1 - pW0 : pool.rerollWounds12 ? Math.min(2 / 6, 1 - pW0) : pool.rerollWounds1 ? 1 / 6 : 0) * pW0;
  const lethal = pool.lethal ? attacks * pCrit : 0;
  const wounds = (hits - lethal) * pW + lethal;
  const m = usualModel(target) ?? target.models[0];
  if (!m || !m.profile) return { attacks: 0, hits: 0, wounds: 0, unsaved: 0, models: 0 };
  const sv = m.profile.Sv - pool.ap;
  const best = Math.min(sv, effectiveInSv(s, target, m, !isMelee(pool.profile)) ?? 7);
  const pFail = Math.min(1, Math.max(1 / 6, (best - 1) / 6));
  const unsaved = wounds * pFail;
  const dmg = Math.min(exprAverage(pool.damage), m.profile.W || 1);
  return { attacks, hits, wounds, unsaved, models: (unsaved * dmg) / (m.profile.W || 1) };
}

// ---------- what the screens pre-select (a person may change it) ----------

/** The profile of one weapon that does the most to the target, and how much the whole unit then does. A hazardous
 *  profile is never pre-selected over a safe one: that risk is the player's to take. */
function bestProfile(s: GameState, target: UnitState, w: WeaponData, build: (profile: number) => Pool[]) {
  const rated = w.profiles.map((p, i) => {
    const pools = build(i);
    // models slain first, unsaved wounds to tell equals apart; a weapon nobody in reach would use rates below any that is used
    const value = pools.some((x) => x.weapon === w.name) ? pools.reduce((a, x) => { const e = expectedDamage(s, x, target); return a + e.models + e.unsaved / 1000; }, 0) : -1;
    return { i, risky: hasAbility(p, 'hazardous'), value };
  });
  const safe = rated.filter((r) => !r.risky && r.value > 0);
  return (safe.length ? safe : rated).reduce((a, b) => (b.value > a.value ? b : a));
}

const byName = (ws: WeaponData[]) => [...new Map(ws.map((w) => [w.name, w])).values()];

/** Per ranged weapon with several profiles, the one to start with against this target. */
export function bestShootProfiles(s: GameState, attackerId: string, targetId: string, opt: ShootOptions): Record<string, number> {
  const T = unitById(s, targetId);
  const profile: Record<string, number> = {};
  for (const w of byName(alive(unitById(s, attackerId)).flatMap((m) => m.weapons)).filter((x) => !isMelee(x.profiles[0]) && x.profiles.length > 1)) {
    profile[w.name] = bestProfile(s, T, w, (i) => buildShootPools(s, attackerId, targetId, { ...opt, profile: { ...profile, [w.name]: i } }).pools).i;
  }
  return profile;
}

/** The melee weapon of each kind of model that carries a choice, and the profiles, to start with against this target. */
export function bestFightChoice(s: GameState, attackerId: string, targetId: string): { arms: Record<string, string>; profile: Record<string, number> } {
  const T = unitById(s, targetId), A = unitById(s, attackerId);
  const profile: Record<string, number> = {}, arms: Record<string, string> = {};
  const build = (pick: typeof arms, p: typeof profile) => buildFightPools(s, attackerId, targetId, { arms: pick, profile: p }).pools;
  for (const { key, weapons } of meleeArms(s, A)) {
    let most = -Infinity;
    for (const w of weapons) {
      const r = bestProfile(s, T, w, (i) => build({ ...arms, [key]: w.name }, { ...profile, [w.name]: i }));
      if (w.profiles.length > 1) profile[w.name] ??= r.i;
      if (r.value > most) { most = r.value; arms[key] = w.name; }
    }
  }
  for (const w of byName(alive(A).flatMap(meleeWeapons)).filter((x) => x.profiles.length > 1 && profile[x.name] === undefined)) {
    profile[w.name] = bestProfile(s, T, w, (i) => build(arms, { ...profile, [w.name]: i })).i;
  }
  return { arms, profile };
}

// ---------- running the session ----------

export function startAttack(s: GameState, kind: AttackSession['kind'], attackerId: string, targetId: string, pools: Pool[], opts: { free?: boolean } = {}) {
  const A = unitById(s, attackerId);
  // a weapon that attacks every eligible enemy unit is not done while one is left
  const every = kind === 'shoot' && !opts.free ? everyTargetWeapons(s, A) : [];
  const others = every.filter((w) => boardUnits(s, other(A.owner)).some((e) => e.id !== targetId && buildShootPools(s, A.id, e.id, { mode: shootingModes(s, A)[0] ?? 'normal' }).pools.some((p) => p.weapon === w)));
  if (kind === 'shoot' && !opts.free) for (const w of new Set(pools.map((p) => p.weapon))) {
    // the models of this weapon that this target was out of reach for keep it, if they can fire it at another enemy
    const now = new Set(pools.flatMap((p) => (p.weapon === w ? p.shooters ?? [] : [])));
    const rest = alive(A).filter((m) => !now.has(m.id) && m.weapons.some((x) => x.name === w) && !spent(A, m, w)).map((m) => m.id);
    const mode = shootingModes(s, A)[0] ?? 'normal';
    const reach = rest.length > 0 && boardUnits(s, other(A.owner)).some((e) => e.id !== targetId && buildShootPools(s, A.id, e.id, { mode, models: rest }).pools.some((p) => p.weapon === w));
    (A.gunsLeft ??= {})[w] = reach ? rest : [];
  }
  for (const p of pools) {
    let total = 0;
    const parts: string[] = [];
    p.attackRolls = [];
    for (const i of p.instances) {
      const a = rollExpr(s, i.A);
      const ex = i.extras.map((e) => rollExpr(s, e).total);
      total += a.total + ex.reduce((x, y) => x + y, 0) + i.flat + (p.attackBonus ?? 0);
      if (a.dice.length) { parts.push(`${i.A}=${a.total}`); p.attackRolls.push({ expr: i.A, total: a.total }); }
    }
    p.attacks = total;
    if (parts.length) p.attackNote += ` · Attacks rolled: ${parts.join(', ')}`;
    if (!p.attackRolls.length) delete p.attackRolls;
    if (hasAbility(p.profile, 'one-shot') && !A.oneShotUsed.includes(p.weapon)) A.oneShotUsed.push(p.weapon);
    if (kind === 'shoot' && !opts.free && !A.weaponsFired.includes(p.weapon) && !others.includes(p.weapon)) A.weaponsFired.push(p.weapon);
  }
  if (kind === 'shoot' || kind === 'overwatch') {
    A.shotTurn = s.turn;
  }
  const T = unitById(s, targetId);
  s.attack = {
    kind, attackerId, targetId, pools, idx: 0, stage: pools.length ? 'hit' : 'done', hazardousRolls: [], summary: [],
    aliveBefore: alive(T).map((m) => m.id), woundsBefore: alive(T).reduce((a, m) => a + m.wounds, 0),
    free: opts.free,
    timedAtStart: { a: A.timed?.length ?? 0, t: T.timed?.length ?? 0 },
  };
  // Nightforged Battery: ranged weapons re-roll a low number of attacks for free
  // … or against a unit marked by Overwhelming Generosity
  if (kind === 'shoot' && (unitFlags(s, A).rerollAttackRolls || (T.timed ?? []).some((t) => t.e.incoming?.rerollAttacks && t.by === A.owner && A.factionKeywords.includes('DEATH GUARD')))) {
    for (const p of s.attack.pools) for (const r of p.attackRolls ?? []) {
      if (r.rerolled || r.total >= exprAverage(r.expr)) continue;
      const again = rollExpr(s, r.expr).total;
      p.attacks += again - r.total;
      p.attackNote += ` · re-roll ${r.expr}: ${r.total}→${again}`;
      r.total = again; r.rerolled = true;
    }
  }
  // a low random number of attacks: the bot (or a player who turned it on) re-rolls the worst one
  const low = s.attack.pools.map((p, i) => ({ i, gap: attackRerollGap(p) })).filter((x) => x.gap >= 1).sort((a, b) => b.gap - a.gap)[0];
  if (low && wantsCR(s, A.owner, A)) rerollAttackCount(s, low.i);
  emit(s, 'targetChosen', { attackerId: s.attack.attackerId, targetId: s.attack.targetId });
  // "just after an enemy unit has selected its targets": that unit is the last one to act from now on
  if (!opts.free && !(s.lastAct?.kind === 'attack' && s.lastAct.unitId === A.id && s.lastAct.turn === s.turn && s.lastAct.phase === s.phase)) {
    s.lastAct = { unitId: A.id, owner: A.owner, kind: 'attack', turn: s.turn, phase: s.phase, targets: [], lost: [] };
  }
  for (const h of startHooks) h(s, s.attack);
}

/** How far below its average the worst random number of attacks of a pool is (0: nothing to re-roll). */
export function attackRerollGap(p: Pool): number {
  if (p.hits.length || !p.attackRolls) return 0;
  return Math.max(0, ...p.attackRolls.filter((r) => !r.rerolled).map((r) => exprAverage(r.expr) - r.total));
}

/** Command Re-roll: roll the worst random number of attacks of pool `idx` again (before its hit rolls). */
export function rerollAttackCount(s: GameState, idx: number): string | null {
  const at = s.attack!;
  const p = at.pools[idx];
  const A = unitById(s, at.attackerId);
  const why = canUseStratagem(s, A.owner, 'command-reroll', A);
  if (why) return why;
  const r = [...(p.attackRolls ?? [])].filter((x) => !x.rerolled).sort((a, b) => (a.total - exprAverage(a.expr)) - (b.total - exprAverage(b.expr)))[0];
  if (!r || p.hits.length) return 'No Attacks roll to re-roll';
  spendStratagem(s, A.owner, 'command-reroll', A);
  const again = rollExpr(s, r.expr).total;
  p.attacks += again - r.total;
  p.attackNote += ` · Command Re-roll ${r.expr}: ${r.total}→${again}`;
  log(s, `Command Re-roll Attacks ${p.weapon}: ${r.total}→${again}`, 'roll', A.owner);
  r.total = again;
  r.rerolled = true;
  return null;
}

/** Change one die of the current stage to a value ("change that roll to an unmodified 6", Miracle/Fate substitution). */
export function forceDie(s: GameState, stage: 'hit' | 'wound' | 'save', index: number, v: number) {
  const at = s.attack!;
  const p = at.pools[at.idx];
  if (stage === 'hit') { const d = p.hits[index]; p.hits[index] = { v, o: evalHit(p, v), rerolled: true, orig: d.v }; }
  else if (stage === 'wound') { const d = p.wounds[index]; p.wounds[index] = { v, o: evalWound(p, v), rerolled: true, orig: d.v }; }
  else if (stage === 'save') { const d = p.saves[index]; p.saves[index] = { v, o: 'pass', rerolled: true, orig: d.v }; }
}

export function evalHit(p: Pool, v: number): Die['o'] {
  if (v === 1) return 'miss';
  if (!p.snap && v >= (p.critHitOn ?? 6)) return 'crit';
  if (p.hitOnly) return v >= p.hitOnly ? 'hit' : 'miss';
  if (p.minHitUnmodified && v < p.minHitUnmodified) return 'miss';
  return v + p.hitMod >= (p.skill ?? 7) ? 'hit' : 'miss';
}

export function evalWound(p: Pool, v: number): Die['o'] {
  if (v === 1) return 'fail';
  if (v === 6 || v >= p.critWoundOn) return 'critWound';
  return v + p.woundMod >= p.woundNeed ? 'wound' : 'fail';
}

/** Defensive stratagems can be used after targets are picked, so they are folded in when the dice are rolled. */
function applyDefense(s: GameState, p: Pool) {
  if (p.defApplied) return;
  p.defApplied = true;
  const T = unitById(s, s.attack!.targetId);
  // stratagem effects (either side) used after the attack was declared
  const at0 = s.attack!.timedAtStart;
  if (at0) {
    const A0 = unitById(s, s.attack!.attackerId);
    const late = { attacker: (A0.timed ?? []).slice(at0.a), target: (T.timed ?? []).slice(at0.t) };
    if (late.attacker.length || late.target.length) applyLateEffects(s, A0, T, p, late, s.attack!.kind === 'fight' ? 'melee' : 'ranged', targetToughness(T, s), woundNeed);
  }
  // the Damage Lab's extras on the target
  const notes: string[] = [];
  if (has(T, 'enemyHit-1') && !p.autoHit && !p.ignoreHitMods) { addMod(p, 'hit', -1); notes.push('−1 Hit'); }
  if (has(T, 'enemyWound-1') && !p.ignoreWoundMods) { addMod(p, 'wound', -1); p.woundNote += ' · Extras −1'; }
  if (has(T, 'enemyAp-1') && p.ap < 0) { p.ap += 1; notes.push('AP worsened by 1'); }
  if (notes.length) p.hitNote = [p.hitNote, `Extras: ${notes.join(', ')}`].filter(Boolean).join(' · ');
}

export function rollHits(s: GameState) {
  const at = s.attack!;
  const p = at.pools[at.idx];
  applyDefense(s, p);
  if (p.autoHit) {
    p.hits = Array.from({ length: p.attacks }, () => ({ v: 0, o: 'auto' as const }));
  } else {
    p.hits = rollN(s, p.attacks).map((v) => ({ v, o: evalHit(p, v) }));
    const A = unitById(s, at.attackerId);
    if (p.hits.some((h) => h.o === 'miss')) {
      const rescued = rescueDie(s, A, 'hit', { need: p.skill ?? 3, best: !!(p.lethal || p.sustained), damage: exprAverage(p.damage), isCharacter: A.models.some((m) => m.isCharacter) });
      if (rescued !== null) {
        const missIdx = p.hits.findIndex((h) => h.o === 'miss');
        if (missIdx >= 0) p.hits[missIdx] = { v: rescued.v, o: evalHit(p, rescued.v), rerolled: true, orig: p.hits[missIdx].v };
      }
    }
    const all = p.rerollAllHits || A.buffs.some((b) => b.kind === 'rerollHits');
    const ones = p.rerollHits1 || A.buffs.some((b) => b.kind === 'rerollHits1');
    if (!p.noHitReroll && (all || ones)) offerReroll(s, p, 'hit', all ? 'all' : 'ones');
  }
  at.stage = 'wound';
}

/** The army-rule modifiers that change the pool itself: AP, re-rolls, weapon abilities, critical thresholds. */
function applyCombatMods(pool: Pool, cm: CombinedMods) {
  if (cm.apBonus) pool.ap -= cm.apBonus;
  if (cm.apWorsen) pool.ap = Math.min(0, pool.ap + cm.apWorsen);
  if (cm.rerollHits1) pool.rerollHits1 = true;
  if (cm.rerollWounds1) pool.rerollWounds1 = true;
  if (cm.rerollHits) pool.rerollAllHits = true;
  if (cm.rerollWounds) pool.rerollAllWounds = true;
  if (cm.lethal) pool.lethal = true;
  if (cm.devastating) pool.devastating = true;
  if (cm.critHitOn < (pool.critHitOn ?? 6)) pool.critHitOn = cm.critHitOn;
  if (cm.sustained && !pool.sustained) pool.sustained = cm.sustained;
  if (cm.critWoundOn && (!pool.critWoundOn || cm.critWoundOn < pool.critWoundOn)) pool.critWoundOn = cm.critWoundOn;
  if (cm.damageBonus) pool.damage = addToExpr(pool.damage, cm.damageBonus);
}

/** Dice an ability lets the attacker re-roll at this stage (01.05.02: a die is only ever re-rolled once). */
export function rerollable(p: Pool, d: Die): boolean {
  const r = p.reroll;
  return !!r && !d.rerolled && d.o !== 'auto' && (r.which === 'all' || d.v === 1 || (r.which === 'onesTwos' && d.v === 2));
}

/**
 * "You can re-roll the Hit roll": every failure is picked to begin with and re-rolled at once — unless the game
 * is set to let the attacker choose the dice (`pickRerolls`), e.g. to fish for a critical.
 */
function offerReroll(s: GameState, p: Pool, stage: 'hit' | 'wound', which: 'all' | 'ones' | 'onesTwos') {
  const dice = stage === 'hit' ? p.hits : p.wounds;
  p.reroll = { stage, which, picks: [] };
  const failed = (d: Die) => (stage === 'hit' ? d.o === 'miss' : d.o === 'fail');
  p.reroll.picks = dice.map((d, i) => (rerollable(p, d) && failed(d) ? i : -1)).filter((i) => i >= 0);
  // [LETHAL HITS] / [SUSTAINED HITS]: a plain hit is re-rolled too when fishing for a critical is worth more — a small
  // gun against a tank wounds on 6s, so a Lethal Hit (an automatic wound) beats keeping the hit
  if (stage === 'hit' && which === 'all') {
    const pw = Math.max(1, Math.min(5, 7 - (p.woundNeed - p.woundMod))) / 6;
    const sus = p.sustained ? (Number(/\d+/.exec(String(p.sustained))?.[0]) || 1.5) : 0;
    const critV = (p.lethal ? 1 : pw) + sus * pw;
    const critP = (7 - Math.min(6, p.critHitOn ?? 6)) / 6;
    const hitP = Math.max(0, Math.min(5, 7 - ((p.skill ?? 7) - p.hitMod))) / 6;
    const normP = Math.max(0, hitP - critP);
    if ((p.lethal || sus) && critP * critV + normP * pw > pw + 1e-9) {
      dice.forEach((d, i) => { if (d.o === 'hit' && rerollable(p, d) && !p.reroll!.picks.includes(i)) p.reroll!.picks.push(i); });
      p.reroll.picks.sort((a, b) => a - b);
    }
  }
  if (!dice.some((d) => rerollable(p, d))) p.reroll = undefined;
  // a person's ability re-roll waits for them (which dice, or none) when the screen asks for it (`pickRerolls`: not in Fast mode); a bot re-rolls at once
  else if (!s.pickRerolls || playsItself(s, unitById(s, s.attack!.attackerId).owner)) resolveReroll(s);
}

/** Pick / unpick one die for the pending ability re-roll. */
export function toggleRerollPick(s: GameState, i: number) {
  const p = s.attack?.pools[s.attack.idx];
  const r = p?.reroll;
  if (!p || !r) return;
  const d = (r.stage === 'hit' ? p.hits : p.wounds)[i];
  if (!d || !rerollable(p, d)) return;
  r.picks = r.picks.includes(i) ? r.picks.filter((x) => x !== i) : [...r.picks, i].sort((a, b) => a - b);
}

/** Keep the dice as rolled: the player does not use the pending ability re-roll. */
export function declineReroll(s: GameState) {
  const p = s.attack?.pools[s.attack.idx];
  if (p?.reroll) p.reroll = undefined;
}

/** Re-roll the picked dice of the pending ability re-roll. */
export function resolveReroll(s: GameState) {
  const p = s.attack?.pools[s.attack.idx];
  const r = p?.reroll;
  if (!p || !r) return;
  for (const i of r.picks) {
    if (r.stage === 'hit') p.hits[i] = reroll(s, p.hits[i], (v) => evalHit(p, v));
    else p.wounds[i] = reroll(s, p.wounds[i], (v) => evalWound(p, v));
  }
  p.reroll = undefined;
}

function reroll(s: GameState, d: Die, ev: (v: number) => Die['o']): Die {
  const v = d6(s);
  return { v, o: ev(v), rerolled: true, orig: d.v };
}

export function hitsForWounding(p: Pool, s: GameState) {
  let auto = 0;
  let rolls = 0;
  for (const d of p.hits) {
    if (d.o === 'miss') continue;
    if (d.o === 'crit' && p.lethal) auto += 1; else rolls += 1;
    if (d.o === 'crit' && p.sustained) rolls += rollExpr(s, p.sustained).total;
  }
  return { auto, rolls };
}

export function rollWounds(s: GameState) {
  const at = s.attack!;
  const p = at.pools[at.idx];
  const hw = hitsForWounding(p, s);
  let { auto, rolls } = hw;
  // Grot Shields: a Gretchin unit within 3" takes each hit as 1 mortal wound and the attack ends there
  const Tg = unitById(s, at.targetId);
  // Orks FAQ: hits of a [TORRENT] weapon come from no hit roll, so Grot Shields does not take them
  const grots = (auto || rolls) && at.kind === 'shoot' && !p.autoHit && hasKw(Tg, 'INFANTRY') && !hasKw(Tg, 'GRETCHIN') && Tg.factionKeywords.includes('ORKS')
    ? boardUnits(s, Tg.owner).find((g) => g.id !== Tg.id && unitFlags(s, g).shieldsNear > 0 && unitDistance(g, Tg) <= unitFlags(s, g).shieldsNear + 1e-6) : undefined;
  if (grots) {
    // MFM v1.7: one hit at a time becomes 1 mortal wound on the Gretchin; once they are destroyed the other hits go on
    const n = auto + rolls;
    let taken = 0;
    while (taken < n && alive(grots).length) { applyMortalWounds(s, grots, 1, 'Grot Shields'); taken++; }
    log(s, `Grot Shields: ${grots.name} takes ${taken} of ${n} hit(s) meant for ${Tg.name}`, 'info', Tg.owner);
    const fromAuto = Math.min(auto, taken);
    auto -= fromAuto; rolls -= taken - fromAuto;
  }
  // Mortal Thralls: no Wound roll; the DAMNED unit within 3" (visible to the attackers) takes the Damage as mortal wounds
  const T0 = unitById(s, at.targetId), A0 = unitById(s, at.attackerId);
  const thrall = rolls && unitFlags(s, T0).thralls
    ? boardUnits(s, T0.owner).find((d) => d.id !== T0.id && hasKw(d, 'DAMNED') && unitDistance(d, T0) <= 3 + 1e-6 && alive(A0).some((m) => unitVisibleTo(s, m, d))) : undefined;
  if (thrall) {
    let mw = 0;
    for (let i = 0; i < rolls; i++) mw += rollExpr(s, p.profile.D).total;
    log(s, `Mortal Thralls: ${rolls} attack(s) on ${T0.name} hit ${thrall.name} instead → ${mw} mortal wounds`, 'info', T0.owner);
    applyMortalWounds(s, thrall, mw, 'Mortal Thralls');
    rolls = 0;
  }
  p.autoWounds = auto;
  p.wounds = rollN(s, rolls).map((v) => ({ v, o: evalWound(p, v) }));
  const A = unitById(s, at.attackerId);
  if (p.wounds.some((w) => w.o === 'fail')) {
    const rescued = rescueDie(s, A, 'wound', { need: p.woundNeed, best: !!p.devastating, damage: exprAverage(p.damage), isCharacter: A.models.some((m) => m.isCharacter) });
    if (rescued !== null) {
      const failIdx = p.wounds.findIndex((w) => w.o === 'fail');
      if (failIdx >= 0) p.wounds[failIdx] = { v: rescued.v, o: evalWound(p, rescued.v), rerolled: true, orig: p.wounds[failIdx].v };
    }
  }
  const rrAll = p.twinLinked || p.rerollAllWounds || A.buffs.some((b) => b.kind === 'rerollWounds');
  const rr1 = p.rerollWounds1 || A.buffs.some((b) => b.kind === 'rerollWounds1');
  if (rrAll || rr1 || p.rerollWounds12) offerReroll(s, p, 'wound', rrAll ? 'all' : p.rerollWounds12 ? 'onesTwos' : 'ones');
  at.stage = 'save';
}

/** Command Re-roll on one die of the current stage. */
export function rerollOne(s: GameState, stage: 'hit' | 'wound' | 'save', index: number) {
  const at = s.attack!;
  const p = at.pools[at.idx];
  if (stage === 'hit') p.hits[index] = reroll(s, p.hits[index], (v) => evalHit(p, v));
  if (stage === 'wound') p.wounds[index] = reroll(s, p.wounds[index], (v) => evalWound(p, v));
  if (stage === 'save') {
    const d = p.saves[index];
    p.saves[index] = { v: d6(s), o: 'pass', rerolled: true, orig: d.v };
  }
}

// ----- saves & damage (05.03 / 05.04) -----

interface Group { char: boolean; models: ModelState[] }

export function allocationGroups(T: UnitState): Group[] {
  const a = alive(T);
  const groups: Group[] = [];
  const byKey = new Map<string, Group>();
  for (const m of a) {
    if (m.isCharacter) { groups.push({ char: true, models: [m] }); continue; }
    const k = `${m.profile.W}|${m.profile.Sv}|${m.profile.InSv}|${m.profile.InSvMelee}`;
    if (!byKey.has(k)) { const g = { char: false, models: [] as ModelState[] }; byKey.set(k, g); groups.push(g); }
    byKey.get(k)!.models.push(m);
  }
  const wounded = (g: Group) => g.models.some((m) => m.wounds < m.profile.W);
  const rank = (g: Group) => (g.char ? 2 : 0) + (wounded(g) ? 0 : 1);
  return groups.sort((x, y) => rank(x) - rank(y) || x.models[0].profile.W - y.models[0].profile.W || y.models[0].profile.Sv - x.models[0].profile.Sv);
}

const diceAvg = (t: string): number => {
  const m = /^(\d*)d(\d+)([+-]\d+)?$/i.exec(t.trim());
  return m ? (m[1] ? +m[1] : 1) * (+m[2] + 1) / 2 + (m[3] ? +m[3] : 0) : parseFloat(t) || 0;
};

/** How much a model's best weapon is worth keeping (attacks x damage x strength and AP); 0 = no weapon. */
export function weaponValue(m: ModelState): number {
  let best = 0;
  for (const w of m.weapons) for (const p of w.profiles) {
    best = Math.max(best, diceAvg(p.A) * diceAvg(p.D) * ((p.S ?? 4) + 2 * Math.abs(p.AP)));
  }
  return best;
}

/** Choose which model takes the next attack: a wounded one if any (05.04), otherwise one whose removal keeps the unit coherent, then the one with the weakest weapons. */
export function pickCasualty(u: UnitState, candidates: ModelState[], objectives: Pt[] = []): ModelState | undefined {
  const a = candidates.filter((m) => !m.dead);
  const wounded = a.find((m) => m.wounds < m.profile.W);
  if (wounded || a.length <= 1) return wounded ?? a[0];
  const all = alive(u);
  const c = { x: all.reduce((x, m) => x + m.x, 0) / all.length, y: all.reduce((y, m) => y + m.y, 0) / all.length };
  let best = a[0];
  let bestScore = -Infinity;
  for (const m of a) {
    const rest = all.filter((x) => x !== m);
    const broken = coherencyProblems(rest, RULES.coherency.near, RULES.coherency.max, rest.map((x) => x.r)).length;
    // a model standing on an objective stays as long as another one can go (the unit keeps holding it); the ones
    // furthest from any objective go first
    const dObj = objectives.length ? Math.min(...objectives.map((o) => Math.hypot(m.x - o.x, m.y - o.y) - m.r)) : 99;
    const holds = dObj <= RULES.objectiveMarkerRange ? 1 : 0;
    const score = -broken * 100000 - holds * 20000 + Math.min(dObj, 40) * 50 - weaponValue(m) * 10 + Math.hypot(m.x - c.x, m.y - c.y);
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

function pickModel(g: Group, u: UnitState, objectives: Pt[] = []): ModelState | undefined {
  return pickCasualty(u, g.models, objectives);
}

type TransportHook = (s: GameState, u: UnitState, m: ModelState) => void;
let transportHook: TransportHook | null = null;
export const onTransportDestroyed = (fn: TransportHook) => { transportHook = fn; };

/** Abilities that react to attacks and deaths register here (activations.ts), keeping this module free of them. */
export interface AttackInfo { hits: number; hitWeapons: string[]; destroyed: boolean; woundsLost: number; modelsKilled: number; killedCharacter: boolean; halved: boolean }
type AttackHook = (s: GameState, at: AttackSession, info: AttackInfo) => void;
type KillHook = (s: GameState, u: UnitState, m: ModelState, killerId?: string) => void;
type MortalHook = (s: GameState, u: UnitState, n: number) => void;
type StartHook = (s: GameState, at: AttackSession) => void;
const startHooks: StartHook[] = [];
const attackHooks: AttackHook[] = [];
const killHooks: KillHook[] = [];
const mortalHooks: MortalHook[] = [];
export const onAttackFinished = (fn: AttackHook) => { attackHooks.push(fn); };
export const onModelKilled = (fn: KillHook) => { killHooks.push(fn); };
export const onMortalWounds = (fn: MortalHook) => { mortalHooks.push(fn); };
export const onAttackStart = (fn: StartHook) => { startHooks.push(fn); };

/** The Deadly Demise of a model ("D3"), if it has the ability. */
export const demiseOf = (u: UnitState, m: ModelState) => m.deadlyDemise ?? (m.keywords.includes('VEHICLE') || m.keywords.includes('MONSTER') || u.models.length === 1 ? u.core.deadlyDemise || undefined : undefined);

export function killModel(s: GameState, u: UnitState, m: ModelState, killer?: string) {
  const dd0 = demiseOf(u, m);
  // Gateway Unto Damnation: Deadly Demise D3+3 once the bearer has destroyed an enemy unit
  const dd = u.enhancements.some((e) => e.name === 'Gateway Unto Damnation') && u.used?.everKilled && (m.isCharacter || m.keywords.includes('MONSTER')) ? 'D3+3' : dd0;
  const at = s.attack, pl = at?.pools[at.idx];
  const byWeapon = dd && at && pl && at.targetId === u.id ? killDemiseOn(s, unitById(s, at.attackerId), pl.weapon) : 6;
  const ddOn = dd ? Math.min(unitFlags(s, u).deadlyDemiseOn, byWeapon) : 6; // worked out while the model still stands
  m.dead = true;
  m.wounds = 0;
  (u.used ??= {}).lostModel = `${s.turn}:${s.phase}`;
  const kws = m.keywords ?? u.keywords ?? [];
  (s.modelDeaths ??= []).push({ turn: s.turn, owner: u.owner, character: m.isCharacter || kws.includes('CHARACTER'), W: m.profile.W });

  if ((u.transport && kws.includes('TRANSPORT')) || (kws.includes('CANIS REX') && !u.used?.hekhturSpawned)) transportHook?.(s, u, m);
  // Vengeance for the Omnissiah: a friendly ASTRA MILITARUM VEHICLE destroyed within 12"
  if (kws.includes('VEHICLE') && (u.factionKeywords ?? []).includes('ASTRA MILITARUM')) {
    for (const f of boardUnits(s, u.owner)) {
      if (f.abilities.some((a) => a.name === 'Vengeance for the Omnissiah') && alive(f).some((fm) => gap(fm, m) <= 12 + 1e-6)) (f.triggered ??= []).push('avengeVehicle');
    }
  }
  for (const x of alive(u)) if (x.diesWith && !alive(u).some((n) => n.name === x.diesWith && n.source === x.source)) { x.dead = true; x.wounds = 0; }
  if (!alive(u).length) {
    u.status = 'destroyed';
    u.lastStand = at?.targetId === u.id && at.aliveBefore ? [...at.aliveBefore] : [m.id];
    u.diedOn = s.objectives.filter((o) => o.controller === u.owner && modelTouchesObjective(m, o, objectivePolys(s, o))).map((o) => o.id);
    const hekhtur = s.units.find((x) => x.id === `${u.id}-hekhtur`);
    if (hekhtur && alive(hekhtur).length > 0) {
      log(s, `${u.name} destroyed${killer ? ' by ' + killer : ''} — Sir Hekhtur disembarks (unit not destroyed while Sir Hekhtur survives)`, 'kill');
    } else {
      s.destroyedByTurn.push({ turn: s.turn, owner: u.owner, unitId: u.id, strength: u.startingStrength, killerId: s.attack?.attackerId, phase: s.phase });
      onUnitDestroyed(s, u, s.attack?.attackerId);
      emit(s, 'unitDestroyed', { u, attackerId: s.attack?.attackerId });
      log(s, `${u.name} destroyed${killer ? ' by ' + killer : ''}`, 'kill');
    }
  }
  for (const h of killHooks) h(s, u, m, s.attack?.attackerId);
  if (dd) {
    // Vengeful Animus: no roll, it blows up anyway
    // Detonator (Deceptors): the opponent makes it explode without a roll
    // Disharmonisation Cascade: a reaction that lowers the roll needed (3+) instead of making it go off
    let need = ddOn;
    const reacted = !demiseSure(s, u, m) && emitReact(s, u.owner, 'deadlyDemise', { unitId: u.id, modelId: m.id });
    if (reacted) need = Math.min(ddOn, unitFlags(s, u).deadlyDemiseOn);
    const sure = demiseSure(s, u, m) || (reacted && need >= ddOn) || (!reacted && !m.keywords.includes('TITANIC') && emitReact(s, other(u.owner), 'enemyDeadlyDemise', { unitId: u.id, modelId: m.id }));
    const r = sure ? 6 : d6(s);
    if (r >= need) { // Warpfire Infusion: 5+ near a sorcerer
      log(s, `Deadly Demise (${dd}) from ${m.name}: ${sure ? 'it explodes' : 'rolled a 6!'}`, 'roll');
      // Machine Wrath: the wreck makes one last move before it blows
      emitReact(s, u.owner, 'deadlyDemiseSix', { unitId: u.id, modelId: m.id, six: true });
      const targets = s.units.filter((v) => v.id !== u.id && onBoard(v) && alive(v).some((n) => baseDist(n, m) <= RULES.deadlyDemiseRange));
      pushFx(s, { kind: 'explosion', at: { x: m.x, y: m.y }, range: RULES.deadlyDemiseRange, radius: RULES.deadlyDemiseRange + reachOf(m), hits: targets.length });
      for (const v of targets) {
        applyMortalWounds(s, v, rollExpr(s, dd).total, 'Deadly Demise');
        emit(s, 'deadlyDemiseHit', { u, v });
      }
    } else log(s, `Deadly Demise from ${m.name}: rolled ${r} (no explosion)`, 'roll');
  }
}

/** Lose wounds on one model with Feel No Pain. Returns wounds actually lost. */
function loseWounds(s: GameState, u: UnitState, m: ModelState, n: number, lines?: string[], kind: 'melee' | 'ranged' | 'mortal' = 'ranged', psychic = false): number {
  let lost = 0;
  const buffFnp = (u.buffs ?? []).some((b) => b.kind === 'fnp4') ? 4 : (u.buffs ?? []).some((b) => b.kind === 'fnp5') ? 5 : (u.buffs ?? []).some((b) => b.kind === 'fnp6') ? 6 : undefined;
  const fxFnp = modelDefence(s, u, m, kind, psychic, s.attack?.targetId === u.id ? unitById(s, s.attack.attackerId) : undefined).fnp ?? undefined;
  const fnp = [u.core?.fnp, buffFnp, fxFnp].filter((x): x is number => x !== undefined).reduce<number | undefined>((a, b) => (a === undefined ? b : Math.min(a, b)), undefined);
  const fnpRolls: number[] = [];
  for (let i = 0; i < n && !m.dead; i++) {
    if (fnp) { const r = d6(s); fnpRolls.push(r); if (r >= fnp) continue; }
    m.wounds -= 1;
    lost += 1;
    if (m.wounds <= 0) killModel(s, u, m);
  }
  if (lines && fnpRolls.length) lines.push(`Feel No Pain ${fnp}+: [${fnpRolls.join(' ')}]`);
  return lost;
}

export function applyMortalWounds(s: GameState, u: UnitState, n: number, source: string, maxModels?: number, preferChar?: boolean): number {
  if (n <= 0) return 0;
  const initialAlive = alive(u);
  if (!initialAlive.length) return 0;
  for (const h of mortalHooks) h(s, u, n);
  let killed = 0;
  let modelsHit = 0;
  let current: ModelState | undefined;
  const deadIds: string[] = [];
  for (let i = 0; i < n; i++) {
    if (!current || current.dead) {
      const a = alive(u);
      if (!a.length) break;
      if (maxModels !== undefined && modelsHit >= maxModels) break;
      const nonChar = a.filter((m) => !m.isCharacter);
      const pool = preferChar && a.some((m) => m.isCharacter) ? a.filter((m) => m.isCharacter) : nonChar.length ? nonChar : a;
      current = pickCasualty(u, pool, s.objectives);
      if (!current) break;
      modelsHit += 1;
    }
    loseWounds(s, u, current, 1, undefined, 'mortal');
    if (current.dead) {
      killed += 1;
      deadIds.push(current.id);
      current = undefined;
    }
  }
  const hitAt = alive(u)[0] ?? u.models.find((m) => m.dead);
  if (hitAt) pushFx(s, { kind: 'mortal', unitId: u.id, n, at: { x: hitAt.x, y: hitAt.y }, deadIds: deadIds.length ? deadIds : undefined });
  log(s, `${u.name} suffers ${n} mortal wounds (${source})${killed ? ` -> ${killed} slain` : ''}`, 'roll', u.owner);
  return killed;
}

/** End of the Wound roll step (MFM v1.7): Shambling Wall (Poxwalkers within 3" the attackers see: D Poxwalkers destroyed
 *  per wound) and Double-cross (a DRUKHARI unit engaged with the attackers: D mortal wounds per wound) take the wounds
 *  one by one until that unit is destroyed; damage beyond it is lost. [DEVASTATING WOUNDS] critical wounds are not taken.
 *  Returns how many wounds were taken (the last ones, so non-devastating critical wounds stay first). */
function woundsTakenByOthers(s: GameState, at: AttackSession, p: Pool, n: number): number {
  if (!n) return 0;
  const T = unitById(s, at.targetId), A = unitById(s, at.attackerId), f = unitFlags(s, T);
  const wall = f.poxWall && at.kind === 'shoot'
    ? boardUnits(s, T.owner).find((x) => x.sources.includes('Poxwalkers') && unitDistance(x, T) <= f.poxWall! + 1e-6 && alive(A).some((m) => unitVisibleTo(s, m, x))) : undefined;
  const cross = !wall && f.thrallsKw && at.kind === 'fight'
    ? boardUnits(s, T.owner).find((x) => x.id !== T.id && hasKw(x, f.thrallsKw!) && engagedEnemies(s, x).some((e) => e.id === A.id)) : undefined;
  const by = wall ?? cross;
  if (!by) return 0;
  let taken = 0;
  while (taken < n && alive(by).length) {
    const d = rollExpr(s, p.damage ?? p.profile.D).total;
    taken++;
    if (wall) for (const m of alive(wall).filter((x) => x.source === 'Poxwalkers').slice(0, d)) killModel(s, wall, m);
    else applyMortalWounds(s, by, d, 'Double-cross');
    if (wall && !alive(wall).some((x) => x.source === 'Poxwalkers')) break;
  }
  log(s, `${wall ? 'Shambling Wall' : 'Double-cross'}: ${by.name} takes ${taken} wound(s) meant for ${T.name}`, 'info', T.owner);
  return taken;
}

export function rollSavesAndDamage(s: GameState) {
  const at = s.attack!;
  const p = at.pools[at.idx];
  const devCrits = p.devastating ? p.wounds.filter((d) => d.o === 'critWound').length : 0;
  const normalCrits = !p.devastating ? p.wounds.filter((d) => d.o === 'critWound').length : 0;
  const normalWounds = p.wounds.filter((d) => d.o === 'wound').length + p.autoWounds;
  const normal = normalCrits + normalWounds;
  const rolls = rollN(s, normal - woundsTakenByOthers(s, at, p, normal));
  p.saves = rolls.map((v, idx) => ({ v, o: 'pass' as const, ...(idx < normalCrits ? { crit: true } : {}) }));
  at.stage = 'damage';
  p.mortalFromDev = Array.from({ length: devCrits }, () => 0);
}

export const NO_PRECISION = 'none';

/** The CHARACTER models [PRECISION] attacks can pick: those some attacking model sees (any, in a fight). */
export function precisionOptions(s: GameState, at: AttackSession, T: UnitState): Group[] {
  const A = unitById(s, at.attackerId);
  return allocationGroups(T).filter((g) => g.char && alive(A).some((am) => modelVisible(s, am, T, g.models[0]) || at.kind === 'fight'));
}

/** Pick which CHARACTER the current pool's [PRECISION] attacks go to. */
export function setPrecisionTarget(s: GameState, modelId: string) {
  const at = s.attack;
  const p = at?.pools[at.idx];
  if (p) p.precisionTarget = modelId;
}

/** What a model needs on a saving throw against this pool: its armour, the AP, its invulnerable save, and the lowest die that saves. */
function saveOf(s: GameState, at: AttackSession, p: Pool, m: ModelState, crit?: boolean) {
  const T = unitById(s, at.targetId), A = unitById(s, at.attackerId);
  const psychic = !!p.psychic || hasAbility(p.profile, 'psychic');
  const md = modelDefence(s, T, m, at.kind === 'fight' ? 'melee' : 'ranged', psychic, A);
  const sv = m.profile.Sv - (T.buffs.some((b) => b.kind === 'save+1') ? 1 : 0) - (md.saveBonusD1 && p.damage.trim() === '1' ? md.saveBonusD1 : 0) - (md.save ?? 0);
  const inv = effectiveInSv(s, T, m, at.kind !== 'fight', psychic, A);
  const ap = crit && p.critWoundApSet ? Math.min(p.ap, -p.critWoundApSet) : p.ap - (crit && p.critWoundAp ? p.critWoundAp : 0);
  return { md, sv, inv, ap, need: Math.max(2, Math.min(inv ?? 99, Math.max(RULES.modifierCaps.bestSave, sv) - ap)) };
}

/** The lowest die that succeeds: to hit, to wound, and to save (one number per kind of save in the target; over 6 = no save). */
export const needToHit = (p: Pool) => [2, 3, 4, 5, 6].find((v) => evalHit(p, v) !== 'miss') ?? 6;
export const needToWound = (p: Pool) => [2, 3, 4, 5].find((v) => evalWound(p, v) !== 'fail') ?? 6;
export const needToSave = (s: GameState): number[] => {
  const at = s.attack!, p = at.pools[at.idx];
  return [...new Set(alive(unitById(s, at.targetId)).map((m) => saveOf(s, at, p, m).need))].sort((a, b) => a - b);
};

export function applyDamage(s: GameState) {
  const at = s.attack!;
  const p = at.pools[at.idx];
  const T = unitById(s, at.targetId);
  const A = unitById(s, at.attackerId);
  const before = alive(T).length;
  const groups = allocationGroups(T);
  let precisionGroup: Group | undefined;
  // the attacker may choose not to use [PRECISION] at all (precisionTarget 'none'): the wounds go to the unit as usual
  if ((p.precision || p.precisionOnCrit) && p.precisionTarget !== NO_PRECISION) precisionGroup = precisionOptions(s, at, T).find((g) => g.models[0].id === p.precisionTarget) ?? precisionOptions(s, at, T)[0];
  // [PRECISION] only on critical hits: that many of the attacks may pick a CHARACTER
  let precise = p.precision ? Infinity : p.precisionOnCrit ? p.hits.filter((h) => h.o === 'crit').length : 0;
  const order = p.saves.map((d, i) => ({ d, i })).sort((x, y) => x.d.v - y.d.v);
  p.saveTargets = p.saves.map(() => '');
  for (const { d, i } of order) {
    let usePrecise = precise > 0 && !!precisionGroup && precisionGroup.models.some((m) => !m.dead);
    const prot = unitFlags(s, T).protectPrecision;
    if (usePrecise && prot && prot <= 6 && groups.some((x) => !x.char && x.models.some((m) => !m.dead))) {
      const roll = d6(s);
      if (roll >= prot) {
        usePrecise = false;
        log(s, `Selfless Bodyguard: rolled ${roll} → Precision allocated to Bodyguard instead`, 'info', T.owner);
      }
    }
    if (usePrecise) precise -= 1;
    const g = usePrecise ? precisionGroup : groups.find((x) => x.models.some((m) => !m.dead));
    if (!g) { d.o = 'saved'; p.saveTargets[i] = '—'; continue; }
    const m = pickModel(g, T, s.objectives)!;
    const kind = at.kind === 'fight' ? 'melee' : 'ranged';
    const psychic = !!p.psychic || hasAbility(p.profile, 'psychic');
    const { md, sv, inv, ap: effAp, need } = saveOf(s, at, p, m, d.crit);
    if (kind === 'melee') (at.allocated ??= {})[m.id] = (at.allocated[m.id] ?? 0) + 1;
    let ok = d.v >= need;
    // an invulnerable save of 1 re-rolled (only when the invulnerable save is the one taken)
    if (d.v === 1 && md.invReroll1 && inv !== null && inv < Math.max(RULES.modifierCaps.bestSave, sv) - effAp) {
      d.v = d6(s);
      ok = d.v !== 1 && d.v >= inv;
      p.damageLines.push(`invulnerable save of 1 re-rolled → ${d.v}`);
    }
    if (!ok && !d.rerolled && need <= 6) {
      const rescued = rescueDie(s, T, 'save', { need, damage: exprAverage(p.damage), isCharacter: m.isCharacter });
      if (rescued !== null) {
        d.v = rescued.v;
        ok = true;
        d.rerolled = true;
      }
    }
    p.saveTargets[i] = `${m.name} (Sv${sv}+${inv ? ` / ${inv}++` : ''}, AP${effAp})`;
    d.o = ok ? 'saved' : 'fail';
    if (!ok) {
      let dr = rollExpr(s, p.damage);
      if (dr.dice.length && dr.total < exprAverage(p.damage)) {
        const rescued = rescueDie(s, A, 'damage');
        if (rescued !== null) {
          const flat = p.damage.includes('+') ? parseInt(p.damage.split('+')[1]) : 0;
          dr = { total: rescued.v + flat, dice: [rescued.v] };
          p.damageLines.push(`${rescued.rule}: Damage substituted with ${rescued.die} [${rescued.v}] = ${dr.total}`);
        }
      }
      if ((p.rerollDamage || (p.rerollDamageOne && dr.total < m.wounds) || (p.rerollDamage1 && dr.dice.includes(1))) && dr.dice.length && dr.total < exprAverage(p.damage)) {
        const again = rollExpr(s, p.damage); p.damageLines.push(`re-roll damage ${dr.total}→${again.total}`); dr = again; p.rerollDamageOne = false;
      } else if (dr.dice.length && dr.total < exprAverage(p.damage) && dr.total < m.wounds && freeDamageHook?.(s)) {
        // a free "hit, wound or damage" re-roll not used on the hit or wound dice goes on a low damage roll
        const again = rollExpr(s, p.damage); p.damageLines.push(`free Damage re-roll ${dr.total}→${again.total}`); dr = again;
      }
      // Command Re-roll on a low damage roll that would not kill the model anyway
      else if (dr.dice.length && dr.total < exprAverage(p.damage) && dr.total < m.wounds
        && (p.crDamage ? !canUseStratagem(s, A.owner, 'command-reroll', A) : wantsCR(s, A.owner, A))) {
        spendStratagem(s, A.owner, 'command-reroll', A);
        const again = rollExpr(s, p.damage);
        p.damageLines.push(`Command Re-roll damage ${dr.total}→${again.total}`);
        dr = again;
        p.crDamage = false;
      }
      let dmg = dr.total;
      if (T.buffs.some((b) => b.kind === 'damage-1')) dmg = Math.max(1, dmg - 1);
      if (md.damage) dmg = Math.max(1, dmg + md.damage);
      if (md.damageSet) dmg = md.damageSet;
      if (md.halve) dmg = Math.ceil(dmg / 2);
      if (md.negate) { useNegate(s, T, m, md.negateKey); dmg = 0; p.damageLines.push(`${m.name}: damage reduced to 0 (once per phase)`); }
      const lost = dmg ? loseWounds(s, T, m, dmg, p.damageLines, kind, psychic) : 0;
      p.damageLines.push(`${m.name}: −${lost} W${dr.dice.length ? ` (D=${p.damage}→${dmg})` : ''}${m.dead ? ' (slain)' : ''}`);
    }
  }
  // Devastating Wounds: mortal wounds after normal damage, each critical wound damages at most one model.
  for (let k = 0; k < p.mortalFromDev.length; k++) {
    if (!alive(T).length) break;
    const dmg = rollExpr(s, p.damage).total;
    p.mortalFromDev[k] = dmg;
    applyMortalWounds(s, T, dmg, `Devastating Wounds (${p.weapon})`, 1, !!precisionGroup);
  }
  // Repulsor Grid: unmodified 6s on the saving throws against ranged attacks come back as mortal wounds
  const sixes = at.kind === 'shoot' ? p.saves.filter((d) => d.v === 6).length : 0;
  if (sixes && effectsFor(s, T).some((a) => a.e.defend?.reflect6)) at.reflected = (at.reflected ?? 0) + sixes;
  // Rapturous Blows / Radiant Champion: a mortal wound for each attack that wounded
  const wounded = p.wounds.filter((w) => w.o !== 'fail').length + p.autoWounds;
  if (p.mortalPerWound && wounded && alive(T).length) applyMortalWounds(s, T, wounded * p.mortalPerWound, `${p.weapon}: mortal wounds on wounding`);
  p.killed = before - alive(T).length;
  p.done = true;
  at.summary.push(`${p.weapon}: ${p.attacks} attacks → ${p.hits.filter((h) => h.o !== 'miss').length} hit → ${p.wounds.filter((w) => w.o !== 'fail').length + p.autoWounds} wound → ${p.killed} slain`);
  if (!alive(T).length) { at.stage = 'done'; return; }
  if (at.idx < at.pools.length - 1) { at.idx += 1; at.stage = 'hit'; } else at.stage = 'done';
}

/** Run every remaining stage instantly (fast mode). */
export function resolveAll(s: GameState) {
  while (s.attack && s.attack.stage !== 'done') stepAttack(s);
}

/** Bots decide on Command Re-rolls right after dice are rolled (registered by botStrats.ts). */
type DiceHook = (s: GameState, stage: 'hit' | 'wound' | 'save') => void;
let diceHook: DiceHook | null = null;
export const setDiceHook = (fn: DiceHook) => { diceHook = fn; };

export function stepAttack(s: GameState) {
  const at = s.attack!;
  const p = at.pools[at.idx];
  // a pending ability re-roll is made first (with the dice picked so far)
  if (p?.reroll) { const st = p.reroll.stage; resolveReroll(s); diceHook?.(s, st); return; }
  if (at.stage === 'hit') { rollHits(s); if (!at.pools[at.idx]?.reroll) diceHook?.(s, 'hit'); }
  else if (at.stage === 'wound') { rollWounds(s); if (!at.pools[at.idx]?.reroll) diceHook?.(s, 'wound'); }
  else if (at.stage === 'save') { rollSavesAndDamage(s); diceHook?.(s, 'save'); }
  else if (at.stage === 'damage') applyDamage(s);
}

/** Every shot missed, or nothing wounded: these attacks are over, there is nothing left to roll. */
export function cameToNothing(at: AttackSession) {
  const p = at.pools[at.idx];
  return !p.reroll && (at.stage === 'wound' ? p.hits.every((d) => d.o === 'miss') : at.stage === 'save' && !p.autoWounds && p.wounds.every((d) => d.o === 'fail'));
}

/** The next roll of a person's attack; from attacks that came to nothing straight on to the next weapon. */
export function nextRoll(s: GameState) {
  const at = s.attack!, i = at.idx, over = cameToNothing(at);
  do stepAttack(s); while (over && at.idx === i && at.stage !== 'done');
}

/**
 * Hazard tests (11e: each roll of 1–2 fails). With the owner's say-so (a bot decides itself) one failed die is
 * re-rolled with a Command Re-roll. Logs the dice; the caller applies the mortal wounds.
 */
export const hazardFailed = (r: number, worse = 0) => r - worse <= RULES.hazard.failOn;
/** Mortal wounds for each failed hazard roll of this unit. */
export const hazardWounds = (u: UnitState) => (alive(u).every(isMV) ? RULES.hazard.mortalWoundsMonsterVehicle : RULES.hazard.mortalWounds);

export function hazardTest(s: GameState, u: UnitState, n: number, label: string, worse = 0, ask = true): { rolls: number[]; fails: number } {
  const rolls = rollN(s, n);
  const failed = (r: number) => hazardFailed(r, worse);
  let note = '';
  // an ability re-rolls the failed hazard dice for free
  if (unitFlags(s, u).rerollHazard && rolls.some(failed)) {
    const before = rolls.join(' ');
    for (let k = 0; k < rolls.length; k++) if (failed(rolls[k])) rolls[k] = d6(s);
    note = ` · re-roll [${before}]`;
  }
  const i = rolls.findIndex(failed);
  // a person decides: the dice wait in a window (the mortal wounds come when they carry on, `hazardDone`)
  if (i >= 0 && ask && !playsItself(s, u.owner) && !canUseStratagem(s, u.owner, 'command-reroll', u)) {
    const w: GameState['window'] = { kind: 'crTest', player: u.owner, unitId: u.id, label: `${label} ${u.name}: hazard roll (${RULES.hazard.failOn + worse} or less fails)`, dice: [...rolls], hz: { worse, source: label } };
    if (s.window) (s.reactQueue ??= []).push({ ask: w }); else s.window = w;
    log(s, `${label} ${u.name}: hazard [${rolls.join(' ')}]${note}: Command Re-roll?`, 'roll', u.owner);
    return { rolls, fails: 0 };
  }
  if (i >= 0 && wantsCR(s, u.owner, u)) {
    spendStratagem(s, u.owner, 'command-reroll', u);
    const again = d6(s);
    note = ` · Command Re-roll ${rolls[i]}→${again}`;
    rolls[i] = again;
  }
  log(s, `${label} ${u.name}: hazard [${rolls.join(' ')}]${worse > 0 ? ` −${worse}` : worse < 0 ? ` +${-worse}` : ''}${note}`, 'roll', u.owner);
  return { rolls, fails: rolls.filter(failed).length };
}

/** Command Re-roll (1CP) on one die of the hazard rolls in the window, once. */
export function rerollHazardDie(s: GameState, index: number): string | null {
  const w = s.window;
  if (w?.kind !== 'crTest' || index < 0 || index >= w.dice.length) return 'No hazard roll to re-roll';
  if (w.rerolled) return 'Only one die can be re-rolled';
  const u = unitById(s, w.unitId), why = canUseStratagem(s, w.player, 'command-reroll', u);
  if (why) return why;
  spendStratagem(s, w.player, 'command-reroll', u);
  const old = w.dice[index];
  w.dice[index] = d6(s);
  w.rerolled = true;
  log(s, `Command Re-roll: ${w.label} die ${old} → ${w.dice[index]}`, 'roll', w.player);
  return null;
}

/** Carry on with the dice in the window as they are: each that still fails costs mortal wounds. */
export function hazardDone(s: GameState) {
  const w = s.window;
  if (w?.kind !== 'crTest') return;
  s.window = null;
  const u = unitById(s, w.unitId), fails = w.dice.filter((v) => hazardFailed(v, w.hz.worse)).length;
  log(s, `${w.hz.source} ${u.name}: hazard [${w.dice.join(' ')}] → ${fails} failed`, 'roll', w.player);
  if (fails && alive(u).length) applyMortalWounds(s, u, fails * hazardWounds(u), w.hz.source);
}

/** Close the session: hazardous rolls, flags, log. */
export function finishAttack(s: GameState) {
  const at = s.attack!;
  const A = unitById(s, at.attackerId);
  const T = unitById(s, at.targetId);
  if (at.reflected && alive(A).length) applyMortalWounds(s, A, at.reflected, 'Repulsor Grid');
  // one hazard roll per Hazardous weapon used in the attack, however many models fired it
  const haz = at.pools.filter((p) => p.hazardous).length;
  if (haz && alive(A).length) {
    // Rites of Thermal Appeasement: +1 to hazard rolls for its plasma weapons
    const plasma = A.abilities.some((a) => a.name === 'Rites of Thermal Appeasement') && at.pools.every((p) => !p.hazardous || /plasma/i.test(p.weapon));
    // Overcharge profile (Arkanyst Evaluator): subtract 2 from its Hazardous test results
    const over = at.pools.some((p) => p.hazardous && hasAbility(p.profile, 'overcharge')) ? 2 : 0;
    const { rolls, fails } = hazardTest(s, A, haz, 'Hazardous', (plasma ? -1 : 0) + over);
    at.hazardousRolls = rolls;
    if (fails) {
      const mv = alive(A).every(isMV);
      applyMortalWounds(s, A, fails * (mv ? RULES.hazard.mortalWoundsMonsterVehicle : RULES.hazard.mortalWounds), 'Hazardous');
    }
  }
  const killed = at.pools.reduce((a, p) => a + p.killed, 0);
  if (at.aliveBefore) {
    const dead = T.models.filter((m) => m.dead && at.aliveBefore!.includes(m.id));
    const dmg = Math.max(0, (at.woundsBefore ?? 0) - alive(T).reduce((a, m) => a + m.wounds, 0));
    const c = (ms: { x: number; y: number }[]) => ({ x: ms.reduce((a, m) => a + m.x, 0) / Math.max(1, ms.length), y: ms.reduce((a, m) => a + m.y, 0) / Math.max(1, ms.length) });
    const tm = alive(T).length ? alive(T) : dead;
    const names = at.pools.map((p) => `${p.weapon} ${p.profile.name}`).join(' ');
    const style = at.kind === 'fight' ? 'melee'
      : at.pools.some((p) => hasAbility(p.profile, 'torrent')) ? 'flame'
      : /plasma|las|melta|volkite|beam|lance|tesla|gauss|lascannon|conversion|pulse|ion/i.test(names) ? 'beam'
      : /cannon|missile|rocket|launcher|mortar|battle ?cannon|demolisher|krak|frag|artillery|bombard|kannon|zzap|shokk/i.test(names) ? 'blast'
      : 'bullet';
    const pt = (m: { x: number; y: number }) => ({ x: m.x, y: m.y });
    const before = T.models.filter((m) => at.aliveBefore!.includes(m.id));
    const pts = Math.round((T.pts * dead.length) / Math.max(1, T.startingStrength));
    const report: AttackReport = {
      attacker: A.name, target: T.name, weapons: [...new Set(at.pools.map((p) => p.weapon))],
      shots: at.pools.reduce((a, p) => a + p.attacks, 0),
      hits: at.pools.reduce((a, p) => a + p.hits.filter((h) => h.o !== 'miss').length, 0),
      crits: at.pools.reduce((a, p) => a + p.hits.filter((h) => h.o === 'crit').length, 0),
      wounds: at.pools.reduce((a, p) => a + p.wounds.filter((w) => w.o === 'wound' || w.o === 'critWound').length + p.autoWounds, 0),
      unsaved: at.pools.reduce((a, p) => a + p.saves.filter((d) => d.o === 'fail').length + p.mortalFromDev.length, 0),
      mortals: at.pools.reduce((a, p) => a + p.mortalFromDev.reduce((x, y) => x + y, 0), 0),
      dmg, before: at.aliveBefore.length, killed: dead.length, destroyed: !alive(T).length, pts, chips: attackChips(at.pools),
    };
    const st = (s.stats ??= { kills: [] });
    if (dead.length) st.kills.push({ round: s.round, turn: s.turn, by: A.owner, attackerId: A.id, targetId: T.id, models: dead.length, pts, destroyed: !alive(T).length });
    pushFx(s, {
      kind: 'attack', attackKind: at.kind, attackerId: A.id, targetId: T.id, owner: A.owner, from: c(alive(A).length ? alive(A) : A.models), to: c(tm), dmg, killed: dead.length, dead: dead.map(pt), deadIds: dead.map((m) => m.id),
      style, shooters: (alive(A).length ? alive(A) : A.models).slice(0, 12).map(pt), victims: before.slice(0, 12).map(pt),
      shots: at.pools.reduce((a, p) => a + p.attacks, 0), hits: at.pools.reduce((a, p) => a + p.hits.filter((h) => h.o !== 'miss').length, 0),
      volleys: at.pools.filter((p) => p.attacks > 0).slice(0, 6).map((p) => ({ fx: weaponFx(p.weapon, p.profile, at.kind === 'fight'), shots: p.attacks, hits: p.hits.filter((h) => h.o !== 'miss').length, models: p.models, pow: weaponPow(p.profile, p.weapon), tint: flameTint(p.weapon, p.profile),
        ...carriers(A, p.fromIds) })),
      report,
    });
  }
  const verb = at.kind === 'fight' ? 'fights' : at.kind === 'overwatch' ? 'fires Overwatch at' : 'shoots';
  log(s, `${A.name} ${verb} ${T.name}: ${killed} models destroyed`, 'info', A.owner);
  if (at.kind !== 'fight') {
    A.shotTurn = s.turn;
  }
  if (!at.free) {
    if (at.kind === 'shoot' && !unfiredWeaponNames(s, A).length) A.selectedToShoot = true;
    if (at.kind === 'fight') { recordFightUse(s, A, at.pools); A.fought = !fightRemaining(s, A).length || !!(A.fightOnly && A.fightOnly.key === `${s.turn}:${s.phase}`); }
  }
  s.attack = null;
  const was = at.aliveBefore?.length ?? 0, now = alive(T);
  const halved = T.startingStrength > 1 ? now.length > 0 && now.length * 2 < T.startingStrength && was * 2 >= T.startingStrength
    : now.length > 0 && now[0].wounds * 2 < now[0].profile.W && (at.woundsBefore ?? 0) * 2 >= now[0].profile.W;
  if (!at.free) {
    const L = s.lastAct?.kind === 'attack' && s.lastAct.unitId === A.id && s.lastAct.turn === s.turn && s.lastAct.phase === s.phase ? s.lastAct
      : (s.lastAct = { unitId: A.id, owner: A.owner, kind: 'attack', turn: s.turn, phase: s.phase, targets: [], lost: [] });
    if (!L.targets.includes(T.id)) L.targets.push(T.id);
    if (killed && !L.lost.includes(T.id)) L.lost.push(T.id);
    if ((at.woundsBefore ?? 0) > alive(T).reduce((a, m) => a + m.wounds, 0) && !L.hurt?.includes(T.id)) (L.hurt ??= []).push(T.id);
  }
  const info: AttackInfo = {
    hits: at.pools.reduce((a, p) => a + p.hits.filter((h) => h.o !== 'miss').length, 0),
    hitWeapons: [...new Set(at.pools.filter((p) => p.hits.some((h) => h.o !== 'miss')).map((p) => p.weapon))],
    destroyed: !alive(T).length,
    woundsLost: Math.max(0, (at.woundsBefore ?? 0) - alive(T).reduce((a, m) => a + m.wounds, 0)),
    modelsKilled: killed,
    halved,
    killedCharacter: T.models.some((m) => m.dead && (at.aliveBefore ?? []).includes(m.id) && (m.isCharacter || m.keywords.includes('CHARACTER'))),
  };
  for (const h of attackHooks) h(s, at, info);
  if (at.kind === 'shoot' && !at.free && A.selectedToShoot) hasShot(s, A);
}

/** Ranged weapons the unit can still fire this phase: not fired yet, and of the kind its models chose (a model that
 *  fired its pistols can't fire its other guns, and the other way round; MONSTER / VEHICLE models fire both). */
export function unfiredWeaponNames(s: GameState, u: UnitState): string[] {
  const out = new Set<string>(), held = heldBack(s, u), isCq = closeQuarters(s, u);
  for (const m of alive(u)) {
    const all = m.weapons.filter((w) => !isMelee(w.profiles[0]));
    const cq = (w: WeaponData) => isCq(m, w);
    const firedCq = all.some((w) => cq(w) && u.weaponsFired.includes(w.name));
    const firedOther = all.some((w) => !cq(w) && u.weaponsFired.includes(w.name));
    for (const w of all) {
      if (/deathstrike missile/i.test(w.name)) continue;
      if (spent(u, m, w.name) || held.has(w.name)) continue;
      if (!isMV(m) && ((firedOther && cq(w)) || (firedCq && !cq(w)))) continue;
      out.add(w.name);
    }
  }
  return [...out];
}

/** "Just after a unit has shot": all its attacks are done, not only the first of several. */
function hasShot(s: GameState, u: UnitState) {
  if (s.phase !== 'shooting' || u.owner !== s.active) return;
  emit(s, 'attacksDone', { u, kind: 'shoot' });
  const L = s.lastAct;
  if (L?.kind !== 'attack' || L.unitId !== u.id || L.turn !== s.turn || L.phase !== s.phase) return;
  emitReact(s, u.owner, 'ownAttacked', { unitId: u.id });
  emitReact(s, other(u.owner), 'enemyShot', { unitId: u.id });
}

/** Split fire: this unit is done shooting even if some weapons were not used. */
export function endUnitShooting(s: GameState, u: UnitState) {
  if (u.selectedToShoot) return;
  u.selectedToShoot = true;
  if (u.weaponsFired.length) hasShot(s, u);
}
