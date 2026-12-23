import type { ReactNode } from 'react';
import type { Pool, WeaponProfileData } from '../engine/types';
import { exprAverage } from '../engine/dice';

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

/** One chip; a value a rule changed is green (better for the attacker) or red (worse), the printed one struck through. */
function Chip({ label, value, was, better }: { label: string; value: string; was?: string; better?: boolean }) {
  return (
    <span aria-label={was !== undefined ? `${label} ${value}, printed ${was}` : undefined}>
      {label} <b className={was === undefined ? '' : better ? 'stat-better' : 'stat-worse'}>{value}</b>{was !== undefined && <s className="wstat-was">{was}</s>}
    </span>
  );
}

/** The numbers of one weapon against one target (the weapons sheet, p1-weapons): Hit, Wound, Save, Damage, and S / AP
 *  when a rule changed them (owner, 1 Dec 2026: a buff must show on the card). */
export function WeaponChips({ p, save, children }: { p: Pool; save: number | null; children?: ReactNode }) {
  const pr = p.profile;
  const e = effectiveStats(pr, [p], p.weapon);
  return (
    <div className="wpn-chips">
      <Chip label="Hit" value={p.autoHit ? 'auto' : p.hitOnly ? `${p.hitOnly}${p.hitOnly < 6 ? '+' : ''}` : `${p.skill}+`} was={e.skill && pr.skill !== null ? `${pr.skill}+` : undefined} better={e.skill !== undefined && pr.skill !== null && p.skill! < pr.skill} />
      <Chip label="Wound" value={`${p.woundNeed}+`} />
      {e.S !== undefined && <Chip label="Strength" value={e.S} was={String(pr.S)} better={Number(e.S) > Number(pr.S)} />}
      {e.AP !== undefined && <Chip label="AP" value={e.AP} was={String(pr.AP)} better={Number(e.AP) < pr.AP} />}
      {save !== null && <Chip label="Save" value={save > 6 ? 'none' : `${save}+`} />}
      <Chip label="Damage" value={p.damage} was={e.D !== undefined ? pr.D : undefined} better={e.D !== undefined && exprAverage(e.D) > exprAverage(pr.D)} />
      {children}
    </div>
  );
}
