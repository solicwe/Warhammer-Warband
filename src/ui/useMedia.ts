import { useEffect, useState } from 'react';

/** Whether a CSS media query holds now: for a page that draws other things on a wide screen, not only draws them elsewhere. */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query), tell = () => setOn(m.matches);
    tell();
    m.addEventListener('change', tell);
    return () => m.removeEventListener('change', tell);
  }, [query]);
  return on;
}
