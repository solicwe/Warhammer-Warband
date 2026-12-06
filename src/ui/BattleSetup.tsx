// A new battle: who plays (you against the bot, two players on one phone, or two bots), each side's army, the
// mission and the map. The last choices are remembered.
import { useEffect, useMemo, useState } from 'react';
import { deploymentName, dispositionById, LAYOUTS, layoutById, mapsPerDeployment, TEST_RANGE, primaryFor, RULES, type DispositionId } from '../engine/config';
import { autoAttach, forChapter, listPoints, syncList } from '../engine/army';
import { createGame, listDisposition, listDispositionOptions } from '../engine/game';
import type { ArmyList, FactionData, GameState } from '../engine/types';
import { Emblem, titleCase } from './ArmyBuilder';
import { loadFaction, useFactions, type FactionIndex } from './data';
import { Icon } from './Icon';
import { LayoutPreview } from './LayoutPreview';
import { PickRow } from './SetRows';
import { ArmyEmblem } from './ResumeCard';
import { loadBattlePrefs, saveBattlePrefs, withAutoRules, type Army, type ArmyRef, type BattleMode, type BattlePrefs } from './library';

interface Props {
  armies: Army[];
  index: FactionIndex | null;
  onBack: () => void;
  onStart: (s: GameState) => void;
  onUpdateArmy: (a: Army) => void;
}

const SEC_MODES: { id: BattlePrefs['secMode']; label: string; note: string }[] = [
  { id: 'tactical', label: 'Tactical', note: 'Draw up to 2 cards each Command phase' },
  { id: 'fixed', label: 'Fixed', note: 'Pick 2 cards that last the whole battle' },
  { id: 'none', label: 'None', note: 'Primary Mission only: good for a first game' },
];

const LEVELS: { id: BattlePrefs['level']; label: string; note: string }[] = [
  { id: 'easy', label: 'Easy', note: 'Plays each unit on its own and slips now and then. Good for learning the rules.' },
  // the app caps the bot's look at a quarter of a second a turn (GameScreen) and does not think during yours
  { id: 'normal', label: 'Normal', note: 'Tries its turn two ways before playing it.' },
  { id: 'hard', label: 'Hard', note: 'Tries three ways, each on two rolls of the dice.' },
  { id: 'expert', label: 'Expert', note: 'Four ways, three rolls each. The strongest.' },
];

const LENGTHS: { id: BattlePrefs['rounds']; label: string; note: string }[] = [
  { id: 5, label: 'Full · 5 rounds', note: 'The whole battle, as at a tournament.' },
  { id: 3, label: 'Short · 3 rounds', note: 'A quicker battle: three rounds, then the score is final. Good with a small army (Incursion).' },
];

const MODES: { id: BattleMode; label: string }[] = [
  { id: 'bot', label: 'vs Bot' },
  { id: 'hotseat', label: '2 Players' },
  { id: 'botbot', label: 'Bot vs Bot' },
];

