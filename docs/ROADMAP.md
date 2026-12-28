# Roadmap: the renovation of December 2026

This file is the live plan. Whoever continues the work (a person or any AI) starts here: read **Where we are**, do
the first unticked step, tick it in the same commit, and update **Where we are**. The rules of the project are in
`AGENTS.md`; the look is in `DESIGN.md`.

## Where we are

- The owner stops the work here on 28 Dec 2026 to save tokens, after two rounds of their own (below). **Next: step 9, the bot**: the weapon modes (it
  always fires and strikes with the first one), then legal armies to measure with (`src/engine/autoList.ts` breaks the unit limits), then every army
  against the baseline. After it steps 10 to 12.
- After that, small rounds of the owner on 28 Dec: weapons picked by hand, the count of people online with people, visits and minutes (`src/ui/online.ts`),
  a line that asks for a star and feedback, the Outflank band as a tint, the text of Rad-bombardment.
- Finished before them: the owner's list of 28 Dec 2026: sight for each model, Hidden and Command Re-roll by the letter, abilities chosen before the battle, formations with one
  tap (`src/engine/shapes.ts`), what either side's units are given drawn on the map (`src/ui/board/statuses.ts`), no flicker when a datasheet opens, and
  every picture and the music stored after one visit, so that all of it works without a network (`src/ui/offline.ts`).
- Before it: the owner's list of 27 Dec 2026 for the screens: everything smaller (`public/viewport.js`, `tokens.css`), one motion on every page, sheets and
  pages that follow the finger, the menu of a unit that stays open, points of allies, standard words, the Damage Lab with one army on both sides.
- Step 9, first piece, finished with it: how a unit finds its place (`findPlacement`, `formationAt` and their neighbours in `game.ts`) was written anew. The bot's worst step fell
  from 34 s to 2 s, units with a base wider than 6" can arrive from Reserves, big mobs with a leader on a bigger base are set up. On today's engine
  the bot before it and the bot after it decide the same: with all 23 factions (46 games) every pair was split, 0.3 ± 0.4 VP a pair, at 8.0 s and 5.6 s a game.
- Step 9, tried and put away: an exact estimate of damage for the bot (critical hits, Lethal, Sustained, Devastating, Feel No Pain, overkill). Against the game's own
  dice it is off by 7% on average where `expectedDamage` is off by 12%, but the bot won only 9 of 24 games with it (-12 ± 23 VP a pair). The bot's
  weights are tuned to the old numbers, so it needs `scripts/tune.mjs` after it, or it is not worth it.
- Finished before: step 7, the first battle: a ready-made army for each faction (`data/ready-armies.json`), two taps to a battle; all mission cards score and
  read as printed (`endTurn` in `game.ts`), what a card lets a player select is asked (`src/engine/picks.ts`). Step 6, the board: exact line of
  sight (`src/engine/sight.ts`), the map written anew (`src/ui/board/`). Step 5, sounds and music: chosen and levelled by measuring, not by
  ear, so the owner may want some swapped.
- `main` is always playable: a step reaches it only after the full suite.

## The goal, in one paragraph

A battle that a newcomer can play with one thumb on a phone held upright, where nothing usable is ever hidden or
forgotten, that looks like one app from the first screen to the last, sounds real, has a bot worth playing with every
army, and a repository a stranger can clone and extend. Official 11th edition rules stay as they are: a rule is never
changed for the sake of the interface without the owner's yes.

## What the audit found (22 Dec 2026, measured)

Played on the production build at iPhone 13 size (portrait, dark), Space Marines against the bot, plus saved battles
of six armies in every phase.

