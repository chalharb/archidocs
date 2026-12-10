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
- #415 merged at `chalharb/archidocs@097b147`. As of that commit, `EdgeKind = "call" | "event"`, `ViewEdge.kind` and `edgeId` (`from>to>kind`) live in `src/core/views/types.ts`; an edge is an event when its Relationship has a `via` (the rule `dynamic.ts` already used), so an async Relationship with no `via` (a webhook) is still drawn as a call. Network Connection edges carry no kind. Viewer URL `rel=a,b,event` selects the event edge.
- #417 and #418 started in parallel on sonnet, both on top of #415; they touch the same edge files, so the second merge may conflict.
- #417 merged at `chalharb/archidocs@8d14213`. As of that commit, `ViewEdge.drawn` holds the drawn ends (flipped for events) while `from`/`to` stay stored, so analysis and the Lens are untouched; `ViewEdge.label` reads `via <broker name> · <channel>`. #418, still running, was told to set `drawn` on bidirectional edges to the stored direction when it merges.
- #418 merged at `chalharb/archidocs@8f0bcc0`. The implementer reported a `via` on a bidirectional Relationship as the existing `via-on-sync` rule (wording widened) instead of a new rule, to avoid a new reference page; the spec says "reported the way `via-on-sync` is", so that reading is open for review. It left a `shortcut: … until #419` stub mapping a bidirectional Step to `sync` in `src/render/sequence.ts`.
- #419 started on sonnet; it is the last ticket. The lessons inbox reached 22 files, past the drain threshold of 10.
- #419 merged at `chalharb/archidocs@c8854d9`: a Step over a bidirectional Relationship resolves either way, is drawn solid with an open head ("Two-way" in both sequence Keys), and `return: true` on it fails with the new rule `return-on-bidirectional`. No e2e case was added (no fixture Step uses one). Every ticket was then on the integration branch; `/code-review` ran next.
- `/code-review` found 15 items across standards and spec (missing call Key row, website Dynamic View guide, `get_view` and Step text silent on bidirectional, duplicated style mapping, hand-built edge keys, an inaccessible two-way Key swatch, a wrong `since`). An opus fix round closed them at `chalharb/archidocs@132d97d`; a reported missing semicolon was not found. Decisions are in `review-decisions.md`.
- The review gate (no-comments, deslop, ponytail-review, thermos, all opus) found two bugs: a call and a bidirectional edge on one pair shared one ELK route (drawn on top of each other), and a return Step on a pair with a call plus a bidirectional Relationship became ambiguous. Thermos found no breaking change. An opus fix round closed every item at `chalharb/archidocs@46c8ee1`; as of that commit Network Connection edges have `kind: "connection"`, `ViewEdge.kind` is required, `EDGE_STYLE` and `MESSAGE_STYLES` are the single style sources, and twin edges still meet at a shared container port (~36px).
