# Architecture

A Warhammer 40,000 (11th edition) battle simulator that runs entirely in the browser: army builder, a rules engine
that plays the five phases, a bot opponent, and a companion for games on a real table. React 19 + TypeScript + Vite,
tested with Vitest.

## Layers

```
src/ui/            React screens: army builder, battle setup, battle, tabletop companion
src/ai/            the bot: movement, targets, stratagems, lookahead (runs in a Web Worker in the browser); damageLab.ts plays one target against many attackers (from several rosters, chosen weapons, army rules and Rituals, damage per weapon) many times
src/factions/      army rules that keep state of their own; index.ts registers them with the engine
src/rules-engine/  rules as data: effects, activations, stratagems, detachment rules, the ability text reader
src/engine/        game state, the turn loop, dice, attacks, line of sight, terrain, missions, events
src/services/      what the app keeps on the device (storage.ts); the place a cloud sync hooks in
data/              the rules as JSON; public/data/factions/*.json holds the datasheets
```

Dependencies go one way: `ui -> ai -> factions -> rules-engine -> engine`. The engine and the rules engine never
import a faction module or bot code (`src/engine/layers.test.ts` checks it); `game.ts` loads `src/factions/index.ts`,
which registers every faction with the hooks below.

- **`src/engine/`** and **`src/rules-engine/`** know nothing about React. Every rule is a function of `GameState`
  (see `src/engine/types.ts`). The UI and the bot call the same functions, so anything the player can do the bot can
  do, and every game can be replayed from its seed.
- **One faction's own state** goes in the `ext` slot of the unit, player or game, under the rule's name
  (`ext(u, 'Rule name', () => ({ ... }))` in `state.ts`), not in a new field of the core types. Named rule checks
  inside `src/engine` are capped per file by `layers.test.ts`: move them out to rule data or a faction hook, never add one.
- **`src/ui/`** renders a `GameState` and turns taps into engine calls. Game state lives in `store.ts` (`useGame`):
  each action clones the state, applies one engine call and keeps an undo snapshot. Live games also record each
  committed state for replay; undo removes the matching replay frame. Replay seeks through those states while the
  board replays movement and attack effects without replacing the mounted screen.
- **`data/`** holds the rules as data. Most rules are added or fixed here without touching code.

## The game loop

`game.ts` owns the flow: `createGame` -> deployment -> battle rounds -> `startTurn` -> Command, Movement, Shooting,
Charge, Fight (`endPhase` moves from one to the next) -> end of turn -> end of round -> game over.

Faction rules (Knights' Code Chivalric, Drukhari Pain tokens, Daemons' Shadow of Chaos ...) do not live in the core.
The engine and rules engine import no faction module. They emit events and ask the hooks in `src/engine/events.ts`
and `src/engine/combatMods.ts`; each faction module registers in `src/factions/index.ts`.

### Events and modifiers

`src/engine/events.ts` is the list, each with a line on when it is sent or asked and what it carries:

- `on(name, handler)`: something happened. In order: `battleSetup`, `setup`, `preBattle`, `battleStart`,
  `turnBegin`, `roundStart`, `turnStart`, `commandStart`, `commandEnd`, `movementStart`, `movementEnd`, `shootingStart`,
  `fightStart`, `phaseEnd`, `turnEnd`, `roundEnd`. A unit: `arrived`, `moved`, `unitSelected`, `targetChosen`,
  `attackDone`, `attacksDone`, `unitDestroyed`, `shockResult` ...
- `addModifier(name, fn)`: a question several rules can answer; `events.ts` combines the answers (a sum, the smallest,
  the first reason, any).

### Other extension points

| Hook | Where it is used | Example |
|---|---|---|
| `addCombatMods` (`combatMods.ts`) | every weapon profile of an attack: hit, wound, AP, Strength, re-rolls, weapon abilities, critical thresholds | Doctrina Imperatives, Power from Pain |
| `addDieRescue` | a failed roll can be replaced by a die from a pool | Acts of Faith, Strands of Fate |
| `addCondition` | an `if` condition in the rule data | `inSynapse`, `quality:...` |
| `addEffectSource` | effects a module keeps for a unit outside its abilities | Blessings of Khorne, Plagues |
| `addActionHandler` | faction keys in an ability's `do` actions | Bondsman, Signal Pox |
| `addStratSpecial` | a stratagem's `special` | Malefic Surge |
| `addTargetFilter` | a stratagem target filter | `contagion` |
| `addChoiceHooks` | detachment / army rule choices (why an option is blocked, what picking it does) | Code Chivalric, Nurgle's Gift |

