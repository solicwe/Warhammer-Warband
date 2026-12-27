// A game on a real table: who plays, the mission and its map, the roll-offs, then one page a turn, and the result.
// Every change is saved (model.ts), so leaving and coming back finds the game where it was.
import { useEffect, useState } from 'react';
import { MISSIONS, RULES, deploymentName, layoutName, primaryFor } from '../../engine/config';
import { whose } from '../../engine/text';
import { saveBattleLog } from '../../services/storage';
import { factionName, type FactionIndex } from '../data';
import { Emblem } from '../Emblem';
import { FactionTiles } from '../FactionTiles';
import { Icon } from '../icons/Icon';
import { Chip, Group, InputRow, NavHead, PickRow, Row, Seg, Sheet, Tile, Toggle } from '../kit';
import { LayoutPreview } from '../LayoutPreview';
import { Die } from '../RollOverlay';
import { play } from '../sound/player';
import { ZoomBox } from '../ZoomBox';
import { ResultPage, RoundPage, ScoreSheet, type PageProps } from './Rounds';
import {
  END_OF_BATTLE, SIDES, cpOf, isStarted, loadMatch, mapOf, mapsOf, nameOf, newMatch, nextStep, patchPlayer, prevStep, saveMatch, startBattle, tally, turnPlayer,
  type Match, type PlayerIdx,
} from './model';

const SETUP = ['players', 'mission', 'rolloffs'] as const;
const TITLE = { players: 'Players', mission: 'Mission', rolloffs: 'Roll-offs', result: 'Result' };

export function TabletopGame({ index, onBack }: { index: FactionIndex | null; onBack: () => void }) {
  const [m, set] = useState<Match>(() => loadMatch() ?? newMatch());
  useEffect(() => saveMatch(m), [m]);
  const [sheet, setSheet] = useState<'score' | 'map' | null>(null);
  const step = SETUP.indexOf(m.stage as (typeof SETUP)[number]); // -1 once the battle has begun
  const ready = m.stage !== 'rolloffs' || (m.attacker !== null && m.first !== null);

  const save = () => {
    const [a, b] = SIDES.map((p) => tally(m, p).total), l = mapOf(m);
    saveBattleLog({
      id: m.id, timestamp: Date.now(), mode: 'tabletop', title: 'Tabletop', layoutName: `Layout ${l.number} (${deploymentName(l.deployment)})`,
      players: SIDES.map((p) => ({ name: nameOf(m, p), faction: m.players[p].faction, disposition: m.players[p].disposition, score: [a, b][p], cp: cpOf(m, p), isWinner: p ? b > a : a > b })),
      turn: 5, maxTurns: 5, summary: `${a} : ${b}`,
    });
    saveMatch({ ...m, saved: true });
    onBack();
  };
  const next = () => {
    play('press');
    if (m.stage === 'result') save();
    else if (m.stage !== 'rolloffs') set(step < 0 ? nextStep(m) : { ...m, stage: SETUP[step + 1] });
    else set(isStarted(m) ? { ...m, stage: m.round >= END_OF_BATTLE ? 'result' : 'round' } : startBattle(m));
  };
  const back = () => {
    play('press');
    if (step > 0) set({ ...m, stage: SETUP[step - 1] });
    else set(m.stage === 'round' && m.round === 1 && m.turn === 0 ? { ...m, stage: 'rolloffs' } : prevStep(m));
  };
  const nextLabel = m.stage === 'result' ? 'Save the result'
    : m.stage === 'rolloffs' ? (isStarted(m) ? 'Back to the battle' : 'Start round 1')
      : step >= 0 ? TITLE[SETUP[step + 1]]
        : m.turn === 0 ? `${whose(nameOf(m, turnPlayer(m) ? 0 : 1))} turn` : m.round < 5 ? `Round ${m.round + 1}` : 'Result';

  const page = { m, set };
  return (
    <div className="app">
      <NavHead title={m.stage === 'round' ? `Round ${m.round} of 5` : TITLE[m.stage]} onBack={onBack}>
        {step < 0 && <button type="button" className="round-btn" aria-label="Score" onClick={() => setSheet('score')}><Icon name="victory" size={20} /></button>}
      </NavHead>
      <main className="screen" key={`${m.stage}|${m.round}|${m.turn}`}>
        {m.stage === 'players' && <PlayersPage {...page} index={index} />}
        {m.stage === 'mission' && <MissionPage {...page} onMap={() => setSheet('map')} />}
        {m.stage === 'rolloffs' && <RollOffsPage {...page} onMap={() => setSheet('map')} />}
        {m.stage === 'round' && <RoundPage {...page} />}
        {m.stage === 'result' && <ResultPage {...page} />}
      </main>
      <div className="foot-bar">
        {step !== 0 && <button type="button" className="second-btn" onClick={back}>Back</button>}
        <button type="button" className="main-btn" disabled={!ready} onClick={next}><span>{nextLabel}</span>{!ready && <small>Choose the Attacker and who goes first</small>}</button>
      </div>
      {sheet === 'score' && <ScoreSheet {...page} map={layoutName(mapOf(m))} onMap={() => setSheet('map')} onClose={() => setSheet(null)} />}
      {sheet === 'map' && <MapSheet {...page} pick={step >= 0} onClose={() => setSheet(null)} />}
    </div>
  );
}

