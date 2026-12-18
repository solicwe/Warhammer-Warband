import { KEYS, readText } from '../../services/storage';
import { type ShootMode } from '../../engine/attack';
import { type Effect } from '../../rules-engine/effects';
import { type Intent } from '../../ai/botLook';
import { RITUALS } from '../../factions/rituals';
import { alive } from '../../engine/state';
import type { BuffKind, GameState, PlayerId, Pt, UnitState } from '../../engine/types';
import { type Paths } from '../Board';
import { Portrait, unitToken } from '../Tokens';
import { modelPortraitKeyFor } from '../portraits';

export const RITUAL_NAMES = new Set(RITUALS.map((r) => r.name));

export type FxLevel = 'full' | 'short' | 'off';
export const loadFxLevel = (): FxLevel => { const v = readText(KEYS.fx); return v === 'short' || v === 'off' ? v : 'full'; };

/** The models that can throw Explosives: those with the EXPLOSIVES/GRENADES keyword, else (the unit has it) every model. */
export const explosiveModels = (u: UnitState) => {
  const ms = alive(u);
  const kw = ms.filter((m) => m.keywords.some((k) => k === 'GRENADES' || k === 'EXPLOSIVES'));
  return kw.length ? kw : ms;
};

export type Mode =
  | { k: 'place'; unitId: string; how: 'deploy' | 'infiltrate' | 'ingress' | 'deepStrike' | 'disembark'; rapid?: boolean | 'free'; transportId?: string }
  | { k: 'move'; unitId: string; kind: 'normal' | 'advance' | 'fallback' | 'scout' | 'extra' | 'surge'; fly: boolean }
  | { k: 'shoot'; unitId: string; smode: ShootMode; target: string | null; useCQ: boolean; profile: Record<string, number>; overwatch?: boolean; skip?: string[] }
  | { k: 'charge'; unitId: string; targets: string[]; fly?: boolean; heroic?: 'leap' | 'fray' }
  | { k: 'pile'; unitId: string; kind: 'pileIn' | 'consolidate'; overrun?: boolean }
  | { k: 'fight'; unitId: string; target: string | null; weapon?: string; epic: boolean; profile?: Record<string, number>; split?: boolean }
  | { k: 'explosives'; unitId: string; target: string | null }
  | { k: 'crush'; unitId: string }
  | { k: 'deathstrike-target'; unitId: string };

export const PHASE_TH: Record<string, string> = {
  deploy: 'DEPLOYMENT', command: 'COMMAND', movement: 'MOVEMENT', shooting: 'SHOOTING', charge: 'CHARGE', fight: 'FIGHT', gameover: 'GAME OVER', formations: 'FORMATIONS',
};

export const BUFFS: { kind: BuffKind; label: string }[] = [
  { kind: 'hit+1', label: '+1 Hit' }, { kind: 'hit-1', label: '−1 Hit' }, { kind: 'rerollHits1', label: 'Re-roll Hit 1' }, { kind: 'rerollHits', label: 'Re-roll Hits' },
  { kind: 'wound+1', label: '+1 Wound' }, { kind: 'rerollWounds1', label: 'Re-roll Wound 1' }, { kind: 'rerollWounds', label: 'Re-roll Wounds' },
  { kind: 'ap+1', label: '+1 AP' }, { kind: 'lethal', label: 'Lethal Hits' }, { kind: 'sustained1', label: 'Sustained 1' }, { kind: 'devastating', label: 'Dev Wounds' },
  { kind: 'ignoresCover', label: 'Ignores Cover' }, { kind: 'save+1', label: '+1 Save' }, { kind: 'fnp5', label: 'FNP 5+' }, { kind: 'fnp6', label: 'FNP 6+' }, { kind: 'damage-1', label: '−1 Damage' },
];

export const startPaths = (u: UnitState): Paths => new Map(alive(u).map((m) => [m.id, [{ x: m.x, y: m.y }, { x: m.x, y: m.y }]]));
export const placePaths = (pos: Map<string, Pt>): Paths => new Map([...pos].map(([id, p]) => [id, [p]]));
export const lastPos = (d: Paths): Map<string, Pt> => new Map([...d].map(([id, p]) => [id, p[p.length - 1]]));
export const mergePaths = (base: Paths, add: Paths): Paths => { const o = new Map(base); for (const [k, v] of add) o.set(k, v); return o; };
export const pName = (s: GameState, p: PlayerId) => {
  const pl = s.players[p];
  if (!pl) return p === 0 ? 'Side 1' : 'Side 2';
  if (pl.listName && pl.listName.trim()) return pl.listName;
  if (pl.name && !/^Player [12]$/i.test(pl.name) && !/^(Red|Blue) Bot$/i.test(pl.name)) return pl.name.replace(/ \(Bot\)$/, '').replace(/ Bot$/, '');
  return pl.factionName || (p === 0 ? 'Side 1' : 'Side 2');
};
/** What the look worker answers: progress while it plays the ways out, then the style. */
export type LookMsg = { id: number; name?: string; values?: Record<string, number>; intents?: Intent[]; progress?: { name: string; value: number; done: number; total: number } };

