---
name: rules-data
description: Add, fix or audit a Warhammer Warband rule (unit ability, enhancement, stratagem, detachment rule, army rule) or a faction's datasheets. Load for any request about a rule not working, a wrong number on a card, a missing unit, or a new faction.
---

# Rules and faction data

`docs/EDITING.md` is the reference: which file holds what, how the game finds a rule, the fields, when a person is asked.
`CONTRIBUTING.md` has the step lists. This skill is the checklist around them, and what has gone wrong before.

## Inventory first

1. Read the card: `public/data/factions/<ID>.json` (generated; never edit it by hand).
2. Find what already runs for it, in this order:
   - `data/abilities/<ID>.json`, `data/stratagems/<ID>.json`, `data/detachment-rules.json` (key rules: `docs/EDITING.md`);
   - a faction module (`grep -n "<rule name>" src/factions/*.ts`);
   - the text readers: `src/rules-engine/abilityText.ts`, and `stratagemCard.ts` for a stratagem's moment, target,
     limits and effect.
3. Read its line in `docs/RULES_STATUS.md` (works, partial, text only) and the known gaps in `docs/05-tech-debt.md`.
4. Look for the same rule in another faction: copy its data shape rather than inventing one (`grep -rn "<effect key>" data/abilities`).

## Deciding

- Data before code. An `Effect` key, an `act` with a trigger, or a condition in `cond()` covers most rules.
- Code only when the rule keeps state (tokens, marks, a pool of dice): a module in `src/factions/`, registered in
  `src/factions/index.ts` through a hook from `ARCHITECTURE.md`. Never import a faction from `src/engine/` or
  `src/rules-engine/` (`src/engine/layers.test.ts` enforces it, and caps the named rule checks in `src/engine`).
- "Select one ..." asks: `askPick` / `onPick` (`src/engine/picks.ts`), the best first in `ids`. A sort by points that takes
  the first is a choice stolen from the player (owner, 19-21 Nov 2026; about 200 abilities did it until Dec 2026).
- Wrong datasheet numbers go in `data/overrides/<ID>.json`, then `npm run data`.

## Verify

- `npx vitest run src/engine/rulesData.test.ts src/rules-engine --exclude src/rules-engine/detachments.test.ts`, seconds:
  fields, conditions, triggers and filters the engine does not know, a field or weapon ability that changes nothing
  (`effectFields`), durations and sides that are not the card's (`cardWords`), names shared by cards with different rules,
  and every one of the 1,202 stratagems played in full.
- Changed a reader or a shared function? Write the rule of every stratagem (`stratRule`) to a file before and after and read
  the difference: it shows the cards you did not mean to change (scratch script in `src/zz`).
- Comparing one kind of word in all cards with one field in all data takes minutes and finds what reading cards one by one
  does not: every number, every "until", every "within", every "that attack ... against". 23 Dec 2026: about 130 rules.
- A behaviour test that fails without the change. `src/engine/testGame.ts` sets up two armies in a few lines
  (`load`, `game`, `put`, `card`, `asked`); see `stratMoments.test.ts` (is the card asked, and does it do what it says),
  `abilityMoments.test.ts`, `stratSeveral.test.ts`, `picks.test.ts`. Go through `startTurn` / `endPhase` / `startAttack`:
  a test that calls the hook itself proved nothing three times.
- Everyone in a test game is a person unless `bots: [0, 1]` is passed: an open question stops the game until it is answered.
- For a faction-wide change, a seeded bot-vs-bot game with that faction plays to the end.
- `UPDATE_STATUS=1 npx vitest run src/engine/rulesStatus.test.ts` rewrites the table in `docs/RULES_STATUS.md`.

## Pitfalls seen before

- Calgar struck as a bare Close combat weapon (28 Dec 2026): the card prints a gauntlet that shoots and strikes as ONE weapon with a gun profile first, and the
  code asks `isMelee(w.profiles[0])`. 58 weapons were lost to melee since the cards were imported whole. `byUse` (`weapons.ts`) splits them into gun, blade and
  [EXTRA ATTACKS] when units are built and when a save is loaded; a test walks every unit. After a data import, count what every model strikes and shoots with.
