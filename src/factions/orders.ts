import { addTimed, type Effect, activeRules } from '../rules-engine/effects';
import { alive, boardUnits, centreOf, log, onBoard, playsItself, pushFx, unitById, unitDistance } from '../engine/state';
import { askPick, onPick } from '../engine/picks';
import type { GameState, PlayerId, UnitState } from '../engine/types';

export type OrderName =
  | 'Move! Move! Move!'
  | 'Fix Bayonets!'
  | 'Take Aim!'
  | 'First Rank, Fire! Second Rank, Fire!'
  | 'Take Cover!'
  | 'Duty and Honour!'
  | 'On My Signal';

export const ORDER_NAMES: OrderName[] = [
  'Take Aim!',
  'Move! Move! Move!',
  'First Rank, Fire! Second Rank, Fire!',
  'Take Cover!',
  'Fix Bayonets!',
  'Duty and Honour!',
];

export const ORDER_EFFECTS: Record<OrderName, Effect[]> = {
  'Take Aim!': [{ attack: 'ranged', skill: 1 }],
  'Fix Bayonets!': [{ attack: 'melee', skill: 1 }],
  'Move! Move! Move!': [{ move: 3 }],
  'First Rank, Fire! Second Rank, Fire!': [{ rapidFireAttacks: 1 }],
  'Take Cover!': [{ defend: { save: 1, saveMax3: true } }],
  'Duty and Honour!': [{ ld: 1, oc: 1 }],
  'On My Signal': [{}], // a D6" Normal move when an enemy unit ends a move within 8" (factions/index.ts)
};

/** ORDER_EFFECTS in words, for the button that issues it. */
export const ORDER_TEXT: Record<OrderName, string> = {
  'Take Aim!': '+1 to Ballistic Skill',
  'Fix Bayonets!': '+1 to Weapon Skill',
  'Move! Move! Move!': '+3" Move',
  'First Rank, Fire! Second Rank, Fire!': '+1 attack with Rapid Fire weapons',
  'Take Cover!': '+1 to saves, 3+ at best',
  'Duty and Honour!': '+1 Leadership and Objective Control',
  'On My Signal': 'D6" move when an enemy ends a move within 8"',
};

const hasEnh = (u: UnitState, n: string) => !!u.enhancements?.some((e) => e.name === n);

export function isOfficer(u: UnitState): boolean {
  return u.keywords.includes('OFFICER') || u.abilities.some((a) => a.name === 'Voice of Command') || hasEnh(u, 'Battalion Commander');
}

/** Where an Officer's Orders are measured from: itself, or (embarked) its TRANSPORT with Mobile Command Vehicle (one
 *  Officer per transport, in the Command phase) or when VOX-RELAY was used on it. */
export function orderOrigin(s: GameState, officer: UnitState): UnitState | null {
  if (onBoard(officer)) return officer;
  if (officer.status !== 'embarked' || !officer.embarkedIn) return null;
  const t = unitById(s, officer.embarkedIn);
  if (!t || !onBoard(t)) return null;
  if ((officer.timed ?? []).some((x) => x.mark === 'VOX-RELAY')) return t;
  const first = s.units.find((x) => x.embarkedIn === t.id && x.status === 'embarked' && isOfficer(x));
  return t.abilities.some((a) => a.name === 'Mobile Command Vehicle') && first?.id === officer.id && s.phase === 'command' ? t : null;
}

/** Officers of a player that can issue Orders now (on the battlefield, or from inside a command transport). */
export const officersOf = (s: GameState, p: PlayerId) => s.units.filter((u) => u.owner === p && isOfficer(u) && alive(u).length > 0 && !!orderOrigin(s, u));

export function officerOrderCapacity(u: UnitState, s?: GameState): number {
  if (!isOfficer(u)) return 0;
  let n = 1;
  const name = u.name;
  if (name.includes('Lord Solar') || name.includes('Creed') || name.includes('Lord Marshal Dreir')) n = 3;
  else if (name.includes('Castellan') || name.includes('Gaunt') || name.includes('Yarrick') || name.includes('Commander')) n = 2;
  else if (name.includes('Militarum Tempestus Command Squad') && u.abilities.some((a) => a.name.toLowerCase().includes('command rod'))) n = 2;
  if (hasEnh(u, 'Battalion Commander')) n = Math.max(n, 2);
  if (hasEnh(u, 'Drill Commander')) n += 1;
  if (u.enhancements?.some((e) => e.name === 'Grand Strategist' && e.text?.includes('additional Order'))) n += 1;
  // Ruthless Discipline (Grizzled Company): one more Order
  if (s && activeRules(s, u.owner).includes('Grizzled Company')) n += 1;
  return n;
}

