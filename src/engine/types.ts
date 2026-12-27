import type { Effect } from '../rules-engine/effects';
// ---------- Data (from public/data/factions/*.json, see scripts/build-data.mjs) ----------

export interface WeaponProfileData {
  name: string;
  range: number | 'Melee' | null;
  A: string;
  skill: number | null; // BS/WS as the number before "+", null = N/A (e.g. torrent)
  S: number | null;
  AP: number;
  D: string;
  abilities: string[]; // raw lowercase keywords, e.g. "rapid fire 1", "anti-infantry 4+"
}

export interface WeaponData {
  name: string;
  profiles: WeaponProfileData[];
}

export interface BaseData { w: number; h: number; text: string }

export interface ModelProfileData {
  name: string;
  M: number | null;
  T: number;
  Sv: number;
  InSv: number | null;
  InSvRanged?: boolean; // the invulnerable save counts against ranged attacks only (Knights' ion shields)
  InSvMelee?: number; // the save against melee attacks where it is another one (Wyches 6+, 4+ in melee)
  W: number;
  Ld: number;
  OC: number | null;
  base: BaseData;
}

export interface AbilityData {
  name: string;
  type: string;
  param?: string;
  model?: string;
  text: string;
  sheet?: string;
  det?: string;
  faction?: string;
  item?: string; // set by buildUnits: the item a model must carry to have the ability
}

export interface CompositionData { name?: string; min?: number; max?: number; text: string }

export interface PointsTier { label: string; options: { models: number; pts: number }[] }

export interface DatasheetData {
  id: string;
  name: string;
  role: string;
  keywords: string[];
  only?: Record<string, string[]>; // keywords only these models have: { PSYKER: ['Aspiring Sorcerer'] }
  factionKeywords: string[];
  ally?: string; // an allied unit from another book (its faction id: QI, QT, TL, AoI, CD)
  allyName?: string;
  subfaction?: string; // e.g. the Chapter keyword ("BLOOD ANGELS"); absent = usable by any sub-faction
  models: ModelProfileData[];
  composition: CompositionData[];
  loadout: Record<string, string[]>;
  loadoutText: string;
  options: string[];
  weapons: WeaponData[];
  abilities: AbilityData[];
  leads: string[];
  isSupport: boolean;
  transport?: string;
  damaged?: { w: string; text: string };
  points: PointsTier[];
  allyPoints?: PointsTier[]; // Imperial Agents: the price in another army
  wargearOptions?: WargearOption[];
  optionsWere?: string[][]; // the choices in words as they were numbered before 24 Dec 2026 (data/options-were.json)
  wargearCosts?: { name: string; pts: number }[]; // "per thunder hammer +5": charged per item carried
  hiddenFor?: string[]; // not available to armies of these Chapters (Black Templars have no Librarians …)
  replaces?: string; // the Chapter's own card of this unit (Black Templars Impulsor: Impulsor), which that Chapter takes instead
  link: string;
}

/** One parsed line of a datasheet's wargear options (built by scripts/build-data.mjs). */
export interface WargearOption {
  text: string;
  /** one: the named/only model · upTo: up to `max` models · perN: `max` per `per` models · any: any number · all: every model or none */
  scope: 'one' | 'upTo' | 'perN' | 'any' | 'all';
  per?: number;
  perOf?: string; // perN: the models that are counted ("For every 5 Inquisitorial Agents"), else every model
  max?: number;
  stack?: boolean; // "This model can be equipped with up to 4 X": count = copies on the one model
  minModels?: number; // "If this unit contains 12 models, …"
  maxModels?: number; // "If this unit contains 9 or fewer models, …"
  each?: number; // "Any number of models can each be equipped with up to 2 …": how often one model may take it
  who: string; // model name the option applies to, '*' = any model
  replace: string[]; // items removed (weapon names, or equipment such as "Storm shield")
  or?: string[][]; // "its X or Y can be replaced": the other items a model may give up instead
  choices: string[][]; // each choice: items gained (repeated for "2 x")
  requires?: string[]; // the model must carry these
  requiresNot?: string[]; // the model must NOT carry these ("not equipped with X")
  perItem?: string; // "For each [item] this model is equipped with"
  unique?: string[]; // "a model cannot be equipped with more than one X"
  distinct?: boolean; // "duplicates are not allowed" / "you cannot select the same option more than once": each choice once
}

/** A wargear choice in an army list: `count` models take choice `choice` of option `opt`. `key`: the choice in words
 *  (`choiceKey`), so that a saved list finds it again when a new card numbers its options another way. */
export interface WargearPick { opt: number; choice: number; count: number; key?: string }

/** `leads`: squads its bearer may join besides those on its datasheet. */
export interface EnhancementData { id: string; name: string; pts: number; upgrade: boolean; text: string; leads?: string[] }
export interface StratagemData { id: string; name: string; cp: number; type: string; turn: string; phase: string; text: string }

export interface DetachmentData {
  id: string;
  name: string;
  dp: number;
  forceDisposition: string | null; // several are split by a comma
  subfaction?: string; // Chapter-specific detachment
  hiddenFor?: string[]; // not available to armies of these Chapters (Deathwatch Support: a Deathwatch army)
  unique?: string; // unique tag (MFM): an army cannot take two detachments with the same one
  rules: { name: string; text: string }[];
  enhancements: EnhancementData[];
  stratagems: StratagemData[];
}

export interface FactionData {
  id: string;
  name: string;
  link: string;
  lastUpdate: string;
  armyRules: { name: string; text: string; subfaction?: string }[]; // subfaction: only that Chapter has the rule
  detachments: DetachmentData[];
  datasheets: DatasheetData[];
  subfactions?: { label: string; options: SubfactionData[] };
}

export interface SubfactionData { keyword: string; name: string; color?: string }

// ---------- Army list ----------

export interface ArmyUnitEntry {
  uid: string;
  datasheet: string; // datasheet name
  models: number;
  pts: number;
  attachTo?: string; // uid of the bodyguard unit this leader/support joins
  mark?: string; // Pactbound Zealots: the Mark of Chaos picked for it (KHORNE, TZEENTCH, NURGLE, SLAANESH, CHAOS UNDIVIDED)
  enhancement?: string;
  enhancementPts?: number;
  enhancements?: { name: string; pts: number }[];
  warlord?: boolean;
  wargear?: WargearPick[];
  wargearPts?: number; // points for costed wargear and add-on models, kept in sync by the army builder
  addons?: string[]; // optional extra models bought separately, e.g. "Invader ATV"
  comp?: Record<string, number>; // models per loadout line, for units whose loadouts are separate lines (Deathwatch Veterans)
  split?: boolean; // split into two units at Declare Battle Formations (Combat Squads …)
  embarkIn?: string; // uid of the TRANSPORT this unit starts the battle embarked within
  reserve?: 'reserves' | 'deepstrike'; // whether unit is designated to start in Strategic Reserves or Deep Strike
  customName?: string;
}

