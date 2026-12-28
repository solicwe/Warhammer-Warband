---
name: bot
description: Change, measure or debug Warhammer Warband's bot (movement, roles, targets, stratagems, play style, difficulty, speed, idle auto-play). Load for any request about the bot playing badly, not scoring, being slow or freezing, or about idle mode.
---

# The bot

## How it is built

| Part | File | What it does |
|---|---|---|
| Entry | `src/ai/bot.ts` | `botStep(s, p)` plays one step for side p; `botShouldAct`; shooting order (`botShootOne`) |
| Movement | `src/ai/botMove.ts` | scores places to move with weights from `data/bot-weights.json`; quick planning on big boards (`bigBoard`: more than 150 models brought; `isFastPlanning`) |
| Army plan | `src/ai/botPlan.ts` | `armyPlan(s, p)` gives each unit a role: home, anchor (holds an objective), hammer (hunts), screen, firebase, support, taxi; `stanceFor`; `pointsFirst(s)`: objectives get holders before units hunt unless `s.idleTactic === 'assault'` |
| Turn plan (expert only) | `src/ai/botTurnPlan.ts` | `turnPlan(s, p)`: just enough OC per objective from the cheapest units (`post`, `covered`), models to kill for an objective to change hands or to clear a charge's screen (`kills`, read by `shotValue`), one charger per target (`charges`); cards go to units it left free, the expert discards cards under a 30% chance, and screens its home objective against Deep Strike. Null for every other level. An objective is worth the VP the primary mission pays for it (`objectiveValue`) plus part of what it pays the enemy; weights `planFlip`, `planScreen`, `planThreat`, `planSpare`, `planDeny` in `botWeights.ts`. Parts off: `BOT_OFF=turnplan,tpPosts,tpKills,tpCharge,tpCards,tpHome`. Expert against normal: `src/zz` games with `s.botLevels` set and the lookahead off |
| Turn styles | `src/ai/botLook.ts` | `STYLES` (steady, aggressive, careful, objectives, hunt, rogue, assault); `chooseTurnStyle` plays copies of the turn to pick one |
| CP and stratagems | `src/ai/botStrats.ts` | which stratagem, when; re-rolls |
| Choices | `src/ai/botPlus.ts`, `botRituals.ts` | doctrines, abilities with a decision, Rituals |
| Deployment | `src/ai/deploy.ts` | where units start |
| Idle / auto-play | `src/ai/autoPlay.ts`, `src/ui/GameScreen.tsx` (Idle button: `s.idleBots`, `s.bots = [0, 1]`) | the same bot plays the player's side |
| In the browser | `src/ui/lookWorker.ts`, `battle/useBattle.tsx` | the bot thinks in a Web Worker; a step that takes over 90 s falls back to the main thread |
| Baseline | `src/ai/baseline/` | a frozen copy the live bot is measured against (`scripts/bot-baseline/snapshot.mjs`) |

Both sides go through the same code: nothing is special to player 1. Difficulty (`s.botLevel`) sets how much the
look-ahead tries; phones skip the look-ahead.

## Inventory first

- Find the role, weight or style that decides the behaviour you want to change before adding a new one
  (`grep -n "role:" src/ai/botPlan.ts`, `STYLES` in `botLook.ts`, `data/bot-weights.json`).
- Check `docs/03-bot-competitive.md` (CP and stratagem thinking) and recent commits on `src/ai/` for decisions.
- Watch a real game before guessing: count roles, VP per side, primary versus secondary, what the bot does each phase.

## Measure, do not guess

- **Mirror games** (fast, in `src/zz/`): the same army on both sides, each game played from both sides, the change
  switched on for one side only. Report wins, VP totals and the role counts per side.
