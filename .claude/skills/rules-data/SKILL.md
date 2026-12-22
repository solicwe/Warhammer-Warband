---
name: rules-data
description: Add, fix or audit a Warhammer Warband rule (unit ability, enhancement, stratagem, detachment rule, army rule) or a faction's datasheets. Load for any request about a rule not working, a wrong number on a card, a missing unit, or a new faction.
---

# Rules and faction data

Step lists live in `CONTRIBUTING.md` (how to add each kind of rule) and `docs/EDITING.md` (which file holds what). This
skill is the checklist around them.

## Inventory first

1. Find the card text: `public/data/factions/<ID>.json` (generated; never edit it by hand).
2. Find what already runs for it, in this order:
   - `data/abilities/<ID>.json` (key: the name, or `Name@Datasheet`), `data/stratagems/<ID>.json` (key: the card
     name in capitals, or `NAME@Detachment`), `data/detachment-rules.json`;
   - a faction module `src/factions/<faction>.ts` (`grep -n "<rule name>" src/factions/*.ts`);
   - the text reader (`src/rules-engine/abilityText.ts`, and stratagem card parsing in `stratagems.ts`), which may
     already turn the text into effects.
3. Read its line in `docs/RULES_STATUS.md` (works, partial, text only, bug).
4. Look for the same rule in another faction: copy its data shape rather than inventing one (`grep -rn "<effect key>" data/abilities`).

## Deciding

- Data before code. An `Effect` key, an `act` with a trigger, or a condition in `cond()` covers most rules.
- Code only when the rule keeps state (tokens, marks, a pool of dice): a module in `src/factions/`, registered in
  `src/factions/index.ts` through a hook from `ARCHITECTURE.md`. Never import a faction from `src/engine/` or
  `src/rules-engine/` (`src/engine/layers.test.ts` enforces it).
- A new condition or trigger is a case in `cond()` / the activation list, kept a pure function of the game state.
- Wrong datasheet numbers go in `data/overrides/<ID>.json`, then `npm run data`.

## Verify

- `npx vitest run src/engine/rulesData.test.ts`: unknown keys, conditions and triggers fail it.
- A test in the faction's test file that builds the unit and checks the number the rule changes (Hit, Wound, OC,
  Move...). For an `Effect`, the change must show in the engine (see `verify`, "Effect fields").
- For a faction-wide change, a seeded bot-vs-bot game with that faction plays to the end.
- Update `docs/RULES_STATUS.md` when a rule's grade changes.

## Pitfalls seen before

- New unit from the MFM (12 Dec 2026: Ares Gunship, Tiger Shark, Damned Legionnaires): a Legends/Forge World unit is built
  when the points file prices it. `!10=165/180 | from:2; comp:Model=9-9` sets a fixed size (the `!` branch relabels tiers
  when `from:` is given). An article or MFM number beats Wahapedia (Legionnaires T5; Wahapedia still shows T4): put it in
  `data/errata/*.json`, which can also add `abilities` (name, type, text). `ActDef` keeps its trigger in `def.spec.when`.
  YouTube cannot be read here (bot check; do not try to bypass it): ask the owner to paste what a clip says, then check it.

