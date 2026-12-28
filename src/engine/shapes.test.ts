// The shapes a person has a unit stand in with one tap (owner, 28 Dec 2026), while it moves and while it is set up.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { RULES } from './config';
import { findPlacement, placeUnit, toEdge, validateMove, validatePlacement } from './game';
import { bodyAt, coherencyProblems, dist, gap, polyCentroid } from './geometry';
import { inReach, nearestFit, SHAPES, shapeOf, shapesFor, shortestWay, spun } from './shapes';
import { alive } from './state';
import { game, load, put } from './testGame';
import type { Pt, UnitState } from './types';

const span = (at: Map<string, Pt>) => (['x', 'y'] as const).map((k) => Math.max(...[...at.values()].map((p) => p[k])) - Math.min(...[...at.values()].map((p) => p[k])));

it('every unit of every army can stand in every shape: in coherency, no base on another', () => {
  const seen = new Set<string>();
  for (const f of fs.readdirSync('public/data/factions')) {
    const id = f.slice(0, -5), { datasheets } = load(id);
    const rows = datasheets.map((d): [string, number] => [d.name, Math.max(1, ...d.points.flatMap((p) => p.options.map((o) => o.models)))]).filter(([, n]) => n > 1);
    for (let i = 0; i < rows.length; i += 20) for (const u of game({ id, units: rows.slice(i, i + 20) }).units.filter((x) => !x.owner)) {
      const ms = alive(u).map((m) => (m.hl ? { ...m, rot: Math.PI / 2 } : m)), key = ms.map((m) => [m.r, m.hl, m.hw]).join();
      if (ms.length < 2 || seen.has(key)) continue;
      seen.add(key);
      for (const shape of SHAPES) {
        const at = shapeOf(u, shape), bodies = ms.map((m) => bodyAt(m, at.get(m.id)!));
        expect(coherencyProblems(ms.map((m) => at.get(m.id)!), RULES.coherency.near, RULES.coherency.max, ms), `${u.name}, ${shape}`).toEqual([]);
        expect(Math.min(...bodies.flatMap((a, j) => bodies.slice(j + 1).map((b) => gap(a, b)))), `${u.name}, ${shape}`).toBeGreaterThan(-0.02);
      }
    }
  }
  expect(seen.size).toBeGreaterThan(60);
});

it('five in a line touch in one row and in a column in one file; ten need a second row, for no model may be over 9" from another', () => {
  const s = game({ id: 'SM', units: [['Intercessor Squad', 5], ['Intercessor Squad', 10], ['Outrider Squad', 3], ['Captain', 1]] });
  const [five, ten, bikes, one] = s.units;
  const [w, h] = span(shapeOf(five, 'line'));
  expect(h).toBeCloseTo(0);
  expect(w).toBeCloseTo(4 * (2 * five.models[0].r + 0.01), 1);
  expect(span(shapeOf(five, 'column')).map((v) => v.toFixed(1))).toEqual([h, w].map((v) => v.toFixed(1)));
  const [x, y] = span(shapeOf(ten, 'line'));
  expect(y).toBeGreaterThan(1);
  expect(x).toBeLessThanOrEqual(9 + 2 * ten.models[0].r);
  expect(x).toBeGreaterThan(9);
  // the short row is behind: below for a unit that looks up the table, above for one that looks down
  const alone = (up: boolean) => { const ys = [...shapeOf(ten, 'line', up).values()].map((p) => p.y); return ys.find((v) => ys.filter((o) => Math.abs(o - v) < 0.1).length === 1)!; };
  expect(alone(true)).toBeGreaterThan(1);
  expect(alone(false)).toBeLessThan(-1);
  expect(shapesFor(five).map((q) => q.shape)).toEqual(['line', 'block', 'column', 'spread']); // tight is the block
  expect(shapesFor(bikes).length).toBeGreaterThan(2);
  expect(shapesFor(one)).toHaveLength(1);
});

it('on the move each model takes a near place, and the unit slides as far as the one with the longest way can walk', () => {
  const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] }), u = s.units[0], ms = alive(u);
  ms.forEach((m, i) => { m.x = 30 - i * 1.3; m.y = 20; }); // in a line already, the first one at the right
  const to = spun(shapeOf(u, 'line'), 0, polyCentroid(ms)), near = shortestWay(ms, to);
  const walk = (at: Map<string, Pt>) => Math.max(...ms.map((m) => dist(m, at.get(m.id)!)));
  expect(walk(to)).toBeGreaterThan(4);
  expect(walk(near)).toBeLessThan(0.1);
  const o = inReach(ms, to, { x: 0, y: 10 }, () => 6);
  expect(Math.max(...ms.map((m) => dist(m, { x: to.get(m.id)!.x + o.x, y: to.get(m.id)!.y + o.y })))).toBeCloseTo(6);
  expect(inReach(ms, near, { x: 3, y: 4 }, () => 6)).toEqual({ x: 3, y: 4 });
  expect(inReach(ms, to, { x: 0, y: 1 }, () => 1)).toEqual({ x: 0, y: 0 }); // the shape alone is too far for one of them
});

it('a shape goes whole to the closest spot that takes it, or nowhere', () => {
  const tried: number[] = [];
  expect(nearestFit((by) => by, (by) => { tried.push(Math.hypot(by.x, by.y)); return by.x > 1.2; })!.x).toBeCloseTo(1.3, 0);
  expect(tried).toEqual([...tried].sort((a, b) => a - b));
  expect(nearestFit((by) => by, () => false)).toBeNull();
});

it('a line picked on the move is a legal move, models trading places on the way', () => {
  const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] }), u = s.units[0];
  put(s, u.id, { x: 22, y: 30 }); put(s, 'p1-x0', { x: 22, y: 6 });
  s.terrain = []; s.phase = 'movement';
  const ms = alive(u), at = shortestWay(ms, spun(shapeOf(u, 'line'), Math.PI / 4, { x: 24, y: 32 }));
  expect(validateMove(s, u, 'normal', new Map(ms.map((m) => [m.id, [{ x: m.x, y: m.y }, at.get(m.id)!]])))).toMatchObject({ ok: true });
});

it('a line comes in from the table edge along it: across the strip it is held at the edge, not pushed off the table', () => {
  const s = game({ id: 'ORK', units: [['Boyz', 20]] }), u: UnitState = s.units[0];
  put(s, 'p1-x0', { x: 40, y: 6 });
  s.terrain = []; s.round = 3; s.phase = 'movement'; u.status = 'reserves';
  const set = (turn: number) => toEdge(s, u, spun(shapeOf(u, 'line'), turn, { x: 9, y: 40 }));
  expect(Math.min(...[...set(0).values()].map((p) => p.x))).toBeGreaterThan(0);
  expect(validatePlacement(s, u, set(0), 'ingress').errors.join()).toMatch(/6"/);
  expect(validatePlacement(s, u, set(Math.PI / 2), 'ingress').errors).toEqual([]);
  expect(findPlacement(s, u, 'ingress', { x: 4, y: 40 }, undefined, 8)).not.toBeNull();
  placeUnit(s, u, set(Math.PI / 2));
});
