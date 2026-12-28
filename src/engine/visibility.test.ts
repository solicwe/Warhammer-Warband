// Line of sight through terrain (06.01, 13.09 Hidden, 13.10 Obscuring, 13.11 Solid) on the 2D board.
import { describe, expect, it } from 'vitest';
import { buildShootPools } from './attack';
import { game, ORKS, put } from './testGame';
import { hasLos, isHidden } from './visibility';
import type { GameState, ModelState, Pt, TerrainPiece } from './types';

const P = (x: number, y: number): Pt => ({ x, y });
const model = (x: number, y: number, r = 0.63) => ({ x, y, r, keywords: ['INFANTRY'] }) as unknown as ModelState;
const board = (...terrain: TerrainPiece[]) => ({ terrain, units: [] }) as unknown as GameState;
function area(x0: number, y0: number, x1: number, y1: number, category: TerrainPiece['category'], walls: [Pt, Pt][] = []): TerrainPiece {
  return { id: `t${x0}-${y0}`, kind: 'ruin', label: '', category, height: category === 'dense' ? 5 : 1.5, poly: [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)], walls: walls.map(([a, b]) => ({ a, b })) };
}

describe('obscuring areas (13.10)', () => {
  it('a light or dense area between two models blocks sight; an exposed one does not', () => {
    for (const cat of ['light', 'dense'] as const) expect(hasLos(board(area(18, 10, 26, 30, cat)), model(10, 20), model(34, 20))).toBe(false);
    expect(hasLos(board(area(18, 10, 26, 30, 'exposed')), model(10, 20), model(34, 20))).toBe(true);
  });

  it('a line exactly through two corners of the area is still blocked (it crosses the inside)', () => {
    // centre-to-centre runs along the diagonal of the square footprint
    const s = board(area(14, 14, 16, 16, 'light'));
    const a = model(10, 10, 0.2), b = model(20, 20, 0.2);
    expect(hasLos(s, a, b)).toBe(false);
  });

  it('models standing in an area see out of it and are seen in it — unless a ruin wall is in the way (13.11 Solid)', () => {
    const ruin = area(18, 10, 26, 30, 'dense', [[P(26, 10), P(26, 30)]]);
    expect(hasLos(board(ruin), model(19, 20), model(10, 20))).toBe(true); // in the ruin, open side towards the viewer
    expect(hasLos(board(ruin), model(19, 20), model(34, 20))).toBe(false); // the wall on the far side
  });

  it('two walls meeting in a corner leave no gap at the joint', () => {
    const ruin = area(18, 10, 26, 18, 'dense', [[P(18, 10), P(22, 14)], [P(22, 14), P(26, 10)]]);
    // the observer stands in the area (so the area itself does not block); the only line is through the joint
    const a = model(22, 12, 0.05), b = model(22, 24, 0.05);
    expect(hasLos(board(ruin), a, b)).toBe(false);
  });

  it('a model is in an area with any part of its base (01.04.01); one beside it is not, and the area hides it', () => {
    const s = board(area(18, 10, 26, 30, 'light'));
    expect(hasLos(s, model(10, 20), model(26.4, 20))).toBe(true); // the edge of its base over the area, the centre outside
    expect(hasLos(s, model(10, 20), model(26.7, 20))).toBe(false);
  });

  it('a solid wall hides whoever stands behind it, but not from an AIRCRAFT, nor an AIRCRAFT from it', () => {
    const s = board(area(18, 10, 26, 30, 'dense', [[P(22, 10), P(22, 30)]])), inside = model(24, 20);
    const plane = { ...model(10, 20, 2), keywords: ['VEHICLE', 'AIRCRAFT'] } as unknown as ModelState;
    expect([hasLos(s, model(10, 20), inside), hasLos(s, plane, inside), hasLos(s, inside, plane)]).toEqual([false, true, true]);
    expect(hasLos(s, plane, model(34, 20))).toBe(false); // the area hides what is beyond it from an AIRCRAFT as from anyone
  });

  it('the area a model stands in never blocks: it sees out of it and is seen in it, from any depth (13.10)', () => {
    const s = board(area(18, 10, 26, 30, 'light'));
    expect(hasLos(s, model(10, 20), model(19, 20))).toBe(true); // 1" in from the near edge
    expect(hasLos(s, model(10, 20), model(25, 20))).toBe(true); // at the far edge
    expect(hasLos(s, model(25, 20), model(34, 20))).toBe(true); // looking out of the near side
    expect(hasLos(s, model(19, 20), model(34, 20))).toBe(true); // looking out of the far side
    expect(hasLos(s, model(19, 20), model(25, 20))).toBe(true); // both in it
    expect(hasLos(s, model(10, 20), model(34, 20))).toBe(false); // neither in it: the area blocks
  });

  it('a big base pressed against a ruin wall does not see (or get seen) through it', () => {
    // the token overlaps the wall a little (it stands for a hull); the part beyond the wall is not really there
    const ruin = area(18, 10, 26, 30, 'dense', [[P(22, 10), P(22, 30)]]);
    const tank = model(21.2, 20, 2); // 0.8" from the wall, base radius 2"
    expect(hasLos(board(ruin), tank, model(23.5, 20))).toBe(false);
    expect(hasLos(board(ruin), tank, model(20, 26))).toBe(true);
  });
});

