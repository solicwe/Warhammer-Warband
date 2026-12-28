---
name: start-here
description: The workflow for every task in Warhammer Warband. Load first for any request (a feature, a fix, a tweak, a question about the code), before reading or writing code. It says what to check before building, how to decide between extending, replacing or adding, and what "done" means.
---

# Start here

This project has grown fast, mostly by AI sessions. The main risk is not bad code but **duplicate code**: a second
scale factor next to the first, a second "15 inch" visibility rule next to Hidden, a new helper that already existed
under another name. Every task therefore starts with an inventory, and nothing is built until it is clear what exists.

## 1. Understand the ask

- Restate the request in one line. The owner writes short Thai messages, often several asks at once: split them into
  a numbered list and keep it to the end; every item gets done or is named as skipped.
- If a word can mean two things (a "skill" can be a hero ability or a Claude skill; "idle" is the auto-play mode),
  pick the meaning that fits the recent conversation and say which one you took.
- Ask only when the answer changes what you build and nothing in the repo or the conversation decides it.
- When the owner sends a screenshot, look at the image itself and describe what is literally in it before guessing a
  cause; a summary of the picture loses the detail that matters.

## 2. Inventory before building (never skip)

Find everything that already touches the ask. Do all of these, not just the first that hits:

1. **Search the code** for the nouns of the ask and their synonyms:
   `grep -rn -i "<word>" src data --include=*.ts --include=*.tsx --include=*.json | head -50`.
   Also search the names the UI shows (button labels, log lines) and the type names (`types.ts`).
2. **Read the area's skill and doc** (table below). They hold earlier decisions and the reasons for them.
3. **Read the lists that define the feature set**: README (what players are told exists), `docs/RULES_STATUS.md`
   (rules that run), `ARCHITECTURE.md` (hooks and layers), the test
   names of the area (`find src -name '*.test.ts*'`, then `grep -n "it(" <file>`): a test name often says exactly
   what a feature promises.
4. **Look at the history**: `git log --oneline -30 -- <file>` and `git log --all --oneline --grep "<word>"`. A
   reverted change or a "no longer" in a message is a decision you must not undo by accident.
5. **Check the helpers you are about to need already exist**: effect parts in `BattleFx.tsx` (Glow, Sparks,
   Shockwave, Arcs...), engine queries in `effects.ts` / `state.ts` / `geometry.ts`, bot scores in `botMove.ts`.
6. **Check the field is really read.** Before relying on a data field or an `Effect` key, find the code that reads it
   for the path you use. (Example: the Order "First Rank, Fire!" did nothing for months: a filter let through only the fields it named, and `attacksTo` was not one.)

Write the result down (in your notes or the reply), in this shape:

```
Exists:   <what>  in <file>  does <what>, used by <who>
Gap:      <what is missing or wrong, with evidence>
Decision: extend <x> | replace <x> (and delete it) | new <y>, because <reason>
```

## 3. Decide: extend, replace or new

- **Extend** when what exists is right but incomplete. The default.
- **Replace** when what exists is wrong at its root. Then remove the old one in the same change, move its callers,
  and keep its error handling. Never leave two ways to do one thing.
- **New** only when nothing fits, and name the reason. Put it next to its siblings and follow their conventions.
- **Keep shared ideas in one place.** One scale factor, one style classifier, one piece of code for each rule the
  rulebook states once. If you need a variant, parameterise the original.
- A change in one area often needs the matching change elsewhere (a new `SkillStyle` needs colours in `BattleFx.tsx`,
  a test, and a line in the vfx skill). List those places before editing.

## 4. Build

Follow `ponytail`: the smallest complete change, no options nobody asked for, a one-line comment for a reason the
code cannot show. Scratch work (sheets, benches, one-off games) goes in `src/zz/`, which is never committed.

## 5. Verify, for real

Load `verify`. Prove the change with the checks that fit it, and report the actual numbers (test counts, VP, ms,
before and after). A passing type check is not proof that a game plays differently. If you could not check
something, say so plainly.

## 6. Document and ship

Load `docs-sync` and update every doc the change makes wrong. Then commit (message: what changed and why, for a
player or a developer; made as the owner with no trailer lines, see AGENTS.md), push the branch, run the full suite, and fast-forward
`main` only when it passes. Before pushing, run `git remote set-url origin https://github.com/solicwe/Warhammer-Warband`.

