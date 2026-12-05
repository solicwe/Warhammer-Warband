import { useState } from 'react';
import { Icon } from './Icon';
import { setStoredMat, getStoredMat, type MapMat, applyAccent, applyEmblem, getStoredAccent, type Accent, applySkin, applyTheme, getStoredEmblem, getStoredSkin, getStoredTheme, type EmblemStyle, type Skin, type ThemeMode } from './theme';

function Seg<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="set-row">
      <span className="set-label">{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map(([k, name]) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onPick(k)}>{name}</button>
        ))}
      </div>
    </div>
  );
}

/** Settings: how the app looks. The battle's own settings stay in the battle menu. */
export function Settings({ onBack }: { onBack: () => void }) {
  const [skin, setSkin] = useState<Skin>(getStoredSkin);
  const [theme, setTheme] = useState<ThemeMode>(getStoredTheme);
  const [acc, setAcc] = useState<Accent>(getStoredAccent);
  const [mat, setMat] = useState<MapMat>(getStoredMat);
  const [emb, setEmb] = useState<EmblemStyle>(getStoredEmblem);
  return (
    <div className="app settings">
      <header className="appbar">
        <button type="button" className="btn ghost back" aria-label="Back" onClick={onBack}><Icon name="back" size={20} /></button>
        <span className="brand">Settings</span>
      </header>
      <main className="screen">
        <section className="set-group" aria-label="Look">
          <h2 className="set-head">Look</h2>
          <Seg label="Skin" value={skin} options={[['classic', 'Classic'], ['ios', 'iPhone'], ['android', 'Android']]} onPick={(v) => { setSkin(v); applySkin(v); }} />
          <Seg label="Appearance" value={theme} options={[['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']]} onPick={(v) => { setTheme(v); applyTheme(v); }} />
          <Seg label="Accent colour (iPhone and Android)" value={acc} options={[['blue', 'Blue'], ['green', 'Green'], ['orange', 'Orange'], ['purple', 'Purple'], ['red', 'Red']]} onPick={(v) => { setAcc(v); applyAccent(v); }} />
          <Seg label="Army emblems" value={emb} options={[['colour', 'Colour circle'], ['white', 'White circle']]} onPick={(v) => { setEmb(v); applyEmblem(v); }} />
        </section>
        <section className="set-group" aria-label="Battle">
          <h2 className="set-head">Battle</h2>
          <Seg label="Map" value={mat} options={[['ash', 'Ash wastes'], ['mars', 'Mars'], ['city', 'City'], ['plain', 'Plain']]} onPick={(v) => { setMat(v); setStoredMat(v); }} />
        </section>
      </main>
    </div>
  );
}
