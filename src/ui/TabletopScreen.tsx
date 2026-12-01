// Tabletop companion: the score sheet for a game on a real table. Setup in five short pages (players, mission, map,
// secondaries, roll-offs), then one page per turn with both players' Command points, Primary rows and Secondary cards.
// The match is saved after every change (tabletop/model.ts), so leaving and coming back finds it where it was.
import { useEffect, useMemo, useState } from 'react';
import { LAYOUTS, MISSIONS, deploymentName, dispositionById, mapsPerDeployment, primaryFor, secondaryById, type LayoutDef } from '../engine/config';
import { saveBattleLog } from '../services/storage';
import { type FactionIndex } from './data';
import { Icon } from './Icon';
import { LayoutPreview } from './LayoutPreview';
import { Die } from './RollOverlay';
import { play } from './sfx';
import type { Army } from './library';
import {
  END_OF_BATTLE, addEntry, adjustCp, cardTotal, cpOf, discardAndDraw, discardCard, drawCard, dropCard, loadMatch, newMatch, nextTurn, patchPlayer, pickCard,
  prevTurn, primaryRows, removeEntry, removeLast, saveMatch, secondaryOpts, startBattle, tally, turnPlayer, winner, SECONDARY_SCORING,
  type Match, type PlayerIdx, type PrimaryRow, type ScoreOpt, type SecMode, type Stage,
} from './tabletop/model';

interface Props {
  armies: Army[];
  index: FactionIndex | null;
  onBack: () => void;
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

export function TabletopScreen({ index, onBack }: Props) {
  const [m, setM] = useState<Match>(() => loadMatch() ?? newMatch());
  const [sheet, setSheet] = useState<null | 'summary' | 'menu' | { layout: LayoutDef } | { pick: PlayerIdx }>(null);
  const [saved, setSaved] = useState(false);
  const [measure, setMeasure] = useState(true);

  useEffect(() => { saveMatch(m); }, [m]);
  const set = (f: (x: Match) => Match) => setM((x) => f(x));

  const factions = useMemo(() => (index?.factions?.length ? index.factions.map((f) => ({ id: f.id, name: f.name })) : DEFAULT_FACTIONS), [index]);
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
    if (inSetup) { if (m.stage === 'rolloffs') set(startBattle); else goStage(SETUP[setupIdx + 1]); }
    else set(nextTurn);
  };
  const back = () => {
    play('tick');
    if (inSetup) { if (setupIdx > 0) goStage(SETUP[setupIdx - 1]); else onBack(); }
    else if (m.stage === 'round' && m.round === 1 && m.turn === 0) goStage('rolloffs');
    else set(prevTurn);
  };

  const canNext = m.stage === 'rolloffs' ? m.attacker !== null && m.first !== null
    : m.stage === 'secondaries' ? m.players.every((p) => p.mode === 'tactical' || p.fixed[0] !== p.fixed[1])
      : true;

  const title = inSetup ? SETUP_TITLE[m.stage] : m.stage === 'result' ? 'Result' : `Round ${m.round} of 5`;
  const navNext = inSetup ? (m.stage === 'rolloffs' ? 'Start round 1' : SETUP_TITLE[SETUP[setupIdx + 1]])
    : m.stage === 'result' ? '' : m.turn === 0 ? 'Turn 2' : m.round >= 5 ? 'Result' : `Round ${m.round + 1}`;
  const navBack = inSetup ? (setupIdx > 0 ? SETUP_TITLE[SETUP[setupIdx - 1]] : 'Home')
    : m.stage === 'result' ? 'Round 5' : m.turn === 1 ? 'Turn 1' : m.round > 1 ? `Round ${m.round - 1}` : 'Roll Offs';

