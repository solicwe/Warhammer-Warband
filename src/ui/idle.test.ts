import { describe, expect, it } from 'vitest';
import type { GameState } from '../engine/types';
import { endIdle, withAutoRules } from './library';

// Idle hands both sides to the bot; leaving the battle and pressing Continue must give the person their side back
// (owner, 7 Dec 2026: "I played, left, pressed Continue and it was bot against bot").
describe('Idle', () => {
  const idleSave = () => ({ bots: [0, 1], idleBots: [1], autoDeploy: [0, 1], deployAllOnField: [0, 1], players: [] } as unknown as GameState);

  it('ends when a saved battle is opened again', () => {
    const s = withAutoRules(idleSave());
    expect(s.bots).toEqual([1]);
    expect(s.idleBots).toBeUndefined();
    expect(s.decides).toEqual([0]);
    expect(s.autoDeploy).toEqual([1]);
    expect(s.deployAllOnField).toEqual([1]);
  });

  it('leaves a battle without Idle alone', () => {
    const s = withAutoRules({ bots: [0, 1], players: [] } as unknown as GameState);
    expect(s.bots).toEqual([0, 1]);
  });

  it('switching it off stops setting up the person\'s units', () => {
    const s = idleSave();
    endIdle(s);
    expect(s.bots).toEqual([1]);
    expect(s.autoDeploy).toEqual([1]);
  });
});
