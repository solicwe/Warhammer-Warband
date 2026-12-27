import { useState } from 'react';
import type { FxLevel } from './battle/shared';
import { PickRow, Slider, Toggle } from './kit';
import { play, setVolume, volume, type Channel } from './sound/player';

function Volume({ channel, label }: { channel: Channel; label: string }) {
  const [v, setV] = useState(() => volume(channel));
  return <Slider label={label} value={v} onSlide={(n) => { setV(n); setVolume(channel, n); if (channel === 'effects') play('die'); }} />;
}

/** How a battle is told: the same rows in Settings and in the menu of a battle. */
export function BattleOptions({ fx, onFx, fast, onFast, tips, onTips }: {
  fx: FxLevel; onFx: (v: FxLevel) => void; fast: boolean; onFast: (v: boolean) => void;
  /** left out where nobody is taught */
  tips?: boolean; onTips: (v: boolean) => void;
}) {
  return (
    <>
      <PickRow label="Attack reports" value={fx} options={[['full', 'Full'], ['short', 'Result only'], ['off', 'Off']]} onPick={onFx} />
      <Toggle label="Roll all dice at once" sub="Off: hits, wounds and saves one after the other" on={fast} onFlip={onFast} />
      {tips !== undefined && <Toggle label="Tips for a first battle" on={tips} onFlip={onTips} />}
      <Volume channel="effects" label="Sound effects" />
      <Volume channel="music" label="Music" />
    </>
  );
}
