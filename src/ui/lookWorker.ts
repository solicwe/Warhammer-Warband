// The bot thinks off the main thread, so the board keeps animating and the screen never freezes:
//  - look: plays the bot's turn a few ways on copies of the game (src/ai/botLook.ts) and answers with the style;
//  - step: plays the bot's next step (one unit moves / shoots / charges …) and answers with the new game state.
import { applyStyle, lookAhead, lookBudget, setLookahead, type Intent } from '../ai/botLook';
import { botAct, botStep } from '../ai/bot';
import { runStep } from '../engine/state';
import type { GameState, PlayerId, StepAnswer } from '../engine/types';

type Msg =
  | { kind?: 'look'; state: GameState; p: PlayerId; id: number; budget?: number }
  | { kind: 'step'; state: GameState; who: PlayerId | null; id: number; style?: { p: PlayerId; name: string }; given: StepAnswer[] };

// the lookahead runs only when asked (a look message); a step never starts one by itself
setLookahead(false);

self.onmessage = (e: MessageEvent<Msg>) => {
  const m = e.data;
  if (m.kind === 'step') {
    try {
      const r = runStep(m.state, (g) => {
        // the turn's style (picked by a look) is this worker's bot weights for that side
        if (m.style) applyStyle(g, m.style.p, m.style.name);
        if (m.who === null) botAct(g); else botStep(g, m.who);
      }, m.given);
      self.postMessage({ id: m.id, ...('ask' in r ? r : { state: r.next }) });
    } catch (err) { self.postMessage({ id: m.id, error: err instanceof Error ? err.message : String(err) }); }
    return;
  }
  const g = m.state;
  let res: { name: string; values: Record<string, number>; intents: Intent[] } = { name: 'steady', values: {}, intents: [] };
  setLookahead(true);
  // each way of playing the turn is reported as soon as it has been played out, so the screen can show the thinking
  const progress = (name: string, value: number, done: number, total: number) => self.postMessage({ id: m.id, progress: { name, value, done, total } });
  const budget = Math.min(m.budget ?? lookBudget(g, m.p), 1500);
  try { res = lookAhead(g, m.p, budget, progress); } catch { /* a failed look plays the turn as it is */ }
  setLookahead(false);
  self.postMessage({ id: m.id, name: res.name, values: res.values, intents: res.intents });
};