Handlers and providers run in the order they are registered in `src/factions/index.ts`. The dice come from one seeded
generator, so that order is part of the game's behaviour and must not change by accident. Register functions
through an arrow (`(s, u) => fn(s, u)`), not by value: modules can load in either order.

## The rules pipeline

Most rules are not code but data, read by three engines:

1. **Effects** (`effects.ts`): passive rules. An `Effect` changes attacks (`hit`, `wound`, `ap`, `reroll`, weapon
   `abilities` ...), defence (`defend`: `inv`, `fnp`, `hit`, `damage` ...) or the unit (`move`, `oc`, `stealth`,
   `eligible` ...). `scope` says who gets it (`unit`, `model`, `led`, `aura` with `range`, `enemyAura`, `army`).
   `if` lists conditions, all evaluated by `cond()`. `effectsFor(s, u)` collects everything in force on a unit
   from its abilities, enhancements, detachment rules, army rules and timed effects. An ability that comes with an item
   reaches the models that carry it (`bearersOf`).
2. **Activations** (`activations.ts`): rules used at a moment. An `act` has `when` (a trigger such as
   `commandStart`, `selectedToShoot`, `enemyMovedNear`, `opponentMovementEnd`), `limit` (once per phase / turn /
   round / battle), a `target` filter and `do` (actions: `move`, `mortals`, `heal`, `buff` with `until`, `mark` ...).
   With `auto: true` it fires by itself; otherwise the player gets a button and the bot decides with `botUse` / `botIf`.
3. **Stratagems** (`stratagems.ts`, `stratagemCard.ts`): the card's own words say when it is offered, who it is for, how
   often, and most of what it does. An entry in `data/stratagems/<ID>.json` only corrects or adds. `canUseStratagem` and
   `spendStratagem` (`state.ts`) check the timing and target and take the CP for every stratagem.
4. **Questions** (`picks.ts`): whatever a rule lets a player choose is asked, never decided for them. `askPick(s, ...)`
   opens the question and `onPick(rule, handler)` does what was picked; a bot, or a person with one candidate, gets the
   first of the list at once. Every question goes through `openQuestion`: it waits behind an open question or attack, and
   a phase does not end while one is open (`stepsDone` in `game.ts` runs each step of the end of a phase once). A
   question from the middle of a roll throws `MidStep`; `runStep` (`state.ts`) plays the step again with the answer.
   Who is asked: `playsItself(s, p)`. `s.autoRules` holds every person of the app, so no rule reads it.

One place does each thing: `rollShock` for every Battle-shock and Leadership test, `disembarkSpots` / `getOut` for every way
out of a transport, `bestLd` for the Leadership of a unit, `updateControl` for who holds an objective, `profileNow` for a
weapon as the rules change it (abilities given, raised or taken away, Attacks and Damage set to a number), `rangeNow` for its
Range, `addMod` for every modifier to a Hit or Wound roll (added up, then held to 1), `OFFENCE` for the list of fields that
change a unit's attacks, `kit` functions in `army.ts` (`unitKit`, `reachKit`) for what a unit carries, `heal` / `healUnit` /
`revive` (`healing.ts`) for wounds and models that come back, `transport.ts` for the room in a transport, `chapterAllows`
(`allies.ts`) for what a Space Marine Chapter may take.

Timed effects (`addTimed`) carry an `until` (`phase`, `turn`, `attacks`, `nextCommand` ...) and are removed by `expireTimed`
or, at the end of the attacks they answer, by `attacksOver`, so nothing a rule grants outlives it. An effect given after an
attack was declared is folded into that attack by `applyLateEffects`.