  const finish = () => {
    const l = layout;
    const a = t0.total, b = t1.total;
    saveBattleLog({
      id: m.id, timestamp: Date.now(), mode: 'tabletop',
      title: `Tabletop match${l ? ` (layout ${l.number})` : ''}`,
      layoutName: l ? `Layout ${l.number} (${deploymentName(l.deployment)})` : 'Standard layout',
      players: [
        { name: names[0], faction: m.players[0].faction, score: a, cp: cpOf(m, 0), isWinner: a > b },
        { name: names[1], faction: m.players[1].faction, score: b, cp: cpOf(m, 1), isWinner: b > a },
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

  return (
    <div className="app tt2">
      <header className="tt2-bar">
        <button className="icon-btn" onClick={onBack} aria-label="Close (the match is kept)"><Icon name="close" size={20} /></button>
        <div className="tt2-bar-title">{t0.total}-{t1.total} {names[0]} vs {names[1]}</div>
        <button className="icon-btn" onClick={() => setSheet('summary')} aria-label="Score summary"><Icon name="stealth" size={20} /></button>
        <button className="icon-btn" onClick={() => setSheet('menu')} aria-label="Menu"><Icon name="more" size={20} /></button>
      </header>

      <main className="tt2-main">
        <h1 className="tt2-h1">{title}</h1>
        {m.stage === 'players' && <PlayersPage m={m} set={set} factions={factions} />}
        {m.stage === 'mission' && <MissionPage m={m} set={set} />}
        {m.stage === 'map' && <MapPage m={m} set={set} layouts={layouts} onInspect={(l) => setSheet({ layout: l })} layout={layout} />}
        {m.stage === 'secondaries' && <SecondariesPage m={m} set={set} names={names} />}
        {m.stage === 'rolloffs' && <RollOffsPage m={m} set={set} names={names} layout={layout} />}
        {m.stage === 'round' && <RoundPage m={m} set={set} names={names} onPick={(p) => setSheet({ pick: p })} />}
        {m.stage === 'result' && <ResultPage m={m} set={set} names={names} onSave={finish} saved={saved} onNew={newGame} />}
      </main>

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
          <button className="tt2-row" onClick={() => { finish(); setSheet(null); }}><Icon name="save" size={20} /> Save to Battle History</button>
          <button className="tt2-row bad" onClick={newGame}><Icon name="delete" size={20} /> New match</button>
          <p className="tt2-note">The match is saved on this phone after every change. Close the page and open Tabletop Companion again to carry on.</p>
        </Sheet>
      )}
      {sheet && typeof sheet === 'object' && 'layout' in sheet && (
        <Sheet title={`Layout ${sheet.layout.number} · ${deploymentName(sheet.layout.deployment)}`} onClose={() => setSheet(null)}>
          <LayoutPreview layout={sheet.layout} width={Math.min(380, window.innerWidth - 56)} showMeasurements={measure} />
          <label className="tt2-check"><input type="checkbox" checked={measure} onChange={(e) => setMeasure(e.target.checked)} /> Show distances from the table edge</label>
          <button className="tt2-btn primary" onClick={() => { set((x) => ({ ...x, layoutId: (sheet as { layout: LayoutDef }).layout.id })); setSheet(null); }}>Use this layout</button>
        </Sheet>
      )}
      {sheet && typeof sheet === 'object' && 'pick' in sheet && (
        <PickCard m={m} p={sheet.pick} set={set} name={names[sheet.pick]} onClose={() => setSheet(null)} />
      )}
    </div>
  );
}

// ---------- small parts ----------

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="tt2-sheet-back" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="tt2-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="tt2-sheet-head"><b>{title}</b><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={20} /></button></div>
        <div className="tt2-sheet-body">{children}</div>
      </div>
    </div>
  );
}

function Segmented<T extends string | number>({ value, options, onChange }: { value: T | null; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="tt2-seg" role="group">
      {options.map((o) => <button key={String(o.v)} className={value === o.v ? 'on' : ''} aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  );
}

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (d: number) => void }) {
  return (
    <div className="tt2-step">
      <button onClick={() => onChange(-1)} aria-label={`${label} minus`} disabled={value <= 0}><Icon name="minus" size={18} /></button>
      <div><b>{value}</b><span>{label}</span></div>
      <button onClick={() => onChange(1)} aria-label={`${label} plus`}><Icon name="plus" size={18} /></button>
    </div>
  );
}

// ---------- setup pages ----------

type SetFn = (f: (x: Match) => Match) => void;

