import { Em } from '../../Em';
import { deploymentById, dispositionById, MISSIONS, primaryById, secondaryById, type DispositionId } from '../../../engine/config';
import { claimSecondary, swapSecondary, chooseFixedSecondaries } from '../../../engine/game';
import { roundsText } from '../../RollOverlay';
import { lastRound } from '../../../engine/state';
import { PlayerId } from '../../../engine/types';
import type { Battle } from '../useBattle';

export function missionsSheet(g: Battle) {
  const { s, act, bots, setShowMissions, traySwipeStart, flash, U } = g;
    const L = deploymentById(s.deploymentId);
    const whenTh: Record<string, string> = { endOfYourTurn: 'end of your turn', endOfYourCommandPhase: 'end of your Command phase (last round: end of turn)', endOfBattle: 'end of the battle', endOfAnyTurn: 'end of every turn' };
    return (
      <div className="tray-backdrop" onClick={() => setShowMissions(false)}>
        <div className="tray has-swipe-handle" onClick={(e) => e.stopPropagation()}>
          <button className="tray-swipe-zone" aria-label="Close mission sheet" onClick={() => setShowMissions(false)} onPointerDown={(e) => {
            if (e.pointerType === 'mouse') return;
            traySwipeStart.current = { id: e.pointerId, y: e.clientY };
            e.currentTarget.setPointerCapture(e.pointerId);
          }} onPointerUp={(e) => {
            const start = traySwipeStart.current;
            traySwipeStart.current = null;
            if (start?.id === e.pointerId && e.clientY - start.y > 55) setShowMissions(false);
          }} onPointerCancel={() => { traySwipeStart.current = null; }} />
          <div className="sheet-title">Mission</div>
          <div className="small muted">{L.name} · Layout {L.matchup.map((m) => dispositionById(m).name).join(' vs ')} #{L.number} · {s.objectives.length} objectives</div>
          {s.players.map((P, i) => {
            const p = i as PlayerId;
            const prim = primaryById(P.primaryId);
            const disp = dispositionById(P.disposition as DispositionId);
            const M = P.mission;
            const notes = [
              M?.trapped?.length ? `trapped ${M.trapped.length}` : null,
              M?.decoyed?.length ? `decoyed ${M.decoyed.length}` : null,
              M?.consecrated?.length ? `consecrated ${M.consecrated.length}` : null,
              M?.triangulated?.length ? `triangulated ${M.triangulated.length}` : null,
              M?.condemned?.length ? `condemned: ${M.condemned.map((id) => U(id).name).join(', ')}` : null,
              s.markers?.filter((m) => m.owner === p).length ? `operation marker ${s.markers.filter((m) => m.owner === p).length}` : null,
            ].filter(Boolean);
            const act0 = prim.action ? MISSIONS.actions[prim.action] : undefined;
            return (
              <div key={i} className={`card side ${i ? 's1' : ''}`}>
                <div className="row">
                  <span className="disp-chip" style={{ background: disp.color }}>{disp.name}</span>
                  <b className="grow">{P.name}</b>
                  <span className="small">{P.vp} / 45 VP</span>
                </div>
                <div style={{ fontWeight: 700 }}>Primary: {prim.name}</div>
                {prim.scoring.map((r) => (
                  <div key={r.text + r.rounds} className="small prim-row">
                    <span className="tiny muted">{roundsText(r.rounds, lastRound(s))} · {whenTh[r.when]}</span>
                    <div>{r.text} {r.tiers ? '' : r.vp > 0 ? <b>{r.vp}VP</b> : null}{r.bonus ? <span className="muted"> {r.bonusText ?? ''} (+{r.bonus.vp})</span> : null}</div>
                  </div>
                ))}
                {act0 && <div className="tiny"><b>Action: {act0.name}</b> — {act0.text}</div>}
                {notes.length > 0 && <div className="tiny muted">Status: {notes.join(' · ')}</div>}
                {P.secMode !== 'none' && (() => {
                  const fixedPicking = P.secMode === 'fixed' && P.secActive.length < 2;
                  return (
                    <div className="sec-block">
                      <div className="row"><b className="grow">Secondary ({P.secMode === 'tactical' ? 'Tactical' : 'Fixed'})</b><span className="small">{P.secVp} VP</span></div>
                      {fixedPicking && !bots.includes(p) && (
                        <>
                          <div className="small muted">Select 2 Fixed Missions (for the whole battle)</div>
                          <div className="row wrap">
                            {MISSIONS.secondaries.filter((x) => x.fixed).map((x) => (
                              <button key={x.id} className="btn small" onClick={() => act((g) => chooseFixedSecondaries(g, p, [...g.players[p].secActive, x.id]))} disabled={P.secActive.includes(x.id)}>{x.name}</button>
                            ))}
                          </div>
                        </>
                      )}
                      {!fixedPicking && P.secActive.length === 0 && <div className="small muted">{P.secMode === 'tactical' ? 'Cards are drawn up to 2 at the start of your Command phase' : '—'}</div>}
                      {!fixedPicking && P.secActive.map((id) => {
                        const d = secondaryById(id);
                        const extra = id === 'beacon' && P.sec.beacon ? `beacon: ${U(P.sec.beacon).name}` : id === 'a-tempting-target' && P.sec.temptingTarget ? `tempting target: objective ${s.objectives.findIndex((o) => o.id === P.sec.temptingTarget) + 1}` : id === 'burden-of-trust' ? `guarding ${P.sec.guards.length} objective(s)` : '';
                        return (
                          <div key={id} className="sec-card">
                            <div className="row"><b className="grow">{d.name}</b><span className="tiny muted">{d.when}</span></div>
                            <div className="small"><Em text={d.text} /></div>
                            {extra && <div className="tiny muted">{extra}</div>}
                            <div className="row" style={{ marginTop: 6 }}>
                              <span className="tiny muted grow">Scored automatically{P.secMode === 'fixed' ? ` · ${P.secFixedVp[id] ?? 0}/20 so far` : ''}</span>
                              {P.secMode === 'tactical' && !bots.includes(p) && !P.secSwapUsed && s.active === p && s.phase === 'command' && P.cp >= 1 && <button className="btn small ghost" onClick={() => act((g) => swapSecondary(g, p, id))}>New Orders 1CP</button>}
                            </div>
                            {!bots.includes(p) && (
                              <details className="tiny">
                                <summary>Score manually (if the app could not check it)</summary>
                                <div className="row wrap">{[1, 2, 3, 4, 5].map((v) => <button key={v} className="btn small ghost" onClick={() => { const got = act((g) => claimSecondary(g, p, id, v)); flash(`+${got} VP`); }}>+{v}</button>)}</div>
                              </details>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            );
          })}
          <div className="tiny muted">Primary: up to 15 VP per round, 45 total · Secondary: up to 15 VP per round, 45 total (Fixed: up to 20 per card)</div>
          <button className="btn" onClick={() => setShowMissions(false)}>Close</button>
        </div>
      </div>
    );
}