## 7. Learn: make the skills better (every task)

The skills are this project's memory between sessions. A session that learns something and does not write it down
makes the next one pay for it again. Before the final commit, ask: what cost me time, what did the owner correct,
what worked that I would want to know next time? Then write it where the next session will read it:

| What you learned | Where it goes |
|---|---|
| A trap: a symptom whose cause was not where it looked | the area skill's "Pitfalls seen before" |
| A skill told you something wrong, or left out a step you needed | fix that line of the skill itself (do not add a pitfall next to a wrong rule) |
| A faster way to reproduce or check something (a harness, a command, a setup) | the `verify` skill, or the area skill's Verify section |
| The owner corrected you or chose between two ways | "Owner decisions" below, if it is a decision; else the area's pitfalls |
| Where something lives that was hard to find | the "Where things are" table, or the area skill's "How it is built" |

How a lesson is written:

- One entry, two or three lines: **the symptom** as the owner or a test shows it, **the cause**, **what to do**.
  Name the file and function. Example: "The army-buff cards were clipped wrongly (desktop): a CSS transform scaling
  the HTML inside a `foreignObject`; scale on the SVG side (`<g transform>`) instead."
- Only what was checked. Mark what is inferred but not yet seen ("fix inferred, owner to confirm"), and update the
  entry when it is confirmed or proved wrong.
- Keep each list short (about 12 entries). When one fills up, merge entries that say the same thing, and delete those
  a test or the code now prevents (the test is the better memory). Delete a lesson that turned out wrong.
- The lesson goes in the same commit as the change that taught it, and the reply says which skill got it.

If nothing new was learned, say so in one line; do not invent a lesson.

## Definition of done

- Every item of the ask is done or named as skipped.
- The inventory was made and the decision is stated.
- Checks that prove the change ran and their numbers are in the reply.
- Docs match the code. The branch is pushed; `main` is fast-forwarded after the full suite passed.
- What the task taught is in the skills (step 7), or the reply says nothing new was learned.
- The reply (in Thai) ends with what was skipped or not checked, and the risks.

## Owner decisions (do not reverse without asking)

Made in conversation, so they are not all visible in the code. A change that would undo one needs the owner's yes.

- **Games follow the official 11th edition rules only, except for the owner-approved game-wide variations below.**
  No invented rules (owner, 17 Nov 2026): a rule that is not in the Core Rules, a faction pack or the mission deck is
  not added, and a number is checked against the source before it is written. `docs/01-rules-11e-reference.md` is the
  project's summary; where it and the code disagree, check the official text, then fix whichever is wrong.
- **The rules as coded stand** (owner, 17 Nov 2026): the code follows newer rules than the 11th edition text read
  on Wahapedia that day. The differences listed in `docs/05-tech-debt.md` (R1-R22: charge reach, consolidation,
  engaged through a friend and the rest) are not to be "fixed" toward that text without the owner's yes.
- **Sight, Hidden and Command Re-roll follow the text** (owner, 28 Dec 2026, who wrote down how sight and Hidden work): each model sees for itself and is in a
  terrain area with any part of its base; from outside nobody sees across an area, into it and out of it one does; Hidden is INFANTRY/BEASTS/SWARM in terrain
  whose unit did not shoot this turn or the turn before, seen from 15" (12" behind dense terrain). Two points go beyond the text, in the owner's words: a hidden
  unit is no target for [INDIRECT FIRE] from further away either, and walls never hide an AIRCRAFT or anything from it. Command Re-roll only for the rolls
  its card lists, so not for Battle-shock, Leadership and Psychic tests.
- **Formations are one press** (owner, 28 Dec 2026, "a line, side by side, a rectangle, turn the whole unit, several kinds, while moving and while setting up"): five shapes, each
  legal by itself (coherency, no overlap), so a line of ten has a second row. No free drawing of formations.
