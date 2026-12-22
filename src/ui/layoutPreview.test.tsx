import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { LAYOUTS } from '../engine/config';
import { LayoutPreview } from './LayoutPreview';

// The picture of a layout draws the plates as the game builds them: the traced data has some touching pieces as one shape
it('draws 16 separate plates for every layout', () => {
  for (const layout of LAYOUTS) {
    const html = renderToStaticMarkup(createElement(LayoutPreview, { layout, width: 120 }));
    expect([layout.id, html.split('fill="#d4d8dd"').length - 1]).toEqual([layout.id, 16]);
  }
});
