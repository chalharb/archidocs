# Feature #535: a Summary overrides the Description

The `/implement-spec 535` run. Spec: chalharb/archidocs#535; design in ADR 0018 and the **Summary** / **Description** entries in `GLOSSARY.md` (landed in #537).

## 2026-12-18

- The grilling ran on a checkout from before #477, so it first assumed boxes held no description. On 2026-12-18 the user pointed out that cards already have a fixed two-line description slot. Lesson: grill against a fresh `origin/beta`, not the current branch.
- Integration branch `feat/535-summary` cut from `beta` at `chalharb/archidocs@9b1e613`.
- Task graph: #538 (Element, tracer bullet, opus) has no blockers. #539 (Relationship), #541 (Target and Network Connection) and #542 (Team, Environment, View, Tour) wait on #538. #540 (Step) waits on #539. #543 (docs and examples) waits on #539–#542.
- #538 started on opus, in worktree `feat-538-element-summary`.