| What | Found | Target | Now |
|---|---|---|---|
| Screen covered by the panel at rest | Command 61%, Shooting with mission actions 52 to 61%, Charge 39%, Movement 31 to 44% | 35% or less in every phase | Movement 19%, Charge 11 to 25%, Fight 28%, Shooting 34 to 37%; Command 46 to 60% |
| Screen covered while moving a unit | 59%: the destination is under the panel | 25% or less | 25% |
| Scrolling inside the panel | up to 342 px (Command phase) | none at rest | none (phone sideways: Command 250 px) |
| Taps to move one unit | 5 (tile, Normal, stick, Done, tap away) | 3 | 3 |
| Taps to shoot with one unit | 4 to 5 | 3 | 2 to 3 |
| Taps to deploy one unit | 4 | 2 | 2 |
| Solid blue buttons at once | 2 in Movement ("Normal" and "End movement") | 1, always in the same place | 1 |
| Different button looks in the app | 31 (5 of them for the main blue button alone) | 8 or fewer | 9 kinds on 138 screens: row, chip, segments, round, tool, unit, picture, main, second |
| Usable abilities and stratagems shown without searching | none until a unit or the full-screen list is opened | all of them | all: one row in the panel, and a question before the phase ends |
| First load | one script of 4.7 MB (1,280 KB compressed), rules of every army included | 350 KB compressed | step 10 |
| Longest bot step | 5.3 s (1,000 points, desktop CPU) | 2 s | 1.9 to 2.1 s in 24 games |
| Source | `src/engine` holds 127 files in one folder, five files are over 2,000 lines | grouped by subject, nothing over 1,500 | step 10 |
| Stylesheets | 296 KB, five layers over each other | one layer | 73 KB, one layer |

Found while playing: the roll-off says who attacks and then asks the winner to choose; the tips cover the button they
talk about; a Scout step with no Scouts still needs a tap; a move of 0" uses up the unit; ending a phase never says
what is still unused; a new player has no army to play with; on a desktop the camera zooms on a unit at the table edge
until half of the view is empty.

## Decisions

1. **One dock.** Every phase uses the same frame: what is picked, its options, what is ready now, and a fixed bar with
   the tools on the left and one main button on the right. Panels fill the frame; none draws its own main button.
2. **The main button is always the next thing to do** (next unit, shoot, fire, roll, done, end the phase). Ending a
   phase is quiet while units can still act.
3. **Ready now.** One row lists every ability, stratagem, army rule and mission action that can be used at this
   moment. Ending a phase with something left asks once and names it.
4. **The map does the work**: tap a unit, tap where it goes. The stick floats over the map; the panel stays low.
5. **One set of buttons** (`DESIGN.md`, Buttons). A new look for a button is a bug.
6. **Pictures by people**: silhouettes from game-icons.net (CC BY 3.0, credited), interface signs from Framework7
   Icons (MIT), sounds from CC0 collections, music by Scott Buckley (CC BY 4.0). Nothing generated.
7. **Structure by subject**, tests next to the code they test, one guide for every AI (`AGENTS.md`).

## Steps

Each step ships on its own: build, look at it on a phone, tests, docs, full suite, `main`.

- [x] 0. Audit, playtest, research, this plan
- [x] 1. Battle screen: dock, main button, phase steps in the header, slim move bar with a floating stick, tap to move
- [x] 2. Ready now row, reminder at the end of a phase, Command phase as a short checklist
- [x] 3. One set of buttons in the whole app (31 looks to 9 kinds)
- [x] 4. Icons drawn by people for phases, abilities, stratagems and weapons
- [x] 5. Recorded sounds, background music, a volume for each
- [x] 6. Line of Sight: checked against an independent brute-force test, shown on the board; the board itself written anew
- [x] 7. First battle in two taps: ready-made armies, deployment in two taps a unit, no dead steps, tips that do not cover
- [x] 8. Army builder: a unit's datasheet, Enhancements and wargear under its row, everything else in its menu, on one page
- [ ] 9. Bot: every army measured against the frozen baseline, the weak ones improved, no step over 2 s. First: it always
      uses the first mode of a weapon, never flies over, and buys a protection card for a gain of about 2 points
- [ ] 10. Repository: folders by subject, code split by screen, unused files and exports out, community files, linter. Known: nothing reads
      `public/pocketwarband-portraits.json` (350 KB), a backup of 43 photos that are all in `public/images/units` already
- [ ] 11. Every page on phone (upright and sideways), tablet and desktop
- [ ] 12. Final full game by hand on every screen size, docs, `main`

### Noted for later (owner, 28 Dec 2026: "write it down")

- [ ] Rad-bombardment (Adeptus Mechanicus, Rad-Zone Corps), battle round 1: the card lets the player who is hit choose for each unit, Stand firm (D3 mortal
      wounds on a 3+) or Take cover (battle-shocked, D3 on a 5+ only). The game always plays Stand firm. To build: ask that player per unit (`src/engine/picks.ts`),
      the bot chooses for itself, a test for both answers. The rule is `Rad-Zone Corps` in `data/detachment-rules.json`.
