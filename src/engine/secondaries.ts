// Chapter Approved 2026-27 secondary missions, scored automatically from the board state.
import { MISSIONS, secondaryById, type SecondaryRule } from './config';
import { shuffle } from './dice';
import { bodyTouchesPoly, bodyWhollyInPoly, circleTouchesPoly, circleWhollyInPoly, dist, gap, pointInPoly, polyCentroid, ptGap } from './geometry';
import { doneNow, tableQuarters, territoryPoly, unitInRange, zonePoly } from './missions';
import { askPick, onPick } from './picks';
import { alive, boardUnits, hasKw, lastRound, log, onBoard, other, pushFx, tableH, tableW, unitById } from './state';
import type { GameState, ModelState, ObjectiveState, PlayerId, Pt, UnitState } from './types';

const centreOf = (s: GameState) => ({ x: tableW(s) / 2, y: tableH(s) / 2 });

const counts = (u: UnitState) => !u.battleShocked && !hasKw(u, 'AIRCRAFT');
const whollyIn = (u: UnitState, poly: Pt[]) => alive(u).every((m) => bodyWhollyInPoly(m, poly));
/** Core Rules 01.04.01: a unit is within an area when any part of the base of one of its models is. */
const within = (u: UnitState, poly: Pt[]) => alive(u).some((m) => bodyTouchesPoly(m, 0, poly));
const inNML = (s: GameState, u: UnitState) => {
  return !within(u, zonePoly(s, 0)) && !within(u, zonePoly(s, 1));
};
const objInNML = (s: GameState, o: { x: number; y: number }) => !pointInPoly(o, zonePoly(s, 0)) && !pointInPoly(o, zonePoly(s, 1));

const isHero = (m: ModelState) => m.isCharacter || !!m.keywords?.includes('CHARACTER');
/** The cards for destroying enemies: which enemy units they count. */
const PREY: Record<string, (u: UnitState) => boolean> = {
  'no-prisoners': () => true, 'overwhelming-force': () => true,
  'a-grievous-blow': (u) => u.startingStrength >= 13,
  assassination: (u) => alive(u).some(isHero),
  'bring-it-down': (u) => alive(u).some((m) => m.profile.W >= 10),
};
/** The enemy units not destroyed yet that a card counts, in Reserves and inside transports too. */
const prey = (s: GameState, p: PlayerId, id: string) => s.units.filter((u) => u.owner !== p && u.status !== 'destroyed' && PREY[id](u));
/** Every enemy CHARACTER has been destroyed. (An army without one has none to destroy.) */
const noHeroesLeft = (s: GameState, p: PlayerId) => !!s.modelDeaths?.some((d) => d.owner !== p && d.character) && !prey(s, p, 'assassination').length;

