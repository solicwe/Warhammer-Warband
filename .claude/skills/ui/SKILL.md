---
name: ui
description: Change or check Warhammer Warband's screens: home, army builder, battle setup, the battle screen and board, the tabletop companion, sheets and menus, touch controls, accessibility, saving, and how fast the page runs on a phone. Load for any request about how something looks, where a button is, a layout bug, or lag.
---

# Screens

## How it is built

| Screen | File |
|---|---|
| Routing between screens | `src/ui/App.tsx` |
| Home (army library) | `src/ui/Home.tsx`, `library.ts` |
| Army builder | `src/ui/ArmyBuilder.tsx`, `loadout.ts` |
| Battle setup | `src/ui/BattleSetup.tsx` |
| Battle | `src/ui/GameScreen.tsx` (layout only), `src/ui/battle/useBattle.tsx` (all state, effects and actions of the battle; returns one object `Battle`), `src/ui/battle/panels/*.tsx` (one file per sheet: `commandPanel`, `movementPanel`, `shootPanel`, `chargePanel`, `fightPanel`, `windowPanel`, `deployPanel`, `missionsSheet`; `panel.tsx` picks the one to show; each is `xPanel(g: Battle)` and destructures from `g`), `battle/shared.tsx` (old helpers, the `Mode` type); bot driving and idle are in `useBattle`, `Board.tsx` (SVG battlefield), `Hud.tsx`, `DiceTray.tsx`, `AttackReport.tsx` |
| Effects | `src/ui/BattleFx.tsx` (load `vfx`) |
| Damage Lab | `src/ui/DamageLab.tsx`, `src/ai/damageLab.ts` (the trials), `src/ui/rows.tsx` (rows shared with Tabletop) |
| Tabletop companion | `src/ui/TabletopScreen.tsx`, `src/ui/tabletop/model.ts` (ledger, limits, cards, saving), `LayoutPreview.tsx` |
| Rule text | `src/ui/RuleText.tsx`, `RuleTable.tsx` |
| State and undo | `src/ui/store.ts` (`useGame`: each action clones the state and applies one engine call) |
| Saves | `src/services/storage.ts` (`localStorage`: armies, the battle in progress, finished battles, settings) |
| Look and tokens | `src/ui/styles/` (`index.css` imports the files in cascade order; colour tokens in `tokens.css`), `Icon.tsx` (SVG icons, no emoji) |

## Standards (from the README; keep them)

- Phone first: it must work at about 390 px wide in portrait; then check a desktop width.
- WCAG 2.2 AA: text 4.5:1 contrast (colours from the tokens; mix a faction colour toward `--text` before using it as
  text), touch targets 44 px where there is room and never under 24 px, no text under 11 px, page zoom left on.
- Icons from `Icon.tsx`, never emoji.
- The screen never blocks while the bot thinks: the bot runs in the worker (`lookWorker.ts`).
- One look, iPhone (owner, 9 Dec 2026: "design it like Apple; take Android out, delete it; take the colour system
  out"): `<html data-skin="ios">` is fixed in `index.html`, there is no skin picker and no accent colour choice (one
  blue). The army colour appears only on its emblem (`Emblem`; white circle by default). The old plan and the iPhone
  mockups are in `docs/06-frontend-plan.md` and `docs/images/redesign/p1-*`. Do not add a per-army tint back.

## Inventory first

- Find the component and the CSS class that draw the thing (`grep -rn "<visible text>" src/ui`), and check whether a
  shared component (Sheet, RuleText, Icon, the card styles) already does what you need.
- Read the README section of that screen: it is what players are told.

## Verify

- Screenshot at phone width with Playwright (`devices['iPhone 13']`, dark colour scheme) against `npx vite --port 5179`;
  read the image; compare before and after. Kill vite by PID.
- Lag: measure, do not guess. Effects: time a frame (`verify`). The board: React re-renders per state change
  (`useMemo` on `s` in `GameScreen.tsx`); the bot: the worst step (`bot`).
- `npx vitest run src/ui` for the UI tests.
- The board alone, any layout, in seconds: `src/zz/board.html` + `board.tsx` that fetches `/data/factions/SM.json`,
  calls `createGame({ ..., deploymentId: '<layout id>' })` and renders `<Board s={s} viewer={0} />` full screen; open
  `http://localhost:5179/src/zz/board.html`. For all 45 layouts at once, a vitest in `src/zz/` that writes an SVG of
  `buildTerrain(id)` (plates, raw walls from `data/layouts.json` in red, built walls and boxes on top), then screenshot it.
- A design review (the owner judges pictures, not words): draw each screen as plain HTML and render it with Playwright
  (`page.setContent`, a 390 x 844 `.phone` box, deviceScaleFactor 2), put a real screenshot inside where a part must
  stay as it is (the datasheet), check every colour pair with a contrast script, then show the pictures before any
  build. The style counts to quote (hex, `!important`, font sizes, `uppercase`, inline styles) are the commands in
  section 1 of `docs/06-frontend-plan.md`. Draw both skins from one HTML structure (the A skin as one override sheet),
  give every SVG on a test page its own id prefix (two boards with the same `id`s took each other's fills and clip
  paths), and set `letter-spacing: 0` on SVG text (a page's negative tracking is applied in SVG user units and
  squashes the labels). Every rule word and number a mockup shows comes from the game data, not memory: a setup
  mockup that named the primary from memory was wrong (`primaryFor(d0, d1)` gives it by the pairing), and the next
  one gave the Space Marines Purge the Foe, which Gladius Task Force does not offer (Priority Assets or Take and Hold):
  read the dispositions with `listDispositionOptions` (faction JSON) before calling `primaryFor`. A roll screen
  follows the 11e order: the charge rolls 2D6 first, then lists only enemy units within 12" that the roll reaches.
- Matching a mockup (6 Dec 2026): put the mockup and the screenshot side by side, both scaled to the same width (the
  mockups are 390 x 844, an `iPhone 13` page is 390 x 664: compare by width, never by height), and read the pair before
  saying it matches. A sheet deep in a battle is reached from a saved state: `createGame` + `botAct` until the phase in
  `page.evaluate`, save to `w40k11-save`, reload, press Continue, then click through (`[data-unit="p0-a1"]`, a button by
  name). Formation and deployment only appear through the real flow (Battles tab, New battle, Start battle); a saved
  `gameover` state cannot be continued, so render `RoundSummary` alone in a `src/zz/*.html` page instead.
  A game played by the bot for one side stalls at round 1 on a window for the other side (Heroic Intervention): let
  the bot play both (`s.bots = [0, 1]`) until the phase, then set `s.bots = [1]` before saving. Armies whose name ends
  "(Quick)" are dropped by `loadArmies`: rename the presets. Click a board unit with `{ force: true }` (the SVG layers
  above it intercept the click), and scroll a sheet with `el.scrollTop = 1e5` on `.game-side *` to see its bottom.

## Pitfalls seen before