export function officerAllowedOrders(u: UnitState, s?: GameState): OrderName[] {
  const name = u.name;
  // Absolutist Principles (Abhuman Auxiliaries): Commissars can also issue Take Aim!
  if (name === 'Commissar') return s && activeRules(s, u.owner).includes('Absolutist Principles') ? ['Duty and Honour!', 'Fix Bayonets!', 'Take Aim!'] : ['Duty and Honour!', 'Fix Bayonets!'];
  if (name.startsWith('Commissar Graves')) return ['Move! Move! Move!', 'Duty and Honour!', 'Fix Bayonets!'];
  // Squadron Command (Armoured Infantry): On My Signal for ARMOURED SKIRMISHER units
  return s && activeRules(s, u.owner).some((r) => r === 'Squadron Command' || r === 'Armoured Infantry') ? [...ORDER_NAMES, 'On My Signal'] : ORDER_NAMES;
}

// Decisive Command (MFM v1.7): once per battle round, per army, the Order also goes to every eligible unit within 6" of its target
const decisive = (s: GameState | undefined, u: UnitState) => !!s && u.abilities.some((a) => a.name === 'Decisive Command') && (s.decisiveTurn ?? -1) !== s.round;

export function officerOrderRange(u: UnitState, s?: GameState): number {
  if (u.abilities.some((a) => a.name.toLowerCase() === 'master vox')) return 24;
  if (hasEnh(u, 'Laud Hailer')) return 12;
  return u.abilities.some((a) => a.name === 'Vox-net') ? 12 : 6;
}

export function canOfficerTarget(officer: UnitState, target: UnitState, s?: GameState, anyRange = false): boolean {
  if (officer.owner !== target.owner) return false;
  if (!onBoard(target) || !alive(target).length) return false;
  if (target.battleShocked) return false;
  const from = s ? orderOrigin(s, officer) : officer;
  if (!from) return false;
  // VOX-RELAY: Orders to TRANSPORT units (not TITANIC) at any distance
  const relay = (officer.timed ?? []).some((x) => x.mark === 'VOX-RELAY') && target.keywords.includes('TRANSPORT') && !target.keywords.includes('TITANIC');
  // Vox-relay Beacon: a REGIMENT unit within 6" of the token is in range of every Officer
  const beacon = s?.players[officer.owner].voxBeacon;
  const byBeacon = !!beacon && target.keywords.includes('REGIMENT') && alive(target).some((m) => Math.hypot(m.x - beacon.x, m.y - beacon.y) <= 6 + m.r);
  if (!anyRange && !relay && !byBeacon && unitDistance(from, target) > officerOrderRange(officer, s) + 1e-6) return false;

  const det = s ? activeRules(s, officer.owner) : [];
  const armouredInfantry = det.includes('Squadron Command') || det.includes('Armoured Infantry');

  const name = officer.name;
  // Abhuman Detail; Absolutist Principles: a Commissar can order OGRYN (ABHUMAN) units
  if (name.startsWith('Commissar') && (hasEnh(officer, 'Abhuman Detail') ? hasKwAny(target, ['OGRYN', 'BULLGRYN']) : false)) return true;
  if (name.startsWith('Commissar') && det.includes('Absolutist Principles') && hasKwAny(target, ['OGRYN SQUAD', 'BULLGRYN SQUAD', 'RATLINGS', 'OGRYN', 'BULLGRYN'])) return true;
  if (hasEnh(officer, 'Battalion Commander')) return target.keywords.includes('TITANIC') || target.keywords.includes('SQUADRON');
  if (hasEnh(officer, 'Drill Commander') && hasKwAny(target, ['REGIMENT', 'SQUADRON', 'TITANIC'])) return true;
  if (name.includes('Lord Solar') || name.includes('Yarrick')) {
    return target.keywords.includes('REGIMENT') || target.keywords.includes('SQUADRON') || target.keywords.includes('TITANIC');
  }
  if (name.includes('Leman Russ Commander') || name.includes('Rogal Dorn Commander')) {
    return target.keywords.includes('SQUADRON');
  }
  if (name.startsWith('Commissar Graves')) {
    return target.keywords.includes('REGIMENT') || target.keywords.includes('SQUADRON');
  }
  if (name.includes('Gaunt’s Ghosts') || name.includes("Gaunt's Ghosts")) {
    return target.keywords.includes('REGIMENT') || target.keywords.includes('GAUNT’S GHOSTS') || target.keywords.includes("GAUNT'S GHOSTS");
  }

  // Flexible Command: SQUADRON units too, this phase
  const flexible = (officer.timed ?? []).some((t) => t.mark === 'Flexible Command');
  return target.keywords.includes('REGIMENT') || ((armouredInfantry || flexible) && target.keywords.includes('SQUADRON'));
}

