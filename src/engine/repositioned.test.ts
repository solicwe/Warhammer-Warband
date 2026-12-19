// Core 20.02/20.03: a unit a rule puts into Strategic Reserves during the battle is not destroyed at the end of battle round 3
// (a unit that started in Reserves and never arrived is); and the 50% limit of 20.01 is only for Declare Battle Formations.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { arrivalRound, canIngress, createGame, endPhase } from './game';
import { applyDetachmentStratagem, stratagemBlock } from '../rules-engine/stratagems';
import type { FactionData } from './types';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
it('Glimmershift Portal: repositioned units survive round 3, over the 50% limit', () => {
  const ts = load('TS'), sm = load('SM');
  const l0 = { name: 'a', factionId: 'TS', battleSize: 'incursion' as const, detachments: ['Changehost of Deceit'], units: [
    { uid: 'p1', datasheet: 'Pink Horrors', models: 10, pts: 105 }, { uid: 'p2', datasheet: 'Pink Horrors', models: 10, pts: 105 }, { uid: 'p3', datasheet: 'Pink Horrors', models: 10, pts: 105 },
    { uid: 'lc', datasheet: 'Lord of Change', models: 1, pts: 310 }] };
  const l1 = { name: 'b', factionId: 'SM', battleSize: 'incursion' as const, detachments: [], units: [{ uid: 'i', datasheet: 'Intercessor Squad', models: 5, pts: 80 }] };
  const s = createGame({ lists: [l0, l1], factions: [ts, sm], names: ['A', 'B'], seed: 3 });
  const mine = s.units.filter((u) => u.owner === 0);
  const [p1, p2, p3, lc] = ['Pink Horrors', 'Pink Horrors', 'Pink Horrors', 'Lord of Change'].map((n, i) => mine.filter((u) => u.name === n)[i === 3 ? 0 : i]);
  // all on the table, far from the enemy
  for (const u of mine) { u.status = 'board'; u.models.forEach((m, i) => { m.x = 10 + (i % 5); m.y = 10 + Math.floor(i / 5); }); }
  for (const u of s.units.filter((x) => x.owner === 1)) { u.status = 'board'; u.models.forEach((m) => { m.x = 40; m.y = 50; }); }
  s.phase = 'fight'; s.active = 1; s.firstPlayer = 0; s.round = 3; s.players[0].cp = 5;
  const st = s.players[0].detachments.flatMap((d) => d.stratagems).find((x) => x.name === 'GLIMMERSHIFT PORTAL')!;
  // 310 pts of a 1000-pt army with 315 already in Reserves is over the declaration limit: it is still allowed in the battle
  p2.status = 'reserves'; p3.status = 'reserves';
  expect(stratagemBlock(s, 0, st, lc, { react: true })).toBeNull();
  applyDetachmentStratagem(s, 0, st, lc.id);
  expect(lc.status).toBe('reserves');
  expect(lc.repositioned).toBe(true);
  expect(p2.repositioned).toBeFalsy();
  // end of battle round 3: the declared units that never arrived are destroyed, the repositioned one waits
  s.bots = [0, 1];
  let n = 0;
  while (s.round === 3 && n++ < 200) endPhase(s);
  expect(p2.status).toBe('destroyed');
  expect(p3.status).toBe('destroyed');
  expect(lc.status).toBe('reserves');
  expect(p1.status).not.toBe('destroyed');
});

it('a unit repositioned in battle round 1 may ingress from round 2, not before (Core 20.03)', () => {
  const ts = load('TS'), sm = load('SM');
  const l0 = { name: 'a', factionId: 'TS', battleSize: 'incursion' as const, detachments: ['Changehost of Deceit'], units: [{ uid: 'p1', datasheet: 'Pink Horrors', models: 10, pts: 105 }] };
  const l1 = { name: 'b', factionId: 'SM', battleSize: 'incursion' as const, detachments: [], units: [{ uid: 'i', datasheet: 'Intercessor Squad', models: 5, pts: 80 }] };
  const s = createGame({ lists: [l0, l1], factions: [ts, sm], names: ['A', 'B'], seed: 4 });
  const u = s.units.find((x) => x.owner === 0)!;
  u.status = 'board'; u.models.forEach((m, i) => { m.x = 10 + (i % 5); m.y = 10 + Math.floor(i / 5); });
  s.units.filter((x) => x.owner === 1).forEach((e) => { e.status = 'board'; e.models.forEach((m) => { m.x = 40; m.y = 50; }); });
  s.phase = 'fight'; s.active = 1; s.firstPlayer = 0; s.round = 1; s.players[0].cp = 3;
  const st = s.players[0].detachments.flatMap((d) => d.stratagems).find((x) => x.name === 'GLIMMERSHIFT PORTAL')!;
  applyDetachmentStratagem(s, 0, st, u.id);
  expect(u.status).toBe('reserves');
  expect(arrivalRound(s, u)).toBe(2);
  expect(canIngress(s, u)).toBe(false);
  s.round = 2;
  expect(canIngress(s, u)).toBe(true);
});
