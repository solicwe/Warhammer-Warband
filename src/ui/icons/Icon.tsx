// Every icon of the app, one path each, in the colour of the text around it: pictures of the game (`drawings.ts`) and the
// signs of the interface (`signs.ts`). What stands for a weapon, a rule or a phase is chosen in `choose.ts`.
import { DRAWINGS } from './drawings';
import { SIGNS } from './signs';

export type Drawing = keyof typeof DRAWINGS;
export type IconName = Drawing | keyof typeof SIGNS;

const box = (name: IconName) => (name in SIGNS ? '0 0 56 56' : '0 0 512 512');
const path = (name: IconName) => <path fill="currentColor" d={name in SIGNS ? SIGNS[name as keyof typeof SIGNS] : DRAWINGS[name as Drawing]} />;

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return <svg className={className ? `icon ${className}` : 'icon'} width={size} height={size} viewBox={box(name)} aria-hidden="true">{path(name)}</svg>;
}

/** The same icon inside another drawing (the board), its middle on (x, y). */
export function SvgIcon({ name, x, y, size, color }: { name: IconName; x: number; y: number; size: number; color?: string }) {
  return <svg x={x - size / 2} y={y - size / 2} width={size} height={size} viewBox={box(name)} color={color} pointerEvents="none">{path(name)}</svg>;
}
