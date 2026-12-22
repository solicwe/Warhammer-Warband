// The first battle against the bot, taught as it is played: at each new thing to do a line at the top of the panel says
// what and why, and the control that does it is outlined. A tip goes away once read or once its control is used; the
// menu brings them back.
import { useEffect, useRef } from 'react';
import type { GameState, PlayerId } from '../engine/types';
import { KEYS, readJSON, writeJSON } from '../services/storage';

interface CoachPrefs { off: boolean; seen: string[] }

export function loadCoach(): CoachPrefs {
  try {
    const v = readJSON<Partial<CoachPrefs>>(KEYS.coach);
    return { off: !!v?.off, seen: Array.isArray(v?.seen) ? v!.seen : [] };
  } catch { return { off: false, seen: [] }; }
}
export function saveCoach(c: CoachPrefs) {
  writeJSON(KEYS.coach, c);
}

/** `at`: the control it is about. */
export interface Tip { id: string; at: string; title: string; text: string }

/** What the screen shows right now, as far as the tips care. */
export interface CoachView {
  s: GameState;
  me: PlayerId;
  /** the bot is playing its turn */
  botActing: boolean;
  mode: { k: string; target?: string | null } | null;
  /** a unit stands where it would be set up, not confirmed yet */
  drafted: boolean;
}

const END = '[data-coach="end"]', FIRE = '[data-coach="fire"]';

/** Tips that fit this moment, most pressing first: the first one not yet seen is shown. */
export function tipsNow({ s, me, mode, botActing, drafted }: CoachView): Tip[] {
  if (s.phase === 'gameover') return [];
  const tip = (id: string, at: string, title: string, text: string): Tip => ({ id, at, title, text });
  if (s.window?.kind === 'stratReaction') return [];
  if (s.attack) return [s.units.find((u) => u.id === s.attack!.attackerId)?.owner === me
    ? tip('dice', '[data-coach="roll"]', 'Rolling the dice', 'Hits, then wounds, then the enemy\'s saves: every tap rolls the next step. Roll all goes straight to the result.')
    : tip('dice-save', '[data-coach="roll"]', 'Your saves', 'The bot is attacking. Roll your saves here: every one that fails costs a model wounds.')];
  const setup = s.phase === 'deploy' || s.phase === 'scouts';
  if (botActing) return setup ? [] : [tip('bot-turn', '[data-coach="faster"]', 'The bot\'s turn', 'Watch it play, or hurry it along with Faster.')];
  if (s.phase === 'deploy') return s.deployTurn !== me || mode?.k !== 'place' ? [] : [drafted
    ? tip('deploy-place', '[data-coach="done"]', 'Place the unit', 'Push the stick or tap again to move it, then Confirm. The sides take turns, one unit at a time.')
    : tip('deploy', '.unit-strip', 'Set up your army', 'The outlined unit is in your hand: tap inside your lit zone to set it down, or take another one.')];
  if (s.active !== me || s.window) return [];
  const own = s.units.filter((u) => u.owner === me && u.status === 'board');
  const command = tip('command', END, 'Command phase', 'You gained 1 Command point to spend on Stratagems. What your army can decide now is listed above the button.');
  switch (s.phase) {
    case 'command': return s.round >= 2 ? [tip('score', '.score-pill', 'The score', 'Victory points of both sides. Tap it for your mission: what scores, and when.'), command] : [command];
    case 'movement': {
      if (mode?.k === 'move') return [tip('move-drag', '[data-coach="joy"]', 'Move it', 'Push the stick, or tap the map where it should go. Advance goes further, but then it cannot charge, and only Assault weapons can shoot.')];
      const move = tip('move', '.unit-strip', 'Your turn: move', 'Tap a unit here or on the map. Head for the objectives, the circles: holding them scores.');
      return own.some((u) => u.move) ? [tip('move-end', END, 'Done moving?', 'Units you leave stay where they are.'), move] : [move];
    }
    case 'shooting': {
      if (mode?.k === 'shoot') return [mode.target
        ? tip('shoot-fire', FIRE, 'Fire', 'The best target is picked for you, with what it would lose on average. Tap another enemy to change it.')
        : tip('shoot-target', '.board-wrap', 'Pick a target', 'Tap an outlined enemy. Range, line of sight and cover are worked out for you.')];
      const shoot = tip('shoot', '.unit-strip', 'Shooting phase', 'Pick a unit to shoot with. Only those with an enemy in reach are listed.');
      return own.some((u) => u.shotTurn === s.turn || u.selectedToShoot) ? [tip('shoot-end', END, 'Done shooting?', 'End the phase once every unit that can has fired.'), shoot] : [shoot];
    }
    case 'charge': return [mode?.k === 'charge'
      ? tip('charge-move', '.board-wrap', 'Charge', 'Tap an outlined enemy in reach: your unit moves into it and fights first.')
      : tip('charge', END, 'Charge phase', 'A unit within 12" of an enemy can charge: roll 2D6, and if that is enough inches it gets there.')];
    case 'fight': return [tip('fight', '.unit-strip', 'Fight phase', 'Units in combat pile in, strike and consolidate. Those that charged fight first, then the sides take turns.')];
  }
  return [];
}

export function Coach({ tip, onSeen, onOff }: { tip: Tip; onSeen: (id: string) => void; onOff: () => void }) {
  // a tip that gave way to the next one was seen, if it was up long enough to read
  const seen = useRef(onSeen);
  seen.current = onSeen;
  useEffect(() => {
    const t0 = Date.now();
    return () => { if (Date.now() - t0 > 1500) seen.current(tip.id); };
  }, [tip.id]);
  // using the control is having learned it
  useEffect(() => {
    const used = (e: MouseEvent) => { if ((e.target as Element).closest?.(tip.at) && !(e.target as Element).closest('.coach')) seen.current(tip.id); };
    document.addEventListener('click', used);
    return () => document.removeEventListener('click', used);
  }, [tip.id, tip.at]);
  // no dependencies: the control may be drawn again at any render
  useEffect(() => {
    const el = document.querySelector(tip.at);
    el?.setAttribute('data-lit', '');
    return () => el?.removeAttribute('data-lit');
  });
  return (
    <div className="coach" role="note" aria-label="Tip">
      <p><b>{tip.title}.</b> {tip.text}</p>
      <div className="chip-picks">
        <button type="button" className="chip-pick" onClick={() => onSeen(tip.id)}>Got it</button>
        <button type="button" className="chip-pick plain" onClick={onOff}>No more tips</button>
      </div>
    </div>
  );
}
