---
name: verify
description: How to prove a change to Warhammer Warband really works, per kind of change (rules, engine, bot, UI, effects, performance, removing code), with the commands, harnesses and numbers to report. Load before saying a task is done, and before fast-forwarding main.
---

# Verify

"Done" means checked. Pick every row that applies to the change, run it, and put the numbers in the reply.

## Always

| Check | Command | Notes |
|---|---|---|
| Types | `npx tsc --noEmit -p .` | seconds |
| Build | `npx tsc -b && npx vite build` | must print `built in` |
| Tests of what you touched | `npx vitest run <files>` | name the files and the count that passed |
| Full suite before `main` | `npx vitest run` | about 10 minutes on a 4-core cloud box (187 files, 1,688 tests on 27 Dec 2026; 35 before the bot got faster): `src/rules-engine/detachments.test.ts` alone with `--maxWorkers=1` (6 minutes) beside the rest with `--exclude` and `--maxWorkers=2`. CI runs all of it on every push to a pull request. Never fast-forward `main` on a red or unfinished run |
| A dependency change | `npm ci` | CI and deploy install with `npm ci`; it refuses a lockfile that does not match `package.json` |
| The site after `main` moves | the "Deploy to GitHub Pages" run, then the live `index.html` names the new `assets/index-*.js` | the player sees nothing until this is green. `actions/deploy-pages@v4` defaults to a 10-minute timeout; this repo sets 30 minutes because Pages may queue deployments. If a deployment still times out, rerunning that commit can be cancelled; a new commit is needed to create a fresh deployment. |

A test that passes without the change proves nothing. For a fix, make the new test fail first (comment the fix out
or run it on the old code), then pass.

Keep working while the suite runs: copy the tree to a second worktree (`git worktree add --detach <dir>`, link
`node_modules`, copy the changed and untracked files over) and run it there. Files that change under a running suite
give wrong results. One big run at a time (`--maxWorkers=3`): two at once restarted the machine. Run the whole suite before a push, not only the files near the change: four red files on 23 Dec 2026
were far from it.

## By kind of change

**Rules data** (`data/abilities`, `data/stratagems`, `data/detachment-rules.json`)
- `npx vitest run src/engine/rulesData.test.ts src/rules-engine --exclude src/rules-engine/detachments.test.ts`: unknown
  conditions, triggers or keys, fields that change nothing, durations that are not the card's.
- The faction's test file, with a test that builds the unit and checks the number the rule changes.
- `docs/RULES_STATUS.md` still tells the truth.

**Engine** (`src/engine/`, `src/rules-engine/`)
- Unit tests of the rule, then a seeded bot-vs-bot game for the factions involved (see `src/engine/shortGame.test.ts`
  for the loop: `botShouldAct ? botStep : endPhase` until `gameover`).
- Effect fields: prove the engine reads them: apply the effect to a unit (`addTimed`) and check that stats, rolls, OC
  or attack and defence modifiers change (`effectsFor`, `unitFlags`, `buildShootPools`).
- A core rule: check the number and the wording against the official text (`docs/01-rules-11e-reference.md` gives the
  section number), not against what the code or an older edition does.

- Geometry (sight, reach, room): write a slow twin that tries everything from the words of the rule, ask both about a few thousand
  random cases on the 45 layouts, and draw the cases that differ (`sight.test.ts` keeps a small one). Then time it inside a bot step
  (`node:inspector` in a scratch test), not alone: a question of 0.05 ms had grown to 3.8 s of a step.
- Wargear, sizes, leaders: build every unit of every army before and after (`buildUnits`, scratch script), write each model's
  weapons to a file and read the difference; `wargearAudit`, `items`, `savedLists`, `whoLeads` tests.

**Bot** (`src/ai/`) — load `bot` too
- `src/ai/*.test.ts` and `src/engine/bot*.test.ts`.
- Strength: mirror games in `src/zz/` (the same army on both sides, every game played from both sides, the change on
  one side only), reported as wins and VP totals per side; or `ARENA=1 ARENA_GAMES=12 npx vitest run src/engine/arena.test.ts`;
  or `node scripts/elo.mjs --games 48 --workers 4 --label "<what>"` against the frozen baseline in `src/ai/baseline/`.
