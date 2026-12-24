// What a stratagem's card says about when it is used: whose phase, the moment ("just after an enemy unit has shot"), what its
// target must have gone through, and how often. Read from the card's own words, so a new card is offered at the right time with
// no data; an entry in data/stratagems only corrects or adds.
import type { ReactOn } from '../engine/state';
import type { Phase, StratagemData, TimedEffect } from '../engine/types';

export const section = (text: string, key: string) => {
  const m = text.match(new RegExp(`${key}:\\s*([\\s\\S]*?)(?=\\n?(?:WHEN|TARGET|EFFECT|RESTRICTIONS):|$)`, 'i'));
  return m ? m[1].trim() : '';
};

const plain = (x: string) => x.replace(/[’‘]/g, "'").replace(/\([^)]*\)/g, ' ').replace(/orthe/g, 'or the').replace(/\s+/g, ' ').trim().toLowerCase();

export const PHASES: Phase[] = ['command', 'movement', 'shooting', 'charge', 'fight'];
export type Side = 'your' | 'opponent' | 'either';

/** Whose phase it is, read from the WHEN line: "Your opponent's Shooting phase or the Fight phase" is { shooting: 'opponent', fight: 'either' }.
 *  A phase named without a word before it belongs with the one before ("Your Movement/Charge phase"). Empty when the line names none. */
export function phaseOwners(st: StratagemData): Partial<Record<Phase, Side>> {
  const out: Partial<Record<Phase, Side>> = {};
  let side: Side = 'either';
  for (const [, who, phase] of plain(section(st.text, 'WHEN')).matchAll(/((?:your )?opponent'?s?'?|your|the|any)?\s*\b(command|movement|shooting|charge|fight)(?= phase|\/|\s+or\s+(?:your )?\w+ phase)/g)) {
    if (who) side = who.includes('opponent') ? 'opponent' : who === 'your' ? 'your' : 'either';
    out[phase as Phase] ??= side;
  }
  return out;
}

/** Where each moment can come: in which phase, and in whose turn seen from the player who is asked. */
export const WHERE: Record<ReactOn, { phase?: Phase; turn?: Side }> = {
  enemyCommandStart: { phase: 'command', turn: 'opponent' },
  enemyMovementStart: { phase: 'movement', turn: 'opponent' }, enemyFallBack: { phase: 'movement', turn: 'opponent' }, enemyMoved: { phase: 'movement', turn: 'opponent' },
  enemyArrived: { phase: 'movement', turn: 'opponent' }, enemyMovementEnd: { phase: 'movement', turn: 'opponent' },
  enemyShootingStart: { phase: 'shooting', turn: 'opponent' }, enemyShot: { phase: 'shooting', turn: 'opponent' }, shootingPhaseEnd: { phase: 'shooting' },
  enemyChargePhaseStart: { phase: 'charge', turn: 'opponent' }, enemyChargeDeclared: { phase: 'charge', turn: 'opponent' }, enemyChargeMoveEnd: { phase: 'charge', turn: 'opponent' },
  enemyChargePhaseEnd: { phase: 'charge', turn: 'opponent' }, chargeMoveEnd: { phase: 'charge', turn: 'your' },
  enemyFightStart: { phase: 'fight', turn: 'opponent' }, enemyFought: { phase: 'fight' }, fightPhaseEnd: { phase: 'fight' }, actionStart: { turn: 'your' },
  targeted: {}, ownMortal: {}, ownAttacked: {}, ownKilled: {}, ownDestroyed: {}, modelDestroyed: {}, anyPhaseEnd: {}, surgeStart: {}, ownShocked: {},
  enemyShockFailed: {}, enemyDeadlyDemise: {}, enemyWarlordDestroyed: {}, oathDestroyed: {}, deadlyDemise: {}, deadlyDemiseSix: {},
};