describe('a hairline between two terrain areas (layout tracing)', () => {
  it('no line of sight slips through the corner where two footprints almost touch', () => {
    // a light area above, a dense ruin to the right, 0.25" apart at the shared corner; the tank tucked in the angle
    const s = board(area(5.25, 38.75, 9, 44.5, 'light'), area(9, 44.75, 15.75, 56, 'dense'));
    const tank = model(5.6, 47.2, 2.4);
    for (const [x, y] of [[20, 30], [28, 17], [16, 34], [24, 28]]) expect(hasLos(s, model(x, y), tank)).toBe(false);
  });

  it('a real gap between two areas still gives line of sight', () => {
    const s = board(area(10, 10, 18, 18, 'light'), area(20, 10, 28, 18, 'light'));
    expect(hasLos(s, model(19, 4), model(19, 24))).toBe(true);
  });
});

describe('each model for itself', () => {
  it('a model beside the area does not see across it because a squadmate stands inside', () => {
    const t = area(18, 10, 21, 30, 'light');
    const inside = { ...model(19, 20), id: 'a1', dead: false } as unknown as ModelState;
    const outside = { ...model(16.5, 20), id: 'a2', dead: false } as unknown as ModelState;
    const viewer = { ...model(30, 20), id: 'b1', dead: false } as unknown as ModelState;
    const squad = { units: [{ id: 'A', models: [inside, outside] }, { id: 'B', models: [viewer] }], terrain: [t] } as unknown as GameState;
    expect(hasLos(squad, inside, viewer)).toBe(true); // inside the ruin: sees out to viewer
    expect(hasLos(squad, viewer, inside)).toBe(true); // and is seen in it
    expect(hasLos(squad, outside, viewer)).toBe(false);
    expect(hasLos(squad, viewer, outside)).toBe(false);
  });

  it('solid box blocks sight even if model stands on the terrain plate', () => {
    const t = area(10, 10, 30, 30, 'dense');
    t.box = [P(15, 15), P(25, 15), P(25, 25), P(15, 25)];
    const a = model(12, 20); // on the plate, west of the box
    const b = model(28, 20); // on the plate, east of the box
    const s = { units: [{ id: 'A', models: [a] }, { id: 'B', models: [b] }], terrain: [t] } as unknown as GameState;
    expect(hasLos(s, a, b)).toBe(false);
  });

  it('model 1 inch behind a 2 inch wall is not seen by off-angle shooter', () => {
    const wall = area(10, 10, 20, 20, 'dense', [[P(14, 15), P(16, 15)]]);
    const target = model(15, 16); // 1" behind wall at y=15
    const shooter = model(18, 10); // off-angle shooter
    const s = { units: [{ id: 'A', models: [target] }, { id: 'B', models: [shooter] }], terrain: [wall] } as unknown as GameState;
    expect(hasLos(s, shooter, target)).toBe(false);
  });
});