- Speed: time the worst single bot step in a 2000-point game (a node bench in `src/zz/`, bundled with esbuild, or
  `node --cpu-prof` to find the hot spot). Report before and after.

**Removing code**
- Prove nothing uses it before deleting: `grep -rn "<name>" src scripts` for every export and file, then
  `npx tsc --noEmit -p . --noUnusedLocals --noUnusedParameters` for imports and locals left behind.
- A file only its own test imports is dead with its test. A CSS class is dead when no `.ts`/`.tsx` mentions its name
  and no code builds it (`shake-${kind}`, `o${owner}`).
- A CSS declaration that loses on every page you looked at may be the only one on a page you did not: the merge of the
  style files (24 Dec 2026) dropped the plain look of `.ds-statrow` and `.wtable`, and the datasheet opened in a battle
  showed its numbers in one column. Before dropping it, ask where its element stands without the winner's parent
  (`.ds-sheet .ds-stat` wins only on the printed card), and photograph that place.
- The same suite before and after: the pass count may only drop by the tests of what was deleted.

**UI and effects** — load `ui` / `vfx` too
- Look at it. Start `npx vite --port 5179 --strictPort` in the background, open the page with Playwright
  (`require('playwright')`, `chromium.launch()`, a phone viewport such as `devices['iPhone 13']`), screenshot, read
  the image. Kill vite by its PID afterwards.
- A flicker lasts one frame and no still picture shows it. Film the page (`recordVideo`, Chromium and WebKit), cut the seconds after the tap into one picture
  (`ffmpeg -vf "fps=25,scale=260:-1,tile=9x3"`), and count the frames in which the picture changes a lot and is back within three frames; film the old build the same way: it must show them.
- Touch in a script. Chromium: `Input.dispatchTouchEvent` (CDP) with the coordinates of `getBoundingClientRect` as they are. WebKit: no such events, make plain `Event`s and set `touches` on
  them; `page.touchscreen.tap` lands at the coordinate divided by the page's scale (times `visualViewport.scale`). Playwright's `.tap()` calls anything
  below 664 px "outside of the viewport" on the shrunk phone page: `dispatchEvent('click')`. A deployment save opens under the roll-off, the
  scoring card and the Reserves question: close them first, or every touch lands on them.
- For battle-history replay, click History, Replay, seek to a movement and an attack, verify both players' moves animate and attack sounds play when enabled, Pause/Play, then exit. Confirm the original record count and in-progress save are unchanged.
- Effects: a sheet page in `src/zz/` that renders `FxView` (export it for the run, put it back after) at two or three
  moments of each effect, board zoomed out (`<FxLayer fx={[]} viewW={44} />`). Send the sheet to the owner.
- Sounds, without ears: in Playwright wrap `AudioBufferSourceNode.prototype.start` to list what is played and when, and connect the
  node before `destination` to a `MediaStreamAudioDestinationNode` with a `MediaRecorder`; let two bots play a saved battle for 30 s, then
  read the levels with ffmpeg (peak under 0 dBFS, music about 10 dB under the effects) and look at a spectrogram.
- Frame cost: render an attack 61 times with `flushSync` and time it; count the SVG elements.
- `src/ui/battleFx.test.tsx` checks that every weapon kind draws something.
- Offline (`sw.js`, `src/ui/offline.ts`): serve the build from a small server of the script's own (`max-age=600` like GitHub Pages), open the page once, wait until
  the cache `kept-files` holds every file of `offline.json`, STOP the server, reload, then use every page and log `requestfailed`. `setOffline(true)` makes
  Playwright's WebKit answer "internal error" to a page that a worker gives. Also: stop the server half way and start it again; store the live
  build first, then serve the new one from the same address (the worker of the old version answers first).

## Reporting

- Give the numbers: "893 tests passed", "8 of 12 games won, 369 VP to 304", "worst step 3.0 s to 1.9 s".
- Say what was not checked (a phone, a faction not covered, few games) and what could still go wrong.
- Never write "should work" or "probably fixed" for something you could have run.

## Pitfalls seen before

- Offline, the page loaded but the app never started: the stored scripts were not found because `vite preview` sends
  `Vary: Origin` and the page asks for module scripts with an Origin header the install fetch did not have. The worker
  matches with `ignoreVary: true` (`src/serviceWorker.js`).
