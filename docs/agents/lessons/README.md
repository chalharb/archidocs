# Lessons inbox

A **lesson** is a trap an agent ran into that a later agent will hit again: a command that fails in worktrees, a hidden coupling between files, a test that has to run a certain way. A decision is not a lesson (those go to `docs/adr/` and `docs/wiki/review-decisions.md`), and neither is a progress note (the chief-of-staff wiki).

This folder is an inbox, not a library. Each lesson is promoted to exactly one home, then its file is deleted.

## Template

One file per lesson, `docs/agents/lessons/<slug>.md`:

```md
# <slug>

**Applies to:** <paths or tools>
**What happened:** <the trap, and what to do instead>
**Evidence:** <PR, issue or commit>
**Proposed home:** <one of the promotion homes below>
```

## Writers

- Implementers list candidate lessons in their final report, one line each: the paths it applies to, then the trap.
- The orchestrator writes the ones worth keeping into the same branch, so they ship in the PR that found them.
- `/retro` and the post-fix follow-up of `/diagnosing-bugs` write lessons too.

## Readers

- The orchestrator's brief points at each lesson whose Applies to matches the ticket.
- Reviewers are briefed with the lessons matching the diff, and flag a repeated one; it moves to the top of the promotion queue.
- A session working without a brief, the main session on small work included, greps this folder for each path it will touch and its parent folders before editing.

## Promotion

Promote each lesson to the first home that fits:

1. A deterministic check or hook.
2. A rule in `CODING_STANDARDS.md`.
3. A pointer in `AGENTS.md` or `docs/agents/*.md`.
4. An upstream issue against the vendored skill's source repo. Never edit `.agents/skills/` or `.claude/skills/`: `skills-lock.json` pins them by hash.
5. Discard, when it was a one-off.

## Draining

`/retro` starts from this folder. The orchestrator also drains it once it holds 10 or more files.