Where the data cannot express a rule, the faction has a module (`knights.ts`, `drukhari.ts`, `rituals.ts` ...)
hooked in through `src/factions/index.ts`, and `cond()` / the effect collectors ask the module.

`rulesData.test.ts` checks the data against the engine: an unknown condition, trigger or misused key fails the
build, because the engine would otherwise skip that rule silently. `effectFields.test.ts` gives every field the data uses
to a unit and fails when nothing changes; `cardWords.test.ts` compares durations and sides with the words of the cards;
`wargearAudit.test.ts` takes every wargear option of every card. `docs/RULES_STATUS.md` (written from the data) lists
what runs, where the game differs from a card, and what is only shown.

## Data

| What | Where |
|---|---|
| Datasheets, detachments, enhancements, stratagem cards | `public/data/factions/<ID>.json`, generated by `npm run data` from the CSV files Wahapedia offers for download |
| Corrections to generated datasheets, prices and card texts | `data/overrides/<ID>.json`, `data/points/`, `data/errata/`: only what the newest export lacks |
| Wargear the export only names; option numbers of armies saved before 24 Dec 2026 | `data/gear.json`, `data/options-were.json` |
| Unit abilities and enhancements | `data/abilities/<ID>.json` |
| Detachment rules and army rules | `data/detachment-rules.json` |
| Stratagems | `data/stratagems/<ID>.json` |
| Core rules, core stratagems | `data/core-rules.json` |
| Missions, terrain layouts | `data/missions.json`, `data/layouts.json` |
| Unit photos | `public/images/units/<ID>/`, indexed by `npm run images` |

## The bot

`bot.ts` is the entry (`botAct` plays one step, `botStep` one step for one side). Movement and positions are
scored in `botMove.ts` with weights from `data/bot-weights.json` (tuned by `scripts/tune.mjs`); on a big board (more
than 150 models brought) it plans with a quicker search so a 2000-point game does not freeze. `botPlan.ts` gives
every unit a role for the turn (home, anchor on an objective, hammer that hunts, screen, firebase, support, taxi);
each objective gets a holder before units go hunting (`pointsFirst`), unless the Idle tactic is `assault`.
`botLook.ts` plays a few copies of the turn in different styles and keeps the best. At the expert level only,
`botTurnPlan.ts` plans the turn the way a tournament player does: each objective worth the VP the primary mission
pays for it (and part of what it pays the enemy), just enough OC to each from the cheapest units that reach it, the enemy models that must die for an objective to change hands, the screen in front
of a planned charge, cards for the units left free, and screens round the home objective against Deep Strike;
movement, target choice, charges and the secondaries read it. `botStrats.ts` spends CP, `botPlus.ts` handles choices (doctrines,
abilities with a decision). In the browser the bot thinks in a Web Worker (`ui/lookWorker.ts`) so the screen stays
live; a step the worker has not answered in 90 s is played on the main thread. Idle mode hands the player's side to
the same code. The live bot is measured against a frozen copy in `src/ai/baseline/` (`arena.test.ts`,
`scripts/elo.mjs`).

## Battle effects

`ui/BattleFx.tsx` draws every effect in SVG over the board (`FxLayer`, about 30 frames a second): one look per weapon
kind (`engine/weaponFx.ts` picks it from the weapon), melee blows, Deep Strike, Deadly Demise, Rituals, and a style
per kind of ability (`skillStyle` in `engine/state.ts`: holy, command, psychic, chaos, fury, waaagh, tech, shield,
plague, necron), each with a wind-up, a release and an aftermath. Sizes follow the board zoom through one factor
(`VIS`). Principles and the parts to build from: the `vfx` skill. The engine reports what a hero does; whatever else a unit is given
(Stratagem, ability, Order, mark) the board finds by comparing the units with the state before (`withStatuses` in `ui/board/statuses.ts`).

## UI

