// The game can set up every unit by itself. A mob of 20 with a leader on a bigger base once had no legal shape at all:
// the bot never got it on the table, and it was destroyed in Reserves at the end of round 3.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import '../factions';
import { botAct } from '../ai/bot';
import { buildUnits, canLeaderAttach } from './army';
import { shootingModes } from './attack';
import { RULES } from './config';
import { chargeEligibility, compactFormation, createGame, findPlacement, formationAt, ingressUnit, placeUnit, tightFormation } from './game';
import { bodyAt, bodyBox, coherencyProblems, gap } from './geometry';
import { alive } from './state';
import { game as open, put } from './testGame';
import type { ArmyList, ArmyUnitEntry, DatasheetData, FactionData, Pt, UnitState } from './types';

const DIR = 'public/data/factions';
const load = (id: string) => JSON.parse(fs.readFileSync(`${DIR}/${id}.json`, 'utf8')) as FactionData;
const ORK = load('ORK');
const list = (factionId: string, units: ArmyUnitEntry[]): ArmyList => ({ name: 't', factionId, battleSize: 'strike-force', detachments: [], units });
const boyz: ArmyUnitEntry[] = [{ uid: 'b', datasheet: 'Boyz', models: 20, pts: 160 }, { uid: 'l', datasheet: 'Warboss', models: 1, pts: 75, attachTo: 'b' }];
const game = (a: ArmyUnitEntry[] = [boyz[0]]) => createGame({ lists: [list('ORK', a), list('ORK', [{ uid: 'e', datasheet: 'Gretchin', models: 10, pts: 40 }])], factions: [ORK, ORK], names: ['A', 'B'], deploymentId: 'take-and-hold-vs-purge-the-foe-3', seed: 5 });

/** Every datasheet at its biggest size, alone and with each leader; units with the same bases count once. */
function mobs(): UnitState[] {
  const seen = new Set<string>(), out: UnitState[] = [];
  const bases = (d: DatasheetData) => JSON.stringify([d.models.map((m) => m.base), size(d, Math.min)]);
  const size = (d: DatasheetData, pick: (...n: number[]) => number) => pick(...(d.points[0]?.options ?? [{ models: 1 }]).map((o) => o.models));
  for (const f of fs.readdirSync(DIR)) {
    const F = load(f.slice(0, -5));
    const leaders = [...new Map(F.datasheets.filter((x) => x.leads.length).map((x) => [bases(x) + x.leads.join(), x])).values()];
    for (const d of F.datasheets) for (const l of [null, ...new Map(leaders.filter((x) => x !== d && canLeaderAttach(x, d)).map((x) => [bases(x), x])).values()]) {
      const units: ArmyUnitEntry[] = [{ uid: 'b', datasheet: d.name, models: size(d, Math.max), pts: 0 }, ...(l ? [{ uid: 'l', datasheet: l.name, models: size(l, Math.min), pts: 0, attachTo: 'b' }] : [])];
      const u = buildUnits(list(F.id, units), F, 0)[0];
      const key = u?.models.map((m) => [m.r, m.hl, m.hw, m.hull, m.isCharacter]).sort().join();
      if (!u || seen.has(key)) continue;
      seen.add(key);
      out.push(u);
    }
  }
  return out;
}

describe('every unit at its biggest size, with every leader', () => {
  const all = mobs(), c = { x: 22, y: 30 };
  const legal = (u: UnitState, pos: Map<string, Pt>) => {
    const ms = alive(u), at = ms.map((m) => bodyAt(m, pos.get(m.id)!));
    return !coherencyProblems(at, RULES.coherency.near, RULES.coherency.max, ms).length && !at.some((a, i) => at.some((b, j) => j < i && gap(a, b) < -0.02));
  };
  it('has legal ready-made shapes', () => {
    expect(all.length).toBeGreaterThan(150);
    for (const [name, shape] of Object.entries({ formationAt, compactFormation, tightFormation })) expect(all.filter((u) => !legal(u, shape(u, c))).map((u) => u.name), name).toEqual([]);
  });
  it('finds a place when deploying, by Deep Strike and from the edge of the table', () => {
    const s = game(), foe = s.units.find((u) => u.owner === 1)!;
    placeUnit(s, foe, formationAt(foe, { x: 22, y: 5 }));
    for (const how of ['deploy', 'deepStrike', 'ingress'] as const) {
      s.round = how === 'deploy' ? 0 : 3;
      // aircraft always start in Reserves; the 34" hull of the Manta fits between the ruins of no layout
      const some = all.filter((u) => u.name !== 'Manta' && (how !== 'deploy' || !u.keywords.includes('AIRCRAFT')));
      expect(some.filter((u) => { s.units = [u, foe]; return !findPlacement(s, u, how); }).map((u) => u.name), how).toEqual([]);
    }
  });
});

it('the bot sets up a Warboss with 20 Boyz', () => {
  const s = game(boyz);
  for (let i = 0; i < 40 && s.phase === 'deploy'; i++) botAct(s);
  expect(s.units[0].models).toHaveLength(21);
  expect(s.units[0].status).toBe('board');
});

describe('a base wider than 6" arrives touching the edge of the table (03.02.02)', () => {
  const arrive = (id: string, name: string) => {
    const s = open({ id, units: [[name, 1]] }), u = s.units[0];
    put(s, 'p1-x0', { x: 22, y: 30 });
    s.phase = 'movement';
    expect(ingressUnit(s, u, findPlacement(s, u, 'ingress')!).errors).toEqual([]);
    const k = bodyBox(u.models[0]);
    expect(Math.min(k.x0, k.y0, 44 - k.x1, 60 - k.y1)).toBeCloseTo(0);
    return { s, u };
  };
  it('and that turn it neither shoots nor charges', () => {
    const { s, u } = arrive('CSM', 'Defiler');
    expect(shootingModes(s, u)).toEqual([]);
    expect(chargeEligibility(s, u)).toMatch(/does not let it charge/);
    s.turn += 2;
    expect(shootingModes(s, u)).toContain('normal');
  });
  it('unless it is an aircraft, which shoots', () => {
    const { s, u } = arrive('AC', 'Ares Gunship');
    expect(shootingModes(s, u)).toContain('normal');
  });
});