const hasKwAny = (u: UnitState, ks: string[]) => ks.some((k) => u.keywords.includes(k));

export function currentOrders(u: UnitState): string[] {
  return (u.timed ?? []).filter((t) => t.label.startsWith('Order: ')).map((t) => t.label.slice(7));
}

export function ordersRemaining(s: GameState, officer: UnitState): number {
  const cap = officerOrderCapacity(officer, s);
  const used = (s.ordersUsed ?? {})[officer.id] ?? 0;
  return Math.max(0, cap - used);
}

export function issueOrder(s: GameState, officerId: string, targetId: string, order: OrderName): string | null {
  const officer = unitById(s, officerId);
  const target = unitById(s, targetId);
  if (!officer || !target) return 'Unit not found';
  if (ordersRemaining(s, officer) <= 0) return `${officer.name} has no orders remaining this turn`;
  if (!officerAllowedOrders(officer, s).includes(order)) return `${officer.name} cannot issue ${order}`;
  if (!canOfficerTarget(officer, target, s)) return `${target.name} is not an eligible target for ${officer.name}`;
  if (order === 'On My Signal' && !target.keywords.includes('ARMOURED SKIRMISHER')) return 'On My Signal: only ARMOURED SKIRMISHER units';
  (s.ordersUsed ??= {})[officer.id] = ((s.ordersUsed ?? {})[officer.id] ?? 0) + 1;
  giveOrder(s, officer, target, order);
  return null;
}

function giveOrder(s: GameState, officer: UnitState, target: UnitState, order: OrderName) {
  // Unless Creed's Lord Castellan allows 2 orders to a Regiment unit, clear existing orders
  const creedAllowance = officer.name.includes('Creed') && target.keywords.includes('REGIMENT') && currentOrders(target).length === 1;
  if (!creedAllowance) {
    target.timed = (target.timed ?? []).filter((t) => !t.label.startsWith('Order: '));
  }

  const dc = decisive(s, officer);
  applyOrder(s, officer, target, order);
  if (dc) {
    boardUnits(s, officer.owner).filter((u) => u.id !== target.id && !u.battleShocked && unitDistance(u, target) <= 6 + 1e-6 && canOfficerTarget(officer, u, s, true) && !currentOrders(u).length).forEach((u) => applyOrder(s, officer, u, order));
    s.decisiveTurn = s.round;
  }
  const others = (ok: (u: UnitState) => boolean) => boardUnits(s, officer.owner)
    .filter((u) => u.id !== target.id && !u.battleShocked && ok(u) && !currentOrders(u).length).sort((a, b) => b.pts - a.pts);
  // Over the Top: Move! Move! Move! to every INFANTRY REGIMENT unit, at any range
  if (order === 'Move! Move! Move!' && (officer.timed ?? []).some((t) => t.mark === 'Over the Top')) others((u) => u.keywords.includes('INFANTRY') && u.keywords.includes('REGIMENT')).forEach((u) => applyOrder(s, officer, u, order));
  // the same Order to up to n more units
  const more = (rule: string, n: number, ok: (u: UnitState) => boolean) => askPick(s, {
    rule, key: 'sameOrder', player: officer.owner, text: `They get ${order} too: ${ORDER_TEXT[order]}`, of: 'unit', ids: others(ok).map((u) => u.id), n, optional: true, by: officer.id, data: order,
  });
  if (hasEnh(officer, 'Exemplary Officer') && target.id === officer.id) more('Exemplary Officer', 2, (u) => u.keywords.includes('PLATOON') && unitDistance(officer, u) <= 3 + 1e-6);
  if (hasEnh(officer, 'Calm Under Fire') && target.keywords.includes('SQUADRON') && s.calmUnderFireTurn !== s.turn) more('Calm Under Fire', 1, (u) => u.keywords.includes('SQUADRON'));
  if (hasEnh(officer, 'Bombast-class Vox-array') && officer.abilities.some((a) => a.name.toLowerCase() === 'master vox') && target.keywords.includes('REGIMENT'))
    more('Bombast-class Vox-array', 2, (u) => u.keywords.includes('REGIMENT') && canOfficerTarget(officer, u, s));
}
onPick('sameOrder', (s, ids, { rule, by, data }) => {
  if (rule === 'Calm Under Fire') s.calmUnderFireTurn = s.turn;
  for (const id of ids) applyOrder(s, unitById(s, by!), unitById(s, id), data as OrderName);
});

