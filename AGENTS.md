# Archidocs

## Agent skills

### Issue tracker

GitHub issues typed Epic → Feature → Task: a spec is a `Feature` issue and its tickets are `Task` sub-issues, tracked on the Archidocs Project (user project 8), through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Working an issue

**Small work** is a change touching 3 files or fewer and about 50 changed lines or fewer, or a docs- or config-only change. The main session works small issues itself, in its own named worktree (below). Before working anything larger, read the issue's `Model` field on the Project and hand the work to a subagent or new session on that model; the session that was asked claims the issue and checks the result. The steps are under "Working a ticket" in `docs/agents/issue-tracker.md`.

Never open a pull request without an issue it closes. Work that has no issue gets one first, a `Task` or a `Bug` made as `docs/agents/issue-tracker.md` describes, and the PR body starts `Closes #<n>`. This holds for one-line and docs-only changes too.

### Triage labels

The five default triage roles, recorded in the Project's `Status` field. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

Grill, spec and explore against `origin/beta` (`git show origin/beta:<path>`, `git grep <pattern> origin/beta`), not a checkout behind it. A SessionStart hook warns when this one is.

## Agent workflow

Two skill packs, one owner each: Matt Pocock's skills orchestrate, ponytail sets the coding style. `.claude/settings.json` starts ponytail at `lite` in the main session.

### Main session is the chief of staff

Read `.agents/skills/chief-of-staff/SKILL.md` and `docs/wiki/index.md` before running any other skill, `/implement-spec` included; the wiki is `docs/wiki/`. Where this section and the `chief-of-staff` skill disagree, this section wins.

The main session does grilling, planning, decisions, relaying results, quick lookups (a few reads or greps), and small work. It delegates features and other larger changes, parallel tickets, broad codebase sweeps, research, and reviews to a fresh background subagent briefed with context pointers (issue numbers, spec paths, commits), not pasted content. Any subagent that writes code gets its own named worktree (below). Read-only subagents (exploration, research, review) don't need one.

Working without a brief, the main session on small work included? Before editing, read the sections of `docs/agents/implementer-traps.md` for the areas you'll touch.

### Worktrees

`isolation: "worktree"` gives random names, so the orchestrator creates each worktree itself and hands over the path.

**Naming:** `.claude/worktrees/<kind>-<issue>-<slug>` on branch `<kind>/<issue>-<slug>`. `<kind>` is `feat`, `fix`, `refactor`, `chore`, or `proto`. `<issue>` is the GitHub issue number, or `x` when there isn't one. `<slug>` is 2–4 kebab-case words. For example: `.claude/worktrees/feat-42-blog-index` on `feat/42-blog-index`. Under `/implement-spec`, base each worktree on the integration branch.

**Create and hand off:**

```sh
git worktree add .claude/worktrees/feat-42-blog-index -b feat/42-blog-index <base>
pnpm --dir .claude/worktrees/feat-42-blog-index install --frozen-lockfile
```

Start the subagent brief with the worktree's absolute path and "work only there, with absolute paths in every command." `EnterWorktree` refuses a subagent that starts at the repo root.

**Clean up:**

- When a worktree's branch is merged or abandoned, the orchestrator removes it in the same session: `git worktree remove <path>`, `git branch -d <branch>`, `git worktree prune`.
- At the start and end of each chief-of-staff session, run `git worktree list`. Remove any worktree that is clean and whose pull request is merged (`gh pr list --state merged --head <branch>`): a squash merge hides the merge from git.
- A squash merge makes `git branch -d` refuse a merged branch. Delete it with `git branch -D` once `gh pr list --state merged --head <branch>` lists its PR.
- Hold everything else back and ask first. Never `--force`, and never `git branch -D` on any other branch, without the user's OK: either one can delete uncommitted work or unmerged commits.

### Catching up with beta

Rebase a PR branch onto `origin/beta` and push with `git push --force-with-lease`; don't merge `beta` in. Merge only when someone else has unpushed work on the branch, or a rebase would replay many conflicts. Force-push only the PR's own branch, never `--force`, never `beta` or `main`.

Fetch and rebase onto the PR's base (`origin/beta`, or the parent branch when stacked) right before the review gate, and again right before pushing, so reviewers see what will land and conflicts surface while the context is fresh. Under `/implement-spec`, ticket worktrees follow that skill; only the integration PR rebases onto `origin/beta`.