- **After one visit everything works without a network** (owner, 28 Dec 2026, "all pictures of every army and unit load when the site is opened, so that it works for
  sure when the internet runs out, every feature"): whatever the app asks for is in the list of `sw.js` or of `offline.json` (the `offline` plugin); nothing is "stored when seen".
- **What the other side is given must be seen** (owner, 28 Dec 2026): every status shows on the map when it is given and as a sign while it lasts, for both sides.
- **A unit on several objectives counts for ONE** (variation R19, owner, 19 Dec 2026, asked to "hold as many as possible"): the player's "Counts for" pick stands; otherwise the unit takes the objective it wins, else one it can tie away from the enemy, else one no friendly unit holds yet, and among equals the one where it has more models (`objectiveTable`). Core 14.02 and its FAQ say a model's OC counts for every objective in range and a unit may control several; that is NOT coded, on purpose.
- **Battle sizes 1000 to 5000 points, all on the 44" x 60" table** (owner, 17 Nov 2026): Incursion, Strike Force,
  Onslaught, War Zone, Apocalypse. No bigger tables. A rule number that changes with battle size goes through
  `bySize(s, p, [incursion, strikeForce, onslaught])` in `state.ts`; War Zone and Apocalypse use the Onslaught number,
  since no card names a bigger size. Never a new per-size table.
- **There is no campaign / roguelike mode** (owner, 17 Nov 2026): it was removed. Do not bring back its code, data,
  styles or docs. **Code nothing uses is deleted**, not kept for later (git history keeps it).
- **Owner-approved game-wide exceptions** (confirmed in the Ritual / Tzaangor rules discussion): another eligible
  Thousand Sons caster may retry a failed Ritual, and Fatecaster Greatbows use Malign Trickery once at the end of
  the opponent's Movement phase when an enemy is within 12" and the unit is not engaged.
- **The bot plays the same way in every game** (owner, 20 Nov 2026, replacing the idle-only rule): `pointsFirst` is on unless the Idle tactic is assault.
- **A person spends their own Command points** (owner, 19-20 Nov 2026): every Command Re-roll and stratagem of a person is a button they press; the game re-rolls or pays only for bots and automatic rules.
- **A charge reaches base contact first, then Engagement Range is counted** (owner, 20 Nov 2026, against Core Rules 11.04, which only asks to end engaged): the rolled distance must reach the target's base (`validateMove` 'charge', `declareCharge`, `chargeTargetOptions`); after Deep Strike (more than 8") the lowest charge is 9+ (a 2D6 roll is whole inches: 8 does not reach a base 8.01" away), not 7+. A model that touches a friendly model touching the target counts. With two or more targets (owner, 29 Nov 2026, "it says it must touch both, that is a bug"): base contact with ONE target is enough, the others need Engagement Range only, and Auto (`autoApproach`) puts a lone model between them, touching one and inside 2" of the other.
- **A unit fights in parts, as the Core Rules (04.02) say** (owner, 21 Nov 2026): each model may attack any enemy unit it is engaged with, one after the other (`fightRemaining`, `U.fightPart`, `concludeFight`); a model engaged with several units can split a fixed number of attacks (button "Split attacks": half here, the rest at the next unit). The bot fights the best target first, then the next with the models left.
- **Other rules the owner chose on 21 Nov 2026, all as the Core Rules text:** models of other units do not block line of sight (unchanged); coherency is 2" to one model and 9" to every model (no chain needed); a surge move may end engaged with its target, the closest enemy unit (`validateMove` 'surge'); a Tactical disembark is chosen when the passengers can be set up unengaged even if the transport is engaged (`canSetUpUnengaged`), and disembark moves are named Assault / Shock after the Universal Rules Updates (`disembarkLabel`); each model of an attached unit keeps its own Move; apart from Core CP a player gains at most 1CP per battle round (`gainCp`, every other CP source goes through it; the first Code Chivalric Oath's CP are outside the limit, as MFM v1.7 says); Tactical cards are discarded only at the end of your own turn after scoring, once per turn gaining 1CP (window `discardCards`, `answerCards`); a choice the rules give a person is a button (an ability with `ask: true` opens a pick prompt; Worthy Foes, Neocapacitor Shields, Quake Multigenerator so far). Heroic Intervention offers both modes as buttons (`heroicModes`: Leap to Defend 1CP, Into the Fray 2CP, the latter only when an enemy that did not charge is within 6": owner, 28 Dec 2026); a failed hazard roll of a unit made only of MONSTER/VEHICLE models costs 3 mortal wounds everywhere (`hazardWounds`, disembarks included); Explosives needs one EXPLOSIVES/GRENADES model within 8" that sees the target; Scouts units in Strategic Reserves can be set up wholly in their deployment zone in the Scouts step (`scoutFromReserves`), and a DEDICATED TRANSPORT whose passengers all have Scouts makes a Scout move (`scoutsOf`). The bot sets up its Scouts units from Reserves too, unless they can Deep Strike. Claimstaker Reflex asks whether to spend 2YP (a stratagem `choice`); Nova Charge asks which ranged weapon (`pickWeapon` on the ability, the bot takes the heaviest). Actions: a TITANIC unit may start one (also while engaged) and can still shoot after it; every other unit is as before (a unit that has shot cannot start one: owner, 21 Nov 2026, kept although the Core Rules text allows it).
- **As 11e and its FAQs** (owner, 21 Nov 2026): infantry cover as 13.08 (R9 withdrawn); [PSYCHIC] ignores the detrimental BS/WS and hit modifiers one by one, cover included, and no longer the wound ones (24.29); Code Chivalric CP do not trigger Spy Network / Autodivinator (army rule, Necrons FAQ); Grot Shields does not take [TORRENT] hits (Orks FAQ). Also from the FAQs: a unit allowed to start an action while battle-shocked keeps it when it becomes battle-shocked; an Emergency Disembark counts as disembarking that turn; the bot's Overwatch unit is selected to shoot (Dark Pacts); the Disciple of Khorne bearer cannot be the Warlord; Code Chivalric's great tally counts destroyed units that come back (`roundKills`). Wahapedia's FAQs were read from the `faqErrata` blocks of the faction pages and the core, appendix, mission deck and event companion pages (21 Nov 2026). The detachment errata of every faction but AC were compared with Wahapedia that day: all already in the data.
- **Wahapedia 11th edition is the source** (owner, 21 Nov 2026, "as Wahapedia, 11e only"): Damaged rules as each card says (OC loss, -1 to hit, the World Eaters +2 A; `damagedOc`, `damagedHit`, `damagedMeleeA`); Counteroffensive only for the player whose turn it is not; an attached unit has Infiltrators, Scouts (lowest X) or Stealth only if every datasheet does; a person who wins the roll-off chooses Attacker or Defender (window `roleChoice`); each player scores 10VP for a Battle Ready army at the end (`RULES.battleReadyVp`); 38 Space Marine weapon values and Watch Captain Artemis's W set to Wahapedia's data of 19 Nov 2026. The bot keeps its quick planning on boards of more than 150 models (not a rule).
- **Where rules and prices come from** (owner, 23 Dec 2026: "go mainly by this too", "Wahapedia may not be complete", "this one for the points"): the official sites come first together with Wahapedia. Prices, who may lead whom, detachments and the live core rules: https://40k-rules.warhammer-community.com/en (one page per army). Errata and wording: the faction pack PDFs of the Warhammer Community downloads page (their links are in the export's `Source.csv`; kept outside the repository). Datasheets and card texts: Wahapedia's export. What Wahapedia lacks: tableroster.com, single pages, to read only (its robots.txt asks for that). How to compare: the `rules-data` skill, "The import".
- **A new unit starts with the tournament meta loadout** (owner, 21 Nov 2026): the most played loadout of each datasheet in listhammer.info GT lists (`data/wargear-meta.json`, `npm run data:meta`) is put on by itself when a unit is added (`metaWargear` inside `defaultWargear`), no extra button; options that cost points are left for the player. Units no list took keep the best free loadout. Old saved lists are not changed. Allies that are already in the army's own faction are not offered (Deathwatch Kill Team for Space Marines, `notFor` in `allies.ts`).
- **The live Core Rules (Wahapedia, 11th edition) are newer than the PDF dated 1 June 2026**: it keeps Hidden for light or dense terrain and Gone to Ground (-3" detection range), so those stay as coded. Check a doubtful rule against the live text before changing it.
- **Chaos allies as Wahapedia 11e** (owner, 24 Nov 2026; replaces "Chaos Knights only" of 20 Nov): Daemonic Pact for Chaos Space Marines and Chaos Knights armies (LEGIONES DAEMONICA up to 250 / 500 / 750 pts, never the Warlord, no Enhancements, per god no more non-BATTLELINE than BATTLELINE units); Wretched Thralls (DAMNED units, up to 500 pts) only with Iconoclast Fiefdom; in a Chaos Daemons army the book's Heretic Astartes units only with Shadow Legion (up to 500 / 1000 / 1500 pts, and then no Daemon Prince or Epic Hero but Be'lakor). Dreadblades unchanged. Death Guard, Thousand Sons, World Eaters and Emperor's Children have no Daemonic Pact (their own faction keyword) but their own daemon detachments.
- **Knights' invulnerable saves**: against ranged attacks only, except Cerastus Knight Lancer / Atrapos and Questoris Knight Magaera / Styrix (Imperial and Chaos), which save against everything (owner, 20 Nov 2026; the export's own note, read by `parseInv` in `scripts/build-data.mjs` into `InSvRanged`).
- **Effects**: fire only for torrent weapons (a psychic power is a psychic bolt, plasma is plasma); no drifting smoke
  or haze as the main event; every effect sized to the model and the zoom through the one scale (`VIS`, `TRACE`);
  blasts about the size of the unit hit; Deep Strike keeps the old lightning arrival the owner liked; mortal wounds
  are a flash and a shockwave, no lightning; Sonic is not drawn as rings; every ability style keeps its own shape.
- **Reserves are declared before deployment**, once (battle formation), by the player and the bot alike; no per-unit
  Reserves button while deploying, no automatic deploy buttons. The Idle tactic is chosen in Settings only.
- **Terrain footprints stay where the layout traces them**: plates traced touching stay touching (a ruin and its
  small plate are one piece on the real table); never pull them apart (but a plate traced as one L is split into separate pieces in place, owner 14 Dec 2026: "must be separate pieces").
  Touching pieces are separate pieces, never one shape (owner, 22 Dec 2026: "they should be close and must not be
  merged"; a 1" gap tried the day before was a misreading and is gone). Objectives are the plate under the marker only.
- **The weapon to strike with is the player's pick, in plain sight** (owner, 28 Dec 2026; it was folded under "About 3 of 10 slain", so it looked as if the game
  chose): the best is picked, the others stand beside it (`picks` in `fightPanel.tsx`, `meleeArms`). Guns keep all their choices in one place, under
  "About N slain" ("careful, they are there already"): never the same choice in two places. Models that did not reach the first target go on to another
  enemy without the unit being picked again (`goOn` in `useBattle.tsx`; `gunsLeft` keeps the shot of each model).
