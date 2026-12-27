/** How much wider the view of a map gets with one step of a wheel. A trackpad sends many small steps where a mouse sends one big one,
 *  so it goes by how far, not by how often; a pinch on a trackpad comes as a wheel with ctrl, in steps smaller still. */
export function wheelFactor(e: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey'>): number {
  const d = Math.min(100, Math.max(-100, e.deltaMode ? e.deltaY * 33 : e.deltaY)); // Firefox counts a mouse's steps in lines
  return Math.exp(d * (e.ctrlKey && Math.abs(d) < 50 ? 0.01 : 0.0025));
}

/** The wheel over a map zooms that map and nothing else. The listener is not passive: with a trackpad's pinch the page would zoom along. */
export function onWheelZoom(el: Element | null, zoom: (factor: number, x: number, y: number) => void): () => void {
  const wheel = (e: WheelEvent) => {
    if (e.ctrlKey && document.documentElement.hasAttribute('data-zoomed')) return; // the page is zoomed in: this pinch is its way back
    e.preventDefault();
    zoom(wheelFactor(e), e.clientX, e.clientY);
  };
  el?.addEventListener('wheel', wheel as EventListener, { passive: false });
  return () => el?.removeEventListener('wheel', wheel as EventListener);
}