export interface ArmyList {
  /** the player's saved lists (home screen) */
  id?: string;
  updatedAt?: number;
  name: string;
  factionId: string;
  subfaction?: string; // sub-faction keyword, e.g. a Chapter
  battleSize: string;
  detachments: string[];
  /** the Force Disposition picked when the detachments offer more than one */
  disposition?: string;
  units: ArmyUnitEntry[];
}

// ---------- Game state ----------

export type PlayerId = 0 | 1;
export interface Pt { x: number; y: number }
export interface Seg { a: Pt; b: Pt }

export type Phase = 'formations' | 'deploy' | 'scouts' | 'command' | 'movement' | 'shooting' | 'charge' | 'fight' | 'gameover';
export type MoveKind = 'stationary' | 'normal' | 'advance' | 'fallback' | 'ingress' | 'charge' | 'pileIn' | 'consolidate' | 'deploy' | 'scout' | 'extra' | 'surge';

export interface ModelState {
  /** Shadow Field: the invulnerable save is gone for the rest of the battle */
  shadowFieldDown?: boolean;
  id: string;
  name: string;
  profile: ModelProfileData;
  source: string; // datasheet name the model comes from
  isCharacter: boolean;
  deadlyDemise?: string; // this model alone has Deadly Demise X (Warphead), even inside a bigger unit
  ritualBonus?: number; // Spirit Snare: + to its Psychic test results (max 2)
  isBodyguard: boolean;
  keywords: string[];
  weapons: WeaponData[]; // a weapon listed twice is carried twice (e.g. 2 godhammer lascannons)
  gear?: string[]; // non-weapon wargear: shields, banners, icons …
  x: number;
  y: number;
  r: number; // base radius in inches (the mean radius of an oval base or hull)
  hw?: number; // oval base / hull: half its width (inches)
  hl?: number; // oval base / hull: half its length beyond the width, along its facing (inches)
  rot?: number; // oval base / hull: which way its long axis points (radians)
  keepRot?: boolean; // turned by hand during the current move: the move keeps that facing instead of facing its travel
  hull?: true; // set up without a base: drawn as the vehicle's hull, not an oval
  room?: number; // places it takes in any transport, when its own card says so (a CORV 0, a heavy weapons gunner 2)
  deckRoom?: number; // how many of the weapons Firing Deck allows its own weapon counts as
  diesWith?: string; // the model of its unit whose death takes it along (a CORV with its Grimnyr, a platform with its last crew)
  wounds: number;
  dead: boolean;
}

export interface CoreAbilities {
  fnp?: number;
  stealth?: boolean;
  loneOperative?: number;
  fightsFirst?: boolean;
  deepStrike?: boolean;
  scouts?: number;
  infiltrators?: boolean;
  deadlyDemise?: string;
  hover?: boolean;
  damaged?: number; // Damaged X: the card's Damaged rule applies while wounds <= X
  damagedHit?: boolean; // ... each attack -1 to hit (false: the card says something else)
  damagedOc?: number; // ... subtract this from the OC characteristic (Knights 5 or 3, Titans 8-15, AM tanks 4)
  damagedMeleeA?: number; // ... add this to the A of its melee weapons (a World Eaters card)
  firingDeck?: number; // Firing Deck X: X weapons of the units embarked within shoot from this transport
}

export interface TransportInfo {
  capacity: number; double: string[]; forbid: string[]; only: string[]; infantryOnly: boolean; text: string;
  /** what it carries, e.g. ["TACTICUS INFANTRY", "PHOBOS INFANTRY"]: every model must match one */
  kinds?: string[];
  /** models matching these may ride even though a forbidden keyword applies ("excluding TACTICUS CHARACTER models") */
  except?: string[];
  /** models taking more than one space: [keyword phrase, spaces] */
  spaces?: [string, number][];
  unitCapacity?: boolean;
  /** Manta: "capacity of all of the following" is several independent pools, each a complete single-pool info; a model rides in the first pool it fits */
  pools?: TransportInfo[];
  /** this pool may carry VEHICLE models, and TRANSPORT models (the Manta carries Devilfish) */
  allowHeavy?: boolean;
  allowTransport?: boolean;
  /** an item bought for it makes it bigger (Tidewall defence platform) */
  bigger?: { item: string; capacity: number };
}