- **A dice text the parser cannot read is 0, without a word.** [MELTA 2] on "D3+2" made "D3+2+2", and 41 guns did nothing within
  half range for three months: the estimate and the bot read the same text, so nothing looked odd. Add to a dice text with
  `addToExpr`, never by gluing strings, and give a new core ability a row in `src/engine/weaponKeywords.test.ts` (it plays the
  weapon and compares with the average worked out by hand).

### The card and the data disagree

- Compare with the card as it is printed NOW, not with the data's note: Ulrik's Slayer's Oath and the Vowed objective
  followed an older card for months, and 55 abilities took the closest unit although no card says "closest".
- The words of a card count: "that is arriving" is not "that has Deep Strike" (Cosmic Precision), "selected to shoot" is
  not "has shot", "D3 models" is not a number (`"revive": "D3"` once returned the whole unit).
- An errata usually needs both places: `data/errata` for the text, `data/abilities` / `data/stratagems` /
  `data/detachment-rules.json` / `src/factions` for what runs. Then remove what the old rule left behind.
- A rule listed "Not automated yet" although it works: its entry has `status: "auto"` but no `effects`, `act` or `code`,
  while the rule runs from `detachment-rules.json` or a module. Set `"code": true`; writing effects again applies it twice.
- `unitHasAbility(u, name)` is true for every unit whose datasheet prints the ability. For one that an item of wargear gives ask `hasAb`: it wants a
  living bearer (Stealth Battlesuits without a homing beacon had its free Rapid Ingress).
- "Select two of these abilities" (`choice`) does nothing unless every option exists as an ability of the datasheet:
  check `u.abilities` in a test (Lion El'Jonson).
- "This model heals N" is one model, the rest is lost (`heal`). "Your unit heals N" goes wound by wound and, once nobody
  is hurt, brings a destroyed model that is no CHARACTER back with 1 wound (Core Rules 02.02.04, `healUnit`). "Return N
  models" is `revive`. All three are in `healing.ts`, which finds a spot that is free, in coherency and in no new fight.
- `scope: "led"` works only while a Character leads another datasheet. A card that says "this unit" must work for a lone
  Character too (22 of them did nothing): leave the scope out.
  A timed buff put on a unit (`buff`, `give`) does not read the scope at all: Backroom Deals gave Infiltrators to a Rogue Trader
  without a squad (28 Dec 2026). Write the condition in the effect: `"if": ["leaderAttached"]`.

### An entry that silently does nothing, or too much

- A shared filter that names the fields it lets through forgets the next field (a dozen rules, the Guard's best Order among
  them): one list, `OFFENCE`, and `effectFields.test.ts`, which tries each field alone.
- A key in the wrong object gives no error: `fnp` beside `defend` (the Ethereal), `incoming` inside a `buff`.
- An ability of a weapon compared letter by letter misses `blast 1`, `melta 2` and `close-quarters` (printed [PISTOL]): ask
  `weaponHas:` or `hasAbility`. An ability a rule gives must be on the profile before the attack is built (`profileNow`): eight
  cards that let a unit fire while engaged gave an ability nobody read.
- The wrong side: a `buff` on an enemy helps the enemy; `defend.hit / wound / damage` protect with a minus, `ap` with a plus;
  `detection` makes its own unit easier to see. Each had been wrong on several cards.
- A phrase read out of a sentence loses its condition ("re-roll the Hit roll" of "... against a unit on an objective"). A card
  is understood when the whole sentence is; `readStratagem` tries phrases only on texts without a condition.
- Two lists that say the same thing drift apart (`buffs` beside `effects`, `enemyUntil` beside `until`): both are gone.
- An audit that compares whole objects is fooled when the object contains the rule's own text (a pool's `key`).
- A note that says "worked out elsewhere" was false in seven armies: open the place it names.
- A filter that can match nobody: a `units` list is AND, and a misspelled name never matches. A `target` key nobody reads
  (`"!engaged"`) lets every unit through. The data tests catch both now; a filter that is merely wrong they cannot.
