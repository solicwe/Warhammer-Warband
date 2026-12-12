import { useLayoutEffect, useRef } from 'react';
import { Icon } from './Icon';

export type Tab = 'armies' | 'battles' | 'tabletop' | 'lab' | 'settings';

/** Each page mounts its own bar, so the place the highlight was last at is kept here: the new bar starts there and slides. */
let lastIdx = -1;

/** The bottom tab bar of the iPhone look: the five top-level places of the app. */
export function TabBar({ on, go }: { on: Tab; go: (t: Tab) => void }) {
  const tabs: [Tab, Parameters<typeof Icon>[0]['name'], string][] = [
    ['armies', 'shield', 'Armies'], ['battles', 'flag', 'Battles'], ['tabletop', 'tabletop', 'Tabletop'], ['lab', 'bars', 'Damage lab'], ['settings', 'gear', 'Settings'],
  ];
  const idx = tabs.findIndex(([t]) => t === on);
  const pill = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = pill.current;
    if (!el) return;
    el.style.setProperty('--i', String(lastIdx < 0 ? idx : lastIdx));
    void el.offsetWidth; // let the start position paint before the move
    el.style.setProperty('--i', String(idx));
    lastIdx = idx;
  }, [idx]);
  return (
    <nav className="tabbar" aria-label="Main">
      <span ref={pill} className="tab-pill" aria-hidden="true" />
      {/* wide screens: the bar is a sidebar with the app's name on top (p1-desk mockups) */}
      <span className="tabbar-brand" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={26} height={26} />Warband</span>
      {tabs.map(([t, icon, label]) => (
        <button key={t} type="button" className={on === t ? 'on' : ''} aria-current={on === t ? 'page' : undefined} onClick={() => on !== t && go(t)}>
          <Icon name={icon} size={20} /><span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
