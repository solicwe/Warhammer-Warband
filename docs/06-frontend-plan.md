> **9 Dec 2026, owner:** the Android skin and the accent colour choice were removed ("take Android out, delete it";
> "take the colour system out, one colour"). The app has one look, iPhone (`<html data-skin="ios">` in `index.html`),
> one blue accent, and the army colour only on the emblem (white circle by default). What this plan says about
> Android, the skin picker and accent colours is history; the `a-*` mockups were deleted.
>
> **12 Dec 2026, owner:** the Army emblems page (Settings) and the emblem styles E2 and E3 are gone too: the army colour
> circle (E1) is the only emblem. Settings no longer offers an emblem choice.

# Frontend plan: two skins (iPhone and Android), made for the phone

Status (6 Dec 2026): **built and released as 0.1.0-alpha** (see `CHANGELOG.md`). Every screen and battle sheet is in
the two skins, Classic is retired, and the old features were checked one by one against the code before the redesign
(only "Show every tip again" was missing; it is back in Settings). Left open, by phase: Phase 1 layers (`@layer`) are
not used and the `!important` and hex counts are above the target (the cssAudit ratchet only lets them go down);
Phase 2 per-skin icon sets (both skins use the same filled icons). The sections below are the plan as approved; the
progress notes under them say what was built and when.