- An effect put on a unit after its attack was declared (a reaction to "selected its targets") only counts when
  `applyLateEffects` (`effects.ts`) folds it in: a +1 Toughness did not until Dec 2026. Test the number in the open attack.
- A field on a timed effect is not always read as on an ability: prove it in a test on the path you use.
- Think of two units with the same ability side by side. 22 auras that weaken the enemy counted once per unit (two Reiver Squads took 2 OC), and
  an enemy engaged with two units of Raptors took two Battle-shock tests, until 27 Dec 2026 (`copies.test.ts`). To look for more: every datasheet twice
  beside an enemy, then list what `effectsFor` holds from both.
- `startCommand` sets `s.shockTests` after the Command phase abilities: a test a rule forces outside the Battle-shock step
  goes through `shockTest(s, u, mod, why)` at once.
- Before deleting a field, look for assignments (`x.field = ...`) and quoted keys too, not only `field:`.
- `normKw` strips a trailing S from every word: compare with `normKw('<literal>')`, never with a raw string (CYCLOPS).

### Moments and questions

- Check the TARGET line as well as the WHEN line: a window can open at the right moment and offer the wrong units.
- `choice` is a pick in the Command phase, and its options are names of abilities, strings. "Each time this unit is selected
  to fight, select one" is one `act` per answer with `when: "selectedToFight"` and one shared limit. The Zephyrim had objects
  in a `choice`: the battle screen crashed. `gameScreen.test.tsx` draws every datasheet now.
- A reaction to being shot is offered by `onAttackFinished` once, after its conditions (`needModelsLost`, `needHit`). Do not
  fire it from a second place: surges came after a lost wound although the card asks for a destroyed model.
- A test that shoots at a unit in contact needs `mode: 'closeQuarters'`; `enemyShot` comes when the unit has fired all it can.
- Command Re-roll is only for the rolls of its card (15.02): Advance, Charge, Damage, Hazard, Hit, Save, Wound and the number of attacks. Never for a
  Leadership test (Battle-shock, Dark Pact, Malefic Surge), a Psychic test or another 2D6 of a rule (Deadly Vectors): `events.test.ts` checks it.
  A failed hazard roll waits for a person in a `crTest` window (`hazardTest`, `rerollHazardDie`, `hazardDone` in `attack.ts`).
- An engine action that starts to refuse needs every bot caller to treat the refusal as "not done", and the candidate list
  must use the same check: a Thousand Sons game once asked for ever. Ask `canUseStratagem(s, p, id, u)` WITH the unit.
- Thousand Sons Rituals (official FAQ, pasted by the owner 18 Nov 2026): the player rolls, then decides whether to Channel
  the Warp; doubles and triples hurt only a model that Channelled; one model and one Ritual at a time. The first roll is
  kept in the state, so a reload does not roll again.
- Changing the order of dice rolls changes every seeded game: if it is on purpose, say so in the commit.

### The builder

- A Leader, its unit and Supports are separate list entries but one unit: anything about Reserves or Deep Strike goes
  through `armyGroups.ts` (`groupRoot`, `groupOf`, `reserveOf`) and `deepStrikeGap`, never `u.reserve` of one entry.
  Enhancements that give Deep Strike are read from the data (`dsGrants.ts`).
- Wargear limits live in the card's text: `footnotes`, `inlineLocks`, `textNeeds` in `army.ts`. After a new wording, compare
  every single and paired choice with the old checker (only forbidden ones may change); `wargearLimits.test.ts` keeps every
  default loadout legal.
- Units a Detachment brings from another book go in `DETACHMENT_ALLIES` (`allies.ts`), or every Detachment can take them.
- `enhancementFits` reads who may carry an Enhancement; `army.test.ts` fails when nobody can (known gap: Parasitic Woe-Reaper).

