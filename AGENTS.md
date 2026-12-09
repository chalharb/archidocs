# Archidocs

## Agent skills

### Issue tracker

GitHub issues typed Epic → Feature → Task: a spec is a `Feature` issue and its tickets are `Task` sub-issues, tracked on the Archidocs Project (user project 8), through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Working an issue

Before working any issue, read its `Model` field on the Project and hand the work to a subagent or new session on that model; the session that was asked claims the issue and checks the result, but doesn't do the work. The steps are under "Working a ticket" in `docs/agents/issue-tracker.md`.

Never open a pull request without an issue it closes. Work that has no issue gets one first, a `Task` or a `Bug` made as `docs/agents/issue-tracker.md` describes, and the PR body starts `Closes #<n>`. This holds for one-line and docs-only changes too.

### Triage labels

The five default triage roles, recorded in the Project's `Status` field. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Agent workflow

Three skill packs, one owner each: Matt Pocock's skills orchestrate, ponytail sets the coding style, pstack guards quality. `.claude/settings.json` turns off pstack's poteto-mode routing hook so it doesn't compete with the orchestrator, and starts ponytail at `lite` in the main session.

### Main session is the chief of staff

Read `.agents/skills/chief-of-staff/SKILL.md` and `docs/wiki/index.md` before running any other skill, `/implement-spec` included; the wiki is `docs/wiki/`. The main session grills, plans, decides, and relays results. Everything else goes to a fresh background subagent briefed with context pointers (issue numbers, spec paths, commits), not pasted content: code, codebase exploration, research, review. Any subagent that writes code gets its own named worktree (below). Read-only subagents (exploration, research, review) don't need one. Brief each with the `docs/agents/lessons/` files whose Applies to matches the ticket.

Not working from a chief-of-staff brief? Before editing, grep `docs/agents/lessons/` for each path you'll touch and its parent folders.

### Worktrees

`isolation: "worktree"` gives random names, so the orchestrator creates each worktree itself and hands over the path.

**Naming:** `.claude/worktrees/<kind>-<issue>-<slug>` on branch `<kind>/<issue>-<slug>`. `<kind>` is `feat`, `fix`, `refactor`, `chore`, or `proto`. `<issue>` is the GitHub issue number, or `x` when there isn't one. `<slug>` is 2–4 kebab-case words. For example: `.claude/worktrees/feat-42-blog-index` on `feat/42-blog-index`. Under `/implement-spec`, base each worktree on the integration branch.

**Create and hand off:**

```sh
git worktree add .claude/worktrees/feat-42-blog-index -b feat/42-blog-index <base>
pnpm --dir .claude/worktrees/feat-42-blog-index install --frozen-lockfile
```

Start the subagent brief with the worktree's absolute path and "call `EnterWorktree` with this `path` first, and work only there."

**Clean up:**

- When a worktree's branch is merged or abandoned, the orchestrator removes it in the same session: `git worktree remove <path>`, `git branch -d <branch>`, `git worktree prune`.
- At the start and end of each chief-of-staff session, run `git worktree list`. Remove any worktree that is clean and whose branch is merged.
- Hold everything else back and ask first. Never `--force`, and never `git branch -D`, without the user's OK: either one can delete uncommitted work or unmerged commits.
- When the list has grown, follow the pstack playbook `.agents/skills/poteto-mode/playbooks/worktree-cleanup.md`. Its audit script, `node .agents/skills/poteto-mode/scripts/worktree-audit.mjs "$PWD"`, sorts worktrees by merge state, uncommitted work, and last chat.

### Catching up with beta

Rebase a PR branch onto `origin/beta` and push with `git push --force-with-lease`; don't merge `beta` in. Merge only when someone else has unpushed work on the branch, or a rebase would replay many conflicts. Force-push only the PR's own branch, never `--force`, never `beta` or `main`.

Parallel PRs whose files overlap are stacked: plan the stacks before starting workers, and follow `CONTRIBUTING.md` steps 6–8 to catch up and land them.

### Routing

| Situation                           | Skill                                                               |
| ----------------------------------- | ------------------------------------------------------------------- |
| Huge or foggy effort                | `/wayfinder`, then `/to-spec`                                       |
| An idea to build                    | `/grill-with-docs` → `/to-spec` → `/to-tickets` → `/implement-spec` |
| Small, well-scoped change           | `/implement` in one worktree subagent                               |
| Bug that resists a first look       | `/diagnosing-bugs`                                                  |
| Incoming issues                     | `/triage`                                                           |
| Interface or module shape undecided | `pstack:architect`                                                  |
| Contested design or risky change    | `pstack:interrogate`                                                |
| Two or more viable approaches       | `pstack:arena`                                                      |

### Implementer briefs

Every code-writing subagent brief starts with: "Read `.agents/skills/ponytail/SKILL.md` and work in its full mode." SessionStart hooks don't reach subagents, so the brief is the only way the style arrives. Implementers drive `/tdd`. Brief them with `docs/agents/implementer-traps.md` for the areas the ticket touches.

Before writing a helper, search for an existing one (`nodeFileSystem().writeFile` already writes atomically). When a change alters user-visible output (filenames, CLI text), grep `e2e/` and `website/` for the old output and update those expectations in the same change.

List candidate lessons (traps a later agent would hit again) in your final report, one line each: the paths it applies to, then the trap.

Report exactly once, after every command you started has finished, with the full report in the final message. Subagents stop any dev, preview, or Playwright server and any watcher they started before reporting, so `git worktree remove` doesn't trip on caches.

### Review gate

After `/code-review` and before any PR, run these as subagents on the branch diff and fix accepted findings:

1. `pstack:no-comments` and `pstack:deslop`, always.
2. `ponytail-review`, always: correctness, load, and whether every line earns its place.
3. `pstack:thermos` when the diff touches auth, data, money, or more than ~300 lines.

Brief every reviewer with `CODING_STANDARDS.md` and `docs/wiki/review-decisions.md` (decided calls and known open items to skip), plus the `docs/agents/lessons/` files matching the diff; a reviewer flags a repeated lesson.

Then `/pr` for the body. After a spec lands, run `/retro` on the session, starting from `docs/agents/lessons/`; drain that inbox there once it holds 10 or more files (see its README).

### Models

Pass `model` on every `Agent` call.

| Role                                                                                        | Model                          |
| ------------------------------------------------------------------------------------------- | ------------------------------ |
| Read-only exploration, search, research, and single simple commands (a conflict-free merge) | `haiku`                        |
| Feature and refactor implementers, mechanical edits                                         | `sonnet`                       |
| Bug, perf, and fix-round implementers                                                       | `opus`                         |
| Reviewers and judgment                                                                      | `opus`                         |
| `fable`                                                                                     | only when the user asks for it |

Any subagent that edits a file, even one line, uses `sonnet` or higher.

pstack skills read their own roles from `~/.claude/pstack-models.md`.
