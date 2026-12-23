# Rules status

Which rules the game runs, army by army. Everything between the two markers is written by a test from the rule data
(`src/engine/rulesStatus.test.ts`), so it cannot drift: the test fails until it is rewritten with
`UPDATE_STATUS=1 npx vitest run src/engine/rulesStatus.test.ts`.

## How a rule is counted

- **Data**: executable data in `data/abilities` (effects, a trigger, a choice) that the engine reads.
- **Code**: a module in `src/factions` does it (`"code": true`).
- **Text only**: the game shows the card and has nothing to run; the list is at the end.
- Stratagems: **auto** (runs), **partial** (the main effect runs), **manual** (resolve it as written).

That a rule runs does not prove it equals its card. `src/rules-engine/cards.test.ts` compares the words of every
stratagem with what the game plays; an ability is compared by hand when it is written, and its test checks the number.

## Rules of our own

- Thousand Sons: a failed Ritual remains available to another eligible caster that still has an attempt, and the Rituals
  panel can be reopened in the Shooting phase after units have shot (owner).
- Tzaangor Enlightened with Fatecaster Greatbows: Malign Trickery is offered once, at the end of the opponent's Movement
  phase, when an enemy is within 12" and the unit is not engaged (owner).
- Agents of the Imperium: the DEATHWATCH keyword its detachment asks for is on no datasheet of the export; five units have
  it (Deathwatch Kill Team, Watch Master and the like). Our reading, to be replaced when a source prints it.
- The core rules that differ from the printed text on purpose are R1-R22 in `docs/05-tech-debt.md`.

## Summary

<!-- status:start -->
| Faction | Unit abilities: data / code / text only | Stratagems: auto / partial / manual |
|---|---|---|
| Adepta Sororitas (AS) | 71 / 20 / 3 | 36 / 0 / 0 |
| Adeptus Custodes (AC) | 64 / 4 / 0 | 41 / 0 / 0 |
| Adeptus Mechanicus (AdM) | 90 / 3 / 5 | 51 / 0 / 0 |
| Adeptus Titanicus (TL) | 5 / 1 / 0 | 0 / 0 / 0 |
| Aeldari (AE) | 155 / 18 / 6 | 78 / 0 / 0 |
| Astra Militarum (AM) | 119 / 32 / 7 | 57 / 0 / 0 |
| Chaos Daemons (CD) | 121 / 16 / 4 | 46 / 0 / 0 |
| Chaos Knights (QT) | 70 / 3 / 1 | 39 / 0 / 0 |
| Chaos Space Marines (CSM) | 157 / 12 / 2 | 93 / 0 / 0 |
| Death Guard (DG) | 86 / 11 / 1 | 45 / 0 / 0 |
| Drukhari (DRU) | 109 / 23 / 3 | 45 / 0 / 0 |
| Emperor’s Children (EC) | 75 / 4 / 0 | 51 / 0 / 0 |
| Genestealer Cults (GC) | 149 / 64 / 8 | 45 / 0 / 0 |
| Grey Knights (GK) | 62 / 10 / 0 | 45 / 0 / 0 |
| Imperial Agents (AoI) | 80 / 6 / 4 | 30 / 0 / 0 |
| Imperial Knights (QI) | 72 / 3 / 1 | 39 / 0 / 0 |
| Leagues of Votann (LoV) | 71 / 10 / 0 | 51 / 0 / 0 |
| Necrons (NEC) | 122 / 15 / 6 | 63 / 0 / 0 |
| Orks (ORK) | 127 / 13 / 0 | 40 / 0 / 0 |
| Space Marines (SM) | 348 / 25 / 0 | 141 / 0 / 0 |
| T’au Empire (TAU) | 80 / 16 / 7 | 31 / 0 / 0 |
| Thousand Sons (TS) | 71 / 22 / 0 | 45 / 0 / 0 |
| Tyranids (TYR) | 90 / 19 / 1 | 51 / 0 / 0 |
| Unbound Adversaries (UA) | 0 / 0 / 0 | 0 / 0 / 0 |
| World Eaters (WE) | 70 / 13 / 0 | 39 / 0 / 0 |
| **All** | 2464 / 363 / 59 | 1202 / 0 / 0 |

## Where the game differs from the card

Every rule whose data says so (its `note`, which the player sees too): 107. To close one, make the engine play the
card and delete the note.

