import React from 'react';
import type { Pool, WeaponData, WeaponProfileData } from '../engine/types';
import { exprAverage } from '../engine/dice';
import { Icon } from './Icon';

export interface WeaponFireModePanelProps {
  hasCQ: boolean;
  smode: string;
  firedAny: boolean;
  useCQ: boolean;
  nonCqWeapons: Map<string, WeaponData>;
  cqWeapons: Map<string, WeaponData>;
  multi: WeaponData[];
  profileChoices: Record<string, number>;
  /** weapons with one profile: listed as plain cards (nothing to choose) */
  plain?: WeaponData[];
  /** the pools built for a target: stats the game's rules changed (an Enhancement's +1 Damage) show in colour */
  pools?: Pool[];
  onSelectCQ: (useCQ: boolean) => void;
  onSelectProfile: (weaponName: string, profileIndex: number, profileName: string) => void;
}

type Eff = { S?: string; AP?: string; D?: string; skill?: string };

/** The class that colours a weapon trait badge (styles/weapons.css). */
function kwClass(kw: string): string {
  const k = kw.toLowerCase().replace(/[[\]]/g, '').trim();
  if (k.includes('hazardous') || k.includes('devastating')) return 'wk-bad';
  if (k.includes('close-quarters') || k.includes('lethal')) return 'wk-info';
  if (k.includes('assault')) return 'wk-good';
  if (k.includes('torrent') || k.includes('ignores cover')) return 'wk-calm';
  if (k.includes('heavy') || k.includes('blast') || k.includes('rapid fire')) return 'wk-warn';
  return 'wk-plain';
}

/** Strength, AP and Damage after the game's rules (an Enhancement, an army rule), from the pool built for a target. */
export function effectiveStats(profile: WeaponProfileData, pools?: Pool[], weapon?: string): Eff {
  const pool = pools?.find((x) => x.weapon === weapon && x.profile.name === profile.name);
  if (!pool) return {};
  const out: Eff = {};
  if (pool.skill !== null && profile.skill !== null && pool.skill !== profile.skill) out.skill = `${pool.skill}+`; // WS / BS: a rule or aura moved it
  if (pool.effS !== undefined && profile.S !== null && pool.effS !== profile.S) out.S = String(pool.effS);
  if (pool.ap !== profile.AP) out.AP = String(pool.ap);
  if (pool.damage !== profile.D && exprAverage(pool.damage) !== exprAverage(profile.D)) out.D = pool.damage;
  return out;
}

/** One stat box: a changed value in green (better for the attacker) or red (worse), the printed value struck through under it. */
function StatBox({ label, value, now, better }: { label: string; value: string; now?: string; better?: boolean }) {
  return (
    <div className="wstat" title={now !== undefined ? `${label} ${now} (printed ${value})` : undefined} aria-label={now !== undefined ? `${label} ${now}, printed ${value}` : undefined}>
      <span className="wstat-label">{label}</span>
      <b className={`wstat-value ${now === undefined ? '' : better ? 'stat-better' : 'stat-worse'}`}>{now ?? value}</b>
      {now !== undefined && <s className="wstat-was">{value}</s>}
    </div>
  );
}

/** Compact stat row for a weapon profile */
export const MiniStatGrid = React.memo(function MiniStatGrid({ profile, eff }: { profile: WeaponProfileData; eff?: Eff }) {
  const rangeStr = profile.range === 'Melee' ? 'Melee' : `${profile.range}"`;
  const skillStr = profile.skill ? `${profile.skill}+` : 'N/A';
  const strStr = profile.S !== null && profile.S !== undefined ? String(profile.S) : '-';
  const betterSkill = eff?.skill !== undefined && profile.skill !== null && parseInt(eff.skill, 10) < profile.skill; // a lower number is better
  const betterS = eff?.S !== undefined && Number(eff.S) > Number(strStr);
  const betterAP = eff?.AP !== undefined && Number(eff.AP) < profile.AP;
  const betterD = eff?.D !== undefined && exprAverage(eff.D) > exprAverage(profile.D);

  return (
    <div className="wstats">
      <StatBox label="Range" value={rangeStr} />
      <StatBox label="A" value={profile.A} />
      <StatBox label={profile.range === 'Melee' ? 'WS' : 'BS'} value={skillStr} now={eff?.skill} better={betterSkill} />
      <StatBox label="S" value={strStr} now={eff?.S} better={betterS} />
      <StatBox label="AP" value={String(profile.AP)} now={eff?.AP} better={betterAP} />
      <StatBox label="D" value={profile.D} now={eff?.D} better={betterD} />
    </div>
  );
});

