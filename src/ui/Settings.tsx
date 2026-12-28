import { useState } from 'react';
import { KEYS, readText, writeText } from '../services/storage';
import { BattleOptions } from './BattleOptions';
import { loadFxLevel, type FxLevel } from './battle/shared';
import { groundTexture } from './board/Terrain';
import { loadCoach, saveCoach, type CoachPrefs } from './Coach';
import { Group, NavHead, PageHead, Row, Seg, Tile, Toggle } from './kit';
import { useKept } from './offline';
import { useOnline } from './online';
import { getShowObjAreas, getShowShade, getShowZones, setShowObjAreas, setShowShade, setShowZones, setStoredMat, getStoredMat, type MapMat, applyTheme, getStoredTheme, type ThemeMode } from './theme';

const MATS: [MapMat, string][] = [['ash', 'Ash wastes'], ['mars', 'Mars'], ['city', 'City'], ['plain', 'Plain']];
const NEXT = import.meta.env.VITE_CHANNEL === 'next';

/** The ground of the battlefield, and what the board draws over it. */
function MapPage({ onBack }: { onBack: () => void }) {
  const [mat, setMat] = useState<MapMat>(getStoredMat);
  const [zones, setZones] = useState(getShowZones);
  const [objAreas, setObjAreas] = useState(getShowObjAreas);
  const [shade, setShade] = useState(getShowShade);
  return (
    <div className="app">
      <NavHead title="Map" onBack={onBack} />
      <main className="screen">
        <div className="tiles" role="radiogroup" aria-label="Map">
          {MATS.map(([k, name]) => {
            const picture = groundTexture(k);
            return <Tile key={k} on={mat === k} name={name} onClick={() => { setMat(k); setStoredMat(k); }}>{picture ? <img className="map-swatch" src={picture} alt="" /> : <i className="map-swatch" />}</Tile>;
          })}
        </div>
        <p className="note">Ash wastes, Mars and City: the official 11e ruin plates on a mat. Plain: a flat ground in the app's colours, the lightest for slow phones.</p>
        <div className="list">
          <Toggle label="Deployment zones" on={zones} onFlip={(v) => { setZones(v); setShowZones(v); }} />
          <Toggle label="Objective areas" on={objAreas} onFlip={(v) => { setObjAreas(v); setShowObjAreas(v); }} />
          <Toggle label="Darken what a unit cannot see" on={shade} onFlip={(v) => { setShade(v); setShowShade(v); }} />
        </div>
      </main>
    </div>
  );
}

/** How the app looks and how a battle is told. The menu of a battle has the battle's own switches too. */
export function Settings() {
  const [theme, setTheme] = useState<ThemeMode>(getStoredTheme);
  const [fx, setFx] = useState<FxLevel>(loadFxLevel);
  const [fast, setFast] = useState(() => readText(KEYS.fastShooting) === 'true');
  const [coach, setCoach] = useState(loadCoach);
  const [map, setMap] = useState(false);
  const kept = useKept(), online = useOnline();
  const teach = (c: CoachPrefs) => { setCoach(c); saveCoach(c); };
  if (map) return <MapPage onBack={() => setMap(false)} />;
  return (
    <div className="app">
      <main className="screen">
        <PageHead title="Settings" />
        <section className="group">
          <Seg label="Appearance" value={theme} options={[['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']]} onPick={(v) => { setTheme(v); applyTheme(v); }} />
          <div className="list"><Row title="Map" side={MATS.find(([k]) => k === getStoredMat())?.[1]} next onClick={() => setMap(true)} /></div>
        </section>
        <Group title="Battle">
          <BattleOptions fx={fx} onFx={(v) => { setFx(v); writeText(KEYS.fx, v); }} fast={fast} onFast={(v) => { setFast(v); writeText(KEYS.fastShooting, String(v)); }}
            tips={!coach.off} onTips={(v) => teach({ ...coach, off: !v })} />
          {coach.seen.length > 0 && <Row tone="act" title="Show every tip again" onClick={() => teach({ off: false, seen: [] })} />}
        </Group>
        <Group title="About" note={<>Pictures made by Lorc, Delapouite, Skoll, sbed and DarkZaitzev, from <a href="https://game-icons.net">game-icons.net</a> under <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>. Signs from Framework7 Icons. Music by <a href="https://www.scottbuckley.com.au">Scott Buckley</a>, released under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, shortened. Sounds by Kenney, Still North Media and others.</>}>
          {online !== null && <Row title="Online now" sub="People with the app open" side={online} />}
          {kept && <Row title="Offline" sub="Every army, picture and sound on this device" side={kept.have < kept.all ? `${Math.floor((kept.have / kept.all) * 100)}%` : 'Ready'} />}
          <Row title="Version" side={`${__APP_VERSION__}${NEXT ? ' (preview)' : ''}`} />
          {/* /next/ serves the next update beside the released one (deploy.yml); both share this device's saves */}
          {NEXT && <Row tone="act" title="Open the released version" onClick={() => location.assign('../')} />}
        </Group>
      </main>
    </div>
  );
}
