import { RULES } from '../../../engine/config';
import { autoApproach, consolidateMode, endConsolidateStep, markFought, objectiveTerrain, pileDistance } from '../../../engine/game';
import { polyCentroid } from '../../../engine/geometry';
import { boardUnits, engagedEnemies, isEngaged, other, unitById, unitDistance } from '../../../engine/state';
import { type Paths } from '../../Board';
import { startPaths, mergePaths } from '../shared';
import type { Battle } from '../useBattle';

export function pilePanel(g: Battle) {
  const { s, act, mode, setModeRaw, setDraft, setCheck, modeUnit, confirmMove, moveControls } = g;
    if (mode?.k !== 'pile' || !modeUnit) return null;
    const u = modeUnit;
    const cm = mode.kind === 'consolidate' ? consolidateMode(s, u) : null;
    const pileTargets = isEngaged(s, u) ? engagedEnemies(s, u) : boardUnits(s, other(u.owner)).filter((e) => unitDistance(u, e) <= RULES.pileIn.targetRange);
    const auto = () => {
      let add: Paths;
      if (cm?.mode === 'objective' && cm.objective) add = autoApproach(s, u, [], pileDistance(s, u, 'consolidate'), { objective: polyCentroid(objectiveTerrain(s, cm.objective).poly) });
      else add = autoApproach(s, u, cm ? cm.enemies : pileTargets, pileDistance(s, u, mode.kind));
      setDraft(mergePaths(startPaths(u), add));
      setCheck(null);
    };
    return (
      <>
        <div className="small"><b>{u.name}</b> · {mode.kind === 'pileIn' ? `Pile-in ${pileDistance(s, u, 'pileIn')}"${mode.overrun ? ' (Overrun)' : ''}` : `Consolidate ${pileDistance(s, u, 'consolidate')}" — mode: ${cm?.mode ?? '-'}`}</div>
        {moveControls(mode.kind === 'pileIn' ? 'pile-in' : 'consolidate', () => confirmMove(mode.kind, () => {
          if (mode.kind === 'consolidate') act((g) => { if (g.fight?.pendingConsolidate) endConsolidateStep(g); });
          if (!mode.overrun) return;
          const eng = act((g) => {
            const gu = unitById(g, u.id);
            const e = engagedEnemies(g, gu).map((x) => x.id);
            if (!e.length) markFought(g, gu, false);
            return e;
          });
          if (eng.length) setModeRaw({ k: 'fight', unitId: u.id, target: eng.length === 1 ? eng[0] : null, epic: false });
        }), <button className="btn small" onClick={auto}>Auto</button>)}
      </>
    );
}