function PlayersPage({ m, set, index }: PageProps & { index: FactionIndex | null }) {
  const [picking, setPicking] = useState<PlayerIdx | null>(null);
  return (
    <>
      {SIDES.map((p) => (
        <Group key={p} title={`Player ${p + 1}`}>
          <InputRow label="Name" value={m.players[p].name} placeholder={`Player ${p + 1}`} maxLength={24} onChange={(e) => set((x) => patchPlayer(x, p, { name: e.target.value }))} />
          <Row lead={<Emblem factionId={m.players[p].faction} size={32} />} title="Faction" side={factionName(index, m.players[p].faction)} next onClick={() => setPicking(p)} />
          <Toggle label={`Battle Ready army, ${RULES.battleReadyVp} VP`} on={m.players[p].battleReady} onFlip={(battleReady) => set((x) => patchPlayer(x, p, { battleReady }))} />
        </Group>
      ))}
      {picking !== null && (
        <Sheet title={`Faction of ${nameOf(m, picking)}`} onClose={() => setPicking(null)}>
          <FactionTiles index={index} value={m.players[picking].faction} onPick={(f) => { set((x) => patchPlayer(x, picking, { faction: f.id })); setPicking(null); }} />
        </Sheet>
      )}
    </>
  );
}

function MissionPage({ m, set, onMap }: PageProps & { onMap: () => void }) {
  const fixed = MISSIONS.secondaries.filter((c) => c.fixed);
  return (
    <>
      {SIDES.map((p) => {
        const pl = m.players[p];
        return (
          <Group key={p} title={nameOf(m, p)}>
            <PickRow label="Force Disposition" value={pl.disposition} options={MISSIONS.forceDispositions.map((d) => [d.id, d.name] as const)} onPick={(disposition) => set((x) => patchPlayer(x, p, { disposition }))} />
            <Row title="Primary Mission" side={primaryFor(pl.disposition, m.players[p ? 0 : 1].disposition).name} />
            <PickRow label="Secondary Missions" value={pl.mode} options={[['tactical', 'Tactical'], ['fixed', 'Fixed']]} onPick={(mode) => set((x) => patchPlayer(x, p, { mode }))} />
            {pl.mode === 'fixed' && SIDES.map((i) => (
              <PickRow key={i} label={i ? 'Second card' : 'First card'} value={pl.fixed[i]} options={fixed.filter((c) => c.id !== pl.fixed[i ? 0 : 1]).map((c) => [c.id, c.name] as const)}
                onPick={(id) => set((x) => patchPlayer(x, p, { fixed: i ? [pl.fixed[0], id] : [id, pl.fixed[1]] }))} />
            ))}
          </Group>
        );
      })}
      <Group title="Table" note="The two dispositions decide both Primary Missions and which six maps can be played."><Row title="Map" side={layoutName(mapOf(m))} next onClick={onMap} /></Group>
    </>
  );
}

function RollOffsPage({ m, set, onMap }: PageProps & { onMap: () => void }) {
  return (
    <>
      <RollOff title="Attacker" note="The winner decides who is the Attacker. The Defender picks a side and deploys first." m={m} value={m.attacker} onPick={(attacker) => set((x) => ({ ...x, attacker }))} />
      <RollOff title="First turn" note="The winner takes the first turn." m={m} value={m.first} onPick={(first) => set((x) => ({ ...x, first }))} />
      <div className="list"><Row title="Map" side={layoutName(mapOf(m))} next onClick={onMap} /></div>
    </>
  );
}

function RollOff({ title, note, m, value, onPick }: { title: string; note: string; m: Match; value: PlayerIdx | null; onPick: (p: PlayerIdx) => void }) {
  const [dice, setDice] = useState<[number, number] | null>(null);
  const roll = () => {
    const d6 = () => 1 + Math.floor(Math.random() * 6);
    let a = d6(), b = d6();
    while (a === b) { a = d6(); b = d6(); }
    play('dice');
    setDice([a, b]);
    onPick(a > b ? 0 : 1);
  };
  return (
    <Group plain title={title} side={<Chip onClick={roll}>Roll for it</Chip>} note={note}>
      {dice && <div className="dice-pair" aria-live="polite">{SIDES.map((p) => <span key={p} className={value === p ? undefined : 'lost'} aria-label={`${nameOf(m, p)} rolled ${dice[p]}`}><Die v={dice[p]} size={52} /></span>)}</div>}
      <Seg label={title} value={value} options={SIDES.map((p) => [p, <span>{nameOf(m, p)}</span>] as const)} onPick={onPick} />
    </Group>
  );
}

/** The map as it is set up on the table; before the battle also the choice between the pairing's six. */
function MapSheet({ m, set, pick, onClose }: PageProps & { pick: boolean; onClose: () => void }) {
  const [measure, setMeasure] = useState(true);
  const map = mapOf(m);
  return (
    <Sheet title={layoutName(map)} onClose={onClose}>
      {pick && (
        <div className="tiles" role="radiogroup" aria-label="Map">
          {mapsOf(m).map((l) => <Tile key={l.id} on={l.id === map.id} name={deploymentName(l.deployment)} onClick={() => set((x) => ({ ...x, layoutId: l.id }))}><LayoutPreview layout={l} width={48} /></Tile>)}
        </div>
      )}
      <ZoomBox><LayoutPreview layout={map} width={Math.min(380, window.innerWidth - 56)} showMeasurements={measure} /></ZoomBox>
      <div className="list">
        <Row title="Attacker" side={`${map.attackerEdge} edge`} />
        <Row title="Defender" side={`${map.defenderEdge} edge`} />
        <Toggle label="Distances from the table edge" on={measure} onFlip={setMeasure} />
      </div>
    </Sheet>
  );
}
