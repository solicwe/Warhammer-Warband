// Everything that can be heard has a file, every file is heard, and their authors are named.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { findPlacement, ingressUnit } from '../../engine/game';
import { game, put } from '../../engine/testGame';
import type { FxEvent, SkillStyle } from '../../engine/types';
import { WEAPON } from '../icons/choose';
import { cuesOf } from './cues';
import { OTHER, TAKES, TRACKS } from './player';

const STYLES: Record<SkillStyle, 1> = { holy: 1, psychic: 1, fury: 1, waaagh: 1, tech: 1, shield: 1, command: 1, chaos: 1, plague: 1, necron: 1 };
const CLIPS = 'src/ui/sound/clips';

it('has a clip for every weapon look, ability style and event, and none too many', () => {
  expect(Object.keys(TAKES).sort()).toEqual([...new Set([...Object.keys(WEAPON), ...Object.keys(STYLES), ...OTHER])].sort());
  const lines = (fs.readdirSync('src/ui', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|player\.ts$/.test(f))
    .flatMap((f) => fs.readFileSync(`src/ui/${f}`, 'utf8').split('\n').filter((l) => f.endsWith('cues.ts') || l.includes('play(')));
  expect(OTHER.filter((clip) => !lines.some((l) => l.includes(`'${clip}'`)))).toEqual([]);
});

it('stays light: the clips are stored with the game, the music is streamed', () => {
  const sizes = fs.readdirSync(CLIPS).map((f) => fs.statSync(`${CLIPS}/${f}`).size);
  expect(Math.max(...sizes)).toBeLessThan(30_000);
  expect(sizes.reduce((a, b) => a + b)).toBeLessThan(700_000);
  expect(fs.readdirSync('public/music').sort()).toEqual(TRACKS.map((t) => `${t}.mp3`).sort());
});

it('names where they come from, in the credits, the README and the app', () => {
  const credits = fs.readFileSync('src/ui/sound/CREDITS.md', 'utf8');
  for (const clip of Object.keys(TAKES)) expect(credits).toContain(`| ${clip} |`);
  for (const text of [credits, fs.readFileSync('README.md', 'utf8'), fs.readFileSync('src/ui/Settings.tsx', 'utf8')]) for (const who of ['Scott Buckley', 'Kenney', 'Still North Media']) expect(text).toContain(who);
});

it('a unit is heard as what it is, and its guns as what they are', () => {
  const s = game({ id: 'SM', units: [['Intercessor Squad', 5], ['Land Raider', 1], ['Redemptor Dreadnought', 1], ['Storm Speeder Hailstrike', 1]] });
  const [squad, tank, walker, flyer] = s.units.filter((u) => u.owner === 0).map((u, i) => put(s, u.id, { x: 8 + i * 9, y: 10 }));
  const clips = (e: object) => cuesOf({ seq: 1, owner: 0, ...e } as FxEvent, s).map((c) => c.clip);
  expect([squad, tank, walker, flyer].map((u) => clips({ kind: 'move', unitId: u.id, moveKind: 'normal' })[0])).toEqual(['walk', 'drive', 'stomp', 'fly']);
  expect(clips({ kind: 'move', unitId: squad.id, moveKind: 'charge' })).toEqual(['charge']);
  expect(clips({ kind: 'place', unitId: squad.id, deepStrike: true })).toEqual(['drop']);
  const volleys = [{ fx: 'bolt', shots: 10, hits: 4, models: 5 }, { fx: 'melta', shots: 1, hits: 1, models: 1 }];
  expect(clips({ kind: 'attack', attackerId: squad.id, volleys })).toEqual(['bolt', 'bolt', 'bolt', 'melta']);
});

it('a Deep Strike lands, a unit from the table edge walks on', () => {
  const s = game({ id: 'SM', units: [['Terminator Squad', 5], ['Intercessor Squad', 5]] });
  put(s, 'p1-x0', { x: 22, y: 55 });
  const arrive = (id: string, how: 'deepStrike' | 'ingress', x: number, y: number) => {
    const u = s.units.find((v) => v.id === id)!;
    u.status = 'reserves';
    expect(ingressUnit(s, u, findPlacement(s, u, how, { x, y })!).errors).toEqual([]);
    return cuesOf(s.fx!.filter((e) => e.kind === 'place').at(-1)!, s).map((c) => c.clip);
  };
  expect(arrive('p0-x0', 'deepStrike', 22, 30)).toEqual(['drop']);
  expect(arrive('p0-x1', 'ingress', 22, 2)).toEqual(['walk']);
});
