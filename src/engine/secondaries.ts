// Chapter Approved 2026-27 secondary missions, scored automatically from the board state.
import { MISSIONS, secondaryById, type SecondaryRule } from './config';
import { shuffle } from './dice';
import { bodyTouchesPoly, bodyWhollyInPoly, circleTouchesPoly, circleWhollyInPoly, dist, gap, pointInPoly, polyCentroid, ptGap } from './geometry';
import { doneNow, inNoMansLand, tableQuarters, territoryPoly, unitInRange, zonePoly } from './missions';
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
    case 'controlNML2': return s.objectives.filter((o) => o.controller === p && !(o.type === 'home' && o.owner === p) && inNoMansLand(s, o)).length >= 2 ? 1 : 0;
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
  const why = redrawWhy(s, p, id);
  if (why && def.mandatoryRedraw) return redraw(s, p, id);
  if (why) askPick(s, { rule: def.name, key: 'redraw', player: p, of: 'option', ids: ['new', 'keep'], names: { new: 'Draw another card', keep: `Keep ${def.name}` }, text: `${why}: you can draw another card instead`, data: id });
  if (def.whenDrawn === 'beacon') {
    // the fastest unit that stays on the battlefield, until the player picks another in this phase (setBeacon)
    P.sec.beaconTurn = s.turn;
    const pace = (u: UnitState) => (hasKw(u, 'AIRCRAFT') ? 0 : alive(u)[0].profile.M ?? 0);
    const best = beaconCandidates(s, p).sort((a, b) => pace(b) - pace(a))[0];
    if (best) setBeacon(s, p, best.id);
  }
  if (def.whenDrawn === 'tempting-target') {
    // the opponent selects: the hardest one to reach first
    const mine = boardUnits(s, p).flatMap(alive), far = (o: Pt) => Math.min(...mine.map((m) => ptGap(m, o)));
    const ids = s.objectives.filter((o) => o.type !== 'home' && inNoMansLand(s, o)).sort((a, b) => far(b) - far(a)).map((o) => o.id);
    askPick(s, { rule: def.name, key: 'tempt', player: other(p), of: 'objective', ids, text: `${P.name} drew this card: 5 VP for controlling the objective you select` });
  }
  if (def.whenDrawn === 'guard') assignGuards(s, p);
}
onPick('tempt', (s, [id], { player }) => {
  s.players[other(player)].sec.temptingTarget = id;
  log(s, `A Tempting Target: ${s.players[player].name} selects objective ${s.objectives.findIndex((o) => o.id === id) + 1}`, 'info', player);
});

