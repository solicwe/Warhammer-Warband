# Design

How Warband looks and behaves. One look for every screen and device: an iPhone app, dark or light, with one blue for
"press this". A new shape, colour or size for something that is already in this file is a bug.

Where it lives: `src/ui/kit.tsx` holds the parts every screen is built from, `src/ui/styles/` their looks: every colour is
named once in `tokens.css`, the parts are in `kit.css`, then comes one file per group of screens (`index.css` lists them
in order). A screen file only places the parts; it does not restyle them.

## Colours

| Token | Light | Dark | For |
|---|---|---|---|
| `--accent` / `--on-fill` | #0066CC / #FFFFFF | #2997FF / #001A33 | the one main button, what is picked, links |
| `--accent-soft` | #E5F0FC | #0A2540 | a quiet main button, the ground of a picked tile |
| `--bg`, `--surface`, `--surface-2` | #F2F2F7, #FFFFFF, #F2F2F7 | #000000, #1C1C1E, #2C2C2E | page, sheet, a thing on the sheet |
| `--raised` | #FFFFFF | #2C2C2E | what floats over a page: a menu, a message |
| `--line` | #E5E5EA | #38383A | hairlines |
| `--text`, `--text-2`, `--text-3` | #000000, #3C3C43, #6C6C70 | #FFFFFF, #EBEBF5, #98989F | main, second, small print |
| `--good`, `--warn`, `--bad` | green, amber, red | | a result, a warning, a loss; never decoration |
| `--p0`, `--p1` | the two armies' colours | | rings, lines and scores on the battlefield only |

Text is 4.5:1 against its ground in both themes.

**Grounds.** A control never picks its own grey: it takes `--fill` (a card or a control on this ground) and, inside a card,
`--fill-2`. A page sets them to white on grey, a sheet and the battle panel the other way round, a list hands `--fill-2`
to what stands in its rows. So the same button is right on every ground, in both themes.

## Type

System font, one scale, named in `tokens.css`; a style file never writes a size of its own (`cssAudit.test.ts`):

| Token | Size | For |
|---|---|---|
| `--t-page` | 24 | the title of a page |
| `--t-title` | 18 | the title of a list, a sheet, a dialog |
| `--t-name` | 15 | the name in a row, the main button, a title inside a sheet or panel |
| `--t-text` | 13.5 | the second line, chips, running text |
| `--t-small` | 12 | small print, names on the map |
| `--t-bar` | 11 | the words in the bar, facts on the map; nothing is smaller |
| `--t-score` | 36 | the score at the end, the result of the Damage Lab |
| `--t-input` | 16 | what is typed into: smaller, and an iPhone zooms the page in |

The owner has asked for smaller letters three times (7 and 13 Dec, 27 Dec 2026): never larger again without asking. Nothing is
in capitals that is not written so on the card.

Two weights beside the plain one, named in `tokens.css`: `--w-title` (600) for titles, the main button and words on the map,
`--w-name` (500) for names, numbers and what can be pressed. Nothing is bolder than that.

## Buttons

| Look | Class | Size | When |
|---|---|---|---|
| Main | `.main-btn` | 50 high, pill, solid blue | the next thing to do; one on a screen, bottom right |
| Main, quiet | `.main-btn.quiet` | the same, soft blue | ending a phase while units can still act |
| Second | `.second-btn` (`.bad`) | 48 high, grey pill, blue word (red: it takes something away) | Cancel, Back, Decline; left of the main one |
| Tool | `.tool-btn` | 50 x 48, icon over a word | the bar's own tools: CP, Mission, Undo, More |
| Chip | `Chip`, in `.chips` | 36 high (44 on a phone), grey pill | a blue word acts at once; a black word picks one or several |
| Segments | `Seg` (`tall`: two lines each) | 44 high (62) | one of two to four |
| Tile | `Tile`, in `.tiles` | 92 wide or more: a picture, its name | one of many told apart by a picture: a map, a faction (`FactionTiles`) |
| Round | `.round-btn` (`.plain`: no ground) | 44 circle, icon only, with a label for readers | back, close, turn, less, more |
| Row | `Row`, `Toggle`, `PickRow`, `Ask` | 52 high, full width | a list, see below |
| Unit | `UnitTile` | 52 high: face, name, one fact | every place a unit is picked |

Rules for all of them: 44 px to touch, 8 px apart, sentence case, a verb ("Fire", "Charge", "Roll"), what it costs or
does in the small second line. A disabled button says why, in that line. No borders, no shadows, no gradients. What is
picked is told by `aria-pressed` or `aria-checked`, and the styles read that: no `on` class beside it.