export const sg = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);
/** Short "+1 Hit" tags for an effect on a unit, and whether it helps that unit. */
export function fxTags(e: Effect): [string, boolean][] {
  const o: [string, boolean][] = [];
  const att = e.attack === 'melee' ? ' melee' : e.attack === 'ranged' ? ' shoot' : '';
  const num = (v: number | undefined, name: string, goodUp = true) => { if (v) o.push([`${sg(v)} ${name}`, (v > 0) === goodUp]); };
  num(e.hit, `Hit${att}`); num(e.wound, `Wound${att}`); num(e.ap, 'AP'); num(e.strength, 'S'); num(e.attacks, 'A'); num(e.damage, 'D');
  num(e.move, 'M'); num(e.ld, 'Ld'); num(e.oc, 'OC'); num(e.toughness, 'T'); num(e.chargeBonus, 'Charge');
  if (e.reroll) o.push([`Re-roll${att}`, true]);
  for (const a of e.abilities ?? []) if (a !== 'psychic') o.push([a.replace(/\b\w/g, (c) => c.toUpperCase()), true]);
  const d = e.defend;
  if (d) {
    if (d.hit) o.push([`${sg(d.hit)} to be hit`, d.hit < 0]);
    if (d.wound) o.push([`${sg(d.wound)} to be wounded`, d.wound < 0]);
    if (d.ap) o.push([`AP ${sg(-d.ap)} vs it`, d.ap > 0]);
    if (d.damage) o.push(['−1 D vs it', true]);
    if (d.inv) o.push([`${d.inv}+ inv`, true]);
    if (d.fnp) o.push([`FNP ${d.fnp}+`, true]);
    if (d.save) o.push([`${sg(d.save)} Sv`, d.save > 0]);
    if (d.cover) o.push(['Cover', true]);
  }
  if (e.fightsFirst) o.push(['Fights first', true]);
  if (e.stealth) o.push(['Stealth', true]);
  if (e.loneOperative) o.push(['Lone Op', true]);
  if (e.cannotFallBack) o.push(['No Fall Back', false]);
  if (e.noOverwatch) o.push(['No Overwatch', false]);
  if (e.grounded) o.push(['Grounded', false]);
  if (e.fightOnDeath) o.push([`Fight on death ${e.fightOnDeath}+`, true]);
  if (e.pileIn) o.push([`Pile in ${e.pileIn}"`, true]);
  if (e.critHitOn) o.push([`Crit hit ${e.critHitOn}+`, true]);
  return o;
}
export const PACT_BONUSES = 'Pact bonuses: 1+ re-roll Hit 1s, 3+ re-roll Wound 1s, 5+ [LETHAL HITS] + [SUSTAINED HITS 1] in melee, 7+ Critical Hits on 5+';
export const BUFF_TAG: Partial<Record<BuffKind, [string, boolean]>> = {
  'hit+1': ['+1 Hit', true], 'hit-1': ['−1 Hit', false], 'wound+1': ['+1 Wound', true], 'wound-1': ['−1 Wound', false],
  rerollHits1: ['Re-roll Hit 1s', true], rerollHits: ['Re-roll Hits', true], rerollWounds1: ['Re-roll Wound 1s', true], rerollWounds: ['Re-roll Wounds', true],
  'ap+1': ['+1 AP', true], lethal: ['Lethal Hits', true], sustained1: ['Sustained 1', true], devastating: ['Dev Wounds', true], ignoresCover: ['Ignores Cover', true],
  fnp4: ['FNP 4+', true], fnp5: ['FNP 5+', true], fnp6: ['FNP 6+', true], 'save+1': ['+1 Sv', true], 'damage-1': ['−1 D vs it', true], smoke: ['Smoke', true],
  'enemyHit-1': ['−1 to be hit', true], 'enemyWound-1': ['−1 to be wounded', true], 'enemyAp-1': ['AP −1 vs it', true], cover: ['Cover', true],
  fightsFirst: ['Fights first', true], 'advanceCharge+1': ['+1 Adv/Charge', true],
};


/** The bodyguard's picture beside an attached leader's (off-board tiles); nothing for a unit of one kind of model. */
export function BodyguardFace({ unit, leadSource, size }: { unit: UnitState; leadSource?: string; size: number }) {
  const body = leadSource ? unit.models.find((m) => m.source !== leadSource) : undefined;
  if (!body) return null;
  return <Portrait kind={unitToken(unit)} owner={unit.owner} character={false} size={size} datasheet={modelPortraitKeyFor(body) ?? body.source} fallback={body.source} />;
}