export interface UnitState {
  /** one faction's own bookkeeping, keyed by the rule that owns it: read and write it with `ext` (state.ts), not new fields here */
  ext?: Record<string, unknown>;
  hasFiredThisTurn?: boolean; // it shot this turn (Hidden: a unit that fired is no longer hidden)
  dsMarker?: Pt; // Deathstrike Target marker
  parasiteKills?: number; // INFANTRY models the barbed ovipositor destroyed during the current attack (Parasitic Infection)
  startEngaged?: { turn: number; ids: string[] }; // enemy units it was engaged with at the start of this turn (Thrill Seekers)
  plagueExtra?: string;
  leads?: string[]; // a lone CHARACTER: the datasheets it can lead (attaching during the battle: Mobile Vector)
  putrid?: boolean; // Putrid Detonation: its Deadly Demise makes the units it hurts Afflicted // Cornucophagus: the Plague enemy units within this unit's Contagion Range also have
  id: string;
  owner: PlayerId;
  name: string;
  sources: string[];
  keywords: string[];
  factionKeywords: string[];
  models: ModelState[];
  startingStrength: number;
  abilities: AbilityData[];
  core: CoreAbilities;
  /** model profiles the unit can gain during the battle (Split: Blue / Brimstone Horrors) */
  templates?: ModelState[];
  /** enemy units this unit moved over in its last Normal move (Flame-wreathed, Slashing Dive) */
  movedOver?: { key: string; ids: string[] };
  /** hit by a Psychic Attack of a THOUSAND SONS PSYKER this phase (Ensorcelled Destruction / Annihilation) */
  psyHit?: { key: string; by: PlayerId };
  pts: number;
  status: 'pending' | 'reserves' | 'board' | 'destroyed' | 'embarked';
  embarkedIn: string | null;
  reserve?: 'reserves' | 'deepstrike'; // pre-declared in builder to start in Reserves or Deep Strike
  /** Seeker of the Unfound: the objective picked when the unit was first set up */
  seekerObjective?: string;
  /** If the unit is within range of multiple objectives, which one it is contesting/controlling */
  assignedObjective?: string;
  /** Teleport Homer: where its token stands, from the start of the battle until it is used or an enemy unit reaches it */
  homer?: Pt;
  /** abilities used once per battle / per turn by key (Miraculous Saviour, Emergency Combat Embarkation …) */
  onceUsed?: string[];
  triggered?: string[]; // conditions that hold for the rest of the battle once they happen (Vengeance for the Omnissiah)
  oncePerTurnUsed?: string[];
  transport: TransportInfo | null;
  weaponsFired: string[]; // split fire: ranged weapons already used this phase
  cantCharge: boolean; // e.g. after a rapid / combat disembark
  disembarkedTurn?: number;
  disembarkedFrom?: string; // transport id the unit disembarked from this turn
  lastStationaryTurn?: number; // turn the unit last Remained Stationary
  riledUntil?: number; // Orks: riled up by an ability until this turn index (inclusive)
  quarry?: string; // the enemy unit this unit hunts (Headhunters, Sword of the Throne, Singular Purpose …)
  readied?: boolean; // Adeptus Custodes Martial Ka'tah: the unit can use one ka'tah ability
  cherubUses?: number; // Adepta Sororitas: Cherub (once per battle) / Cherubs (twice) used
  timed?: TimedEffect[]; // temporary effects and marks from abilities
  split?: string; // split off another unit at Declare Battle Formations (Combat Squads …): the other unit's id
  abilityPicks?: { pool: string[]; on: string[] }; // "select two of these abilities" (Author of the Codex …)
  used?: Record<string, string>; // ability limits: name -> last use key (battle / round / turn / phase)
  lastHits?: { key: string; ids: string[]; byWeapon?: Record<string, string[]> }; // enemy units hit this phase
  diedOn?: string[]; // the objectives its side controlled where its last model fell
  lastStand?: string[]; // the models it still had when the attack or wound that destroyed it came
  extraMove?: { max: number; label: string; kind: 'extra' | 'surge'; phase?: string; endIn?: 'objective'; asMove?: boolean; fly?: boolean }; // a move granted by an ability, not yet made
  /** placed in Strategic Reserves by a rule during the battle (Core 20.02): not destroyed at the end of battle round 3 */
  repositioned?: boolean;
  arriveEarly?: number; // battle round in which this unit may already arrive from Reserves (High King of Fenris …)
  chargeOnly?: { turn: number; ids: string[] }; // this turn the charge must end engaged with one of these (Snarling Protector)
  chargeMust?: { turn: number; id: string }; // this turn any charge it makes must end engaged with this unit (Lethal Obsession)
  fightOnly?: { key: string; models: string[] }; // this phase only these models fight (Rise to the Challenge: the bearer fights again)
  fightPart?: { key: string; done: string[]; left: Record<string, { w: string; n: number }> }; // a fight made in parts (04.02: each weapon may split its attacks over several engaged enemy units): models that have used all their attacks, and attacks a model still has to make with its chosen weapon
  noChargeTurn?: number; // turn in which this unit cannot declare a charge (Meteoric Descent …)
  noShootTurn?: number; // … cannot make ranged attacks (a model too large for the strip along the edge it arrived from)
  fellBackFrom?: string[]; // enemy units engaged with this unit when it fell back this turn
  detRerolled?: string; // `${turn}:advance|charge`: free detachment re-roll used
  detAdvanceHurt?: string; // `${turn}:advance`: Wrath of the Doomed mortal wounds taken
  scoutDone: boolean;
  /** set up outside its deployment zone with Infiltrators: it then gets no Scout move */
  infiltrated?: boolean;
  battleShocked: boolean;
  isWarlordUnit: boolean;
  warlordSource?: string; // datasheet of the Warlord model in this unit
  enhancements: { name: string; text: string; model: string }[];
  // per-turn flags (reset at start of each player turn)
  move: MoveKind | null;
  advanceRoll: number | null;
  maxMoved: number;
  setUpTurn: number;
  /** Genestealer Cults: waiting in Cult Ambush (not destroyed with other Reserves after the third round) */
  cultAmbush?: boolean;
  shotTurn: number; // global turn index of last ranged attacks (-10 = never)
  selectedToShoot: boolean;
  declaredCharge: boolean;
  chargeRoll: number | null;
  chargeFly?: boolean;
  chargedTurn: number;
  chargeTargets: string[];
  fought: boolean;
  foughtFirstUntilTurn: number;
  stratagemPhase: string | null; // `${turn}:${phase}` when last targeted by own stratagem
  activeStrats?: { name: string; phaseKey: string }[];
  oneShotUsed: string[];
  buffs: Buff[];
}

/** Quick modifiers with no rule behind them: Smokescreen and the extras of the Damage Lab. A rule gives effects (`timed`). */
export type BuffKind = 'hit+1' | 'wound+1' | 'rerollHits1' | 'rerollHits' | 'rerollWounds1' | 'rerollWounds' | 'ap+1' | 'lethal' | 'sustained1' | 'devastating' | 'ignoresCover' | 'fnp5' | 'fnp6' | 'save+1' | 'damage-1' | 'smoke'
  // … on the unit being attacked
  | 'enemyHit-1' | 'enemyWound-1' | 'enemyAp-1' | 'fnp4' | 'cover';
export interface Buff { kind: BuffKind; until: 'phase' | 'turn' | 'battle'; label?: string }

export interface TerrainPiece {
  id: string;
  kind: string;
  label: string;
  category: 'exposed' | 'light' | 'dense';
  height: number;
  poly: Pt[];
  walls: Seg[];
  obstacles?: Seg[];
  /** a sealed container inside the piece: walls on all four sides (models can't stand in it, some can on its roof) */
  box?: Pt[];
  objectiveId?: string;
  /** pre-computed bounding box for zero-overhead spatial culling and raycasting */
  bounds?: { x0: number; y0: number; x1: number; y1: number };
}

export interface ObjectiveState {
  id: string;
  type: 'home' | 'central' | 'expansion';
  owner?: PlayerId; // whose home objective
  x: number;
  y: number;
  terrainId: string;
  /** every baseplate the marker stands on (terrainId first): the objective is all of them */
  terrainIds?: string[];
  controller: PlayerId | null;
  secured?: PlayerId | null; // stays under this player's control until the opponent controls it (Objective Secured …)
  floor?: { p: PlayerId; n: number }; // this player's Level of Control here is at least n, whoever stands on it, until the opponent's is higher (Claimed for the Dark Gods)
  mutated?: PlayerId | null; // Mutate Landscape: enemy units ending a move on it roll a D6, 4+ = D3 mortal wounds
  snared?: PlayerId | null; // Mortis Snares: the next enemy unit ending a move in range rolls a D6, 2+ = D6 mortal wounds
  warded?: PlayerId | null; // Ritual of Warding: enemy Daemons cannot be set up within 6" while this player controls it
  corrupted?: PlayerId | null; // Chaos Daemons: Corrupt Realspace / Blood Tainted objective under Daemons control with 6" Shadow of Chaos
}