A phone held upright is laid out 520 px wide and shrunk to fit, every other phone and tablet at 0.89 (`public/viewport.js`, one number each), so 52 px
here is 39 points under the thumb. A computer with a mouse is not shrunk: `tokens.css` and `kit.css` give it smaller letters, rows and round buttons.

## Icons

`src/ui/icons/`, drawn by people, one path each in the colour of the words beside it. Two sets, never mixed for one thing:

- **Pictures** (`drawings.ts`, game-icons.net) stand for things of the game: a phase, a weapon, a Stratagem, an ability, a mission
  card, a section of the army. They come before the words (`icon` of `Row`, `Ask`, `Toggle`, `Chip`, `head`), never instead of
  them, except in the phase bar of a narrow panel. A thing has one picture everywhere: `choose.ts` picks it from the look of the
  weapon or the words of the rule, so new data gets one by itself. Most say what a rule does: a shield for a better save, boots
  for a move, a parachute for Reserves.
- **Signs** (`signs.ts`, Framework7 Icons) stand for what a button does in any app: back, close, less, more, search, undo.

Sizes: 32 in the head of a question, 24 in a row, 22 in the bars and in a list's title, 18 to 20 in a round button or a chip, 15
in the phase bar. No box, no ring, no second colour. A row gets a picture when it helps to tell it from its neighbours or to know
it again in a battle; options of one choice, settings and plain facts stay words.

## Lists and sheets

- **List**: `.list`, one card (corner 14) with hairlines between its rows. `Group` puts its title above it (at most one
  chip or fact on the right) and a note about it below, in grey; `plain` when what follows is not rows.
- **Row**, left to right: a tick when it picks (always on the left), a face, an emblem or an icon, the words (one
  line in 17, or a name with a grey second line in 15), a value or a price, an arrow when it opens something. A row that
  does something at once is blue, one that takes something away is red and asks for a second tap. A button of its own
  stands beside the row (`after`), never in it.
- **Under its row**: what a row shows opens right under it (`Unfold`), one at a time. The row glides to the top and stays in sight;
  a tap on it closes it again. The part lies there whole from the start: the rows below slide off it, or back over it. A unit of the army and the datasheets of a list work this way: no page, no second sheet.
- **Menu**: `Menu`, a box 300 wide at the three dots of a row, for what can be done to that one thing: rows, switches, segments.
  One press does it and the box stays for the next one; only Delete closes it, and what is picked from a list opens a sheet. A plus on
  the right says that a row adds something.
- **Taking away** takes two taps on the same button: the first turns it solid red, a row as a whole ("Tap again", `armed`, `useSure`), the second does it. In
  a menu one press is enough, because the message after it has an Undo.
  Rows that can be deleted are `SwipeRow`s: Edit brings out the buttons of every row, a swipe to the left those of one.
- An army is an `ArmyRow` (emblem, name, faction, Chapter and Detachments apart, points), its emblem alone `Emblem`. How a
  game ended is an `Outcome`, what its two sides have `VsRows` (`GameRows.tsx`).
- Facts under a name are words in the second line, not badges. What is wrong is amber or red text, in the same place.
- **Pressed**, or under a mouse, a row lights up whole, the button beside it too. A card inside a card has no ground and no corners of its own:
  one block, hairlines inside.
- **Sheet**: `Sheet`, one title, one round close button. It closes by a tap outside, Escape, or a finger that pulls it down (from its
  head, or from anywhere while it stands at its top): it follows the finger, what is behind it does not move. Never a sheet over a sheet.

## The battle screen

- **Header**: round and whose turn, the score (press: the mission), the five phases with their pictures, the balance of points.
- **Map**: everything between the header and the bar. Tap a unit, tap where it goes. The camera brings the picked unit
  (and its target) into what the panel leaves free, and glides.
- **Fingers on the map**: one drags it, wherever it begins, unless that is a unit on the move; two zoom about the place between them; two
  quick taps come close, two more show the whole table. A tap may slide 10 pixels. For five seconds after a hand moved it, the camera stays where
  it was put. A map in a sheet (`ZoomBox`) does the same.
- **Panel**: what is picked, its options, nothing else. The name of a unit in it opens the unit's datasheet, the same
  printed card as in the army builder. At most 40% of the height of a phone (62% for a sheet the player
  opened: mission, stratagems, command phase). No scrolling at rest.
