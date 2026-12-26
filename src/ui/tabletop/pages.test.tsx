import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TabletopGame } from './Game';
import { TabletopGames } from './Games';
import { addEntry, loadMatch, newMatch, nextStep, saveMatch, startBattle, type Match } from './model';

const store = new Map<string, string>();
beforeEach(() => vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
}));
afterEach(() => { store.clear(); vi.unstubAllGlobals(); });

const page = (m?: Match) => { if (m) saveMatch(m); return renderToStaticMarkup(<TabletopGame index={null} onBack={() => {}} />); };
const list = (m?: Match) => { if (m) saveMatch(m); return renderToStaticMarkup(<TabletopGames index={null} onOpen={() => {}} />); };
const begun = () => startBattle({ ...newMatch(), attacker: 0, first: 1 });

describe('a Tabletop game', () => {
  it('begins with who plays', () => {
    const html = page();
    for (const text of ['Players', 'Player 1', 'Player 2', 'Battle Ready army, 10 VP']) expect(html).toContain(text);
    expect(html).not.toContain('aria-label="Score"');
  });

  it('starts only when the roll-offs are decided', () => {
    const rolls = { ...newMatch(), stage: 'rolloffs' as const };
    expect(page(rolls)).toMatch(/disabled=""[^>]*><span>Start round 1/);
    expect(page({ ...rolls, attacker: 0, first: 1 })).not.toContain('disabled=""');
  });

  it('shows the turn of whoever goes first, then the other', () => {
    const m = begun();
    expect(page(m)).toMatch(/aria-checked="true"><span>Player 2<\/span>/);
    expect(page(m)).toContain('<span>Player 1&#x27;s turn</span>');
    expect(page(nextStep(m))).toMatch(/aria-checked="true"><span>Player 1<\/span>/);
  });

  it('opens a game that was saved on a setup page there is no more', () => {
    saveMatch({ ...newMatch(), stage: 'secondaries' as never });
    expect(loadMatch()?.stage).toBe('mission');
  });
});

describe('the list of Tabletop games', () => {
  it('has a new game on top and says what the page is for while it is empty', () => {
    const html = list();
    expect(html).toContain('New game');
    expect(html).toContain('No games yet');
    expect(html).not.toContain('Game in progress');
  });

  it('shows the game in progress until its result is saved, and again after a change', () => {
    const m = begun(), saved = { ...m, saved: true };
    expect(list(m)).toContain('Game in progress');
    expect(list(saved)).not.toContain('Game in progress');
    expect(list(nextStep(nextStep(saved)))).not.toContain('Game in progress');
    expect(list(addEntry(saved, { p: 0, kind: 'primary', key: 'x', opt: 'x', label: 'x', vp: 5 }))).toContain('Game in progress');
  });
});
