// The battle screen drawn whole, from a real game state: what the player reads and can press at a moment of the game.
import fs from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { botShouldAct, botStep } from '../ai/bot';
import { setLookahead } from '../ai/botLook';
import { buildShootPools, nextRoll, startAttack } from '../engine/attack';
import { createGame, endPhase } from '../engine/game';
import { askPick } from '../engine/picks';
import { assignGuards } from '../engine/secondaries';
import { emitReact, unitDistance } from '../engine/state';
import { game, load, put } from '../engine/testGame';
import type { GameState } from '../engine/types';
import { addTimed } from '../rules-engine/effects';
import { ShapeRow } from './battle/ShapeRow';
import { GameScreen } from './GameScreen';
import { withAutoRules } from './library';
import { PRESETS } from './presets';
import { UnitView } from './Sheet';

const ARMIES = fs.readdirSync('public/data/factions').map((f) => f.slice(0, -5)).filter((id) => load(id).detachments.length && load(id).datasheets.length);
/** The panel above the buttons and the buttons themselves, as text. */
const read = (s: GameState) => {
  const html = renderToStaticMarkup(<GameScreen initial={s} onExit={() => {}} />);
  return html.slice(html.indexOf('class="dock')).replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
};

describe('the battle screen', () => {
  it.each(ARMIES)('%s: is drawn with every datasheet on the table, in every phase that lists abilities, and each opens as a printed card', (id) => {
    const sheets = load(id).datasheets;
    for (let i = 0; i < sheets.length; i += 12) {
      const s = game({ id, units: sheets.slice(i, i + 12).map((d) => [d.name, d.points[0]?.options[0]?.models ?? 1]) }, { id: 'ORK', units: [['Boyz', 10]] });
      s.units.forEach((u, j) => put(s, u.id, u.owner ? { x: 22, y: 54 } : { x: 6 + (j % 4) * 10, y: 8 + Math.floor(j / 4) * 12 }));
      s.bots = [1];
      withAutoRules(s);
      for (const phase of ['command', 'shooting', 'fight'] as const) { s.phase = phase; expect(() => read(s), sheets.slice(i, i + 12).map((d) => d.name).join(', ')).not.toThrow(); }
      for (const u of s.units.filter((x) => !x.owner)) {
        const [before, card = ''] = renderToStaticMarkup(<UnitView s={s} u={u} />).split('class="ds-sheet"');
        expect(before, u.name).not.toMatch(/ds-statrow|wtable/);
        expect(card, u.name).toMatch(/ds-statrow/);
      }
    }
  });

  it('the datasheet in a battle names the Deep Strike and Stealth a rule gave, not only the printed ones', () => {
    const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] }), u = s.units[0];
    const now = () => /<div class="tiny">([^<]*)</.exec(renderToStaticMarkup(<UnitView s={s} u={u} />))![1];
    expect(now()).toBe('5 of 5 models');
    addTimed(s, u, { e: { deepStrike: true, stealth: true }, label: 'Thunderhawk Insertion', until: 'battle', by: 0 });
    expect(now()).toBe('5 of 5 models, Stealth, Deep Strike');
  });

  it('a question with only an ability in it: what it does, Use, and a way on', () => {
    const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] }, { id: 'TYR', units: [['Hive Tyrant', 1]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 40 });
    s.bots = [0];
    emitReact(s, 1, 'enemyCommandStart');
    expect(s.window).toMatchObject({ kind: 'stratReaction', player: 1, offers: [] });
    expect(read(s)).toMatch(/Your opponent's Command phase\|You can use this ability\|.*Shadow in the Warp\|Hive Tyrant\. .*\|Use\|.*\|Carry on\|/);
  });

  it('the abilities a phase still has are one row, and the way out of the phase counts them', () => {
    const s = game({ id: 'SM', units: [['Captain', 1], ['Intercessor Squad', 5]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p0-x1', { x: 24, y: 20 }); put(s, 'p1-x0', { x: 20, y: 44 });
    s.bots = [1];
    expect(read(s)).toMatch(/\|Abilities\|Strategic Acumen\|Strategic Acumen\|Captain\..*\|To Movement\|1 choice open, 1 ability left\|/);
  });

  it('the shapes a unit can stand in are drawn from its own bases, the picked one pressed', () => {
    const s = game({ id: 'SM', units: [['Intercessor Squad', 5], ['Outrider Squad', 3]] });
    const row = (i: number) => [...renderToStaticMarkup(<ShapeRow u={s.units[i]} value="line" onPick={() => {}} />).matchAll(/aria-checked="(\w+)".*?aria-label="(\w+)".*?<\/button>/g)].map(([html, on, name]) => `${name} ${html.match(/<rect/g)!.length}${on === 'true' ? ' on' : ''}`);
    expect(row(0)).toEqual(['Line 5 on', 'Block 5', 'Column 5', 'Spread 5']);
    expect(row(1)[0]).toBe('Line 3 on');
  });

  it('an ability that two units have is one row, with a strip that says who uses it', () => {
    const s = game({ id: 'ORK', units: [['Weirdboy', 1], ['Weirdboy', 1], ['Boyz', 10]] });
    put(s, 'p0-x0', { x: 14, y: 20 }); put(s, 'p0-x1', { x: 20, y: 20 }); put(s, 'p0-x2', { x: 30, y: 20 }); put(s, 'p1-x0', { x: 20, y: 48 });
    s.phase = 'movement'; s.bots = [1];
    const text = read(s);
    expect(text).toMatch(/\|Da Jump\|Psychic: [^|]*\|Use\|Weirdboy 1\|1 of 1\|Weirdboy 2\|1 of 1\|/);
    expect(text.match(/\|Use\|/g)).toHaveLength(1);
  });

  it('piling in is a step of its own: all units at once, by hand (a tile), or not at all', () => {
    const s = game({ id: 'SM', units: [['Intercessor Squad', 5], ['Intercessor Squad', 5]] }, { id: 'ORK', units: [['Boyz', 10]] });
    const boyz = put(s, 'p1-x0', { x: 20, y: 30 });
    for (const [i, side] of [-1, 1].entries()) {
      const u = put(s, `p0-x${i}`, { x: 20, y: 30 + side * 6 }), gap = unitDistance(u, boyz) - 1.5;
      for (const m of u.models) m.y -= side * gap;
    }
    s.phase = 'charge'; s.bots = [1];
    withAutoRules(s);
    endPhase(s);
    expect(s.fight?.step).toBe('pileIn');
    expect(read(s)).toMatch(/\|Pile in\|Up to 3" towards an enemy\. Tap a unit to move it by hand\|Intercessor Squad 1\|.*\|Skip\|.*\|Pile in\|2 units\|/);
  });

  it('a question names the units it is about', () => {
    const s = game({ id: 'SM', units: [['Hellblaster Squad', 5]] }, { id: 'SM', det: 'Gladius Task Force', units: [['Intercessor Squad', 5]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 34 });
    s.phase = 'shooting'; s.bots = [0];
    withAutoRules(s);
    startAttack(s, 'shoot', 'p0-x0', 'p1-x0', buildShootPools(s, 'p0-x0', 'p1-x0', { mode: 'normal' }).pools);
    expect(read(s)).toMatch(/\|Armour of Contempt\?\|Hellblaster Squad selects Intercessor Squad as its target\. Attacks against it have −1 AP\.\|/);
  });

  it('an attack that comes to nothing is over with one press, not one for every roll without dice', () => {
    for (const lost of ['hits', 'wounds'] as const) {
      const s = game({ id: 'SM', units: [['Intercessor Squad', 5]] });
      put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 34 });
      s.phase = 'shooting'; s.bots = [1];
      startAttack(s, 'shoot', 'p0-x0', 'p1-x0', buildShootPools(s, 'p0-x0', 'p1-x0', { mode: 'normal' }).pools);
      const p = s.attack!.pools[0], next = s.attack!.pools.length > 1 ? { idx: 1, stage: 'hit' } : { stage: 'done' };
      nextRoll(s);
      p.hits = p.hits.map(() => (lost === 'hits' ? { v: 1, o: 'miss' } : { v: 5, o: 'hit' }));
      if (lost === 'wounds') { nextRoll(s); p.wounds = p.wounds.map(() => ({ v: 1, o: 'fail' })); }
      expect(read(s)).toMatch(lost === 'hits' ? /\|0\|Hits\|/ : /\|0\|Wounds\|/);
      nextRoll(s);
      expect(s.attack).toMatchObject(next);
    }
  });

  it('a question about a place: terrain areas by their letters on the map, a spot by the objective next to it', () => {
    const s = game({ id: 'SM', units: [['Captain', 1]] });
    put(s, 'p0-x0', { x: 20, y: 20 }); put(s, 'p1-x0', { x: 20, y: 44 });
    s.bots = [1];
    askPick(s, { player: 0, rule: 'Locate and Deny', key: 'locate', of: 'area', ids: s.terrain.slice(0, 3).map((t) => t.id), n: 2, exact: true });
    expect(read(s)).toMatch(/\|Locate and Deny\|.*\|Area A\|Area B\|Area C\|.*\|Choose\|2 of 2 picked\|/);
    s.window = null;
    const o = s.objectives[1];
    askPick(s, { player: 0, rule: 'Teleport Homer', key: 'homer', of: 'point', by: 'p0-x0', ids: [`${o.x},${o.y + 3}`] });
    expect(read(s)).toMatch(/\|Teleport Homer\|Captain\..*\|Set it here\|3" from objective 2\|/);
  });

  it('Burden of Trust: an objective at a time, and how far each unit stands from it', () => {
    const s = game({ id: 'SM', units: [['Captain', 1], ['Intercessor Squad', 5]] });
    put(s, 'p0-x0', s.objectives[0]); put(s, 'p0-x1', { x: 40, y: 5 }); put(s, 'p1-x0', { x: 20, y: 44 });
    s.bots = [1]; s.players[0].secActive = ['burden-of-trust'];
    assignGuards(s, 0);
    expect(read(s)).toMatch(/\|Burden of Trust\|1 of 6 guards in range of their objective\|Obj 1\|Obj 2\|Obj 3\|Obj 4\|Obj 5\|Obj 6\|Captain\|In range\|Intercessor Squad\|\d+" away\|/);
  });

  it('every phase and every question of a game can be drawn, for both players', () => {
    setLookahead(false);
    const small = (id: string) => ({ ...PRESETS[id], units: PRESETS[id].units.slice(0, 5) });
    const s = createGame({ lists: [small('TYR'), small('SM')], factions: [load('TYR'), load('SM')], names: ['A', 'B'], seed: 5 });
    const seen = new Set<string>();
    s.bots = [0, 1];
    for (let n = 0; n < 900 && s.round < 3 && s.phase !== 'gameover'; n++) {
      const key = `${s.phase}${s.window ? `-${s.window.kind}` : ''}-${s.active}`;
      if (!seen.has(key)) {
        seen.add(key);
        for (const me of [0, 1] as const) expect(read({ ...structuredClone(s), bots: [me === 0 ? 1 : 0] }), key).not.toMatch(/undefined|NaN|\[object/);
      }
      if (botShouldAct(s, 0)) botStep(s, 0); else if (botShouldAct(s, 1)) botStep(s, 1); else endPhase(s);
    }
    expect(seen.size).toBeGreaterThan(14);
  });
});
