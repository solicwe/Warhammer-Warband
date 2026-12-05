# Frontend plan: one look, made for the phone

Status (5 Dec 2026): **proposal, nothing built yet. Nothing is built until the owner approves the mockups.** The owner
chose the direction (Apple's iOS apps, section 2); the mockups of it (P1) and the icon set (I5) wait for approval.
Written so that a Sonnet session can carry it out phase by phase once the approval is recorded in the line below.

Chosen: direction "like an Apple app" (owner, 5 Dec 2026). Proposed and not yet approved: P1 (mockups), I5 (icons),
T1 (CSS), K1 (skill). Record the approval here, e.g. "P1, I5, T1, K1 approved by the owner on <date>".

The owner's ask (5 Dec 2026, in Thai, several messages): a frontend "more standard", that does not look AI-made, easy
to use on every screen size, easy to keep developing; focus on the phone **held upright (portrait)**: convenient,
simple, easy to play; not a default look. The current icons "look odd, not professional" and the colours "look AI".
**The structure may be redone completely** (navigation, screen layouts); the owner approves pictures first.

Scope of "redo the structure": how screens are laid out and navigated may change (a bottom tab bar, the battle
screen's bars and sheets, where each button sits). What the features do does not change: the game rules, the bot, the
owner decisions about behaviour in `start-here` (Damage Lab ticks units and puts Attackers before Target, Tabletop
scores from one ledger, a person presses for their own CP and re-rolls, Reserves are declared once, and the rest).

## 1. What is there now (measured 5 Dec 2026)

Screens are React components in `src/ui/` styled by one global sheet, `src/ui/styles.css`.

| Measure | Now | Why it matters |
|---|---|---|
| `styles.css` | 2,924 lines, 185 KB, 1,636 rules | one file for every screen; hard to find a rule, easy to break another screen |
| `!important` | 113 | rules fight each other (the mobile `.btn { min-height: 44px !important }` forces every compact control to add its own `!important`) |
| Raw hex colours after the token block | 305 uses, 142 distinct | colours bypass the tokens, so a theme change misses them |
| `rgba(...)` literals | 113 | same |
| Distinct `font-size` values | 22 | no type scale |
| Distinct `border-radius` / `box-shadow` / `padding` | 26 / 49 / 141 | no spacing, radius or depth scale |
| `text-transform: uppercase` / `letter-spacing` | 87 / 148 | tracked capitals everywhere (see the tells below) |
| Media query widths | 420, 480, 600, 640, 680, 720, 768, 999, 1000 | nine breakpoints, no system |
| Inline `style={{...}}` in `src/ui/*.tsx` | 413 | styling hidden in components |
| Fonts | Barlow, Barlow Condensed, Noto Sans Thai from fonts.googleapis.com | the README says nothing is sent to a server; every page load asks Google for fonts |

How the command above was run (repeat it to measure progress):

```bash
S=src/ui/styles.css   # after Phase 1: cat src/ui/styles/*.css instead
awk 'NR>140' $S | grep -oE '#[0-9a-fA-F]{3,8}\b' | wc -l      # raw hex uses
grep -o '!important' $S | wc -l
grep -oE 'font-size: *[^;]+' $S | sort -u | wc -l
grep -c 'uppercase' $S
grep -o 'style={{' src/ui/*.tsx | wc -l
```

### Why it reads as AI-made (checked against the screenshots of Home, builder, battle setup, battle, Tabletop, Damage Lab)

These are the traits that Anthropic's `frontend-design` skill and Impeccable list as the marks of generated pages
(section 5), found in this app:

1. **The palette is Tailwind's defaults**: slate `#0f172a #1e293b #334155 #64748b #e2e8f0` with amber `#F59E0B` as the
   only accent; dark mode is near-black navy with one bright amber ("near-black with a single bright accent").
2. **Tracked condensed capitals for every label**: ARMIES, CHARACTERS, FORCE DISPOSITION, MISSION, STRAT, UNDO,
   COMMAND, MOVEMENT, START BATTLE, CREATE NEW ROSTER.
3. **Dot-joined meta lines**: "Space Marines · 965/1000", "21 models · 285 pts", "0 of 5 moved · the rest stay".
4. **Three visual languages at once**: chamfered sci-fi HUD panels with corner brackets (builder header, battle setup,
   coach tip), rounded SaaS cards (Home), dashed boxes (Tabletop, Damage Lab, "Create new roster"), a slanted bar
   before section titles, a gold "VS" coin.
5. **Left colour bars on cards** (army rows on Home) and glow shadows on the primary button.
6. **The faction colours are Tailwind too**: `factionColors.ts` gives Space Marines `#2563eb` (blue-600), Orks
   `#16a34a` (green-600), T'au `#f59e0b` (amber-500), each with a `glow`.
7. **The icons** (`Icon.tsx`, 79 drawn by hand at stroke 1.8): uneven weight and detail from one icon to the next
   (the owner: "odd, not professional"); see the icon sheet on the review page.

### Problems a player meets (not only looks)

- Battle screen, Movement phase: the coach tip box sits on top of the "End movement" button.
- Battle screen: Mission, Strat, Idle, Undo and the five phase tabs are at the top of the screen, the hardest place to
  reach with a thumb; the army names in the top bar are cut ("SPACE MARINES ...", "ORKS (QUICK) (B...").
- Home: the three secondary buttons (Tabletop, History, Damage Lab) look as important as each other and as the list.
- Every screen has its own back button style (a boxed "<" in builder and setup, a bare arrow in Lab, an X in Tabletop).

## 2. The look: Apple's iOS apps (owner, 5 Dec 2026)

The owner first saw three looks (A Native, B Datacard, C Imperial) and then chose a direction of their own: "like an
app from Apple", with two screenshots of the iPhone Settings app (iOS 27: grouped white lists on grey, coloured
square icons, a round glass back button, a floating search bar). Looks A, B and C are dropped. The mockups of this
look, called **P1**, are in `docs/images/redesign/` (`p1-<home|setup|army|battle|datasheet>-<light|dark>.jpg` at
390 x 844 portrait, and `p1-icons.jpg`) and on the review page. They are drawn in HTML, apart from the datasheet inside
the sheet, which is a screenshot of the game as it is. They wait for the owner's approval.

The structure, the same on every screen:

- **A floating tab bar** at the bottom of the top-level screens (a glass pill, 64 px high, 16 px from the sides):
  Armies (today's Home list), Battles (new battle, the battle in progress, history), Tabletop, Damage lab. Pushed
  screens (an army, New battle, a battle) have a round glass back button instead.
- **One primary button per screen, at the bottom** (Start battle, Add a unit, End movement), in the thumb's reach.
- **Grouped inset lists** for everything that is a list or a setting: a row is a title, an optional grey second line,
  a grey value on the right and a chevron; a setting opens its own screen or sheet (as in iOS Settings), not a row of
  chips.
- **Sheets from the bottom** for anything picked (a unit, a stratagem, a datasheet), with a grab handle, never a box
  over the main button.
- **Sentence case** everywhere, no dot-joined lines, numbers in tabular figures.
- **Portrait first**: every screen is designed at 390 x 844 upright. Landscape on a phone shows the same layout (no
  separate design); the installed app asks for portrait (`"orientation": "portrait"` in `manifest.webmanifest`).
  Tablet and desktop come last (Phase 5) and only widen what exists.
- **Light and dark follow the phone** (`theme.ts` already has auto / light / dark; auto stays the default).

### Tokens of P1 (every pair checked: text 4.5:1 or better)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F2F2F7` | `#000000` | screen ground |
| `--cell` | `#FFFFFF` | `#1C1C1E` | grouped lists, cards, sheets |
| `--cell-2` | `#E9E9EB` | `#2C2C2E` | segmented control track, quick-action buttons, tab highlight |
| `--text` | `#000000` | `#FFFFFF` | |
| `--text-2` | `#6C6C70` (5.23 on cell, 4.69 on bg) | `#98989F` (5.94 on cell) | second lines, values, section notes |
| `--sep` | `#C6C6C8` | `#38383A` | hairlines (0.5 px), inset to the text |
| `--chev` | `#B8B8BD` | `#5A5A5F` | chevrons (decoration; the row is the control) |
| `--tint` | `#0066CC` (5.57 on white) | `#2997FF` (5.64 on cell) | links and tinted text, the picked tab |
| `--fill` | `#0071E3` | `#0071E3` | filled buttons, white text 4.70 |
| `--danger` | `#D70015` | `#FF6961` | destructive rows, alert badges |
| `--glass` | `rgba(255,255,255,.72)` | `rgba(44,44,46,.72)` | glass buttons and the tab bar, with `backdrop-filter: blur(20px) saturate(1.8)` and a 0.5 px line |

Apple's own system blue `#007AFF` is not used for text or filled buttons: white on it, and it on white, is 4.02:1,
under the project's 4.5:1 rule. Other colours appear only as the square icon tiles' backgrounds (white symbol on
them): `#34C759`, `#FF9F0A`, `#5856D6`, `#8E8E93`, and the army colours.

Sizes: text 17 px (body), 15 px (second lines, values), 13 px (notes under a group), 20 px bold (group titles),
28 px bold (a header card's title), 34 px bold (large screen titles), 11 to 12 px only for the tab bar and the phase
stepper labels. Rows at least 52 px; groups inset 16 px with a 22 px radius; square icon tiles 30 px with an 8 px
radius (64 px / 16 px in a header card); unit pictures 44 px with a 10 px radius; glass buttons 44 px round; filled
buttons 52 px high, fully rounded; sheets 34 px radius; spacing on the 4 / 8 / 12 / 16 / 20 / 24 / 32 / 48 scale.

Type: the phone's own font, with no download: `-apple-system, system-ui, "Segoe UI", Roboto, "Noto Sans Thai",
sans-serif` (SF Pro and the iOS Thai font on an iPhone, Roboto and Noto Sans Thai on Android). Apple's SF Pro may not
be bundled in a web app (Apple licenses it for Apple platforms only), so it is never shipped, only asked of the system.
The mockups use Inter as a stand-in because the machine that drew them has no SF Pro.

**Army colours:** the Tailwind colours in `factionColors.ts` are replaced by deeper colours taken from each army's
own paint scheme, one per faction, e.g. Space Marines `#234C9A`, Orks `#4F7A28`, Thousand Sons `#1F6F78` (the three
in the mockups). In P1 they are the background of the army's emblem tile (the emblem turned white) and the datasheet
band. Rule for the rest: white on the colour must reach 4.5:1; two factions that often meet must differ in lightness,
not only hue; the `glow` field is dropped. The board's own token colours (`Board.tsx`) follow the same values.

### Icons: I5, Framework7 Icons (proposed)

Apple's SF Symbols may only be used in apps on Apple platforms, so they cannot be in this web app. **Framework7
Icons** (`github.com/framework7io/framework7-icons`, npm `framework7-icons`, MIT, 1,252 icons) are drawn after them
and match the look. The 18 meanings in the mockups: back `chevron_left`, chevron `chevron_right`, armies
`shield_lefthalf_fill`, battles `flag_fill`, tabletop `rectangle_stack_fill`, damage lab `chart_bar_fill`, history
`clock_fill`, menu `line_horizontal_3`, undo `arrow_uturn_left`, stratagem `bolt_fill`, mission `doc_text_fill`, move
`move`, shoot `scope`, charge `hare_fill`, fight `burst_fill`, dice `cube_fill` (the set has no die: the weakest
match; draw one in the same style if the owner asks), objective `flag_circle_fill`, add `plus`, more `ellipsis`,
settings `gear_alt_fill`, close `xmark`. The rest of the 79 names in `Icon.tsx` are mapped the same way (pick by meaning;
list the mapping in the commit). Fallback if the owner prefers it: Phosphor (I1, MIT). Not Lucide (the default of
shadcn/ui, reads as AI-made).

How: keep the `Icon` component and its names (`<Icon name="shoot" />`, 79 names); replace each drawing in `ICONS`
with the Framework7 SVG path (viewBox `0 0 56 56`, filled, `fill="currentColor"`), copied into the file (no npm
dependency). `Icon` takes the viewBox per icon. Add `src/ui/icons/LICENSES.md` with the MIT notice. An icon in a
button always has a text label or an `aria-label`. In lists the icon sits white in a coloured 30 px tile, as in iOS
Settings; in buttons and the tab bar it is plain, tinted.

### The battle screen in P1

Like a map app: the board fills the whole screen. On top of it, in glass: a round menu button (left), a pill with the
round and phase and "Your turn" (middle), a pill with the two scores and their colour dots (right). Everything to
press is in one sheet at the bottom with three heights: peek (only the primary button and the phase), half (the
picked unit: picture, name, models, wounds, Move; Move / Advance / Stay as an iOS segmented control; the one-line tip;
the phase stepper; the primary button "End movement" with "2 of 5 moved"; four quick buttons Stratagems (with CP),
Mission, Undo, More), full (the datasheet). The tip never covers a button. A strip of the phase's units (the old L2)
can be added later inside the sheet if the owner asks; it is not in P1.

### How the CSS is built (T1 proposed)

- **T1. Plain CSS, put in order (recommended).** No new dependency (the app has two: react, react-dom). Split
  `styles.css` into files by screen, cascade layers instead of `!important`, token scales for colour, type, space,
  radius and depth, two media widths plus container queries.
- **T2. CSS Modules** (built into Vite): one `X.module.css` per component. Safer isolation, but every `className` in
  30 components changes and the theme still needs global tokens. Can be used later for new components only.
- **T3. Tailwind + a component kit (shadcn / Base UI).** Not recommended: the Tailwind defaults are exactly the
  generic look this plan removes, it is a rewrite of every screen, and it adds dependencies.

### Design skills for Claude sessions (K1 proposed)

- **K1. Anthropic `frontend-design` skill + a project `DESIGN.md` (recommended).** Copy the skill (Apache-2.0, one
  file, `github.com/anthropics/skills/tree/main/skills/frontend-design`) into `.claude/skills/frontend-design/` with
  its LICENSE; write `DESIGN.md` (P1's tokens, sizes and components from section 2, the do / do-not list) and make the
  `ui` skill read it.
  Works offline, nothing runs on its own.
- **K2. Impeccable** (`github.com/pbakaus/impeccable`, Apache-2.0): 24 commands (critique, audit, polish, adapt ...),
  a hook that scans every UI file an agent edits with 62 rules, and a CLI (`npx impeccable detect src/` or a URL).
  Strong, but the hook runs on every edit, it downloads an engine binary and writes `.impeccable/`, `PRODUCT.md`.
  Not run in this session. Lighter use: run `npx impeccable detect http://localhost:5179` once before and once after.
- **K3. UI UX Pro Max** (`github.com/nextlevelbuilder/ui-ux-pro-max-skill`, MIT): not recommended; it picks from a
  catalogue of ready-made styles (a default by design) and needs Python.
- Also in the owner's claude.ai plugin catalogue (account-level, not repo): Anthropic "frontend-design", Anthropic
  "Design" (design critique, accessibility review, design system), UXKIN "UI Design Review" (reviews the rendered
  screen at phone and desktop width).

## 3. Rules every phase keeps

- Build what the approved mockups show. A screen with no approved mockup yet (Tabletop, Damage Lab, History,
  Settings, the stratagem and mission sheets, menus) gets one first, in P1, at 390 x 844 portrait, and the owner
  approves it before it is built (the owner allowed the structure to be redone on 5 Dec 2026, pictures first).
- **The datasheet keeps its structure, close to the official card** (owner, 5 Dec 2026: "keep the Datasheet as
  before ... the structure about the same, because I want it like the official one"): `DatasheetView` and `UnitView`
  in `src/ui/Sheet.tsx` keep their layout on every screen that shows them (builder, battle, Damage Lab): the stat row
  M T SV W LD OC in boxes on the faction-coloured band with the invulnerable save shield, the ranged and melee weapon
  tables with the RANGE A BS/WS S AP D columns and the weapon keywords in brackets, the ability sections in the card's
  order. In P1 it stays exactly as now, its fonts (Barlow, Barlow Condensed) and colours included; only the army
  colour on the band follows the new army colours, and the sheet around it changes (grab handle, round close button,
  the unit's name centred). No section is moved, merged, dropped or turned into cards. Its styles move into
  `src/ui/styles/datasheet.css`. Every phase that touches it shows a before / after screenshot of one datasheet
  (builder: open a unit, "Datasheet Profile & Rules").
- The owner decisions about behaviour in `.claude/skills/start-here/SKILL.md` stand (what a screen does, not how it
  looks): Damage Lab ticks units, Attackers before Target, result at the bottom, fits one phone screen; Tabletop scores
  from one ledger with the Mission Deck limits; the live map (`MapCam`) follows its last design unless the owner asks;
  Reserves stay a battle-formation step; no emoji; icons only through `Icon.tsx`.
- No feature, rule or step is added or removed. Text changes are the case change (capitals to sentence case), the
  dot-joined lines, and the words a mockup shows.
- WCAG 2.2 AA: text 4.5:1, touch targets 44 px (never under 24 px), no text under 11 px, zoom left on.
- One way to do each thing: a new token, class or component replaces the old one in the same commit, and the old one is
  deleted (`start-here`: never two systems).
- Every phase is its own commit (or a few), pushed, with the checks of section 6 in the reply. `main` is
  fast-forwarded only after the full test suite passes.

## 4. Phases

Each phase lists what to do, then **Done when** (the proof). Stop and ask the owner where a step says so.

### Phase 0: guards and baseline (after the owner's approval)

1. Screenshot harness in `src/zz/shots.cjs` (scratch, never committed): Playwright, `devices['iPhone 13']` and
   1366 x 768, dark and light, against `npx vite --port 5179`. Screens: Home with two armies (write two lists from
   `PRESETS` into `localStorage['w40k11-armies']` with names not ending "(Quick)"), the army builder, Battle setup,
   Tabletop, Damage Lab, a battle in round 2 Movement (build it with `createGame` + `botAct` from `/src/...` imports,
   `s.bots = [0, 1]` while advancing, then `s.bots = [1]`, write `localStorage['w40k11-save']`, reload, press the
   exact "Continue" button). The `ui` skill's Verify section has the details.
2. `src/ui/cssAudit.test.ts`: reads the stylesheet(s) and the TSX files and fails if a count rises above its baseline:
   raw hex outside the token files, `rgba(` literals, `!important`, distinct `font-size`, `uppercase`, inline
   `style={{`. Each later phase lowers the baseline numbers in the test to what it reached (a ratchet).
3. Fonts: the interface uses the system font stack of section 2 (nothing to download). Only the datasheet keeps
   Barlow and Barlow Condensed: put their woff2 files (OFL) in `public/fonts/`, `@font-face` with
   `font-display: swap`, remove the Google Fonts `<link>`s from `index.html` and `fonts.googleapis.com` /
   `fonts.gstatic.com` from `csp()` in `vite.config.ts`. Check the built `dist/index.html` CSP.
4. Install the K1 skill and add `DESIGN.md` at the root: P1's tokens, sizes, type, icons and components (section 2),
   and section 1's tells as the do-not list.
5. `DESIGN.md` links the mockups in `docs/images/redesign/` and says they were approved (date). They are the target
   every later phase compares its screenshots with.

Done when: the screenshot set exists; `npx vitest run src/ui` passes with the new audit test; the built page makes no
request to Google (Playwright: list `page.on('request')` hosts).

### Phase 1: the stylesheet in order (no visible change)

1. Split `src/ui/styles.css` into `src/ui/styles/`: `tokens.css` (the `:root` blocks), `base.css`, `components.css`
   (buttons, chips, rows, sheets, tabs, icons), then one file per screen: `home.css`, `builder.css`, `setup.css`,
   `battle.css` (GameScreen, Hud, panels), `board.css`, `dice.css` (DiceTray, RollOverlay), `tabletop.css`, `lab.css`,
   `logs.css`. `src/ui/styles/index.css` imports them **in the original order**; `main.tsx` imports `index.css`.
   Move rules only; do not edit them in this step.
2. Pixel check: the screenshot set before and after must be identical (compare with a small script over the PNGs; a
   difference means a rule moved out of order).
3. Delete rules no component uses (`docs/05-tech-debt.md` S14 describes the scan: every class name against `src`).
4. Add the scales to `tokens.css` and use them in new and touched rules:
   space `--sp-1..8` = 4, 8, 12, 16, 20, 24, 32, 48 px; radius 8 (tiles), 10 (pictures), 14 (quick buttons),
   22 (groups), 34 (sheets), `--r-pill` 999;
   type `--fs-*` = 11, 13, 15, 17, 20, 28, 34 px (body 17, large titles 34; 11 only for the tab bar and stepper);
   depth `--shadow-1` (glass buttons, tab bar) and `--shadow-2` (sheets), nothing else; `--z-*` for board, bars,
   sheets, overlays, toasts.
5. Media queries: only `(min-width: 600px)` and `(min-width: 1000px)`, written mobile-first. Components that sit in
   different widths (unit rows, cards) use `@container` instead.
6. Cascade layers: `@layer reset, tokens, base, components, screens, overrides;` at the top of `index.css`, then wrap
   each file in its layer and remove the `!important`s the layers make unnecessary, one screen at a time, with the
   pixel check after each. The mobile `.btn` 44 px rule goes in `components`; Damage Lab's 32 px controls then win from
   `screens` without `!important`.

Done when: the pixel check is clean; `!important` is under 20; the raw hex count is 0 outside `tokens.css` and
`factionColors.ts`; the audit test's baselines are lowered to the new numbers.

### Phase 2: the P1 look (tokens, type, the tells)

1. Write P1's values (section 2) into `tokens.css`, light and dark, keeping existing token names where they mean
   the same thing.
   Remove the "older names some screens still use" aliases (`--ink`, `--card`, `--serif` ...) by renaming their uses.
2. The army's colour: the screen root of the builder, setup and battle sets `--army` from `getFactionTheme`
   (`factionColors.ts`); `--army-ink` is the same colour mixed toward `--text` until it passes 4.5:1
   (`readableOnDark` exists for this). P1 uses it for the emblem tile and the datasheet band only, never as the
   action colour (that is `--fill`).
3. Remove the tells, screen by screen: `text-transform: uppercase` and tracked `letter-spacing` go (labels in sentence
   case, set in the display face or weight instead); dot-joined meta lines become two spans with a gap (no `·`);
   chamfer `clip-path`s, HUD corner brackets, slanted bars, dashed boxes, left colour bars, glows and the "VS" coin go.
4. Army colours: replace the values in `factionColors.ts` (section 2, "Army colours"); drop `glow`; a test
   checks white on every `primary` is 4.5:1.
5. Icons (I5): redraw every entry of `ICONS` in `Icon.tsx` from Framework7 Icons, keeping the 79 names; the icon
   sheet (all 79 at 20 and 28 px, dark and light) is the screenshot to compare; the licence note.
6. P1's shared components, each one file, each replacing what does the same job today (search first: `rows.tsx`,
   the `.seg` and `.chip` classes, the sheets in `GameScreen.tsx`): `List` and `Row` (grouped inset list, row with
   tile or picture, second line, value, chevron), `GlassButton` (44 px round), `TabBar` (floating), `BottomSheet`
   (grab handle, three heights), `Segmented`, `Toggle`. `backdrop-filter` is the one costly effect: measure a frame
   on a phone-sized throttled run (`verify`) and fall back to the solid `--cell` colour if it lags.

Done when: the audit shows `uppercase` 0 (or only where the owner kept it), no `·` in visible labels (grep the TSX),
contrast of every token pair 4.5:1 (a small test that computes it from `tokens.css`), screenshots in both themes.

### Phase 3: the battle screen (P1)

1. Extract from `GameScreen.tsx` (4,750 lines) only what this phase restyles, each to its own file:
   `BattleTopBar.tsx` (VP, round, menu), `BattleActionBar.tsx` (tip line, phase stepper, primary button, Strat,
   Mission, Undo, More). No game logic moves; props in, callbacks out (`docs/05-tech-debt.md` S7 asks for this split).
2. Build P1's layout (section 2, "The battle screen in P1"). The coach tip (`Coach.tsx`) moves into the tip line in
   the sheet: it may ring a control but never covers a button.
3. The unit sheet: three heights (peek, half, full) with a grab handle, dragged or tapped; the board stays usable above
   the peek height. Keep `isMobileScreen` behaviour for the army-buff cards (`ui` skill pitfalls).
4. Undo, Idle and the stratagem prompts keep their rules (`ui` skill: undo, `stratReaction` waits).

Done when: on a 390 x 844 screen every battle action is in the bottom 40% of the screen (measure the bounding boxes of
the bar's buttons); nothing overlaps the primary button in any phase of a bot-vs-bot run (check each phase's
screenshot); `npx vitest run src/ui` and `hooksOrder.test.ts` pass; a full bot game still plays to the end on the page.

### Phase 4: the other screens

In this order, one commit each, screenshots before and after: the floating tab bar and the Armies tab (as the
approved mockup), the army screen (approved mockup), New battle (approved mockup), then, each after its own mockup is
approved: Battles (in progress, history), Tabletop, Damage Lab, Settings, sheets and menus. One back control
everywhere: the round glass button with `chevron_left`, 44 px, top left, `aria-label="Back"`. `App.tsx` keeps its
`screen` state; the tab bar only sets it. The army screen's points bar (coloured parts per role, like the iPhone
storage bar) adds no rule: it sums the points the builder already shows.

Done when: each screen's screenshot at 390 px shows no text cut, no sideways scroll (script: every element's right
edge within `clientWidth`), every control 44 px or an owner-approved exception.

### Phase 5: tablet and desktop

At 1000 px and wider: the builder shows the list and the picked unit side by side; the battle screen puts the action
bar and the unit sheet in a right-hand column beside the board; Home and setup are a centred column of at most 720 px.
Container queries let the same unit card fit the column and the phone.

Done when: screenshots at 768 x 1024 and 1366 x 768 with no empty half-screens and no stretched rows.

### Phase 6: docs and skills

Update `DESIGN.md` (what was built), the `ui` skill (where the styles live now, the audit test, the harness), README
(phone-first standards, fonts no longer from Google), `ARCHITECTURE.md` (the styles folder). Remove this plan's
finished phases from this file or mark them done.

## 5. Sources read (5 Dec 2026)

- Apple Human Interface Guidelines (lists and tables, tab bars, sheets, buttons, colour, typography):
  https://developer.apple.com/design/human-interface-guidelines/ ; SF Symbols and SF Pro terms (Apple platforms
  only): https://developer.apple.com/sf-symbols/ and https://developer.apple.com/fonts/
- The owner's two screenshots of iOS 27 Settings (5 Dec 2026): the reference for P1.
- Framework7 Icons (MIT, 1,252 SVGs, fetched from npm `framework7-icons` 5.0.5):
  https://github.com/framework7io/framework7-icons
- Anthropic, `frontend-design` skill (SKILL.md and LICENSE, Apache-2.0):
  https://github.com/anthropics/skills/tree/main/skills/frontend-design ; the article "Improving frontend design
  through Skills": https://claude.com/resources/articles/improving-frontend-design-through-skills
- Impeccable (README, LICENSE, Apache-2.0): https://github.com/pbakaus/impeccable
- UI UX Pro Max (README, LICENSE, MIT): https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
- Thumb zone: https://www.smashingmagazine.com/2016/09/the-thumb-zone-designing-for-mobile-users ;
  one-handed apps: https://smashingmagazine.com/2020/02/design-mobile-apps-one-hand-usage/
- Marvel Snap's mobile-first notes (portrait, short sessions, test on real phones):
  https://outof.games/news/6233-ben-brode-marvel-snap-devs-provide-game-design-tips-for-mobile-gaming/
- Icon sets (SVGs fetched for the icon sheet): Phosphor https://github.com/phosphor-icons/core (MIT), Material
  Symbols https://www.npmjs.com/package/@material-symbols/svg-400 (Apache-2.0), Tabler
  https://github.com/tabler/tabler-icons (MIT), game-icons.net https://github.com/game-icons/icons (CC BY 3.0).
- Headless component libraries compared (for T3, not used): https://www.greatfrontend.com/blog/top-headless-ui-libraries-for-react-in-2026
- Tabletop Battles (Goonhammer), the score app whose flat rows the owner chose for Tabletop:
  https://apps.apple.com/us/app/tabletop-battles/id1636901651

## 6. Checks to report after each phase

- `npx vitest run src/ui` (count passed), then the full `npm test` before fast-forwarding `main`.
- `npx tsc -b` clean.
- The audit numbers (section 1's commands) before and after.
- Screenshots: 390 x 844 dark and light, 1366 x 768 dark; read each image and say what changed.
- Overflow script and touch-target script results (counts of offenders).
- What was not checked (a real phone, iOS Safari, a slow phone's frame time) said plainly.
