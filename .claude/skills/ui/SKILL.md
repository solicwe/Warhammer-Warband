---
name: ui
description: Change or check Warhammer Warband's screens: home, army builder, battle setup, the battle screen and board, the tabletop companion, sheets and menus, touch controls, accessibility, saving, and how fast the page runs on a phone. Load for any request about how something looks, where a button is, a layout bug, or lag.
---

# Screens

How things look is written once, in `DESIGN.md`: read it before drawing anything. This file is about where the code is, what
the owner decided per screen, how to look at a page, and the traps.

## How it is built

| Screen | File |
|---|---|
| Which page is up | `src/ui/App.tsx` |
| Every shared part: rows, groups, buttons, chips, segments, switches, tiles, sheets, page heads | `src/ui/kit.tsx`, `UnitTile.tsx`, `styles/kit.css` |
| Armies (Home), Battles, Settings | `Home.tsx`, `BattlesScreen.tsx`, `Settings.tsx`; shared: `ArmyRow.tsx`, `Emblem.tsx`, `GameRows.tsx`, `SwipeRow.tsx` (Edit, swipe, delete), `BattleOptions.tsx` (rows of Settings and of a battle's menu); saved armies in `library.ts` |
| Army builder | `src/ui/builder/`: `ArmyBuilder.tsx` (which unit, menu or sheet is open), `Roster.tsx` (the list), `UnitPanel.tsx` (a unit opened: under its row by `Unfold`, beside the list from 740 px), `UnitMenu.tsx` (its three dots), `army.ts` and `joins.ts` (no React: the army's numbers, everything that can be done to it, who joins whom), one file per sheet |
| New battle | `BattleSetup.tsx`, `LayoutPreview.tsx`; the ready-made armies `presets.ts` (loaded only when one is used) from `data/ready-armies.json` |
| Battle | `GameScreen.tsx` (layout), `battle/useBattle.tsx` (all state and actions, one object `Battle`), `battle/dock.tsx` (the panel and its bar), `battle/panels/*.tsx` (one file per phase or question), `battle/armyRules.tsx` (what every unit of an army has now), `Hud.tsx`, `RollOverlay.tsx`, `AttackReport.tsx` |
| Board | `src/ui/board/`: `Board.tsx` (the layers), one file per layer, `facts.ts` (what a label says), hooks `useCamera`, `usePointers`, `usePlayback`, `useShade`. The look: `DESIGN.md`, The board |
| Icons | `src/ui/icons/`: `drawings.ts` (pictures), `signs.ts` (interface), `choose.ts` (which one stands for a weapon, a rule, a card); `icons.test.ts` fails on an unused drawing or an unnamed author |
| Sounds, music | `src/ui/sound/`: `player.ts`, `cues.ts` (what an event of the board sounds like), `clips/`, `CREDITS.md`; `sound.test.ts` fails on a look, style or event without a clip |
| Battle effects | `BattleFx.tsx` (load `vfx`) |
| Damage Lab | `src/ui/lab/` (`useLab.ts` what is picked and the running), trials in `src/ai/damageLab.ts` |
| Tabletop companion | `src/ui/tabletop/` (`Games.tsx` list, `Game.tsx` setup, `Rounds.tsx` turns and result, `model.ts` the ledger) |
| Rule texts, datasheet | `RuleText.tsx`, `RuleTable.tsx`, `Em.tsx`, `Sheet.tsx` |
| State and undo | `store.ts` (`useGame`: each action clones the state and applies one engine call) |
| Saves | `src/services/storage.ts` (every `localStorage` key) |
| Styles | `src/ui/styles/`, in cascade order in `index.css`: `tokens` (every colour once, as `light-dark()`), `base`, `kit`, `pages`, `builder`, `sheet`, `board`, `battle`, `rolls`, `lab`. `cssAudit.test.ts` counts raw colours, `!important`, sizes: each may only go down |

A sheet is `Sheet` from the kit: it is drawn in `.app-frame`, outside the page, and brings the backdrop, Escape, the focus trap
(`modalKeys.ts`), the finger that pulls it down (`swipeClose.ts`) and its closing motion. Never write a second one. A page opened from one of the five places is the
third argument of `tabbed` in `App.tsx`: it lies over its place as `.sub-page`, slides in, and is pulled to the right to go back.

## What the owner decided (ask before reversing)

**Everywhere.** One look, like an iPhone, one blue accent; an army's colour only on its emblem (9 Dec 2026). No emoji, no
coloured boxed badges, no square tick boxes, no cards with a tinted left edge ("looks AI-made"), no see-through glass (22 Dec).
Small, light letters, two steps under iOS sizes ("too big, it takes the space", 7 Dec; "all of the letters smaller, they are too big and thick", 27 Dec):
only the sizes and weights named in `tokens.css`; a phone upright is laid out 520 px wide, other phones and tablets at 0.89 ("zoom the whole screen out", 27 Dec; 460 before), a computer with a
mouse has smaller tokens. Standard, short words, no chatty phrases ("As the datasheet prints it"), and every page moves the same way (27 Dec). Anything that
names a unit shows its picture (29 Nov). Add nothing that was not asked, and do not restyle a control nobody asked about (13 Dec).
Pressing a picked thing again takes it off; Cancel leaves no ring behind (19 Dec). Lists: Edit or a swipe to the left shows Delete, the second tap
deletes (14 Dec). Wide screens: no sidebar, the tab bar centred at the bottom (18 Dec).

Icons, pictures and sounds are made by people, none generated (22 Dec): a collection whose maker does not say how it was made is not used.

**Home, Battles.** A game in progress is on the Battles tab only, not on Armies (7 Dec). Faction, Chapter and Detachment are separate
pieces of the army's row (5 Dec). In New battle "Your" and "Bot" only against the bot; two people or two bots are told apart by their army (7 Dec).
Owner tools (photos, Publish) show only after opening the page once with `?admin` (28 Nov).

**Army builder.** One way to make an army, the New army row (7 Dec). A new army asks for its faction first, nothing is picked before (14 Dec).
A unit opens right under its own row, the three dots are a small box at the button where one press does it and the box stays open (only Delete closes it), with a plus on what adds something; nothing leads to a page of its own; "I do not
like pressing a lot" (27 Dec). The list and the army rules are two panes a finger drags together (7 Dec). The top of the list is short, so the units start high (7 Dec); the army's
points stay in sight on every page and sheet (7 Dec), with those of allies that have their own limit under them (27 Dec). Units are added with the + of their section; no bar at the bottom. The gear opens the
army's own page (9 Dec). The size is picked where the unit is, not in a sheet of its own (7 Dec). The datasheet comes first and keeps its printed look; the
options beside or below it, no jump button (13 Dec). Over the points: a grey struck price that can still be pressed, never a red + (7 Dec).
A new unit goes beside those of its own datasheet (8 Dec). Added: the price pops, no toast, no tick (7 Dec). A row starts with the number of
models (13 Dec). A split unit is numbered 1, 2, the second without a price. The Enhancement is amber (18 Dec). The name of a Detachment opens
its rules, the circle picks it (9 Dec). The search looks through names, roles, keywords, abilities and weapons (12 Dec).

**Battle.** A person spends their own Command points: every re-roll and Stratagem is a button (19 Nov). Piling in is a step done by hand (19 Nov). A choice the rules
give a person is a button, and what was picked stays on screen (a row of the Command panel). A panel that shows a roll waits until the dice land (20 Nov).
Every list row that names a unit points at it on the map (17 Dec). The Reserves rows show picture, name, Enhancement and points, no weapons
(18 Dec). Bot against bot always has a visible way out (7 Dec). A number a rule changed is green or red on the weapon with the printed one struck
through (1 Dec). When a move cannot succeed, say why and take its button away (22 Dec). The line to a target is thin and solid, rings are thin (22 Dec).

Moving and setting up, a unit takes a shape with one press (line, block, column, tight, spread) and turns as a whole; the lit shape pressed again gives the old places
back (28 Dec). What the other side's units are given shows on the map as it happens, and stays as a sign (28 Dec).

**Board.** The map may be dragged and zoomed out anywhere (10 Dec); placing a unit does not zoom out (9 Dec). Terrain stands where the layout has
it: 16 plates a layout, each its own outline, touching but never fused, mirrored; small solid blocks are boxes, never an L.

**Damage Lab.** Attackers first, then the target; units of any number of rosters at once; the wargear of the roster, tick the weapons that fire; what is
not ticked is not used, abilities, Rituals and Stratagems too; each side has its own rules, also with one roster on both sides, and what is pressed says what it does (27 Dec); everything inside the phone's screen; the result is only about the attackers, no chart;
Swap is a small round button between the two groups; rosters without units are not offered; no counts, no rounds (4 to 18 Dec).

**Tabletop.** VP are entries of one ledger with the Mission Deck's limits, never a typed total. Its own games stay on its own page. The tabs and Next / Back
move the same thing, the turn (7 Dec). Flat rows (1 Dec).

## The battle screen

- **A panel is data.** `xPanel(g: Battle)` returns `Dock { body, float, main, back, tall }`; `dock.tsx` draws it. A panel never draws its own main
  button, close button or bar. `panel.tsx` decides which one is up. A new question: a new `xPanel` and one line in `panel.tsx`; "select one
  unit, objective or option" needs none, the engine opens a `pick` window (`askPick`, `docs/EDITING.md`) and `pickPanel.tsx` draws it.
- **Main button** (`MainAction { label, note, onClick, disabled, quiet, armed }`): the next thing to do. Disabled says why in `note`. `quiet` ends a phase
  while units can still act; `armed` is the second tap when a choice is still open.
- **Pieces**: `head`, `DieTile`, `RollSteps` in `parts.tsx`; `targetStrip`, `outcome` in `attack.tsx`; `armyAbilities`, `unitAbilities` in `abilities.tsx`;
  `g.unitHead(u, sub)` (its name opens the datasheet); `g.moveDock(u, ...)` for a step on the map.
- **What can be used now** comes from the engine: `stratagemsNow(s, p)` (with the reason when not) and `manualActs(s, p)`. A trigger missing from `PRESSED`
  (`battle/shared.tsx`) and from `ACTS_AT` (`activations.ts`) has no button at all: 24 abilities were lost that way.
- **A question** opens only when an answer can do something, for every unit it offers: find its candidates with the functions the answer will use (`CORE_ASKS`
  in `game.ts`). Fire Overwatch was asked for squads whose guns reached nobody, and only Decline was not grey.
- **Pointing**: a row with `data-spot="unitId"` rings its unit and brings it into sight (one listener in `useBattle`). The line to a target is `aims`.
- **Camera** (`board/useCamera.ts`): `frame(points, row)` brings points into what the panel leaves free, `glideTo` moves there, `goal` is where it is going (read that, not
  the current view, or two effects fight). It measures the panel when its effect runs: key the effect on something that is true only once the
  panel shows its final content.
- **Person or bot**: `playsItself(s, p)` or `isBot(s, p)`, never `onAuto`: every person is in `s.autoRules`. In the Fight phase the player who is not active acts too: ask
  `fightCandidates(s).player`.
- **Moving a unit**: `settleDraft` in `useBattle` ends every way of moving it. `wanted` is what the player asked for (stick, finger, tap), a shape may stand up to 3" aside of it; the next
  push starts from `wanted`, or the unit creeps. A shape (`engine/shapes.ts`) is a set of places round its middle: models of equal bases trade places
  (`shortestWay`), so nobody walks further than needed. Every new way of moving goes through `slide`, never through its own arithmetic.
- An effect that calls `act` by itself passes `true` (`act(fn, true)`), or Undo stops at it. An automatic step on an attack waits while
  `s.window?.kind === 'stratReaction'`. Never start a timer or an action while drawing.

## Look at it

- Build, serve, open with Playwright: `npx vite build --outDir <dir>`, `npx vite preview --outDir <dir> --port 5201 --strictPort`; `devices['iPhone 13']`, dark and light. The built page, not the dev
  server: it has the Content Security Policy, and dev React is several times slower. A screenshot taken for a comparison needs the page before the change on a second port.
- Four checks at 390x664, 375x553 (iPhone SE), 750x342 (sideways), 820x1180, 1440x900: the main button is on screen, a panel does not scroll at rest, nothing is
  wider than the page, no page errors.
- Out of reach: for every control, walk up its parents; its middle lies outside a box with `overflow: hidden` or `clip`, with no box that scrolls in between: nobody can press
  it. A picture does not show it (a tile cut at the edge is how a strip that slides looks too): the units past the second in an opened row were lost that way. A new
  home for a `.unit-strip` goes into the rule that lets it slide (`battle.css`).
- Play it to the end with a script that does what a person does: a tile, a tap on the map toward an objective, the main button, every question. Stop when nothing
  changes for some presses. It finds what pictures do not: a greyed button with no way on, a tap that does nothing, the number of presses in a phase.
- The shortest way to a battle: an empty `localStorage`, Play a battle, Start battle. An army for a test: `readyArmy(faction)`, or `PRESETS.SM` (`presets.ts`) without wargear.
- A screen deep in a battle: play it there with the engine (`createGame`, `botAct` until the phase, both sides bots, then `s.bots = [1]`), write the state to `localStorage['w40k11-save']`, reload, Battles, Continue.
  Never write `phase = 'fight'` by hand (`fight` is null): set `'charge'` and call `endPhase`. A finished game cannot be continued.
- Click a unit of the board with `{ force: true }` on `[data-unit="p0-a1"]`. Swipes and pinches: CDP `Input.dispatchTouchEvent`, from the middle of the
  page, not from a fixed bar; a point listed in `touchEnd` is the finger that lifts. Chromium swallows the small slide of a tap and iOS does not:
  try those with events made by hand (`board/gestures.test.tsx`). A zoomed page stays zoomed over `reload()`: a new context for each test. WebKit (`webkit.launch()`, `playwright install-deps webkit` once) taps
  with `page.touchscreen.tap`, its points multiplied by `visualViewport.scale`; the app writes its own army list as it unloads, so fill `localStorage` with `addInitScript`.
- Datasheet names in scripts have curly apostrophes (C’tan) and odd capitals.
- After a redesign, make sure nothing lost its button: list every `aria-label` and button text of the old `src/ui` (`git show`) and look for each in the new one.
  Count the presses of the common jobs too, old against new: the army page rebuilt in December took five where the old one took three, looked better, and the
  owner asked for the old way back.
- Lag: measure on the built page with 4x CPU slowdown; the bot's worst step (`bot`), an effect's frame (`verify`), a placement with 30 models, not 10.
- Contrast: walk the text nodes, put each colour over the first opaque background, 4.5:1 (3:1 for large text); over the board hide the text and sample the pixels. Fade with a
  colour token, never with `opacity`.
- `npx vitest run src/ui`. `gameScreen.test.tsx` draws the battle with every datasheet, `builder/pages.test.tsx` every datasheet opened, and its menu.

## Traps

**React**
- A sheet drawn inside a component's JSX passes its touches and clicks to that component although it stands elsewhere on the page: the builder's sheets
  stand beside `.panes`, not in it, or a swipe in a sheet turns the page.
- No early return above a hook (`hooksOrder.test.ts`). Rows with the same text need their own keys: error messages can repeat, and stale rows then wander
  into the next page. Two units of one datasheet are told apart by `uid`, never by name.
- In a battle `numberUnits` (`engine/state.ts`) gives units of one name their number, and a unit that joins later goes in through `addUnit`. Look at every new
  list with an army of copies (three Weirdboys, two Captains): rows that repeat per unit are one row per rule with the units as tiles under it.
- `Token` (`board/Token.tsx`) is a `memo`, and every action clones the game: pass it plain values, not objects made while drawing, or all models are drawn again.
- A worker is made in an effect, not in `useMemo`: StrictMode closes it for good in dev.

**Motion**
- A node taken out of the page and put back (`modalKeys.ts`, so that a closed sheet can leave) starts every CSS animation in it again and forgets its scroll: that was the "flicker" when a
  menu closed. After putting it back, cancel what is not a closing animation (their names end with `-out`) and write the scroll back.
- A sheet that follows the finger: `preventDefault` on the first `touchmove`, or the browser starts to scroll and sends few moves; `overscroll-behavior: none` on the sheet, or it stretches
  on an iPhone as well. Sideways, `touch-action: pan-y` on the page and its scroller does the same without a blocking listener.
- A battle slides in over the page before it, which stays under it (`STAYS` in `modalKeys.ts`), and out again. Two screens at the same place in `App.tsx` need keys of their own (`place`,
  `battle`): without them React turns one `div` into the other, nothing is taken out, and nothing can leave.
- Check motion by numbers, not by eye: write down the place, height and opacity of the thing every frame (`requestAnimationFrame` in the page) and read whether they go one way only.
- The place behind an opened page stays in the DOM (`inert`): in a script, look inside `.sub-page`, or `getByText(...).first()` finds the row behind it.

**Styles**
- A control states its own size: `base.css` gives every button at least 44x44 on a phone. A scrolling column needs `flex-shrink: 0` on its children, or `overflow: hidden` squeezes them.
- A frame that must never move is `overflow: clip`. One with `overflow: hidden` still scrolls when something inside takes the focus: the battle's header
  slid out of sight that way.
- `position: sticky; top: 0` stops below the padding of the page that scrolls, not at its edge (`Unfold` takes the padding off), and does nothing in a card with
  `overflow: hidden`: `.list` clips with `overflow: clip`.
- What opens in the page is laid out once, whole, and only transforms move after that (`Unfold`, `slideBelow`). A height and a `scrollTop` written in every frame laid a datasheet of 2,400 px
  out again each time, and after folding up it stood there whole for one frame: the flicker the owner saw (28 Dec 2026). React takes the part away in the same step (`flushSync`)
  as the movement ends, one movement at a time, and the scroll is the browser's own (`scrollTo` with `smooth`).
- Entrance animations use fill mode `backwards`, never `both`: a finished animation keeps a stacking context and traps what is inside it.
- Hover styles go in `@media (hover: hover)`, or they stick after a tap. `:active` works on iOS only with the `touchstart` listener in `main.tsx`.
- Set all accent tokens or none; a custom property cannot be made from itself. A stray `}` passes the audit and breaks the page: build after a scripted edit.
- Before a rule goes, look at every place its element stands (a card drawn on two screens, the datasheet in a battle and in the builder) and at every moment of it: the rule that hid a roll's result until the dice land was lost in a merge, and no still picture showed it. Never `touch-action: none` on a backdrop: the sheet in it could not scroll.

**iPhone**
- A fixed bar was once not drawn at all: the battle's head and bar are in normal flow. The page height is `var(--app-h)` from `viewport.js`: `100dvh` stays short when Safari folds its bars.
- HTML inside an SVG (`foreignObject`) is drawn as empty boxes on a phone: words on the board are SVG text.
- Ghosts and trails do not show in headless Chromium, which repaints everything: look for the cause in transforms and filters.

**Site**
- The built page allows only its own scripts and the hosts named in `csp()` (`vite.config.ts`): no inline script, and a new host fails only on the published site.
- `public/data/index.json` also lists two books that are no armies (Unbound Adversaries, Adeptus Titanicus): filter with `datasheets > 0 && detachments > 0`.
- "It is broken" minutes after a deploy can be the previous build in an open tab: draw the old commit and the new one before looking for a bug.

**Board**
- A CSS rule beats an attribute of the element: a class that sets `stroke-width` overrides the width in inches given as `strokeWidth`. Name every rule for the board `.board .x`.
- `light-dark()` is worked out at `:root` in the built page: `color-scheme: dark` on the board does not switch a token. The board has its own fixed ones (`--map-*`).
- "The yellow edge, is it a bug?" (28 Dec, twice): Outflank's ground was a thin line that vanished under the terrain, so nobody could tell which side
  scores. Ground that scores is a tint without lines (`.goal .wash`); an outline is for a thing with its own shape (a plate, a circle).
- What the map shows of a rule comes from the function that decides the rule (`keepAway`, `areaOf`, `armyGround`, `hasLos`). The old board had its own numbers and drew three rules that are not in the game.
- Something drawn again on every frame of a drag must be moved, not worked out again: `Line` takes `dx, dy`. Measure with the CPU slowed four times.
- How far a finger may slide and still tap is counted in pixels (`slack` in `usePointers.ts`). It was 0.25", which with the whole table in view is under 3 pixels: taps
  picked nothing, and only on a real phone.
- `touch-action: none` on a map also keeps the fingers from a page that is zoomed in, and a phone full of map has no way back: `viewport.js` marks
  `<html data-zoomed>`, and `base.css` hands the maps to the browser for that time.
- React listens to `wheel` passively, so `preventDefault` does nothing there: `onWheelZoom` (`wheelZoom.ts`), for both maps.

**Terrain and pictures**
- A shape that looks wrong is made in `buildTerrain` (`src/engine/game.ts`: plates split, overlaps cut, tabs trimmed, walls cleaned and mirrored, small outlines boxed), not in `board/Terrain.tsx`. After touching it run all of
  `src/engine`, not one test. A wrong trace is fixed in `data/layouts.json` from the official card, then `node scripts/symmetrize-layouts.mjs`. `LayoutPreview` draws the same plates.
- `TEST_RANGE` is a layout outside `LAYOUTS` with its own size: look layouts up with `layoutById`.
- A picture is chosen by `modelPortraitKeyFor(model)`: loadout, weapon, model name, unit. New files need trimming (`fileToPortrait` does it for uploads): a wide white margin makes a tiny model in a round token.
- The owner's photo tool: `?admin`, Photo editing, `Publish photos to the site`. The token stays in the owner's browser; never put one, or a write address, in the build.

**Damage Lab**
- It plays the engine's real calls on an empty table, never a formula. All models of a side stand on one spot, so the distance is the only geometry (`standOff`). A 0% difference is often right: read the rule's
  `effects` first, then switch one part off and compare. A new saved choice must be part of the `key` that starts a run.
- A Stratagem or ability that should be listed and is not: its effect key is missing in `OFFENCE` / `DAMAGE_ACTIONS` (`damageLab.ts`), or `bot: attack` on the card.

**Tabletop**
- `touch` marks a game as changed, `turnTo` does not: paging through a finished game must not bring it back as one in progress. Going back to the setup must not deal again (`isStarted`).
- The numbers come from `data/missions.json` and `SECONDARY_SCORING`, checked by `model.test.ts`. The layouts were traced from gdmissions.app: do not copy that site's pictures into the repository.
- "The name floats along with the camera" (owner, 28 Dec 2026): words were kept inside the screen and stood over the middle of the unit's box, so the name of a
  half-hidden unit slid along the edge. Measure the distance name to unit over several pans: it must not change.
- A point the player sets (Teleport Homer, Deathstrike) goes through `token`, `moveToken` and `tokenStick` in `useBattle`: stick, finger and tap, then the main button.
  In a script the stick needs `page.mouse` (it captures the pointer; a made-up `pointerId` is refused).
- "A unit cannot be set down flush with the edge" (owner, 28 Dec 2026): sliding the whole unit back was the wrong answer ("it must move per model": in a corner a rigid
  block stops short). Everything put down goes through `settlePlacement` (`game.ts`): each model to its nearest free spot, the furthest over first. Rigid slides are only for a
  shape just picked or turned by its button. Draw before/after circles to judge a packing. In a deployment save the first tap closes the roll-off.