- **Arena**: `ARENA=1 ARENA_GAMES=12 npx vitest run src/engine/arena.test.ts` (live bot against the baseline).
- **Elo**: `node scripts/elo.mjs --games 48 --workers 4 --label "<what>"`; `--promote` makes the live bot the new baseline.
- **Tuning weights**: `node scripts/tune.mjs --iters 30 --games 24 --workers 4`.
- **Read an Elo run by pairs, not by score**: about two pairs in three are split (each army wins once), so the army
  decides most games and 48 games give +-100 Elo. The sum of a pair's two margins cancels the armies; compare that sum
  seed by seed with another run on the same seeds (games are deterministic: the same code and seed give the same
  margin). A 48-game run takes about 30 min with two runs side by side on this machine; use seeds 7000 and 9000.
- **Two versions of `src/ai` against each other**: one server bundle of each (`vite build` with `build.ssr`, an entry that exports `createGame`, `botStep`, `botShouldAct` and
  imports `../factions/index`), the old `src/ai` laid over today's engine, or a corrected rule counts as strength. The state is plain data, so each side's step runs in its
  own bundle, a pair of games per seed with the sides changed. Every pair split and a sum of about 0 means the same decisions, not equal strength: stop there.
- **Speed**: a 2000-point game, worst single step, before and after; `node --cpu-prof` for the hot spot. A step over
  a few seconds on a computer is much slower on a phone.

## Pitfalls seen before

- A step of 24 to 34 s was not a slow plan but a unit with no legal place: every ready-made shape of a big mob with a leader on a bigger base was illegal, so every spot of the
  table was tried with the slow search (27 Dec 2026). When a step is slow, print which unit and which question first; `setUp.test.ts` keeps the shapes legal.
- `Math.hypot` in the innermost loop (distances of bases) cost a third of a bot's step: `Math.sqrt(x * x + y * y)`. Names compared with a regular expression per unit
  took 10 of the 14 ms of `buildUnits`: remember them.
- A better estimate of damage did not make a better bot: more exact by half against the game's dice, 9 of 24 games won (`docs/ROADMAP.md`). The weights are tuned to the old
  numbers; play the match before the clean-up, and tune after a change of scale.

- Too many hunters, too few objective holders: a battle is won on points, so `pointsFirst` exists; keep it.
- Big games froze: line of sight from every candidate spot was the cost. Keep the quick path for big boards.
- A behaviour change for the enemy also changes idle (the same code); say which sides it applies to.
- Every person is on auto rules and also in `s.decides` (`withAutoRules`). Any `autoPlay.ts` helper that presses a
  button or spends CP for them must check `decides(s, p)` first: `autoSelectToShoot` once spent a Sorcerer's
  once-per-battle Twisted Sorceries the moment it was picked to shoot.
- `autoDue` must also check `decides` for Fight substeps such as Pile-in and Consolidation; otherwise a human's Consolidation goes through `botFightStep` even when the Fight panel offers a manual choice.
- The bot never made an Overrun fight: a unit whose foe died just ended. `botFightStep` now piles in when an enemy is
  within 5" (`canOverrun`). Melee weapons with strike / sweep still always use the first profile for the bot.
- Judge a unit by `usualModel(u)` (`state.ts`), never by `alive(u)[0]`: the first model is the leader in 49 units, and his 3 Wounds
  made 10 Boyz look three times as hard to kill (`expectedDamage`, `roughKills`, 23 Dec 2026).
