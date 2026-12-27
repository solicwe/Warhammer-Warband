// A new battle: who plays (you against the bot, two players on one phone, or two bots), each side's army, the
// mission and the map. The last choices are remembered.
import { useEffect, useState, type ReactNode } from 'react';
import { deploymentName, layoutName, dispositionById, LAYOUTS, layoutById, mapsPerDeployment, TEST_RANGE, primaryFor, RULES, type DispositionId, type LayoutDef } from '../engine/config';
import { autoAttach, forChapter, listPoints, syncList } from '../engine/army';
import { createGame, listDisposition, listDispositionOptions } from '../engine/game';
import type { ArmyList, FactionData, GameState } from '../engine/types';
import { ArmyRow, armyTitle } from './ArmyRow';
import { factionName, loadFaction, useFactions, type FactionIndex } from './data';
import { Emblem } from './Emblem';
import { FactionTiles } from './FactionTiles';
import { Chip, Group, InputRow, NavHead, PickRow, Row, Seg, Sheet, Tile } from './kit';
import { LayoutPreview } from './LayoutPreview';
import { loadBattlePrefs, saveBattlePrefs, withAutoRules, type Army, type ArmyRef, type BattleMode, type BattlePrefs } from './library';

interface Props {
  armies: Army[];
  index: FactionIndex | null;
  /** another battle is in progress: starting this one ends it */
  ends: boolean;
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

const MODES: [BattleMode, string][] = [['bot', 'vs Bot'], ['hotseat', '2 Players'], ['botbot', 'Bot vs Bot']];
const SIDES = [0, 1] as const;

/** A side's army with its faction's data, each null until it is loaded (a ready-made army needs the data for its weapons and prices). */
function useSide(ref: ArmyRef, armies: Army[]) {
  const own = ref.kind === 'list' ? armies.find((a) => a.id === ref.id) : undefined;
  const id = own?.factionId ?? ref.id;
  const [data, setData] = useState<{ faction: FactionData; ready: ArmyList | null } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    loadFaction(id).then(async (faction) => {
      const ready = own ? null : (await import('./presets')).readyArmy(faction);
      if (live) setData({ faction, ready });
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [id, !own]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = data?.faction.id === id ? data : null;
  return { id, own, failed, faction: now?.faction ?? null, list: own ?? now?.ready ?? null, setReady: (ready: ArmyList) => now && setData({ ...now, ready }) };
}

export function BattleSetup({ armies, index, ends, onBack, onStart, onUpdateArmy }: Props) {
  const [prefs, setPrefs] = useState<BattlePrefs>(() => loadBattlePrefs(armies));
  useEffect(() => saveBattlePrefs(prefs), [prefs]);
  const set = (patch: Partial<BattlePrefs>) => setPrefs((p) => ({ ...p, ...patch }));
  const [choosing, setChoosing] = useState<0 | 1 | null>(null); // the side whose army is being picked
  const [allMaps, setAllMaps] = useState(false);
  const [allDeploy, setAllDeploy] = useState(''); // in All: the deployment whose maps are shown
  const [busy, setBusy] = useState(false);
  const [mapSheet, setMapSheet] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const sides = [useSide(prefs.sides[0], armies), useSide(prefs.sides[1], armies)] as const;
  const dispOptions = (i: 0 | 1): DispositionId[] => {
    const { list, faction } = sides[i];
    if (!list || !faction) return [];
    const ids = listDispositionOptions(list, faction);
    return ids.length ? ids : ['take-and-hold'];
  };
  const dispOf = (i: 0 | 1): DispositionId | null => { const { list, faction } = sides[i]; return list && faction && listDisposition(list, faction); };
  const pickDisp = (i: 0 | 1, d: DispositionId) => {
    const { own, list, setReady } = sides[i], disposition = dispositionById(d).name;
    if (own) onUpdateArmy({ ...own, disposition }); else if (list) setReady({ ...list, disposition });
  };
  const d0 = dispOf(0), d1 = dispOf(1);
  const bot = (i: 0 | 1) => prefs.mode === 'botbot' || (prefs.mode === 'bot' && i === 1);
  const armyNameOf = (i: 0 | 1) => (sides[i].list ? armyTitle(sides[i].list!, index) : factionName(index, sides[i].id));
  // "Your" and "Bot" only against the bot; two bots or two people are told apart by their army (owner, 7 Dec 2026)
  const side = (i: 0 | 1) => (prefs.mode === 'bot' ? (i === 0 ? 'Your' : 'Bot') : armyNameOf(i));
  const playerName = (i: 0 | 1) => {
    const custom = prefs.names[i] && !/^Player [12]$/i.test(prefs.names[i]) ? prefs.names[i] : null;
    const base = custom || armyNameOf(i);
    return bot(i) ? `${base} (Bot)` : base;
  };

  const start = async () => {
    const lists = [sides[0].list!, sides[1].list!];
    setBusy(true);
    setErr(null);
    try {
      const factions = await Promise.all([loadFaction(sides[0].id), loadFaction(sides[1].id)]);
      // the bot attaches its loose characters to squads, as a player would at Declare Battle Formations
      const formed = (i: 0 | 1) => { const f = forChapter(factions[i], lists[i].subfaction); const l = syncList(lists[i], f); return bot(i) ? autoAttach(l, f) : l; };
      const gone = lists.flatMap((l, i) => l.units.filter((u) => !factions[i].datasheets.some((d) => d.name === u.datasheet)).map((u) => `${armyNameOf(i as 0 | 1)}: ${u.datasheet}`));
      if (gone.length) { setErr(`Some units are not in 11th edition any more (Legends). Remove them from the army first: ${gone.join(', ')}`); return; }
      if (lists.some((l) => !l.units.length)) { setErr('An army has no units yet. Open it on the Armies page and add some, or pick another army.'); return; }
      const dz: [DispositionId, DispositionId] = [dispOf(0) ?? listDisposition(lists[0], factions[0]), dispOf(1) ?? listDisposition(lists[1], factions[1])];
      const table = layout ?? LAYOUTS[Math.floor(Math.random() * LAYOUTS.length)];
      const s = createGame({
        lists: [formed(0), formed(1)], factions: [factions[0], factions[1]],
        names: [playerName(0), playerName(1)], deploymentId: table.id, dispositions: dz, secondaryMode: prefs.secMode, maxRounds: prefs.rounds,
        bots: prefs.mode === 'botbot' ? [0, 1] : prefs.mode === 'bot' ? [1] : [],
      });
      s.botLevel = prefs.level;
      onStart(withAutoRules(s));
    } catch (e) {
      setErr(`Could not start the battle: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const pairingMaps = mapsPerDeployment(d0 ?? undefined, d1 ?? undefined);
  const layout = layoutById(prefs.layoutPick);
  const who = (i: 0 | 1) => (prefs.mode === 'hotseat' ? `Player ${i + 1}` : prefs.mode === 'botbot' ? `Bot ${i + 1}` : i ? 'Bot' : 'You');
  const level = LEVELS.find((l) => l.id === prefs.level), sec = SEC_MODES.find((m) => m.id === prefs.secMode);

  const mapTile = (id: string, picture: ReactNode, name: string, sub?: string) => <Tile key={id} on={prefs.layoutPick === id} name={name} sub={sub} onClick={() => { set({ layoutPick: id }); setMapSheet(false); }}>{picture}</Tile>;
  const map = (l: LayoutDef) => {
    const pair = `${l.matchup.map((m) => dispositionById(m).name).join(' / ')} #${l.number}`;
    return allMaps ? mapTile(l.id, <LayoutPreview layout={l} width={80} />, pair) : mapTile(l.id, <LayoutPreview layout={l} width={80} />, deploymentName(l.deployment), pair);
  };

  return (
    <div className="app">
      <NavHead title="New battle" onBack={onBack} />
      <main className="screen">
        <Seg label="Who plays" value={prefs.mode} options={MODES} onPick={(mode) => set({ mode })} />
        <div className="list">
          {SIDES.map((i) => {
            const { id, own, list, faction } = sides[i];
            return <Row key={i} lead={<Emblem factionId={id} sub={list?.subfaction} />} title={armyNameOf(i)} sub={own ? who(i) : `${who(i)}, ready-made army`} side={list && `${listPoints(list, faction ?? undefined)} pts`} next onClick={() => setChoosing(i)} />;
          })}
        </div>
        {prefs.mode === 'hotseat' && (
          <div className="list">
            {SIDES.map((i) => <InputRow key={i} label={`Player ${i + 1}`} placeholder="Name" value={prefs.names[i]} onChange={(e) => set({ names: (i ? [prefs.names[0], e.target.value] : [e.target.value, prefs.names[1]]) as [string, string] })} />)}
          </div>
        )}
        <Group note={[prefs.mode !== 'hotseat' && level?.note, sec && `${prefs.secMode === 'none' ? 'No Secondary Missions' : sec.label}: ${sec.note[0].toLowerCase()}${sec.note.slice(1)}.`].filter(Boolean).join(' ')}>
          {prefs.mode !== 'hotseat' && <PickRow label="Bot level" value={prefs.level} options={LEVELS.map((l) => [l.id, l.label] as const)} onPick={(v) => set({ level: v })} />}
          {/* a side whose detachment allows two Force Dispositions picks one here (also set in the army screen) */}
          {SIDES.map((i) => dispOptions(i).length > 1 && dispOf(i) && (
            <PickRow key={`disp${i}`} label={`${side(i)} disposition`} value={dispOf(i)!} options={dispOptions(i).map((d) => [d, dispositionById(d).name] as const)} onPick={(v) => pickDisp(i, v)} />
          ))}
          {d0 && d1 && <Row title={`${side(0)} primary`} side={primaryFor(d0, d1).name} />}
          {d0 && d1 && <Row title={`${side(1)} primary`} side={primaryFor(d1, d0).name} />}
          <Row title="Layout" side={layout ? layoutName(layout) : 'Random'} next onClick={() => setMapSheet(true)} />
          <PickRow label="Secondary Missions" value={prefs.secMode} options={SEC_MODES.map((m) => [m.id, m.label] as const)} onPick={(v) => set({ secMode: v })} />
          <PickRow label="Battle length" value={String(prefs.rounds) as '5' | '3'} options={[['5', '5 rounds'], ['3', '3 rounds']]} onPick={(v) => set({ rounds: Number(v) as BattlePrefs['rounds'] })} />
        </Group>
        {ends && <p className="note">Starting this battle ends the one in progress.</p>}
        {(err || sides[0].failed || sides[1].failed) && <p className="err" role="alert">{err ?? 'An army could not be loaded. Check the connection and open this page again.'}</p>}
      </main>
      <div className="foot-bar">
        <button type="button" className="main-btn" disabled={busy || !index || !sides[0].list || !sides[1].list} onClick={start}>{busy ? 'Setting up…' : 'Start battle'}</button>
      </div>

      {mapSheet && (
        <Sheet title="Layout" onClose={() => setMapSheet(false)}>
          <Seg label="Which layouts" value={allMaps} options={[[false, 'This pairing'], [true, 'All']]} onPick={setAllMaps} />
          <p className="hint">Chapter Approved 2026–27: {allMaps ? `all ${LAYOUTS.length} official layouts. Pick a deployment to see its maps.` : 'one official layout for each of the six deployments.'}</p>
          {/* all maps: choose a deployment first, then its maps are listed */}
          {allMaps && (
            <div className="chips">
              {[...new Set(LAYOUTS.map((l) => l.deployment))].map((dep) => (
                <Chip key={dep} on={allDeploy === dep} onClick={() => setAllDeploy(allDeploy === dep ? '' : dep)}>{deploymentName(dep)}, {LAYOUTS.filter((l) => l.deployment === dep).length}</Chip>
              ))}
            </div>
          )}
          <div className="tiles" role="radiogroup" aria-label="Layout">
            {mapTile('', <span className="layout-random">?</span>, 'Random')}
            {mapTile(TEST_RANGE.id, <LayoutPreview layout={TEST_RANGE} width={80} />, 'Test range', '24" × 30", no terrain')}
            {(allMaps ? LAYOUTS.filter((l) => l.deployment === allDeploy) : pairingMaps).map(map)}
          </div>
        </Sheet>
      )}

      {choosing !== null && (
        <Sheet title={who(choosing) === 'You' ? 'Your army' : `Army of ${who(choosing) === 'Bot' ? 'the bot' : who(choosing)}`} onClose={() => setChoosing(null)}>
          <ArmyChoice armies={armies} index={index} value={prefs.sides[choosing]} onPick={(ref) => {
            set({ sides: choosing ? [prefs.sides[0], ref] : [ref, prefs.sides[1]] });
            setChoosing(null);
          }} />
        </Sheet>
      )}
    </div>
  );
}

/** The player's own armies, and one ready-made army of each faction. */
export function ArmyChoice({ armies, index, value, onPick }: { armies: Army[]; index: FactionIndex | null; value: ArmyRef; onPick: (ref: ArmyRef) => void }) {
  const [own, setOwn] = useState(value.kind === 'list');
  const facs = useFactions(armies.map((a) => a.factionId));
  return (
    <>
      {armies.length > 0 && <Seg label="Which armies" value={own} options={[[true, 'Your armies'], [false, 'Ready-made']]} onPick={setOwn} />}
      {own ? (
        <div className="list" role="radiogroup" aria-label="Army">
          {armies.map((a) => <ArmyRow key={a.id} a={a} index={index} faction={facs[a.factionId]} on={value.kind === 'list' && a.id === value.id} onClick={() => onPick({ kind: 'list', id: a.id })} />)}
        </div>
      ) : (
        <>
          <p className="hint">A ready-made army of up to {RULES.battleSizes[0].points} points for each faction, with the weapons tournament players take.</p>
          <FactionTiles index={index} value={value.kind === 'ready' ? value.id : undefined} onPick={(f) => onPick({ kind: 'ready', id: f.id })} />
        </>
      )}
    </>
  );
}
