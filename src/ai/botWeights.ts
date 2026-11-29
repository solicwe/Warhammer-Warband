// The numbers the bot weighs a position with. Each side can play with its own set (the tuner plays one set against
// another); without one it uses the tuned set from botWeights.json, else these defaults.
import tuned from '../../data/bot-weights.json';
import type { PlayerId } from '../engine/types';

export const DEFAULT_W = {
  objective: 40, // value of holding an objective by a clear margin
  homeExpensive: 0.25, // how much an expensive unit cares for the home objective
  objDealerPts: 160, // damage dealers costing more than this care less for objectives
  cautionHolder: 0.35, cautionBrawler: 0.35, cautionOther: 0.85, // how much expected losses count (the self-play tuner finds strength flat round here, so the bot leans aggressive)
  supportK: 0, // off until measured; extra weight on the danger of a unit the rest of the army cannot reach next turn
  standoffRisk: 0, standoffLead: 6, // risk factor (0 = off) once ahead by this many VP: hold back and let the enemy come
  primaryActions: 1, // 1 = a cheap unit is sent to do the primary mission's action (Triangulate, Decoy, Vanguard Operation; Sensor Sweep did not help)
  riskScale: 1, // x the stance's caution factor (above 1: plays safer, as the October bot did)
  brawlerCaution: 1, // x the caution of a melee unit that is not holding ground
  stageBack: 0, // points per enemy fighter that could charge the spot, for an expensive fighter in rounds 1-2 (0 = off)
  lookBudget: 0, // ms the look-ahead may think (0 = the level's own; tests set a huge one so a loaded machine still compares every style)
  lookOff: 0, // 1 = no look-ahead for this side (a test: how much is the look worth)
  lookSamples: 0, // dice rolls each way of playing the turn is tried on in the look-ahead (0 = the level's own number)
  lookExtra: 0, // 1 = the look-ahead also tries the 'stage' (hold back out of the enemy's charge reach) and 'careful' ways
  dangerShots: 0.35, dangerMelee: 0.8, dangerUnseen: 0.3,
  pullBrawler: 0.7, pullRange: 0.4, pullHolder: 1.5, pullObjective: 0.35, pullDeliver: 0.6,
  claimBonus: 15, claimPull: 1.5,
  pullHammer: 0.55, // an expensive non-holder unit: towards the centre objectives early, the enemy's best units later
  pullPost: 3, // towards its post in the army plan (an objective to hold, a spot to screen)
  crowdTouch: 5, crowdNear: 2.3, // spread out: a bunched army blocks itself and gives the enemy easy targets
  charLonely: 0.8,
  chargeNonBrawler: 0.5,
  heavyStill: 1.1,
  advanceMargin: 3, // an Advance must beat a Normal move by this much
  // the expert's turn plan (botTurnPlan.ts)
  planFlip: 40, // points of damage that killing the models keeping an objective theirs is worth, per objective
  planScreen: 0.5, // share of a planned charge's worth that clearing its screen is worth
  planThreat: 0.5, // share of the OC enemy units can walk onto an objective with that the plan answers
  planSpare: 0, // extra OC sent over what is needed, as a share of it (holders get shot in the enemy's turn)
  planDeny: 0.5, // share of the VP an objective is worth to the enemy's mission that taking it from them is worth
};
export type BotW = typeof DEFAULT_W;

const BASE: BotW = { ...DEFAULT_W, ...(tuned as Partial<BotW>) };
const per: Partial<Record<PlayerId, BotW>> = {};

/** Give one side its own weights (the tuner); undefined goes back to the tuned set. */
export function setBotWeights(p: PlayerId, w?: Partial<BotW>) {
  if (w) per[p] = { ...BASE, ...w }; else delete per[p];
}

export const W = (p: PlayerId): BotW => per[p] ?? BASE;

/** Parts of the bot switched off by name (BOT_OFF=plan,share in the environment), to measure what each is worth. */
const OFF = new Set(((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BOT_OFF ?? '').split(',').filter(Boolean));
export const botOff = (name: string) => OFF.has(name);
