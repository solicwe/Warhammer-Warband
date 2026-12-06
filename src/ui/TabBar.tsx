import { Icon } from './Icon';

export type Tab = 'armies' | 'battles' | 'tabletop' | 'lab' | 'settings';

/** The bottom tab bar of the iPhone and Android skins (hidden in Classic by CSS): the five top-level places of the app. */
export function TabBar({ on, go }: { on: Tab; go: (t: Tab) => void }) {
  const tabs: [Tab, Parameters<typeof Icon>[0]['name'], string][] = [
    ['armies', 'shield', 'Armies'], ['battles', 'flag', 'Battles'], ['tabletop', 'tabletop', 'Tabletop'], ['lab', 'bars', 'Damage lab'], ['settings', 'gear', 'Settings'],
  ];
  return (
    <nav className="tabbar" aria-label="Main">
      {tabs.map(([t, icon, label]) => (
        <button key={t} type="button" className={on === t ? 'on' : ''} aria-current={on === t ? 'page' : undefined} onClick={() => on !== t && go(t)}>
          <Icon name={icon} size={22} /><span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
