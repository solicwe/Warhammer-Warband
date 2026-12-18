// Tabletop companion: the score sheet for a game on a real table. Setup in five short pages (players, mission, map,
// secondaries, roll-offs), then one page per turn with both players' Command points, Primary rows and Secondary cards.
// The match is saved after every change (tabletop/model.ts), so leaving and coming back finds it where it was.
import { useEffect, useMemo, useState } from 'react';
import { LAYOUTS, MISSIONS, RULES, deploymentName, dispositionById, mapsPerDeployment, primaryFor, secondaryById, type LayoutDef } from '../engine/config';
import { deleteBattleLog, loadBattleLogs, saveBattleLog, type BattleRecord } from '../services/storage';
import { type FactionIndex } from './data';
import { Emblem } from './ArmyBuilder';
import { Icon } from './Icon';
import { ChoiceRow, Group, Segmented, Sheet, Stepper } from './rows';
import { LayoutPreview } from './LayoutPreview';
import { ZoomBox } from './ZoomBox';
import { Die } from './RollOverlay';
import { play } from './sfx';
import { useSwipeRows } from './useSwipeRows';
import type { Army } from './library';
import {
  END_OF_BATTLE, addEntry, adjustCp, cardTotal, cpOf, discardCard, drawCard, dropCard, loadMatch, newMatch, isStarted, nextStep, patchPlayer, pickCard,
  prevStep, showPlayer, turnPlayer, primaryRows, removeEntry, removeLast, saveMatch, secondaryOpts, startBattle, tally, winner, SECONDARY_SCORING,
  type Match, type PlayerIdx, type PrimaryRow, type SecMode, type Stage,
} from './tabletop/model';

interface Props {
  armies: Army[];
  index: FactionIndex | null;
  onBack: () => void;
  /** the tab opens on the history; tests open the match directly */
  startIn?: 'history' | 'match';
}

const DEFAULT_FACTIONS = [
  ['SM', 'Space Marines'], ['TYR', 'Tyranids'], ['ORK', 'Orks'], ['NEC', 'Necrons'], ['CSM', 'Chaos Space Marines'], ['AE', 'Aeldari'],
  ['AM', 'Astra Militarum'], ['TAU', "T'au Empire"], ['DG', 'Death Guard'], ['AS', 'Adepta Sororitas'], ['AC', 'Adeptus Custodes'],
  ['GK', 'Grey Knights'], ['LoV', 'Leagues of Votann'], ['DRU', 'Drukhari'], ['TS', 'Thousand Sons'], ['WE', 'World Eaters'],
  ['QI', 'Imperial Knights'], ['QT', 'Chaos Knights'],
].map(([id, name]) => ({ id, name }));

const SETUP: Stage[] = ['players', 'mission', 'map', 'secondaries', 'rolloffs'];
const SETUP_TITLE: Record<string, string> = { players: 'Players', mission: 'Mission', map: 'Deployment Map', secondaries: 'Your Secondaries', rolloffs: 'Roll Offs' };
const TIMING_LABEL = { turn: 'End of your turn', command: 'Your Command phase', end: 'End of battle' } as const;
const other = (p: PlayerIdx): PlayerIdx => (p === 0 ? 1 : 0);

