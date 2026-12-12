# Warhammer Warband

Test your Warhammer 40,000 list before you put it on the table.

Warband is a 40k battle simulator that runs in your phone's browser. Build an army, play it against a bot on the
official tournament layouts, see how many wounds your guns really take off a unit, then bring the same list to a
real game and keep score with the tabletop companion. 11th edition rules, 23 factions, free, no account.

**[Open Warband](https://solicwe.github.io/Warhammer-Warband/)** (works best on a phone held upright, fine on a desktop)

![Warhammer Warband](docs/images/banner.jpg)

> **Alpha (0.1.0).** The rules engine and the bot have been around for a while and are well tested. The screens are
> new in this version, so you may still hit rough edges. [Tell us](https://github.com/solicwe/Warhammer-Warband/issues/new?template=bug_report.yml) when you do.

## What you can do with it

| Build a list | Set up a game | Play it out |
| :---: | :---: | :---: |
| <img src="docs/images/builder.jpg" alt="Army builder" width="230" /> | <img src="docs/images/setup.jpg" alt="New battle" width="230" /> | <img src="docs/images/battle.jpg" alt="A battle against the bot" width="230" /> |

**Play against the bot.** Pick your list and the bot's, a mission and a layout, and play all five rounds. The bot
plays every faction: it goes for objectives, hides in ruins, picks targets by expected damage, uses its stratagems and
its army rules. Easy to Expert. You can also play a friend on one phone, or sit back and watch two bots play.

**Build and check your army.** Datasheets, points, detachments, enhancements and wargear for 23 factions, with the
checks the rules ask for (Leaders, unit limits, enhancements, allies, Detachment Points and unique tags). Incursion up to Apocalypse, all on the 44" x 60"
table. A new unit starts with the loadout most people take in tournament lists.

**Play by the real rules.** Movement, Advance and Fall Back, Deep Strike and Reserves, transports, line of sight and
cover, charges, Pile-in and Consolidate, the whole attack sequence. When the rules give you a choice (a reactive
stratagem, a Command Re-roll, Heroic Intervention) the game stops and asks you. Nothing spends your CP behind your back.

| Damage Lab | Tabletop companion | After the game |
| :---: | :---: | :---: |
| <img src="docs/images/lab.jpg" alt="Damage Lab" width="230" /> | <img src="docs/images/tabletop.jpg" alt="Tabletop companion" width="230" /> | <img src="docs/images/result.jpg" alt="Battle result" width="230" /> |

**Damage Lab.** "Is one squad of Hellblasters enough for that Dreadnought?" Tick the units that attack, pick a target,
set the distance and cover, and the lab plays the real attack sequence a hundred times: average damage, models
killed, the chance to wipe the unit, and what each weapon added, with how much of it is dice luck (two results closer
than the "about ±" are the same). Your list's detachment, enhancements, auras and army rules all run, so the numbers
match what happens in a game; Command Re-rolls and the Detachment's stratagems are two separate switches.

**Tabletop companion.** For a game on a real table: set up the mission and layout, then one page per turn with both
players' CP, the primary scoring and the secondary cards. The official VP caps are applied for you, and the match is
saved after every tap. The tab opens on a history of your saved games; the + starts a new match.

**Missions.** The 45 layouts of the 2026-27 mission deck, primary missions for every Force Disposition pairing, fixed
or tactical secondaries. Every finished battle is kept in History, and you can watch it again as a replay.

| Replay |
| :---: |
| <img src="docs/images/replay.jpg" alt="Replay" width="230" /> |

It has one look, after the iPhone's, light or dark. Everything stays in your browser; nothing is sent
anywhere.

## Factions

| Imperium | Chaos | Xenos |
| :--- | :--- | :--- |
| Space Marines (with Blood Angels, Dark Angels, Space Wolves, Black Templars) | Chaos Space Marines | Aeldari |
| Adeptus Custodes | World Eaters | Drukhari |
| Grey Knights | Death Guard | Necrons |
| Astra Militarum | Thousand Sons | T'au Empire |
| Adepta Sororitas | Emperor's Children | Tyranids |
| Adeptus Mechanicus | Chaos Daemons | Genestealer Cults |
| Imperial Knights | Chaos Knights | Leagues of Votann |
| Agents of the Imperium | | Orks |

Which rules run for each faction: [docs/RULES_STATUS.md](docs/RULES_STATUS.md). Known gaps:
[docs/05-tech-debt.md](docs/05-tech-debt.md). What changed: [CHANGELOG.md](CHANGELOG.md).

## Running it yourself

React 19, TypeScript and Vite, tests in Vitest, Node 22 (`.nvmrc`).

```bash
npm install
npm run dev        # http://localhost:5173 (or the network address it prints, to open it on your phone)
npm test           # the everyday test suite
npm run test:slow  # whole bot-vs-bot games and simulations (takes minutes)
npm run build      # production build in dist/
npm run data       # rebuild public/data from data/raw and data/overrides
```

Start with [ARCHITECTURE.md](ARCHITECTURE.md) for how the code is laid out, [AI_GUIDE.md](AI_GUIDE.md) for step lists
of common changes and [docs/EDITING.md](docs/EDITING.md) for which data file holds which rule. The engine is
deterministic: every game runs on a seeded random number generator, so a game can be replayed exactly.

How strong is the bot? `node scripts/elo.mjs --games 48` plays the current bot against a frozen baseline and records
an Elo rating in `data/bot-elo.json`.

## Feedback

[Suggest something](https://github.com/solicwe/Warhammer-Warband/issues/new?template=feedback.yml) ·
[Report a bug or a rules error](https://github.com/solicwe/Warhammer-Warband/issues/new?template=bug_report.yml) ·
[All issues](https://github.com/solicwe/Warhammer-Warband/issues)

## Legal

An unofficial, non-commercial fan project. Not affiliated with or endorsed by Games Workshop Limited. Warhammer
40,000 and all associated names are trademarks of Games Workshop Limited. Icons in the app include Framework7 Icons
(MIT). Code under the MIT License, see [LICENSE](LICENSE).