Stack a PR on another only when it calls code the parent adds; a squash merge sends every child through `rebase --onto`. Overlapping files alone aren't a reason: let the parent land, then branch from a fresh `origin/beta`. When you do stack, plan the stacks before starting workers, and follow `CONTRIBUTING.md` steps 6–8 to catch up and land them.

### Routing

| Situation                           | Skill                                                               |
| ----------------------------------- | ------------------------------------------------------------------- |
| Huge or foggy effort                | `/wayfinder`, then `/to-spec`                                       |
| An idea to build                    | `/grill-with-docs` → `/to-spec` → `/to-tickets` → `/implement-spec` |
| Small work (see Working an issue)   | `/implement`, done by the main session in its own worktree          |
| Larger, well-scoped change          | `/implement` in one worktree subagent                               |
| Bug that resists a first look       | `/diagnosing-bugs`                                                  |
| Incoming issues                     | `/triage`                                                           |
| Interface or module shape undecided | `/codebase-design`                                                  |
| Two or more viable approaches       | `/prototype`                                                        |

### Implementer briefs

This section binds every implementer, the main session on small work included; only the brief line below is for subagents.

Every code-writing subagent brief starts with: "Read `.agents/skills/ponytail/SKILL.md` and work in its full mode." SessionStart hooks don't reach subagents, so the brief is the only way the style arrives. Implementers drive `/tdd`. Brief them with `docs/agents/implementer-traps.md` for the areas the ticket touches.

Before writing a helper, search for an existing one (`nodeFileSystem().writeFile` already writes atomically). When a change alters user-visible output (filenames, CLI text), grep `e2e/` and `website/` for the old output and update those expectations in the same change.

List candidate lessons (traps a later agent would hit again) in your final report, one line each: the paths it applies to, then the trap (see Lessons).

Report exactly once, after every command you started has finished, with the full report in the final message. Subagents stop any dev, preview, or Playwright server and any watcher they started before reporting, so `git worktree remove` doesn't trip on caches.

### Review gate

Work that needs an outside service (a model provider, a host) is checked against the real one before this gate, so ask the user for access when the work starts. A change that check leads to goes through the gate too.

Before any PR, review the branch diff and fix accepted findings. Take the first tier that matches:

- **Risky diffs** (touching auth, data or money, or more than ~300 changed lines of code), even small ones: `/code-review`, then `ponytail-review` on `opus`, briefed to also hunt for security holes, data loss and breaking changes.
- **Small work:** `ponytail-review` only.
- **Everything else:** `/code-review`, then `ponytail-review`.

Run each as a subagent.

Brief every reviewer with `CODING_STANDARDS.md` and `docs/wiki/review-decisions.md` (decided calls and known open items to skip), plus the sections of `docs/agents/implementer-traps.md` matching the diff; a reviewer flags a repeated trap or rule (see Lessons).

Then `/pr` for the body; visual changes carry screenshots or a GIF where it helps (optional, see `docs/agents/pr-visuals.md`). After a spec lands, ask the user to type `/retro`: only they can start it.

### Lessons

A lesson is a trap a later agent would hit again. A decision isn't one: it goes to `docs/adr/` or `docs/wiki/review-decisions.md`.

The session that hits a lesson, or receives one (from an implementer's report, `/retro`, or the follow-up of `/diagnosing-bugs`), writes each one worth keeping into its home on the branch that found it, so it ships in the PR that found it. There is no inbox. Take the first home that fits:

1. A check: a lint rule, test or hook.
2. A rule in `CODING_STANDARDS.md`.
3. A trap in `docs/agents/implementer-traps.md`, under its area.
4. A pointer in `AGENTS.md` or another `docs/agents/*.md` file.
5. An upstream issue against a vendored skill's source repo. Never edit `.agents/skills/` or `.claude/skills/`: `skills-lock.json` pins them by hash.

Otherwise drop it. When a reviewer flags a repeated trap or rule, move it one home up the list in that same PR.

### Models

Pass `model` on every `Agent` call.

| Role                                                                                        | Model                          |
| ------------------------------------------------------------------------------------------- | ------------------------------ |
| Read-only exploration, search, research, and single simple commands (a conflict-free merge) | `haiku`                        |
| Feature and refactor implementers, mechanical edits                                         | `sonnet`                       |
| Bug, perf, and fix-round implementers                                                       | `opus`                         |
| Reviewers                                                                                   | `sonnet`                       |
| Reviewers of risky diffs (see Review gate), and judgment                                    | `opus`                         |
| `fable`                                                                                     | only when the user asks for it |

Any subagent that edits a file, even one line, uses `sonnet` or higher.
