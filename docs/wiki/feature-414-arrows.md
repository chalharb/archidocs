# Feature #414: arrows show how things talk

The `/implement-spec 414` run. Spec: chalharb/archidocs#414; design in ADR 0012 and `GLOSSARY.md` (landed in #413).

## 2026-12-09

- Integration branch `feat/414-arrows-integration` cut from `beta` at `chalharb/archidocs@2c7ab47` and pushed.
- Task graph: #416 (Dynamic Views draw events dotted) had no blockers. #415, #417 and #418 are blocked by #396, which closes when PR #409 (Networking and Infrastructure views) merges; #409 rewrites the logical-view edge code in the SVG renderer and viewer canvas, so those three are built from `beta` after it lands. #419 waits on #416 and #418.
- #396 was open, so only #416 started, on sonnet, in worktree `feat-416-dynamic-events-dotted`.
- Known trap for #415: viewer edges are keyed by their two ends; two edges of different kinds between one pair collide unless the key includes the kind.
- `docs/agents/implementer-traps.md` was not on `beta`; it was read from `chore/410-promote-lessons` (PR #411).
- #416 merged into the integration branch at `chalharb/archidocs@666f1c8` (event Steps dotted `2 4` with an open head; Keys gain "Event"). Its worktree was removed. Two candidate lessons were filed in `docs/agents/lessons/`.
- #396 and PR #409 were still open after #416, so the run stopped there to check with the user.
- On 2026-12-09 the user chose to wait for PR #409 to merge before starting #415, #417 and #418.
- On 2026-12-09 #409 merged (`chalharb/archidocs@a65bf6f`); the integration branch was rebased onto it and force-pushed with lease. #415 started first, on sonnet, because #417 and #418 extend its edge kind; they follow in parallel once it merges.