function cond(s: GameState, p: PlayerId, c: string): number {
  const W = tableW(s), H = tableH(s);
  const e = other(p);
  const killsThisTurn = s.destroyedByTurn.filter((d) => d.turn === s.turn && d.owner === e);
  const deaths = (s.modelDeaths ?? []).filter((d) => d.turn === s.turn && d.owner === e);
  const snap = s.turnStart && s.turnStart.turn === s.turn ? s.turnStart : null;
  const S = s.players[p].sec;
  switch (c) {
    case 'perEnemyDestroyed': return killsThisTurn.length;
    case 'perEnemyStartedOnObjDestroyed': return killsThisTurn.filter((d) => snap?.inRangeObj.includes(d.unitId)).length;
    case 'plunderedThisTurn': return doneNow(s, p, 'plunder').length ? 1 : 0;
    case 'moreUnitsInNML': {
      const n = (q: PlayerId) => boardUnits(s, q).filter((u) => counts(u) && inNML(s, u)).length;
      return n(p) > n(e) ? 1 : 0;
    }
    case 'outflank': {
      const terr = territoryPoly(s, p);
      const near = (u: UnitState) => {
        const ms = alive(u);
        const edges: string[] = [];
        if (ms.some((m) => m.x - m.r <= 6)) edges.push('L');
        if (ms.some((m) => W - m.x - m.r <= 6)) edges.push('R');
        if (ms.some((m) => m.y - m.r <= 6)) edges.push('T');
        if (ms.some((m) => H - m.y - m.r <= 6)) edges.push('B');
        return edges;
      };
      const outside = (u: UnitState) => !within(u, terr);
      const us = boardUnits(s, p).filter(counts);
      const lvl1 = us.some((u) => near(u).length && outside(u));
      let lvl2 = false;
      for (const a of us) for (const b of us) {
        if (a === b) continue;
        const ea = near(a), eb = near(b);
        const opp = (ea.includes('L') && eb.includes('R')) || (ea.includes('T') && eb.includes('B'));
        if (opp && (outside(a) || outside(b))) lvl2 = true;
      }
      return lvl2 ? 2 : lvl1 ? 1 : 0;
    }
    case 'beacon': {
      const u = S.beacon ? s.units.find((x) => x.id === S.beacon) : undefined;
      if (!u || !onBoard(u)) return 0;
      return within(u, zonePoly(s, p)) ? 0 : within(u, territoryPoly(s, p)) ? 1 : 2;
    }
    case 'cleansedThisTurn': return doneNow(s, p, 'cleanse').length;
    case 'perBigUnitDestroyed': return killsThisTurn.filter((d) => (d.strength ?? 0) >= 13).length;
    case 'bigUnitDestroyed': return cond(s, p, 'perBigUnitDestroyed') ? 1 : 0;
    case 'controlOwnHome': return s.objectives.some((o) => o.type === 'home' && o.owner === p && o.controller === p) ? 1 : 0;
    case 'noEnemyInOwnZone': { const z = zonePoly(s, p); return boardUnits(s, e).some((u) => within(u, z)) ? 0 : 1; }
    case 'quarters': return tableQuarters(s, p, counts);
    case 'controlNML2': return s.objectives.filter((o) => o.controller === p && !(o.type === 'home' && o.owner === p) && objInNML(s, o)).length >= 2 ? 1 : 0;
    case 'forwardPosition': {
      const home = s.objectives.some((o) => o.type === 'home' && o.owner === e && o.controller === p);
      const exp = s.objectives.filter((o) => o.type === 'expansion');
      return home || (exp.length > 0 && exp.every((o) => o.controller === p)) ? 1 : 0;
    }
    case 'centreGround': {
      const near = (q: PlayerId, r: number) => boardUnits(s, q).some((u) => alive(u).some((m) => ptGap(m, centreOf(s)) <= r));
      const mine = boardUnits(s, p).some((u) => counts(u) && alive(u).some((m) => ptGap(m, centreOf(s)) <= 3));
      if (!mine) return 0;
      return !near(e, 6) ? 2 : !near(e, 3) ? 1 : 0;
    }
    case 'characterKillsVP': return deaths.filter((d) => d.character).reduce((a, d) => a + 3 + (d.W >= 4 ? 1 : 0), 0);
    // one line on the card: a CHARACTER destroyed this turn, or every one of them destroyed during the battle
    case 'characterDown': return deaths.some((d) => d.character) || noHeroesLeft(s, p) ? 1 : 0;
    case 'controlTemptingTarget': return S.temptingTarget && s.objectives.find((o) => o.id === S.temptingTarget)?.controller === p ? 1 : 0;
    case 'perUnitInEnemyZone': { const z = zonePoly(s, e); return boardUnits(s, p).filter((u) => counts(u) && whollyIn(u, z)).length; }
    case 'perBigModelDestroyed': return deaths.filter((d) => d.W >= 10).length;
    case 'bigModelDestroyed': return deaths.some((d) => d.W >= 10) ? 1 : 0;
    case 'perGuarded': return S.guards.filter((g) => {
      const o = s.objectives.find((x) => x.id === g.objId);
      const u = s.units.find((x) => x.id === g.unitId);
      return o && u && onBoard(u) && o.controller === p && unitInRange(s, u, o);
    }).length;
    default: return 0;
  }
}

function ruleVP(s: GameState, p: PlayerId, r: SecondaryRule): number {
  const n = cond(s, p, r.condition);
  let vp = 0;
  if (r.tiers) { for (const [min, v] of r.tiers) if (n >= min) vp = v; } else vp = n * r.vp;
  if (vp && r.bonus) vp += cond(s, p, r.bonus.condition) * r.bonus.vp;
  if (r.cap) vp = Math.min(vp, r.cap);
  return vp;
}

