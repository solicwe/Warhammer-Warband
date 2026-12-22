// "More" of the battle: hand the game to the bot, the tape measure, how the battle is told, and the way out.
import type { GameState } from '../../engine/types';
import { Icon, type IconName } from '../Icon';
import { play, setSoundOn } from '../sfx';
import { SheetHeader } from '../SheetHeader';
import { phaseName } from './shared';
import type { Battle } from './useBattle';

function Choice<T extends string | boolean>({ title, value, options, onPick }: { title: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="field">
      <span>{title}</span>
      <div className="seg" role="radiogroup" aria-label={title}>
        {options.map(([v, label]) => <button key={label} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onPick(v)}>{label}</button>)}
      </div>
    </div>
  );
}

const LEVELS: [NonNullable<GameState['botLevel']>, string][] = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard'], ['expert', 'Expert']];

export function MenuSheet({ g }: { g: Battle }) {
  const { s, act, bots, autoPlay, toggleIdle, setTape, setShowMenu, fxLevel, setFxLevel, fastShooting, setFastShooting, coach, setCoach, sound, setSound, onExit } = g;
  const close = () => setShowMenu(false);
  const row = (icon: IconName, title: string, sub: string, onClick: () => void) => (
    <button type="button" className="form-row" onClick={() => { close(); onClick(); }}>
      <Icon name={icon} size={22} /><span className="grow form-text"><b>{title}</b><small>{sub}</small></span><Icon name="next" size={16} />
    </button>
  );
  return (
    <div className="tray-backdrop" onClick={close}>
      <div className="tray menu-tray" onClick={(e) => e.stopPropagation()}>
        <SheetHeader title={s.phase === 'deploy' ? 'Deployment' : `Round ${s.round}, ${phaseName(s.phase)}`} label="Close menu" onClose={close} />
        <div className="form-list">
          {row('bot', autoPlay ? 'Take the game back' : 'Idle', autoPlay ? 'You play from here' : 'The bot plays on for you', toggleIdle)}
          {row('ruler', 'Tape measure', 'Distance and line of sight between two points', () => setTape({ on: true }))}
        </div>
        <Choice title="Dice" value={fastShooting} options={[[false, 'Step by step'], [true, 'All at once']]} onPick={setFastShooting} />
        <Choice title="Attack reports" value={fxLevel} options={[['full', 'Full'], ['short', 'Result only'], ['off', 'Off']]} onPick={setFxLevel} />
        <Choice title="Sound" value={sound} options={[[true, 'On'], [false, 'Off']]} onPick={(v) => { setSoundOn(v); setSound(v); if (v) play('gem'); }} />
        {bots.length === 1 && <Choice title="Tips" value={!coach.off} options={[[true, 'On'], [false, 'Off']]} onPick={(v) => setCoach({ off: !v, seen: v ? [] : coach.seen })} />}
        {bots.length > 0 && <Choice title="Bot" value={s.botLevel ?? 'normal'} options={LEVELS} onPick={(v) => act((x) => { x.botLevel = v; x.botLevels = [v, v]; })} />}
        <button type="button" className="btn danger menu-exit" onClick={onExit}>Exit to home <span className="muted small">The battle is saved</span></button>
      </div>
    </div>
  );
}