function PlayersPage({ m, set, factions }: { m: Match; set: SetFn; factions: { id: string; name: string }[] }) {
  return (
    <>
      {([0, 1] as PlayerIdx[]).map((p) => (
        <section key={p} className={`tt2-block p${p}`}>
          <h2>{p === 0 ? 'Player 1' : 'Player 2'}</h2>
          <label className="tt2-field"><span>Name</span>
            <input value={m.players[p].name} onChange={(e) => set((x) => patchPlayer(x, p, { name: e.target.value }))} placeholder={`Player ${p + 1}`} maxLength={24} />
          </label>
          <label className="tt2-field"><span>Faction</span>
            <select value={m.players[p].faction} onChange={(e) => set((x) => patchPlayer(x, p, { faction: e.target.value }))}>
              {factions.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <label className="tt2-check"><input type="checkbox" checked={m.players[p].battleReady} onChange={(e) => set((x) => patchPlayer(x, p, { battleReady: e.target.checked }))} /> Army is Battle Ready (10 VP)</label>
        </section>
      ))}
    </>
  );
}

function MissionPage({ m, set }: { m: Match; set: SetFn }) {
  return (
    <>
      <p className="tt2-note">Each player picks a Force Disposition. The pairing decides each player's Primary Mission and the three official maps.</p>
      {([0, 1] as PlayerIdx[]).map((p) => {
        const pm = primaryFor(m.players[p].disposition, m.players[other(p)].disposition);
        return (
          <section key={p} className={`tt2-block p${p}`}>
            <h2>{m.players[p].name || `Player ${p + 1}`}: Force Disposition</h2>
            <div className="tt2-list">
              {MISSIONS.forceDispositions.map((d) => (
                <button key={d.id} className={`tt2-radio ${m.players[p].disposition === d.id ? 'on' : ''}`} onClick={() => set((x) => patchPlayer(x, p, { disposition: d.id }))} aria-pressed={m.players[p].disposition === d.id}>
                  <span className="dot" /><span><b>{d.name}</b><small>{d.text}</small></span>
                </button>
              ))}
            </div>
            {pm && <div className="tt2-result"><small>Primary Mission</small><b>{pm.name}</b></div>}
          </section>
        );
      })}
    </>
  );
}

function MapPage({ m, set, layouts, layout, onInspect }: { m: Match; set: SetFn; layouts: LayoutDef[]; layout?: LayoutDef; onInspect: (l: LayoutDef) => void }) {
  return (
    <>
      <p className="tt2-note">{dispositionById(m.players[0].disposition).name} vs {dispositionById(m.players[1].disposition).name}: the official layouts for this pairing.</p>
      <div className="tt2-list">
        {layouts.map((l) => (
          <div key={l.id} className={`tt2-radio ${layout?.id === l.id ? 'on' : ''}`}>
            <button className="tt2-radio-main" onClick={() => set((x) => ({ ...x, layoutId: l.id }))} aria-pressed={layout?.id === l.id}>
              <span className="dot" /><span><b>{deploymentName(l.deployment)}</b><small>Layout {l.number} · Attacker {l.attackerEdge}, Defender {l.defenderEdge}</small></span>
            </button>
            <button className="tt2-link" onClick={() => onInspect(l)}>Inspect</button>
          </div>
        ))}
      </div>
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
          <section key={p} className={`tt2-block p${p}`}>
            <h2>{names[p]}</h2>
            <Segmented<SecMode> value={pl.mode} onChange={(v) => set((x) => patchPlayer(x, p, { mode: v }))} options={[{ v: 'tactical', label: 'Tactical Missions' }, { v: 'fixed', label: 'Fixed Missions' }]} />
            {pl.mode === 'tactical' ? (
              <p className="tt2-note">You draw two cards from the deck at the start of your Command phase. Once per battle you may spend 1CP to discard one and draw another.</p>
            ) : (
              <>
                <p className="tt2-note">Choose two Fixed Missions. They stay face up all battle and cannot be discarded.</p>
                <div className="tt2-list">
                  {fixedCards.map((c) => {
                    const on = pl.fixed.includes(c.id);
                    return (
                      <button key={c.id} className={`tt2-radio check ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { if (!on) set((x) => patchPlayer(x, p, { fixed: [pl.fixed[1], c.id] })); }}>
                        <span className="dot" /><span><b>{c.name}</b><small>{c.text}</small></span>
                      </button>
                    );
                  })}
                </div>
                {pl.fixed[0] === pl.fixed[1] && <p className="tt2-warn">Pick two different missions.</p>}
              </>
            )}
          </section>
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
      <section className="tt2-block">
        <h2>Who is the Attacker?</h2>
        <p className="tt2-note">The winner of the roll-off decides who is Attacker and Defender. The Defender picks a side and deploys first.</p>
        <Segmented value={m.attacker} options={opts} onChange={(v) => set((x) => ({ ...x, attacker: v }))} />
        <button className="tt2-btn" onClick={() => roll('attacker')}><Icon name="dice" size={18} /> Roll D6 for both</button>
        {dice?.what === 'attacker' && <Dice a={dice.a} b={dice.b} names={names} />}
      </section>
      <section className="tt2-block">
        <h2>Who goes first?</h2>
        <p className="tt2-note">Whoever wins this roll-off takes the first turn.</p>
        <Segmented value={m.first} options={opts} onChange={(v) => set((x) => ({ ...x, first: v }))} />
        <button className="tt2-btn" onClick={() => roll('first')}><Icon name="dice" size={18} /> Roll D6 for both</button>
        {dice?.what === 'first' && <Dice a={dice.a} b={dice.b} names={names} />}
      </section>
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

// ---------- the round page ----------

function RoundPage({ m, set, names, onPick }: { m: Match; set: SetFn; names: string[]; onPick: (p: PlayerIdx) => void }) {
  const first = m.first ?? 0;
  const active = turnPlayer(m);
  const order: PlayerIdx[] = [active, other(active)];
  return (
    <>
      <div className="tt2-turnbar">
        <Segmented<number> value={m.turn} onChange={(v) => set((x) => ({ ...x, turn: v as 0 | 1 }))}
          options={[{ v: 0, label: `Turn 1 · ${names[first]}` }, { v: 1, label: `Turn 2 · ${names[other(first)]}` }]} />
      </div>
      {order.map((p) => <PlayerBlock key={p} m={m} p={p} set={set} name={names[p]} active={p === active} round={m.round} onPick={() => onPick(p)} />)}
    </>
  );
}

function PlayerBlock({ m, p, set, name, active, round, onPick }: { m: Match; p: PlayerIdx; set: SetFn; name: string; active: boolean; round: number; onPick: () => void }) {
  const t = tally(m, p);
  const pl = m.players[p];
  const rows = primaryRows(m, p, round);
  const pm = primaryFor(pl.disposition, m.players[other(p)].disposition);
  const cp = m.cp[p];
  const r = Math.min(round, 5);
  return (
    <section className={`tt2-block p${p} ${active ? 'active' : ''}`}>
      <div className="tt2-player">
        <div><h2>{name}{active ? <em>your turn</em> : null}</h2><small>{pl.faction} · {pl.mode === 'tactical' ? 'Tactical' : 'Fixed'}</small></div>
        <div className="tt2-total"><b>{t.total}</b><small>VP</small></div>
      </div>

      {round < END_OF_BATTLE && (
        <div className="tt2-cp">
          <small>Command points, round {r}</small>
          <div className="tt2-cp-row">
            <Stepper label="gained" value={cp.gained[r - 1]} onChange={(d) => set((x) => adjustCp(x, p, 'gained', r, d))} />
            <Stepper label="spent" value={cp.spent[r - 1]} onChange={(d) => set((x) => adjustCp(x, p, 'spent', r, d))} />
            <div className="tt2-cp-total"><b>{cpOf(m, p)}</b><span>CP</span></div>
          </div>
        </div>
      )}

      <div className="tt2-sec-head"><span>Primary {t.primary}/{MISSIONS.vpCaps.primaryTotal}</span><small>{pm?.name}</small></div>
      {round < END_OF_BATTLE && <div className="tt2-cap">This round {t.primaryByRound[r - 1]}/{MISSIONS.vpCaps.primaryPerRound}</div>}
      {rows.length === 0 && <p className="tt2-note">{round >= END_OF_BATTLE ? 'Nothing in the Primary Mission scores at the end of the battle.' : 'Nothing in the Primary Mission scores this round.'}</p>}
      {rows.map((row) => <PrimaryRowView key={row.key} m={m} p={p} row={row} set={set} round={round} />)}

      <div className="tt2-sec-head"><span>Secondary {t.secondary}/{MISSIONS.vpCaps.secondaryTotal}</span><small>{round < END_OF_BATTLE ? `this round ${t.secondaryByRound[r - 1]}/${MISSIONS.vpCaps.secondaryPerRound}` : ''}</small></div>
      {round < END_OF_BATTLE && <Secondaries m={m} p={p} set={set} onPick={onPick} />}
      {round >= END_OF_BATTLE && <p className="tt2-note">Secondary cards score at the end of a turn, in the rounds.</p>}
      {t.ignored > 0 && <p className="tt2-warn">{t.ignored} VP scored over a limit do not count.</p>}
    </section>
  );
}

const countOf = (m: Match, p: PlayerIdx, kind: 'primary' | 'secondary', key: string, opt: string, round: number) =>
  m.entries.filter((e) => e.p === p && e.kind === kind && e.key === key && e.opt === opt && e.round === round && e.turn === m.turn).length;

function PrimaryRowView({ m, p, row, set, round }: { m: Match; p: PlayerIdx; row: PrimaryRow; set: SetFn; round: number }) {
  return (
    <div className="tt2-score">
      <div className="tt2-score-text"><span>{row.text}</span><small>{TIMING_LABEL[row.timing]}</small></div>
      <div className="tt2-chips">
        {row.opts.map((o) => {
          const n = countOf(m, p, 'primary', row.key, o.opt, round);
          return (
            <span key={o.opt} className={`tt2-chip ${n ? 'on' : ''}`}>
              <button onClick={() => { play('vp'); set((x) => addEntry(x, { p, kind: 'primary', key: row.key, opt: o.opt, group: o.group, label: row.opts.length > 1 ? `${row.text} (${o.label})` : o.label, vp: o.vp, repeat: o.repeat, round })); }}>
                {row.opts.length > 1 ? `${o.label.length < 14 ? o.label + ' ' : ''}` : ''}+{o.vp}{o.repeat && n ? ` ×${n}` : ''}
              </button>
              {n > 0 && <button className="x" aria-label="Take back" onClick={() => set((x) => removeLast(x, p, 'primary', row.key, o.opt, round))}><Icon name="minus" size={14} /></button>}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function Secondaries({ m, p, set, onPick }: { m: Match; p: PlayerIdx; set: SetFn; onPick: () => void }) {
  const pl = m.players[p];
  const tactical = pl.mode === 'tactical';
  return (
    <>
      {pl.active.length === 0 && <p className="tt2-note">No active missions.</p>}
      {pl.active.map((id) => <CardView key={id} m={m} p={p} id={id} set={set} />)}
      {tactical && (
        <div className="tt2-actions">
          {pl.active.length < 2 && <button className="tt2-btn" onClick={() => { play('card'); set((x) => drawCard(x, p)); }}><Icon name="cards" size={16} /> Draw a card</button>}
          {pl.active.length < 2 && <button className="tt2-btn" onClick={onPick}>Pick a card</button>}
          <span className="tt2-note">Deck {pl.deck.length} · discarded {pl.discarded.length}</span>
        </div>
      )}
    </>
  );
}

function CardView({ m, p, id, set }: { m: Match; p: PlayerIdx; id: string; set: SetFn }) {
  const card = secondaryById(id);
  const pl = m.players[p];
  const tactical = pl.mode === 'tactical';
  const opts = secondaryOpts(id, pl.mode);
  const [open, setOpen] = useState(false);
  const total = cardTotal(m, p, id);
  const t = tally(m, p);
  const mine = m.entries.filter((e) => e.p === p && e.kind === 'secondary' && e.key === id);
  const turnPoints = mine.filter((e) => e.round === m.round && e.turn === m.turn).reduce((a, e) => a + (t.counted.get(e.id) ?? 0), 0);
  const cap = SECONDARY_SCORING[id]?.turnCap;
  const from = SECONDARY_SCORING[id]?.fromRound ?? 1;
  const score = (o: ScoreOpt) => {
    play('vp');
    set((x) => addEntry(x, { p, kind: 'secondary', key: id, opt: o.opt, group: o.group, label: `${card.name}: ${o.label}`, vp: o.vp, repeat: o.repeat }));
  };
  return (
    <div className="tt2-card">
      <div className="tt2-card-head">
        <button className="tt2-card-name" onClick={() => setOpen((v) => !v)} aria-expanded={open}><b>{card.name}</b><small>{card.when}</small></button>
        <div className="tt2-card-vp"><b>{total}</b>{!tactical && <small>/{MISSIONS.vpCaps.fixedPerCard}</small>}</div>
      </div>
      {open && <p className="tt2-card-text">{card.text}</p>}
      {m.round < from && <p className="tt2-note">Scores from round {from}.</p>}
      <div className="tt2-opts">
        {opts.map((o) => {
          const n = countOf(m, p, 'secondary', id, o.opt, m.round);
          return (
            <span key={o.opt} className={`tt2-opt ${n ? 'on' : ''}`}>
              <button onClick={() => score(o)}><span>{o.label}</span><b>+{o.vp}{o.repeat && n ? ` ×${n}` : ''}</b></button>
              {n > 0 && <button className="x" aria-label="Take back" onClick={() => set((x) => removeLast(x, p, 'secondary', id, o.opt))}><Icon name="minus" size={14} /></button>}
            </span>
          );
        })}
      </div>
      {cap && turnPoints > 0 && <div className="tt2-cap">This turn {Math.min(turnPoints, cap)}/{cap} (card limit)</div>}
      {tactical && (
        <div className="tt2-actions">
          <button className="tt2-btn" onClick={() => set((x) => discardCard(x, p, id, false))}>{mine.some((e) => e.round === m.round && e.turn === m.turn) ? 'Scored: discard' : 'Discard'}</button>
          <button className="tt2-btn" onClick={() => set((x) => discardCard(x, p, id, true))} title="After scoring, in your own turn: discard for 1 Command point (once a turn)">Discard for 1 CP</button>
          <button className="tt2-btn" onClick={() => { if (window.confirm('Spend 1 CP to discard this card and draw a new one? (once per battle)')) set((x) => discardAndDraw(x, p, id)); }}>Redraw 1 CP</button>
          <button className="tt2-btn ghost" onClick={() => set((x) => dropCard(x, p, id))} title="Put the card back (picked it by mistake)">Put back</button>
        </div>
      )}
    </div>
  );
}

function PickCard({ m, p, set, name, onClose }: { m: Match; p: PlayerIdx; set: SetFn; name: string; onClose: () => void }) {
  const pl = m.players[p];
  const list = MISSIONS.secondaries.filter((c) => !pl.active.includes(c.id));
  return (
    <Sheet title={`${name}: pick a card`} onClose={onClose}>
      <p className="tt2-note">For a card you drew from a real deck.</p>
      {list.map((c) => (
        <button key={c.id} className="tt2-row" disabled={pl.active.length >= 2} onClick={() => { set((x) => pickCard(x, p, c.id)); if (pl.active.length >= 1) onClose(); }}>
          <span><b>{c.name}</b><small>{c.when}</small></span>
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
          <div key={e.id} className={`tt2-log p${e.p}`}>
            <span><b>{names[e.p]}</b> · {e.round >= END_OF_BATTLE ? 'end of battle' : `round ${e.round}, turn ${e.turn + 1}`}<small>{e.kind === 'primary' ? 'Primary' : 'Secondary'}: {e.label}</small></span>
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
      {([0, 1] as PlayerIdx[]).map((p) => <PlayerBlock key={p} m={m} p={p} set={set} name={names[p]} active={false} round={END_OF_BATTLE} onPick={() => undefined} />)}
      <div className="tt2-actions">
        <button className="tt2-btn primary" onClick={onSave} disabled={saved}>{saved ? 'Saved' : m.saved ? 'Save again to Battle History' : 'Save to Battle History'}</button>
        <button className="tt2-btn" onClick={onNew}>New match</button>
      </div>
    </>
  );
}
