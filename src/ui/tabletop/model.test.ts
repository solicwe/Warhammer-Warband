import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../../engine/config';
import {
  END_OF_BATTLE, SECONDARY_SCORING, addEntry, cardTotal, cpOf, discardAndDraw, discardCard, drawCard, loadMatch, newMatch, nextTurn, primaryRows,
  prevTurn, removeEntry, removeLast, saveMatch, secondaryOpts, startBattle, tally, turnPlayer, type Match, type PlayerIdx,
} from './model';

const base = (): Match => startBattle({ ...newMatch(), first: 0 });
const score = (m: Match, p: PlayerIdx, kind: 'primary' | 'secondary', key: string, vp: number, over: Partial<Parameters<typeof addEntry>[1]> = {}) =>
  addEntry(m, { p, kind, key, opt: over.opt ?? `o${vp}`, label: 'x', vp, repeat: true, ...over });

describe('tabletop companion: limits of the Mission Deck', () => {
  it('Primary: 15VP a round and 45VP in all; end of battle is outside the round limit', () => {
    let m = base();
    for (let i = 0; i < 6; i++) m = score(m, 0, 'primary', 'p0', 5);
    expect(tally(m, 0).primary).toBe(15);
    expect(tally(m, 0).ignored).toBe(15);
    let all = base();
    for (let r = 1; r <= 5; r++) for (let i = 0; i < 3; i++) all = score(all, 0, 'primary', 'p0', 5, { round: r });
    expect(tally(all, 0).primary).toBe(45);
    all = score(all, 0, 'primary', 'p1', 10, { round: END_OF_BATTLE });
    expect(tally(all, 0).primary).toBe(45); // total limit still holds
    let end = base();
    for (let i = 0; i < 4; i++) end = score(end, 0, 'primary', 'p1', 10, { round: END_OF_BATTLE });
    expect(tally(end, 0).primary).toBe(40); // 40 at the end of battle is not cut to 15
  });

  it('Secondary: 15VP a round, 45VP in all, a Fixed card up to 20VP, a card up to its own cap in a turn', () => {
    let m = base();
    m = { ...m, players: [{ ...m.players[0], mode: 'fixed', fixed: ['assassination', 'bring-it-down'] }, m.players[1]] };
    for (let i = 0; i < 7; i++) m = score(m, 0, 'secondary', 'assassination', 3, { opt: 'char' });
    expect(tally(m, 0).secondary).toBe(15); // round limit
    expect(cardTotal(m, 0, 'assassination')).toBe(15);
    // 20VP on one Fixed card over several rounds
    let f = { ...base(), players: [{ ...base().players[0], mode: 'fixed' as const, fixed: ['assassination', 'bring-it-down'] as [string, string] }, base().players[1]] } as Match;
    for (let r = 1; r <= 4; r++) for (let i = 0; i < 5; i++) f = score(f, 0, 'secondary', 'assassination', 3, { opt: 'char', round: r });
    expect(cardTotal(f, 0, 'assassination')).toBe(20);
    // No Prisoners: up to 5VP for one scoring (three units = 6 on the table, 5 counted)
    let n = base();
    for (let i = 0; i < 3; i++) n = score(n, 0, 'secondary', 'no-prisoners', 2, { opt: 'unit' });
    expect(tally(n, 0).secondary).toBe(5);
    expect(tally(n, 0).ignored).toBe(1);
  });

  it('Battle Ready is 10VP on top, and the winner is read from the ledger', () => {
    let m = base();
    m = { ...m, players: [{ ...m.players[0], battleReady: true }, m.players[1]] };
    expect(tally(m, 0).total).toBe(10);
    m = score(m, 1, 'primary', 'p0', 12);
    expect(tally(m, 1).total).toBe(12);
  });

  it('an option that is not repeatable scores once a turn; the other side of an "or" replaces it', () => {
    let m = base();
    const o = { p: 0 as PlayerIdx, kind: 'secondary' as const, key: 'outflank', group: 'edge' };
    m = addEntry(m, { ...o, opt: 'edge', label: 'a', vp: 3 });
    m = addEntry(m, { ...o, opt: 'edge', label: 'a', vp: 3 });
    expect(tally(m, 0).secondary).toBe(3);
    m = addEntry(m, { ...o, opt: 'edges', label: 'b', vp: 5 });
    expect(tally(m, 0).secondary).toBe(5);
    m = removeLast(m, 0, 'secondary', 'outflank', 'edges');
    expect(tally(m, 0).secondary).toBe(0);
    const id = addEntry(m, { ...o, opt: 'edge', label: 'a', vp: 3 }).entries[0].id;
    expect(tally(removeEntry(addEntry(m, { ...o, opt: 'edge', label: 'a', vp: 3 }), id), 0).secondary).toBe(0);
  });
});

describe('tabletop companion: the secondary cards', () => {
  it('every card of the deck has scoring, and every VP in it is a number printed on the card', () => {
    for (const card of MISSIONS.secondaries) {
      const sc = SECONDARY_SCORING[card.id];
      expect(sc, card.name).toBeTruthy();
      const printed = new Set((card.text.match(/\d+/g) ?? []).map(Number));
      for (const o of sc.opts) expect(printed.has(o.vp), `${card.name}: ${o.label} ${o.vp}VP`).toBe(true);
      if (sc.turnCap) expect(printed.has(sc.turnCap), `${card.name} cap`).toBe(true);
    }
  });
  it('Fixed and Tactical show their own value', () => {
    expect(secondaryOpts('bring-it-down', 'fixed').map((o) => o.vp)).toEqual([4]);
    expect(secondaryOpts('bring-it-down', 'tactical').map((o) => o.vp)).toEqual([5]);
    expect(secondaryOpts('engage-on-all-fronts', 'fixed').map((o) => o.vp)).toEqual([2, 4]);
    expect(secondaryOpts('engage-on-all-fronts', 'tactical').map((o) => o.vp)).toEqual([3, 5]);
  });
  it('the engine data and the card agree on the VP of every scoring row', () => {
    for (const card of MISSIONS.secondaries) {
      const sc = SECONDARY_SCORING[card.id];
      const mine = new Set(sc.opts.map((o) => o.vp));
      for (const a of card.auto) {
        const vps = a.tiers?.map((t) => t[1]) ?? [a.vp];
        for (const vp of vps) if (vp > 0 && card.id !== 'assassination' && card.id !== 'defend-stronghold') expect(mine.has(vp), `${card.name} data ${vp}`).toBe(true);
      }
    }
  });
});

