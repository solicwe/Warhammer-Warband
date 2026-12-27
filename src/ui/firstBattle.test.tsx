// The way of a newcomer: from an empty app to a battle.
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../engine/game';
import type { FactionData, FxEvent, PlayerId } from '../engine/types';
import { ArmyChoice } from './BattleSetup';
import { FxLayer } from './BattleFx';
import type { FactionIndex } from './data';
import { Home } from './Home';
import { loadBattlePrefs, type Army } from './library';
import { PRESETS } from './presets';

const read = (file: string) => JSON.parse(readFileSync(`public/data/${file}.json`, 'utf8'));
const index = read('index') as FactionIndex, nothing = () => {};
const army = (id: string, factionId: string): Army => ({ id, name: `My ${factionId}`, factionId, battleSize: 'incursion', detachments: [], units: [] });

const store = new Map<string, string>();
beforeEach(() => vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
}));
afterEach(() => { store.clear(); vi.unstubAllGlobals(); });

describe('the first page', () => {
  const home = (armies: Army[]) => renderToStaticMarkup(<Home armies={armies} index={index} onOpen={nothing} onNew={nothing} onPlay={nothing} onDelete={nothing} onDuplicate={nothing} />);
  it('offers a battle to who has no army yet, and only the own armies to who has', () => {
    expect(home([])).toContain('Play a battle');
    expect(home([army('a', 'SM')])).not.toContain('Play a battle');
    expect(home([army('a', 'SM')])).toContain('New army');
  });
});

describe('a new battle', () => {
  it('is short and easy for who has no army, with a ready-made army on each side', () => {
    expect(loadBattlePrefs([])).toMatchObject({ mode: 'bot', level: 'easy', rounds: 3, secMode: 'none', sides: [{ kind: 'ready', id: 'SM' }, { kind: 'ready', id: 'ORK' }] });
  });
  it('gives the bot another faction than the player\'s only army', () => {
    expect(loadBattlePrefs([army('a', 'ORK')])).toMatchObject({ level: 'hard', rounds: 5, sides: [{ kind: 'list', id: 'a' }, { kind: 'ready', id: 'SM' }] });
    expect(loadBattlePrefs([army('a', 'TS'), army('b', 'SM')]).sides).toEqual([{ kind: 'list', id: 'a' }, { kind: 'list', id: 'b' }]);
  });
  it('forgets an army that was deleted, not a ready-made one', () => {
    store.set('w40k11-battle', JSON.stringify({ sides: [{ kind: 'list', id: 'gone' }, { kind: 'ready', id: 'TYR' }], rounds: 5 }));
    expect(loadBattlePrefs([]).sides).toEqual([{ kind: 'ready', id: 'SM' }, { kind: 'ready', id: 'TYR' }]);
  });
  it('keeps the player\'s armies and the ready-made ones apart', () => {
    const choice = (armies: Army[], value: Parameters<typeof ArmyChoice>[0]['value']) => renderToStaticMarkup(<ArmyChoice armies={armies} index={index} value={value} onPick={nothing} />);
    const mine = choice([army('a', 'SM')], { kind: 'list', id: 'a' });
    expect(mine).toContain('My SM');
    expect(mine).not.toContain('Tyranids');
    const ready = choice([army('a', 'SM')], { kind: 'ready', id: 'ORK' });
    expect(ready).not.toContain('My SM');
    expect(ready).toContain('Tyranids');
    expect(choice([], { kind: 'ready', id: 'ORK' })).not.toContain('Your armies');
  });
});

describe('the start of a battle', () => {
  const factions = ['SM', 'ORK'].map((id) => read(`factions/${id}`)) as [FactionData, FactionData];
  it('says that a person who wins the roll-off may choose, and what a bot that wins it is', () => {
    const won = new Set<PlayerId>();
    for (let seed = 1; won.size < 2; seed++) {
      const s = createGame({ lists: [PRESETS.SM, PRESETS.ORK], factions, names: ['Ann', 'Bot'], seed, bots: [1] });
      const e = s.fx!.find((x) => x.kind === 'rolloff')!;
      won.add(e.winner);
      expect(e.result).toBe(e.winner === 0 ? 'Ann won and may choose' : 'Bot is the Attacker, Ann deploys first');
      expect(s.window?.kind).toBe(e.winner === 0 ? 'roleChoice' : undefined);
    }
  });
});

describe('words over an effect', () => {
  it('stay on the part of the map that is shown', () => {
    const view = { x: 10, y: 10, w: 24 };
    const at = (x: number) => {
      const e = { seq: 1, kind: 'roll', owner: 0, title: 'Advance', dice: [6], result: 'Advance +6"', good: true, unitId: 'u', at: { x, y: 12 } } as FxEvent;
      return Number(/translate\(([\d.]+) [\d.]+\) scale\([\d.]+\)" class="good"/.exec(renderToStaticMarkup(<svg><FxLayer fx={[{ e, t0: 0 }]} view={view} now={500} /></svg>))![1]);
    };
    expect(at(22)).toBe(22);
    expect(at(33.5)).toBeLessThan(32);
    expect(at(10.5)).toBeGreaterThan(12);
  });
});
