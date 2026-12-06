import { Icon } from './Icon';

export type Tab = 'armies' | 'battles' | 'tabletop' | 'lab' | 'settings';

/** The bottom tab bar of the iPhone and Android skins (hidden in Classic by CSS): the five top-level places of the app. */
export function TabBar({ on, go }: { on: Tab; go: (t: Tab) => void }) {
  const tabs: [Tab, Parameters<typeof Icon>[0]['name'], string][] = [
    ['armies', 'shield', 'Armies'], ['battles', 'flag', 'Battles'], ['tabletop', 'tabletop', 'Tabletop'], ['lab', 'bars', 'Damage lab'], ['settings', 'gear', 'Settings'],
  ];
  return (
    <nav className="tabbar" aria-label="Main">
      {/* wide screens: the bar is a sidebar with the app's name on top (p1-desk mockups) */}
      <span className="tabbar-brand" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={26} height={26} />Warband</span>
      {tabs.map(([t, icon, label]) => (
        <button key={t} type="button" className={on === t ? 'on' : ''} aria-current={on === t ? 'page' : undefined} onClick={() => on !== t && go(t)}>
          <Icon name={icon} size={22} /><span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
