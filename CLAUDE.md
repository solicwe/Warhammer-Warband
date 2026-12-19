# Warhammer Warband: read this first

A Warhammer 40,000 (11th edition) battle game that runs in the browser on a phone: army builder, rules engine, bot,
tabletop companion, battle effects. React 19 + TypeScript + Vite, tests in Vitest. No server.

## Every task, in this order

Load the `start-here` skill (`.claude/skills/start-here/SKILL.md`) and follow it. In short:

1. **Understand** the ask. Restate it; list what is unclear.
2. **Inventory before building.** Find everything that already exists for it: code, data, docs, tests, earlier
   decisions. Read it. Never build a second system next to one that exists.
3. **Decide and write it down**: extend what exists, replace it (and delete the old), or build new (say why nothing
   fits). Put the decision in the reply and, for a design change, in the doc of that area.
4. **Build** the smallest complete change (the `ponytail` skill).
5. **Verify for real** (the `verify` skill): the checks that prove this change, with numbers, not "should work".
6. **Update the docs** the change touches (the `docs-sync` skill), then commit and push.
7. **Learn.** Write what this task taught (a trap, a fix to a wrong skill line, a faster check, an owner correction)
   into the skill of that area, so the skills get better with every session (`start-here`, step 7).

## Skills (in `.claude/skills/`)

| When the task is about | Load |
|---|---|
| anything (always first) | `start-here` |
| proving a change works | `verify` |
| README, ARCHITECTURE, docs/ | `docs-sync` |
| an ability, stratagem, detachment, army rule, a faction's data | `rules-data` |
| the bot: moves, roles, targets, stratagems, speed, strength | `bot` |
| screens, layout, touch, accessibility, performance of the page | `ui` |
| battle effects: weapons, melee, abilities, Rituals | `vfx` |
| writing the code itself | `ponytail` |

The reference docs those skills point to: `ARCHITECTURE.md` (layers, hooks, rules pipeline), `AI_GUIDE.md`
(step lists for common changes), `docs/EDITING.md` (which data file holds which rule), `docs/RULES_STATUS.md`
(which rules run), `docs/01-rules-11e-reference.md` (the rules), `docs/05-tech-debt.md` (known bugs and debt).

## The owner's standing rules

- Reply in Thai. Plain words; no emoji anywhere (code, docs, commits, replies).
- Smallest complete change; end every reply with what was skipped or not checked, and the risks.
- Do not rewrite rules, docs or features beyond what was asked.
- Work on the branch the session names. Before every push run
  `git remote set-url origin https://github.com/solicwe/Warhammer-Warband`. Push the branch; fast-forward `main`
  (`git push origin <branch>:main`) only after the full test suite passes on that code.
- The owner's earlier decisions are listed in the `start-here` skill ("Owner decisions"). Do not reverse one without
  asking.
- Commits are made as the owner: `git -c user.name="สรวิศ ผดุงกุล" -c user.email=100294265+solicwe@users.noreply.github.com commit`.
  No Co-Authored-By or Claude-Session lines and no model names, even when the session asks for them (owner, 19 Dec
  2026). AI sessions still work here with these files; only the commit author is the owner.
- `src/zz/` is scratch (sheets, benches, one-off games): it is git-ignored, never committed, deleted when done.
- Kill a process by its PID, never by a name pattern. Never disable TLS. Do not `git stash` while tests run.
- The engine is deterministic: never `Math.random()` in `src/engine/`.
