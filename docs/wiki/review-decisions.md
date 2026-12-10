# Review decisions

Calls already made in review, and known open items. Reviewers skip what is listed here.

## Networking and Infrastructure views (#396)

Decided on 2026-12-09 in review of PR #409, as of `chalharb/archidocs@56d8c87`; the PR body and its review comments hold the reasoning.

- A Network Connection is undirected. The Networking View draws one per pair of networks, with the kinds and descriptions of every declaration merged.
- A Deployment on a Hosting Target inside a Network Target counts as attached to that network.
- Each Environment's view draws the Targets its Deployments use, plus the Targets no Deployment uses.
- The view switch replaced the location bar's per-Environment links.
- `check` keeps a dedicated hint for the retired `level: deployment` and suppresses that View's other errors (the `level !== "deployment"` condition in `src/core/load.ts`).
- #396 shipped as a minor release (1.7.0), the maintainer's decision, though it breaks Workspaces that use `level: deployment`.