/** Keyword badges row */
export const KeywordBadges = React.memo(function KeywordBadges({ abilities }: { abilities: string[] }) {
  if (!abilities || !abilities.length) return null;
  return (
    <div className="wkeys">
      {abilities.map((a, i) => {
        const clean = a.toUpperCase().startsWith('[') ? a.toUpperCase() : `[${a.toUpperCase()}]`;
        return <span key={i} className={`wkey ${kwClass(clean)}`}>{clean}</span>;
      })}
    </div>
  );
});

/** A tappable card that is either picked or not (a fire mode, a weapon profile). */
function ChoiceCard({ picked, onPick, children }: { picked: boolean; onPick: () => void; children: React.ReactNode }) {
  return (
    <div
      className={`wcard ${picked ? 'on' : ''}`}
      role="button"
      tabIndex={0}
      aria-pressed={picked}
      onClick={onPick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onPick(); }}
    >
      {picked && <span className="wcard-tick"><Icon name="check" size={13} /></span>}
      {children}
    </div>
  );
}

/** One weapon (name, stats, keywords) inside a card. */
function WeaponBlock({ w, pools, icon }: { w: WeaponData; pools?: Pool[]; icon?: boolean }) {
  const p = w.profiles[0];
  return (
    <div className="wblock">
      <div className="wblock-name">{icon && <Icon name={p.range === 'Melee' ? 'fight' : 'shoot'} size={14} />} {w.name}</div>
      <MiniStatGrid profile={p} eff={effectiveStats(p, pools, w.name)} />
      <KeywordBadges abilities={p.abilities} />
    </div>
  );
}

export const WeaponFireModePanel = React.memo(function WeaponFireModePanel({
  hasCQ,
  smode,
  firedAny,
  useCQ,
  nonCqWeapons,
  cqWeapons,
  multi,
  profileChoices,
  plain = [],
  pools,
  onSelectCQ,
  onSelectProfile,
}: WeaponFireModePanelProps) {
  const showModeSwitch = hasCQ && smode !== 'closeQuarters' && !firedAny;
  const showMultiProfiles = multi.length > 0;

  if (!showModeSwitch && !showMultiProfiles && !plain.length) return null;

  return (
    <div className="weapon-fire-mode-panel">
      {/* 1. Fire mode: standard weapons or pistols, not both */}
      {showModeSwitch && (
        <div className="wsection">
          <div className="wsection-head">Fire mode <span className="wsection-note">(models shoot standard weapons or pistols, not both)</span></div>
          <div className="wcards">
            <ChoiceCard picked={!useCQ} onPick={() => onSelectCQ(false)}>
              <div className="wcard-title"><b>Standard weapons</b><span className="wtag">Default</span></div>
              <div className="wblock">
                <span className="wblock-label">Equipped weapons:</span>
                {[...nonCqWeapons.keys()].join(', ') || 'Ranged weaponry'}
              </div>
            </ChoiceCard>
            <ChoiceCard picked={useCQ} onPick={() => onSelectCQ(true)}>
              <div className="wcard-title"><b>Pistols</b><span className="wkey wk-info">[CLOSE-QUARTERS]</span></div>
              {[...cqWeapons.values()].map((w) => <WeaponBlock key={w.name} w={w} pools={pools} />)}
            </ChoiceCard>
          </div>
        </div>
      )}

      {/* 1b. Weapons with one profile: nothing to choose, so a plain card */}
      {plain.length > 0 && (
        <div className="wcards">
          {plain.map((w) => <WeaponBlock key={w.name} w={w} pools={pools} icon />)}
        </div>
      )}

      {/* 2. A weapon with several profiles: pick one */}
      {showMultiProfiles && multi.map((w) => {
        const curIdx = Math.min(profileChoices[w.name] ?? 0, w.profiles.length - 1);
        return (
          <div key={w.name} className="wsection">
            <div className="wsection-head">
              <Icon name={w.profiles[0]?.range === 'Melee' ? 'fight' : 'shoot'} size={14} /> <b>{w.name}</b> — select profile:
            </div>
            <div className="wcards">
              {w.profiles.map((p: WeaponProfileData, idx: number) => (
                <ChoiceCard key={p.name} picked={curIdx === idx} onPick={() => onSelectProfile(w.name, idx, p.name ?? `Profile ${idx + 1}`)}>
                  <div className="wcard-title"><b>{p.name}</b>{curIdx === idx && <span className="wtag">Active</span>}</div>
                  <MiniStatGrid profile={p} eff={effectiveStats(p, pools, w.name)} />
                  <KeywordBadges abilities={p.abilities} />
                </ChoiceCard>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
});
