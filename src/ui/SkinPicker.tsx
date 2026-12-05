import { useState } from 'react';
import { applySkin, getStoredSkin, type Skin } from './theme';

const NAMES: Record<Skin, string> = { classic: 'Classic', ios: 'iPhone', android: 'Android' };

/** The look of the app: the new iPhone and Android skins, or Classic (the look before the redesign). */
export function SkinPicker() {
  const [skin, setSkin] = useState<Skin>(getStoredSkin);
  return (
    <select className="skin-pick" aria-label="Look" value={skin} onChange={(e) => { const v = e.target.value as Skin; setSkin(v); applySkin(v); }}>
      {(Object.keys(NAMES) as Skin[]).map((k) => <option key={k} value={k}>{NAMES[k]}</option>)}
    </select>
  );
}
