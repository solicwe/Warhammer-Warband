import { useState } from 'react';
import { KEYS, readText, writeText } from '../services/storage';
import { loadCoach, saveCoach } from './Coach';
import { Icon } from './Icon';
import { PickRow, Toggle } from './SetRows';
import { setSoundOn, soundOn } from './sfx';
import { loadFxLevel, type FxLevel } from './battle/shared';
import { groundTexture } from './Board';
import { ArmyEmblem } from './ResumeCard';
import { getShowObjAreas, getShowZones, setShowObjAreas, setShowZones, setStoredMat, getStoredMat, type MapMat, applyAccent, applyEmblem, getStoredAccent, type Accent, applySkin, applyTheme, getStoredEmblem, getStoredSkin, getStoredTheme, type EmblemStyle, type Skin, type ThemeMode } from './theme';

function Seg<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="set-row">
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map(([k, name]) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onPick(k)}>{name}</button>
        ))}
      </div>
    </div>
  );
}

const MATS: [MapMat, string][] = [['ash', 'Ash wastes'], ['mars', 'Mars'], ['city', 'City'], ['plain', 'Plain']];

const EMBLEMS: [EmblemStyle, string, string][] = [['colour', 'Colour circle', 'The emblem white in the army colour'], ['white', 'White circle', 'The emblem black on white, as before']];

const NEXT = import.meta.env.VITE_CHANNEL === 'next';

const ACCENTS:[Accent, string][] = [['blue', 'Blue'], ['green', 'Green'], ['orange', 'Orange'], ['purple', 'Purple'], ['red', 'Red']];