function applyOrder(s: GameState, officer: UnitState, target: UnitState, order: OrderName) {
  for (const e of ORDER_EFFECTS[order]) {
    // Independent Operatives: the Order lasts until a new one replaces it (or the unit is Battle-shocked)
    addTimed(s, target, { e, label: `Order: ${order}`, mark: `order:${order}`, until: target.abilities.some((a) => a.name === 'Independent Operatives') ? 'battle' : 'nextCommand', by: officer.owner });
  }

  pushFx(s, { kind: 'skill', unitId: officer.id, owner: officer.owner, at: centreOf(target), name: 'Voice of Command', who: `${officer.name} → ${order}`, style: 'tech', epic: false });
  log(s, `[Order] Voice of Command (Army Rule): ${officer.name} issued order: ${order} to ${target.name}`, 'info', officer.owner);
}

/** Coordinated Action: Orders on either of these two units affect both, this phase. */
export function copyOrders(s: GameState, u: UnitState, o: UnitState) {
  const share = (from: UnitState, to: UnitState) => {
    for (const t of (from.timed ?? []).filter((x) => x.label.startsWith('Order: ')))
      if (!currentOrders(to).includes(t.label.slice(7))) addTimed(s, to, { ...t, until: 'phase' });
  };
  share(u, o); share(o, u);
  log(s, `Coordinated Action: ${u.name} and ${o.name} share their Orders this phase`, 'info', u.owner);
}

/** The bot's Orders. */
export function autoIssueOrders(s: GameState, p: PlayerId) {
  for (const officer of officersOf(s, p)) autoIssueFor(s, officer);
}

/** One Order outside the usual count (Inspired Command, Snap To It, Servo-scribes, Reactive Command): the unit, then the Order. */
export function extraOrder(s: GameState, officer: UnitState, rule: string) {
  if (!isOfficer(officer) || !orderOrigin(s, officer)) return;
  const [free, ordered] = [false, true].map((has) => boardUnits(s, officer.owner).filter((t) => canOfficerTarget(officer, t, s) && !!currentOrders(t).length === has).sort((a, b) => worth(s, b) - worth(s, a)));
  askPick(s, { rule, key: 'orderTarget', player: officer.owner, text: `${officer.name} issues one more Order: to which unit?`, of: 'unit', ids: (playsItself(s, officer.owner) ? free : [...free, ...ordered]).map((t) => t.id), by: officer.id });
}
onPick('orderTarget', (s, [id], { rule, by }) => orderTo(s, unitById(s, by!), unitById(s, id), rule));

