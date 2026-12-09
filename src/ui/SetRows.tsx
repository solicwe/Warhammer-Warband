// Rows of a grouped list (iPhone settings style): a value with a chevron that opens the phone's own picker, a switch.

/** A row with its value on the right: tapping opens the phone's own picker (a native select laid over the row). */
export function PickRow<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <label className="set-line">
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
  return (
    <div className="set-line">
      <span className="grow" id={`t-${label}`}>{label}</span>
      <button type="button" role="switch" aria-checked={on} aria-labelledby={`t-${label}`} className={`switch ${on ? 'on' : ''}`} onClick={() => onFlip(!on)}><i /></button>
    </div>
  );
}

