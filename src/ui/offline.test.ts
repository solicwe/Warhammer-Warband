// What a game without a network needs: every picture stored once, picked up where it stopped, and handed out by the worker.
import fs from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const SITE = 'https://game.test/app/';
const href = (x: string | { url: string }) => new URL(typeof x === 'string' ? x : x.url, SITE).href;
class Box extends Map<string, Response> {
  async match(x: string | { url: string }) { return this.get(href(x))?.clone(); }
  async put(x: string, r: Response) { this.set(href(x), r); }
  async keysOf() { return [...this.keys()].map((url) => ({ url })); }
}
let boxes: Record<string, Box>, site: Record<string, string>, asked: string[], online: boolean;
const open = async (name: string) => { const b = (boxes[name] ??= new Box()); return { match: (x: string) => b.match(x), put: (x: string, r: Response) => b.put(x, r), delete: async (x: string) => b.delete(href(x)), keys: () => b.keysOf(), addAll: async (all: { url: string }[]) => { for (const q of all) b.set(href(q), new Response('stored')); } }; };
const net = async (x: string | { url: string }) => {
  const file = href(x).slice(SITE.length);
  asked.push(file);
  if (!online) throw new TypeError('no network');
  const text = file === 'offline.json' ? JSON.stringify(Object.fromEntries(Object.entries(site))) : site[file.split('?')[0]];
  return text === undefined ? new Response('', { status: 404 }) : new Response(text);
};
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  [boxes, site, asked, online] = [{}, Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`images/units/SM/u${i}.jpg`, `print${i}`])), [], true];
  vi.stubGlobal('document', { baseURI: SITE });
  vi.stubGlobal('caches', { open, match: async (x: string, o?: { cacheName?: string }) => { for (const [n, b] of Object.entries(boxes)) if (!o?.cacheName || o.cacheName === n) { const hit = await b.match(x); if (hit) return hit; } return undefined; } });
  vi.stubGlobal('fetch', net);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const pictures = () => asked.filter((f) => f.startsWith('images/')).length;
const text = async (file: string) => (await import('./offline')).keptFile(file).then((r) => r?.text());

it('stores every picture, goes on where the network went away, and asks again only for what changed', async () => {
  const { keepAll } = await import('./offline');
  const whole = net;
  vi.stubGlobal('fetch', async (x: string) => { if (pictures() >= 9) online = false; return whole(x); });
  await keepAll();
  const had = boxes['kept-files'].size - 2; // the list, and the list of what is stored
  expect(had).toBeGreaterThan(3);
  expect(had).toBeLessThan(20);

  vi.stubGlobal('fetch', net);
  [online, asked] = [true, []];
  await vi.advanceTimersByTimeAsync(20_000);
  expect(pictures()).toBe(20 - had);
  expect(await text('images/units/SM/u19.jpg')).toBe('print19');

  asked = [];
  site = { ...site, 'images/units/SM/u3.jpg': 'a new photo' };
  delete site['images/units/SM/u4.jpg'];
  await keepAll();
  expect(asked).toEqual(['offline.json', 'images/units/SM/u3.jpg?v=a new photo'.replaceAll(' ', '%20')]);
  expect([await text('images/units/SM/u3.jpg'), await text('images/units/SM/u4.jpg')]).toEqual(['a new photo', undefined]);
});

it('without a network the worker hands out the page, the rules and the pictures', async () => {
  await (await import('./offline')).keepAll();
  const on: Record<string, (e: object) => void> = {}, self = { registration: { scope: SITE }, addEventListener: (k: string, f: (e: object) => void) => { on[k] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  const Req = class { url: string; constructor(f: string) { this.url = href(f); } };
  new Function('self', 'Request', 'VERSION', 'PRECACHE', fs.readFileSync('src/serviceWorker.js', 'utf8'))(self, Req, 'v2', ['./', 'data/index.json?v=1']);
  for (const old of ['game /app/ v0', 'warband-old', 'game /app/ v1', 'game /app/next/ v1']) boxes[old] = new Box();
  for (const step of ['install', 'activate']) { let done: Promise<unknown> = Promise.resolve(); vi.stubGlobal('caches', { ...caches, keys: async () => Object.keys(boxes), delete: async (n: string) => delete boxes[n] }); on[step]({ waitUntil: (p: Promise<unknown>) => { done = p; } }); await done; }
  expect(Object.keys(boxes).sort()).toEqual(['game /app/ v1', 'game /app/ v2', 'game /app/next/ v1', 'kept-files']); // a page may still be open on v1

  online = false;
  const answer = async (file: string, mode = 'cors') => { let r: Promise<Response> | undefined; on.fetch({ request: { url: href(file), method: 'GET', mode }, respondWith: (p: Promise<Response>) => { r = p; } }); return r && (await r).text(); };
  expect([await answer('?from=home', 'navigate'), await answer('data/index.json?v=1'), await answer('images/units/SM/u7.jpg')]).toEqual(['stored', 'stored', 'print7']);
  // the page asks for these itself
  expect([await answer('offline.json'), await answer('images/units/SM/u7.jpg?v=print7'), await answer('music/x.mp3')]).toEqual([undefined, undefined, undefined]);
  // the site is down
  vi.stubGlobal('fetch', async () => new Response('sorry', { status: 503 }));
  expect(await answer('./', 'navigate')).toBe('stored');
  // a phone out of data never gets an answer: the stored page after three seconds
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  const slow = answer('./', 'navigate');
  await vi.advanceTimersByTimeAsync(3000);
  expect(await slow).toBe('stored');
});

it('every picture a unit can have is a file, so the list of the build has it', () => {
  const named = [...Object.values(JSON.parse(fs.readFileSync('src/ui/names.json', 'utf8'))), ...Object.values(JSON.parse(fs.readFileSync('public/images/manifest.json', 'utf8')).units).flatMap((x) => Object.values(x as object))] as string[];
  expect(named.length).toBeGreaterThan(3000);
  expect([...new Set(named)].filter((f) => !fs.existsSync(`public/images/${f}`))).toEqual([]);
});
