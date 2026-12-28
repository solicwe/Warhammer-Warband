import { hunts, profileFor } from '../engine/attack';
import type { Pool, UnitState, WeaponData, WeaponProfileData } from '../engine/types';
import { exprAverage } from '../engine/dice';
import { Seg } from './kit';

type Eff = { S?: string; AP?: string; D?: string; skill?: string };

/** Strength, AP, Damage and WS / BS after the game's rules (an Enhancement, an army rule, an aura), from the pool built
 *  for a target. Only what differs from the printed profile is returned. */
export function effectiveStats(profile: WeaponProfileData, pools?: Pool[], weapon?: string): Eff {
  const pool = pools?.find((x) => x.weapon === weapon && x.profile.name === profile.name);
  if (!pool) return {};
  const out: Eff = {};
  if (pool.skill !== null && profile.skill !== null && pool.skill !== profile.skill) out.skill = `${pool.skill}+`;
  if (pool.effS !== undefined && profile.S !== null && pool.effS !== profile.S) out.S = String(pool.effS);
  if (pool.ap !== profile.AP) out.AP = String(pool.ap);
  if (pool.damage !== profile.D && exprAverage(pool.damage) !== exprAverage(profile.D)) out.D = pool.damage;
  return out;
}

/** One number; a value a rule changed is green (better for the attacker) or red (worse), the printed one struck through. */
function Fact({ label, value, was, better }: { label: string; value: string; was?: string; better?: boolean }) {
  return (
    <span aria-label={was !== undefined ? `${label} ${value}, printed ${was}` : undefined}>
      {label} <b className={was === undefined ? undefined : better ? 'better' : 'worse'}>{value}</b>{was !== undefined && <> <s>{was}</s></>}
    </span>
  );
}

/** "Bolt rifle x5" */
export const weaponTitle = (name: string, models: number) => <>{name}{models > 0 && <small> x{models}</small>}</>;

/** The numbers of one weapon against one target: Hit, Wound, Save, Damage and what falls on average; Strength and AP when a
 *  rule changed them (owner, 1 Dec 2026: a buff must show). */
export function WeaponFacts({ p, save, slain }: { p: Pool; save: number | null; slain?: string }) {
  const pr = p.profile;
  const e = effectiveStats(pr, [p], p.weapon);
  return (
    <div className="facts">
      <Fact label="Hit" value={p.autoHit ? 'auto' : p.hitOnly ? `${p.hitOnly}${p.hitOnly < 6 ? '+' : ''}` : `${p.skill}+`} was={e.skill && pr.skill !== null ? `${pr.skill}+` : undefined} better={e.skill !== undefined && pr.skill !== null && p.skill! < pr.skill} />
      <Fact label="Wound" value={`${p.woundNeed}+`} />
      {e.S !== undefined && <Fact label="Strength" value={e.S} was={String(pr.S)} better={Number(e.S) > Number(pr.S)} />}
      {e.AP !== undefined && <Fact label="AP" value={e.AP} was={String(pr.AP)} better={Number(e.AP) < pr.AP} />}
      {save !== null && <Fact label="Save" value={save > 6 ? 'none' : `${save}+`} />}
      <Fact label="Damage" value={p.damage} was={e.D !== undefined ? pr.D : undefined} better={e.D !== undefined && exprAverage(e.D) > exprAverage(pr.D)} />
      {slain && <span><b>{slain}</b> slain</span>}
    </div>
  );
}

/** The modes of a weapon that has several (strike or sweep, frag or krak), under its name; one that may not attack this target is greyed out. */
export function WeaponMode({ w, T, picked, pick }: { w: WeaponData; T: UnitState; picked?: number; pick: (i: number) => void }) {
  return (
    <div className="weapon-mode">
      <span className="hint">{w.name}</span>
      <Seg label={`${w.name} profile`} value={profileFor(w, T, picked)} onPick={pick}
        options={w.profiles.map((p, i) => [i, p.name.replace(w.name, '').replace(/^\s*[-–]\s*/, '') || p.name, !hunts(p, T)] as const)} />
    </div>
  );
}
