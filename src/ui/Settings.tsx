import { useState } from 'react';
import { KEYS, readText, writeText } from '../services/storage';
import { BattleOptions } from './BattleOptions';
import { loadFxLevel, type FxLevel } from './battle/shared';
import { groundTexture } from './Board';
import { loadCoach, saveCoach, type CoachPrefs } from './Coach';
import { Group, NavHead, PageHead, Row, Seg, Toggle } from './kit';
import { setSoundOn, soundOn } from './sfx';
import { getShowObjAreas, getShowZones, setShowObjAreas, setShowZones, setStoredMat, getStoredMat, type MapMat, applyTheme, getStoredTheme, type ThemeMode } from './theme';

const MATS: [MapMat, string][] = [['ash', 'Ash wastes'], ['mars', 'Mars'], ['city', 'City'], ['plain', 'Plain']];
const NEXT = import.meta.env.VITE_CHANNEL === 'next';

/** The ground of the battlefield, and what the board draws over it. */
function MapPage({ onBack }: { onBack: () => void }) {
  const [mat, setMat] = useState<MapMat>(getStoredMat);
  const [zones, setZones] = useState(getShowZones);
  const [objAreas, setObjAreas] = useState(getShowObjAreas);
  return (
    <div className="app">
      <NavHead title="Map" onBack={onBack} />
      <main className="screen">
        <div className="map-grid" role="radiogroup" aria-label="Map">
          {MATS.map(([k, name]) => {
            const picture = groundTexture(k);
            return (
              <button key={k} type="button" role="radio" aria-checked={mat === k} className="map-tile" onClick={() => { setMat(k); setStoredMat(k); }}>
                {picture ? <img className="map-swatch" src={picture} alt="" /> : <span className="map-swatch" />}
                <span>{name}</span>
              </button>
            );
          })}
        </div>
        <p className="note">Ash wastes, Mars and City: the official 11e ruin plates on a mat. Plain: a flat ground in the app's colours, the lightest for slow phones.</p>
        <div className="list">
          <Toggle label="Deployment zones" on={zones} onFlip={(v) => { setZones(v); setShowZones(v); }} />
          <Toggle label="Objective areas" on={objAreas} onFlip={(v) => { setObjAreas(v); setShowObjAreas(v); }} />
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
  const [sound, setSound] = useState(soundOn);
  const [map, setMap] = useState(false);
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
            tips={!coach.off} onTips={(v) => teach({ ...coach, off: !v })} sound={sound} onSound={(v) => { setSound(v); setSoundOn(v); }} />
          {coach.seen.length > 0 && <Row tone="act" title="Show every tip again" onClick={() => teach({ off: false, seen: [] })} />}
        </Group>
        <Group title="About">
          <Row title="Version" side={`${__APP_VERSION__}${NEXT ? ' (preview)' : ''}`} />
          {/* /next/ serves the next update beside the released one (deploy.yml); both share this device's saves */}
          {NEXT && <Row tone="act" title="Open the released version" onClick={() => location.assign('../')} />}
        </Group>
      </main>
    </div>
  );
}