/** What a Tactical card pays at most: a card that would pay this is scored without asking. */
export const FULL_CARD = 5;
/** What the limits leave: 15 VP a battle round, 45 a battle, 20 for each Fixed card. */
export function room(s: GameState, p: PlayerId, id = '') {
  const P = s.players[p], caps = MISSIONS.vpCaps;
  return Math.max(0, Math.min(caps.secondaryPerRound - P.secByRound[s.round], caps.secondaryTotal - P.secVp, P.secMode === 'fixed' ? caps.fixedPerCard - (P.secFixedVp[id] ?? 0) : Infinity));
}

/** Score a Secondary Mission. A Tactical card is gone then; one the limits leave nothing for stays. */
export function bankSecondary(s: GameState, p: PlayerId, id: string, vp: number): number {
  const P = s.players[p], gain = Math.min(vp, room(s, p, id));
  if (!gain) return 0;
  P.secVp += gain;
  P.secByRound[s.round] += gain;
  if (P.secMode === 'fixed') P.secFixedVp[id] = (P.secFixedVp[id] ?? 0) + gain;
  else P.secActive = P.secActive.filter((x) => x !== id);
  log(s, `${P.name} +${gain} VP (Secondary: ${secondaryById(id).name})`, 'vp', p);
  return gain;
}

/** VP the card gives at the end of a turn of `turn` as the table stands, within the limits. */
export function secondaryPreview(s: GameState, p: PlayerId, id: string, turn = s.active): number {
  const mine = turn === p, last = s.round === lastRound(s) && turn !== s.firstPlayer;
  const now = (r: SecondaryRule) => (r.mode === 'both' || r.mode === s.players[p].secMode) && s.round >= r.fromRound
    && (r.trigger === 'endOfAnyTurn' || (r.trigger === 'endOfYourTurn' ? mine : !mine || (!!r.orEndOfRound5 && last)));
  return Math.min(room(s, p, id), secondaryById(id).auto.filter(now).reduce((a, r) => a + ruleVP(s, p, r), 0));
}
/** The cards that pay something if this turn ends now, the most first. */
export const dueCards = (s: GameState, p: PlayerId) => (s.players[p].secMode === 'none' ? [] : s.players[p].secActive)
  .map((id) => ({ id, vp: secondaryPreview(s, p, id) })).filter((c) => c.vp > 0).sort((a, b) => b.vp - a.vp);

/** Tactical: take the top cards of the deck into play, then do what each says "when drawn". */
export function drawCards(s: GameState, p: PlayerId, n: number) {
  const P = s.players[p], ids = P.secDeck.splice(0, n);
  if (!ids.length) return;
  P.secActive.push(...ids);
  log(s, `${P.name} draws ${ids.map((id) => secondaryById(id).name).join(' and ')}`, 'info', p);
  pushFx(s, { kind: 'cards', owner: p, ids });
  for (const id of ids) whenDrawn(s, p, id);
}

/** Why another card may be drawn instead of this one, by its "when drawn". */
function redrawWhy(s: GameState, p: PlayerId, id: string): string | null {
  const def = secondaryById(id), P = s.players[p];
  if (!P.secActive.includes(id) || !P.secDeck.length) return null;
  if (def.round1Redraw && s.round === 1) return 'It is the first battle round';
  if (def.redrawIf && P.secActive.includes(def.redrawIf)) return `${secondaryById(def.redrawIf).name} is active too`;
  return def.redrawIfNo && !boardUnits(s, other(p)).some(PREY[id]) ? 'There is no such enemy on the battlefield' : null;
}
/** A new card first, then this one goes back into the deck, or is discarded where it says so. */
function redraw(s: GameState, p: PlayerId, id: string) {
  const P = s.players[p], back = !secondaryById(id).redrawIfNo;
  log(s, `${P.name} ${back ? 'shuffles' : 'discards'} ${secondaryById(id).name}${back ? ' back into the deck' : ''} and draws another card`, 'info', p);
  drawCards(s, p, 1);
  P.secActive = P.secActive.filter((x) => x !== id);
  if (back) P.secDeck = shuffle(s, [...P.secDeck, id]);
}
onPick('redraw', (s, [pick], w) => { if (pick === 'new') redraw(s, w.player, w.data!); }, (s, w) => (redrawWhy(s, w.player, w.data!) ? w.ids : []));