- Picking and rings (owner, 19 Dec 2026: "pressing a picked one again takes it off; Cancel leaves no ring; a tap on the map rings it and picks it in the card"): a list row with `data-spot` rings its unit for 5 s from one global listener in `useBattle` (`pointAt` / `clearSpot`). Pressing a row that is already `.sel` / `.sel2`, or any other button of a sheet (Cancel, Auto, Done), clears the ring at once: a ring that outlives the pick looks like a bug. A card that picks units (`StratUseCard`) also tells `useBattle` what it holds (`onMark` -> `stratMarks` -> the board's `picked` outline, gone when the card unmounts) and takes a map tap back (`mapPick` from `onTapUnit`, only when `stratReact` lists the unit). Check with Playwright by counting `.spot-ring` and `.sel-ring` after each press (the `/tmp/glim3.cjs` pattern: a Glimmershift reaction window). A pill whose tags (Enhancement, FOCUS) squeezed the name to "S..." wraps them to a second line (`.unit-pill:has(.pill-tag, .oath-tag)`).
- No glass over the board (owner, 22 Dec 2026: "no more faded mirror background, solid as before"): the see-through block in `skins.css` is gone; do not bring it back. Measuring contrast over a board: hide the text (`color: transparent`), screenshot, sample the pixels under each text box. A custom property cannot be defined from itself (`--accent: color-mix(... var(--accent) ...)` is a cycle and every accent fill loses its colour). Dark mode comes from the media query as well as `data-theme`: a dark override needs both selectors. Never put a bare `cat` in a backgrounded command.
- "The small pictures are not cropped" (owner, 22 Dec 2026): round tokens show the whole square file, so a wide white margin leaves a tiny model. The site's files were trimmed (square of 1.1x the longer side, or 0.9x the diagonal, so little is lost in the circle) and `fileToPortrait` does it for new uploads (`modelFrame`). Files brought in another way are not trimmed.
- Per-model pictures from one group photo (Catachan and Tempestus command squads, 22 Dec 2026): cut each model onto white (a polygon each, then whiten what touches the edge; PIL `floodfill` does nothing when the seed already has the fill colour), put them in `public/images/units/<F>/`, add to `public/images/names.json` a `Datasheet::Model` key for the default and the exact kit keys that `datasheetVariants` gives for each special weapon / vox / medic / banner, run `npm run images`, and check `getModelPortrait` on a built unit. The `Datasheet` key itself is the unit's picture in lists and the picker: the owner wants the whole group photo there.
- A sheet's radio must show what the engine will do, not the first item: the Fight sheet ticked `weapons[0]` (often the Close combat weapon) while `buildFightPools` used another. `best` (`useBattle`, from `bestFightChoice` / `bestShootProfiles` in `attack.ts`) pre-selects, the ticks follow the built pools (two loadouts can tick two). A weapon nobody in reach carries must not win the pick.
- A hand-made save in the `fight` phase crashes the screen (`fight` is null): reach it with `phase = 'charge'` then `endPhase`.
- The line to a picked enemy is `aims` (`useBattle` -> `Board`, pairs of unit ids: shooting, charge, fight, Ritual, Stratagem, the running attack); the rings of an aimed unit take the same colour through `ModelToken` props `aim` / `pickCol`. `ModelToken` has a hand-written memo comparator: a new prop must be added to it.
- "The walls are a mess" with walls floating beside their plates (22 Dec 2026) was the previous build still open in the owner's tab minutes after a deploy: render `LayoutPreview` on the old commit (a worktree) and on HEAD and compare with the screenshot before looking for a bug.

- Owner, 19 Dec 2026, "landscape is buggy" (a blank white right column with only the handle): `.game-side.mini` (handle fold) and `.tucked` (dice) in `mobile.css` hid the content, but the landscape layout (skins.css, `orientation: landscape` and max-height 520px) makes the sheet a static side column, so nothing was left to show. Fold and tuck are now portrait-only (`mobile.css`) and the handle is hidden in landscape. Reproduce at about 584 x 263 (iPhone landscape in Safari with the side toolbar), add `mini tucked` to `.game-side` and screenshot.

- Damage Lab "an army rule shows no change" (18 Dec 2026 audit, 23 preset armies, target Redemptor Dreadnought, 40-60 trials, rules on vs `off`): 0.0 difference is often right. Space Marine Combat Doctrines in the data (`data/detachment-rules.json`) only grant eligibility (charge after Advancing, [ASSAULT] on ranged, shoot/charge after Falling Back), so with stationary attackers all three options give the same number (74.6 / 52.1). Rules that did move the number: Veterans of the Long War +6.3, Orks War Horde +2.7, Quintus Spearhead +2.5, Doctrina Imperatives +1.9. Read the rule's `effects` before calling a 0.0 a bug; use `stationary: false` or a charge for eligibility rules.
- Camera on a tapped row (owner, 18 Dec 2026, "zoom there, it sticks in the corner"): `Board` had two camera effects, the focus one (a unit selected) and the spot one (`data-spot` rows), and both clamped the view inside the table, so a unit on the edge could not be centred and was hidden under the sheet. Both now centre in the part above the sheet (`sheetFrac`) with `clampVb` (the free-pan clamp). A press or focus moves the camera (`spotLook`), a mouse hover only draws the ring. Test with a unit put at x 41, y 56.5 and read `viewBox`. A first-time tip ("How to move") can cover the unit in screenshots: press Got it first.
- A phone rule `.game-side { background: var(--surface) !important }` (mobile.css) beats a normal rule: a see-through sheet needs `!important` too; `backdrop-filter` is off on phones (panels.css), so see-through means a plain alpha (88%: muted text stays 4.5:1 on the brightest map pixels, 84% gave 4.4), no blur. The sheet marks itself `data-tall` (StratUse, ResizeObserver) when it covers most of the board; the owner wants it see-through only then.
- Owner decision (18 Dec 2026, reverses the 9 Dec one): the Reserves declaration rows show picture(s), name, bodyguard, Enhancement and points only, no weapons, and the Reserves total sits top right of the card. Do not bring the weapon lines back; a row that grows to 170 px hides the units below it on a phone.
- A list row that names a unit must point at it on the map (owner, 17 Dec 2026: "highlight on the map for every list, shooting, charge, all"): give the row `data-spot="unitId"` (a container works; several ids with commas). One listener in `useBattle` (pointerdown, focus, hover) sets `spot` for 5 s, `Board` rings the unit (`.spot-ring`, no looping animation: continuous SVG animation was removed on phones), shows its name and, when the unit is hidden behind the sheet, zooms in on it (zoomed out there is nowhere to slide to). A new unit list without `data-spot` is a bug; units not on the board (Reserves, Deployment before placing) cannot be shown, an embarked unit shows its transport. Check: tap a row, count `.spot-ring`, read the screenshot (the game is random per run: retry until the row exists).
- A circle cut on its left (owner, Reserves tile): `.pill-face` has `margin-left: -6px` in mobile.css and `.unit-pill-main` clips (`overflow: hidden`); only the top strip reset the margin. Reset it for every `.unit-pill-main .pill-face`, and when a picture is "not a full circle" measure its offset inside the clipping box.
- Option buttons 140 px tall and half empty (owner screenshot, Command phase pick-one): `.det-opts .btn { flex: 1 1 140px }` in battle.css was a row rule, and the skin made `.det-opts` a column, so the 140 px became a height. When a flex container changes direction, re-read every `flex` shorthand on its children. The pick-one cards come from `abilityChoices` (Magnus Powers) and need a TS army with the unit on the board, so check the CSS by inserting the same markup into a live battle page.
- A sheet that is `position: fixed` inside the page scroller leaves the page scrollable behind it, and has no backdrop or motion (New battle > Layout, owner 17 Dec 2026): use the shared `.tray-backdrop` > `.tray` (modalKeys, swipeClose and the rise/fade come free) and lock the scroller with one `:has()` rule on the open backdrop (`overflow: hidden` on `.screen`). Do not add `touch-action: none` to the backdrop: touch-action is the intersection down the tree, so the sheet inside could not scroll. Checked on Chromium only (scrollTop stays 0, Escape closes, no page error); iOS rubber-banding not seen.
- A thin tab on a plate (a trace strip under 0.6" wide beside the next plate) looks like "a piece sticking out" (owner, take-and-hold-vs-purge-the-foe-2, 16 plates in 8 layouts): `trimTabs` in `game.ts` drops its two tip corners after `splitPlates`/`separateOverlaps`; `terrainOverlap.test.ts` checks none is left. To find which layout a screenshot shows, match the deployment lines and the centre plates, then draw `buildTerrain` with vertices as dots (a `src/zz` test that writes an SVG; vitest swallows console.log, write to a file).
- Battle sheet size (owner, 17 Dec 2026, "make the buttons small so they do not cover the rest"): the compact block at the end of `skins.css` (`max-width: 999px` portrait) sets tile, handle, End button and tool heights; `mobile.css` forces 44 px on every button with `!important`, so a slimmer control needs its own `!important` rule of higher specificity. Measure `.game-side` height / innerHeight (30% now) before and after any change to the sheet. Check a screenshot the owner sends against the LIVE site first (`curl` the bundle, or load it in Playwright with the save injected through `addInitScript`): the strip they showed had the old pill markup, which the live build no longer renders.
- A ring or line on the map needs a dark underlay to be readable on both the dark mat and the tan terrain (`movable-ring`); measure it by hiding the ring, taking a screenshot and sampling the pixels under points of its path (`getPointAtLength` + `getScreenCTM`), then 3:1 against them.
- `separateOverlaps` runs after `splitPlates`; its checks must stay as strict as `wallOverlap.test.ts` (0.35 in for a wall end): a looser check passed my own test and failed that one in the full suite. Run the whole `src/engine` folder after touching `buildTerrain`, not only the new test.
- Sheets (Dec 2026): `modalKeys.ts` is the one place for Escape, Tab trap, focus in/out, `role=dialog` and the closing animation of every `.tray-backdrop`, `.ab-pop-backdrop` and `.tt2-sheet-back`; Escape just clicks the topmost backdrop, so a sheet's own close runs. Do not add key handling inside a sheet. The closing animation re-appends the node React removed with `data-closing` for 0.26 s (skins.css); a code path that must see "no sheet open" has to use `:not([data-closing])`.
- "The terrain is glued together" (owner, 21-22 Dec 2026) means two real pieces read as ONE polygon (one outline round both), not that they touch. Every official card is 16 plates (`terrainOverlap.test.ts`): count them after any change to `splitPoly` / `splitPlates`. Too strict a ray missed cuts by 0.1" (traced edges are tilted); too loose cut the end off a long strip (parts under 11 sq in). Where the trace itself is wrong (a gap filled in), fix `data/layouts.json` from the card (`https://gdmissions.app/assets/11th/layouts/base/<id>.png`, some `<id>-portrait.png`). I first answered with a 1" gap: ask what "apart" means when two readings fit. `LayoutPreview` draws `buildTerrain` plates too (`layoutPreview.test.tsx`): it drew the raw polygons, so a fix in the engine did not show on the setup screens.
- Deployment and placing sheets used plain `.row` / `.row sticky-action-bar` (white `.btn`s, one in a white card): a button row in a battle sheet needs `row acts` to get the tonal rounded buttons of the skin (`.game-side .panel > .row.acts .btn`). Move and Shoot already had it; Deploy, Place and Charge did not (owner, 21 Dec 2026: "the buttons do not fit in").
- Overlapping terrain plates: the traces overlapped in 10 layouts; `separateOverlaps` cuts both along the short axis of the shared lens. Check a new layout with `terrainOverlap.test.ts` (grid sample, 0.7 sq in allowed).
- Contrast check without a library: a Playwright script walks the text nodes, composites the colour (with every ancestor's opacity) over the first opaque ancestor background and flags under 4.5 (3 for large text); SVG text is skipped (its colour is `fill`). Faded "unavailable" rows must dim with colour tokens, not `opacity` (a 0.5 opacity on grey text gave 2.2:1). Run it for dark and light, on the battle screen in every phase and its sheets.
- Smoothness: measure on the built site (`vite build --outDir`, serve it), not the dev server (dev React makes 1 s long tasks at 4x CPU slowdown; the build had 218 ms at worst, on opening the Stratagems list).
- The bot did nothing on `npm run dev` but worked in the build (owner QA, Dec 2026): React StrictMode runs an effect cleanup once in dev, and a worker made in `useMemo` was `terminate()`d for good. Create workers in an effect (`useBattle`: `worker`, `workerReady`); a first-answer watchdog (8 s) covers a worker that never starts.
- The built page has `script-src 'self'`: an inline `<script>` in `index.html` is silently blocked (the viewport script was, so the 460 px layout never applied on the site). Put scripts in `public/` and load them by `src`; check the built `dist/index.html` console for CSP errors.
- Desktop access: `Sheet` (`rows.tsx`) traps Tab, closes on Escape and gives focus back; the map has `.board-zoom` buttons (hidden on touch, shown for `hover: hover` + fine pointer) and keys + - 0 (`Board.tsx`); the `Joystick` takes arrow keys. The battle Menu / Stratagems / Mission and builder pickers still lack role=dialog and Escape (not done).
- Landscape phone (`max-height: 520px`, `max-width: 999px`, end of skins.css): `.game` is a two-column grid; the unit tiles show portraits only in the narrow column. Checked at 750x342 only, not on a real phone.
- A control with its own size must beat the mobile 44px rule: `:root[data-skin] .switch` needs `min-height: 28px !important` or it becomes a tall box (owner 13 Dec 2026: "the button is square"). Owner prefers the original look over recolouring: the army emblem is the plain picture, the accent stays the blue; do not restyle a control the owner did not ask about.

- 12 Dec 2026: `.ab-sub` is hidden by a skin rule, so any text put in that class (the transport capacity `.ab-cap`) never shows: re-show it by name. `.screen` needs `env(safe-area-inset-top)` padding because the app runs black-translucent with `viewport-fit=cover` (header sat under the status bar; not tried on a real phone). `DETACHMENT_ALLIES` with `notKw` the unit also carries made the gate dead for Genestealer Cults. A weapon profile with `range: null` and no name is a data gap: the datasheet hides it. An enhancement shown as a dot looked AI-made: use a coloured box (`.ab-enh`).
- Owner, 10 Dec 2026, "text overflows" (Movement: "AdvanceRemain Stationa"): `.row.acts .btn` had `flex: 1 1 0` with `nowrap`, so four buttons split one line equally whatever their text. `flex: 1 1 auto` lets them wrap. Same day, "zoom out anywhere, it sticks at the edge": `clampVb` in `Board.tsx` lets the view go to 4x the table and anywhere with 2" of table on screen; do not lock it back to the table. Saved-game harness: press the Battles tab before Continue (the app opens on Armies).
- "Adding Raptors freezes for a moment" (owner, 9 Dec 2026): `metaWargear` (army.ts) ran `wargearProblems` on every candidate
  pick list (1176 calls, 0.8 ms each for 10 Raptors); it now checks only a change that would be the best so far, and caches by
  pick list. Proof of no change: every faction's datasheet sizes compared against the old function (848, 0 different). The
  "x already in the roster" count was hidden by `:root[data-skin] .ab-count { display: none }`: before adding a span, grep the
  class in skins.css. The army's settings are on the Army rules tab (no Settings page; owner, 9 Dec 2026).
- Deploying on a phone: the bottom sheet covers the lower table, sometimes the player's own zone (owner, 8 Dec 2026: "the stick
  does not work"). A fit that zoomed the whole table out above the sheet was added on 8 Dec and taken out on 9 Dec at the
  owner's word ("take the zoom-out away when placing a unit"); do not add it back. The board's pan clamp lets the view hang
  off the table, so the player drags the map. Checked 9 Dec by Playwright: a tap in the zone sets the unit down, Confirm on.

- "Settings won't scroll" (owner, 7 Dec 2026, every tab page): `.tabbed` (the wrapper `tabbed()` in `App.tsx` puts round a page
  and the TabBar) had no height, so `.app { height: 100% }` grew to its content inside `.app-frame { overflow: hidden }` and
  nothing could scroll. Fixed with `.tabbed { height: 100% }` (base.css). Check: the `.screen`'s scrollHeight > clientHeight
  and a CDP touch swipe moves its scrollTop; a mouse wheel in headless Chromium is not proof.
- A swipe test that starts on a fixed bar (the Tabletop "Home / Mission" bar, the tab bar) shows a page as "stuck" when
  it is not: start the swipe in the middle of the content (`src/zz/sweep.cjs` pattern: y 450 to 150 on a 664 px phone).
- The army builder gives feedback by animation, not toasts (owner, 7 Dec 2026: "take the white text out"): `added`
  in `ArmyBuilder.tsx` pops the row's + (no tick: owner) and bumps the points (a changing `key` restarts the CSS animation).
  `note` stays for errors only (could not load / share / save).
- `public/data/index.json` also lists two helper factions that are not armies: Unbound Adversaries (UA, no units) and
  Adeptus Titanicus (TL, allies only, no Detachments). A new faction list must filter as the army builder does
  (`datasheets > 0 && detachments > 0`); the Tabletop picker showed both until the owner asked (7 Dec 2026).
- "Looks AI-made" (owner) meant coloured badges, square tick boxes and bordered cards with tinted left edges. The
  iPhone answer is a grouped list: rows in one rounded card with hairlines, a round check on the left, the facts in grey
  under the name, a > for details (Change Detachment, `.dtp-*` in skins.css, 7 Dec 2026). A `linkish` button inside a
  sentence is 44 px tall on a phone (the mobile rule) and breaks the line: point to the row that does it instead.
- Two colours on one button (owner, 7 Dec 2026: "the + does not match when I change the colour"): the army page set
  `--accent` to the army's colour, but `--accent-soft` and `--on-fill` still came from the Settings accent. Set either
  all accent tokens or none; the army page now uses the Settings accent and the army colour only tints its `Emblem`.
  A red "over the points" + read as an error: it is grey now (`:root[data-skin] .ab-add.over`).
- Idle (the battle menu: the bot plays on for you) writes `bots: [0, 1]` and `idleBots` into the save; leaving and
  pressing Continue looked like bot against bot (owner, 7 Dec 2026). `withAutoRules` (every load of a battle) calls
  `endIdle` in `library.ts`, which also drops the person's side from `autoDeploy` / `deployAllOnField`; `idle.test.ts`.
- A picked tile that keeps a grey fill must set its own text colour: the base `.unit-pill.sel` paints `--on-fill`
  (white in light), which vanished on `--surface-2` (deployment strip, 7 Dec 2026).
- Type scale (owner, 7 Dec 2026: "the text is too big, it takes the space"): the skins use one step under iOS's
  own sizes in a browser tab (body 16, headings 17-20, large title 28); 13-15 px stay. Do not put 17 px or 34 px back.
- A rule written for the add list's rows (`.ab-row-text > .ab-pts`) also hit the roster rows (same classes), and the
  points showed twice; the roster rows are the ones with `.ab-art-wrap`. Screenshot both lists after touching `.ab-row`.

- New-skin traps (6 Dec 2026): a JSX comment put right after `&& (` broke the vite parse (put it on a line of its
  own outside the expression); the attack report's `atk-in` keyframes translate by -50%, so a skin that moves the card
  needs its own keyframes; the end-phase labels carry " → Fight" and wrap in the pill: the button cuts it.

- Classic was retired (owner, 6 Dec 2026): there is one markup, and `<html data-skin>` is always `ios` or `android`.
  When it went, features that only Classic drew were moved, not dropped: the objective chooser of a unit on two
  objectives (`uc-contest`), the multi-pick Confirm of a detachment choice, player names and the disposition choice
  in New battle, Abandon (Battles tab), each army's resources (mission sheet, `armyResources`), the score sounds
  (`ScorePill`), a weapon's buffed values (`WeaponChips`). Before deleting markup, read what it shows. Old rules in the
  other style files still apply under skins.css (the Battle-shock rows once drew above their header: an old
  `order: -3` on `.shock-row`); search for the class before styling it. `.tt2` pages are `position: fixed`, so they
  need bottom padding for the tab bar. A class no code uses can be listed by scanning the CSS class names against
  every string literal in `src` (a template prefix like `p${n}` counts only with a digit suffix).
  For a prompt or a choice, use the shared pieces before writing a new block: `sheet-head`, `form-row` (tick rows),
  `prompt-acts` with `prompt-no` / `prompt-yes`, `opt-card` (a grouped section with chip picks), `strat-card`. Inline
  `style={{}}` with hex colours was the Classic way; with it gone, the `!important` in skins.css that fought those
  inline styles can go too (the Mission actions block lost four). A screenshot of a bot's turn needs `s.bots = [1]`
  and the state stopped on the bot's turn (`BOTS='[1]'` in the harness); `[0,1]` gives the spectator panel instead.
- The Test range (`TEST_RANGE` in `config.ts`) is a layout outside `LAYOUTS` with its own `table` size (24 x 30). Anything that looks a layout up by id
  must use `layoutById`, not `LAYOUTS.find`; the board and the load-time clamp in `game.ts` skip the 44 x 60 minimum only for it.
- Damage Lab (owner, 4 Dec 2026, "put units against one unit, show damage in %, kills, with enhancements and re-rolls, synced with
  the roster"): `groupState` builds a flat empty table (no terrain, no objectives) with the target and the attackers (a copy of the roster
  units with their joiners, Reserves and transport flags removed) on an arc `distance` inches (edge to edge) from it; `playTrial` plays
  the real calls a bot game uses (`unitSelected` + `startShoot`, only the ticked abilities pressed, a charge with `autoCharge` + `autoPileMove`, `buildFightPools` +
  `startAttack`, stepped to the end) on a copy of that state with its own dice seed. Do not replace it by a formula: the roster's detachment,
  Enhancements and re-rolls only run through the engine. Traps seen: terrain on the table (the central ruin hid the target: no weapon
  was in range), a unit's centre placed `distance` away (its front models ended 4" nearer or further: place by the gap), Marines beat
  the plain expected-damage formula because Oath of Moment re-rolls are picked by the bot (the test compares Orks instead).
  Later the same day (owner: "wargear stays as the roster has it; I want to pick which weapons fire and see the % of each, to know
  how much is enough"): attackers come from several rosters (`LabGroup[]`, one game state per roster, the target's wounds carried
  from one to the next), and `LabGroup.fire` (`LabFire`: `off`, `profile`, `melee`, `support`, by the roster uid) is passed to
  `buildShootPools` (`skipWeapons`, `profile`) and `buildFightPools` (`weapon`, `profile`). The per-weapon % is not a field of the
  engine: `resolveTracked` steps the attack with `stepAttack` and gives each step's lost wounds to the pool being rolled (the
  shoot call is `startShoot`, the same steps as `autoShoot` up to the dice). `unitWeapons` lists a unit's weapons from `buildUnits`.
  A model fights with ONE melee weapon (04.01), so the melee choice is a radio, not a tick list. Pistols marked close-quarters show
  0% at range: that is the engine, not a bug. A test that compared an Enhancement (+1 S, +1 AP) against Rubric Marines showed no
  change: they have a 5++ and T4, so S6 to S7 and AP-2 to AP-3 change nothing; pick a target with no invulnerable save.
  Same day, third round (owner: "several detachments, points in the roster lists, pick units from many rosters, result at the
  bottom, round pictures, no 'attack from another army' button"; then "take the detachment system out, it means setting everything
  again"; then, corrected: "no: let me CHOOSE a new detachment, but start from the roster's own" and "tick to select many units
  instead of one by one"). I first read "take it out" as no picker at all: wrong. What the owner wants: `DetPicker` starts from the
  roster's own `detachments` (nothing stored in `Prefs.dets` = the roster's), any number can be ticked within the Detachment Points
  of the battle size (as the army builder does: a pick that does not fit switches to that one alone), "Back to the roster's
  detachments" resets, and the rule text of each chosen one is under it. Units are ticked (a ChoiceRow box; the copies stepper shows
  only when ticked); the picks are kept per roster (`Prefs.picks[armyId][uid]`) and the roster names in the result are made unique with
  `tagOf` (two rosters may share a name: the points tell them apart). Auras that need a unit near (Sekhetar Cohort: a THOUSAND SONS
  PSYKER within 12" gives the Robots +1 WS) work, because the units of one roster stand on the same arc a few inches apart: a Psyker
  picked with `support` (does not attack) lifted four Robots from 33% to 45% in charge mode, also with two detachments at once
  (test). That is why no manual "+1 / -1 / re-roll" buff list was built: it would be a second rules system next to the real one.
  Fourth and fifth messages: "take the + - out, choose the units that shoot round by round" (I built battle rounds: `LabGroup.round`,
  chips, damage after each round) and then "no rounds; choose the attackers first, then the target". Rounds were removed again
  (git history has them: eb669d9 and its revert). The page has no counts: a unit is ticked (`Prefs.picks[armyId][uid] = true`, the
  engine still takes `copies`, the page sends 1; old saved counts are ticked by `loadPrefs`), and Attackers come before Target. The
  owner only ever sees `main` (the site deploys from it): a tick list built on a branch looked to them as if it was not there, so
  say plainly when a change is not merged yet.
  Traps: the oval pictures were the result rows (`.lab-row span { flex: 1 }` also hit the portrait `<span>`: select
  `:not(.portrait)`); an attacker off the middle of the arc had only a corner model in range because its grid was not turned:
  `faceTarget` turns each formation to face the target. When the distance equals a weapon's range only the front rank reaches, so a
  result at exactly that distance is a knife edge. Not done (owner's "model" may have meant this): choosing which MODELS of a unit
  attack (`buildShootPools` takes `models`); only whole units and their weapons are chosen.
  Sixth round (owner: "the wargear cannot be edited: use the roster's, and TICK the weapons that fire"; then "the army rules must work,
  e.g. Thousand Sons casting, selectable" and "for every army"): the size / wargear editor is gone (`Edit` is only `enhancement` +
  `enhancementPts`, old saved edits are filtered in `loadPrefs`; I kept the Enhancement cards on purpose: it is not wargear). Army
  rules: before this the lab ran NO army rule that needs a Command-phase decision (Oath of Moment target, WAAAGH!, doctrines, Orders:
  the old "Marines beat the formula" test passed by chance). `armyRules` in `damageLab.ts` runs `botCommandChoices` (extracted from
  `botCommand`: everything the bot decides in its Command phase, without ending it) once on the base table of each roster, for the
  attackers (player 0) and the target (player 1, so a WAAAGH! target saves on 5+); `LabRules.picks` goes through `pickDetChoice`
  first (a pick that cannot be made is left to the bot), `LabRules.off` skips it. Thousand Sons Rituals are cast per trial in
  `castRituals` (`attemptRitual` with the picked ids, each by the first caster in reach, a failed one by the next; or `botRituals` when
  nothing is picked) and credited to the caster as "Doombolt (Ritual)" so the per-attacker sums stay whole. `LabBase.groups[].rules`
  tells the page what is offered (`detChoices`, the enemy Rituals) and what the bot decided, `ArmyRules` draws it. Checked on every
  faction (24 played 40 trials without a crash; effects seen for AM Orders, AdM Doctrina, DG Plague, TYR Shadow in the Warp, ORK
  WAAAGH!, TS Rituals: Doombolt +6 pts of the target's wounds). Limits: army rules are decided once per test (dice-dependent
  Command-phase results are not re-rolled per trial); only Rituals are rolled per trial; a roster used as both attacker and target
  shares one set of picks. When a `Prefs` field is added, add it to the `key` of the effect or the result will not refresh.
  Seventh round (owner: remove "Tick every unit", "Clear this army" and the word "ticked"; no Channel the Warp, "full / not full" instead;
  abilities must be pressable; no Charge / Several armies / No Command points notes; the result is a summary of the ATTACKERS only, no
  target block, "if I want the other side I swap it myself"; the percent that pops up when a box is ticked makes the button jump and
  nobody knows which percent it is): the Rituals picked now use `manifestRitual` (always manifests, no dice, no Perils): Not full = the
  normal effect (`wc`), Full = the stronger one (`strong`, the 10+ / 11+ / 12+ line); this is my reading of "full": confirm with the
  owner. (6 Dec 2026, owner: "what is not ticked still counts, a bug": a Ritual or ability that is not ticked is no longer cast or pressed by the bot; `castRituals` casts only the ticked ones, attackers are selected with `unitSelected`, not `autoSelectToShoot`.) Abilities: `pressableActs` (the buttons of a unit whatever the phase, moves left out) fills
  `LabAttacker.acts`; `LabFire.use` holds the keys ticked; `pressAbilities` plays them with `useAct` before the roster attacks (fight-timed
  ones in the Fight pass), a boost on a supporting unit too. An unticked ability is not used (it was, through `autoSelectToShoot`, until the owner called it a bug on 6 Dec 2026). Eighth round (owner, 4 Dec): rosters got emblems, options are chips, no "In the attack" box, no "More trials", no "Bot picks" chip (tap a chosen option again to go back to the bot's pick; unticking the last Ritual does too), the result shows each attacker and weapon as its share of the total damage (`of the damage`), and the target unit is never an attacker (a unit ticked before it became the target hit itself: filtered in `entries`). Trap for Playwright fixtures: datasheet names use a curly apostrophe (C’tan). Ninth round (owner, 5 Dec, "everything inside the phone screen, no scrolling"): units are sideways strips of tiles (`UnitTile`), the swap icon sits in the Target label, Detachments and Army rules are one `Rules` sheet, options are chips, and the result box takes what is left and scrolls inside itself (checked: `main` scrollHeight 607 = clientHeight 607 at 390x664 with 2 rosters). Each attacker row shows its % of the target's wounds (these add up to the header) and, under it, its share of the attackers' damage. A listed ability must hold its conditions on the table (`abilitiesOf`, fight-time ones excepted). Tenth round (owner, 5 Dec, "the UI is very bad", screenshot of a Chaos Space Marines target showing no units and "Loading..." for ever): that roster had no units; rosters with no units are not offered now, and the empty result says what is missing (`lab-empty`). Units are a two-column grid of rows with full names, at most two rows each side (scrolls inside), and Swap is an icon chip after Rules (it overlapped the dashed border). The bar chart of the result was removed (owner: "not needed"); the "Most often x% to y%" line stays. Rosters are one button each side (`ArmyPick`): it opens a sheet listing every roster with its emblem, because a row of buttons overflows with many rosters (owner). The sheet lists them as full-width boxes (`lab-armylist`: emblem, name, faction, units, points); it was half width on the owner's phone because the old `.lab-armies:has(button:nth-child(3))` rule (160px buttons) still matched with three rosters: test pickers with three or more rosters. Trap: the mobile block (`styles/mobile.css`) forces every button to `min-height: 44px !important`; a compact control needs its own `!important` rule inside `@media (max-width: 999px)` (the Damage Lab links and segments are 32-36px). A swap icon button (aria-label "Swap sides") makes the first ticked attacker the target and the old target the only attacker (`swap` in DamageLab.tsx; the lab still only has attackers hit the target). Ability audit (30 trials, 274 pressable abilities, one unit at 6"): 100 raise the damage, the rest need a context the audit lacks (readied focus, a weapon or enemy keyword, engagement) and say "Conditions not met"; no crash. Eleventh round (owner, 6 Dec, "make it like the mockup, the old one is not on theme"): the page follows p1-lab / a-lab: the root is `app tt2 tt lab` (the Tabletop `.tt` look), Attackers are one rounded group of `ChoiceRow`s (tick on the left, portrait, name, models and the weapons that fire, the wargear button as `extra`; the list scrolls inside after three rows on a phone), the roster of each side is a link in the section head (`ArmyPick` as `.lab-armylink`, `Group.right` takes a node), the Target is one row with a chevron that opens a `Target unit` sheet, How keeps the segments and `chip-pick` options (Rules, swap), and the Result is a card (big %, "of the target's wounds", models killed and the 8-in-10 range, then each attacker and weapon). Trap: `.tt2` is `position: fixed`, so its sheets (z 40) sat under the tab bar (z 30) of a tabbed screen; `.tt2:has(.tt2-sheet-back)` lifts it.
  Same round, next message ("leave out what is not needed, like Combat Doctrines: only abilities that add damage or help"): `helps`
  (effects: offence keys, `incoming` marks, abilities other than [ASSAULT]; for the target `defend`) decides which "pick one" rules the page
  offers (`LabRuleInfo.choices`), and `actHelps` (buffs / marks on the attacks, mortal wounds, extra shooting) decides which abilities are
  listed (`LabAttacker.acts`); both are in `damageLab.ts`. The "Decided for the test" line was dropped from the page (`LabRuleInfo.log` stays
  for tests). A rule that is hidden still runs (the bot picks). If an ability or rule that should show is missing, add its effect key to
  `OFFENCE` / `DAMAGE_ACTIONS` rather than listing everything again.
  Stratagems one by one (owner, 8 Dec 2026): `LabAttacker.stratagems` (from `attackStratagems`, the bot's own usable list, points lent for the listing since the table starts with 0 CP) are ticked in `LabFire.use` as `st|<id>|<choice>`; `pressStratagems` plays them with `applyDetachmentStratagem` before the unit attacks (shoot and fight) and replaces the bot's pick for that unit. Checked: Tacticus Attack Force Relentless Assault option 1 took Intercessors vs Rubrics from 42% to 52%; Gladius Storm of Devastation shows no change (it only helps with a doctrine). Listed stratagems are the ones the bot flags `bot: attack`: one that is not flagged cannot be ticked.
  UX trap: `ChoiceRow`'s `extra` slot only drew the percent when a weapon was on, so the row's box moved; the slot is now always there
  (`.lab-wpct`, 64px wide, "-" when off) with a "% of target's wounds" column head, and the bar number says "of the wounds".
- Tabletop companion (rewritten 1 Dec 2026, owner: the old one "looked too AI", scoring unchecked, lost on exit): a flat list-row
  design (`.tt2-*`), setup in five pages, one page per turn. VP are entries of one ledger (`tabletop/model.ts`, `tally`), never a
  typed total: the limits are the Mission Deck's (`MISSIONS.vpCaps`: 45/45, 15 a round each, 20 per Fixed card, a card's own
  "up to 5VP" per scoring) and an entry can be removed. Primary rows are read from `data/missions.json` (the same rows the
  engine scores); Secondary options are `SECONDARY_SCORING`, checked against the card text and the engine data by
  `model.test.ts`. The old hand-written presets were wrong (Bring it Down "W10-14 +2 / W15-19 +3", Assassination +4: the card
  prints 4 Fixed / 5 Tactical, 3 + 1 per character). Saved in `w40k11-tabletop` after every change; Home shows "CONTINUE".
- The board is not the layout picture (owner, 2 Dec 2026, "the game does not match the picture"): the picture (`LayoutPreview`) draws the
  traced walls, `buildTerrain` cleans them (double faces merged, small solid blocks boxed, a tangle of stubs closed into an L, stubs
  that cut a neighbour dropped). Measured over 666 plates: 394 equal, 178 boxes (owner decision), 90 merged faces, 4 extended. A
  doorway gap (ends 0.35" apart) was read as a tangle and the ruin became one long L; ends within a wall's width are now a corner
  (`JOIN`, only when the walls neither cross nor run side by side). To compare picture and board, build both and compare per plate.
  A mockup of the board draws `buildTerrain` too: one drawn from raw `layouts.json` showed a stepped ruin as loose walls and
  the owner asked for "a square box" (5 Dec 2026), which the game already draws.
- Tabletop > Inspect Layout copies the gdmissions.app layout card (the layouts there are PNG images, our `data/layouts.json`
  was traced from them). Its "x + y" plate labels are our own: nearest long edge + nearest short edge to each terrain
  area's bounding box, checked against one label only ("14 + 6"); deployment depths come from `zones` (`zoneDepthAt`).
  Do not copy the site's images into the repo.
- The army-buff cards are HTML in a `foreignObject` (`Board.tsx`, `.table-cards`). Two traps, both seen:
  a CSS `transform` scaling that HTML clips the cards wrongly (confirmed in Chromium; scale on the SVG side with
  `<g transform>`), and with nothing painted under the cards Chrome left their old positions on screen while the map
  panned (the owner's screenshots: slivers of the card's coloured left border and the header line, only beside the
  board, never on it, because the board's own picture moves with the camera and gets repainted). A strip of the board
  colour under each card column fixes the second (November 2026, fix inferred from the screenshots; headless
  Chromium repaints everything and cannot show it).
- The army-buff cards are not drawn on phones (`isMobileScreen` in `GameScreen.tsx`): iOS Safari draws HTML in an SVG
  as empty boxes. A phone screenshot cannot show a bug in them; use a desktop viewport (1366 x 768).
- Paint bugs (ghosts, trails) often do not show in headless Chromium, which repaints everything. Check the layout
  there, then look for the cause in the code (transforms, filters, `will-change` inside SVG) rather than waiting for a
  screenshot to show it.
- Getting to a battle screen quickly: in a Playwright page on the dev server, write armies from
  `await import('/src/ui/presets.ts')` into `localStorage['w40k11-armies']`, start a **Bot vs Bot** battle and press
  Fast. Editing the save during deployment can leave the battle stuck.
- A hook after an early return (`if (done) return null;` above a `useState`) crashed the battle screen with React
  error #300 the moment the condition changed (`DiceTray.tsx`, when an attack finished). Put every early return
  below the last hook; `src/ui/hooksOrder.test.ts` checks every component in `src/ui`.
- A component file nothing imports can sit for weeks (`UnitActionBar.tsx`, with its CSS): before styling a screen,
  check the component is actually rendered (`grep -rn "<Name" src/ui`).
- The Command sheet hid the Battle-shock tests below the detachment card, behind a disabled "Roll the tests first"
  button (6 Dec 2026, found by looking at the sheet as a player): tests still to roll now come first and the big
  button rolls them all (`commandPanel.tsx`; Insane Bravery stays a button per row). Look at each sheet at 390 px
  as a player would: is the next thing to press on screen without scrolling?
- A scrolling list built as `display: flex; flex-direction: column; max-height: ...` squeezes its rows instead of
  scrolling (children shrink by default): the Damage Lab unit rows overlapped their text with four or more units. Give
  the rows `flex: none` (`.lab-units > *`).
- Off-board tiles (owner, 18 Dec 2026, "if you want them the same, say so"): the Movement "Reserves & Embarked Units" tile and the redeploy strip show what the Reserves declaration rows show (leader and bodyguard faces via `BodyguardFace` in `battle/shared.tsx`, bold name, bodyguard name, Enhancement as the amber box); `sub.weapons` shows only on the picked tile (owner, same day: "tap first, then the weapons show"), the Reserves declaration rows never show it. `.pill-face` is a fixed 26 px grid in mobile.css: a second face needs `width: auto` or it paints over the name. Checked with an attached unit forced to `status: 'reserves'` in the saved state (the presets have no attached unit in Reserves).
- Inspect layout (owner, 18 Dec 2026, "not centred, and let me pinch and move it"): the sheet body is a flex column, so a fixed-width `<svg>` sat at the left; `ZoomBox` wraps it (`margin: 0 auto`, `touch-action: none`, transform set on the DOM during a gesture, clamped to the box, double-tap in and out, wheel on desktop). Reuse it for any other picture that needs zoom before writing a second pan/zoom (the battle `Board` has its own view-box version). Checked with CDP touch events in Chromium (pinch x3.67, drag, double-tap in and out, centred 41 px each side); not on a real iPhone. A touch on the box never scrolls the sheet (`touch-action: none`): scroll from the checkbox or title.
- Wide screens (owner, 18 Dec 2026): no sidebar; `.tabbar` is the same floating bar, `left/right: max(16px, calc(50% - 280px))` from 700 px. The Damage Lab is a two column grid from 900 px (`.lab-result-col` = the Result group, `Group` takes `className`; `.tt2` is `width: min(100%, 720px)` in tabletop.css, so the lab widens it with `.app.tt2.lab`). The mark rules (Oath of Moment, Focus of Hatred, Vendetta) are no `detChoices`, so the lab listed nothing for them: `LabRuleInfo.mark` shows them. A "rule does not work" report in the lab can mean "I cannot see it": run `labBase` and read `effectsFor` before assuming the engine.
- Page height (owner screenshot, 18 Dec 2026, Safari with the bars folded away): `100dvh` stayed short of the visible height, so the floating tab bar sat about 50 px above the bottom. `html/body/#root/.app-frame` use `var(--app-h, 100dvh)`, `viewport.js` sets `--app-h` from `window.innerHeight` on load, resize, orientation and pageshow. Fix inferred from the picture, owner to confirm; emulators cannot fold the bars.
- Damage Lab "cannot pick many squads" (owner, 18 Dec 2026): ticking up to 28 rows of one roster worked; the real gap was the Attackers summary, which listed only the roster on view (`pickedRoots` of `aArmy`), so a pick made in another roster looked lost. It now lists `allPicked` over every roster. When a report cannot be reproduced, look for what the screen hides before looking for what the code blocks.
- WebKit (the Safari engine) runs here after `node /opt/node-tools/node_modules/playwright/cli.js install-deps webkit` (apt, one minute): `webkit.launch()` with `devices['iPhone 13']` gives layout checks. It has no touch gestures or mouse wheel (mobile WebKit), so scrolling and pinching are checked in Chromium with CDP `Input.dispatchTouchEvent`. Landscape iPhone is `devices['iPhone 13 landscape']`; a swipe must start above the floating tab bar.
- Owner, 7 Dec 2026, on a real iPhone: "every army is the same colour" (the Select Faction sheet) and "bot vs bot has
  no button to leave". The E1 emblem circle reads `--accent`, and only rows that set it (Home army rows,
  `ArmyEmblem`) were coloured: everywhere else it was the theme blue. `Emblem` now sets its own `--accent` from
  `armyColor`. The battle menu's "Exit to home" sat below the fold (half under Safari's bar): it is sticky at the
  sheet's bottom, and the bot-vs-bot bar has its own close button (`.spec-exit`). Check: `$$eval` the computed colour
  of every emblem in a list (23 factions, 23 colours), and the exit button's rect against `innerHeight`.
  Same day, more from the iPhone: the army builder's list popups (Add Squad / Leader, Embark) were positioned
  popovers that spilled off a phone; they are bottom sheets now (`.ab-pop-sheet`). Unit size (`pop.mode === 'size'`
  and `sizePickerMenu`) I made a sheet too, and the owner wanted it back as the box by the button: it stays a box,
  300-320 px wide so "N pts over" and the + fit (measure each button's scrollWidth - clientWidth = 0). `.army-main:hover` stuck on touch after a tap: wrap hover styles in `@media (hover: hover)`. The "..." icon
  was a rotated vertical icon and sat off-centre: use `moreH`. The Damaged band printed "1-1-9" because the data
  `w` is already a range: prefix "1-" only when it is a bare number. Check the sheets by their rect (0 px spilled).
  "Reconnaissance" spilled out of the Force Disposition `.seg`: `mobile.css` forces `min-width: 44px !important` on
  every `.seg button`, which beats `min-width: min-content`; the fix needs its own `!important`. Measure each button's
  scrollWidth - clientWidth at 390, 360 and 320 px with the three choices (presets have two: set three detachments).
  Motion (end of skins.css, owner wants it "smooth like an iPhone"): entrance animations use fill mode `backwards`,
  never `both`. A page fade held with `both` kept a stacking context on `.tt2-main`, and the Tabletop sheet inside it
  went under `.tt2-nav`: the Discard row could not be tapped (`elementFromPoint` at the row gave `tt2-nav`). The
  Tabletop / Lab `Sheet` (`rows.tsx`) is now portaled into `.app.tt2`, outside the scroller, so nothing inside the
  page can trap it (likely the owner's "Discard does nothing" on iPhone; inferred, owner to confirm). After a CSS
  change to a page, check a sheet row with `elementFromPoint`, not only a screenshot.
- Feature audit after a redesign (6 Dec 2026, owner: "is any old feature missing a button?"): extract the old
  `src/ui` with `git archive <merge-base> src/ui` into the scratchpad (never under `src/`: tsc and vitest pick it up),
  list every `aria-label` and button text there, and grep each in the new `src/ui`. Of 59 hits only "Show every tip
  again" was really gone (back in Settings); the rest were renamed. Then play the end for real: `src/zz/late.test.ts`
  plays a bot game to round 5 shooting and saves it, `end2.cjs` finishes it on the preview and walks end screen,
  Replay, History and a replay from History. It found `BattleRecord.turn` filled with player turns (History said
  "9 rounds") and a History emblem looked up by faction name while the simulator stores the id.
- The Fight phase is the one phase where the player who is not active acts (they fight back). A guard like
  `selUnit.owner !== s.active` (the quick actions in `GameScreen.tsx`) hid the Fight button from the defender; check
  `fightCandidates(s).player` there instead.
- The live map (`MapCam.tsx`) went through three designs in one week (cover >55%, follow the action, then this one);
  the owner's current wish: a picked unit is shown zoomed whenever a sheet is up; nothing picked, the whole board
  while the sheet hides most of it; no caption, never over the dice tray, no panning or pinching inside it (dragging
  moves the window). Ask before changing it again.
- The board's zoom-out must never lock panning: when the view outgrew the table I pinned the table in place and the
  owner could not drag it any more. The clamp in `Board.tsx` lets the view hang half off the table at every zoom.
- `ModelToken` in `Board.tsx` has a hand-written memo comparator: a new field that changes how a model is drawn
  (its facing `rot` was missing, so turning a vehicle in place showed nothing until it moved) must be added there.
- A terrain shape that looks wrong on the board ("the green L should be a box") is usually made in `buildTerrain`
  (`src/engine/game.ts`), not drawn wrong in `Board.tsx`: the layouts are traced outlines, and the clean-up passes
  there turn them into walls. The small solid blocks (4 per layout: plain on the strip plates, stepped or
  cross-shaped on the small plates) were traced as outlines and the stub pass made them Ls; the owner wants boxes, so
  `outlineBox` keeps each as the piece's `box` (November 2026). The two halves of a layout are traced apart, so
  mirrored boxes came out of different sizes ("why are the boxes not equal"); buildTerrain now gives each pair the
  bigger one (if it fits on the other plate) and adds a box whose mirror was lost in a tangle of walls. A box changes play: `autoApproach` had to learn to
  keep models off it (pile-in failed whole otherwise), and random test setups can land on one (skip those).
- Fight phase (`fightPanel` in `GameScreen.tsx`): the Overrun pile-in mode existed but nothing ever opened it (only
  Skip showed), and a Consolidate was offered in the middle of the fights while the Consolidate step ran by itself.
  Now: Overrun button for an unengaged unit with an enemy within 5", `dropStranded` (engine) finishes those with none,
  and the Consolidate step lists the player's units. Before adding a fight-phase choice, check the step it belongs to.
- A manual stratagem panel could remain visible after use (`Crushing Impact` after a charge in `GameScreen.tsx`): the continue button dismissed it, but the use button did not. Make both branches dismiss the same prompt, and keep the game action independent of using the stratagem.
- Consolidation belongs to the unit that just fought, before the next fight activation. Keep a pending unit in `FightState`; a phase-end-only consolidation delays the choice and can miss the intended timing.
- Pile-in and Consolidation of a person are chosen in `fightPanel` (unit pills, "Pile in all (auto)", Done); the shared delayed movement effect in `GameScreen.tsx` moves neither for a person (owner, 19 Nov 2026). Also check `autoDue` in `src/ai/autoPlay.ts`: the Fight substep must respect `decides`, or it sends human Consolidations to the bot despite the manual panel. Bot Consolidation remains automatic in `fightPanel`.
- Replay snapshots only animate unit moves whose owner is in `Board.animateMoves`; `GameScreen` must include both players in replay mode or one side will appear to teleport.
- Tapping to place a unit froze for 1-2 s with a 30-model squad near enemies: `nudgePlacement` (`game.ts`) ran a full `validatePlacement` (cost grows with the squad) for every trial spot of every misplaced model. It now checks the one model first (`only` argument) and has a try budget that shrinks with squad size. Measure placement with a 30-model unit, not a 10-model one.
- Editing a TSX file from a bash `node -e "..."` with template literals inside double quotes loses the backticks (the shell runs them); make such edits with the Edit tool.
- Owner decision (19 Nov 2026): a person is never re-rolled for or charged CP without asking; the game re-rolls only for bots and automatic rules (`wantsCR` in `state.ts` is false for a person). Pile-in is a step the player does by hand in the Fight phase (`fightPanel`), not an automatic move; disembark has "< Around >" to turn the unit round the transport and a ring showing where it may stand.
- A result shown before the dice land spoils the roll (owner, 20 Nov 2026: the Rituals panel showed the numbers while the dice still tumbled). A panel that shows a roll waits on `rolling` (RollOverlay's `onBusy`) and the outcome is the overlay's last card, not a `flash`. A bot attack where nothing wounded skips the player's save taps (`nothingToSave` in `DiceTray.tsx`).
- Testing a battle screen quickly: in the browser, build the game with `createGame` and `botAct` from `/src/...` imports, stop where you want (e.g. the human's Shooting phase), write it to `localStorage['w40k11-save']` and press Continue. A hidden browser pane slows timers to about one a minute, so the bot looks stuck there; it is not.
- Wall pairs of the 45 layouts must be mirror images (`symmetrizeWalls` in `game.ts`, `layoutSymmetry.test.ts`): traced pictures left some walls unequal or without a mirror. A casualty is chosen by `pickCasualty`: wounded model first, then keep coherency, keep models on an objective, the weakest weapons go before the strong ones.
- Editing with Python: in a normal string `` is a backspace character (it silently broke a regex twice); use raw strings or the Edit tool for regular expressions.
- Undo (`undoTarget` in `store.ts`, owner 20 Nov 2026: undo after a roll or in a bot turn went nowhere): the history knows which steps the game took by itself (`act(fn, true)`: bot steps, automatic rolls, pile-in and consolidate of a bot). Undo takes back the player's last action and those after it; an attack in the middle of its dice goes back to before the shot. A new effect that calls `act` on its own must pass `true`.
- Phone check without building an army by hand (21 Nov 2026): in the dev page, `await import('/src/engine/game.ts')`, `createGame` with `PRESETS` from `/src/ui/presets.ts` and the factions from `/data/factions/<ID>.json`, set the situation, `s.version = 3`, write it to localStorage `w40k11-save`, reload and press Continue. Lists named "(Quick)" are hidden from the army library, so writing PRESETS to `w40k11-armies` does not work. Look for text running off the 375 px screen with a script comparing each element's right edge to `clientWidth`; buttons wrap their label (`.btn` has `max-width: 100%`).
- Disembark placement (owner, 21 Nov 2026: slow, could not turn round the transport near walls): the legal spots are worked out once per transport and turn (`disembarkSpots`: plain packings in 16 directions, the slow packing round walls only where those failed and while fewer than 6 were found, sorted round the hull) and cached in the screen (`disembarkChoices`); Around only steps through them and a tap picks the legal spot nearest it. `canSetUpUnengaged` is cached per state, turn and nearby positions, because `validateDisembark` asks it for every spot tried.
- Owner tools are not for visitors (28 Nov 2026, the page is public on GitHub): photo publish and ZIP export show only where the owner opened the page once with `?admin` (`IS_ADMIN` in `portraits.ts`, `?admin=off` hides them). The GitHub token is typed by the owner and kept in localStorage; the real protection is that only the owner's token can write the repo. Never put a token or a write endpoint in the build.
- Speed of the objective check (owner, 19 Dec 2026: "make it perform well"): `updateControl(s, true)` runs after every battle action and `Board` asked every objective's level again to draw. It cost 7.7 to 15.7 ms on a played 2000-point board (30 to 32 units): every objective asked for every unit's touched objectives again, and `circleTouchesPoly` builds the edge list of the area for each model. `objectiveTable` (`missions.ts`) now looks at each model once and gives the assignments and the levels together (0.5 and 0.7 ms); a model clear of an area's bounding box is skipped. Measure by playing a bot game to round 2 inside a vitest in `src/zz/` and `fs.appendFileSync` the timings (the reporter hid `console.log`); do not edit `src/` while the 3 to 4 minute run goes.
- An objective looked unheld while units stood on it: `o.controller` was set only at the end of each phase. The store now calls `updateControl(s, true)` after every action in a battle phase (live: a secured flag is kept until the phase ends). Bots do not go through the store.
- A model-picture grid with no CSS filled the datasheet (`.model-pics` had no rule): look for a class used in TSX with no rule in `src/ui/styles/` when something looks huge.
- Weapon cards (29 Nov 2026, owner: an Enhancement's +1 Damage was not shown, and the Fight panel had no weapon list): `WeaponFireModePanel` draws one card per weapon in both Shooting and Fight (`plain` = single-profile weapons, `multi` = a profile to pick). A stat the rules changed (S, AP, D, from the pool the engine built for the picked target, else the first target in reach: `effectiveStats`) shows in green (better) or red (worse) with the printed value struck through. Shown only for the profile in use; A and BS/WS are not compared because they depend on range and cover. Checked on a 390 px sample page, not in a live battle (the effect-to-pool path is the engine's `pool.damage`, unchanged).
- Ability re-rolls (owner, 29 Nov 2026: "outside Fast mode I choose whether to re-roll, with a skip for each, not skip-all"): the engine had `s.pickRerolls` (pick which dice) but nothing in the screen set it, so a person's "you can re-roll the Hit roll" was always made at once. `GameScreen` now sets `pickRerolls = !fastShooting` (effect and `setFastShooting`); `offerReroll` waits only for a person (`playsItself` re-rolls at once), the tray shows "Re-roll N selected" and "Keep dice (skip re-roll)" (`declineReroll`). Command Re-roll buttons were already optional. Not checked in a live battle on a phone (unit test only).
- Model pictures list (owner, 29 Nov 2026: "cannot see the weapons, it makes no sense"): each tile was 64 px wide with the label cut at two lines in 10 px type, so only "Death Korps Trooper ·" showed and the weapons that tell the loadouts apart were hidden. Now a 132 px grid tile: the name, then each weapon of the loadout on its own line (`ModelPictures` in `Sheet.tsx` splits the label made by `pictureVariants`). Checked on a 390 px sample page (2 columns). It exists only in admin mode (`?admin`).
- "Publish photos to the site" said "Failed to fetch" (owner, 29 Nov 2026): not the token (a wrong token answers 401). The built page carries a Content Security Policy (`csp()` in `vite.config.ts`) whose `connect-src` allowed only the site itself, so the browser blocked the call to `api.github.com` before it left. Added that one host. Any new feature that calls another host needs it in `csp()`; the dev server has no CSP, so it works there and fails only on the published site. Check the built `dist/index.html`.
- The Detachment tab showed the army's error messages as columns inside its header card (owner screenshot, 29 Nov 2026: four empty Inquisitorial Chimeras, "No Detachment selected" squeezed beside them, the gear icon on top of the text). Cause: the error list used the message text as its React `key`, and four Chimeras give the same message four times; with duplicate keys React leaves stale rows behind when the tab changes and they land in the next tab's container. Make keys unique (`${i}:${text}`) wherever messages can repeat. Found by reproducing with Playwright at 1366 px (4 identical units, switch to the tab) and listing the children of `.dt-top`.
- Per-loadout model photos (owner, 29 Nov 2026: "does the game use the photos I set per model, or the old ones?"): the board token used the loadout photo (`getModelPortrait`), but the dice tray, the attack report and the unit pill looked up only the model's name or the unit, so they showed the old picture. `modelPortraitKeyFor(model)` (portraits.ts) now gives the best photo key (loadout, loadout without the plain close combat weapon, defining weapon, model name, unit) and every view asks it; `getModelPortrait` is built on it. The datasheet header (`Sheet.tsx`) still passes the exact loadout key, because in admin mode that key is the slot a tapped photo is saved to. Checked with a real game's models against `public/images/manifest.json` (a 10-model Inquisitorial Agents unit and its Gun Servitor each got their own uploaded photo); a published photo can still look old for a few minutes after a deploy (the manifest is cached by the browser).
- Terrain must mirror (owner, 29 Nov 2026, said several times: "terrain is a mess", then "it must mirror"): the layouts are point-symmetric about the table centre, but the plates were traced half at a time and a pair differed by 15% of its area on average (up to 53%), which looks careless on the board; only walls and boxes were mirrored at load time (`symmetrizeWalls`, the box pass in `buildTerrain`). Fixed in the data: `node scripts/symmetrize-layouts.mjs` rewrites each pair (outline, walls, obstacles) as the reflection of the bigger trace; run it after a re-trace. Measure before touching shapes: rasterise a plate and its rotated pair and count the differing area. The picture of the board (Playwright on a `Board` sample page, see Verify) is the check.
- A "just after an enemy unit has selected its targets" stratagem (Psychic Dominion) was asked only after the damage (owner screenshot, 29 Nov 2026: "(Destroyed)" on the button): the engine opens the `stratReaction` window at `startAttack` (checked: Eradicators select Magnus, the window is open before any dice), but the screen went on without waiting: Fast mode (`GameScreen`, the effect that resolves an attack at once) and the tray's bot-dice timer (`DiceTray`, 1.8 s) both ignored an open `stratReaction` window. Both now wait for the answer. Any new auto-advance on an attack must check `s.window?.kind === 'stratReaction'`. The long target / enemy line on `.strat-cta-secondary` used a nowrap flex row that cut both ends; it wraps now. Not checked in a live game against a bot (the engine part by a test script, the screen part by reading the code and a button sample).
- Pictures on unit choices (owner, 29 Nov 2026: "this panel, or anything like it, should show the unit's picture"): the Mission Actions list (Plunder: <unit> -> this terrain area) and its confirm row now show the unit's face (`Portrait` with `unitPortraitDatasheet`). Other lists that name units in text only should get the same; check before adding a new unit list. Checked on a phone-size screenshot of a real game state (a Chaos army, Plunder card, written to the save).
- Export ZIP removed (owner, 29 Nov 2026: Publish photos to the site replaces it, "no need to press export"): the two Export ZIP buttons in the army builder (admin only), `exportPortraitsZip`, `download`, `makeZip` and the zip test are gone (git history has them). The owner's photo tool is now: tick Photo editing, set photos, `Publish photos to the site` in Home > Photos. `markPortraitsExported` stays: Publish calls it to clear the changed-photo count.

- New skins (iPhone / Android, `src/ui/styles/skins.css`, owner redesign Dec 2026): the file is imported last and overrides tokens. Traps seen: (1) an absolutely positioned `.game-top` with a z-index makes a stacking context that traps
  its fixed children under the drawer; give the pill its own z-index instead. (2) A text-transform reset lost to `.field > span:first-child`: use
  `:root[data-skin][data-skin] *`. (3) `.row.card` is forced to `flex-direction: column` on phones: a row that must stay a row needs `!important`. (4) cssAudit counts
  `!important` outside skins.css and inline `style={{` in src/ui/*.tsx: a new component must set styles through a ref or a class. (5) To reach a sheet in the harness,
  write a save with the engine in the page (`createGame`, bot to the phase, then set the state you need: `startAttack`, `s.shockTests`, dead models) and press Continue;
  the vite server dies between calls, start it with `nohup` and a `sleep 7`; `pgrep -f "vitest run"` also matches its own wait loop, poll the log file instead.
- Splitting `GameScreen.tsx` (6 Dec 2026): done by script, not by hand (`src/zz/split1.py`, `split2.py`, `prune.py` are scratch, gone): the component body became the hook `useBattle` (its closure names are the returned object), each sheet function moved to `battle/panels/` as `xPanel(g: Battle)` with `const { ... } = g;` on top and its calls to other sheets rewritten to `yPanel(g)`. TypeScript 7 has no JS API, so unused names were pruned from `tsc` TS6133 output, not an AST. Trap: a prune regex without `(?![\w])` turned `pickedAct` into `Act`. Proof that nothing moved: the screenshots of five phases (command, target list, move, dice) were byte-identical before and after; a charge screenshot differs between two runs of the same code because the dice roll. Do the same for any later split.
- Tabletop turns (owner, 7 Dec 2026): `Match.turn` is the player's turn inside a round (0 = the one who goes first);
  Next / Back and the player tabs both move it (`nextStep`, `prevStep`, `showPlayer`), the round changes only after turn 1.
  Going back to a setup page and forward again must not call `startBattle` (it deals again and empties the scores):
  use `isStarted`.
- A page's own colour is cheapest by overriding tokens on its root (`--line`, `--thumb` on `.ab`), not by restyling each
  card. The Lab "tap does nothing" report was not reproduced (every tap changed something, 0 page errors); collapsed
  `<details>` rows that showed nothing were the likeliest cause, so the Rules sheet opens everything now.
- Battle HUD and tool row missing on the owner's iPhone (a fixed bar was never drawn, cause not found): both are in normal flow now (`.game-top`, `.st-row`), not `position: fixed`. iOS `:active` only fires with a `touchstart` listener on the document (`main.tsx`). The Rituals sheet is one page per step (caster, Ritual, target) with Back. Unit tiles (`.unit-pill`) need the name in `.pill-name` so long names and tags clip and centre.
- A stray `}` in skins.css (left by a scripted slice that stopped at the old rule's closing brace) passed `cssAudit` and the UI tests but broke the whole page in Vite ("Unexpected }"). After any scripted CSS edit load the page once (`npx vite build` or a screenshot), and count braces.
- Army builder pages are two panes in `.ab-pager` (`--dx` = finger distance, panes move by CSS transform, the off page is `inert`): a swipe that moved one body and replaced it left a blank gap and, on the owner's phone, a page stuck half-way. Join pages as panes side by side, not by swapping one element.
- Restyling a card that has two homes (the reveal sheet `.sec-draw` and the Mission sheet `.sec-list` both draw `SecondaryCard`) needs both selectors; the owner saw the old parchment cards in the Mission sheet after only the reveal had changed. `grep -rn "<Component"` before saying a screen is done. Damage Lab: manual Extras are `LabInput.extras` (buffs pushed on the attackers / target), added on the owner's request although an earlier note said a manual buff list would be a second rules system.
- Damage Lab "charge only does more than shoot + charge" (owner, 9 Dec 2026): not a bug. Cleave / Blast give attacks per 5
  models in the target, and shooting first leaves fewer (20 Boyz vs Rubrics: 86.9% against 83.1%; with the guns ticked off
  both are 86.9%). Way to find such a cause: switch one part off (`fire.off`) and compare, then print the pools' `attackNote`.
  The page runs 100 trials: `LabResult.margin` (95%, about 2-3 points) is the dice luck, shown on the result.
- Army builder (owner, 9 Dec 2026): the gear opens `armySettingsPage` (a fixed `.ab-set` page, z 45, under the faction
  sheet at z 50); the Detachments sheet has only Detachments (`.dtp-group` cards; the name opens, the circle picks). The
  Armies rows swipe left to show Duplicate / Delete (`Home.tsx`; a click within 400 ms of a swipe is ignored). Check a
  swipe with CDP `Input.dispatchTouchEvent`, not a mouse drag.
- Phone zoom-out (owner, 13 Dec 2026, "zoom out, smaller text, see more"): `index.html` sets the viewport to `width=460` in portrait on screens under 460 px (no `initial-scale`: on iOS `initial-scale=1` with a wider width makes the page scroll sideways). `innerWidth` is then 461 and the page scale 0.85 (Playwright iPhone 13). A 390 px layout check now sees a 460 px layout; the 420 px media rules no longer apply on phones. Touch targets are 85% of their CSS size: the owner chose this.
- Sheets close by swiping the grab bar (`swipeClose.ts`, one listener in `App.tsx`): any `.tray` without its own `tray-swipe-zone`, `.ab-pop-sheet` and `.tt2-sheet`; it clicks the sheet's backdrop, so the backdrop's own onClick decides what closing does.
- Delete on a list row (owner, 14 Dec 2026: Battles and Tabletop Games "like the army page"): use `useSwipeRows` (`src/ui/useSwipeRows.ts`) with `.army-del` and a `.swipe-row` wrapper (Edit, swipe left, arm then delete, slide-in in skins.css); Armies, Battles and Games all use it. Damage Lab "Stand still": Heavy reads `u.maxMoved`, not `u.move`, so the lab must set both.
- A charge that cannot be made looked like a broken game (owner, 22 Dec 2026, "งง": 5" rolled, 3.7" away, "stops 0.52\" short"): the target was "in reach" by distance only, while an enemy behind it, out of reach, was within 2" of every base contact spot. `chargeBlockers` (`game.ts`) finds that case and `chargePanel` names the unit. When a move cannot succeed, say why and take the controls away; do not leave the error of the best partial move.
- Walk every phase at 390x664 with a saved bot game (`botAct` to the phase, then `bots: [1]`): found a Fight sheet with a title and no unit to press, a Done button below the fold, and a count cut to "5..". A sheet that asks for a unit lists them as `unitTile` buttons; the button that leaves a long list sits in the sheet head.
