import { Component, useEffect, useState, type ReactNode } from 'react';
import { Settings } from './Settings';
import { newUid, syncList } from '../engine/army';
import type { GameState } from '../engine/types';
import { ArmyBuilder } from './builder/ArmyBuilder';
import { BattleSetup } from './BattleSetup';
import { loadFaction, loadIndex, type FactionIndex } from './data';
import { GameScreen } from './GameScreen';
import { DamageLab } from './lab/DamageLab';
import { Home } from './Home';
import { PageHead } from './kit';
import { loadArmies, saveArmies, withAutoRules, type Army } from './library';
import { clearSaved, loadSaved } from './store';
import { decompressReplayTimeline } from '../services/replay';
import type { BattleRecord } from '../services/storage';
import { TabletopGame } from './tabletop/Game';
import { TabletopGames } from './tabletop/Games';
import { TokenSprites } from './Tokens';
import { TabBar, type Tab } from './TabBar';
import { BattlesScreen } from './BattlesScreen';
import { pullRight } from './swipeClose';
import { installModalKeys } from './modalKeys';

type Screen =
  | { kind: 'home' }
  | { kind: 'build'; id: string; fresh?: boolean }
  | { kind: 'battle'; from?: 'home' }
  | { kind: 'game'; state: GameState; replay?: { states: GameState[]; index: number } }
  | { kind: 'tabletop'; game?: boolean }
  | { kind: 'lab' }
  | { kind: 'settings' }
  | { kind: 'battles' };

/** Keeps a rendering bug from taking the whole app down; the game itself is already saved. */
class Guard extends Component<{ children: ReactNode; onReset: () => void }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? e.message : String(e) }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="screen">
        <PageHead title="This screen could not be shown" />
        <p className="hint">Your armies and your battle are saved. The battle goes on from the Battles page.</p>
        <p className="note">{this.state.error}</p>
        <div className="acts"><button type="button" className="main-btn" onClick={() => { this.setState({ error: null }); this.props.onReset(); }}>Back to home</button></div>
      </main>
    );
  }
}