Approved (owner, 5 Dec 2026, "take E1, pieces without commas, keep the second line, and start now, but keep the old
one too, just in case"): P1 and A, E1 as the default emblem, tabletop Ash wastes, a unit row keeps its second line but
as separate pieces (no commas), T1, K1. The old look was kept as a third skin, Classic, at first;
it was retired on 6 Dec 2026 (owner: "take the old look out completely, front end only"). There is one markup now,
`<html data-skin>` is `ios` or `android` (an unset or old `classic` value takes the phone's own), and the released site
(main) has the new look since 0.1.0-alpha; `next` (served at /next/) previews the next update.

Progress: Phase 0 (audit ratchet `src/ui/cssAudit.test.ts`, screenshot harness in `src/zz/`), Phase 1 step 1 (the
stylesheet split into `src/ui/styles/`, joined in order it is the old file byte for byte) and Phase 2's first step
(`styles/skins.css`: both skins' colours, system fonts and no forced capitals through the existing tokens; the Look
picker on Home, `theme.ts` `Skin`) are done, and so are the pieces on Home (faction, chapter and detachment as separate chips) and the army screen's Detachment line (name, DP, tap to change) next to the Force Disposition chips that were already there. Also done: the Settings screen (reached from the gear on Home: Skin, Appearance, Army emblems) and the E1 emblem (a wrapper circle in the army colour; E2 is not built yet; Classic keeps the white circle). The Home bottom tab bar (Armies, Battles, Tabletop, Lab, Settings; new skins only, the secondary mode buttons and the header gear are hidden there) is done too. Accent colour and the Map row (Ash wastes default, Mars, City, Plain: three ground colours drawn once per battle, Plain is the flat board) are done too. The battle screen on phones in the new skins is built as in the mockup (board full screen, menu, round and score pills floating on it, the sheet with the phase stepper and the tools dock under it; CSS plus one score-pill button). The picked-unit sheet order and the move sheet with the turn dial (the formation turns round its centre on top of the stick; the path bends along the turn, so the distance counts the arc) are done too. The shooting dice sheet is restyled too (weapon name and "attacker at target" on top, a thin 3-step bar, "Needs 4+" large, the dice, one big button; CSS plus one hidden-in-Classic line). The dice are white tiles with an amber ring on a critical, and the charge sheet shows the distance as one large figure and the enemy units in reach as a tap list with a radio (same call as tapping the board). The Battle-shock tests come first in the Command sheet (CSS order, the detachment card goes below). Shooting now starts with a "Pick a target" list (distance, tap = the same call as tapping the map) and the fire-mode cards come after a target is picked, in the accent colour instead of gold (`WeaponFireModePanel.tsx` now uses classes from `styles/weapons.css`, made of tokens; the `!important` overrides in `skins.css` are gone). `DiceTray.tsx` also lost its inline styles but two (the side colours); the cssAudit ratchet now counts `.tsx` under `src/ui/battle/` too (inline styles 342, it had missed the split files). The move sheet has a distance bar and "Done" in the new skins (`.move-bar`, `.lbl-done`). Single rolls (Advance, a test) rise from the bottom in the new skins (`.ro-backdrop.light` in `skins.css`); the mockup's Move and Re-roll buttons inside that sheet are not built yet. Phase 3 step 1 is done in another form (6 Dec 2026): `GameScreen.tsx` is layout only (800 lines), the state and actions are `src/ui/battle/useBattle.tsx`, and every sheet is a file in `src/ui/battle/panels/` (`BattleTopBar` and `BattleActionBar` as named in the plan are still inside `GameScreen.tsx`). Not yet: the Advance sheet as a bottom sheet (it is still the centred dice card), the fight roll sheet, the tab bar on the other screens, the map picker with previews, the battle screen. Next: Phase 1 steps 3 to 6, then Phase 2 steps 3 to 6. The Damage Lab follows p1-lab / a-lab (6 Dec 2026): grouped rows on the Tabletop `.tt` look, roster links in the section heads, the target as one row opening a sheet, the result as a card at the bottom. Tabletop wears the new look scoped to `.tt` (the old condensed `tt2` layer stays under it). Phones and tablets up to 999px use the floating battle layout; from 641 to 999px the sheet is 560px wide and centred.

Progress, 6 Dec 2026 (the owner: "it does not look like the design; finish every screen"). Every top-level screen and
battle sheet now has a layout of its own in the new skins. (Until Classic was retired the same day, the two looks were
drawn side by side with `sk-only` / `cl-only`; that markup and about 380 lines of CSS no code used are gone.)
After that, the prompts and panels that still had the old look were redrawn with the shared pieces: every prompt
(`windowPanel.tsx`) is a sheet head, rows (`form-row`) and a pair of pill buttons (`prompt-acts`); the old handoff bars
are sheet heads; army-rule and mission choices in the Command sheet (Oath of Moment, Beacon, Burden of Trust, Orders,
WAAAGH!, Deathstrike) are grouped sections with chip picks (`opt-card`); Crushing Impact is one stratagem card
(`crushCard` in `chargePanel.tsx`); redeploy and Risen Rubricae are tick rows; the stratagem card (`StratUse.tsx`) is a
surface card with an accent pill button and a plain switch; the bot's turn bar has a tonal Faster pill. The cssAudit
baselines went down with it: inline styles 342 to 135, `!important` outside skins.css 113 to 93, raw hex 305 to 260.
- Top-level: the tab bar is on every top-level screen (`TabBar.tsx`, App's `tabbed()`): Armies, Battles
  (`BattlesScreen.tsx`: the battle in progress, New battle, History with a filter and Edit), Tabletop, Damage lab,
  Settings. Tabletop and Damage lab end above the bar. Home, New battle (`BattleSetup.tsx`: armies as rows, the
  settings as rows that open native pickers, the layout in a sheet), Settings (`SetRows.tsx`: `PickRow`, `Toggle`) and
  the army screen (hero, Detachment card, rows with points, a ··· menu with Duplicate, Reset, Delete) follow p1-*.
- Battle: round pill as "Round 2, Movement / Your turn", the phase steps above the end button, tool tiles (CP, Mission,
  Undo, More; Idle moved into the menu), the picked unit's head with a close button. Sheets with a unit header
  (`.sheet-head`: picture, name, what it does, close): shoot target list (`N models, X" away`, "Or tap a ringed unit on
  the map"), weapons (target, its T/Sv/Inv/W/Models tiles, one switch per weapon, profile segments, Hit / Wound / Save /
  Damage chips, "Fire N attacks"), fight (melee weapon rows, a radio where a model chooses), charge (head, "Charge
  distance"), Command phase (title, phase steps, Combat Doctrine as a segmented control, Battle-shock section), battle
  formation (ticked rows with points, "In Reserves X of Y pts"), deployment (picture tiles in a row), menu (grouped
  rows, AI difficulty, the settings folded under one Settings row, Exit in red), stratagems (Now / Later / Core rows
  with the cost, a row opens its card), mission card (both totals, the primary as rows with VP), datasheet (plain
  titles, one stat strip), end of battle (a full page: winner, score, totals). The tools hide while a unit is at work.
- Later the same day: Settings > Map (the mats as pictures, switches for deployment zones and objective areas) and
  Settings > Army emblems (a radio list with a preview) are pages of their own in the skins; the move sheet has the
  Move and Turn controls side by side; the dice tray marks the current step; the attack report is a card at the
  bottom; icons are Framework7 Icons (MIT, filled, `iconsF7.ts`; the line set in `Icon.tsx` covers the names it lacks); from
  1000px the tab bar stays the floating bar at the bottom (the sidebar was dropped on 18 Dec 2026) and the battle header is one row. The weapons sheet
  shows the old version's estimate again: each weapon's average models slain and a total above Fire (share of the
  unit, wounds through the saves). Pistols: a note says a model fires its pistols or its other guns, not both (24.07).
- Versions: branch `next` holds the new version; `deploy.yml` on main builds it to `/next/` (`VITE_CHANNEL=next`,
  which adds a link back to the old version in Settings) beside main at the root, and `deploy-next.yml` re-runs that
  deploy on every push to `next`. Both share the device's saves (same origin). An unset skin opens as iPhone, or
  Android on an Android phone.
- Android: Material 3 shapes over the same layout (navigation bar with the active pill, outlined segmented buttons with
  a tick, Material switches, small accent section labels, separate cards). iPhone light: the segmented pill is white.
- Not built (differs from the mockups): the board does not zoom to the picked unit and there is no "Objective in
  reach" hint line on it; the Advance roll keeps the short centred dice and its Move / Re-roll buttons stay in the
  move sheet; dice faces in the attack tray show numbers, not pips; the charge sheet shows the total, not the two dice
  (the engine keeps only the total); the accent has 5 colours, the mockup 8; tab and tool icons are outlines, the
  mockups fill the iPhone ones; the Tabletop play page and the Damage lab keep their own layout (owner decisions on
  both: one ledger, everything on one phone screen), only their titles and groups follow the skin; "Auto place" in
  deployment is not added (owner decision: no automatic deploy buttons).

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

## 2. The design: one structure, two skins

How it came to this (5 Dec 2026): the owner first saw three looks (A Native, B Datacard, C Imperial), then asked for
one "like an app from Apple", drawn after two screenshots of iOS 27 Settings (**P1**). Then: "throw away the old ones,
keep only the Apple one", "keep A", and "A and Apple like Android and iPhone, switchable in Settings", with everything
themed: pictures, the map and every effect. B and C are dropped (git history has their mockups). After seeing the
effects in the skins' colours the owner kept today's effects ("I like the old effects"), and picked Ash wastes as the
map.

So the app has **one structure and two skins**: **P1** (iPhone, after iOS) and **A** (Android, after Material 3).
The skin changes colours, type, corners, bars and buttons, never where a thing is or what it does.

Mockups, in `docs/images/redesign/`, 1x (the review page has them at 2x): `<skin>-<screen>-<light|dark>.jpg`, skin
`p1` or `a`.

| Group | Screens |
|---|---|
| Lists and settings (light and dark) | `home` (and `home-*-e2`, `-e3`: emblem styles), `army`, `datasheet`, `setup`, `settings`, `emblem` (Settings > Army emblems), `photos`, `tabletop`, `lab`; `army-light-accent` (accent colour "Army"); owner tools on: `army-admin-light`, `datasheet-admin-light`, `settings-admin-light` |
| Battles and the start of a battle (light and dark) | `history` (Battles tab), `formation` (Reserves declared before deployment), `deploy`, `menu` (the battle menu) |
| One battle turn (dark; the board is the same in both themes) | `battle`, `move`, `target`, `weapons`, `dice`, `report`, `charge`, `fight`, `strat`, `command`, `mission`, `end`, `map` |
| Rolls (dark) | `charge` (made), `charge-fail`, `advance`, `fight-dice`, `shock` (Battle-shock) |
| Tablet, 768 x 1024 (light and dark) | `tab-army`, `tab-battle` |
| Desktop, 1440 x 900 (light and dark) | `desk-home`, `desk-setup`, `desk-army`, `desk-battle`, `desk-settings` |
| Other | `p1-icons.jpg` (icon set I5), `emblems.jpg` (E1, E2, E3 side by side) |

Every datasheet mockup is the real Intercessor Squad (`SM.json`) in the official order. The battle mockups tell one
turn with the engine's numbers (below, "One turn").

### The structure (both skins)

- **A tab bar** at the bottom of the top-level screens: Armies (today's Home list), Battles (new battle, the battle in
  progress, history), Tabletop, Damage lab, Settings. P1: a floating glass pill. A: Material's navigation bar with a
  pill behind the picked icon. Pushed screens (an army, New battle, a battle) have a back button instead (P1: round
  glass; A: a plain arrow in the top app bar).
- **One primary button per screen, at the bottom** (Start battle, Add a unit, Done), in the thumb's reach.
- **Grouped lists** for everything that is a list or a setting: a title, an optional grey second line, a grey value on
  the right, a chevron (P1) or none (A); a setting opens its own screen or sheet, not a row of chips.
- **Sheets from the bottom** for anything picked on the battle screen, with a grab handle, never over the main button.
- **The datasheet opens in place** (owner: "not another page, it stays on the same page"): tapping a unit expands its
  datasheet under it, tapping again closes it. In battle it is the unit sheet at full height. **It fits one phone
  screen**: weapons with two profiles get one name row and a row per profile, abilities show three lines and open on
  tap, keywords are chips.
- **Each section of an army has its own "+"** (Characters, Battleline, Other; 44 px hit area), as the builder's `ab-add`.
- **Nothing comma-joined** (owner: keywords "in boxes", faction and detachment "as separate pieces, not written
  together with commas"): keywords are chips; the army header shows faction, detachment and battle size as separate
  chips; no `·` or comma lists in labels. Sentence case, numbers in tabular figures.
- **Points stand out**: a row's points are a 20 px number with "/ 1000 pts" under it; the army header shows them at
  34 px. **No per-category points bar** (owner: "just the name and general info").
- **Round army emblems**, no square box: E1 a circle in the army colour with the emblem white, E2 the emblem alone in
  the army colour, E3 a white circle with the emblem black (today). E1 and E2 need a cut-out (alpha = 255 minus
  lightness) used as a CSS mask. The emblem is the round faction symbol beside each army (army list, army screen
  header, New battle, the score pill in battle): it tells the armies apart at a glance. **The player picks the style in
  Settings > Look > Army emblems** (owner, 5 Dec 2026, "let me choose it in Settings"; `emblem` mockup); the default
  is open (E1 proposed).
- **The detachment is shown with the army** (owner, 5 Dec 2026: "Home should show the detachment"; "the army screen
  should stress the detachment and the Force Disposition"): each Home row has the faction and the detachment as two
  chips; the army screen has a Detachment group right under its header: the detachment with its DP (opens the
  detachment picker), and the Force Disposition as a segmented control of the options the detachments give
  (`listDispositionOptions`, stored in `list.disposition` as the builder does today), with the note "Sets your primary
  mission and the maps". Gladius Task Force offers Priority Assets or Take and Hold.
- **Unit photos keep their white backgrounds** (owner: "no need to cut the models out, keep them on white"): a 44 px
  picture with a 10 px corner (P1) or 12 px (A) on a white tile, in both themes.
- **Portrait first** at 390 x 844; the installed app asks for portrait. Light and dark follow the phone (`theme.ts`).

### Settings (new screen, a tab)

- **Look**: Skin (iPhone, Android; the first start picks the phone's own kind from the user agent, then it is the
  player's choice), Appearance (Automatic, Light, Dark: today's `theme.ts`), Map (below), Army emblems (Colour
  circle, Emblem only, White circle: E1 to E3).
- **Accent colour**: Blue (default), Army (the army's own colour on its screens), Indigo, Purple, Pink, Orange, Green,
  Graphite. White text on each passes 4.5:1 (Blue `#0071E3` 4.70, Indigo `#5856D6` 5.65, Purple `#8E44C9` 5.50, Pink
  `#D1235F` 5.10, Orange `#B84A00` 5.23, Green `#1E7A34` 5.40, Graphite `#5A5A5F` 6.86). On a dark cell none of them
  passes as text (2.1 to 3.6), so tinted text in dark mode is the accent mixed toward white until 4.5:1
  (`readableOnDark`), and light-mode Blue text uses `#0066CC`.
- **Battle**: these rows of today's battle menu (`GameScreen.tsx`, the menu sheet) move here: Attack reports, Combat
  and shooting resolution (shown as "Dice"), Tips for a first battle, Sound. AI difficulty stays with the battle, as
  today: it is chosen in New battle (`prefs.level`) and can be changed in the battle menu. The battle menu (`menu`
  mockup) keeps Undo, Tape measure, Mission rules, AI difficulty, a Settings row and Exit to home (the battle is
  saved). There is no "Live map" row (no such setting exists). The Idle tactic stays in Settings (owner decision).
- **Owner tools** (only with owner tools on): Photos. **The admin mode stays as it is**: `IS_ADMIN`, `PHOTO_EDIT`,
  `?admin`, the Photos page and its publish, `dt-emblem`, `Portrait`'s `editable`, `ModelPictures`, paste. Only its look
  follows the skin (`army-admin`, `datasheet-admin`, `settings-admin`, `photos`).

### Tokens

P1 (every pair checked: text 4.5:1 or better):

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F2F2F7` | `#000000` | screen ground |
| `--cell` | `#FFFFFF` | `#1C1C1E` | grouped lists, cards, sheets |
| `--cell-2` | `#E9E9EB` | `#2C2C2E` | segmented control track, quick-action buttons |
| `--text` | `#000000` | `#FFFFFF` | |
| `--text-2` | `#6C6C70` (5.23 on cell, 4.69 on bg) | `#98989F` (5.94 on cell) | second lines, values, notes |
| `--sep` | `#C6C6C8` | `#38383A` | hairlines (0.5 px), inset to the text |
| `--chev` | `#B8B8BD` | `#5A5A5F` | chevrons (decoration; the row is the control) |
| `--tint` | `#0066CC` (5.57 on white) | `#2997FF` (5.64 on cell) | links, tinted text, the picked tab |
| `--fill` | `#0071E3` | `#0071E3` | filled buttons, white text 4.70 |
| `--danger` | `#D70015` | `#FF6961` | destructive rows, alert badges |
| `--glass` | `rgba(255,255,255,.72)` | `rgba(44,44,46,.72)` | glass buttons and the tab bar, `backdrop-filter: blur(20px) saturate(1.8)` |

Apple's system blue `#007AFF` is not used for text or filled buttons (4.02:1 with white).

A (Material 3, the blue seed scheme of the Material Theme Builder):

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#F9F9FF` | `#111318` |
| `--cell` | `#EDEDF4` | `#1D2024` |
| `--cell-2` | `#E2E2E9` | `#33353A` |
| `--text` / `--text-2` | `#191C20` / `#44474E` | `#E2E2E9` / `#C4C6D0` |
| `--sep` / outline | `#C4C6D0` / `#74777F` | `#44474E` / `#8E9099` |
| `--tint` = `--fill` (primary) | `#415F91`, text on it `#FFFFFF` | `#AAC7FF`, text on it `#0A305F` |
| secondary container / on it | `#DAE2F9` / `#3E4759` | `#3E4759` / `#DAE2F9` |
| `--danger` | `#BA1A1A` | `#FFB4AB` |

Differences of A from P1, all in one override sheet: no glass (solid surfaces, Material elevation shadows); list rows
are separate tiles 2 px apart, 20 px outer corners, 4 px inner, 56 px high, no chevrons; group titles 14 px in the
primary colour; top app bars with the title on the left (22 px regular), large titles 28 px regular; buttons 40 px
(56 px for the primary) fully round; the "+" is a 40 px secondary-container circle; chips outlined, 8 px corners.

Type: the phone's own font, nothing downloaded: `-apple-system, system-ui, "Segoe UI", Roboto, "Noto Sans Thai",
sans-serif` (SF Pro on an iPhone, Roboto on Android; SF Pro is never shipped: Apple licenses it for Apple platforms
only). Barlow and Barlow Condensed go, the datasheet included. P1 sizes: body 17, second lines 15, notes 13, group
titles 20 bold, header card 28 bold, large titles 34 bold, 11 to 12 only for the tab bar and the phase stepper. A: body
16, second lines 14, titles 22 and 28 regular. Corners: groups and cards **12 px** (owner: the 22 px corners "looked
odd"), pictures 10, the battle sheet 20; A as above. Rows at least 52 px (P1) / 56 px (A). Spacing on the 4 / 8 / 12 /
16 / 20 / 24 / 32 / 48 scale.

**Army colours:** the Tailwind colours in `factionColors.ts` are replaced by deeper ones from each army's paint scheme,
e.g. Space Marines `#234C9A`, Orks `#4F7A28`, Thousand Sons `#1F6F78`. White on each must reach 4.5:1; two factions that
often meet must differ in lightness, not only hue; `glow` is dropped. On the board the token colours come from the
dark palette in both themes (the mat is dark).

### Icons (I5 for P1, Material Symbols for A)

P1: **Framework7 Icons** (`framework7-icons`, MIT), drawn after SF Symbols (which may only be used on Apple
platforms): back `chevron_left`, chevron `chevron_right`, armies `shield_lefthalf_fill`, battles `flag_fill`,
tabletop `rectangle_stack_fill`, damage lab `chart_bar_fill`, settings `gear_alt_fill`, history `clock_fill`, menu
`line_horizontal_3`, undo `arrow_uturn_left`, stratagem `bolt_fill`, mission `doc_text_fill`, move `move`, shoot
`scope`, charge `hare_fill`, fight `burst_fill`, dice `cube_fill` (no die in the set: the weakest match), objective
`flag_circle_fill`, turn left / right `arrow_counterclockwise` / `arrow_clockwise`, map `map`, add `plus`, close
`xmark`. A: **Material Symbols Rounded** (`@material-symbols/svg-400`, Apache-2.0) with the same meanings (`rotate_left`,
`rotate_right`, `map`, a joystick, `keyboard`). Not Lucide (the shadcn/ui default).

How: keep `Icon` and its 79 names; `ICONS` holds two drawings per name (one per skin), copied into the file (no npm
dependency); `Icon` reads the skin and the viewBox per drawing (Framework7 56, Material 960 with a -960 top). Add
`src/ui/icons/LICENSES.md`. An icon in a button always has a text label or an `aria-label`.

### The battle screen

The board fills the screen, as a map app. On top, on the board: a menu button (left), a pill with round, phase and
"Your turn" (middle), a pill with the two scores and their colour dots (right). Everything to press is in one sheet at
the bottom with three heights: peek (the phase and the primary button), half (the picked unit: picture, name, models,
wounds, Move; Normal / Advance / Stay as a segmented control; the one-line tip; the phase stepper; the primary button
with "2 of 5 moved"; Stratagems (with CP), Mission, Undo, More), full (the datasheet). The tip never covers a button.

**One turn** (the mockups `move` to `end`; every number is the engine's, 11e only):

| Screen | What it shows |
|---|---|
| `move` | joystick and turn dial: the farthest model moved 5.7" of 6", the unit turned +28°; Cancel, Done |
| `target` | both Boyz units ringed with their distances (Boyz #1 7.0", Boyz #2 15.3"); the list with T5, Sv5+, W1 |
| `weapons` | Bolt rifle (Saturation A2 S5 AP-1 D1 / Focused fire A1 S6 D2) and Grenade launcher (Frag / Krak) as chips; no Rapid Fire at 15.3"; Bolter Discipline: hit on 2+ |
| `dice` | the three steps: 18 hit dice, 15 hits; 15 wound dice at 4+, 8 wounds (Command Re-roll 1CP on its own row); 8 saves at 6+, 2 saved |
| `report` | 6 Boyz destroyed, 4 left; the dice per step |
| `charge` | 11e order: roll 2D6 first (4 + 4 = 8"), then the enemy units within 12" that the roll reaches (Boyz #1, 7.0" to its base; Boyz #2 is 15.3" away, so not listed) |
| `fight` | Knives and fists x9 (27 attacks), Power fist x1 (Sergeant); [LANCE] from Might of Angels |
| `strat` | Gladius (Armour of Contempt, Adaptive Strategy, A Worthy Death, Storm of Devastation, Might of Angels) and Core stratagems with their CP |
| `command` | +1CP; the combat doctrine (Assault, Devastator, Tactical, each once a battle); Battle-shock tests; the two Secondary cards drawn (No Prisoners, Secure No Man's Land, as `missions.json` words them) |
| `mission` | primary by pairing: Gladius Task Force offers only Priority Assets or Take and Hold, so Priority Assets vs the Orks' Take and Hold = Secure Asset (the bot has Inescapable Dominion; `primaryFor`), with its four scoring rows as `missions.json` words them; VP caps 45 total, 15 a round |
| `end` | a real bot game (Space Marines against Orks, the presets, seed 8, Tactical secondaries): 68 to 31; Primary 45 / 9, Secondary 13 / 12, Battle Ready 10 / 10, points destroyed 687 / 419, units destroyed 7 / 2, unit of the battle Redemptor Dreadnought (as `tally` in `Hud.tsx` counts them) |
| `map` | the map picker: Ash wastes, Mars, City, Plain (below) |

The 8 : 0 score on the battle screens is illustrative. The Damage Lab mockup is a real `runLab` (Intercessor Squad,
bolt rifles and grenade launcher, against 10 Boyz at 12", stationary, 1000 trials): 46% of the Boyz' wounds on
average, 5.5 Boyz, most often 25% to 67%.

**Rolls** (owner, 5 Dec 2026: "the dice screens too: the charge roll and the like"): every roll a player makes gets
the same sheet: big dice, the total in green (made) or red (failed), what it was rolled against, and the Command
Re-roll as a button with its cost (a person spends their own CP: owner decision). Two dice that are added up are drawn
plain; only the total is green or red.

| Screen | What it shows |
|---|---|
| `charge-fail` | 3 + 2 = 5": Boyz #1 (7.0") too far; No charge, or Re-roll 1CP (a Command Re-roll throws both dice again) |
| `advance` | Assault Intercessor Squad: M 6" plus one D6 rolled before it moves, 4: 10" this move; after an Advance it cannot charge or start an action, and shoots only [ASSAULT] weapons |
| `fight-dice` | Knives and fists, 9 models x 3 = 27 attacks at WS 3+ against Boyz #1: 16 hits; the power fist (3 attacks) next |
| `shock` | the Orks' Command phase: Boyz #2 at 4 of 10 models (below half strength) tests 2D6 against Ld 7: 2 + 3 = 5, battle-shocked (OC -, no stratagems on it, no actions, Fall Back only as a Desperate Escape) |

The dice values of the roll screens are picked for the pictures, not from a game.
**Joystick and turn dial (new)**: in Movement a picked unit shows a joystick (128 px; dragging moves the whole unit,
the bar shows the farthest model's distance against its Move) and a turn dial (drag, or the +-15° buttons) beside it;
Done commits, Cancel puts it back. Dragging on the board still works. **Turning needs no new engine call**: a turn
about the unit's centre is a move whose paths follow the arc, checked and made by `validateMove` / `commitMove` (kind
'normal', each model's path counts). Checked on three games (seeds 3, 7, 11): an Intercessor Squad turned 15°, 28° and
45° with 1.5" forward was valid every time, farthest model 1.97", 2.36" and 2.99"; the 28° turn committed and moved
every model. Today's turn buttons (`rotateUnit`, `turnUnit`, 15° a press) stay for vehicles and single models.

### The map: a tabletop

The owner: "like a real tabletop, a pretty map, not empty; or let me choose the map". The board draws:

- the **mat** with the game's ground texture in three colours: Ash wastes (`#5B5446`), Mars (`#8C4A2C`), City
  (`#3E4349`); or **Plain** (today's flat board, for slow phones);
- the **official terrain plates** (the webp images `plateFor` uses) with a drop shadow, clipped to their outline;
- **walls and boxes as `buildTerrain` builds them**, not as the raw layout traces them (owner, with a screenshot of a
  stepped ruin: "make this a square box"): walls in stone colours per mat, boxes drawn as `Board.tsx` draws `t.box`
  (shadow, block, ribs, lit rim);
  built (6 Dec 2026): `STONE` in `Board.tsx` gives the walls, boxes and low obstacles one stone colour set per mat
  (they were green walls and orange obstacles);
- the logo (owner, 6 Dec 2026): a grey helmet with black glasses on a white tile; `public/icon.svg` (favicon, sidebar
  brand; a 160 px picture inside the SVG) and `icon-48/96/180/192/512.png` are all made from the owner's picture.
- layout maps (owner, 6 Dec 2026, "match the format"): `LayoutPreview` draws every map 200 px or wider as the
  format card (1" grid, zone watermarks in each zone's middle, objective tokens with icons, obscuring marks); the
  distances, coordinates and edge ticks show only with `showMeasurements`; the 64 px thumbnails stay plain.
- 40 mm objective tokens; a soft shadow under each model token; the table edge dark.

Settings > Map opens the picker (`map` mockup) and sets the map for every battle; **Ash wastes is the default**
(owner, 5 Dec 2026). The mats are drawn once per battle
(a canvas, as `groundTexture` in `Board.tsx` draws the ground today), so the extra cost is the plate images: time a frame on a throttled phone-sized
run (`verify`); Plain stays one tap away for a phone that lags.

Measured (5 Dec 2026, headless Chromium, 390 x 844 at 2x, CPU slowed 4x): today's board while zooming 16.7 ms a frame,
no frame over 33 ms (slowed 6x: 17 ms, 2 of 182 over); the mockup's tabletop redrawn every frame (SVG plates, walls,
boxes and drop shadows) 18 to 19 ms, about 3% of frames over 33 ms; Plain 16.7 ms, none over. So: draw the mat and the
plates once into an image, no SVG drop shadow redrawn per frame, Plain one tap away. Not a real phone, and iOS Safari
was not checked (no WebKit in the test machine).

### Effects

The battle effects stay exactly as they are today in both skins: shapes, sizes, timing and colours (owner, 5 Dec 2026:
"I like the old effects, the new ones not really", after mockups that drew them in each skin's colours). `BattleFx.tsx`
is not touched by this plan.

### Desktop (1000 px and wider)

- P1: a 232 px sidebar (as macOS apps) with the tab bar's items; A: a 96 px navigation rail with pill icons.
- Home, New battle and Settings: a centred column (`desk-home`, `desk-setup`, `desk-settings`).
- Army screen: the list in a 400 px column, the picked unit's full datasheet beside it (`desk-army`).
- Battle: the board on the left, a 400 px panel on the right (phases, the picked unit, target chips, weapons, the
  Bolter Discipline tip, Fire, the battle log) (`desk-battle`). Keys (new): drag to move, Q and E turn 15°, wheel
  zooms, Esc cancels; shown as chips on the board.
- Tablet (768 px, portrait): the phone layout, wider (`tab-army`, `tab-battle`).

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
  its LICENSE; write `DESIGN.md` (both skins' tokens, sizes and components from section 2, the do / do-not list) and make the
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

- Build what the approved mockups show, in both skins. A screen with no mockup yet (History, deployment and
  Reserves, the battle menu, tablet widths, desktop screens other than army and battle) gets one first, in both skins,
  at 390 x 844 portrait, and the owner approves it before it is built (the owner allowed the structure to be redone on
  5 Dec 2026, pictures first).
- **11th edition only** (owner: "exactly 11e, no 10e rules mixed in"): every rule name, number and word a screen shows
  comes from the game data the engine uses (`public/data/factions/*.json`, `data/missions.json`, `data/stratagems/`),
  never from memory. The mockups were checked this way (section 2, "One turn").
- **The datasheet keeps the official card's structure, in both skins** (owner, 5 Dec 2026: first "keep the
  Datasheet as before ... the structure about the same, because I want it like the official one", then "adjust the
  datasheet to match", then "it stays on the same page"): `DatasheetView` and `UnitView` in `src/ui/Sheet.tsx` keep
  their order on every screen that shows them (builder, battle, Damage Lab): the stat row M T SV W LD OC (with the
  invulnerable save when there is one), the ranged and melee weapon tables with the Range A BS/WS S AP D columns and
  each weapon's keywords, the ability sections in the card's order, the keywords. Colours, type and boxes follow the
  chosen skin (the `datasheet` mockups show how; two-profile weapons get a name row, abilities open on tap). No
  section is moved, merged or dropped. It opens in place
  under its unit (section 2). Its styles move into `src/ui/styles/datasheet.css`. Every phase that touches it shows a
  before / after screenshot of one datasheet (builder: open a unit, "Datasheet Profile & Rules").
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
3. Fonts: every screen, the datasheet included, uses the system font stack of section 2 (nothing to download).
   Remove the Google Fonts `<link>`s from `index.html` and `fonts.googleapis.com` / `fonts.gstatic.com` from `csp()`
   in `vite.config.ts`. Check the built `dist/index.html` CSP.
4. Install the K1 skill and add `DESIGN.md` at the root: both skins' tokens, sizes, type, icons and components
   (section 2), and section 1's tells as the do-not list.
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
   space `--sp-1..8` = 4, 8, 12, 16, 20, 24, 32, 48 px; radius 8 (tiles), 10 (pictures), 12 (groups and cards),
   20 (sheets), `--r-pill` 999 (the A skin sets its own values for the same names, section 2);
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

### Phase 2: the two skins (tokens, type, the tells)

1. Write P1's values (section 2) into `tokens.css`, light and dark, keeping existing token names where they mean the
   same thing; A's values go in one block under `[data-skin="android"]`, overriding the same names (the mockups do
   the same with one override sheet). The skin is a setting next to the theme in `theme.ts`: stored on the device,
   first value from the user agent (Android or not), set on `<html data-skin>` before the first paint.
   Remove the "older names some screens still use" aliases (`--ink`, `--card`, `--serif` ...) by renaming their uses.
2. The army's colour: the screen root of the builder, setup and battle sets `--army` from `getFactionTheme`
   (`factionColors.ts`); `--army-ink` is the same colour mixed toward `--text` until it passes 4.5:1
   (`readableOnDark` exists for this). Both skins use it for the emblem (E1 or E2), and as `--fill` / `--tint` only
   when the player picks the accent "Army" in Settings.
3. Remove the tells, screen by screen: `text-transform: uppercase` and tracked `letter-spacing` go (labels in sentence
   case, set in the display face or weight instead); dot-joined meta lines become two spans with a gap (no `·`);
   chamfer `clip-path`s, HUD corner brackets, slanted bars, dashed boxes, left colour bars, glows and the "VS" coin go.
4. Army colours: replace the values in `factionColors.ts` (section 2, "Army colours"); drop `glow`; a test
   checks white on every `primary` is 4.5:1.
5. Icons: give every entry of `ICONS` in `Icon.tsx` its Framework7 and its Material drawing, keeping the 79 names;
   the icon sheet (all 79 at 20 and 28 px, both skins, dark and light) is the screenshot to compare; the licence notes.
6. The shared components, each one file, each replacing what does the same job today (search first: `rows.tsx`, the
   `.seg` and `.chip` classes, the sheets in `GameScreen.tsx`): `List` and `Row` (grouped list, row with tile or
   picture, second line, value, chevron), `BackButton` (44 px), `TabBar`, `BottomSheet` (grab handle, three heights),
   `Segmented`, `Toggle`, `Chip`. Each reads the skin only through tokens and the `data-skin` selector, never a prop.
   `backdrop-filter` (P1 only) is the one costly effect: measure a frame on a phone-sized throttled run (`verify`) and
   fall back to the solid `--cell` colour if it lags.

Done when: the audit shows `uppercase` 0 (or only where the owner kept it), no `·` in visible labels (grep the TSX),
contrast of every token pair 4.5:1 in both skins (a small test that computes it from `tokens.css`), screenshots in
both skins and both themes.

### Phase 3: the battle screen

1. Extract from `GameScreen.tsx` (4,750 lines) only what this phase restyles, each to its own file:
   `BattleTopBar.tsx` (VP, round, menu), `BattleActionBar.tsx` (tip line, phase stepper, primary button, Strat,
   Mission, Undo, More). No game logic moves; props in, callbacks out (`docs/05-tech-debt.md` S7 asks for this split).
2. Build the battle screen of section 2 in both skins, screen by screen as the "One turn" mockups show it (target,
   weapons, dice, report, charge, fight, stratagems, command, mission, end). The coach tip (`Coach.tsx`) moves into
   the tip line: it may ring a control but never covers a button.
3. The unit sheet: three heights (peek, half, full) with a grab handle, dragged or tapped; the board stays usable above
   the peek height. Keep `isMobileScreen` behaviour for the army-buff cards (`ui` skill pitfalls).
4. Undo, Idle and the stratagem prompts keep their rules (`ui` skill: undo, `stratReaction` waits).
5. The tabletop map (section 2): the three mats and Plain in `Board.tsx`, the plates as `plateFor` lays them, walls
   and boxes from `buildTerrain`; Settings > Map. Time a frame with and without the plates on a throttled run.
6. Joystick and turn dial (section 2): the dial builds arc paths about the unit's centre and sends them through
   `validateMove` / `commitMove` (no new engine call; a test: a 28° turn of a 10-model unit is valid and moves every
   model), then the controls. Stop and show the owner the joystick on a real phone before polishing it.
7. The roll sheets (section 2, "Rolls"): charge, Advance, Battle-shock and the hit, wound and save tray, each with its
   Command Re-roll button where the rules allow one.

Done when: on a 390 x 844 screen every battle action is in the bottom 40% of the screen (measure the bounding boxes of
the bar's buttons); nothing overlaps the primary button in any phase of a bot-vs-bot run (check each phase's
screenshot); `npx vitest run src/ui` and `hooksOrder.test.ts` pass; a full bot game still plays to the end on the page.

### Phase 4: the other screens

In this order, one commit each, screenshots before and after: the floating tab bar and the Armies tab (as the
approved mockup), the army screen (approved mockup), New battle (approved mockup), then, each after its own mockup is
approved: Battles (in progress, history), Tabletop, Damage Lab, Settings (with the battle menu's settings moved
into it and the admin Photos row), the map picker, sheets and menus. One back control everywhere: one icon button,
44 px, top left, `aria-label="Back"` (P1 the round glass one, A the plain arrow). `App.tsx` keeps its
`screen` state; the tab bar only sets it. The army screen keeps the section "+" buttons and opens a datasheet in
place (section 2).

Done when: each screen's screenshot at 390 px shows no text cut, no sideways scroll (script: every element's right
edge within `clientWidth`), every control 44 px or an owner-approved exception.

### Phase 5: tablet and desktop

At 1000 px and wider, as the `desk-army` and `desk-battle` mockups: the tab bar becomes a sidebar (P1) or a rail (A);
the army screen shows the list and the picked unit's datasheet side by side; the battle screen puts the unit sheet's
content in a 400 px right-hand panel beside the board, with the battle log under it; Home and setup are a centred
column of at most 720 px. Keys on the board: Q and E turn the picked unit 15° (the same arc paths as the dial), Esc
cancels. Container queries let the same unit card fit the column and the phone. Tablet gets its mockup first.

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
