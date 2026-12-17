// Rows of a grouped list (iPhone settings style): a value with a chevron that opens the phone's own picker, a switch.
import { useId } from 'react';
import { Icon, type IconName } from './Icon';

/** A row with its value on the right: tapping opens the phone's own picker (a native select laid over the row). */
export function PickRow<T extends string>({ label, value, options, onPick, icon }: { icon?: IconName; label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <label className="set-line">
      {icon && <Icon name={icon} size={20} className="set-ico" />}
      <span className="grow">{label}</span>
      <span className="set-value">{options.find(([k]) => k === value)?.[1]}</span>
      <span className="chev" aria-hidden="true" />
      <select className="set-select" aria-label={label} value={value} onChange={(e) => onPick(e.target.value as T)}>
        {options.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
      </select>
    </label>
  );
}

export function Toggle({ label, on, onFlip }: { label: string; on: boolean; onFlip: (v: boolean) => void }) {
  const id = useId(); // a label with spaces is not a usable id for aria-labelledby
  return (
    <div className="set-line">
      <span className="grow" id={id}>{label}</span>
      <button type="button" role="switch" aria-checked={on} aria-labelledby={id} className={`switch ${on ? 'on' : ''}`} onClick={() => onFlip(!on)}><i /></button>
    </div>
  );
}