| Army | Rule | What the game does |
|---|---|---|
| AS | Devastating Refrain | The Deadly Demise part is not automated |
| AS | Righteous Rage | Always 3 dice (the card: up to 3) |
| AS | BLAZING IRE | Its player says who gets out; the game sets them up (the card: placed by you) |
| AS | SHIELD OF FAITH | For the unit that suffers the wound (the card: or a JUMP PACK unit within 3" of it) |
| AS | BASTION OF FAITH | While Righteous: every CELESTIAN SACRESANTS unit within 6" (the card: one) |
| AdM | Battle Protocols | Picked again each Command phase (the card: it lasts until another is picked; Aegis at the start) |
| AdM | Line-breakers | +2 when within 6" of a BATTLELINE unit after the charge (the card: when it started the charge) |
| AdM | Tactica Obliqua | 6" when it starts near a BATTLELINE unit (the card: when it ends wholly within 6" of one) |
| AdM | Cantic Thrallnet | Picked in your Command phase (the card: at the start of the battle round) |
| AdM | Necromechanic | The first failed save each battle round (the card: you choose which) |
| AdM | Stealth-Screened Cybercanids | Lone Operative (the card: 15") |
| AdM | EXTINCTION ORDER | Every enemy unit on an objective within 24" (the card: one objective marker) |
| AE | Branching Fates (Psychic) | Hit and Wound rolls (the card: also a Damage roll) |
| AE | Stave of Kurnous | Played as [PRECISION] on every attack (the card: on a Critical Wound) |
| AE | SEER’S EYE | Its attacks ignore modifiers (the card: to AP and Damage, against the selected unit) |
| AM | Death Befitting An Officer | On a 2+ it shoots the attacking unit once more before it is removed (the card: any target) |
| AM | Deathstrike Missile | Its marker is placed in your Command, Movement or Shooting phase (the card: when selected to shoot) |
| AM | Line-breaker | Shooting enemy units engaged with it (the card: demolisher battle cannon only) |
| AM | Rolling Fortress | Within 3" of the Baneblade (the card: not fully visible because of it) |
| AM | Airborne Insertion | Its player says who gets out; the game sets them up (the card: placed by you) |
| AM | Ablative Plating | The first failed save in the battle (the card: you choose which) |
| AM | Rapid Strike Vehicle | Adds the OC of embarked models (the card: +1 per 3 models) |
| AM | Vox-relay Beacon | It goes on an objective (the card: anywhere outside the enemy deployment zone); REGIMENT units within 6" of it can be given Orders at any range |
| AM | Bold Leadership | Embarked in a TRANSPORT on the objective is not checked |
| AM | FLEXIBLE COMMAND | One Officer unit (the card: any number) |
| AM | ON MY POSITION | With two or more engaged enemy units your unit suffers 3D3 for each (the card: once) |
| CD | Champion Slayer | Regaining D6 wounds after destroying one is not automated |
| CD | Pall of Despair (Aura, Psychic) | Regaining wounds for failed tests is not automated |
| CD | Soulstealer | One roll after it fights (the card: one per model destroyed) |
| CD | Infernal Puppeteer | Every enemy unit visible to it (the card: visible to any friendly LEGIONES DAEMONICA TZEENTCH unit) |
| CD | Shadow Form Abilities | Chosen in your Command phase (the card: at the start of the battle round) |
| CD | THE REALM OF CHAOS | Asked at the end of the opponent's Fight phase (the card: end of their turn) |
| CD | FLICKERING REALITY | Hit rolls of 1 end the attack (the card: a rolled number, which a Flux token can re-roll) |
| DRU | Visions of Butchery | Every embarked model counts (the card: WRACKS models) |
| DRU | Void Mine | Only the selected model's unit is rolled for (the card: every enemy unit within D6" of it) |
| DRU | Phantasmal Smoke | Within 6" of a DRUKHARI TRANSPORT (the card: wholly within) |
| DRU | Sadistic Fulcrum | Every DRUKHARI TRANSPORT within 6" while the bearer's unit is Empowered in the Shooting phase (the card: one of them) |
| DRU | VICIOUS BLADES | Six dice (the card: one per embarked model) |
| DRU | CONNOISSEURS OF PAIN | A HAEMONCULUS COVENS unit gets its token back at once (the card: at the end of the phase if it is still on the battlefield) |
| DRU | POSTMORTALITY | 1 Pain token spent: it returns with 1 wound (the card: 1-3 tokens, as many wounds) |
| EC | REACTIVE DISEMBARKATION | Its player says who gets out; the game sets them up (the card: placed by you) |
| GC | Summon the Cult | The game picks the place of the marker, within 12" of this model (the card: you do) |
| GC | Claimed for the Cult | One die (the card: one per objective with such a unit) |
| GC | Cult Infiltration | The game moves the marker, up to 6" towards the enemy (the card: you do) |
| GC | Psychological Saboteur (Aura) | +1 to Wound for every attack on it (the card: TYRANIDS attacks) |
| GC | Swallow Whole | Heals once per fight (the card: per model destroyed by the maw) |
| GC | Starfall Shells | Lasts until your next Command phase (the card: your next Shooting phase) |
| GC | Death Befitting An Officer@Leman Russ Commander | On a 2+ it shoots the attacking unit once more before it is removed (the card: any target) |
| GC | Rolling Fortress@Baneblade | Within 3" of the Baneblade (the card: not fully visible because of it) |
| GC | Deathstrike Missile@Deathstrike | Its marker is placed in your Command, Movement or Shooting phase (the card: when selected to shoot) |
| GC | Line-breaker@Leman Russ Demolisher | Shooting enemy units engaged with it (the card: demolisher battle cannon only) |
| GC | Ablative Plating@Rogal Dorn Battle Tank | The first failed save in the battle (the card: you choose which) |
| GC | Rapid Strike Vehicle@Centaur RSV | Adds the OC of embarked models (the card: +1 per 3 models) |
| GC | TIRELESS FERVOUR | The charge must end engaged with an enemy unit already engaged (the card: engaged with a friendly CHARACTER unit) |
| GC | BIO-HORROR REVELATION | Every enemy unit within 9" gets -1 to Hit until the end of the phase (the card: a Leadership test at -1 when selected to shoot, only against your unit) |
| GC | PSI SURGE | Its restriction (the card: not again until the end of your next Command phase) is not checked |
| GC | EYES OF THE CULT | Enemy units within 6" (the card: within the same terrain area) |
| GK | Guardians of the Machine | Any time (the card: when a charge ends engaged with a GREY KNIGHTS VEHICLE within 6") |
| AoI | Acrobatic Escape@Callidus Assassin | Back to Strategic Reserves (the card: also a D6" Fall Back move at the end of the Fight phase while engaged, not offered) |
| QI | SQUIRES OFTHE HUNT | One Armiger (the card: or a Titanic Knight, with every Armiger under its Bondsman ability) |
| LoV | Preymark Crest | [PRECISION] on every attack (the card: on Critical Wounds) |
| LoV | Bastion Shield | Within 12" (the card: 18" for 1YP, not offered) |
| LoV | Quake Supervisor | +1 to Hit for any target (the card: targets visible to the bearer) |
| LoV | Precursive Judgement | Within 6" of a TRANSPORT (the card: wholly within) |
| LoV | SECURE POSITIONS | Its player says who gets out; the game sets them up (the card: placed by you) |
| NEC | Atavistic Instigation | The target ducks for cover, -1 to Hit until your next turn (the card: its player may let it stand firm instead, Critical Hits on 5+) |
| NEC | Canoptek Swarm | One model (the card: one per SPYDER model in this unit) |
| NEC | Gravitic Pulse | Chosen at the start of the opponent's Command phase (the card: Movement phase); a FLY unit rolls each time it starts a move (the card: ends a move) |
| NEC | Plasmacyte | Once per battle (the card: once per Plasmacyte) |
| NEC | Matter Absorption | Regains 3 wounds (the card: as many as the mortal wounds) |
| NEC | DEPLOYMENT | When first set up, each model becomes a separate unit (the 12" set-up limit is not checked) |
| NEC | Prophet of Destruction | Checked after it fights (the card: also after it shoots) |
| NEC | Soulless Reaper | Enemy units Falling Back from it take a Leadership test (the card: a D6, 3+ they must Remain Stationary) |
| NEC | Triarch Abilities | Chosen in your Command phase (the card: at the start of the battle round) |
| NEC | PROTOCOL OF THE ETERNAL REVENANT | It returns in its unit (the card: as a unit of its own); once per battle |
| NEC | PROTOCOL OF THE UNDYING LEGIONS | D3 wounds (the card: D3+1 with a CHARACTER leading the unit) |
| NEC | SYNERGISTIC EMPOWERMENT | The whole unit counts as CRYPTEK this phase (the card: one model) |
| ORK | Pilin’ Out | Its player says who gets out; the game sets them up (the card: placed by you) |
| ORK | Flyboss | Riling up nearby Aircraft / Deffkoptas after its ingress move: by hand |
| ORK | FLYIN' HEADBUTT | Any enemy unit (the card: within 12"); its Deadly Demise is still rolled |
| SM | MIGHT OF THE MACHINE SPIRIT | Modifiers to Advance and Charge rolls are ignored too (the card: M, BS, Hit and Wound rolls) |
| SM | BURNING VENGEANCE | Its player says who gets out; the game sets them up (the card: placed by you) |
| TAU | Kroot Linebreakers | The Battle-shock test comes when it suffers mortal wounds (the card: when models are destroyed) |
| TAU | Kroot Packmates | Any friendly KROOT unit within 6" (the card: KROOT INFANTRY) |
| TAU | Retro-thrusters | The Fall Back option is made by hand |
| TAU | Thermoneutronic Projector | Every T'au flamer of the bearer (the card: one) |
| TAU | Plasma Accelerator Rifle | Every plasma rifle of the bearer (the card: one) |
| TAU | Supernova Launcher | Every airbursting fragmentation projector of the bearer (the card: one) |
| TAU | COMBAT EMBARKATION | The charge keeps its targets (the card: new ones can be picked) |
| TS | INEXORABLE ADVANCE | Modifiers to Charge rolls are ignored too (the card: Move and Advance rolls) |
| TYR | Perfectly Adapted | Hit, Wound and Damage rolls (the card: also Advance and Charge rolls and saving throws) |
| TYR | Naturalised Camouflage | Every ENDLESS MULTITUDE unit within 9" in battle round 1 (the card: up to three, picked at the start) |
| TYR | UNSEEN LURKERS | 18" (the card: 6" for a Lone Operative unit) |
| TYR | IRRESISTIBLE WILL | Every TYRANIDS unit (the card: within 6" of the SYNAPSE unit) |
| TYR | ENFILADING EMERGENCE | Until the end of your next turn (the card: your next Fight phase) |
| WE | Meet Any Challenge | Its player says who gets out; the game sets them up (the card: placed by you) |
| WE | FURY UNLEASHED | Its player says who gets out; the game sets them up (the card: placed by you) |
| Detachment | Siege Regiment | Lasts until your next Command phase (the card: until the end of the battle round) |
| Detachment | Subterranean Assault | Tunnel Markers: placed where a BURROWER arrives from Reserves, removed by enemy models ending a move within 3"; Deep Strike within 9" of one is allowed more than 6" from enemies (other Reserves arrivals near a marker are not offered) |
| Detachment | Shadow Legion | UNDIVIDED units make Dark Pacts (darkPacts.ts); the HERETIC ASTARTES list is not checked when building |
| Detachment | Annihilation Legion | +1 to the Charge roll when a target of the charge is Below Half-strength (not automated) |
| Detachment | Brotherhood Strike | Also after an ingress move (the card: the Deep Strike ability only) |
| Detachment | Augurium Task Force | Offered even when Gate of Infinity took the most units it could (the card: only when it did not) |
| Detachment | Doctrina Imperatives | Chosen in your first Command phase of each battle round (the card: at the start of the battle round) |
| Detachment | Rad-Zone Corps | Bombardment: every enemy unit stands firm, D3 mortal wounds on a 3+ (the card: its player may take cover instead) |
| Detachment | Lords of the Forge | The Data Screed (the card: or the unit stays hidden after shooting, not offered) |
| Detachment | Voice of Command | Orders are issued in your Command phase (the card: also just after the Officer disembarks or arrives) |

## Only shown

Abilities with nothing to run in a battle: army-building lines (the builder checks them), or rules the flat board and the
terrain already cover.

| Ability | Why | Army |
|---|---|---|
| Holy Vanguard | Its Leader gets Scouts 6" when it starts embarked (army building) | AS |
| Holy Mission | Scouts 6" / Infiltrators by the unit it joins (army building) | AS |
| ATTACHED UNIT | Army building: which Leaders can join this unit | AS |
| SUPREME COMMANDER | Army building: must be your WARLORD | AdM, AM, CD, GC |
| Data-severed | Without KASTELAN ROBOT models the Datasmith counts as INFANTRY | AdM |
| SYDONIAN SENTINEL | Army building: cannot be your WARLORD | AdM |
| ATTACHED UNIT | Army building: Leaders can join this unit | AdM |
| TL-4Ø9 | No rule text | AdM |
| Flip Belt | The board is flat: vertical distance never counts | AE, DRU |
| Extreme Mobility | The board is flat: vertical distance never counts | AE |
| TRAVELLING PLAYERS | Army building: at most one of this model | AE, DRU |
| PATH OF DAMNATION | Army building: cannot be your WARLORD | AE, DRU |
| SERVANT OF THE WHISPERING GOD | Army building: no other Epic Heroes (excluding Ynnari) | AE |
| AVATAR OF THE WHISPERING GOD | Army building: no other Epic Heroes (excluding Ynnari) | AE |
| EMBARKING | Transport capacity: each model counts as 2 | AM, GC |
| LOYAL PROTECTOR | Army building: joins a Command Squad | AM |
| LONER | Army building: cannot be your WARLORD | AM |
| Emplacement Platform | Terrain: models can stand on the platform | AM, GC |
| DEPLOYMENT | Not automated: setting up the defence line sections | AM |
| USING COMMISSAR GRAVES | Army building: one Commissar Graves | AM |
| MANIFESTATION OF DESTRUCTION | Army building: cannot be your WARLORD or take Enhancements | CD |
| DAEMONIC ALLEGIANCE | Army building: pick KHORNE, TZEENTCH, NURGLE or SLAANESH | CD |
| HORRORS ARE PINK. HORRORS ARE BLUE. WHEREONCE THERE WAS ONE, NOW THERE ARE TWO. | Datasheet change when no Pink Horror is left | CD |
| Dark Pacts | Only when the Army Faction is HERETIC ASTARTES: not in a Chaos Knights army | QT |
| Infused with the Blessings of Nurgle | No effect in a Chaos Space Marines army (Faction Pack FAQ) | CSM |
| ATTACHED UNIT | Leaders that can join Legionaries can join this unit (army builder) | CSM |
| DEPLOYMENT | Both parts are one model | DG |
| Synapse | Applies only when your Army Faction is Tyranids | GC |
| HUNTER ORGANISM | Army building: cannot be your WARLORD | GC |
| Shadow In The Warp (Ravener Prime only) | Applies only when your Army Faction is Tyranids | GC |
| SHADOW ASSIGNMENT | Warlord restrictions and duplicate-Assassin limits are enforced. | AoI |
| NAVY BODYGUARD | The allied Retinue exemption is enforced by Assigned Agents army composition rules. | AoI |
| INQUISITORIAL HENCHMEN | The allied Retinue exemption is enforced by Assigned Agents army composition rules. | AoI |
| ATTACHED UNIT | Deathwatch Kill Team leaders can attach to Aquila Kill Team; Inquisitor/Priest leaders can attach to Sanctifiers and gain Scouts 6". | AoI |
| Doctrina Imperatives | Not used by Mechanicus Allies in a Questor Forgepact (Faction Pack FAQ) | QI |
| ENSLAVED STAR GOD | Army building: this model cannot be your WARLORD | NEC |
| C’TAN SHARD | Army building: this model cannot be given Enhancements | NEC |
| SUPREME COMMANDER | Army building: this unit must be your WARLORD | NEC |
| Powers of the C’tan | Pick the two C'tan Powers weapons yourself (all are listed) | NEC |
| CRYPTEK RETINUE | Army building: joins a unit led by a CRYPTEK INFANTRY model | NEC |
| CANOPTEK RETINUE | Army building: joins a unit led by a CRYPTEK model | NEC |
| INDEPENDENT POWER | Army building: Farsight and Ethereals cannot be in the same army | TAU |
| DS8 Support Turret | The support turret missile system is on the unit's weapon list; use it only after Remaining Stationary | TAU |
| BODYGUARD | Army building: two Leaders on a 20-model unit | TAU |
| Droneport | The drone defender weapons are shot at eligible targets as usual | TAU |
| Tidewall Defence Platform | Wounds 15 with the platform (datasheet) | TAU |
| MV15 Gun Drone | Its weapon is on the unit's weapon list | TAU |
| Transport Bay | Carries 12 TACTICAL DRONES models; no datasheet in the game is a Tactical Drones unit, so nothing can embark | TAU |
| HUNTER ORGANISM | Army building: it cannot be your Warlord | TYR |
<!-- status:end -->