- **Bar**: always there, always the same: back or the tools on the left, the main button on the right.
- The stick and the turn dial float over the map, never in the panel (a tablet or desktop puts them in the side column).
- Phone sideways, tablet sideways, desktop: the same pieces, the panel in a column on the right. A desktop also lists there what
  every unit of each army has at the moment (army rules, dice, tokens); everywhere else it is the last list of the Mission sheet.
- Dice, stratagems, missions and every question the game asks open in the same panel. No window over a window.

## The board

`src/ui/board/`, drawn in inches. At rest it shows models, terrain and objectives; everything else belongs to what is picked and goes with it.

- **Words** (`Labels.tsx`, the names and short facts beside units) stay the same size on the glass at every zoom: 13 for a name, 12
  for a fact, white with a dark outline, no frame, no box. One label for a unit, at most three lines, and it steps aside for models. Its place is worked out for
  the whole table, never for the part on the screen: a pan must not move it against its unit (only a unit held by a finger keeps its words in sight). The picked
  unit says what matters to it now ("In cover, Hidden beyond 15""), a target only how far it is, a unit being moved how far it has gone
  ("6.2" of 8"") or, in red, why it cannot stand there. Names of all units appear only when the map is close enough to read them.
- **Signs** (`signsOf`), at most two, small, at a unit's upper right corner: what presses first (Battle-shocked, a target, an action), what it was given (a shield, an
  arrow up or down), hidden or Lone Operative. The moment it is given, its name and what it does stand over the unit for two seconds (`statuses.ts`).
- **Outline**: one thin solid line round a whole unit, never a ring round each model. White is picked, the colour of the side that
  picks is a target, green may act, red cannot stay.
- **Reach**: the ground a unit can get to is one outline, the ground it must keep away from one faint red shape.
- **Sight**: what the picked unit cannot see lies in shade, also from the place it is being moved to (off in Settings, Map). The line
  to a target is solid and thin; there is none from each model.
- **Objectives**: a number in a disc with a ring in the holder's colour, in halves when contested; the score beside it ("8 : 0") only when
  somebody stands there; a gold star when a card wants this one.
- **Ground**: flat tints and thin lines, and only those a card or an army rule in play needs (a deployment zone, table quarters, the
  ground of a Shadow of Chaos). What is drawn is worked out by the same function that decides the rule: a ring of a rule that
  does not exist is worse than none.
- **Colours** over the map are the `--map-*` tokens: the map looks the same in both themes.
- **Effects** write with `Say` (`BattleFx.tsx`), in the same letters.

## The pages

- **A place on the tab bar** (Armies, Battles, Tabletop, Damage Lab, Settings): its title, then the row that starts something
  new, then the lists. Nothing floats over the page.
- **A page opened from it** lies over it (`.sub-page`), and a finger pulls it to the right to go back: `NavHead` (round back button, its name, at most one thing on the right) and, when it leads
  somewhere, a bar at the foot with the second button on the left and the main one on the right, as in a battle.
- A computer shows the same pages wider, with the tab bar in the middle at the bottom; no side bar.

## Motion

One curve (`--ease-ios`), 0.2 to 0.45 s, the same on every page: the five places rise, a page opened from one of them (and a battle) slides in from
the right, a sheet comes from below, a menu out of its button, what belongs to a row grows under it. Each leaves the way it came, once: nothing plays its
entrance again while it closes. Everything
stops with "reduce motion".

## Sound

`src/ui/sound/`. 71 clips mixed from recordings and hand-made sounds (CC0) and three pieces of music by Scott Buckley (CC BY 4.0),
each named in its `CREDITS.md`. To change a sound, swap its file.

- **What is seen is heard.** The board's events make the sounds (`cues.ts`): a gun by its look, a unit by what it is (steps, an
  engine, a heavy tread, jets), an ability by its style. What is new in the data gets a sound by itself. The panels add dice,
  points, a card when the game asks something, a pick, and a press that is hardly there. Looking around and reading makes no sound.
- **Loud to quiet**: guns and wrecks, blades, the turn and the score, dice, presses. Many guns at once are fuller, not louder.
- **Music only in a battle**, far below the effects: one piece, twenty seconds of quiet, the next.
- Two volumes, in Settings and in the battle's menu. The phone's silent switch silences both, and the player's own music plays on.

## Do not

Forced capitals and wide letter spacing, coloured boxed badges, glows, glass, gradients as decoration, cards with a
coloured left edge, emoji, `!important`. `src/ui/cssAudit.test.ts` counts these and only lets the counts go down.