export interface PlayerState {
  /** one faction's own bookkeeping, keyed by the rule that owns it: read and write it with `ext` (state.ts), not new fields here */
  ext?: Record<string, unknown>;
  risenRubricae?: string[]; // unit IDs selected for Infiltrators via Risen Rubricae
  favoured?: string; // Slaanesh's Chosen: the unit that is the army's Favoured Champions
  favouredTurn?: number; // … last changed in this turn (only the first kill in each turn passes it on)
  conqueror?: string; // Strategic Conqueror: the objective picked before the first turn
  pledge?: { round: number; n: number; boosted?: boolean }; // Coterie of the Conceited: this battle round's pledge to Slaanesh
  pactPoints?: number; // … Pact points gained so far
  /** World Eaters: Blessings of Khorne active this battle round, extra ones (one phase / round, maybe for a keyword only), Bloodshed points */
  blessings?: { round: number; ids: string[] };
  blessingExtras?: { id: string; kw?: string; key: string }[];
  bloodshed?: number;
  /** Khorne Daemonkin: Blood Tithe points */
  tithe?: number;
  waaaghMomentum?: number; // Orks WAAAGH! Momentum (0 - 100)
  dynasticGridMode?: 'resurrection' | 'detonation'; // Necrons Dynastic Grid
  engramMarkers?: { x: number; y: number; id: string }[];
  /** Death Guard: the army's Plague, a second one (Final Ingredient / Host of the Hybridised Pox), places that make
   *  enemy units Afflicted (Worldblight / Signal Pox objectives, Blighted Land terrain), the Numberless Horde template */
  plague?: string;
  /** Imperial Knights: the Oaths sworn (Code Chivalric), Honoured, the Gate Warden defensive line, expended Enhancements */
  knights?: { deeds: string[]; qualities: string[]; random?: boolean; honoured?: boolean; done?: boolean; fulfilled: number; tyrant?: string; roundBase?: number; roundKills?: number; line?: string[]; expended?: string[] };
  /** Chaos Knights: Paragons of Terror's extra Dread ability can be selected now */
  extraPlague?: string;
  blight?: { objId?: string; terrain?: number; untilTurn?: number }[];
  poxTemplate?: UnitState;
  trapObj?: string; // A Tempting Trap: the Trap objective marker
  voxBeacon?: { x: number; y: number }; // Vox-relay Beacon token (Cadian Recon Squad)
  tunnels?: { x: number; y: number }[]; // Subterranean Assault: Tunnel Markers
  sporeTemplates?: Record<string, UnitState>; // Spore Mines / Mucolid Spores units Tyranid abilities add mid-battle
  /** a unit the army can add mid-battle (Gift of Change: a one-model Tzeentch Chaos Spawn), cloned when it arrives */
  spawnTemplate?: UnitState;
  name: string;
  listName?: string;
  factionId: string;
  factionName: string;
  cp: number;
  vp: number;
  vpByRound: number[];
  role: 'attacker' | 'defender';
  stratagemsUsed: string[]; // `${turn}:${phase}:${id}` keys
  insaneBraveryUsed: boolean;
  oathTarget: string | null; // the enemy unit picked in the Command phase (Focus of Hatred, Vendetta)
  waaaghUsed: boolean; // Waaagh! War Cry (Orks)
  shadowInTheWarpUsed?: boolean; // Shadow in the Warp (Tyranids)
  /** Adepta Sororitas: Miracle Dice pool (Acts of Faith) */
  miracleDice?: number[];
  /** Units that performed an Act of Faith this phase */
  actsOfFaithUsed?: string[];
  /** Aeldari: Fate Dice pool (Strands of Fate) */
  fateDice?: number[];
  /** Units that used a Fate Die this phase */
  strandsOfFateUsed?: string[];
  /** Aeldari: Battle Focus tokens */
  battleFocusTokens?: number;
  /** Agile Manoeuvres performed this phase (manoeuvre → phase key) */
  focusUsed?: Record<string, string>;
  /** Seer Council: Fate dice that make some stratagems cheaper */
  seerFate?: number[];
  /** Sonic Destruction: Vibro Cannon Platform units that shot each enemy unit this phase ("<phase>:<unit id>") */
  vibroShots?: Record<string, string[]>;
  /** Leagues of Votann: Yield Points (Prioritised Efficiency) */
  flags?: string[]; // lasting army-wide states set by rules (YOUR TIME IS NIGH)
  pestilence?: number; // Tally of Pestilence (Epidemius)
  yieldPoints?: number;
  /** VP scored for destroying enemy units so far in specific missions */
  killVp?: number;
  /** Leagues of Votann: Active stance */
  votannAbility?: 'Hostile Acquisition' | 'Fortify Takeover';
  /** Adeptus Mechanicus: Active Doctrina Imperative */
  admechImperative?: 'Protector Imperative' | 'Conqueror Imperative';
  /** Adeptus Mechanicus: Haloscreed Halo Override units and ability */
  admechHaloOverrideUnits?: string[];
  admechHaloOverrideAbility?: 'Electromotive Energisation' | 'Microactuator Bracing' | 'Predation Protocols' | 'Muted Servomotors';
  /** Belisarius Cawl: Machine Vengeance target unit id */
  machineVengeanceTarget?: string | null;
  acquisitionId?: string;
  acquisitionExtra?: string; // INFOSLAVE SKULL: a second Acquisition objective marker until the next Command phase
  ypTurn?: { turn: number; gained: number; spent: number }; // Leagues of Votann: YP gained / spent this turn // Explorator Maniple: the Acquisition objective marker
  /** Drukhari: Pain Token pool (Power from Pain) */
  painTokens?: number;
  /** Drukhari: Units empowered by spending a Pain token this phase */
  empoweredUnits?: string[];
  /** Drukhari: Reaper's Wager detachment side winning the wager */
  drukhariWagerWinning?: 'Drukhari' | 'Harlequins';
  /** Drukhari: Murderous Agenda's Contract (Kabalite Cartel) */
  contract?: { kind: 'trophy' | 'fear' | 'strength'; unitId: string; done?: boolean };
  /** Drukhari: Combat Drugs selected (not rolled) this battle (Spectacle of Spite) */
  drugsSelected?: string[];
  /** Chaos Daemons: Scintillating Legion Flux tokens pool */
  fluxTokens?: number;
  eclipse?: { key: string; nml: boolean; opp: boolean }; // IMPOSSIBLE ECLIPSE: areas in the Shadow of Chaos this phase
  gardenTerrain?: string[]; // Seed the Garden of Nurgle: terrain features in the Shadow of Chaos
  fluxUsed?: string; // Fates in Flux: the last turn:phase:roll a Flux token re-rolled a Hit / Wound / Advance
  /** Genestealer Cults: Resurgence points pool (Cult Ambush) */
  resurgencePoints?: number;
  /** Genestealer Cults: Cult Ambush marker positions on battlefield */
  cultAmbushMarkers?: Pt[];
  /** Genestealer Cults: Summon the Cult was used */
  summonedCult?: boolean;
  /** Necrons: Obeisance Phalanx Worthy Foe designated target */
  resurrectTurn?: number; // Resurrection Orb: the turn a unit of this army last resurrected (one per turn)
  riledUntilTurn: number;
  secMode: 'none' | 'tactical' | 'fixed';
  secDeck: string[];
  secActive: string[];
  secVp: number;
  secByRound: number[];
  secFixedVp: Record<string, number>;
  secSwapUsed: boolean;
  cpGain?: { round: number; n: number }; // CP gained outside the Command phase this battle round (at most 1: Event Companion)
  /** detachment stratagems the player lets the game use by itself when their moment comes (e.g. Vengeful Animus) */
  autoStrats?: string[];
  /** … and those the player does not want to be asked about again this battle */
  mutedStrats?: string[];
  /** limited stratagems: the turn or battle round each was last used in (by id, and by unit or model when the limit is per unit) */
  stratLimits?: Record<string, number>;
  armyRules: { name: string; text: string }[];
  detachments: DetachmentData[];
  /** choice-type detachment rules (Combat Doctrines …): what is active and what was used, by detachment name */
  det?: Record<string, DetChoiceState>;
  vowed?: string[]; // Inner Circle Task Force: the vowed objective
  slayer?: Record<string, string>; // Fated Hero: unit id -> keyword
  subfaction?: string; // chapter / sub-faction picked in the army builder
  battleSize?: string; // a battleSizes id in data/core-rules.json; rules scale with it through bySize (state.ts)
  abilityUsed?: Record<string, string>; // per-army ability limits: name -> last use key
  /** Thousand Sons Cabal of Sorcerers: Ritual attempts and failed Rituals available to retry this turn. */
  rituals?: {
    turn: number;
    tried: string[];
    failed?: string[];
    by: Record<string, number>;
    done?: boolean;
    reopened?: boolean; // the player asked for the Rituals again after shooting
    pending?: { unitId: string; modelId: string; ritualId: string; targetId: string; bonus: number; dice: number[]; rerolled?: number };
  };
  /** The parts of the table the army holds this phase (`groundHeld`) */
  ground?: { key: string; nml: boolean; opp: boolean };
  /** Chapter Approved: chosen Force Disposition and the primary mission it gives against the opponent's */
  disposition: string;
  primaryId: string;
  mission: MissionState;
  sec: SecondaryState;
}

