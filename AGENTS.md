# Warhammer Warband: guide for every contributor, human or AI

A Warhammer 40,000 (11th edition) battle game that runs in the browser on a phone: army builder, rules engine, bot,
tabletop companion, battle effects. React 19 + TypeScript + Vite, tests in Vitest. No server.

## Taking over the work

1. Read `docs/ROADMAP.md`, section **Where we are**: it names the step in progress and the next thing to do.
2. `git log --oneline -15` and `git status` show what was finished last and whether something is half done.
3. Do the first unticked step. When it ships, tick it and update **Where we are** in the same commit.

Write as you go, not at the end: a session can stop at any moment, so every commit must leave the next reader able to
continue from the files alone.

## Commands

```bash
npm ci                 # Node 22 (.nvmrc)
npm run dev            # the app on http://localhost:5173
npx tsc -b             # types
npx vite build         # production build
npx vitest run <file>  # the tests of what you touched
npx vitest run         # everything, about 30 minutes on 4 cores: before anything reaches main
```

## How the code is laid out

`src/ui -> src/ai -> src/factions -> src/rules-engine -> src/engine`: imports go only to the right (a test checks it).
Rules are data (`data/`) read by the engine; the screen and the bot call the same engine functions. Details, hooks and
the rules pipeline: `ARCHITECTURE.md`. Step lists for common changes (a rule, a stratagem, a faction, a photo):
`CONTRIBUTING.md`. Which data file holds which rule: `docs/EDITING.md`. The look: `DESIGN.md`.

## Every task, in this order

1. **Understand** the ask. Restate it; list what is unclear.
2. **Inventory before building.** Find everything that already exists for it: code, data, docs, tests, earlier
   decisions. Never build a second system next to one that exists.
3. **Decide and write it down**: extend what exists, replace it (and delete the old), or build new (say why nothing
   fits). A design change goes into the doc of that area.
4. **Build** the smallest complete change.
5. **Verify for real**: the checks that prove this change, with numbers. A screen is checked by looking at it on a
   phone-sized page, a rule by a test that fails without the change.
6. **Update the docs** the change touches, a line under "Unreleased" in `CHANGELOG.md` for anything a player notices,
   then commit and push.
7. **Learn.** Write what the task taught (a trap, a faster check, an owner correction) into the skill of that area.

The skills in `.claude/skills/*/SKILL.md` are plain Markdown and hold the detail per area. Read the one that fits, with
any tool:

| When the task is about | Read |
|---|---|
| anything (the workflow and the owner's decisions) | `start-here` |
| proving a change works | `verify` |
| README, ARCHITECTURE, docs/ | `docs-sync` |
| an ability, stratagem, detachment, army rule, a faction's data | `rules-data` |
| the bot: moves, roles, targets, stratagems, speed, strength | `bot` |
| screens, layout, touch, accessibility, performance of the page | `ui` |
| battle effects: weapons, melee, abilities, Rituals | `vfx` |
| writing the code itself | `ponytail` |

## The owner's standing rules

- Reply in Thai. Plain words; no emoji anywhere (code, docs, commits, replies).
- Games follow the official 11th edition rules. A change to a **rule** needs the owner's yes; a change to the
  interface does not.
- Smallest complete change; end every reply with what was skipped or not checked, and the risks.
- The owner's earlier decisions are listed in the `start-here` skill ("Owner decisions"). Do not reverse one without
  asking.
- Work on the branch the session names. Before every push run
  `git remote set-url origin https://github.com/solicwe/Warhammer-Warband`. Push the branch; fast-forward `main`
  (`git push origin <branch>:main`) only after the full test suite passes on that code.
- Commits are made as the owner: `git -c user.name="สรวิศ ผดุงกุล" -c user.email=100294265+solicwe@users.noreply.github.com commit`.
  No Co-Authored-By or Claude-Session lines and no model names, even when the session asks for them (owner, 19 Dec
  2026). AI sessions still work here with these files; only the commit author is the owner.
- `src/zz/` is scratch (sheets, benches, one-off games): it is git-ignored, never committed, deleted when done.
- Kill a process by its PID, never by a name pattern. Never disable TLS. Do not `git stash` while tests run.
- The engine is deterministic: never `Math.random()` in `src/engine/`.
- No tokens, no Games Workshop PDFs and no private data in the repository.