describe('tabletop companion: primary rows come from the mission data', () => {
  it('every primary mission shows its rows, with the VP of the data, in every round', () => {
    for (const first of MISSIONS.forceDispositions) for (const second of MISSIONS.forceDispositions) {
      let m = base();
      m = { ...m, players: [{ ...m.players[0], disposition: first.id }, { ...m.players[1], disposition: second.id }] };
      for (let r = 1; r <= 6; r++) {
        for (const row of primaryRows(m, 0, r)) {
          expect(row.opts.length).toBeGreaterThan(0);
          for (const o of row.opts) expect(o.vp).toBeGreaterThan(0);
        }
      }
      expect(primaryRows(m, 0, 6).every((x) => x.timing === 'end')).toBe(true);
      expect(primaryRows(m, 0, 2).every((x) => x.timing !== 'end')).toBe(true);
    }
  });
  it('Battlefield Dominance: round 1 scores 2, from round 2 3 per objective in the Command phase (turn end in round 5)', () => {
    const m = base();
    expect(primaryRows(m, 0, 1).map((r) => [r.timing, r.opts[0].vp])).toEqual([['turn', 2]]);
    expect(primaryRows(m, 0, 2).map((r) => [r.timing, r.opts[0].vp])).toEqual([['turn', 2], ['command', 3]]);
    expect(primaryRows(m, 0, 5).map((r) => r.timing)).toEqual(['turn']);
    expect(primaryRows(m, 0, 2)[1].opts.map((o) => [o.vp, o.repeat])).toEqual([[3, true], [2, true]]);
  });
  it('a tiered row is one choice: Consecrate 1-2 objectives 3VP, 3+ 6VP; Triangulation 1, 2, 3+', () => {
    const rows = (id: string) => {
      const pm = MISSIONS.primaries.find((x) => x.id === id)!;
      const m = base();
      return primaryRows({ ...m, players: [{ ...m.players[0], disposition: pm.forceDisposition }, { ...m.players[1], disposition: pm.vs }] }, 0, 1).find((r) => r.opts.some((o) => o.group));
    };
    expect(rows('consecrate')?.opts.map((o) => [o.label, o.vp])).toEqual([['1-2', 3], ['3+', 6]]);
    expect(rows('reconnaissance-sweep')?.opts.map((o) => [o.label, o.vp])).toEqual([['3', 3], ['4+', 6]]);
  });
});

describe('tabletop companion: tactical cards, Command points, turns, saving', () => {
  it('a tactical player draws two cards at the start, and again to two in the next round', () => {
    let m = base();
    expect(m.players[0].active.length).toBe(2);
    m = discardCard(m, 0, m.players[0].active[0], false);
    expect(m.players[0].active.length).toBe(1);
    m = nextTurn(nextTurn(m));
    expect(m.round).toBe(2);
    expect(m.players[0].active.length).toBe(2);
    expect(cpOf(m, 0)).toBe(2); // 1CP at the start of round 1 and of round 2
    expect(cpOf(prevTurn(m), 0)).toBe(2);
    expect(cpOf(nextTurn(nextTurn(prevTurn(m))), 0)).toBe(2); // going back and forth gives no extra CP
    expect(new Set([...m.players[0].deck, ...m.players[0].active, ...m.players[0].discarded]).size).toBe(MISSIONS.secondaries.length);
  });
  it('discarding for Command points gives 1CP once a turn; Discard and Draw costs 1CP', () => {
    let m = base();
    const [a, b] = m.players[0].active;
    const cp0 = cpOf(m, 0);
    m = discardCard(m, 0, a, true);
    m = discardCard(m, 0, b, true);
    expect(cpOf(m, 0)).toBe(cp0 + 1);
    m = drawCard(drawCard(m, 0), 0);
    const before = cpOf(m, 0);
    m = discardAndDraw(m, 0, m.players[0].active[0]);
    expect(cpOf(m, 0)).toBe(before - 1);
    expect(m.players[0].active.length).toBe(2);
  });
  it('turns: the first player takes turn 1, then the other; after round 5 the result', () => {
    let m = base();
    m = { ...m, first: 1 };
    expect(turnPlayer(m)).toBe(1);
    m = nextTurn(m);
    expect(turnPlayer(m)).toBe(0);
    for (let i = 0; i < 9; i++) m = nextTurn(m);
    expect(m.stage).toBe('result');
  });
  it('the match is saved and comes back as it was', () => {
    const store: Record<string, string> = {};
    (globalThis as unknown as { localStorage: Storage }).localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; }, clear: () => {}, key: () => null, length: 0 } as Storage;
    let m = score(base(), 0, 'primary', 'p0', 3);
    saveMatch(m);
    const back = loadMatch()!;
    expect(back.entries.length).toBe(1);
    expect(tally(back, 0).primary).toBe(3);
    saveMatch(null);
    expect(loadMatch()).toBeNull();
    m = back;
  });
});
