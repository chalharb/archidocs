# Review decisions

Decided calls reviewers should not re-raise. Each is dated, and still holds unless a later entry supersedes it.

## 2026-12-08, multi-repo Workspaces (Feature #376)

- **`archidocs check` (and `archidocs mcp`) with no `workspace.yaml` falls back to Projects-alone mode instead of failing.** The #376 spec asks for it: a Project repository has no `workspace.yaml`, and its own CI must still check its Projects. A Workspace repository that lost its `workspace.yaml` looks the same as a Project repository, so it is checked the same way; the output lists every skipped check, so nothing passes silently. The other commands that read a Workspace (`gaps`, `build`, `dev`, `export`, `diff`, `history build`) still exit 2 without one.
