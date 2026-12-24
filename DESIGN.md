# Design

How Warband looks and behaves. One look for every screen and device: an iPhone app, dark or light, with one blue for
"press this". A new shape, colour or size for something that is already in this file is a bug.

Where it lives: `src/ui/styles/` (`index.css` imports the files in order). Every colour is named once, in `tokens.css`;
`kit.css` holds the shared parts (buttons, rows, sheets), then one file per group of screens.

## Colours

| Token | Light | Dark | For |
|---|---|---|---|
| `--accent` / `--on-fill` | #0066CC / #FFFFFF | #2997FF / #001A33 | the one main button, what is picked, links |
| `--accent-soft` | #E5F0FC | #0A2540 | a quiet main button, the ground of a picked tile |
| `--bg`, `--surface`, `--surface-2` | #F2F2F7, #FFFFFF, #F2F2F7 | #000000, #1C1C1E, #2C2C2E | page, sheet, a thing on the sheet |
| `--line` | #E5E5EA | #38383A | hairlines |
| `--text`, `--text-2`, `--text-3` | #000000, #3C3C43, #6C6C70 | #FFFFFF, #EBEBF5, #98989F | main, second, small print |
| `--good`, `--warn`, `--bad` | green, amber, red | | a result, a warning, a loss; never decoration |
| `--p0`, `--p1` | the two armies' colours | | rings, lines and scores on the battlefield only |

Text is 4.5:1 against its ground in both themes.

## Buttons

| Look | Class | Size | When |
|---|---|---|---|
| Main | `.dock-main` | 50 high, pill, solid blue | the next thing to do; one on a screen, bottom right |
| Main, quiet | `.dock-main.quiet` | the same, soft blue | ending a phase while units can still act |
| Back | `.dock-back` | 48 high, grey pill, blue word | Cancel, Close, Decline; left of the bar |
| Tool | `.dock-tool` | 50 x 48, icon over a word | the bar's own tools: CP, Mission, Undo, More |
| Chip | `.chip-pick` (`.on`) | 36 high (44 on a phone), grey pill | a small action, or pick one or several |
| Segments | `.seg` | 40 high | one of two to four |
| Round | `.round-btn` | 44 circle, icon only, with a label for readers | turn left, turn right, close |
| Row | `.form-row`, `.act-row`, `details.ask` | 52 high, full width | a list: a tick, a switch, a button or an arrow on the right |
| Unit | `UnitTile` | 52 high: face, name, one fact | every place a unit is picked |

Rules for all of them: 44 px to touch, 8 px apart, sentence case, a verb ("Fire", "Charge", "Roll"), what it costs or
does in the small second line. A disabled button says why, in that line. No borders, no shadows, no gradients.

## The battle screen

- **Header**: round and whose turn, the score (press: the mission), the five phases, the balance of points.
- **Map**: everything between the header and the bar. Tap a unit, tap where it goes. The camera brings the picked unit
  (and its target) into what the panel leaves free, and glides.
- **Panel**: what is picked, its options, nothing else. At most 40% of the height of a phone (62% for a sheet the player
  opened: mission, stratagems, command phase). No scrolling at rest.
- **Bar**: always there, always the same: back or the tools on the left, the main button on the right.
- The stick and the turn dial float over the map, never in the panel (a tablet or desktop puts them in the side column).
- Phone sideways, tablet sideways, desktop: the same pieces, the panel in a column on the right.
- Dice, stratagems, missions and every question the game asks open in the same panel. No window over a window.

## Motion

One curve (`--ease-ios`), 0.2 to 0.45 s, things come from where they are pressed or from the edge they live on. Everything
stops with "reduce motion".

## Do not

Forced capitals and wide letter spacing, coloured boxed badges, glows, glass, gradients as decoration, cards with a
coloured left edge, emoji, `!important`. `src/ui/cssAudit.test.ts` counts these and only lets the counts go down.

## State of the move to this file

The battle screen follows it (December 2026). The pages outside the battle still use older buttons (`.btn`); step 3 of
`docs/ROADMAP.md` moves them.
