// "More" of the battle: hand the game to the bot, the tape measure, how the battle is told, and the way out.
import type { GameState } from '../../engine/types';
import { BattleOptions } from '../BattleOptions';
import { Icon } from '../Icon';
import { PickRow, Row, Sheet } from '../kit';
import { play, setSoundOn } from '../sfx';
import { phaseName } from './shared';
import type { Battle } from './useBattle';

const LEVELS: [NonNullable<GameState['botLevel']>, string][] = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard'], ['expert', 'Expert']];

export function MenuSheet({ g }: { g: Battle }) {
  const { s, act, bots, autoPlay, toggleIdle, setTape, setShowMenu, fxLevel, setFxLevel, fastShooting, setFastShooting, coach, setCoach, sound, setSound, onExit } = g;
  const close = () => setShowMenu(false);
  return (
    <Sheet title={s.phase === 'deploy' ? 'Deployment' : `Round ${s.round}, ${phaseName(s.phase)}`} onClose={close}>
      <div className="list">
        <Row next lead={<Icon name="bot" size={22} />} title={autoPlay ? 'Take the game back' : 'Idle'} sub={autoPlay ? 'You play from here' : 'The bot plays on for you'} onClick={() => { close(); toggleIdle(); }} />
        <Row next lead={<Icon name="ruler" size={22} />} title="Tape measure" sub="Distance and line of sight between two points" onClick={() => { close(); setTape({ on: true }); }} />
      </div>
      <div className="list">
        <BattleOptions fx={fxLevel} onFx={setFxLevel} fast={fastShooting} onFast={setFastShooting}
          tips={bots.length === 1 ? !coach.off : undefined} onTips={(v) => setCoach({ off: !v, seen: v ? [] : coach.seen })}
          sound={sound} onSound={(v) => { setSoundOn(v); setSound(v); if (v) play('gem'); }} />
        {bots.length > 0 && <PickRow label="Bot" value={s.botLevel ?? 'normal'} options={LEVELS} onPick={(v) => act((x) => { x.botLevel = v; x.botLevels = [v, v]; })} />}
      </div>
      <div className="list"><Row tone="bad" title="Leave the battle" sub="It is saved: Continue is on the Battles page" onClick={onExit} /></div>
    </Sheet>
  );
}
