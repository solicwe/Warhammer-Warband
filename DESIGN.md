# Design

The look of Warband, approved by the owner on 5 Dec 2026. The full spec (tokens of both skins, sizes, type, icons,
components, the battle screen, the map) is section 2 of `docs/06-frontend-plan.md`; the target pictures are in
`docs/images/redesign/` (`p1-*` iPhone, `a-*` Android). Every phase compares its screenshots with them.

## Skins

| Skin | `<html data-skin>` | Where |
|---|---|---|
| iPhone (P1) | `ios` | `src/ui/styles/skins.css` |
| Android (A) | `android` | `src/ui/styles/skins.css` |

The other files of `src/ui/styles/` (`tokens.css` first, `index.css` imports them in order) hold the layout both skins
share; `skins.css` comes last and gives each skin its colours, type and shapes. The Classic look was retired on
6 Dec 2026 (0.1.0-alpha).

The skin is stored on the device (`theme.ts`, `Skin`), starts as the device's own (iPhone on Apple, Android
elsewhere) and is changed in Settings > Look. A skin changes colours,
type, corners, bars and buttons, never where a thing is or what it does. The battle effects (`BattleFx.tsx`) are the
same in every skin.

## Do

- Grouped lists, sentence case, the phone's own font, numbers in tabular figures.
- Separate pieces (chips) instead of comma or dot lists: keywords, faction, detachment, a unit row's second line.
- Round army emblems, E1 (army-colour circle, white emblem) by default.
- Text 4.5:1 against its background in both themes; touch targets 44 px.

## Do not (the tells of section 1 of the plan)

Forced capitals and wide tracking, chamfered corners and corner brackets, glows, gradients as decoration, dashed boxes,
left colour bars, `!important` (the audit test `src/ui/cssAudit.test.ts` only lets these counts go down).
