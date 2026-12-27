// A sheet follows the finger that pulls it down, and a page opened from another one the finger that pulls it to the right. Let go far
// enough, or flicked, it goes away; only it moves, what is behind it stays where it is.
const FAR = 90; // px
const FLICK = 0.5; // px a ms
const SLOP = 10; // px before it is told from a tap or a scroll

/** Let go after so many px at this speed: does it go away? */
export const goesAway = (moved: number, speed: number) => moved > FAR || (moved > 24 && speed > FLICK);

/** Is there still something to scroll back to between the finger and `root`? */
const scrolledIn = (t: Element, root: Element) => {
  for (let el: Element | null = t; el && el !== root; el = el.parentElement) if (el.scrollTop > 0) return true;
  return false;
};
/** A part that takes a sideways finger itself. */
const sideways = (t: Element, root: Element) => {
  for (let el: Element | null = t; el && el !== root; el = el.parentElement) if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  return false;
};

/** `ref` of the backdrop of a sheet: pulled by its head, or by anything in it while nothing above can be scrolled back to. */
export function pullDown(back: HTMLElement | null) {
  const sheet = back?.firstElementChild as HTMLElement | null | undefined;
  if (back && sheet) follow(back, sheet, true, (t) => !!t.closest('.tray-head') || (sheet.contains(t) && !scrolledIn(t, back)), () => back.click());
}

/** `ref` of a page opened from another one: pulled to the right it presses its own Back. The edge of the screen is the browser's way
 *  back, and the right page of the army builder has its own (builder/pager.ts). */
export function pullRight(page: HTMLElement | null) {
  if (page) follow(page, page, false, (t, x) => x >= 24 && !t.closest('.panes.shown') && !sideways(t, page), () => page.querySelector<HTMLElement>('.nav-head > button')?.click());
}

function follow(root: HTMLElement, el: HTMLElement, down: boolean, may: (t: Element, x: number) => boolean, close: () => void) {
  let from: { x: number; y: number; by: number; at: number; speed: number; on: boolean } | null = null;
  root.addEventListener('touchstart', (e) => {
    const f = e.touches[0], t = e.target as Element;
    const free = e.touches.length === 1 && !document.documentElement.hasAttribute('data-zoomed') && !t.closest('input, select, .zoom-box, .board-wrap') && may(t, f.clientX);
    from = free ? { x: f.clientX, y: f.clientY, by: 0, at: e.timeStamp, speed: 0, on: false } : null;
  }, { passive: true });
  root.addEventListener('touchmove', (e) => {
    const p = from, f = e.touches[0];
    if (!p) return;
    const along = down ? f.clientY - p.y : f.clientX - p.x, across = Math.abs(down ? f.clientX - p.x : f.clientY - p.y);
    if (!p.on && (along < -SLOP || (across > SLOP && across > along))) { from = null; return; } // it scrolls, or goes the other way
    if (down && along > across && e.cancelable) e.preventDefault(); // or the browser takes it for a scroll (sideways: `touch-action` of .sub-page)
    if (!p.on && (along < SLOP || along < across * 1.5)) return;
    if (!p.on) { p.on = true; el.style.transition = 'none'; }
    const by = Math.max(0, along - SLOP);
    p.speed = (by - p.by) / Math.max(1, e.timeStamp - p.at);
    p.by = by;
    p.at = e.timeStamp;
    el.style.transform = down ? `translateY(${by}px)` : `translateX(${by}px)`;
  }, { passive: false });
  const end = (e: TouchEvent) => {
    const p = from;
    from = null;
    if (!p?.on) return;
    if (e.type === 'touchend' && goesAway(p.by, e.timeStamp - p.at > 80 ? 0 : p.speed)) close();
    // still there: not far enough, or the way back was a step inside the page
    requestAnimationFrame(() => {
      if (!el.isConnected || el.closest('[data-closing]')) return;
      el.style.transition = 'transform 0.28s var(--ease-ios)';
      el.style.transform = '';
    });
  };
  root.addEventListener('touchend', end);
  root.addEventListener('touchcancel', end);
}
