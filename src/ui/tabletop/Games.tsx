// The Tabletop's first page: the game in progress, a new one, and the finished ones.
import { useState } from 'react';
import { dispositionById } from '../../engine/config';
import { factionName, type FactionIndex } from '../data';
import { History, LiveCard } from '../GameRows';
import { Icon } from '../Icon';
import { PageHead, Row, useSure } from '../kit';
import { SIDES, isStarted, loadMatch, nameOf, newMatch, saveMatch, tally } from './model';

const both = (a?: string, b?: string) => [a, b].filter(Boolean).join(' vs ');

export function TabletopGames({ index, onOpen }: { index: FactionIndex | null; onOpen: () => void }) {
  const [m, setM] = useState(loadMatch);
  const live = m && isStarted(m) && !m.saved ? m : null;
  // a setup that was left half way goes on where it was
  const start = () => { if (!m || isStarted(m)) saveMatch(newMatch()); onOpen(); };
  const [sure, askStart] = useSure(start);
  return (
    <div className="app">
      <main className="screen">
        <PageHead title="Tabletop" />
        {live && (
          <LiveCard title="Game in progress" sub={both(nameOf(live, 0), nameOf(live, 1))} side={<b>{SIDES.map((p) => tally(live, p).total).join(' : ')}</b>} ids={live.players.map((p) => p.faction)}
            drop="Delete" onDrop={() => { saveMatch(null); setM(null); }} onGo={onOpen} />
        )}
        <div className="list">
          <Row tone={sure ? 'bad' : 'act'} lead={<Icon name="plus" size={22} />} title={sure ? 'Tap again: the game in progress is deleted' : 'New game'} onClick={live ? askStart : start} />
        </div>
        <History mode="tabletop" index={index} none="No games yet. Keep the score of a game on a real table here: mission, map, Command points and Victory points, turn by turn."
          onOpen={(log) => (log.id === m?.id ? onOpen : undefined)}
          sub={(log, a, b) => (
            <>
              {both(a?.faction && factionName(index, a.faction), b?.faction && factionName(index, b.faction))}<br />
              {a?.disposition && b?.disposition && <>{both(dispositionById(a.disposition)?.name, dispositionById(b.disposition)?.name)}<br /></>}
              {new Date(log.timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
            </>
          )} />
      </main>
    </div>
  );
}