function whenDrawn(s: GameState, p: PlayerId, id: string) {
  const def = secondaryById(id);
  const P = s.players[p];
  const e = other(p);
  const why = redrawWhy(s, p, id);
  if (why && def.mandatoryRedraw) return redraw(s, p, id);
  if (why) askPick(s, { rule: def.name, key: 'redraw', player: p, of: 'option', ids: ['new', 'keep'], names: { new: 'Draw another card', keep: `Keep ${def.name}` }, text: `${why}: you can draw another card instead`, data: id });
  if (def.whenDrawn === 'beacon') {
    const cands = s.units.filter((u) => u.owner === p && (onBoard(u) || u.status === 'embarked'));
    const best = cands.sort((a, b) => (alive(b)[0]?.profile.M ?? 0) - (alive(a)[0]?.profile.M ?? 0))[0];
    // the fastest unit by default; the player may pick another during the turn the card is drawn (beaconCandidates)
    if (best) { P.sec.beacon = best.id; P.sec.beaconTurn = s.turn; log(s, `Beacon: ${best.name}`, 'info', p); }
  }
  if (def.whenDrawn === 'tempting-target') {
    // the opponent picks the No Man's Land objective hardest for us to reach
    const myC = boardUnits(s, p).flatMap(alive);
    const cands = s.objectives.filter((o) => o.type !== 'home' && objInNML(s, o));
    const far = (o: { x: number; y: number }) => myC.length ? Math.min(...myC.map((m) => dist(m, o))) : 0;
    const pick = cands.sort((a, b) => far(b) - far(a))[0];
    if (pick) { P.sec.temptingTarget = pick.id; log(s, `A Tempting Target: ${s.players[e].name} selects objective ${s.objectives.indexOf(pick) + 1}`, 'info', p); }
  }
  if (def.whenDrawn === 'guard') assignGuards(s, p);
}

/** Burden of Trust: for each objective, a friendly unit within range guards it. */
export function assignGuards(s: GameState, p: PlayerId) {
  const P = s.players[p];
  const used = new Set<string>();
  P.sec.guards = [];
  for (const o of s.objectives) {
    const u = boardUnits(s, p).find((x) => !used.has(x.id) && unitInRange(s, x, o));
    if (u) { used.add(u.id); P.sec.guards.push({ objId: o.id, unitId: u.id }); }
  }
}

/** What a card wants on the table, for the board to show: objectives, units, areas and a short "what to do". */
export interface SecondaryGoal {
  id: string;
  name: string;
  todo: string;
  objectives: string[];
  units: string[];
  areas: { x: number; y: number }[][];
  circles: { x: number; y: number; r: number }[];
}

/** The part of an area on one side of the line x = at (or y = at). */
function sideOf(poly: Pt[], by: 'x' | 'y', at: number, below: boolean): Pt[] {
  const inside = (q: Pt) => (below ? q[by] <= at : q[by] >= at);
  return poly.flatMap((a, i) => {
    const b = poly[(i + 1) % poly.length], t = (at - a[by]) / (b[by] - a[by]);
    const cut = inside(a) !== inside(b) ? [{ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }] : [];
    return inside(a) ? [a, ...cut] : cut;
  });
}