export interface DetChoiceState { active: string[]; used: string[]; count: number; pickedTurn?: number; round?: number }

/** A temporary effect on a unit: an own buff, or a mark placed on an enemy unit (by = the player who placed it). */
export interface TimedEffect {
  e: Effect;
  label: string;
  /** 'next…': the next one of `by`; 'endOfNextTurn': of the turn after this one, whoever plays it */
  until: 'phase' | 'turn' | 'round' | 'battle' | 'attacks' | 'nextCommand' | 'nextMovement' | 'nextMovementEnd' | 'nextShooting' | 'nextTurnStart' | 'nextTurnEnd' | 'endOfNextTurn' | 'opponentNextMovementEnd';
  of?: string; // until 'attacks': the unit that ends it by finishing its attacks ("until that enemy unit has attacked")
  by: PlayerId;
  turn: number;
  mark?: string;
  models?: string[]; // only these models ("this model" abilities)
  kwAdded?: string[]; // keywords this effect gave the unit, taken away when it ends
}

/** State behind secondary cards that need choices or actions. */
export interface SecondaryState {
  temptingTarget?: string; // objective id
  beacon?: string; // unit id
  /** the turn the Beacon card was drawn: its unit may be re-selected until that turn ends */
  beaconTurn?: number;
  guards: { objId: string; unitId: string }[];
}

/** What a player's Primary Mission keeps beside the operation markers (`GameState.markers`), and the actions their units completed. */
export interface MissionState {
  condemned: string[]; // enemy unit ids, until the start of your next turn
  consecrationUnits: string[];
  done: { action: string; unitId: string; turn: number; objId?: string; terrainId?: string; targetId?: string }[];
}

export interface OperationMarker { id: string; owner: PlayerId; x: number; y: number; objId?: string; terrainId?: string; kind: string }
export interface PendingAction { player: PlayerId; unitId: string; action: string; turn: number; objId?: string; terrainId?: string }
export interface TurnSnapshot {
  turn: number;
  inRangeObj: string[];
  inRangeCentral: string[];
  inTerrain: Record<string, string[]>;
}

export interface LogEntry { turn: number; round: number; player: PlayerId | null; text: string; kind?: 'roll' | 'info' | 'vp' | 'cp' | 'kill' }

export type DieOutcome = 'miss' | 'hit' | 'crit' | 'auto' | 'wound' | 'critWound' | 'saved' | 'fail' | 'pass';
export interface Die { v: number; o: DieOutcome; rerolled?: boolean; orig?: number; crit?: boolean }

