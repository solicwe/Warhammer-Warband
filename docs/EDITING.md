# Editing the rules

Every rule of the game is data. Change the file, run `npx vitest run src/engine/rulesData.test.ts src/rules-engine/cards.test.ts`
(seconds: a field, condition or moment the engine does not read fails), then the faction's own test file. Step lists for
the common jobs are in `CONTRIBUTING.md`; the fields themselves are documented where they are declared: `Effect` in
`src/rules-engine/effects.ts`, `ActSpec`, `TargetSpec` and `Action` in `activations.ts`, `StratRule` in `stratagems.ts`.

## Which file holds what

| To change | Edit |
|---|---|
| A number on a datasheet (M, T, Sv, W, weapons, keywords) | `data/overrides/<ID>.json` (format: `data/overrides/README.md`), then `npm run data`. Never `public/data/factions/*.json`: it is generated |
| Space Marines, Adeptus Custodes datasheets | `data/packs/<ID>.listforge-pack.json` (and `SM.cards.txt` for the stratagem cards): their codex packs replace the Wahapedia export |
| Points, enhancement prices, Detachment Points, Force Dispositions | a new `data/points/mfm-YYYY-MM.txt` (files are read in name order, a later one wins; format in `scripts/build-data.mjs`, "points updates") |
| Errata and FAQ wording (card text, weapons, keywords) | `data/errata/*.json`, `{ID: patch}`, applied last. The rule that runs is changed in the files below as well |
| A hand edit already made in `public/data` | `npm run data:capture` turns it into `data/overrides/final/<ID>.json` and checks that a rebuild gives the same files. It drops a patch the export already contains, and matches list entries by `name`: a rename belongs in the pack |
| A unit's ability, an Enhancement | `data/abilities/<ID>.json` |
| An ability any army can have (Strategic Commander, Tactical Leader) | `data/ability-rules.json` |
| A stratagem | `data/stratagems/<ID>.json` |
| A detachment rule, an army rule | `data/detachment-rules.json` |
| Detachments that exclude each other | `data/detachment-unique.json` |
| Core rules and core stratagems | `data/core-rules.json` |
| Missions, secondaries | `data/missions.json`; terrain layouts `data/layouts.json` |
| The loadout a new unit starts with | `data/wargear-meta.json`, made by `npm run data:meta` |
| Base sizes and hulls | `HULLS` and `ROUND` in `src/engine/army.ts` |
| Pictures | `public/images/README.md` |

Rules that keep a state of their own live in code, in `src/factions/`: Rituals (`rituals.ts`), Flow of Magic (`flow.ts`),
Dark Pacts (`darkPacts.ts`), Pledges and Favoured Champions (`emperorsChildren.ts`), Plagues and Contagion
(`deathGuard.ts`), Knights (`knights.ts`), Orders (`orders.ts`) and so on. `src/factions/index.ts` registers them.

## How the game finds a rule

An ability is looked up by its card name, in this order:

1. `Name@Datasheet` (an Enhancement: `Name@Detachment`), 2. `Name`, 3. the name without its last parenthesis, all in the
army's own file; 4. `data/ability-rules.json`; 5. the other armies' files; 6. for some armies, the text of the card.

A stratagem: `NAME@Detachment`, then `NAME`, then the card's own words.

**A bare name counts for every card that has it.** Two datasheets or Detachments that share a name with different rules
each need an `@` entry, or one of them silently plays the other's rule.

`"status": "auto"` with neither `effects` nor `act` does nothing. When the rule runs from `detachment-rules.json` or a
faction module, say so with `"code": true`.

## Conditions

`if` (and `unitIf`, `botIf`) is a list, and every entry must hold; `any:a||b` is either, `!x` is not. The words are the
cases of `cond()` in `effects.ts`: `charged`, `onControlledObjective`, `belowHalf`, `within:9`, `targetKw:VEHICLE|MONSTER`,
`near:6:PSYKER`, `yetToShoot` ... `target…` ones look at the other unit.

A `units` list is a filter in which **every entry must fit**: `["INFANTRY", "!TERMINATOR", "KHORNE|SLAANESH"]`. `|` is
either, `!` is not, `kw:`, `name:` and `id:` are exact. A misspelled keyword matches nothing, without an error.

Some models of a unit may have a keyword the others lack (the leader of a command squad is a CHARACTER, his men are not):
`DatasheetData.only`, read from the model column of the export.