export default function App() {
  const [screen, setScreen] = useState<Screen>({ kind: 'home' });
  const [armies, setArmies] = useState<Army[]>(loadArmies);
  const [index, setIndex] = useState<FactionIndex | null>(null);
  const [saved, setSaved] = useState<GameState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);

  useEffect(() => { loadIndex().then(setIndex).catch(() => setErr('Could not load the faction list. Reload the page to try again.')); setSaved(loadSaved()); }, []);
  useEffect(() => saveArmies(armies), [armies]);
  useEffect(() => installModalKeys(), []);
  // a points update (Munitorum Field Manual) reaches the saved armies too: each one is repriced from its faction's data
  useEffect(() => {
    let live = true;
    const ids = [...new Set(armies.map((a) => a.factionId))];
    Promise.all(ids.map((id) => loadFaction(id).then((f) => [id, f] as const).catch(() => null))).then((rows) => {
      if (!live) return;
      const byId = new Map(rows.filter((r): r is NonNullable<typeof r> => !!r));
      setArmies((xs) => {
        let changed = false;
        const next = xs.map((a) => { const f = byId.get(a.factionId); if (!f) return a; const s = syncList(a, f); if (s !== a) changed = true; return s === a ? a : { ...a, ...s }; });
        return changed ? next : xs;
      });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = (a: Army) => setArmies((xs) => xs.map((x) => (x.id === a.id ? { ...a, updatedAt: Date.now() } : x)));
  const goHome = () => { setSaved(loadSaved()); setScreen({ kind: 'home' }); };
  const wrap = (node: ReactNode) => <div className="app-frame"><TokenSprites /><Guard onReset={goHome}>{node}</Guard></div>;
  // the five top-level places, on the tab bar
  const openLogs = () => { setSaved(loadSaved()); setScreen({ kind: 'battles' }); };
  const go = (t: Tab) => (t === 'armies' ? goHome() : t === 'battles' ? openLogs() : setScreen({ kind: t }));
  /** `page`: opened from that place. It slides in over it and is pulled off again to go back (swipeClose.ts). */
  const tabbed = (on: Tab, node: ReactNode, page?: ReactNode) => wrap(<><div key="place" className="tabbed" inert={!!page}>{node}<TabBar on={on} go={go} /></div>{page && <div ref={pullRight} className="sub-page">{page}</div>}</>);
  const replay = async (log: BattleRecord) => {
    try {
      const states = await decompressReplayTimeline(log.replayState!.timeline!);
      if (!states.length) throw new Error('nothing was recorded');
      setReplayError(null);
      setScreen({ kind: 'game', state: withAutoRules(states[0]), replay: { states: states.map(withAutoRules), index: 0 } });
    } catch (e) {
      setReplayError(`This replay could not be opened: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const live = saved && saved.phase !== 'gameover' ? saved : null;
  if (screen.kind === 'game') return wrap(<div key="battle" className="app game-app"><GameScreen
    key={screen.replay ? 'replay' : 'live'}
    initial={screen.state}
    replay={!!screen.replay}
    replayIndex={screen.replay?.index}
    replayCount={screen.replay?.states.length}
    replayStates={screen.replay?.states}
    onReplaySeek={screen.replay ? (index) => setScreen((current) => current.kind === 'game' && current.replay
      ? { ...current, state: current.replay.states[index], replay: { ...current.replay, index } }
      : current) : undefined}
    onWatchReplay={(frames) => setScreen({ kind: 'game', state: withAutoRules(frames[0]), replay: { states: frames.map(withAutoRules), index: 0 } })}
    onExit={openLogs}
  /></div>);
  if (screen.kind === 'tabletop') {
    return tabbed('tabletop', <TabletopGames key={String(screen.game)} index={index} onOpen={() => setScreen({ kind: 'tabletop', game: true })} />,
      screen.game && <TabletopGame index={index} onBack={() => setScreen({ kind: 'tabletop' })} />);
  }
  if (screen.kind === 'lab') return tabbed('lab', <DamageLab armies={armies} index={index} />);
  const built = screen.kind === 'build' && armies.find((x) => x.id === screen.id), fresh = screen.kind === 'build' && screen.fresh;
  const builder = built && (
    <div className="app builder">
      <ArmyBuilder list={built} index={index} fresh={fresh} onChange={(l) => update({ ...l, id: built.id })}
        onDelete={() => { setArmies((xs) => xs.filter((x) => x.id !== built.id)); goHome(); }}
        onDone={() => {
          // backing out of "New army" before picking anything leaves no empty army behind
          if (fresh && built.name === 'New army' && !built.units.length && !built.detachments.length) setArmies((xs) => xs.filter((x) => x.id !== built.id));
          goHome();
        }} />
    </div>
  );
  const setup = screen.kind === 'battle' && <BattleSetup armies={armies} index={index} ends={!!live} onBack={screen.from ? goHome : openLogs} onUpdateArmy={update} onStart={(s) => setScreen({ kind: 'game', state: s })} />;
  if (screen.kind === 'settings') return tabbed('settings', <Settings />);
  if (screen.kind === 'battles' || (screen.kind === 'battle' && !screen.from)) {
    return tabbed('battles', <BattlesScreen live={live} index={index} replayError={replayError} onReplay={replay} onNew={() => setScreen({ kind: 'battle' })} onAbandon={() => { clearSaved(); setSaved(null); }} onContinue={() => { if (saved) setScreen({ kind: 'game', state: withAutoRules(saved) }); }} />, setup);
  }
  return tabbed('armies',
    <>
      <Home
        armies={[...armies].sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0))}
        index={index}
        onOpen={(id) => setScreen({ kind: 'build', id })}
        onDuplicate={(id) => setArmies((xs) => { const a = xs.find((x) => x.id === id); return a ? [...xs, { ...structuredClone(a), id: newUid('a'), name: `${a.name || 'Army'} (copy)`, updatedAt: Date.now() }] : xs; })}
        onNew={() => {
          const id = newUid('a');
          setArmies((xs) => [...xs, { id, name: 'New army', factionId: 'SM', battleSize: 'strike-force', detachments: [], units: [], updatedAt: Date.now() }]);
          setScreen({ kind: 'build', id, fresh: true });
        }}
        onPlay={() => setScreen({ kind: 'battle', from: 'home' })}
        onDelete={(id) => setArmies((xs) => xs.filter((x) => x.id !== id))}
      />
      {err && <div className="toast" role="alert">{err}</div>}
    </>,
    builder || setup,
  );
}