export function secondaryGoal(s: GameState, p: PlayerId, id: string): SecondaryGoal {
  const W = tableW(s), H = tableH(s), e = other(p), S = s.players[p].sec, centre = centreOf(s);
  const at = (of: (o: ObjectiveState) => boolean) => s.objectives.filter(of).map((o) => o.id);
  const home = (o: ObjectiveState, of: PlayerId) => o.type === 'home' && o.owner === of;
  const g: SecondaryGoal = { id, name: secondaryById(id).name, todo: '', objectives: [], units: PREY[id] ? boardUnits(s, e).filter(PREY[id]).map((u) => u.id) : [], areas: [], circles: [] };
  switch (id) {
    case 'no-prisoners': g.todo = 'Destroy enemy units'; break;
    case 'overwhelming-force': {
      const began = s.turnStart?.turn === s.turn ? s.turnStart.inRangeObj : [];
      g.todo = 'Destroy enemy units that began the turn on an objective';
      g.units = g.units.filter((x) => began.includes(x));
      break;
    }
    case 'plunder': {
      const mine = territoryPoly(s, p);
      g.todo = 'Plunder a terrain area outside your territory';
      g.areas = s.terrain.filter((t) => t.kind !== 'objective-area' && !pointInPoly(polyCentroid(t.poly), mine)).map((t) => t.poly);
      break;
    }
    case 'cleanse': g.todo = 'Cleanse objectives, two for 5 VP'; g.objectives = at((o) => !home(o, p)); break;
    case 'display-of-might': g.todo = "Have more units than your opponent in No Man's Land"; g.objectives = at((o) => objInNML(s, o)); break;
    case 'outflank': {
      const far = territoryPoly(s, e);
      g.todo = 'Have a unit within 6" of a battlefield edge, outside your territory';
      g.areas = [sideOf(far, 'x', 6, true), sideOf(far, 'x', W - 6, false), sideOf(far, 'y', 6, true), sideOf(far, 'y', H - 6, false)].filter((a) => a.length > 2);
      break;
    }
    case 'beacon': g.todo = 'Take the Beacon unit out of your deployment zone, for 5 VP out of your territory'; if (S.beacon) g.units = [S.beacon]; break;
    case 'a-grievous-blow': g.todo = 'Destroy an enemy unit that began with 13 or more models'; break;
    case 'defend-stronghold': g.todo = 'Control your home objective and keep the enemy out of your deployment zone'; g.objectives = at((o) => home(o, p)); break;
    case 'engage-on-all-fronts': g.todo = 'Have units in three or four table quarters, more than 6" from the centre'; g.circles = [{ ...centre, r: 6 }]; break;
    case 'secure-no-mans-land': g.todo = "Control two objectives in No Man's Land"; g.objectives = at((o) => objInNML(s, o)); break;
    case 'forward-position': g.todo = "Control your opponent's home objective, or every expansion objective"; g.objectives = at((o) => home(o, e) || o.type === 'expansion'); break;
    case 'centre-ground': g.todo = 'Have a unit within 3" of the centre and no enemy within 6"'; g.circles = [{ ...centre, r: 3 }, { ...centre, r: 6 }]; break;
    case 'assassination': g.todo = 'Destroy enemy CHARACTER models'; break;
    case 'a-tempting-target': g.todo = 'Control the objective your opponent selected'; if (S.temptingTarget) g.objectives = [S.temptingTarget]; break;
    case 'behind-enemy-lines': g.todo = "Get units wholly within your opponent's deployment zone"; g.areas = [zonePoly(s, e)]; break;
    case 'bring-it-down': g.todo = 'Destroy an enemy model with 10 or more Wounds'; break;
    case 'burden-of-trust': g.todo = 'Hold objectives with the units that guard them'; g.objectives = S.guards.map((x) => x.objId); g.units = S.guards.map((x) => x.unitId); break;
  }
  return g;
}

/** A Tactical card that can never score any more: what it wants destroyed is gone, its Beacon unit was destroyed. */
export function secondaryDead(s: GameState, p: PlayerId, id: string): boolean {
  const S = s.players[p].sec;
  if (PREY[id]) return !prey(s, p, id).length && !(id === 'assassination' && noHeroesLeft(s, p));
  if (id === 'beacon') return !s.units.some((u) => u.id === S.beacon && u.status !== 'destroyed');
  return id === 'a-tempting-target' && !S.temptingTarget;
}

/**
 * A rough chance (0..1) that a tactical card scores at the end of this turn, from where the armies stand: units able
 * to reach the place the card wants, enemy units of the kind it wants destroyed within reach. The bot discards the
 * cards it won't score this turn (+1CP) so a fresh card is drawn instead of holding a dead one.
 */
