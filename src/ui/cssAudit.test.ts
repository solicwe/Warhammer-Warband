// A ratchet on the stylesheet (DESIGN.md, "Do not"): each count may only go down. When a change lowers one, lower its
// baseline here in the same commit.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readStyles } from './styles/readStyles';

const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '');
// colour values are allowed in tokens.css; everywhere else a raw colour is counted
const nonTokenCss = strip(fs.readdirSync('src/ui/styles').filter((f) => f.endsWith('.css') && f !== 'tokens.css').map((f) => fs.readFileSync(`src/ui/styles/${f}`, 'utf8')).join('\n'));

const css = strip(readStyles());
// every .tsx under src/ui, the battle/ folder included (the GameScreen split moved most of its styles there)
const tsx = (fs.readdirSync('src/ui', { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx')).map((f) => fs.readFileSync(`src/ui/${f}`, 'utf8')).join('\n');
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

const BASELINE = {
  important: 51,
  hex: 58, // outside tokens.css
  rgba: 21,
  fontSizes: 18,
  uppercase: 5,
  inlineStyles: 53,
};

describe('stylesheet audit (ratchet)', () => {
  const now = {
    important: count(css, /!important/g),
    hex: count(nonTokenCss, /#[0-9a-fA-F]{3,8}\b/g),
    rgba: count(nonTokenCss, /rgba\(/g),
    fontSizes: new Set(css.match(/font-size:\s*[0-9.]+px/g) ?? []).size,
    uppercase: count(css, /uppercase/g),
    inlineStyles: count(tsx, /style=\{\{/g),
  };
  for (const k of Object.keys(BASELINE) as (keyof typeof BASELINE)[]) {
    it(`${k} stays at or under ${BASELINE[k]}`, () => expect(now[k]).toBeLessThanOrEqual(BASELINE[k]));
  }
  it('the battle panels take their colours from the theme', () => {
    const panels = fs.readdirSync('src/ui/battle/panels').map((f) => fs.readFileSync(`src/ui/battle/panels/${f}`, 'utf8')).join('\n');
    expect(panels).not.toMatch(/style=\{\{[^}]*#[0-9a-fA-F]{3,6}\b/);
  });
  it('the numbers of a datasheet stand in columns off the printed card too (the one opened in a battle)', () => {
    expect(css).toMatch(/^\.ds-statrow \{[^}]*grid-template-columns: repeat\(6/m);
    expect(css).toMatch(/^\.wtable th \{[^}]*padding/m);
  });
});
