// Every scoring condition written in data/missions.json must have engine code behind it: an unknown one scores 0 forever.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MISSIONS } from './config';

const mis = fs.readFileSync('src/engine/missions.ts', 'utf8');
const sec = fs.readFileSync('src/engine/secondaries.ts', 'utf8');
const hasCase = (src: string, c: string) => src.includes(`case '${c}'`);

describe('mission data and engine agree', () => {
  it('all 25 primaries and 18 secondaries are there', () => {
    expect(MISSIONS.primaries.length).toBe(25);
    expect(MISSIONS.secondaries.length).toBe(18);
  });
  it('every primary scoring condition (and bonus) has a handler', () => {
    const missing: string[] = [];
    for (const p of MISSIONS.primaries as unknown as { id: string; scoring: { condition: string; bonus?: { condition: string } }[] }[]) {
      for (const s of p.scoring) for (const c of [s.condition, s.bonus?.condition]) if (c && !hasCase(mis, c)) missing.push(`${p.id}: ${c}`);
    }
    expect(missing).toEqual([]);
  });
  it('every secondary scoring condition (and bonus) has a handler', () => {
    const missing: string[] = [];
    for (const s of MISSIONS.secondaries) for (const a of s.auto) for (const c of [a.condition, a.bonus?.condition]) if (c && !hasCase(sec, c)) missing.push(`${s.id}: ${c}`);
    expect(missing).toEqual([]);
  });
});
