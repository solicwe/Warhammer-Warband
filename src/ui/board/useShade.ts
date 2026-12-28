import { useEffect, useState } from 'react';
import type { GameState, ModelState } from '../../engine/types';
import { screensAround } from '../../engine/visibility';
import { shadePicture } from './shade';

const REST = 140; // ms without a change before it is worked out

/** The picture of the ground these models do not see, once they have stood still for a moment; null until it is there. */
export function useShade(s: GameState, models: ModelState[], W: number, H: number): string | null {
  const [made, setMade] = useState({ key: '', url: '' });
  const key = models.map((m) => `${m.id}${m.x.toFixed(2)},${m.y.toFixed(2)},${m.rot ?? 0}`).join('|');
  useEffect(() => {
    if (!key) return;
    let gone = false;
    const id = setTimeout(() => void shadePicture(models.map((m) => ({ base: m, screens: screensAround(s, m) })), W, H, () => gone).then((url) => { if (url && !gone) setMade({ key, url }); }), REST);
    return () => { gone = true; clearTimeout(id); };
  }, [key, W, H]); // eslint-disable-line react-hooks/exhaustive-deps
  return key && made.key === key ? made.url : null;
}
