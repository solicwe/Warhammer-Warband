// A game without a network. The worker (src/serviceWorker.js) stores the page, the rules and the sounds when it installs. The pictures of
// every unit and the music (17 MB) are stored from here while the page is open; what is missing follows the next time.
import { useSyncExternalStore } from 'react';

const BOX = 'kept-files'; // it stays when a new version comes; the worker drops its own old ones
const LIST = 'offline.json', HAVE = 'offline-have.json'; // what there is (written by the build), and what is stored here: file -> fingerprint
const AT_ONCE = 6, AGAIN_MS = 20_000;
type Prints = Record<string, string>;

/** How many files are stored; null where the browser cannot, or before that is known. */
let kept: { have: number; all: number } | null = null;
const watching = new Set<() => void>();
const tell = (have: number, all: number) => { kept = { have, all }; watching.forEach((f) => f()); };
export const useKept = () => useSyncExternalStore((f) => { watching.add(f); return () => { watching.delete(f); }; }, () => kept);

/** A file as it is stored here. */
export const keptFile = async (file: string) => (await globalThis.caches?.open(BOX))?.match(file);

/** Stores what is missing or has changed, and tries again as long as something is. */
export async function keepAll(): Promise<void> {
  const box = await caches.open(BOX), read = async (r?: Response) => (r?.ok ? await r.json() as Prints : undefined);
  const save = (name: string, x: Prints) => box.put(name, new Response(JSON.stringify(x)));
  const there = new Set((await box.keys()).map((r) => r.url));
  const have = Object.fromEntries(Object.entries(await read(await box.match(HAVE)) ?? {}).filter(([f]) => there.has(new URL(f, document.baseURI).href)));
  const news = await fetch(LIST, { cache: 'no-cache' }).then(read).catch(() => undefined), want = news ?? await read(await box.match(LIST)) ?? {};
  const todo = Object.keys(want).filter((f) => have[f] !== want[f]), all = Object.keys(want).length;
  let left = todo.length, lost = 0;
  if (all) tell(all - left, all);
  const next = async () => {
    while (todo.length && lost < AT_ONCE) {
      const f = todo.shift()!;
      try {
        const r = await fetch(`${f}?v=${want[f]}`);
        if (!r.ok) throw new Error(r.statusText);
        await box.put(f, r);
        have[f] = want[f];
        lost = 0;
        tell(all - --left, all);
        if (left % 50 === 0) await save(HAVE, have);
      } catch { lost++; } // one after the other: the network is gone
    }
  };
  if (news) {
    await save(LIST, news);
    await Promise.all(Array.from({ length: AT_ONCE }, next));
    for (const f of Object.keys(have)) if (!want[f]) { delete have[f]; await box.delete(f); }
    await save(HAVE, have);
  }
  if (left || !all) setTimeout(keepAll, AGAIN_MS);
  else navigator.storage?.persist?.().catch(() => {}); // asks the browser to keep it when the device runs out of room
}