## Stratagems

The card is read first (`src/rules-engine/stratagemCard.ts`): its phase and whose turn, the moment ("just after an enemy
unit has selected its targets"), who it is for, what that unit must or must not have done, how often it may be used, and
its effect. **Write only what the card's words do not say, or what is read wrongly.** `npx vitest run
src/rules-engine/cards.test.ts` fails when a card has an effect the game does not play.

```json
"ARMOUR OF CONTEMPT": { "buffs": ["enemyAp-1"] },
"MOTIVE IMPERATIVE": { "effects": [{ "move": 3, "advanceBonus": 1, "chargeBonus": 1 }], "until": "nextCommand" },
"RAPID DISPERSAL": { "unitIf": ["disembarkedThisTurn"], "do": [{ "move": "D6" }] },
"GRAVIMETRIC GRENADE": { "enemy": { "range": 12, "visible": true }, "enemyEffects": [{ "chargeBonus": -1 }] },
"INSPIRATIONAL BATTLE CANTICLES": {
  "enemy": { "ours": ["kw:ADEPTA SORORITAS", "battleShocked"], "range": 6 }, "do": [{ "on": "target", "unshock": true }] }
```

| Field | Meaning |
|---|---|
| `buffs` | short forms: `hit+1 wound+1 ap+1 lethal sustained1 devastating ignoresCover rerollHits rerollWounds ...`, for the unit under attack `enemyHit-1 enemyWound-1 enemyAp-1 damage-1 fnp5 cover save+1` |
| `effects`, `until` | anything an ability can do, for the `phase` (default), `turn` or until `nextCommand` |
| `do` | things that happen now: `move`, `surge`, `mortals`, `heal`, `revive`, `reserves`, `unshock`, `disembark` (`one` or `any` of the units inside; their player says who) ... |
| `choice` | "select one of the following": a list of options, each with a `label` and its own effects |
| `enemy` | the card also needs an enemy unit: `range`, `visible`, `kw` (any of them), `hitBy`, `lastActor` ... Its effects go in `enemyEffects` or in a `do` with `"on": "target"` |
| `enemy.ours` | ... or one of your own units ("select one friendly WORLD EATERS unit within 6\""): the conditions that unit meets |
| `several` | "up to two units", "one INFANTRY unit and one VEHICLE unit": `{min, max, of: [{kw, ...}], within}`. Mostly read from the card. `once` in an option is done one time, not per unit; `each` in `enemy` means each of them must be able to pick it |
| `targetFrom` | `reserves`, `destroyed` or `embarked`: the unit it is for is not on the battlefield |
| `react`, `askAt` | the moment it is offered at, when the words do not tell. `askAt`: a person is asked, the bot has its own routine |
| `unitIf` | conditions added to those read from the card |
| `limit`, `limitPer`, `notWith` | "once per turn", "not the same unit twice", "not together with" |
| `bot`, `botIf`, `botReact` | when the bot thinks of it (`attack`, `defend`, `never`); most are worked out from the effect |
| `note` | what the game does differently, as "X (the card: Y)". The player sees it and `docs/RULES_STATUS.md` lists it |

Traps:

- A card that says an arriving unit "can be set up anywhere" needs `"deepStrike": true` next to `deepStrikeRange`: the
  range alone only changes the distance of a unit that already has Deep Strike.
- A unit set up closer than 8" by a rule cannot charge that turn. `"arriveCharge": true` when its card says it may,
  `false` when the card forbids the charge wherever the unit lands.
- `onlyTargets: <condition>` makes a unit attack one enemy unit only. `stratRepeat` lets a stratagem be used again in
  the phase, `stratDiscount` changes its price; both name the cards they are about.
- Words in parentheses are not read. If one matters, it goes in the data.
- "Ignore modifiers" is five fields, one for what the card names: `ignoreMods` (its attacks), `ignoreMoveMods` (Move, Advance
  and Charge), `ignoreLdMods` (Leadership), `ignoreTestMods` (Battle-shock and Leadership tests), `[IGNORES COVER]`.
- +1 to Battle-shock tests is `shockBonus`; to Battle-shock and Leadership tests, `testBonus`.

## When a person is asked

Nothing usable may stay hidden, and the game never chooses for a person or spends their CP.

- In your own turn, cards and abilities of the phase are **listed** (the Abilities row, the Stratagem list).
- In the opponent's turn, and in the middle of a roll, they are **asked at their moment**. The moments are the
  `ReactOn` list in `src/engine/state.ts`: `targeted`, `enemyMoved`, `enemyShot`, `ownDestroyed`, `fightPhaseEnd` ...
- "Select one unit / objective / option" is a **pick**: `askPick(s, {rule, player, of, ids})` and
  `onPick(rule, handler)` in `src/engine/picks.ts`. A person chooses; a bot, or a person with a single candidate, gets
  the first of `ids`, so list the best first. Abilities do this by themselves. Never sort by points and take the first.
- A rule that asks who is a person calls `playsItself(s, p)`, never `s.autoRules` (a test checks it).
- A question of any kind goes through `openQuestion`, never `s.window = ...`: it waits its turn behind an open question
  or attack, and a phase does not end while one is open.

## Abilities

```json
"Example": {
  "effects": [{ "if": ["charged"], "attack": "melee", "ap": 1 }],
  "act": {
    "when": "afterShooting", "limit": "turn", "auto": true,
    "target": { "side": "enemy", "hit": true, "units": ["INFANTRY"] },
    "do": [{ "on": "target", "buff": [{ "move": -2 }], "until": "nextTurnStart" }],
    "label": "-2\" Move to a unit it hit"
  }
}
```

`effects` hold as long as their conditions do. `scope` says for whom: `unit` (default), `model`, `led` (the unit this
character leads), `aura` / `enemyAura` with `range`, `army`. `act` is used at a moment:

| Field | Meaning |
|---|---|
| `when` | the trigger. A trigger a person presses is listed in `PRESSED` (`src/ui/battle/shared.tsx`) or asked through `ACTS_AT` (`activations.ts`); an `auto` one is fired by a `fire(...)` call in the turn loop. A new trigger needs one of the three |
| `auto` | it happens by itself. If it says "select", a person still picks |
| `ask` | with `auto`: "you can": the person is asked and may keep it for later |
| `limit`, `battleUses`, `per` | `phase`, `turn`, `round`, `battle`; "twice per battle" on top of that; counted for the `army` instead of the unit. Counted by ability name: a granted ability counts for each unit that has it |
| `target` | who can be picked: `side`, `range`, `visible`, `units`, `hit` (by this unit, this phase), `unengaged`, `far`, `ctxUnit` ("that unit"), `count` (up to N), `each` (all of them, no pick) |
| `needDestroyed`, `needUnitDestroyed` | only when the attack destroyed an enemy unit; for `friendlyDeath`: only when the whole unit died |
| `do` | the actions. `until`, `if`, `mark` and `bearerOnly` belong on the action, not on the `act`. `oneOf` is "select one of the following" (`need`: only while it holds), `thenEnemy` "then select one enemy unit", `setQuarry` "that unit becomes its prey" (`targetQuarry`, `quarryAlive`), `seek` "select one objective" (`onSeekerObjective`) |
| `ldTest`, `pass`, `fail` | a Leadership test decides between two lists of actions (`ldBranch` inside an action holds effects instead) |
| `roll`, `table`, `each`, `perModel` | dice and what each result does; `most` limits how many units it reaches |
| `botUse`, `botIf`, `botOnly` | when the bot uses it; `botOnly` when a person has a button for the same thing |
| `label` | what the button does, in a few words |

Things that have gone wrong before, and what the data tests catch, are in the `rules-data` skill.

## Detachments and army rules

`data/detachment-rules.json`, key = the Detachment (an army rule: its name plus `"armyRule": true`): `effects`, `choice`
(doctrines and the like), `grants` (abilities given to units), `acts` (used at a moment; `armyWide` for one button for the
army), `addKeywords`, `freeDie`. `auto` is `full`, `partial` or `manual`, with what is missing in `manual`.

## A new faction

1. `npm run data -- --fetch` (or CSV files in `data/raw`), then correct values in `data/overrides/<ID>.json`.
2. `data/abilities/<ID>.json` and `data/stratagems/<ID>.json`, registered in `FACTION_RULES` (`effects.ts`) and `BOOKS`
   (`stratagems.ts`).
3. Its Detachments in `data/detachment-rules.json`; state of its own in `src/factions/<faction>.ts`.
4. `UPDATE_STATUS=1 npx vitest run src/engine/rulesStatus.test.ts` rewrites the table in `docs/RULES_STATUS.md`.

The army list, New battle, the builder and the battle need no change for a new faction.