- `kill $(pgrep -f "vite --port 5179")` is a kill by pattern: it also matched the shell running it. List the processes
  (`ps -eo pid,args | grep "vite --port"`), then kill the exact PIDs. Start one vite at a time; an old one may still
  hold the port.
- A run of the full suite started while files were changing gave a wrong result. Do not edit `src/` while it runs;
  docs and skills are safe to edit.
- Charge reach is measured to Engagement Range, not base contact: target filtering, charge result feedback and the
  auto-charge path must all allow the rolled distance plus Engagement Range (owner decision: the coded rules stand,
  see `start-here`).
- `vite.config.ts` leaves out the slow tests (`sim`, `autoPlay`, `botLook`, `tune`, `arena`, `*Games*`), even when a file is named on
  the command line. Run them with `npm run test:slow` (`vitest.slow.config.ts`), e.g.
  `npx vitest run --config vitest.slow.config.ts src/engine/arena.test.ts`; `scripts/elo.mjs` and `scripts/tune.mjs` use it.
- Whole bot-vs-bot games take about 60 s alone; under four workers they ran past the old 60 s limit (the default is
  now 120 s in `vite.config.ts`). A timeout in the full run that passes alone is load, not a bug.
- The full run looks hung at the end: one worker at 100% CPU for minutes after every other file is done. It is
  `src/rules-engine/detachments.test.ts` (35 SM-vs-Ork bot games, all in one worker), not a hang; two
  runs killed by a `timeout` lost the result. `--reporter=verbose` shows which test is running.
- `npm update` on the Windows checkout wrote a lockfile without the optional `@emnapi/core` and `@emnapi/runtime`
  entries; `npm ci` (CI, deploy) refused it. After a dependency change run `npm ci`; fix with `npm install` on Linux.
- Making an engine function strict (`primaryById` now throws on an unknown id) broke hand-made test states that had
  no `primaryId` and leaned on the old fallback (`deathstrikeAndMapFirst`, `userFeedbackFixes`). Search the tests for
  states built by hand without the field, and let the full suite finish before calling it done.
- `bot.test.ts` "a Techmarine leaves the infantry..." failed once under four workers and passed alone: the move
  search stops after 15 ms (`botMove.ts`, `grandmasterPositioning.ts`), so a busy machine checks fewer spots. Rerun it
  alone before treating it as a bug (S10 in `docs/05-tech-debt.md`).
- Editing a file with a bash `node -e "..."` that contains backticks runs the backticked words as shell commands
  (twice this session: a doc table lost its code names). Write such edits with the Edit tool.
- On this Windows checkout, the default Vitest worker pool starved long bot-game tests and caused 300-second
  timeouts. An isolated Changehost game passed with `--maxWorkers=1`; the full suite passed with `--maxWorkers=4`.
  When failures are only timeouts, cap concurrency before treating them as code failures.
- Windows `path.normalize` uses backslashes, so layer checks that compare slash-separated paths can miss forbidden
  imports locally. Normalize separators to `/` before matching; otherwise Linux CI can catch violations Windows misses.
- A value kept for a phase may hold only what cannot change in it. Cover was kept whole, so Smokescreen and a unit standing
  in the way counted only from the next phase (26 Dec 2026): `behindTerrain` is kept, everything else is asked each time.
- A test that looks for a class name breaks on a restyle and proves nothing to a player: look for the words on the screen.
- For controlled range inputs such as replay seek, use Playwright `locator.fill(...)` or a real pointer action; setting
  `.value` and dispatching generic input/change events did not update React state in the browser fixture.

- A whole game played in the page must run against a production build (`npx vite build` then `npx vite preview`): on the dev server any file edit during the run hot-reloads the page back to Home.
- Text that overflows downwards over the next row (a row squeezed by its flex-column list) is not caught by a width
  check. `src/zz/go.cjs` with `OVF=1` reports `overhang`: text taller than a box it sits in, up to five levels up, with
  nothing clipping on the way. Prove a detector before trusting a clean sweep: `INJECT='<css that brings the bug back>'`
  must make it fire (6 Dec 2026: the Damage Lab unit rows overlapped at 4+ units and the old sweep said clean).
