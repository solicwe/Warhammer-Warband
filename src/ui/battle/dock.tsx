// The one panel of the battle screen: a sheet with what can be done now, over a bar with the tools and one main button.
// A phase panel returns a `Dock` and never draws its own main button, so the next thing to press is always in one place.
import { useState, type ReactNode } from 'react';
import { Coach } from '../Coach';
import { Icon } from '../icons/Icon';
import { ArmySide } from './armyRules';
import { DockSlot, MainButton, type MainAction } from './MainButton';
import { pName } from './shared';
import type { Battle } from './useBattle';
import { panel } from './panels/panel';

export interface Dock {
  /** controls over the map: the stick on the left, the dial on the right */
  float?: ReactNode;
  body?: ReactNode;
  main?: MainAction;
  /** the way back out of what is being done; it takes the place of the tools that make no sense meanwhile */
  back?: { label: string; onClick: () => void };
  /** a list of decisions may take more of the screen than a strip of units */
  tall?: boolean;
}

export function DockBar({ g, main, back, slot }: { g: Battle; slot?: (el: HTMLElement | null) => void } & Pick<Dock, 'main' | 'back'>) {
  const { s, me, undo, canUndo, setMode, flash, openStrats, setCardSide, setShowCards, setShowMenu, stratRows } = g;
  const cards = s.players[me].secActive.length, now = stratRows.filter((r) => !r.why && !r.asks).length;
  return (
    <div className="foot-bar dock-bar">
      {back && <button type="button" className="second-btn" onClick={back.onClick}>{back.label}</button>}
      <div className="dock-tools">
        <button type="button" className="tool-btn" onClick={() => openStrats()} aria-label={`Stratagems, ${s.players[me].cp} Command points${now ? `, ${now} you can use now` : ''}`}>
          <Icon name="points" size={22} />{now > 0 && <i aria-hidden="true" />}<span>{s.players[me].cp} CP</span>
        </button>
        {!back && <>
          <button type="button" className="tool-btn" onClick={() => { setCardSide(null); setShowCards(true); }} aria-label={`Mission cards${cards ? `, ${cards} Secondary` : ''}`}>
            <Icon name="cards" size={22} /><span>Mission</span>
          </button>
          <button type="button" className="tool-btn" disabled={!canUndo} onClick={() => { undo(); setMode(null); flash('Undone one step'); }} aria-label="Undo action">
            <Icon name="undo" size={22} /><span>Undo</span>
          </button>
          <button type="button" className="tool-btn" onClick={() => setShowMenu(true)} aria-label="More: menu, Idle, settings">
            <Icon name="more" size={22} /><span>More</span>
          </button>
        </>}
      </div>
      {main ? <MainButton {...main} /> : <div className="dock-slot" ref={slot} />}
    </div>
  );
}

export function BattleDock({ g }: { g: Battle }) {
  const { s, bots, actor, actingBot, reporting, rolling, drawerMin, setDrawerMin, mode, tip, setCoach } = g;
  const { float, body, main, back, tall } = panel(g);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // two people on one phone: say whose hands it belongs in
  const pass = bots.length === 0 && s.phase !== 'deploy' && s.phase !== 'gameover' && !s.window;
  const folds = !mode && !!body && !back;
  return (
    <DockSlot value={slot}>
      <div className={`dock-sheet ${(reporting || rolling) && actingBot === null ? 'tucked' : ''} ${folds && drawerMin ? 'mini' : ''}`}>
        {s.phase !== 'deploy' && !g.showCards && <ArmySide s={s} first={g.me} />}
        {float && <div className="dock-float">{float}</div>}
        {(body || pass || tip) && (
          <div className={`panel ${tall ? 'tall' : ''}`}>
            {folds && (
              <button type="button" className="drawer-handle" aria-label={drawerMin ? 'Show the panel' : 'Fold the panel down'} aria-expanded={!drawerMin} onClick={() => setDrawerMin((v) => !v)}>
                <span className="drawer-grip" aria-hidden="true" />
              </button>
            )}
            {tip && <Coach key={tip.id} tip={tip} onSeen={(id) => setCoach((c) => ({ ...c, seen: [...new Set([...c.seen, id])] }))} onOff={() => setCoach((c) => ({ ...c, off: true }))} />}
            {pass && <div className="label"><span className={`side-dot s${actor}`} aria-hidden="true" /> {pName(s, actor)} to act</div>}
            {body}
          </div>
        )}
      </div>
      <DockBar g={g} main={main} back={back} slot={setSlot} />
    </DockSlot>
  );
}