export function secondaryChance(s: GameState, p: PlayerId, id: string): number {
  const W = tableW(s), H = tableH(s);
  if (secondaryDead(s, p, id)) return 0;
  const e = other(p);
  const mine = boardUnits(s, p).filter(counts);
  const foes = boardUnits(s, e);
  const M = (u: UnitState) => Math.max(0, ...alive(u).map((m) => m.profile.M ?? 0));
  const unitGap = (a: UnitState, b: UnitState) => Math.min(...alive(a).flatMap((m) => alive(b).map((n) => gap(m, n))));
  // within a move plus the unit's longest gun (or a charge for units without guns)
  const range = (u: UnitState) => Math.max(8, ...alive(u).flatMap((m) => m.weapons.flatMap((w) => w.profiles.map((pr) => (typeof pr.range === 'number' ? pr.range : Number(pr.range) || 0)))));
  const reachUnit = (t: UnitState) => mine.some((u) => unitGap(u, t) <= M(u) + range(u));
  const reachPt = (pt: { x: number; y: number }, extra = 3) => mine.some((u) => alive(u).some((m) => dist(m, pt) <= M(u) + extra));
  const g = secondaryGoal(s, p, id);
  if (id === 'assassination' && noHeroesLeft(s, p)) return 1;
  switch (id) {
    case 'no-prisoners': return foes.length ? 0.8 : 0;
    case 'overwhelming-force': return g.units.some((x) => reachUnit(unitById(s, x))) ? 0.6 : 0.15;
    case 'assassination': case 'bring-it-down': case 'a-grievous-blow':
      return g.units.some((x) => reachUnit(unitById(s, x))) ? 0.45 : 0.05;
    case 'behind-enemy-lines': { const z = zonePoly(s, e); return mine.some((u) => alive(u).some((m) => pointInPoly(m, z) || z.some((q) => dist(m, q) <= M(u) + 2))) ? 0.45 : 0.1; }
    case 'outflank': { const terr = territoryPoly(s, p); return mine.some((u) => alive(u).some((m) => !circleWhollyInPoly(m, M(u), terr) && Math.min(m.x, m.y, W - m.x, H - m.y) <= 6 + M(u))) ? 0.6 : 0.15; }
    case 'display-of-might': { const n = (q: PlayerId) => boardUnits(s, q).filter((u) => counts(u) && inNML(s, u)).length; return n(p) + 1 >= n(e) ? 0.6 : 0.2; }
    case 'engage-on-all-fronts': return tableQuarters(s, p, counts) >= 2 ? 0.6 : 0.25;
    case 'centre-ground': return reachPt(centreOf(s)) && !foes.some((u) => alive(u).some((m) => dist(m, centreOf(s)) <= 6)) ? 0.5 : 0.15;
    case 'secure-no-mans-land': return g.objectives.filter((oid) => { const o = s.objectives.find((x) => x.id === oid)!; return o.controller === p || reachPt(o); }).length >= 2 ? 0.6 : 0.15;
    case 'forward-position': return g.objectives.some((oid) => { const o = s.objectives.find((x) => x.id === oid)!; return o.type === 'home' && (o.controller === p || reachPt(o)); }) ? 0.4 : 0.1;
    case 'plunder': return g.areas.some((a) => mine.some((u) => alive(u).some((m) => circleTouchesPoly(m, M(u), a)))) ? 0.7 : 0.2;
    case 'cleanse': return s.objectives.some((o) => g.objectives.includes(o.id) && reachPt(o, 1)) ? 0.7 : 0.2;
    case 'defend-stronghold': return s.objectives.some((o) => o.type === 'home' && o.owner === p && o.controller === p) ? 0.85 : 0.3;
    default: return 0.5;
  }
}

export interface GuardOption {
  objId: string;
  objIndex: number;
  objName: string;
  guardUnitId: string | null;
  candidates: UnitState[];
}

/** Burden of Trust: options for assigning friendly units to guard objectives. */
export function guardOptions(s: GameState, p: PlayerId): GuardOption[] {
  const P = s.players[p];
  if (!P.secActive.includes('burden-of-trust')) return [];
  const friendlyUnits = boardUnits(s, p);
  return s.objectives.map((o, idx) => {
    const cands = friendlyUnits.filter((u) => unitInRange(s, u, o));
    const current = P.sec.guards?.find((g) => g.objId === o.id)?.unitId ?? null;
    return {
      objId: o.id,
      objIndex: idx,
      objName: `Objective ${idx + 1}`,
      guardUnitId: current,
      candidates: cands,
    };
  });
}