- Stratagems missing from a detachment (owner, 9 Dec 2026, "abilities not updated, e.g. Defiler TS"): `data/raw/*.csv` has line
  breaks inside some fields (a stratagem's flavour text), and `readCsv` read one line as one record, so those rows lost their
  `detachment_id` (Auxiliary Cadre had 0 stratagems, Eradication Cohort lost one) and core ability texts were cut. `readCsv`
  now joins lines until a record has every column. To audit errata against the cards, parse the update log's "Ability Change
  to:" lines and compare the text on the built sheet (the TS Defiler still had the old Destroyer of Futures); a detachment with
  fewer than 2 Enhancements or 3 Stratagems is worth a look against the raw CSV.
- A pack-built sheet (SM, AC: `data/packs`) never gets `data/overrides/<ID>.json` abilities, which are merged into
  the Wahapedia sheet before the pack replaces it: Lion El'Jonson lost the three abilities Primarch of the First Legion
  picks from, and fealty.test failed. Put such a fix in `data/errata/` (applied last), not in overrides.
- layers.test caps the named rule checks in `src/engine` (never raise it): a new rule reads rule data instead, an
  Effect key (`escapeHazard`, read from the abilities of a destroyed transport, since its effects stop applying) or a
  datasheet field set by the errata (`noEnhancement` for A Class of Their Own).
- A points update (Munitorum Field Manual) is a new `data/points/mfm-YYYY-MM.txt`, made by comparing every faction page
  of 40k-rules.warhammer-community.com with the built data, not by reading the changed arrows: allied copies (CSM units in
  CD, AM units in GC) are separate datasheets that keep old prices unless they get their own lines, and a page lists
  the copy number where the later price starts ("1ST TO 2ND" vs "1ST TO 3RD"), which the file sets with `from:N`.
  The parser and comparer used for v1.7 (9 Dec 2026) are not kept; rebuild them from the format in build-data.mjs.
- Masters of the Maelstrom: all five heroes carried Garreon's weapons and Garlon's stats. Cause: `matchProfile` and
  `loadoutItemsFor` (army.ts) could not match a line name ("The Enforcer – EPIC HERO") to a profile that lists several
  models ("Captain Sargotta, The Enforcer") or to a loadout key ("Enforcer"). Now both use `bare()`, a profile name is
  split on commas and "and", and "OTHER MODELS" is the fallback profile. Check a multi-character datasheet by building
  it (`buildUnits`) and printing each model's weapons and W, not by reading the JSON.
- Chaos Legionaries (CSM, CD) gave the Aspiring Champion two plasma pistols and no special weapon: the datasheet
  footnote "* Maximum 1 per model" (a separate `options` line, dropped by the parser) was not enforced, and the meta
  loadout search (`metaWargear`) stopped at a local minimum (chainswords used up every boltgun a lascannon needs).
  Now `wargearProblems` reads the footnote (starred items count as `unique`) and `metaWargear` tries two-step changes
  when no single step helps. A footnote line on a datasheet is a rule: grep `options` for lines starting with `*`.
- Wargear limits live in the card's text, not in `wargearOptions` (owner, 22 Dec 2026: a Catachan squad started with four heavy flamers and one man held vox, medi-pack and standard). `army.ts` reads them at run time: `footnotes` (asterisk lines in `options`), `inlineLocks`, `textNeeds` ("equipped with X can ..."). A new wording: add it there, then compare every single and paired choice of every datasheet against the old checker (only forbidden combinations may change) and keep the "every default loadout is legal" sweep in `wargearLimits.test.ts` green.
- A defensive stratagem worded "just after an enemy unit has selected its targets" (Wrath of the Doomed) was never
  offered to a player: only `react: "targeted"` cards were, and that moment was sync-only. Now `reactionOffers` also asks
  cards with `bot: "defend"` and that WHEN text, in their own phase; the attack stays open while the window is up
  (`handleReact`, `botAttack`, `autoShoot`). The bot is not asked through this path.
- Errata (Munitorum Field Manual rules changes) go in `data/errata/*.json` ({FID: patch}, applied last). A generator
  that reads `public/data/factions/` must read it built WITHOUT its own errata file (move the file out, build, write it,
  build again): run on already-patched data it fails on deleted abilities or adds duplicates. A patch ability name must
  match exactly ("Ion Aegis (Aura)", not "Ion Aegis"), or a second ability is added next to the old one. Weapon names
  differ from the update log ("Stranglethorn", "Twin heavy venom cannon"): let the script raise on a missing name.
- The card text and the engine rule are two places: an errata usually needs both (`data/errata` for the text,
  `data/abilities` / `data/stratagems` / `data/detachment-rules.json` or `src/factions` for what runs). After v1.7, check
  the old code a changed rule leaves behind (Dark Destiny, Spy Network, Labyrinthine Cunning's CP, Soul Link's copy,
  Mantle of Elders' refund were removed) and the tests that count datasheets or army rules (Tyranids 52, CSM army rules).
- A rule with `"status": "auto"` and no `effects` or `act` does nothing.
- A field on a timed effect is not always read the same way as on an ability (keywords such as MOBILE are only
  applied from abilities; use `throughTerrain` for a timed effect).
- Factions whose data was generated by script have more wrong numbers: check a few against the card when touching them.
- Changing the order of dice rolls changes every seeded game; if you do it on purpose, say so in the commit.
- In `scripts/build-data.mjs`, distinguish the replaced weapon from the gained item: for text such as
  "the model's lasgun is replaced with 1 laspistol", parse only the right-hand item as a choice.
- Do not trust every exported army-rule row to belong to its faction. The data export repeats Combat Doctrines for
  non-Space-Marine factions; compare the rule's faction keywords and add a regression test before regenerating
  `public/data/factions/`.
- A new phase-end activation trigger must be wired into both the turn-loop end-phase path and `AUTO_ONLY`; data
  validation alone only proves the trigger name is accepted. Test the actual reaction window through `endPhase`.
- `omniScrambler` can block Reserve placement in `game.ts` while the board still shows only the normal 9" ring;
  compare validation with the UI guide and use each enemy's effective `unitFlags` range.
- A stratagem window can open at the right moment and still offer the wrong targets: Fire Overwatch opened at the end
  of the Movement phase and let any enemy within 24" be shot, though only a unit that moved or was set up may be.
  Check the TARGET line as well as the WHEN line, in the engine (`overwatchTargets`), the player's target list and the
  bot.
- A rule that "heals" restores wounds only to a damaged model (`heal` in `activations.ts`); with every model at full
  wounds it does nothing visible. That is not a bug in the rule (checked for Sorcerous Invigoration).
- A Ritual that pauses for a decision after its first dice roll must keep that roll in game state so reload preserves
  the decision. Undo should reverse the roll and return to the state before the attempt; resolve doubles/triples with
  one Perils event after the final dice are chosen.
- Thousand Sons Cabal of Sorcerers (official FAQ, pasted by the owner 18 Nov 2026): the player rolls the first dice, then decides whether to Channel the Warp; the D3 mortal wounds for a double or triple come only when the model Channelled (`resolveRitualTest`, `testOdds` in `rituals.ts`); Rituals are attempted one model and one Ritual at a time, not sequenced up front.
- A test the game rolls in one go that a player may want to Command Re-roll (Dark Pact, Malefic Surge, Deadly Vectors; hazard rolls open the same window from `hazardTest`, with the `hz` field) is split in two: the roll, then a `crTest` window (`factions/crTests.ts`, owner decision: the player chooses, the game does not spend the CP for a person) and a `finish...` function registered with `onCrTestDone`. Bots and automatic rules skip the window and re-roll by themselves (`crTest` in `state.ts`). A new such roll: open the window after rolling, put everything that follows in the finisher.
- A stratagem the game itself would use at a moment of an army rule (Genestealer Cults: Evasive Vanguard and the other marker savers, Lying in Wait, The Downtrodden Rise) is paid by itself only for a bot. For a person it opens a `cpAsk` window (`answerCpAsk` in `cult.ts`): Use (NCP) or No. A new one of these: ask, never spend a person's CP (owner, 19-20 Nov 2026).
- An enhancement could not be picked (C'tan Shards in Pantheon of Woe, 20 Nov 2026): the builder refused every EPIC HERO, but the card says "C’tan Shard of the Deceiver model only". `enhancementFits` now returns the names the line allows; an EPIC HERO may take an enhancement that names its datasheet (`enhancementOptions` and `validateList`). Other readers added: "X model with the Y ability only", a plural keyword for its singular (SCOUT SENTINEL), a weapon condition is no keyword, and a detachment that makes a unit a CHARACTER counts it as one. `army.test.ts` fails when any enhancement of any detachment cannot be taken by some datasheet; the one known gap is Parasitic Woe-Reaper (CONTAGION ENGINE: no datasheet carries that keyword in the data).
- A stratagem TARGET written in ordinary capitals ("One Thousand Sons Psyker unit from your army") was never read, so the card offered any unit (Infernal Fusillade on a Defiler and a Rhino, 20 Nov 2026). `stratTargetOk` now reads a simple "One X Y unit" line (`targetPhrase`, `phraseCovered`); a phrase that is no keyword of any datasheet (Attached, Soul Forge, Armoured Skirmisher, War Dog Character) is listed in `UNREADABLE_TARGET` and not filtered. `stratTarget.test.ts` fails when a readable line fits no datasheet.
- Making an engine action refuse (return an error text) needs every bot caller to treat the refusal as 'not done': `useCounteroffensive` refused a unit a stratagem had already targeted and the bot asked again for ever (a Thousand Sons game never ended). Candidate lists must use the same check as the action.
- Wargear text from Wahapedia: a weapon whose name has "and" or a comma in it ("Knives and Fists", "Monstrous bonesword
  and lash whip", "Bone cleaver, lash whip and rending claws") is one item; `items()` in `scripts/build-data.mjs` keeps
  the datasheet's own weapon names whole. "one of the following: 1 X and 1 Y, 1 Z and 1 Y" without bullets is a list of
  choices. Before the fix (21 Nov 2026) such options never matched the loadout and swapped nothing.
- Units a detachment brings from another book (Mechanicus Allies, Wretched Thralls, Thralls of the First Prince) are in
  the army's own faction data: list them in `DETACHMENT_ALLIES` (`allies.ts`) or they show and pass validation with
  every detachment. Chaos Daemons' Heretic Astartes units were not listed until 24 Nov 2026: every Chaos Daemons list
  could take Legionaries and Raptors, and all 40 of 40 bot lists had them. `AUX_EXCLUSIONS` (`autoList.ts`) keeps such
  units out of the bot's lists.
- "one of the following options (you cannot select the same option more than once):• …" gave Raptors a choice called
  "Options" (24 Nov 2026): the words before the first bullet are not a choice. That note, "(duplicates are not
  allowed)" and "but cannot take duplicates" set `distinct` on the option; `wargearProblems` allows each choice once
  (per model, so not checked, for "any number of models can each …"), the builder's + stops at 1, and default and
  meta loadouts keep to it. Before, nothing stopped two meltaguns from one Raptors option. "and can take duplicates"
  and "(it cannot take duplicates of this piece of wargear)" are not this rule.
- The pack/Wahapedia hybrid (`wargearFrom: 'wahapedia'`) takes Wahapedia's wargear when it has more choices than the
  pack: a parser fix that adds choices can move more units over (Death Company Marines, Deathwing Terminator Squad and
  Fortis Kill Team moved on 21 Nov 2026). Compare the list of hybrid units before and after `npm run data`.
- A rule card listed "Not automated yet" although it works (28 Nov 2026, Genestealer Cults, Aeldari, Space Marines ...): the card's name is in `data/abilities/<F>.json` with `status: "auto"` but no `effects`/`act`/`code`, while the real rule runs from `data/detachment-rules.json` (keyed by the detachment) or a faction module. Before writing effects, grep the name and the detachment in `detachment-rules.json`; if it runs there, set `"code": true` (writing effects again would apply it twice). `node` scan: entries with status auto/partial and none of effects/act/choice/code.
- A "select two of these abilities" `choice` does nothing unless every option exists as an ability of the datasheet (Lion El'Jonson's three options were only bullets inside "Primarch of the First Legion"; fixed through `data/overrides/SM.json`). Check `u.abilities` in a test, not the data file.
- An ability that must be placed or chosen by the player can often reuse an existing act: Da Jump / Fealty to the Lion are `reserves: true` + `earlyArrival` + a `deepStrike` buff until the turn ends. Stratagem TARGET lines in capitals ("THOUSAND SONS PSYKER") are two keywords: `stratTargetOk` must cover them together (Kaleidoscopic Tempest).

- Reserves of a joined group (owner, 29 Nov 2026: a Terminator squad with its Leader and Support set to Deep Strike counted 380 of 560 pts, and only the squad row showed the mark): the list holds a group as separate entries but it starts as one unit. `armyGroups.ts` (`groupRoot`, `groupOf`, `reserveOf`) reads the whole group, transitive joiners included; the Reserves chip (`subPointsList`), the Reserves limits and the Deep Strike mark on every row use it. Deep Strike for an attached unit needs every unit in it to have the ability (the engine did that already in `coreAbilities`, the builder menu too, now `validateList` also flags a group set to Deep Strike that has a member without it, e.g. a Captain added later). A new check about reserves must go through these helpers, not `u.reserve` of one entry.
- Enhancements that give Deep Strike (owner, 30 Nov 2026): the group check reads them from `data/abilities/*.json` (`rules-engine/dsGrants.ts`, `enhancementDeepStrike`): an effect with `deepStrike` and no `scope` (or `led`) gives the bearer's whole unit the ability, so a group without it on its datasheets is fine; `scope: 'model'` covers the bearer only. `deepStrikeGap` (engine/army.ts) is the one function the builder menu and `validateList` ask. A new Deep Strike Enhancement needs its ability entry in `data/abilities` with `deepStrike: true`, then the builder follows by itself.
- Charge red with a hair to go (owner screenshot, 30 Nov 2026: "the closest model stops 0.11 in short", rolled 11, a model had used 10.9 of 11): the last-resort step of `autoApproach` ("get as close as it can") only tried moves longer than 0.1", so a model with 0.1" of move left and 0.11" to the base never took it. It now goes down to 0.02". Not reproduced in a test of the crowded melee of the screenshot (not in the repo); if Auto still leaves a small gap, send the units and what was pressed. The red message names the gap of the closest model; touching means 0.05" or less.
- A leader ability looks "not coded" when you search `data/abilities/<FACTION>.json` for it by faction (QI Tech-priest Manipulus has no Galvanic Field there), but the engine finds ability effects by name across factions, so it works. Prove a grant with a pool check (`labBase` + `buildShootPools`, then `pool.lethal`), not with a grep of the data files.
- `normKw` in `army.ts` strips a trailing S from every word, so `normKw('CYCLOPS')` is `CYCLOP`: compare a keyword with `normKw('<literal>')`, never with a raw string (Cyclops COMPACT was missed this way, 13 Dec 2026).