- Consolidation is part of each unit's fight before the next activation; a bot that fails to get an Overrun into Engagement Range must be marked as not eligible to consolidate.
- Deployment (smartPlacement in src/ai/deploy.ts): watchers sampled from the enemy zone must span both X and Y fully and include placed models; sampling a few points row-by-row and slicing to 8 left most of the enemy zone unchecked, so units thought they were hidden when they were exposed. Candidates also need shelter detection (isBehindTerrain) so spots standing behind obscuring footprints or solid walls rank high enough in the pre-sight pool.
- Firing Deck squads (owner, 21 Nov 2026: "3 Eradicators in an Impulsor fire melta while it moves"): `deckShooters` passengers (a squad whose best guns score 20+ in `deckScore`) stay aboard and fire through the transport all battle only when the deck fires the whole squad (`deckWhole`: Firing Deck X >= the squad's models); they get out only late (pace 3+) when an objective needs bodies. A 10-model squad that fires 2 guns out of a Rhino keeps the old rule (out once the enemy is close or by round 3), or it would sit in the Rhino all game instead of holding objectives. Three checks decide it: `wantsOut` (before the transport moves), `botRapidDisembark` (after it moved: the Rapid branch had no deck guard, so they hopped out in round 1-2) and the Tactical branch. Check with a seeded bot game: the Eradicators' status stays `embarked` and the Impulsor's attack fx carries `melta` volleys.
- Reserves (22 Nov 2026): the bot put every deep striker in Strategic Reserves (up to half its points) and lost about
  5 VP a game to the October baseline for it, which never reserves: turning it off gave +10.8 +- 4.3 VP per pair
  over 96 games. Now only units that must start in Reserves (Drop Pod, Tyrannocyte) go there. Measured at the same
  time, against the bot of that day, VP per pair: faction archetype nudges off +0.4 +- 3.8, October squad layouts
  instead of `grandmasterPositioning` +6.5 +- 5.3 (and +-0 on top of no Reserves), the grandmaster arrival spot scored
  like the others +0.5 +- 3.4, wargear as the meta +4.4 +- 5.1 (none of them proven). Before the change the live bot
  lost mostly primary VP in rounds 3-5 (48 games, `src/zz` VP split); after it, it still wins only 42% of games
  against the October baseline (-58 Elo) though its VP margin is close to level (-3.3 +- 4.2 VP per pair).
- Expert turn plan (23 Nov 2026, `botTurnPlan.ts`): expert against normal, pair margin -1.4 +- 4.0 VP over 96 games
  with `--look` (0.0 before) and +2.6 +- 5.3 over 48 games without; kept for its coordinated play, not for strength.
  Measure expert against normal with `src/zz` games that set `s.botLevels` and play `botAct` with the lookahead off:
  before the plan both levels played the same moves, so every pair came out at exactly 0 and the after run alone is
  the effect. `chooseTurnStyle` skips the lookahead when the game has 20 units or more, so `elo.mjs --look` hardly
  tests the lookahead (the app's worker calls `lookAhead` directly and does think).
- Turn plan, second round (24 Nov 2026): each objective is worth the VP the primary mission pays for it
  (`objectiveValue`: this turn's rules and the next Command phase's, what this objective adds to what is held
  elsewhere) plus half what it pays the enemy (`planDeny`). Expert over normal, 96 games on seeds 7000+9000:
  +6.4 +- 3.6 VP per pair; confirmed on seed 11000 against the first plan, +5.9 +- 4.5. Did not help: switching
  off the kill list, `planSpare` 0.5 or 1, `planDeny` 1. One seed set of 48 games can swing +12 / -12 for the same
  code: always use two seed sets, and confirm a winner on a third. Games stay deterministic with the lookahead off
  (4 of 4 re-run games gave the same margins). Expert still loses heavily on missions built on actions and markers
  (Vital Link, Vanguard Operation, Secure Asset, Consecrate): the plan does not know them.
- `node scripts/elo.mjs` failed on Windows until 21 Nov 2026 (`spawn npx ENOENT`; fixed with `shell: true` on win32), so no Elo was measured between 9 Oct and 21 Nov. To tell whether a change hurt the bot, run the same seed on the commit before it as well (a `git -c core.longpaths=true worktree add` in a short path such as `C:/Users/prem2/wtb`, with a junction to `node_modules`) and compare the two runs, not the run with the October numbers. On 21 Nov both were near 32% against the October baseline: the drop came between October and 20 Nov, not from that day's rules.
- Mirror-game harness trap (29 Nov 2026): playing several games in one process made every pair sum to exactly 0: `botLook.ts` keeps each side's weights in a module variable (`own`) from the first game on, so game 2 replayed game 1's weights whatever `setBotWeights` said. Call `resetLookahead()` before every game (`src/engine/tune.test.ts` does, so `scripts/tune.mjs` is sound), or play ONE game per process (4 at a time) and sum a pair's two margins. Checked: with the reset, the flag changes the result and a repeat of the same game gives the same score. Numbers taken in one process without the reset (supportK 0.5 / 2, the first standoff and primary-action runs) are void; the one-game-per-process numbers below are valid.
- Primary mission actions (29 Nov 2026): the bot finished 1-2 primary actions a game where about 4 were possible, because movement only sent units for secondary cards (`cardJobs`). `primaryActions` (on) now also sends the cheapest unit already near the spot for Triangulate, Decoy and Vanguard Operation. Clean pairs on action missions, expert both sides: +2.8 +- 2.2 VP per pair over 80, +1.9 +- 2.7 on 24 fresh seeds; Sensor Sweep missions gave -1.1 and 0.0, so they are not included. Vanguard was +8.1 then -0.5: one batch of 16 pairs is noise, confirm on fresh seeds. A first test showed nothing because the unit pool was too narrow: print the jobs before measuring.
- `supportK` and the standoff stance, measured clean (24 expert pairs each, SM / ORK / DG, 29 Nov 2026): standoff (`standoffRisk` 1.6, `standoffLead` 6) +1.0 +- 2.1 VP per pair, only 4 pairs changed; `supportK` 1: -3.1 +- 2.4 (ORK -8.5). Both stay off. `supportScore` was skipped by `isFastPlanning`, which is true for any game of 10+ units, so it first ran only after that guard was removed: a new term in `scoreSpot` must not sit behind `isFastPlanning` unless it is meant to vanish in nearly every game. A hammer's `ctx.role` is not set (`followedJob` gives only screen / keep / all-in jobs): test `ctx.brawler` or `ctx.big`.
- Caution levels (29 Nov 2026, clean pairs, expert both sides): the October bot played at risk 1.0 (1.3 ahead, 1.2 weaker) against the live 0.55-0.8 and still wins 58% of games against it, so `riskScale` (x the stance's caution, off at 1) was tried at 2.2: SM assault list +11.8 +- 4.5 VP per pair (16 pairs; +18.2 on the first 8), SM gunline -13.8 +- 6.6 (16), ORK -7.2 (8), DG -3.4 (8). Caution helps one list and hurts the others, so it is not a rule for the whole bot and stays at 1. `brawlerCaution` 2.5 (caution of melee units not holding ground only) moved almost nothing (40 pairs, +0.6 +- 0.9: most pairs identical). Lesson: a single global weight cannot give a clear win across armies; what remains is army-dependent behaviour (a gunline wants to hold and shoot, an assault list wants to trade only when it wins) or the lookahead, which headless games barely use. Always report per army: a total over several armies hides a +12 and a -14.
- Live bot against the October baseline, measured clean (29 Nov 2026, normal level, lookahead off as in tests, one game per process, SM assault / SM gunline / ORK / DG, VP per pair of games): none 10.1 (16); risk 7.4 (16); allin 11.3 (16); keep 7.1 (16); cards 9.1 (16); screenDS 10.3 (16); posts 2.2 (16) (none = nothing switched off, then BOT_OFF risk / allin / keep / cards / screenDS / posts). The live bot is ahead of October's by about 10 VP per pair; the old "wins only 42%" was an arena number from before this and from a leaking harness, do not rely on it. Only switching off `posts` (the plan's objective posts) dropped it to about +2, so that part pays. `src/engine/testSetup.ts` turns the lookahead off for every test, so a test that wants it must call `setLookahead(true)`; with it on and an unlimited `lookBudget` the expert still chose `steady` almost every turn (the other styles never beat it by the look's own standing), so wider style lists and more samples changed nothing (0.0 over 40 pairs). `stageBack` (hold a fighter out of the enemy's charge reach in rounds 1-2) moved only ORK / DG and averaged -1.6 over 32 pairs.