export interface Pool {
  snap?: boolean; // Snap Shooting: 6s hit but are not critical hits (15.09)
  defApplied?: boolean; // defensive stratagem effects of the target already folded in
  key: string;
  weapon: string;
  profile: WeaponProfileData;
  models: number; // attacking models
  /** the models firing it (where its shots start on the board) */
  fromIds?: string[];
  /** melee: what each model of this pool used, so a fight can go on against the next target */
  fightUse?: { id: string; w: string; left: number; extra: boolean }[];
  instances: { A: string; extras: string[]; flat: number }[]; // per weapon instance: A + rapid fire/blast/cleave
  attacks: number;
  attackNote: string;
  skill: number | null; // effective BS/WS after cover/plunging
  skillNote: string;
  cover?: boolean; // ranged: the target's Benefit of Cover is counted in `skill`
  ignoresCover?: boolean; // … or left out by [IGNORES COVER] (which does nothing against Stealth)
  hitMod: number;
  mods?: { hit: [number, number]; wound: [number, number] }; // the pluses and the minuses behind hitMod and woundMod (combatMods.ts addMod)
  hitNote: string;
  hitOnly?: number; // only an unmodified roll of this or more hits (snap shooting, indirect fire nobody spots for)
  minHitUnmodified?: number;
  autoHit: boolean;
  noHitReroll: boolean;
  rerollAllHits?: boolean;
  rerollHits1?: boolean; // from detachment rules (unit buffs are checked separately)
  critWoundApSet?: number; // on a Critical Wound the attack has AP -X (Crack Shot)
  mortalPerWound?: number; // each wound also inflicts this many mortal wounds (Rapturous Blows)
  rerollWounds1?: boolean;
  rerollWounds12?: boolean; // re-roll wound rolls of 1 and 2
  rerollAllWounds?: boolean;
  rerollDamage?: boolean;
  rerollDamageOne?: boolean; // one low damage roll of this pool may be re-rolled (Aquilon Optics)
  rerollDamage1?: boolean; // Damage rolls of 1 are re-rolled
  /** variable numbers of attacks rolled for this pool (D6, 2D3+1 …), so one can be re-rolled */
  attackRolls?: { expr: string; total: number; rerolled?: boolean }[];
  /** Command Re-roll the first damage roll below average that would not already kill the model */
  crDamage?: boolean;
  attackBonus?: number; // +A per weapon instance (e.g. Red Thirst)
  critHitOn?: number; // unmodified hit rolls of this or more are critical hits
  ignoreHitMods?: boolean; // ignore negative modifiers to hit / BS / WS
  ignoreWoundMods?: boolean; // … and to the wound roll
  effS?: number; // Strength after rule modifiers (for "if S > T" effects)
  psychic?: boolean;
  woundNeed: number;
  woundMod: number;
  woundNote: string;
  critWoundOn: number;
  sustained: string | null;
  lethal: boolean;
  devastating: boolean;
  twinLinked: boolean;
  precision: boolean;
  precisionTarget?: string; // the attacker picked this CHARACTER model for its [PRECISION] attacks (default: the first one it sees)
  precisionOnCrit?: boolean; // only attacks that scored a critical hit have [PRECISION]
  ap: number;
  critWoundAp?: number; // extra AP on a critical wound (Titanic Fire Support)
  damage: string;
  hazardous?: boolean; // printed or given: one hazard roll for the weapon after the attacks
  hits: Die[];
  wounds: Die[];
  /** an ability lets the attacker re-roll some of these dice: they pick which (the failures by default) */
  reroll?: { stage: 'hit' | 'wound'; which: 'all' | 'ones' | 'onesTwos'; picks: number[] };
  autoWounds: number;
  saves: Die[];
  saveTargets: string[]; // per save die: model name it was checked against
  mortalFromDev: number[];
  damageLines: string[];
  killed: number;
  done: boolean;
}

export interface AttackSession {
  kind: 'shoot' | 'fight' | 'overwatch';
  attackerId: string;
  targetId: string;
  pools: Pool[];
  idx: number;
  reflected?: number; // Repulsor Grid: mortal wounds back to the attacker after it has shot
  stage: 'hit' | 'wound' | 'save' | 'damage' | 'done';
  hazardousRolls: number[];
  summary: string[];
  aliveBefore?: string[]; // model ids alive when the attack started (for effects)
  woundsBefore?: number;
  free?: boolean; // attacks made by a destroyed model ("fights on death"): the unit is not marked as having fought / shot
  allocated?: Record<string, number>; // melee attacks allocated per target model id (Strikes of Retribution)
  negated?: string[]; // model ids whose once-per-phase damage negation was used in this attack
  /** a bot attacks a player's unit: the player rolls the saves (and may use Command Re-roll) */
  defenderRolls?: boolean;
  /** how many timed effects each side had when the attack was declared (later ones are applied before the rolls) */
  timedAtStart?: { a: number; t: number };
}

/** Visual events for the board (animations). Not rules state; capped to the last few. */
export type FxEvent =
  | { seq: number; kind: 'move'; unitId: string; owner: PlayerId; moveKind: MoveKind; paths: [string, Pt[]][] }
  | { seq: number; kind: 'place'; unitId: string; owner: PlayerId; at?: Pt; deepStrike?: boolean }
  /** a unit is extracted back into Strategic/Deep Strike Reserves with VFX */
  | { seq: number; kind: 'extract'; unitId: string; owner: PlayerId; at: Pt; models?: { x: number; y: number; r: number; name?: string }[] }
  /** a unit fails a Battle-shock test */
  | { seq: number; kind: 'shock'; unitId: string; owner: PlayerId; at: Pt }
  /** wounds regained or destroyed models returned */
  | { seq: number; kind: 'heal'; unitId: string; owner: PlayerId; at: Pt; n: number; revive?: boolean }
  /** the blast and range of a Deadly Demise or Plasma Warhead explosion */
  | { seq: number; kind: 'explosion'; at: Pt; range: number; radius: number; hits: number; title?: string }
  | { seq: number; kind: 'attack'; attackKind: 'shoot' | 'fight' | 'overwatch'; attackerId: string; targetId: string; owner: PlayerId; from: Pt; to: Pt; dmg: number; killed: number; dead: Pt[]; deadIds?: string[];
      style?: 'bullet' | 'beam' | 'flame' | 'blast' | 'melee'; shooters?: Pt[]; victims?: Pt[]; shots?: number; hits?: number;
      /** one entry per weapon fired, so each weapon gets its own look (plasma balls, assault cannon streams …) */
      volleys?: { fx: WeaponFx; shots: number; hits: number; models: number; /** how hard it hits (0.7 to 1.8; missing in old saves) */ pow?: number; /** a flame's colour when it is not ordinary fire */ tint?: string; /** where the models carrying it stand, and their base radius */ from?: Pt[]; r?: number }[];
      /** the attack told step by step (the screen counts it up stage by stage) */
      report?: AttackReport }
  | { seq: number; kind: 'mortal'; unitId: string; n: number; at: Pt; deadIds?: string[] }
  /** a roll worth showing big on screen (advance, charge, battle-shock) */
  | { seq: number; kind: 'roll'; owner: PlayerId | null; title: string; dice: number[]; result: string; good?: boolean; unitId?: string; at?: Pt }
  /** roll-off between the players */
  | { seq: number; kind: 'rolloff'; title: string; a: number; b: number; winner: PlayerId; result: string }
  /** tactical secondary cards just drawn (shown face up, one after the other) */
  | { seq: number; kind: 'cards'; owner: PlayerId; ids: string[] }
  /** the start of the battle: both players' Primary Mission cards */
  | { seq: number; kind: 'primary' }
  /** a Psychic Ritual (Thousand Sons): from the sorcerer to its target, with the Ritual's own look */
  | { seq: number; kind: 'ritual'; owner: PlayerId; ritual: string; name: string; from: Pt; to: Pt; ok: boolean; text?: string }
  /** a hero uses a big ability or a stratagem: a burst of light around it and the ability's name */
  | { seq: number; kind: 'skill'; unitId: string; owner: PlayerId; at: Pt; name: string; who: string; style: SkillStyle; epic: boolean; grand?: boolean };

