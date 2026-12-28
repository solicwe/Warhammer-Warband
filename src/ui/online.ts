// "12 online" at the top right of the home page (owner, 28 Dec 2026): how many people have the site open. Each open tab says "still here" with a random number of its own
// and is told the count; nothing else is sent, and the number dies with the tab. The other end is supabase/migrations.
import { useSyncExternalStore } from 'react';

/** The key is public by design: all it may do is call online() and visits(). */
const URL_ = 'https://tthxzblsfxzdnfzpcurv.supabase.co/rest/v1/rpc/', KEY = 'sb_publishable_3tkxsM79GWgyyDUR1Dzcyw_AifKzrYj';
const EVERY_MS = 45_000; // the other end forgets a tab after 100 s

const ask = async (what: 'online' | 'visits', body: object): Promise<unknown> => {
  const r = await fetch(URL_ + what, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(body), referrerPolicy: 'no-referrer', keepalive: true, signal: AbortSignal.timeout(10_000) });
  return r.ok ? r.json() : null;
};

/** Today, the last 7 days and all of it: [visits, minutes a visit, most at once]. Totals of a day are all that is kept. */
export async function visitStats(): Promise<[number, number, number][] | null> {
  try { return await ask('visits', {}) as [number, number, number][] | null; } catch { return null; }
}

let count: number | null = null; // null: not known (no network, the service is down, or not our site)
const watching = new Set<() => void>();
export const useOnline = () => useSyncExternalStore((f) => { watching.add(f); return () => { watching.delete(f); }; }, () => count, () => count);

/** The number of this tab: a reload is the same person. */
function tabId(): string {
  try {
    const id = sessionStorage.getItem('online') ?? crypto.randomUUID();
    sessionStorage.setItem('online', id);
    return id;
  } catch { return crypto.randomUUID(); }
}

export function countMe() {
  if (location.hostname !== 'solicwe.github.io') return; // a copy of the project, or a test, is not a visitor
  const me = tabId();
  const call = async () => {
    try {
      const n = await ask('online', { me });
      count = typeof n === 'number' ? n : null;
    } catch { count = null; }
    watching.forEach((f) => f());
  };
  void call();
  setInterval(() => { if (!document.hidden) void call(); }, EVERY_MS);
  document.addEventListener('visibilitychange', call); // leaving too: the minutes up to now
}