### The import (`npm run data`)

- Every army is built the same way from the export (Space Marines and Custodes had old packs until 24 Dec 2026). The Chapter
  of a sheet is its `subfaction`; a Chapter's card that replaces a general one of the same name says so (`replaces`).
- What an item does to its model (Wounds, invulnerable save) is read from its words (`gearProfile`): "+1 W", "4+ InSv", "a
  Wounds characteristic of 4". A wording it does not know is skipped without an error: after a data change print every
  model's numbers with each item and compare them with the old data.
- One word can have a curly or a straight apostrophe in the export: `detachment-rules.json` needs the exact name of the card.
- A save against one kind of attack only, or a better one in melee, is a note in the export (`parseInv`), not a number.
- **A newer export?** `Last_update.csv` of https://wahapedia.ru/wh40k11ed/ has its date (ours is in `public/data/index.json`).
  After `npm run data -- --fetch`: compare the built files with the old ones, card by card, then drop from `data/overrides`,
  `data/errata` and `data/points` every line the export now contains (build without the line: no difference, delete it).
  An old correction can become wrong when the export renames a weapon, and hand-copied errata had three wrong phases.
- **Comparing with the official site**: one page per army under https://40k-rules.warhammer-community.com/en, plain HTML with
  prices, sizes, leaders and detachments. Only spelling and layout differences were left on 23 Dec 2026 (version 1.7).
- Patches match by `name`: the exact one first, then in any spelling of capitals and punctuation. `data:capture` drops a patch
  the export already contains.
- The export has traps: letters of another alphabet that look the same, a Russian note behind an ability's type, "one of the
  following" for a list of three items, "1" for a model there may be 0 or 1 of, a Hunter profile without its keyword.
- A loadout line or an option that names a weapon in words no weapon has silently leaves the model without it; a footnote in
  the loadout text, "or:" between two compositions and an option that starts with "Each" have rules of their own
  (`parseLoadout`, `parseWargearOption`). `wargearAudit.test.ts` takes every option; comparing with real tournament lists
  (`data/wargear-meta.json`) finds the options a reader lost.
- Renaming a model or a weapon orphans its photo (keys in `src/ui/portraits.ts`) and changing the order of options makes saved
  lists point at another weapon: `keepWargear` finds a choice by its words, `data/options-were.json` holds the old numbers.
  A pick without `key` is read in those OLD numbers, so what `defaultWargear` returns goes through `syncWargear` before
  `syncList` sees it (`readyArmy`, the builder and `autoList` do), or units come out with the wrong weapons.
- An errata generator must read `public/data/factions` built without its own file, or it patches patched data.
- Points: allied copies (CSM units in CD, AM units in GC) are separate datasheets and need their own lines; `from:N` says
  from which copy a price starts; `!10=165/180 | from:2; comp:Model=9-9` prices and sizes a Legends unit.
- Wargear wording: a weapon whose name contains "and" or a comma is one item; "(duplicates are not allowed)" sets
  `distinct`; a footnote line starting with `*` is a rule. `wargearAudit.test.ts` picks every option once.
- A datasheet with several named characters: build it (`buildUnits`) and print each model's weapons and W.
- A Detachment with fewer than 2 Enhancements or 3 Stratagems lost rows: look at the raw CSV.
- The export repeats some army rules for other factions: check the rule's faction keywords.
- YouTube cannot be read here (do not try to get round it): ask the owner to paste what a clip says, then check it.
- A faction with two kinds of guests (Genestealer Cults: Astra Militarum and Tyranids, `DETACHMENT_ALLIES`) was checked with "is it any guest", so
  Tyranids raised the Astra Militarum error (28 Dec 2026): compare with the entry itself (`detachmentAllyOf(...) === al`). `subPointsList` counts a
  Detachment's limit in its own block or in the fallback that reads the rule text, never in both (`allies.test.ts` checks every Detachment).
