import { RitualPanel } from '../../RitualPanel';
import type { Battle } from '../useBattle';

export function ritualPanel(g: Battle) {
  const { s, act, rolling, setSel, flash, rit, setRit, ritCasters, ritActiveCaster, ritActiveLeft, ritActiveRitual, ritActiveTargets } = g;
  return (
    <RitualPanel s={s} act={act} flash={flash} setSel={setSel} rit={rit} setRit={setRit} casters={ritCasters}
      caster={ritActiveCaster} left={ritActiveLeft} ritual={ritActiveRitual} targets={ritActiveTargets} rolling={rolling} />
  );
}