- [ ] The other rules played a little differently from the card: the table in `docs/RULES_STATUS.md` (98 on 28 Dec 2026), and the `manual` notes that say
      "the card:" in `data/detachment-rules.json`.
- [ ] Not tried on a real iPhone by whoever builds: only in the engine of Safari at phone size. The owner's reports are the check.

Questions for the owner (rules) are collected here instead of being decided. None is open: the last three (sight model by model, Hidden,
the rolls a Command Re-roll is for) were answered on 28 Dec 2026, see "Owner decisions" in the `start-here` skill.

## Research behind the decisions

- **Clarity first.** The makers of Into the Breach: "sacrifice cool ideas for the sake of clarity every time"
  ([Game Developer](https://gamedeveloper.com/design/-i-into-the-breach-i-dev-on-ui-design-sacrifice-cool-ideas-for-the-sake-of-clarity-every-time-)).
  Games Workshop's own phone game, Tacticus, is played upright
  ([Pocket Gamer](https://www.pocketgamer.com/warhammer-40k-tacticus/review)).
- **Thumb.** 49% of people hold the phone in one hand, 36% cradle it and tap with the other thumb or finger
  ([Smashing Magazine](https://smashingmagazine.com/2020/02/design-mobile-apps-one-hand-usage/)). Apple: frequent
  controls near the thumb, menus at the top, controls shown by context
  ([Game controls](https://developer.apple.com/design/human-interface-guidelines/game-controls)).
- **Button size.** 44 x 44 pt (Apple, [Designing for games](https://developer.apple.com/design/human-interface-guidelines/designing-for-games)),
  24 px at the very least ([WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced)), 48 dp with 8 dp
  between ([Android](https://support.google.com/accessibility/android/answer/7101858)); 9.2 to 9.6 mm for a thumb
  ([Parhi, Karlson and Bederson 2006](https://dx.doi.org/10.1145/1152215.1152260)).
- **Forgotten actions.** Total War Saga: Troy hid End Turn behind unfinished business and players hated it; a separate
  reminder next to the button worked
  ([Game Developer](https://gamedeveloper.com/production/deep-dive-evolving-the-ux-ui-of-i-a-total-war-saga-troy-i-using-player-feedback)).
  So the reminder is a row and one question, never a lock.
- **What looks machine-made**: purple gradients, glows, glass, three rounded cards in a row, default type
  ([Hey World, K. Canatselis](https://world.hey.com/kostac/spot-the-slop-a-ui-designer-s-guide-to-fixing-ai-defaults-4c448c9c)).
- **Sound.** Separate volumes for effects and music
  ([Game Accessibility Guidelines](https://gameaccessibilityguidelines.com/provide-separate-volume-controls-or-mutes-for-effects-speech-and-background-music/),
  [Xbox guideline 105](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/105)). iOS
  starts sound only after a tap and mutes Web Audio with the silent switch
  ([unmute-ios-audio](https://github.com/feross/unmute-ios-audio)).
- **Load.** 170 KB of compressed script is the budget for a fast phone page
  ([web.dev](https://web.dev/articles/performance-budgets-101)); split what is not needed at start.
- **Bot.** Choosing a script per unit and improving it unit by unit (Portfolio Greedy Search) beat Alpha-Beta and UCT
  in 50 against 50 fights with 40 ms a move
  ([Churchill and Buro 2013](https://www.cs.mun.ca/~dchurchill/publications/pdf/combat13.pdf)); Monte Carlo search has been
  tried on a simplified miniature wargame ([Leiden, 2025](https://theses.liacs.nl/pdf/2024-2025-BaxPJPim.pdf)).
- **Repository.** Code by feature with one-way imports
  ([Bulletproof React](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md)), `AGENTS.md` as
  the guide every coding agent reads (Linux Foundation, [announcement](https://openai.com/index/agentic-ai-foundation/)),
  and the community files of the [OpenSSF Best Practices](https://www.bestpractices.dev/criteria).

## What stands in the way of a "world" project (honest)

- The unit photos and the rules wording belong to Games Workshop. As long as they are in a public repository, the
  project can be taken down on request, and no large open-source community will adopt it. The way out is a version
  that ships without them and lets each player add their own data and photos. This is the owner's call.
- Stars cannot be promised. What can be done is what this plan does.