- **Whatever a tap picks, a second tap takes off** (owner; a charge's targets too, 28 Dec 2026): with none left the models go back to where they stood, and a single
  enemy in reach is not picked again by itself (`chosen` on the charge mode).
- **A row of a list shows its details right under it, not on another page** (owner, 27 and 28 Dec 2026: datasheets, Stratagems; "another page is slow"): `.list-item` with
  `<Row next open>`, one open at a time, a second tap folds it.
- **The count of people online (top right of the home page, not in Settings) is the one call the site makes to a service** (owner, 28 Dec 2026): `src/ui/online.ts` calls one function, `online()`, of the owner's free Supabase project
  `warband-online-count` with a random number per tab. Tapping it shows the average minutes a visit lasts and, small, the number of people and of visits (people: the browser keeps the day of its last visit and says it, `came()`; no number of a person is stored); no totals of time and no peak; to everybody (owner, 28 Dec: "no admin"; `visits()`, one row of totals a day, days as in Thailand). No other data, table or key goes there; the secret keys never enter the repository. It uses the database and not
  Realtime presence, because a free project with no database calls is paused after a week.
- **The walls of a ruin's corner are square to each other** (owner, 28 Dec 2026, `squareCorners` in `game.ts`): the short leg does not follow a slanted plate edge, and a leg
  that leaned is up to 3.2" long; a wall that runs on across two plates is one straight line. This goes before "a wall follows the edge of its plate".
- **Small solid blocks are boxes, never an L**: every small traced outline (plain, stepped or cross-shaped, 1.5" to
  5" a side) is the piece's sealed `box`, drawn as a solid block (stone-coloured per mat since 6 Dec 2026, owner: walls as the mockup).
- **Big games must not freeze**: the bot's quick planning on big boards and the worker fallback stay.
- **The bot plans by counts, not by the clock** (20 Nov 2026): a move weighs at most 7 aims (5 on a big board), an arrival 3 spots, so the same game gives the same moves on any machine. Only the app's look-ahead keeps a time budget.
- **Tabletop companion scores from one ledger, saved, plain** (owner, 1 Dec 2026): VP are entries with the Mission Deck limits applied (never a typed total), the Primary rows come from the mission data the engine uses, the match is saved after every change and resumes from Home, and the look is flat list rows (the "Tabletop Battle" app style), not gradient cards. A Tactical card that scored in a round is discarded by itself at the next round, and going back restores the cards as they were (`nextRound` / `prevRound`, `Match.cardsAt`; owner, 7 Dec 2026); no red "over a limit" line.
- **Damage Lab** (owner, 4 Dec 2026; 8 Dec: no detachment picker, the roster's own detachments are used; the Rules sheet opens straight on the army rules and Combat Doctrines are pickable, because some abilities depend on a doctrine; Swap sides sits between Attackers and Target; the summary line gives damage in wounds): attackers are TICKED (no counters, no rounds), Attackers come before Target, the result is at the bottom; a roster's wargear and size are never edited in the lab (the roster's own, only the weapons that fire are ticked); the army rules of every faction run in it (the bot's Command-phase choices, selectable where a player chooses, Thousand Sons Rituals ticked); what is not ticked (a weapon, an ability, a Ritual) does not count (6 Dec 2026). Detail: the `ui` skill.
- **Versions** (owner, 6 Dec 2026, "make this release the first version, alpha"): `package.json` `version` is shown in
  Settings > About (`__APP_VERSION__`); 0.1.0-alpha is the first, with the redesign. Each release to `main` gets a line in
  `CHANGELOG.md` (for players, plain words) and a git tag `v<version>`; `next` (served at /next/) previews the next one.
- **The redesign is one structure with two skins, iPhone (P1) and Android (A), switched in Settings** (owner, 5 Dec 2026; B and C dropped): grouped lists, the phone's own font, a tab bar, sheets from the bottom, portrait first; everything follows the skin except the battle effects, which stay exactly as they are (owner, same day: "I like the old effects"). Also decided that day: the datasheet keeps the official card's structure and fits one screen; keywords, faction, detachment and battle size are separate chips, never comma-joined; unit photos keep their white backgrounds; the map is a tabletop (official plates on a mat, Ash wastes by default, or Plain) chosen in Settings; the admin photo mode stays; the army emblem style (E1 to E3) is a player's choice in Settings, E1 by default; a unit row's second line stays but as separate pieces, no commas; the old look was kept as a Classic skin at first, then retired (owner, 6 Dec 2026: "take the old look out completely, change the whole UX / UI to the mockups, front end only, keep the engine and the systems as they are"): one front end, two skins; Home and the army screen show the detachment (and the army screen the Force Disposition) as separate pieces; every roll a player makes (charge, Advance, Battle-shock, hit / wound / save) gets a dice sheet; every rule word on a screen is 11th edition, from the game data. Nothing is built before the owner approves the mockups (`docs/06-frontend-plan.md`).
- **The army page: one page, few presses** (owner, 27 Dec 2026, about the first rebuilt one: "I like the old way with the three dots, it is small and
  easy, no need to go to many pages; press a unit and its datasheet shows right below; swipe between the pages; I do not like pressing a lot; the bold
  text a bit thinner; the new icons are good"): a unit opens under its own row, its menu is a small box at the three dots where one press does it, a
  swipe leads to the army rules. No page of its own for a unit on a phone. Two weights in the whole app, 600 and 500.
- **Add nothing that was not asked** (owner, 13 Dec 2026, after an unrequested "Wargear options" jump button: "who told you to do that, take it out; remember: do not add anything unless asked"): no extra buttons, links, options or screens, even as a fix for a side effect. When a change has a side effect, undo the change or ask; do not add a new control to patch it.
- **Commits are the owner's** (owner, 19 Dec 2026): author and committer are the owner, no Co-Authored-By or
  Claude-Session lines (AGENTS.md gives the command). The whole history was rewritten that day to match; the
  `.claude` folder, AGENTS.md, CLAUDE.md and CONTRIBUTING.md stay, so AI sessions keep working here.
- **Ready-made armies stay out of the player's own** (owner, 11 Oct 2026, "no Quick lists": they were mixed in with the saved armies). They are back since
  27 Dec 2026 as a choice of its own in New battle (segments "Your armies | Ready-made") and for a player who has no army yet; never list them on Home.
- **Game sheets are solid** (owner, 22 Dec 2026, replacing the see-through glass of 19 Dec); board highlight rings are thin, and a picked enemy gets a solid line and a lock in the army's colours.
- **The renovation** (owner, 22 Dec 2026): the whole interface, the pictures, the sounds and the file structure may be
  rebuilt; nothing old has to stay for its own sake. Changing a **rule** still needs a yes first. Phone held upright
  comes first, then tablet, desktop and sideways. Icons, pictures and sounds must not look or sound generated. The
  plan, its reasons and its state are in `docs/ROADMAP.md`; work through it step by step. Where a step replaces an
  older decision about looks in this list, the step wins: edit the old line in the same commit.
- **Nothing says that an AI wrote it** (owner, 27 Dec 2026): no "Generated by" or "by Claude" line in commits, pull requests, comments or docs. Names of files and
  folders (`.claude/`, `CLAUDE.md`) stay. `.claude/settings.json` switches the tool's own lines off. The GitHub access of a cloud session still adds one to every pull request
  text it writes, also when it edits one, and it cannot be taken out from there: when the full suite has passed on the machine, push `main` and open no pull request.
- No emoji anywhere; replies in Thai.

When the owner makes a new decision of this kind, add it here in the same change.

## Docs that are history, not specs

- `docs/02-game-design.md` is the original MVP plan (October 2026, in Thai): its roadmap and open questions are old.
  Read it for intent, not as the current design.
- `docs/unit-audit.md` is a dated snapshot (11 Oct 2026).
- The current truth is the code, the tests, README, ARCHITECTURE.md, CONTRIBUTING.md, docs/RULES_STATUS.md and these
  skills. `docs/05-tech-debt.md` lists known bugs and debt by priority: read it before a cleanup, and update it when
  you fix or find one.

## Where things are

| Area | Code | Data | Doc / skill |
|---|---|---|---|
| Turn loop, dice, attacks, terrain, missions | `src/engine/game.ts`, `attack.ts`, `geometry.ts`, `config.ts` | `data/core-rules.json`, `missions.json`, `layouts.json` | `ARCHITECTURE.md`, `docs/01-rules-11e-reference.md` |
| Rules as data | `src/rules-engine/effects.ts`, `activations.ts`, `stratagems.ts` | `data/abilities/`, `data/stratagems/`, `data/detachment-rules.json` | `rules-data`, `CONTRIBUTING.md`, `docs/EDITING.md`, `docs/RULES_STATUS.md` |
| Army rules with state | `src/factions/*.ts`, registered in `src/factions/index.ts` | | `ARCHITECTURE.md` (hooks) |
| Datasheets | generated into `public/data/factions/<ID>.json` | `data/raw`, `data/overrides/<ID>.json` | `rules-data` |
| Bot | `src/ai/` (`bot.ts`, `botMove.ts`, `botPlan.ts`, `botLook.ts`, `botStrats.ts`) | `data/bot-weights.json`, `data/bot-elo.json` | `bot`, `docs/03-bot-competitive.md` |
| Screens | `src/ui/` (`App.tsx`, `GameScreen.tsx`, `board/`, `builder/`, `battle/`, `styles/`) | | `ui` |
| Battle effects | `src/ui/BattleFx.tsx`, `fxTextures.ts`, `src/engine/weaponFx.ts`, `skillStyle` in `src/engine/state.ts` | | `vfx` |
| Saves | `src/services/storage.ts`, `src/ui/library.ts` | | `ui` |
| Scripts | `scripts/build-data.mjs` (`npm run data`), `build-images.mjs`, `elo.mjs`, `tune.mjs` | | |

Faction pack PDFs are sources for data imports. They live in `data/raw/` (git-ignored) on the owner's machine and are
never committed (`*.pdf` is ignored): Games Workshop material does not go in the public repository.