export function TabletopScreen({ index, onBack, startIn = 'history' }: Props) {
  const [m, setM] = useState<Match>(() => loadMatch() ?? newMatch());
  const [sheet, setSheet] = useState<null | 'summary' | 'menu' | { layout: LayoutDef }>(null);
  const [saved, setSaved] = useState(false);
  // the tab opens on the history of finished games; the + (or Continue) goes into the match
  const [view, setView] = useState<'history' | 'match'>(startIn);
  const [measure, setMeasure] = useState(true);

  useEffect(() => { saveMatch(m); }, [m]);
  const set = (f: (x: Match) => Match) => setM((x) => f(x));

  // only real armies, as the army builder's list: not Unbound Adversaries (no units) or Adeptus Titanicus (allies only)
  const factions = useMemo(() => (index?.factions?.length ? index.factions.filter((f) => f.datasheets > 0 && f.detachments > 0).map((f) => ({ id: f.id, name: f.name, group: f.group })) : DEFAULT_FACTIONS), [index]);
  const t0 = tally(m, 0), t1 = tally(m, 1);
  const names = [m.players[0].name || 'Player 1', m.players[1].name || 'Player 2'];

  const layouts = useMemo(() => {
    const order = MISSIONS.deploymentCards.map((d) => d.id);
    return [...mapsPerDeployment(m.players[0].disposition, m.players[1].disposition)].sort((a, b) => order.indexOf(a.deployment) - order.indexOf(b.deployment));
  }, [m.players[0].disposition, m.players[1].disposition]);
  useEffect(() => {
    if (m.stage === 'round' || m.stage === 'result') return;
    if (layouts.length && !layouts.some((l) => l.id === m.layoutId)) setM((x) => ({ ...x, layoutId: layouts[0].id }));
  }, [layouts, m.layoutId, m.stage]);
  const layout = LAYOUTS.find((l) => l.id === m.layoutId) ?? layouts[0];

  const setupIdx = SETUP.indexOf(m.stage);
  const inSetup = setupIdx >= 0;

  const goStage = (s: Stage) => set((x) => ({ ...x, stage: s }));
  const next = () => {
    play('tick');
    if (inSetup) { if (m.stage === 'rolloffs') set((x) => (isStarted(x) ? { ...x, stage: x.round >= END_OF_BATTLE ? 'result' : 'round' } : startBattle(x))); else goStage(SETUP[setupIdx + 1]); }
    else set(nextStep);
  };
  const back = () => {
    play('tick');
    if (inSetup) { if (setupIdx > 0) goStage(SETUP[setupIdx - 1]); else onBack(); }
    else if (m.stage === 'round' && m.round === 1 && m.turn === 0) goStage('rolloffs');
    else set(prevStep);
  };

  const canNext = m.stage === 'rolloffs' ? m.attacker !== null && m.first !== null
    : m.stage === 'secondaries' ? m.players.every((p) => p.mode === 'tactical' || p.fixed[0] !== p.fixed[1])
      : true;

  const title = inSetup ? SETUP_TITLE[m.stage] : m.stage === 'result' ? 'Result' : `Round ${m.round} of 5`;
  const who = (t: 0 | 1) => names[(m.first ?? 0) === (t === 0 ? 0 : 1) ? 0 : 1];
  const turnName = (r: number, t: 0 | 1) => `${who(t)}, round ${r}`;
  const navNext = inSetup ? (m.stage === 'rolloffs' ? (isStarted(m) ? 'Back to the battle' : 'Start round 1') : SETUP_TITLE[SETUP[setupIdx + 1]])
    : m.stage === 'result' ? '' : m.turn === 0 ? `${who(1)}'s turn` : m.round >= 5 ? 'Result' : `Round ${m.round + 1}`;
  const navBack = inSetup ? (setupIdx > 0 ? SETUP_TITLE[SETUP[setupIdx - 1]] : 'Home')
    : m.stage === 'result' ? turnName(5, 1) : m.turn === 1 ? `${who(0)}'s turn` : m.round > 1 ? turnName(m.round - 1, 1) : 'Roll Offs';

  const finish = () => {
    const l = layout;
    const a = t0.total, b = t1.total;
    saveBattleLog({
      id: m.id, timestamp: Date.now(), mode: 'tabletop',
      title: `Tabletop match${l ? ` (layout ${l.number})` : ''}`,
      layoutName: l ? `Layout ${l.number} (${deploymentName(l.deployment)})` : 'Standard layout',
      players: [
        { name: names[0], faction: m.players[0].faction, disposition: m.players[0].disposition, score: a, cp: cpOf(m, 0), isWinner: a > b },
        { name: names[1], faction: m.players[1].faction, disposition: m.players[1].disposition, score: b, cp: cpOf(m, 1), isWinner: b > a },
      ],
      turn: Math.min(5, m.round), maxTurns: 5,
      summary: `Final VP: ${a} - ${b} (Primary ${t0.primary}-${t1.primary}, Secondary ${t0.secondary}-${t1.secondary})`,
    });
    set((x) => ({ ...x, saved: true }));
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  const newGame = () => {
    if (!window.confirm('Start a new match? The current one is deleted.')) return;
    setM(newMatch());
    setSheet(null);
  };

  if (view === 'history') {
    const inProgress = isStarted(m) && !(m.stage === 'result' && m.saved);
    return (
      <TabletopHistory index={index} inProgress={inProgress ? `${names[0]} vs ${names[1]}, ${t0.total}-${t1.total}` : null}
        onOpen={() => setView('match')}
        onNew={() => { if (inProgress && !window.confirm('Start a new match? The current one is deleted.')) return; if (inProgress || m.saved) setM(newMatch()); setView('match'); }} />
    );
  }

  return (
    <div className="app tt2 tt">
      <header className="tt2-bar">
        <button className="icon-btn" onClick={() => setView('history')} aria-label="Close (the match is kept)"><Icon name="close" size={20} /></button>
        <div className="tt2-bar-title">{t0.total}-{t1.total} {names[0]} vs {names[1]}</div>
        <button className="icon-btn" onClick={() => setSheet('summary')} aria-label="Score summary"><Icon name="stealth" size={20} /></button>
        <button className="icon-btn" onClick={() => setSheet('menu')} aria-label="Menu"><Icon name="more" size={20} /></button>
      </header>

      <main className="tt2-main">
        <h1 className={`tt2-h1 ${m.stage === 'round' ? 'small' : ''}`}>{title}</h1>
        {m.stage === 'players' && <PlayersPage m={m} set={set} factions={factions} />}
        {m.stage === 'mission' && <MissionPage m={m} set={set} />}
        {m.stage === 'map' && <MapPage m={m} set={set} layouts={layouts} onInspect={(l) => setSheet({ layout: l })} layout={layout} />}
        {m.stage === 'secondaries' && <SecondariesPage m={m} set={set} names={names} />}
        {m.stage === 'rolloffs' && <RollOffsPage m={m} set={set} names={names} layout={layout} />}
        {m.stage === 'round' && <RoundPage m={m} set={set} names={names} />}
        {m.stage === 'result' && <ResultPage m={m} set={set} names={names} onSave={finish} saved={saved} onNew={newGame} />}
      </main>

      {!canNext && <div className="tt2-nav-hint" role="status">{m.stage === 'rolloffs' ? 'Choose who is the Attacker and who goes first to start.' : 'Each Fixed player needs two different Secondary missions.'}</div>}
      <footer className="tt2-nav">
        <button className="tt2-nav-back" onClick={back}><Icon name="back" size={18} /> {navBack}</button>
        {m.stage !== 'result' && (
          <button className="tt2-fab" onClick={next} disabled={!canNext} aria-label={navNext}>
            <span>{navNext}</span><Icon name="next" size={22} />
          </button>
        )}
      </footer>

      {sheet === 'summary' && <Summary m={m} set={set} names={names} onClose={() => setSheet(null)} />}
      {sheet === 'menu' && (
        <Sheet title="Menu" onClose={() => setSheet(null)}>
          <button className="tt2-row" onClick={() => { setSheet(null); setM((x) => ({ ...x, stage: 'result', round: END_OF_BATTLE, turn: 0 })); }}><Icon name="trophy" size={20} /> End of battle and result</button>
          <button className="tt2-row" onClick={() => { finish(); setSheet(null); }}><Icon name="save" size={20} /> Save to history</button>
          <button className="tt2-row bad" onClick={newGame}><Icon name="delete" size={20} /> New match</button>
          <p className="tt2-note">The match is saved on this phone after every change. Close the page and open Tabletop Companion again to carry on.</p>
        </Sheet>
      )}
      {sheet && typeof sheet === 'object' && 'layout' in sheet && (
        <Sheet title={`Layout ${sheet.layout.number}, ${deploymentName(sheet.layout.deployment)}`} onClose={() => setSheet(null)}>
          <ZoomBox><LayoutPreview layout={sheet.layout} width={Math.min(380, window.innerWidth - 56)} showMeasurements={measure} /></ZoomBox>
          <label className="tt2-check"><input type="checkbox" checked={measure} onChange={(e) => setMeasure(e.target.checked)} /> Show distances from the table edge</label>
          <button className="tt2-pill solid" onClick={() => { set((x) => ({ ...x, layoutId: (sheet as { layout: LayoutDef }).layout.id })); setSheet(null); }}>Use this layout</button>
        </Sheet>
      )}
    </div>
  );
}

// ---------- small parts ----------




// ---------- setup pages ----------

type SetFn = (f: (x: Match) => Match) => void;

/** A row with a tick or a round dot on the right: the same look as the scoring rows of the round page. */

function PlayersPage({ m, set, factions }: { m: Match; set: SetFn; factions: { id: string; name: string; group?: string }[] }) {
  const [picking, setPicking] = useState<PlayerIdx | null>(null);
  const nameOf = (id: string) => factions.find((f) => f.id === id)?.name ?? id;
  return (
    <>
      {([0, 1] as PlayerIdx[]).map((p) => (
        <Group key={p} label={p === 0 ? 'Player 1' : 'Player 2'}>
          <label className="tt2-field"><span>Name</span>
            <input value={m.players[p].name} onChange={(e) => set((x) => patchPlayer(x, p, { name: e.target.value }))} placeholder={`Player ${p + 1}`} maxLength={24} />
          </label>
          {/* each army by its emblem, as the army builder picks one (owner, 7 Dec 2026) */}
          <button type="button" className="tt2-field tt2-fpick" onClick={() => setPicking(p)}>
            <span>Faction</span>
            <span className="tt2-fpick-val"><Emblem factionId={m.players[p].faction} /><b>{nameOf(m.players[p].faction)}</b><Icon name="next" size={18} /></span>
          </button>
          <ChoiceRow kind="box" title="Army is Battle Ready" sub={`${RULES.battleReadyVp}VP`} on={m.players[p].battleReady} onClick={() => set((x) => patchPlayer(x, p, { battleReady: !x.players[p].battleReady }))} />
        </Group>
      ))}
      {picking !== null && (
        <Sheet title={`Faction: ${m.players[picking].name || `Player ${picking + 1}`}`} onClose={() => setPicking(null)}>
          {['Imperium', 'Chaos', 'Xenos', 'Other'].map((g) => {
            const fs = factions.filter((f) => (f.group ?? 'Other') === g);
            return fs.length ? (
              <div key={g} className="ab-fgroup">
                <div className="ab-fgroup-title">{g}</div>
                <div className="ab-fgrid">
                  {fs.map((f) => (
                    <button key={f.id} type="button" className={`ab-fcard ${m.players[picking].faction === f.id ? 'on' : ''}`}
                      onClick={() => { set((x) => patchPlayer(x, picking, { faction: f.id })); setPicking(null); }}>
                      <Emblem factionId={f.id} /><span className="ab-fname">{f.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null;
          })}
        </Sheet>
      )}
    </>
  );
}

function MissionPage({ m, set }: { m: Match; set: SetFn }) {
  return (
    <>
      {([0, 1] as PlayerIdx[]).map((p) => {
        const pm = primaryFor(m.players[p].disposition, m.players[other(p)].disposition);
        return (
          <Group key={p} label={`${m.players[p].name || `Player ${p + 1}`}: Force Disposition`} right={pm?.name}>
            {MISSIONS.forceDispositions.map((d) => (
              <ChoiceRow key={d.id} title={d.name} on={m.players[p].disposition === d.id} onClick={() => set((x) => patchPlayer(x, p, { disposition: d.id }))} />
            ))}
          </Group>
        );
      })}
      <p className="tt2-note">The pairing decides each Primary Mission and the official maps.</p>
    </>
  );
}

function MapPage({ m, set, layouts, layout, onInspect }: { m: Match; set: SetFn; layouts: LayoutDef[]; layout?: LayoutDef; onInspect: (l: LayoutDef) => void }) {
  return (
    <>
      <Group label="Deployment map" right={`${dispositionById(m.players[0].disposition).name} vs ${dispositionById(m.players[1].disposition).name}`}>
        {layouts.map((l) => (
          <ChoiceRow key={l.id} title={deploymentName(l.deployment)} sub={`Layout ${l.number}, Attacker ${l.attackerEdge}, Defender ${l.defenderEdge}`}
            on={layout?.id === l.id} onClick={() => set((x) => ({ ...x, layoutId: l.id }))}
            extra={<button className="tt2-link" onClick={() => onInspect(l)}>Inspect</button>} />
        ))}
      </Group>
      {layout && <div className="tt2-map" onClick={() => onInspect(layout)}><LayoutPreview layout={layout} width={Math.min(360, window.innerWidth - 40)} /></div>}
    </>
  );
}

function SecondariesPage({ m, set, names }: { m: Match; set: SetFn; names: string[] }) {
  const fixedCards = MISSIONS.secondaries.filter((c) => c.fixed);
  return (
    <>
      {([0, 1] as PlayerIdx[]).map((p) => {
        const pl = m.players[p];
        return (
          <Group key={p} label={names[p]}>
            <Segmented<SecMode> value={pl.mode} onChange={(v) => set((x) => patchPlayer(x, p, { mode: v }))} options={[{ v: 'tactical', label: 'Tactical Missions' }, { v: 'fixed', label: 'Fixed Missions' }]} />
            {pl.mode === 'tactical' ? (
              <p className="tt2-note">You draw your cards, discard them and count your Command points yourself in the rounds.</p>
            ) : (
              <>
                <p className="tt2-note">Choose two Fixed Missions. They stay face up all battle.</p>
                {fixedCards.map((c) => {
                  const on = pl.fixed.includes(c.id);
                  return <ChoiceRow key={c.id} kind="box" title={c.name} sub={c.when} on={on} onClick={() => { if (!on) set((x) => patchPlayer(x, p, { fixed: [pl.fixed[1], c.id] })); }} />;
                })}
                {pl.fixed[0] === pl.fixed[1] && <p className="tt2-warn">Pick two different missions.</p>}
              </>
            )}
          </Group>
        );
      })}
    </>
  );
}

function RollOffsPage({ m, set, names, layout }: { m: Match; set: SetFn; names: string[]; layout?: LayoutDef }) {
  const [dice, setDice] = useState<{ what: 'attacker' | 'first'; a: number; b: number } | null>(null);
  const roll = (what: 'attacker' | 'first') => {
    let a = 0, b = 0;
    while (a === b) { a = 1 + Math.floor(Math.random() * 6); b = 1 + Math.floor(Math.random() * 6); }
    const w: PlayerIdx = a > b ? 0 : 1;
    play('dice');
    setDice({ what, a, b });
    set((x) => ({ ...x, [what]: w }));
  };
  const opts = [{ v: 0 as PlayerIdx, label: names[0] }, { v: 1 as PlayerIdx, label: names[1] }];
  return (
    <>
      <Group label="Who is the Attacker?">
        <p className="tt2-note">The roll-off winner decides who is Attacker and Defender. The Defender picks a side and deploys first.</p>
        <Segmented value={m.attacker} options={opts} onChange={(v) => set((x) => ({ ...x, attacker: v }))} />
        <button className="tt2-pill" onClick={() => roll('attacker')}><Icon name="dice" size={18} /> Roll D6 for both</button>
        {dice?.what === 'attacker' && <Dice a={dice.a} b={dice.b} names={names} />}
      </Group>
      <Group label="Who goes first?">
        <p className="tt2-note">Whoever wins this roll-off takes the first turn.</p>
        <Segmented value={m.first} options={opts} onChange={(v) => set((x) => ({ ...x, first: v }))} />
        <button className="tt2-pill" onClick={() => roll('first')}><Icon name="dice" size={18} /> Roll D6 for both</button>
        {dice?.what === 'first' && <Dice a={dice.a} b={dice.b} names={names} />}
      </Group>
      {layout && <p className="tt2-note">Map: {deploymentName(layout.deployment)}, layout {layout.number}</p>}
    </>
  );
}

function Dice({ a, b, names }: { a: number; b: number; names: string[] }) {
  return (
    <div className="tt2-dice">
      <div><Die v={a} size={56} /><small>{names[0]}</small></div>
      <b>vs</b>
      <div><Die v={b} size={56} /><small>{names[1]}</small></div>
    </div>
  );
}

// ---------- the round page: compact rows, the way a phone score sheet reads ----------

function RoundPage({ m, set, names }: { m: Match; set: SetFn; names: string[] }) {
  // the tabs and the Next / Back buttons are one thing: the turn (owner, 7 Dec 2026)
  const shown = turnPlayer(m);
  return (
    <>
      <div className="tt2-tabs" role="tablist" onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const p: PlayerIdx = shown === 0 ? 1 : 0;
        set((x) => showPlayer(x, p));
        (e.currentTarget.children[p] as HTMLElement | undefined)?.focus();
      }}>
        {([0, 1] as PlayerIdx[]).map((p) => (
          <button key={p} role="tab" aria-selected={shown === p} tabIndex={shown === p ? 0 : -1} className={`s${p} ${shown === p ? 'on' : ''}`} onClick={() => set((x) => showPlayer(x, p))}>
            <span>{names[p]}</span><b>{tally(m, p).total} VP</b>
          </button>
        ))}
      </div>
      <PlayerBlock m={m} p={shown} set={set} name={names[shown]} active={false} round={m.round} />
    </>
  );
}


/** One thing that scores: a tick box for "once", or a count with up and down for "each". */
function ScoreRow({ title, sub, vp, count, repeat, onAdd, onRemove }: { title: string; sub?: string; vp: number; count: number; repeat?: boolean; onAdd: () => void; onRemove: () => void }) {
  return (
    <div className={`tt2-srow ${count ? 'on' : ''}`}>
      <div className="tt2-srow-text"><span>{title}</span><small>{vp}VP{sub ? ` | ${sub}` : ''}</small></div>
      {repeat ? (
        <div className="tt2-count">
          <button onClick={onRemove} disabled={!count} aria-label="One less"><Icon name="down" size={20} /></button>
          <b>{count}</b>
          <button onClick={onAdd} aria-label="One more"><Icon name="down" size={20} style={{ transform: 'rotate(180deg)' }} /></button>
        </div>
      ) : (
        <button className={`tt2-box ${count ? 'on' : ''}`} role="checkbox" aria-checked={count > 0} aria-label={title} onClick={count ? onRemove : onAdd}>
          {count ? <Icon name="check" size={20} /> : null}
        </button>
      )}
    </div>
  );
}

function PlayerBlock({ m, p, set, name, active, round }: { m: Match; p: PlayerIdx; set: SetFn; name: string; active: boolean; round: number }) {
  const t = tally(m, p);
  const rows = primaryRows(m, p, round);
  const cp = m.cp[p];
  const r = Math.min(round, 5);
  const ending = round >= END_OF_BATTLE;
  return (
    <section className={`tt2-player-block s${p} ${active ? 'active' : ''}`}>
      {ending && (
        <div className="tt2-player">
          <h2>{name}</h2>
          <div className="tt2-total"><b>{t.total}</b><small>VP</small></div>
        </div>
      )}

      {!ending && (
        <Group label="Command points">
          <div className="tt2-cp-row">
            <Stepper label="Gained" value={cp.gained[r - 1]} onChange={(d) => set((x) => adjustCp(x, p, 'gained', r, d))} />
            <Stepper label="Spent" value={cp.spent[r - 1]} onChange={(d) => set((x) => adjustCp(x, p, 'spent', r, d))} />
            <div className="tt2-cp-total"><b>{cpOf(m, p)}</b><span>cp</span></div>
          </div>
        </Group>
      )}

      <Group label={`Primary: ${t.primary}/${MISSIONS.vpCaps.primaryTotal}`} right={ending ? 'end of battle' : `this round ${t.primaryByRound[r - 1]}/${MISSIONS.vpCaps.primaryPerRound}`}>
        {rows.length === 0 && <p className="tt2-note">{ending ? 'Nothing scores at the end of the battle.' : 'Nothing scores this round.'}</p>}
        {rows.map((row) => <PrimaryRowView key={row.key} m={m} p={p} row={row} set={set} round={round} />)}
      </Group>

      {!ending && <SecondaryGroup m={m} p={p} set={set} />}
      {/* no red "over a limit" line: the totals already stop at the limits (owner, 7 Dec 2026) */}
    </section>
  );
}

const countOf = (m: Match, p: PlayerIdx, kind: 'primary' | 'secondary', key: string, opt: string, round: number) =>
  m.entries.filter((e) => e.p === p && e.kind === kind && e.key === key && e.opt === opt && e.round === round && e.turn === m.turn).length;

function PrimaryRowView({ m, p, row, set, round }: { m: Match; p: PlayerIdx; row: PrimaryRow; set: SetFn; round: number }) {
  const tiers = row.opts.length > 1 && !!row.opts[0].group;
  return (
    <>
      {tiers && <div className="tt2-srow-head">{row.text}</div>}
      {row.opts.map((o) => (
        <ScoreRow key={o.opt}
          title={tiers ? `${o.label} objectives` : o.opt === 'bonus' ? o.label : row.text}
          sub={TIMING_LABEL[row.timing]} vp={o.vp} repeat={o.repeat}
          count={countOf(m, p, 'primary', row.key, o.opt, round)}
          onAdd={() => { play('vp'); set((x) => addEntry(x, { p, kind: 'primary', key: row.key, opt: o.opt, group: o.group, label: row.opts.length > 1 ? `${row.text} (${o.label})` : o.label, vp: o.vp, repeat: o.repeat, round })); }}
          onRemove={() => set((x) => removeLast(x, p, 'primary', row.key, o.opt, round))} />
      ))}
    </>
  );
}

function SecondaryGroup({ m, p, set }: { m: Match; p: PlayerIdx; set: SetFn }) {
  const pl = m.players[p];
  const t = tally(m, p);
  const tactical = pl.mode === 'tactical';
  const [pick, setPick] = useState<null | 'select' | 'discard'>(null);
  const r = Math.min(m.round, 5);
  return (
    <Group label={`Secondary: ${t.secondary}/${MISSIONS.vpCaps.secondaryTotal}`} right={`this round ${t.secondaryByRound[r - 1]}/${MISSIONS.vpCaps.secondaryPerRound}`}>
      {tactical && (
        <div className="tt2-pillrow">
          <button className="tt2-pill" onClick={() => setPick('select')}>Select missions</button>
          <button className="tt2-pill bad" onClick={() => setPick('discard')} disabled={pl.active.length === 0}>Discard missions</button>
        </div>
      )}
      {pl.active.length === 0 && <p className="tt2-note">{tactical ? 'You have no active tactical missions.' : 'No fixed missions.'}</p>}
      {pl.active.map((id) => <CardView key={id} m={m} p={p} id={id} set={set} />)}
      {pick === 'select' && <SelectMissions m={m} p={p} set={set} onClose={() => setPick(null)} />}
      {pick === 'discard' && <DiscardMissions m={m} p={p} set={set} onClose={() => setPick(null)} />}
    </Group>
  );
}

function CardView({ m, p, id, set }: { m: Match; p: PlayerIdx; id: string; set: SetFn }) {
  const card = secondaryById(id);
  const pl = m.players[p];
  const opts = secondaryOpts(id, pl.mode);
  const [open, setOpen] = useState(false);
  const total = cardTotal(m, p, id);
  const from = SECONDARY_SCORING[id]?.fromRound ?? 1;
  const cap = SECONDARY_SCORING[id]?.turnCap;
  return (
    <div className="tt2-card">
      <button className="tt2-card-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span><b>{card.name}</b><small>{card.when}{pl.mode === 'fixed' ? ` | ${total}/${MISSIONS.vpCaps.fixedPerCard}` : ''}</small></span>
        <Icon name="down" size={18} style={{ transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      {open && <p className="tt2-card-text">{card.text}{cap ? ` (up to ${cap}VP a turn)` : ''}</p>}
      {m.round < from && <p className="tt2-note">Scores from round {from}.</p>}
      {opts.map((o) => (
        <ScoreRow key={o.opt} title={o.label} vp={o.vp} repeat={o.repeat} count={countOf(m, p, 'secondary', id, o.opt, m.round)}
          onAdd={() => { play('vp'); set((x) => addEntry(x, { p, kind: 'secondary', key: id, opt: o.opt, group: o.group, label: `${card.name}: ${o.label}`, vp: o.vp, repeat: o.repeat })); }}
          onRemove={() => set((x) => removeLast(x, p, 'secondary', id, o.opt))} />
      ))}
    </div>
  );
}

function SelectMissions({ m, p, set, onClose }: { m: Match; p: PlayerIdx; set: SetFn; onClose: () => void }) {
  const pl = m.players[p];
  const left = MISSIONS.secondaries.filter((c) => !pl.discarded.includes(c.id) || pl.active.includes(c.id));
  return (
    <Sheet title="Select active missions" onClose={onClose}>
      <button className="tt2-pill" disabled={pl.active.length >= 2} onClick={() => { play('card'); set((x) => drawCard(x, p)); }}><Icon name="dice" size={18} /> Pick a random mission</button>
      <p className="tt2-note">{pl.active.length ? `Active: ${pl.active.length} of 2.` : 'You have no active tactical missions.'} Deck {pl.deck.length}, discarded {pl.discarded.length}.</p>
      {left.map((c) => {
        const on = pl.active.includes(c.id);
        return (
          <button key={c.id} className={`tt2-row check ${on ? 'on' : ''}`} role="checkbox" aria-checked={on} disabled={!on && pl.active.length >= 2}
            onClick={() => set((x) => (on ? dropCard(x, p, c.id) : pickCard(x, p, c.id)))}>
            <span className={`tt2-box ${on ? 'on' : ''}`}>{on ? <Icon name="check" size={18} /> : null}</span>
            <span><b>{c.name}</b><small>{c.when}</small></span>
          </button>
        );
      })}
    </Sheet>
  );
}

function DiscardMissions({ m, p, set, onClose }: { m: Match; p: PlayerIdx; set: SetFn; onClose: () => void }) {
  const pl = m.players[p];
  return (
    <Sheet title="Discard missions" onClose={onClose}>
      {pl.active.length === 0 && <p className="tt2-note">Nothing to discard.</p>}
      {pl.active.map((id) => (
        <button key={id} className="tt2-row bad" onClick={() => { set((x) => discardCard(x, p, id)); if (pl.active.length <= 1) onClose(); }}>
          <Icon name="delete" size={20} /><span><b>{secondaryById(id).name}</b><small>Tap to discard it</small></span>
        </button>
      ))}
    </Sheet>
  );
}

// ---------- summary, log and result ----------

function Summary({ m, set, names, onClose }: { m: Match; set: SetFn; names: string[]; onClose: () => void }) {
  const t = [tally(m, 0), tally(m, 1)];
  return (
    <Sheet title="Score summary" onClose={onClose}>
      <table className="tt2-table">
        <thead><tr><th></th><th>{names[0]}</th><th>{names[1]}</th></tr></thead>
        <tbody>
          {[1, 2, 3, 4, 5].map((r) => (
            <tr key={r}><td>Round {r}</td><td>{t[0].primaryByRound[r - 1] + t[0].secondaryByRound[r - 1]}</td><td>{t[1].primaryByRound[r - 1] + t[1].secondaryByRound[r - 1]}</td></tr>
          ))}
          <tr><td>End of battle</td><td>{t[0].primaryByRound[5]}</td><td>{t[1].primaryByRound[5]}</td></tr>
          <tr><td>Battle Ready</td><td>{t[0].battleReady}</td><td>{t[1].battleReady}</td></tr>
          <tr className="sum"><td>Primary</td><td>{t[0].primary}</td><td>{t[1].primary}</td></tr>
          <tr className="sum"><td>Secondary</td><td>{t[0].secondary}</td><td>{t[1].secondary}</td></tr>
          <tr className="sum total"><td>Total</td><td>{t[0].total}</td><td>{t[1].total}</td></tr>
        </tbody>
      </table>
      <h3 className="tt2-h3">Score log</h3>
      {m.entries.length === 0 && <p className="tt2-note">Nothing scored yet.</p>}
      {[...m.entries].reverse().map((e) => {
        const counted = t[e.p].counted.get(e.id) ?? 0;
        return (
          <div key={e.id} className={`tt2-log s${e.p}`}>
            <span><b>{names[e.p]}</b>, {e.round >= END_OF_BATTLE ? 'end of battle' : `round ${e.round}`}<small>{e.kind === 'primary' ? 'Primary' : 'Secondary'}: {e.label}</small></span>
            <span className="tt2-log-vp">{counted !== e.vp ? `${counted} (${e.vp})` : `+${e.vp}`}</span>
            <button className="icon-btn" aria-label="Remove" onClick={() => set((x) => removeEntry(x, e.id))}><Icon name="close" size={16} /></button>
          </div>
        );
      })}
    </Sheet>
  );
}

function ResultPage({ m, set, names, onSave, saved, onNew }: { m: Match; set: SetFn; names: string[]; onSave: () => void; saved: boolean; onNew: () => void }) {
  const t = [tally(m, 0), tally(m, 1)];
  const w = winner(m);
  return (
    <>
      <div className="tt2-banner">{w === null ? 'Draw' : `${names[w]} wins`}<small>{t[0].total} - {t[1].total} VP</small></div>
      <p className="tt2-note">Score what only counts at the end of the battle here, then save the match.</p>
      {([0, 1] as PlayerIdx[]).map((p) => <PlayerBlock key={p} m={m} p={p} set={set} name={names[p]} active={false} round={END_OF_BATTLE} />)}
      <div className="tt2-actions">
        <button className="tt2-pill solid" onClick={onSave} disabled={saved}>{saved ? 'Saved' : m.saved ? 'Save again to history' : 'Save to history'}</button>
        <button className="tt2-pill" onClick={onNew}>New match</button>
      </div>
    </>
  );
}

// The Tabletop tab's first page: the finished tabletop games as cards (date, both players, score, result), newest first.
function TabletopHistory({ index, inProgress, onOpen, onNew }: { index: FactionIndex | null; inProgress: string | null; onOpen: () => void; onNew: () => void }) {
  const [logs, setLogs] = useState<BattleRecord[]>(() => loadBattleLogs().filter((l) => l.mode === 'tabletop'));
  const rows = useSwipeRows();
  const reload = () => setLogs(loadBattleLogs().filter((l) => l.mode === 'tabletop'));
  const facName = (f?: string) => index?.factions.find((x) => x.id === f)?.name ?? f ?? '';
  const dispName = (d?: string) => (d ? dispositionById(d)?.name ?? '' : '');
  return (
    <main className="screen tt-hist">
      <header className="big-head">
        <h1>Games</h1>
        {logs.length > 0 && <button type="button" className="link-btn" onClick={rows.toggleEdit}>{rows.editing ? 'Done' : 'Edit'}</button>}
      </header>
      {inProgress && (
        <button type="button" className="tt-hcard tt-hcard-live" onClick={onOpen}>
          <span className="tt-hdate">Match in progress</span>
          <b className="tt-hlive">{inProgress}</b>
          <span className="tt-hdate">Tap to continue</span>
        </button>
      )}
      {logs.length === 0 && !inProgress && <div className="list-note">No games yet. Press + to score a game on the table; it is kept here when you save it.</div>}
      {logs.map((log) => {
        const [a, b] = log.players;
        const res = !a || !b || a.score === b.score ? 'draw' : a.score > b.score ? 'victory' : 'defeat';
        const winnerName = res === 'draw' ? 'Draw' : `${facName((res === 'victory' ? a : b)?.faction) || (res === 'victory' ? a : b)?.name} wins`;
        return (
          <div key={log.id} className={`tt-hcard swipe-row ${rows.rowClass(log.id)}`} {...rows.touchProps(log.id)} onClick={(e) => { if (!(e.target as HTMLElement).closest('.army-del')) rows.tapIgnored(); }}>
            <span className="tt-hdate">{new Date(log.timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
            <div className="tt-hbody">
              <div className="tt-hside"><b>{a?.name}</b><span>{facName(a?.faction)}</span><span className="dim">{dispName(a?.disposition)}</span></div>
              <div className="tt-hmid"><b className="num">{a?.score ?? 0}-{b?.score ?? 0}</b><span className={`tt-hres ${res === 'draw' ? 'draw' : 'victory'}`}>{winnerName}</span></div>
              <div className="tt-hside r"><b>{b?.name}</b><span>{facName(b?.faction)}</span><span className="dim">{dispName(b?.disposition)}</span></div>
            </div>
            {rows.open(log.id) && (
              <button type="button" className={`army-del tt-hdel ${rows.armed === log.id ? 'armed' : ''}`} aria-label={rows.armed === log.id ? 'Delete this game now' : 'Delete game'}
                onClick={() => rows.del(log.id, () => { deleteBattleLog(log.id); reload(); })}>
                {rows.armed === log.id ? 'Delete' : <Icon name="delete" size={20} />}
              </button>
            )}
          </div>
        );
      })}
      <button type="button" className="tt-hfab" onClick={onNew} aria-label="New game"><Icon name="plus" size={26} /></button>
    </main>
  );
}
