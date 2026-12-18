# Feature #535: a Summary overrides the Description

The `/implement-spec 535` run. Spec: chalharb/archidocs#535; design in ADR 0018 and the **Summary** / **Description** entries in `GLOSSARY.md` (landed in #537).

## 2026-12-18

- The grilling ran on a checkout from before #477, so it first assumed boxes held no description. On 2026-12-18 the user pointed out that cards already have a fixed two-line description slot. Lesson: grill against a fresh `origin/beta`, not the current branch.
- Integration branch `feat/535-summary` cut from `beta` at `chalharb/archidocs@9b1e613`.
- Task graph: #538 (Element, tracer bullet, opus) has no blockers. #539 (Relationship), #541 (Target and Network Connection) and #542 (Team, Environment, View, Tour) wait on #538. #540 (Step) waits on #539. #543 (docs and examples) waits on #539–#542.
- #538 started on opus, in worktree `feat-538-element-summary`.
- #538 merged at `chalharb/archidocs@be8bab4`. As of that commit, `shortText(thing)` in `src/core/short-text.ts` (node-free) gives `summary`, else the plain first paragraph of `description`; the shared `Summary` schema in `src/schema/workspace.ts` rejects line breaks; the Bundle's `summary` is `nullable().default(null)`, so `SCHEMA_VERSION` stays 1 (a bump would drop every cached history Bundle). Three whole-object tests now expect `summary: null`. Open item for review: the caption still renders its short text through `Markdown`, so a `*` in a `summary` could format.
- #539, #541 and #542 started in parallel on sonnet. They all touch the schema, Bundle and `load`, so later merges may conflict in `schemas/model.schema.json`; the merger regenerates it.
- #539 merged at `chalharb/archidocs@df9a937`: Relationship `summary`; edge labels, tooltips, captions, MCP `uses`/`used by` lines and `toStep`'s Relationship fallback use `shortText`. It left the Step detail's Relationship row as plain text; #540 was given it.
- #540 started on sonnet once #539 landed.
- #541 merged at `chalharb/archidocs@1f6d5af` with no conflicts: Target and Network Connection `summary`; a merged connection label joins each declaration's short text. Open item for review: `get_view` returns only the merged short text for a connection, so a connection's own `summary` and `description` reach no MCP tool.
- #542 merged at `chalharb/archidocs@a842953`: Team, Environment, View and Tour `summary`. `Summary` now sits at the top of `src/schema/workspace.ts`; a merge had left a duplicate export, removed in `ff46458`. MCP has no Tour write tool, and a Structural View has no text under its title, so neither got one. Saved View round-trip tests need any new View field in their definition too.
- #540 merged at `chalharb/archidocs@5b1df6b`: Step `summary`, the full label order, Markdown Step detail. Open item for review: a resolved Step's `description` is the arrow label and the author's Markdown is a new `fullDescription`.
- #543 merged: guide, concept pages, fill-gaps topic, examples (Big Bank `payments-service` and one Relationship, kitchen-sink `web` and `api`), and an e2e caption/panel check in `e2e/present-caption.spec.ts`. Every ticket was then on the integration branch; `/code-review` ran next.
- `/code-review`: Standards found no hard violation (worst: the caption rendered plain short text as Markdown); Spec found the caption, the Step detail missing the Relationship `summary`, the connection edge, Structural View title text and the Tour write. On 2026-12-18 the chief of staff decided three as review decisions (Step `description` stays the label; merged connection short text; title text for Dynamic Views only) and an opus fix round closed the rest, merged as part of the integration branch.
