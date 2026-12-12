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

  it('opens the tab on the Games history with a + to start a match', () => {
    const html = renderToStaticMarkup(<TabletopScreen armies={[]} index={null} onBack={() => {}} />);
    expect(html).toContain('Games');
    expect(html).toContain('aria-label="New game"');
    expect(html).not.toContain('Army is Battle Ready');
  });
});