/** Burden of Trust: how far a unit is from being in range of an objective. */
export const guardGap = (s: GameState, u: UnitState, o: ObjectiveState) => (unitInRange(s, u, o) ? 0 : Math.min(...alive(u).map((m) => ptGap(m, o))));
/** Burden of Trust: every objective gets a guard, the nearest pairs first; the player can pick another unit in the Command phase (setGuard). */
export function assignGuards(s: GameState, p: PlayerId) {
  const pairs = s.objectives.flatMap((o) => boardUnits(s, p).map((u) => ({ objId: o.id, unitId: u.id, d: guardGap(s, u, o) }))).sort((a, b) => a.d - b.d);
  const guards: { objId: string; unitId: string }[] = s.players[p].sec.guards = [];
  // one unit for each, then the nearest again for what is left
  for (const twice of [false, true]) for (const { objId, unitId } of pairs) {
    if (!guards.some((g) => g.objId === objId || (!twice && g.unitId === unitId))) guards.push({ objId, unitId });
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
  /** Where its name stands, when the middle of the first area is not in it. */
  at?: Pt;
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
/** The ground of `poly` within `d` of the table's edge, as one shape: along the edge, then back along the line `d` inside it. */
function edgeBand(poly: Pt[], W: number, H: number, d: number): Pt[] {
  const inner = sideOf(sideOf(sideOf(sideOf(poly, 'x', d, false), 'x', W - d, true), 'y', d, false), 'y', H - d, true);
  // the part of a ring that lies on the edges, without its line through the middle of the table
  const along = (ring: Pt[], k: number) => {
    const on = ring.map((q) => Math.min(Math.abs(q.x - k), Math.abs(W - k - q.x), Math.abs(q.y - k), Math.abs(H - k - q.y)) < 1e-6);
    const same = (a: Pt, b: Pt) => [k, W - k].some((e) => Math.abs(a.x - e) + Math.abs(b.x - e) < 1e-6) || [k, H - k].some((e) => Math.abs(a.y - e) + Math.abs(b.y - e) < 1e-6);
    const first = ring.findIndex((q, i) => on[i] && !same(ring[(i + ring.length - 1) % ring.length], q));
    return [...ring.slice(first), ...ring.slice(0, first)].filter((q) => on[ring.indexOf(q)]);
  };
  return [...along(poly, 0), ...along(inner, d).reverse()];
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
    case 'display-of-might': g.todo = "Have more units than your opponent in No Man's Land"; g.objectives = at((o) => inNoMansLand(s, o)); break;
    case 'outflank': {
      const far = territoryPoly(s, e);
      g.todo = 'Have a unit within 6" of a battlefield edge, outside your territory. Two at opposite edges for 5 VP';
      g.areas = [edgeBand(far, W, H, 6)];
      const c = polyCentroid(far), side = Math.abs(c.x - W / 2) / W > Math.abs(c.y - H / 2) / H;
      g.at = side ? { x: c.x < W / 2 ? 3 : W - 3, y: H / 2 } : { x: W / 2, y: c.y < H / 2 ? 3 : H - 3 };
      break;
    }
    case 'beacon': g.todo = 'Take the Beacon unit out of your deployment zone, for 5 VP out of your territory'; if (S.beacon) g.units = [S.beacon]; break;
    case 'a-grievous-blow': g.todo = 'Destroy an enemy unit that began with 13 or more models'; break;
    case 'defend-stronghold': g.todo = 'Control your home objective and keep the enemy out of your deployment zone'; g.objectives = at((o) => home(o, p)); break;
    case 'engage-on-all-fronts': g.todo = 'Have units in three or four table quarters, more than 6" from the centre'; g.circles = [{ ...centre, r: 6 }]; break;
    case 'secure-no-mans-land': g.todo = "Control two objectives in No Man's Land"; g.objectives = at((o) => inNoMansLand(s, o)); break;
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

/** Burden of Trust, in the own Command phase: this unit guards that objective until the start of the next own turn, wherever it is now. */
export function setGuard(s: GameState, p: PlayerId, objId: string, unitId: string): string | null {
  const P = s.players[p], u = boardUnits(s, p).find((x) => x.id === unitId);
  if (!P.secActive.includes('burden-of-trust') || s.active !== p || s.phase !== 'command') return 'Guards are picked in your Command phase';
  if (!u) return 'Only a unit on the battlefield can guard';
  P.sec.guards = [...P.sec.guards.filter((g) => g.objId !== objId), { objId, unitId }];
  log(s, `Burden of Trust: ${u.name} guards objective ${s.objectives.findIndex((o) => o.id === objId) + 1}`, 'info', p);
  return null;
}

/** Beacon: the units that can be picked, in the phase the card was drawn: on the battlefield, or in a transport there. */
export const beaconCandidates = (s: GameState, p: PlayerId): UnitState[] => {
  const { secActive, sec } = s.players[p], there = (u: UnitState) => onBoard(u) || (u.status === 'embarked' && onBoard(unitById(s, u.embarkedIn!)));
  return secActive.includes('beacon') && sec.beaconTurn === s.turn && s.phase === 'command' ? s.units.filter((u) => u.owner === p && there(u)) : [];
};
export function setBeacon(s: GameState, p: PlayerId, unitId: string): string | null {
  const u = beaconCandidates(s, p).find((x) => x.id === unitId);
  if (!u) return 'That unit cannot be the Beacon now';
  s.players[p].sec.beacon = u.id;
  log(s, `Beacon: ${u.name}`, 'info', p);
  return null;
}
