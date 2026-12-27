// The one main button of the battle screen. A phase sheet hands its action to the bar; a card that keeps its own picks
// (a stratagem, the Blessings roll) renders <DockMain>, which draws the button in the same place.
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { play } from '../sound/player';

export interface MainAction {
  label: ReactNode;
  /** a second, quieter line: what is left, what it does */
  note?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** allowed, but not the next thing to do (ending a phase while units can still act): tinted, not solid */
  quiet?: boolean;
  /** pressed once, waiting for the second press */
  armed?: boolean;
  coach?: string;
}

export function MainButton({ label, note, onClick, disabled, quiet, armed, coach }: MainAction) {
  return (
    <button type="button" className={['main-btn', quiet && 'quiet', armed && 'armed'].filter(Boolean).join(' ')} disabled={disabled} data-coach={coach} onClick={() => { play('press'); onClick(); }}>
      <span>{label}</span>
      {note && <small>{note}</small>}
    </button>
  );
}

export const DockSlot = createContext<HTMLElement | null>(null);

export function DockMain(action: MainAction) {
  const slot = useContext(DockSlot);
  return slot && createPortal(<MainButton {...action} />, slot);
}
