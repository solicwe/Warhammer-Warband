import type { FxLevel } from './battle/shared';
import { PickRow, Toggle } from './kit';

/** How a battle is told: the same rows in Settings and in the menu of a battle. */
export function BattleOptions({ fx, onFx, fast, onFast, tips, onTips, sound, onSound }: {
  fx: FxLevel; onFx: (v: FxLevel) => void; fast: boolean; onFast: (v: boolean) => void; sound: boolean; onSound: (v: boolean) => void;
  /** left out where nobody is taught */
  tips?: boolean; onTips: (v: boolean) => void;
}) {
  return (
    <>
      <PickRow label="Attack reports" value={fx} options={[['full', 'Full'], ['short', 'Result only'], ['off', 'Off']]} onPick={onFx} />
      <Toggle label="Roll all dice at once" sub="Off: hits, wounds and saves one after the other" on={fast} onFlip={onFast} />
      {tips !== undefined && <Toggle label="Tips for a first battle" on={tips} onFlip={onTips} />}
      <Toggle label="Sound" on={sound} onFlip={onSound} />
    </>
  );
}
