// A ratchet on the stylesheet (docs/06-frontend-plan.md, Phase 0): each count may only go down. When a change lowers
// one, lower its baseline here in the same commit.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readStyles } from './styles/readStyles';

const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '');
// colour values are allowed in the token files; everywhere else a raw colour is counted
const nonTokenCss = strip(['index', 'base', 'lists', 'builder', 'battle', 'missions', 'misc', 'battle-layout', 'slates', 'mobile', 'panels', 'tabletop', 'lab', 'weapons'].map((n) => fs.readFileSync(`src/ui/styles/${n}.css`, 'utf8')).join('\n'));

const css = readStyles().replace(/\/\*[\s\S]*?\*\//g, '');
// every .tsx under src/ui, the battle/ folder included (the GameScreen split moved most of its styles there)
const tsx = (fs.readdirSync('src/ui', { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx')).map((f) => fs.readFileSync(`src/ui/${f}`, 'utf8')).join('\n');
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

const BASELINE = {
  important: 113, // outside skins.css
  hex: 305, // outside tokens.css and skins.css
  rgba: 97,
  fontSizes: 20,
  uppercase: 86,
  inlineStyles: 342,
};

describe('stylesheet audit (ratchet)', () => {
  const now = {
    important: count(nonTokenCss, /!important/g), // skins.css may use it to beat the old rules; it goes with Classic
    hex: count(nonTokenCss, /#[0-9a-fA-F]{3,8}\b/g),
    rgba: count(nonTokenCss, /rgba\(/g),
    fontSizes: new Set(css.match(/font-size:\s*[0-9.]+px/g) ?? []).size,
    uppercase: count(css, /uppercase/g),
    inlineStyles: count(tsx, /style=\{\{/g),
  };
  for (const k of Object.keys(BASELINE) as (keyof typeof BASELINE)[]) {
    it(`${k} stays at or under ${BASELINE[k]}`, () => expect(now[k]).toBeLessThanOrEqual(BASELINE[k]));
  }
});
