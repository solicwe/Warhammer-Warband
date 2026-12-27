// Keyboard and screen-reader behaviour of every sheet, in one place (the same idea as swipeClose.ts): the topmost
// backdrop is the open dialog. Escape taps its backdrop (so each sheet's own close runs), Tab stays inside it, focus
// moves in when it opens and back to the opener when it closes.
const BACKDROP = 'tray-backdrop';
const LEAVES = `.${BACKDROP}, .sub-page, .game-app`; // what leaves with a movement of its own
const STAYS = '.tabbed, .sub-page'; // what stays where it is while a battle slides in over it
const CLOSE_MS = 300, ARRIVE_MS = 400;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const topmost = (): HTMLElement | null => { const all = document.querySelectorAll<HTMLElement>(`.${BACKDROP}:not([data-closing])`); return all.length ? all[all.length - 1] : null; };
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
      if (!now.contains(document.activeElement)) (focusables(now).find((x) => x.tagName !== 'INPUT') ?? focusables(now)[0])?.focus({ preventScroll: true });
    }
    open = now;
  };
  // React removes a sheet or a page at once, so it has no closing animation of its own: the removed node is put back, marked
  // `data-closing` (kit.css moves it out), and taken out again when that is over. A node taken out forgets how far it was
  // scrolled, and put back it would play its entrance again: both are what made a closing box blink.
  const scrolls = new WeakMap<EventTarget, [number, number]>();
  const scrolled = ({ target }: Event) => { if (target instanceof Element) scrolls.set(target, [target.scrollLeft, target.scrollTop]); };
  document.addEventListener('scroll', scrolled, { capture: true, passive: true });
  const putBack = (n: HTMLElement, parent: Node, over: Element | null) => {
    n.setAttribute('data-closing', over ? 'under' : '');
    n.inert = true;
    parent.insertBefore(n, over);
    for (const el of n.querySelectorAll('*')) { const at = scrolls.get(el); if (at) [el.scrollLeft, el.scrollTop] = at; }
    for (const a of n.getAnimations({ subtree: true })) if (!(a instanceof CSSAnimation && a.animationName.endsWith('-out'))) a.cancel();
    setTimeout(() => n.remove(), over ? ARRIVE_MS : CLOSE_MS);
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const watch = new MutationObserver((list) => {
    if (!calm.matches) for (const m of list) for (const n of m.removedNodes) {
      if (!(n instanceof HTMLElement) || n.hasAttribute('data-closing') || !m.target.isConnected) continue;
      const battle = n.matches(STAYS) ? (m.target as Element).querySelector(':scope > .game-app:not([data-closing])') : null;
      if (battle || n.matches(LEAVES)) putBack(n, m.target, battle);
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
  return () => { watch.disconnect(); cancelAnimationFrame(queued); document.removeEventListener('keydown', key); document.removeEventListener('scroll', scrolled, { capture: true }); };
}
