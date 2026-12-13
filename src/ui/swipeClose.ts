// A sheet that shows a grab bar closes when it is dragged down from the bar, and every sheet closes on a tap outside it
// (their backdrops already do). One listener for all of them: a sheet that has its own swipe zone is left alone.
const SHEETS: [sheet: string, backdrop: string][] = [
  ['.tray:not(.has-swipe-handle):not(.dice-tray):not(.combat-modal)', '.tray-backdrop'],
  ['.ab-pop.ab-pop-sheet', '.ab-pop-backdrop'],
  ['.tt2-sheet', '.tt2-sheet-back'],
];
const BAR = 36; // px from the sheet's top edge that count as the grab bar
const DISTANCE = 55;

/** A drag that starts on the sheet's top bar and goes far enough down closes it. */
export const startsOnBar = (y: number, sheetTop: number) => y - sheetTop <= BAR;
export const draggedFarEnough = (y0: number, y1: number) => y1 - y0 > DISTANCE;

export function installSwipeClose(): () => void {
  let start: { y: number; back: HTMLElement } | null = null;
  const down = (e: TouchEvent) => {
    start = null;
    const t = e.target as Element | null;
    const y = e.touches[0]?.clientY;
    if (!t || y === undefined) return;
    for (const [sheet, backdrop] of SHEETS) {
      const el = t.closest<HTMLElement>(sheet);
      const back = el?.closest<HTMLElement>(backdrop);
      if (el && back && startsOnBar(y, el.getBoundingClientRect().top)) { start = { y, back }; return; }
    }
  };
  const up = (e: TouchEvent) => {
    const s0 = start;
    start = null;
    if (s0 && draggedFarEnough(s0.y, e.changedTouches[0]?.clientY ?? 0)) s0.back.click();
  };
  document.addEventListener('touchstart', down, { passive: true });
  document.addEventListener('touchend', up, { passive: true });
  return () => { document.removeEventListener('touchstart', down); document.removeEventListener('touchend', up); };
}