/** The Order the bot gives this unit. */
function pickOrder(officer: UnitState, target: UnitState, s: GameState): OrderName {
  const allowed = officerAllowedOrders(officer, s);
  const tc = centreOf(target);
  const objectives = s.objectives ?? [];
  const nearObjective = objectives.some((o) => Math.hypot(o.x - tc.x, o.y - tc.y) <= 4.0);
  const enemyUnits = boardUnits(s, (1 - target.owner) as PlayerId);
  const enemyNearby = enemyUnits.some((e) => unitDistance(target, e) <= 24);
  const enemyVeryClose = enemyUnits.some((e) => unitDistance(target, e) <= 9);

  // 1. Melee specialists (Bullgryn, Rough Riders, Ogryn)
  if (target.keywords.includes('MOUNTED') || target.keywords.includes('BULLGRYN') || target.keywords.includes('OGRYN')) {
    if (enemyVeryClose && allowed.includes('Fix Bayonets!')) return 'Fix Bayonets!';
    if (allowed.includes('Move! Move! Move!')) return 'Move! Move! Move!';
    if (allowed.includes('Fix Bayonets!')) return 'Fix Bayonets!';
  }

  // 2. High OC battleline / infantry contesting or holding an objective -> Duty and Honour! (+1 OC, +1 Ld to secure VP)
  if (nearObjective && (target.keywords.includes('BATTLELINE') || target.keywords.includes('INFANTRY') || target.keywords.includes('REGIMENT'))) {
    if (allowed.includes('Duty and Honour!')) return 'Duty and Honour!';
  }

  // 3. Early turn repositioning: infantry far from objectives need to reach No Man's Land
  const closestObjDist = objectives.length ? Math.min(...objectives.map((o) => Math.hypot(o.x - tc.x, o.y - tc.y))) : 99;
  if (s.round <= 2 && closestObjDist > 7.0 && !target.keywords.includes('ARTILLERY') && (target.keywords.includes('INFANTRY') || target.keywords.includes('REGIMENT'))) {
    if (allowed.includes('Move! Move! Move!')) return 'Move! Move! Move!';
  }

  // 4. Primary offensive shooting: Take Aim! (+1 to Hit)
  // Essential for Tanks, Heavy Weapons, Kasrkin, Scions, and firing squads
  if (allowed.includes('Take Aim!') && (enemyNearby || target.keywords.includes('ARTILLERY') || target.keywords.includes('SQUADRON') || target.keywords.includes('VEHICLE'))) {
    return 'Take Aim!';
  }

  // 5. Armoured skirmishers waiting for enemy advance
  if (allowed.includes('On My Signal') && target.keywords.includes('ARMOURED SKIRMISHER') && !enemyNearby) {
    return 'On My Signal';
  }

  // 6. Rapid Fire specialists with enemies in rapid fire range
  if (allowed.includes('First Rank, Fire! Second Rank, Fire!') && enemyUnits.some((e) => unitDistance(target, e) <= 12)) {
    return 'First Rank, Fire! Second Rank, Fire!';
  }

  // 7. Defensive survival: Take Cover! (+1 Save)
  if (allowed.includes('Take Cover!')) {
    return 'Take Cover!';
  }

  if (allowed.includes('Take Aim!')) return 'Take Aim!';
  if (allowed.includes('Duty and Honour!')) return 'Duty and Honour!';
  return allowed[0] ?? 'Take Aim!';
}

/** One Order to this unit, outside the count. */
export function orderTo(s: GameState, officer: UnitState, target: UnitState, rule: string) {
  const best = pickOrder(officer, target, s);
  const ids = officerAllowedOrders(officer, s).filter((o) => o !== 'On My Signal' || target.keywords.includes('ARMOURED SKIRMISHER')).sort((a, b) => Number(b === best) - Number(a === best));
  askPick(s, { rule, key: 'order', player: officer.owner, text: `The Order for ${target.name}`, of: 'option', ids, names: Object.fromEntries(ids.map((o) => [o, `${o} ${ORDER_TEXT[o]}`])), by: officer.id, data: target.id });
}
onPick('order', (s, [order], { by, data }) => { if (onBoard(unitById(s, data!))) giveOrder(s, unitById(s, by!), unitById(s, data!), order as OrderName); });

/** What an Order on this unit is worth: battleline and infantry on an objective, tanks and heavy guns, the expensive ones. */
function worth(s: GameState, u: UnitState) {
  const c = centreOf(u), near = (s.objectives ?? []).some((o) => Math.hypot(o.x - c.x, o.y - c.y) <= 4);
  return (u.pts ?? 50) + (near && (u.keywords.includes('BATTLELINE') || u.keywords.includes('REGIMENT')) ? 120 : 0)
    + (u.keywords.includes('SQUADRON') || u.keywords.includes('VEHICLE') ? 80 : 0) + (u.keywords.includes('ARTILLERY') ? 70 : 0);
}

function autoIssueFor(s: GameState, officer: UnitState) {
  const p = officer.owner;
  let guard = 0;
  const failedTargetIds = new Set<string>();

  while (ordersRemaining(s, officer) > 0 && ++guard < 25) {
    const targets = boardUnits(s, p).filter((t) => !failedTargetIds.has(t.id) && canOfficerTarget(officer, t, s));
    // prioritize targets that don't have an order yet
    const unissued = targets.filter((t) => currentOrders(t).length === 0);
    const pool = unissued.length ? unissued : targets.filter((t) => officer.name.includes('Creed') && currentOrders(t).length === 1);
    if (!pool.length) break;

    const bestTarget = pool.sort((a, b) => worth(s, b) - worth(s, a))[0];
    const allowed = officerAllowedOrders(officer, s);
    const preferred = pickOrder(officer, bestTarget, s);

    const candidates = [preferred, ...allowed.filter((o) => o !== preferred)];
    let issued = false;
    for (const ord of candidates) {
      const err = issueOrder(s, officer.id, bestTarget.id, ord);
      if (err === null) {
        issued = true;
        break;
      }
    }

    if (!issued) {
      failedTargetIds.add(bestTarget.id);
    }
  }
}
