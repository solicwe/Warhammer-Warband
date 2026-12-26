// Healing (Core Rules 02.02.04) and models that come back (01.02.03): one place for every ability, stratagem and army rule.
import { weaponValue } from './attack';
import { plural } from './text';
import { RULES } from './config';
import { bodyAt, dist, EPS, gap, onTable } from './geometry';
import { terrainBars } from './pathing';
import { alive, boardUnits, centreOf, engagedEnemies, log, onBoard, other, pushFx, tableH, tableW } from './state';
import { hasRoom } from './transport';
import type { GameState, ModelState, Pt, UnitState } from './types';

const lost = (m: ModelState) => m.profile.W - m.wounds;

/** "One model in that unit heals n wounds": the model that gains the most (a CHARACTER first); what is left over is lost. */
export function heal(s: GameState, u: UnitState, n: number, ms = alive(u)): number {
  const gain = (m: ModelState) => Math.min(n, lost(m));
  const m = ms.filter((x) => !x.dead && lost(x) > 0).sort((a, b) => gain(b) - gain(a) || Number(b.isCharacter) - Number(a.isCharacter))[0];
  if (!m) return 0;
  const k = gain(m);
  m.wounds += k;
  pushFx(s, { kind: 'heal', unitId: u.id, owner: u.owner, at: centreOf(u), n: k });
  return k;
}

/** The destroyed models that can come back (never a CHARACTER), the best armed first. */
const fallen = (u: UnitState, which: (m: ModelState) => boolean) => u.models.filter((m) => m.dead && !m.isCharacter && which(m)).sort((a, b) => weaponValue(b) - weaponValue(a));

/** Is there a spot for the model at `p`: on the table and the terrain, on no other model, out of Engagement Range of `foes`? */
function free(s: GameState, m: ModelState, others: ModelState[], foes: ModelState[]) {
  return (p: Pt) => onTable(bodyAt(m, p), tableW(s), tableH(s)) && others.every((o) => gap(o, bodyAt(m, p)) > -EPS)
    && foes.every((e) => gap(e, bodyAt(m, p)) > RULES.engagementRange + 0.02) && !terrainBars(s, m, p);
}
const standing = (s: GameState, u: UnitState, m: ModelState) => s.units.filter((x) => onBoard(x) || x.id === u.id).flatMap(alive).filter((o) => o.id !== m.id);
const ring = (at: Pt, r: number, n = 16): Pt[] => Array.from({ length: n }, (_, k) => ({ x: at.x + Math.cos((k / n) * Math.PI * 2) * r, y: at.y + Math.sin((k / n) * Math.PI * 2) * r }));

/** Put a model down at `at` or as near to it as there is room (up to 8"), not within Engagement Range of an enemy. */
export function setBackUp(s: GameState, u: UnitState, m: ModelState, at: Pt): boolean {
  const ok = free(s, m, standing(s, u, m), boardUnits(s, other(u.owner)).flatMap(alive));
  for (let r = 0; r <= 8; r += 0.5) {
    const p = (r ? ring(at, r) : [at]).find(ok);
    if (p) { m.x = p.x; m.y = p.y; return true; }
  }
  return false;
}

/** A destroyed model rejoins its unit with `w` wounds: where it fell, or as near to it as coherency with `mates` (the models that
 *  were up) allows; only enemy units the unit is engaged with already may be engaged by it. In a transport it needs room.
 *  False: it cannot be set up and stays destroyed. */
function rejoin(s: GameState, u: UnitState, m: ModelState, mates: ModelState[], w: number): boolean {
  if (u.status === 'embarked' ? !hasRoom(s, u, m) : onBoard(u) && !standBeside(s, u, m, mates)) return false;
  m.dead = false; m.wounds = w;
  return true;
}
function standBeside(s: GameState, u: UnitState, m: ModelState, mates: ModelState[]): boolean {
  const fighting = new Set(engagedEnemies(s, u).map((e) => e.id));
  const ok = free(s, m, standing(s, u, m), boardUnits(s, other(u.owner)).filter((e) => !fighting.has(e.id)).flatMap(alive));
  const { near, max } = RULES.coherency, all = alive(u), fell = { x: m.x, y: m.y };
  const joins = (p: Pt) => mates.some((x) => gap(x, bodyAt(m, p)) <= near) && all.every((x) => gap(x, bodyAt(m, p)) <= max);
  const p = [fell, ...mates.flatMap((x) => [0.05, 0.7, 1.35, near - 0.01].flatMap((d) => ring(x, x.r + m.r + d)))]
    .sort((a, b) => dist(a, fell) - dist(b, fell)).find((q) => joins(q) && ok(q));
  if (!p) return false;
  m.x = p.x; m.y = p.y;
  return true;
}

/** Up to n destroyed models of the unit come back with all their wounds. */
export function revive(s: GameState, u: UnitState, n: number, which: (m: ModelState) => boolean = () => true): number {
  const mates = alive(u);
  const back = mates.length ? fallen(u, which).slice(0, n).filter((m) => rejoin(s, u, m, mates, m.profile.W)).length : 0;
  if (back) pushFx(s, { kind: 'heal', unitId: u.id, owner: u.owner, at: centreOf(u), n: back, revive: true });
  return back;
}

/** "That unit heals n wounds": wound by wound to a wounded model; when every model has all its wounds, a destroyed one is revived with one. */
export function healUnit(s: GameState, u: UnitState, n: number, why: string): number {
  const mates = alive(u);
  let left = n, back = 0;
  while (left > 0) {
    const hurt = alive(u).filter((m) => lost(m) > 0).sort((a, b) => Number(b.isCharacter) - Number(a.isCharacter))[0];
    if (hurt) hurt.wounds += 1;
    else if (mates.length && fallen(u, () => true).some((m) => rejoin(s, u, m, mates, 1))) back += 1;
    else break;
    left -= 1;
  }
  const k = n - left;
  if (!k) return 0;
  pushFx(s, back ? { kind: 'heal', unitId: u.id, owner: u.owner, at: centreOf(u), n: back, revive: true } : { kind: 'heal', unitId: u.id, owner: u.owner, at: centreOf(u), n: k });
  log(s, `${why}: ${u.name} heals ${plural(k, 'wound')}${back ? ` (${back} model${back > 1 ? 's return' : ' returns'})` : ''}`, 'info', u.owner);
  return k;
}
