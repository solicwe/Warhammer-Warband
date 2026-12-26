import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TabletopScreen } from './TabletopScreen';

describe('Tabletop companion screen', () => {
  it('opens on the Players page of a new match', () => {
    const html = renderToStaticMarkup(<TabletopScreen armies={[]} index={null} onBack={() => {}} startIn="match" />);
    expect(html).toContain('Players');
    expect(html).toContain('Army is Battle Ready');
    expect(html).toContain('10VP');
    expect(html).toContain('0-0 Player 1 vs Player 2');
  });

  it('opens the tab on the finished games, with a new game on top', () => {
    const html = renderToStaticMarkup(<TabletopScreen armies={[]} index={null} onBack={() => {}} />);
    expect(html).toContain('New game');
    expect(html).toContain('No games yet');
    expect(html).not.toContain('Army is Battle Ready');
  });
});