import type { WeaponFx } from './weaponFx';
export type SkillStyle = 'holy' | 'psychic' | 'fury' | 'waaagh' | 'tech' | 'shield' | 'command' | 'chaos' | 'plague' | 'necron';

export type Window =
  | { kind: 'fireOverwatch'; player: PlayerId }
  | { kind: 'rapidIngress'; player: PlayerId }
  | { kind: 'smokescreen'; player: PlayerId }
  | { kind: 'heroicIntervention'; player: PlayerId }
  | { kind: 'counteroffensive'; player: PlayerId }
  /** end of a turn: the Tactical cards that would pay less than their most (`score`: pay now, or keep the card), then, in the
   *  player's own turn, the cards to discard for 1CP (Event Companion) */
  | { kind: 'discardCards'; player: PlayerId; score: { id: string; vp: number }[] }
  /** the roll-off winner (a person) decides who is the Attacker and who is the Defender (Event Companion) */
  | { kind: 'roleChoice'; player: PlayerId }
  /** abilities that let units react out of turn ("if an enemy unit ends a move within 8\", this unit can make a Normal move") */
  | { kind: 'abilityMove'; player: PlayerId; offers: { unitId: string; key: string; label: string }[]; label: string }
  /** Coterie of the Conceited: the player pledges how many enemy units the army will destroy this battle round */
  | { kind: 'pledge'; player: PlayerId; max: number }
  /** a stratagem the game would use at this moment: a person says yes (and pays) or no (factions/cult.ts) */
  | { kind: 'cpAsk'; player: PlayerId; label: string; stratId: string; name: string; cp: number; act: 'cultSave' | 'lyingInWait' | 'downtrodden'; unitId?: string; at?: Pt; marker?: Pt }
  /** a one-roll test that came out badly: the player may Command Re-roll a die before it counts (factions/crTests.ts) */
  | { kind: 'crTest'; player: PlayerId; test: 'pact' | 'surge' | 'vectors' | 'hazard'; unitId: string; label: string; dice: number[]; bad: { op: 'lt' | 'gt'; n: number; adj: number }; rerolled?: boolean; pick?: string; below?: boolean; queue?: string[]; hz?: { worse: number; source: string } }
  /** Blessings of Khorne: the dice rolled and the ways to use them; the player picks one (or none) */
  | { kind: 'blessings'; player: PlayerId; dice: number[]; picks: import('../factions/blessings').BlessingPick[]; extra?: { label: string; kw?: string; until: 'phase' | 'round' }; rerolls?: number; rerollFrom?: string }
  /** a rule says "select one …" (picks.ts): up to `n` units, objective markers, terrain areas or options (`names`), or a point of the table
   *  ("x,y"; `ids` holds the one the game proposes); `acts` go to the unit picked */
  | { kind: 'pick'; player: PlayerId; rule: string; of: 'unit' | 'objective' | 'area' | 'point' | 'option'; ids: string[]; names?: Record<string, string>; n?: number; optional?: boolean;
      /** `n` of them, not fewer */
      exact?: boolean;
      /** what the pick does; without it the panel shows the ability's own text */
      text?: string; key?: string; by?: string; act?: string; ctx?: import('../rules-engine/activations').FireCtx; acts?: import('../rules-engine/activations').Action[]; data?: string }
  /** detachment stratagems the player can use right now, at a moment the engine reported ("just after an enemy unit has shot") */
  | { kind: 'stratReaction'; player: PlayerId; on: string; ctx: ReactCtx; offers: { stratId: string; units: string[] }[]; acts?: { unitId: string; key: string }[]; label: string };

/** What a stratagem's moment is about: the unit (and model) it happened to, who did it, the enemy unit it destroyed or cut down. */
export interface ReactCtx { unitId?: string; modelId?: string; killerId?: string; six?: boolean; victimId?: string; killed?: string[]; halved?: boolean; n?: number }

export type StratAsk = Extract<Window, { kind: 'stratReaction' }>;
export interface StepAnswer { key: string; stratId: string | null; unitId?: string; use?: { enemyId?: string; choice?: number; extraIds?: string[] }; next?: { stratId: string; how: 'ask' | 'always' | 'never' } }

export interface FightState {
  step: 'pileIn' | 'fight' | 'consolidate';
  stepPlayer: PlayerId; // pile-in / consolidate: whose units are moving
  chooser: PlayerId;
  eligible: string[]; // unit ids eligible at start of fight step
  fought: string[];
  pendingConsolidate?: string | null;
  consolidated?: string[];
  forcedNext: string | null; // counteroffensive
  movedThisStep: string[];
}

export interface ShockTest { unitId: string; result: number | null; passed: boolean | null; auto?: boolean; mod?: number; was?: boolean; rerolled?: boolean }

export type BotLevel = 'easy' | 'normal' | 'hard' | 'expert';

/** One attack as the screen tells it: each stage's count, what changed the odds at that stage, and how it compares
 *  with what was to be expected. */
export interface AttackReport {
  attacker: string;
  target: string;
  weapons: string[];
  shots: number;
  hits: number;
  crits: number;
  wounds: number;
  /** wounds that got through the saves (failed saves, Devastating Wounds and wounds with no save) */
  unsaved: number;
  mortals: number;
  dmg: number;
  /** models in the target unit when the attack began */
  before: number;
  killed: number;
  destroyed: boolean;
  /** points of the target's unit destroyed by this attack */
  pts: number;
  chips: { stage: 'attacks' | 'hit' | 'wound' | 'save'; label: string }[];
}

/** The battle so far, for the round and end-of-battle summaries. */
export interface BattleStats {
  kills: { round: number; turn: number; by: PlayerId; attackerId: string; targetId: string; models: number; pts: number; destroyed: boolean }[];
}

