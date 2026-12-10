# svg-shared-marker

**Applies to:** `src/render/svg.ts`, `test/render/golden/`
**What happened:** changing the shared arrow `marker()` or its `orient` for a new arrow style rewrites every golden. Add new marker ids, emitted only when an edge of that kind is drawn.
**Evidence:** chalharb/archidocs#418, commit 02b75e1
**Proposed home:** a pointer in `docs/agents/implementer-traps.md` under Views.
