# worktree-needs-install

**Applies to:** `.claude/worktrees/`, `pnpm lint`, `pnpm test`
**What happened:** a freshly created worktree has no `node_modules`, so `pnpm lint` fails with "eslint: command not found" until `pnpm install --frozen-lockfile` runs.
**Evidence:** chalharb/archidocs#403
**Proposed home:** a pointer in `AGENTS.md` Worktrees ("Create and hand off"): run `pnpm install --frozen-lockfile` after `git worktree add`.