/** Burden of Trust: assign or clear a unit guarding an objective. */
export function setGuard(s: GameState, p: PlayerId, objId: string, unitId: string | null): string | null {
  const P = s.players[p];
  if (!P.secActive.includes('burden-of-trust')) return 'Burden of Trust is not active';
  const o = s.objectives.find((x) => x.id === objId);
  if (!o) return 'Objective not found';
  P.sec.guards ??= [];
  P.sec.guards = P.sec.guards.filter((g) => g.objId !== objId);
  if (unitId) {
    const u = s.units.find((x) => x.id === unitId);
    if (!u || u.owner !== p || !onBoard(u)) return 'Unit cannot guard';
    if (!unitInRange(s, u, o)) return `${u.name} is not in range of Objective ${s.objectives.indexOf(o) + 1}`;
    P.sec.guards = P.sec.guards.filter((g) => g.unitId !== unitId);
    P.sec.guards.push({ objId, unitId });
    log(s, `Burden of Trust: ${u.name} assigned to guard Objective ${s.objectives.indexOf(o) + 1}`, 'info', p);
  } else {
    log(s, `Burden of Trust: cleared guard on Objective ${s.objectives.indexOf(o) + 1}`, 'info', p);
  }
  return null;
}

export interface TemptingTargetCandidate {
  obj: GameState['objectives'][number];
  index: number;
}

/** A Tempting Target: candidate objectives in No Man's Land. */
export function temptingTargetCandidates(s: GameState, p: PlayerId): TemptingTargetCandidate[] {
  const P = s.players[p];
  if (!P.secActive.includes('a-tempting-target')) return [];
  return s.objectives
    .map((o, index) => ({ obj: o, index }))
    .filter(({ obj }) => obj.type !== 'home' && objInNML(s, obj));
}

/** A Tempting Target: select an objective in No Man's Land as the decoy target. */
export function setTemptingTarget(s: GameState, p: PlayerId, objId: string): string | null {
  const P = s.players[p];
  if (!P.secActive.includes('a-tempting-target')) return 'A Tempting Target is not active';
  const cands = temptingTargetCandidates(s, p);
  const match = cands.find((c) => c.obj.id === objId);
  if (!match) return 'That objective cannot be the Tempting Target';
  P.sec.temptingTarget = objId;
  log(s, `A Tempting Target: Objective ${match.index + 1} selected`, 'info', p);
  return null;
}

/** Human-friendly location description of an objective (e.g. Centre, Left Flank, Right Flank). */
export function objLocationDesc(s: GameState, o: { x: number; y: number; type?: string }): string {
  const W = tableW(s);
  const H = tableH(s);
  const cx = W / 2;
  const cy = H / 2;
  if (o.type === 'central' || (Math.abs(o.x - cx) < 3.5 && Math.abs(o.y - cy) < 3.5)) {
    return 'Centre';
  }
  const xDesc = o.x < cx - 5 ? 'Left' : o.x > cx + 5 ? 'Right' : 'Mid';
  const yDesc = o.y < cy - 6 ? 'Top' : o.y > cy + 6 ? 'Bottom' : 'Centre';
  if (xDesc === 'Mid') return `${yDesc} Mid`;
  if (yDesc === 'Centre') return `${xDesc} Flank`;
  return `${yDesc}-${xDesc}`;
}

/** Beacon: the units that may be selected, while the card was drawn this turn (empty otherwise, unless allowAnyTurn is true). */
export function beaconCandidates(s: GameState, p: PlayerId, allowAnyTurn = false): UnitState[] {
  const P = s.players[p];
  if (!P.secActive.includes('beacon')) return [];
  if (!allowAnyTurn && P.sec.beaconTurn !== undefined && P.sec.beaconTurn !== s.turn) return [];
  return s.units.filter((u) => u.owner === p && (onBoard(u) || u.status === 'embarked'));
}

/** Beacon: select the beacon unit ("when drawn, select one unit from your army"). */
export function setBeacon(s: GameState, p: PlayerId, unitId: string, allowAnyTurn = false): string | null {
  const u = beaconCandidates(s, p, allowAnyTurn).find((x) => x.id === unitId);
  if (!u) return 'That unit cannot be the Beacon now';
  s.players[p].sec.beacon = u.id;
  log(s, `Beacon: ${u.name}`, 'info', p);
  return null;
}
