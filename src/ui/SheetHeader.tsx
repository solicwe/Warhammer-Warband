import { Icon } from './Icon';

/** The top row of a sheet: an optional title and the close button (one place, so every sheet closes the same way). */
export function SheetHeader({ title, onClose, label = 'Close' }: { title?: string; onClose: () => void; label?: string }) {
  return (
    <div className="tray-head">
      {title ? <span className="sheet-title grow">{title}</span> : <span className="grow" />}
      <button className="icon-btn" aria-label={label} onClick={onClose}><Icon name="close" /></button>
    </div>
  );
}