describe('large bases and split ruins (13.10)', () => {
  it('a large model (Dreadnought / Walker) on a ruin plate sees out to enemy in the open', () => {
    const ruin = area(18, 10, 26, 30, 'dense', [[P(18, 10), P(18, 20)]]); // wall only on left
    const dread = { ...model(18.5, 25, 1.77), keywords: ['VEHICLE', 'WALKER'] } as unknown as ModelState;
    const enemy = model(32, 25, 0.63);
    expect(hasLos(board(ruin), dread, enemy)).toBe(true);
  });

  it('a model in one half of a split ruin sees out through the feature without the sister piece obscuring it', () => {
    const halfA = area(10, 10, 20, 20, 'dense');
    const halfB = area(20.2, 10, 30, 20, 'dense'); // hairline gap <= 0.6" -> bridge connects them
    const shooter = model(15, 15, 0.63); // in halfA
    const target = model(25, 30, 0.63); // outside below halfB
    // Shooter looks towards target: line leaves halfA, passes near/through halfB footprint
    expect(hasLos(board(halfA, halfB), shooter, target)).toBe(true);
  });

  it('two plates that overlap a hair are one ruin too, as those that touch or all but touch', () => {
    for (const x of [19.98, 20, 20.3]) expect(hasLos(board(area(10, 10, 20, 20, 'light'), area(x, 10, 30, 20, 'light')), model(15, 15), model(34, 15))).toBe(true);
    expect(hasLos(board(area(10, 10, 20, 20, 'light'), area(21, 10, 30, 20, 'light')), model(15, 15), model(34, 15))).toBe(false); // a real gap: two ruins
  });
});

describe('Hidden (13.09): foot soldiers in a ruin who have not shot', () => {
  // a Basilisk fires with or without a line of sight, at Boyz 20" away in a light area
  const battle = (gap = 20) => {
    const s = game({ id: 'AM', units: [['Basilisk', 1]] }, ORKS);
    s.terrain = [area(10, 40, 30, 52, 'light')]; s.phase = 'shooting';
    const boyz = put(s, 'p1-x0', { x: 20, y: 46 }), top = Math.min(...boyz.models.map((m) => m.y - m.r)), gun = put(s, 'p0-x0', { x: 20, y: 20 });
    gun.models[0].y = top - gap - gun.models[0].r;
    const targeted = () => (['normal', 'indirect'] as const).map((mode) => buildShootPools(s, gun.id, boyz.id, { mode }).pools.length > 0);
    return { s, boyz, targeted };
  };

  it('no weapon picks them from more than 15", [INDIRECT FIRE] neither; from 15" any does', () => {
    expect(battle(20).targeted()).toEqual([false, false]);
    expect(battle(15.5).targeted()).toEqual([false, false]);
    expect(battle(14).targeted()).toEqual([true, true]);
  });

  it('is over for the turn they shoot in and the turn after it, not when they only do an action', () => {
    const { s, boyz, targeted } = battle();
    for (const [ago, open] of [[0, true], [1, true], [2, false]] as const) { boyz.shotTurn = s.turn - ago; expect(targeted()).toEqual([open, open]); }
    boyz.selectedToShoot = true; // what an action does
    expect(targeted()).toEqual([false, false]);
  });

  it('hides each model for itself: one Boy in the open is enough to pick the unit', () => {
    const { s, boyz, targeted } = battle(), m = boyz.models[0];
    m.y = 38;
    expect([isHidden(s, boyz, m), isHidden(s, boyz, boyz.models[9]), ...targeted()]).toEqual([false, true, true, true]);
  });
});