/** Settings: how the app looks and how a battle shows its attacks. The battle menu keeps the battle's own switches too. */
export function Settings({ onBack }: { onBack: () => void }) {
  const [skin, setSkin] = useState<Skin>(getStoredSkin);
  const [theme, setTheme] = useState<ThemeMode>(getStoredTheme);
  const [acc, setAcc] = useState<Accent>(getStoredAccent);
  const [mat, setMat] = useState<MapMat>(getStoredMat);
  const [emb, setEmb] = useState<EmblemStyle>(getStoredEmblem);
  const [fx, setFx] = useState<FxLevel>(loadFxLevel);
  const [fast, setFast] = useState(() => readText(KEYS.fastShooting) === 'true');
  const [coach, setCoach] = useState(loadCoach);
  const [sound, setSound] = useState(soundOn);
  const [page, setPage] = useState<'main' | 'map' | 'emblem'>('main');
  const [zones, setZones] = useState(getShowZones);
  const [objAreas, setObjAreas] = useState(getShowObjAreas);
  const subHead = (title: string) => (
    <header className="nav-head">
      <button type="button" className="round-btn" aria-label="Back" onClick={() => setPage('main')}><Icon name="back" size={20} /></button>
      <span className="nav-title">{title}</span>
      <span className="round-gap" />
    </header>
  );
  if (page === 'emblem') {
    // Army emblems page of the new skins (p1-emblem mockup): the styles as a radio list, then a preview in the one picked
    return (
      <div className="app settings">
        <main className="screen">
          {subHead('Army emblems')}
          <section className="set-group" role="radiogroup" aria-label="Army emblems">
            {EMBLEMS.map(([k, name, sub]) => (
              <button key={k} type="button" role="radio" aria-checked={emb === k} className={`set-line set-nav emb-opt ${emb === k ? 'on' : ''}`} onClick={() => { setEmb(k); applyEmblem(k); }}>
                <span className="form-tick" aria-hidden="true">{emb === k && <Icon name="check" size={16} />}</span>
                <span className="grow emb-opt-t"><b>{name}</b><span>{sub}</span></span>
              </button>
            ))}
          </section>
          <p className="set-note">Shown on the army list, the army screen, New battle and the battle's score.</p>
          <h2 className="set-head">Preview</h2>
          <section className="set-group" aria-label="Preview">
            {[['SM', 'Ultramarines', 'Space Marines'], ['ORK', 'Goff Boyz', 'Orks']].map(([f, name, sub]) => (
              <div key={f} className="set-line emb-prev"><ArmyEmblem factionId={f} /><span className="grow emb-opt-t"><b>{name}</b><span>{sub}</span></span></div>
            ))}
          </section>
        </main>
      </div>
    );
  }
  if (page === 'map') {
    // the Map page of the new skins (p1-map mockup): the four mats as pictures, then what the board draws over them
    return (
      <div className="app settings">
        <main className="screen">
          {subHead('Map')}
          <div className="map-grid" role="radiogroup" aria-label="Map">
            {MATS.map(([k, name]) => {
              const tex = groundTexture(k);
              return (
                <button key={k} type="button" role="radio" aria-checked={mat === k} className={`map-tile ${mat === k ? 'on' : ''}`} onClick={() => { setMat(k); setStoredMat(k); }}>
                  {tex ? <img className="map-swatch" src={tex} alt="" /> : <span className="map-swatch plain" />}
                  <span>{name}</span>
                </button>
              );
            })}
          </div>
          <p className="set-note">Ash wastes, Mars and City: the official 11e ruin plates on a mat. Plain: flat shapes in the app's colours, the lightest for slow phones.</p>
          <section className="set-group" aria-label="On the board">
            <Toggle label="Deployment zones" on={zones} onFlip={(v) => { setZones(v); setShowZones(v); }} />
            <Toggle label="Objective areas" on={objAreas} onFlip={(v) => { setObjAreas(v); setShowObjAreas(v); }} />
          </section>
        </main>
      </div>
    );
  }
  return (
    <div className="app settings">
      <header className="appbar cl-only">
        <button type="button" className="btn ghost back" aria-label="Back" onClick={onBack}><Icon name="back" size={20} /></button>
        <span className="brand">Settings</span>
      </header>
      <main className="screen">
        <header className="big-head sk-only"><h1>Settings</h1></header>
        <h2 className="set-head">Look</h2>
        <section className="set-group" aria-label="Look">
          <Seg label="Skin" value={skin} options={[['classic', 'Classic'], ['ios', 'iPhone'], ['android', 'Android']]} onPick={(v) => { setSkin(v); applySkin(v); }} />
          <Seg label="Appearance" value={theme} options={[['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']]} onPick={(v) => { setTheme(v); applyTheme(v); }} />
          <span className="cl-only"><PickRow label="Map" value={mat} options={[['ash', 'Tabletop, Ash wastes'], ['mars', 'Mars'], ['city', 'City'], ['plain', 'Plain']]} onPick={(v) => { setMat(v); setStoredMat(v); }} /></span>
          <button type="button" className="set-line set-nav sk-only" onClick={() => setPage('map')}>
            <span className="grow">Map</span>
            <span className="set-value">{MATS.find(([k]) => k === mat)?.[1]}</span>
            <span className="chev" aria-hidden="true" />
          </button>
          <span className="cl-only"><PickRow label="Army emblems" value={emb} options={[['colour', 'Colour circle'], ['white', 'White circle']]} onPick={(v) => { setEmb(v); applyEmblem(v); }} /></span>
          <button type="button" className="set-line set-nav sk-only" onClick={() => setPage('emblem')}>
            <span className="grow">Army emblems</span>
            <span className="set-value">{EMBLEMS.find(([k]) => k === emb)?.[1]}</span>
            <span className="chev" aria-hidden="true" />
          </button>
        </section>
        <div className="set-head-row"><h2 className="set-head">Accent colour</h2><span className="set-value">{ACCENTS.find(([k]) => k === acc)?.[1]}</span></div>
        <section className="set-group set-dots" role="radiogroup" aria-label="Accent colour (iPhone and Android)">
          {ACCENTS.map(([k, name]) => (
            <button key={k} type="button" role="radio" aria-checked={acc === k} aria-label={name} className={`dot dot-${k} ${acc === k ? 'on' : ''}`} onClick={() => { setAcc(k); applyAccent(k); }} />
          ))}
        </section>
        <h2 className="set-head">Battle</h2>
        <section className="set-group" aria-label="Battle">
          <PickRow label="Attack reports" value={fx} options={[['full', 'Full'], ['short', 'Result only'], ['off', 'Off']]} onPick={(v) => { setFx(v); writeText(KEYS.fx, v); }} />
          <PickRow label="Dice" value={fast ? 'fast' : 'tray'} options={[['tray', 'Dice tray'], ['fast', 'Fast / Skip']]} onPick={(v) => { setFast(v === 'fast'); writeText(KEYS.fastShooting, String(v === 'fast')); }} />
          <Toggle label="Tips for a first battle" on={!coach.off} onFlip={(v) => { const c = { ...coach, off: !v }; setCoach(c); saveCoach(c); }} />
          <Toggle label="Sound" on={sound} onFlip={(v) => { setSound(v); setSoundOn(v); }} />
        </section>
        {NEXT && (
          <>
            <h2 className="set-head">Version</h2>
            <section className="set-group" aria-label="Version">
              {/* the new version is served at /next/ beside the old one (deploy.yml); both share this device's saves */}
              <a className="set-row set-link" href="../">New version (preview). Open the old version</a>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
