// Keyboard and screen-reader behaviour of every sheet, in one place (the same idea as swipeClose.ts): the topmost
// backdrop is the open dialog. Escape taps its backdrop (so each sheet's own close runs), Tab stays inside it, focus
// moves in when it opens and back to the opener when it closes, and it is named for assistive tech.
const BACKDROPS = '.tray-backdrop:not([data-closing]), .ab-pop-backdrop:not([data-closing]), .tt2-sheet-back:not([data-closing])';
const CLOSED = new Set(['tray-backdrop', 'ab-pop-backdrop', 'tt2-sheet-back']);
const CLOSE_MS = 260;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const topmost = (): HTMLElement | null => { const all = document.querySelectorAll<HTMLElement>(BACKDROPS); return all.length ? all[all.length - 1] : null; };
const focusables = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);

export function installModalKeys(): () => void {
  let open: HTMLElement | null = null;
  let opener: HTMLElement | null = null;
  let queued = 0;

  const sync = () => {
    queued = 0;
    const now = topmost();
    if (now === open) return;
    if (!now && opener && document.contains(opener)) opener.focus({ preventScroll: true });
    if (now) {
      if (!open) opener = document.activeElement as HTMLElement | null;
      const card = now.firstElementChild as HTMLElement | null;
      if (card && !now.getAttribute('role') && !card.getAttribute('role')) {
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-modal', 'true');
        const title = (card.querySelector('.sheet-title b') ?? card.querySelector('.sheet-title, .tt2-sheet-head b, .ab-pop-head'))?.textContent?.trim();
        if (title) card.setAttribute('aria-label', title.slice(0, 80));
      }
      if (!now.contains(document.activeElement)) (focusables(now).find((x) => x.tagName !== 'INPUT') ?? focusables(now)[0])?.focus({ preventScroll: true });
    }
    open = now;
  };
  // a sheet is added and removed by React: look when the page changes, at most once a frame
  // React removes a sheet at once, so there is no closing animation of its own: the removed node is put back, marked
  // `data-closing` (skins.css fades it and drops it), and taken out again when that is over
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const watch = new MutationObserver((list) => {
    if (!calm.matches) for (const m of list) for (const n of m.removedNodes) {
      if (!(n instanceof HTMLElement) || ![...n.classList].some((c) => CLOSED.has(c)) || n.hasAttribute('data-closing') || !m.target.isConnected) continue;
      n.setAttribute('data-closing', '');
      n.setAttribute('aria-hidden', 'true');
      m.target.appendChild(n);
      setTimeout(() => n.remove(), CLOSE_MS);
    }
    if (!queued) queued = requestAnimationFrame(sync);
  });
  watch.observe(document.body, { childList: true, subtree: true });

  const key = (e: KeyboardEvent) => {
    const el = topmost();
    if (!el) return;
    if (e.key === 'Escape') { e.preventDefault(); el.click(); return; }
    if (e.key !== 'Tab') return;
    const f = focusables(el);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (!el.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', key);
  return () => { watch.disconnect(); cancelAnimationFrame(queued); document.removeEventListener('keydown', key); };
}