const THEIRS = "your opponent'?s?'?";
/** The WHEN line's wordings, each with the moment (or moments) it names. */
const MOMENTS: [RegExp, ReactOn[]][] = [
  // ("start of the … phase" is a question in the opponent's turn only: in your own you press the card yourself)
  [new RegExp(`${THEIRS} command phase|start of (?:the|any) command phase`), ['enemyCommandStart']],
  [new RegExp(`start of ${THEIRS} (?:movement phase|reinforcements step)`), ['enemyMovementStart']],
  [new RegExp(`${THEIRS} movement phase.* selected to (?:make a )?fall[- ]back`), ['enemyFallBack']],
  [new RegExp(`${THEIRS} movement phase.*(?:\\bends? a (?:normal|advance|fall[- ]back)|falls back\\b)`), ['enemyMoved']],
  // (any move: an arrival from Reserves is one, the ingress move)
  [new RegExp(`${THEIRS} movement phase.*\\bends? a move\\b`), ['enemyMoved', 'enemyArrived']],
  [/enemy unit is set up/, ['enemyArrived']],
  [new RegExp(`end of ${THEIRS} movement phase`), ['enemyMovementEnd']],
  [new RegExp(`start of (?:${THEIRS}|the) shooting phase`), ['enemyShootingStart']],
  // (the game stops once for an attack, before its dice: that is also the moment for a card that names only the enemy's attacking phases)
  [new RegExp(`enemy unit has selected (?:i?ts|their) targets|enemy unit targets a friendly|enemy [\\w ]*unit is selected to shoot|^${THEIRS} shooting phase or the fight phase\\.?$`), ['targeted']],
  [/enemy unit[^,]* has (?:shot or fought|attacked|resolved its attacks)/, ['enemyShot', 'enemyFought']],
  [/enemy unit[^,]* has shot(?! or fought)/, ['enemyShot']],
  [/start of the fight phase/, ['enemyFightStart']],
  // (where an effect for "the phase" can matter: when attacks are made)
  [/start of any phase/, ['enemyShootingStart', 'enemyFightStart']],
  [/enemy unit has fought/, ['enemyFought']],
  [new RegExp(`start of ${THEIRS} charge phase`), ['enemyChargePhaseStart']],
  [new RegExp(`${THEIRS} charge phase.*(?:declare[sd] a charge|has selected (?:targets for its charge|its charge target)|selects charge targets)`), ['enemyChargeDeclared']],
  [/enemy unit ends a charge move/, ['enemyChargeMoveEnd']],
  [new RegExp(`end of ${THEIRS} charge phase`), ['enemyChargePhaseEnd']],
  [new RegExp(`end of (?:${THEIRS}|the|your|any) fight phase|end of ${THEIRS} turn`), ['fightPhaseEnd']],
  [new RegExp(`end of (?:${THEIRS}|the|your|any) shooting phase`), ['shootingPhaseEnd']],
  [/end of (?:any(?: of your)? phases?|(?:your|any|the) (?:command|movement|charge) phase)/, ['anyPhaseEnd']],
  [/enemy unit fails a battle-shock test/, ['enemyShockFailed']],
  [/friendly [\w ]*unit becomes battle-shocked/, ['ownShocked']],
  [/enemy model with the deadly demise ability is destroyed/, ['enemyDeadlyDemise']],
  [/suffers a mortal wound|mortal wound (?:or attack )?is allocated|allocate a mortal wound/, ['ownMortal']],
  [/destroy(?:s|ed) (?:an?|one or more) (?:(?!friendly|in a )[\w' ])*?(?:units?|models?)\b(?! from your army| in a friendly)|enemy [\w ]*models were destroyed as a result/, ['ownKilled']],
  [/^(?!.*enemy unit).*(?:friendly|from your army).* has (?:shot|fought)\b/, ['ownAttacked']],
  [/(?:friendly|from your army).* ends a charge move/, ['chargeMoveEnd']],
  [/friendly.* starts an action/, ['actionStart']],
  [/(?:friendly [\w' /]*|(?<!enemy )(?<!in a ))unit(?: from your army)?(?:(?: that| with| within)[\w' ]*)? is destroyed|enemy unit destroys an? [\w' ]*unit from your army/, ['ownDestroyed']],
  [/(?<!enemy )model from your army(?: with[\w' ]*)? is destroyed|enemy unit destroys an? [\w' ]*model from your army/, ['modelDestroyed']],
  [/focus of hatred is destroyed/, ['oathDestroyed']],
  [/opponent's warlord is destroyed/, ['enemyWarlordDestroyed']],
];
/** … and the TARGET line's, for a card whose WHEN names only the phase. */
const TARGETS: [RegExp, ReactOn][] = [
  [/\bjust destroyed (?:an|one or more) enemy/, 'ownKilled'],
  [/\bhas just (?:shot|fought)\b/, 'ownAttacked'],
];

/** The moments at which the game has to stop and ask, as the card words them; none for a card that is simply pressed in its phase. */
export function readMoments(st: StratagemData): ReactOn[] {
  const when = plain(section(st.text, 'WHEN')), target = plain(section(st.text, 'TARGET'));
  const on = new Set(MOMENTS.flatMap(([re, m]) => (re.test(when) ? m : [])));
  for (const [re, m] of TARGETS) if (re.test(target)) on.add(m);
  // "That unit. You can use this Stratagem on it even though it was just destroyed": the moment is its death, not the end of the attack
  if (/(?:was|were) just destroyed|was destroyed by/.test(target)) {
    for (const x of ['enemyShot', 'enemyFought', 'ownDestroyed', 'modelDestroyed'] as const) on.delete(x);
    on.add(/\b(unit|model)\b(?!')/.exec(target)?.[1] === 'model' ? 'modelDestroyed' : 'ownDestroyed');
  }
  // "… has fought, and an enemy CHARACTER model was destroyed as a result": the kill is the moment
  if (on.has('ownKilled')) on.delete('ownAttacked');
  // an effect that lasts into the next turn is used in your own
  if (/start of any phase/.test(when) && /until the start of your next/.test(plain(section(st.text, 'EFFECT')))) on.clear();
  // "your model's Deadly Demise goes off without a roll": asked before that roll, not after the death
  if (/(?<!resolv\w* )your (?:model|unit)'s deadly demise ability|has the deadly demise ability, do not roll|change any deadly demise rolls/.test(plain(section(st.text, 'EFFECT')))) for (const x of ['modelDestroyed', 'ownDestroyed'] as const) if (on.delete(x)) on.add('deadlyDemise');
  return [...on];
}

/** Moments after which "that enemy unit" is the one that just acted. */
const AFTER_ENEMY = new Set<ReactOn>(['enemyFallBack', 'enemyMoved', 'enemyArrived', 'enemyShot', 'enemyFought', 'enemyChargeDeclared', 'enemyChargeMoveEnd', 'enemyChargePhaseEnd', 'targeted']);
const LATER = new Set<ReactOn>(['enemyShot', 'enemyFought', 'enemyChargeDeclared']);
const YET: [string, RegExp][] = [
  ['yetToShoot', /not been selected to (?:shoot|move, shoot|shoot or fight)\b/],
  ['yetToFight', /not (?:already )?been selected to (?:shoot or )?fight\b/],
  ['yetToMove', /not been selected to move\b/],
  ['yetToCharge', /not (?:been selected to (?:move or )?charge|declared a charge)\b/],
];

/** What the card asks of its target when it is used at the moments `on`, in the words of cond() (effects.ts). Only wordings every card shares; the rest is data. */
export function readTargetConds(st: StratagemData, on = readMoments(st)): string[] {
  const when = plain(section(st.text, 'WHEN')), target = plain(section(st.text, 'TARGET')), both = `${when} | ${target}`;
  const after = on.some((x) => AFTER_ENEMY.has(x)), later = on.some((x) => LATER.has(x)), out: string[] = [];
  const add = (c: string, re: RegExp, text = both) => { const m = re.exec(text); if (m) out.push(m[1] ? `${c}:${m[1]}` : c); };
  if (!/including those within Engagement Range/i.test(st.text)) add('!engaged', /(?<!\/)\bunengaged (?!enemy)|not (?:be )?within engagement range|nor within engagement range/);
  add('engaged', /\bfriendly engaged [\w' /]+ unit is selected|(?:one|that|friendly) engaged [\w' /]*unit(?! within)|(?:is|are) (?:engaged|within engagement range of one or more enemy units)/, target);
  add('engagedAtStart', /was engaged at the start of the phase/, target);
  if (!on.includes('ownAttacked')) for (const [c, re] of YET) add(c, re, target);
  add('charged', /made a charge move this turn/);
  add('disembarkedThisTurn', /disembarked[\w' ]* this turn/);
  add('setUpThisTurn', /(?:set up|arrived|made an ingress move)[\w' ]* this turn/);
  add('belowStarting', /below (?:its )?starting strength/);
  // (a unit that just died has no model left to be in range: what counts is where it fell)
  const fell = on.includes('ownDestroyed');
  add(fell ? 'diedOnObjective' : 'onControlledObjective', /(?<!unit )within range of (?:an objective|one or more objectives?)(?: markers?)?(?: that)? you control/);
  add(fell ? 'diedOnObjective' : 'onObjective', /within range of (?:an objective|one or more objectives?)(?: markers?)?\b(?!(?: that)? you control| marker)/);
  add('onControlledObjective', /^select one objective(?: marker)? (?:you control that )?your [\w ]+ is (?:controlling|within range of)/, plain(section(st.text, 'EFFECT')));
  add('nearEdge', /wholly within (\d+)" of (?:a|one or more) battlefield edges?/, target);
  add('edgeWithin', /(?<!wholly )within (\d+)" of (?:a|one or more) battlefield edges?/, target);
  add('destroyedUnitThisPhase', /destroyed (?:an|one or more) enemy units? this phase/, target);
  if (on.includes('enemyFought')) add('canFight', /eligible to fight(?! this phase)|not been selected to fight/, target);
  else add('wasFighting', /was eligible to fight this phase/, target);
  if (after) add('nearLast', /within (\d+)" (?:horizontally )?of (?:that enemy|the attacking unit|the enemy unit)/, target);
  if (on.includes('enemyMoved')) add('nearLast', /enemy unit ends a move within (\d+)" of (?:a friendly|an unengaged)/, when);
  if (later) {
    add('hitByLast', /^(?!.*enemy unit (?:that was )?hit by).*hit by (?:one or more of )?(?:those|the attacking unit's) attacks/, target);
    add('woundedByLast', /lost (?:a|one or more) wounds?\b.* attacks/, target);
    add('lostToLast', /^(?!.* of the destroyed unit).*(?:destroyed as (?:a|the) result of|those attacks destroyed (?:a|one or more) models?|lost one or more models)/);
    add('targetOfLast', /(?:was|were) (?:selected as )?(?:the |a |one (?:or more )?of the )?(?:charge )?targets? (?:of|as|by)|was targeted by|that targeted a friendly|those attacks targeted a friendly|is a target of that charge/);
  }
  if (on.includes('enemyMoved')) add('fellBackFromLast', /engaged with a friendly|was (?:engaged with|within engagement range of) that enemy unit|started the phase within engagement range|within engagement range of one or more [\w' ]*units from your army falls back/);
  if (on.includes('enemyFallBack')) out.push('engagedWithLast');
  else if (after) add('engagedWithLast', /(?<!was |not |started the phase )(?:within engagement range of|engaged with) that enemy unit/, target);
  return out;
}

/** Words of a TARGET line that say what kind of unit it is, not whose: "ADEPTUS ASTARTES INFANTRY/MOUNTED" is ADEPTUS ASTARTES for both. */
const KIND = /^(?:infantry|mounted|vehicle|monster|walker|speeder|daemon|fly|transport|beasts?|character|psyker|aircraft|titanic|battleline|grenades|smoke)\b/i;
const alternatives = (phrase: string) => phrase.split('/').map((x) => x.trim().replace(/^unengaged /, '')).reduce<string[]>((out, x) => {
  const prev = out.at(-1);
  if (!prev || !KIND.test(x)) return [...out, x];
  // "ORKS MOUNTED/VEHICLE", and "INFANTRY/MOUNTED MUTANT": what stands before or after belongs to both
  const [, whose, kind] = /^(.*?)(\S+)$/.exec(prev)!, rest = x.replace(/^\S+\s*/, '');
  return [...out.slice(0, -1), !whose && rest ? `${kind} ${rest}` : prev, whose + x];
}, []);
const names = (x: string) => x.replace(/\b(?:units?|models?|WARLORD)\b/g, '').split(/,| or | and /).map((y) => y.trim()).filter(Boolean);
/** What a card calls a unit though no keyword says so. */
const NO_KEYWORD = /^(?:.* )?Attached$|^Favoured Champions$|^Select one\b/i;

/** One way to fit: a phrase of `any` ("ORKS MOUNTED"), and none of `not` ("excluding …"). */
export interface NamedUnit { any: string[]; not: string[] }
/** Every list of `all` must be met by one of its entries. `model`: the target is one model, not its whole unit. */
export interface CardTarget { all: NamedUnit[][]; model?: boolean }

/** "ORKS MOUNTED/VEHICLE unit from your army (excluding TITANIC units)", from the start of `text`. */
function namedUnit(text: string): NamedUnit {
  const lead = "(?:(?:(?!units?\\b|models?\\b)[a-z]\\S*|One|Two|Up|That|Three|Each|All|Your|Those|Any)\\s+)*", stop = '(?=\\s*(?:\\bunits?\\b|\\bmodels?\\b|\\bfrom your army\\b|\\bthat\\b|\\bwith\\b|[(.]|$))';
  const m = new RegExp(`^${lead}(.*?)${stop}`).exec(text)!, second = /^ (?:units?|models?)(?: from your army)? or ([A-Z].*?) (?:units?|models?)\b/.exec(text.slice(m[0].length));
  const not = /\(excluding ([^)\]]*)[)\]]/.exec(text)?.[1] ?? '';
  return {
    any: [...names(m[1]), ...names(second?.[1] ?? '')].flatMap(alternatives).filter((x) => !NO_KEYWORD.test(x)),
    not: [...(/battle-shocked|units that/i.test(not) ? [] : names(not).flatMap((x) => x.split('/'))), ...(/\bthat cannot FLY\b/.test(text) ? ['FLY'] : [])],
  };
}

const lineOf = (st: StratagemData, key: string) => section(st.text, key).replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\bUnit\b/g, 'unit');

/** "One REGIMENT unit and one SQUADRON unit from your army": the two kinds (not "one X unit and one enemy unit"). */
function pairOf(target: string): NamedUnit[] | null {
  const m = /^((?:Up to o|O)ne .*?) and ((?:up to )?one .*)$/.exec(target.split('.')[0]);
  return m && !/friendly|enemy|objective|\bmodel\b|within \d/.test(m[0]) ? [m[1], m[2].replace(/^./, (x) => x.toUpperCase())].map(namedUnit) : null;
}

/** The units the TARGET line names; for "That unit" the WHEN line describes it as well. */
export function readTargetKw(st: StratagemData): CardTarget {
  const target = lineOf(st, 'TARGET'), when = lineOf(st, 'WHEN');
  // (a second target, "and one friendly TRANSPORT", is not what the card is played on)
  const first = target.split(/\. |,? and one /)[0], all = [pairOf(target) ?? first.split(/,? or (?=(?:one|up to (?:one|two)) )/).map(namedUnit)];
  if (/\bthat can FLY\b/.test(first)) all.push([{ any: ['FLY'], not: [] }]);
  const mine = /^That\b|\bmodel in that unit\b/.test(target) && /\bfriendly |\ban? (?=(?:(?!enemy|friendly|\ban? )[^,.])*? from your army)/.exec(when);
  if (mine) all.push([namedUnit(/^.*?\b(?:units?|models?)\b(?: from your army)?(?: \(excluding [^)]*\))?(?: from your army)?(?:[^,]*? that cannot FLY)?/.exec(when.slice(mine.index + mine[0].length))?.[0] ?? '')]);
  return { all, ...(/^(?:One|That)\b(?:(?!units?\b)[^.,(])*\bmodel\b(?!')/.test(target) ? { model: true } : {}) };
}

/** A card played on several units: from `min` to `max` of them, each a unit of `of`, or one of each when that names two ("one REGIMENT unit and one
 *  SQUADRON unit"). `within`: the others only join the card's own target, when `lead` holds for that ("If that unit is BATTLELINE, you can also target ..."). */
export interface Several { min: number; max: number; of: NamedUnit[]; within?: number; lead?: string; if?: string[] }

export function readSeveral(st: StratagemData): Several | undefined {
  const t = lineOf(st, 'TARGET');
  const also = /If that unit is ([A-Z ]+), you can also target one friendly .*? within (\d+)" of it/.exec(t);
  if (also) return { min: 1, max: 2, of: [namedUnit(t.slice(also.index).split(' target ')[1])], lead: `kw:${also[1]}`, within: +also[2] };
  const pair = pairOf(t);
  if (pair) return { min: /^One/.test(t) ? 2 : 1, max: 2, of: pair };
  const many = /(?:^|^One .* or )(up to two|two or more|two) /i.exec(t);
  if (!many) return;
  const words = t.slice(many[0].length - many[1].length - 1).split(/,? or one /)[0], n = many[1].toLowerCase();
  return { min: n === 'up to two' ? 1 : 2, max: n === 'two or more' ? 9 : 2, of: [namedUnit(words.replace(/^./, (x) => x.toUpperCase()).replace(/^(\w+) or more /, '$1 '))],
    ...(/within your army's Shadow of Chaos/i.test(words) ? { if: ['inShadow'] } : /within Synapse Range/i.test(words) ? { if: ['inSynapse'] } : {}) };
}

/** "A unit cannot be targeted by this Stratagem and the X Stratagem in the same phase": the names of the others. */
export function readNotWith(st: StratagemData): string[] {
  const m = /(?:targeted by this stratagem and the|target the same unit with the) ([^.]*?) stratagems? in the same phase/.exec(plain(st.text));
  return m ? m[1].toUpperCase().split(' AND ').filter((x) => x !== st.name) : [];
}

type Until = TimedEffect['until'];
const UNTIL: [RegExp, Until][] = [
  [/^the end of (?:the|that) phase/, 'phase'], [/^the (?:end of the turn|start of the next command phase)/, 'turn'], [/^the (?:end of the|start of the next) battle round/, 'round'], [/^the end of the battle/, 'battle'],
  [/^the start of your next command phase/, 'nextCommand'], [/^the start of your next shooting phase/, 'nextShooting'],
  [/^the start of your next movement phase/, 'nextMovement'], [/^the end of your next movement phase/, 'nextMovementEnd'], [/^the end of your opponent's next movement phase/, 'opponentNextMovementEnd'],
  [/^the start of your next turn/, 'nextTurnStart'], [/^the end of your next turn/, 'nextTurnEnd'], [/^the end of (?:the|your opponent's) next turn/, 'endOfNextTurn'],
  [/^(?:the attacking|that enemy|that friendly|that|your|this) unit has (?:attacked|shot|fought|finished|resolved)/, 'attacks'],
];
/** How long a rule's text says its effects last, in the order it says so. */
export const readUntils = (text: string): Until[] => plain(text).split(/\buntil /).slice(1).flatMap((said) => UNTIL.find(([re]) => re.test(said))?.[1] ?? []);
/** … a stratagem's. None said: the phase it is used in (Core Rules 01.02.02); that a move or an action does not stop the unit from doing something holds for the turn. */
export function readUntil(st: StratagemData): Until {
  const text = section(st.text, 'EFFECT');
  return readUntils(text)[0] ?? (/prevent your units? from/.test(plain(text)) ? 'turn' : 'phase');
}

export type Limit = 'turn' | 'round' | 'battle';
/** How often the card may be used: "once per battle round"; `per` when it counts for each target ("the same unit", "each model"). */
export function readLimit(st: StratagemData): { limit?: Limit; limitPer?: 'unit' | 'model' } {
  const t = plain(st.text), m = /(?:use this stratagem|(?:same|each) (?:[\w']+ ){0,3}?(unit|model|character)\b[\w' ]*?) (?:more than )?once per (battle round|turn|battle)\b/.exec(t);
  return m ? { limit: m[2].replace('battle round', 'round') as Limit, ...(m[1] ? { limitPer: m[1] === 'unit' ? 'unit' as const : 'model' as const } : {}) } : {};
}

/** Rulebook sentences → the words players use at the table. In this order; each works on what the ones before it left. */
const SHORTER: [RegExp, string][] = [
  [/\s*\((?!aura)[^()]*\)/gi, ''],
  [/[\s,]*\b(?:then |and |, )*until (?:the end of (?:the|that|this|your|your opponent's) (?:\w+ )?(?:phase|turn)|(?:that|the) (?:enemy |attacking )?unit has (?:attacked|shot|fought|finished making its attacks|resolved its attacks)|(?:those|its) attacks (?:have been|are) (?:made|resolved))\b\s*,?/gi, ', '],
  [/\beach time (?:a|an) (?:[\w'’ ]+ )?model in (?:your|that|either of your|any of your) units? makes an? (\w+ )?attack that targets\b/gi, 'its $1attacks against'],
  [/\beach time (?:a|an) (?:[\w'’ ]+ )?model in (?:your|that|either of your|any of your) units? makes an? (\w+ )?attack,?/gi, 'its $1attacks:'],
  [/\beach time (?:your|that) (?:unit|model) makes an? (\w+ )?attack,?/gi, 'its $1attacks:'],
  [/\beach time an? (\w+ )?attack (?:targets|is made that targets|is allocated to|is made against) (?:a model in )?(?:your|that) (?:unit|model),?/gi, '$1attacks against it:'],
  [/\b(?:the )?(ranged |melee )?weapons equipped by (?:models in )?(?:your|that) (?:unit|model)\b/gi, 'its $1weapons'],
  [/\b(?:your|that) unit['’]s (ranged |melee )?(attacks|weapons)\b/gi, 'its $1$2'],
  [/\b(ranged |melee )?attacks that target your unit\b/gi, '$1attacks against it'],
  [/(^|[,:.] )models in (?:your|that) unit have\b/gi, '$1it has'], [/ for (?:models in your unit|that attack|those attacks)\b/gi, ''],
  [/\bis eligible to (shoot|declare a charge|shoot and declare a charge) in a turn in which it\b/gi, 'can $1 after it'],
  [/\bthat (?:[\w-]+ )?move does not prevent your unit from being eligible to\b/gi, 'it can still'],
  [/\b(?:you can )?re-roll the hit roll\b/gi, 're-roll hits'], [/\b(?:you can )?re-roll the wound roll\b/gi, 're-roll wounds'], [/\b(?:you can )?re-roll the damage roll\b/gi, 're-roll damage'],
  [/\b(?:you can )?re-roll (?:a )?(hit|wound|charge|damage|saving) (?:roll|throw)s?(?: rolls?)? of 1\b/gi, 're-roll $1 rolls of 1'],
  [/\badd (\w+) to (?:the|that|its) (hit|wound|charge|damage|advance) rolls?(?: as well)?\b/gi, '+$1 to $2 rolls'],
  [/\bsubtract (\w+) from (?:the|that|its) (hit|wound|charge|damage|advance) rolls?\b/gi, '-$1 to $2 rolls'],
  [/\bsubtract (\w+) from the damage characteristic of that attack\b/gi, '-$1 Damage'],
  [/\badd (\w+) to the (move|attacks|strength|damage|toughness|leadership|objective control|wounds) characteristics? of\b/gi, '+$1 $2 for'],
  [/\bimprove the armour penetration characteristic of (?:that attack|those attacks|its weapons|those weapons) by (\w+)\b/gi, '+$1 AP'], [/\bworsen the armour penetration characteristic of (?:that attack|those attacks) by (\w+)\b/gi, '-$1 AP'],
  [/\bimprove the armour penetration characteristic of\b(.*?)\bby (\w+)\b/gi, '+$2 AP for$1'], [/\bimprove the armour penetration characteristic by (\w+)\b/gi, '+$1 AP'],
  [/\bhas? the (\[?[\w' ]+?\]?) abilit(?:y|ies)\b/gi, 'has $1'], [/\bhave the (\[?[\w' ]+?\]?) abilit(?:y|ies)\b/gi, 'have $1'],
  [/\bwithin engagement range of (?:one or more enemy units|any enemy units|an enemy unit)\b/gi, 'engaged'], [/\bwithin engagement range of\b/gi, 'engaged with'],
  [/\bone or more (enemy units|friendly [\w' ]+ units|objective markers)\b/gi, 'any $1'],
  [/\bfrom your army\b/gi, ''], [/\b(\w+) mortal wounds?\b/gi, '$1 mortal wounds'], [/(^|[^+\w])(?:one|1) mortal wounds\b/gi, '$11 mortal wound'],
  [/(^|[ (+])-(?=\d)/g, '$1−'], [/\s+([,.:;])/g, '$1'], [/(?:,\s*)+([.:;])/g, '$1'], [/([.:;])\s*,/g, '$1'], [/,(?=\S)/g, ', '], [/\s{2,}/g, ' '], [/^[\s,.:;]+|[\s,]+$/g, ''],
];
/** What the card does, in the words of its EFFECT, shortened. The whole card is one tap away ("Full rule"). */
export function cardSummary(st: StratagemData): string {
  const lines = section(st.text, 'EFFECT').replace(/[’‘]/g, "'").replace(/\n(?:RESTRICTION|Designer)[\s\S]*$/i, '').split('\n').map((x) => x.trim()).filter(Boolean);
  let text = lines.reduce((a, line) => {
    const x = line.replace(/^[-•■\s]+/, ''), or = /^or:\s*/i.test(x);
    if (!a || /:$/.test(a)) return `${a} ${x}`;
    return `${a.replace(/[.;]$/, '')}${or ? ', or ' : x !== line && x.length < 40 ? ', ' : '. '}${or ? x.replace(/^or:\s*/i, '') : x}`;
  }, '');
  for (const [re, to] of SHORTER) text = text.replace(re, to);
  return text.replace(/(^|[.!?] )(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
}
