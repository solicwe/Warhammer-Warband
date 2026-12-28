import { afterEach, expect, it, vi } from 'vitest';
import { countMe } from './online';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
let left = () => {};
function visit(hostname: string) {
  vi.useFakeTimers();
  const call = vi.fn(async (_url: string, _init: RequestInit) => new Response('3')), kept = new Map<string, string>();
  vi.stubGlobal('fetch', call);
  vi.stubGlobal('location', { hostname });
  vi.stubGlobal('document', { hidden: false, addEventListener: (_: string, f: () => void) => { left = f; } });
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
  countMe();
  return call;
}

it('a tab of the site says it is there with a random number and nothing else', async () => {
  const call = visit('solicwe.github.io');
  await vi.advanceTimersByTimeAsync(46_000);
  expect(call).toHaveBeenCalledTimes(2);
  const [first, second] = call.mock.calls.map(([, init]) => JSON.parse(init.body as string));
  expect(Object.keys(first)).toEqual(['me']);
  expect(first.me).toMatch(/^[0-9a-f-]{36}$/);
  expect(second).toEqual(first);
});

it('a tab that is left says so once and is quiet until it is looked at again', async () => {
  const call = visit('solicwe.github.io');
  await vi.advanceTimersByTimeAsync(20_000);
  Object.assign(document, { hidden: true });
  left();
  await vi.advanceTimersByTimeAsync(200_000);
  expect(call).toHaveBeenCalledTimes(2);
});

it('a copy of the project calls nobody', () => {
  expect(visit('localhost')).not.toHaveBeenCalled();
});