`App.tsx` routes between the five tabs of the tab bar (the same floating bar on wide screens, centred, 560 px at most): Armies (`Home.tsx`, the army
library, and the army builder `src/ui/builder/`: `army.ts` and `joins.ts` its rules without React, `UnitPanel.tsx` and `UnitMenu.tsx` a unit opened under its row and its three dots, one file per sheet), Battles (`BattlesScreen.tsx`: the battle in progress, New battle
`BattleSetup.tsx`, History with replays), Tabletop (`src/ui/tabletop/`, the score sheet for a game on a real table:
`Games.tsx` the list, `Game.tsx` its setup, `Rounds.tsx` its turns and result, `model.ts` its rules and saving), Damage lab
(`src/ui/lab/`: `useLab.ts` what is picked, `DamageLab.tsx` the page; the trials are in `src/ai/damageLab.ts`) and Settings
(`Settings.tsx`). The battle itself is `GameScreen.tsx` (only the layout).
Styles are in `src/ui/styles/` (imported in order by `index.css`; the look is described in `DESIGN.md`); icons in `src/ui/icons/`
(`choose.ts` finds the picture of a weapon or a rule); sounds in `src/ui/sound/` (`player.ts` plays a clip and the music, `cues.ts`
says what an event of the board sounds like).

The battle screen has four parts:

- `src/ui/battle/useBattle.tsx`: the hook that owns every state, effect and action of the battle and returns them as one
  object (`type Battle`). A new piece of state goes here and into its return list.
- `src/ui/battle/panels/*.tsx`: one file per phase or question. Each is `xPanel(g: Battle)` and returns a `Dock`: what the
  panel shows (`body`), what floats over the map (`float`), the main button (`main`), the way back (`back`).
  `panel.tsx` picks the one to show. Shared pieces: `parts.tsx` (headings, questions, dice), `attack.tsx` (targets,
  expected result), `abilities.tsx` (ability rows).
- `src/ui/battle/dock.tsx`: draws that `Dock`: the panel and the bar with the tools and the one main button.
- `src/ui/board/`: the battlefield in SVG. `Board.tsx` puts the layers on each other (mat, shade, ground, terrain, objectives, reach,
  units, words). What they show comes from functions without React, each with its test: `facts.ts` (the short facts of a unit, why a
  place is wrong), `labels.ts` (where words stand), `outline.ts` (one line round many bases), `shade.ts` (what cannot be seen),
  `armyGround.ts`. Hooks move it: `useCamera` (zoom, glide), `usePointers` (fingers and mouse), `usePlayback` (walking, effects), `useShade`.

Saved data is in `localStorage` (`KEYS` in `services/storage.ts`): `w40k11-armies` (army lists), `w40k11-save` (the
battle in progress), `w40k11-battle` (last setup), `w40k11-portraits` (custom photos), `w40k11-battle-logs` (finished
battles and their replays), and settings.

Offline: after one visit everything works without a network, in two parts. The `offline` plugin in `vite.config.ts` writes both lists.

- `sw.js` (`src/serviceWorker.js`, registered in `src/main.tsx`) stores the page, the scripts and sounds, the rules data, icons, terrain and faction emblems
  when it installs (about 15 MB, about 3 MB over the network), one cache for each version; the one before stays for a page that is still open on it.
- `src/ui/offline.ts` then stores what `offline.json` lists, the pictures of every unit and the music (17 MB), while the page is open. Each file has a
  fingerprint: a new version asks only for what changed, and storing goes on where it stopped. Settings shows how far it is, or "Ready".

The `/next/` build is left to its own worker.

## Working on this project

`AGENTS.md` and the skills in `.claude/skills/` (start with `start-here`) give the workflow every change follows:
inventory what exists, decide to extend, replace or add, build the smallest complete change, verify with real
checks, update the docs, and write what the task taught into the area's skill (its "Pitfalls seen before"), so
the skills improve with every session.

Known bugs and technical debt, by priority, are in `docs/05-tech-debt.md`.

## Tests

`npx vitest run <file>` for what you touched: seconds. The whole suite takes about 10 minutes on 4 cores; the longest
file is `src/rules-engine/detachments.test.ts` (35 whole games, 6 minutes in one worker). CI (`.github/workflows/ci.yml`) builds and
runs all of it on every push to `main` and to a pull request. Per-faction rules have their own test files; a rule test starts
from `src/engine/testGame.ts` (two armies on an empty table in a few lines).