export interface GameState {
  /** one faction's own bookkeeping, keyed by the rule that owns it: read and write it with `ext` (state.ts), not new fields here */
  ext?: Record<string, unknown>;
  phaseTargets?: { key: string; list: [string, string][] }; // [attacker or charger, target] this phase (Thrill Seekers)
  version: 3;
  rng: number;
  round: number;
  /** battle rounds this game lasts (a short game: 3); the full 5 when unset */
  maxRounds?: number;
  turn: number; // global turn index (0-based)
  firstPlayer: PlayerId;
  active: PlayerId;
  phase: Phase;
  deployTurn: PlayerId;
  /** a player who just set up a TITANIC unit skips their next set-up turn */
  deploySkip?: PlayerId;
  players: [PlayerState, PlayerState];
  units: UnitState[];
  terrain: TerrainPiece[];
  objectives: ObjectiveState[];
  deploymentId: string; // terrain layout id (data/layouts.json)
  attackerPlayer: PlayerId;
  battleReadyScored?: boolean; // the 10VP for Battle Ready armies were given at the end of the battle
  window: Window | null;
  attack: AttackSession | null;
  fight: FightState | null;
  shockTests: ShockTest[];
  /** every unit destroyed, also those that come back later (`strength`: its Starting Strength) */
  destroyedByTurn: { turn: number; owner: PlayerId; unitId: string; strength?: number; killerId?: string; killerNearObj?: boolean; phase?: Phase }[];
  markers: OperationMarker[];
  markerSeq?: number; // the last operation marker id handed out
  modelDeaths: { turn: number; owner: PlayerId; character: boolean; W: number }[];
  pendingActions: PendingAction[];
  turnStart: TurnSnapshot | null;
  controlAtTurnStart: (PlayerId | null)[];
  log: LogEntry[];
  winner: PlayerId | null | 'draw';
  botPlayer?: PlayerId | null;
  /** how hard the bot plays: easy (no looking ahead, some slips), normal, hard (each way of playing the turn tried on
   *  two rolls of the dice), expert (more ways, three rolls each) */
  botLevel?: BotLevel;
  /** a level for one side only (measuring one level against another) */
  botLevels?: Partial<Record<PlayerId, BotLevel>>;
  /** players run by the bot (both for a bot-vs-bot game) */
  bots?: PlayerId[];
  /** idle: the bot plays the player's side too; who the bots were before (restored when idle ends) */
  idleBots?: PlayerId[];
  /** idle strategy: 'objectives' (hold points & missions) or 'assault' (seek & destroy all enemies) */
  idleTactic?: 'objectives' | 'assault';
  /** players who only move and pick shooting targets: every other decision (stratagems, abilities, re-rolls, saves,
   *  battle-shock, fights, reactions) is taken for them by the bot's logic */
  autoRules?: PlayerId[];
  /** players on auto rules who still answer stratagem prompts, reactions (Overwatch, Heroic Intervention …) and pick
   *  their own Rituals themselves */
  decides?: PlayerId[];
  /** players who asked the app to deploy (and make Scouts moves for) the rest of their army */
  autoDeploy?: PlayerId[];
  /** players who chose to deploy all units directly onto the battlefield without placing in reserves */
  deployAllOnField?: PlayerId[];
  /** players who declared which units start in Reserves (once, before setting anything up) */
  reservesDeclared?: PlayerId[];
  /** vs bot: the player rolls their own saves when the bot attacks (and can use Command Re-roll then). Default on. */
  defenderRolls?: boolean;
  /** ability re-rolls ("re-roll the Hit roll", Focus of Hatred …) wait for the dice to be picked; off: every failed die is re-rolled at once */
  pickRerolls?: boolean;
  /** the player moves their own units in pile-in / consolidate (off: the game does it, as many models into the fight as possible) */
  manualPile?: boolean;
  /** bots that move without looking at their secondary cards (for comparing bot versions in tests) */
  botIgnoresCards?: PlayerId[];
  fx?: FxEvent[];
  stats?: BattleStats;
  table?: { width: number; height: number };
  botTried?: string[]; // bot bookkeeping: units already considered this phase
  fxSeq?: number;
  /** destroyed models that fight / shoot after the attacking unit has finished (resolved by activations.ts) */
  /** the last unit to move / attack / declare a charge, for reactions ("just after an enemy unit has shot") */
  /** after deployment: a player re-deploying units (Master of Deceit, Strategium Command, Cerebrex Logic Engine) */
  redeploy?: { player: PlayerId; left: number; infantryOnly: boolean; source: string; done: PlayerId[]; units?: string[] };
  /** Priority Target Identified: terrain features identified this turn (enemy units within have +3" detection range) */
  identified?: { terrainId: string; by: PlayerId; turn: number }[];
  lastAct?: { unitId: string; owner: PlayerId; kind: 'move' | 'attack' | 'charge'; turn: number; phase: Phase; targets: string[]; lost: string[]; hurt?: string[]; fellBackFrom?: string[] };
  /** waiting for the question or the attack that is open: a stratagem's moment, or a question of its own */
  reactQueue?: ({ player: PlayerId; on: string; ctx: ReactCtx; turn: number; phase: Phase } | { ask: Window })[];
  picked?: { at: string; q: Omit<Extract<Window, { kind: 'pick' }>, 'kind'>; ids: string[] }[]; // what a person picked this phase
  /** the phase (or the turn) ends once the questions its end asked are answered */
  ending?: boolean | 'turn';
  /** units engaged when this Movement phase began */
  engagedAtStart?: string[];
  /** a person's answers to questions from the middle of the step that is running (runStep in state.ts); unset: nobody to ask */
  answers?: StepAnswer[];
  /** "turn:phase:moment" keys already offered (so ending a phase twice does not prompt twice) */
  reactDone?: string[];
  deathQueue?: { unitId: string; modelIds: string[]; targetId: string; kind: 'fight' | 'shoot'; label: string; alive?: boolean }[];
  /** models destroyed this phase that roll to come back at the end of it (Armour of Fate) */
  /** models made CHARACTERs for a while (Instant of Grace, Birth of a Saga): undone at their player's next Command phase */
  tempCharacters?: { unitId: string; modelId: string; by: PlayerId }[];
  /** Gift of Change: Chaos Spawn to set up at the end of the phase where a character died */
  spawns?: { owner: PlayerId; x: number; y: number; label: string }[];
  revivals?: { unitId: string; modelId: string; label: string; on: number; wounds: number; x: number; y: number; ld?: boolean; woundsRoll?: string; bonus?: number; own?: boolean }[];
  /** mortal wounds a unit suffers at the end of the current phase (Warpmeld Sacrifice) */
  phaseMortals?: { unitId: string; expr: string; label: string }[];
  /** Split (Horrors): destroyed Horrors that roll to split once the attacking unit has finished its attacks */
  splits?: { unitId: string; from: 'pink' | 'blue'; x: number; y: number }[];
  /** Astra Militarum Voice of Command: orders issued this turn by officer unit id */
  ordersUsed?: Record<string, number>;
  decisiveTurn?: number; // the battle round Decisive Command was last used (Yarrick)
  calmUnderFireTurn?: number; // Calm Under Fire: the turn its second Order was used
  /** T'au Empire For the Greater Good: Guided, Observer, and Spotted unit pairings this phase */
  ftggPairs?: { guidedId: string; observerId: string; spottedId: string; turn: number; phase: Phase }[];
}