export function BattleSetup({ armies, index, onBack, onStart, onUpdateArmy }: Props) {
  const [prefs, setPrefs] = useState<BattlePrefs>(() => loadBattlePrefs(armies));
  useEffect(() => saveBattlePrefs(prefs), [prefs]);
  const set = (patch: Partial<BattlePrefs>) => setPrefs((p) => ({ ...p, ...patch }));
  const [choosing, setChoosing] = useState<0 | 1 | null>(null); // the side whose army is being picked
  const [allMaps, setAllMaps] = useState(false);
  const [allDeploy, setAllDeploy] = useState(''); // in All: the deployment whose maps are shown
  const [busy, setBusy] = useState(false);
  const [mapSheet, setMapSheet] = useState(false); // iPhone / Android: the layouts open from the Layout row
  const [err, setErr] = useState<string | null>(null);

  // no army picked yet (none built): an empty stand-in, shown as "Choose an army"
  const missing = (i: 0 | 1) => !armies.some((a) => a.id === prefs.sides[i].id);
  const listOf = (i: 0 | 1): ArmyList => armies.find((a) => a.id === prefs.sides[i].id) ?? { name: '', factionId: 'SM', battleSize: RULES.battleSizes[0].id, detachments: [], units: [] };
  const lists: [ArmyList, ArmyList] = [listOf(0), listOf(1)];
  const ptsFacs = useFactions(armies.map((x) => x.factionId));
  const ptsOf = (l: ArmyList) => listPoints(l, ptsFacs[l.factionId]);
  const [facs, setFacs] = useState<[FactionData | null, FactionData | null]>([null, null]);
  useEffect(() => {
    let live = true;
    Promise.all([loadFaction(lists[0].factionId), loadFaction(lists[1].factionId)]).then((f) => { if (live) setFacs([f[0], f[1]]); }).catch(() => {});
    return () => { live = false; };
  }, [lists[0].factionId, lists[1].factionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const dispOptions = (i: 0 | 1): DispositionId[] => {
    const f = facs[i];
    if (!f || f.id !== lists[i].factionId) return [];
    const ids = listDispositionOptions(lists[i], f);
    return ids.length ? ids : ['take-and-hold'];
  };
  const dispOf = (i: 0 | 1): DispositionId | null => (facs[i] && facs[i]!.id === lists[i].factionId ? listDisposition(lists[i], facs[i]!) : null);
  const pickDisp = (i: 0 | 1, d: DispositionId) => {
    const a = armies.find((x) => x.id === prefs.sides[i].id);
    if (a) onUpdateArmy({ ...a, disposition: dispositionById(d).name });
  };
  const d0 = dispOf(0), d1 = dispOf(1);
  const bot = (i: 0 | 1) => prefs.mode === 'botbot' || (prefs.mode === 'bot' && i === 1);
  const factionName = (id: string) => index?.factions.find((f) => f.id === id)?.name ?? id;
  const armyNameOf = (i: 0 | 1) => lists[i]?.name?.trim() || factionName(lists[i]?.factionId) || (i ? 'Side 2' : 'Side 1');
  const role = (i: 0 | 1) => armyNameOf(i);
  const playerName = (i: 0 | 1) => {
    const custom = prefs.names[i] && !/^Player [12]$/i.test(prefs.names[i]) ? prefs.names[i] : null;
    const base = custom || armyNameOf(i);
    return bot(i) ? `${base} (Bot)` : base;
  };

  const start = async () => {
    setBusy(true);
    setErr(null);
    try {
      const factions = await Promise.all([loadFaction(lists[0].factionId), loadFaction(lists[1].factionId)]);
      // the bot attaches its loose characters to squads, as a player would at Declare Battle Formations
      const ready = (i: 0 | 1) => { const f = forChapter(factions[i], lists[i].subfaction); const l = syncList(lists[i], f); return bot(i) ? autoAttach(l, f) : l; };
      const gone = lists.flatMap((l, i) => l.units.filter((u) => !factions[i].datasheets.some((d) => d.name === u.datasheet)).map((u) => `${l.name || role(i as 0 | 1)}: ${u.datasheet}`));
      if (gone.length) { setErr(`Some units are not in 11th edition any more (Legends). Remove them from the army first: ${gone.join(', ')}`); return; }
      if (lists.some((l) => !l.units.length)) { setErr('An army has no units yet. Open it from the home screen and add some, or pick another army.'); return; }
      const dz: [DispositionId, DispositionId] = [dispOf(0) ?? listDisposition(lists[0], factions[0]), dispOf(1) ?? listDisposition(lists[1], factions[1])];
      const layout = layoutById(prefs.layoutPick) ?? LAYOUTS[Math.floor(Math.random() * LAYOUTS.length)];
      const s = createGame({
        lists: [ready(0), ready(1)], factions: [factions[0], factions[1]],
        names: [playerName(0), playerName(1)], deploymentId: layout?.id, dispositions: dz, secondaryMode: prefs.secMode, maxRounds: prefs.rounds,
      });
      s.botPlayer = prefs.mode === 'bot' ? 1 : null;
      s.bots = prefs.mode === 'botbot' ? [0, 1] : prefs.mode === 'bot' ? [1] : [];
      s.botLevel = prefs.level;
      // the roll-off winner decides who is the Attacker: a person is asked (a bot stays the Attacker)
      if (!s.bots.includes(s.attackerPlayer)) s.window = { kind: 'roleChoice', player: s.attackerPlayer };
      onStart(withAutoRules(s));
    } catch (e) {
      setErr(`Could not start the battle: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const choices = useMemo(() => [
    ...armies.map((a) => ({ ref: { kind: 'list', id: a.id } as ArmyRef, list: a as ArmyList })),
  ], [armies]);

  const side = (i: 0 | 1) => {
    const l = lists[i];
    const size = RULES.battleSizes.find((b) => b.id === l.battleSize) ?? RULES.battleSizes[0];
    const opts = dispOptions(i);
    const cur = dispOf(i);
    return (
      <div className={`side-slot s${i}`}>
        <div className="side-head">
          <span className="side-mark" aria-hidden="true" />
          <span className="label">{role(i)}</span>
          {bot(i) && <span className="side-bot"><Icon name="bot" size={14} /> plays itself</span>}
        </div>
        {!bot(i) && prefs.mode === 'hotseat' && (
          <input id={`player-name-${i}`} aria-label={`${role(i)} name`} value={prefs.names[i]} onChange={(e) => set({ names: (i ? [prefs.names[0], e.target.value] : [e.target.value, prefs.names[1]]) as [string, string] })} />
        )}
        {missing(i) ? (
          <button className="pick-army" onClick={() => setChoosing(i)}>
            <span className="pick-army-text"><span className="pick-army-name">Choose an army</span><span className="pick-army-meta">Build one from the home screen first</span></span>
            <span className="pick-army-change">Pick</span>
          </button>
        ) : (
        <button className="pick-army" onClick={() => setChoosing(i)}>
          <Emblem factionId={l.factionId} sub={l.subfaction} />
          <span className="pick-army-text">
            <span className="pick-army-name">{l.name || 'Untitled army'}</span>
            <span className="pick-army-meta">{factionName(l.factionId)}{l.subfaction ? ` · ${titleCase(l.subfaction)}` : ''} · <span className="num">{ptsOf(l)}/{size.points}</span></span>
          </span>
          <span className="pick-army-change">Change</span>
        </button>
        )}
        {cur && !missing(i) && (
          <div className="disp-row">
            <span className="tiny muted">Force Disposition</span>
            {(opts.length > 1 ? opts : [cur]).map((d) => (
              <button key={d} type="button" disabled={opts.length < 2} className={`disp-chip ${cur === d ? '' : 'off'}`} style={{ background: dispositionById(d).color }} aria-pressed={cur === d} onClick={() => pickDisp(i, d)}>{dispositionById(d).name}</button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const pairingMaps = mapsPerDeployment(d0 ?? undefined, d1 ?? undefined);

  return (
    <div className="app setup">
      <header className="appbar cl-only">
        <button className="appbar-back-btn" aria-label="Back" onClick={onBack}>&lt;</button>
        <span className="appbar-title">New battle</span>
      </header>
      <header className="nav-head sk-only">
        <button type="button" className="round-btn" aria-label="Back" onClick={onBack}><Icon name="back" size={20} /></button>
        <span className="nav-title">New battle</span>
        <span className="round-gap" />
      </header>
      <main className="screen">
        <div className="seg" role="radiogroup" aria-label="Who plays">
          {MODES.map((m) => <button key={m.id} role="radio" aria-checked={prefs.mode === m.id} className={prefs.mode === m.id ? 'on' : ''} onClick={() => set({ mode: m.id })}>{m.label}</button>)}
        </div>

        {/* iPhone / Android (p1-setup mockup): the same choices as rows */}
        <div className="list-group sk-only setup-armies">
          {([0, 1] as const).map((i) => (
            <button key={i} type="button" className="list-row-main" onClick={() => setChoosing(i)}>
              {missing(i) ? <span className="plus-dot"><Icon name="plus" size={20} /></span> : <ArmyEmblem factionId={lists[i].factionId} sub={lists[i].subfaction} />}
              <span className="row-text">
                <b>{missing(i) ? 'Choose an army' : lists[i].name || 'Untitled army'}</b>
                <span>{bot(i) ? 'Bot' : prefs.mode === 'hotseat' ? `Player ${i + 1}` : 'You'}{dispOf(i) ? `, ${dispositionById(dispOf(i)!).name}` : ''}</span>
              </span>
              {!missing(i) && <span className="army-side"><b className="num">{ptsOf(lists[i])}</b><span>pts</span></span>}
            </button>
          ))}
        </div>
        <div className="list-group sk-only setup-rows">
          {prefs.mode !== 'hotseat' && <PickRow label="Bot level" value={prefs.level} options={LEVELS.map((l) => [l.id, l.label])} onPick={(v) => set({ level: v })} />}
          {d0 && d1 && <div className="set-line"><span className="grow">{bot(0) ? `${armyNameOf(0)} primary` : 'Your primary'}</span><span className="set-value">{primaryFor(d0, d1).name}</span></div>}
          {d0 && d1 && <div className="set-line"><span className="grow">{bot(1) ? 'Bot primary' : `${armyNameOf(1)} primary`}</span><span className="set-value">{primaryFor(d1, d0).name}</span></div>}
          <button type="button" className="set-line" onClick={() => setMapSheet(true)}><span className="grow">Layout</span><span className="set-value">{prefs.layoutPick ? (layoutById(prefs.layoutPick)?.id === TEST_RANGE.id ? 'Test range' : `${deploymentName(layoutById(prefs.layoutPick)!.deployment)} #${layoutById(prefs.layoutPick)!.number}`) : 'Random'}</span><span className="chev" aria-hidden="true" /></button>
          <PickRow label="Secondary Missions" value={prefs.secMode} options={SEC_MODES.map((m) => [m.id, m.label])} onPick={(v) => set({ secMode: v })} />
          <PickRow label="Battle length" value={String(prefs.rounds) as '5' | '3'} options={[['5', '5 rounds'], ['3', '3 rounds']]} onPick={(v) => set({ rounds: Number(v) as BattlePrefs['rounds'] })} />
        </div>
        <div className="list-note sk-only">{prefs.mode !== 'hotseat' ? `${LEVELS.find((l) => l.id === prefs.level)?.note} ` : ''}{prefs.secMode !== 'none' ? `${SEC_MODES.find((m) => m.id === prefs.secMode)?.label}: ` : ''}{SEC_MODES.find((m) => m.id === prefs.secMode)?.note.replace(/^D/, 'd')}.</div>

        {prefs.mode !== 'hotseat' && (
          <div className="field cl-only">
            <span id="bot-level">Bot level</span>
            <div className="seg" role="radiogroup" aria-labelledby="bot-level">
              {LEVELS.map((l) => <button key={l.id} type="button" role="radio" aria-checked={prefs.level === l.id} className={prefs.level === l.id ? 'on' : ''} onClick={() => set({ level: l.id })}>{l.label}</button>)}
            </div>
            <span className="field-note">{LEVELS.find((l) => l.id === prefs.level)?.note}</span>
          </div>
        )}

        <section className="sides cl-only" aria-label="Armies">
          {side(0)}
          <div className="vs" aria-hidden="true"><span>vs</span></div>
          {side(1)}
        </section>

        <section className={`group pad ${mapSheet ? 'map-sheet' : 'cl-only'}`} aria-label="Mission">
          {mapSheet && <div className="tray-head sk-only"><span className="sheet-title grow">Layout</span><button type="button" className="link-btn" onClick={() => setMapSheet(false)}>Done</button></div>}
          <div className="group-head"><h3>Mission</h3><span className="group-note">Chapter Approved 2026–27</span></div>
          {d0 && d1 ? (
            <div className="prim-pair">
              <div><span className="tiny muted">{playerName(0)}</span><b>{primaryFor(d0, d1).name}</b></div>
              <div><span className="tiny muted">{playerName(1)}</span><b>{primaryFor(d1, d0).name}</b></div>
            </div>
          ) : <div className="small muted">Loading armies…</div>}
          <div className="map-head">
            <span className="small">{allMaps ? `All ${LAYOUTS.length} official layouts` : 'Official layouts: one for each of the six deployments'}</span>
          </div>
          <div className="map-filter">
            <button type="button" className={`chip ${!allMaps ? 'on' : ''}`} onClick={() => setAllMaps(false)}>This pairing</button>
            <button type="button" className={`chip ${allMaps ? 'on' : ''}`} onClick={() => setAllMaps(true)}>All</button>
          </div>
          {(() => {
            const opt = (l: (typeof LAYOUTS)[number], label: string) => (
              <button key={l.id} type="button" className={`layout-opt ${prefs.layoutPick === l.id ? 'on' : ''}`} onClick={() => set({ layoutPick: l.id })}>
                <LayoutPreview layout={l} width={64} />
                <span>{label}</span>
              </button>
            );
            const from = (l: (typeof LAYOUTS)[number]) => `${l.matchup.map((m) => dispositionById(m).name).join(' / ')} #${l.number}`;
            const own = (l: (typeof LAYOUTS)[number]) => (l.matchup[0] === d0 && l.matchup[1] === d1) || (l.matchup[0] === d1 && l.matchup[1] === d0);
            return (
              <>
                <div className="layout-pick wrap">
                  <button type="button" className={`layout-opt ${prefs.layoutPick === '' ? 'on' : ''}`} onClick={() => set({ layoutPick: '' })}>
                    <div className="layout-random">?</div><span>Random</span>
                  </button>
                  {/* a small empty table for trying out shooting */}
                  <button type="button" className={`layout-opt ${prefs.layoutPick === TEST_RANGE.id ? 'on' : ''}`} onClick={() => set({ layoutPick: TEST_RANGE.id })}>
                    <LayoutPreview layout={TEST_RANGE} width={64} />
                    <span>Test range · 24" × 30", no terrain</span>
                  </button>
                  {!allMaps && pairingMaps.map((l) => opt(l, own(l) ? `#${l.number} ${deploymentName(l.deployment)}` : `${deploymentName(l.deployment)} · ${from(l)}`))}
                </div>
                {/* all maps: choose a deployment first, then its maps are listed */}
                {allMaps && (
                  <>
                    <div className="map-filter">
                      {[...new Set(LAYOUTS.map((l) => l.deployment))].map((dep) => (
                        <button key={dep} type="button" className={`chip ${allDeploy === dep ? 'on' : ''}`} onClick={() => setAllDeploy(allDeploy === dep ? '' : dep)}>{deploymentName(dep)} <span className="tiny muted">{LAYOUTS.filter((l) => l.deployment === dep).length}</span></button>
                      ))}
                    </div>
                    {allDeploy
                      ? <div className="layout-pick wrap">{LAYOUTS.filter((l) => l.deployment === allDeploy).map((l) => opt(l, from(l)))}</div>
                      : <div className="small muted">Pick a deployment to see its maps.</div>}
                  </>
                )}
              </>
            );
          })()}
          <div className="field cl-only">
            <span id="length">Battle length</span>
            <div className="seg" role="radiogroup" aria-labelledby="length">
              {LENGTHS.map((m) => <button key={m.id} type="button" role="radio" aria-checked={prefs.rounds === m.id} className={prefs.rounds === m.id ? 'on' : ''} onClick={() => set({ rounds: m.id })}>{m.label}</button>)}
            </div>
            <span className="field-note">{LENGTHS.find((m) => m.id === prefs.rounds)?.note}</span>
          </div>
          <div className="field cl-only">
            <span id="sec-mode">Secondary Missions</span>
            <div className="seg" role="radiogroup" aria-labelledby="sec-mode">
              {SEC_MODES.map((m) => <button key={m.id} type="button" role="radio" aria-checked={prefs.secMode === m.id} className={prefs.secMode === m.id ? 'on' : ''} onClick={() => set({ secMode: m.id })}>{m.label}</button>)}
            </div>
            <span className="field-note">{SEC_MODES.find((m) => m.id === prefs.secMode)?.note}</span>
          </div>
        </section>

        {err && <div className="err" role="alert">{err}</div>}
        <div className="cta-bar">
          <button className="btn primary big wide" disabled={busy || !index || missing(0) || missing(1)} onClick={start}>{busy ? 'Setting up…' : 'Start battle'}</button>
        </div>
      </main>

      {choosing !== null && (
        <div className="tray-backdrop" onClick={() => setChoosing(null)}>
          <div className="tray" role="dialog" aria-label={`Army for ${role(choosing)}`} onClick={(e) => e.stopPropagation()}>
            <div className="tray-head">
              <span className="sheet-title grow">Army for {role(choosing)}</span>
              <button className="btn small ghost" onClick={() => setChoosing(null)}>Close</button>
            </div>
            <div className="group">
              {!choices.length && <div className="empty">No armies yet: build one from the home screen.</div>}
              {choices.map((c) => {
                const size = RULES.battleSizes.find((b) => b.id === c.list.battleSize) ?? RULES.battleSizes[0];
                const on = c.ref.id === prefs.sides[choosing].id;
                return (
                  <button key={c.ref.id} className={`pick-row ${on ? 'on' : ''}`} onClick={() => {
                    set({ sides: (choosing ? [prefs.sides[0], c.ref] : [c.ref, prefs.sides[1]]) as [ArmyRef, ArmyRef] });
                    setChoosing(null);
                  }}>
                    <Emblem factionId={c.list.factionId} sub={c.list.subfaction} />
                    <span className="pick-army-text">
                      <span className="pick-army-name">{c.list.name || 'Untitled army'}</span>
                      <span className="pick-army-meta">{factionName(c.list.factionId)} · {c.list.detachments.join(' + ') || 'No Detachment'} · <span className="num">{ptsOf(c.list)}/{size.points}</span></span>
                    </span>
                    {on && <Icon name="check" size={20} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
