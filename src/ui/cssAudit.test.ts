// A ratchet on the stylesheet (docs/06-frontend-plan.md, Phase 0): each count may only go down. When a change lowers
// one, lower its baseline here in the same commit.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readStyles } from './styles/readStyles';

const css = readStyles().replace(/\/\*[\s\S]*?\*\//g, '');
const tsx = fs.readdirSync('src/ui').filter((f) => f.endsWith('.tsx')).map((f) => fs.readFileSync(`src/ui/${f}`, 'utf8')).join('\n');
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

const BASELINE = {
  important: 113,
  hex: 415,
  rgba: 113,
  fontSizes: 20,
  uppercase: 86,
  inlineStyles: 413,
};

describe('stylesheet audit (ratchet)', () => {
  const now = {
    important: count(css, /!important/g),
    hex: count(css, /#[0-9a-fA-F]{3,8}\b/g),
    rgba: count(css, /rgba\(/g),
    fontSizes: new Set(css.match(/font-size:\s*[0-9.]+px/g) ?? []).size,
    uppercase: count(css, /uppercase/g),
    inlineStyles: count(tsx, /style=\{\{/g),
  };
  for (const k of Object.keys(BASELINE) as (keyof typeof BASELINE)[]) {
    it(`${k} stays at or under ${BASELINE[k]}`, () => expect(now[k]).toBeLessThanOrEqual(BASELINE[k]));
  }
});
